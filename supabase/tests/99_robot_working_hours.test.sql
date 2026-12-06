-- Robot working hours 07:00-24:00, package P
-- (docs/superpowers/specs/2026-12-06-calisma-saatleri-design.md §4.1, §5;
-- 20261211100100_robot_working_hours.sql): the org's working hours and their
-- check, the claim gives them to the planner, the run's workability version,
-- a time parameter of 24:00 and the hourly rental window 07:00-24:00.
-- Seed: org b0..01, owner a0..01, ops a0..05.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

select testing.reset_to_seed();

create function pg_temp.as_user(p_id uuid) returns void language sql
as $$ select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true) $$;
create function pg_temp.error_of(p_sql text) returns text language plpgsql
as $$
declare
  v_detail text;
  v_hint text;
begin
  execute p_sql;
  return null;
exception when others then
  get stacked diagnostics v_detail = pg_exception_detail, v_hint = pg_exception_hint;
  return sqlstate || ' ' || sqlerrm || coalesce(' / ' || nullif(v_detail, ''), '')
    || case when v_detail like 'params.%' then coalesce(' : ' || nullif(v_hint, ''), '') else '' end;
end;
$$;
create temporary table d on commit drop as select private.istanbul_today() as today;
grant select on d to authenticated, service_role;
create function pg_temp.today() returns date language sql stable as $$ select today from d $$;
create temporary table ids (k text primary key, v uuid) on commit drop;
grant select, insert on ids to authenticated;
create function pg_temp.id(p_k text) returns uuid language sql stable as $$ select v from ids where k = p_k $$;
grant execute on all functions in schema pg_temp to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 1. The org's working hours
-- ---------------------------------------------------------------------------

select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select public.ops_set_fleet_planner_enabled('b0000000-0000-4000-8000-000000000001', true);
select is((select row(work_start_hour, work_end_hour)::text from public.fleet_planner_org
  where org_id = 'b0000000-0000-4000-8000-000000000001'), '(7,24)', 'hours: 07:00-24:00 by default');
select is((select count(*)::int from public.fleet_planner_org where work_end_hour <> 24 or work_start_hour <> 7), 0,
  'hours: every org works 07:00-24:00');
select is((select count(*)::int from unnest(array[
    pg_temp.error_of($$update public.fleet_planner_org set work_end_hour = 25 where org_id = 'b0000000-0000-4000-8000-000000000001'$$),
    pg_temp.error_of($$update public.fleet_planner_org set work_start_hour = 24 where org_id = 'b0000000-0000-4000-8000-000000000001'$$),
    pg_temp.error_of($$update public.fleet_planner_org set work_start_hour = -1 where org_id = 'b0000000-0000-4000-8000-000000000001'$$),
    pg_temp.error_of($$update public.fleet_planner_org set work_start_hour = 9, work_end_hour = 9 where org_id = 'b0000000-0000-4000-8000-000000000001'$$)]) e
  where e like '23514 %fleet_planner_org_work_hours_check%'), 4,
  'hours: 0 <= start < end <= 24');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
set local role authenticated;
select is((select count(*)::int from public.fleet_planner_org), 0, 'hours: the owner does not read them');
reset role;

-- ---------------------------------------------------------------------------
-- 2. The claim gives them to the planner
-- ---------------------------------------------------------------------------

set local role service_role;
select set_config('request.jwt.claims', '{"role": "service_role"}', true);
create temporary table claim on commit drop as
select public.fleet_planner_claim('b0000000-0000-4000-8000-000000000001', 'tick',
  (pg_temp.today() + time '20:30') at time zone 'Europe/Istanbul') as c;
