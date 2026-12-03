-- Robot missions (robot bridge, docs/veri-modeli.md "Robot köprüsü";
-- docs/superpowers/specs/2026-12-02-robot-koprusu-design.md §5.3-5.5, §5.9):
-- robot_mission, robot_mission_event, robot_mission_command, the site file
-- (private.robot_site), ops_dispatch_robot_mission, ops_robot_command, the
-- order message, the abort on a cancelled request; the channel policies'
-- topic check, ops_set_robot_active's uniform not_found and its refusal
-- while the robot has an open mission.
-- Seed: org b0..01, owner a0..01, field_staff a0..03, ops a0..05, robot user
-- a0..07 (robot 92..01, MARABA-I sim), weed_mowing 91500000-..01, MARABA-I
-- 91600000-..01. The file builds its own parcels (as postgres). One transaction.
begin;
create extension if not exists pgtap with schema extensions;
select plan(81);

select testing.reset_to_seed();

create function pg_temp.as_user(p_id uuid) returns void language sql
as $$ select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true) $$;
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
grant select, insert, update on ids to authenticated;
create function pg_temp.id(p_k text) returns uuid language sql stable as $$ select v from ids where k = p_k $$;
create function pg_temp.mission(p_k text) returns public.robot_mission language sql stable
as $$ select * from public.robot_mission where id = pg_temp.id(p_k) $$;
grant execute on all functions in schema pg_temp to authenticated;

-- ---------------------------------------------------------------------------
-- Fixture (postgres): P1 about 22 x 15 m with an approved boundary, two
-- placed trees, a lost tree on an unplaced slot, a no_go polygon and an
-- entry point; P2 the same size, no trees. Scheduled weed_mowing requests
-- with their mowing sessions on both, a scheduled spraying request on P1, a
-- requested weed_mowing request on the seed parcel. A second robot.
-- ---------------------------------------------------------------------------

insert into ids values
  ('p1', 'e8700000-0000-4000-8000-0000000000a1'), ('p2', 'e8700000-0000-4000-8000-0000000000a2'),
  ('b1', 'e8700000-0000-4000-8000-0000000000b1'), ('b2', 'e8700000-0000-4000-8000-0000000000b2'),
  ('s11', 'e8700000-0000-4000-8000-0000000000c1'), ('s12', 'e8700000-0000-4000-8000-0000000000c2'),
  ('s21', 'e8700000-0000-4000-8000-0000000000c3'),
  ('nogo', 'e8700000-0000-4000-8000-0000000000d1'), ('entry', 'e8700000-0000-4000-8000-0000000000d2'),
  ('ses1', 'e8700000-0000-4000-8000-0000000000e1'), ('ses2', 'e8700000-0000-4000-8000-0000000000e2'),
  ('ses3', 'e8700000-0000-4000-8000-0000000000e3'),
  ('r1', 'e8700000-0000-4000-8000-0000000000f1'), ('r2', 'e8700000-0000-4000-8000-0000000000f2'),
  ('r3', 'e8700000-0000-4000-8000-0000000000f3'), ('r4', 'e8700000-0000-4000-8000-0000000000f4'),
  ('spray', 'e8700000-0000-4000-8000-000000000101'),
  ('robot1', '92000000-0000-4000-8000-000000000001');

insert into public.parcel (id, org_id, name) values
  (pg_temp.id('p1'), 'b0000000-0000-4000-8000-000000000001', 'Gizli Bahçe 87'),
  (pg_temp.id('p2'), 'b0000000-0000-4000-8000-000000000001', 'Gizli Bahçe 87b');
insert into public.parcel_access (org_id, parcel_id, user_id, role) values
  ('b0000000-0000-4000-8000-000000000001', pg_temp.id('p1'), 'a0000000-0000-4000-8000-000000000001', 'owner');
insert into public.boundary (id, org_id, parcel_id, version, geom, source, owner_approved_at, owner_approved_by)
select v.id, 'b0000000-0000-4000-8000-000000000001', v.parcel_id, 1,
  extensions.st_geomfromtext(v.wkt, 4326), 'field_survey', now(), 'a0000000-0000-4000-8000-000000000001'
