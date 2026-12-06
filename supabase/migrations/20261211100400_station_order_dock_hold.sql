-- Station network: a work order out holds a place at its dock station
-- (docs/superpowers/specs/2026-12-06-calisma-saatleri-design.md §5, found by
-- the network fleet sim with night mowing).
--
-- A robot out on a work order docks only at the order's station
-- (order.dock, robot_mission.dock ->> 'station') whenever its battery runs
-- low, at times nobody plans: planner-v3 holds that place over the job's
-- planned hours, but a job slower than planned charged there after them,
-- while a walk into the station (a relocation, a charging stop) had been
-- sent because the station had a free place when the walk started. Three
-- robots at a two-place station. private.fleet_station_full now also counts
-- the robots with a work order out (dispatched, accepted, running or
-- paused) whose dock station it is, for as long as the order is out; the
-- planner (v3.ts outEnd) holds the place past a late job's planned end.
-- The robot asking is never counted, nor anyone twice.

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
                     and m.travel_kmh is not null and m.range_km is not null)
                 or exists (
                   select 1 from public.robot_mission x
                   where x.robot_id = rb.id and x.kind = 'service'
                     and x.status in ('dispatched', 'accepted', 'running', 'paused')
                     and x.dock ->> 'station' = private.station_dock_name(s.id)))) >= s.charge_slots
  from public.station s
  where s.id = p_station_id
$$;
revoke all on function private.fleet_station_full(uuid, uuid) from public, anon, authenticated;
