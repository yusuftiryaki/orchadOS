-- Fleet planner (stage 2 of the robot fleet,
-- docs/superpowers/specs/2026-12-03-filo-planlayici-design.md; data model
-- docs/veri-modeli.md "Filo planlayıcısı").
--
-- 1. public.station: a robot station of an org (place, charging places).
--    public.robot.home_station_id: the robot's station.
-- 2. public.robot_model: planning figures (mowing rate, battery, charging,
--    travel speed, range); MARABA-I's first values come from the simulator.
-- 3. public.fleet_planner_org: the org switch fleet_planner_enabled (off by
--    default; with it off nothing changes) and the trigger bookkeeping.
-- 4. public.plan_run, public.plan_assignment, public.plan_warning: runs,
--    assignments (request -> robot, start day, days, hours, status, lock,
--    reason) and warnings. Replanning never deletes: an assignment becomes
--    moved and a new one is added. One open assignment per request.
-- 5. Service role (the fleet-planner Edge Function): fleet_planner_orgs,
--    fleet_planner_claim (the rule engine's input, workability input
--    included), fleet_planner_apply (assignments, warnings, commit with the
--    owner's one notice, dispatch, evening pause, morning resume),
--    fleet_planner_fail. Each run is one per org at a time.
-- 6. Ops: ops_set_fleet_planner_enabled, ops_save_station,
--    ops_set_robot_home_station, ops_lock_plan_assignment,
--    ops_move_plan_assignment, ops_set_service_quote, ops_run_fleet_planner.
-- 7. private.robot_dispatch: the dispatch core shared by ops ("Robota gönder",
--    unchanged checks) and the planner. private.work_forecast_payload: the
--    work_forecast body shared with the planner.
-- 8. Triggers: a mission's end, rejection or pause, a robot turned off, a
--    request cancelled or done, ops dating a request by hand, ops' own
--    dispatch; each pokes the Edge Function (private.fleet_planner_poke,
--    Vault fleet_planner_url and orchados_cron_secret; without them it only
--    records). pg_cron fleet-planner every 10 minutes (the nightly plan is
--    the first run at or after 20:00 local).
-- 9. customer_request_service: with the planner on, a request names no robot
--    model (the planner picks the robot; owner decision 2).
--
-- Error codes as 20261106100100_service_layer.sql: forbidden 42501,
-- not_found P0002, invalid_status P0001, invalid_input 22023 with the field as
-- detail (station, name, position, charge_slots, robot, day, quote_total,
-- planner_disabled), withdrawal_period P0001 (detail: the earliest day).

-- ---------------------------------------------------------------------------
-- 0. Audit entity types
-- ---------------------------------------------------------------------------

alter table public.audit_event drop constraint audit_event_entity_type_check;
alter table public.audit_event add constraint audit_event_entity_type_check
  check (entity_type in (
    'signup', 'consent', 'billing_profile', 'owner_profile', 'application', 'application_garden',
    'quote', 'order', 'payment', 'refund', 'price_list', 'package', 'billing_setting', 'garden_removal',
    'staff_profile', 'media_suppression', 'boundary', 'boundary_dispute', 'viewer_invitation', 'kvkk_request',
    'session', 'missed_visit', 'visit_reconciliation', 'parcel',
    'service_type', 'service_request',
    -- Robot bridge.
    'robot', 'robot_mission',
    -- Fleet planner.
    'station', 'plan_assignment', 'fleet_planner'
  ));

-- ---------------------------------------------------------------------------
-- 1. Stations
-- ---------------------------------------------------------------------------

create table public.station (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.org (id),
  name text not null check (length(btrim(name)) between 1 and 80),
  location extensions.geometry(Point, 4326) not null,
  charge_slots smallint not null check (charge_slots between 1 and 50),
  active boolean not null default true,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, org_id)
);
comment on table public.station is
  'Fleet planner: a station where robots wait and charge (place, charging places). Written by ops_save_station.';
create index station_org_idx on public.station (org_id);
create index station_created_by_idx on public.station (created_by);
alter table public.station enable row level security;
select private.attach_demo_guard('public.station');
create trigger station_touch before update on public.station
for each row execute function private.touch_updated_at();

alter table public.robot add column home_station_id uuid;
alter table public.robot add constraint robot_home_station_fk
  foreign key (home_station_id, org_id) references public.station (id, org_id);
comment on column public.robot.home_station_id is
  'Fleet planner: the station the robot lives at (ops_set_robot_home_station); null: not planned.';
create index robot_home_station_idx on public.robot (home_station_id);

-- ---------------------------------------------------------------------------
-- 2. Planning figures of a model
-- ---------------------------------------------------------------------------

alter table public.robot_model
  add column mow_rate_m2_h numeric(10, 2) check (mow_rate_m2_h > 0),
  add column battery_work_min integer check (battery_work_min between 10 and 1440),
  add column charge_min integer check (charge_min between 1 and 1440),
  add column travel_kmh numeric(6, 2) check (travel_kmh > 0 and travel_kmh <= 60),
  add column range_km numeric(6, 2) check (range_km > 0 and range_km <= 200);
comment on column public.robot_model.mow_rate_m2_h is 'Fleet planner: mowed area per hour of work (m²/h).';
comment on column public.robot_model.battery_work_min is 'Fleet planner: minutes of mowing on a full battery.';
comment on column public.robot_model.charge_min is 'Fleet planner: minutes from empty to full.';
comment on column public.robot_model.travel_kmh is 'Fleet planner: speed between the station and a parcel (km/h).';
comment on column public.robot_model.range_km is 'Fleet planner: farthest parcel from the station (km, straight line).';

-- MARABA-I, first values (simulator; replaced by the first real robot's
-- figures): 0.5 m cut at ~0.45 m/s with turns and overlap ≈ 600 m²/h, 2 h
-- of mowing, 1.5 h charge, 3 km/h on the way, 5 km (maraba refuses site
-- geometry farther than 5 km).
update public.robot_model
set mow_rate_m2_h = 600, battery_work_min = 120, charge_min = 90, travel_kmh = 3, range_km = 5
where id = '91600000-0000-4000-8000-000000000001';

