-- İP23 water-flow field (20261204100000_terrain_flow_field, opened to real parcels by
-- 20261206100000_terrain_field_v2; docs/arazi-katmani.md §9a): privileges,
-- record_terrain_flow (insert once, wrong boundary, made-up demo parcel rejected,
-- field shape), insert-only, terrain_flow_targets and parcel_flow_field on the demo
-- path with flow-v1 rows. Real parcels and flow-v2: 93_terrain_field_v2.
-- Seed: org b0..01, owner a0..01, parcel c0..01 with boundary v1 c1..01 and v2 c1..02.
begin;
create extension if not exists pgtap with schema extensions;
select plan(19);

select testing.reset_to_seed();

create function pg_temp.error_of(p_sql text) returns text language plpgsql
as $$
declare v_detail text;
begin
  execute p_sql;
  return null;
exception when others then
  get stacked diagnostics v_detail = pg_exception_detail;
  return sqlstate || ' ' || sqlerrm || coalesce(' / ' || nullif(v_detail, ''), '');
end;
$$;
-- A 3 x 2 field; p_field overrides keys.
create function pg_temp.field(p_over jsonb default '{}') returns jsonb language sql immutable
as $$
  select jsonb_build_object(
    'bbox', jsonb_build_array(37.79, 36.80, 37.81, 36.82), 'cols', 3, 'rows', 2,
    'dir', jsonb_build_array(0, 90, 180, 270, 359, 45),
    'speed', jsonb_build_array(0, 10, 20, 30, 100, 50),
    'acc', jsonb_build_array(0, 25, 50, 75, 100, 12)) || p_over
$$;
create function pg_temp.flow(p_fields jsonb default '{}', p_field jsonb default '{}') returns jsonb language sql immutable
as $$
  select jsonb_build_object(
    'parcel_id', 'd1410000-0000-4000-8000-000000000089',
    'boundary_id', 'd1420000-0000-4000-8000-000000000089',
    'field', pg_temp.field(p_field),
    'method', 'terrain_flow', 'method_version', 'flow-v1',
    'params', '{"calibrated": false, "cell_m": 30, "size_m": 2000}'::jsonb,
    'computed_at', '2026-12-04T06:00:00Z') || p_fields
$$;
create function pg_temp.rec(variadic p_items jsonb[]) returns jsonb language sql
as $$ select private.record_terrain_flow(jsonb_build_object('flows', to_jsonb(p_items))) $$;
create function pg_temp.rec_error(p_item jsonb) returns text language sql
as $$ select pg_temp.error_of(format('select private.record_terrain_flow(%L::jsonb)', jsonb_build_object('flows', jsonb_build_array(p_item)))) $$;
-- parcel_flow_field of a parcel as a user (p_demo marks the claim).
create function pg_temp.read_as(p_user uuid, p_parcel uuid) returns text language plpgsql
as $$
declare v text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated',
    'app_metadata', json_build_object('demo', false))::text, true);
  set local role authenticated;
  begin
    v := coalesce(public.parcel_flow_field(p_parcel)::text, 'null');
  exception when others then
    v := sqlstate || ' ' || sqlerrm;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return v;
end;
$$;
grant execute on all functions in schema pg_temp to authenticated;

-- Privileges ------------------------------------------------------------------------------

select has_table('public', 'terrain_flow_field', 'terrain_flow_field exists');
select is((select count(*)::int from pg_trigger where tgrelid = 'public.terrain_flow_field'::regclass
           and tgname = 'zz_demo_read_only'), 1, 'demo write guard');
