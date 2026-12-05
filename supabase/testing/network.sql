-- Station network fixture of package B2's integration test
-- (docs/superpowers/specs/2026-12-05-istasyon-agi-design.md §11): an org of
-- its own ("Ağ sim") with the planner and the station network on, two charge
-- stations 0.9 km apart (home H and N, both with a docking heading), one
-- parcel between them with an approved boundary and an entry point, the
-- approved paths H–entry and entry–N, one MARABA-I robot of the Auth user
-- the caller created (home H) and one priced weed_mowing request. Synthetic
-- forecasts for its cell (39.0, 39.0) are written by the test. No real place.
-- Package D's simulation (§10) builds the larger scenario.
--
-- Not a migration (see supabase/testing/README.md); callable by service_role
-- and postgres only. testing.purge_station_network_sim() removes it all.

create or replace function testing.purge_station_network_sim()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org constant uuid := 'fd000000-0000-4000-8000-000000000001';
begin
  perform testing.purge_org(v_org);
  set local session_replication_role = replica;
  delete from private.weather_forecast where source = 'synthetic' and grid_lat = 39.0 and grid_lon = 39.0;
  delete from private.weather_forecast_fetch where source = 'synthetic' and grid_lat = 39.0 and grid_lon = 39.0;
  set local session_replication_role = origin;
end;
$$;

