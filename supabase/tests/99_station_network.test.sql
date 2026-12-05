-- Station network, package A (docs/veri-modeli.md "İstasyon ağı";
-- docs/superpowers/specs/2026-12-05-istasyon-agi-design.md §5, §11): tables,
-- row level security and grants, demo guards, the org switch, station kind and
-- heading (and clearing a fill point), the network's nodes and paths with their
-- rules and error codes, approval and retirement, importing a taught route,
-- state.dock -> current_station_id, relocations and their arrival trigger,
-- plan legs, transit missions and the new warning codes.
-- Seed: org b0..01, owner a0..01, viewer a0..02, field_staff a0..03, ops
-- a0..05, robot user a0..07 (robot 92..01). One transaction.
begin;
create extension if not exists pgtap with schema extensions;
select plan(105);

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
grant select, insert, update on ids to authenticated, service_role;
create function pg_temp.id(p_k text) returns uuid language sql stable as $$ select v from ids where k = p_k $$;
-- A GeoJSON LineString through [lon, lat] pairs.
create function pg_temp.line(variadic p double precision[]) returns jsonb language sql immutable
as $$ select jsonb_build_object('type', 'LineString', 'coordinates',
  (select jsonb_agg(jsonb_build_array(p[i], p[i + 1]) order by i) from generate_series(1, array_length(p, 1), 2) i)) $$;
create function pg_temp.robot_state(p_seq integer, p_dock text) returns void language sql
as $$
  insert into public.robot_state (robot_id, org_id, seq, mission_state, state, reported_at)
  values ('92000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', p_seq, 'idle',
    jsonb_build_object('dock', p_dock), now())
  on conflict (robot_id) do update set seq = excluded.seq, state = excluded.state
$$;
grant execute on all functions in schema pg_temp to authenticated, service_role;

-- Fixture (postgres): a parcel with an entry point 300 m north of the station,
-- another org with a station.
insert into ids values ('p1', 'e9900000-0000-4000-8000-0000000000a1'), ('z1', 'e9900000-0000-4000-8000-0000000000b1'),
  ('z2', 'e9900000-0000-4000-8000-0000000000b2'), ('org2', 'e9900000-0000-4000-8000-0000000000c1');
insert into public.parcel (id, org_id, name, estimated_area_m2)
values (pg_temp.id('p1'), 'b0000000-0000-4000-8000-000000000001', 'Ağ bahçesi', 1500);
insert into public.zone (id, org_id, parcel_id, kind, geom) values
  (pg_temp.id('z1'), 'b0000000-0000-4000-8000-000000000001', pg_temp.id('p1'), 'entry_point',
   extensions.st_setsrid(extensions.st_makepoint(37.38, 37.063), 4326)),
  (pg_temp.id('z2'), 'b0000000-0000-4000-8000-000000000001', pg_temp.id('p1'), 'no_go',
   extensions.st_setsrid(extensions.st_makeenvelope(37.381, 37.063, 37.3812, 37.0632), 4326));
insert into public.org (id, name) values (pg_temp.id('org2'), 'Ağ testi diğer org');
insert into public.station (org_id, name, location, charge_slots)
values (pg_temp.id('org2'), 'Başka istasyon', extensions.st_setsrid(extensions.st_makepoint(37.5, 37.2), 4326), 1);

-- ---------------------------------------------------------------------------
-- 1. Tables, guards, grants
-- ---------------------------------------------------------------------------

select ok((select bool_and(c.relrowsecurity) from pg_class c
  where c.oid in ('public.transit_node'::regclass, 'public.transit_edge'::regclass,
    'public.robot_relocation'::regclass, 'public.plan_leg'::regclass)), 'tables_rls: row level security on');
select is((select count(*)::int from pg_trigger t where t.tgname = 'zz_demo_read_only'
  and t.tgrelid in ('public.transit_node'::regclass, 'public.transit_edge'::regclass,
    'public.robot_relocation'::regclass, 'public.plan_leg'::regclass)), 4, 'demo_guard: every new table');
select ok(not has_table_privilege('authenticated', 'public.transit_edge', 'insert')
  and not has_table_privilege('authenticated', 'public.transit_node', 'update')
  and not has_table_privilege('authenticated', 'public.robot_relocation', 'insert')
  and not has_table_privilege('authenticated', 'public.plan_leg', 'delete'), 'grants: no direct writes');
select ok(not has_function_privilege('authenticated', 'private.robot_state_dock()', 'execute')
  and not has_function_privilege('anon', 'public.ops_save_transit_edge(uuid, uuid, uuid, uuid, jsonb, boolean, text, text, text)', 'execute')
  and has_function_privilege('authenticated', 'public.ops_approve_transit_edge(uuid)', 'execute'),
  'grants: ops functions for signed-in users only, helpers private');
select is((select count(*)::int from cron.job where jobname = 'relocation-expiry' and schedule = '17 * * * *'), 1,
  'cron: relocation-expiry hourly');

