-- The battery of a robot still walking to a station in an intraday replan
-- (private.fleet_robot_anchor, docs/superpowers/specs/2026-12-05-istasyon-agi-design.md).
--
-- A dispatched leg gave the anchor no batteryMin, so the engine started the
-- robot full at the station it walks to (v3.ts start()). Found by the fleet
-- sim (station network): a robot relocating to the depot to charge there was
-- replanned on its way, its charging stop dropped (full on arrival, by the
-- engine's guess) and its charging place given to another robot; it arrived
-- with little battery and charged anyway (fleet_leg_ready waits until it is
-- full), so the depot held four robots on three places and a robot ended its
-- day undocked.
--
-- Now a dispatched transit that docks at a station gives the battery the
-- robot will have there: what it reports (state.battery.soc × the model's
-- work minutes) less the walk still to go (network.ts TRAVEL_DRAIN: a minute
-- of battery per minute walked), never below empty. No battery reported, a
-- walk to a parcel's entry or any other leg under way: the engine's own, as
-- before.

-- Today's start of a robot in an intraday replan (types.ts Anchor): the end
-- node of its last dispatched or done leg today; at its planned end while
-- dispatched (not before now), now when done; a walk under way that docks at a
-- station with the battery left on arrival. No leg today went out: the
-- entry of the parcel of its last order when that was a job (done, aborted or
-- failed) and the robot is not docked now (it stayed at the parcel), now. Else null (the day starts at its current station).
-- Package P: the same entry when today's last leg belongs to that job's order
-- (its work leg, or the night leg of a job over days or past its day that
-- ended early in the morning): the robot is at the parcel, not at the leg's
-- night station (found by the fleet sim at 07:00-24:00: a job paused at the
-- end of the day finished the next morning, and the next walk from its night
-- station was refused transit_far).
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
      -- it (state.battery.soc × the model's work minutes). A walk under way
      -- that docks at a station: that battery less the walk still to go (a
      -- minute of battery per minute walked, network.ts TRAVEL_DRAIN), never
      -- below empty. Any other leg under way (a charging stop, a walk to a
      -- parcel's entry): the engine's own (full at a station at the stop's
      -- end, half at a parcel entry).
      'batteryMin', case
        when l.status = 'done' then (select minutes from battery)
        when l.kind = 'transit' and l.station_id is not null then
          (select greatest(0, round(b.minutes - extract(epoch from greatest(l.end_at - p_now, interval '0')) / 60))
           from battery b)
      end) as anchor,
      coalesce(l.mission_id, (select a.mission_id from public.plan_assignment a where a.id = l.assignment_id))
        as mission_id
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
  select case
    when (select anchor from at_parcel) is not null
         and (select mission_id from leg) = (select id from last_order) then (select anchor from at_parcel)
    else coalesce((select anchor from leg), (select anchor from at_parcel)) end;
$$;
revoke all on function private.fleet_robot_anchor(uuid, date, timestamptz) from public, anon, authenticated;
