-- İP23 terrain layer (20261203100000_terrain_summary; docs/arazi-katmani.md,
-- docs/veri-modeli.md "Arazi katmanı (İP23)"): privileges, insert-only,
-- record_terrain (insert once, boundary of another parcel, made-up demo parcel),
-- terrain_targets, the owner's parcel_terrain (rounding and every condition that
-- hides it) and the weather cell's elevation difference.
-- Seed: org b0..01, owner a0..01, ops a0..05, parcel c0..01 with boundary v1 c1..01
-- and v2 c1..02. One transaction.
begin;
create extension if not exists pgtap with schema extensions;
select plan(27);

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
-- A summary of the seed parcel's boundary v2 (or p_boundary); p_values overrides keys of the base values.
create function pg_temp.summary(p_values jsonb default '{}', p_fields jsonb default '{}') returns jsonb language sql immutable
as $$
  select jsonb_build_object(
    'parcel_id', 'c0000000-0000-4000-8000-000000000001',
    'boundary_id', 'c1000000-0000-4000-8000-000000000002',
    'source', 'combined',
    'values', jsonb_build_object(
      'cells', 60, 'cells_glo', 15, 'area_ha', 1.35, 'regional_offset_m', 3.7,
      'elevation_m', jsonb_build_object('gem', 481.2, 'glo', 477.77),
      'relief_p5_p95_m', jsonb_build_object('gem', 3.28, 'glo', 3.1, 'status', 'ok'),
      'slope_deg', jsonb_build_object('gem', 1.59, 'glo', 1.5, 'p90', 2.4, 'status', 'ok'),
      'aspect_deg', jsonb_build_object('gem', 315, 'glo', 310, 'status', 'ok'),
      'tpi_150_m', jsonb_build_object('gem', 0.2, 'glo', 0.1, 'status', 'ok'),
      'tpi_500_m', jsonb_build_object('gem', 0.4, 'glo', 0.3, 'status', 'ok'),
      'lower_share_1km', 0.5,
      'pit', jsonb_build_object('depth_m', null, 'area_m2', null, 'status', 'ok'),
      'upslope_area_ha', jsonb_build_object('gem', 10.42, 'glo', 9.8, 'status', 'ok'),
      'upslope_ratio', 12,
      'runoff', jsonb_build_object('in', 'N', 'out', 'SE'),
      'canopy', jsonb_build_object('dsm_minus_dtm_m', 0.4, 'texture_m', 0.8, 'data_suspect', false),
      'slope_class', 'gentle', 'direction', 'NW', 'relative_position', 'mid',
      'tpi_low', false, 'pit_reported', false, 'runoff_path', true) || p_values,
    'geometry', '{"type": "FeatureCollection", "features": []}'::jsonb,
    'method', 'terrain', 'method_version', 'terrain-v1',
    'params', '{"calibrated": false}'::jsonb,
    'computed_at', '2026-12-03T06:00:00Z') || p_fields
$$;
create function pg_temp.rec(variadic p_items jsonb[]) returns jsonb language sql
as $$ select private.record_terrain(jsonb_build_object('summaries', to_jsonb(p_items))) $$;
create function pg_temp.rec_error(p_item jsonb) returns text language sql
as $$ select pg_temp.error_of(format('select private.record_terrain(%L::jsonb)', jsonb_build_object('summaries', jsonb_build_array(p_item)))) $$;
create function pg_temp.login(p_user uuid) returns void language plpgsql
as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated',
    'app_metadata', json_build_object('demo', false))::text, true);
  set local role authenticated;
end;
$$;
-- The owner's reading of the seed parcel.
create function pg_temp.owner_terrain() returns jsonb language plpgsql
as $$
declare v jsonb;
begin
  perform pg_temp.login('a0000000-0000-4000-8000-000000000001');
  v := public.parcel_terrain('c0000000-0000-4000-8000-000000000001');
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return v;
end;
$$;
grant execute on all functions in schema pg_temp to authenticated;

-- Fewer than half of the seed's active trees are productive or old.
update public.tree set age_class = 'young' where parcel_id = 'c0000000-0000-4000-8000-000000000001' and status = 'active';

-- Privileges ----------------------------------------------------------------------------

select has_table('public', 'terrain_summary', 'terrain_summary exists');
select is((select count(*)::int from pg_trigger where tgrelid = 'public.terrain_summary'::regclass
           and tgname = 'zz_demo_read_only'), 1, 'demo write guard');