create or replace function testing.seed_station_network_sim(p_robot_user uuid, p_created_at timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org constant uuid := 'fd000000-0000-4000-8000-000000000001';
  v_service constant uuid := 'fd000000-0000-4000-8000-000000000101';
  v_home constant uuid := 'fd100000-0000-4000-8000-000000000201';
  v_north constant uuid := 'fd200000-0000-4000-8000-000000000202';
  v_device constant uuid := 'fd000000-0000-4000-8000-000000000301';
  v_robot constant uuid := 'fd000000-0000-4000-8000-000000000401';
  v_parcel constant uuid := 'fd000000-0000-4000-8000-000000000501';
  v_zone constant uuid := 'fd000000-0000-4000-8000-000000000601';
  v_entry constant uuid := 'fd000000-0000-4000-8000-000000000701';
  v_request constant uuid := 'fd000000-0000-4000-8000-000000000801';
  v_model constant uuid := '91600000-0000-4000-8000-000000000001';
  v_owner constant uuid := 'a0000000-0000-4000-8000-000000000001';
  -- H at (39.02 N, 39.02 E); the entry 450 m east, N 450 m further.
  v_lat constant double precision := 39.02;
  v_lon constant double precision := 39.02;
  v_dlon constant double precision := 450 / (111320.0 * cos(radians(39.02)));
  v_node_h uuid;
  v_node_n uuid;
  v_path extensions.geometry;
begin
  if p_robot_user is null then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  perform testing.purge_station_network_sim();

  insert into public.org (id, name, kind) values (v_org, 'Ağ sim', 'service_provider');
  insert into public.service_type (id, org_id, code, name, description, operation_kind, season_start_month,
    season_start_day, season_end_month, season_end_day, recommend_from_weed_height, observation_max_age_days,
    sort_order)
  values (v_service, v_org, 'weed_mowing', 'Yabani ot biçme', 'Ağ sim', 'mowing', 1, 1, 12, 31, 'medium', 60, 10);
  insert into public.service_type_robot_model (org_id, service_type_id, robot_model_id, sort_order)
  values (v_org, v_service, v_model, 10);
  insert into public.station (id, org_id, name, location, charge_slots, kind, dock_heading_deg) values
    (v_home, v_org, 'Ev', extensions.st_setsrid(extensions.st_makepoint(v_lon, v_lat), 4326), 2, 'charge', 90),
    (v_north, v_org, 'Kuzey', extensions.st_setsrid(extensions.st_makepoint(v_lon + 2 * v_dlon, v_lat), 4326), 2,
     'charge', 270);
  insert into public.fleet_planner_org (org_id, fleet_planner_enabled, station_network_enabled)
  values (v_org, true, true);

  insert into public.device (id, org_id, kind, name, manufacturer, model, serial_number)
  values (v_device, v_org, 'robot', 'Ağ robotu', 'orchadOS', 'maraba_i', 'NETWORK-SIM-1');
  insert into public.robot (id, org_id, device_id, robot_model_id, auth_user_id, name, home_station_id)
  values (v_robot, v_org, v_device, v_model, p_robot_user, 'Ağ robotu', v_home);

  -- A 500 m² parcel 30 m north of the path; its entry point on the path.
  insert into public.parcel (id, org_id, name, estimated_area_m2, status)
  values (v_parcel, v_org, 'Ağ sim bahçesi', 500, 'active_monitoring');
  insert into public.parcel_access (org_id, parcel_id, user_id, role) values (v_org, v_parcel, v_owner, 'owner');
  insert into public.boundary (org_id, parcel_id, version, geom, source, owner_approved_at, owner_approved_by)
  values (v_org, v_parcel, 1,
    extensions.st_setsrid(extensions.st_makeenvelope(
      v_lon + v_dlon - 11 / (111320.0 * cos(radians(v_lat))), v_lat + 5 / 111320.0,
      v_lon + v_dlon + 11 / (111320.0 * cos(radians(v_lat))), v_lat + 28 / 111320.0), 4326),
    'field_survey', p_created_at, v_owner);
  insert into public.zone (id, org_id, parcel_id, kind, geom)
  values (v_zone, v_org, v_parcel, 'entry_point',
    extensions.st_setsrid(extensions.st_makepoint(v_lon + v_dlon, v_lat), 4326));
  insert into public.transit_node (id, org_id, kind, zone_id, parcel_id)
  values (v_entry, v_org, 'parcel_entry', v_zone, v_parcel);
  select n.id into v_node_h from public.transit_node n where n.station_id = v_home;
  select n.id into v_node_n from public.transit_node n where n.station_id = v_north;
  -- H -> entry with a bend, entry -> N straight; both approved, both ways.
  v_path := extensions.st_setsrid(extensions.st_makeline(array[
    extensions.st_makepoint(v_lon, v_lat),
    extensions.st_makepoint(v_lon + v_dlon / 2, v_lat - 20 / 111320.0),
    extensions.st_makepoint(v_lon + v_dlon, v_lat)]), 4326);
  insert into public.transit_edge (id, org_id, from_node, to_node, path, length_m, status, approved_at, name)
  values ('fd000000-0000-4000-8000-000000000901', v_org, v_node_h, v_entry, v_path,
    extensions.st_length(v_path::extensions.geography), 'approved', now(), 'Ev yolu');
  v_path := extensions.st_setsrid(extensions.st_makeline(
    extensions.st_makepoint(v_lon + v_dlon, v_lat), extensions.st_makepoint(v_lon + 2 * v_dlon, v_lat)), 4326);
  insert into public.transit_edge (id, org_id, from_node, to_node, path, length_m, status, approved_at, name)
  values ('fd000000-0000-4000-8000-000000000902', v_org, v_entry, v_node_n, v_path,
    extensions.st_length(v_path::extensions.geography), 'approved', now(), 'Kuzey yolu');

  insert into public.service_request (id, org_id, parcel_id, service_type_id, number, status, season_year,
    preferred_window, terms_version, area_m2, area_source, quote_total_kurus, created_at, early_performance_requested)
  values (v_request, v_org, v_parcel, v_service, 'H-2026-940001', 'requested', extract(year from p_created_at)::integer,
    'asap', 'test', 500, 'boundary', 50000, p_created_at, false);

  return jsonb_build_object('org_id', v_org, 'robot_id', v_robot, 'request_id', v_request,
    'home_station_id', v_home, 'north_station_id', v_north, 'entry_node_id', v_entry, 'parcel_id', v_parcel,
    'home', jsonb_build_object('lat', v_lat, 'lon', v_lon),
    'cell', jsonb_build_object('lat', 39.0, 'lon', 39.0));
end;
$$;

revoke all on function testing.purge_station_network_sim() from public;
revoke all on function testing.seed_station_network_sim(uuid, timestamptz) from public;
grant execute on function testing.purge_station_network_sim() to service_role;
grant execute on function testing.seed_station_network_sim(uuid, timestamptz) to service_role;
