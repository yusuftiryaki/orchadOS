-- Fleet sim, station network scenario (docs/superpowers/specs/2026-12-05-
-- istasyon-agi-design.md §10; docs/deployment.md › Test projesinde deneme):
-- `fleet-sim load --network` builds a synthetic org of its own, "Filo sim ağ",
-- on the hosted test project (or the local stack), apart from "Filo sim":
--
--   a strip of about 6 km running east along latitude 37.30 (synthetic, no
--   real parcel; one 0.1° forecast cell, 37.3/37.6): five stations every
--   1.5 km, west to east Batı, Orta batı, Depo (the depot: chemical storage
--   and a fill point), Orta doğu, Doğu (3, 3, 3, 2 and 2 charging places: a
--   robot's place at home is its own all day, the others take visitors); a trunk path with a junction every
--   250 m, approved, both ways, except a one-way pair (an eastbound and a
--   westbound lane) between km 3.50 and 3.75 and the taught path (imported
--   as robot recorded, ops_import_transit_route) between km 1.25 and Orta
--   batı; 40 parcels with approved boundaries, six located trees and an entry
--   point each, every entry joined to its junction by a short approved spur;
--   8 MARABA-I robots with homes spread over the stations (two at Batı, two
--   at Orta batı, two at the depot, one each at Orta doğu and Doğu), each with
--   its Auth account; one open priced weed_mowing request per parcel.
--
-- The work is concentrated in the east: 22 large parcels (4,000–5,800 m²,
-- asap) around Orta doğu and Doğu, 18 small ones (600–1,500 m², two weeks or
-- a month) spread over the rest, so the nightly plan leaves work unmet in the
-- east while robots in the west idle: a relocation proposal (§6.5).
--
-- The fixed rows (org, accounts, robots, stations, parcels, requests) are
-- written here directly with fixed ids; the network goes through package A's
-- ops functions as the sim's ops identity (an ops member of this org only;
-- no password anybody knows, never signs in): junctions and entry nodes
-- (ops_save_transit_node), paths (ops_save_transit_edge,
-- ops_import_transit_route, ops_approve_transit_edge) and the switch
-- (ops_set_station_network_enabled), so the paths pass the same rules as a
-- person's (ends within 3 m, at most 2,500 m, simple lines). The planner and
-- the station network are turned on for this org only.
--
-- Run by `fleet-sim load --network` (apps/web/scripts/fleet-sim/sim.ts
-- loadNetwork) through psql in one transaction. Safe to run again: what
-- exists is kept (paths and junctions by name), a missing piece is added, a
-- parcel without an open request gets a new one. Ends with the load's summary
-- (one JSON line).

