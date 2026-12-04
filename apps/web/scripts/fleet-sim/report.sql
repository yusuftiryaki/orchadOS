-- Fleet sim report (read only): the sim org's plan runs, assignments,
-- warnings, missions, robots and forecast since fleet_sim.since (an ISO time;
-- `fleet-sim status` passes 24 hours ago, `fleet-sim run` its own start).
-- One JSON object; apps/web/scripts/fleet-sim/report.ts prints it.

with org as (select 'f5000000-0000-4000-8000-000000000001'::uuid as id),
since as (select current_setting('fleet_sim.since')::timestamptz as at),
runs as (
  select r.* from public.plan_run r, org, since
  where r.org_id = org.id and r.started_at >= since.at
),
last_done as (
  select r.id from public.plan_run r, org
  where r.org_id = org.id and r.status = 'done'
  order by r.started_at desc limit 1
)
select jsonb_build_object(
  'since', (select at from since),
  'now', now(),
  'planner_enabled', private.fleet_planner_enabled((select id from org)),
  'runs', json_build_object(
    'total', (select count(*) from runs),
    'by_status', (select coalesce(json_object_agg(status, n), '{}'::json)
                  from (select status::text, count(*) as n from runs group by status) x),
    'nightly', (select count(*) from runs where mode = 'nightly' and status = 'done'),
    'errors', (select coalesce(json_agg(distinct error), '[]'::json) from runs where error is not null),
    'last', (select coalesce(json_agg(x order by x.started_at desc), '[]'::json) from (
      select r.started_at, r.trigger, r.mode, r.status, r.commit_day, r.result_summary, r.error
      from public.plan_run r, org where r.org_id = org.id
      order by r.started_at desc limit 5) x)
  ),
  'assignments', (select coalesce(json_agg(x order by x.start_day, x.status), '[]'::json) from (
      select a.start_day, a.status::text, count(*) as n
      from public.plan_assignment a, org
      where a.org_id = org.id
        and (a.status in ('proposed', 'committed', 'dispatched')
             or coalesce(a.ended_at, a.created_at) >= (select at from since))
      group by a.start_day, a.status) x),
  'warnings_last_run', (select coalesce(json_object_agg(code, n), '{}'::json) from (
      select w.code, count(*) as n from public.plan_warning w
      where w.run_id = (select id from last_done) group by w.code) x),
  'warnings_since', (select coalesce(json_object_agg(code, n), '{}'::json) from (
      select w.code, count(distinct coalesce(w.service_request_id, w.robot_id)) as n
      from public.plan_warning w join runs r on r.id = w.run_id group by w.code) x),
  'missions', (select coalesce(json_object_agg(status, n), '{}'::json) from (
      select m.status::text, count(*) as n from public.robot_mission m, org, since
      where m.org_id = org.id and (m.dispatched_at >= since.at or m.finished_at >= since.at)
      group by m.status) x),
  'robots', (select coalesce(json_agg(x order by x.name), '[]'::json) from (
      select rb.name, rb.active, s.mission_state, s.received_at,
        (select count(*) from public.robot_mission m
          where m.robot_id = rb.id and m.status = 'done' and m.finished_at >= (select at from since)) as done
      from public.robot rb cross join org
      left join public.robot_state s on s.robot_id = rb.id
      where rb.org_id = org.id) x),
  'requests', (select coalesce(json_object_agg(status, n), '{}'::json) from (
      select r.status::text, count(*) as n from public.service_request r, org
      where r.org_id = org.id group by r.status) x),
  -- Per service (multi-service): open requests, missions since, what the
  -- robots reported (trees, refills, the remote's minutes), the spraying
  -- application records since and today's tanks, the warnings since.
  'services', (select coalesce(json_agg(x order by x.sort_order), '[]'::json) from (
      select t.code, t.sort_order,
        (select count(*) from public.service_request r
          where r.service_type_id = t.id and r.status in ('requested', 'scheduled')) as open,
        (select coalesce(json_object_agg(status, n), '{}'::json) from (
          select m.status::text, count(*) as n from public.robot_mission m
          join public.service_request r on r.id = m.service_request_id, since
          where r.service_type_id = t.id and (m.dispatched_at >= since.at or m.finished_at >= since.at)
          group by m.status) y) as missions,
        (select coalesce(sum((select count(*) from jsonb_array_elements(m.result -> 'trees') e
                              where (e ->> 'done')::boolean)), 0)
          from public.robot_mission m join public.service_request r on r.id = m.service_request_id, since
          where r.service_type_id = t.id and m.finished_at >= since.at
            and jsonb_typeof(m.result -> 'trees') = 'array') as trees_done,
        (select coalesce(sum((m.result ->> 'refills')::numeric), 0)
          from public.robot_mission m join public.service_request r on r.id = m.service_request_id, since
          where r.service_type_id = t.id and m.finished_at >= since.at) as refills,
        (select coalesce(sum((m.result ->> 'remote_min')::numeric), 0)
          from public.robot_mission m join public.service_request r on r.id = m.service_request_id, since
          where r.service_type_id = t.id and m.finished_at >= since.at) as remote_min,
        (select count(*) from public.spray_application a
          join public.service_request r on r.id = a.service_request_id, since
          where r.service_type_id = t.id and a.finished_at >= since.at) as applications,
        (select coalesce(json_object_agg(status, n), '{}'::json) from (
          select p.status::text, count(*) as n from public.spray_preparation p
          join public.service_request r on r.id = p.service_request_id
          where r.service_type_id = t.id and p.day = private.istanbul_today()
          group by p.status) y) as tanks_today,
        (select coalesce(json_object_agg(code, n), '{}'::json) from (
          select w.code, count(distinct w.service_request_id) as n from public.plan_warning w
          join runs on runs.id = w.run_id
          join public.service_request r on r.id = w.service_request_id
          where r.service_type_id = t.id group by w.code) y) as warnings
      from public.service_type t, org where t.org_id = org.id) x),
  'forecast', (select json_build_object('runs', count(*), 'last_fetched_at', max(f.fetched_at),
                 'last_day', max(f.last_at))
               from private.weather_forecast f
               where f.grid_lat = 37.2 and f.grid_lon = 37.6)
);