-- ---------------------------------------------------------------------------
-- 2. The switch
-- ---------------------------------------------------------------------------

select ok(not private.station_network_enabled('b0000000-0000-4000-8000-000000000001'), 'switch: off by default');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select is(pg_temp.error_of($$ select public.ops_set_station_network_enabled('b0000000-0000-4000-8000-000000000001', true) $$),
  'P0001 invalid_status / planner_disabled', 'switch: only with the planner on');
select public.ops_set_fleet_planner_enabled('b0000000-0000-4000-8000-000000000001', true);
select pg_temp.as_user('a0000000-0000-4000-8000-000000000003');
select is(pg_temp.error_of($$ select public.ops_set_station_network_enabled('b0000000-0000-4000-8000-000000000001', true) $$),
  '42501 forbidden', 'switch: not field staff');
select pg_temp.as_demo('a0000000-0000-4000-8000-000000000005');
select is(pg_temp.error_of($$ select public.ops_set_station_network_enabled('b0000000-0000-4000-8000-000000000001', true) $$),
  '42501 demo_read_only', 'switch: never for a demo visitor');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select public.ops_set_station_network_enabled('b0000000-0000-4000-8000-000000000001', true);
select ok(private.station_network_enabled('b0000000-0000-4000-8000-000000000001'), 'switch: ops turns it on');
select is((select count(*)::int from public.audit_event where action = 'station_network.enable'), 1, 'switch: audited');
select public.ops_set_fleet_planner_enabled('b0000000-0000-4000-8000-000000000001', false);
select ok(not private.station_network_enabled('b0000000-0000-4000-8000-000000000001'),
  'switch: off with the planner off');
select public.ops_set_fleet_planner_enabled('b0000000-0000-4000-8000-000000000001', true);

-- ---------------------------------------------------------------------------
-- 3. Stations: kind, heading, fill point; the station's node
-- ---------------------------------------------------------------------------

insert into ids select 'st', public.ops_save_station(null, 'b0000000-0000-4000-8000-000000000001', 'Kuzey',
  37.06, 37.38, 2, p_kind => 'charge', p_dock_heading_deg => 90);
select is((select kind || '/' || dock_heading_deg from public.station where id = pg_temp.id('st')), 'charge/90',
  'station: kind and heading');
select is((select count(*)::int from public.transit_node where station_id = pg_temp.id('st') and kind = 'station'), 1,
  'station_node: made with the station');
select is(pg_temp.error_of(format($$ select public.ops_save_station(%L, 'b0000000-0000-4000-8000-000000000001', 'Kuzey',
  37.06, 37.38, 2, p_chemical_storage => true, p_kind => 'charge') $$, pg_temp.id('st'))),
  '22023 invalid_input / kind', 'station: storage only at a depot');
select is(pg_temp.error_of(format($$ select public.ops_save_station(%L, 'b0000000-0000-4000-8000-000000000001', 'Kuzey',
  37.06, 37.38, 2, p_dock_heading_deg => 360) $$, pg_temp.id('st'))),
  '22023 invalid_input / dock_heading', 'station: heading 0 ≤ x < 360');
insert into ids select 'depot', public.ops_save_station(null, 'b0000000-0000-4000-8000-000000000001', 'Depo',
  37.0605, 37.379, 3, p_chemical_storage => true, p_fill_lat => 37.0606, p_fill_lon => 37.379);
select is((select kind from public.station where id = pg_temp.id('depot')), 'depot',
  'station: storage without a kind makes a depot (old callers)');
select throws_ok(format($$ update public.station set kind = 'charge' where id = %L $$, pg_temp.id('depot')),
  '23514', null, 'station_check: storage and a fill point only at a depot');
select public.ops_save_station(pg_temp.id('depot'), 'b0000000-0000-4000-8000-000000000001', 'Depo',
  37.0605, 37.379, 3);
select ok((select fill_point is not null and dock_heading_deg is null from public.station where id = pg_temp.id('depot')),
  'station: an edit without fill point or heading keeps them');
select public.ops_save_station(pg_temp.id('depot'), 'b0000000-0000-4000-8000-000000000001', 'Depo',
  37.0605, 37.379, 3, p_clear_fill_point => true);
select is((select fill_point from public.station where id = pg_temp.id('depot')), null,
  'station: the fill point can be cleared');
select is(pg_temp.error_of(format($$ select public.ops_save_station(%L, 'b0000000-0000-4000-8000-000000000001', 'Depo',
  37.0605, 37.379, 3, p_fill_lat => 37.06, p_fill_lon => 37.38, p_clear_fill_point => true) $$, pg_temp.id('depot'))),
  '22023 invalid_input / fill_point', 'station: a fill point and clearing it are not both given');
