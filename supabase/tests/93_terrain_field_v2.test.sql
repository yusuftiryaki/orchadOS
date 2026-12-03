-- İP23 Faz 2 terrain field (20261206100000_terrain_field_v2; docs/arazi-katmani.md
-- §5, §9a): flow-v2 shape (elevation and slope), the v2 row constraint, real parcels
-- as targets and records, and parcel_flow_field for every reader of the parcel
-- (owner, viewer, staff), newest version first, p_version.
-- Seed: org b0..01, owner a0..01, viewer a0..02, ops a0..05; parcel c0..01 with
-- boundary v1 c1..01 and v2 c1..02.
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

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
-- A 3 x 2 flow-v2 field; p_over overrides keys.
create function pg_temp.field(p_over jsonb default '{}') returns jsonb language sql immutable
as $$
  select jsonb_build_object(
    'bbox', jsonb_build_array(37.79, 36.80, 37.81, 36.82), 'cols', 3, 'rows', 2,
    'dir', jsonb_build_array(0, 90, 180, 270, 359, 45),
    'speed', jsonb_build_array(0, 10, 20, 30, 100, 50),
    'acc', jsonb_build_array(0, 25, 50, 75, 100, 12),
    'elev', jsonb_build_array(0, 10, 25, 20000, 300, 7),
    'elev_min_m', 481.3,
    'slope', jsonb_build_array(0, 15, 45, 99, 1000, 250)) || p_over
$$;
create function pg_temp.flow(p_fields jsonb default '{}', p_field jsonb default '{}') returns jsonb language sql immutable
as $$
  select jsonb_build_object(
    'parcel_id', 'c0000000-0000-4000-8000-000000000001',
    'boundary_id', 'c1000000-0000-4000-8000-000000000002',
    'field', pg_temp.field(p_field),
    'method', 'terrain_flow', 'method_version', 'flow-v2',
    'params', '{"calibrated": false, "cell_m": 30, "size_m": 2000}'::jsonb,
    'computed_at', '2026-12-06T06:00:00Z') || p_fields
$$;
create function pg_temp.rec(variadic p_items jsonb[]) returns jsonb language sql
as $$ select private.record_terrain_flow(jsonb_build_object('flows', to_jsonb(p_items))) $$;
create function pg_temp.rec_error(p_item jsonb) returns text language sql
as $$ select pg_temp.error_of(format('select private.record_terrain_flow(%L::jsonb)', jsonb_build_object('flows', jsonb_build_array(p_item)))) $$;
-- parcel_flow_field(p_parcel, p_version) as a user.
create function pg_temp.read_as(p_user uuid, p_parcel uuid, p_version text default null) returns text language plpgsql
as $$
declare v text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated',
    'app_metadata', json_build_object('demo', false))::text, true);
  set local role authenticated;
  begin
    v := coalesce(public.parcel_flow_field(p_parcel, p_version)::text, 'null');
  exception when others then
    v := sqlstate || ' ' || sqlerrm;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return v;
end;
$$;
grant execute on all functions in schema pg_temp to authenticated;

-- Shape ------------------------------------------------------------------------------------

select ok(private.flow_field_valid(pg_temp.field()), 'a flow-v2 field is valid');
select ok(private.flow_field_valid(pg_temp.field() - 'elev' - 'slope' - 'elev_min_m'),
  'a flow-v1 field (no terrain keys) is still valid');
select ok(not private.flow_field_valid(pg_temp.field() - 'slope'),
  'the terrain keys come all three or none');
select ok(not private.flow_field_valid(pg_temp.field('{"elev": [0, 10, 25, 20001, 300, 7]}')),
  'elev above 20000 dm is rejected');
select ok(not private.flow_field_valid(pg_temp.field('{"slope": [0, 15, 45, 99, 1001, 250]}')),
  'slope above 1000 is rejected');
select ok(not private.flow_field_valid(pg_temp.field('{"elev": [0, 10, -1, 2, 3, 7]}')),
  'a negative elev is rejected');
