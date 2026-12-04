-- Multi-service fake fleet fixture (docs/superpowers/specs/
-- 2026-12-03-coklu-hizmet-design.md §5.9): an org of its own ("Çok hizmet
-- sim") with the planner on, a station with chemical storage, four robots of
-- the Auth users the caller created (a MARABA-I mower, a sprayer, a tiller
-- and a carrier, each of its own simulated model with its attachment
-- mounted), four services (weed_mowing, spraying, tree_tillage,
-- harvest_helper) with their schemas and rates, and requests:
--   mow       a weed mowing job;
--   spray     a spraying with an approved prescription and its product at the
--             station;
--   spray_norx a spraying without a prescription (never committed);
--   till      a tree-base tillage of 2 rows x 4 trees, row 2 excluded later
--             by nothing (all 8 trees);
--   rent      an hourly rental on p_rental_day 10:00-13:00 (rental parcel);
--   spray_phi a spraying with a 14-day pre-harvest interval on the rental
--             parcel (must not land before the rental).
-- Synthetic forecasts for its cell (37.5, 37.5) are written by the test. No
-- real place, no real product. testing.purge_multi_service_sim() removes it
-- (the simulated models and attachments stay: global lookups, ids fixed).
--
-- Not a migration (supabase/testing/README.md); service_role and postgres.

create or replace function testing.purge_multi_service_sim()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org constant uuid := 'fe100000-0000-4000-8000-000000000001';
  v_missions uuid[];
begin
  set local session_replication_role = replica;
  v_missions := array(select id from public.robot_mission where org_id = v_org);
  delete from public.robot_state where mission_id = any(v_missions) or org_id = v_org;
  delete from public.robot_track_chunk where mission_id = any(v_missions);
  delete from public.robot_mission_coverage where mission_id = any(v_missions);
  delete from public.chemical_stock_movement where org_id = v_org;
  delete from public.robot_attachment where org_id = v_org;
  set local session_replication_role = origin;
  perform testing.purge_org(v_org);
  set local session_replication_role = replica;
  delete from private.weather_forecast where source = 'synthetic' and grid_lat = 37.5 and grid_lon = 37.5;
  delete from private.weather_forecast_fetch where source = 'synthetic' and grid_lat = 37.5 and grid_lon = 37.5;
  set local session_replication_role = origin;
end;
$$;

-- p_robot_users: four Auth users (mower, sprayer, tiller, carrier).
-- p_created_at: when the requests were made (past the withdrawal period).
-- p_rental_day: the rental's day.
create or replace function testing.seed_multi_service_sim(
  p_robot_users uuid[],
  p_created_at timestamptz,
  p_rental_day date
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org constant uuid := 'fe100000-0000-4000-8000-000000000001';
  v_station constant uuid := 'fe100000-0000-4000-8000-000000000201';
  v_owner constant uuid := 'a0000000-0000-4000-8000-000000000001';
  v_maraba constant uuid := '91600000-0000-4000-8000-000000000001';
  -- Simulated models and attachments (fixed ids, test-only).
  v_m_spray constant uuid := 'fe1a0000-0000-4000-8000-000000000001';
  v_m_till constant uuid := 'fe1a0000-0000-4000-8000-000000000002';
  v_m_carry constant uuid := 'fe1a0000-0000-4000-8000-000000000003';
  v_a_spray constant uuid := 'fe1b0000-0000-4000-8000-000000000001';
  v_a_till constant uuid := 'fe1b0000-0000-4000-8000-000000000002';
  v_a_carry constant uuid := 'fe1b0000-0000-4000-8000-000000000003';
  v_s_mow constant uuid := 'fe100000-0000-4000-8000-000000000101';
  v_s_spray constant uuid := 'fe100000-0000-4000-8000-000000000102';
  v_s_till constant uuid := 'fe100000-0000-4000-8000-000000000103';
  v_s_rent constant uuid := 'fe100000-0000-4000-8000-000000000104';
  v_lat constant double precision := 37.52;
  v_lon constant double precision := 37.52;
  v_models uuid[] := array[v_maraba, v_m_spray, v_m_till, v_m_carry];
  v_atts uuid[] := array[null, v_a_spray, v_a_till, v_a_carry];
  v_robots jsonb := '[]';
  v_requests jsonb := '{}';
  v_kinds text[] := array['mow', 'spray', 'spray_norx', 'till', 'rent', 'spray_phi'];
  v_parcel uuid;
  v_request uuid;
  v_robot uuid;
  v_device uuid;
  v_rx uuid;
  v_stock uuid;
  v_doc text;
  v_x double precision;
  v_y double precision;
  i integer;
  j integer;
  v_kind text;
  v_service uuid;
begin
  if coalesce(cardinality(p_robot_users), 0) <> 4 or p_created_at is null or p_rental_day is null then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  perform testing.purge_multi_service_sim();

  insert into public.robot_model (id, code, name, short_description, battery_work_min, charge_min, travel_kmh, range_km,
    sort_order)
  values
    (v_m_spray, 'test_sprayer_bot', 'Sim ilaçlama', 'Test: simüle ilaçlama robotu', 180, 90, 4, 5, 90),
    (v_m_till, 'test_tiller_bot', 'Sim toprak işleme', 'Test: simüle toprak işleme robotu', 180, 90, 4, 5, 91),
    (v_m_carry, 'test_carrier_bot', 'Sim taşıyıcı', 'Test: simüle hasat taşıyıcı', 240, 90, 4, 5, 92)
  on conflict (id) do nothing;
  insert into public.attachment_model (id, code, name, kind, short_description, tank_l, defaults)
  values
    (v_a_spray, 'test_sprayer_200', 'Sim tank 200 L', 'sprayer', 'Test: 200 L tank ve memeler', 200, '{}'),
    (v_a_till, 'test_tiller', 'Sim freze', 'tiller', 'Test: ağaç dibi frezesi', null, '{"radius_m": 0.8, "depth_cm": 12}'),
    (v_a_carry, 'test_carrier', 'Sim sepet', 'carrier', 'Test: taşıma sepeti', null, '{}')
  on conflict (id) do nothing;

  insert into public.org (id, name, kind) values (v_org, 'Çok hizmet sim', 'service_provider');
  insert into public.service_type (id, org_id, code, name, operation_kind, work_mode, param_schema, notice_name,
    season_start_month, season_start_day, season_end_month, season_end_day, rental_min_minutes, rental_step_minutes,
    sort_order)
  values
    (v_s_mow, v_org, 'weed_mowing', 'Yabani ot biçme', 'mowing', 'area_coverage',
     '{"schema": "orchados.params/1", "version": 1, "fields": []}', 'ot biçme', 1, 1, 12, 31, null, null, 10),
    (v_s_spray, v_org, 'spraying', 'İlaçlama', 'spraying', 'area_coverage',
     '{"schema": "orchados.params/1", "version": 1, "fields": []}', 'ilaçlama', 1, 1, 12, 31, null, null, 20),
    (v_s_till, v_org, 'tree_tillage', 'Ağaç dibi toprak işleme', 'tillage', 'per_tree',
     '{"schema": "orchados.params/1", "version": 1, "fields": [
       {"key": "radius_m", "type": "number", "label": "Gövdeden yarıçap", "unit": "m", "optional": true, "min": 0.3, "max": 1.5, "step": 0.1},
       {"key": "depth_cm", "type": "number", "label": "Derinlik", "unit": "cm", "optional": true, "min": 5, "max": 20, "step": 1},
       {"key": "excluded_rows", "type": "row_list", "label": "İşlenmeyecek sıralar", "optional": true}]}',
     'ağaç dibi toprak işleme', 1, 1, 12, 31, null, null, 30),
    (v_s_rent, v_org, 'harvest_helper', 'Hasat yardımcısı', 'harvest', 'hourly_rental',
     '{"schema": "orchados.params/1", "version": 1, "fields": [
       {"key": "date", "type": "date", "label": "Tarih"},
       {"key": "start", "type": "time", "label": "Başlangıç", "step": 30},
       {"key": "end", "type": "time", "label": "Bitiş", "step": 30},
       {"key": "operator_name", "type": "text", "label": "Kumandayı kullanacak kişi", "optional": true, "max_length": 80}]}',
     'hasat yardımcısı', 1, 1, 12, 31, 120, 30, 40);
  insert into public.service_type_robot_model (org_id, service_type_id, robot_model_id, area_rate_m2_h, tree_rate_per_h,
    attachment_model_id, sort_order)
  values
    (v_org, v_s_mow, v_maraba, 600, null, null, 10),
    (v_org, v_s_spray, v_m_spray, 1500, null, v_a_spray, 10),
    (v_org, v_s_till, v_m_till, null, 40, v_a_till, 10),
    (v_org, v_s_rent, v_m_carry, null, null, v_a_carry, 10);
  insert into public.station (id, org_id, name, location, charge_slots, chemical_storage)
  values (v_station, v_org, 'Sim istasyonu', extensions.st_setsrid(extensions.st_makepoint(v_lon, v_lat), 4326), 4,
    true);
  insert into public.fleet_planner_org (org_id, fleet_planner_enabled) values (v_org, true);

  for i in 1 .. 4 loop
    v_device := ('fe100000-0000-4000-8000-0000000003' || lpad(i::text, 2, '0'))::uuid;
    v_robot := ('fe100000-0000-4000-8000-0000000004' || lpad(i::text, 2, '0'))::uuid;
    insert into public.device (id, org_id, kind, name, manufacturer, model, serial_number)
    values (v_device, v_org, 'robot', 'Sim ' || i, 'orchadOS', 'sim', 'MULTI-SIM-' || i);
    insert into public.robot (id, org_id, device_id, robot_model_id, auth_user_id, name, home_station_id)
    values (v_robot, v_org, v_device, v_models[i], p_robot_users[i],
      (array['Biçici', 'İlaççı', 'Frezeci', 'Taşıyıcı'])[i], v_station);
    if v_atts[i] is not null then
      insert into public.robot_attachment (org_id, robot_id, attachment_model_id) values (v_org, v_robot, v_atts[i]);
    end if;
    v_robots := v_robots || jsonb_build_array(jsonb_build_object('id', v_robot, 'user_id', p_robot_users[i],
      'kind', (array['mower', 'sprayer', 'tiller', 'carrier'])[i]));
  end loop;

  -- One parcel per request; spray_phi shares the rental's parcel.
  for i in 1 .. cardinality(v_kinds) loop
    v_kind := v_kinds[i];
    v_parcel := ('fe100000-0000-4000-8000-0000001' || lpad((case when v_kind = 'spray_phi' then 5 else i end)::text, 5, '0'))::uuid;
    v_request := ('fe100000-0000-4000-8000-0000002' || lpad(i::text, 5, '0'))::uuid;
    if v_kind <> 'spray_phi' then
      -- 40 x 30 m around a point 300..900 m from the station.
      v_x := v_lon + (i * 0.002) / cos(radians(v_lat));
      v_y := v_lat + ((i % 3) - 1) * 0.002;
      insert into public.parcel (id, org_id, name, estimated_area_m2, status)
      values (v_parcel, v_org, 'Sim ' || i, 1200, 'active_monitoring');
      insert into public.parcel_access (org_id, parcel_id, user_id, role) values (v_org, v_parcel, v_owner, 'owner');
      insert into public.boundary (org_id, parcel_id, version, geom, source, owner_approved_at, owner_approved_by)
      values (v_org, v_parcel, 1,
        extensions.st_setsrid(extensions.st_makeenvelope(v_x - 20 / (111320.0 * cos(radians(v_lat))), v_y - 15 / 111320.0,
          v_x + 20 / (111320.0 * cos(radians(v_lat))), v_y + 15 / 111320.0), 4326),
        'field_survey', p_created_at, v_owner);
      if v_kind = 'till' then
        for j in 0 .. 7 loop
          insert into public.slot (id, org_id, parcel_id, row_no, position_no, position, position_uncertainty_m)
          values (('fe100000-0000-4000-8000-0000005' || lpad(j::text, 5, '0'))::uuid, v_org, v_parcel, 1 + j / 4,
            1 + j % 4, extensions.st_setsrid(extensions.st_makepoint(
              v_x + (-12 + (j % 4) * 8) / (111320.0 * cos(radians(v_lat))), v_y + (-5 + (j / 4) * 10) / 111320.0), 4326),
            0.05);
          insert into public.tree (org_id, parcel_id, slot_id, status)
          values (v_org, v_parcel, ('fe100000-0000-4000-8000-0000005' || lpad(j::text, 5, '0'))::uuid, 'active');
        end loop;
      end if;
    end if;
    v_service := case v_kind when 'mow' then v_s_mow when 'till' then v_s_till when 'rent' then v_s_rent
                 else v_s_spray end;
    insert into public.service_request (id, org_id, parcel_id, service_type_id, number, status, season_year,
      preferred_window, terms_version, area_m2, area_source, quote_total_kurus, created_at,
      early_performance_requested, params, param_schema_version, price_unit, rental_start, rental_end)
    values (v_request, v_org, v_parcel, v_service, 'H-2026-97' || lpad(i::text, 4, '0'), 'requested',
      extract(year from p_created_at)::integer, 'asap', 'test', 1200, 'boundary', 80000 + i, p_created_at, false,
      case when v_kind = 'rent' then jsonb_build_object('date', p_rental_day, 'start', '10:00', 'end', '13:00')
           else '{}' end, 1,
      case when v_kind = 'rent' then 'hour' else 'donum' end,
      case when v_kind = 'rent' then (p_rental_day + time '10:00') at time zone 'Europe/Istanbul' end,
      case when v_kind = 'rent' then (p_rental_day + time '13:00') at time zone 'Europe/Istanbul' end);
    v_requests := v_requests || jsonb_build_object(v_kind, jsonb_build_object('id', v_request, 'parcel_id', v_parcel));

    if v_kind in ('spray', 'spray_phi') then
      -- An approved prescription (a synthetic document object) and its product.
      v_doc := v_org::text || '/' || v_parcel::text || '/' || md5(v_request::text) || md5(v_kind) || '.pdf';
      insert into storage.objects (bucket_id, name) values ('service-documents', v_doc);
      insert into public.prescription (org_id, parcel_id, service_request_id, document_path, product_name,
        registration_no, dose_per_donum, dose_unit, water_l_per_donum, target_pest, phi_days, rei_hours,
        prescribed_on, valid_days, status, reviewed_at)
      values (v_org, v_parcel, v_request, v_doc, 'Sentetik EC', 'SIM-' || i, 100, 'ml', 250, 'Sentetik zararlı',
        14, 24, (p_created_at at time zone 'Europe/Istanbul')::date, 90, 'approved', p_created_at)
      returning id into v_rx;
      update public.service_request set prescription_id = v_rx where id = v_request;
      insert into public.chemical_stock (org_id, station_id, parcel_id, service_request_id, prescription_id,
        product_name, registration_no, unit, label_path)
      values (v_org, v_station, v_parcel, v_request, v_rx, 'Sentetik EC', 'SIM-' || i, 'ml', v_doc)
      returning id into v_stock;
      insert into public.chemical_stock_movement (org_id, stock_id, kind, quantity) values (v_org, v_stock, 'receipt', 1000);
    end if;
  end loop;

  return jsonb_build_object('org_id', v_org, 'station_id', v_station, 'robots', v_robots, 'requests', v_requests,
    'cell', jsonb_build_object('lat', 37.5, 'lon', 37.5));
