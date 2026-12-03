-- Multi-service fleet, dispatch, results and the planner (docs/veri-modeli.md
-- "Çok hizmetli filo"; 20261209100300_multi_service_planner.sql): missions by
-- work mode (per_tree, rental, spraying with its prerequisites), the robots'
-- results and the records shown to the owner, the planner's input (claim) and
-- its new duties in apply (overnight mixes, "robot sağlanamadı"), a rental's
-- fixed day, a cancelled spraying's mix.
-- Fixture: testing.seed_robot_sim() (parcel c0..f1 with six placed trees in
-- two rows, an entry point; owner a0..01) and the seed robot 92..01 (robot
-- user a0..07); field_staff a0..03, ops a0..05.
begin;
create extension if not exists pgtap with schema extensions;
select plan(38);

select testing.reset_to_seed();
select testing.seed_robot_sim();

create function pg_temp.as_user(p_id uuid) returns void language sql
as $$ select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true) $$;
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
grant select, insert on ids to authenticated;
create function pg_temp.id(p_k text) returns uuid language sql stable as $$ select v from ids where k = p_k $$;
create temporary table d on commit drop as select private.istanbul_today() as today;
grant select on d to authenticated;
create function pg_temp.today() returns date language sql stable as $$ select today from d $$;
create function pg_temp.msg(p_body jsonb) returns jsonb language sql stable
as $$ select jsonb_build_object('schema', 'orchados.robot/1', 'robot_id', '92000000-0000-4000-8000-000000000001',
  'ts', '2026-12-03T08:00:00Z') || p_body $$;
-- The seed robot's open mission.
create function pg_temp.mission() returns public.robot_mission language sql stable
as $$ select * from public.robot_mission where robot_id = '92000000-0000-4000-8000-000000000001'
  and status in ('dispatched', 'accepted', 'running', 'paused') $$;
-- Mounts an attachment on the seed robot (postgres).
create function pg_temp.mount(p_k text) returns void language sql
as $$
  update public.robot_attachment set removed_at = now() where robot_id = '92000000-0000-4000-8000-000000000001'
    and removed_at is null;
  insert into public.robot_attachment (org_id, robot_id, attachment_model_id)
  select 'b0000000-0000-4000-8000-000000000001', '92000000-0000-4000-8000-000000000001', pg_temp.id(p_k)
  where p_k is not null;
$$;
grant execute on all functions in schema pg_temp to authenticated;

-- ---------------------------------------------------------------------------
-- Fixture (postgres): three robot services, their attachments and requests
-- on the sim parcel; a station with storage for the seed robot.
-- ---------------------------------------------------------------------------

insert into ids values
  ('tiller', '99a00000-0000-4000-8000-000000000001'), ('carrier', '99a00000-0000-4000-8000-000000000002'),
  ('sprayer', '99a00000-0000-4000-8000-000000000003'),
  ('svc_till', '99500000-0000-4000-8000-000000000001'), ('svc_rent', '99500000-0000-4000-8000-000000000002'),
  ('svc_spray', '99500000-0000-4000-8000-000000000003'),
  ('till', '99c00000-0000-4000-8000-000000000001'), ('rent', '99c00000-0000-4000-8000-000000000002'),
  ('spray', '99c00000-0000-4000-8000-000000000003'), ('st', '99b00000-0000-4000-8000-000000000001'),
  ('parcel', 'c0000000-0000-4000-8000-0000000000f1');
insert into public.attachment_model (id, code, name, kind, short_description, tank_l, defaults) values
  (pg_temp.id('tiller'), 'sim_tiller_99', 'Freze', 'tiller', 'Test', null, '{"radius_m": 0.8, "depth_cm": 12}'),
  (pg_temp.id('carrier'), 'sim_carrier_99', 'Sepet', 'carrier', 'Test', null, '{}'),
  (pg_temp.id('sprayer'), 'sim_sprayer_99', 'Tank', 'sprayer', 'Test', 100, '{}');
insert into public.service_type (id, org_id, code, name, operation_kind, work_mode, param_schema, notice_name,
  season_start_month, season_start_day, season_end_month, season_end_day, rental_min_minutes, rental_step_minutes)
