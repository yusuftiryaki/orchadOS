-- A demo parcel on a real place (20261202110000_demo_real_place; docs/uydu-izleme.md
-- §5): real satellite rows are taken and fetched for it only, the weed signal reads
-- one source at a time, the demo's layer shows the real rows when they make one and
-- the synthetic ones otherwise. One transaction.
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
-- Parcel "real" (on a real place) and "made" (made up) of a demo org.
create function pg_temp.obs(p_parcel text, p_source text, p_day date, p_ndvi float8, p_cells jsonb default '[]')
returns jsonb language sql immutable
as $$
  select jsonb_build_object(
    'parcel_id', case p_parcel when 'real' then 'd1310000-0000-4000-8000-000000000087'
                               else 'd1320000-0000-4000-8000-000000000087' end,
    'source', p_source, 'scene_id', p_source || '_' || p_day,
    'observed_at', p_day || 'T08:20:00Z', 'fetched_at', (p_day + 1) || 'T04:00:00Z',
    'clear_fraction', 1, 'pixel_count', 200, 'ndvi_median', p_ndvi, 'ndvi_p10', p_ndvi - 0.05, 'ndvi_p90', p_ndvi + 0.05,
    'cell_size_m', 10, 'cells', p_cells, 'method', 'test_ndvi', 'method_version', '0.1.0')
$$;
create function pg_temp.rec(variadic p_obs jsonb[]) returns jsonb language sql
as $$ select private.record_satellite(jsonb_build_object('observations', to_jsonb(p_obs))) $$;
create function pg_temp.rec_error(p_obs jsonb) returns text language sql
as $$ select pg_temp.error_of(format('select private.record_satellite(%L::jsonb)', jsonb_build_object('observations', jsonb_build_array(p_obs)))) $$;
create function pg_temp.layer() returns jsonb language plpgsql
as $$
declare v jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'd13a0000-0000-4000-8000-000000000087',
    'role', 'authenticated', 'app_metadata', json_build_object('demo', true))::text, true);
  set local role authenticated;
  v := public.parcel_weed_layer('d1310000-0000-4000-8000-000000000087');
  reset role;
  -- The visitor's claim would make the next write a demo write.
  perform set_config('request.jwt.claims', '', true);
  return v;
end;
$$;
grant execute on all functions in schema pg_temp to authenticated;

insert into public.org (id, name, kind) values ('d1300000-0000-4000-8000-000000000087', 'pgTAP demo 87', 'other');
insert into public.parcel (id, org_id, name) values
  ('d1310000-0000-4000-8000-000000000087', 'd1300000-0000-4000-8000-000000000087', 'Demo 87 real'),
  ('d1320000-0000-4000-8000-000000000087', 'd1300000-0000-4000-8000-000000000087', 'Demo 87 made');
insert into public.boundary (parcel_id, org_id, version, geom, source)
select x.id, 'd1300000-0000-4000-8000-000000000087', 1,
  extensions.st_geomfromtext('POLYGON((37.799 36.806,37.800 36.806,37.800 36.807,37.799 36.807,37.799 36.806))', 4326),
  'owner_declared'
from (values ('d1310000-0000-4000-8000-000000000087'::uuid), ('d1320000-0000-4000-8000-000000000087'::uuid)) x (id);
insert into private.demo_org (org_id, enabled, loaded_at) values ('d1300000-0000-4000-8000-000000000087', false, now());
insert into private.demo_parcel (parcel_id, org_id, sort_order) values
  ('d1310000-0000-4000-8000-000000000087', 'd1300000-0000-4000-8000-000000000087', 1),
  ('d1320000-0000-4000-8000-000000000087', 'd1300000-0000-4000-8000-000000000087', 2);
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_app_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', 'd13a0000-0000-4000-8000-000000000087', 'authenticated',
        'authenticated', 'ziyaretci-87@demo.orchados.invalid', '', '{"demo": true}', now(), now());
insert into public.parcel_access (org_id, parcel_id, user_id, role, granted_by) values
  ('d1300000-0000-4000-8000-000000000087', 'd1310000-0000-4000-8000-000000000087',
   'd13a0000-0000-4000-8000-000000000087', 'owner', null);

-- The flag ------------------------------------------------------------------------------

select col_default_is('private', 'demo_parcel', 'real_location', 'false', 'a demo parcel is made up unless said');
select ok(not has_function_privilege('authenticated', 'private.is_demo_real_place(uuid)', 'EXECUTE')
  and not has_function_privilege('service_role', 'private.parcel_weed_signal(uuid, timestamptz, text)', 'EXECUTE'),
  'no API grant');