select is((select row(c #>> '{input,workStartHour}', c #>> '{input,workEndHour}', c #>> '{input,mode}')::text from claim),
  '(7,24,nightly)', 'claim: workStartHour 7, workEndHour 24 (the nightly run at 20:30 while robots work)');
select is((select row(input_summary ->> 'work_start_hour', input_summary ->> 'work_end_hour')::text
  from public.plan_run where id = (select (c ->> 'run_id')::uuid from claim)), '(7,24)',
  'claim: the run records the hours');
select public.fleet_planner_fail((select (c ->> 'run_id')::uuid from claim), 'test');
reset role;
-- Tests and sims change them in the database.
update public.fleet_planner_org set work_start_hour = 6, work_end_hour = 22
where org_id = 'b0000000-0000-4000-8000-000000000001';
set local role service_role;
select set_config('request.jwt.claims', '{"role": "service_role"}', true);
create temporary table claim2 on commit drop as
select public.fleet_planner_claim('b0000000-0000-4000-8000-000000000001', 'tick',
  (pg_temp.today() + time '10:00') at time zone 'Europe/Istanbul') as c;
select is((select row(c #>> '{input,workStartHour}', c #>> '{input,workEndHour}')::text from claim2), '(6,22)',
  'claim: the org''s own hours');

-- ---------------------------------------------------------------------------
-- 3. The run's workability version
-- ---------------------------------------------------------------------------

select public.fleet_planner_apply((select (c ->> 'run_id')::uuid from claim2), jsonb_build_object(
  'methodVersion', 'planner-v2.1', 'assignments', '[]'::jsonb, 'consideredRequestIds', '[]'::jsonb,
  'commitRequestIds', '[]'::jsonb, 'dispatchRequestIds', '[]'::jsonb, 'pauseMissionIds', '[]'::jsonb,
  'resumeMissionIds', '[]'::jsonb, 'warnings', '[]'::jsonb,
  'stats', jsonb_build_object('requests', 0, 'placed', 0, 'unplaced', 0, 'deadlineMissed', 0, 'commits', 0,
    'changed', 0, 'utilization', 0, 'workabilityVersion', 'workability-v3')));
select is((select row(method_version, workability_version)::text from public.plan_run
  where id = (select (c ->> 'run_id')::uuid from claim2)), '(planner-v2.1,workability-v3)',
  'run: method and workability versions of a run with hour slots');
select is((select workability_version from public.plan_run where id = (select (c ->> 'run_id')::uuid from claim)), null,
  'run: none without hour slots');
reset role;
update public.fleet_planner_org set work_start_hour = 7, work_end_hour = 24
where org_id = 'b0000000-0000-4000-8000-000000000001';

-- ---------------------------------------------------------------------------
-- 4. 24:00 and the rental window 07:00-24:00
-- ---------------------------------------------------------------------------

create temporary table s on commit drop as select '{"schema": "orchados.params/1", "version": 1, "fields": [
  {"key": "date", "type": "date", "label": "Gün"},
  {"key": "start", "type": "time", "label": "Başlangıç", "step": 30},
  {"key": "end", "type": "time", "label": "Bitiş", "step": 30}]}'::jsonb as v;
create function pg_temp.check(p_params jsonb) returns text language plpgsql
as $$
begin
  return private.service_params_check((select v from s), p_params)::text;
exception when sqlstate '22023' then
  declare
    v_detail text;
    v_hint text;
  begin
    get stacked diagnostics v_detail = pg_exception_detail, v_hint = pg_exception_hint;
    return v_detail || ':' || v_hint;
  end;
end;
$$;
select is(pg_temp.check('{"date": "2026-12-20", "start": "20:00", "end": "24:00"}'),
  '{"end": "24:00", "date": "2026-12-20", "start": "20:00"}', 'params: 24:00 is the end of the day (vectors)');
select is(array[pg_temp.check('{"date": "2026-12-20", "start": "20:00", "end": "24:30"}'),
    pg_temp.check('{"date": "2026-12-20", "start": "25:00", "end": "24:00"}')],
  array['params.end:type', 'params.start:type'], 'params: nothing past 24:00 (vectors)');

-- The rental window itself: 97_multi_service_catalog.test.sql (an evening to
-- midnight, not before 07:00).

-- The planner gets the window to midnight as an instant on the next day.
select ok(private.fleet_planner_enabled('b0000000-0000-4000-8000-000000000001'), 'switch: still on');

select * from finish();
rollback;