select ok(not has_table_privilege('authenticated', 'public.terrain_summary', 'INSERT')
  and not has_table_privilege('service_role', 'public.terrain_summary', 'INSERT')
  and not has_table_privilege('anon', 'public.terrain_summary', 'SELECT')
  and not has_function_privilege('authenticated', 'private.record_terrain(jsonb)', 'EXECUTE')
  and not has_function_privilege('service_role', 'private.terrain_targets(text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.parcel_terrain(uuid)', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.parcel_terrain(uuid)', 'EXECUTE'),
  'no API role writes; only parcel_terrain is callable, and not by anon');

-- terrain_targets -----------------------------------------------------------------------

select ok(exists (select 1 from private.terrain_targets() where parcel_id = 'c0000000-0000-4000-8000-000000000001'
  and boundary_id = 'c1000000-0000-4000-8000-000000000002' and boundary ->> 'type' = 'Polygon'),
  'terrain_targets lists a parcel without a row (newest boundary)');

-- record_terrain ------------------------------------------------------------------------

select is(pg_temp.rec(pg_temp.summary()), '{"inserted": 1, "skipped": 0}'::jsonb, 'record_terrain inserts once');
select is(pg_temp.rec(pg_temp.summary()), '{"inserted": 0, "skipped": 1}'::jsonb, 'record_terrain skips a repeat');
select is(pg_temp.rec_error(pg_temp.summary('{}', '{"boundary_id": "c1000000-0000-4000-8000-0000000000ff"}')),
  '22023 invalid_input / summaries[0].boundary_id', 'record_terrain rejects a boundary of another parcel');
select is(pg_temp.rec_error(pg_temp.summary('{}', '{"method_version": ""}')),
  '22023 invalid_input / summaries[0].method_version', 'an empty field is invalid input with its path');
select is(pg_temp.error_of($$update public.terrain_summary set method = 'x'$$) like '%insert-only%'
  and pg_temp.error_of($$delete from public.terrain_summary$$) like '%insert-only%', true,
  'terrain_summary refuses update and delete');

select ok(not exists (select 1 from private.terrain_targets() where parcel_id = 'c0000000-0000-4000-8000-000000000001'),
  'terrain_targets drops the parcel after record');
insert into public.boundary (org_id, parcel_id, version, geom, source)
select org_id, parcel_id, 3, geom, 'owner_declared' from public.boundary where id = 'c1000000-0000-4000-8000-000000000002';
select ok(exists (select 1 from private.terrain_targets() where parcel_id = 'c0000000-0000-4000-8000-000000000001'
  and boundary_id = (select id from public.boundary where parcel_id = 'c0000000-0000-4000-8000-000000000001' and version = 3)),
  'a new boundary version lists the parcel again');

-- A made-up demo parcel.
insert into public.org (id, name, kind) values ('d1400000-0000-4000-8000-000000000088', 'pgTAP demo 88', 'other');
insert into public.parcel (id, org_id, name) values
  ('d1410000-0000-4000-8000-000000000088', 'd1400000-0000-4000-8000-000000000088', 'Demo 88 made');
insert into public.boundary (id, parcel_id, org_id, version, geom, source) values
  ('d1420000-0000-4000-8000-000000000088', 'd1410000-0000-4000-8000-000000000088', 'd1400000-0000-4000-8000-000000000088', 1,
   extensions.st_geomfromtext('POLYGON((37.799 36.806,37.800 36.806,37.800 36.807,37.799 36.807,37.799 36.806))', 4326),
   'owner_declared');
insert into private.demo_org (org_id, enabled, loaded_at) values ('d1400000-0000-4000-8000-000000000088', false, now());
insert into private.demo_parcel (parcel_id, org_id, sort_order) values
  ('d1410000-0000-4000-8000-000000000088', 'd1400000-0000-4000-8000-000000000088', 1);
select is(pg_temp.rec_error(pg_temp.summary('{}', '{"parcel_id": "d1410000-0000-4000-8000-000000000088", "boundary_id": "d1420000-0000-4000-8000-000000000088"}')),
  '22023 invalid_input / summaries[0].parcel_id', 'record_terrain rejects a made-up demo parcel');
select ok(not exists (select 1 from private.terrain_targets() where parcel_id = 'd1410000-0000-4000-8000-000000000088'),
  'terrain_targets leaves out a made-up demo parcel');
update private.demo_parcel set real_location = true where parcel_id = 'd1410000-0000-4000-8000-000000000088';
select is(pg_temp.rec(pg_temp.summary('{}', '{"parcel_id": "d1410000-0000-4000-8000-000000000088", "boundary_id": "d1420000-0000-4000-8000-000000000088"}')),
  '{"inserted": 1, "skipped": 0}'::jsonb, 'a demo parcel on a real place is accepted');

-- parcel_terrain ------------------------------------------------------------------------
-- Boundary v3 is newest now: the row of v2 does not count until v3 has one.

select is(pg_temp.owner_terrain(), null, 'parcel_terrain is null for a parcel whose newest boundary has no row');
select pg_temp.rec(pg_temp.summary('{}', jsonb_build_object('boundary_id', (select id from public.boundary
  where parcel_id = 'c0000000-0000-4000-8000-000000000001' and version = 3))));
select is(pg_temp.owner_terrain(),
  '{"version": "terrain-v1", "elevation_m": 480, "slope_pct": 3, "slope_class": "gentle", "direction": "NW",
    "relief_m": 3.5, "runoff": {"upslope_donum": 100, "in": "N", "out": "SE"}}'::jsonb,
  'parcel_terrain returns rounded owner fields when slope is ok');

