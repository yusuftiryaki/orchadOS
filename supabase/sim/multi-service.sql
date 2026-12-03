-- Multi-service simulation catalogue (docs/superpowers/specs/
-- 2026-12-03-coklu-hizmet-design.md §5.9; docs/veri-modeli.md "Çok hizmetli
-- filo"): three simulated robot models (sprayer, tiller, harvest carrier),
-- their attachments and work rates, one robot of each with its attachment
-- mounted, a station with chemical storage, three services with their
-- schemas, and sample requests on the org's first parcels with an approved
-- boundary (a spraying with an approved prescription and its product at the
-- station, a tree-base tillage, a rental a week ahead).
--
-- NOT a migration and NOT a seed: loaded only by scripts/fleet-sim-load.sh
-- into the local stack or the hosted TEST project; the loader refuses the
-- pilot project. Idempotent (fixed or derived ids, "on conflict do nothing").
-- No real place, product or person: synthetic names; robot accounts get an
-- unusable password on the test project (ops issues one from the robots
-- screen) and orchados-dev locally.
--
-- psql variables: org (uuid), target (local | test).

select set_config('orchados.sim_org', :'org', false), set_config('orchados.sim_target', :'target', false);

do $$
declare
  v_org uuid := current_setting('orchados.sim_org')::uuid;
  v_target text := current_setting('orchados.sim_target');
  v_key text;
  v_station uuid;
  v_kind text;
  v_model uuid;
  v_att uuid;
  v_user uuid;
  v_device uuid;
  v_robot uuid;
  v_email text;
  v_service uuid;
  v_parcel uuid;
  v_request uuid;
  v_rx uuid;
  v_stock uuid;
  v_doc text;
  v_day date := (now() at time zone 'Europe/Istanbul')::date;
  v_area numeric;
  v_parcels uuid[];
  i integer;
begin
  if v_target not in ('local', 'test') then
    raise exception 'fleet sim: target must be local or test (never pilot)';
  end if;
  if not exists (select 1 from public.org o where o.id = v_org) then
    raise exception 'fleet sim: org % not found', v_org;
  end if;
  v_key := left(replace(v_org::text, '-', ''), 8);

  -- Models and attachments (global lookups, fixed ids).
  insert into public.robot_model (id, code, name, short_description, capabilities, battery_work_min, charge_min,
    travel_kmh, range_km, sort_order)
  values
    ('5e100000-0000-4000-8000-000000000001', 'sim_sprayer_bot', 'SIM-İlaçlama',
     'Simülasyon: tank ve memeli ilaçlama robotu', array['Simülasyon modeli; gerçek robot değildir'], 180, 90, 4, 5, 90),
    ('5e100000-0000-4000-8000-000000000002', 'sim_tiller_bot', 'SIM-Freze',
     'Simülasyon: ağaç dibi toprak işleme robotu', array['Simülasyon modeli; gerçek robot değildir'], 180, 90, 4, 5, 91),
    ('5e100000-0000-4000-8000-000000000003', 'sim_carrier_bot', 'SIM-Taşıyıcı',
     'Simülasyon: kumandalı hasat taşıyıcı', array['Simülasyon modeli; gerçek robot değildir'], 240, 90, 4, 5, 92)
  on conflict do nothing;
  insert into public.attachment_model (id, code, name, kind, short_description, tank_l, defaults)
  values
    ('5e200000-0000-4000-8000-000000000001', 'sim_sprayer_200', 'SIM tank 200 L', 'sprayer',
     'Simülasyon: 200 L tank ve memeler', 200, '{}'),
    ('5e200000-0000-4000-8000-000000000002', 'sim_tiller', 'SIM freze', 'tiller',
     'Simülasyon: ağaç dibi frezesi', null, '{"radius_m": 0.8, "depth_cm": 12}'),
    ('5e200000-0000-4000-8000-000000000003', 'sim_carrier', 'SIM sepet', 'carrier',
     'Simülasyon: taşıma sepeti', null, '{}')
  on conflict do nothing;

  -- Services of the org (codes are unique per org).
  insert into public.service_type (org_id, code, name, description, operation_kind, work_mode, param_schema,
    notice_name, season_start_month, season_start_day, season_end_month, season_end_day, rental_min_minutes,
    rental_step_minutes, sort_order)
  values
    (v_org, 'spraying', 'İlaçlama', 'Simülasyon: sahibin reçetesiyle ilaçlama (reçeteyi sahip getirir).',
     'spraying', 'area_coverage', '{"schema": "orchados.params/1", "version": 1, "fields": []}', 'ilaçlama',
     1, 1, 12, 31, null, null, 20),
    (v_org, 'tree_tillage', 'Ağaç dibi toprak işleme', 'Simülasyon: konumlu ağaçların dibi frezeyle işlenir.',
     'tillage', 'per_tree', '{"schema": "orchados.params/1", "version": 1, "fields": [
       {"key": "radius_m", "type": "number", "label": "Gövdeden yarıçap", "unit": "m", "optional": true, "min": 0.3, "max": 1.5, "step": 0.1, "help": "Boş bırakırsanız aparatın varsayılanı."},
       {"key": "depth_cm", "type": "number", "label": "Derinlik", "unit": "cm", "optional": true, "min": 5, "max": 20, "step": 1},
       {"key": "excluded_rows", "type": "row_list", "label": "İşlenmeyecek sıralar", "optional": true}]}',
     'ağaç dibi toprak işleme', 1, 1, 12, 31, null, null, 30),
    (v_org, 'harvest_helper', 'Hasat yardımcısı', 'Simülasyon: kumandalı taşıyıcı robot, saatlik kiralama.',
     'harvest', 'hourly_rental', '{"schema": "orchados.params/1", "version": 1, "fields": [
       {"key": "date", "type": "date", "label": "Tarih"},
       {"key": "start", "type": "time", "label": "Başlangıç", "step": 30},
       {"key": "end", "type": "time", "label": "Bitiş", "step": 30},
       {"key": "operator_name", "type": "text", "label": "Kumandayı kullanacak kişi", "optional": true, "max_length": 80}]}',
     'hasat yardımcısı', 1, 1, 12, 31, 120, 30, 40)
  on conflict (org_id, code) do nothing;
  insert into public.service_type_robot_model (org_id, service_type_id, robot_model_id, area_rate_m2_h, tree_rate_per_h,
    attachment_model_id, sort_order)
  select v_org, t.id, x.model, x.area, x.trees, x.att, 10
  from (values ('spraying', '5e100000-0000-4000-8000-000000000001'::uuid, 1500::numeric, null::numeric,
                '5e200000-0000-4000-8000-000000000001'::uuid),
               ('tree_tillage', '5e100000-0000-4000-8000-000000000002'::uuid, null, 40,
                '5e200000-0000-4000-8000-000000000002'::uuid),
               ('harvest_helper', '5e100000-0000-4000-8000-000000000003'::uuid, null, null,
                '5e200000-0000-4000-8000-000000000003'::uuid)) x (code, model, area, trees, att)
  join public.service_type t on t.org_id = v_org and t.code = x.code
  on conflict do nothing;

  -- A station with chemical storage near the org's first parcel.
  v_station := md5(v_org::text || ':sim-station')::uuid;
  insert into public.station (id, org_id, name, location, charge_slots, chemical_storage)
  select v_station, v_org, 'SIM istasyonu (ilaç depolu)',
    coalesce((select extensions.st_pointonsurface(b.geom) from public.boundary b
              join public.parcel p on p.id = b.parcel_id and p.org_id = v_org
              where b.owner_approved_at is not null order by p.created_at, p.id, b.version desc limit 1),
             extensions.st_setsrid(extensions.st_makepoint(37.38, 37.06), 4326)),
    4, true
  on conflict do nothing;
  if not exists (select 1 from public.fleet_planner_org f where f.org_id = v_org) then
    insert into public.fleet_planner_org (org_id, fleet_planner_enabled) values (v_org, false);
  end if;

  -- One robot per model, its own account, its attachment mounted.
  for i in 1 .. 3 loop
    v_kind := (array['sprayer', 'tiller', 'carrier'])[i];
    v_model := ('5e100000-0000-4000-8000-00000000000' || i)::uuid;
    v_att := ('5e200000-0000-4000-8000-00000000000' || i)::uuid;
    v_email := 'sim-' || v_kind || '-' || v_key || '@robots.orchados.invalid';
    v_user := md5(v_org::text || ':sim-user:' || v_kind)::uuid;
    v_device := md5(v_org::text || ':sim-device:' || v_kind)::uuid;
    v_robot := md5(v_org::text || ':sim-robot:' || v_kind)::uuid;
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token,
      email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', v_user, 'authenticated', 'authenticated', v_email,
      extensions.crypt(case when v_target = 'local' then 'orchados-dev' else gen_random_uuid()::text || gen_random_uuid()::text end,
        extensions.gen_salt('bf')), now(),
      '{"provider": "email", "providers": ["email"], "robot": true}'::jsonb,
      jsonb_build_object('display_name', 'SIM ' || v_kind), now(), now(), '', '', '', '')
    on conflict (id) do nothing;
    insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at)
    values (v_user, v_user::text, v_user,
      jsonb_build_object('sub', v_user::text, 'email', v_email, 'email_verified', true), 'email', now(), now())
    on conflict do nothing;
    insert into public.device (id, org_id, kind, name, manufacturer, model, serial_number)
    values (v_device, v_org, 'robot', 'SIM ' || v_kind, 'orchadOS', 'sim', 'SIM-' || upper(v_kind) || '-' || v_key)
    on conflict (id) do nothing;
    insert into public.robot (id, org_id, device_id, robot_model_id, auth_user_id, name, home_station_id)
    values (v_robot, v_org, v_device, v_model, v_user, (array['SIM İlaççı', 'SIM Frezeci', 'SIM Taşıyıcı'])[i], v_station)
    on conflict (id) do nothing;
    if not exists (select 1 from public.robot_attachment a where a.robot_id = v_robot and a.removed_at is null) then
      insert into public.robot_attachment (org_id, robot_id, attachment_model_id) values (v_org, v_robot, v_att);
    end if;
  end loop;

  -- Sample requests on the first parcels with an approved boundary and an
  -- owner (one service each; all on the first when there is one only), when
  -- the parcel has no open request of the service.
  v_parcels := array(
    select p.id from public.parcel p
    where p.org_id = v_org and p.status <> 'passive'
      and exists (select 1 from public.boundary b where b.parcel_id = p.id and b.owner_approved_at is not null)
      and exists (select 1 from public.parcel_access pa where pa.parcel_id = p.id and pa.role = 'owner')
    order by p.created_at, p.id limit 3);
  for i in 1 .. case when coalesce(cardinality(v_parcels), 0) = 0 then 0 else 3 end loop
    v_parcel := v_parcels[least(i, cardinality(v_parcels))];
    v_kind := (array['spraying', 'tree_tillage', 'harvest_helper'])[i];
    select t.id into v_service from public.service_type t where t.org_id = v_org and t.code = v_kind;
    if exists (select 1 from public.service_request r where r.parcel_id = v_parcel and r.service_type_id = v_service
               and r.status in ('pre_request', 'requested', 'scheduled')) then
      continue;
    end if;
    select a.area_m2 into v_area from private.parcel_service_area(v_parcel) a;
    v_request := md5(v_org::text || ':sim-request:' || v_kind)::uuid;
    insert into public.service_request (id, org_id, parcel_id, service_type_id, number, status, season_year,
      preferred_window, terms_version, area_m2, area_source, quote_total_kurus, early_performance_requested, params,
      param_schema_version, price_unit, rental_start, rental_end, customer_note)
    values (v_request, v_org, v_parcel, v_service, private.next_service_request_number(v_org), 'requested',
      extract(year from v_day)::integer, 'within_2_weeks', 'simulation', coalesce(v_area, 1000), 'boundary', 100000,
      true,
      case when v_kind = 'harvest_helper' then jsonb_build_object('date', v_day + 7, 'start', '09:00', 'end', '12:00')
           else '{}' end, 1,
      case when v_kind = 'harvest_helper' then 'hour' else 'donum' end,
      case when v_kind = 'harvest_helper' then (v_day + 7 + time '09:00') at time zone 'Europe/Istanbul' end,
      case when v_kind = 'harvest_helper' then (v_day + 7 + time '12:00') at time zone 'Europe/Istanbul' end,
      'Simülasyon talebi')
    on conflict (id) do nothing;
    if v_kind = 'spraying' and found then
      -- A synthetic prescription (no document file) approved, and its product.
      v_doc := v_org::text || '/' || v_parcel::text || '/' || md5(v_request::text) || md5('sim') || '.pdf';
      insert into public.prescription (org_id, parcel_id, service_request_id, document_path, product_name,
        registration_no, dose_per_donum, dose_unit, water_l_per_donum, target_pest, phi_days, rei_hours, prescribed_on,
        valid_days, status, reviewed_at)
      values (v_org, v_parcel, v_request, v_doc, 'SIM sentetik EC', 'SIM-0001', 100, 'ml', 250, 'Sentetik zararlı',
        14, 24, v_day, 60, 'approved', now())
      returning id into v_rx;
      update public.service_request set prescription_id = v_rx where id = v_request;
      insert into public.chemical_stock (org_id, station_id, parcel_id, service_request_id, prescription_id,
        product_name, registration_no, unit, label_path, note)
      values (v_org, v_station, v_parcel, v_request, v_rx, 'SIM sentetik EC', 'SIM-0001', 'ml', v_doc,
        'Simülasyon ürünü')
      returning id into v_stock;
      insert into public.chemical_stock_movement (org_id, stock_id, kind, quantity) values (v_org, v_stock, 'receipt', 5000);
    end if;
  end loop;
  raise notice 'fleet sim loaded for org % (target %): station %, 3 robots, sample requests on % parcel(s)', v_org,
    v_target, v_station, coalesce(cardinality(v_parcels), 0);
end;
$$;
