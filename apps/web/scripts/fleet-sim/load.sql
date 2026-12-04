-- Fleet sim loader (docs/superpowers/specs/2026-12-03-robot-aksam-donus-
-- design.md §3; docs/deployment.md › Filo planlayıcısı › Test projesinde
-- deneme): a synthetic org of its own, "Filo sim", on the hosted test project
-- (or the local stack): one station, robots with their Auth accounts, parcels
-- with approved boundaries and located trees around the station, and one open,
-- priced weed_mowing request per parcel with early performance ticked. The
-- planner switch is turned on for this org only. The other services follow in
-- the same transaction (sim.ts loadSim): supabase/sim/multi-service.sql, then
-- services.sql, which ends with the load's summary.
--
-- Run by `fleet-sim load` (apps/web/scripts/fleet-sim/cli.ts) through psql in
-- one transaction, after fleet_sim.parcels and fleet_sim.robots are set
-- (set_config). Safe to run again: what exists is kept, a missing piece is
-- added, a parcel without an open request gets a new one. Writes nothing
-- outside the org's rows and its own Auth users; no real owner, no personal
-- data. The robot accounts get a random password nobody knows: `fleet-sim run`
-- sets a new one for its own run.
--
-- The place is synthetic: square parcels on a deterministic spread within
-- ±0.015° of the station (one 0.1° forecast cell), so the test project's
-- weather-forecast job fetches a real forecast for it.

do $$
declare
  v_org constant uuid := 'f5000000-0000-4000-8000-000000000001';
  v_service constant uuid := 'f5000000-0000-4000-8000-000000000101';
  v_station constant uuid := 'f5000000-0000-4000-8000-000000000201';
  v_approver constant uuid := 'f5000000-0000-4000-8000-000000000501';
  v_station_staff constant uuid := 'f5000000-0000-4000-8000-000000000502';
  v_model constant uuid := '91600000-0000-4000-8000-000000000001';
  v_lat constant double precision := 37.2;
  v_lon constant double precision := 37.6;
  v_parcels constant integer := current_setting('fleet_sim.parcels')::integer;
  v_robots constant integer := current_setting('fleet_sim.robots')::integer;
  v_windows constant text[] := array['asap', 'within_2_weeks', 'within_month', 'flexible'];
  v_year constant integer := extract(year from now() at time zone 'Europe/Istanbul')::integer;
  v_kx constant double precision := 111320.0 * cos(radians(37.2));
  v_name text;
  v_user uuid;
  v_device uuid;
  v_robot uuid;
  v_parcel uuid;
  v_slot uuid;
  v_side double precision;
  v_area numeric;
  v_plat double precision;
  v_plon double precision;
  v_next integer;
  v_new_requests integer := 0;
  i integer;
  k integer;
