-- Fleet planner (docs/veri-modeli.md "Filo planlayıcısı";
-- docs/superpowers/specs/2026-12-03-filo-planlayici-design.md): tables, row
-- level security and grants, demo guards, the org switch (off: nothing
-- changes), stations and home stations, claim and apply (commit with one
-- owner notice, postponement told once per day, keep without churn), locks
-- and moves, the amount of an unpriced request, the triggers (a day ops gave,
-- ops' own dispatch, a refusal), the request form without a robot model, the
-- pg_cron job.
-- Seed: org b0..01, owner a0..01, viewer a0..02, field_staff a0..03, ops
-- a0..05, robot user a0..07 (robot 92..01, MARABA-I), weed_mowing 91500000-..01.
-- One transaction.
begin;
create extension if not exists pgtap with schema extensions;
select plan(55);

select testing.reset_to_seed();

create function pg_temp.as_user(p_id uuid) returns void language sql
as $$ select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true) $$;
create function pg_temp.as_demo(p_id uuid) returns void language sql
as $$ select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated',
  'app_metadata', json_build_object('demo', true))::text, true) $$;
create function pg_temp.error_of(p_sql text) returns text language plpgsql
as $$
declare
  v_detail text;
begin
  execute p_sql;
  return null;
exception when others then
  get stacked diagnostics v_detail = pg_exception_detail;
  return sqlstate || ' ' || sqlerrm || coalesce(' / ' || nullif(v_detail, ''), '');
end;
$$;
create temporary table ids (k text primary key, v uuid) on commit drop;
create temporary table d on commit drop as select private.istanbul_today() as today;
grant select on d to authenticated, service_role;
create function pg_temp.today() returns date language sql stable as $$ select today from d $$;
grant select, insert, update on ids to authenticated, service_role;
create function pg_temp.id(p_k text) returns uuid language sql stable as $$ select v from ids where k = p_k $$;
create function pg_temp.msg(p_body jsonb) returns jsonb language sql stable
as $$ select jsonb_build_object('schema', 'orchados.robot/1', 'robot_id', '92000000-0000-4000-8000-000000000001',
  'ts', '2026-12-03T08:00:00Z') || p_body $$;
-- Notifications of a request by template.
create function pg_temp.notices(p_k text, p_template text) returns integer language sql stable
as $$ select count(*)::int from public.notification n
  where n.template::text = p_template and n.vars ->> 'ref' = (select r.number from public.service_request r
    where r.id = pg_temp.id(p_k)) $$;
-- The open assignment of a request.
create function pg_temp.open_of(p_k text) returns public.plan_assignment language sql stable
as $$ select * from public.plan_assignment a where a.service_request_id = pg_temp.id(p_k)
  and a.status in ('proposed', 'committed', 'dispatched') $$;
-- A planner run as the Edge Function does it: claim, then apply p_result
-- (with {run} in it replaced by nothing). Returns the apply's answer.
create function pg_temp.run(p_result jsonb) returns jsonb language plpgsql
as $$
declare
  v_claim jsonb;
begin
  v_claim := public.fleet_planner_claim('b0000000-0000-4000-8000-000000000001', 'tick', null);
  if v_claim ? 'skipped' then
    raise exception 'skipped: %', v_claim ->> 'skipped';
  end if;
  insert into ids values ('run', (v_claim ->> 'run_id')::uuid) on conflict (k) do update set v = excluded.v;
  return public.fleet_planner_apply((v_claim ->> 'run_id')::uuid, p_result);
end;
$$;
create function pg_temp.plan_of(p_k text, p_day date, p_keep uuid, p_replaces uuid) returns jsonb language sql stable
as $$ select jsonb_build_object('requestId', pg_temp.id(p_k), 'keepId', p_keep, 'replacesId', p_replaces,
  'robotId', '92000000-0000-4000-8000-000000000001', 'startDay', p_day, 'dayCount', 1,
  'slots', jsonb_build_array(jsonb_build_object('day', p_day, 'start', p_day::text || 'T05:00:00Z',
    'end', p_day::text || 'T06:00:00Z')),
  'seq', 1, 'locked', false, 'status', 'proposed', 'reason', jsonb_build_object('rule', 'test')) $$;