-- Conditions: each is shown on a new boundary version with its own row.
create function pg_temp.with_row(p_values jsonb) returns jsonb language plpgsql
as $$
declare v_v int;
begin
  select max(version) + 1 into v_v from public.boundary where parcel_id = 'c0000000-0000-4000-8000-000000000001';
  insert into public.boundary (org_id, parcel_id, version, geom, source)
  select org_id, parcel_id, v_v, geom, 'owner_declared' from public.boundary where id = 'c1000000-0000-4000-8000-000000000002';
  perform pg_temp.rec(pg_temp.summary(p_values, jsonb_build_object('boundary_id',
    (select id from public.boundary where parcel_id = 'c0000000-0000-4000-8000-000000000001' and version = v_v))));
  return pg_temp.owner_terrain();
end;
$$;
select is(pg_temp.with_row('{"upslope_area_ha": {"gem": 12.4, "glo": 7.6, "status": "ok"}}') -> 'runoff',
  '{"upslope_donum": 80, "in": "N", "out": "SE"}'::jsonb,
  'parcel_terrain shows the smaller of the two upslope areas in dönüm');
select is(pg_temp.with_row('{"slope_deg": {"gem": 1.59, "glo": 1.5, "p90": 2.4, "status": "unreliable"}}'), null,
  'parcel_terrain is null when slope status is unreliable');
select is(pg_temp.with_row('{"canopy": {"dsm_minus_dtm_m": 2.5, "texture_m": 2.0, "data_suspect": true}}'), null,
  'parcel_terrain is null when the canopy data is suspect');
select is(pg_temp.with_row('{"slope_class": "flat", "direction": null, "runoff_path": false, "runoff": null,
  "slope_deg": {"gem": 0.3, "glo": 0.3, "p90": 0.5, "status": "ok"}}') - 'version',
  '{"elevation_m": 480, "slope_pct": 0.5, "slope_class": "flat", "direction": null, "relief_m": 3.5, "runoff": null}'::jsonb,
  'parcel_terrain direction is null for a flat parcel');

select is(pg_temp.with_row('{"relief_p5_p95_m": {"gem": 3.28, "glo": 1.2, "status": "unreliable"}}'), null,
  'parcel_terrain is null when relief status is unreliable (slope and aspect ok)');
select is(pg_temp.with_row('{"aspect_deg": {"gem": 315, "glo": 20, "status": "unreliable"}}'), null,
  'parcel_terrain is null when aspect status is unreliable on a sloped parcel');
select isnt(pg_temp.with_row('{"slope_class": "flat", "direction": null, "runoff_path": false, "runoff": null,
  "slope_deg": {"gem": 0.3, "glo": 0.3, "p90": 0.5, "status": "ok"},
  "aspect_deg": {"gem": null, "glo": null, "status": "unreliable"}}'), null,
  'parcel_terrain stays for a flat parcel with unreliable aspect');
select is(pg_temp.with_row('{"slope_deg": {"gem": null, "glo": 1.5, "p90": null, "status": "too_small"}}'), null,
  'parcel_terrain is null for a too_small parcel');

-- Forbidden for a user of another org, and the inventory condition last.
select pg_temp.login('a0000000-0000-4000-8000-0000000000ee');
select is(pg_temp.error_of($$select public.parcel_terrain('c0000000-0000-4000-8000-000000000001')$$), '42501 forbidden',
  'parcel_terrain forbids a user of another org');
reset role;
select set_config('request.jwt.claims', '', true);
update public.tree set age_class = 'old' where parcel_id = 'c0000000-0000-4000-8000-000000000001' and status = 'active';
select is(pg_temp.with_row('{}'), null, 'parcel_terrain is null when most active trees are productive or old');

-- Weather cell ----------------------------------------------------------------------------

insert into public.weather_cell (source, grid_lat, grid_lon, resolution_deg, geom, elevation_m)
select 'era5_land', 40, 40, 0.1,
  extensions.st_envelope(extensions.st_buffer(extensions.st_centroid(b.geom)::extensions.geography, 3000)::extensions.geometry), 450
from public.boundary b where b.id = 'c1000000-0000-4000-8000-000000000002';
-- An older boundary's row with another GLO elevation must not count.
select pg_temp.rec(pg_temp.summary('{"elevation_m": {"gem": 500, "glo": 100}}', '{"boundary_id": "c1000000-0000-4000-8000-000000000001"}'));
-- The newest row on the newest boundary has a GLO elevation of 477.77.
select is((select round(c.elevation_diff_m::numeric, 2) from private.parcel_weather_cell('c0000000-0000-4000-8000-000000000001', 'era5_land') c),
  27.77, 'parcel_weather_cell elevation_diff_m is GLO elevation minus cell elevation');

select * from finish();
rollback;