from (values
  (pg_temp.id('b1'), pg_temp.id('p1'),
   'POLYGON((37.38 37.06, 37.38025 37.06, 37.38025 37.060135, 37.38 37.060135, 37.38 37.06))'),
  (pg_temp.id('b2'), pg_temp.id('p2'),
   'POLYGON((37.381 37.06, 37.38125 37.06, 37.38125 37.060135, 37.381 37.060135, 37.381 37.06))')
) v(id, parcel_id, wkt);
insert into public.slot (id, org_id, parcel_id, row_no, position_no, position, position_uncertainty_m) values
  (pg_temp.id('s11'), 'b0000000-0000-4000-8000-000000000001', pg_temp.id('p1'), 1, 1,
   extensions.st_setsrid(extensions.st_makepoint(37.38005, 37.06005), 4326), 0.05),
  (pg_temp.id('s12'), 'b0000000-0000-4000-8000-000000000001', pg_temp.id('p1'), 1, 2,
   extensions.st_setsrid(extensions.st_makepoint(37.38015, 37.06005), 4326), 0.05),
  (pg_temp.id('s21'), 'b0000000-0000-4000-8000-000000000001', pg_temp.id('p1'), 2, 1, null, null);
insert into public.tree (org_id, parcel_id, slot_id, status) values
  ('b0000000-0000-4000-8000-000000000001', pg_temp.id('p1'), pg_temp.id('s11'), 'active'),
  ('b0000000-0000-4000-8000-000000000001', pg_temp.id('p1'), pg_temp.id('s12'), 'active'),
  ('b0000000-0000-4000-8000-000000000001', pg_temp.id('p1'), pg_temp.id('s21'), 'lost');
insert into public.zone (id, org_id, parcel_id, kind, name, geom) values
  (pg_temp.id('nogo'), 'b0000000-0000-4000-8000-000000000001', pg_temp.id('p1'), 'no_go', null,
   extensions.st_geomfromtext(
     'POLYGON((37.3801 37.0601, 37.38012 37.0601, 37.38012 37.06012, 37.3801 37.06012, 37.3801 37.0601))', 4326)),
  (pg_temp.id('entry'), 'b0000000-0000-4000-8000-000000000001', pg_temp.id('p1'), 'entry_point', 'Kapı',
   extensions.st_setsrid(extensions.st_makepoint(37.38, 37.06006), 4326));
insert into public.session (id, org_id, parcel_id, kind, performer, status, planned_date) values
  (pg_temp.id('ses1'), 'b0000000-0000-4000-8000-000000000001', pg_temp.id('p1'), 'mowing', 'robot', 'planned',
   private.istanbul_today() + 1),
  (pg_temp.id('ses2'), 'b0000000-0000-4000-8000-000000000001', pg_temp.id('p2'), 'mowing', 'robot', 'planned',
   private.istanbul_today() + 1),
  (pg_temp.id('ses3'), 'b0000000-0000-4000-8000-000000000001', pg_temp.id('p1'), 'spraying', 'crew', 'planned',
   private.istanbul_today() + 1);
insert into public.service_type (id, org_id, code, name, operation_kind, season_start_month, season_start_day,
  season_end_month, season_end_day)
values (pg_temp.id('spray'), 'b0000000-0000-4000-8000-000000000001', 'test_spray_87', 'İlaçlama 87', 'spraying',
  1, 1, 12, 31);
insert into public.service_request (id, org_id, parcel_id, service_type_id, number, status, season_year,
  terms_version, area_m2, area_source, scheduled_date, quote_total_kurus, session_id)
values
  (pg_temp.id('r1'), 'b0000000-0000-4000-8000-000000000001', pg_temp.id('p1'),
   '91500000-0000-4000-8000-000000000001', 'H-2026-870001', 'scheduled', 2026, 'test', 330, 'boundary',
   private.istanbul_today() + 1, 100000, pg_temp.id('ses1')),
  (pg_temp.id('r2'), 'b0000000-0000-4000-8000-000000000001', pg_temp.id('p2'),
   '91500000-0000-4000-8000-000000000001', 'H-2026-870002', 'scheduled', 2026, 'test', 330, 'boundary',
   private.istanbul_today() + 1, 100000, pg_temp.id('ses2')),
  (pg_temp.id('r3'), 'b0000000-0000-4000-8000-000000000001', pg_temp.id('p1'), pg_temp.id('spray'),
   'H-2026-870003', 'scheduled', 2026, 'test', 330, 'boundary', private.istanbul_today() + 1, 100000,
   pg_temp.id('ses3')),
  (pg_temp.id('r4'), 'b0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001',
   '91500000-0000-4000-8000-000000000001', 'H-2026-870004', 'requested', 2026, 'test', 330, 'boundary',
   null, null, null);
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_app_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', 'e8700000-0000-4000-8000-000000000201', 'authenticated',
  'authenticated', 'robot-87b@example.com', '', '{"provider": "email"}', now(), now());

select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
insert into ids values ('robot2', public.ops_register_robot('b0000000-0000-4000-8000-000000000001',
  'robot-87b@example.com', 'MARABA-I 87', '91600000-0000-4000-8000-000000000001', 'orchadOS', 'SIM-0870'));
reset role;

-- ---------------------------------------------------------------------------
-- Schema
-- ---------------------------------------------------------------------------

