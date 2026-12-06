-- Fleet sim report of the station network org "Filo sim ağ" (read only;
-- docs/superpowers/specs/2026-12-05-istasyon-agi-design.md §10), since
-- fleet_sim.since (an ISO time; `fleet-sim status --network` passes 24 hours
-- ago, `fleet-sim run --network` its own start). One JSON object;
-- formatNetworkReport (src/lib/fleet-sim/config.ts) prints it.
--
-- Where the robots were comes from their tracks (robot_track_chunk of the
-- org's orders since then; the points' times are the robots' clock): a robot
-- is docked at a station while two of its consecutive points lie within 4 m
-- of the station's point more than 30 s apart (a transit's end and the next
-- order's start, the two ends of a dock trip in a work order; a route only
-- passing a station's node is not a stay); before its first point and after
-- its last at a station too. From these intervals: per station the most
-- robots docked at one instant (never over charge_slots), per robot its
-- charging stops (docked within a day's working hours, the org's
-- fleet_planner_org.work_start_hour to work_end_hour, 07:00-24:00) and night
-- stations (docked at 03:00); the robot days not docked a minute before the
-- end of working hours (day_end_undocked: none expected) and the work done
-- after 19:00 (evening_work: the robots work into the evening) and outside
-- working hours (off_hours_work: none expected). Off the route: a transit's points farther than 3 m
-- from its route (but inside its area, or within 15 m of the route's start,
-- where the robot drives freely), a work order's points with the tool off
-- outside its area and farther than 3 m from its order.dock route, and
-- transit orders that failed off_route.

with org as (select 'f6000000-0000-4000-8000-000000000001'::uuid as id),
since as (select current_setting('fleet_sim.since')::timestamptz as at),
hours as (
  select coalesce((select f.work_start_hour from public.fleet_planner_org f where f.org_id = org.id), 7) as s,
    coalesce((select f.work_end_hour from public.fleet_planner_org f where f.org_id = org.id), 24) as e
  from org
),
st as (
  select s.id, s.name, s.kind, s.charge_slots, s.location,
    (select count(*) from public.robot rb where rb.home_station_id = s.id and rb.active) as homes
  from public.station s, org where s.org_id = org.id and s.active
),
missions as (
  select m.* from public.robot_mission m, org, since
  where m.org_id = org.id and (m.dispatched_at >= since.at or m.finished_at >= since.at)
),
pts as (
  select c.robot_id, c.mission_id, c.chunk_seq, p.i,
    (p.v ->> 0)::double precision as t,
    extensions.st_setsrid(extensions.st_makepoint((p.v ->> 2)::double precision, (p.v ->> 1)::double precision),
      4326) as g,
    (p.v ->> 3)::boolean as work
  from public.robot_track_chunk c
  join missions m on m.id = c.mission_id
  cross join lateral jsonb_array_elements(c.points) with ordinality p(v, i)
),
located as (
  select p.*, (select s.id from st s
               where extensions.st_dwithin(s.location::extensions.geography, p.g::extensions.geography, 4)
               order by extensions.st_distance(s.location::extensions.geography, p.g::extensions.geography)
               limit 1) as station_id
  from pts p
),
ordered as (
  select l.*,
    lead(l.t) over w as t1, lead(l.station_id) over w as station1, lead(l.g) over w as g1,
    row_number() over w as k, count(*) over (partition by l.robot_id) as n
  from located l
  window w as (partition by l.robot_id order by l.t, l.mission_id, l.chunk_seq, l.i)
),
bounds as (select min(t) as t0, max(t) as t1 from pts),
-- Docked intervals [t_from, t_to) per robot and station.
docked as (
  select o.robot_id, o.station_id, o.t as t_from, o.t1 as t_to from ordered o
  where o.station_id is not null and o.station1 = o.station_id and o.t1 > o.t + 30
  union all
  select o.robot_id, o.station_id, b.t0, o.t from ordered o, bounds b
  where o.k = 1 and o.station_id is not null and o.t > b.t0
  union all
  select o.robot_id, o.station_id, o.t, b.t1 from ordered o, bounds b
  where o.k = o.n and o.station_id is not null and b.t1 > o.t
  -- A robot without a point since then: at its current station all along.
  union all
  select rb.id, rb.current_station_id, b.t0, b.t1 from public.robot rb, org, bounds b
  where rb.org_id = org.id and rb.active and rb.current_station_id is not null and b.t0 is not null
    and not exists (select 1 from pts p where p.robot_id = rb.id)
),
-- Merged per robot and station (consecutive pieces of one stay).
stays as (
  select robot_id, station_id, min(t_from) as t_from, max(t_to) as t_to from (
    select d.*, sum(case when d.t_from <= prev_to then 0 else 1 end) over w as grp from (
      select d.*, max(d.t_to) over (partition by d.robot_id, d.station_id order by d.t_from
        rows between unbounded preceding and 1 preceding) as prev_to
      from docked d) d
    window w as (partition by d.robot_id, d.station_id order by d.t_from)) x
  group by robot_id, station_id, grp
),
sweep as (
  select station_id, t, delta,
    sum(delta) over (partition by station_id order by t, delta rows unbounded preceding) as docked_now
  from (select station_id, t_from as t, 1 as delta from stays
        union all select station_id, t_to as t, -1 as delta from stays) e
),
local_stays as (
  select s.*, to_timestamp(s.t_from) at time zone 'Europe/Istanbul' as l_from,
    to_timestamp(s.t_to) at time zone 'Europe/Istanbul' as l_to
  from stays s
),
nights as (
  select ls.robot_id, d::date as day, ls.station_id
  from local_stays ls
  cross join lateral generate_series(date_trunc('day', ls.l_from), date_trunc('day', ls.l_to), interval '1 day') d
  where d + interval '3 hours' >= ls.l_from and d + interval '3 hours' < ls.l_to
),
charge_stops as (
  select ls.robot_id, count(*) as n from local_stays ls, bounds b, hours h
  where ls.t_from > b.t0 and ls.t_to < b.t1
    and ls.l_from - date_trunc('day', ls.l_from) >= make_interval(hours => h.s)
    and ls.l_to - date_trunc('day', ls.l_from) <= make_interval(hours => h.e)
  group by ls.robot_id
),
-- A minute before the end of each working day inside the run's clock.
day_ends as (
  select d::date as day,
    extract(epoch from ((d::date + make_interval(hours => h.e)) at time zone 'Europe/Istanbul')) - 60 as t
  from bounds b, hours h,
    generate_series(date_trunc('day', to_timestamp(b.t0) at time zone 'Europe/Istanbul'),
                    date_trunc('day', to_timestamp(b.t1) at time zone 'Europe/Istanbul'), interval '1 day') d
),
day_end_undocked as (
  select r.robot_id, e.day from (select distinct robot_id from pts) r
  cross join day_ends e cross join bounds b
  where e.t > b.t0 and e.t < b.t1
    and not exists (select 1 from stays y where y.robot_id = r.robot_id and y.t_from <= e.t and y.t_to > e.t)
),
-- Work outside working hours (the tool on before the start or after the
-- end): none expected.
off_hours as (
  select p.robot_id, count(*) as points from pts p, hours h
  where p.work and (
    (to_timestamp(p.t) at time zone 'Europe/Istanbul') - date_trunc('day', to_timestamp(p.t) at time zone 'Europe/Istanbul')
      < make_interval(hours => h.s)
    or (to_timestamp(p.t) at time zone 'Europe/Istanbul') - date_trunc('day', to_timestamp(p.t) at time zone 'Europe/Istanbul')
      >= make_interval(hours => h.e))
  group by p.robot_id
),
evening as (
  select p.robot_id, count(*) as points from pts p
  where p.work and (to_timestamp(p.t) at time zone 'Europe/Istanbul')::time >= time '19:00'
  group by p.robot_id
),
dist as (
  select o.robot_id, o.mission_id,
    extensions.st_distance(o.g::extensions.geography, o.g1::extensions.geography) as m
  from ordered o where o.g1 is not null
),
-- A mission's site route by name, and its area.
route_of as (
  select m.id as mission_id, m.kind, (select f -> 'geometry' from jsonb_array_elements(m.site -> 'features') f
      where f #>> '{properties,kind}' = 'route'
        and f #>> '{properties,name}' = case when m.kind = 'transit' then m.mission ->> 'route'
                                          else m.dock ->> 'route' end
      limit 1) as route,
    (select f -> 'geometry' from jsonb_array_elements(m.site -> 'features') f
      where f #>> '{properties,kind}' = 'area'
        and (m.kind <> 'transit' or f #>> '{properties,name}' = m.mission ->> 'area')
      limit 1) as area
  from missions m
  where m.kind = 'transit' or m.dock is not null
),
routes as (
  select r.mission_id, r.kind,
    extensions.st_setsrid(extensions.st_geomfromgeojson(r.route::text), 4326) as route,
    case when r.area is not null then extensions.st_setsrid(extensions.st_geomfromgeojson(r.area::text), 4326) end
      as area
  from route_of r where r.route is not null
),
off as (
  select p.mission_id, r.kind, count(*) as points
  from pts p join routes r on r.mission_id = p.mission_id
  where (r.kind = 'transit' or not p.work)
    and not (r.area is not null
             and extensions.st_dwithin(r.area::extensions.geography, p.g::extensions.geography, 1))
    and not extensions.st_dwithin(extensions.st_startpoint(r.route)::extensions.geography,
                                  p.g::extensions.geography, 15)
    and not extensions.st_dwithin(r.route::extensions.geography, p.g::extensions.geography, 3)
  group by p.mission_id, r.kind
),
legs as (
  select l.* from public.plan_leg l, org, since
  where l.org_id = org.id and l.day >= (since.at at time zone 'Europe/Istanbul')::date
),
runs as (select r.* from public.plan_run r, org, since where r.org_id = org.id and r.started_at >= since.at)
select jsonb_build_object(
  'since', (select at from since),
  'now', now(),
  'clock', (select json_build_object('from', to_timestamp(t0), 'to', to_timestamp(t1)) from bounds),
  'planner_enabled', private.fleet_planner_enabled((select id from org)),
  'work_hours', (select json_build_object('start', s, 'end', e) from hours),
  'evening_work', json_build_object(
    'robots', (select count(*) from evening),
    'points', (select coalesce(sum(points), 0) from evening)),
  'off_hours_work', json_build_object(
    'robots', (select count(*) from off_hours),
    'points', (select coalesce(sum(points), 0) from off_hours)),
  'day_end_undocked', (select coalesce(json_agg(json_build_object('robot', rb.name, 'day', u.day)
      order by u.day, rb.name), '[]'::json)
    from day_end_undocked u join public.robot rb on rb.id = u.robot_id),
  'network_enabled', private.station_network_enabled((select id from org)),
  'runs', json_build_object(
    'total', (select count(*) from runs),
    'by_status', (select coalesce(json_object_agg(status, n), '{}'::json)
                  from (select status::text, count(*) as n from runs group by status) x),
    'methods', (select coalesce(json_agg(distinct method_version), '[]'::json) from runs),
    'errors', (select coalesce(json_agg(distinct error), '[]'::json) from runs where error is not null)
  ),
  'warnings_since', (select coalesce(json_object_agg(code, n), '{}'::json) from (
      select w.code, count(distinct coalesce(w.service_request_id, w.robot_id)) as n
      from public.plan_warning w join runs r on r.id = w.run_id group by w.code) x),
  'missions', (select coalesce(json_object_agg(kind || ':' || status, n), '{}'::json) from (
      select m.kind, m.status::text, count(*) as n from missions m group by m.kind, m.status) x),
  'refused_charging', (select count(*) from missions m where m.status = 'rejected' and m.reason = 'charging'),
  'robots', (select coalesce(json_agg(x order by x.name), '[]'::json) from (
      select rb.name, h.name as home, c.name as at_station,
        (select count(*) from missions m where m.robot_id = rb.id and m.kind = 'service' and m.status = 'done')
          as jobs_done,
        (select count(*) from missions m where m.robot_id = rb.id and m.kind = 'transit' and m.status = 'done')
          as transits_done,
        round((coalesce((select sum(d.m) from dist d where d.robot_id = rb.id), 0) / 1000)::numeric, 2) as km,
        round((coalesce((select sum(d.m) from dist d join missions m on m.id = d.mission_id
                         where d.robot_id = rb.id and m.kind = 'transit'), 0) / 1000)::numeric, 2) as transit_km,
        coalesce((select n from charge_stops cs where cs.robot_id = rb.id), 0) as charge_stops,
        (select count(*) from public.robot_mission_event e join missions m on m.id = e.mission_id
         where e.robot_id = rb.id and e.kind = 'state' and e.mission_state = 'charging') as dock_trips,
        (select coalesce(json_agg(json_build_object('day', n.day, 'station', s.name) order by n.day), '[]'::json)
         from nights n join st s on s.id = n.station_id where n.robot_id = rb.id) as nights
      from public.robot rb cross join org
      left join public.station h on h.id = rb.home_station_id
      left join public.station c on c.id = rb.current_station_id
      where rb.org_id = org.id and rb.active) x),
  'stations', (select coalesce(json_agg(x order by x.name), '[]'::json) from (
      select s.name, s.kind, s.charge_slots, s.homes,
        coalesce((select max(w.docked_now) from sweep w where w.station_id = s.id), 0) as peak_docked,
        (select count(distinct robot_id) from stays y where y.station_id = s.id) as robots_docked
      from st s) x),
  'off_route', json_build_object(
    'transit_missions', (select count(*) from off where kind = 'transit'),
    'transit_points', (select coalesce(sum(points), 0) from off where kind = 'transit'),
    'dock_trip_points', (select coalesce(sum(points), 0) from off where kind <> 'transit'),
    'failed_off_route', (select count(*) from missions m where m.kind = 'transit' and m.reason = 'off_route'),
    'checked_missions', (select count(*) from routes)
  ),
  'relocations', (select coalesce(json_agg(x order by x.proposed_at), '[]'::json) from (
      select r.proposed_at, rb.name as robot, f.name as from_station, t.name as to_station, r.origin, r.mode,
        r.status, r.planned_day, r.reason -> 'path_km' as path_km, r.reason -> 'charge_stops' as charge_stops,
        r.reason -> 'u_min_target' as u_min_target, r.started_at, r.completed_at
      from public.robot_relocation r cross join org cross join since
      join public.robot rb on rb.id = r.robot_id
      left join public.station f on f.id = r.from_station_id
      join public.station t on t.id = r.to_station_id
      where r.org_id = org.id
        and (r.proposed_at >= since.at or r.decided_at >= since.at or r.completed_at >= since.at
             or r.status in ('proposed', 'approved', 'in_progress'))) x),
  'legs', (select coalesce(json_object_agg(kind || ':' || status, n), '{}'::json) from (
      select l.kind, l.status, count(*) as n from legs l group by l.kind, l.status) x),
  -- Robot days with a walk that docked at a station and the next walk out
  -- of it (a charging stop between two transit orders).
  'transit_with_charge', (select count(*) from (
      select a.robot_id, a.day from legs a
      join public.transit_node n on n.station_id = a.station_id
      where a.kind = 'transit' and a.status = 'done' and a.station_id is not null
        and exists (select 1 from legs b where b.robot_id = a.robot_id and b.day = a.day and b.kind = 'transit'
                    and b.status in ('dispatched', 'done') and b.from_node = n.id
                    and b.seq = (select min(c.seq) from legs c where c.robot_id = a.robot_id and c.day = a.day
                                 and c.seq > a.seq and c.kind in ('transit', 'work')
                                 and c.status not in ('skipped', 'failed')))
      group by a.robot_id, a.day) x),
  'legs_not_done', (select coalesce(json_agg(x order by x.kind, x.status, x.why), '[]'::json) from (
      select l.kind, l.status,
        coalesce(
          (select m.reason from public.robot_mission m where m.id = l.mission_id and m.reason is not null),
          (select coalesce(w.detail ->> 'detail', w.code) from public.plan_warning w
           where w.org_id = l.org_id and w.detail ->> 'plan_leg_id' = l.id::text limit 1),
          case when l.day < private.istanbul_today() then 'day_over' else 'chain' end) as why,
        count(*) as n
      from legs l where l.status in ('skipped', 'failed')
      group by 1, 2, 3) x),
  'regions', (select coalesce(json_agg(x order by x.station), '[]'::json) from (
      select s.name as station, count(*) as jobs_done, sum(r.area_m2) as area_m2
      from missions m
      join public.service_request r on r.id = m.service_request_id
      cross join lateral (
        select st.name from st
        order by extensions.st_distance(st.location::extensions.geography,
          (select extensions.st_centroid(b.geom)::extensions.geography from public.boundary b
           where b.parcel_id = r.parcel_id order by b.version desc limit 1))
        limit 1) s
      where m.kind = 'service' and m.status = 'done'
      group by s.name) x),
  'requests', (select coalesce(json_object_agg(status, n), '{}'::json) from (
      select r.status::text, count(*) as n from public.service_request r, org
      where r.org_id = org.id group by r.status) x)
);
