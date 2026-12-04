-- Fleet sim, multi-service requests (docs/superpowers/specs/2026-12-03-coklu-
-- hizmet-design.md §5.9; docs/deployment.md › Test projesinde deneme): run by
-- `fleet-sim load` after load.sql and supabase/sim/multi-service.sql (which
-- adds the simulated sprayer, tiller and carrier models, their robots, the
-- station with chemical storage and the three services to "Filo sim"), in the
-- same transaction. multi-service.sql's own sample requests need a parcel with
-- an owner and Filo sim has none by design, so the requests are made here:
--   spraying        Sim 2 and Sim 3 (2 and 3 tanks of 200 L): an approved
--                   synthetic prescription (phi 14 days, rei 24 hours; no
--                   rental on these parcels, so nothing else is blocked) and
--                   its product received at the chemical station;
--   tree_tillage    Sim 4 and Sim 5 (six located trees each);
--   harvest_helper  Sim 6, an hourly rental 10:00-12:00 Istanbul on
--                   fleet_sim.rental_day (default: tomorrow; the planner has
--                   no rest day) when no open rental is still ahead.
-- A parcel without an open request of the service gets a new one (a done one
-- a successor), as the mowing requests. Synthetic product, no document file.

do $$
declare
  v_org constant uuid := 'f5000000-0000-4000-8000-000000000001';
  v_station constant uuid := md5('f5000000-0000-4000-8000-000000000001:sim-station')::uuid;
  v_today constant date := (now() at time zone 'Europe/Istanbul')::date;
  v_year constant integer := extract(year from now() at time zone 'Europe/Istanbul')::integer;
  v_rental_day date := coalesce(nullif(current_setting('fleet_sim.rental_day', true), '')::date, v_today + 1);
  v_plan constant text[] := array['spraying:2', 'spraying:3', 'tree_tillage:4', 'tree_tillage:5', 'harvest_helper:6'];
  v_item text;
  v_code text;
  v_parcel uuid;
  v_service uuid;
  v_area numeric;
  v_request uuid;
  v_rx uuid;
  v_stock uuid;
  v_doc text;
  v_next integer;
  v_new jsonb := '{}';