values
  (pg_temp.id('svc_till'), 'b0000000-0000-4000-8000-000000000001', 'tree_tillage', 'Ağaç dibi', 'tillage', 'per_tree',
   '{"schema": "orchados.params/1", "version": 1, "fields": [
     {"key": "radius_m", "type": "number", "label": "Yarıçap", "optional": true, "min": 0.3, "max": 1.5, "step": 0.1},
     {"key": "excluded_rows", "type": "row_list", "label": "Sıralar", "optional": true}]}',
   'ağaç dibi toprak işleme', 1, 1, 12, 31, null, null),
  (pg_temp.id('svc_rent'), 'b0000000-0000-4000-8000-000000000001', 'harvest_helper', 'Hasat yardımcısı', 'harvest',
   'hourly_rental', '{"schema": "orchados.params/1", "version": 1, "fields": [
     {"key": "date", "type": "date", "label": "Tarih"}, {"key": "start", "type": "time", "label": "Başlangıç"},
     {"key": "end", "type": "time", "label": "Bitiş"}]}', 'hasat yardımcısı', 1, 1, 12, 31, 120, 30),
  (pg_temp.id('svc_spray'), 'b0000000-0000-4000-8000-000000000001', 'spraying', 'İlaçlama', 'spraying',
   'area_coverage', '{"schema": "orchados.params/1", "version": 1, "fields": []}', 'ilaçlama', 1, 1, 12, 31, null, null);
insert into public.service_type_robot_model (org_id, service_type_id, robot_model_id, area_rate_m2_h, tree_rate_per_h,
  attachment_model_id)
values
  ('b0000000-0000-4000-8000-000000000001', pg_temp.id('svc_till'), '91600000-0000-4000-8000-000000000001', null, 30,
   pg_temp.id('tiller')),
  ('b0000000-0000-4000-8000-000000000001', pg_temp.id('svc_rent'), '91600000-0000-4000-8000-000000000001', null, null,
   pg_temp.id('carrier')),
  ('b0000000-0000-4000-8000-000000000001', pg_temp.id('svc_spray'), '91600000-0000-4000-8000-000000000001', 1200, null,
   pg_temp.id('sprayer'));
insert into public.station (id, org_id, name, location, charge_slots, chemical_storage)
values (pg_temp.id('st'), 'b0000000-0000-4000-8000-000000000001', 'Sim', testing._robot_sim_point(-50, -50), 2, true);
update public.robot set home_station_id = pg_temp.id('st') where id = '92000000-0000-4000-8000-000000000001';

-- Scheduled requests (each with its job session), rental tomorrow 10-13.
insert into public.session (id, org_id, parcel_id, kind, performer, status, planned_date)
select gen_random_uuid(), 'b0000000-0000-4000-8000-000000000001', pg_temp.id('parcel'), k::public.session_kind,
  'robot', 'planned', pg_temp.today()
from unnest(array['tillage', 'manual_entry', 'spraying']) k;
insert into public.service_request (id, org_id, parcel_id, service_type_id, number, status, season_year,
  terms_version, area_m2, area_source, scheduled_date, quote_total_kurus, session_id, params, rental_start,
  rental_end, price_unit)
select pg_temp.id(x.k), 'b0000000-0000-4000-8000-000000000001', pg_temp.id('parcel'), pg_temp.id(x.svc), x.num,
  'scheduled', 2026, 'test', 300, 'boundary', pg_temp.today() + x.dd, 100000,
  (select s.id from public.session s where s.parcel_id = pg_temp.id('parcel') and s.kind::text = x.kind),
  x.params::jsonb,
  case when x.k = 'rent' then ((pg_temp.today() + 1) + time '10:00') at time zone 'Europe/Istanbul' end,
  case when x.k = 'rent' then ((pg_temp.today() + 1) + time '13:00') at time zone 'Europe/Istanbul' end,
  case when x.k = 'rent' then 'hour' else 'donum' end
from (values ('till', 'svc_till', 'H-2026-990001', 'tillage', 0, '{"excluded_rows": [2]}'),
             ('rent', 'svc_rent', 'H-2026-990002', 'manual_entry', 1, '{}'),
             ('spray', 'svc_spray', 'H-2026-990003', 'spraying', 0, '{}')) x (k, svc, num, kind, dd, params);

-- ---------------------------------------------------------------------------
-- 1. Trees and per_tree missions
-- ---------------------------------------------------------------------------

