-- Multi-service fleet, spraying records (docs/veri-modeli.md "Çok hizmetli
-- filo"; 20261209100200_spraying.sql): the private document bucket, the
-- owner's prescription and its review, products at a station, the tank plan,
-- the day's preparation list and records, disposals, the application record.
-- Seed: org b0..01, parcel c0..01 (owner a0..01, viewer a0..02), field_staff
-- a0..03, ops a0..05, robot 92..01 (MARABA-I).
begin;
create extension if not exists pgtap with schema extensions;
select plan(47);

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
grant select, insert on ids to authenticated;
create function pg_temp.id(p_k text) returns uuid language sql stable as $$ select v from ids where k = p_k $$;
create temporary table d on commit drop as select private.istanbul_today() as today;
grant select on d to authenticated;
create function pg_temp.today() returns date language sql stable as $$ select today from d $$;
grant execute on all functions in schema pg_temp to authenticated;

-- Fixture (postgres): a spraying service, a sprayer of 60 L on the seed
-- robot, a station with storage and one without, a request of 3000 m².
insert into ids values
  ('svc', '98500000-0000-4000-8000-000000000001'), ('sprayer', '98a00000-0000-4000-8000-000000000001'),
  ('st', '98b00000-0000-4000-8000-000000000001'), ('st0', '98c00000-0000-4000-8000-000000000002'),
  ('req', '98c00000-0000-4000-8000-000000000001'), ('mow', '98c00000-0000-4000-8000-000000000002');
insert into public.service_type (id, org_id, code, name, operation_kind, work_mode, notice_name,
  season_start_month, season_start_day, season_end_month, season_end_day)
values (pg_temp.id('svc'), 'b0000000-0000-4000-8000-000000000001', 'spraying', 'İlaçlama', 'spraying',
  'area_coverage', 'ilaçlama', 1, 1, 12, 31);
insert into public.attachment_model (id, code, name, kind, short_description, tank_l)
values (pg_temp.id('sprayer'), 'test_sprayer_98', 'Tank 60', 'sprayer', 'Test', 60);
insert into public.station (id, org_id, name, location, charge_slots, chemical_storage) values
  (pg_temp.id('st'), 'b0000000-0000-4000-8000-000000000001', 'Depolu',
   extensions.st_setsrid(extensions.st_makepoint(37.38, 37.06), 4326), 2, true),
  (pg_temp.id('st0'), 'b0000000-0000-4000-8000-000000000001', 'Deposuz',
   extensions.st_setsrid(extensions.st_makepoint(37.39, 37.06), 4326), 2, false);
update public.robot set home_station_id = pg_temp.id('st') where id = '92000000-0000-4000-8000-000000000001';
insert into public.robot_attachment (org_id, robot_id, attachment_model_id)
values ('b0000000-0000-4000-8000-000000000001', '92000000-0000-4000-8000-000000000001', pg_temp.id('sprayer'));
insert into public.service_request (id, org_id, parcel_id, service_type_id, number, status, season_year,
  preferred_window, terms_version, area_m2, area_source, quote_total_kurus)
values
  (pg_temp.id('req'), 'b0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001',
   pg_temp.id('svc'), 'H-2026-980001', 'requested', 2026, 'asap', 'test', 3000, 'boundary', 100000),
  (pg_temp.id('mow'), 'b0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001',
   '91500000-0000-4000-8000-000000000001', 'H-2026-980002', 'requested', 2026, 'asap', 'test', 3000, 'boundary',
   100000);
-- Uploaded objects (the browser does this through the bucket's policies).
insert into storage.objects (bucket_id, name) values
  ('service-documents', 'b0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-000000000001/'
    || repeat('a', 64) || '.pdf'),
  ('service-documents', 'b0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-000000000001/'
    || repeat('b', 64) || '.jpg');
create temporary table doc on commit drop as select
  'b0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-000000000001/' || repeat('a', 64) || '.pdf' as rx,
  'b0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-000000000001/' || repeat('b', 64) || '.jpg' as label;
grant select on doc to authenticated;
create function pg_temp.rx() returns text language sql stable as $$ select rx from doc $$;
create function pg_temp.label() returns text language sql stable as $$ select label from doc $$;
create function pg_temp.fields(p_over jsonb default '{}') returns jsonb language sql stable
as $$ select jsonb_build_object('product_name', 'Örnek EC', 'registration_no', 'RX-1234', 'dose_per_donum', 100,
  'dose_unit', 'ml', 'water_l_per_donum', 50, 'target_pest', 'Fıstık psillidi', 'phi_days', 14, 'rei_hours', 24,
  'prescribed_on', pg_temp.today() - 2, 'valid_days', 30) || p_over $$;
grant execute on all functions in schema pg_temp to authenticated;

-- ---------------------------------------------------------------------------
-- 1. Tables, bucket
-- ---------------------------------------------------------------------------

select ok((select bool_and(c.relrowsecurity) from pg_class c
  where c.oid in ('public.prescription'::regclass, 'public.chemical_stock'::regclass,
    'public.chemical_stock_movement'::regclass, 'public.spray_preparation'::regclass,
    'public.spray_application'::regclass)), 'tables: row level security on');
select is((select count(*)::int from pg_trigger t where t.tgname = 'zz_demo_read_only'
  and t.tgrelid in ('public.prescription'::regclass, 'public.chemical_stock'::regclass,
    'public.chemical_stock_movement'::regclass, 'public.spray_preparation'::regclass,
    'public.spray_application'::regclass)), 5, 'tables: demo guards');
select is((select public from storage.buckets where id = 'service-documents'), false, 'bucket: private');

select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
set local role authenticated;
select is((select count(*)::int from storage.objects where bucket_id = 'service-documents'), 2,
  'bucket: the parcel''s owner reads its documents');
reset role;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000002');
set local role authenticated;
select is((select count(*)::int from storage.objects where bucket_id = 'service-documents'), 0,
  'bucket: a viewer of the parcel does not');
reset role;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000003');
set local role authenticated;
select is((select count(*)::int from storage.objects where bucket_id = 'service-documents'), 2,
  'bucket: the org''s field staff do (station work)');
reset role;
select pg_temp.as_demo('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
select is((select count(*)::int from storage.objects where bucket_id = 'service-documents'), 0,
  'bucket: never a demo visitor');
reset role;

-- ---------------------------------------------------------------------------
-- 2. Prescription
-- ---------------------------------------------------------------------------

select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
set local role authenticated;
select is(pg_temp.error_of($$select public.customer_submit_prescription(pg_temp.id('mow'), pg_temp.rx(),
  pg_temp.fields())$$), '22023 invalid_input / service_type', 'prescription: only for spraying');
select is(pg_temp.error_of($$select public.customer_submit_prescription(pg_temp.id('req'),
  'b0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-000000000001/' || repeat('c', 64) || '.pdf',
  pg_temp.fields())$$), '22023 invalid_input / document', 'prescription: the document must be uploaded');
select is(pg_temp.error_of($$select public.customer_submit_prescription(pg_temp.id('req'), pg_temp.rx(),
  pg_temp.fields('{"dose_unit": "cup"}'))$$), '22023 invalid_input / dose', 'prescription: dose and its unit');
select is(pg_temp.error_of($$select public.customer_submit_prescription(pg_temp.id('req'), pg_temp.rx(),
  pg_temp.fields('{"phi_days": 1.5}'))$$), '22023 invalid_input / phi_days', 'prescription: whole days');
select is(pg_temp.error_of($$select public.customer_submit_prescription(pg_temp.id('req'), pg_temp.rx(),
  pg_temp.fields(jsonb_build_object('prescribed_on', pg_temp.today() + 1)))$$),
  '22023 invalid_input / prescribed_on', 'prescription: not dated in the future');
insert into ids select 'rx0', public.customer_submit_prescription(pg_temp.id('req'), pg_temp.rx(),
  pg_temp.fields('{"registration_no": "RX-0000"}'));
insert into ids select 'rx', public.customer_submit_prescription(pg_temp.id('req'), pg_temp.rx(), pg_temp.fields());
select is((select row(status, registration_no, dose_per_donum, phi_days)::text from public.prescription
  where id = pg_temp.id('rx')), '(pending,RX-1234,100.00,14)', 'prescription: pending review');
select is((select prescription_id from public.service_request where id = pg_temp.id('req')), pg_temp.id('rx'),
  'prescription: the last one is the request''s current one');
select is((select count(*)::int from public.prescription where service_request_id = pg_temp.id('req')), 2,
  'prescription: the owner reads them; the earlier one stays');
reset role;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000002');
set local role authenticated;
select is((select count(*)::int from public.prescription), 0, 'prescription: a viewer reads none');
select is(pg_temp.error_of($$select public.customer_submit_prescription(pg_temp.id('req'), pg_temp.rx(),
  pg_temp.fields())$$), 'P0002 not_found', 'prescription: a viewer cannot submit');
reset role;

select pg_temp.as_user('a0000000-0000-4000-8000-000000000003');
set local role authenticated;
select is(pg_temp.error_of($$select public.ops_review_prescription(pg_temp.id('rx'), true)$$), 'P0002 not_found',
  'review: ops only');
reset role;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
select is(pg_temp.error_of($$select public.ops_review_prescription(pg_temp.id('rx0'), false, ' ')$$),
  '22023 invalid_input / reason', 'review: a rejection needs a reason');
select public.ops_review_prescription(pg_temp.id('rx0'), false, 'Ruhsat numarası belgeyle uyuşmuyor');
select public.ops_review_prescription(pg_temp.id('rx'), true);
select is((select array_agg(status order by submitted_at, id) from public.prescription
  where service_request_id = pg_temp.id('req')) @> array['approved', 'rejected'], true, 'review: approved, rejected');
select is(pg_temp.error_of($$select public.ops_review_prescription(pg_temp.id('rx'), false, 'x')$$),
  'P0001 invalid_status', 'review: final');
reset role;
select is(pg_temp.error_of($$update public.prescription set dose_per_donum = 200 where id = pg_temp.id('rx')$$),
  '22023 invalid_input / immutable', 'prescription: a reviewed one never changes');

-- ---------------------------------------------------------------------------
-- 3. Products at the station
-- ---------------------------------------------------------------------------

select pg_temp.as_user('a0000000-0000-4000-8000-000000000003');
set local role authenticated;
select is(pg_temp.error_of($$select public.ops_receive_chemical(pg_temp.id('req'), pg_temp.id('st0'), 'RX-1234',
  1000, 'ml', pg_temp.label())$$), '22023 invalid_input / no_storage', 'receive: only where chemicals are stored');
select is(pg_temp.error_of($$select public.ops_receive_chemical(pg_temp.id('req'), pg_temp.id('st'), 'RX-9999',
  1000, 'ml', pg_temp.label())$$), '22023 invalid_input / registration_mismatch',
  'receive: the registration number matches the prescription');
select is(pg_temp.error_of($$select public.ops_receive_chemical(pg_temp.id('req'), pg_temp.id('st'), 'RX-1234',
  1, 'kg', pg_temp.label())$$), '22023 invalid_input / unit', 'receive: in the dose''s unit');
select is(pg_temp.error_of($$select public.ops_receive_chemical(pg_temp.id('req'), pg_temp.id('st'), 'RX-1234',
  1000, 'ml', 'x/y.jpg')$$), '22023 invalid_input / label', 'receive: the label photo is uploaded');
insert into ids select 'stock', public.ops_receive_chemical(pg_temp.id('req'), pg_temp.id('st'), ' rx-1234 ', 1000, 'ml',
  pg_temp.label());
reset role;
select is(private.chemical_balance(pg_temp.id('stock')), 1000.00::numeric, 'receive: the stock');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
set local role authenticated;
select is((select count(*)::int from public.chemical_stock), 1, 'receive: the owner sees their product');
reset role;

-- ---------------------------------------------------------------------------
-- 4. Tanks
-- ---------------------------------------------------------------------------

select is((select array_agg(row(tank_no, tanks, product_qty, water_l)::text order by tank_no)
  from private.spray_tanks(3000, 100, 50, 60)),
  array['(1,3,120.00,60.0)', '(2,3,120.00,60.0)', '(3,3,60.00,30.0)'],
  'tanks: full tanks and the rest, product in proportion (nothing left in the tank)');
select is((select count(*)::int from private.spray_tanks(3000, 100, 50, null)), 0, 'tanks: none without a sprayer');

-- Today's committed job of the request on the robot.
insert into public.plan_assignment (org_id, service_request_id, parcel_id, robot_id, start_day, status, slots, seq,
  committed_at)
values ('b0000000-0000-4000-8000-000000000001', pg_temp.id('req'), 'c0000000-0000-4000-8000-000000000001',
  '92000000-0000-4000-8000-000000000001', pg_temp.today(), 'committed',
  jsonb_build_array(jsonb_build_object('day', pg_temp.today(), 'start', pg_temp.today()::text || 'T05:00:00Z',
    'end', pg_temp.today()::text || 'T08:00:00Z')), 1, now());

select pg_temp.as_user('a0000000-0000-4000-8000-000000000003');
set local role authenticated;
select is((select array_agg(row(tank_no, product_qty, water_l, preparation_id is null)::text order by tank_no)
  from public.ops_spray_prep_list('b0000000-0000-4000-8000-000000000001', pg_temp.today())),
  array['(1,120.00,60.0,t)', '(2,120.00,60.0,t)', '(3,60.00,30.0,t)'], 'prep list: the day''s tanks');
select is(pg_temp.error_of($$select public.ops_record_spray_preparation(pg_temp.id('req'), 4, 10, 10)$$),
  '22023 invalid_input / tank', 'prep: only the plan''s tanks');
select is(pg_temp.error_of($$select public.ops_record_spray_preparation(pg_temp.id('req'), 1, 2000, 60)$$),
  '22023 invalid_input / insufficient_stock', 'prep: not more than the stock');
insert into ids select 'prep1', public.ops_record_spray_preparation(pg_temp.id('req'), 1, 121, 60);
select is(pg_temp.error_of($$select public.ops_record_spray_preparation(pg_temp.id('req'), 1, 120, 60)$$),
  'P0001 invalid_status / tank_prepared', 'prep: one record per tank');
insert into ids select 'prep2', public.ops_record_spray_preparation(pg_temp.id('req'), 2, 120, 60);
select is((select array_agg(row(tank_no, prepared_product_qty)::text order by tank_no)
  from public.ops_spray_prep_list('b0000000-0000-4000-8000-000000000001', pg_temp.today())),
  array['(1,121.00)', '(2,120.00)', '(3,)'], 'prep list: what was actually put in');
reset role;
select is(private.chemical_balance(pg_temp.id('stock')), 759.00::numeric, 'prep: taken from the stock');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
set local role authenticated;
select is(pg_temp.error_of($$select public.ops_record_spray_preparation(pg_temp.id('req'), 3, 60, 30)$$),
  'P0002 not_found', 'prep: station staff only (not the owner)');
reset role;

-- ---------------------------------------------------------------------------
-- 5. Disposal and return
-- ---------------------------------------------------------------------------

select is(private.spray_dispose_mixes(pg_temp.id('req'), 'robot_failed', true), 2, 'dispose: the prepared tanks');
select is((select array_agg(distinct status) from public.spray_preparation where service_request_id = pg_temp.id('req')),
  array['disposed'], 'dispose: never overnight in a tank');
select is((select row(count(*), sum(quantity), bool_and(at_our_cost))::text from public.chemical_stock_movement
  where stock_id = pg_temp.id('stock') and kind = 'mix_disposed'), '(2,241.00,t)',
  'dispose: the product in the mix, at our cost');
select is(private.chemical_balance(pg_temp.id('stock')), 759.00::numeric, 'dispose: the stock does not change');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000003');
set local role authenticated;
select is(pg_temp.error_of($$select public.ops_return_chemical(pg_temp.id('stock'), 800)$$),
  '22023 invalid_input / insufficient_stock', 'return: not more than is there');
select public.ops_return_chemical(pg_temp.id('stock'), 700, 'Sahibe teslim edildi');
select is(pg_temp.error_of($$select public.ops_dispose_chemical(pg_temp.id('stock'), 10, null, false)$$),
  '22023 invalid_input / reason', 'dispose unopened: needs a reason');
select public.ops_dispose_chemical(pg_temp.id('stock'), 59, 'Kap hasarlı', false);
reset role;
select is(private.chemical_balance(pg_temp.id('stock')), 0.00::numeric, 'stock: returned and disposed');
select is(pg_temp.error_of($$update public.chemical_stock_movement set quantity = 1
  where stock_id = pg_temp.id('stock')$$), 'P0001 UPDATE on public.chemical_stock_movement is not allowed: table is insert-only',
  'movements: append-only');

-- ---------------------------------------------------------------------------
-- 6. Application record
-- ---------------------------------------------------------------------------

select is(pg_temp.error_of($$insert into public.spray_application (org_id, parcel_id, service_request_id,
  prescription_id, mission_id, robot_id, product_name, registration_no, product_qty, product_unit, mix_l, area_m2,
  started_at, finished_at, phi_days, rei_hours) values ('b0000000-0000-4000-8000-000000000001',
  'c0000000-0000-4000-8000-000000000001', pg_temp.id('req'), pg_temp.id('rx'), gen_random_uuid(),
  '92000000-0000-4000-8000-000000000001', 'x', 'x', 1, 'ml', 1, 1, now(), now(), 1, 1)$$) like '23503 %', true,
  'application: belongs to a mission');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
select is(pg_temp.error_of($$insert into public.spray_application (org_id, parcel_id, service_request_id,
  prescription_id, mission_id, robot_id, product_name, registration_no, product_qty, product_unit, mix_l, area_m2,
  started_at, finished_at, phi_days, rei_hours) values ('b0000000-0000-4000-8000-000000000001',
  'c0000000-0000-4000-8000-000000000001', pg_temp.id('req'), pg_temp.id('rx'), gen_random_uuid(),
  '92000000-0000-4000-8000-000000000001', 'x', 'x', 1, 'ml', 1, 1, now(), now(), 1, 1)$$),
  '42501 permission denied for table spray_application', 'application: no direct writes');
reset role;

select * from finish();
rollback;
