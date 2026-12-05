-- Station network, package B2: integration
-- (docs/superpowers/specs/2026-12-05-istasyon-agi-design.md §5.5–5.7, §6.1, §6.6,
-- §7.1–7.2, §9; docs/veri-modeli.md "İstasyon ağı").
--
-- With fleet_planner_org.station_network_enabled on (planner-v3); off, every
-- function here behaves as before and fleet_planner_claim's input is byte
-- for byte what it was (planner-v2):
--
-- 1. fleet_planner_claim adds input.network (active nodes with a place;
--    approved paths whose two nodes are active and whose ends are still
--    within 3 m of their nodes: filtered, never an error), stations' kind,
--    fill point and heading, robots' current station, transit support
--    (state.transit), transitFailed, anchor (the end of today's dispatched
--    or done leg chain) and open relocation, requests' entry node,
--    openRelocations and relocationHistory (supabase/functions/_shared/
--    planner/types.ts, the comment block at its top). A robot's open transit
--    order is not its openMission: it is planned from its anchor.
-- 2. fleet_planner_apply writes plan_leg (planned and committed legs are
--    rewritten each run; dispatched, done, failed and skipped ones are
--    frozen; a past day's left-over legs become skipped), relocation
--    proposals (robot_relocation origin planner), relocation days
--    (planned_day of approved ones) and expiries (as the hourly job:
--    expired, audited as system). A network robot's job is dispatched only
--    after its transit legs of the day: the first one goes out instead (the
--    leg chain, §7.1). method_version planner-v3 is recorded on the run.
-- 3. Dispatch of legs: a transit leg is a robot_mission of kind transit
--    (plan_leg_id; no request, session, parcel or boundary) whose site has the
--    station to dock at ("ST-<first 8 hex>", heading) and the route (the
--    approved paths' lines in the leg's order and direction, densified to
--    ≤ 5 m, named "R-<first 8 hex of the leg id>"), within 4.5 km of its first
--    point. A work order of a network robot carries order.dock {station,
--    route} from reason.path (dock_station_id, dock_edge_ids/dirs:
--    bidirectional paths only; route "R-<first 8 hex of the assignment>").
--    robot_mission.dock holds it; robot_order_message sends it. Sites start
--    with the route (the planner measures 4.5 km from there). A trip to a
--    job goes only with the planner's dispatch of that job, and the job only
--    to a robot at its parcel; a trip to no job (home, a night station, a
--    relocation) goes when the previous order is done
--    (private.fleet_next_leg, also every minute by pg_cron fleet-legs and
--    after every planner run), after a charging stop at its start and with
--    the battery it needs. One writer of an org's legs at a time
--    (private.fleet_legs_lock); a robot whose orders moved since the claim
--    keeps its legs (rerun). A transit refused for charging or busy waits
--    (backed off); a failed or aborted walk, or transit_far: its leg failed,
--    the robot's other legs of the day skipped, robot.transit_failed_at set
--    (transitFailed: off the plan, warning transit_failed) until it docks
--    again, ops marks it at a station or carried it; an in-progress
--    relocation on it fails.
-- 4. Relocations: the first dispatched leg of an approved one makes it
--    in_progress. The hourly job (private.expire_relocation_proposals) also
--    expires an approved self relocation that has not started 7 days after
--    its approval (a vehicle move never expires: warned after 7 days), and
--    fails one in progress for more than 2 days; the planner warns
--    relocation_failed. Kept assignments get this run's reason.path.
-- 5. ops_dispatch_robot_mission with the switch on: only when the robot's
--    last state.position is inside the parcel's approved boundary or within
--    15 m of one of its entry points (else not_at_parcel). ops_set_robot_home_station
--    with the switch on opens an approved vehicle relocation (origin ops)
--    instead of moving the home at once (a robot without a home gets one at
--    once); "Araçla taşındı" (ops_complete_vehicle_relocation) moves it.
-- 6. Spraying (§5.7): the job's fill depot is its refill leg's station, else
--    reason.path.depot_id, else (switch off) the robot's home:
--    ops_spray_prep_list, ops_record_spray_preparation and refill_at.

-- ---------------------------------------------------------------------------
-- 1. Columns
-- ---------------------------------------------------------------------------

alter table public.robot add column transit_failed_at timestamptz;
comment on column public.robot.transit_failed_at is
  'Station network: when the robot''s last transit leg failed; cleared when it reports state.dock at a station or ops marks it at one. Set: off the plan (transit_failed).';

alter table public.robot_mission add column dock jsonb
  check (dock is null or (jsonb_typeof(dock) = 'object' and jsonb_typeof(dock -> 'station') = 'string'
                          and jsonb_typeof(dock -> 'route') = 'string'));
comment on column public.robot_mission.dock is
  'Station network: the order''s order.dock {station, route} (both named in its site); null: none.';

create or replace function private.robot_order_message(m public.robot_mission)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'schema', 'orchados.robot/1',
    'robot_id', m.robot_id,
    'ts', private.robot_ts(now()),
    'order_id', m.id,
    'order_update', m.order_update,
    'site', m.site,
    'mission', m.mission,
    'issued_at', private.robot_ts(m.dispatched_at))
    || case when m.dock is null then '{}'::jsonb else jsonb_build_object('dock', m.dock) end;
$$;
comment on function private.robot_order_message(public.robot_mission) is
  'Robot bridge: the protocol''s order message for a mission (schema orchados.robot/1; dock when the order has one).';

-- ---------------------------------------------------------------------------
-- 2. The planner's input
-- ---------------------------------------------------------------------------

-- An approved path the planner and the robot may use: both nodes active with
-- a place, its ends still within 3 m of them (a node moved under it is
-- filtered out, never an error).
create function private.transit_edge_usable(e public.transit_edge)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select e.status = 'approved'
    and exists (select 1 from public.transit_node n where n.id = e.from_node and n.active)
    and exists (select 1 from public.transit_node n where n.id = e.to_node and n.active)
    and coalesce(extensions.st_distance(extensions.st_startpoint(e.path)::extensions.geography,
          private.transit_node_geom(e.from_node)::extensions.geography) <= 3, false)
    and coalesce(extensions.st_distance(extensions.st_endpoint(e.path)::extensions.geography,
          private.transit_node_geom(e.to_node)::extensions.geography) <= 3, false);
$$;

-- input.network of an org (types.ts): active nodes with a place, usable paths.
create function private.fleet_network_input(p_org_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with node as (
    select n.id, n.kind, n.station_id, n.parcel_id, private.transit_node_geom(n.id) as g
    from public.transit_node n
    where n.org_id = p_org_id and n.active
  )
  select jsonb_build_object(
    'nodes', coalesce((
      select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', n.id, 'kind', n.kind,
          'stationId', n.station_id, 'parcelId', n.parcel_id)) || jsonb_build_object(
          'lat', extensions.st_y(n.g), 'lon', extensions.st_x(n.g)) order by n.id)
      from node n where n.g is not null), '[]'::jsonb),
    'edges', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'from', e.from_node, 'to', e.to_node,
          'lengthM', e.length_m, 'bidirectional', e.bidirectional) order by e.id)
      from public.transit_edge e
      where e.org_id = p_org_id and e.status = 'approved' and private.transit_edge_usable(e)), '[]'::jsonb));
$$;

-- A robot_relocation as the planner reads it (RelocationRecord).
create function private.relocation_record(x public.robot_relocation)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('id', x.id, 'robotId', x.robot_id, 'fromStationId', x.from_station_id,
    'toStationId', x.to_station_id, 'status', x.status, 'mode', x.mode,
    'proposedAt', private.robot_ts(x.proposed_at),
    'decidedAt', case when x.decided_at is not null then private.robot_ts(x.decided_at) end,
    'completedAt', case when x.completed_at is not null then private.robot_ts(x.completed_at) end);
$$;