-- ---------------------------------------------------------------------------
-- 3. The org switch
-- ---------------------------------------------------------------------------

create table public.fleet_planner_org (
  org_id uuid primary key references public.org (id),
  fleet_planner_enabled boolean not null default false,
  -- An event came while a run was busy (or within the poke debounce).
  rerun_requested boolean not null default false,
  poked_at timestamptz,
  poke_reason text check (length(poke_reason) <= 60),
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);
comment on table public.fleet_planner_org is
  'Fleet planner: the org switch fleet_planner_enabled (default off; off = the manual path only) and trigger bookkeeping.';
create index fleet_planner_org_updated_by_idx on public.fleet_planner_org (updated_by);
alter table public.fleet_planner_org enable row level security;
select private.attach_demo_guard('public.fleet_planner_org');

create function private.fleet_planner_enabled(p_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select f.fleet_planner_enabled from public.fleet_planner_org f where f.org_id = p_org_id), false)
    and not private.is_demo_org(p_org_id);
$$;

-- ---------------------------------------------------------------------------
-- 4. Runs, assignments, warnings
-- ---------------------------------------------------------------------------

create table public.plan_run (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.org (id),
  -- tick: pg_cron; event: a trigger; manual: ops' "Şimdi planla".
  trigger text not null check (trigger in ('tick', 'event', 'manual')),
  reason text check (length(reason) <= 60),
  -- nightly: the whole horizon again; event: only what an event touched.
  mode text not null check (mode in ('nightly', 'event')),
  -- This run commits tomorrow (the nightly plan).
  commit_day date,
  method_version text not null default 'planner-v1',
  status text not null default 'running' check (status in ('running', 'done', 'failed')),
  -- The planning clock.
  now_at timestamptz not null,
  input_summary jsonb not null default '{}',
  result_summary jsonb not null default '{}',
  error text check (length(error) <= 200),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  check ((status = 'running') = (finished_at is null)),
  unique (id, org_id)
);
comment on table public.plan_run is
  'Fleet planner: one run of the planner (when, why, method version, input and result counts). Never deleted.';
create unique index plan_run_one_running on public.plan_run (org_id) where status = 'running';
create index plan_run_org_idx on public.plan_run (org_id, started_at desc);
create index plan_run_commit_idx on public.plan_run (org_id, commit_day) where status = 'done';
alter table public.plan_run enable row level security;
select private.attach_demo_guard('public.plan_run');

create type public.plan_assignment_status as enum ('proposed', 'committed', 'dispatched', 'done', 'failed', 'moved');

create table public.plan_assignment (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  -- The run that made it; null: ops (a move) or a trigger (a day ops gave).
  run_id uuid,
  service_request_id uuid not null,
  parcel_id uuid not null,
  -- Null only for a lock without a robot yet (ops gave the day).
  robot_id uuid,
  start_day date not null,
  day_count smallint not null default 1 check (day_count between 1 and 14),
  -- [{day, start, end}] per working day; null: not laid out yet.
  slots jsonb check (slots is null or jsonb_typeof(slots) = 'array'),
  -- Order within the robot's day.
  seq smallint check (seq > 0),
  status public.plan_assignment_status not null default 'proposed',
  locked boolean not null default false,
  locked_by uuid references auth.users (id) on delete set null,
  locked_at timestamptz,
  -- Rule and values (planner-v1); never personal data.
  reason jsonb not null default '{}',
  mission_id uuid references public.robot_mission (id),
  replaces_id uuid references public.plan_assignment (id),
  end_reason text check (length(end_reason) <= 120),
  -- The owner was told that this day (the scheduled date) was postponed.
  postponed_from date,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  committed_at timestamptz,
  ended_at timestamptz,
  foreign key (run_id, org_id) references public.plan_run (id, org_id),
  foreign key (robot_id, org_id) references public.robot (id, org_id),
  foreign key (service_request_id, parcel_id, org_id) references public.service_request (id, parcel_id, org_id),
  check (robot_id is not null or status in ('moved', 'failed') or (locked and status in ('proposed', 'committed'))),
  check (status <> 'dispatched' or mission_id is not null),
  check ((status in ('proposed', 'committed', 'dispatched')) = (ended_at is null))
);
comment on table public.plan_assignment is
  'Fleet planner: a request planned on a robot and day(s); proposed -> committed -> dispatched -> done | failed | moved. One open per request; replanning adds a row.';
create unique index plan_assignment_one_open on public.plan_assignment (service_request_id)
  where status in ('proposed', 'committed', 'dispatched');
create index plan_assignment_org_day_idx on public.plan_assignment (org_id, start_day);
create index plan_assignment_robot_idx on public.plan_assignment (robot_id, start_day);
create index plan_assignment_run_idx on public.plan_assignment (run_id);
create index plan_assignment_parcel_idx on public.plan_assignment (parcel_id);
create index plan_assignment_mission_idx on public.plan_assignment (mission_id);
create index plan_assignment_replaces_idx on public.plan_assignment (replaces_id);
create index plan_assignment_locked_by_idx on public.plan_assignment (locked_by);
create index plan_assignment_created_by_idx on public.plan_assignment (created_by);
alter table public.plan_assignment enable row level security;
select private.attach_demo_guard('public.plan_assignment');

