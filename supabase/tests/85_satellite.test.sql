-- İP21 satellite observations (20261201100000_satellite_observation;
-- docs/uydu-izleme.md): privileges, insert-only, record_satellite (real and
-- synthetic rows never mix, invalid input, no rewrites), the weed signal's
-- statuses and levels, ops only, the owner's layer is demo only.
-- Seed: org b0..01, owner a0..01, field a0..03, expert a0..04, ops a0..05,
-- parcel c0..01. One transaction.
begin;
create extension if not exists pgtap with schema extensions;
select plan(50);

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
create function pg_temp.obs(p_day date, p_ndvi float8, p_fields jsonb default '{}') returns jsonb language sql immutable
as $$
  select jsonb_build_object(
    'parcel_id', 'c0000000-0000-4000-8000-000000000001', 'source', 'sentinel2_l2a', 'scene_id', 'S2_' || p_day,
    'observed_at', p_day || 'T08:20:00Z', 'fetched_at', (p_day + 1) || 'T04:00:00Z',
    'clear_fraction', 1, 'pixel_count', 200, 'ndvi_median', p_ndvi, 'ndvi_p10', p_ndvi - 0.05, 'ndvi_p90', p_ndvi + 0.05,
    'cell_size_m', 10, 'cells', jsonb_build_array(jsonb_build_array(37.45, 37.0, p_ndvi)),
    'method', 'sentinel2_ndvi', 'method_version', '0.1.0') || p_fields
$$;
create function pg_temp.rec(variadic p_obs jsonb[]) returns jsonb language sql
as $$ select private.record_satellite(jsonb_build_object('observations', to_jsonb(p_obs))) $$;
create function pg_temp.rec_error(p_obs jsonb) returns text language sql
as $$ select pg_temp.error_of(format('select private.record_satellite(%L::jsonb)', jsonb_build_object('observations', jsonb_build_array(p_obs)))) $$;
create function pg_temp.sig(p_as_of timestamptz) returns jsonb language sql
as $$ select private.parcel_weed_signal('c0000000-0000-4000-8000-000000000001', p_as_of) $$;
create function pg_temp.login(p_user uuid, p_demo boolean default false) returns void language plpgsql
as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated',
    'app_metadata', json_build_object('demo', p_demo))::text, true);
  set local role authenticated;
end;
$$;
grant execute on all functions in schema pg_temp to authenticated;

-- Privileges ----------------------------------------------------------------------------

select has_table('public', 'satellite_observation', 'satellite_observation exists');
select is((select count(*)::int from pg_trigger where tgrelid = 'public.satellite_observation'::regclass
           and tgname = 'zz_demo_read_only'), 1, 'demo write guard');
select ok(not has_table_privilege('authenticated', 'public.satellite_observation', 'INSERT')
  and not has_table_privilege('service_role', 'public.satellite_observation', 'INSERT')
  and not has_table_privilege('anon', 'public.satellite_observation', 'SELECT'), 'no API role writes, anon reads nothing');
select ok(not has_function_privilege('authenticated', 'private.record_satellite(jsonb)', 'EXECUTE')
  and not has_function_privilege('service_role', 'private.record_satellite(jsonb)', 'EXECUTE'), 'record_satellite has no API grant');
select ok(not has_function_privilege('anon', 'public.ops_weed_signals()', 'EXECUTE')
  and not has_function_privilege('anon', 'public.parcel_weed_layer(uuid)', 'EXECUTE'), 'anon calls neither reader');
select is(private.weed_signal_params() ->> 'calibrated', 'false', 'the parameters say they are not calibrated');
select is(pg_temp.error_of($$select private.weed_signal_params('weed-signal-v9')$$), '22023 invalid_input / version', 'unknown version');

-- record_satellite ----------------------------------------------------------------------

select is(pg_temp.sig('2026-11-20Z') ->> 'status', 'no_data', 'no observation');
select is(pg_temp.rec(pg_temp.obs('2026-07-05', 0.20), pg_temp.obs('2026-07-20', 0.21)), '{"inserted": 2, "skipped": 0}'::jsonb, 'two rows');
select is(pg_temp.rec(pg_temp.obs('2026-07-05', 0.30)), '{"inserted": 0, "skipped": 1}'::jsonb, 'the same scene and version is skipped');
select is(pg_temp.rec(pg_temp.obs('2026-07-05', 0.20, '{"method_version": "0.2.0"}')), '{"inserted": 1, "skipped": 0}'::jsonb,
  'another method version is another row');
