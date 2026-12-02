-- Robot bridge / 4: coverage (coverage-v1) from the robot's track and its
-- ops-gated owner display (docs/veri-modeli.md "Robot köprüsü";
-- docs/superpowers/specs/2026-12-02-robot-koprusu-design.md §5.6, §5.8, §5.9).
--
-- 1. public.robot_mission_coverage: append-only results, one per (mission,
--    method version, params hash); a recompute with other params is a new
--    row, the old one stays.
-- 2. private.utm_srid, private.compute_mission_coverage: the mowed area (work
--    segments buffered by half the reported work width, in UTM) within the
--    mowable area (the site snapshot's area minus obstacle discs and keepouts).
-- 3. private.robot_try_coverage replaces the stub of 20261202120150_robot_rpc.sql;
--    a failed computation is a coverage_failed event of the mission.
-- 4. service_request.owner_coverage_id; ops_complete_service_request takes
--    p_owner_coverage_id (seçenek A of the owner, 2 December 2026).
-- 5. public.ops_service_coverage, public.owner_service_coverage.
-- 6. Task 4 re-review: robot_ack_action locks the mission before the command
--    (mission -> command, as robot_finish_order).
--
-- Error codes as 20261106100100_service_layer.sql; invalid_input 22023 with
-- detail owner_coverage for a coverage that cannot be shown.

-- ---------------------------------------------------------------------------
-- 1. Results
-- ---------------------------------------------------------------------------

create table public.robot_mission_coverage (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.org (id),
  mission_id uuid not null references public.robot_mission (id),
  method_version text not null,
  -- {work_width_m, max_gap_s, tree_radius_m}; params_hash = md5(params::text).
  params jsonb not null,
  params_hash text not null,
  -- Mowed ∩ mowable, WGS84 (may be empty).
  covered_geom extensions.geometry(MultiPolygon, 4326) not null,
  mowable_area_m2 double precision not null check (mowable_area_m2 > 0),
  covered_area_m2 double precision not null check (covered_area_m2 >= 0),
  ratio double precision not null check (ratio between 0 and 1),
  computed_at timestamptz not null default now(),
  unique (mission_id, method_version, params_hash)
);
comment on table public.robot_mission_coverage is
  'Robot bridge: coverage of a closed mission from the robot''s own track (coverage-v1); append-only, versioned by method and params. Written by private.compute_mission_coverage only.';
create index robot_mission_coverage_org_idx on public.robot_mission_coverage (org_id);
alter table public.robot_mission_coverage enable row level security;
select private.attach_demo_guard('public.robot_mission_coverage');
create trigger robot_mission_coverage_append_only before update or delete on public.robot_mission_coverage
for each row execute function private.append_only();

-- Reading: the org's ops and field staff. The owner reads the coverage ops
-- chose to show through owner_service_coverage only.
revoke all on public.robot_mission_coverage from anon, authenticated;
grant select on public.robot_mission_coverage to authenticated, service_role;
create policy robot_mission_coverage_select on public.robot_mission_coverage for select to authenticated
using (org_id in (select authz.user_org_ids('{ops,field_staff}')));

-- ---------------------------------------------------------------------------
-- 2. Computation
-- ---------------------------------------------------------------------------

-- The UTM zone (WGS84) of the geometry's centroid: 326zz north, 327zz south.
create function private.utm_srid(p_geom extensions.geometry)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case when extensions.st_y(c) >= 0 then 32600 else 32700 end
    + least(greatest(floor((extensions.st_x(c) + 180) / 6)::integer + 1, 1), 60)
  from (select extensions.st_centroid(extensions.st_transform(p_geom, 4326)) as c) x;
$$;
comment on function private.utm_srid(extensions.geometry) is
  'Robot bridge: the EPSG code of the UTM zone (WGS84) of the geometry''s centroid.';

-- coverage-v1. Null while the track is incomplete (last_chunk_seq null or a
-- chunk of 0..last_chunk_seq missing), when there is no track at all
-- (last_chunk_seq -1: the ratio is unknown, not 0), before the robot reported its work
-- width, or when the site has no mowable area. The same (method, params)
-- again returns the existing row.
--
-- Locking: callers (robot_append_track FOR SHARE, robot_finish_order FOR
-- UPDATE) hold the mission row; a transaction-level advisory lock per mission
-- then serialises the tries, and every read below is a new statement taken
-- after the lock. Two last chunks appended at once: the second try sees both.
create function private.compute_mission_coverage(p_mission_id uuid, p_max_gap_s real default 5)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.robot_mission;
  v_params jsonb;
  v_hash text;
  v_id uuid;
  v_srid integer;
  v_area extensions.geometry;
  v_holes extensions.geometry;
  v_mowable extensions.geometry;
  v_mowed extensions.geometry;
  v_covered extensions.geometry;
  v_mowable_m2 double precision;
  v_covered_m2 double precision;
begin
  if p_max_gap_s is null or not (p_max_gap_s > 0) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'max_gap_s';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('robot_coverage:' || p_mission_id::text, 0));

  select * into m from public.robot_mission x where x.id = p_mission_id;
  if not found or m.last_chunk_seq is null or m.last_chunk_seq < 0 or m.work_width_m is null then
    return null;
  end if;
  if (select count(*) from public.robot_track_chunk c
      where c.mission_id = m.id and c.chunk_seq <= m.last_chunk_seq) <> m.last_chunk_seq + 1 then
    return null;
  end if;

  v_params := jsonb_build_object(
    'work_width_m', m.work_width_m,
    'max_gap_s', p_max_gap_s,
    'tree_radius_m', (
      select f.v -> 'properties' -> 'radius_m'
      from jsonb_array_elements(m.site -> 'features') with ordinality f(v, i)
      where f.v -> 'properties' ->> 'kind' = 'obstacle'
      order by f.i limit 1));
  v_hash := md5(v_params::text);
  select x.id into v_id from public.robot_mission_coverage x
  where x.mission_id = m.id and x.method_version = 'coverage-v1' and x.params_hash = v_hash;
  if found then
    return v_id;
  end if;

  -- The mowable area from the site snapshot (what the robot received), not
  -- from the live boundary, trees or zones.
  select extensions.st_union(extensions.st_setsrid(extensions.st_geomfromgeojson(f -> 'geometry'), 4326))
  into v_area
  from jsonb_array_elements(m.site -> 'features') f
  where f -> 'properties' ->> 'kind' = 'area';
  if v_area is null then
    return null;
  end if;
  v_srid := private.utm_srid(v_area);
  v_area := extensions.st_transform(v_area, v_srid);
  select extensions.st_union(case
      when f -> 'properties' ->> 'kind' = 'obstacle' then
        extensions.st_buffer(extensions.st_transform(
          extensions.st_setsrid(extensions.st_geomfromgeojson(f -> 'geometry'), 4326), v_srid),
          (f -> 'properties' ->> 'radius_m')::double precision)
      else
        extensions.st_transform(extensions.st_setsrid(extensions.st_geomfromgeojson(f -> 'geometry'), 4326), v_srid)
    end)
  into v_holes
  from jsonb_array_elements(m.site -> 'features') f
  where (f -> 'properties' ->> 'kind' = 'obstacle'
         and jsonb_typeof(f -> 'properties' -> 'radius_m') = 'number'
         and (f -> 'properties' ->> 'radius_m')::double precision > 0)
     or f -> 'properties' ->> 'kind' = 'keepout';
  v_mowable := case when v_holes is null then v_area else extensions.st_difference(v_area, v_holes) end;
  v_mowable_m2 := extensions.st_area(v_mowable);
  if not (v_mowable_m2 > 0) then
    return null;
  end if;

  -- Work segments: two consecutive points (chunk_seq, then order within the
  -- chunk), both working, 0 < dt <= max_gap_s. Their buffer (round caps) is
  -- the mowed area.
  with pt as (
    select c.chunk_seq, p.i, (p.v ->> 0)::double precision as t, (p.v ->> 1)::double precision as lat,
      (p.v ->> 2)::double precision as lon, (p.v ->> 3)::boolean as work
    from public.robot_track_chunk c
    cross join lateral jsonb_array_elements(c.points) with ordinality p(v, i)
    where c.mission_id = m.id and c.chunk_seq <= m.last_chunk_seq
  ),
  pair as (
    select pt.*,
      lag(t) over w as t0, lag(lat) over w as lat0, lag(lon) over w as lon0, lag(work) over w as work0
    from pt
    window w as (order by chunk_seq, i)
  )
  select extensions.st_buffer(
    extensions.st_transform(extensions.st_collect(extensions.st_makeline(
      extensions.st_setsrid(extensions.st_makepoint(lon0, lat0), 4326),
      extensions.st_setsrid(extensions.st_makepoint(lon, lat), 4326))), v_srid),
    m.work_width_m / 2.0)
  into v_mowed
  from pair
  where work and work0 and t - t0 > 0 and t - t0 <= p_max_gap_s;

  v_covered := extensions.st_collectionextract(
    case when v_mowed is null then extensions.st_setsrid('POLYGON EMPTY'::extensions.geometry, v_srid)
    else extensions.st_intersection(v_mowed, v_mowable) end, 3);
  v_covered_m2 := extensions.st_area(v_covered);

  insert into public.robot_mission_coverage (org_id, mission_id, method_version, params, params_hash, covered_geom,
    mowable_area_m2, covered_area_m2, ratio)
  values (m.org_id, m.id, 'coverage-v1', v_params, v_hash,
    extensions.st_multi(extensions.st_transform(v_covered, 4326)),
    v_mowable_m2, v_covered_m2, least(1, greatest(0, v_covered_m2 / v_mowable_m2)))
  on conflict (mission_id, method_version, params_hash) do nothing
  returning id into v_id;
  if v_id is null then
    select x.id into v_id from public.robot_mission_coverage x
    where x.mission_id = m.id and x.method_version = 'coverage-v1' and x.params_hash = v_hash;
  end if;
  return v_id;