select is((select array_agg(t ->> 'name') from jsonb_array_elements(
    private.service_trees(pg_temp.id('parcel'), '{}')) t), array['S1-1', 'S1-2', 'S1-3', 'S2-3', 'S2-2', 'S2-1'],
  'trees: row by row, every other row backwards');
select is(private.service_tree_count(pg_temp.id('parcel'), '{"excluded_rows": [2]}'), 3, 'trees: excluded rows');

select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
select is(pg_temp.error_of(format('select public.ops_dispatch_robot_mission(%L, %L)', pg_temp.id('till'),
  '92000000-0000-4000-8000-000000000001')), '22023 invalid_input / robot',
  'dispatch: not without the service''s attachment');
reset role;
select pg_temp.mount('tiller');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
select lives_ok(format('select public.ops_dispatch_robot_mission(%L, %L)', pg_temp.id('till'),
  '92000000-0000-4000-8000-000000000001'), 'dispatch: with the tiller mounted');
reset role;
select is((select row(mission ->> 'type', jsonb_array_length(mission -> 'trees'), mission -> 'params')::text
  from pg_temp.mission()), '(per_tree,3,"{""depth_cm"": 12, ""radius_m"": 0.8}")',
  'per_tree: the trees and the attachment''s defaults');

insert into ids select 'm_till', (pg_temp.mission()).id;
create temporary table res on commit drop as
select jsonb_build_object('trees', jsonb_agg(jsonb_build_object('id', t ->> 'id', 'done', t ->> 'name' <> 'S1-2')
  || case when t ->> 'name' = 'S1-2' then jsonb_build_object('reason', 'obstacle') else '{}' end)) as v
from jsonb_array_elements((pg_temp.mission()).mission -> 'trees') t;
grant select on res to authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
set local role authenticated;
select is(pg_temp.error_of(format($$select public.robot_finish_order(pg_temp.msg(jsonb_build_object('order_id', %L,
  'outcome', 'done', 'last_chunk_seq', -1, 'message', '')))$$, pg_temp.id('m_till'))),
  '22023 invalid_input / result', 'result: a done per_tree job reports its trees');
select is(pg_temp.error_of(format($$select public.robot_finish_order(pg_temp.msg(jsonb_build_object('order_id', %L,
  'outcome', 'done', 'last_chunk_seq', -1, 'message', '', 'result', jsonb_build_object('trees',
  jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'done', true))))))$$, pg_temp.id('m_till'))),
  '22023 invalid_input / result', 'result: only the mission''s trees');
select lives_ok(format($$select public.robot_finish_order(pg_temp.msg(jsonb_build_object('order_id', %L,
  'outcome', 'done', 'last_chunk_seq', -1, 'message', '', 'result', %L::jsonb)))$$,
  pg_temp.id('m_till'), (select v from res)), 'result: done and skipped trees');
reset role;
select is((select count(*)::int from public.robot_mission_coverage where mission_id = pg_temp.id('m_till')), 0,
  'result: no coverage for a per_tree mission');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
set local role authenticated;
select is(public.service_job_record(pg_temp.id('till')) -> 'trees',
  '{"done": 2, "total": 3, "skipped": [{"name": "S1-2", "reason": "obstacle"}]}',
  'record: the owner sees the trees done and skipped');
reset role;

-- ---------------------------------------------------------------------------
-- 2. Rental missions
-- ---------------------------------------------------------------------------

select pg_temp.mount('carrier');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
select lives_ok(format('select public.ops_dispatch_robot_mission(%L, %L)', pg_temp.id('rent'),
  '92000000-0000-4000-8000-000000000001'), 'dispatch: a rental with the carrier');
reset role;
select is((select row(mission ->> 'type', mission ->> 'remote_control', mission ->> 'warn_before_end_min',
    (mission ->> 'window_start')::timestamptz = ((pg_temp.today() + 1) + time '10:00') at time zone 'Europe/Istanbul',
    mission -> 'entry' ? 'lat')::text from pg_temp.mission()), '(rental,true,15,t,t)',
  'rental: the entry, the window, the remote, the warning before the end');
insert into ids select 'm_rent', (pg_temp.mission()).id;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
set local role authenticated;
select is(pg_temp.error_of(format($$select public.robot_finish_order(pg_temp.msg(jsonb_build_object('order_id', %L,
  'outcome', 'done', 'last_chunk_seq', -1, 'message', '', 'result', '{"remote_min": -1}'::jsonb)))$$,
  pg_temp.id('m_rent'))), '22023 invalid_input / result', 'result: numbers not below zero');
