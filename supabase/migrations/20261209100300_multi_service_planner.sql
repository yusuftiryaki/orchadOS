-- Multi-service robot fleet, 3/3: dispatch, robot results, the planner's
-- input and output (docs/superpowers/specs/2026-12-03-coklu-hizmet-design.md
-- §5.4–5.8; docs/veri-modeli.md "Çok hizmetli filo"; docs/arayuzler.md "Robot
-- görev protokolü").
--
-- 1. private.robot_dispatch: any robot service; the robot needs the service's
--    attachment; the mission by work mode (private.robot_mission_body):
--    coverage (spraying adds its prescription, tank and refill point, and goes
--    out only with an approved, valid prescription and today's tanks
--    prepared), per_tree (the parcel's placed trees in rows, excluded rows
--    left out, radius and depth from the request or the attachment), rental
--    (entry, window, remote control, the warning 15 minutes before the end).
-- 2. robot_finish_order takes the type's result (robot_mission.result):
--    coverage {applied_mix_l, refills}, per_tree {trees: [{id, done, reason}]}
--    (required when done), rental {remote_min, distance_m, stops}. A done
--    spraying writes its application record and its tanks become used.
--    Coverage is computed for coverage missions only.
-- 3. The planner (planner-v2): fleet_planner_claim gives every robot service
--    (work mode, activity, capabilities with rates and attachments, trees,
--    rental window, spraying facts, stations' storage, robots' attachments,
--    the parcels' pre-harvest and re-entry windows; a `charging` refusal stays
--    out of downToday and comes as `charging` as in
--    20261208100200_robot_evening_dock.sql); fleet_planner_apply
--    disposes of overnight mixes, carries today's tanks to the job's new
--    robot or disposes of them, commits a rental after the nightly run, and
--    tells the owner "robot sağlanamadı" for a committed rental without a
--    robot (never "ertelendi"). New warning codes. A rental's day never
--    moves (ops_move_plan_assignment). A cancelled spraying disposes of its
--    mix (at our cost when ops cancelled).
-- 4. Reading: service_job_record (owner and staff: the application record,
--    the rental record, the trees done and skipped), ops_parcel_reentry (re-
--    entry and pre-harvest windows for the visit planning screen).
--
-- Error codes as before; robot_dispatch also invalid_input prescription,
-- preparation, attachment, trees; robot_finish_order invalid_input result.

-- ---------------------------------------------------------------------------
-- 1. Missions' results and the warning codes
-- ---------------------------------------------------------------------------

alter table public.robot_mission add column result jsonb check (result is null or jsonb_typeof(result) = 'object');
comment on column public.robot_mission.result is
  'Multi-service fleet: the order_result''s result of the mission''s type (coverage, per_tree, rental).';

alter table public.plan_warning drop constraint plan_warning_code_check;
alter table public.plan_warning add constraint plan_warning_code_check check (code in (
  'no_capable_robot', 'out_of_range', 'no_boundary', 'no_price', 'deadline_missed', 'weather',
  'weather_unknown', 'capacity',
  'robot_paused', 'robot_offline', 'robot_rejected', 'robot_no_station', 'dispatch_failed',
  -- Multi-service fleet (planner-v2).
  'no_prescription', 'no_product', 'no_trees', 'phi_conflict', 'no_attachment', 'prep_missing'));

-- ---------------------------------------------------------------------------
-- 2. Trees of a per-tree job
-- ---------------------------------------------------------------------------

-- The placed active trees of a parcel without the request's excluded rows,
-- in visiting order: row by row, every other row backwards (a snake).
create function private.service_trees(p_parcel_id uuid, p_params jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', s.code,
      'lat', round(extensions.st_y(s.position)::numeric, 8), 'lon', round(extensions.st_x(s.position)::numeric, 8))
    order by s.row_no, case when s.row_no % 2 = 0 then -s.position_no else s.position_no end,
      case when s.row_no % 2 = 0 then coalesce(s.suffix, '') end desc, coalesce(s.suffix, '')), '[]'::jsonb)
  from public.tree t
  join public.slot s on s.id = t.slot_id
  where t.parcel_id = p_parcel_id and t.status = 'active' and s.position is not null
    and not (s.row_no in (select (e #>> '{}')::integer from jsonb_array_elements(
      case when jsonb_typeof(p_params -> 'excluded_rows') = 'array' then p_params -> 'excluded_rows' else '[]' end) e));
$$;

create function private.service_tree_count(p_parcel_id uuid, p_params jsonb)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_array_length(private.service_trees(p_parcel_id, p_params));
$$;

-- ---------------------------------------------------------------------------
-- 3. The mission by work mode
-- ---------------------------------------------------------------------------