select has_table('public', 'robot_mission', 'robot_mission exists');
select has_table('public', 'robot_mission_event', 'robot_mission_event exists');
select has_table('public', 'robot_mission_command', 'robot_mission_command exists');
select enum_has_labels('public', 'robot_mission_status',
  array['dispatched', 'accepted', 'rejected', 'running', 'paused', 'done', 'failed', 'aborted'], 'mission states');
select enum_has_labels('public', 'robot_action', array['pause', 'resume', 'abort'], 'robot actions');
select is(
  (select string_agg(s::text, ',' order by s) from unnest(enum_range(null::public.robot_mission_status)) s
   where private.robot_mission_open(s)),
  'dispatched,accepted,running,paused', 'robot_mission_open: the open states');
select is(
  (select count(*)::int from pg_trigger where tgname = 'zz_demo_read_only' and tgrelid in
    ('public.robot_mission'::regclass, 'public.robot_mission_event'::regclass,
     'public.robot_mission_command'::regclass)), 3, 'demo write guard on the three tables');
select ok(
  not has_table_privilege('authenticated', 'public.robot_mission', 'INSERT')
  and not has_table_privilege('authenticated', 'public.robot_mission', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.robot_mission_event', 'INSERT')
  and not has_table_privilege('authenticated', 'public.robot_mission_command', 'INSERT')
  and not has_table_privilege('authenticated', 'public.robot_mission_command', 'UPDATE'),
  'the three tables are written by RPCs only');

-- ---------------------------------------------------------------------------
-- Dispatch: rejections, in the RPC's order
-- ---------------------------------------------------------------------------

select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
select is(pg_temp.error_of(format('select public.ops_dispatch_robot_mission(%L, %L)', pg_temp.id('r4'),
  pg_temp.id('robot1'))), 'P0001 invalid_status', 'dispatch: the request must be scheduled');
select is(pg_temp.error_of(format('select public.ops_dispatch_robot_mission(%L, %L)', pg_temp.id('r3'),
  pg_temp.id('robot1'))), '22023 invalid_input / service_type', 'dispatch: only a mowing service');
select is(pg_temp.error_of(format('select public.ops_dispatch_robot_mission(%L, %L)', pg_temp.id('r1'),
  '92000000-0000-4000-8000-0000000000ff')), '22023 invalid_input / robot', 'dispatch: an unknown robot');
reset role;
update public.robot set active = false where id = pg_temp.id('robot2');
set local role authenticated;
select is(pg_temp.error_of(format('select public.ops_dispatch_robot_mission(%L, %L)', pg_temp.id('r1'),
  pg_temp.id('robot2'))), '22023 invalid_input / robot', 'dispatch: an inactive robot');
reset role;
update public.robot set active = true where id = pg_temp.id('robot2');
delete from public.service_type_robot_model
where service_type_id = '91500000-0000-4000-8000-000000000001' and robot_model_id = '91600000-0000-4000-8000-000000000001';
set local role authenticated;
select is(pg_temp.error_of(format('select public.ops_dispatch_robot_mission(%L, %L)', pg_temp.id('r1'),
  pg_temp.id('robot1'))), '22023 invalid_input / robot', 'dispatch: a model that cannot do the service');
reset role;
insert into public.service_type_robot_model (org_id, service_type_id, robot_model_id)
values ('b0000000-0000-4000-8000-000000000001', '91500000-0000-4000-8000-000000000001',
  '91600000-0000-4000-8000-000000000001');
set local role authenticated;
select is(pg_temp.error_of(format('select public.ops_dispatch_robot_mission(%L, %L, 5)', pg_temp.id('r1'),
  pg_temp.id('robot1'))), '22023 invalid_input / tree_radius', 'dispatch: a tree radius above 3 m');
select is(pg_temp.error_of(format('select public.ops_dispatch_robot_mission(%L, %L, 0.05)', pg_temp.id('r1'),
  pg_temp.id('robot1'))), '22023 invalid_input / tree_radius', 'dispatch: a tree radius below 0.1 m');
select is(pg_temp.error_of(format('select public.ops_dispatch_robot_mission(%L, %L, null)', pg_temp.id('r1'),
  pg_temp.id('robot1'))), '22023 invalid_input / tree_radius', 'dispatch: a null tree radius');
select is(pg_temp.error_of(format('select public.ops_dispatch_robot_mission(%L, %L, 0.5, 400)', pg_temp.id('r1'),
  pg_temp.id('robot1'))), '22023 invalid_input / angle_deg', 'dispatch: an angle above 360');
select is(pg_temp.error_of(format('select public.ops_dispatch_robot_mission(%L, %L, 0.5, -1)', pg_temp.id('r1'),
  pg_temp.id('robot1'))), '22023 invalid_input / angle_deg', 'dispatch: a negative angle');
reset role;
update public.boundary set owner_approved_at = null, owner_approved_by = null where id = pg_temp.id('b1');
set local role authenticated;
select is(pg_temp.error_of(format('select public.ops_dispatch_robot_mission(%L, %L)', pg_temp.id('r1'),
  pg_temp.id('robot1'))), '22023 invalid_input / boundary', 'dispatch: no approved boundary');
reset role;
update public.boundary set owner_approved_at = now(), owner_approved_by = 'a0000000-0000-4000-8000-000000000001'
where id = pg_temp.id('b1');
update public.slot set position = null, position_uncertainty_m = null where id = pg_temp.id('s12');
set local role authenticated;
select is(pg_temp.error_of(format('select public.ops_dispatch_robot_mission(%L, %L)', pg_temp.id('r1'),
  pg_temp.id('robot1'))), '22023 invalid_input / tree_positions', 'dispatch: an active tree without a position');
reset role;
update public.slot set position = extensions.st_setsrid(extensions.st_makepoint(37.38015, 37.06005), 4326),
  position_uncertainty_m = 0.05 where id = pg_temp.id('s12');

select pg_temp.as_user('a0000000-0000-4000-8000-000000000003');
set local role authenticated;
select is(pg_temp.error_of(format('select public.ops_dispatch_robot_mission(%L, %L)', pg_temp.id('r1'),
  pg_temp.id('robot1'))), '42501 forbidden', 'field_staff_cannot_dispatch');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
select is(pg_temp.error_of(format('select public.ops_dispatch_robot_mission(%L, %L)', pg_temp.id('r1'),
  pg_temp.id('robot1'))), 'P0002 not_found', 'dispatch: the owner does not even find the request');
reset role;
select set_config('request.jwt.claims', json_build_object('sub', 'a0000000-0000-4000-8000-000000000005',
  'role', 'authenticated', 'app_metadata', json_build_object('demo', true))::text, true);
set local role authenticated;
select is(pg_temp.error_of(format('select public.ops_dispatch_robot_mission(%L, %L)', pg_temp.id('r1'),
  pg_temp.id('robot1'))), '42501 demo_read_only', 'dispatch: demo_read_only');
reset role;
select is(
  (select count(*)::int from public.robot_mission
   where service_request_id in (select v from ids where k in ('r1', 'r2', 'r3', 'r4'))),
  0, 'dispatch: no rejection left a mission');

-- ---------------------------------------------------------------------------
-- Dispatch: the mission, its site and its order
-- ---------------------------------------------------------------------------

select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
insert into ids values ('m1', public.ops_dispatch_robot_mission(pg_temp.id('r1'), pg_temp.id('robot1')));
reset role;

select is(jsonb_array_length((pg_temp.mission('m1')).site -> 'features'), 5,
  'dispatch_returns_mission_with_site: area, two trees, a keepout, a poi');
select is((pg_temp.mission('m1')).site ->> 'type', 'FeatureCollection', 'site: a FeatureCollection');
select is(
  (select string_agg(f -> 'properties' ->> 'kind', ',' order by o)
   from jsonb_array_elements((pg_temp.mission('m1')).site -> 'features') with ordinality x(f, o)),
  'area,obstacle,obstacle,keepout,poi', 'site: features in order area, obstacle, keepout, poi');
select is((pg_temp.mission('m1')).site -> 'features' -> 0 -> 'properties',
  '{"kind": "area", "name": "H-2026-870001"}'::jsonb, 'site: the area is named after the request number');
select is((pg_temp.mission('m1')).site -> 'features' -> 0 -> 'geometry',
  extensions.st_asgeojson((select geom from public.boundary where id = pg_temp.id('b1')), 8)::jsonb,
  'site: the area is the approved boundary, 8 decimals');
select is((pg_temp.mission('m1')).site -> 'features' -> 0 -> 'geometry' -> 'coordinates' -> 0 -> 1,
  '[37.38025, 37.06]'::jsonb, 'site: GeoJSON order [lon, lat]');
select is(
  (select jsonb_agg(f -> 'properties' order by o)
   from jsonb_array_elements((pg_temp.mission('m1')).site -> 'features') with ordinality x(f, o)
   where f -> 'properties' ->> 'kind' = 'obstacle'),
  '[{"kind": "obstacle", "name": "S1-1", "radius_m": 0.5}, {"kind": "obstacle", "name": "S1-2", "radius_m": 0.5}]'::jsonb,
  'site: active trees as obstacles named by slot code, radius 0.5 m; the lost tree is left out');
select is((pg_temp.mission('m1')).site -> 'features' -> 1 -> 'geometry',
  '{"type": "Point", "coordinates": [37.38005, 37.06005]}'::jsonb, 'site: a tree at its slot position');
select is((pg_temp.mission('m1')).site -> 'features' -> 3 -> 'properties',
  jsonb_build_object('kind', 'keepout', 'name', 'Z-' || left(pg_temp.id('nogo')::text, 8)),
  'site: a nameless no_go polygon is a keepout named Z-<id>');
select is((pg_temp.mission('m1')).site -> 'features' -> 4 -> 'properties',
  jsonb_build_object('kind', 'poi', 'name', 'Z-' || left(pg_temp.id('entry')::text, 8), 'label', 'entry_point'),
  'site: the entry point is a poi labelled with the zone kind');
select ok(position('Gizli Bahçe' in (pg_temp.mission('m1')).site::text) = 0
  and position('Kapı' in (pg_temp.mission('m1')).site::text) = 0,
  'site_has_no_parcel_name: neither the parcel''s name nor a zone name of a poi');
select is((pg_temp.mission('m1')).mission, '{"type": "coverage", "area": "H-2026-870001", "params": {}}'::jsonb,
  'mission: coverage of the area named after the request, maraba defaults');
select is(
  (select row(m.org_id, m.robot_id, m.service_request_id, m.session_id, m.parcel_id, m.boundary_id, m.order_update,
     m.status, m.reason, m.work_width_m, m.last_chunk_seq, m.dispatched_by, m.accepted_at, m.finished_at)::text
   from public.robot_mission m where m.id = pg_temp.id('m1')),
  row('b0000000-0000-4000-8000-000000000001'::uuid, pg_temp.id('robot1'), pg_temp.id('r1'), pg_temp.id('ses1'),
    pg_temp.id('p1'), pg_temp.id('b1'), 0, 'dispatched'::public.robot_mission_status, null::text, null::real,
    null::int, 'a0000000-0000-4000-8000-000000000005'::uuid, null::timestamptz, null::timestamptz)::text,
  'mission: the request''s session and parcel, the boundary version used, dispatched by ops');
select is(
  (select string_agg(row(kind, mission_state, robot_id, org_id)::text, ' ')
   from public.robot_mission_event where mission_id = pg_temp.id('m1')),
  row('dispatched', null::text, pg_temp.id('robot1'), 'b0000000-0000-4000-8000-000000000001'::uuid)::text,
  'mission: a dispatched event');
select is(
  (select row(actor_user_id, actor_role, entity_type, details ->> 'service_request_id', details ->> 'robot_id')::text
   from public.audit_event where action = 'robot_mission.dispatch' and entity_id = pg_temp.id('m1')),
  row('a0000000-0000-4000-8000-000000000005'::uuid, 'ops', 'robot_mission', pg_temp.id('r1')::text,
    pg_temp.id('robot1')::text)::text, 'mission: audited');
-- realtime.messages is Realtime's own table, which testing.reset_to_seed()
-- does not clear: the web tests leave the seed robot's broadcasts there.
-- This mission's message, by its order id.
select ok(
  exists (select 1 from realtime.messages
          where topic = 'robot:' || pg_temp.id('robot1') and event = 'order_available' and private
            and payload ->> 'order_id' = pg_temp.id('m1')::text),
  'mission: order_available on the robot''s channel');

-- The order message.
select is(
  (select array_agg(k order by k) from jsonb_object_keys(private.robot_order_message(pg_temp.mission('m1'))) k),
  array['issued_at', 'mission', 'order_id', 'order_update', 'robot_id', 'schema', 'site', 'ts'],
  'order message: the protocol''s fields');
select is(
  (select row(o ->> 'schema', o ->> 'robot_id', o ->> 'order_id', o -> 'order_update', o -> 'site' = m.site,
     o -> 'mission' = m.mission, (o ->> 'issued_at')::timestamptz = date_trunc('milliseconds', m.dispatched_at))::text
   from public.robot_mission m cross join lateral (select private.robot_order_message(m) as o) x
   where m.id = pg_temp.id('m1')),
  row('orchados.robot/1', pg_temp.id('robot1')::text, pg_temp.id('m1')::text, '0'::jsonb, true, true, true)::text,
  'order message: schema, robot, order, update 0, the stored site and mission, issued at dispatch');
select ok((private.robot_order_message(pg_temp.mission('m1')) ->> 'ts') ~ '^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$',
  'order message: ts in UTC, ISO 8601');

-- ---------------------------------------------------------------------------
-- One open mission per robot and per request
-- ---------------------------------------------------------------------------

select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
select is(pg_temp.error_of(format('select public.ops_dispatch_robot_mission(%L, %L)', pg_temp.id('r2'),
  pg_temp.id('robot1'))), '22023 invalid_input / robot_busy', 'second_dispatch_same_robot_rejected');
select is(pg_temp.error_of(format('select public.ops_dispatch_robot_mission(%L, %L)', pg_temp.id('r1'),
  pg_temp.id('robot2'))), '22023 invalid_input / request_busy', 'second_dispatch_same_request_rejected');
reset role;

-- The partial indexes back the RPC's checks (two tabs at once).
select is(pg_temp.error_of(format($$insert into public.robot_mission (org_id, robot_id, service_request_id,
  session_id, parcel_id, boundary_id, site, mission) values (%L, %L, %L, %L, %L, %L, '{}', '{}')$$,
  'b0000000-0000-4000-8000-000000000001', pg_temp.id('robot1'), pg_temp.id('r2'), pg_temp.id('ses2'),
  pg_temp.id('p2'), pg_temp.id('b2'))),
  '23505 duplicate key value violates unique constraint "robot_mission_one_open_per_robot" / Key (robot_id)=(92000000-0000-4000-8000-000000000001) already exists.',
  'robot_mission_one_open_per_robot');
select is(pg_temp.error_of(format($$insert into public.robot_mission (org_id, robot_id, service_request_id,
  session_id, parcel_id, boundary_id, site, mission) values (%L, %L, %L, %L, %L, %L, '{}', '{}')$$,
  'b0000000-0000-4000-8000-000000000001', pg_temp.id('robot2'), pg_temp.id('r1'), pg_temp.id('ses1'),
  pg_temp.id('p1'), pg_temp.id('b1'))),
  '23505 duplicate key value violates unique constraint "robot_mission_one_open_per_request" / Key (service_request_id)=(e8700000-0000-4000-8000-0000000000f1) already exists.',
  'robot_mission_one_open_per_request');

select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
insert into ids values ('m2', public.ops_dispatch_robot_mission(pg_temp.id('r2'), pg_temp.id('robot2'), 0.8, 30));
reset role;
select is((pg_temp.mission('m2')).mission, '{"type": "coverage", "area": "H-2026-870002", "params": {"angle_deg": 30}}'::jsonb,
  'mission: angle_deg among the coverage params');
select is((pg_temp.mission('m2')).site -> 'features',
  jsonb_build_array(jsonb_build_object('type', 'Feature', 'properties',
    jsonb_build_object('kind', 'area', 'name', 'H-2026-870002'), 'geometry',
    extensions.st_asgeojson((select geom from public.boundary where id = pg_temp.id('b2')), 8)::jsonb)),
  'site: a parcel without trees or zones is its area alone');

-- ---------------------------------------------------------------------------
-- Snapshots and append-only events
-- ---------------------------------------------------------------------------

select is(pg_temp.error_of(format($$update public.robot_mission set site = '{}' where id = %L$$, pg_temp.id('m1'))),
  '22023 invalid_input / immutable', 'site_is_immutable');
select is(pg_temp.error_of(format($$update public.robot_mission set mission = '{}' where id = %L$$, pg_temp.id('m1'))),
  '22023 invalid_input / immutable', 'mission is immutable');
select is(pg_temp.error_of(format($$update public.robot_mission set boundary_id = %L where id = %L$$,
  pg_temp.id('b2'), pg_temp.id('m1'))), '22023 invalid_input / immutable', 'the boundary used is immutable');
select lives_ok(format($$update public.robot_mission set status = 'accepted', work_width_m = 0.3 where id = %L$$,
  pg_temp.id('m1')), 'status and the reported width do change');
update public.robot_mission set status = 'dispatched', work_width_m = null where id = pg_temp.id('m1');
select is(pg_temp.error_of('update public.robot_mission_event set payload = ''{}'''),
  '42501 robot_mission_event is append-only', 'events are not updated');
select is(pg_temp.error_of('delete from public.robot_mission_event'),
  '42501 robot_mission_event is append-only', 'events are not deleted');

-- ---------------------------------------------------------------------------
-- Reading
-- ---------------------------------------------------------------------------

select pg_temp.as_user('a0000000-0000-4000-8000-000000000003');
set local role authenticated;
select is((select count(*)::int from public.robot_mission where id = pg_temp.id('m1')), 1,
  'field_staff_can_read_mission');
select is((select count(*)::int from public.robot_mission_event where mission_id = pg_temp.id('m1')), 1,
  'field staff read the events');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.robot_mission), 0, 'owner_cannot_read_mission');