begin
  if v_parcels not between 20 and 30 or v_robots not between 1 and 8 then
    raise exception 'fleet_sim: parcels 20..30 and robots 1..8';
  end if;
  select o.name into v_name from public.org o where o.id = v_org;
  if found and v_name <> 'Filo sim' then
    raise exception 'fleet_sim: org % exists under another name', v_org;
  end if;
  if private.is_demo_org(v_org) then
    raise exception 'fleet_sim: the sim org is a demo org';
  end if;

  insert into public.org (id, name, kind) values (v_org, 'Filo sim', 'service_provider')
  on conflict (id) do nothing;
  insert into public.service_type (id, org_id, code, name, description, operation_kind, season_start_month,
    season_start_day, season_end_month, season_end_day, recommend_from_weed_height, observation_max_age_days,
    sort_order)
  values (v_service, v_org, 'weed_mowing', 'Yabani ot biçme', 'Filo sim (sentetik)', 'mowing', 1, 1, 12, 31,
    'medium', 60, 10)
  on conflict (id) do nothing;
  insert into public.service_type_robot_model (org_id, service_type_id, robot_model_id, sort_order)
  select v_org, v_service, v_model, 10
  where not exists (select 1 from public.service_type_robot_model x
                    where x.service_type_id = v_service and x.robot_model_id = v_model);
  insert into public.station (id, org_id, name, location, charge_slots)
  values (v_station, v_org, 'Sim istasyonu', extensions.st_setsrid(extensions.st_makepoint(v_lon, v_lat), 4326), 2)
  on conflict (id) do nothing;
  update public.station set active = true where id = v_station and not active;

  -- Auth accounts: the boundaries' approver (no access to anything) and one
  -- per robot. Unusable random passwords; e-mails on a reserved domain.
  for i in 0 .. v_robots loop
    v_user := case when i = 0 then v_approver
      else ('f5000000-0000-4000-8000-0000000005' || lpad((10 + i)::text, 2, '0'))::uuid end;
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', v_user, 'authenticated', 'authenticated',
      case when i = 0 then 'fleet-sim-approver@fleet-sim.orchados.invalid'
        else 'fleet-sim-' || i || '@robots.orchados.invalid' end,
      extensions.crypt(gen_random_uuid()::text, extensions.gen_salt('bf')), now(),
      case when i = 0 then '{"provider": "email", "providers": ["email"], "fleet_sim": true}'::jsonb
        else '{"provider": "email", "providers": ["email"], "robot": true, "fleet_sim": true}'::jsonb end,
      '{}'::jsonb, now(), now(), '', '', '', '')
    on conflict (id) do nothing;
    insert into auth.identities (id, provider_id, user_id, identity_data, provider, last_sign_in_at, created_at,
      updated_at)
    select u.id, u.id::text, u.id,
      jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true), 'email', null, now(), now()
    from auth.users u
    where u.id = v_user
      and not exists (select 1 from auth.identities x where x.user_id = u.id and x.provider = 'email');
  end loop;

  -- The station staff identity of `fleet-sim run --prep-tanks auto`: records
  -- the day's spraying tanks through the ops screen's RPC
  -- (ops_record_spray_preparation). field_staff of this org only; no password
  -- anybody knows, never signs in (run impersonates it inside psql).
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change)
  values ('00000000-0000-0000-0000-000000000000', v_station_staff, 'authenticated', 'authenticated',
    'fleet-sim-station@fleet-sim.orchados.invalid',
    extensions.crypt(gen_random_uuid()::text, extensions.gen_salt('bf')), now(),
    '{"provider": "email", "providers": ["email"], "fleet_sim": true}'::jsonb, '{}'::jsonb, now(), now(),
    '', '', '', '')
  on conflict (id) do nothing;
  insert into auth.identities (id, provider_id, user_id, identity_data, provider, last_sign_in_at, created_at,
    updated_at)
  select u.id, u.id::text, u.id,
    jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true), 'email', null, now(), now()
  from auth.users u
  where u.id = v_station_staff
    and not exists (select 1 from auth.identities x where x.user_id = u.id and x.provider = 'email');
  insert into public.membership (org_id, user_id, role) values (v_org, v_station_staff, 'field_staff')
  on conflict (org_id, user_id, role) do nothing;

  for i in 1 .. v_robots loop
    v_user := ('f5000000-0000-4000-8000-0000000005' || lpad((10 + i)::text, 2, '0'))::uuid;
    v_device := ('f5000000-0000-4000-8000-0000000003' || lpad(i::text, 2, '0'))::uuid;
    v_robot := ('f5000000-0000-4000-8000-0000000004' || lpad(i::text, 2, '0'))::uuid;
    insert into public.device (id, org_id, kind, name, manufacturer, model, serial_number)
    values (v_device, v_org, 'robot', 'Sim robot ' || i, 'orchadOS', 'maraba_i', 'FLEET-SIM-' || i)
    on conflict (id) do nothing;
    insert into public.robot (id, org_id, device_id, robot_model_id, auth_user_id, name, home_station_id)
    values (v_robot, v_org, v_device, v_model, v_user, 'Sim robot ' || i, v_station)
    on conflict (id) do nothing;
    update public.robot set active = true, home_station_id = v_station
    where id = v_robot and org_id = v_org and (not active or home_station_id is distinct from v_station);
  end loop;

  select coalesce(max(substring(r.number from 8)::integer), 0) into v_next
  from public.service_request r
  where r.org_id = v_org and r.number like 'H-' || v_year || '-%';

  for i in 1 .. v_parcels loop
    v_parcel := ('f5000000-0000-4000-8000-0000001' || lpad(i::text, 5, '0'))::uuid;
    -- 400..2400 m², 0.15..1.7 km from the station, no two parcels overlapping
    -- (distinct latitudes at least 0.001° apart).
    v_area := 400 + ((i * 97) % 21) * 100;
    v_side := sqrt(v_area::double precision);
    v_plat := v_lat + (((i * 37) % 31) - 15) / 1000.0;
    v_plon := v_lon + (((i * 53) % 29) - 14) / 1000.0;
    if not exists (select 1 from public.parcel p where p.id = v_parcel) then
      insert into public.parcel (id, org_id, name, estimated_area_m2, status)
      values (v_parcel, v_org, 'Sim ' || i, v_area, 'active_monitoring');
      insert into public.boundary (org_id, parcel_id, version, geom, source, owner_approved_at, owner_approved_by)
      values (v_org, v_parcel, 1,
        extensions.st_setsrid(extensions.st_makeenvelope(
          v_plon - v_side / 2 / v_kx, v_plat - v_side / 2 / 111320.0,
          v_plon + v_side / 2 / v_kx, v_plat + v_side / 2 / 111320.0), 4326),
        'field_survey', now(), v_approver);
      -- Two rows of three trees, every one located.
      for k in 1 .. 6 loop
        v_slot := ('f5000000-0000-4000-8000-0000002' || lpad(i::text, 3, '0') || lpad(k::text, 2, '0'))::uuid;
        insert into public.slot (id, org_id, parcel_id, row_no, position_no, position, position_uncertainty_m)
        values (v_slot, v_org, v_parcel, 1 + (k - 1) / 3, 1 + (k - 1) % 3,
          extensions.st_setsrid(extensions.st_makepoint(
            v_plon + (((k - 1) % 3) - 1) * v_side / 3 / v_kx,
            v_plat + (case when k <= 3 then -1 else 1 end) * v_side / 4 / 111320.0), 4326), 0.05);
        insert into public.tree (org_id, parcel_id, slot_id, status) values (v_org, v_parcel, v_slot, 'active');
      end loop;
    end if;
    -- An open request per parcel; a done or cancelled one gets a successor.
    if not exists (
      select 1 from public.service_request r
      where r.parcel_id = v_parcel and r.service_type_id = v_service
        and r.status in ('pre_request', 'requested', 'scheduled')
    ) then
      v_next := v_next + 1;
      insert into public.service_request (org_id, parcel_id, service_type_id, number, status, season_year,
        preferred_window, terms_version, area_m2, area_source, quote_total_kurus, early_performance_requested)
      values (v_org, v_parcel, v_service, 'H-' || v_year || '-' || lpad(v_next::text, 6, '0'), 'requested',
        v_year, v_windows[1 + i % 4]::public.service_window, 'fleet-sim', v_area, 'boundary',
        (round(v_area * 25))::bigint, true);
      v_new_requests := v_new_requests + 1;
    end if;
  end loop;

  insert into public.fleet_planner_org (org_id, fleet_planner_enabled) values (v_org, true)
  on conflict (org_id) do update set fleet_planner_enabled = true, updated_at = now()
  where not public.fleet_planner_org.fleet_planner_enabled;

  perform set_config('fleet_sim.new_requests', v_new_requests::text, true);
end;
$$;