end;
$$;

revoke all on function testing.purge_multi_service_sim() from public;
revoke all on function testing.seed_multi_service_sim(uuid[], timestamptz, date) from public;
grant execute on function testing.purge_multi_service_sim() to service_role;
grant execute on function testing.seed_multi_service_sim(uuid[], timestamptz, date) to service_role;

-- Station work on a simulated day: the tanks of the request's plan prepared
-- for the robot on p_day (as ops_record_spray_preparation does for today).
create or replace function testing.prepare_spray_tanks(p_request_id uuid, p_robot_id uuid, p_day date)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.service_request;
  x public.prescription;
  rb public.robot;
  k record;
  v_stock uuid;
  v_id uuid;
  n integer := 0;
begin
  select * into r from public.service_request y where y.id = p_request_id;
  select * into x from public.prescription y where y.id = r.prescription_id;
  select * into rb from public.robot y where y.id = p_robot_id;
  select id into v_stock from public.chemical_stock y
  where y.service_request_id = r.id and y.prescription_id = x.id and y.station_id = rb.home_station_id limit 1;
  for k in select * from private.spray_tanks(r.area_m2, x.dose_per_donum, x.water_l_per_donum,
    private.robot_tank_l(rb.id)) loop
    insert into public.spray_preparation (org_id, parcel_id, service_request_id, prescription_id, stock_id,
      station_id, robot_id, day, tank_no, tanks, product_qty, water_l)
    values (r.org_id, r.parcel_id, r.id, x.id, v_stock, rb.home_station_id, rb.id, p_day, k.tank_no, k.tanks,
      k.product_qty, k.water_l)
    returning id into v_id;
    insert into public.chemical_stock_movement (org_id, stock_id, kind, quantity, preparation_id)
    values (r.org_id, v_stock, 'prepared', k.product_qty, v_id);
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function testing.prepare_spray_tanks(uuid, uuid, date) from public;
grant execute on function testing.prepare_spray_tanks(uuid, uuid, date) to service_role;