create function private.robot_mission_body(
  r public.service_request,
  t public.service_type,
  rb public.robot,
  p_boundary_id uuid,
  p_angle_deg real
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  x public.prescription;
  v_params jsonb := case when p_angle_deg is null then '{}'::jsonb else jsonb_build_object('angle_deg', p_angle_deg) end;
  v_today date := private.istanbul_today();
  v_tank numeric;
  v_tanks integer;
  v_prepared integer;
  v_fill extensions.geometry;
  v_defaults jsonb;
  v_trees jsonb;
  v_entry extensions.geometry;
begin
  if t.work_mode = 'per_tree' then
    v_trees := private.service_trees(r.parcel_id, r.params);
    if jsonb_array_length(v_trees) = 0 then
      raise exception 'invalid_input' using errcode = '22023', detail = 'trees';
    end if;
    select m.defaults into v_defaults from public.attachment_model m where m.id = private.robot_attachment_model(rb.id);
    return jsonb_build_object('type', 'per_tree', 'area', r.number, 'trees', v_trees,
      'params', jsonb_strip_nulls(jsonb_build_object(
        'radius_m', coalesce(r.params -> 'radius_m', v_defaults -> 'radius_m'),
        'depth_cm', coalesce(r.params -> 'depth_cm', v_defaults -> 'depth_cm'))));
  end if;
  if t.work_mode = 'hourly_rental' then
    -- The parcel's entry point, else a point inside its boundary.
    select z.geom into v_entry from public.zone z
    where z.parcel_id = r.parcel_id and z.kind = 'entry_point' and extensions.st_geometrytype(z.geom) = 'ST_Point'
    order by z.id limit 1;
    if v_entry is null then
      select extensions.st_pointonsurface(b.geom) into v_entry from public.boundary b where b.id = p_boundary_id;
    end if;
    return jsonb_build_object('type', 'rental', 'area', r.number,
      'entry', jsonb_build_object('lat', round(extensions.st_y(v_entry)::numeric, 8),
        'lon', round(extensions.st_x(v_entry)::numeric, 8)),
      'window_start', to_char(r.rental_start at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'window_end', to_char(r.rental_end at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'remote_control', true, 'warn_before_end_min', 15);
  end if;
  if t.operation_kind = 'spraying' then
    -- Never out without an approved, valid prescription and its tanks.
    select * into x from public.prescription y where y.id = r.prescription_id;
    if not found or x.status <> 'approved' or x.prescribed_on + x.valid_days < v_today then
      raise exception 'invalid_input' using errcode = '22023', detail = 'prescription';
    end if;
    v_tank := private.robot_tank_l(rb.id);
    if v_tank is null then
      raise exception 'invalid_input' using errcode = '22023', detail = 'attachment';
    end if;
    select max(k.tanks) into v_tanks from private.spray_tanks(r.area_m2, x.dose_per_donum, x.water_l_per_donum, v_tank) k;
    -- Today's tanks (a later day's in the fake fleet's simulated days; the
    -- planner disposes of yesterday's).
    select count(*) into v_prepared from public.spray_preparation p
    where p.service_request_id = r.id and p.robot_id = rb.id and p.day >= v_today and p.status = 'prepared';
    if v_tanks is null or v_prepared < v_tanks then
      raise exception 'invalid_input' using errcode = '22023', detail = 'preparation';
    end if;
    select coalesce(s.fill_point, s.location) into v_fill from public.station s where s.id = rb.home_station_id;
    v_params := v_params || jsonb_build_object('spray', jsonb_strip_nulls(jsonb_build_object(
      'product', x.product_name, 'registration_no', x.registration_no,
      'dose_per_donum', x.dose_per_donum, 'dose_unit', x.dose_unit, 'water_l_per_donum', x.water_l_per_donum,
      'tank_l', v_tank, 'tanks', v_tanks,
      'refill_at', case when v_fill is not null then jsonb_build_object(
        'lat', round(extensions.st_y(v_fill)::numeric, 8), 'lon', round(extensions.st_x(v_fill)::numeric, 8)) end)));
  end if;
  return jsonb_build_object('type', 'coverage', 'area', r.number, 'params', v_params);
end;
$$;
comment on function private.robot_mission_body(public.service_request, public.service_type, public.robot, uuid, real) is
  'Multi-service fleet: the mission of an order by the service''s work mode (coverage with spraying''s parameters, per_tree, rental).';

create or replace function private.robot_dispatch(
  p_request_id uuid,
  p_robot_id uuid,
  p_tree_radius_m real,
  p_angle_deg real,
  p_actor uuid,
  p_actor_role text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.service_request;
  t public.service_type;
  rb public.robot;
  v_boundary uuid;
  v_unplaced boolean;
  v_site jsonb;
  v_mission jsonb;
  v_id uuid;
  v_constraint text;
begin
  select * into r from public.service_request x where x.id = p_request_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if r.status <> 'scheduled' then
    raise exception 'invalid_status' using errcode = 'P0001';
  end if;
  select * into t from public.service_type x where x.id = r.service_type_id;
  -- A robot service: some model can do it (mowing first; multi-service).
  if t.operation_kind <> 'mowing'
     and not exists (select 1 from public.service_type_robot_model sm where sm.service_type_id = t.id) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'service_type';
  end if;
  -- One answer for unknown, foreign, inactive and unable robots, and for a
  -- robot of another model than the request's.
  select * into rb from public.robot x where x.id = p_robot_id for share;
  if not found or rb.org_id <> r.org_id or not rb.active
     or not exists (
       select 1 from public.service_type_robot_model sm
       where sm.service_type_id = t.id and sm.robot_model_id = rb.robot_model_id
         and (sm.attachment_model_id is null
              or sm.attachment_model_id is not distinct from private.robot_attachment_model(rb.id))
     )
     or (r.robot_model_id is not null and r.robot_model_id <> rb.robot_model_id) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'robot';
  end if;
  if p_tree_radius_m is null or not (p_tree_radius_m between 0.1::real and 3::real) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'tree_radius';
  end if;
  if p_angle_deg is not null and not (p_angle_deg between 0::real and 360::real) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'angle_deg';
  end if;
  select b.id,
    exists (
      select 1 from public.tree x join public.slot s on s.id = x.slot_id
      where x.parcel_id = r.parcel_id and x.status = 'active' and s.position is null),
    private.robot_site(r.parcel_id, r.number, p_tree_radius_m)
  into v_boundary, v_unplaced, v_site
  from (
    select x.id from public.boundary x
    where x.parcel_id = r.parcel_id and x.owner_approved_at is not null
    order by x.version desc limit 1
  ) b;
  if v_boundary is null then
    raise exception 'invalid_input' using errcode = '22023', detail = 'boundary';
  end if;
  if v_unplaced then
    raise exception 'invalid_input' using errcode = '22023', detail = 'tree_positions';
  end if;
  if exists (
    select 1 from public.robot_mission m
    where m.robot_id = rb.id and m.status in ('dispatched', 'accepted', 'running', 'paused')
  ) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'robot_busy';
  end if;
  if exists (
    select 1 from public.robot_mission m
    where m.service_request_id = r.id and m.status in ('dispatched', 'accepted', 'running', 'paused')
  ) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'request_busy';
  end if;

  -- The mission by the service's work mode (spraying's prerequisites too).
  v_mission := private.robot_mission_body(r, t, rb, v_boundary, p_angle_deg);
  begin
    insert into public.robot_mission (org_id, robot_id, service_request_id, session_id, parcel_id, boundary_id,
      site, mission, dispatched_by)
    values (r.org_id, rb.id, r.id, r.session_id, r.parcel_id, v_boundary, v_site, v_mission, p_actor)
    returning id into v_id;
  exception
    when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint = 'robot_mission_one_open_per_robot' then
        raise exception 'invalid_input' using errcode = '22023', detail = 'robot_busy';
      elsif v_constraint = 'robot_mission_one_open_per_request' then
        raise exception 'invalid_input' using errcode = '22023', detail = 'request_busy';
      end if;
      raise;
  end;

  insert into public.robot_mission_event (org_id, mission_id, robot_id, kind, payload)
  values (r.org_id, v_id, rb.id, 'dispatched',
    jsonb_strip_nulls(jsonb_build_object('boundary_id', v_boundary, 'tree_radius_m', p_tree_radius_m,
      'angle_deg', p_angle_deg, 'by', case when p_actor is null then 'planner' end)));
  perform private.audit(r.org_id, p_actor, p_actor_role, 'robot_mission.dispatch', 'robot_mission', v_id,
    jsonb_strip_nulls(jsonb_build_object('service_request_id', r.id, 'robot_id', rb.id, 'boundary_id', v_boundary,
      'tree_radius_m', p_tree_radius_m, 'angle_deg', p_angle_deg)));
  perform private.robot_broadcast(rb.id, 'order_available', jsonb_build_object('order_id', v_id));
  return v_id;
end;
$$;


-- ---------------------------------------------------------------------------
-- 4. Results
-- ---------------------------------------------------------------------------

-- A result fits the mission's type: per_tree's trees are the mission's (and
-- required when done), numbers are numbers.
create function private.robot_result_ok(m public.robot_mission, p_outcome text, p_result jsonb)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
declare
  v_type text := m.mission ->> 'type';
  e jsonb;
  k text;
  v_ids text[];
  v_seen text[] := '{}';
begin
  if p_result is null then
    return v_type <> 'per_tree' or p_outcome <> 'done';
  end if;
  if v_type = 'per_tree' then
    if jsonb_typeof(p_result -> 'trees') is distinct from 'array' then
      return false;
    end if;
    v_ids := array(select x ->> 'id' from jsonb_array_elements(m.mission -> 'trees') x);
    for e in select * from jsonb_array_elements(p_result -> 'trees') loop
      if jsonb_typeof(e) <> 'object' or not (e ->> 'id' = any (v_ids)) or e ->> 'id' = any (v_seen)
         or jsonb_typeof(e -> 'done') is distinct from 'boolean'
         or (e ? 'reason' and (jsonb_typeof(e -> 'reason') <> 'string' or length(e ->> 'reason') > 60)) then
        return false;
      end if;
      v_seen := v_seen || (e ->> 'id');
    end loop;
    return true;
  end if;
  foreach k in array case v_type when 'rental' then array['remote_min', 'distance_m', 'stops']
                                  else array['applied_mix_l', 'refills'] end loop
    if p_result ? k and (jsonb_typeof(p_result -> k) <> 'number' or (p_result ->> k)::numeric < 0
                         or (p_result ->> k)::numeric > 1000000) then
      return false;
    end if;
  end loop;
  return true;
end;
$$;

-- The weather of a job's hours: the forecast run's steps from six hours
-- before the start to the end, as work_forecast had them.
create function private.job_weather(p_parcel_id uuid, p_start timestamptz, p_end timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select jsonb_strip_nulls(jsonb_build_object('source', c -> 'source', 'issued_at', c -> 'issued_at',
      'steps', (select coalesce(jsonb_agg(st order by st ->> 'at'), '[]'::jsonb) from jsonb_array_elements(c -> 'steps') st
                where (st ->> 'at')::timestamptz between p_start - interval '6 hours' and p_end)))
    from (select (q.p -> 'cells') -> (q.p -> 'parcels' -> 0 ->> 'cell') as c
          from (select private.work_forecast_payload(array[p_parcel_id], p_end) as p) q) z
    where z.c is not null and jsonb_typeof(z.c) = 'object'), jsonb_build_object('missing', true));
$$;

-- A done spraying: its application record (never changed) and its tanks
-- used. Nothing for other missions or when written already.
create function private.spray_record_application(p_mission_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.robot_mission;
  r public.service_request;
  x public.prescription;
  v_product numeric;
  v_water numeric;
  v_start timestamptz;
  v_id uuid;
begin
  select * into m from public.robot_mission y where y.id = p_mission_id;
  if not found or m.mission ->> 'type' <> 'coverage' or not (m.mission -> 'params' ? 'spray')
     or not (m.status = 'done' or (m.status in ('failed', 'aborted')
                                   and coalesce((m.result ->> 'applied_mix_l')::numeric, 0) > 0)) then
    return null;
  end if;
  select * into r from public.service_request y where y.id = m.service_request_id;
  select * into x from public.prescription y where y.id = r.prescription_id;
  if not found then
    return null;
  end if;
  select coalesce(sum(p.product_qty), 0), coalesce(sum(p.water_l), 0) into v_product, v_water
  from public.spray_preparation p
  where p.service_request_id = r.id and p.robot_id = m.robot_id and p.status = 'prepared';
  update public.spray_preparation p set status = 'used', ended_at = now(), end_reason = 'applied'
  where p.service_request_id = r.id and p.robot_id = m.robot_id and p.status = 'prepared';
  v_start := coalesce(m.accepted_at, m.dispatched_at);
  insert into public.spray_application (org_id, parcel_id, service_request_id, prescription_id, mission_id, robot_id,
    product_name, registration_no, product_qty, product_unit, mix_l, area_m2, started_at, finished_at, weather,
    phi_days, rei_hours)
  values (r.org_id, r.parcel_id, r.id, x.id, m.id, m.robot_id, x.product_name, x.registration_no, v_product,
    x.dose_unit, coalesce((m.result ->> 'applied_mix_l')::numeric, v_water), r.area_m2, v_start,
    greatest(v_start, coalesce(m.finished_at, now())),
    private.job_weather(r.parcel_id, v_start, greatest(v_start, coalesce(m.finished_at, now()))),
    x.phi_days, x.rei_hours)
  on conflict (mission_id) do nothing
  returning id into v_id;
  return v_id;
end;
$$;
comment on function private.spray_record_application(uuid) is
  'Multi-service fleet: the application record of a done spraying mission (prescription, product of its tanks, mix, area, times, weather); its tanks become used.';

create or replace function public.robot_finish_order(p_result jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  rb public.robot;
  m public.robot_mission;
  v_order uuid := private.robot_json_uuid(p_result -> 'order_id');
  v_last bigint := private.robot_json_int(p_result -> 'last_chunk_seq');
  v_outcome text := p_result ->> 'outcome';
  v_result jsonb := case when jsonb_typeof(p_result -> 'result') = 'object' then p_result -> 'result' end;
begin
  perform private.assert_not_demo();
  rb := private.robot_for_caller();
  if not private.robot_json_message(p_result) or v_order is null
     or jsonb_typeof(p_result -> 'outcome') is distinct from 'string'
     or v_outcome not in ('done', 'failed', 'aborted')
     or v_last is null or v_last not between -1 and 2147483647
     or not private.robot_json_text_ok(p_result -> 'message')
     or (p_result ? 'result' and jsonb_typeof(p_result -> 'result') not in ('object', 'null')) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'result';
  end if;
  select * into m from public.robot_mission x where x.id = v_order and x.robot_id = rb.id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if not private.robot_mission_open(m.status) then
    if m.status::text = v_outcome then
      return;
    end if;
    raise exception 'invalid_status' using errcode = 'P0001';
  end if;
  -- The result of the mission's type (multi-service, docs/arayuzler.md).
  if not private.robot_result_ok(m, v_outcome, v_result) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'result';
  end if;
  update public.robot_mission x
  set status = v_outcome::public.robot_mission_status, reason = private.robot_json_text(p_result -> 'message'),
    last_chunk_seq = v_last, finished_at = now(), result = v_result
  where x.id = m.id;
  insert into public.robot_mission_event (org_id, mission_id, robot_id, kind, payload)
  values (m.org_id, m.id, m.robot_id, 'finished', jsonb_strip_nulls(jsonb_build_object(
    'outcome', v_outcome, 'last_chunk_seq', v_last, 'message', private.robot_json_text(p_result -> 'message'))));
  perform private.robot_close_pending_commands(m);
  -- Locking contract: callers hold a lock on the mission row (here FOR
  -- UPDATE, taken above; robot_append_track FOR SHARE); the coverage
  -- migration must re-read the chunks in a new statement.
  perform private.robot_try_coverage(m.id);
  -- A done spraying, or one that stopped after spraying some of its mix.
  perform private.spray_record_application(m.id);
end;
$$;


-- Coverage only for coverage missions (as 20261205100000_robot_field_readiness.sql).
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
  if not found or private.robot_mission_open(m.status) or coalesce(m.mission ->> 'type', 'coverage') <> 'coverage' then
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

-- ---------------------------------------------------------------------------
-- 5. The planner
-- ---------------------------------------------------------------------------

create or replace function private.fleet_request_days(r public.service_request, out earliest date, out deadline date)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  t public.service_type;
  v_created date := (r.created_at at time zone 'Europe/Istanbul')::date;
  v_species text;
begin
  -- An hourly rental: its own day only (the window never moves).
  if r.rental_start is not null then
    earliest := (r.rental_start at time zone 'Europe/Istanbul')::date;
    deadline := earliest;
    return;
  end if;
  earliest := v_created + case when r.early_performance_requested then 1 else 15 end;
  if r.preferred_window = 'asap' then
    deadline := earliest + 2;
  elsif r.preferred_window = 'within_2_weeks' then
    deadline := earliest + 13;
  elsif r.preferred_window = 'within_month' then
    deadline := earliest + 29;
  else
    select * into t from public.service_type x where x.id = r.service_type_id;
    select p.species into v_species from public.parcel p where p.id = r.parcel_id;
    t := private.service_type_for_species(t, v_species);
    deadline := greatest(earliest, private.service_season_end(t, private.service_season_start(t, earliest)));
  end if;
end;
$$;


create or replace function private.fleet_commit(p_assignment_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.plan_assignment;
  r public.service_request;
  t public.service_type;
  v_from public.service_request_status;
  v_session uuid;
  v_old date;
begin
  select * into a from public.plan_assignment x where x.id = p_assignment_id for update;
  if not found or a.status <> 'proposed' or a.robot_id is null then
    return false;
  end if;
  select * into r from public.service_request x where x.id = a.service_request_id for update;
  if r.status not in ('requested', 'scheduled') or coalesce(r.quote_total_kurus, r.estimate_total_kurus) is null then
    return false;
  end if;
  select * into t from public.service_type x where x.id = r.service_type_id;
  -- Spraying commits only with an approved prescription (the engine checks
  -- validity and product; this is the last guard).
  if t.operation_kind = 'spraying' and not exists (
    select 1 from public.prescription x
    where x.id = r.prescription_id and x.status = 'approved'
      and x.prescribed_on + x.valid_days >= a.start_day + a.day_count - 1
      and (select coalesce(sum(private.chemical_balance(k.id)), 0) from public.chemical_stock k
           join public.robot rb on rb.id = a.robot_id and rb.home_station_id = k.station_id
           where k.service_request_id = r.id and k.prescription_id = x.id)
          >= round(x.dose_per_donum * r.area_m2 / 1000, 2)
  ) then
    return false;
  end if;
  v_from := r.status;
  v_old := r.scheduled_date;
  v_session := r.session_id;
  if v_session is null then
    insert into public.session (org_id, parcel_id, kind, performer, status, planned_date, notes)
    values (r.org_id, r.parcel_id,
      case t.operation_kind when 'mowing' then 'mowing' when 'tillage' then 'tillage' when 'spraying' then 'spraying'
        else 'manual_entry' end::public.session_kind,
      private.service_default_performer(t.operation_kind), 'planned', a.start_day, 'Hizmet işi ' || r.number)
    returning id into v_session;
  else
    update public.session s set planned_date = a.start_day where s.id = v_session;
  end if;
  update public.service_request x
  set status = 'scheduled', scheduled_date = a.start_day, session_id = v_session,
      quote_total_kurus = coalesce(x.quote_total_kurus, x.estimate_total_kurus)
  where x.id = r.id
  returning * into r;
  update public.plan_assignment x set status = 'committed', committed_at = now() where x.id = a.id;
  perform private.log_service_event(r, v_from, 'system',
    case when v_from = 'scheduled' then 'Tarih değişti: ' || to_char(a.start_day, 'YYYY-MM-DD') end);
  perform private.audit(r.org_id, null, 'system', 'service_request.schedule', 'service_request', r.id,
    jsonb_build_object('from', v_from, 'scheduled_date', a.start_day, 'days', a.day_count,
      'quote_total_kurus', r.quote_total_kurus, 'by', 'planner', 'plan_assignment_id', a.id));
  if v_from <> 'scheduled' then
    perform private.enqueue_service_scheduled(r, a.start_day, a.day_count, r.id);
  elsif a.start_day is distinct from v_old then
    perform private.enqueue_service_scheduled(r, a.start_day, a.day_count, gen_random_uuid());
  end if;
  return true;
end;
$$;


-- Pre-harvest and re-entry windows per parcel (planner-v2 sprayWindows): a
-- committed or dispatched spraying's planned end, a done one's real end.
create function private.fleet_spray_windows(p_org_id uuid, p_now timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with w as (
    select a.parcel_id, a.service_request_id, (a.slots -> -1 ->> 'end')::timestamptz as ends, x.phi_days, x.rei_hours
    from public.plan_assignment a
    join public.service_request r on r.id = a.service_request_id
    join public.prescription x on x.id = r.prescription_id
    where a.org_id = p_org_id and a.status in ('committed', 'dispatched') and a.slots is not null
      and jsonb_array_length(a.slots) > 0
      and not exists (select 1 from public.spray_application s where s.service_request_id = r.id)
    union all
    select s.parcel_id, s.service_request_id, s.finished_at, s.phi_days, s.rei_hours
    from public.spray_application s where s.org_id = p_org_id
    union all
    -- A spraying that went out and stopped without a record: it may have
    -- sprayed; its intervals run from when it stopped (or now while open).
    select m.parcel_id, m.service_request_id, coalesce(m.finished_at, p_now), x.phi_days, x.rei_hours
    from public.robot_mission m
    join public.service_request r on r.id = m.service_request_id
    join public.prescription x on x.id = r.prescription_id
    where m.org_id = p_org_id and m.mission -> 'params' ? 'spray' and m.accepted_at is not null
      and m.status in ('running', 'paused', 'failed', 'aborted')
      and not exists (select 1 from public.spray_application s where s.mission_id = m.id)
  )
  select coalesce(jsonb_object_agg(g.parcel_id, g.windows), '{}'::jsonb)
  from (
    select w.parcel_id, jsonb_agg(jsonb_build_object('requestId', w.service_request_id,
      'end', to_char(w.ends at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'phiDays', w.phi_days,
      'reiHours', w.rei_hours) order by w.ends) as windows
    from w
    where w.ends + greatest(w.phi_days * interval '1 day', w.rei_hours * interval '1 hour') > p_now
    group by w.parcel_id
  ) g;
$$;

-- A committed rental lost its robot (or a spraying's interval now covers it):
-- the owner hears "robot sağlanamadı" once per day told (no charge; ops
-- offers a new time). Returns the day told.
create function private.fleet_unavailable_notice(r public.service_request)
returns date
language plpgsql
security definer
set search_path = ''
as $$
begin
  if r.status <> 'scheduled' or r.scheduled_date is null then
    return null;
  end if;
  if exists (select 1 from public.plan_assignment a
             where a.service_request_id = r.id and a.postponed_from = r.scheduled_date) then
    return r.scheduled_date;
  end if;
  perform private.enqueue_service_notification('service_unavailable', r.org_id, r.parcel_id, gen_random_uuid(),
    r.number, r.scheduled_date, '/portal/hizmetler/' || r.id::text);
  perform private.log_service_event(r, r.status, 'system', 'Robot sağlanamadı');
  return r.scheduled_date;
end;
$$;

-- Today's prepared tanks follow their job: to the robot it is on now (a
-- move the same day, recorded), or disposed of when it is not today's any
-- more (at our cost).
create function private.fleet_spray_follow(p_org_id uuid, p_today date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request uuid;
  a public.plan_assignment;
  v_moved integer;
begin
  for v_request in
    select distinct y.service_request_id from public.spray_preparation y
    where y.org_id = p_org_id and y.status = 'prepared' and y.day = p_today
  loop
    select * into a from public.plan_assignment y
    where y.service_request_id = v_request and y.status in ('committed', 'dispatched') and y.robot_id is not null
      and y.start_day <= p_today and y.start_day + y.day_count > p_today;
    if found then
      update public.spray_preparation y set robot_id = a.robot_id
      where y.service_request_id = v_request and y.status = 'prepared' and y.day = p_today and y.robot_id <> a.robot_id;
      get diagnostics v_moved = row_count;
      if v_moved > 0 then
        perform private.audit(p_org_id, null, 'system', 'spray_preparation.transfer', 'spray_preparation', a.id,
          jsonb_build_object('service_request_id', v_request, 'robot_id', a.robot_id, 'tanks', v_moved));
      end if;
    elsif not exists (select 1 from public.robot_mission y
                      where y.service_request_id = v_request
                        and y.status in ('dispatched', 'accepted', 'running', 'paused')) then
      perform private.spray_dispose_mixes(v_request, 'not_today', true);
    end if;
  end loop;
end;
$$;

create or replace function public.fleet_planner_claim(p_org_id uuid, p_trigger text default 'tick', p_now timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := coalesce(p_now, now());
  v_local timestamp := v_now at time zone 'Europe/Istanbul';
  v_today date := (v_now at time zone 'Europe/Istanbul')::date;
  v_nightly_done boolean;
  v_commit boolean;
  v_mode text;
  v_run uuid;
  v_requests jsonb;
  v_robots jsonb;
  v_stations jsonb;
  v_assignments jsonb;
  v_parcels uuid[];
  v_forecast jsonb := jsonb_build_object('parcels', '[]'::jsonb, 'cells', '{}'::jsonb);
  v_part jsonb;
  i integer;
begin
  if p_trigger is null or p_trigger not in ('tick', 'event', 'manual') or not isfinite(v_now) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'trigger';
  end if;
  if not private.fleet_planner_enabled(p_org_id) then
    return jsonb_build_object('skipped', 'disabled');
  end if;
  perform 1 from public.fleet_planner_org f where f.org_id = p_org_id for update;
  -- A run that never came back (the function died) is over after 10 minutes.
  update public.plan_run x set status = 'failed', finished_at = now(), error = 'stale'
  where x.org_id = p_org_id and x.status = 'running' and x.started_at < now() - interval '10 minutes';
  if exists (select 1 from public.plan_run x where x.org_id = p_org_id and x.status = 'running') then
    update public.fleet_planner_org f set rerun_requested = true where f.org_id = p_org_id;
    return jsonb_build_object('skipped', 'busy');
  end if;

  v_nightly_done := exists (
    select 1 from public.plan_run x
    where x.org_id = p_org_id and x.status = 'done' and x.commit_day = v_today + 1);
  v_commit := v_local::time >= time '20:00' and not v_nightly_done;
  v_mode := case when v_commit or p_trigger = 'manual' then 'nightly' else 'event' end;

  insert into public.plan_run (org_id, trigger, mode, commit_day, now_at, reason)
  values (p_org_id, p_trigger, v_mode, case when v_commit then v_today + 1 end, v_now,
    (select f.poke_reason from public.fleet_planner_org f where f.org_id = p_org_id))
  returning id into v_run;
  update public.fleet_planner_org f set rerun_requested = false, poke_reason = null where f.org_id = p_org_id;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id, 'lat', extensions.st_y(s.location), 'lon', extensions.st_x(s.location),
      'chargeSlots', s.charge_slots, 'chemicalStorage', s.chemical_storage) order by s.id), '[]'::jsonb)
  into v_stations
  from public.station s where s.org_id = p_org_id and s.active;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', rb.id, 'name', rb.name, 'modelId', rb.robot_model_id,
      'stationId', st.id, 'active', rb.active,
      -- A model without a mowing figure still plans its other services (their
      -- pairs carry the rates); mowRateM2H 0 then (planner-v2).
      'spec', case when m.battery_work_min is not null and m.charge_min is not null
                    and m.travel_kmh is not null and m.range_km is not null
               then jsonb_build_object('mowRateM2H', coalesce(m.mow_rate_m2_h, 0), 'batteryWorkMin', m.battery_work_min,
                      'chargeMin', m.charge_min, 'travelKmh', m.travel_kmh, 'rangeKm', m.range_km) end,
      'attachmentModelId', private.robot_attachment_model(rb.id),
      'tankL', private.robot_tank_l(rb.id),
      'downToday', case
        -- Silent for 15 minutes (the robot's own clock is not trusted).
        when rs.received_at is null or rs.received_at < now() - interval '15 minutes' then 'offline'
        -- It refused (other than `charging`) or failed one of today's
        -- planned jobs (the planning day, not the clock of the mission row).
        else (select case when x.end_reason like 'mission\_rejected%' then 'rejected' else 'failed' end
              from public.plan_assignment x
              where x.robot_id = rb.id and x.status = 'failed'
                and ((x.end_reason like 'mission\_rejected%' and x.end_reason <> 'mission_rejected:charging')
                     or x.end_reason like 'mission\_failed%')
                and x.start_day <= v_today and x.start_day + x.day_count > v_today
              order by x.ended_at desc limit 1)
      end,
      -- As 20261208100200_robot_evening_dock.sql: its latest `charging`
      -- refusal of one of today's jobs, on the planning clock
      -- (private.fleet_planning_time). readyAt is the robot's estimate
      -- (robot_mission.ready_at, null for an old agent); the engine adds its
      -- margin or the model's charge_min.
      'charging', (
        select jsonb_build_object(
          'rejectedAt', private.robot_ts(t.at),
          'readyAt', private.robot_ts(t.at + (y.ready_at - y.finished_at)))
        from public.plan_assignment x
        join public.robot_mission y on y.id = x.mission_id
        cross join lateral (select private.fleet_planning_time(p_org_id, y.finished_at) as at) t
        where x.robot_id = rb.id and x.status = 'failed' and x.end_reason = 'mission_rejected:charging'
          and y.finished_at is not null
          and x.start_day <= v_today and x.start_day + x.day_count > v_today
        order by x.ended_at desc limit 1),
      'openMission', (
        select jsonb_build_object('missionId', x.id, 'requestId', x.service_request_id, 'status', x.status,
          'pausedBy', case when x.status <> 'paused' then null
            else coalesce((
              select case when c.action = 'pause' and c.status <> 'failed'
                            then case when c.requested_by is null then 'planner' else 'ops' end
                          else 'robot' end
              from public.robot_mission_command c
              where c.mission_id = x.id and c.action in ('pause', 'resume')
              order by c.requested_at desc limit 1), 'robot') end)
        from public.robot_mission x
        where x.robot_id = rb.id and x.status in ('dispatched', 'accepted', 'running', 'paused'))
    ) order by rb.id), '[]'::jsonb)
  into v_robots
  from public.robot rb
  join public.robot_model m on m.id = rb.robot_model_id
  left join public.station st on st.id = rb.home_station_id and st.active
  left join public.robot_state rs on rs.robot_id = rb.id
  where rb.org_id = p_org_id;

  with req as (
    select r.*, d.earliest, d.deadline, private.weather_parcel_point(r.parcel_id) as pt,
      t.work_mode, t.operation_kind as op, x.id as rx_id, x.status as rx_status,
      x.prescribed_on + x.valid_days as rx_valid_until, x.phi_days, x.rei_hours, x.dose_per_donum,
      x.water_l_per_donum
    from public.service_request r
    -- Robot services (planner-v2): mowing and the others some model can do.
    join public.service_type t on t.id = r.service_type_id
      and (t.operation_kind = 'mowing'
           or exists (select 1 from public.service_type_robot_model sm where sm.service_type_id = t.id))
    left join public.prescription x on x.id = r.prescription_id
    cross join lateral private.fleet_request_days(r) d
    where r.org_id = p_org_id and r.status in ('requested', 'scheduled')
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'number', r.number, 'parcelId', r.parcel_id,
      'createdAt', to_char(r.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      'status', r.status, 'scheduledDate', r.scheduled_date, 'areaM2', r.area_m2,
      'lat', extensions.st_y(r.pt), 'lon', extensions.st_x(r.pt),
      'siteReady', exists (
          select 1 from public.boundary b where b.parcel_id = r.parcel_id and b.owner_approved_at is not null)
        and not exists (
          select 1 from public.tree x join public.slot s on s.id = x.slot_id
          where x.parcel_id = r.parcel_id and x.status = 'active' and s.position is null),
      'hasPrice', coalesce(r.quote_total_kurus, r.estimate_total_kurus) is not null,
      'modelIds', coalesce((
          select jsonb_agg(sm.robot_model_id order by sm.robot_model_id)
          from public.service_type_robot_model sm
          join public.robot_model m on m.id = sm.robot_model_id and m.active
          where sm.service_type_id = r.service_type_id
            and (r.robot_model_id is null or sm.robot_model_id = r.robot_model_id)), '[]'::jsonb),
      'earliest', r.earliest, 'deadline', r.deadline,
      'pinned', r.status = 'scheduled' and r.scheduled_date >= v_today
        and not exists (select 1 from public.plan_assignment a where a.service_request_id = r.id),
      'plannedBefore', exists (select 1 from public.plan_assignment a where a.service_request_id = r.id),
      'inProgress', exists (
          select 1 from public.robot_mission x
          where x.service_request_id = r.id and x.status in ('dispatched', 'accepted', 'running', 'paused'))
        or exists (select 1 from public.plan_assignment a where a.service_request_id = r.id and a.status = 'done'),
      'workMode', r.work_mode,
      'activity', case r.op when 'spraying' then 'spraying' when 'tillage' then 'tillage' else 'mowing' end,
      'capabilities', coalesce((
          select jsonb_agg(jsonb_build_object('modelId', sm.robot_model_id,
              'attachmentModelId', sm.attachment_model_id,
              'areaRateM2H', coalesce(sm.area_rate_m2_h, case when r.op = 'mowing' then m.mow_rate_m2_h end),
              'treesPerH', sm.tree_rate_per_h) order by sm.robot_model_id)
          from public.service_type_robot_model sm
          join public.robot_model m on m.id = sm.robot_model_id and m.active
          where sm.service_type_id = r.service_type_id
            and (r.robot_model_id is null or sm.robot_model_id = r.robot_model_id)), '[]'::jsonb),
      'trees', case when r.work_mode = 'per_tree' then private.service_tree_count(r.parcel_id, r.params) end,
      'rental', case when r.rental_start is not null then jsonb_build_object(
          'start', to_char(r.rental_start at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
          'end', to_char(r.rental_end at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')) end,
      'spray', case when r.op = 'spraying' then jsonb_build_object(
          'prescription', coalesce(r.rx_status, 'none'),
          'validUntil', r.rx_valid_until,
          'phiDays', coalesce(r.phi_days, 0), 'reiHours', coalesce(r.rei_hours, 0),
          'mixL', round(coalesce(r.water_l_per_donum, 0) * r.area_m2 / 1000, 1),
          'productNeeded', round(coalesce(r.dose_per_donum, 0) * r.area_m2 / 1000, 2),
          'stockByStation', coalesce((
              select jsonb_object_agg(k.station_id, k.qty) from (
                select k.station_id, sum(private.chemical_balance(k.id)) as qty
                from public.chemical_stock k
                where k.service_request_id = r.id and k.prescription_id = r.rx_id
                group by k.station_id) k), '{}'::jsonb),
          'preparedByRobot', coalesce((
              select jsonb_object_agg(p.robot_id, p.n) from (
                select p.robot_id, count(*) as n from public.spray_preparation p
                where p.service_request_id = r.id and p.status = 'prepared' and p.day = v_today
                group by p.robot_id) p), '{}'::jsonb)) end
    ) order by r.id), '[]'::jsonb),
    array_agg(r.parcel_id)
  into v_requests, v_parcels
  from req r;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', a.id, 'requestId', a.service_request_id, 'robotId', a.robot_id, 'startDay', a.start_day,
      'dayCount', a.day_count, 'slots', a.slots, 'seq', a.seq, 'status', a.status, 'locked', a.locked,
      'missionId', a.mission_id) order by a.id), '[]'::jsonb)
  into v_assignments
  from public.plan_assignment a
  where a.org_id = p_org_id and a.status in ('proposed', 'committed', 'dispatched');

  -- work_forecast takes 500 parcels at a time.
  v_parcels := array(select distinct x from unnest(coalesce(v_parcels, '{}')) x order by x);
  i := 1;
  while i <= coalesce(cardinality(v_parcels), 0) loop
    v_part := private.work_forecast_payload(v_parcels[i:i + 499], v_now);
    v_forecast := jsonb_build_object('as_of', v_part -> 'as_of',
      'parcels', (v_forecast -> 'parcels') || (v_part -> 'parcels'),
      'cells', (v_forecast -> 'cells') || (v_part -> 'cells'));
    i := i + 500;
  end loop;

  update public.plan_run x
  set input_summary = jsonb_build_object('requests', jsonb_array_length(v_requests),
    'robots', jsonb_array_length(v_robots), 'stations', jsonb_array_length(v_stations),
    'assignments', jsonb_array_length(v_assignments), 'parcels', coalesce(cardinality(v_parcels), 0),
    'nightly_done', v_nightly_done)
  where x.id = v_run;

  return jsonb_build_object(
    'run_id', v_run,
    'input', jsonb_build_object(
      'now', to_char(v_now at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      'mode', v_mode, 'commit', v_commit, 'horizonDays', 14, 'workStartHour', 7, 'workEndHour', 19,
      'nightlyDone', v_nightly_done, 'stations', v_stations, 'robots', v_robots, 'requests', v_requests,
      'assignments', v_assignments, 'sprayWindows', private.fleet_spray_windows(p_org_id, v_now)),
    'forecast', v_forecast);
end;
$$;


create or replace function public.fleet_planner_apply(p_run_id uuid, p_result jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  run public.plan_run;
  x jsonb;
  w jsonb;
  old public.plan_assignment;
  a public.plan_assignment;
  r public.service_request;
  m public.robot_mission;
  v_status public.plan_assignment_status;
  v_new uuid;
  v_postponed date;
  v_request uuid;
  v_seen uuid[] := '{}';
  v_conflicts integer := 0;
  v_inserted integer := 0;
  v_kept integer := 0;
  v_moved integer := 0;
  v_commits integer := 0;
  v_dispatched integer := 0;
  v_paused integer := 0;
  v_resumed integer := 0;
  v_postpones integer := 0;
  v_mission uuid;
  v_detail text;
  v_rerun boolean;
  v_today date;
begin
  select * into run from public.plan_run x where x.id = p_run_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if run.status <> 'running' then
    raise exception 'invalid_status' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_result) is distinct from 'object' or jsonb_typeof(p_result -> 'assignments') <> 'array'
     or jsonb_typeof(p_result -> 'warnings') <> 'array' then
    raise exception 'invalid_input' using errcode = '22023', detail = 'result';
  end if;
  v_today := (run.now_at at time zone 'Europe/Istanbul')::date;
  -- The planner's own writes: the triggers leave them alone.
  perform set_config('orchados.fleet_planner', 'on', true);

  -- A mix never spends the night in a tank (multi-service §5.4).
  for v_request in
    select distinct y.service_request_id from public.spray_preparation y
    where y.org_id = run.org_id and y.status = 'prepared' and y.day < v_today
  loop
    perform private.spray_dispose_mixes(v_request, 'overnight', true, v_today);
  end loop;

  for x in select * from jsonb_array_elements(p_result -> 'assignments') loop
    v_request := (x ->> 'requestId')::uuid;
    v_seen := v_seen || v_request;
    if x ->> 'keepId' is not null then
      if exists (select 1 from public.plan_assignment y where y.id = (x ->> 'keepId')::uuid
                 and y.status in ('proposed', 'committed', 'dispatched')) then
        v_kept := v_kept + 1;
      else
        v_conflicts := v_conflicts + 1;
      end if;
      continue;
    end if;
    select * into r from public.service_request y where y.id = v_request for update;
    if not found or r.org_id <> run.org_id or r.status not in ('requested', 'scheduled') then
      v_conflicts := v_conflicts + 1;
      continue;
    end if;
    select * into old from public.plan_assignment y
    where y.service_request_id = r.id and y.status in ('proposed', 'committed', 'dispatched') for update;
    if found and (old.id is distinct from (x ->> 'replacesId')::uuid or old.status = 'dispatched') then
      -- Ops moved it, a trigger replaced it or it went out since the claim.
      v_conflicts := v_conflicts + 1;
      continue;
    end if;
    if not found and x ->> 'replacesId' is not null then
      v_conflicts := v_conflicts + 1;
      continue;
    end if;
    -- Committed only on the day the owner was told.
    v_status := case when x ->> 'status' = 'committed' and r.status = 'scheduled'
                       and (x ->> 'startDay')::date = r.scheduled_date then 'committed'
                     else 'proposed' end;
    if old.id is not null then
      update public.plan_assignment y set status = 'moved', ended_at = now(), end_reason = 'replanned'
      where y.id = old.id;
      v_moved := v_moved + 1;
    end if;
    -- A committed day that moves: the owner hears it now (decision 8).
    v_postponed := null;
    if r.status = 'scheduled' and (x ->> 'startDay')::date <> r.scheduled_date then
      if not exists (select 1 from public.plan_assignment y
                     where y.service_request_id = r.id and y.postponed_from = r.scheduled_date) then
        v_postpones := v_postpones + 1;
      end if;
      v_postponed := private.fleet_postpone_notice(r);
    end if;
    insert into public.plan_assignment (org_id, run_id, service_request_id, parcel_id, robot_id, start_day,
      day_count, slots, seq, status, locked, locked_by, locked_at, reason, replaces_id, postponed_from,
      committed_at)
    values (run.org_id, run.id, r.id, r.parcel_id, (x ->> 'robotId')::uuid, (x ->> 'startDay')::date,
      greatest(1, coalesce((x ->> 'dayCount')::smallint, 1)),
      case when jsonb_typeof(x -> 'slots') = 'array' then x -> 'slots' end,
      (x ->> 'seq')::smallint, v_status, coalesce((x ->> 'locked')::boolean, false),
      case when coalesce((x ->> 'locked')::boolean, false) then old.locked_by end,
      case when coalesce((x ->> 'locked')::boolean, false) then coalesce(old.locked_at, now()) end,
      coalesce(x -> 'reason', '{}'::jsonb), old.id, v_postponed,
      case when v_status = 'committed' then coalesce(old.committed_at, now()) end)
    returning id into v_new;
    v_inserted := v_inserted + 1;
  end loop;

  -- Open assignments the plan no longer has (an unplaceable request, a closed
  -- one): moved; a committed day among them is told as postponed.
  for old in
    select * from public.plan_assignment y
    where y.org_id = run.org_id and y.status in ('proposed', 'committed')
      and not (y.service_request_id = any (v_seen))
      and y.created_at <= run.started_at
      and exists (
        select 1 from jsonb_array_elements_text(coalesce(p_result -> 'consideredRequestIds', '[]'::jsonb)) z
        where z::uuid = y.service_request_id)
    for update
  loop
    update public.plan_assignment y set status = 'moved', ended_at = now(), end_reason = 'unplaced'
    where y.id = old.id;
    v_moved := v_moved + 1;
    select * into r from public.service_request y where y.id = old.service_request_id;
    if r.status = 'scheduled' and not exists (
      select 1 from public.plan_assignment y where y.service_request_id = r.id and y.postponed_from = r.scheduled_date)
    then
      -- A rental is never postponed: no robot for the owner's window.
      if r.rental_start is not null then
        perform private.fleet_unavailable_notice(r);
      else
        perform private.fleet_postpone_notice(r);
      end if;
      update public.plan_assignment y set postponed_from = r.scheduled_date where y.id = old.id;
      v_postpones := v_postpones + 1;
    end if;
  end loop;

  -- Commit tomorrow (the nightly run, or a lock after it).
  for v_request in select (z #>> '{}')::uuid from jsonb_array_elements(coalesce(p_result -> 'commitRequestIds', '[]')) z loop
    select * into a from public.plan_assignment y
    where y.service_request_id = v_request and y.org_id = run.org_id and y.status = 'proposed'
      and y.start_day = v_today + 1
      -- Only the nightly run commits; after it, only a lock ops put on tomorrow.
      and (run.commit_day is not null or ((y.locked or exists (
          select 1 from public.service_request q where q.id = y.service_request_id and q.rental_start is not null))
        and exists (
        select 1 from public.plan_run z where z.org_id = run.org_id and z.status = 'done'
          and z.commit_day = v_today + 1)));
    if found and private.fleet_commit(a.id) then
      v_commits := v_commits + 1;
    end if;
  end loop;

  -- Dispatch today's next jobs.
  for v_request in select (z #>> '{}')::uuid from jsonb_array_elements(coalesce(p_result -> 'dispatchRequestIds', '[]')) z loop
    select * into a from public.plan_assignment y
    where y.service_request_id = v_request and y.org_id = run.org_id and y.status = 'committed'
      and y.robot_id is not null
    for update;
    if not found then
      continue;
    end if;
    begin
      v_mission := private.robot_dispatch(a.service_request_id, a.robot_id, 0.5, null, null, 'system');
      update public.plan_assignment y set status = 'dispatched', mission_id = v_mission where y.id = a.id;
      v_dispatched := v_dispatched + 1;
    exception
      when sqlstate '22023' or sqlstate 'P0001' or sqlstate 'P0002' then
        get stacked diagnostics v_detail = pg_exception_detail;
        update public.plan_assignment y
        set status = 'failed', ended_at = now(), end_reason = left('dispatch:' || coalesce(nullif(v_detail, ''), sqlerrm), 120)
        where y.id = a.id;
        insert into public.plan_warning (org_id, run_id, service_request_id, robot_id, code, detail)
        values (run.org_id, run.id, a.service_request_id, a.robot_id, 'dispatch_failed',
          jsonb_build_object('error', sqlerrm, 'detail', nullif(v_detail, '')));
    end;
  end loop;

  -- Evening pause and morning resume of multi-day jobs (the planner's own).
  for v_mission in select (z #>> '{}')::uuid from jsonb_array_elements(coalesce(p_result -> 'pauseMissionIds', '[]')) z loop
    select * into m from public.robot_mission y
    where y.id = v_mission and y.org_id = run.org_id and y.status in ('accepted', 'running') for update;
    if found and not exists (select 1 from public.robot_mission_command c
                             where c.mission_id = m.id and c.status = 'pending') then
      perform private.robot_enqueue_command(m, 'pause', null, 'planner_evening');
      v_paused := v_paused + 1;
    end if;
  end loop;
  for v_mission in select (z #>> '{}')::uuid from jsonb_array_elements(coalesce(p_result -> 'resumeMissionIds', '[]')) z loop
    select * into m from public.robot_mission y
    where y.id = v_mission and y.org_id = run.org_id and y.status = 'paused' for update;
    if found and not exists (select 1 from public.robot_mission_command c
                             where c.mission_id = m.id and c.status = 'pending') then
      perform private.robot_enqueue_command(m, 'resume', null, 'planner_morning');
      v_resumed := v_resumed + 1;
    end if;
  end loop;

  for w in select * from jsonb_array_elements(p_result -> 'warnings') loop
    insert into public.plan_warning (org_id, run_id, service_request_id, robot_id, code, detail)
    select run.org_id, run.id, (w ->> 'requestId')::uuid, (w ->> 'robotId')::uuid, w ->> 'code',
      coalesce(w -> 'detail', '{}'::jsonb)
    where (w ->> 'requestId') is null or exists (
      select 1 from public.service_request y where y.id = (w ->> 'requestId')::uuid and y.org_id = run.org_id);
  end loop;
  -- An event run leaves new requests to the nightly plan: their warnings of
  -- the last run stay on the list.
  if run.mode = 'event' then
    insert into public.plan_warning (org_id, run_id, service_request_id, robot_id, code, detail)
    select pw.org_id, run.id, pw.service_request_id, pw.robot_id, pw.code, pw.detail
    from public.plan_warning pw
    join public.service_request y on y.id = pw.service_request_id and y.status in ('requested', 'scheduled')
    where pw.run_id = (
        select z.id from public.plan_run z
        where z.org_id = run.org_id and z.status = 'done' and z.id <> run.id
        order by z.started_at desc limit 1)
      and not exists (select 1 from public.plan_warning q
                      where q.run_id = run.id and q.service_request_id = pw.service_request_id)
      and not exists (select 1 from public.plan_assignment q
                      where q.service_request_id = pw.service_request_id
                        and q.status in ('proposed', 'committed', 'dispatched'));
  end if;

  -- Today's tanks follow their job to another robot, or are disposed of
  -- when the job is no longer today's (at our cost: we moved it).
  perform private.fleet_spray_follow(run.org_id, v_today);

  -- A committed rental the plan leaves without a robot although it has no
  -- open assignment (its mission was refused or failed and no other robot
  -- can take the window): "robot sağlanamadı", once per told day.
  for r in
    select y.* from public.service_request y
    where y.org_id = run.org_id and y.status = 'scheduled' and y.rental_start is not null
      and not (y.id = any (v_seen))
      and exists (
        select 1 from jsonb_array_elements_text(coalesce(p_result -> 'consideredRequestIds', '[]'::jsonb)) z
        where z::uuid = y.id)
      and not exists (select 1 from public.plan_assignment q where q.service_request_id = y.id
                      and q.status in ('proposed', 'committed', 'dispatched'))
      and not exists (select 1 from public.plan_assignment q where q.service_request_id = y.id
                      and q.postponed_from = y.scheduled_date)
    for update
  loop
    perform private.fleet_unavailable_notice(r);
    update public.plan_assignment q set postponed_from = r.scheduled_date
    where q.id = (select q2.id from public.plan_assignment q2 where q2.service_request_id = r.id
                  order by q2.created_at desc limit 1);
    v_postpones := v_postpones + 1;
  end loop;

  -- Back to normal for anything else in this transaction.
  perform set_config('orchados.fleet_planner', '', true);
  select f.rerun_requested or v_conflicts > 0 into v_rerun
  from public.fleet_planner_org f where f.org_id = run.org_id;
  update public.plan_run y
  set status = 'done', finished_at = now(),
      method_version = coalesce(nullif(left(p_result ->> 'methodVersion', 40), ''), y.method_version),
      result_summary = coalesce(p_result -> 'stats', '{}'::jsonb) || jsonb_build_object(
        'kept', v_kept, 'inserted', v_inserted, 'moved', v_moved, 'committed', v_commits,
        'dispatched', v_dispatched, 'paused', v_paused, 'resumed', v_resumed, 'postponed', v_postpones,
        'conflicts', v_conflicts,
        'warnings', (select count(*) from public.plan_warning q where q.run_id = run.id))
  where y.id = run.id;
  return jsonb_build_object('rerun', coalesce(v_rerun, false), 'kept', v_kept, 'inserted', v_inserted,
    'moved', v_moved, 'committed', v_commits, 'dispatched', v_dispatched, 'paused', v_paused,
    'resumed', v_resumed, 'postponed', v_postpones, 'conflicts', v_conflicts);
end;
$$;


create or replace function public.ops_move_plan_assignment(p_id uuid, p_day date, p_robot_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.plan_assignment;
  r public.service_request;
  rb public.robot;
  d record;
  v_today date := private.istanbul_today();
  v_postponed date;
  v_id uuid;
begin
  perform private.assert_not_demo();
  a := private.plan_assignment_for_ops(p_id);
  select * into r from public.service_request x where x.id = a.service_request_id for update;
  if p_day is null or p_day > v_today + 14 or (p_day <= v_today and not (p_day = a.start_day and p_day = v_today)) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'day';
  end if;
  select * into d from private.fleet_request_days(r) x;
  if p_day < d.earliest then
    raise exception 'withdrawal_period' using errcode = 'P0001', detail = to_char(d.earliest, 'YYYY-MM-DD');
  end if;
  -- A rental's day is the owner's: only its robot changes.
  if r.rental_start is not null and p_day <> (r.rental_start at time zone 'Europe/Istanbul')::date then
    raise exception 'invalid_input' using errcode = '22023', detail = 'day';
  end if;
  if p_robot_id is not null then
    select * into rb from public.robot x where x.id = p_robot_id;
    if not found or rb.org_id <> a.org_id or not rb.active or rb.home_station_id is null
       or not exists (select 1 from public.service_type_robot_model sm
                      where sm.service_type_id = r.service_type_id and sm.robot_model_id = rb.robot_model_id
                        and (sm.attachment_model_id is null
                             or sm.attachment_model_id is not distinct from private.robot_attachment_model(rb.id)))
       or (r.robot_model_id is not null and r.robot_model_id <> rb.robot_model_id) then
      raise exception 'invalid_input' using errcode = '22023', detail = 'robot';
    end if;
  end if;
  update public.plan_assignment x set status = 'moved', ended_at = now(), end_reason = 'ops_moved'
  where x.id = a.id;
  if r.status = 'scheduled' and p_day <> r.scheduled_date then
    v_postponed := private.fleet_postpone_notice(r);
  end if;
  insert into public.plan_assignment (org_id, service_request_id, parcel_id, robot_id, start_day, day_count,
    status, locked, locked_by, locked_at, reason, replaces_id, postponed_from, created_by, committed_at)
  values (a.org_id, a.service_request_id, a.parcel_id, p_robot_id, p_day, a.day_count,
    case when a.status = 'committed' and p_day = a.start_day then 'committed' else 'proposed' end::public.plan_assignment_status,
    true, (select auth.uid()), now(),
    jsonb_build_object('rule', 'ops_moved', 'from_day', a.start_day, 'from_robot_id', a.robot_id),
    a.id,
    v_postponed,
    (select auth.uid()),
    case when a.status = 'committed' and p_day = a.start_day then a.committed_at end)
  returning id into v_id;
  perform private.audit(a.org_id, (select auth.uid()), 'ops', 'plan_assignment.move', 'plan_assignment', v_id,
    jsonb_strip_nulls(jsonb_build_object('from', a.id, 'service_request_id', r.id, 'from_day', a.start_day,
      'day', p_day, 'from_robot_id', a.robot_id, 'robot_id', p_robot_id)));
  perform private.fleet_planner_poke(a.org_id, 'ops_moved');
  return v_id;
end;
$$;


-- A cancelled spraying disposes of its prepared mix (at our cost when ops
-- cancelled it, not when the owner did).
create function private.spray_on_request_cancel()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.spray_preparation p where p.service_request_id = new.id and p.status = 'prepared') then
    perform private.spray_dispose_mixes(new.id, 'cancelled_' || coalesce(new.cancelled_by_role, 'ops'),
      coalesce(new.cancelled_by_role, 'ops') <> 'owner');
  end if;
  return null;
end;
$$;
create trigger service_request_spray_cancel after update of status on public.service_request
for each row when (new.status = 'cancelled' and old.status is distinct from new.status)
execute function private.spray_on_request_cancel();

-- ---------------------------------------------------------------------------
-- 6. Reading
-- ---------------------------------------------------------------------------

-- The record of a robot job for the owner (own parcel) and the org's staff:
-- spraying's application, the rental's use of the remote, the trees done and
-- skipped (by name). Never a person's name.
create function public.service_job_record(p_request_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r public.service_request;
  m public.robot_mission;
  v_out jsonb := '{}';
  v_app jsonb;
begin
  select * into r from public.service_request x where x.id = p_request_id;
  if not found or not (r.parcel_id in (select authz.user_parcel_ids('{owner}'))
                       or r.org_id in (select authz.user_org_ids('{ops,field_staff}'))) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  select * into m from public.robot_mission x
  where x.service_request_id = r.id and x.status = 'done' order by x.finished_at desc limit 1;
  if found then
    v_out := jsonb_build_object('mission_type', m.mission ->> 'type', 'finished_at', m.finished_at);
    if m.mission ->> 'type' = 'rental' then
      v_out := v_out || jsonb_build_object('rental', jsonb_build_object(
        'window_start', m.mission ->> 'window_start', 'window_end', m.mission ->> 'window_end',
        'remote_min', m.result -> 'remote_min', 'distance_m', m.result -> 'distance_m', 'stops', m.result -> 'stops'));
    elsif m.mission ->> 'type' = 'per_tree' then
      v_out := v_out || jsonb_build_object('trees', jsonb_build_object(
        'total', jsonb_array_length(m.mission -> 'trees'),
        'done', (select count(*) from jsonb_array_elements(m.result -> 'trees') e where (e ->> 'done')::boolean),
        'skipped', coalesce((
          select jsonb_agg(jsonb_build_object('name', t ->> 'name', 'reason', e ->> 'reason') order by t ->> 'name')
          from jsonb_array_elements(m.result -> 'trees') e
          join jsonb_array_elements(m.mission -> 'trees') t on t ->> 'id' = e ->> 'id'
          where not (e ->> 'done')::boolean), '[]'::jsonb)));
    end if;
  end if;
  select jsonb_build_object('application', jsonb_build_object(
      'product_name', s.product_name, 'registration_no', s.registration_no, 'product_qty', s.product_qty,
      'product_unit', s.product_unit, 'mix_l', s.mix_l, 'area_m2', s.area_m2, 'started_at', s.started_at,
      'finished_at', s.finished_at, 'phi_days', s.phi_days, 'rei_hours', s.rei_hours,
      'phi_until', s.finished_at + s.phi_days * interval '1 day',
      'rei_until', s.finished_at + s.rei_hours * interval '1 hour',
      'weather_source', s.weather ->> 'source'))
  into v_app
  from public.spray_application s where s.service_request_id = r.id
  order by s.finished_at desc limit 1;
  return v_out || coalesce(v_app, '{}'::jsonb);
end;
$$;
comment on function public.service_job_record(uuid) is
  'Multi-service fleet: the record of a done robot job (application, rental use, trees done and skipped) for the parcel''s owner and the org''s staff.';

-- Ops: parcels whose re-entry or pre-harvest interval is still running (the
-- visit planning screen warns before a crew is sent).
create function public.ops_parcel_reentry(p_org_id uuid)
returns table (parcel_id uuid, rei_until timestamptz, phi_until timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_station_staff(p_org_id);
  return query
  select w.parcel_id, max(w.ends + w.rei_hours * interval '1 hour'), max(w.ends + w.phi_days * interval '1 day')
  from (
    select (x ->> 'end')::timestamptz as ends, (x ->> 'phiDays')::integer as phi_days,
      (x ->> 'reiHours')::integer as rei_hours, k::uuid as parcel_id
    from jsonb_each(private.fleet_spray_windows(p_org_id, now())) as e (k, v)
    cross join lateral jsonb_array_elements(e.v) x
  ) w
  group by w.parcel_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Grants
-- ---------------------------------------------------------------------------

do $$
declare
  f text;
begin
  foreach f in array array[
    'private.service_trees(uuid, jsonb)',
    'private.service_tree_count(uuid, jsonb)',
    'private.robot_mission_body(public.service_request, public.service_type, public.robot, uuid, real)',
    'private.robot_result_ok(public.robot_mission, text, jsonb)',
    'private.job_weather(uuid, timestamptz, timestamptz)',
    'private.spray_record_application(uuid)',
    'private.fleet_spray_windows(uuid, timestamptz)',
    'private.fleet_unavailable_notice(public.service_request)',
    'private.fleet_spray_follow(uuid, date)',
    'private.spray_on_request_cancel()'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
  foreach f in array array[
    'public.service_job_record(uuid)',
    'public.ops_parcel_reentry(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end;
$$;