select lives_ok(format($$select public.robot_finish_order(pg_temp.msg(jsonb_build_object('order_id', %L,
  'outcome', 'done', 'last_chunk_seq', -1, 'message', '',
  'result', '{"remote_min": 150, "distance_m": 2300, "stops": 4}'::jsonb)))$$, pg_temp.id('m_rent')),
  'result: the remote''s use');
reset role;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
set local role authenticated;
select is((public.service_job_record(pg_temp.id('rent')) -> 'rental') - 'window_start' - 'window_end',
  '{"stops": 4, "distance_m": 2300, "remote_min": 150}', 'record: the rental''s use for the owner');
reset role;

-- ---------------------------------------------------------------------------
-- 3. Spraying: never out without the prescription and the tanks
-- ---------------------------------------------------------------------------

select pg_temp.mount('sprayer');
insert into storage.objects (bucket_id, name) values
  ('service-documents', 'b0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-0000000000f1/'
    || repeat('a', 64) || '.pdf');
insert into public.prescription (id, org_id, parcel_id, service_request_id, document_path, product_name,
  registration_no, dose_per_donum, dose_unit, water_l_per_donum, target_pest, phi_days, rei_hours, prescribed_on,
  valid_days)
values ('99d00000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', pg_temp.id('parcel'),
  pg_temp.id('spray'), 'b0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-0000000000f1/'
    || repeat('a', 64) || '.pdf', 'Örnek EC', 'RX-1', 100, 'ml', 400, 'Psillid', 14, 24, pg_temp.today(), 30);
update public.service_request set prescription_id = '99d00000-0000-4000-8000-000000000001'
where id = pg_temp.id('spray');
insert into ids values ('rx', '99d00000-0000-4000-8000-000000000001');

select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
select is(pg_temp.error_of(format('select public.ops_dispatch_robot_mission(%L, %L)', pg_temp.id('spray'),
  '92000000-0000-4000-8000-000000000001')), '22023 invalid_input / prescription',
  'spraying: never out with a pending prescription');
select public.ops_review_prescription(pg_temp.id('rx'), true);
select is(pg_temp.error_of(format('select public.ops_dispatch_robot_mission(%L, %L)', pg_temp.id('spray'),
  '92000000-0000-4000-8000-000000000001')), '22023 invalid_input / preparation',
  'spraying: never out before its tanks are prepared');
reset role;

-- Today's job on the robot; 300 m² × 400 L/da = 120 L: two tanks of 100 L.
insert into public.plan_assignment (org_id, service_request_id, parcel_id, robot_id, start_day, status, slots, seq,
  committed_at)
values ('b0000000-0000-4000-8000-000000000001', pg_temp.id('spray'), pg_temp.id('parcel'),
  '92000000-0000-4000-8000-000000000001', pg_temp.today(), 'committed',
  jsonb_build_array(jsonb_build_object('day', pg_temp.today(), 'start', now(), 'end', now() + interval '1 hour')), 1,
  now());
select pg_temp.as_user('a0000000-0000-4000-8000-000000000003');
set local role authenticated;
insert into ids select 'stock', public.ops_receive_chemical(pg_temp.id('spray'), pg_temp.id('st'), 'RX-1', 100, 'ml',
  'b0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-0000000000f1/' || repeat('a', 64) || '.pdf');
select public.ops_record_spray_preparation(pg_temp.id('spray'), 1, 25, 100);
reset role;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
select is(pg_temp.error_of(format('select public.ops_dispatch_robot_mission(%L, %L)', pg_temp.id('spray'),
  '92000000-0000-4000-8000-000000000001')), '22023 invalid_input / preparation', 'spraying: every tank');
reset role;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000003');
set local role authenticated;
select public.ops_record_spray_preparation(pg_temp.id('spray'), 2, 5, 20);
reset role;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
select lives_ok(format('select public.ops_dispatch_robot_mission(%L, %L)', pg_temp.id('spray'),
  '92000000-0000-4000-8000-000000000001'), 'spraying: out with its prescription and tanks');
reset role;
select is((select row(mission ->> 'type', mission -> 'params' -> 'spray' ->> 'tanks',
    mission -> 'params' -> 'spray' ->> 'registration_no', mission -> 'params' -> 'spray' ? 'refill_at')::text
  from pg_temp.mission()), '(coverage,2,RX-1,t)', 'spraying: a coverage mission with the spray''s parameters');