create table public.plan_warning (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  run_id uuid not null,
  service_request_id uuid references public.service_request (id),
  robot_id uuid references public.robot (id),
  code text not null check (code in (
    'no_capable_robot', 'out_of_range', 'no_boundary', 'no_price', 'deadline_missed', 'weather',
    'weather_unknown', 'capacity',
    -- Robot exceptions and a failed dispatch (implementer's rulings).
    'robot_paused', 'robot_offline', 'robot_rejected', 'robot_no_station', 'dispatch_failed')),
  detail jsonb not null default '{}',
  created_at timestamptz not null default now(),
  foreign key (run_id, org_id) references public.plan_run (id, org_id)
);
comment on table public.plan_warning is
  'Fleet planner: what a run could not plan or what needs ops (request and/or robot, code, detail). The latest done run''s rows are the current list.';
create index plan_warning_run_idx on public.plan_warning (run_id);
create index plan_warning_org_idx on public.plan_warning (org_id);
create index plan_warning_request_idx on public.plan_warning (service_request_id);
create index plan_warning_robot_idx on public.plan_warning (robot_id);
alter table public.plan_warning enable row level security;
select private.attach_demo_guard('public.plan_warning');

-- Reading: the org's ops and field staff. No direct writes.
revoke all on public.station, public.fleet_planner_org, public.plan_run, public.plan_assignment, public.plan_warning
  from anon, authenticated;
grant select on public.station, public.fleet_planner_org, public.plan_run, public.plan_assignment,
  public.plan_warning to authenticated;
grant all on public.station, public.fleet_planner_org, public.plan_run, public.plan_assignment, public.plan_warning
  to service_role;
create policy station_select on public.station for select to authenticated
using (org_id in (select authz.user_org_ids('{ops,field_staff}')));
create policy fleet_planner_org_select on public.fleet_planner_org for select to authenticated
using (org_id in (select authz.user_org_ids('{ops,field_staff}')));
create policy plan_run_select on public.plan_run for select to authenticated
using (org_id in (select authz.user_org_ids('{ops,field_staff}')));
create policy plan_assignment_select on public.plan_assignment for select to authenticated
using (org_id in (select authz.user_org_ids('{ops,field_staff}')));
create policy plan_warning_select on public.plan_warning for select to authenticated
using (org_id in (select authz.user_org_ids('{ops,field_staff}')));

-- ---------------------------------------------------------------------------
-- 5. Shared pieces: work_forecast's body, the dispatch core
-- ---------------------------------------------------------------------------

-- The body of public.work_forecast (20261129100000_weather_forecast.sql), for
-- the planner too; no authorization here.
create function private.work_forecast_payload(p_parcel_ids uuid[], p_as_of timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_parcels jsonb;
  v_cells jsonb;
begin
  with place as materialized (
    select i.id, i.n, extensions.st_y(x.pt) as lat, extensions.st_x(x.pt) as lon,
           private.forecast_snap(extensions.st_y(x.pt)) as grid_lat,
           private.forecast_snap(extensions.st_x(x.pt)) as grid_lon
    from (select u.id, min(u.n) as n from unnest(p_parcel_ids) with ordinality u (id, n) group by u.id) i
    cross join lateral (select private.weather_parcel_point(i.id) as pt) x
  )
  select
    (select jsonb_agg(jsonb_build_object(
              'parcel_id', p.id, 'lat', p.lat, 'lon', p.lon,
              'cell', private.forecast_cell_key(p.grid_lat, p.grid_lon)) order by p.n)
     from place p),
    (select coalesce(jsonb_object_agg(
              private.forecast_cell_key(c.grid_lat, c.grid_lon),
              private.forecast_cell(c.grid_lat, c.grid_lon, p_as_of)), '{}'::jsonb)
     from (select distinct p.grid_lat, p.grid_lon from place p where p.grid_lat is not null) c)
  into v_parcels, v_cells;

  return jsonb_build_object(
    -- With microseconds: passing it back as p_as_of reads the same rows.
    'as_of', to_char(p_as_of at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'parcels', coalesce(v_parcels, '[]'::jsonb),
    'cells', v_cells
  );
end;
$$;

create or replace function public.work_forecast(p_parcel_ids uuid[], p_as_of timestamptz default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_as_of timestamptz := coalesce(p_as_of, now());
  v_ids uuid[];
begin
  if authz.is_demo_user() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_parcel_ids), 0) not between 1 and 500
     or array_position(p_parcel_ids, null) is not null then
    raise exception 'invalid_input' using errcode = '22023', detail = 'p_parcel_ids';
  end if;
  if not isfinite(v_as_of) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'p_as_of';
  end if;
  v_ids := array(select distinct i from unnest(p_parcel_ids) i);
  if (select count(*) from public.parcel p
      where p.id = any (v_ids) and p.org_id in (select authz.user_org_ids())) <> cardinality(v_ids) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return private.work_forecast_payload(p_parcel_ids, v_as_of);
end;
$$;

-- The dispatch of ops_dispatch_robot_mission (20261202120150_robot_rpc.sql),
-- without the caller's authorization: the same checks, site, mission, event,
-- audit and announcement. p_actor null: the planner (actor role system).
create function private.robot_dispatch(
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
  if t.operation_kind <> 'mowing' then
    raise exception 'invalid_input' using errcode = '22023', detail = 'service_type';
  end if;
  -- One answer for unknown, foreign, inactive and unable robots, and for a
  -- robot of another model than the request's.
  select * into rb from public.robot x where x.id = p_robot_id for share;
  if not found or rb.org_id <> r.org_id or not rb.active
     or not exists (
       select 1 from public.service_type_robot_model sm
       where sm.service_type_id = t.id and sm.robot_model_id = rb.robot_model_id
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

  v_mission := jsonb_build_object('type', 'coverage', 'area', r.number, 'params',
    case when p_angle_deg is null then '{}'::jsonb else jsonb_build_object('angle_deg', p_angle_deg) end);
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
comment on function private.robot_dispatch(uuid, uuid, real, real, uuid, text) is
  'Robot bridge / fleet planner: the dispatch core (checks, site file, coverage mission, event, audit, order_available); no caller authorization.';

-- Ops: as before (20261202120150_robot_rpc.sql); the core is shared.
create or replace function public.ops_dispatch_robot_mission(
  p_request_id uuid,
  p_robot_id uuid,
  p_tree_radius_m real default 0.5,
  p_angle_deg real default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.service_request;
begin
  perform private.assert_not_demo();
  r := private.service_request_for_ops(p_request_id);
  return private.robot_dispatch(r.id, p_robot_id, p_tree_radius_m, p_angle_deg, (select auth.uid()), 'ops');
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Owner notices
-- ---------------------------------------------------------------------------

-- service_scheduled with the estimated number of days (owner decision 6), as
-- private.enqueue_service_notification otherwise. p_ref_id: the request on
-- its first day, a key of its own when the day moved.
create function private.enqueue_service_scheduled(
  r public.service_request,
  p_day date,
  p_days integer,
  p_ref_id uuid
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if private.is_demo_org(r.org_id) then
    return 0;
  end if;
  insert into public.notification (org_id, parcel_id, recipient_user_id, channel, template, vars, ref_id)
  select
    r.org_id, r.parcel_id, pa.user_id,
    case when op.contact_preference = 'whatsapp' then 'whatsapp' else 'sms' end::public.notification_channel,
    'service_scheduled',
    jsonb_strip_nulls(jsonb_build_object('parcel_name', p.name, 'date', to_char(p_day, 'YYYY-MM-DD'),
      'ref', r.number, 'path', '/portal/hizmetler/' || r.id::text,
      'days', case when p_days > 1 then p_days end)),
    p_ref_id
  from public.parcel_access pa
  join public.parcel p on p.id = pa.parcel_id
  left join private.owner_profile op on op.org_id = r.org_id and op.user_id = pa.user_id
  where pa.parcel_id = r.parcel_id
    and pa.role = 'owner'
    and not authz.is_demo_account(pa.user_id)
  on conflict do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Owner decision 8: a committed day that moves is told at once ("iş
-- ertelendi"), once per told day. Returns the day told, or null.
create function private.fleet_postpone_notice(r public.service_request)
returns date
language plpgsql
security definer
set search_path = ''
as $$
begin
  if r.status <> 'scheduled' or r.scheduled_date is null then
    return null;
  end if;
  if exists (
    select 1 from public.plan_assignment a
    where a.service_request_id = r.id and a.postponed_from = r.scheduled_date
  ) then
    return r.scheduled_date;
  end if;
  -- vars.date: the day that was postponed (the message itself names no day).
  perform private.enqueue_service_notification('service_postponed', r.org_id, r.parcel_id, gen_random_uuid(),
    r.number, r.scheduled_date, '/portal/hizmetler/' || r.id::text);
  perform private.log_service_event(r, r.status, 'system', 'İş ertelendi');
  return r.scheduled_date;
end;
$$;

-- The commit of an assignment (owner decision 4, H37): the request gets its
-- day and amount (scheduled; the mowing session) and the owner one notice.
create function private.fleet_commit(p_assignment_id uuid)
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

-- ---------------------------------------------------------------------------
-- 7. Triggering the Edge Function
-- ---------------------------------------------------------------------------

-- POSTs to the fleet-planner Edge Function when Vault holds its URL and the
-- cron secret; null otherwise (local stack, tests).
create function private.fleet_planner_call(p_trigger text, p_org_id uuid, p_reason text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  select s.decrypted_secret into v_url from vault.decrypted_secrets s where s.name = 'fleet_planner_url';
  select s.decrypted_secret into v_secret from vault.decrypted_secrets s where s.name = 'orchados_cron_secret';
  if coalesce(v_url, '') = '' or coalesce(v_secret, '') = '' then
    return null;
  end if;
  return net.http_post(
    url := v_url,
    headers := jsonb_build_object('content-type', 'application/json', 'x-orchados-cron-secret', v_secret),
    body := jsonb_strip_nulls(jsonb_build_object('trigger', p_trigger, 'org_id', p_org_id, 'reason', p_reason)),
    timeout_milliseconds := 120000
  );
end;
$$;

-- An event for an org with the planner on: a run within seconds (at most one
-- call per 20 seconds; the rest is picked up as a rerun or by the next tick).
create function private.fleet_planner_poke(p_org_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_send boolean;
begin
  if not private.fleet_planner_enabled(p_org_id) then
    return;
  end if;
  update public.fleet_planner_org f
  set rerun_requested = true, poke_reason = left(p_reason, 60),
      poked_at = case when f.poked_at is null or f.poked_at < now() - interval '20 seconds' then now() else f.poked_at end
  where f.org_id = p_org_id
  returning f.poked_at = now() into v_send;
  if v_send then
    perform private.fleet_planner_call('event', p_org_id, left(p_reason, 60));
  end if;
end;
$$;

-- pg_cron: every 10 minutes when some org has the planner on.
create function private.dispatch_fleet_planner()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.fleet_planner_org f
    where f.fleet_planner_enabled and not private.is_demo_org(f.org_id)
  ) then
    return null;
  end if;
  return private.fleet_planner_call('tick', null, null);
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Service role: claim, apply, fail
-- ---------------------------------------------------------------------------

create function public.fleet_planner_orgs()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select f.org_id from public.fleet_planner_org f
  where f.fleet_planner_enabled and not private.is_demo_org(f.org_id)
  order by f.org_id;
$$;

-- Earliest and last day of a request (design §5.2): the legal earliest day
-- (15 days after the request, or the next day with early performance); the
-- last day counts the window's days from it (asap 3, within_2_weeks 14,
-- within_month 30, flexible: the season's end).
create function private.fleet_request_days(r public.service_request, out earliest date, out deadline date)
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

-- Starts a run for an org and returns the rule engine's input
-- (supabase/functions/_shared/planner/types.ts PlannerInput, without the
-- verdicts) and the work_forecast payload of its parcels. {skipped} when the
-- planner is off or another run is busy (then the busy run reruns).
-- p_now: the planning clock (tests and the fake fleet); default now().
create function public.fleet_planner_claim(p_org_id uuid, p_trigger text default 'tick', p_now timestamptz default null)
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
      'chargeSlots', s.charge_slots) order by s.id), '[]'::jsonb)
  into v_stations
  from public.station s where s.org_id = p_org_id and s.active;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', rb.id, 'name', rb.name, 'modelId', rb.robot_model_id,
      'stationId', st.id, 'active', rb.active,
      'spec', case when m.mow_rate_m2_h is not null and m.battery_work_min is not null and m.charge_min is not null
                    and m.travel_kmh is not null and m.range_km is not null
               then jsonb_build_object('mowRateM2H', m.mow_rate_m2_h, 'batteryWorkMin', m.battery_work_min,
                      'chargeMin', m.charge_min, 'travelKmh', m.travel_kmh, 'rangeKm', m.range_km) end,
      'downToday', case
        -- Silent for 15 minutes (the robot's own clock is not trusted).
        when rs.received_at is null or rs.received_at < now() - interval '15 minutes' then 'offline'
        -- It refused or failed one of today's planned jobs (the planning
        -- day, not the clock of the mission row).
        else (select case when x.end_reason like 'mission\_rejected%' then 'rejected' else 'failed' end
              from public.plan_assignment x
              where x.robot_id = rb.id and x.status = 'failed'
                and (x.end_reason like 'mission\_rejected%' or x.end_reason like 'mission\_failed%')
                and x.start_day <= v_today and x.start_day + x.day_count > v_today
              order by x.ended_at desc limit 1)
      end,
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
    select r.*, d.earliest, d.deadline, private.weather_parcel_point(r.parcel_id) as pt
    from public.service_request r
    join public.service_type t on t.id = r.service_type_id and t.operation_kind = 'mowing'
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
        or exists (select 1 from public.plan_assignment a where a.service_request_id = r.id and a.status = 'done')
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
      'assignments', v_assignments),
    'forecast', v_forecast);
end;
$$;
comment on function public.fleet_planner_claim(uuid, text, timestamptz) is
  'Fleet planner (service role): starts a run of the org and returns the rule engine input and the forecasts of its parcels; skipped when off or busy.';

-- Writes a run's plan (supabase/functions/_shared/planner/types.ts
-- PlannerOutput): keeps, replaces and moves assignments, tells the owner of a
-- postponed committed day, commits tomorrow, dispatches, pauses and resumes,
-- writes the warnings and closes the run. An assignment that changed since
-- the claim is left alone and the run asks for a rerun.
create function public.fleet_planner_apply(p_run_id uuid, p_result jsonb)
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
      perform private.fleet_postpone_notice(r);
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
      and (run.commit_day is not null or (y.locked and exists (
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
comment on function public.fleet_planner_apply(uuid, jsonb) is
  'Fleet planner (service role): writes a run''s plan (assignments, postponement notices, commits, dispatch, pause, resume, warnings) and closes the run.';

create function public.fleet_planner_fail(p_run_id uuid, p_error text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.plan_run x set status = 'failed', finished_at = now(), error = left(coalesce(p_error, 'error'), 200)
  where x.id = p_run_id and x.status = 'running';
$$;

-- ---------------------------------------------------------------------------
-- 9. Ops
-- ---------------------------------------------------------------------------

create function public.ops_set_fleet_planner_enabled(p_org_id uuid, p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.assert_not_demo();
  perform private.require_ops(p_org_id);
  if p_enabled is null then
    raise exception 'invalid_input' using errcode = '22023', detail = 'enabled';
  end if;
  insert into public.fleet_planner_org as f (org_id, fleet_planner_enabled, updated_by, updated_at)
  values (p_org_id, p_enabled, (select auth.uid()), now())
  on conflict (org_id) do update
  set fleet_planner_enabled = excluded.fleet_planner_enabled, updated_by = excluded.updated_by, updated_at = now();
  perform private.audit(p_org_id, (select auth.uid()), 'ops',
    case when p_enabled then 'fleet_planner.enable' else 'fleet_planner.disable' end, 'fleet_planner', p_org_id, '{}');
  if p_enabled then
    perform private.fleet_planner_poke(p_org_id, 'enabled');
  end if;
end;
$$;

create function public.ops_save_station(
  p_station_id uuid,
  p_org_id uuid,
  p_name text,
  p_lat double precision,
  p_lon double precision,
  p_charge_slots integer,
  p_active boolean default true
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.station;
  v_id uuid;
begin
  perform private.assert_not_demo();
  perform private.require_ops(p_org_id);
  if p_station_id is not null then
    select * into s from public.station x where x.id = p_station_id for update;
    if not found or s.org_id <> p_org_id then
      raise exception 'not_found' using errcode = 'P0002';
    end if;
  end if;
  if p_name is null or length(btrim(p_name)) not between 1 and 80 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'name';
  end if;
  if p_lat is null or p_lon is null or not (p_lat between -90 and 90) or not (p_lon between -180 and 180) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'position';
  end if;
  if p_charge_slots is null or p_charge_slots not between 1 and 50 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'charge_slots';
  end if;
  if p_station_id is null then
    insert into public.station (org_id, name, location, charge_slots, active, created_by)
    values (p_org_id, btrim(p_name), extensions.st_setsrid(extensions.st_makepoint(p_lon, p_lat), 4326),
      p_charge_slots, coalesce(p_active, true), (select auth.uid()))
    returning id into v_id;
  else
    update public.station x
    set name = btrim(p_name), location = extensions.st_setsrid(extensions.st_makepoint(p_lon, p_lat), 4326),
        charge_slots = p_charge_slots, active = coalesce(p_active, x.active)
    where x.id = p_station_id
    returning id into v_id;
  end if;
  perform private.audit(p_org_id, (select auth.uid()), 'ops',
    case when p_station_id is null then 'station.create' else 'station.update' end, 'station', v_id,
    jsonb_build_object('charge_slots', p_charge_slots, 'active', coalesce(p_active, true)));
  perform private.fleet_planner_poke(p_org_id, 'station');
  return v_id;
end;
$$;

create function public.ops_set_robot_home_station(p_robot_id uuid, p_station_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  rb public.robot;
begin
  perform private.assert_not_demo();
  select * into rb from public.robot x where x.id = p_robot_id;
  if not found or rb.org_id not in (select authz.user_org_ids('{ops}')) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.require_ops(rb.org_id);
  if p_station_id is not null and not exists (
    select 1 from public.station s where s.id = p_station_id and s.org_id = rb.org_id and s.active
  ) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'station';
  end if;
  update public.robot x set home_station_id = p_station_id where x.id = rb.id;
  perform private.audit(rb.org_id, (select auth.uid()), 'ops', 'robot.home_station', 'robot', rb.id,
    jsonb_build_object('station_id', p_station_id));
  perform private.fleet_planner_poke(rb.org_id, 'robot_station');
end;
$$;

-- The open (not yet dispatched) assignment for an ops function.
create function private.plan_assignment_for_ops(p_id uuid)
returns public.plan_assignment
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.plan_assignment;
begin
  select * into a from public.plan_assignment x where x.id = p_id;
  if not found or a.org_id not in (select authz.user_org_ids('{ops}')) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.require_ops(a.org_id);
  select * into a from public.plan_assignment x where x.id = p_id for update;
  if a.status not in ('proposed', 'committed') then
    raise exception 'invalid_status' using errcode = 'P0001';
  end if;
  return a;
end;
$$;

-- Lock (the planner never changes it) or unlock an assignment.
create function public.ops_lock_plan_assignment(p_id uuid, p_locked boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.plan_assignment;
begin
  perform private.assert_not_demo();
  a := private.plan_assignment_for_ops(p_id);
  if p_locked is null then
    raise exception 'invalid_input' using errcode = '22023', detail = 'locked';
  end if;
  -- A lock without a robot is a day ops gave: move it instead.
  if not p_locked and a.robot_id is null then
    raise exception 'invalid_status' using errcode = 'P0001', detail = 'no_robot';
  end if;
  update public.plan_assignment x
  set locked = p_locked,
      locked_by = case when p_locked then (select auth.uid()) end,
      locked_at = case when p_locked then now() end
  where x.id = a.id;
  perform private.audit(a.org_id, (select auth.uid()), 'ops',
    case when p_locked then 'plan_assignment.lock' else 'plan_assignment.unlock' end, 'plan_assignment', a.id,
    jsonb_build_object('service_request_id', a.service_request_id));
  if not p_locked then
    perform private.fleet_planner_poke(a.org_id, 'unlock');
  end if;
end;
$$;

-- Move an assignment to another day and/or robot; the new one is locked
-- (design §5.5). The day is tomorrow at the earliest (the owner learns it one
-- day before), today only to change the robot of today's job, within the
-- horizon and not before the legal earliest day. A committed day that moves
-- is told as postponed (decision 8); the new day is committed by the planner.
create function public.ops_move_plan_assignment(p_id uuid, p_day date, p_robot_id uuid default null)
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
  if p_robot_id is not null then
    select * into rb from public.robot x where x.id = p_robot_id;
    if not found or rb.org_id <> a.org_id or not rb.active or rb.home_station_id is null
       or not exists (select 1 from public.service_type_robot_model sm
                      where sm.service_type_id = r.service_type_id and sm.robot_model_id = rb.robot_model_id)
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

-- The amount of an unpriced request, once, when it comes in (owner decision
-- 7); the planner commits only requests with an amount.
create function public.ops_set_service_quote(p_id uuid, p_quote_total_kurus bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.service_request;
begin
  perform private.assert_not_demo();
  r := private.service_request_for_ops(p_id);
  select * into r from public.service_request x where x.id = p_id for update;
  if r.status <> 'requested' then
    raise exception 'invalid_status' using errcode = 'P0001';
  end if;
  if r.estimate_total_kurus is not null then
    raise exception 'invalid_status' using errcode = 'P0001', detail = 'priced';
  end if;
  if p_quote_total_kurus is null or p_quote_total_kurus < 0 or p_quote_total_kurus > 100000000000 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'quote_total';
  end if;
  update public.service_request x set quote_total_kurus = p_quote_total_kurus where x.id = r.id returning * into r;
  perform private.log_service_event(r, r.status, 'ops', 'Tutar girildi');
  perform private.audit(r.org_id, (select auth.uid()), 'ops', 'service_request.quote', 'service_request', r.id,
    jsonb_build_object('quote_total_kurus', p_quote_total_kurus));
end;
$$;

-- "Şimdi planla": a run now (when the Edge Function is configured).
create function public.ops_run_fleet_planner(p_org_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.assert_not_demo();
  perform private.require_ops(p_org_id);
  if not private.fleet_planner_enabled(p_org_id) then
    raise exception 'invalid_status' using errcode = 'P0001', detail = 'planner_disabled';
  end if;
  return private.fleet_planner_call('manual', p_org_id, 'manual') is not null;
end;
$$;

-- ---------------------------------------------------------------------------
-- 10. Triggers
-- ---------------------------------------------------------------------------

create function private.fleet_planner_own_write()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(current_setting('orchados.fleet_planner', true), '') = 'on';
$$;

-- Ops' own "Robota gönder": the request's open assignment goes out with it.
create function private.fleet_on_mission_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.plan_assignment;
begin
  if private.fleet_planner_own_write() or not private.fleet_planner_enabled(new.org_id) then
    return null;
  end if;
  select * into a from public.plan_assignment x
  where x.service_request_id = new.service_request_id and x.status in ('proposed', 'committed') for update;
  if found and a.robot_id is not distinct from new.robot_id
     and a.start_day = (new.dispatched_at at time zone 'Europe/Istanbul')::date then
    update public.plan_assignment x set status = 'dispatched', mission_id = new.id where x.id = a.id;
  else
    if found then
      update public.plan_assignment x set status = 'moved', ended_at = now(), end_reason = 'manual_dispatch'
      where x.id = a.id;
    end if;
    insert into public.plan_assignment (org_id, service_request_id, parcel_id, robot_id, start_day, status,
      reason, mission_id, replaces_id, created_by, committed_at)
    values (new.org_id, new.service_request_id, new.parcel_id, new.robot_id,
      (new.dispatched_at at time zone 'Europe/Istanbul')::date, 'dispatched',
      jsonb_build_object('rule', 'manual_dispatch'), new.id, a.id, new.dispatched_by, now());
  end if;
  perform private.fleet_planner_poke(new.org_id, 'manual_dispatch');
  return null;
end;
$$;
create trigger robot_mission_fleet_insert after insert on public.robot_mission
for each row execute function private.fleet_on_mission_insert();

-- A mission ends, is refused or pauses: the assignment follows and the
-- planner looks again within minutes.
create function private.fleet_on_mission_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.fleet_planner_enabled(new.org_id) then
    return null;
  end if;
  if new.status = 'done' then
    update public.plan_assignment x set status = 'done', ended_at = now(), end_reason = 'mission_done'
    where x.mission_id = new.id and x.status = 'dispatched';
  elsif new.status in ('rejected', 'failed', 'aborted') then
    update public.plan_assignment x set status = 'failed', ended_at = now(),
      end_reason = left('mission_' || new.status::text || coalesce(':' || new.reason, ''), 120)
    where x.mission_id = new.id and x.status = 'dispatched';
  elsif new.status <> 'paused' then
    return null;
  end if;
  perform private.fleet_planner_poke(new.org_id, 'mission_' || new.status::text);
  return null;
end;
$$;
create trigger robot_mission_fleet_status after update of status on public.robot_mission
for each row when (old.status is distinct from new.status)
execute function private.fleet_on_mission_status();

create function private.fleet_on_robot_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.fleet_planner_poke(new.org_id,
    case when old.active and not new.active then 'robot_inactive' else 'robot_changed' end);
  return null;
end;
$$;
create trigger robot_fleet_change after update of active, home_station_id on public.robot
for each row when (old.active is distinct from new.active or old.home_station_id is distinct from new.home_station_id)
execute function private.fleet_on_robot_change();

-- A request cancelled or completed closes its open assignment; a day ops gave
-- by hand (ops_schedule_service_request) becomes a lock on that day.
create function private.fleet_on_request_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.plan_assignment;
begin
  if private.fleet_planner_own_write() or not private.fleet_planner_enabled(new.org_id) then
    return null;
  end if;
  select * into a from public.plan_assignment x
  where x.service_request_id = new.id and x.status in ('proposed', 'committed', 'dispatched') for update;
  if new.status in ('cancelled', 'done') and old.status <> new.status then
    if found and (a.status <> 'dispatched' or new.status = 'done') then
      update public.plan_assignment x
      set status = case when new.status = 'done' then 'done' else 'moved' end::public.plan_assignment_status,
          ended_at = now(), end_reason = 'request_' || new.status::text
      where x.id = a.id;
    end if;
    perform private.fleet_planner_poke(new.org_id, 'request_' || new.status::text);
    return null;
  end if;
  if new.status = 'scheduled' and new.scheduled_date is distinct from old.scheduled_date then
    if found and a.status = 'dispatched' then
      return null;
    end if;
    if found then
      update public.plan_assignment x set status = 'moved', ended_at = now(), end_reason = 'ops_rescheduled'
      where x.id = a.id;
    end if;
    insert into public.plan_assignment (org_id, service_request_id, parcel_id, robot_id, start_day, status,
      locked, locked_by, locked_at, reason, replaces_id, created_by, committed_at)
    values (new.org_id, new.id, new.parcel_id, null, new.scheduled_date, 'committed', true,
      (select auth.uid()), now(), jsonb_build_object('rule', 'ops_scheduled'), a.id, (select auth.uid()), now());
    perform private.fleet_planner_poke(new.org_id, 'ops_scheduled');
  end if;
  return null;
end;
$$;
create trigger service_request_fleet_change after update of status, scheduled_date on public.service_request
for each row execute function private.fleet_on_request_change();

-- ---------------------------------------------------------------------------
-- 11. Requests name no robot model with the planner on (owner decision 2)
-- ---------------------------------------------------------------------------

create or replace function public.customer_request_service(
  p_parcel_id uuid,
  p_service_type_id uuid,
  p_window public.service_window,
  p_note text,
  p_terms_version text,
  p_early_performance boolean default false,
  p_robot_model_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.parcel;
  t public.service_type;
  a record;
  q record;
  w record;
  sp record;
  r public.service_request;
  pr public.service_request;
  v_today date := private.istanbul_today();
  v_in_season boolean;
  v_model uuid;
begin
  perform private.assert_not_demo();
  select * into p from public.parcel x where x.id = p_parcel_id;
  if not found or p.id not in (select authz.user_parcel_ids('{owner}')) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if not private.services_enabled(p.org_id) then
    raise exception 'services_disabled' using errcode = 'P0001';
  end if;
  select * into t from public.service_type x where x.id = p_service_type_id and x.org_id = p.org_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if not t.active or p.status = 'passive' then
    raise exception 'service_inactive' using errcode = 'P0001';
  end if;
  if p_terms_version is null or length(btrim(p_terms_version)) not between 1 and 60
     or btrim(p_terms_version) is distinct from coalesce(
       (private.legal_text_current('service_terms')).version, btrim(p_terms_version)) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'terms_version';
  end if;
  if p_note is not null and length(p_note) > 1000 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'note';
  end if;
  -- The robot model: with the fleet planner on the owner picks the service
  -- and the planner the robot, so a request names no model (the "any robot"
  -- price); otherwise one that can do this service and is active.
  if p_robot_model_id is null then
    v_model := case when private.fleet_planner_enabled(p.org_id) then null
                    else private.service_default_robot_model(t.id) end;
  elsif private.fleet_planner_enabled(p.org_id) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'robot_model';
  elsif exists (
    select 1 from public.service_type_robot_model sm
    join public.robot_model m on m.id = sm.robot_model_id and m.active
    where sm.service_type_id = t.id and sm.robot_model_id = p_robot_model_id
  ) then
    v_model := p_robot_model_id;
  else
    raise exception 'invalid_input' using errcode = '22023', detail = 'robot_model';
  end if;
  select * into a from private.parcel_service_area(p.id) x;
  if a.area_m2 is null then
    raise exception 'area_unknown' using errcode = 'P0001';
  end if;
  t := private.service_type_for_species(t, p.species);
  v_in_season := private.service_in_season(t, v_today);
  if exists (
    select 1 from public.service_request x
    where x.parcel_id = p.id and x.service_type_id = t.id
      and (x.status in ('requested', 'scheduled') or (x.status = 'pre_request' and not v_in_season))
  ) then
    raise exception 'request_open' using errcode = 'P0001';
  end if;
  for pr in
    update public.service_request x
    set status = 'cancelled', cancelled_at = now(), cancelled_by_role = 'owner',
        cancel_reason = 'Talebe çevrildi'
    where x.parcel_id = p.id and x.service_type_id = t.id and x.status = 'pre_request'
    returning *
  loop
    perform private.log_service_event(pr, 'pre_request', 'owner', 'Talebe çevrildi');
  end loop;
  select * into sp from private.service_price(t, v_today, v_model) x;
  select * into q from private.service_quote(a.area_m2, sp.unit_price_kurus, sp.minimum_fee_kurus, sp.vat_rate_bp) x;
  select * into w from private.latest_weed_observation(p.id) x;

  insert into public.service_request (
    org_id, parcel_id, service_type_id, number, status, requested_by, season_year, preferred_window,
    customer_note, terms_version, early_performance_requested, recommended_measurement_id, recommended_weed_height,
    area_m2, area_source, price_list_id, price_list_version, price_per_donum_kurus, minimum_fee_kurus, vat_rate_bp,
    estimate_subtotal_kurus, estimate_vat_kurus, estimate_total_kurus, robot_model_id
  ) values (
    p.org_id, p.id, t.id, private.next_service_request_number(p.org_id),
    case when v_in_season then 'requested' else 'pre_request' end::public.service_request_status,
    (select auth.uid()), extract(year from private.service_season_start(t, v_today))::integer,
    coalesce(p_window, 'flexible'), nullif(btrim(p_note), ''), btrim(p_terms_version), coalesce(p_early_performance, false),
    case when private.service_recommended(t, p.id, w.weed_height, w.observed_at, v_today) then w.measurement_id end,
    case when private.service_recommended(t, p.id, w.weed_height, w.observed_at, v_today) then w.weed_height end,
    a.area_m2, a.area_source, sp.price_list_id, sp.price_list_version, sp.unit_price_kurus, sp.minimum_fee_kurus,
    sp.vat_rate_bp, q.subtotal_kurus, q.vat_kurus, q.total_kurus, v_model
  )
  returning * into r;
  perform private.log_service_event(r, null, 'owner', null);
  perform private.audit(r.org_id, (select auth.uid()), 'customer', 'service_request.create', 'service_request', r.id,
    jsonb_build_object('status', r.status, 'service', t.code, 'season_year', r.season_year,
      'terms_version', r.terms_version, 'early_performance', r.early_performance_requested,
      'price_list_version', r.price_list_version, 'estimate_total_kurus', r.estimate_total_kurus,
      'robot_model', (select m.code from public.robot_model m where m.id = v_model)));
  return r.id;
exception
  when unique_violation then
    raise exception 'request_open' using errcode = 'P0001';
end;
$$;

-- Portal: whether the request form shows robot models (off with the planner).
create function public.portal_fleet_planner_enabled(p_parcel_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.fleet_planner_enabled(p.org_id)
  from public.parcel p
  where p.id = p_parcel_id
    and (p.id in (select authz.user_parcel_ids()) or p.org_id in (select authz.user_org_ids()));
$$;

-- ---------------------------------------------------------------------------
-- 12. Schedule and grants
-- ---------------------------------------------------------------------------

select cron.schedule('fleet-planner', '*/10 * * * *', 'select private.dispatch_fleet_planner()');

do $$
declare
  f text;
begin
  foreach f in array array[
    'private.fleet_planner_enabled(uuid)',
    'private.work_forecast_payload(uuid[], timestamptz)',
    'private.robot_dispatch(uuid, uuid, real, real, uuid, text)',
    'private.enqueue_service_scheduled(public.service_request, date, integer, uuid)',
    'private.fleet_postpone_notice(public.service_request)',
    'private.fleet_commit(uuid)',
    'private.fleet_planner_call(text, uuid, text)',
    'private.fleet_planner_poke(uuid, text)',
    'private.dispatch_fleet_planner()',
    'private.fleet_request_days(public.service_request)',
    'private.plan_assignment_for_ops(uuid)',
    'private.fleet_planner_own_write()',
    'private.fleet_on_mission_insert()',
    'private.fleet_on_mission_status()',
    'private.fleet_on_robot_change()',
    'private.fleet_on_request_change()'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
  foreach f in array array[
    'public.fleet_planner_orgs()',
    'public.fleet_planner_claim(uuid, text, timestamptz)',
    'public.fleet_planner_apply(uuid, jsonb)',
    'public.fleet_planner_fail(uuid, text)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
  foreach f in array array[
    'public.ops_set_fleet_planner_enabled(uuid, boolean)',
    'public.ops_save_station(uuid, uuid, text, double precision, double precision, integer, boolean)',
    'public.ops_set_robot_home_station(uuid, uuid)',
    'public.ops_lock_plan_assignment(uuid, boolean)',
    'public.ops_move_plan_assignment(uuid, date, uuid)',
    'public.ops_set_service_quote(uuid, bigint)',
    'public.ops_run_fleet_planner(uuid)',
    'public.portal_fleet_planner_enabled(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end;
$$;