select public.ops_save_station(pg_temp.id('depot'), 'b0000000-0000-4000-8000-000000000001', 'Depo',
  37.0605, 37.379, 3, p_active => false);
select is((select active from public.transit_node where station_id = pg_temp.id('depot')), false,
  'station_node: follows the station''s active flag');
select public.ops_save_station(pg_temp.id('depot'), 'b0000000-0000-4000-8000-000000000001', 'Depo',
  37.0605, 37.379, 3, p_active => true);

-- ---------------------------------------------------------------------------
-- 4. Nodes
-- ---------------------------------------------------------------------------

insert into ids select 'nst', id from public.transit_node where station_id = pg_temp.id('st');
insert into ids select 'ndepot', id from public.transit_node where station_id = pg_temp.id('depot');
select is(pg_temp.error_of($$ select public.ops_save_transit_node(null, 'b0000000-0000-4000-8000-000000000001',
  'junction', null, 37.061, 37.38) $$), '22023 invalid_input / name', 'junction: a name');
select is(pg_temp.error_of($$ select public.ops_save_transit_node(null, 'b0000000-0000-4000-8000-000000000001',
  'station', 'X', 37.061, 37.38) $$), '22023 invalid_input / kind', 'node: a station''s node only by its station');
insert into ids select 'j', public.ops_save_transit_node(null, 'b0000000-0000-4000-8000-000000000001', 'junction',
  'Çeşme kavşağı', 37.061, 37.38);
select is(pg_temp.error_of(format($$ select public.ops_save_transit_node(null, 'b0000000-0000-4000-8000-000000000001',
  'parcel_entry', p_zone_id => %L) $$, pg_temp.id('z2'))), '22023 invalid_input / zone',
  'entry: only an entry_point zone');
insert into ids select 'ne', public.ops_save_transit_node(null, 'b0000000-0000-4000-8000-000000000001', 'parcel_entry',
  p_zone_id => pg_temp.id('z1'));
select is(public.ops_save_transit_node(null, 'b0000000-0000-4000-8000-000000000001', 'parcel_entry',
  p_zone_id => pg_temp.id('z1')), pg_temp.id('ne'), 'entry: one node per zone (the existing one again)');
select is((select parcel_id from public.transit_node where id = pg_temp.id('ne')), pg_temp.id('p1'),
  'entry: the zone''s parcel');
select ok((select extensions.st_equals(location, extensions.st_setsrid(extensions.st_makepoint(37.38, 37.063), 4326))
  from public.transit_node_point where id = pg_temp.id('ne')), 'node_point: an entry reads the zone''s place');
select ok((select extensions.st_equals(location, extensions.st_setsrid(extensions.st_makepoint(37.38, 37.06), 4326))
  and name = 'Kuzey' from public.transit_node_point where id = pg_temp.id('nst')),
  'node_point: a station node reads the station''s place and name');
select throws_ok($$ insert into public.transit_node (org_id, kind, location) values
  ('b0000000-0000-4000-8000-000000000001', 'station', extensions.st_setsrid(extensions.st_makepoint(37.38, 37.06), 4326)) $$,
  '23514', null, 'node_check: kind and ids agree');
select throws_ok(format($$ insert into public.transit_node (org_id, kind, station_id) values
  ('b0000000-0000-4000-8000-000000000001', 'station', %L) $$, pg_temp.id('st')), '23505', null,
  'node_unique: one node per station');

-- ---------------------------------------------------------------------------
-- 5. Paths: rules and error codes
-- ---------------------------------------------------------------------------

select is(pg_temp.error_of(format($$ select public.ops_save_transit_edge(null, 'b0000000-0000-4000-8000-000000000001',
  %L, %L, pg_temp.line(37.38, 37.06, 37.38, 37.0612)) $$, pg_temp.id('nst'), pg_temp.id('j'))),
  '22023 edge_endpoint_far / to', 'edge: the end within 3 m of the node');
select is(pg_temp.error_of(format($$ select public.ops_save_transit_edge(null, 'b0000000-0000-4000-8000-000000000001',
  %L, %L, pg_temp.line(37.3801, 37.06, 37.38, 37.061)) $$, pg_temp.id('nst'), pg_temp.id('j'))),
  '22023 edge_endpoint_far / from', 'edge: the start within 3 m of the node');
select is(pg_temp.error_of(format($$ select public.ops_save_transit_edge(null, 'b0000000-0000-4000-8000-000000000001',
  %L, %L, '{"type": "LineString", "coordinates": [[37.38, 37.06]]}') $$, pg_temp.id('nst'), pg_temp.id('j'))),
  '22023 invalid_input / path', 'edge: at least two points');
select is(pg_temp.error_of(format($$ select public.ops_save_transit_edge(null, 'b0000000-0000-4000-8000-000000000001',
  %L, %L, pg_temp.line(37.38, 37.06, 37.38, 37.06)) $$, pg_temp.id('nst'), pg_temp.id('nst'))),
  '22023 invalid_input / same_node', 'edge: two different nodes');
