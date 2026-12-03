-- Robot bridge / 5: before the first real robot (docs/veri-modeli.md "Robot
-- köprüsü"; docs/superpowers/specs/2026-12-03-robot-saha-hazirligi-design.md
-- §1, §3, §4).
--
-- 1. private.robot_site: a keep-out is always named Z-<first 8 of the zone
--    id>; the zone's name (free text of the owner or ops) never reaches the
--    robot. The collision rule (a repeat gets (Z-<id>[.<part>]), then the
--    full id) is unchanged.
-- 2. private.robot_try_coverage: a computation cancelled by the caller's
--    statement_timeout (query_canceled, 57014; authenticated has 8 s) is
--    caught like any other failure: a coverage_failed event, the robot's
--    chunk or result succeeds. PL/pgSQL's "when others" does not catch
--    query_canceled; naming it does, and the function then goes on.
-- 3. private.retry_robot_coverage and the pg_cron job robot-coverage-retry
--    (every 10 minutes, as postgres: no statement timeout): one retry per
--    mission whose last coverage failure was 57014. A failed retry writes a
--    coverage_failed event marked "retry": true and is never picked again.
--    public.ops_service_coverage gains coverage_retry_pending: the job will
--    still retry the mission (private.robot_coverage_retry_pending).
-- 4. public.ops_robot_account: ops of the robot's org get the robot's Auth
--    user (for the Edge Function robot-account, reset_password), audited as
--    robot.password_reset.
-- 5. public.ops_find_user_id never returns a robot account (app_metadata.robot
--    or the Auth user of a robot row): invite-user never links one.
--
-- Error codes as 20261106100100_service_layer.sql: forbidden 42501,
-- not_found P0002. No new table.

-- ---------------------------------------------------------------------------
-- 1. Keep-out names
-- ---------------------------------------------------------------------------

-- As 20261202120150_robot_rpc.sql, except that group 4 (keepout) sorts and
-- names by 'Z-' || the first 8 of the zone id instead of the zone's name,
-- and zone_part no longer reads the name at all.
create or replace function private.robot_site(p_parcel_id uuid, p_area_name text, p_tree_radius_m real)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with zone_part as (
    select z.id, z.kind, d.geom, coalesce(d.path[1], 0) as part
    from public.zone z
    cross join lateral extensions.st_dump(z.geom) d
    where z.parcel_id = p_parcel_id
      and z.kind in ('no_go', 'well', 'pool', 'shed', 'entry_point', 'gate')
  ),
  feature as (
    select 1 as grp, 0 as o1, 0 as o2, ''::text as o3, null::uuid as o4, 0 as part,
      'area'::text as kind, p_area_name as base, b.geom, null::real as radius_m, null::text as label
    from (
      select x.geom from public.boundary x
      where x.parcel_id = p_parcel_id and x.owner_approved_at is not null
      order by x.version desc limit 1
    ) b
    union all
    select 2, s.row_no, s.position_no, coalesce(s.suffix, ''), s.id, 0,
      'obstacle', s.code, s.position, p_tree_radius_m, null
    from public.tree t
    join public.slot s on s.id = t.slot_id
    where t.parcel_id = p_parcel_id and t.status = 'active' and s.position is not null
    union all
    select 3, 0, 0, '', z.id, z.part,
      'obstacle', 'Z-' || left(z.id::text, 8), z.geom, 1.0::real, null
    from zone_part z
    where z.kind in ('no_go', 'well', 'pool', 'shed') and extensions.st_geometrytype(z.geom) = 'ST_Point'
    union all
    select 4, 0, 0, 'Z-' || left(z.id::text, 8), z.id, z.part,
      'keepout', 'Z-' || left(z.id::text, 8), z.geom, null, null
    from zone_part z
    where z.kind in ('no_go', 'well', 'pool', 'shed') and extensions.st_geometrytype(z.geom) = 'ST_Polygon'
    union all
    select 5, 0, 0, '', z.id, z.part,
      'poi', 'Z-' || left(z.id::text, 8), z.geom, null, z.kind::text
    from zone_part z
    where z.kind in ('entry_point', 'gate') and extensions.st_geometrytype(z.geom) = 'ST_Point'
  ),
  named1 as (
    select f.*,
      case when row_number() over (partition by f.kind, f.base order by f.grp, f.o1, f.o2, f.o3, f.o4, f.part) = 1
        then f.base
        else f.base || ' (Z-' || left(f.o4::text, 8) || case when f.part > 0 then '.' || f.part else '' end || ')'
      end as name1
    from feature f
  ),
  named as (
    select n.*,
      case when row_number() over (partition by n.kind, n.name1 order by n.grp, n.o1, n.o2, n.o3, n.o4, n.part) = 1
        then n.name1
        else n.base || ' (Z-' || n.o4::text || case when n.part > 0 then '.' || n.part else '' end || ')'
      end as name
    from named1 n
  )
  select jsonb_build_object(
    'type', 'FeatureCollection',
    'features', coalesce(jsonb_agg(
      jsonb_build_object(
        'type', 'Feature',
        'properties', jsonb_strip_nulls(jsonb_build_object(
          'kind', n.kind,
          'name', n.name,
          'radius_m', n.radius_m,
          'label', n.label)),
        'geometry', extensions.st_asgeojson(n.geom, 8)::jsonb)
      order by n.grp, n.o1, n.o2, n.o3, n.o4, n.part), '[]'::jsonb))
  from named n;