select is(pg_temp.rec_error(pg_temp.obs('real', 'sentinel2_l2a', '2026-07-05', 0.2)),
  '22023 invalid_input / observations[0].source', 'no real row before the flag');
select is((select count(*)::int from private.satellite_targets()
           where parcel_id in ('d1310000-0000-4000-8000-000000000087', 'd1320000-0000-4000-8000-000000000087')), 0,
  'no demo parcel is a target before the flag');

update private.demo_parcel set real_location = true where parcel_id = 'd1310000-0000-4000-8000-000000000087';

select is((select array_agg(parcel_id)::text from private.satellite_targets()
           where parcel_id in ('d1310000-0000-4000-8000-000000000087', 'd1320000-0000-4000-8000-000000000087')),
  '{d1310000-0000-4000-8000-000000000087}', 'the demo parcel on a real place is a target, the made-up one not');
select is(pg_temp.rec_error(pg_temp.obs('made', 'sentinel2_l2a', '2026-07-05', 0.2)),
  '22023 invalid_input / observations[0].source', 'no real row for a made-up demo parcel');

-- The synthetic fallback -----------------------------------------------------------------

select is(pg_temp.rec(
  pg_temp.obs('real', 'synthetic', '2025-07-05', 0.20), pg_temp.obs('real', 'synthetic', '2025-07-20', 0.20),
  pg_temp.obs('real', 'synthetic', '2025-08-10', 0.20),
  pg_temp.obs('real', 'synthetic', '2026-04-20', 0.30, '[[37.7995, 36.8065, 0.31]]'),
  pg_temp.obs('made', 'synthetic', '2025-07-05', 0.20)), '{"skipped": 0, "inserted": 5}'::jsonb,
  'synthetic rows on both demo parcels');
select is(pg_temp.layer() ->> 'source', 'synthetic', 'synthetic layer before any real row');

-- Real rows: a layer only once they make one -------------------------------------------------

select is(pg_temp.rec(pg_temp.obs('real', 'sentinel2_l2a', '2026-11-20', 0.25, '[[37.7995, 36.8065, 0.26]]')),
  '{"skipped": 0, "inserted": 1}'::jsonb, 'a real row on the demo parcel on a real place');
select is(pg_temp.layer() ->> 'source', 'synthetic', 'a real scene without a real base: still synthetic');
select is(private.parcel_weed_signal('d1310000-0000-4000-8000-000000000087', '2026-11-22', 'sentinel2_l2a') ->> 'status',
  'no_base', 'the real signal reads real rows only');
select is((private.parcel_weed_signal('d1310000-0000-4000-8000-000000000087', '2026-04-22', 'synthetic') ->> 'base')::float8,
  0.2::float8, 'the synthetic signal reads synthetic rows only');
select is((private.parcel_weed_signal('d1310000-0000-4000-8000-000000000087', '2026-04-22', 'synthetic') ->> 'observations')::int,
  4, 'four synthetic days');

select pg_temp.rec(
  pg_temp.obs('real', 'sentinel2_l2a', '2026-07-08', 0.17), pg_temp.obs('real', 'sentinel2_l2a', '2026-07-28', 0.17),
  pg_temp.obs('real', 'sentinel2_l2a', '2026-08-17', 0.17),
  pg_temp.obs('real', 'sentinel2_l2a', '2026-11-25', 0.30,
    '[[37.7995, 36.8065, 0.18], [37.7996, 36.8065, 0.24], [37.7997, 36.8065, 0.28], [37.7998, 36.8065, 0.40]]'));
select is(pg_temp.layer() ->> 'source', 'sentinel2_l2a', 'real rows with a real base make the layer');
select is(pg_temp.layer() ->> 'day', '2026-11-25', 'the newest real scene in season');
select is(jsonb_path_query_array(pg_temp.layer(), '$.cells[*][2]'), '[0, 1, 2, 3]'::jsonb, 'levels above the real base');
select is((private.parcel_weed_signal('d1310000-0000-4000-8000-000000000087', '2026-11-26', 'sentinel2_l2a') ->> 'base')::float8,
  0.17::float8, 'the real base is the real summer');

-- Real parcels: unchanged ------------------------------------------------------------------

select is(pg_temp.error_of($$select private.record_satellite('{"observations": [{"parcel_id": "c0000000-0000-4000-8000-000000000001", "source": "synthetic"}]}'::jsonb)$$),
  '22023 invalid_input / observations[0].source', 'no synthetic row for a real org');
select is((select count(*)::int from private.satellite_targets() where parcel_id = 'c0000000-0000-4000-8000-000000000001'),
  1, 'a real parcel with a boundary stays a target');

select * from finish();
rollback;