grant execute on all functions in schema pg_temp to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Fixture (postgres): three parcels near a station, requests made 20 days ago
-- ---------------------------------------------------------------------------

insert into ids values
  ('p1', 'e9600000-0000-4000-8000-0000000000a1'), ('p2', 'e9600000-0000-4000-8000-0000000000a2'),
  ('p3', 'e9600000-0000-4000-8000-0000000000a3'), ('p4', 'e9600000-0000-4000-8000-0000000000a4'),
  ('r1', 'e9600000-0000-4000-8000-0000000000f1'), ('r2', 'e9600000-0000-4000-8000-0000000000f2'),
  ('r3', 'e9600000-0000-4000-8000-0000000000f3');
insert into public.parcel (id, org_id, name, estimated_area_m2)
select pg_temp.id(k), 'b0000000-0000-4000-8000-000000000001', 'Bahçe 96' || k, 1500
from unnest(array['p1', 'p2', 'p3', 'p4']) k;
insert into public.parcel_access (org_id, parcel_id, user_id, role)
select 'b0000000-0000-4000-8000-000000000001', pg_temp.id(k), 'a0000000-0000-4000-8000-000000000001', 'owner'
from unnest(array['p1', 'p2', 'p3', 'p4']) k;
insert into public.boundary (org_id, parcel_id, version, geom, source, owner_approved_at, owner_approved_by)
select 'b0000000-0000-4000-8000-000000000001', pg_temp.id(k), 1,
  extensions.st_setsrid(extensions.st_makeenvelope(37.381 + n * 0.001, 37.061, 37.3815 + n * 0.001, 37.0614), 4326),
  'field_survey', now(), 'a0000000-0000-4000-8000-000000000001'
from unnest(array['p1', 'p2', 'p3']) with ordinality u (k, n);
-- r1 priced, r2 unpriced (made 20 days ago); r3 priced, made today.
insert into public.service_request (id, org_id, parcel_id, service_type_id, number, status, season_year,
  preferred_window, terms_version, area_m2, area_source, quote_total_kurus, created_at)
values
  (pg_temp.id('r1'), 'b0000000-0000-4000-8000-000000000001', pg_temp.id('p1'),
   '91500000-0000-4000-8000-000000000001', 'H-2026-960001', 'requested', 2026, 'asap', 'test', 1500, 'boundary',
   100000, now() - interval '20 days'),
  (pg_temp.id('r2'), 'b0000000-0000-4000-8000-000000000001', pg_temp.id('p2'),
   '91500000-0000-4000-8000-000000000001', 'H-2026-960002', 'requested', 2026, 'within_month', 'test', 1500,
   'boundary', null, now() - interval '20 days'),
  (pg_temp.id('r3'), 'b0000000-0000-4000-8000-000000000001', pg_temp.id('p3'),
   '91500000-0000-4000-8000-000000000001', 'H-2026-960003', 'requested', 2026, 'flexible', 'test', 1500,
   'boundary', 90000, now());