select is((select count(*)::int from public.robot_mission_event) + (select count(*)::int from public.robot_mission_command),
  0, 'the owner reads no event and no command');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
select is((select count(*)::int from public.robot_mission), 0, 'the robot reads no mission table directly');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select is(pg_temp.error_of($$update public.robot_mission set status = 'done'$$),
  '42501 permission denied for table robot_mission', 'ops does not write missions directly');
reset role;

-- ---------------------------------------------------------------------------
-- Commands
-- ---------------------------------------------------------------------------

select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
insert into ids values ('c1', public.ops_robot_command(pg_temp.id('m1'), 'pause'));
reset role;
select is(
  (select row(c.org_id, c.mission_id, c.robot_id, c.action, c.status, c.message, c.requested_by, c.resolved_at)::text
   from public.robot_mission_command c where c.id = pg_temp.id('c1')),
  row('b0000000-0000-4000-8000-000000000001'::uuid, pg_temp.id('m1'), pg_temp.id('robot1'),
    'pause'::public.robot_action, 'pending', null::text, 'a0000000-0000-4000-8000-000000000005'::uuid,
    null::timestamptz)::text, 'command: a pending row');
select is(
  (select payload from public.robot_mission_event where mission_id = pg_temp.id('m1') and kind = 'command'),
  jsonb_build_object('action_id', pg_temp.id('c1'), 'action', 'pause'), 'command: a command event');