select is(pg_temp.error_of(format($$ select public.ops_save_transit_edge(null, 'b0000000-0000-4000-8000-000000000001',
  %L, %L, pg_temp.line(37.38, 37.06, 37.381, 37.0605, 37.381, 37.0603, 37.3795, 37.0603, 37.38, 37.061)) $$,
  pg_temp.id('nst'), pg_temp.id('j'))), '22023 invalid_input / self_intersecting', 'edge: does not cross itself');
-- 37.06 -> 37.0835 is ~2.6 km north.
insert into ids select 'jfar', public.ops_save_transit_node(null, 'b0000000-0000-4000-8000-000000000001', 'junction',
  'Uzak', 37.0835, 37.38);
select matches(pg_temp.error_of(format($$ select public.ops_save_transit_edge(null, 'b0000000-0000-4000-8000-000000000001',
  %L, %L, pg_temp.line(37.38, 37.06, 37.38, 37.0835)) $$, pg_temp.id('nst'), pg_temp.id('jfar'))),
  '^22023 edge_too_long / 26[0-9]{2}$', 'edge: at most 2 500 m (detail: the metres)');
select is(pg_temp.error_of(format($$ select public.ops_save_transit_edge(null, 'b0000000-0000-4000-8000-000000000001',
  %L, %L, pg_temp.line(37.38, 37.06, 37.38, 37.061)) $$, pg_temp.id('nst'),
  (select n.id from public.transit_node n where n.org_id = pg_temp.id('org2')))),
  '22023 invalid_input / to_node', 'edge: nodes of the org');
insert into ids select 'e1', public.ops_save_transit_edge(null, 'b0000000-0000-4000-8000-000000000001',
  pg_temp.id('nst'), pg_temp.id('j'), pg_temp.line(37.38, 37.06, 37.38005, 37.0605, 37.38, 37.061),
  p_name => 'Kuzey yolu');
select ok((select status = 'draft' and source = 'drawn' and length_m between 110 and 115 from public.transit_edge
  where id = pg_temp.id('e1')), 'edge: a drawn draft with its geographic length');
select throws_ok(format($$ update public.transit_edge set length_m = 3000 where id = %L $$, pg_temp.id('e1')),
  '23514', null, 'edge_check: length at most 2 500 m');
select public.ops_save_transit_edge(pg_temp.id('e1'), 'b0000000-0000-4000-8000-000000000001',
  pg_temp.id('nst'), pg_temp.id('j'), pg_temp.line(37.38, 37.06, 37.38, 37.061), p_name => 'Kuzey yolu');
select is((select count(*)::int from public.transit_edge where org_id = 'b0000000-0000-4000-8000-000000000001'), 1,
  'edge: a draft is edited in place');

-- Approval.
select pg_temp.as_user('a0000000-0000-4000-8000-000000000003');
select is(pg_temp.error_of(format('select public.ops_approve_transit_edge(%L)', pg_temp.id('e1'))),
  '42501 forbidden', 'approve: not field staff');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select public.ops_approve_transit_edge(pg_temp.id('e1'));
select ok((select status = 'approved' and approved_by = 'a0000000-0000-4000-8000-000000000005'
  from public.transit_edge where id = pg_temp.id('e1')), 'approve: approved by ops');
select is(pg_temp.error_of(format('select public.ops_approve_transit_edge(%L)', pg_temp.id('e1'))),
  'P0001 invalid_status / approved', 'approve: only a draft');
select is((select count(*)::int from public.audit_event where entity_type = 'transit_edge'), 3,
  'edge: audited (create, update, approve)');
-- A node with a path cannot move away from it.
select is(pg_temp.error_of(format($$ select public.ops_save_transit_node(%L, 'b0000000-0000-4000-8000-000000000001',
  'junction', 'Çeşme kavşağı', 37.0612, 37.38) $$, pg_temp.id('j'))), 'P0001 node_in_use / moved',
  'node: does not move away from its paths');
select is(pg_temp.error_of(format($$ select public.ops_save_station(%L, 'b0000000-0000-4000-8000-000000000001', 'Kuzey',
  37.0601, 37.38, 2) $$, pg_temp.id('st'))), 'P0001 node_in_use / moved',
  'station: does not move away from its paths');

-- Editing an approved path: a new draft that retires it when approved.
insert into ids select 'e2', public.ops_save_transit_edge(pg_temp.id('e1'), 'b0000000-0000-4000-8000-000000000001',
  pg_temp.id('nst'), pg_temp.id('j'), pg_temp.line(37.38, 37.06, 37.38002, 37.0605, 37.38, 37.061));
select ok(pg_temp.id('e2') <> pg_temp.id('e1') and (select replaces_id = pg_temp.id('e1') and status = 'draft'
  from public.transit_edge where id = pg_temp.id('e2')), 'edit_approved: a new draft replacing it');