insert into ids select 'm_spray', (pg_temp.mission()).id;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
set local role authenticated;
select lives_ok(format($$select public.robot_finish_order(pg_temp.msg(jsonb_build_object('order_id', %L,
  'outcome', 'done', 'last_chunk_seq', -1, 'message', '', 'result', '{"applied_mix_l": 118, "refills": 1}'::jsonb)))$$,
  pg_temp.id('m_spray')), 'spraying: done with the mix applied');
reset role;
select is((select row(product_qty, product_unit, mix_l, phi_days, rei_hours, weather ? 'missing' or weather ? 'steps')::text
  from public.spray_application where mission_id = pg_temp.id('m_spray')), '(30.00,ml,118.0,14,24,t)',
  'application: written once, from the tanks and the robot''s mix');
select is((select array_agg(distinct status) from public.spray_preparation where service_request_id = pg_temp.id('spray')),
  array['used'], 'application: the tanks are used');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
set local role authenticated;
select is((public.service_job_record(pg_temp.id('spray')) -> 'application' ->> 'registration_no'), 'RX-1',
  'record: the owner sees the application');
select is(pg_temp.error_of(format('select public.ops_parcel_reentry(%L)', 'b0000000-0000-4000-8000-000000000001')),
  '42501 forbidden', 'reentry: staff only');
reset role;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000002');
set local role authenticated;
select is(pg_temp.error_of(format('select public.service_job_record(%L)', pg_temp.id('spray'))), 'P0002 not_found',
  'record: not for a viewer');
reset role;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
select is((select row(parcel_id, phi_until > now() + interval '13 days')::text
  from public.ops_parcel_reentry('b0000000-0000-4000-8000-000000000001')),
  '(c0000000-0000-4000-8000-0000000000f1,t)', 'reentry: the parcel''s intervals');
reset role;

-- ---------------------------------------------------------------------------
-- 4. The planner
-- ---------------------------------------------------------------------------

-- A new rental and a spraying of another parcel-less kind: the claim's input.
update public.service_request set status = 'cancelled', cancelled_at = now(), cancelled_by_role = 'ops'
where id = pg_temp.id('rent');
insert into ids values ('rent2', '99c00000-0000-4000-8000-000000000004');
insert into public.session (id, org_id, parcel_id, kind, performer, status, planned_date)
values ('99e00000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', pg_temp.id('parcel'),
  'manual_entry', 'robot', 'planned', pg_temp.today() + 1);
insert into public.service_request (id, org_id, parcel_id, service_type_id, number, status, season_year,
  terms_version, area_m2, area_source, scheduled_date, quote_total_kurus, session_id, rental_start, rental_end,
  price_unit, created_at)
values (pg_temp.id('rent2'), 'b0000000-0000-4000-8000-000000000001', pg_temp.id('parcel'), pg_temp.id('svc_rent'),
  'H-2026-990004', 'scheduled', 2026, 'test', 300, 'boundary', pg_temp.today() + 1, 100000,
  '99e00000-0000-4000-8000-000000000001',
  ((pg_temp.today() + 1) + time '10:00') at time zone 'Europe/Istanbul',
  ((pg_temp.today() + 1) + time '13:00') at time zone 'Europe/Istanbul', 'hour', now() - interval '20 days');