select is(
  (select row(payload ->> 'schema', payload ->> 'robot_id', payload ->> 'order_id', payload ->> 'action_id',
     payload ->> 'action', payload ? 'ts')::text
   from realtime.messages where topic = 'robot:' || pg_temp.id('robot1') and event = 'instant_action'
     and payload ->> 'action_id' = pg_temp.id('c1')::text),
  row('orchados.robot/1', pg_temp.id('robot1')::text, pg_temp.id('m1')::text, pg_temp.id('c1')::text, 'pause',
    true)::text, 'command: instant_action on the robot''s channel');
select is(
  (select row(actor_role, entity_type, details ->> 'action', details ->> 'action_id')::text
   from public.audit_event where action = 'robot_mission.command' and entity_id = pg_temp.id('m1')),
  row('ops', 'robot_mission', 'pause', pg_temp.id('c1')::text)::text, 'command: audited');

select pg_temp.as_user('a0000000-0000-4000-8000-000000000003');
set local role authenticated;
select is(pg_temp.error_of(format($$select public.ops_robot_command(%L, 'resume')$$, pg_temp.id('m1'))),
  '42501 forbidden', 'command: field staff may not');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
select is(pg_temp.error_of(format($$select public.ops_robot_command(%L, 'resume')$$, pg_temp.id('m1'))),
  'P0002 not_found', 'command: the owner does not find the mission');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select is(pg_temp.error_of($$select public.ops_robot_command('92000000-0000-4000-8000-0000000000ff', 'resume')$$),
  'P0002 not_found', 'command: an unknown mission');