select ok(not has_table_privilege('authenticated', 'public.terrain_flow_field', 'INSERT')
  and not has_table_privilege('service_role', 'public.terrain_flow_field', 'INSERT')
  and not has_table_privilege('anon', 'public.terrain_flow_field', 'SELECT')
  and not has_function_privilege('authenticated', 'private.record_terrain_flow(jsonb)', 'EXECUTE')
  and not has_function_privilege('service_role', 'private.terrain_flow_targets(text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.parcel_flow_field(uuid, text)', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.parcel_flow_field(uuid, text)', 'EXECUTE'),
  'no API role writes; only parcel_flow_field is callable, and not by anon');

-- Targets and record ------------------------------------------------------------------------

-- A made-up demo parcel (real_location false) first: it has no terrain.
insert into public.org (id, name, kind) values ('d1400000-0000-4000-8000-000000000089', 'pgTAP demo 89', 'other');
insert into public.parcel (id, org_id, name) values
  ('d1410000-0000-4000-8000-000000000089', 'd1400000-0000-4000-8000-000000000089', 'Demo 89 made');
insert into public.boundary (id, parcel_id, org_id, version, geom, source) values
  ('d1420000-0000-4000-8000-000000000089', 'd1410000-0000-4000-8000-000000000089', 'd1400000-0000-4000-8000-000000000089', 1,
   extensions.st_geomfromtext('POLYGON((37.799 36.806,37.800 36.806,37.800 36.807,37.799 36.807,37.799 36.806))', 4326),
   'owner_declared');
insert into private.demo_org (org_id, enabled, loaded_at) values ('d1400000-0000-4000-8000-000000000089', false, now());
insert into private.demo_parcel (parcel_id, org_id, sort_order) values
  ('d1410000-0000-4000-8000-000000000089', 'd1400000-0000-4000-8000-000000000089', 1);

select ok(not exists (select 1 from private.terrain_flow_targets('flow-v1') where parcel_id = 'd1410000-0000-4000-8000-000000000089'),
  'terrain_flow_targets(flow-v1): a made-up demo parcel is not a target either');
select ok(not exists (select 1 from private.terrain_flow_targets() where parcel_id = 'd1410000-0000-4000-8000-000000000089'),
  'terrain_flow_targets: a made-up demo parcel is not a flow target');
select is(pg_temp.rec_error(pg_temp.flow()),
  '22023 invalid_input / flows[0].parcel_id', 'a made-up demo parcel is rejected');
select is(pg_temp.rec_error(pg_temp.flow('{"method_version": "flow-v2"}')),
  '22023 invalid_input / flows[0].parcel_id', 'a made-up demo parcel is rejected for flow-v2 too');
update private.demo_parcel set real_location = true where parcel_id = 'd1410000-0000-4000-8000-000000000089';

select ok(exists (select 1 from private.terrain_flow_targets('flow-v1') where parcel_id = 'd1410000-0000-4000-8000-000000000089'
  and boundary_id = 'd1420000-0000-4000-8000-000000000089' and boundary ->> 'type' = 'Polygon'),
  'terrain_flow_targets lists a demo real-place parcel without a row (newest boundary)');
select is(pg_temp.rec(pg_temp.flow()), '{"inserted": 1, "skipped": 0}'::jsonb, 'record_terrain_flow inserts once');
select is(pg_temp.rec(pg_temp.flow()), '{"inserted": 0, "skipped": 1}'::jsonb, 'record_terrain_flow skips a repeat');
select is(pg_temp.rec_error(pg_temp.flow('{"boundary_id": "c1000000-0000-4000-8000-0000000000ff"}')),
  '22023 invalid_input / flows[0].boundary_id', 'a boundary of another parcel is rejected');
select is(pg_temp.rec_error(pg_temp.flow('{}', '{"dir": [0, 90, 180]}')),
  '22023 invalid_input / flows[0].field', 'an array length different from cols x rows is rejected');
select is(pg_temp.rec_error(pg_temp.flow('{}', '{"speed": [0, 10, 20, 30, 101, 50]}')),
  '22023 invalid_input / flows[0].field', 'a value out of range is rejected');
select is(pg_temp.error_of($$update public.terrain_flow_field set method = 'x'$$) like '%insert-only%'
  and pg_temp.error_of($$delete from public.terrain_flow_field$$) like '%insert-only%', true,
  'terrain_flow_field refuses update and delete');

select ok(not exists (select 1 from private.terrain_flow_targets('flow-v1') where parcel_id = 'd1410000-0000-4000-8000-000000000089'),
  'terrain_flow_targets drops the parcel after record');
insert into public.boundary (org_id, parcel_id, version, geom, source)
select org_id, parcel_id, 3, geom, 'owner_declared' from public.boundary where id = 'd1420000-0000-4000-8000-000000000089';
select ok(exists (select 1 from private.terrain_flow_targets('flow-v1') where parcel_id = 'd1410000-0000-4000-8000-000000000089'
  and boundary_id = (select id from public.boundary where parcel_id = 'd1410000-0000-4000-8000-000000000089' and version = 3)),
  'a new boundary version lists the parcel again');

-- parcel_flow_field -------------------------------------------------------------------------

-- The owner of the seed parcel: a real parcel without a row, null.
select is(pg_temp.read_as('a0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001'), 'null',
  'parcel_flow_field is null for a parcel without a row');
-- Demo parcel: the newest boundary's row only (the older v1 row must not win).
insert into public.boundary (id, parcel_id, org_id, version, geom, source)
select 'd1420000-0000-4000-8000-00000000008a', parcel_id, org_id, 4, geom, 'owner_declared'
from public.boundary where id = 'd1420000-0000-4000-8000-000000000089';
select pg_temp.rec(pg_temp.flow('{"parcel_id": "d1410000-0000-4000-8000-000000000089", "boundary_id": "d1420000-0000-4000-8000-00000000008a"}',
  '{"dir": [1, 2, 3, 4, 5, 6]}'));
insert into public.membership (org_id, user_id, role)
select 'd1400000-0000-4000-8000-000000000089', 'a0000000-0000-4000-8000-000000000005', 'ops'
on conflict do nothing;
select is((pg_temp.read_as('a0000000-0000-4000-8000-000000000005', 'd1410000-0000-4000-8000-000000000089')::jsonb)
  = jsonb_build_object('version', 'flow-v1', 'field', pg_temp.field('{"dir": [1, 2, 3, 4, 5, 6]}')), true,
  'parcel_flow_field returns the newest boundary''s field for a demo real-place parcel');
select ok(pg_temp.read_as('a0000000-0000-4000-8000-0000000000ee', 'd1410000-0000-4000-8000-000000000089') like '42501 forbidden%',
  'parcel_flow_field forbids a user of another org');

select * from finish();
rollback;
