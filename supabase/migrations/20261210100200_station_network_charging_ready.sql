-- Station network, found by the fleet sim (package D, docs/superpowers/specs/
-- 2026-12-05-istasyon-agi-design.md §10):
--
-- 1. A transit leg went out while the robot still reported its battery
--    supervisor CHARGING: after a charging stop (enough battery for the leg,
--    not yet full), or right after a transit that docked (any docking starts
--    charging). The agent refuses every order while CHARGING (`charging`,
--    docs/arayuzler.md "Uygun olmayan robot"; maraba agent_policy), so each
--    cost a refused order, a back-off (on the wall clock) and the planner
--    counting the robot out until its ready_at; late in the day the robot
--    stayed at that station overnight, unplanned, over its places. Now a
--    transit leg waits while the robot reports CHARGING (DOCKED_IDLE: full on
--    the dock), and after a transit that docked it waits for a state reported
--    after that order (the one at the order's end still shows the walk).
-- 2. A transit right after a job went at once, whatever the battery: the
--    planner had laid the kept job out with half a battery at its end, the
--    robot had worked down to its reserve and its dock trip, and ran empty on
--    the way to its night station. Now every transit leg needs the battery it
--    takes (its minutes plus the 15 % reserve, from state.battery.soc), as
--    the leg after a charging stop did; else it waits and the planner, from
--    the robot's anchor and reported battery, lays the trip out again with a
--    charging stop. And a walk that docks at a station away from home (a
--    charging stop, a night) went at once after a job done hours early, so
--    the robot took the station's place long before its reservation, while
--    others were planned there: now it goes from 15 minutes before its
--    planned start (home, always the robot's own place, at once); the
--    planner's run after the job lays a way out with places free now. It
--    also waits while that station is full now, counted as planner-v3
--    holds places (private.fleet_station_full: the robots docked there and
--    the residents on its plan): a job that ran past its hours still
--    charged there on its dock trips when the plan had the place free
--    again. A walk that ends docked needs only its minutes plus 5 %, so a
--    robot at a parcel below its reserve still gets to a charger. A leg
--    still waiting 30 minutes after its start for a full station or for
--    battery the robot cannot charge where it is (not docked) is warned
--    once (dispatch_failed / leg_waiting, fleet_next_leg).
-- 3. A robot whose job over days ran past its planned days finished it at the
--    parcel, but the next day was planned from its station (the last
--    state.dock, from the night of the job): its first transit started at
--    the station, and the robot, at the parcel, refused it (transit_far): a
--    failed walk, off the plan. The anchor of a day no leg of which went out
--    yet is now the parcel's entry when the robot is not docked and its last
--    order was a job that ended (done, aborted or failed): fleet_robot_anchor
--    (types.ts Anchor).
-- 4. The planner chose a kept job's dock station again in every run (the
--    nearest, whether it had a place or not), and the job's order took the
--    latest choice: several robots charged at one station over its places.
--    fleet_planner_claim now gives each assignment (switch on only) its
--    dockStationId: the order's station (order.dock) once dispatched, else
--    reason.path.dock_station_id; planner-v3 keeps it (types.ts).

-- A station is full now for a robot: the other robots docked there
-- (state.dock) and those whose place there planner-v3 holds all day (the
-- robots that live there and are on its plan: state.transit, not off the
-- plan after a failed walk, a model with its figures; a home-centred robot
-- holds its home only while there, as the planner counts it) fill its
-- charge_slots.
create or replace function private.fleet_station_full(p_station_id uuid, p_robot_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select count(*) from public.robot rb
          join public.robot_model m on m.id = rb.robot_model_id
          left join public.robot_state rs on rs.robot_id = rb.id
          where rb.org_id = s.org_id and rb.id <> p_robot_id and rb.active
            and (rs.state ->> 'dock' = private.station_dock_name(s.id)
                 or (rb.home_station_id = s.id and rb.transit_failed_at is null
                     and coalesce(rs.state -> 'transit' = 'true'::jsonb, false)
                     and m.battery_work_min is not null and m.charge_min is not null
                     and m.travel_kmh is not null and m.range_km is not null))) >= s.charge_slots
  from public.station s
  where s.id = p_station_id
$$;
revoke all on function private.fleet_station_full(uuid, uuid) from public, anon, authenticated;

create or replace function private.fleet_leg_ready(p_leg public.plan_leg, p_now timestamptz)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  p public.plan_leg;
  v_soc numeric;
  v_work integer;
  v_supervisor text;
  v_received timestamptz;
  v_enough boolean;
begin
  select case when jsonb_typeof(rs.state #> '{battery,soc}') = 'number' then (rs.state #>> '{battery,soc}')::numeric end,
    m.battery_work_min, rs.state #>> '{battery,supervisor}', rs.received_at
  into v_soc, v_work, v_supervisor, v_received
  from public.robot rb
  join public.robot_model m on m.id = rb.robot_model_id
  left join public.robot_state rs on rs.robot_id = rb.id
  where rb.id = p_leg.robot_id;
  -- Charging on the dock: the agent would refuse the order.
  if v_supervisor = 'CHARGING' then
    return false;
  end if;
  -- The battery the leg needs (unknown soc: not judged): its minutes plus the
  -- 15 % reserve; a walk that ends docked at a station only 5 %, so that a
  -- robot at a parcel with less than a full reserve still gets to a charger
  -- (its agent's return threshold, docs/arayuzler.md "İstasyon ağı": the
  -- order.dock route plus the reserve; a robot below even that waits and
  -- fleet_next_leg warns ops).
  v_enough := v_soc is null or v_work is null
    or v_soc >= least(1, extract(epoch from (p_leg.end_at - p_leg.start_at)) / 60 / v_work
                         + case when p_leg.kind = 'transit' and p_leg.station_id is not null then 0.05 else 0.15 end);
  -- A walk that docks away from home waits while that station is full now
  -- (private.fleet_station_full, counted as planner-v3 holds places). A job
  -- that ran past its hours still charges there on its dock trips, where the
  -- plan had the place free again (three robots at a two-place station in
  -- the fleet sim).
  if p_leg.kind = 'transit' and p_leg.station_id is not null
     and p_leg.station_id is distinct from (select rb.home_station_id from public.robot rb where rb.id = p_leg.robot_id)
     and private.fleet_station_full(p_leg.station_id, p_leg.robot_id) then
    return false;
  end if;
  select x.* into p from public.plan_leg x
  where x.robot_id = p_leg.robot_id and x.day = p_leg.day and x.seq < p_leg.seq and x.kind in ('transit', 'work')
    and x.status not in ('failed', 'skipped')
  order by x.seq desc limit 1;
  if exists (select 1 from public.plan_leg c where c.robot_id = p_leg.robot_id and c.day = p_leg.day
             and c.seq < p_leg.seq and c.seq > coalesce(p.seq, 0) and c.kind in ('charge', 'refill')) then
    return p_now >= p_leg.start_at and v_enough;
  end if;
  if p.id is null then
    return p_now >= p_leg.start_at - interval '15 minutes' and v_enough;
  end if;
  -- Right after a transit that docked: the robot charges there; wait for a
  -- state reported after it (the one at the order's end still shows the walk).
  if p.kind = 'transit' and p.station_id is not null and not exists (
    select 1 from public.robot_mission m where m.id = p.mission_id and v_received >= m.finished_at) then
    return false;
  end if;
  -- A walk that docks away from home takes that station's place at its
  -- planned time: not more than 15 minutes early (a job done early waits for
  -- the planner's new way, which takes a place free now or later). Home is
  -- always the robot's own place (planner-v3): it goes at once.
  if p_leg.station_id is not null and p_now < p_leg.start_at - interval '15 minutes'
     and p_leg.station_id is distinct from (select rb.home_station_id from public.robot rb where rb.id = p_leg.robot_id) then
    return false;
  end if;
  return v_enough;
end;
$$;
revoke all on function private.fleet_leg_ready(public.plan_leg, timestamptz) from public, anon, authenticated;

-- Today's start of a robot in an intraday replan (types.ts Anchor): the end
-- node of its last dispatched or done leg today; at its planned end while
-- dispatched (not before now), now when done. No leg today went out: the
-- entry of the parcel of its last order when that was a job (done, aborted or
-- failed) and the robot is not docked now (it stayed at the parcel), now. Else null (the day starts at its current station).
create or replace function private.fleet_robot_anchor(p_robot_id uuid, p_day date, p_now timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with battery as (
    select round(least(1, greatest(0, (rs.state #>> '{battery,soc}')::numeric)) * m.battery_work_min) as minutes
    from public.robot_state rs
    join public.robot rb on rb.id = rs.robot_id
    join public.robot_model m on m.id = rb.robot_model_id
    where rs.robot_id = p_robot_id and jsonb_typeof(rs.state #> '{battery,soc}') = 'number'
      and m.battery_work_min is not null
  ),
  leg as (
    select jsonb_build_object('nodeId', l.to_node,
      'at', private.robot_ts(case when l.status = 'dispatched' then greatest(l.end_at, p_now) else p_now end),
      -- Where the robot is now (its last leg done): its battery as it reports
      -- it (state.battery.soc × the model's work minutes). A charging stop or
      -- an order still under way: the engine's own (full at a station at the
      -- stop's end, half at a parcel entry).
      'batteryMin', case when l.status = 'done' then (select minutes from battery) end) as anchor
    from public.plan_leg l
    join public.transit_node n on n.id = l.to_node and n.active
    where l.robot_id = p_robot_id and l.day = p_day and l.status in ('dispatched', 'done')
    order by l.seq desc
    limit 1
  ),
  last_order as (
    select m.* from public.robot_mission m
    where m.robot_id = p_robot_id and m.finished_at is not null and m.status <> 'rejected'
    order by m.finished_at desc
    limit 1
  ),
  at_parcel as (
    select jsonb_build_object('nodeId', n.id, 'at', private.robot_ts(p_now),
      'batteryMin', (select minutes from battery)) as anchor
    from last_order m
    join public.service_request r on r.id = m.service_request_id
    join public.transit_node n on n.parcel_id = r.parcel_id and n.kind = 'parcel_entry' and n.active
    where m.kind = 'service' and m.status in ('done', 'aborted', 'failed')
      -- Not docked now (a docking after the job reports state.dock).
      and not exists (select 1 from public.robot_state rs
                      where rs.robot_id = p_robot_id and jsonb_typeof(rs.state -> 'dock') = 'string')
    order by n.id
    limit 1
  )
  select coalesce((select anchor from leg), (select anchor from at_parcel));
$$;
revoke all on function private.fleet_robot_anchor(uuid, date, timestamptz) from public, anon, authenticated;

-- 4. The planner's input: an assignment's dock station (planner-v3 only).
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
      'missionId', a.mission_id)
      -- planner-v3 (switch on only): the job's dock station: its order's
      -- (order.dock) once dispatched, else the one the plan chose (fleet sim,
      -- package D: a kept job keeps it; the nearest may have no place).
      || case when v_net then jsonb_build_object('dockStationId', coalesce(
           (select s.id from public.robot_mission m join public.station s
              on s.org_id = m.org_id and private.station_dock_name(s.id) = m.dock ->> 'station'
            where m.id = a.mission_id),
           (select s.id from public.station s
            where s.org_id = p_org_id and s.id::text = a.reason #>> '{path,dock_station_id}')))
         else '{}'::jsonb end
      order by a.id), '[]'::jsonb)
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

-- 5. Why a due transit leg cannot go where nothing will change by itself:
-- its station is full now (station_full), or the robot, not docked, has
-- less battery than the leg needs (battery).
-- Null otherwise (charging, waiting for its time or for a state after a
-- docking).
create or replace function private.fleet_leg_wait_why(p_leg public.plan_leg)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_leg.kind = 'transit' and p_leg.station_id is not null
         and p_leg.station_id is distinct from rb.home_station_id
         and private.fleet_station_full(p_leg.station_id, p_leg.robot_id) then 'station_full'
    when jsonb_typeof(rs.state -> 'dock') is distinct from 'string'
         and jsonb_typeof(rs.state #> '{battery,soc}') = 'number' and m.battery_work_min is not null
         and (rs.state #>> '{battery,soc}')::numeric
             < least(1, extract(epoch from (p_leg.end_at - p_leg.start_at)) / 60 / m.battery_work_min
                        + case when p_leg.kind = 'transit' and p_leg.station_id is not null then 0.05 else 0.15 end)
      then 'battery'
  end
  from public.robot rb
  join public.robot_model m on m.id = rb.robot_model_id
  left join public.robot_state rs on rs.robot_id = rb.id
  where rb.id = p_leg.robot_id
$$;
revoke all on function private.fleet_leg_wait_why(public.plan_leg) from public, anon, authenticated;

create or replace function private.fleet_next_leg(p_robot_id uuid, p_day date, p_now timestamptz, p_run_id uuid default null)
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
  v_held boolean;
  v_why text;
  v_run uuid;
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
  v_held := private.robot_transit_held(rb.id);
  if v_to_job or v_held or not private.fleet_leg_ready(l, p_now) then
    -- Still waiting 30 minutes after its start for a full station or for
    -- battery the robot cannot charge where it is (not docked): ops is told
    -- once per leg (dispatch_failed, leg_waiting), on this run's list or the
    -- latest done run's.
    if not v_to_job and not v_held and p_now >= l.start_at + interval '30 minutes' then
      v_why := private.fleet_leg_wait_why(l);
      v_run := coalesce(p_run_id, (select r.id from public.plan_run r where r.org_id = rb.org_id and r.status = 'done'
                                   order by r.started_at desc limit 1));
      if v_why is not null and v_run is not null and not exists (
        select 1 from public.plan_warning w where w.run_id = v_run and w.code = 'dispatch_failed'
          and w.detail ->> 'plan_leg_id' = l.id::text) then
        insert into public.plan_warning (org_id, run_id, robot_id, code, detail)
        values (rb.org_id, v_run, rb.id, 'dispatch_failed',
          jsonb_build_object('detail', 'leg_waiting', 'why', v_why, 'plan_leg_id', l.id, 'station_id', l.station_id));
      end if;
    end if;
    return null;
  end if;
  return private.fleet_send_transit(l.id, p_run_id);
end;
$$;

-- pg_cron, every minute: the due transit legs of the orgs with the station
revoke all on function private.fleet_next_leg(uuid, date, timestamptz, uuid) from public, anon, authenticated;