select is((select status from public.transit_edge where id = pg_temp.id('e1')), 'approved',
  'edit_approved: the approved path is unchanged meanwhile');
select public.ops_approve_transit_edge(pg_temp.id('e2'));
select is((select status from public.transit_edge where id = pg_temp.id('e1')), 'retired',
  'edit_approved: approving the draft retires the old path');
select public.ops_retire_transit_edge(pg_temp.id('e2'));
select is((select status from public.transit_edge where id = pg_temp.id('e2')), 'retired', 'retire: a path');
select is(pg_temp.error_of(format('select public.ops_retire_transit_edge(%L)', pg_temp.id('e2'))),
  'P0001 invalid_status / retired', 'retire: once');

-- Import a taught route: the ends sit on the nearest nodes within 3 m.
insert into ids select 'e3', public.ops_import_transit_route('b0000000-0000-4000-8000-000000000001',
  jsonb_build_object('type', 'Feature', 'properties', jsonb_build_object('name', 'kayit_1'),
    'geometry', pg_temp.line(37.380005, 37.06101, 37.38001, 37.062, 37.38, 37.06299)));
select ok((select source = 'taught' and status = 'draft' and from_node = pg_temp.id('j') and to_node = pg_temp.id('ne')
  and name = 'kayit_1' from public.transit_edge where id = pg_temp.id('e3')),
  'import: a taught draft between the nearest nodes');
select is(pg_temp.error_of($$ select public.ops_import_transit_route('b0000000-0000-4000-8000-000000000001',
  pg_temp.line(37.39, 37.07, 37.391, 37.071)) $$), '22023 edge_endpoint_far / from',
  'import: an end without a node within 3 m');

-- ---------------------------------------------------------------------------
-- 6. Reading
-- ---------------------------------------------------------------------------

select pg_temp.as_user('a0000000-0000-4000-8000-000000000003');
set local role authenticated;
select ok((select count(*)::int from public.transit_edge) = 3 and (select count(*)::int from public.transit_node) = 5,
  'read: field staff see the network');
select is(pg_temp.error_of(format('update public.transit_edge set name = %L', 'x')), '42501 permission denied for table transit_edge',
  'read: field staff cannot write');
reset role;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
set local role authenticated;
select is((select count(*)::int from public.transit_node) + (select count(*)::int from public.transit_edge)
  + (select count(*)::int from public.transit_node_point) + (select count(*)::int from public.robot_relocation)
  + (select count(*)::int from public.plan_leg), 0, 'read: the owner sees nothing of the network');
reset role;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000002');
set local role authenticated;
select is((select count(*)::int from public.transit_node) + (select count(*)::int from public.transit_edge), 0,
  'read: the viewer sees nothing of the network');
reset role;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
select is((select count(*)::int from public.transit_node where org_id = pg_temp.id('org2')), 0,
  'read: another org''s network is not seen');
reset role;
select pg_temp.as_demo('a0000000-0000-4000-8000-000000000005');
select is(pg_temp.error_of(format('select public.ops_retire_transit_edge(%L)', pg_temp.id('e3'))),
  '42501 demo_read_only', 'demo: no network writes');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');

-- ---------------------------------------------------------------------------
-- 7. The robot's current station (state.dock)
-- ---------------------------------------------------------------------------

select public.ops_set_robot_home_station('92000000-0000-4000-8000-000000000001', pg_temp.id('st'));
select pg_temp.robot_state(1, private.station_dock_name(pg_temp.id('depot')));
select is((select current_station_id from public.robot where id = '92000000-0000-4000-8000-000000000001'),
  pg_temp.id('depot'), 'dock: state.dock ST-… sets the current station');
select pg_temp.robot_state(2, null);
select is((select current_station_id from public.robot where id = '92000000-0000-4000-8000-000000000001'),
  pg_temp.id('depot'), 'dock: a null dock keeps the last station');
select pg_temp.robot_state(3, 'ST-ffffffff');
select is((select current_station_id from public.robot where id = '92000000-0000-4000-8000-000000000001'),
  pg_temp.id('depot'), 'dock: an unknown name changes nothing');
select is(pg_temp.error_of(format($$ select public.ops_set_robot_current_station('92000000-0000-4000-8000-000000000001',
  %L) $$, (select id from public.station where org_id = pg_temp.id('org2')))), '22023 invalid_input / station',
  'current_station: a station of the robot''s org');
select public.ops_set_robot_current_station('92000000-0000-4000-8000-000000000001', pg_temp.id('st'));
select ok((select current_station_id = pg_temp.id('st') from public.robot where id = '92000000-0000-4000-8000-000000000001')
  and exists (select 1 from public.audit_event where action = 'robot.current_station'),
  'current_station: ops marks it (audited)');

-- ---------------------------------------------------------------------------
-- 8. Relocations
-- ---------------------------------------------------------------------------

