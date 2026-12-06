-- Multi-service fleet, catalogue (docs/veri-modeli.md "Çok hizmetli filo";
-- 20261209100100_multi_service_catalog.sql): parameter schemas and their
-- check (the shared vectors' cases), work modes and rental rules, the mowing
-- rate moved to its pairs, attachments, chemical storage, prices per hour,
-- the request form with parameters, the cards, the messages' service name.
-- Seed: org b0..01, parcel c0..01 (owner a0..01), field_staff a0..03, ops
-- a0..05, robot 92..01 (MARABA-I), weed_mowing 91500000-..01.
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
  v_hint text;
begin
  execute p_sql;
  return null;
exception when others then
  get stacked diagnostics v_detail = pg_exception_detail, v_hint = pg_exception_hint;
  return sqlstate || ' ' || sqlerrm || coalesce(' / ' || nullif(v_detail, ''), '') || case when v_detail like 'params.%' then coalesce(' : ' || nullif(v_hint, ''), '') else '' end;
end;
$$;
create temporary table ids (k text primary key, v uuid) on commit drop;
create temporary table d on commit drop as select private.istanbul_today() as today;
grant select on d to authenticated;
create function pg_temp.today() returns date language sql stable as $$ select today from d $$;
grant select, insert on ids to authenticated;
create function pg_temp.id(p_k text) returns uuid language sql stable as $$ select v from ids where k = p_k $$;
grant execute on all functions in schema pg_temp to authenticated;

-- Schemas as in supabase/functions/_shared/service-params.vectors.json.
create temporary table s (k text primary key, v jsonb) on commit drop;
insert into s values
  ('tillage', '{"schema": "orchados.params/1", "version": 1, "fields": [
     {"key": "radius_m", "type": "number", "label": "Gövdeden yarıçap", "unit": "m", "optional": true, "min": 0.3, "max": 1.5, "step": 0.1},
     {"key": "depth_cm", "type": "number", "label": "Derinlik", "unit": "cm", "optional": true, "min": 5, "max": 20, "step": 1},
     {"key": "excluded_rows", "type": "row_list", "label": "İşlenmeyecek sıralar", "optional": true}]}'),
  ('rental', '{"schema": "orchados.params/1", "version": 1, "fields": [
     {"key": "date", "type": "date", "label": "Tarih"},
     {"key": "start", "type": "time", "label": "Başlangıç", "step": 30},
     {"key": "end", "type": "time", "label": "Bitiş", "step": 30},
     {"key": "operator_name", "type": "text", "label": "Kumandayı kullanacak kişi", "optional": true, "max_length": 80}]}'),
  ('choice', '{"schema": "orchados.params/1", "version": 2, "fields": [
     {"key": "pattern", "type": "choice", "label": "Desen", "options": [{"value": "lanes", "label": "Şerit"}, {"value": "spiral", "label": "Sarmal"}]}]}');
grant select on s to authenticated;
create function pg_temp.schema(p_k text) returns jsonb language sql stable as $$ select v from s where k = p_k $$;
create function pg_temp.check(p_k text, p_params jsonb) returns text language plpgsql
as $$
begin
  return private.service_params_check(pg_temp.schema(p_k), p_params)::text;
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