begin
  -- fleet_sim.rental_day is set by the tests only (a same-day rental there).
  select coalesce(max(substring(r.number from 8)::integer), 0) into v_next
  from public.service_request r
  where r.org_id = v_org and r.number like 'H-' || v_year || '-%';

  foreach v_item in array v_plan loop
    v_code := split_part(v_item, ':', 1);
    v_parcel := ('f5000000-0000-4000-8000-0000001' || lpad(split_part(v_item, ':', 2), 5, '0'))::uuid;
    select t.id into v_service from public.service_type t where t.org_id = v_org and t.code = v_code;
    if v_service is null or not exists (select 1 from public.parcel p where p.id = v_parcel) then
      raise exception 'fleet_sim: service % or parcel % missing', v_code, v_parcel;
    end if;
    if v_code = 'harvest_helper' then
      -- One open rental still ahead at a time; a missed one stays as it is.
      -- And never a second open request on the parcel (service_request_open_uq):
      -- a rental whose window has passed today is still open until ops closes it.
      if exists (select 1 from public.service_request r
                 where r.service_type_id = v_service and r.status in ('pre_request', 'requested', 'scheduled')
                   and (r.rental_end > now() or r.parcel_id = v_parcel)) then
        continue;
      end if;
    elsif exists (select 1 from public.service_request r
                  where r.parcel_id = v_parcel and r.service_type_id = v_service
                    and r.status in ('pre_request', 'requested', 'scheduled')) then
      continue;
    end if;
    select p.estimated_area_m2 into v_area from public.parcel p where p.id = v_parcel;
    v_next := v_next + 1;
    insert into public.service_request (org_id, parcel_id, service_type_id, number, status, season_year,
      preferred_window, terms_version, area_m2, area_source, quote_total_kurus, early_performance_requested, params,
      param_schema_version, price_unit, rental_start, rental_end, customer_note)
    values (v_org, v_parcel, v_service, 'H-' || v_year || '-' || lpad(v_next::text, 6, '0'), 'requested', v_year,
      'asap', 'fleet-sim', v_area, 'boundary',
      case when v_code = 'harvest_helper' then 2 * 40000 else round(v_area * 30)::bigint end, true,
      case when v_code = 'harvest_helper'
           then jsonb_build_object('date', v_rental_day, 'start', '10:00', 'end', '12:00') else '{}' end, 1,
      case when v_code = 'harvest_helper' then 'hour' else 'donum' end,
      case when v_code = 'harvest_helper' then (v_rental_day + time '10:00') at time zone 'Europe/Istanbul' end,
      case when v_code = 'harvest_helper' then (v_rental_day + time '12:00') at time zone 'Europe/Istanbul' end,
      'Filo sim (sentetik)')
    returning id into v_request;
    v_new := v_new || jsonb_build_object(v_code, coalesce((v_new ->> v_code)::integer, 0) + 1);

    if v_code = 'spraying' then
      -- A synthetic prescription (no document file), approved, and its product
      -- received at the chemical station (enough for many tanks).
      v_doc := v_org::text || '/' || v_parcel::text || '/' || md5(v_request::text) || md5('fleet-sim') || '.pdf';
      insert into public.prescription (org_id, parcel_id, service_request_id, document_path, product_name,
        registration_no, dose_per_donum, dose_unit, water_l_per_donum, target_pest, phi_days, rei_hours,
        prescribed_on, valid_days, status, reviewed_at)
      values (v_org, v_parcel, v_request, v_doc, 'SIM sentetik EC', 'SIM-0001', 100, 'ml', 250, 'Sentetik zararlı',
        14, 24, v_today - 1, 60, 'approved', now())
      returning id into v_rx;
      update public.service_request set prescription_id = v_rx where id = v_request;
      insert into public.chemical_stock (org_id, station_id, parcel_id, service_request_id, prescription_id,
        product_name, registration_no, unit, label_path, note)
      values (v_org, v_station, v_parcel, v_request, v_rx, 'SIM sentetik EC', 'SIM-0001', 'ml', v_doc,
        'Filo sim ürünü (sentetik)')
      returning id into v_stock;
      insert into public.chemical_stock_movement (org_id, stock_id, kind, quantity)
      values (v_org, v_stock, 'receipt', 5000);
    end if;
  end loop;
  perform set_config('fleet_sim.new_services', v_new::text, true);
end;
$$;

select json_build_object(
  'org_id', 'f5000000-0000-4000-8000-000000000001',
  'parcels', (select count(*) from public.parcel where org_id = 'f5000000-0000-4000-8000-000000000001'),
  'robots', (select count(*) from public.robot where org_id = 'f5000000-0000-4000-8000-000000000001' and active),
  'new_requests', current_setting('fleet_sim.new_requests')::integer,
  'open_requests', (select count(*) from public.service_request
                    where org_id = 'f5000000-0000-4000-8000-000000000001'
                      and service_type_id = 'f5000000-0000-4000-8000-000000000101'
                      and status in ('requested', 'scheduled')),
  'planner_enabled', private.fleet_planner_enabled('f5000000-0000-4000-8000-000000000001'),
  'services', (select coalesce(json_object_agg(x.code, json_build_object(
      'robots', x.robots, 'new', coalesce((current_setting('fleet_sim.new_services')::jsonb ->> x.code)::integer, 0),
      'open', x.open, 'next_rental', x.next_rental)), '{}'::json)
    from (
      select t.code,
        (select count(*) from public.robot rb join public.service_type_robot_model sm
           on sm.robot_model_id = rb.robot_model_id and sm.service_type_id = t.id
         where rb.org_id = t.org_id and rb.active) as robots,
        (select count(*) from public.service_request r
         where r.service_type_id = t.id and r.status in ('requested', 'scheduled')) as open,
        (select min(r.rental_start) from public.service_request r
         where r.service_type_id = t.id and r.status in ('requested', 'scheduled') and r.rental_end > now())
          as next_rental
      from public.service_type t
      where t.org_id = 'f5000000-0000-4000-8000-000000000001' and t.code <> 'weed_mowing') x)
);
