-- Fake fleet fixture of the fleet planner (docs/superpowers/specs/
-- 2026-12-03-filo-planlayici-design.md §5.6): an org of its own ("Filo sim")
-- with the planner on, one station, the robots of the Auth users the caller
-- created (MARABA-I), parcels with approved boundaries around the station
-- and priced weed_mowing requests, plus three that cannot be planned (one
-- beyond the robots' range, one without an approved boundary, one without an
-- amount). Synthetic forecasts for its cell are written by the test (the
-- forecast fixture). No real place: a synthetic point far from the seed.
--
-- Not a migration (see supabase/testing/README.md); callable by service_role
-- and postgres only. testing.purge_fleet_sim() removes it all.

create or replace function testing.purge_fleet_sim()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org constant uuid := 'fe000000-0000-4000-8000-000000000001';
begin
  perform testing.purge_org(v_org);
  set local session_replication_role = replica;
  -- The fixture's forecast cell (synthetic runs only).
  delete from private.weather_forecast where source = 'synthetic' and grid_lat = 38.0 and grid_lon = 38.0;
  delete from private.weather_forecast_fetch where source = 'synthetic' and grid_lat = 38.0 and grid_lon = 38.0;
  set local session_replication_role = origin;
end;
$$;

-- p_robot_users: Auth users of the robots (the test creates them with the
-- admin API). p_parcels: plannable parcels (2..60). p_created_at: when the
-- requests were made (15+ days before the first planned day passes the
-- withdrawal period).
create or replace function testing.seed_fleet_sim(
  p_robot_users uuid[],
  p_parcels integer,
  p_created_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org constant uuid := 'fe000000-0000-4000-8000-000000000001';
  v_service constant uuid := 'fe000000-0000-4000-8000-000000000101';
  v_station constant uuid := 'fe000000-0000-4000-8000-000000000201';
  v_model constant uuid := '91600000-0000-4000-8000-000000000001';
  v_owner constant uuid := 'a0000000-0000-4000-8000-000000000001';
  -- Station place; parcels within ±0.02° stay in forecast cell 38.0,38.0.
  v_lat constant double precision := 38.02;
  v_lon constant double precision := 38.02;
  v_robots jsonb := '[]';
  v_requests jsonb := '[]';
  v_parcel uuid;
  v_request uuid;
  v_robot uuid;
  v_device uuid;
  v_side double precision;
  v_dlat double precision;
  v_dlon double precision;
  v_area numeric;
  i integer;
  v_kind text;
  v_windows constant text[] := array['asap', 'within_2_weeks', 'within_month', 'flexible'];
begin
  if p_parcels is null or p_parcels not between 2 and 60 or coalesce(cardinality(p_robot_users), 0) not between 1 and 10 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  perform testing.purge_fleet_sim();

  insert into public.org (id, name, kind) values (v_org, 'Filo sim', 'service_provider');
  insert into public.service_type (id, org_id, code, name, description, operation_kind, season_start_month,
    season_start_day, season_end_month, season_end_day, recommend_from_weed_height, observation_max_age_days,
    sort_order)
  values (v_service, v_org, 'weed_mowing', 'Yabani ot biçme', 'Filo sim', 'mowing', 1, 1, 12, 31, 'medium', 60, 10);
  insert into public.service_type_robot_model (org_id, service_type_id, robot_model_id, sort_order)
  values (v_org, v_service, v_model, 10);
  insert into public.station (id, org_id, name, location, charge_slots)
  values (v_station, v_org, 'Sim istasyonu', extensions.st_setsrid(extensions.st_makepoint(v_lon, v_lat), 4326), 2);
  -- The fake fleet's three days run 07:00-19:00 (the robots' working hours
  -- before package P): the org's own hours, as tests may set them; the
  -- default 07:00-24:00 runs in the fleet sims.
  insert into public.fleet_planner_org (org_id, fleet_planner_enabled, work_start_hour, work_end_hour)
  values (v_org, true, 7, 19);

  for i in 1 .. cardinality(p_robot_users) loop
    v_device := ('fe000000-0000-4000-8000-0000000003' || lpad(i::text, 2, '0'))::uuid;
    v_robot := ('fe000000-0000-4000-8000-0000000004' || lpad(i::text, 2, '0'))::uuid;
    insert into public.device (id, org_id, kind, name, manufacturer, model, serial_number)
    values (v_device, v_org, 'robot', 'Sim robot ' || i, 'orchadOS', 'maraba_i', 'FLEET-SIM-' || i);
    insert into public.robot (id, org_id, device_id, robot_model_id, auth_user_id, name, home_station_id)
    values (v_robot, v_org, v_device, v_model, p_robot_users[i], 'Sim robot ' || i, v_station);
    v_robots := v_robots || jsonb_build_array(jsonb_build_object('id', v_robot, 'user_id', p_robot_users[i]));
  end loop;

  -- p_parcels plannable ones, then: far (out of range), unapproved, unpriced.
  for i in 1 .. p_parcels + 3 loop
    v_parcel := ('fe000000-0000-4000-8000-0000001' || lpad(i::text, 5, '0'))::uuid;
    v_request := ('fe000000-0000-4000-8000-0000002' || lpad(i::text, 5, '0'))::uuid;
    v_kind := case i - p_parcels when 1 then 'far' when 2 then 'unapproved' when 3 then 'unpriced' else 'ok' end;
    -- A deterministic spread: 0.3..2 km from the station, 400..2400 m².
    v_dlat := (((i * 37) % 41) - 20) / 1000.0;
    v_dlon := (((i * 53) % 39) - 19) / 1000.0;
    if v_kind = 'far' then
      v_dlat := 0.075;
      v_dlon := 0.0;
    end if;
    v_area := 400 + ((i * 97) % 21) * 100;
    v_side := sqrt(v_area::double precision) / 2;
    insert into public.parcel (id, org_id, name, estimated_area_m2, status)
    values (v_parcel, v_org, 'Sim ' || i, v_area, 'active_monitoring');
    insert into public.parcel_access (org_id, parcel_id, user_id, role) values (v_org, v_parcel, v_owner, 'owner');
    insert into public.boundary (org_id, parcel_id, version, geom, source, owner_approved_at, owner_approved_by)
    values (v_org, v_parcel, 1,
      extensions.st_setsrid(extensions.st_makeenvelope(
        v_lon + v_dlon - v_side / (111320.0 * cos(radians(v_lat))), v_lat + v_dlat - v_side / 111320.0,
        v_lon + v_dlon + v_side / (111320.0 * cos(radians(v_lat))), v_lat + v_dlat + v_side / 111320.0), 4326),
      'field_survey',
      case when v_kind = 'unapproved' then null else p_created_at end,
      case when v_kind = 'unapproved' then null else v_owner end);
    insert into public.service_request (id, org_id, parcel_id, service_type_id, number, status, season_year,
      preferred_window, terms_version, area_m2, area_source, quote_total_kurus, created_at, early_performance_requested)
    values (v_request, v_org, v_parcel, v_service, 'H-2026-95' || lpad(i::text, 4, '0'), 'requested',
      extract(year from p_created_at)::integer, v_windows[1 + i % 4]::public.service_window, 'test', v_area,
      'boundary', case when v_kind = 'unpriced' then null else 50000 + i end, p_created_at, false);
    v_requests := v_requests || jsonb_build_array(jsonb_build_object('id', v_request, 'parcel_id', v_parcel,
      'kind', v_kind, 'area_m2', v_area));
  end loop;

  return jsonb_build_object('org_id', v_org, 'station_id', v_station, 'service_type_id', v_service,
    'robots', v_robots, 'requests', v_requests, 'cell', jsonb_build_object('lat', 38.0, 'lon', 38.0));
end;
$$;

revoke all on function testing.purge_fleet_sim() from public;
revoke all on function testing.seed_fleet_sim(uuid[], integer, timestamptz) from public;
grant execute on function testing.purge_fleet_sim() to service_role;
grant execute on function testing.seed_fleet_sim(uuid[], integer, timestamptz) to service_role;