-- ---------------------------------------------------------------------------
-- 1. Parameter check (the vectors' answers)
-- ---------------------------------------------------------------------------

select is(pg_temp.check('tillage', '{}'), '{}', 'params: optional fields may be left out');
select is(pg_temp.check('tillage', null), '{}', 'params: null is none');
select is(pg_temp.check('tillage', '{"radius_m": 0.8, "depth_cm": 12, "excluded_rows": [3, 1, 3]}'),
  '{"depth_cm": 12, "radius_m": 0.8, "excluded_rows": [1, 3]}', 'params: normalized (rows sorted, distinct)');
select is(pg_temp.check('tillage', '{"radius_m": 0.7000000000000001}'), '{"radius_m": 0.7}',
  'params: a number is put on its step');
select is(pg_temp.check('tillage', '{"excluded_rows": []}'), '{}', 'params: an empty row list is none');
select is(array[pg_temp.check('tillage', '{"radius_m": 0.2}'), pg_temp.check('tillage', '{"radius_m": 1.6}'),
    pg_temp.check('tillage', '{"radius_m": 0.85}'), pg_temp.check('tillage', '{"radius_m": "0.8"}'),
    pg_temp.check('tillage', '{"excluded_rows": [0]}'), pg_temp.check('tillage', '{"excluded_rows": [1.5]}'),
    pg_temp.check('tillage', '{"speed": 2}'), pg_temp.check('tillage', '[1]')],
  array['params.radius_m:min', 'params.radius_m:max', 'params.radius_m:step', 'params.radius_m:type',
    'params.excluded_rows:type', 'params.excluded_rows:type', 'params.speed:unknown', 'params.params:type'],
  'params: min, max, step, type and unknown keys');
select is(pg_temp.check('rental', '{"date": "2026-12-20", "start": "09:00", "end": "13:30", "operator_name": "  Ali  "}'),
  '{"end": "13:30", "date": "2026-12-20", "start": "09:00", "operator_name": "Ali"}', 'params: text trimmed');
select is(pg_temp.check('rental', '{"date": "2026-12-20", "start": "09:00", "end": "13:30", "operator_name": "   "}'),
  '{"end": "13:30", "date": "2026-12-20", "start": "09:00"}', 'params: blank text is none');
select is(array[pg_temp.check('rental', '{"start": "09:00", "end": "13:30"}'),
    pg_temp.check('rental', '{"date": "2026-02-30", "start": "09:00", "end": "13:30"}'),
    pg_temp.check('rental', '{"date": "2026-12-20", "start": "9:00", "end": "13:30"}'),
    pg_temp.check('rental', '{"date": "2026-12-20", "start": "09:15", "end": "13:30"}'),
    pg_temp.check('rental', format('{"date": "2026-12-20", "start": "09:00", "end": "13:30", "operator_name": "%s"}',
      repeat('x', 81))::jsonb)],
  array['params.date:required', 'params.date:type', 'params.start:type', 'params.start:step',
    'params.operator_name:length'],
  'params: required, dates, times on their step, text length');
select is(array[pg_temp.check('choice', '{"pattern": "spiral"}'), pg_temp.check('choice', '{"pattern": "zigzag"}')],
  array['{"pattern": "spiral"}', 'params.pattern:option'], 'params: choices');

-- ---------------------------------------------------------------------------
-- 2. Catalogue
-- ---------------------------------------------------------------------------

select matches(pg_temp.error_of($$update public.service_type set param_schema = '{"schema": "x"}'
  where id = '91500000-0000-4000-8000-000000000001'$$),
  '^23514 new row for relation "service_type" violates check constraint "service_type_param_schema_check"',
  'catalogue: a malformed schema is refused');
select matches(pg_temp.error_of($$update public.service_type set work_mode = 'hourly_rental'
  where id = '91500000-0000-4000-8000-000000000001'$$),
  '^23514 new row for relation "service_type" violates check constraint "service_type_rental_check"',
  'catalogue: an hourly rental needs its minimum, step and a date, start and end');
select is((select row(work_mode, notice_name, param_schema ->> 'schema')::text from public.service_type
  where id = '91500000-0000-4000-8000-000000000001'), '(area_coverage,"ot biçme",orchados.params/1)',
  'catalogue: mowing is area work without parameters');
select is((select area_rate_m2_h from public.service_type_robot_model
  where service_type_id = '91500000-0000-4000-8000-000000000001'
    and robot_model_id = '91600000-0000-4000-8000-000000000001'), 600.00::numeric(10, 2),
  'rates: the mowing figure moved to the mowing pair');

-- Three services of the seed org; a tiller and a carrier.
insert into public.attachment_model (id, code, name, kind, short_description, tank_l, defaults) values
  ('97a00000-0000-4000-8000-000000000001', 'test_sprayer', 'Test tankı', 'sprayer', 'Test', 200, '{}'),
  ('97a00000-0000-4000-8000-000000000002', 'test_tiller', 'Test frezesi', 'tiller', 'Test', null,
   '{"radius_m": 0.8, "depth_cm": 12}');
insert into public.service_type (id, org_id, code, name, operation_kind, work_mode, param_schema, notice_name,
  season_start_month, season_start_day, season_end_month, season_end_day, rental_min_minutes, rental_step_minutes)
values
  ('97500000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'tree_tillage',
   'Ağaç dibi toprak işleme', 'tillage', 'per_tree', pg_temp.schema('tillage'), 'ağaç dibi toprak işleme',
   1, 1, 12, 31, null, null),
  ('97500000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', 'harvest_helper',
   'Hasat yardımcısı', 'harvest', 'hourly_rental', pg_temp.schema('rental'), 'hasat yardımcısı',
   1, 1, 12, 31, 120, 30);
insert into public.service_type_robot_model (org_id, service_type_id, robot_model_id, tree_rate_per_h,
  attachment_model_id)
values ('b0000000-0000-4000-8000-000000000001', '97500000-0000-4000-8000-000000000001',
  '91600000-0000-4000-8000-000000000001', 40, '97a00000-0000-4000-8000-000000000002');

-- Prices: the rental per hour (the unit follows the service's work mode).
create function pg_temp.publish() returns void language plpgsql
as $$
declare
  v_id uuid;
begin
  perform pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
  set local role authenticated;
  v_id := public.ops_create_price_list_draft('b0000000-0000-4000-8000-000000000001',
    '91200000-0000-4000-8000-000000000101');
  perform public.ops_save_price_list_service_items(v_id, jsonb_build_array(
    jsonb_build_object('service_type_id', '97500000-0000-4000-8000-000000000002',
      'unit_price_kurus', 60000, 'minimum_fee_kurus', 150000),
    jsonb_build_object('service_type_id', '97500000-0000-4000-8000-000000000001',
      'unit_price_kurus', 30000, 'minimum_fee_kurus', 0)));
  reset role;
  update public.price_list set valid_from = pg_temp.today() where id = v_id;
  set local role authenticated;
  perform public.ops_publish_price_list(v_id);
  reset role;
end;
$$;
select pg_temp.publish();
select is((select array_agg(i.unit order by i.unit) from public.price_list_service_item i
  where i.service_type_id in ('97500000-0000-4000-8000-000000000001', '97500000-0000-4000-8000-000000000002')
    and i.price_list_id = (select max(price_list_id::text)::uuid from public.price_list_service_item
                           where service_type_id = '97500000-0000-4000-8000-000000000002')),
  array['donum', 'hour'], 'prices: per dönüm for area and tree work, per hour for a rental');
select is((select row(subtotal_kurus, vat_kurus, total_kurus)::text
  from private.service_quote_hours(150, 60000, 0, 2000)), '(150000,30000,180000)',
  'prices: 2.5 hours at 600 TL, VAT on top');
select is((select row(subtotal_kurus, total_kurus)::text from private.service_quote_hours(60, 60000, 150000, 2000)),
  '(150000,180000)', 'prices: the minimum fee');

-- ---------------------------------------------------------------------------
-- 3. Requests with parameters
-- ---------------------------------------------------------------------------

select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
set local role authenticated;
insert into ids select 'till', public.customer_request_service('c0000000-0000-4000-8000-000000000001',
  '97500000-0000-4000-8000-000000000001', 'flexible', null, 'bakim-v2-taslak', false, null,
  '{"radius_m": 1.0, "excluded_rows": [2]}');
select is((select row(params, param_schema_version, price_unit, rental_start)::text from public.service_request
  where id = pg_temp.id('till')), '("{""radius_m"": 1, ""excluded_rows"": [2]}",1,donum,)',
  'request: parameters stored normalized with the schema version');
select is(pg_temp.error_of($$select public.customer_request_service('c0000000-0000-4000-8000-000000000001',
  '97500000-0000-4000-8000-000000000002', 'flexible', null, 'bakim-v2-taslak', false, null,
  '{"date": "2026-12-20", "start": "09:00"}')$$), '22023 invalid_input / params.end : required',
  'request: the parameters are checked by the server');
select is(pg_temp.error_of(format($$select public.customer_request_service('c0000000-0000-4000-8000-000000000001',
  '97500000-0000-4000-8000-000000000002', 'flexible', null, 'bakim-v2-taslak', false, null,
  '{"date": "%s", "start": "09:00", "end": "13:00"}')$$, pg_temp.today() + 5)),
  format('P0001 withdrawal_period / %s', pg_temp.today() + 15),
  'rental: a day inside the withdrawal period needs early performance (H37)');
select is(pg_temp.error_of(format($$select public.customer_request_service('c0000000-0000-4000-8000-000000000001',
  '97500000-0000-4000-8000-000000000002', 'flexible', null, 'bakim-v2-taslak', true, null,
  '{"date": "%s", "start": "09:00", "end": "08:00"}')$$, pg_temp.today() + 1)),
  '22023 invalid_input / params.end : order', 'rental: the end comes after the start');
select is(pg_temp.error_of(format($$select public.customer_request_service('c0000000-0000-4000-8000-000000000001',
  '97500000-0000-4000-8000-000000000002', 'flexible', null, 'bakim-v2-taslak', true, null,
  '{"date": "%s", "start": "09:00", "end": "10:00"}')$$, pg_temp.today() + 1)),
  '22023 invalid_input / params.end : min_duration', 'rental: at least the catalogue''s minimum');
select is(pg_temp.error_of(format($$select public.customer_request_service('c0000000-0000-4000-8000-000000000001',
  '97500000-0000-4000-8000-000000000002', 'flexible', null, 'bakim-v2-taslak', true, null,
  '{"date": "%s", "start": "06:00", "end": "09:00"}')$$, pg_temp.today() + 1)),
  '22023 invalid_input / params.start : hours', 'rental: within 07:00-24:00');
-- Robot working hours 07:00-24:00 (20261211100300): an evening to midnight.
insert into ids select 'late', public.customer_request_service('c0000000-0000-4000-8000-000000000001',
  '97500000-0000-4000-8000-000000000002', 'flexible', null, 'bakim-v2-taslak', true, null,
  format('{"date": "%s", "start": "20:00", "end": "24:00"}', pg_temp.today() + 1)::jsonb);
select is((select row((rental_start at time zone 'Europe/Istanbul')::time, rental_end at time zone 'Europe/Istanbul',
    estimate_subtotal_kurus)::text from public.service_request where id = pg_temp.id('late')),
  format('(20:00:00,"%s 00:00:00",240000)', pg_temp.today() + 2),
  'rental: an evening window to 24:00 ends at midnight (4 hours)');
select is(pg_temp.error_of(format($$select public.customer_request_service('c0000000-0000-4000-8000-000000000001',
  '97500000-0000-4000-8000-000000000002', 'flexible', null, 'bakim-v2-taslak', true, null,
  '{"date": "%s", "start": "21:00", "end": "24:30"}')$$, pg_temp.today() + 1)),
  '22023 invalid_input / params.end : type', 'rental: nothing past 24:00');
reset role;
update public.service_request set status = 'cancelled', cancelled_at = now(), cancelled_by_role = 'owner'
where id = pg_temp.id('late');
set local role authenticated;
select is(pg_temp.error_of(format($$select public.customer_request_service('c0000000-0000-4000-8000-000000000001',
  '97500000-0000-4000-8000-000000000002', 'flexible', null, 'bakim-v2-taslak', true, null,
  '{"date": "%s", "start": "09:00", "end": "13:00"}')$$, pg_temp.today() + 91)),
  '22023 invalid_input / params.date : too_far', 'rental: at most 90 days ahead');
insert into ids select 'rent', public.customer_request_service('c0000000-0000-4000-8000-000000000001',
  '97500000-0000-4000-8000-000000000002', 'flexible', null, 'bakim-v2-taslak', true, null,
  format('{"date": "%s", "start": "09:00", "end": "12:30", "operator_name": "Ali"}', pg_temp.today() + 1)::jsonb);
select is((select row(status, price_unit, price_per_donum_kurus, estimate_subtotal_kurus, estimate_total_kurus,
    (rental_start at time zone 'Europe/Istanbul')::time, (rental_end at time zone 'Europe/Istanbul')::time,
    (rental_start at time zone 'Europe/Istanbul')::date = pg_temp.today() + 1)::text
  from public.service_request where id = pg_temp.id('rent')),
  '(requested,hour,60000,210000,252000,09:00:00,12:30:00,t)',
  'rental: the window from the day and hours; 3.5 hours at the hourly price');
select is(pg_temp.error_of($$select public.customer_request_service('c0000000-0000-4000-8000-000000000001',
  '91500000-0000-4000-8000-000000000001', 'asap', null, 'bakim-v2-taslak', true, null, '{"x": 1}')$$),
  '22023 invalid_input / params.x : unknown', 'request: mowing takes no parameters');
select is((select row(work_mode, price_unit, rental_min_minutes, estimate_total_kurus is null, notice_name)::text
  from public.service_offers('c0000000-0000-4000-8000-000000000001')
  where service_type_id = '97500000-0000-4000-8000-000000000002'), '(hourly_rental,hour,120,t,"hasat yardımcısı")',
  'cards: work mode, price unit and rental rules; no area estimate per hour');
select is((select param_schema from public.service_offers('c0000000-0000-4000-8000-000000000001')
  where service_type_id = '97500000-0000-4000-8000-000000000001'), pg_temp.schema('tillage'),
  'cards: the schema the form is made from');
reset role;

-- Service notices name the service.
select private.enqueue_service_notification('service_completed', 'b0000000-0000-4000-8000-000000000001',
  'c0000000-0000-4000-8000-000000000001', gen_random_uuid(),
  (select number from public.service_request where id = pg_temp.id('till')), pg_temp.today(), '/portal/hizmetler/x');
select is((select n.vars ->> 'service' from public.notification n
  where n.template = 'service_completed' and n.vars ->> 'ref' = (select number from public.service_request
    where id = pg_temp.id('till'))), 'ağaç dibi toprak işleme', 'messages: the service''s notice name');

-- ---------------------------------------------------------------------------
-- 4. Attachments
-- ---------------------------------------------------------------------------

select ok((select bool_and(c.relrowsecurity) from pg_class c
  where c.oid in ('public.attachment_model'::regclass, 'public.robot_attachment'::regclass)), 'attachments: rls on');
select is((select count(*)::int from pg_trigger t where t.tgname = 'zz_demo_read_only'
  and t.tgrelid in ('public.attachment_model'::regclass, 'public.robot_attachment'::regclass)), 2,
  'attachments: demo guards');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000003');
set local role authenticated;
select is(pg_temp.error_of($$select public.ops_set_robot_attachment('92000000-0000-4000-8000-000000000001',
  '97a00000-0000-4000-8000-000000000002')$$), 'P0002 not_found', 'attachments: field staff do not mount');
select is((select count(*)::int from public.attachment_model where code like 'test_%'), 2,
  'attachments: every signed-in user reads the models');
select is(pg_temp.error_of($$insert into public.robot_attachment (org_id, robot_id, attachment_model_id)
  values ('b0000000-0000-4000-8000-000000000001', '92000000-0000-4000-8000-000000000001',
  '97a00000-0000-4000-8000-000000000002')$$), '42501 permission denied for table robot_attachment',
  'attachments: no direct writes');
reset role;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
select public.ops_set_robot_attachment('92000000-0000-4000-8000-000000000001', '97a00000-0000-4000-8000-000000000001');
select public.ops_set_robot_attachment('92000000-0000-4000-8000-000000000001', '97a00000-0000-4000-8000-000000000002');
select is((select array_agg(attachment_model_id::text || ':' || (removed_at is null)::text order by removed_at is null, attachment_model_id)
  from public.robot_attachment where robot_id = '92000000-0000-4000-8000-000000000001'),
  array['97a00000-0000-4000-8000-000000000001:false', '97a00000-0000-4000-8000-000000000002:true'],
  'attachments: a new mount removes the old one (history kept)');
reset role;
select is(private.robot_attachment_model('92000000-0000-4000-8000-000000000001'),
  '97a00000-0000-4000-8000-000000000002'::uuid, 'attachments: what is mounted now');
set local role authenticated;
select is(pg_temp.error_of($$select public.ops_set_robot_attachment('92000000-0000-4000-8000-000000000001',
  gen_random_uuid())$$), '22023 invalid_input / attachment', 'attachments: an unknown model is refused');
select public.ops_set_robot_attachment('92000000-0000-4000-8000-000000000001', null);
reset role;
select is(private.robot_attachment_model('92000000-0000-4000-8000-000000000001'), null,
  'attachments: removed');
set local role authenticated;
select is((select count(*)::int from public.audit_event where entity_type = 'robot_attachment'), 3,
  'attachments: every change audited');
reset role;
select pg_temp.as_demo('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
select is(pg_temp.error_of($$select public.ops_set_robot_attachment('92000000-0000-4000-8000-000000000001',
  null)$$), '42501 demo_read_only', 'attachments: a demo visitor changes nothing');
reset role;

-- ---------------------------------------------------------------------------
-- 5. Stations: chemical storage and fill point
-- ---------------------------------------------------------------------------

select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
insert into ids select 'st', public.ops_save_station(null, 'b0000000-0000-4000-8000-000000000001', 'Depolu',
  37.06, 37.38, 2, true, true, 37.0601, 37.3801);
select is((select row(chemical_storage, round(extensions.st_y(fill_point)::numeric, 4))::text
  from public.station where id = pg_temp.id('st')), '(t,37.0601)', 'stations: chemical storage and fill point');
select public.ops_save_station(pg_temp.id('st'), 'b0000000-0000-4000-8000-000000000001', 'Depolu', 37.06, 37.38, 3);
select is((select row(chemical_storage, charge_slots, fill_point is not null)::text from public.station
  where id = pg_temp.id('st')), '(t,3,t)', 'stations: left out, storage and fill point stay');
select is(pg_temp.error_of(format($$select public.ops_save_station(%L, 'b0000000-0000-4000-8000-000000000001', 'D',
  37.06, 37.38, 3, true, null, 37.06, null)$$, pg_temp.id('st'))), '22023 invalid_input / fill_point',
  'stations: a fill point needs both coordinates');
reset role;

-- ---------------------------------------------------------------------------
-- 6. Performer and the old call
-- ---------------------------------------------------------------------------

select is(array[private.service_default_performer('mowing'), private.service_default_performer('spraying'),
    private.service_default_performer('tillage'), private.service_default_performer('harvest'),
    private.service_default_performer('pruning')]::text[],
  array['robot', 'robot', 'robot', 'robot', 'crew'], 'performer: robot services record the robot');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'customer_request_service'), 1,
  'request: one customer_request_service (positional calls of the old form still work)');

select * from finish();
rollback;