select is((select org_id from public.satellite_observation limit 1), 'b0000000-0000-4000-8000-000000000001'::uuid, 'the org is the parcel''s');
select is(pg_temp.rec_error(pg_temp.obs('2026-07-06', 0.2, '{"source": "synthetic"}')),
  '22023 invalid_input / observations[0].source', 'no synthetic row for a real org');
select is(pg_temp.rec_error(pg_temp.obs('2026-07-06', 0.2, '{"parcel_id": "c0000000-0000-4000-8000-0000000000ff"}')),
  '22023 invalid_input / observations[0].parcel_id', 'unknown parcel');
select is(pg_temp.rec_error(pg_temp.obs('2026-07-06', 0.2, '{"ndvi_median": 1.4}')),
  '22023 invalid_input / observations[0]', 'NDVI out of range');
select is(pg_temp.rec_error(pg_temp.obs('2026-07-06', 0.2, '{"cells": [[37.4, 37.0]]}')),
  '22023 invalid_input / observations[0].cells', 'a cell has three numbers');
select is(pg_temp.rec_error(pg_temp.obs('2026-07-06', 0.2, '{"observed_at": null}')),
  '22023 invalid_input / observations[0]', 'observed_at is required');
select ok(pg_temp.error_of($$update public.satellite_observation set ndvi_median = 0$$) is not null, 'no update');
select ok(pg_temp.error_of($$delete from public.satellite_observation$$) is not null, 'no delete');

-- The signal ----------------------------------------------------------------------------

select is(pg_temp.sig('2026-07-22Z') ->> 'status', 'out_of_season', 'July is out of season');
select pg_temp.rec(pg_temp.obs('2026-10-20', 0.22));
select is(pg_temp.sig('2026-10-22Z') ->> 'status', 'no_base', 'two summer observations are too few');
select is(pg_temp.sig('2026-10-22Z') ->> 'level', null, 'no level without a base');
select pg_temp.rec(pg_temp.obs('2026-08-10', 0.20));
select is(pg_temp.sig('2026-10-22Z') ->> 'status', 'ok', 'a base and a low value');
select is(pg_temp.sig('2026-10-22Z') ->> 'level', 'none', 'below the threshold: none');
select is(round((pg_temp.sig('2026-10-22Z') ->> 'base')::numeric, 3), 0.200, 'the base is the summer median');
select pg_temp.rec(pg_temp.obs('2026-11-01', 0.29));
select is(pg_temp.sig('2026-11-02T06:00Z') ->> 'status', 'unconfirmed', 'one observation above the threshold is not confirmed');
select is(pg_temp.sig('2026-11-01T09:00Z') ->> 'level', 'none', 'a row is not known before it was fetched');
select pg_temp.rec(pg_temp.obs('2026-11-09', 0.32));
select is(pg_temp.sig('2026-11-10T06:00Z') ->> 'level', 'low', 'the lower of the two decides the level');
select pg_temp.rec(pg_temp.obs('2026-11-14', 0.36));
select is(pg_temp.sig('2026-11-15T06:00Z') ->> 'level', 'medium', 'both above 0.10');
select pg_temp.rec(pg_temp.obs('2026-11-19', 0.36));
select is(pg_temp.sig('2026-11-20T06:00Z') ->> 'level', 'high', 'both above 0.15');
select pg_temp.rec(pg_temp.obs('2026-11-21', 0.10, '{"clear_fraction": 0.5}'));
select is(pg_temp.sig('2026-11-22T06:00Z') ->> 'day', '2026-11-19', 'a cloudy scene is not used');
select is(pg_temp.sig('2027-01-15Z') ->> 'status', 'stale', 'an old observation is stale');
select is(pg_temp.sig('2027-01-15Z') ->> 'level', null, 'stale has no level');
select pg_temp.rec(pg_temp.obs('2027-02-20', 0.40));
select is(pg_temp.sig('2027-02-21T06:00Z') ->> 'status', 'unconfirmed', 'the observation before lies too far back');
select is(pg_temp.sig('2027-02-21T06:00Z') ->> 'base_year', '2026', 'in February the base is last summer');