reset role;
update public.robot_mission set status = 'done', finished_at = now() where id = pg_temp.id('m2');
set local role authenticated;
select is(pg_temp.error_of(format($$select public.ops_robot_command(%L, 'pause')$$, pg_temp.id('m2'))),
  'P0001 invalid_status', 'command_requires_open_mission');
reset role;

-- ---------------------------------------------------------------------------
-- Cancelling a request with an open mission aborts it
-- ---------------------------------------------------------------------------

select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
select public.ops_cancel_service_request(pg_temp.id('r1'), 'Müşteri vazgeçti');
reset role;
select is(
  (select count(*)::int from public.robot_mission_command
   where mission_id = pg_temp.id('m1') and action = 'abort' and status = 'pending' and requested_by is null),
  1, 'cancel_with_open_mission_enqueues_abort');
select is(
  (select count(*)::int from realtime.messages where topic = 'robot:' || pg_temp.id('robot1')
     and event = 'instant_action' and payload ->> 'action' = 'abort' and payload ->> 'order_id' = pg_temp.id('m1')::text),
  1, 'cancel: the abort is broadcast');
select is(
  (select count(*)::int from public.robot_mission_event where mission_id = pg_temp.id('m1') and kind = 'command'
     and payload ->> 'action' = 'abort'), 1, 'cancel: a command event');