select ok(not private.flow_field_valid(pg_temp.field('{"slope": [0, 15, 45]}')),
  'a slope array of another length is rejected');
select ok(not private.flow_field_valid(pg_temp.field('{"elev_min_m": "481"}')),
  'elev_min_m must be a number');
select ok(not private.flow_field_valid(pg_temp.field('{"dir": [0, 90, 180, 270, 360, 45]}')),
  'dir keeps its 0-359 limit');

-- Targets and record (a real parcel) ----------------------------------------------------------

select ok(exists (select 1 from private.terrain_flow_targets() where parcel_id = 'c0000000-0000-4000-8000-000000000001'
  and boundary_id = 'c1000000-0000-4000-8000-000000000002'),
  'terrain_flow_targets lists a real parcel (newest boundary) for flow-v2');
update public.parcel set status = 'passive' where id = 'c0000000-0000-4000-8000-000000000001';
select ok(not exists (select 1 from private.terrain_flow_targets() where parcel_id = 'c0000000-0000-4000-8000-000000000001'),
  'a passive parcel is not a target');
update public.parcel set status = 'inventory_done' where id = 'c0000000-0000-4000-8000-000000000001';

select is(pg_temp.rec_error(pg_temp.flow('{}', '{}'::jsonb) #- '{field,elev}'),
  '22023 invalid_input / flows[0].field', 'a field with part of the terrain keys is rejected');
select is(pg_temp.rec_error(pg_temp.flow() #- '{field,elev}' #- '{field,slope}' #- '{field,elev_min_m}'),
  '22023 invalid_input / flows[0].field', 'a flow-v2 row without elevation and slope is rejected');
select is(pg_temp.error_of($$insert into public.terrain_flow_field (org_id, parcel_id, boundary_id, field, method, method_version, params, computed_at)
  values ('b0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000002',
  pg_temp.field() - 'elev' - 'slope' - 'elev_min_m', 'terrain_flow', 'flow-v2', '{"calibrated": false}', now())$$) like '23514%', true,
  'the table refuses a flow-v2 row without elevation');
select is(pg_temp.rec(pg_temp.flow()), '{"inserted": 1, "skipped": 0}'::jsonb, 'record_terrain_flow takes a real parcel');
select ok(not exists (select 1 from private.terrain_flow_targets() where parcel_id = 'c0000000-0000-4000-8000-000000000001'),
  'terrain_flow_targets drops the parcel after the flow-v2 row');
select ok(exists (select 1 from private.terrain_flow_targets('flow-v1') where parcel_id = 'c0000000-0000-4000-8000-000000000001'),
  'a flow-v1 row is still missing: targets(flow-v1) lists it');

-- parcel_flow_field -----------------------------------------------------------------------------

select is(pg_temp.read_as('a0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001')::jsonb,
  jsonb_build_object('version', 'flow-v2', 'field', pg_temp.field()), 'the owner reads the flow-v2 field');
select is(pg_temp.read_as('a0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001')::jsonb ->> 'version',
  'flow-v2', 'the viewer reads it');
-- A flow-v1 row recorded later: the default still prefers flow-v2, p_version picks v1.
select pg_temp.rec(pg_temp.flow('{"method_version": "flow-v1", "computed_at": "2026-12-07T06:00:00Z"}',
  '{}'::jsonb) #- '{field,elev}' #- '{field,slope}' #- '{field,elev_min_m}');
select is(pg_temp.read_as('a0000000-0000-4000-8000-000000000005', 'c0000000-0000-4000-8000-000000000001')::jsonb ->> 'version',
  'flow-v2', 'staff read the newest version (flow-v2 before flow-v1)');
select is(pg_temp.read_as('a0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'flow-v1')::jsonb ->> 'version',
  'flow-v1', 'p_version picks flow-v1');
select ok(pg_temp.read_as('a0000000-0000-4000-8000-0000000000ee', 'c0000000-0000-4000-8000-000000000001') like '42501 forbidden%',
  'a user without access to the parcel gets 42501');

select * from finish();
rollback;