$$;
comment on function private.robot_site(uuid, text, real) is
  'Robot bridge: the site file of a parcel for maraba (area = latest approved boundary named p_area_name, tree obstacles, keep-outs and pois named Z-<id>, a repeat suffixed with Z-<id>); no zone or parcel name, no personal data.';

-- ---------------------------------------------------------------------------
-- 2. The try after a chunk or a finish: the timeout too
-- ---------------------------------------------------------------------------

-- As 20261202120200_robot_coverage.sql, except that query_canceled (57014,
-- the caller's statement_timeout) is caught as well: the robot's call
-- succeeds and private.retry_robot_coverage computes it later without a
-- timeout.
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
    -- "others" does not include query_canceled.
    when query_canceled or others then
      raise warning 'robot coverage of mission % failed: % (%)', p_mission_id, sqlerrm, sqlstate;
      insert into public.robot_mission_event (org_id, mission_id, robot_id, kind, payload)
      values (m.org_id, m.id, m.robot_id, 'coverage_failed',
        jsonb_build_object('sqlstate', sqlstate, 'method_version', 'coverage-v1'));
      return null;
  end;
end;
$$;
comment on function private.robot_try_coverage(uuid) is
  'Robot bridge: computes the coverage (coverage-v1, default params) of a closed mission once its track is complete; returns its id or null. A failed computation, a statement timeout (57014) included, is a coverage_failed event (SQLSTATE only), not an error.';

-- ---------------------------------------------------------------------------
-- 3. The retry after a timeout
-- ---------------------------------------------------------------------------

-- The job reads the coverage_failed events only.
create index robot_mission_event_coverage_failed_idx on public.robot_mission_event (mission_id)
where kind = 'coverage_failed';

-- Whether the job will still retry a mission: closed, with a complete track
-- (compute_mission_coverage's own conditions: last_chunk_seq >= 0, chunks
-- 0..last_chunk_seq present, work width known), no coverage, its last
-- coverage failure a timeout (57014), and no failure marked retry.
create function private.robot_coverage_retry_pending(p_mission_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((
    select not private.robot_mission_open(x.status)
      and x.last_chunk_seq >= 0
      and x.work_width_m is not null
      and (select count(*) from public.robot_track_chunk c
           where c.mission_id = x.id and c.chunk_seq <= x.last_chunk_seq) = x.last_chunk_seq + 1
      and not exists (select 1 from public.robot_mission_coverage c where c.mission_id = x.id)
      and (select e.payload ->> 'sqlstate' from public.robot_mission_event e
           where e.mission_id = x.id and e.kind = 'coverage_failed'
           order by e.id desc limit 1) is not distinct from '57014'
      and not exists (
        select 1 from public.robot_mission_event e
        where e.mission_id = x.id and e.kind = 'coverage_failed' and e.payload ? 'retry')
    from public.robot_mission x
    where x.id = p_mission_id), false);
$$;
comment on function private.robot_coverage_retry_pending(uuid) is
  'Robot bridge: whether private.retry_robot_coverage will still retry the coverage of this mission (closed, complete track, no coverage, last coverage failure 57014, no failed retry).';

revoke all on function private.robot_coverage_retry_pending(uuid) from public;

-- One retry per mission, oldest finish first: a mission
-- private.robot_coverage_retry_pending names. The computation runs as the
-- caller (pg_cron: postgres, no statement timeout). When it raises (a cancel included) or still yields nothing, a
-- coverage_failed event marked "retry": true (with the SQLSTATE when it
-- raised) ends the retries: the job never picks the mission again. Returns
-- the number of missions retried.
create function private.retry_robot_coverage()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.robot_mission;
  v_id uuid;
  v_state text;
  v_n integer := 0;
begin
  for m in
    select x.* from public.robot_mission x
    where x.id in (select e.mission_id from public.robot_mission_event e where e.kind = 'coverage_failed')
      and private.robot_coverage_retry_pending(x.id)
    order by x.finished_at, x.id
  loop
    v_n := v_n + 1;
    v_id := null;
    v_state := null;
    begin
      v_id := private.compute_mission_coverage(m.id);
    exception
      when query_canceled or others then
        v_state := sqlstate;
        raise warning 'robot coverage retry of mission % failed: % (%)', m.id, sqlerrm, sqlstate;
    end;
    if v_id is null then
      insert into public.robot_mission_event (org_id, mission_id, robot_id, kind, payload)
      values (m.org_id, m.id, m.robot_id, 'coverage_failed', jsonb_strip_nulls(
        jsonb_build_object('sqlstate', v_state, 'method_version', 'coverage-v1', 'retry', true)));
    end if;
  end loop;
  return v_n;
end;
$$;
comment on function private.retry_robot_coverage() is
  'Robot bridge (pg_cron robot-coverage-retry): computes once more, without a statement timeout, the coverage of closed missions with a complete track whose last coverage failure was a timeout (57014); a failed retry is a coverage_failed event marked retry, never retried again. Returns the number of missions retried.';

revoke all on function private.retry_robot_coverage() from public;

select cron.schedule('robot-coverage-retry', '*/10 * * * *', 'select private.retry_robot_coverage()');

-- As 20261202120200_robot_coverage.sql, plus coverage_retry_pending: the
-- computation timed out and the job will retry it (ops are told to wait
-- before completing the job instead of reporting a failure). A new output
-- column: drop and create, grants as before.
drop function public.ops_service_coverage(uuid);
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
  shown_to_owner boolean,
  coverage_retry_pending boolean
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
    r.owner_coverage_id is not null,
    private.robot_coverage_retry_pending(v_mission)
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
  'Robot bridge (ops): the request''s last done mission and its newest coverage (ratio, areas, covered area GeoJSON); can_show_owner when a coverage exists; coverage_failed when none exists because its computation failed; coverage_retry_pending when that failure was a timeout the job robot-coverage-retry will still retry; shown_to_owner when ops chose a coverage for the owner. No row without a done mission.';

revoke all on function public.ops_service_coverage(uuid) from public, anon;
grant execute on function public.ops_service_coverage(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. The robot's account, for ops
-- ---------------------------------------------------------------------------

-- The Edge Function robot-account (reset_password) calls it with the caller's
-- JWT before it sets a new password with the service role: the decision and
-- the audit stay here. The audit row records the request; the password
-- itself never reaches the database.
create function public.ops_robot_account(p_robot_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.robot;
begin
  perform private.assert_not_demo();
  select * into r from public.robot x where x.id = p_robot_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.require_ops(r.org_id);
  perform private.audit(r.org_id, (select auth.uid()), 'ops', 'robot.password_reset', 'robot', r.id, '{}');
  return r.auth_user_id;
end;
$$;
comment on function public.ops_robot_account(uuid) is
  'Robot bridge: ops of the robot''s org get its Auth user id to reset its password (Edge Function robot-account); audited as robot.password_reset. not_found for an unknown robot, forbidden otherwise.';

-- authenticated only: the caller is ops (auth.uid()); the service role has no user.
revoke all on function public.ops_robot_account(uuid) from public, anon, service_role;
grant execute on function public.ops_robot_account(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Lookups never return a robot account
-- ---------------------------------------------------------------------------

-- As 20261101120200_demo_account_lockdown.sql, plus: an account made for a
-- robot (app_metadata.robot, Edge Function robot-account) or registered as
-- one (the seed's robot@example.com) is never found, so invite-user never
-- links it to an owner's or viewer's parcels.
create or replace function public.ops_find_user_id(p_org_id uuid, p_email text default null, p_phone text default null)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_org_id is null or p_org_id not in (select authz.user_org_ids('{ops}')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if nullif(btrim(p_email), '') is not null then
    select u.id into v_id from auth.users u
    where lower(u.email) = lower(btrim(p_email))
      and coalesce(u.raw_app_meta_data ->> 'signup', '') <> 'self'
      and coalesce(u.raw_app_meta_data ->> 'demo', '') <> 'true'
      and coalesce(u.raw_app_meta_data ->> 'robot', '') <> 'true'
      and not exists (select 1 from public.robot r where r.auth_user_id = u.id);
  elsif nullif(btrim(p_phone), '') is not null then
    -- Auth stores phone numbers without the leading +.
    select u.id into v_id from auth.users u
    where u.phone = ltrim(btrim(p_phone), '+')
      and u.phone_confirmed_at is not null
      and coalesce(u.raw_app_meta_data ->> 'demo', '') <> 'true'
      and coalesce(u.raw_app_meta_data ->> 'robot', '') <> 'true'
      and not exists (select 1 from public.robot r where r.auth_user_id = u.id)
      and (
        coalesce(u.raw_app_meta_data ->> 'signup', '') <> 'self'
        or exists (
          select 1 from private.customer_signup s
          where s.user_id = u.id and s.completed_at is not null
        )
      );
  end if;
  return v_id;
end;
$$;