do $$
declare
  v_org constant uuid := 'f6000000-0000-4000-8000-000000000001';
  v_service constant uuid := 'f6000000-0000-4000-8000-000000000101';
  v_approver constant uuid := 'f6000000-0000-4000-8000-000000000501';
  v_ops constant uuid := 'f6000000-0000-4000-8000-000000000502';
  v_model constant uuid := '91600000-0000-4000-8000-000000000001';
  v_lat0 constant double precision := 37.30;
  v_lon0 constant double precision := 37.556;
  v_kx constant double precision := 111320.0 * cos(radians(37.30));
  v_ky constant double precision := 111320.0;
  v_year constant integer := extract(year from now() at time zone 'Europe/Istanbul')::integer;
  -- Stations west to east (x metres from the strip's west end).
  v_station_names constant text[] := array['Batı', 'Orta batı', 'Depo', 'Orta doğu', 'Doğu'];
  v_station_x constant double precision[] := array[0, 1500, 3000, 4500, 6000];
  -- Charge slots: the west stations have one left beside their two
  -- residents (a robot's place at home is its own all day), so a long walk
  -- from the east finds a charging stop and a dock there.
  v_station_slots constant integer[] := array[3, 3, 3, 2, 2];
  -- Robot i's home (station number).
  v_homes constant integer[] := array[1, 1, 2, 2, 3, 3, 4, 5];
  -- Junctions with parcels: east (around Orta doğu and Doğu) and the rest.
  v_east_x constant double precision[] := array[4250, 4750, 5000, 5250, 5500, 5750];
  v_west_x constant double precision[] := array[250, 500, 750, 1000, 1250, 1750, 2000, 2250, 2500, 2750, 3250,
    3500, 3750, 4000];
  v_name text;
  v_user uuid;
  v_station uuid;
  v_parcel uuid;
  v_zone uuid;
  v_slot uuid;
  v_area numeric;
  v_side double precision;
  v_cx double precision;
  v_cy double precision;
  v_jx double precision;
  v_qx integer;
  v_qy integer;
  v_window text;
  v_next integer;
  v_new_requests integer := 0;
  i integer;
  k integer;
begin
  select o.name into v_name from public.org o where o.id = v_org;
  if found and v_name <> 'Filo sim ağ' then
    raise exception 'fleet_sim: org % exists under another name', v_org;
  end if;
  if private.is_demo_org(v_org) then
    raise exception 'fleet_sim: the network sim org is a demo org';
  end if;

  insert into public.org (id, name, kind) values (v_org, 'Filo sim ağ', 'service_provider')
  on conflict (id) do nothing;
  insert into public.service_type (id, org_id, code, name, description, operation_kind, season_start_month,
    season_start_day, season_end_month, season_end_day, recommend_from_weed_height, observation_max_age_days,
    sort_order)
  values (v_service, v_org, 'weed_mowing', 'Yabani ot biçme', 'Filo sim ağ (sentetik)', 'mowing', 1, 1, 12, 31,
    'medium', 60, 10)
  on conflict (id) do nothing;
  insert into public.service_type_robot_model (org_id, service_type_id, robot_model_id, sort_order)
  select v_org, v_service, v_model, 10
  where not exists (select 1 from public.service_type_robot_model x
                    where x.service_type_id = v_service and x.robot_model_id = v_model);

  -- Auth accounts: the boundaries' approver, the ops identity and one per
  -- robot. Unusable random passwords; e-mails on a reserved domain
  -- (fsnet-…: apart from the "Filo sim" accounts, fleet-sim-…).
  for i in -1 .. 8 loop
    v_user := case i when -1 then v_approver when 0 then v_ops
      else ('f6000000-0000-4000-8000-0000000005' || lpad((10 + i)::text, 2, '0'))::uuid end;
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', v_user, 'authenticated', 'authenticated',
      case i when -1 then 'fsnet-approver@fleet-sim.orchados.invalid' when 0 then 'fsnet-ops@fleet-sim.orchados.invalid'
        else 'fsnet-robot-' || i || '@robots.orchados.invalid' end,
      extensions.crypt(gen_random_uuid()::text, extensions.gen_salt('bf')), now(),
      case when i <= 0 then '{"provider": "email", "providers": ["email"], "fleet_sim": true}'::jsonb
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
  insert into public.membership (org_id, user_id, role) values (v_org, v_ops, 'ops')
  on conflict (org_id, user_id, role) do nothing;

  -- Stations (the station trigger adds each one's network node). The first
  -- 8 hex of the ids differ: the robot's name of a station is ST-<first 8>.
  for k in 1 .. 5 loop
    v_station := ('f610000' || k || '-0000-4000-8000-000000000201')::uuid;
    insert into public.station (id, org_id, name, location, charge_slots, kind, dock_heading_deg, chemical_storage,
      fill_point)
    values (v_station, v_org, v_station_names[k],
      extensions.st_setsrid(extensions.st_makepoint(v_lon0 + v_station_x[k] / v_kx, v_lat0), 4326),
      v_station_slots[k], case when k = 3 then 'depot' else 'charge' end, case when k <= 3 then 90 else 270 end,
      k = 3,
      case when k = 3 then extensions.st_setsrid(extensions.st_makepoint(v_lon0 + v_station_x[k] / v_kx,
        v_lat0 + 8 / v_ky), 4326) end)
    on conflict (id) do nothing;
    update public.station set active = true, charge_slots = v_station_slots[k]
    where id = v_station and (not active or charge_slots <> v_station_slots[k]);
  end loop;

  for i in 1 .. 8 loop
    v_station := ('f610000' || v_homes[i] || '-0000-4000-8000-000000000201')::uuid;
    insert into public.device (id, org_id, kind, name, manufacturer, model, serial_number)
    values (('f6000000-0000-4000-8000-0000000003' || lpad(i::text, 2, '0'))::uuid, v_org, 'robot',
      'Ağ robotu ' || i, 'orchadOS', 'maraba_i', 'FLEET-SIM-NET-' || i)
    on conflict (id) do nothing;
    insert into public.robot (id, org_id, device_id, robot_model_id, auth_user_id, name, home_station_id,
      current_station_id)
    values (('f6000000-0000-4000-8000-0000000004' || lpad(i::text, 2, '0'))::uuid, v_org,
      ('f6000000-0000-4000-8000-0000000003' || lpad(i::text, 2, '0'))::uuid, v_model,
      ('f6000000-0000-4000-8000-0000000005' || lpad((10 + i)::text, 2, '0'))::uuid, 'Ağ robotu ' || i,
      v_station, v_station)
    on conflict (id) do nothing;
    -- An inactive robot is turned on again; its home stays where the
    -- simulation (a relocation) moved it.
    update public.robot set active = true
    where id = ('f6000000-0000-4000-8000-0000000004' || lpad(i::text, 2, '0'))::uuid and not active;
  end loop;

  select coalesce(max(substring(r.number from 8)::integer), 0) into v_next
  from public.service_request r
  where r.org_id = v_org and r.number like 'H-' || v_year || '-%';

  -- Parcels: 1..22 east, 23..40 the rest. Each lies beside its junction in
  -- one of four places (north-east, north-west, south-east, south-west): its
  -- near edge 30 m off the trunk, 5 m clear of the junction; the entry point
  -- on the middle of the near edge.
  for i in 1 .. 40 loop
    v_parcel := ('f6000000-0000-4000-8000-0000001' || lpad(i::text, 5, '0'))::uuid;
    v_zone := ('f6000000-0000-4000-8000-0000003' || lpad(i::text, 5, '0'))::uuid;
    if i <= 22 then
      v_jx := v_east_x[1 + (i - 1) / 4];
      v_qx := case when (i - 1) % 2 = 0 then 1 else -1 end;
      v_qy := case when (i - 1) % 4 < 2 then 1 else -1 end;
      v_area := 4000 + ((i * 7) % 10) * 200;
      v_window := 'asap';
      v_name := 'Ağ doğu ' || lpad(i::text, 2, '0');
    else
      k := i - 22;
      v_jx := v_west_x[1 + (k - 1) % 14];
      v_qx := case when k <= 14 then 1 else -1 end;
      v_qy := case when k % 2 = 0 then 1 else -1 end;
      v_area := 600 + ((k * 3) % 10) * 100;
      v_window := case when k % 2 = 0 then 'within_2_weeks' else 'within_month' end;
      v_name := 'Ağ batı ' || lpad(k::text, 2, '0');
    end if;
    v_side := sqrt(v_area::double precision);
    v_cx := v_jx + v_qx * (5 + v_side / 2);
    v_cy := v_qy * (30 + v_side / 2);
    if not exists (select 1 from public.parcel p where p.id = v_parcel) then
      insert into public.parcel (id, org_id, name, estimated_area_m2, status)
      values (v_parcel, v_org, v_name, v_area, 'active_monitoring');
      insert into public.boundary (org_id, parcel_id, version, geom, source, owner_approved_at, owner_approved_by)
      values (v_org, v_parcel, 1,
        extensions.st_setsrid(extensions.st_makeenvelope(
          v_lon0 + (v_cx - v_side / 2) / v_kx, v_lat0 + (v_cy - v_side / 2) / v_ky,
          v_lon0 + (v_cx + v_side / 2) / v_kx, v_lat0 + (v_cy + v_side / 2) / v_ky), 4326),
        'field_survey', now(), v_approver);
      -- Two rows of three trees, every one located.
      for k in 1 .. 6 loop
        v_slot := ('f6000000-0000-4000-8000-0000002' || lpad(i::text, 3, '0') || lpad(k::text, 2, '0'))::uuid;
        insert into public.slot (id, org_id, parcel_id, row_no, position_no, position, position_uncertainty_m)
        values (v_slot, v_org, v_parcel, 1 + (k - 1) / 3, 1 + (k - 1) % 3,
          extensions.st_setsrid(extensions.st_makepoint(
            v_lon0 + (v_cx + (((k - 1) % 3) - 1) * v_side / 3) / v_kx,
            v_lat0 + (v_cy + (case when k <= 3 then -1 else 1 end) * v_side / 4) / v_ky), 4326), 0.05);
        insert into public.tree (org_id, parcel_id, slot_id, status) values (v_org, v_parcel, v_slot, 'active');
      end loop;
      insert into public.zone (id, org_id, parcel_id, kind, geom)
      values (v_zone, v_org, v_parcel, 'entry_point',
        extensions.st_setsrid(extensions.st_makepoint(v_lon0 + v_cx / v_kx, v_lat0 + v_qy * 30 / v_ky), 4326));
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
        v_year, v_window::public.service_window, 'fleet-sim', v_area, 'boundary',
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

-- The network, as the sim's ops identity (its JWT claims; auth.uid() is the
-- actor of every ops function and audit row).
do $$
begin
  perform set_config('request.jwt.claims',
    '{"sub": "f6000000-0000-4000-8000-000000000502", "role": "authenticated", "aud": "authenticated"}', true);
end;
$$;

do $$
declare
  v_org constant uuid := 'f6000000-0000-4000-8000-000000000001';
  v_lat0 constant double precision := 37.30;
  v_lon0 constant double precision := 37.556;
  v_kx constant double precision := 111320.0 * cos(radians(37.30));
  v_ky constant double precision := 111320.0;
  v_station_x constant double precision[] := array[0, 1500, 3000, 4500, 6000];
  v_nodes uuid[] := '{}';
  v_xs double precision[] := '{}';
  v_node uuid;
  v_edge uuid;
  v_coords jsonb;
  v_entry record;
  v_x double precision;
  v_new_edges integer := 0;
  i integer;
  k integer;
begin
  -- Trunk nodes west to east: the stations' nodes and a junction every 250 m
  -- between them.
  for i in 0 .. 24 loop
    v_x := i * 250;
    if v_x = any (v_station_x) then
      select n.id into v_node from public.transit_node n
      where n.org_id = v_org and n.kind = 'station'
        and n.station_id = ('f610000' || (array_position(v_station_x, v_x)) || '-0000-4000-8000-000000000201')::uuid;
    else
      select n.id into v_node from public.transit_node n
      where n.org_id = v_org and n.kind = 'junction' and n.name = 'Kavşak ' || lpad(v_x::integer::text, 4, '0');
      if v_node is null then
        v_node := public.ops_save_transit_node(null, v_org, 'junction', 'Kavşak ' || lpad(v_x::integer::text, 4, '0'),
          v_lat0, v_lon0 + v_x / v_kx);
      end if;
    end if;
    v_nodes := v_nodes || v_node;
    v_xs := v_xs || v_x;
  end loop;

  -- The trunk's paths, each 250 m: drawn and both ways, but the taught path
  -- (1250 -> Orta batı) and the one-way pair (3500 <-> 3750).
  for i in 1 .. 24 loop
    if v_xs[i] = 1250 then
      -- Recorded by a robot (a maraba site file's route): a point every 5 m,
      -- a few decimetres of wobble, its ends on the nodes.
      if not exists (select 1 from public.transit_edge e where e.org_id = v_org and e.name = 'Öğretilen yol'
                     and e.status in ('draft', 'approved')) then
        select jsonb_agg(jsonb_build_array(v_lon0 + (1250 + s * 5) / v_kx,
                 v_lat0 + (case when s in (0, 50) then 0 else 0.4 * sin(s * 0.7) end) / v_ky) order by s)
        into v_coords from generate_series(0, 50) s;
        v_edge := public.ops_import_transit_route(v_org,
          jsonb_build_object('type', 'Feature', 'properties', jsonb_build_object('name', 'Öğretilen yol'),
            'geometry', jsonb_build_object('type', 'LineString', 'coordinates', v_coords)),
          null, true, 'Filo sim ağ: robotla kaydedildi (sentetik)');
        v_new_edges := v_new_edges + 1;
      end if;
      continue;
    end if;
    if v_xs[i] = 3500 then
      -- Eastbound on the north lane, westbound on the south lane.
      for k in 1 .. 2 loop
        if not exists (select 1 from public.transit_edge e where e.org_id = v_org
                       and e.name = case k when 1 then 'Tek yön doğuya' else 'Tek yön batıya' end
                       and e.status in ('draft', 'approved')) then
          select jsonb_agg(jsonb_build_array(v_lon0 + p.x / v_kx, v_lat0 + p.y / v_ky) order by p.o)
          into v_coords
          from (values (1, 3500.0, 0.0), (2, 3550.0, 12.0), (3, 3700.0, 12.0), (4, 3750.0, 0.0)) p(o, x, y)
          where k = 1;
          if k = 2 then
            select jsonb_agg(jsonb_build_array(v_lon0 + p.x / v_kx, v_lat0 + p.y / v_ky) order by p.o)
            into v_coords
            from (values (1, 3750.0, 0.0), (2, 3700.0, -12.0), (3, 3550.0, -12.0), (4, 3500.0, 0.0)) p(o, x, y);
          end if;
          perform public.ops_save_transit_edge(null, v_org,
            case k when 1 then v_nodes[i] else v_nodes[i + 1] end,
            case k when 1 then v_nodes[i + 1] else v_nodes[i] end,
            jsonb_build_object('type', 'LineString', 'coordinates', v_coords), false,
            case k when 1 then 'Tek yön doğuya' else 'Tek yön batıya' end);
          v_new_edges := v_new_edges + 1;
        end if;
      end loop;
      continue;
    end if;
    if not exists (select 1 from public.transit_edge e where e.org_id = v_org
                   and e.name = 'Ana yol ' || lpad(v_xs[i]::integer::text, 4, '0') || '-'
                     || lpad(v_xs[i + 1]::integer::text, 4, '0')
                   and e.status in ('draft', 'approved')) then
      perform public.ops_save_transit_edge(null, v_org, v_nodes[i], v_nodes[i + 1],
        jsonb_build_object('type', 'LineString', 'coordinates', jsonb_build_array(
          jsonb_build_array(v_lon0 + v_xs[i] / v_kx, v_lat0), jsonb_build_array(v_lon0 + v_xs[i + 1] / v_kx, v_lat0))),
        true, 'Ana yol ' || lpad(v_xs[i]::integer::text, 4, '0') || '-' || lpad(v_xs[i + 1]::integer::text, 4, '0'));
      v_new_edges := v_new_edges + 1;
    end if;
  end loop;

  -- Every parcel's entry: its node, and a spur from its junction (the trunk
  -- node at the same x as the parcel's junction).
  for v_entry in
    select p.id as parcel_id, p.name, z.id as zone_id, z.geom,
      round(((extensions.st_x(z.geom) - v_lon0) * v_kx / 250)::numeric)::integer as j
    from public.parcel p
    join public.zone z on z.parcel_id = p.id and z.kind = 'entry_point'
    where p.org_id = v_org
    order by p.name
  loop
    v_node := public.ops_save_transit_node(null, v_org, 'parcel_entry', null, null, null, v_entry.zone_id);
    if not exists (select 1 from public.transit_edge e where e.org_id = v_org and e.name = 'Giriş ' || v_entry.name
                   and e.status in ('draft', 'approved')) then
      perform public.ops_save_transit_edge(null, v_org, v_nodes[v_entry.j + 1], v_node,
        jsonb_build_object('type', 'LineString', 'coordinates', jsonb_build_array(
          jsonb_build_array(v_lon0 + v_xs[v_entry.j + 1] / v_kx, v_lat0),
          jsonb_build_array(extensions.st_x(v_entry.geom), extensions.st_y(v_entry.geom)))),
        true, 'Giriş ' || v_entry.name);
      v_new_edges := v_new_edges + 1;
    end if;
  end loop;

  -- Approve every draft (the rules again, against the nodes' places).
  for v_edge in
    select e.id from public.transit_edge e where e.org_id = v_org and e.status = 'draft' order by e.name
  loop
    perform public.ops_approve_transit_edge(v_edge);
  end loop;

  if not private.station_network_enabled(v_org) then
    perform public.ops_set_station_network_enabled(v_org, true);
  end if;
  perform set_config('fleet_sim.new_edges', v_new_edges::text, true);
end;
$$;

do $$ begin perform set_config('request.jwt.claims', '', true); end; $$;

select json_build_object(
  'org_id', 'f6000000-0000-4000-8000-000000000001',
  'stations', (select count(*) from public.station s
               where s.org_id = 'f6000000-0000-4000-8000-000000000001' and s.active),
  'depots', (select count(*) from public.station s
             where s.org_id = 'f6000000-0000-4000-8000-000000000001' and s.active and s.kind = 'depot'),
  'charge_slots', (select sum(s.charge_slots) from public.station s
                   where s.org_id = 'f6000000-0000-4000-8000-000000000001' and s.active),
  'junctions', (select count(*) from public.transit_node n
                where n.org_id = 'f6000000-0000-4000-8000-000000000001' and n.kind = 'junction' and n.active),
  'entries', (select count(*) from public.transit_node n
              where n.org_id = 'f6000000-0000-4000-8000-000000000001' and n.kind = 'parcel_entry' and n.active),
  'paths', (select count(*) from public.transit_edge e
            where e.org_id = 'f6000000-0000-4000-8000-000000000001' and e.status = 'approved'),
  'one_way', (select count(*) from public.transit_edge e
              where e.org_id = 'f6000000-0000-4000-8000-000000000001' and e.status = 'approved'
                and not e.bidirectional),
  'taught', (select count(*) from public.transit_edge e
             where e.org_id = 'f6000000-0000-4000-8000-000000000001' and e.status = 'approved'
               and e.source = 'taught'),
  'network_km', (select round((sum(e.length_m) / 1000)::numeric, 2) from public.transit_edge e
                 where e.org_id = 'f6000000-0000-4000-8000-000000000001' and e.status = 'approved'),
  'new_paths', current_setting('fleet_sim.new_edges')::integer,
  'parcels', (select count(*) from public.parcel where org_id = 'f6000000-0000-4000-8000-000000000001'),
  'robots', (select count(*) from public.robot where org_id = 'f6000000-0000-4000-8000-000000000001' and active),
  'homes', (select coalesce(json_object_agg(x.name, x.n), '{}'::json) from (
              select s.name, count(*) as n from public.robot rb join public.station s on s.id = rb.home_station_id
              where rb.org_id = 'f6000000-0000-4000-8000-000000000001' and rb.active group by s.name) x),
  'new_requests', current_setting('fleet_sim.new_requests')::integer,
  'open_requests', (select count(*) from public.service_request
                    where org_id = 'f6000000-0000-4000-8000-000000000001'
                      and status in ('requested', 'scheduled')),
  'planner_enabled', private.fleet_planner_enabled('f6000000-0000-4000-8000-000000000001'),
  'network_enabled', private.station_network_enabled('f6000000-0000-4000-8000-000000000001')
);