select is(pg_temp.error_of(format($$ select public.ops_propose_relocation('92000000-0000-4000-8000-000000000001', %L) $$,
  pg_temp.id('st'))), '22023 invalid_input / station', 'relocation: not to the robot''s own home');
insert into ids select 'rl1', public.ops_propose_relocation('92000000-0000-4000-8000-000000000001', pg_temp.id('depot'));
select ok((select status = 'proposed' and origin = 'ops' and mode = 'self' and from_station_id = pg_temp.id('st')
  from public.robot_relocation where id = pg_temp.id('rl1')), 'relocation: ops proposes');
select is(pg_temp.error_of(format($$ select public.ops_propose_relocation('92000000-0000-4000-8000-000000000001', %L,
  'vehicle') $$, pg_temp.id('depot'))), 'P0001 invalid_status / open_relocation', 'relocation: one open per robot');
select public.ops_decide_relocation(pg_temp.id('rl1'), true, 'Güneyde iş çok');
select is((select status from public.robot_relocation where id = pg_temp.id('rl1')), 'approved', 'relocation: approved');
-- The dispatcher (package B2) starts it; the robot docks at the target.
update public.robot_relocation set status = 'in_progress', started_at = now() where id = pg_temp.id('rl1');
select pg_temp.robot_state(4, private.station_dock_name(pg_temp.id('st')));
select is((select status from public.robot_relocation where id = pg_temp.id('rl1')), 'in_progress',
  'arrival: docking elsewhere does not finish it');
select pg_temp.robot_state(5, private.station_dock_name(pg_temp.id('depot')));
select ok((select status = 'done' and completed_at is not null from public.robot_relocation where id = pg_temp.id('rl1'))
  and (select home_station_id = pg_temp.id('depot') and current_station_id = pg_temp.id('depot')
    from public.robot where id = '92000000-0000-4000-8000-000000000001'),
  'arrival: state.dock at the target finishes it; home and current station change');
select ok(exists (select 1 from public.audit_event where action = 'robot_relocation.done'
  and entity_id = pg_temp.id('rl1') and actor_role = 'system'), 'arrival: audited');

-- Rejection, expiry, cancellation, a vehicle move.
insert into ids select 'rl2', public.ops_propose_relocation('92000000-0000-4000-8000-000000000001', pg_temp.id('st'));
select public.ops_decide_relocation(pg_temp.id('rl2'), false);
select is((select status from public.robot_relocation where id = pg_temp.id('rl2')), 'rejected', 'relocation: rejected');
insert into ids select 'rl3', public.ops_propose_relocation('92000000-0000-4000-8000-000000000001', pg_temp.id('st'));
update public.robot_relocation set proposed_at = now() - interval '3 days' where id = pg_temp.id('rl3');
select is(pg_temp.error_of(format('select public.ops_decide_relocation(%L, true)', pg_temp.id('rl3'))),
  'P0001 invalid_status / expired', 'expiry: a proposal older than 2 days cannot be decided');
select is(private.expire_relocation_proposals(), 1, 'expiry: the job expires it');
insert into ids select 'rl4', public.ops_propose_relocation('92000000-0000-4000-8000-000000000001', pg_temp.id('st'));
select public.ops_cancel_relocation(pg_temp.id('rl4'));
select is((select status from public.robot_relocation where id = pg_temp.id('rl4')), 'cancelled',
  'relocation: cancelled');
insert into ids select 'rl5', public.ops_propose_relocation('92000000-0000-4000-8000-000000000001', pg_temp.id('st'),
  'self');
select public.ops_complete_vehicle_relocation(pg_temp.id('rl5'));
select ok((select status = 'done' and mode = 'vehicle' from public.robot_relocation where id = pg_temp.id('rl5'))
  and (select home_station_id = pg_temp.id('st') and current_station_id = pg_temp.id('st')
    from public.robot where id = '92000000-0000-4000-8000-000000000001'),
  'vehicle: carried; home and current station change at once');
select is(pg_temp.error_of(format('select public.ops_cancel_relocation(%L)', pg_temp.id('rl5'))),
  'P0001 invalid_status / done', 'relocation: a done one cannot be cancelled');

-- ---------------------------------------------------------------------------
-- 9. Plan legs, transit missions, warning codes
-- ---------------------------------------------------------------------------

reset role;
select set_config('request.jwt.claims', '', true);
select throws_ok(format($$ insert into public.plan_leg (org_id, robot_id, day, seq, kind, start_at, end_at)
  values ('b0000000-0000-4000-8000-000000000001', '92000000-0000-4000-8000-000000000001', current_date, 1, 'transit',
  now(), now() + interval '1 hour') $$), '23514', null, 'plan_leg: a transit leg has nodes and paths');