-- Readers -------------------------------------------------------------------------------

select pg_temp.login('a0000000-0000-4000-8000-000000000005');
select is((select count(*)::int from public.ops_weed_signals() where parcel_id = 'c0000000-0000-4000-8000-000000000001'), 1, 'ops lists the parcel');
select ok((select count(*) from public.satellite_observation) > 0, 'staff read the rows');
reset role;
select pg_temp.login('a0000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.satellite_observation), 0, 'the owner reads no observation');
select is(pg_temp.error_of('select * from public.ops_weed_signals()'), '42501 forbidden', 'the owner calls no ops reader');
select is(public.parcel_weed_layer('c0000000-0000-4000-8000-000000000001'), null, 'no layer for a real parcel');
reset role;
select pg_temp.login('a0000000-0000-4000-8000-000000000004');
select is(pg_temp.error_of('select * from public.ops_weed_signals()'), '42501 forbidden', 'the expert calls no ops reader');
select is(pg_temp.error_of($$select public.parcel_weed_layer('c0000000-0000-4000-8000-0000000000ff')$$), '42501 forbidden', 'unknown parcel');
reset role;
select is((select count(*)::int from private.satellite_targets() where parcel_id = 'c0000000-0000-4000-8000-000000000001'), 1, 'the parcel is a target');

-- The owner's layer: a demo parcel's synthetic rows -----------------------------------------

insert into public.org (id, name, kind) values ('d1300000-0000-4000-8000-000000000085', 'pgTAP demo 85', 'other');
insert into public.parcel (id, org_id, name)
values ('d1310000-0000-4000-8000-000000000085', 'd1300000-0000-4000-8000-000000000085', 'Demo 85');
insert into private.demo_org (org_id, enabled, loaded_at) values ('d1300000-0000-4000-8000-000000000085', false, now());
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_app_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', 'd13a0000-0000-4000-8000-000000000085', 'authenticated',
        'authenticated', 'ziyaretci-85@demo.orchados.invalid', '', '{"demo": true}', now(), now());
insert into public.parcel_access (org_id, parcel_id, user_id, role, granted_by) values
  ('d1300000-0000-4000-8000-000000000085', 'd1310000-0000-4000-8000-000000000085',
   'd13a0000-0000-4000-8000-000000000085', 'owner', null);
create function pg_temp.demo(p_day date, p_ndvi float8, p_cells jsonb default '[]') returns jsonb language sql immutable
as $$ select pg_temp.obs(p_day, p_ndvi, jsonb_build_object('parcel_id', 'd1310000-0000-4000-8000-000000000085',
        'source', 'synthetic', 'cells', p_cells)) $$;
select is(pg_temp.rec_error(pg_temp.obs('2026-07-05', 0.2, '{"parcel_id": "d1310000-0000-4000-8000-000000000085"}')),
  '22023 invalid_input / observations[0].source', 'no real row for a demo org');
select pg_temp.rec(pg_temp.demo('2025-07-05', 0.20), pg_temp.demo('2025-07-20', 0.20), pg_temp.demo('2025-08-10', 0.20),
  pg_temp.demo('2026-04-20', 0.30, '[[37.1, 37.2, 0.22], [37.2, 37.2, 0.27], [37.3, 37.2, 0.31], [37.4, 37.2, 0.40]]'));
create temp table layer (v jsonb);
grant select, insert on layer to authenticated;
select pg_temp.login('d13a0000-0000-4000-8000-000000000085', true);
insert into layer select public.parcel_weed_layer('d1310000-0000-4000-8000-000000000085');
select is((select count(*)::int from public.satellite_observation), 0, 'the visitor reads no observation rows');
select is(pg_temp.error_of('select * from public.ops_weed_signals()'), '42501 forbidden', 'the visitor calls no ops reader');
reset role;
select is((select v ->> 'day' from layer), '2026-04-20', 'the newest in-season scene');
select is((select v ->> 'source' from layer), 'synthetic', 'the layer names its source');
select is((select jsonb_path_query_array(v, '$.cells[*][2]') from layer), '[0, 1, 2, 3]'::jsonb, 'levels 0 to 3 above the base');
select is((select count(*)::int from private.satellite_targets() where parcel_id = 'd1310000-0000-4000-8000-000000000085'), 0,
  'a demo parcel is no target');

select * from finish();
rollback;