select is(
  (select count(*)::int from public.robot_mission_command where mission_id = pg_temp.id('m2')), 0,
  'cancel: a closed mission gets no command');

-- ---------------------------------------------------------------------------
-- The site function: point zones, duplicate names
-- ---------------------------------------------------------------------------

insert into public.zone (id, org_id, parcel_id, kind, name, geom) values
  ('e8700000-0000-4000-8000-000000000301', 'b0000000-0000-4000-8000-000000000001', pg_temp.id('p2'), 'well', 'Kuyu',
   extensions.st_setsrid(extensions.st_makepoint(37.3811, 37.06005), 4326)),
  ('e8700000-0000-4000-8000-000000000302', 'b0000000-0000-4000-8000-000000000001', pg_temp.id('p2'), 'shed', 'Depo',
   extensions.st_geomfromtext('POLYGON((37.3811 37.0601, 37.38112 37.0601, 37.38112 37.06012, 37.3811 37.0601))', 4326)),
  ('e8700000-0000-4000-8000-000000000303', 'b0000000-0000-4000-8000-000000000001', pg_temp.id('p2'), 'pool', 'Depo',
   extensions.st_geomfromtext('POLYGON((37.3812 37.0601, 37.38122 37.0601, 37.38122 37.06012, 37.3812 37.0601))', 4326)),
  ('e8700000-0000-4000-8000-000000000304', 'b0000000-0000-4000-8000-000000000001', pg_temp.id('p2'), 'gate', null,
   extensions.st_setsrid(extensions.st_makepoint(37.381, 37.06006), 4326)),
  ('e8700000-0000-4000-8000-000000000305', 'b0000000-0000-4000-8000-000000000001', pg_temp.id('p2'), 'fence', null,
   extensions.st_geomfromtext('LINESTRING(37.381 37.06, 37.38125 37.06)', 4326));