insert into public.fleet_planner_org (org_id, fleet_planner_enabled) values ('b0000000-0000-4000-8000-000000000001', true);
insert into public.robot_state (robot_id, org_id, seq, mission_state, state, reported_at)
values ('92000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 1, 'idle', '{}', now())
on conflict (robot_id) do update set reported_at = now();
create temporary table claim on commit drop as
select public.fleet_planner_claim('b0000000-0000-4000-8000-000000000001', 'tick', null) as c;
select is((select (r -> 'rental' ->> 'start')::timestamptz = ((pg_temp.today() + 1) + time '10:00')
    at time zone 'Europe/Istanbul' and r ->> 'workMode' = 'hourly_rental'
    and r -> 'earliest' = r -> 'deadline'
  from claim, jsonb_array_elements(c -> 'input' -> 'requests') r where r ->> 'id' = pg_temp.id('rent2')::text), true,
  'claim: a rental''s window is its only day');
select is((select r -> 'capabilities' -> 0 ->> 'attachmentModelId' from claim,
    jsonb_array_elements(c -> 'input' -> 'requests') r where r ->> 'id' = pg_temp.id('rent2')::text),
  pg_temp.id('carrier')::text, 'claim: capabilities with the attachment');
select is((select (r -> 'capabilities' -> 0 ->> 'areaRateM2H')::numeric from claim,
    jsonb_array_elements(c -> 'input' -> 'requests') r
  where r ->> 'id' = 'c0000000-0000-4000-8000-0000000000f3'), 600::numeric,
  'claim: mowing''s rate from the model when its pair has none (the sim parcel''s request)');
select is((select row(x ->> 'attachmentModelId', (x ->> 'tankL')::numeric = 100)::text from claim,
    jsonb_array_elements(c -> 'input' -> 'robots') x), format('(%s,t)', pg_temp.id('sprayer')),
  'claim: the robot''s attachment and tank');
select is((select (x ->> 'chemicalStorage')::boolean from claim, jsonb_array_elements(c -> 'input' -> 'stations') x
  where x ->> 'id' = pg_temp.id('st')::text), true, 'claim: the station stores chemicals');
select is((select jsonb_array_length(c -> 'input' -> 'sprayWindows' -> pg_temp.id('parcel')::text) from claim), 1,
  'claim: the parcel''s pre-harvest window');

-- Apply: a committed rental without a robot -> "robot sağlanamadı" (once),
-- never "ertelendi"; an old prepared tank is disposed of overnight.
insert into public.plan_assignment (id, org_id, service_request_id, parcel_id, robot_id, start_day, status, slots, seq,
  committed_at, created_at)
values ('99f00000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', pg_temp.id('rent2'),
  pg_temp.id('parcel'), '92000000-0000-4000-8000-000000000001', pg_temp.today() + 1, 'committed', null, 1,
  now() - interval '1 day', now() - interval '1 day');
insert into public.spray_preparation (org_id, parcel_id, service_request_id, prescription_id, stock_id, station_id,
  robot_id, day, tank_no, tanks, product_qty, water_l)
values ('b0000000-0000-4000-8000-000000000001', pg_temp.id('parcel'), pg_temp.id('spray'), pg_temp.id('rx'),
  pg_temp.id('stock'), pg_temp.id('st'), '92000000-0000-4000-8000-000000000001', pg_temp.today() - 1, 3, 3, 1, 1);
select public.fleet_planner_apply((select (c ->> 'run_id')::uuid from claim), jsonb_build_object(
  'methodVersion', 'planner-v2', 'assignments', '[]'::jsonb,
  'consideredRequestIds', jsonb_build_array(pg_temp.id('rent2')),
  'warnings', jsonb_build_array(jsonb_build_object('code', 'phi_conflict', 'requestId', pg_temp.id('rent2'),
    'robotId', null, 'detail', '{}'))));
select is((select array_agg(template::text order by template::text) from public.notification
  where vars ->> 'ref' = 'H-2026-990004'), array['service_unavailable'],
  'apply: a rental without a robot is told "robot sağlanamadı", not postponed');
select is((select vars ->> 'service' from public.notification where vars ->> 'ref' = 'H-2026-990004'),
  'hasat yardımcısı', 'apply: the message names the service');
select is((select row(status, at_our_cost, end_reason)::text from public.spray_preparation
  where service_request_id = pg_temp.id('spray') and day = pg_temp.today() - 1), '(disposed,t,overnight)',
  'apply: a mix never spends the night in a tank');
select is((select code from public.plan_warning where run_id = (select (c ->> 'run_id')::uuid from claim)),
  'phi_conflict', 'apply: the new warning codes');

-- A rental's day is the owner's.
insert into public.plan_assignment (org_id, service_request_id, parcel_id, robot_id, start_day, status, committed_at)
values ('b0000000-0000-4000-8000-000000000001', pg_temp.id('rent2'), pg_temp.id('parcel'),
  '92000000-0000-4000-8000-000000000001', pg_temp.today() + 1, 'committed', now());
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
select is(pg_temp.error_of(format('select public.ops_move_plan_assignment(%L, %L)',
  (select id from public.plan_assignment where service_request_id = pg_temp.id('rent2') and status = 'committed'),
  pg_temp.today() + 2)), '22023 invalid_input / day', 'move: a rental never changes its day');
reset role;

select * from finish();
rollback;