-- The robot is heard from (not offline).
insert into public.robot_state (robot_id, org_id, seq, mission_state, state, reported_at)
values ('92000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 1, 'idle', '{}', now());

-- ---------------------------------------------------------------------------
-- 1. Tables, guards, grants
-- ---------------------------------------------------------------------------

select ok((select bool_and(c.relrowsecurity) from pg_class c
  where c.oid in ('public.station'::regclass, 'public.fleet_planner_org'::regclass, 'public.plan_run'::regclass,
    'public.plan_assignment'::regclass, 'public.plan_warning'::regclass)), 'tables_rls: row level security on');
select is((select count(*)::int from pg_trigger t where t.tgname = 'zz_demo_read_only'
  and t.tgrelid in ('public.station'::regclass, 'public.fleet_planner_org'::regclass, 'public.plan_run'::regclass,
    'public.plan_assignment'::regclass, 'public.plan_warning'::regclass)), 5, 'demo_guard: every new table');
select ok(not has_function_privilege('authenticated', 'public.fleet_planner_claim(uuid, text, timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'public.fleet_planner_apply(uuid, jsonb)', 'execute')
  and has_function_privilege('service_role', 'public.fleet_planner_apply(uuid, jsonb)', 'execute'),
  'grants: claim and apply are the service role''s');
select ok(not has_table_privilege('authenticated', 'public.plan_assignment', 'insert')
  and not has_table_privilege('authenticated', 'public.station', 'update'), 'grants: no direct writes');
select is((select count(*)::int from cron.job where jobname = 'fleet-planner' and schedule = '*/10 * * * *'), 1,
  'cron: fleet-planner every 10 minutes');
select is((select mow_rate_m2_h from public.robot_model where code = 'maraba_i'), 600.00::numeric(10, 2),
  'model_figures: MARABA-I has planning figures');

-- ---------------------------------------------------------------------------
-- 2. The switch: off by default, nothing changes
-- ---------------------------------------------------------------------------

select ok(not private.fleet_planner_enabled('b0000000-0000-4000-8000-000000000001'), 'switch: off by default');
select is(public.fleet_planner_claim('b0000000-0000-4000-8000-000000000001', 'tick', null),
  '{"skipped": "disabled"}'::jsonb, 'switch_off: a claim does nothing');
-- ops' manual path is unchanged with it off: scheduling makes no assignment.
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select public.ops_set_service_quote(pg_temp.id('r2'), 80000);
select is((select quote_total_kurus from public.service_request where id = pg_temp.id('r2')), 80000::bigint,
  'quote: ops gives an unpriced request its amount once');
select is(pg_temp.error_of(format('select public.ops_set_service_quote(%L, 1)', pg_temp.id('r2'))), null,
  'quote: again while requested is allowed (a correction)');
update public.service_request set quote_total_kurus = null where id = pg_temp.id('r2');

select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
select is(pg_temp.error_of($$ select public.ops_set_fleet_planner_enabled('b0000000-0000-4000-8000-000000000001', true) $$),
  '42501 forbidden', 'switch: only ops');
select pg_temp.as_demo('a0000000-0000-4000-8000-000000000005');
select is(pg_temp.error_of($$ select public.ops_set_fleet_planner_enabled('b0000000-0000-4000-8000-000000000001', true) $$),
  '42501 demo_read_only', 'switch: never for a demo visitor');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select public.ops_set_fleet_planner_enabled('b0000000-0000-4000-8000-000000000001', true);
select ok(private.fleet_planner_enabled('b0000000-0000-4000-8000-000000000001'), 'switch: ops turns it on');
select is((select count(*)::int from public.audit_event where action = 'fleet_planner.enable'), 1,
  'switch: audited');

-- ---------------------------------------------------------------------------
-- 3. Stations
-- ---------------------------------------------------------------------------

select is(pg_temp.error_of($$ select public.ops_save_station(null, 'b0000000-0000-4000-8000-000000000001', ' ', 37.06,
  37.38, 2) $$), '22023 invalid_input / name', 'station: a name');
select is(pg_temp.error_of($$ select public.ops_save_station(null, 'b0000000-0000-4000-8000-000000000001', 'K', 137,
  37.38, 2) $$), '22023 invalid_input / position', 'station: a place');
select is(pg_temp.error_of($$ select public.ops_save_station(null, 'b0000000-0000-4000-8000-000000000001', 'K', 37.06,
  37.38, 0) $$), '22023 invalid_input / charge_slots', 'station: charging places');
insert into ids select 'st', public.ops_save_station(null, 'b0000000-0000-4000-8000-000000000001', 'Köy istasyonu',
  37.06, 37.38, 2);
select is(pg_temp.error_of(format('select public.ops_set_robot_home_station(%L, %L)',
  '92000000-0000-4000-8000-000000000001', gen_random_uuid())), '22023 invalid_input / station',
  'home_station: a station of the robot''s org');
select public.ops_set_robot_home_station('92000000-0000-4000-8000-000000000001', pg_temp.id('st'));
select is((select home_station_id from public.robot where id = '92000000-0000-4000-8000-000000000001'),
  pg_temp.id('st'), 'home_station: set');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000003');
set local role authenticated;
select is((select count(*)::int from public.station), 1, 'read: field staff see the stations');
reset role;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
set local role authenticated;
select is((select count(*)::int from public.station) + (select count(*)::int from public.plan_assignment)
  + (select count(*)::int from public.fleet_planner_org), 0, 'read: the owner sees nothing of the planner');
reset role;

-- ---------------------------------------------------------------------------
-- 4. Claim: the engine's input
-- ---------------------------------------------------------------------------

set local role service_role;
select set_config('request.jwt.claims', '{"role": "service_role"}', true);
create temporary table claim on commit drop as
-- At 20:30 local: the nightly run, which commits tomorrow.
select public.fleet_planner_claim('b0000000-0000-4000-8000-000000000001', 'tick',
  (pg_temp.today() + time '20:30') at time zone 'Europe/Istanbul') as c;
select is((select c ->> 'skipped' from claim), null, 'claim: a run starts');
select is(public.fleet_planner_claim('b0000000-0000-4000-8000-000000000001', 'event', null),
  '{"skipped": "busy"}'::jsonb, 'claim: one run per org at a time');
select ok((select rerun_requested from public.fleet_planner_org where org_id = 'b0000000-0000-4000-8000-000000000001'),
  'claim: the busy run is asked to rerun');
select is((select r ->> 'earliest' from claim, jsonb_array_elements(c -> 'input' -> 'requests') r
  where r ->> 'id' = pg_temp.id('r1')::text),
  to_char((now() at time zone 'Europe/Istanbul')::date - 20 + 15, 'YYYY-MM-DD'),
  'claim: the earliest day is 15 days after the request (withdrawal period)');
select is((select r ->> 'deadline' from claim, jsonb_array_elements(c -> 'input' -> 'requests') r
  where r ->> 'id' = pg_temp.id('r1')::text),
  to_char((now() at time zone 'Europe/Istanbul')::date - 20 + 15 + 2, 'YYYY-MM-DD'),
  'claim: asap has three days');
select is((select (r ->> 'hasPrice')::boolean from claim, jsonb_array_elements(c -> 'input' -> 'requests') r
  where r ->> 'id' = pg_temp.id('r2')::text), false, 'claim: an unpriced request is marked');
select is((select r ->> 'downToday' from claim, jsonb_array_elements(c -> 'input' -> 'robots') r
  where r ->> 'id' = '92000000-0000-4000-8000-000000000001'), null, 'claim: a robot heard from is up');
select ok((select c -> 'forecast' ? 'cells' from claim), 'claim: the parcels'' forecasts come along');
-- The claim's run, applied: r1 tomorrow and committed, r2 warned.
select is((public.fleet_planner_apply((select (c ->> 'run_id')::uuid from claim), jsonb_build_object(
  'assignments', jsonb_build_array(pg_temp.plan_of('r1', pg_temp.today() + 1, null, null)),
  'consideredRequestIds', jsonb_build_array(pg_temp.id('r1'), pg_temp.id('r2')),
  'commitRequestIds', jsonb_build_array(pg_temp.id('r1')),
  'warnings', jsonb_build_array(jsonb_build_object('code', 'no_price', 'requestId', pg_temp.id('r2'),
    'robotId', null, 'detail', '{}'::jsonb)),
  'stats', '{}'::jsonb)) ->> 'committed')::int, 1, 'apply: tomorrow is committed');
select is((select status::text || ' ' || scheduled_date::text from public.service_request where id = pg_temp.id('r1')),
  'scheduled ' || (pg_temp.today() + 1)::text, 'commit: the request gets its day');
select ok((select session_id is not null from public.service_request where id = pg_temp.id('r1')),
  'commit: the mowing session is made');
select is((pg_temp.open_of('r1')).status::text, 'committed', 'commit: the assignment is committed');
select is(pg_temp.notices('r1', 'service_scheduled'), 1, 'commit: the owner is told once');
select is((select count(*)::int from public.plan_warning where run_id = (select (c ->> 'run_id')::uuid from claim)
  and code = 'no_price'), 1, 'apply: warnings are kept with the run');
select is((select status from public.plan_run where id = (select (c ->> 'run_id')::uuid from claim)), 'done',
  'apply: the run is closed');

-- The same plan again: kept, nobody told again.
select is((pg_temp.run(jsonb_build_object(
  'assignments', jsonb_build_array(jsonb_build_object('requestId', pg_temp.id('r1'), 'keepId', (pg_temp.open_of('r1')).id)),
  'consideredRequestIds', jsonb_build_array(pg_temp.id('r1')),
  'commitRequestIds', '[]'::jsonb, 'warnings', '[]'::jsonb)) ->> 'kept')::int, 1, 'apply: an unchanged plan is kept');
select is(pg_temp.notices('r1', 'service_scheduled'), 1, 'apply: no second notice for the same day');

-- Moved to another day: told "ertelendi" at once, once per told day.
insert into ids select 'a1', (pg_temp.open_of('r1')).id;
select pg_temp.run(jsonb_build_object(
  'assignments', jsonb_build_array(pg_temp.plan_of('r1', pg_temp.today() + 3, null, pg_temp.id('a1'))),
  'consideredRequestIds', jsonb_build_array(pg_temp.id('r1')),
  'commitRequestIds', '[]'::jsonb, 'warnings', '[]'::jsonb));
select is((select status::text from public.plan_assignment where id = pg_temp.id('a1')), 'moved',
  'replan: the old assignment is moved, never deleted');
select is((pg_temp.open_of('r1')).status::text || ' ' || (pg_temp.open_of('r1')).postponed_from::text,
  'proposed ' || (pg_temp.today() + 1)::text, 'replan: the new one is a proposal, the told day noted');
select is(pg_temp.notices('r1', 'service_postponed'), 1, 'postpone: the owner is told at once');
select pg_temp.run(jsonb_build_object(
  'assignments', jsonb_build_array(pg_temp.plan_of('r1', pg_temp.today() + 4, null, (pg_temp.open_of('r1')).id)),
  'consideredRequestIds', jsonb_build_array(pg_temp.id('r1')),
  'commitRequestIds', '[]'::jsonb, 'warnings', '[]'::jsonb));
select is(pg_temp.notices('r1', 'service_postponed'), 1, 'postpone: once per told day');
select is((select scheduled_date from public.service_request where id = pg_temp.id('r1')),
  pg_temp.today() + 1, 'postpone: the request keeps its told day until the new one is committed');
reset role;

-- ---------------------------------------------------------------------------
-- 5. Locks and moves (ops)
-- ---------------------------------------------------------------------------

select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
select is(pg_temp.error_of(format('select public.ops_lock_plan_assignment(%L, true)', (pg_temp.open_of('r1')).id)),
  'P0002 not_found', 'lock: only the org''s ops');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select public.ops_lock_plan_assignment((pg_temp.open_of('r1')).id, true);
select ok((pg_temp.open_of('r1')).locked, 'lock: ops locks');
select is(pg_temp.error_of(format('select public.ops_move_plan_assignment(%L, %L)', (pg_temp.open_of('r1')).id,
  pg_temp.today())), '22023 invalid_input / day', 'move: never to today (the owner learns a day before)');
insert into ids select 'a2', (pg_temp.open_of('r1')).id;
select ok(public.ops_move_plan_assignment((pg_temp.open_of('r1')).id, pg_temp.today() + 6) is not null,
  'move: to another day');
select is((select status::text from public.plan_assignment where id = pg_temp.id('a2')) || ' '
  || (pg_temp.open_of('r1')).locked::text || ' ' || (pg_temp.open_of('r1')).start_day::text,
  'moved true ' || (pg_temp.today() + 6)::text, 'move: the moved one is locked on its new day');
-- r3 was made today: within the withdrawal period.
insert into public.plan_assignment (org_id, service_request_id, parcel_id, robot_id, start_day, status)
values ('b0000000-0000-4000-8000-000000000001', pg_temp.id('r3'), pg_temp.id('p3'),
  '92000000-0000-4000-8000-000000000001', pg_temp.today() + 20, 'proposed');
select is(pg_temp.error_of(format('select public.ops_move_plan_assignment(%L, %L)', (pg_temp.open_of('r3')).id,
  pg_temp.today() + 2)), 'P0001 withdrawal_period / '
  || to_char(pg_temp.today() + 15, 'YYYY-MM-DD'), 'move: not inside the withdrawal period');

-- ---------------------------------------------------------------------------
-- 6. Triggers
-- ---------------------------------------------------------------------------

-- A day ops gave by hand is a lock on that day (the robot comes from a run).
select public.ops_schedule_service_request(pg_temp.id('r2'), pg_temp.today() + 5, 70000, null);
select is((pg_temp.open_of('r2')).status::text || ' ' || (pg_temp.open_of('r2')).locked::text || ' '
  || coalesce((pg_temp.open_of('r2')).robot_id::text, 'no robot'),
  'committed true no robot', 'ops_scheduled: a committed lock on ops'' day');

-- Ops' own dispatch takes the open assignment along; the robot's refusal fails it.
update public.service_request set scheduled_date = pg_temp.today() where id = pg_temp.id('r2');
select ok(public.ops_dispatch_robot_mission(pg_temp.id('r2'), '92000000-0000-4000-8000-000000000001') is not null,
  'manual_dispatch: ops still sends a robot by hand');
select is((pg_temp.open_of('r2')).status::text, 'dispatched', 'manual_dispatch: the assignment is dispatched');
insert into ids select 'a3', (pg_temp.open_of('r2')).id;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
select public.robot_ack_order(pg_temp.msg(jsonb_build_object('order_id',
  (select id from public.robot_mission where service_request_id = pg_temp.id('r2')), 'accepted', false,
  'reason', 'charging')));
select is((select status::text || ' ' || end_reason from public.plan_assignment where id = pg_temp.id('a3')),
  'failed mission_rejected:charging', 'refusal: the assignment fails with the robot''s reason');

-- ---------------------------------------------------------------------------
-- 7. The request form names no robot model with the planner on
-- ---------------------------------------------------------------------------

select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
insert into ids select 'r4', public.customer_request_service(pg_temp.id('p4'), '91500000-0000-4000-8000-000000000001',
  'asap', null, coalesce((private.legal_text_current('service_terms')).version, 'test'), false, null);
select is((select robot_model_id from public.service_request where id = pg_temp.id('r4')), null,
  'form: the planner picks the robot');
select is(pg_temp.error_of(format('select public.customer_request_service(%L, %L, %L, null, %L, false, %L)',
  pg_temp.id('p1'), '91500000-0000-4000-8000-000000000001', 'asap',
  coalesce((private.legal_text_current('service_terms')).version, 'test'), '91600000-0000-4000-8000-000000000001')),
  '22023 invalid_input / robot_model', 'form: no model choice with the planner on');

select * from finish();
rollback;
