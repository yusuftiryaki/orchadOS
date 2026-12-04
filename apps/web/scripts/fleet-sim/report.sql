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
  'forecast', (select json_build_object('runs', count(*), 'last_fetched_at', max(f.fetched_at),
                 'last_day', max(f.last_at))
               from private.weather_forecast f
               where f.grid_lat = 37.2 and f.grid_lon = 37.6)
);