select is(
  (select jsonb_agg(f -> 'properties' order by o)
   from jsonb_array_elements(private.robot_site(pg_temp.id('p2'), 'A', 0.5) -> 'features') with ordinality x(f, o)),
  jsonb_build_array(
    jsonb_build_object('kind', 'area', 'name', 'A'),
    jsonb_build_object('kind', 'obstacle', 'name', 'Z-e8700000', 'radius_m', 1.0),
    jsonb_build_object('kind', 'keepout', 'name', 'Z-e8700000'),
    jsonb_build_object('kind', 'keepout', 'name', 'Z-e8700000 (Z-e8700000)'),
    jsonb_build_object('kind', 'poi', 'name', 'Z-e8700000', 'label', 'gate')),
  'robot_site: a point well is an obstacle (1 m), keepouts are named by id and unique, fences are left out');
select is(
  (select count(distinct f -> 'properties' ->> 'name')::int
   from jsonb_array_elements(private.robot_site(pg_temp.id('p2'), 'A', 0.5) -> 'features') f
   where f -> 'properties' ->> 'kind' = 'keepout'), 2, 'robot_site: two distinct keepout names');

-- ---------------------------------------------------------------------------
-- Controller rulings on the robot identity migration
-- ---------------------------------------------------------------------------

-- A message's own topic must be the channel's: a robot joined to its own
-- channel writes no row for another topic.
select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
set local role authenticated;
select set_config('realtime.topic', 'robot:' || pg_temp.id('robot1'), true);
select is(pg_temp.error_of(format($$insert into realtime.messages (topic, extension, private, event, payload)
  values (%L, 'broadcast', true, 'state', '{"pgtap": 87}')$$, 'robot:' || pg_temp.id('robot2'))),
  '42501 new row violates row-level security policy for table "messages"',
  'channel: a row for another topic than the joined channel is refused');
reset role;
select set_config('realtime.topic', '', true);

-- ops_set_robot_active: not_found for anyone but the robot org's ops.
select pg_temp.as_user('a0000000-0000-4000-8000-000000000003');
set local role authenticated;
select is(pg_temp.error_of(format('select public.ops_set_robot_active(%L, false)', pg_temp.id('robot2'))),
  'P0002 not_found', 'set active: field staff find no robot (no existence leak)');
reset role;

-- ops_set_robot_active: not off while the robot has an open mission (m1:
-- cancelled, its abort still pending). Inactive, the robot could not close it.
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
select is(pg_temp.error_of(format('select public.ops_set_robot_active(%L, false)', pg_temp.id('robot1'))),
  'P0001 invalid_status / robot_busy', 'set_active_refuses_robot_with_open_mission');
reset role;
select ok(
  (select active from public.robot where id = pg_temp.id('robot1'))
  and not exists (select 1 from public.audit_event where action = 'robot.set_active' and entity_id = pg_temp.id('robot1')),
  'set active refused: the robot stays active, nothing audited');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
set local role authenticated;
select public.robot_finish_order(jsonb_build_object('schema', 'orchados.robot/1', 'robot_id', pg_temp.id('robot1'),
  'ts', '2026-12-02T08:00:00Z', 'order_id', pg_temp.id('m1'), 'outcome', 'aborted', 'last_chunk_seq', -1,
  'message', ''));
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select lives_ok(format('select public.ops_set_robot_active(%L, false)', pg_temp.id('robot1')),
  'set active: off once the mission is closed');
reset role;
select is((select active from public.robot where id = pg_temp.id('robot1')), false, 'set active: the robot is off');

select * from finish();
rollback;