end;
$$;
comment on function private.compute_mission_coverage(uuid, real) is
  'Robot bridge: coverage-v1 of a mission from its complete track and its site snapshot (null when the track is incomplete or the width unknown); the same params return the existing result.';

-- ---------------------------------------------------------------------------
-- 3. The try after a chunk or a finish
-- ---------------------------------------------------------------------------

-- A closed mission's coverage once its track is complete. A failure of the
-- computation (e.g. a geometry GEOS cannot handle) must not fail the robot's
-- chunk or result: the computation is rolled back, a coverage_failed event
-- records its SQLSTATE (no message: it may quote the data) and the coverage
-- stays unknown. Nothing retries it on its own: a later chunk of the mission
-- tries again, otherwise a developer runs private.compute_mission_coverage
-- after a fix. Ops see "Kapsama hesaplanamadı" (ops_service_coverage).
create or replace function private.robot_try_coverage(p_mission_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.robot_mission;
begin
  select * into m from public.robot_mission x where x.id = p_mission_id;
  if not found or private.robot_mission_open(m.status) then
    return null;
  end if;
  begin
    return private.compute_mission_coverage(p_mission_id);
  exception
    when others then
      raise warning 'robot coverage of mission % failed: % (%)', p_mission_id, sqlerrm, sqlstate;
      insert into public.robot_mission_event (org_id, mission_id, robot_id, kind, payload)
      values (m.org_id, m.id, m.robot_id, 'coverage_failed',
        jsonb_build_object('sqlstate', sqlstate, 'method_version', 'coverage-v1'));
      return null;
  end;
end;
$$;
comment on function private.robot_try_coverage(uuid) is
  'Robot bridge: computes the coverage (coverage-v1, default params) of a closed mission once its track is complete; returns its id or null. A failed computation is a coverage_failed event (SQLSTATE only), not an error.';

-- ---------------------------------------------------------------------------
-- 4. The coverage shown to the owner
-- ---------------------------------------------------------------------------

-- No column grant: the owner reads it through owner_service_coverage only.
alter table public.service_request
  add column owner_coverage_id uuid references public.robot_mission_coverage (id);
comment on column public.service_request.owner_coverage_id is
  'Robot bridge: the coverage result ops chose to show to the owner when completing (null: none). Written by ops_complete_service_request only.';
create index service_request_owner_coverage_idx on public.service_request (owner_coverage_id);

-- The request's last done mission (null: none): the last dispatched; within
-- one transaction (equal dispatched_at) the later dispatched event.
create function private.service_last_done_mission(p_request_id uuid)
returns uuid
language sql
stable
set search_path = ''
as $$
  select m.id from public.robot_mission m
  where m.service_request_id = p_request_id and m.status = 'done'
  order by m.dispatched_at desc,
    (select max(e.id) from public.robot_mission_event e where e.mission_id = m.id and e.kind = 'dispatched') desc
  limit 1;
$$;
comment on function private.service_last_done_mission(uuid) is
  'Robot bridge: the request''s last mission the robot finished as done, or null.';

-- As 20261107100000_robot_fleet.sql, plus p_owner_coverage_id: a coverage of
-- the request's last done mission, only when the effective performer is the
-- robot; else invalid_input / owner_coverage. The choice (or none) is written
-- to the request and to the audit details.
drop function public.ops_complete_service_request(uuid, date, text, public.performer_kind);
create function public.ops_complete_service_request(
  p_id uuid,
  p_done_on date,
  p_note text,
  p_performer public.performer_kind default null,
  p_owner_coverage_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.service_request;
  t public.service_type;
  v_op uuid;
  v_start timestamptz;
  v_performer public.performer_kind;
begin
  perform private.assert_not_demo();
  r := private.service_request_for_ops(p_id);
  select * into r from public.service_request x where x.id = p_id for update;
  if r.status <> 'scheduled' then
    raise exception 'invalid_status' using errcode = 'P0001';
  end if;
  if p_done_on is null or p_done_on > private.istanbul_today() or p_done_on < r.created_at::date - 1 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'done_on';
  end if;
  if p_note is not null and length(p_note) > 1000 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'note';
  end if;
  if not exists (select 1 from public.service_request_photo x where x.request_id = r.id and x.phase = 'before')
     or not exists (select 1 from public.service_request_photo x where x.request_id = r.id and x.phase = 'after') then
    raise exception 'proof_missing' using errcode = 'P0001';
  end if;
  select * into t from public.service_type x where x.id = r.service_type_id;
  v_performer := coalesce(p_performer, private.service_default_performer(t.operation_kind));
  if p_owner_coverage_id is not null and (
       v_performer <> 'robot'
       or not exists (
         select 1 from public.robot_mission_coverage c
         where c.id = p_owner_coverage_id and c.mission_id = private.service_last_done_mission(r.id))) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'owner_coverage';
  end if;
  v_start := (p_done_on + time '08:00') at time zone 'Europe/Istanbul';
  insert into public.operation (org_id, parcel_id, session_id, kind, performer, performed_by, started_at, area_m2,
    details, notes)
  values (r.org_id, r.parcel_id, r.session_id, t.operation_kind, v_performer, null, v_start, r.area_m2,
    jsonb_build_object('service_request_id', r.id, 'service_request_number', r.number, 'service_code', t.code,
      'by', 'orchados', 'robot_model', (select m.code from public.robot_model m where m.id = r.robot_model_id)),
    nullif(btrim(p_note), ''))
  returning id into v_op;
  update public.session s
  set status = 'captured', started_at = coalesce(s.started_at, v_start), planned_date = p_done_on,
      performer = v_performer
  where s.id = r.session_id;
  update public.service_request x
  set status = 'done', completed_on = p_done_on, operation_id = v_op,
      ops_note = coalesce(nullif(btrim(p_note), ''), x.ops_note), owner_coverage_id = p_owner_coverage_id
  where x.id = r.id
  returning * into r;
  perform private.log_service_event(r, 'scheduled', 'ops', null);
  perform private.audit(r.org_id, (select auth.uid()), 'ops', 'service_request.complete', 'service_request', r.id,
    jsonb_build_object('completed_on', p_done_on, 'operation_id', v_op, 'performer', v_performer,
      'owner_coverage_id', p_owner_coverage_id));
  perform private.enqueue_service_notification('service_completed', r.org_id, r.parcel_id, r.id, r.number,
    p_done_on, '/portal/hizmetler/' || r.id::text);
end;
$$;
comment on function public.ops_complete_service_request(uuid, date, text, public.performer_kind, uuid) is
  'IP15 ops: marks the job done (before and after photos required), writes the operation row with the performer (default robot for mowing); p_owner_coverage_id: a coverage of the last done mission shown to the owner (robot only).';

-- ---------------------------------------------------------------------------
-- 5. Reading
-- ---------------------------------------------------------------------------

-- Ops: the request's last done mission and its newest coverage (coverage
-- columns null while unknown); no row without a done mission.
-- coverage_failed: no coverage, and its computation failed (a coverage_failed
-- event of the mission), not merely an incomplete track.
-- shown_to_owner: the request names a coverage for the owner (set only when
-- completing, and only a coverage of this mission: after done no mission can
-- follow).
create function public.ops_service_coverage(p_request_id uuid)
returns table (
  mission_id uuid,
  coverage_id uuid,
  ratio double precision,
  mowable_area_m2 double precision,
  covered_area_m2 double precision,
  covered_geojson jsonb,
  can_show_owner boolean,
  coverage_failed boolean,
  shown_to_owner boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r public.service_request;
  v_mission uuid;
begin
  r := private.service_request_for_ops(p_request_id);
  v_mission := private.service_last_done_mission(r.id);
  if v_mission is null then
    return;
  end if;
  return query
  select v_mission, c.id, c.ratio, c.mowable_area_m2, c.covered_area_m2,
    extensions.st_asgeojson(c.covered_geom, 8)::jsonb, c.id is not null,
    c.id is null and exists (
      select 1 from public.robot_mission_event e where e.mission_id = v_mission and e.kind = 'coverage_failed'),
    r.owner_coverage_id is not null
  from (select 1) one
  left join lateral (
    select x.* from public.robot_mission_coverage x
    where x.mission_id = v_mission
    order by x.computed_at desc, x.id desc
    limit 1
  ) c on true;
end;
$$;
comment on function public.ops_service_coverage(uuid) is
  'Robot bridge (ops): the request''s last done mission and its newest coverage (ratio, areas, covered area GeoJSON); can_show_owner when a coverage exists; coverage_failed when none exists because its computation failed; shown_to_owner when ops chose a coverage for the owner. No row without a done mission.';

-- Owner: the coverage ops chose to show for a done request of a parcel the
-- caller owns (demo owners too: read-only); else no row. The ratio, the
-- covered area and the boundary it was computed against (the site
-- snapshot's area); no robot, mission or params.
create function public.owner_service_coverage(p_request_id uuid)
returns table (
  ratio double precision,
  covered_geojson jsonb,
  boundary_geojson jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  select c.ratio,
    extensions.st_asgeojson(c.covered_geom, 8)::jsonb,
    (select extensions.st_asgeojson(extensions.st_union(
       extensions.st_setsrid(extensions.st_geomfromgeojson(f -> 'geometry'), 4326)), 8)::jsonb
     from jsonb_array_elements(m.site -> 'features') f
     where f -> 'properties' ->> 'kind' = 'area')
  from public.service_request r
  join public.robot_mission_coverage c on c.id = r.owner_coverage_id
  join public.robot_mission m on m.id = c.mission_id
  where r.id = p_request_id
    and r.status = 'done'
    and r.parcel_id in (select authz.user_parcel_ids('{owner}'));
$$;
comment on function public.owner_service_coverage(uuid) is
  'Robot bridge (owner): for a done request of an owned parcel, the coverage ops chose to show: ratio, covered area and boundary as GeoJSON. Nothing otherwise; never the robot, track or params.';

-- ---------------------------------------------------------------------------
-- 6. robot_ack_action: lock order mission -> command
-- ---------------------------------------------------------------------------

-- As 20261202120150_robot_rpc.sql, except that the command's mission is
-- locked FOR SHARE before the command FOR UPDATE: the same order as
-- robot_finish_order (mission FOR UPDATE, then its pending commands), so the
-- two cannot deadlock.
create or replace function public.robot_ack_action(p_result jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  rb public.robot;
  c public.robot_mission_command;
  v_action uuid := private.robot_json_uuid(p_result -> 'action_id');
  v_mission uuid;
  v_ok boolean;
begin
  perform private.assert_not_demo();
  rb := private.robot_for_caller();
  if not private.robot_json_message(p_result) or v_action is null
     or jsonb_typeof(p_result -> 'ok') is distinct from 'boolean'
     or not private.robot_json_text_ok(p_result -> 'message') then
    raise exception 'invalid_input' using errcode = '22023', detail = 'action_result';
  end if;
  v_ok := (p_result -> 'ok')::boolean;
  select x.mission_id into v_mission from public.robot_mission_command x
  where x.id = v_action and x.robot_id = rb.id;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform 1 from public.robot_mission x where x.id = v_mission for share;
  select * into c from public.robot_mission_command x where x.id = v_action and x.robot_id = rb.id for update;
  if c.status <> 'pending' then
    return;
  end if;
  update public.robot_mission_command x
  set status = case when v_ok then 'ok' else 'failed' end, message = private.robot_json_text(p_result -> 'message'),
    resolved_at = now()
  where x.id = c.id;
  insert into public.robot_mission_event (org_id, mission_id, robot_id, kind, payload)
  values (c.org_id, c.mission_id, c.robot_id, 'command_result', jsonb_strip_nulls(jsonb_build_object(
    'action_id', c.id, 'action', c.action, 'ok', v_ok, 'message', private.robot_json_text(p_result -> 'message'))));
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on function private.utm_srid(extensions.geometry) from public;
revoke all on function private.compute_mission_coverage(uuid, real) from public;
revoke all on function private.service_last_done_mission(uuid) from public;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.ops_complete_service_request(uuid, date, text, public.performer_kind, uuid)',
    'public.ops_service_coverage(uuid)',
    'public.owner_service_coverage(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end;
$$;