-- Today's start of a robot in an intraday replan (types.ts Anchor): the end
-- node of its last dispatched or done leg today; at its planned end while
-- dispatched (not before now), now when done. Null: no leg today went out.
create function private.fleet_robot_anchor(p_robot_id uuid, p_day date, p_now timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('nodeId', l.to_node,
    'at', private.robot_ts(case when l.status = 'dispatched' then greatest(l.end_at, p_now) else p_now end),
    -- Where the robot is now (its last leg done): its battery as it reports
    -- it (state.battery.soc × the model's work minutes). A charging stop or
    -- an order still under way: the engine's own (full at a station at the
    -- stop's end, half at a parcel entry).
    'batteryMin', case when l.status = 'done' then (
      select round(least(1, greatest(0, (rs.state #>> '{battery,soc}')::numeric)) * m.battery_work_min)
      from public.robot_state rs
      join public.robot rb on rb.id = rs.robot_id
      join public.robot_model m on m.id = rb.robot_model_id
      where rs.robot_id = p_robot_id and jsonb_typeof(rs.state #> '{battery,soc}') = 'number'
        and m.battery_work_min is not null) end)
  from public.plan_leg l
  join public.transit_node n on n.id = l.to_node and n.active
  where l.robot_id = p_robot_id and l.day = p_day and l.status in ('dispatched', 'done')
  order by l.seq desc
  limit 1;
$$;

-- ---------------------------------------------------------------------------
-- 3. The planner's output: legs and relocations
-- ---------------------------------------------------------------------------

-- Writes a run's legs (types.ts PlannedLeg): today's and later planned and
-- committed legs are replaced; dispatched and done legs freeze and the run's
-- legs of their order are not written again (a failed or skipped order is
-- planned again); a past day's planned or committed legs become skipped. A
-- robot whose orders moved since the claim keeps its legs (rerun). A leg's request maps
-- to the request's open assignment on that robot (work and refill legs
-- without one are dropped). Status: dispatched (the leg of an order already
-- out today), committed (today, and tomorrow once committed), planned.
create function private.fleet_write_legs(run public.plan_run, p_legs jsonb, p_today date, p_tomorrow_committed boolean)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
  v_moved uuid[];
begin
  -- A robot whose orders moved since the claim (a leg went out or ended
  -- meanwhile: the minute job, the end of an order) was planned from an old
  -- anchor: its legs stay as they are and the planner runs again.
  v_moved := array(
    select distinct m.robot_id from public.robot_mission m
    where m.org_id = run.org_id and (m.dispatched_at > run.started_at or m.finished_at > run.started_at));
  if cardinality(v_moved) > 0 then
    update public.fleet_planner_org f set rerun_requested = true where f.org_id = run.org_id;
  end if;
  -- A charging stop of a past day is over; the rest of a past day was not done.
  update public.plan_leg l set status = 'done'
  where l.org_id = run.org_id and l.day < p_today and l.status = 'dispatched' and l.kind = 'charge';
  update public.plan_leg l set status = 'skipped'
  where l.org_id = run.org_id and l.day < p_today and l.status in ('planned', 'committed');
  -- A leg a refused order was sent for (it went back to committed) is kept
  -- as history (skipped); the rest are replaced.
  update public.plan_leg l set status = 'skipped'
  where l.org_id = run.org_id and l.day >= p_today and l.status in ('planned', 'committed')
    and not (l.robot_id = any (v_moved))
    and exists (select 1 from public.robot_mission m where m.plan_leg_id = l.id);
  delete from public.plan_leg l
  where l.org_id = run.org_id and l.day >= p_today and l.status in ('planned', 'committed')
    and not (l.robot_id = any (v_moved));
  with leg as (
    select x, (x ->> 'robotId')::uuid as robot_id, (x ->> 'day')::date as day, x ->> 'kind' as kind,
      (x ->> 'seq')::integer as out_seq
    from jsonb_array_elements(coalesce(p_legs, '[]'::jsonb)) x
    where jsonb_typeof(x) = 'object'
  ),
  mapped as (
    select l.*, a.id as assignment_id, a.status as a_status, a.mission_id as a_mission,
      (select rx.id from public.robot_relocation rx
       where rx.id = (l.x ->> 'relocationId')::uuid and rx.org_id = run.org_id and rx.robot_id = l.robot_id) as relocation_id,
      (select st.id from public.station st where st.id = (l.x ->> 'stationId')::uuid and st.org_id = run.org_id) as station_id
    from leg l
    join public.robot rb on rb.id = l.robot_id and rb.org_id = run.org_id
    left join public.plan_assignment a on a.service_request_id = (l.x ->> 'requestId')::uuid
      and a.org_id = run.org_id and a.robot_id = l.robot_id and a.status in ('proposed', 'committed', 'dispatched')
    where l.day >= p_today and l.kind in ('transit', 'work', 'charge', 'refill', 'night')
      and not (l.robot_id = any (v_moved))
  ),
  kept as (
    select m.* from mapped m
    where not (m.kind in ('work', 'refill') and m.assignment_id is null)
      and not (m.kind in ('charge', 'refill', 'night') and m.station_id is null)
      and not (m.kind = 'transit' and jsonb_array_length(coalesce(m.x -> 'edgeIds', '[]'::jsonb)) = 0)
      -- An order out (or done) today keeps its frozen legs; a failed or
      -- skipped one is planned again.
      and not (m.assignment_id is not null and exists (
        select 1 from public.plan_leg f where f.robot_id = m.robot_id and f.day = m.day
          and f.assignment_id = m.assignment_id and f.status in ('dispatched', 'done')))
  )
  insert into public.plan_leg (org_id, run_id, robot_id, day, seq, kind, assignment_id, relocation_id, station_id,
    from_node, to_node, edge_ids, edge_dirs, start_at, end_at, status, mission_id)
  select run.org_id, run.id, k.robot_id, k.day,
    coalesce((select max(f.seq) from public.plan_leg f where f.robot_id = k.robot_id and f.day = k.day), 0)
      + row_number() over (partition by k.robot_id, k.day order by k.out_seq),
    k.kind, k.assignment_id, k.relocation_id, k.station_id,
    (k.x ->> 'fromNode')::uuid, (k.x ->> 'toNode')::uuid,
    coalesce(array(select e::uuid from jsonb_array_elements_text(coalesce(k.x -> 'edgeIds', '[]'::jsonb)) e), '{}'),
    coalesce(array(select d::boolean from jsonb_array_elements_text(coalesce(k.x -> 'edgeDirs', '[]'::jsonb)) d), '{}'),
    (k.x ->> 'start')::timestamptz, greatest((k.x ->> 'end')::timestamptz, (k.x ->> 'start')::timestamptz),
    case when k.day = p_today and k.a_status = 'dispatched' and exists (
           select 1 from public.robot_mission m where m.id = k.a_mission
             and m.status in ('dispatched', 'accepted', 'running', 'paused')) then 'dispatched'
         when k.day = p_today or (k.day = p_today + 1 and p_tomorrow_committed) then 'committed'
         else 'planned' end,
    case when k.day = p_today and k.a_status = 'dispatched' and exists (
           select 1 from public.robot_mission m where m.id = k.a_mission
             and m.status in ('dispatched', 'accepted', 'running', 'paused')) then k.a_mission end
  from kept k;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- The run's relocation proposals (origin planner, status proposed) and the
-- days of approved relocations. A robot with an open relocation, a station
-- of another org or inactive, is left out. Returns the proposals written.
create function private.fleet_write_relocations(run public.plan_run, p_result jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  x jsonb;
  v_id uuid;
  v_count integer := 0;
begin
  for x in select * from jsonb_array_elements(coalesce(p_result -> 'relocationProposals', '[]'::jsonb)) loop
    if not exists (select 1 from public.robot rb where rb.id = (x ->> 'robotId')::uuid and rb.org_id = run.org_id
                   and rb.active)
       or not exists (select 1 from public.station s where s.id = (x ->> 'toStationId')::uuid
                      and s.org_id = run.org_id and s.active)
       or exists (select 1 from public.robot_relocation y where y.robot_id = (x ->> 'robotId')::uuid
                  and y.status in ('proposed', 'approved', 'in_progress'))
       or (x ->> 'fromStationId') is not distinct from (x ->> 'toStationId') then
      continue;
    end if;
    -- A proposal ops made meanwhile wins (one open per robot).
    insert into public.robot_relocation (org_id, robot_id, from_station_id, to_station_id, origin, mode, reason)
    select run.org_id, rb.id, rb.home_station_id, (x ->> 'toStationId')::uuid, 'planner', 'self',
      case when jsonb_typeof(x -> 'reason') = 'object' and octet_length((x -> 'reason')::text) <= 4096
           then x -> 'reason' else '{}'::jsonb end
    from public.robot rb where rb.id = (x ->> 'robotId')::uuid
      and rb.home_station_id is distinct from (x ->> 'toStationId')::uuid
    on conflict do nothing
    returning id into v_id;
    if v_id is null then
      continue;
    end if;
    perform private.audit(run.org_id, null, 'system', 'robot_relocation.propose', 'robot_relocation', v_id,
      jsonb_build_object('robot_id', x ->> 'robotId', 'to_station_id', x ->> 'toStationId', 'origin', 'planner',
        'run_id', run.id));
    v_count := v_count + 1;
    v_id := null;
  end loop;
  update public.robot_relocation y set planned_day = (d ->> 'day')::date
  from jsonb_array_elements(coalesce(p_result -> 'relocationDays', '[]'::jsonb)) d
  where y.id = (d ->> 'relocationId')::uuid and y.org_id = run.org_id and y.status = 'approved'
    and y.planned_day is distinct from (d ->> 'day')::date;
  return v_count;
end;
$$;

-- A proposal expires (the hourly job's transition and audit; the planner's
-- expireRelocationIds). False: not an open proposal of the org.
create function private.expire_relocation(p_id uuid, p_org_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.robot_relocation;
begin
  update public.robot_relocation x set status = 'expired', decided_at = now()
  where x.id = p_id and x.org_id = p_org_id and x.status = 'proposed'
  returning * into r;
  if not found then
    return false;
  end if;
  perform private.audit(r.org_id, null, 'system', 'robot_relocation.expire', 'robot_relocation', r.id,
    jsonb_build_object('robot_id', r.robot_id, 'to_station_id', r.to_station_id, 'origin', r.origin));
  return true;
end;
$$;

-- pg_cron, hourly (package A's job): proposals older than 2 days expire; an
-- approved self relocation that has not started 7 days after its approval
-- expires (it must not hold the robot forever: no new proposal while it is
-- open); one in progress for more than 2 days fails (the robot never
-- reported docking at the target). A vehicle move (ops carries the robot)
-- never expires: the planner warns while it waits longer than 7 days.
-- Audited as system; the planner is poked and warns relocation_failed.
create or replace function private.expire_relocation_proposals()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_count integer := 0;
  v_orgs uuid[] := '{}';
  v_org uuid;
begin
  for r in
    update public.robot_relocation x set status = 'expired', decided_at = now()
    where x.status = 'proposed' and x.proposed_at < now() - interval '2 days'
    returning x.id, x.org_id, x.robot_id, x.to_station_id, x.origin
  loop
    perform private.audit(r.org_id, null, 'system', 'robot_relocation.expire', 'robot_relocation', r.id,
      jsonb_build_object('robot_id', r.robot_id, 'to_station_id', r.to_station_id, 'origin', r.origin));
    v_orgs := v_orgs || r.org_id;
    v_count := v_count + 1;
  end loop;
  for r in
    update public.robot_relocation x set status = 'expired', completed_at = now()
    where x.status = 'approved' and x.mode = 'self' and x.started_at is null
      and x.decided_at < now() - interval '7 days'
    returning x.id, x.org_id, x.robot_id, x.to_station_id, x.planned_day
  loop
    perform private.audit(r.org_id, null, 'system', 'robot_relocation.expire', 'robot_relocation', r.id,
      jsonb_build_object('robot_id', r.robot_id, 'to_station_id', r.to_station_id, 'was', 'approved',
        'planned_day', r.planned_day));
    v_orgs := v_orgs || r.org_id;
    v_count := v_count + 1;
  end loop;
  for r in
    update public.robot_relocation x set status = 'failed', completed_at = now()
    where x.status = 'in_progress' and x.started_at < now() - interval '2 days'
    returning x.id, x.org_id, x.robot_id, x.to_station_id
  loop
    perform private.audit(r.org_id, null, 'system', 'robot_relocation.fail', 'robot_relocation', r.id,
      jsonb_build_object('robot_id', r.robot_id, 'to_station_id', r.to_station_id, 'why', 'not_arrived'));
    v_orgs := v_orgs || r.org_id;
    v_count := v_count + 1;
  end loop;
  foreach v_org in array array(select distinct o from unnest(v_orgs) o) loop
    perform private.fleet_planner_poke(v_org, 'relocation');
  end loop;
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Building orders on the network
-- ---------------------------------------------------------------------------

-- Did the robot's agent report state.transit (transit missions, order.dock)?
create function private.robot_reports_transit(p_robot_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select rs.state -> 'transit' = 'true'::jsonb from public.robot_state rs where rs.robot_id = p_robot_id),
    false);
$$;

-- The line of approved paths in order and direction (dirs[i]: from -> to),
-- densified to points at most 5 m apart; refused (invalid_input / route)
-- when a path is gone, not usable, walked against a one-way path, not
-- bidirectional where required, or the paths do not join. Out: the line and
-- its first and last node.
create function private.transit_route_line(
  p_org_id uuid,
  p_edge_ids uuid[],
  p_edge_dirs boolean[],
  p_bidirectional_only boolean,
  out line extensions.geometry,
  out first_node uuid,
  out last_node uuid
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  e public.transit_edge;
  g extensions.geometry;
  v_pts extensions.geometry[] := '{}';
  v_from uuid;
  v_to uuid;
  i integer;
  k integer;
begin
  if coalesce(cardinality(p_edge_ids), 0) = 0 or cardinality(p_edge_ids) <> coalesce(cardinality(p_edge_dirs), -1) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'route';
  end if;
  for i in 1 .. cardinality(p_edge_ids) loop
    select * into e from public.transit_edge x where x.id = p_edge_ids[i] and x.org_id = p_org_id;
    if not found or not private.transit_edge_usable(e) or p_edge_dirs[i] is null
       or ((p_bidirectional_only or not p_edge_dirs[i]) and not e.bidirectional) then
      raise exception 'invalid_input' using errcode = '22023', detail = 'route';
    end if;
    v_from := case when p_edge_dirs[i] then e.from_node else e.to_node end;
    v_to := case when p_edge_dirs[i] then e.to_node else e.from_node end;
    if i = 1 then
      first_node := v_from;
    elsif v_from <> last_node then
      raise exception 'invalid_input' using errcode = '22023', detail = 'route';
    end if;
    last_node := v_to;
    g := case when p_edge_dirs[i] then e.path else extensions.st_reverse(e.path) end;
    for k in (case when i = 1 then 1 else 2 end) .. extensions.st_npoints(g) loop
      v_pts := v_pts || extensions.st_pointn(g, k);
    end loop;
  end loop;
  line := extensions.st_segmentize(extensions.st_makeline(v_pts)::extensions.geography, 4.9)::extensions.geometry;
  line := extensions.st_setsrid(line, 4326);
end;
$$;

-- A station as a site feature (maraba station: the docked robot's point and
-- heading); null without a heading.
create function private.station_site_feature(p_station_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('type', 'Feature',
    'properties', jsonb_build_object('kind', 'station', 'name', private.station_dock_name(s.id),
      'heading_deg', s.dock_heading_deg),
    'geometry', extensions.st_asgeojson(s.location, 8)::jsonb)
  from public.station s
  where s.id = p_station_id and s.dock_heading_deg is not null;
$$;

create function private.route_site_feature(p_name text, p_line extensions.geometry)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object('type', 'Feature',
    'properties', jsonb_build_object('kind', 'route', 'name', p_name),
    'geometry', extensions.st_asgeojson(p_line, 8)::jsonb);
$$;

-- Every point of the site within 4.5 km of its first point (the robot
-- refuses a site spreading over 5 km); invalid_input / site_spread otherwise.
create function private.assert_site_spread(p_site jsonb)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_all extensions.geometry;
  v_first extensions.geometry;
  v_max double precision;
begin
  select extensions.st_collect(extensions.st_geomfromgeojson(f -> 'geometry') order by o)
  into v_all
  from jsonb_array_elements(p_site -> 'features') with ordinality as t(f, o);
  if v_all is null then
    return;
  end if;
  v_all := extensions.st_setsrid(v_all, 4326);
  v_first := extensions.st_pointn(extensions.st_exteriorring(extensions.st_geometryn(v_all, 1)), 1);
  if v_first is null then
    v_first := extensions.st_startpoint(extensions.st_geometryn(v_all, 1));
  end if;
  if v_first is null then
    v_first := extensions.st_geometryn(v_all, 1);
  end if;
  select max(extensions.st_distance(d.geom::extensions.geography, v_first::extensions.geography))
  into v_max
  from extensions.st_dumppoints(v_all) d;
  if v_max > 4500 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'site_spread';
  end if;
end;
$$;

-- A work order's order.dock (spec §7.2): for a network robot that reports
-- state.transit, from its open assignment's reason.path (dock_station_id and
-- the bidirectional route from the parcel's entry); {site, dock} with the
-- station and route added to the site. Null: none (switch off, an old agent,
-- no path known: today's order). Refused (invalid_input / dock_route) when
-- the route no longer holds (the planner replans).
create function private.robot_order_dock(r public.service_request, rb public.robot, p_site jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  a public.plan_assignment;
  v_path jsonb;
  v_station uuid;
  v_route record;
  v_name text;
  v_station_f jsonb;
  v_site jsonb;
begin
  if not private.station_network_enabled(r.org_id) or not private.robot_reports_transit(rb.id) then
    return null;
  end if;
  select * into a from public.plan_assignment x
  where x.service_request_id = r.id and x.robot_id = rb.id and x.status in ('proposed', 'committed', 'dispatched');
  v_path := a.reason -> 'path';
  if not found or jsonb_typeof(v_path) is distinct from 'object'
     or jsonb_typeof(v_path -> 'dock_station_id') is distinct from 'string'
     or jsonb_typeof(v_path -> 'dock_edge_ids') is distinct from 'array'
     or jsonb_typeof(v_path -> 'dock_edge_dirs') is distinct from 'array' then
    return null;
  end if;
  v_station := (v_path ->> 'dock_station_id')::uuid;
  begin
    select * into v_route from private.transit_route_line(r.org_id,
      array(select x::uuid from jsonb_array_elements_text(v_path -> 'dock_edge_ids') x),
      array(select x::boolean from jsonb_array_elements_text(v_path -> 'dock_edge_dirs') x), true);
  exception when invalid_text_representation or sqlstate '22023' then
    raise exception 'invalid_input' using errcode = '22023', detail = 'dock_route';
  end;
  -- From the parcel's entry to the dock station's node.
  if not exists (select 1 from public.transit_node n where n.id = v_route.first_node and n.kind = 'parcel_entry'
                 and n.parcel_id = r.parcel_id)
     or not exists (select 1 from public.transit_node n join public.station s on s.id = n.station_id and s.active
                    where n.id = v_route.last_node and n.station_id = v_station) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'dock_route';
  end if;
  v_station_f := private.station_site_feature(v_station);
  if v_station_f is null then
    raise exception 'invalid_input' using errcode = '22023', detail = 'station_no_heading';
  end if;
  v_name := 'R-' || left(a.id::text, 8);
  -- The route first: the site's first point is the parcel's entry, as the
  -- planner measures its 4.5 km (the parcel lies around the entry).
  v_site := jsonb_set(p_site, '{features}',
    jsonb_build_array(private.route_site_feature(v_name, v_route.line)) || (p_site -> 'features')
      || jsonb_build_array(v_station_f));
  perform private.assert_site_spread(v_site);
  return jsonb_build_object('site', v_site,
    'dock', jsonb_build_object('station', private.station_dock_name(v_station), 'route', v_name));
end;
$$;

-- A spraying job's fill depot (spec §5.7): with the switch on,
-- reason.path.depot_id (refreshed every run; order.dock.station of the job
-- is the same depot), else the station of its refill leg on p_day (not
-- skipped or failed); else (and off) the robot's home.
create function private.spray_job_station(p_assignment_id uuid, p_day date default null)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case when private.station_network_enabled(a.org_id) then coalesce(
      (select s.id from public.station s
       where s.id = case when a.reason #>> '{path,depot_id}' ~ '^[0-9a-f-]{36}$'
                         then (a.reason #>> '{path,depot_id}')::uuid end
         and s.org_id = a.org_id),
      (select l.station_id from public.plan_leg l
       where l.assignment_id = a.id and l.kind = 'refill' and l.station_id is not null
         and l.status not in ('skipped', 'failed') and (p_day is null or l.day = p_day)
       order by l.day, l.seq limit 1),
      rb.home_station_id)
    else rb.home_station_id end
  from public.plan_assignment a
  join public.robot rb on rb.id = a.robot_id
  where a.id = p_assignment_id;
$$;

-- The same for a request on a robot (its open assignment there); else home.
create function private.spray_request_station(p_request_id uuid, p_robot_id uuid, p_home uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select private.spray_job_station(a.id, private.istanbul_today()) from public.plan_assignment a
    where a.service_request_id = p_request_id and a.robot_id = p_robot_id
      and a.status in ('proposed', 'committed', 'dispatched')
    limit 1), p_home);
$$;


-- ---------------------------------------------------------------------------
-- 5. Dispatching legs (spec §7.1)
-- ---------------------------------------------------------------------------

-- One writer of an org's legs at a time: the minute job, the end of an
-- order and the planner's apply take this lock (transaction scoped).
create function private.fleet_legs_lock(p_org_id uuid)
returns void
language sql
volatile
set search_path = ''
as $$
  select pg_advisory_xact_lock(hashtextextended('fleet_legs:' || p_org_id::text, 0));
$$;

-- Is the robot (its last state.position) inside the parcel's approved
-- boundary or within 15 m of one of its entry points (spec §7.1)?
create function private.robot_at_parcel(p_robot_id uuid, p_parcel_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with pos as (
    select extensions.st_setsrid(extensions.st_makepoint((rs.state #>> '{position,lon}')::double precision,
      (rs.state #>> '{position,lat}')::double precision), 4326) as pt
    from public.robot_state rs
    where rs.robot_id = p_robot_id and jsonb_typeof(rs.state #> '{position,lat}') = 'number'
      and jsonb_typeof(rs.state #> '{position,lon}') = 'number'
  )
  select coalesce((
    select exists (
        select 1 from (
          select b.geom from public.boundary b
          where b.parcel_id = p_parcel_id and b.owner_approved_at is not null
          order by b.version desc limit 1) b
        where extensions.st_covers(b.geom, pos.pt))
      or exists (
        select 1 from public.zone z
        where z.parcel_id = p_parcel_id and z.kind = 'entry_point'
          and extensions.st_dwithin(z.geom::extensions.geography, pos.pt::extensions.geography, 15))
    from pos), false);
$$;

-- No transit order to this robot now: one was refused for charging or being
-- busy in the last 5 minutes (or before its ready_at), or three transit
-- orders were refused or failed in the last hour (no tight resend loop).
create function private.robot_transit_held(p_robot_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
      select 1 from public.robot_mission m
      where m.robot_id = p_robot_id and m.kind = 'transit' and m.status = 'rejected'
        and (m.finished_at > now() - interval '5 minutes' or m.ready_at > now()))
    or (select count(*) from public.robot_mission m
        where m.robot_id = p_robot_id and m.kind = 'transit' and m.status in ('rejected', 'failed', 'aborted')
          and m.finished_at > now() - interval '1 hour') >= 3;
$$;

-- Is a transit leg due at p_now? After a charging stop (or a refill) since
-- the previous order: at its planned start and with the battery the leg
-- needs (its minutes plus the 15 % reserve, from state.battery.soc; unknown:
-- the time only). As the day's first order: from 15 minutes before its start.
-- Right after a done order: at once.
create function private.fleet_leg_ready(p_leg public.plan_leg, p_now timestamptz)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_prev smallint;
  v_soc numeric;
  v_work integer;
begin
  select max(x.seq) into v_prev from public.plan_leg x
  where x.robot_id = p_leg.robot_id and x.day = p_leg.day and x.seq < p_leg.seq and x.kind in ('transit', 'work')
    and x.status not in ('failed', 'skipped');
  if exists (select 1 from public.plan_leg c where c.robot_id = p_leg.robot_id and c.day = p_leg.day
             and c.seq < p_leg.seq and c.seq > coalesce(v_prev, 0) and c.kind in ('charge', 'refill')) then
    if p_now < p_leg.start_at then
      return false;
    end if;
    select case when jsonb_typeof(rs.state #> '{battery,soc}') = 'number' then (rs.state #>> '{battery,soc}')::numeric end,
      m.battery_work_min
    into v_soc, v_work
    from public.robot rb
    join public.robot_model m on m.id = rb.robot_model_id
    left join public.robot_state rs on rs.robot_id = rb.id
    where rb.id = p_leg.robot_id;
    return v_soc is null or v_work is null
      or v_soc >= least(1, extract(epoch from (p_leg.end_at - p_leg.start_at)) / 60 / v_work + 0.15);
  end if;
  if v_prev is null then
    return p_now >= p_leg.start_at - interval '15 minutes';
  end if;
  return true;
end;
$$;

-- A transit leg as a robot order (no caller authorization): the robot must be
-- active, free, report state.transit, not be off the plan after a failed
-- transit and not held (robot_transit_held). The site: the route first, the
-- parcel's area when the leg starts at its entry (the robot finds the
-- route's start inside it), the start station, the station to dock at and
-- the order.dock route (bidirectional). The leg becomes dispatched; earlier charging and
-- night legs of its day are done, earlier unsent orders skipped; an approved
-- relocation it walks for is in_progress from now.
create function private.dispatch_transit_leg(p_leg_id uuid, p_actor uuid, p_actor_role text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  l public.plan_leg;
  rb public.robot;
  rel public.robot_relocation;
  v_route record;
  v_dock_route record;
  v_name text;
  v_dock_name text;
  v_from public.transit_node;
  v_features jsonb := '[]'::jsonb;
  v_f jsonb;
  v_area text;
  v_area_geom extensions.geometry;
  v_site jsonb;
  v_mission jsonb;
  v_dock jsonb;
  v_id uuid;
  v_k integer;
  v_n integer;
begin
  select * into l from public.plan_leg x where x.id = p_leg_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if l.kind <> 'transit' or l.status not in ('planned', 'committed') then
    raise exception 'invalid_status' using errcode = 'P0001', detail = 'leg';
  end if;
  select * into rb from public.robot x where x.id = l.robot_id for share;
  if not rb.active then
    raise exception 'invalid_input' using errcode = '22023', detail = 'robot';
  end if;
  if rb.transit_failed_at is not null then
    raise exception 'invalid_status' using errcode = 'P0001', detail = 'transit_failed';
  end if;
  -- An old agent never gets a transit order (robot_no_transit).
  if not private.robot_reports_transit(rb.id) then
    raise exception 'invalid_status' using errcode = 'P0001', detail = 'robot_no_transit';
  end if;
  if private.robot_transit_held(rb.id) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'robot_busy';
  end if;
  select * into v_route from private.transit_route_line(l.org_id, l.edge_ids, l.edge_dirs, false);
  if v_route.first_node <> l.from_node or v_route.last_node <> l.to_node then
    raise exception 'invalid_input' using errcode = '22023', detail = 'route';
  end if;
  v_name := 'R-' || left(l.id::text, 8);
  -- The route first: the site's first point is where the route starts, as
  -- the planner measures its 4.5 km.
  v_features := jsonb_build_array(private.route_site_feature(v_name, v_route.line));
  select * into v_from from public.transit_node n where n.id = l.from_node;
  -- From a parcel's entry: the parcel's area (approved boundary).
  if v_from.kind = 'parcel_entry' then
    select b.geom into v_area_geom from public.boundary b
    where b.parcel_id = v_from.parcel_id and b.owner_approved_at is not null
    order by b.version desc limit 1;
    if v_area_geom is not null then
      v_area := 'P-' || left(v_from.parcel_id::text, 8);
      v_features := v_features || jsonb_build_object('type', 'Feature',
        'properties', jsonb_build_object('kind', 'area', 'name', v_area),
        'geometry', extensions.st_asgeojson(v_area_geom, 8)::jsonb);
    end if;
  elsif v_from.kind = 'station' then
    v_f := private.station_site_feature(v_from.station_id);
    if v_f is not null and v_from.station_id is distinct from l.station_id then
      v_features := v_features || v_f;
    end if;
  end if;
  -- Docking at the end: the station (it needs a heading) and the order.dock
  -- route, walked back the same way: bidirectional paths only. The whole
  -- route when it is; else its bidirectional tail into the station; none:
  -- the leg cannot dock (no_dock).
  if l.station_id is not null then
    v_f := private.station_site_feature(l.station_id);
    if v_f is null or not exists (select 1 from public.transit_node n where n.id = l.to_node
                                  and n.station_id = l.station_id) then
      raise exception 'invalid_input' using errcode = '22023', detail = 'station_no_heading';
    end if;
    v_features := v_features || v_f;
    v_n := cardinality(l.edge_ids);
    v_k := v_n;
    while v_k >= 1 and exists (select 1 from public.transit_edge e where e.id = l.edge_ids[v_k] and e.bidirectional) loop
      v_k := v_k - 1;
    end loop;
    if v_k = v_n then
      raise exception 'invalid_input' using errcode = '22023', detail = 'no_dock';
    elsif v_k = 0 then
      v_dock_name := v_name;
    else
      select * into v_dock_route from private.transit_route_line(l.org_id, l.edge_ids[v_k + 1:v_n],
        l.edge_dirs[v_k + 1:v_n], true);
      v_dock_name := v_name || '-dock';
      v_features := v_features || private.route_site_feature(v_dock_name, v_dock_route.line);
    end if;
    v_dock := jsonb_build_object('station', private.station_dock_name(l.station_id), 'route', v_dock_name);
  end if;
  v_site := jsonb_build_object('type', 'FeatureCollection', 'features', v_features);
  perform private.assert_site_spread(v_site);
  v_mission := jsonb_build_object('type', 'transit', 'route', v_name,
    'params', jsonb_build_object('dock', l.station_id is not null, 'max_offset_m', 3.0))
    || case when v_area is not null then jsonb_build_object('area', v_area) else '{}'::jsonb end;
  begin
    insert into public.robot_mission (org_id, robot_id, kind, plan_leg_id, site, mission, dock, dispatched_by)
    values (l.org_id, rb.id, 'transit', l.id, v_site, v_mission, v_dock, p_actor)
    returning id into v_id;
  exception when unique_violation then
    raise exception 'invalid_input' using errcode = '22023', detail = 'robot_busy';
  end;
  update public.plan_leg x set status = 'dispatched', mission_id = v_id where x.id = l.id;
  -- The legs before it: a charging stop (also one held since its docking)
  -- or a night is over, an order not sent is skipped.
  update public.plan_leg x
  set status = case when x.kind in ('charge', 'night') or (x.kind = 'refill' and x.mission_id is null
                      and not exists (select 1 from public.plan_leg w where w.assignment_id = x.assignment_id
                                      and w.day = x.day and w.kind = 'work' and w.seq < x.seq))
                    then 'done' else 'skipped' end
  where x.robot_id = l.robot_id and x.day = l.day and x.seq < l.seq
    and (x.status in ('planned', 'committed') or (x.status = 'dispatched' and x.kind = 'charge'));
  if l.relocation_id is not null then
    select * into rel from public.robot_relocation x where x.id = l.relocation_id for update;
    if found and rel.status = 'approved' then
      update public.robot_relocation x set status = 'in_progress', started_at = now() where x.id = rel.id;
      perform private.audit(rel.org_id, p_actor, p_actor_role, 'robot_relocation.start', 'robot_relocation', rel.id,
        jsonb_build_object('robot_id', rel.robot_id, 'to_station_id', rel.to_station_id, 'mission_id', v_id));
    end if;
  end if;
  insert into public.robot_mission_event (org_id, mission_id, robot_id, kind, payload)
  values (l.org_id, v_id, rb.id, 'dispatched',
    jsonb_strip_nulls(jsonb_build_object('plan_leg_id', l.id, 'kind', 'transit',
      'by', case when p_actor is null then 'planner' end)));
  perform private.audit(l.org_id, p_actor, p_actor_role, 'robot_mission.dispatch', 'robot_mission', v_id,
    jsonb_build_object('plan_leg_id', l.id, 'robot_id', rb.id, 'kind', 'transit', 'station_id', l.station_id,
      'relocation_id', l.relocation_id));
  perform private.robot_broadcast(rb.id, 'order_available', jsonb_build_object('order_id', v_id));
  return v_id;
end;
$$;

-- Sends a transit leg; when it cannot go (the route changed, a station lost
-- its heading, the robot cannot take it) the leg is skipped, the planner is
-- poked (it lays the day out again) and, inside a run, dispatch_failed is
-- warned. Null: not sent.
create function private.fleet_send_transit(p_leg_id uuid, p_run_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  l public.plan_leg;
  v_detail text;
begin
  return private.dispatch_transit_leg(p_leg_id, null, 'system');
exception
  when sqlstate '22023' or sqlstate 'P0001' or sqlstate 'P0002' then
    get stacked diagnostics v_detail = pg_exception_detail;
    -- A busy robot keeps its leg (the next order goes when it is free).
    if v_detail = 'robot_busy' then
      return null;
    end if;
    update public.plan_leg x set status = 'skipped'
    where x.id = p_leg_id and x.status in ('planned', 'committed')
    returning * into l;
    if p_run_id is not null and l.id is not null then
      insert into public.plan_warning (org_id, run_id, robot_id, code, detail)
      values (l.org_id, p_run_id, l.robot_id,
        case v_detail when 'robot_no_transit' then 'robot_no_transit' when 'no_dock' then 'no_path'
          else 'dispatch_failed' end,
        jsonb_build_object('error', sqlerrm, 'detail', nullif(v_detail, ''), 'plan_leg_id', l.id, 'kind', 'transit')
          || case when v_detail = 'no_dock' then jsonb_build_object('why', 'no_dock') else '{}'::jsonb end);
    elsif l.id is not null then
      perform private.fleet_planner_poke(l.org_id, 'leg_failed');
    end if;
    return null;
end;
$$;

-- The robot's next transit leg of the day, when it is due (§7.1): the robot
-- is free, on the plan and not held, the previous order of the day is done,
-- the trip leads to no job (home, a night station, a relocation) and the
-- leg is ready (fleet_leg_ready: at once after an order, at its start after
-- a charging stop with the battery it needs, from 15 minutes before its
-- start as the day's first order). A trip to a job goes with the planner's
-- dispatch of that job (fleet_planner_apply). Under the org's legs lock.
-- Returns the mission sent, or null.
create function private.fleet_next_leg(p_robot_id uuid, p_day date, p_now timestamptz, p_run_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  rb public.robot;
  l public.plan_leg;
  p public.plan_leg;
  v_to_job boolean;
begin
  select * into rb from public.robot x where x.id = p_robot_id;
  if not found or not rb.active or rb.transit_failed_at is not null
     or not private.station_network_enabled(rb.org_id) then
    return null;
  end if;
  perform private.fleet_legs_lock(rb.org_id);
  if exists (select 1 from public.robot_mission m where m.robot_id = rb.id
             and m.status in ('dispatched', 'accepted', 'running', 'paused')) then
    return null;
  end if;
  -- The next order-carrying leg not sent yet.
  select * into l from public.plan_leg x
  where x.robot_id = rb.id and x.day = p_day and x.status in ('planned', 'committed') and x.kind in ('transit', 'work')
  order by x.seq limit 1;
  if not found or l.kind <> 'transit' or l.status <> 'committed' then
    return null;
  end if;
  -- The previous order of the day (a failed or skipped one broke the chain:
  -- the day goes on from the planner's new legs as from its start).
  select * into p from public.plan_leg x
  where x.robot_id = rb.id and x.day = p_day and x.seq < l.seq and x.kind in ('transit', 'work')
    and x.status not in ('failed', 'skipped')
  order by x.seq desc limit 1;
  if found and p.status <> 'done' then
    return null;
  end if;
  -- A trip that ends at a job (a work leg before the next night) goes only
  -- with the planner's dispatch of that job (its weather, spraying holds,
  -- tank preparation and start), never here, not even mid-chain.
  select exists (
    select 1 from public.plan_leg w
    where w.robot_id = rb.id and w.day = p_day and w.seq > l.seq and w.kind = 'work'
      and not exists (select 1 from public.plan_leg n where n.robot_id = rb.id and n.day = p_day
                      and n.kind = 'night' and n.seq > l.seq and n.seq < w.seq)
  ) into v_to_job;
  if v_to_job or not private.fleet_leg_ready(l, p_now) or private.robot_transit_held(rb.id) then
    return null;
  end if;
  return private.fleet_send_transit(l.id, p_run_id);
end;
$$;

-- pg_cron, every minute: the due transit legs of the orgs with the station
-- network on (between planner runs: a chain after a charging stop, the
-- morning's first trip of a relocation day).
create function private.fleet_leg_tick()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_robot record;
  v_count integer := 0;
begin
  for v_robot in
    select rb.id from public.robot rb
    join public.fleet_planner_org f on f.org_id = rb.org_id
    where f.fleet_planner_enabled and f.station_network_enabled and rb.active and rb.transit_failed_at is null
      and not private.is_demo_org(rb.org_id)
      and exists (select 1 from public.plan_leg l where l.robot_id = rb.id and l.day = private.istanbul_today()
                  and l.status = 'committed' and l.kind = 'transit')
    order by rb.id
  loop
    if private.fleet_next_leg(v_robot.id, private.istanbul_today(), now(), null) is not null then
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end;
$$;
select cron.schedule('fleet-legs', '* * * * *', 'select private.fleet_leg_tick()');

-- A service order goes out (the planner or ops): the job's legs of that day
-- on that robot are dispatched with it; earlier legs not sent are skipped
-- (charging and nights done).
create function private.fleet_legs_on_service_dispatch()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- The planning clock's day (the fake fleet moves a clock; production: now).
  v_day date := (private.fleet_planning_time(new.org_id, new.dispatched_at) at time zone 'Europe/Istanbul')::date;
  v_first smallint;
begin
  if not private.station_network_enabled(new.org_id) then
    return null;
  end if;
  update public.plan_leg l set status = 'dispatched', mission_id = new.id
  from public.plan_assignment a
  where a.service_request_id = new.service_request_id and l.assignment_id = a.id and l.robot_id = new.robot_id
    and l.day = v_day and l.status in ('planned', 'committed');
  select min(l.seq) into v_first from public.plan_leg l where l.mission_id = new.id;
  if v_first is not null then
    update public.plan_leg x
    set status = case when x.kind in ('charge', 'night', 'refill') and x.mission_id is null then 'done' else 'skipped' end
    where x.robot_id = new.robot_id and x.day = v_day and x.seq < v_first and x.status in ('planned', 'committed');
  end if;
  return null;
end;
$$;
create trigger robot_mission_legs_dispatch after insert on public.robot_mission
for each row when (new.kind = 'service') execute function private.fleet_legs_on_service_dispatch();

-- An order ends (§7.1): its legs follow. Done: the night right after a
-- docking transit is done, a charging stop right after it is held, and the
-- robot's next transit goes when due. A transit refused for charging, busy
-- or undock_failed waits to be sent again. One refused for another reason
-- (but transit_far) fails its leg only. A walk that failed (failed:
-- off_route, dock_failed; refused: transit_far; aborted): the leg failed,
-- the robot's other legs of the day skipped, the robot off the plan until it
-- docks again (transit_failed_at), an in-progress relocation on it failed.
create function private.fleet_legs_on_mission_end()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  l public.plan_leg;
  rel public.robot_relocation;
  v_reason text := coalesce(new.reason, '');
begin
  if not private.station_network_enabled(new.org_id) then
    return null;
  end if;
  perform private.fleet_legs_lock(new.org_id);
  if new.status = 'done' then
    update public.plan_leg x set status = 'done' where x.mission_id = new.id and x.status = 'dispatched';
    select * into l from public.plan_leg x where x.mission_id = new.id order by x.day desc, x.seq desc limit 1;
    if not found then
      return null;
    end if;
    if new.kind = 'transit' and l.station_id is not null then
      -- Docked: the night right after it is done; a charging stop right
      -- after it is under way (held, with this order, until the next leg
      -- goes: fleet_leg_ready waits for its end and the battery).
      update public.plan_leg x
      set status = case when x.kind = 'night' then 'done' else 'dispatched' end,
          mission_id = case when x.kind = 'charge' then new.id else x.mission_id end
      where x.robot_id = l.robot_id and x.day = l.day and x.seq > l.seq and x.kind in ('night', 'charge')
        and x.station_id = l.station_id and x.status in ('planned', 'committed')
        and not exists (select 1 from public.plan_leg y where y.robot_id = l.robot_id and y.day = l.day
                        and y.seq > l.seq and y.seq < x.seq and y.kind in ('transit', 'work', 'refill'));
    end if;
    perform private.fleet_next_leg(new.robot_id, l.day, private.fleet_planning_time(new.org_id, now()), null);
    return null;
  end if;
  if new.status not in ('failed', 'rejected', 'aborted') then
    return null;
  end if;
  select * into l from public.plan_leg x where x.mission_id = new.id and x.status = 'dispatched'
  order by x.day desc, x.seq desc limit 1;
  if l.id is null then
    return null;
  end if;
  -- A transit refused without walking (charging, busy, could not undock):
  -- the leg waits to be sent again (robot_transit_held backs off).
  if new.kind = 'transit' and new.status = 'rejected'
     and v_reason in ('charging', 'busy', 'robot_busy', 'undock_failed') then
    update public.plan_leg x set status = 'committed', mission_id = null
    where x.mission_id = new.id and x.status = 'dispatched';
    -- A relocation that has not moved yet is not under way.
    if l.relocation_id is not null and not exists (
      select 1 from public.plan_leg y where y.relocation_id = l.relocation_id and y.status in ('dispatched', 'done')) then
      update public.robot_relocation x set status = 'approved', started_at = null
      where x.id = l.relocation_id and x.status = 'in_progress';
    end if;
    return null;
  end if;
  update public.plan_leg x set status = 'failed' where x.mission_id = new.id and x.status = 'dispatched';
  if new.kind <> 'transit' then
    return null;
  end if;
  -- Refused for another reason (an order the agent cannot take): the robot
  -- did not move; the planner lays the day out again (held after three).
  if new.status = 'rejected' and v_reason <> 'transit_far' then
    return null;
  end if;
  -- The walk failed (off_route, dock_failed, aborted on the way, or the robot
  -- is far from the route: transit_far): the rest of the day is skipped, the
  -- robot is off the plan until it docks, a walking relocation failed.
  update public.plan_leg x set status = 'skipped'
  where x.robot_id = new.robot_id and x.day = l.day and x.status in ('planned', 'committed');
  update public.robot x set transit_failed_at = now() where x.id = new.robot_id;
  perform private.audit(new.org_id, null, 'system', 'robot.transit_failed', 'robot', new.robot_id,
    jsonb_build_object('mission_id', new.id, 'plan_leg_id', l.id, 'status', new.status, 'reason', new.reason));
  select * into rel from public.robot_relocation x
  where x.robot_id = new.robot_id and x.status = 'in_progress' for update;
  if found then
    update public.robot_relocation x set status = 'failed', completed_at = now() where x.id = rel.id;
    perform private.audit(rel.org_id, null, 'system', 'robot_relocation.fail', 'robot_relocation', rel.id,
      jsonb_build_object('robot_id', rel.robot_id, 'to_station_id', rel.to_station_id, 'mission_id', new.id,
        'why', 'transit_failed'));
  end if;
  return null;
end;
$$;
create trigger robot_mission_legs_end after update of status on public.robot_mission
for each row when (old.status is distinct from new.status) execute function private.fleet_legs_on_mission_end();

-- state.dock at a station (package A's trigger) also puts a robot back on
-- the plan after a failed transit, when it docked after the failure.
create or replace function private.robot_state_dock()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_dock text;
  v_station uuid;
  v_count integer;
  v_failed boolean;
begin
  if jsonb_typeof(new.state -> 'dock') is distinct from 'string' then
    return null;
  end if;
  v_dock := new.state ->> 'dock';
  if v_dock !~ '^ST-[0-9a-f]{8}$' then
    return null;
  end if;
  select min(s.id::text)::uuid, count(*) into v_station, v_count
  from public.station s
  where s.org_id = new.org_id and s.active and private.station_dock_name(s.id) = v_dock;
  if v_count <> 1 then
    return null;
  end if;
  -- Off the plan after a failed walk: back on only by a docking after it
  -- (the dock changes, or charging starts there), never by the same report
  -- of a robot that stayed docked.
  select x.transit_failed_at is not null into v_failed from public.robot x where x.id = new.robot_id;
  v_failed := v_failed and (tg_op = 'INSERT'
    or old.state ->> 'dock' is distinct from v_dock
    or (coalesce(new.state #>> '{battery,supervisor}', '') = 'CHARGING'
        and coalesce(old.state #>> '{battery,supervisor}', '') <> 'CHARGING')
    or (new.mission_state = 'charging' and old.mission_state <> 'charging'));
  update public.robot x set current_station_id = v_station
  where x.id = new.robot_id and x.current_station_id is distinct from v_station;
  if v_failed then
    update public.robot x set transit_failed_at = null where x.id = new.robot_id;
  end if;
  perform private.relocation_arrived(new.robot_id, v_station, null);
  if v_failed then
    perform private.fleet_planner_poke(new.org_id, 'robot_station');
  end if;
  return null;
end;
$$;

-- Ops: the robot was brought to a station (it stalled on the way); it is
-- back on the plan.
create or replace function public.ops_set_robot_current_station(p_robot_id uuid, p_station_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  rb public.robot;
begin
  perform private.assert_not_demo();
  select * into rb from public.robot x where x.id = p_robot_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.require_ops(rb.org_id);
  if p_station_id is null or not exists (
    select 1 from public.station s where s.id = p_station_id and s.org_id = rb.org_id and s.active
  ) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'station';
  end if;
  update public.robot x set current_station_id = p_station_id, transit_failed_at = null where x.id = rb.id;
  perform private.audit(rb.org_id, (select auth.uid()), 'ops', 'robot.current_station', 'robot', rb.id,
    jsonb_build_object('station_id', p_station_id, 'was', rb.current_station_id,
      'transit_failed_at', rb.transit_failed_at));
  perform private.relocation_arrived(rb.id, p_station_id, (select auth.uid()));
  perform private.fleet_planner_poke(rb.org_id, 'robot_station');
end;
$$;

-- The robot was carried to the target station (package A's function): done
-- now, the home and current station change, and a robot off the plan after
-- a failed walk is back on it (a carried robot's charging starts without a
-- docking sequence, so it never reports state.dock).
create or replace function public.ops_complete_vehicle_relocation(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.robot_relocation;
begin
  perform private.assert_not_demo();
  select * into r from public.robot_relocation x where x.id = p_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.require_ops(r.org_id);
  if r.status not in ('proposed', 'approved', 'in_progress', 'failed') then
    raise exception 'invalid_status' using errcode = 'P0001', detail = r.status;
  end if;
  if r.status = 'proposed' and r.proposed_at < now() - interval '2 days' then
    raise exception 'invalid_status' using errcode = 'P0001', detail = 'expired';
  end if;
  -- A failed relocation is not moved under another open one.
  if r.status = 'failed' and exists (select 1 from public.robot_relocation x
    where x.robot_id = r.robot_id and x.id <> r.id and x.status in ('proposed', 'approved', 'in_progress')) then
    raise exception 'invalid_status' using errcode = 'P0001', detail = 'open_relocation';
  end if;
  if not exists (select 1 from public.station s where s.id = r.to_station_id and s.active) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'station';
  end if;
  update public.robot_relocation x
  set status = 'done', mode = 'vehicle', completed_at = now(),
      decided_by = coalesce(x.decided_by, (select auth.uid())), decided_at = coalesce(x.decided_at, now())
  where x.id = r.id;
  update public.robot x set home_station_id = r.to_station_id, current_station_id = r.to_station_id,
    transit_failed_at = null
  where x.id = r.robot_id;
  perform private.audit(r.org_id, (select auth.uid()), 'ops', 'robot_relocation.done', 'robot_relocation', r.id,
    jsonb_build_object('robot_id', r.robot_id, 'from_station_id', r.from_station_id,
      'to_station_id', r.to_station_id, 'mode', 'vehicle', 'was', r.status));
  perform private.fleet_planner_poke(r.org_id, 'relocation');
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Ops' manual dispatch and home change with the switch on
-- ---------------------------------------------------------------------------

-- Ops' "Robota gönder" (spec §7.1): with the station network on only when
-- the robot (its last state.position) is inside the parcel's approved
-- boundary or within 15 m of one of its entry points; else not_at_parcel
-- (the screen: "Planlayıcıya bırak ya da günü kilitle").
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
  if private.station_network_enabled(r.org_id)
     and not (exists (select 1 from public.robot rb where rb.id = p_robot_id and rb.org_id = r.org_id)
              and private.robot_at_parcel(p_robot_id, r.parcel_id)) then
    raise exception 'not_at_parcel' using errcode = 'P0001', detail = 'not_at_parcel',
      hint = 'Planlayıcıya bırak ya da günü kilitle';
  end if;
  return private.robot_dispatch(r.id, p_robot_id, p_tree_radius_m, p_angle_deg, (select auth.uid()), 'ops');
end;
$$;

-- Ops' home choice (/operasyon/robotlar). With the station network on, a
-- robot that has a home is not moved at once: an approved vehicle relocation
-- (origin ops) is opened and "Araçla taşındı" (ops_complete_vehicle_relocation)
-- moves the home (spec §9). A robot without a home, or clearing the home,
-- as before.
create or replace function public.ops_set_robot_home_station(p_robot_id uuid, p_station_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  rb public.robot;
  v_id uuid;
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
  if private.station_network_enabled(rb.org_id) and p_station_id is not null and rb.home_station_id is not null
     and p_station_id <> rb.home_station_id then
    select * into rb from public.robot x where x.id = p_robot_id for update;
    if exists (select 1 from public.robot_relocation x
               where x.robot_id = rb.id and x.status in ('proposed', 'approved', 'in_progress')) then
      raise exception 'invalid_status' using errcode = 'P0001', detail = 'open_relocation';
    end if;
    insert into public.robot_relocation (org_id, robot_id, from_station_id, to_station_id, origin, mode, status,
      proposed_by, decided_by, decided_at)
    values (rb.org_id, rb.id, rb.home_station_id, p_station_id, 'ops', 'vehicle', 'approved',
      (select auth.uid()), (select auth.uid()), now())
    returning id into v_id;
    perform private.audit(rb.org_id, (select auth.uid()), 'ops', 'robot_relocation.propose', 'robot_relocation', v_id,
      jsonb_build_object('robot_id', rb.id, 'to_station_id', p_station_id, 'mode', 'vehicle', 'by', 'home_station'));
    perform private.fleet_planner_poke(rb.org_id, 'relocation');
    return;
  end if;
  update public.robot x set home_station_id = p_station_id where x.id = rb.id;
  perform private.audit(rb.org_id, (select auth.uid()), 'ops', 'robot.home_station', 'robot', rb.id,
    jsonb_build_object('station_id', p_station_id));
  perform private.fleet_planner_poke(rb.org_id, 'robot_station');
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. The planner: claim and apply (planner-v3 with the switch on)
-- ---------------------------------------------------------------------------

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
  -- Station network (planner-v3): the switch, and the network's input.
  v_net boolean;
  v_network jsonb;
  v_v3 jsonb := '{}'::jsonb;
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
  v_net := private.station_network_enabled(p_org_id);

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id, 'lat', extensions.st_y(s.location), 'lon', extensions.st_x(s.location),
      'chargeSlots', s.charge_slots, 'chemicalStorage', s.chemical_storage)
      -- planner-v3 (switch on only: off, the input stays as it was).
      || case when v_net then jsonb_build_object('kind', s.kind,
           'fillLat', extensions.st_y(s.fill_point), 'fillLon', extensions.st_x(s.fill_point),
           'hasHeading', s.dock_heading_deg is not null) else '{}'::jsonb end
      order by s.id), '[]'::jsonb)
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
        -- A service order; a robot walking a transit leg is planned from its
        -- anchor (the leg's end) instead.
        where x.robot_id = rb.id and x.status in ('dispatched', 'accepted', 'running', 'paused')
          and x.kind = 'service')
    )
    -- planner-v3 (switch on only).
    || case when v_net then jsonb_build_object(
         'currentStationId', (select cs.id from public.station cs where cs.id = rb.current_station_id and cs.active),
         'transit', coalesce(rs.state -> 'transit' = 'true'::jsonb, false),
         'transitFailed', rb.transit_failed_at is not null,
         'anchor', private.fleet_robot_anchor(rb.id, v_today, v_now),
         'relocation', (
           select jsonb_build_object('id', x.id, 'toStationId', x.to_station_id, 'fromStationId', x.from_station_id,
             'mode', x.mode, 'status', x.status, 'plannedDay', x.planned_day,
             'proposedAt', private.robot_ts(x.proposed_at))
           from public.robot_relocation x
           where x.robot_id = rb.id and x.status in ('proposed', 'approved', 'in_progress')))
       else '{}'::jsonb end
    order by rb.id), '[]'::jsonb)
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
    )
    -- planner-v3 (switch on only): the parcel's entry node.
    || case when v_net then jsonb_build_object('entryNodeId', (
         select n.id from public.transit_node n
         where n.parcel_id = r.parcel_id and n.kind = 'parcel_entry' and n.active and n.org_id = p_org_id
           and private.transit_node_geom(n.id) is not null
         order by n.id limit 1))
       else '{}'::jsonb end
    order by r.id), '[]'::jsonb),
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

  if v_net then
    v_network := private.fleet_network_input(p_org_id);
    v_v3 := jsonb_build_object(
      'network', v_network,
      'openRelocations', coalesce((
        select jsonb_agg(private.relocation_record(x) order by x.proposed_at, x.id)
        from public.robot_relocation x
        where x.org_id = p_org_id and x.status in ('proposed', 'approved', 'in_progress')), '[]'::jsonb),
      'relocationHistory', coalesce((
        select jsonb_agg(private.relocation_record(x) order by x.proposed_at, x.id)
        from public.robot_relocation x
        where x.org_id = p_org_id and x.status not in ('proposed', 'approved', 'in_progress')
          and coalesce(x.completed_at, x.decided_at, x.proposed_at) >= v_now - interval '7 days'), '[]'::jsonb));
  end if;

  update public.plan_run x
  set input_summary = jsonb_build_object('requests', jsonb_array_length(v_requests),
    'robots', jsonb_array_length(v_robots), 'stations', jsonb_array_length(v_stations),
    'assignments', jsonb_array_length(v_assignments), 'parcels', coalesce(cardinality(v_parcels), 0),
    'nightly_done', v_nightly_done)
    || case when v_net then jsonb_build_object(
         'network_nodes', jsonb_array_length(v_network -> 'nodes'),
         'network_edges', jsonb_array_length(v_network -> 'edges')) else '{}'::jsonb end
  where x.id = v_run;

  return jsonb_build_object(
    'run_id', v_run,
    'input', jsonb_build_object(
      'now', to_char(v_now at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      'mode', v_mode, 'commit', v_commit, 'horizonDays', 14, 'workStartHour', 7, 'workEndHour', 19,
      'nightlyDone', v_nightly_done, 'stations', v_stations, 'robots', v_robots, 'requests', v_requests,
      'assignments', v_assignments, 'sprayWindows', private.fleet_spray_windows(p_org_id, v_now)) || v_v3,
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
  -- Station network (planner-v3).
  v_net boolean;
  v_leg public.plan_leg;
  v_robot uuid;
  v_id uuid;
  v_legs integer := 0;
  v_transits integer := 0;
  v_proposed integer := 0;
  v_expired integer := 0;
  v_tomorrow_committed boolean;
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
  -- Station network: one writer of the org's legs at a time (the minute job
  -- and the end of an order wait for this apply).
  if private.station_network_enabled(run.org_id) then
    perform private.fleet_legs_lock(run.org_id);
  end if;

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
        -- planner-v3: a kept job's way follows the network (order.dock, its
        -- depot): reason.path is this run's.
        if jsonb_typeof(x -> 'reason') = 'object' and (x -> 'reason') ? 'path' then
          update public.plan_assignment y set reason = y.reason || jsonb_build_object('path', x -> 'reason' -> 'path')
          where y.id = (x ->> 'keepId')::uuid and y.reason -> 'path' is distinct from x -> 'reason' -> 'path';
        end if;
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

  -- Station network: the run's legs, relocation proposals, days and expiries
  -- (planner-v3; spec 2026-12-05-istasyon-agi §5.5–5.6, §6.5–6.6).
  v_net := private.station_network_enabled(run.org_id) and jsonb_typeof(p_result -> 'legs') = 'array';
  if v_net then
    v_tomorrow_committed := run.commit_day is not null or exists (
      select 1 from public.plan_run z where z.org_id = run.org_id and z.status = 'done' and z.commit_day = v_today + 1);
    v_legs := private.fleet_write_legs(run, p_result -> 'legs', v_today, v_tomorrow_committed);
    v_proposed := private.fleet_write_relocations(run, p_result);
    for v_id in select (z #>> '{}')::uuid from jsonb_array_elements(coalesce(p_result -> 'expireRelocationIds', '[]')) z loop
      if private.expire_relocation(v_id, run.org_id) then
        v_expired := v_expired + 1;
      end if;
    end loop;
  end if;

  -- Dispatch today's next jobs.
  for v_request in select (z #>> '{}')::uuid from jsonb_array_elements(coalesce(p_result -> 'dispatchRequestIds', '[]')) z loop
    select * into a from public.plan_assignment y
    where y.service_request_id = v_request and y.org_id = run.org_id and y.status = 'committed'
      and y.robot_id is not null
    for update;
    if not found then
      continue;
    end if;
    -- Station network, a robot on the network (state.transit): one on an
    -- order waits for it to end; one with the job's transit legs still ahead
    -- walks the first of them when it is ready (§7.1); the job itself goes
    -- only to a robot at the parcel (inside, or within 15 m of its entry) or
    -- whose last order today was the transit to its entry.
    if v_net and private.robot_reports_transit(a.robot_id) then
      if exists (select 1 from public.robot_mission m2 where m2.robot_id = a.robot_id
                 and m2.status in ('dispatched', 'accepted', 'running', 'paused')) then
        continue;
      end if;
      select l.* into v_leg from public.plan_leg l
      where l.robot_id = a.robot_id and l.day = v_today and l.status in ('planned', 'committed')
        and l.kind = 'transit'
        and l.seq < coalesce((select min(w.seq) from public.plan_leg w
                              where w.assignment_id = a.id and w.day = v_today and w.kind = 'work'
                                and w.status in ('planned', 'committed')), 0)
      order by l.seq limit 1;
      if found then
        if private.fleet_leg_ready(v_leg, run.now_at) and not private.robot_transit_held(a.robot_id)
           and private.fleet_send_transit(v_leg.id, run.id) is not null then
          v_transits := v_transits + 1;
        end if;
        continue;
      end if;
      if not private.robot_at_parcel(a.robot_id, a.parcel_id) and not exists (
        select 1 from public.plan_leg l
        join public.transit_node n on n.id = l.to_node and n.parcel_id = a.parcel_id
        where l.robot_id = a.robot_id and l.day = v_today and l.kind = 'transit' and l.status = 'done'
          and l.seq = (select max(z.seq) from public.plan_leg z where z.robot_id = a.robot_id and z.day = v_today
                       and z.kind in ('transit', 'work') and z.status in ('dispatched', 'done'))) then
        insert into public.plan_warning (org_id, run_id, service_request_id, robot_id, code, detail)
        values (run.org_id, run.id, a.service_request_id, a.robot_id, 'dispatch_failed',
          jsonb_build_object('detail', 'not_at_parcel'));
        continue;
      end if;
    end if;
    begin
      v_mission := private.robot_dispatch(a.service_request_id, a.robot_id, 0.5, null, null, 'system');
      update public.plan_assignment y set status = 'dispatched', mission_id = v_mission where y.id = a.id;
      v_dispatched := v_dispatched + 1;
    exception
      when sqlstate '22023' or sqlstate 'P0001' or sqlstate 'P0002' then
        get stacked diagnostics v_detail = pg_exception_detail;
        -- Station network: the job's way no longer holds (a path changed, a
        -- station lost its heading): the job stays, the next run lays a new
        -- way (reason.path is refreshed every run).
        if v_net and v_detail in ('dock_route', 'station_no_heading', 'site_spread') then
          update public.fleet_planner_org f set rerun_requested = true where f.org_id = run.org_id;
        else
          update public.plan_assignment y
          set status = 'failed', ended_at = now(), end_reason = left('dispatch:' || coalesce(nullif(v_detail, ''), sqlerrm), 120)
          where y.id = a.id;
        end if;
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

  -- Station network: the next transit leg of every free robot (a trip home,
  -- a relocation day, the next piece of a chain whose time came).
  if v_net then
    for v_robot in select rb.id from public.robot rb where rb.org_id = run.org_id and rb.active order by rb.id loop
      if private.fleet_next_leg(v_robot, v_today, run.now_at, run.id) is not null then
        v_transits := v_transits + 1;
      end if;
    end loop;
  end if;

  for w in select * from jsonb_array_elements(p_result -> 'warnings') loop
    insert into public.plan_warning (org_id, run_id, service_request_id, robot_id, code, detail)
    select run.org_id, run.id, (w ->> 'requestId')::uuid, (w ->> 'robotId')::uuid, w ->> 'code',
      coalesce(w -> 'detail', '{}'::jsonb)
    where (w ->> 'requestId') is null or exists (
      select 1 from public.service_request y where y.id = (w ->> 'requestId')::uuid and y.org_id = run.org_id);
  end loop;
  -- Station network: relocations that failed in the last day (on the way, or
  -- never reported docking at the target), still while the robot is off the
  -- plan, approved self ones that never started (expired after 7 days, in the
  -- last day) and vehicle moves waiting more than 7 days: ops looks at them.
  if v_net then
    insert into public.plan_warning (org_id, run_id, robot_id, code, detail)
    select run.org_id, run.id, x.robot_id, 'relocation_failed',
      jsonb_build_object('relocation_id', x.id, 'to_station_id', x.to_station_id,
        'why', case when x.status = 'expired' then 'not_started'
                    when x.status = 'approved' then 'vehicle_waiting'
                    when rb.transit_failed_at is not null then 'transit_failed' else 'not_arrived' end)
    from public.robot_relocation x
    join public.robot rb on rb.id = x.robot_id
    where x.org_id = run.org_id
      and ((x.status = 'failed' and (x.completed_at > now() - interval '1 day'
              or (rb.transit_failed_at is not null and x.completed_at >= rb.transit_failed_at - interval '1 minute')))
           or (x.status = 'expired' and x.started_at is null and x.decided_by is not null and x.completed_at is not null
               and x.completed_at > now() - interval '1 day')
           or (x.status = 'approved' and x.mode = 'vehicle' and x.decided_at < now() - interval '7 days'))
      and not exists (select 1 from public.plan_warning q where q.run_id = run.id and q.code = 'relocation_failed'
                      and q.robot_id = x.robot_id);
  end if;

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
        || case when v_net then jsonb_build_object('legs', v_legs, 'transits', v_transits,
             'relocations_proposed', v_proposed, 'relocations_expired', v_expired) else '{}'::jsonb end
  where y.id = run.id;
  return jsonb_build_object('rerun', coalesce(v_rerun, false), 'kept', v_kept, 'inserted', v_inserted,
    'moved', v_moved, 'committed', v_commits, 'dispatched', v_dispatched, 'paused', v_paused,
    'resumed', v_resumed, 'postponed', v_postpones, 'conflicts', v_conflicts)
    || case when v_net then jsonb_build_object('legs', v_legs, 'transits', v_transits,
         'relocations_proposed', v_proposed, 'relocations_expired', v_expired) else '{}'::jsonb end;
end;
$$;



-- ---------------------------------------------------------------------------
-- 8. Orders: order.dock on work orders, the spraying depot
-- ---------------------------------------------------------------------------

create or replace function private.robot_mission_body(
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
    -- The job's fill depot (station network §5.7); off: the robot's home.
    select coalesce(s.fill_point, s.location) into v_fill from public.station s
    where s.id = private.spray_request_station(r.id, rb.id, rb.home_station_id);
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
  v_dock jsonb;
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
  -- Station network: the dock station and its route from the parcel's entry
  -- (order.dock, spec §7.2); null: today's order.
  v_dock := private.robot_order_dock(r, rb, v_site);
  if v_dock is not null then
    v_site := v_dock -> 'site';
    v_dock := v_dock -> 'dock';
  end if;
  begin
    insert into public.robot_mission (org_id, robot_id, service_request_id, session_id, parcel_id, boundary_id,
      site, mission, dock, dispatched_by)
    values (r.org_id, rb.id, r.id, r.session_id, r.parcel_id, v_boundary, v_site, v_mission, v_dock, p_actor)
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

create or replace function public.ops_spray_prep_list(p_org_id uuid, p_day date default null)
returns table (
  service_request_id uuid,
  request_number text,
  parcel_id uuid,
  parcel_name text,
  robot_id uuid,
  robot_name text,
  station_id uuid,
  station_name text,
  assignment_status text,
  start_at timestamptz,
  prescription_id uuid,
  prescription_status text,
  product_name text,
  registration_no text,
  dose_unit text,
  stock_id uuid,
  stock_balance numeric,
  tank_no smallint,
  tanks smallint,
  product_qty numeric,
  water_l numeric,
  preparation_id uuid,
  prepared_product_qty numeric,
  prepared_water_l numeric,
  prepared_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_day date := coalesce(p_day, private.istanbul_today());
begin
  perform private.require_station_staff(p_org_id);
  return query
  select r.id, r.number, r.parcel_id, p.name, rb.id, rb.name, st.id, st.name, a.status::text,
    (select (s ->> 'start')::timestamptz from jsonb_array_elements(coalesce(a.slots, '[]')) s
     where s ->> 'day' = v_day::text limit 1),
    x.id, x.status, x.product_name, x.registration_no, x.dose_unit,
    sk.id, case when sk.id is null then null else private.chemical_balance(sk.id) end,
    tk.tank_no, tk.tanks, tk.product_qty, tk.water_l,
    sp.id, sp.product_qty, sp.water_l, sp.prepared_at
  from public.plan_assignment a
  join public.service_request r on r.id = a.service_request_id
  join public.service_type t on t.id = r.service_type_id and t.operation_kind = 'spraying'
  join public.parcel p on p.id = r.parcel_id
  join public.robot rb on rb.id = a.robot_id
  -- The job's fill depot (station network §5.7); off: the robot's home.
  left join public.station st on st.id = private.spray_job_station(a.id, v_day)
  left join public.prescription x on x.id = r.prescription_id
  left join lateral (
    select k.id from public.chemical_stock k
    where k.service_request_id = r.id and k.station_id = st.id and k.prescription_id = x.id
    order by private.chemical_balance(k.id) desc, k.received_at limit 1) sk on true
  left join lateral private.spray_tanks(r.area_m2, x.dose_per_donum, x.water_l_per_donum,
    private.robot_tank_l(rb.id)) tk on true
  left join public.spray_preparation sp on sp.service_request_id = r.id and sp.day = v_day
    and sp.tank_no = tk.tank_no and sp.status in ('prepared', 'used')
  where a.org_id = p_org_id and a.status in ('committed', 'dispatched')
    and a.start_day <= v_day and a.start_day + a.day_count > v_day
  order by 10, rb.name, r.number, tk.tank_no;
end;
$$;
comment on function public.ops_spray_prep_list(uuid, date) is
  'Multi-service fleet (station staff): the day''s spraying tanks per planned job (robot, the job''s fill depot (station network) or the robot''s station, prescription, stock, product and water per tank, what is prepared).';

-- Records a prepared tank (the amounts actually put in) for today's job of
-- the request on its robot, from the request's stock at the robot's station.
create or replace function public.ops_record_spray_preparation(
  p_request_id uuid,
  p_tank_no integer,
  p_product_qty numeric,
  p_water_l numeric
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.service_request;
  x public.prescription;
  a public.plan_assignment;
  rb public.robot;
  v_today date := private.istanbul_today();
  v_stock uuid;
  v_tanks integer;
  v_id uuid;
  v_station uuid;
begin
  perform private.assert_not_demo();
  select * into r from public.service_request y where y.id = p_request_id;
  if not found or r.org_id not in (select authz.user_org_ids('{ops,field_staff}')) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.require_station_staff(r.org_id);
  select * into r from public.service_request y where y.id = p_request_id for update;
  select * into x from public.prescription y where y.id = r.prescription_id;
  if not found or x.status <> 'approved' or x.prescribed_on + x.valid_days < v_today then
    raise exception 'invalid_input' using errcode = '22023', detail = 'prescription';
  end if;
  select * into a from public.plan_assignment y
  where y.service_request_id = r.id and y.status in ('committed', 'dispatched') and y.robot_id is not null
    and y.start_day <= v_today and y.start_day + y.day_count > v_today;
  if not found then
    raise exception 'invalid_input' using errcode = '22023', detail = 'not_today';
  end if;
  select * into rb from public.robot y where y.id = a.robot_id;
  select max(k.tanks) into v_tanks
  from private.spray_tanks(r.area_m2, x.dose_per_donum, x.water_l_per_donum, private.robot_tank_l(rb.id)) k;
  if v_tanks is null or p_tank_no is null or p_tank_no not between 1 and v_tanks then
    raise exception 'invalid_input' using errcode = '22023', detail = 'tank';
  end if;
  if p_product_qty is null or p_product_qty <= 0 or p_water_l is null or p_water_l <= 0 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'quantity';
  end if;
  -- The job's fill depot (station network §5.7); off: the robot's home.
  v_station := private.spray_job_station(a.id, v_today);
  -- The receipt with the most left (a product may come in several).
  select k.id into v_stock from public.chemical_stock k
  where k.service_request_id = r.id and k.prescription_id = x.id and k.station_id = v_station
  order by private.chemical_balance(k.id) desc, k.received_at limit 1;
  perform 1 from public.chemical_stock k where k.id = v_stock for update;
  if v_stock is null then
    raise exception 'invalid_input' using errcode = '22023', detail = 'stock';
  end if;
  if p_product_qty > private.chemical_balance(v_stock) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'insufficient_stock';
  end if;
  begin
    insert into public.spray_preparation (org_id, parcel_id, service_request_id, prescription_id, stock_id,
      station_id, robot_id, day, tank_no, tanks, product_qty, water_l, prepared_by)
    values (r.org_id, r.parcel_id, r.id, x.id, v_stock, v_station, rb.id, v_today, p_tank_no, v_tanks,
      p_product_qty, p_water_l, (select auth.uid()))
    returning id into v_id;
  exception when unique_violation then
    raise exception 'invalid_status' using errcode = 'P0001', detail = 'tank_prepared';
  end;
  insert into public.chemical_stock_movement (org_id, stock_id, kind, quantity, preparation_id, created_by)
  values (r.org_id, v_stock, 'prepared', p_product_qty, v_id, (select auth.uid()));
  perform private.audit(r.org_id, (select auth.uid()), 'ops', 'spray_preparation.prepare', 'spray_preparation', v_id,
    jsonb_build_object('service_request_id', r.id, 'robot_id', rb.id, 'tank_no', p_tank_no, 'tanks', v_tanks,
      'product_qty', p_product_qty, 'water_l', p_water_l));
  perform private.fleet_planner_poke(r.org_id, 'spray_preparation');
  return v_id;
end;
$$;
comment on function public.ops_record_spray_preparation(uuid, integer, numeric, numeric) is
  'Multi-service fleet (station staff): records a tank prepared today for the request''s job (approved prescription, the request''s stock at the job''s fill depot (station network) or the robot''s station); a prepared movement.';


-- ---------------------------------------------------------------------------
-- 9. Grants
-- ---------------------------------------------------------------------------

do $$
declare
  f text;
begin
  foreach f in array array[
    'private.transit_edge_usable(public.transit_edge)',
    'private.fleet_network_input(uuid)',
    'private.relocation_record(public.robot_relocation)',
    'private.fleet_robot_anchor(uuid, date, timestamptz)',
    'private.fleet_write_legs(public.plan_run, jsonb, date, boolean)',
    'private.fleet_write_relocations(public.plan_run, jsonb)',
    'private.expire_relocation(uuid, uuid)',
    'private.robot_reports_transit(uuid)',
    'private.transit_route_line(uuid, uuid[], boolean[], boolean)',
    'private.station_site_feature(uuid)',
    'private.route_site_feature(text, extensions.geometry)',
    'private.assert_site_spread(jsonb)',
    'private.robot_order_dock(public.service_request, public.robot, jsonb)',
    'private.spray_job_station(uuid, date)',
    'private.spray_request_station(uuid, uuid, uuid)',
    'private.fleet_legs_lock(uuid)',
    'private.robot_at_parcel(uuid, uuid)',
    'private.robot_transit_held(uuid)',
    'private.fleet_leg_ready(public.plan_leg, timestamptz)',
    'private.dispatch_transit_leg(uuid, uuid, text)',
    'private.fleet_send_transit(uuid, uuid)',
    'private.fleet_next_leg(uuid, date, timestamptz, uuid)',
    'private.fleet_leg_tick()',
    'private.fleet_legs_on_service_dispatch()',
    'private.fleet_legs_on_mission_end()'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end;
$$;