select lives_ok(format($$ insert into public.plan_leg (org_id, robot_id, day, seq, kind, from_node, to_node, edge_ids,
  edge_dirs, start_at, end_at) values ('b0000000-0000-4000-8000-000000000001', '92000000-0000-4000-8000-000000000001',
  current_date, 1, 'transit', %L, %L, array[%L]::uuid[], array[true], now(), now() + interval '10 minutes') $$,
  pg_temp.id('j'), pg_temp.id('ne'), pg_temp.id('e3')), 'plan_leg: a transit leg');
select throws_ok($$ insert into public.plan_leg (org_id, robot_id, day, seq, kind, start_at, end_at)
  values ('b0000000-0000-4000-8000-000000000001', '92000000-0000-4000-8000-000000000001', current_date, 2, 'night',
  now(), now()) $$, '23514', null, 'plan_leg: a night leg has a station');
select throws_ok($$ insert into public.robot_mission (org_id, robot_id, site, mission)
  values ('b0000000-0000-4000-8000-000000000001', '92000000-0000-4000-8000-000000000001', '{}', '{}') $$,
  '23514', null, 'robot_mission: a service mission keeps its request, session, parcel and boundary');
select lives_ok($$ insert into public.robot_mission (org_id, robot_id, site, mission, kind)
  values ('b0000000-0000-4000-8000-000000000001', '92000000-0000-4000-8000-000000000001', '{}', '{}', 'transit') $$,
  'robot_mission: a transit mission without a request');
select lives_ok($$ insert into public.plan_warning (org_id, run_id, code)
  select 'b0000000-0000-4000-8000-000000000001', r.id, c
  from (select public.fleet_planner_claim('b0000000-0000-4000-8000-000000000001', 'manual', null) ->> 'run_id' as id) x
  cross join lateral (select x.id::uuid as id) r
  cross join unnest(array['no_path', 'no_depot', 'no_berth', 'station_no_heading', 'robot_no_transit',
    'relocation_proposed', 'relocation_failed', 'transit_failed']) c $$, 'warnings: the new codes');


-- ---------------------------------------------------------------------------
-- 10. Review fixes: moves against path ends, zone guard, one replacement
--     draft, dock names, failed relocations, expiry audit, composite keys
-- ---------------------------------------------------------------------------

select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
insert into ids select 'e4', public.ops_save_transit_edge(null, 'b0000000-0000-4000-8000-000000000001',
  pg_temp.id('nst'), pg_temp.id('j'), pg_temp.line(37.38, 37.06, 37.38, 37.061), p_note => 'not bir');
select public.ops_approve_transit_edge(pg_temp.id('e4'));
-- 2 m north twice: the second move leaves the path's start 4 m away.
select is(pg_temp.error_of(format($$ select public.ops_save_station(%L, 'b0000000-0000-4000-8000-000000000001', 'Kuzey',
  37.060018, 37.38, 2) $$, pg_temp.id('st'))), null, 'move: within 3 m of the path end');
select is(pg_temp.error_of(format($$ select public.ops_save_station(%L, 'b0000000-0000-4000-8000-000000000001', 'Kuzey',
  37.060036, 37.38, 2) $$, pg_temp.id('st'))), 'P0001 node_in_use / moved',
  'move: small moves do not add up past 3 m from the path end');

-- The entry zone of a node with a draft path (e3 ends at ne).
select throws_ok(format($$ update public.zone set geom = extensions.st_setsrid(extensions.st_makepoint(37.38, 37.06305), 4326)
  where id = %L $$, pg_temp.id('z1')), 'P0001', 'node_in_use', 'zone_guard: an entry point does not move away from its paths');
select lives_ok(format($$ update public.zone set geom = extensions.st_setsrid(extensions.st_makepoint(37.380011, 37.063), 4326)
  where id = %L $$, pg_temp.id('z1')), 'zone_guard: a small move within 3 m of the path end');
select throws_ok(format($$ update public.zone set kind = 'gate' where id = %L $$, pg_temp.id('z1')),
  'P0001', 'node_in_use', 'zone_guard: stays an entry point while it has paths');
select throws_ok(format($$ delete from public.zone where id = %L $$, pg_temp.id('z1')),
  'P0001', 'node_in_use', 'zone_guard: not deleted while it has paths');
select public.ops_retire_transit_edge(pg_temp.id('e3'));
select lives_ok(format($$ delete from public.zone where id = %L $$, pg_temp.id('z1')),
  'zone_guard: deleted once its paths are retired');
select ok((select zone_id is null and not active from public.transit_node where id = pg_temp.id('ne'))
  and (select status = 'retired' and to_node = pg_temp.id('ne') from public.transit_edge where id = pg_temp.id('e3')),
  'zone_guard: the node is detached and inactive; the retired path stays');
select is(pg_temp.error_of(format($$ select public.ops_save_transit_node(%L, 'b0000000-0000-4000-8000-000000000001',
  'parcel_entry', p_active => true) $$, pg_temp.id('ne'))), '22023 invalid_input / zone',
  'zone_guard: a detached entry node cannot be turned on');

-- One open replacement draft per approved path; the note is carried.
insert into ids select 'd1', public.ops_save_transit_edge(pg_temp.id('e4'), 'b0000000-0000-4000-8000-000000000001',
  pg_temp.id('nst'), pg_temp.id('j'), pg_temp.line(37.38, 37.060036, 37.38001, 37.0605, 37.38, 37.061));
select is((select note from public.transit_edge where id = pg_temp.id('d1')), 'not bir',
  'replace: the note is carried into the replacement draft');
select is(public.ops_save_transit_edge(pg_temp.id('e4'), 'b0000000-0000-4000-8000-000000000001',
  pg_temp.id('nst'), pg_temp.id('j'), pg_temp.line(37.38, 37.060036, 37.38002, 37.0605, 37.38, 37.061)),
  pg_temp.id('d1'), 'replace: editing the approved path again edits its open draft');
select is((select count(*)::int from public.transit_edge where replaces_id = pg_temp.id('e4') and status = 'draft'), 1,
  'replace: one open replacement draft');
select throws_ok(format($$ insert into public.transit_edge (org_id, from_node, to_node, path, length_m, replaces_id)
  select org_id, from_node, to_node, path, length_m, replaces_id from public.transit_edge where id = %L $$,
  pg_temp.id('d1')), '23505', null, 'replace: the unique index holds');
select public.ops_retire_transit_edge(pg_temp.id('e4'));
select is(pg_temp.error_of(format('select public.ops_approve_transit_edge(%L)', pg_temp.id('d1'))),
  'P0001 invalid_status / replaced_not_approved', 'replace: not approved once the replaced path is gone');

-- Dock names: unique in the org; only active stations.
select throws_ok(format($$ insert into public.station (id, org_id, name, location, charge_slots)
  values (%L, 'b0000000-0000-4000-8000-000000000001', 'Çakışan', extensions.st_setsrid(extensions.st_makepoint(37.4, 37.1), 4326), 1) $$,
  left(pg_temp.id('st')::text, 8) || '-0000-4000-8000-00000000abcd'), '23505', null,
  'dock_name: two stations of an org never share ST-<8 hex>');
select public.ops_save_station(pg_temp.id('depot'), 'b0000000-0000-4000-8000-000000000001', 'Depo',
  37.0605, 37.379, 3, p_active => false);
reset role;
select set_config('request.jwt.claims', '', true);
select pg_temp.robot_state(10, private.station_dock_name(pg_temp.id('depot')));
select is((select current_station_id from public.robot where id = '92000000-0000-4000-8000-000000000001'),
  pg_temp.id('st'), 'dock: an inactive station is not matched');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select public.ops_save_station(pg_temp.id('depot'), 'b0000000-0000-4000-8000-000000000001', 'Depo',
  37.0605, 37.379, 3, p_active => true);

-- A failed relocation is not completed under another open one.
insert into ids select 'rl6', public.ops_propose_relocation('92000000-0000-4000-8000-000000000001', pg_temp.id('depot'));
update public.robot_relocation set status = 'failed' where id = pg_temp.id('rl6');
insert into ids select 'rl7', public.ops_propose_relocation('92000000-0000-4000-8000-000000000001', pg_temp.id('depot'));
select is(pg_temp.error_of(format('select public.ops_complete_vehicle_relocation(%L)', pg_temp.id('rl6'))),
  'P0001 invalid_status / open_relocation', 'vehicle: a failed one not under another open relocation');

-- Expiry: audited (system) and the planner is poked.
update public.robot_relocation set proposed_at = now() - interval '3 days' where id = pg_temp.id('rl7');
update public.fleet_planner_org set poke_reason = null where org_id = 'b0000000-0000-4000-8000-000000000001';
select is(private.expire_relocation_proposals(), 1, 'expiry: expires the old proposal');
select ok(exists (select 1 from public.audit_event where action = 'robot_relocation.expire'
  and entity_id = pg_temp.id('rl7') and actor_role = 'system'), 'expiry: audited as system');
select is((select poke_reason from public.fleet_planner_org where org_id = 'b0000000-0000-4000-8000-000000000001'),
  'relocation', 'expiry: the planner is poked');

-- plan_leg's references carry the org.
select is((select count(*)::int from pg_constraint where conrelid = 'public.plan_leg'::regclass and contype = 'f'
  and pg_get_constraintdef(oid) in (
    'FOREIGN KEY (assignment_id, org_id) REFERENCES plan_assignment(id, org_id)',
    'FOREIGN KEY (relocation_id, org_id) REFERENCES robot_relocation(id, org_id)',
    'FOREIGN KEY (mission_id, robot_id, org_id) REFERENCES robot_mission(id, robot_id, org_id)')), 3,
  'plan_leg: composite keys with the org');

select * from finish();
rollback;
