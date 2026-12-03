-- İP24 hourly weather (20261207100000_weather_hourly; docs/gecmisi-canlandirma.md,
-- docs/veri-modeli.md "Saatlik hava (İP24)"): table, insert-only, demo guard,
-- record_weather_hourly (blocks, no rewrites, final after preliminary, invalid
-- input), parcel_weather_hourly (7 days, access, source priority) and
-- parcel_weather_events (kinds, runs, last two years, newest first, 12).
-- Seed: org b0..01, owner a0..01 and viewer a0..02 of parcel c0..01 (boundary
-- near 37.00 N, 37.45 E), expert a0..04. Synthetic cell (37.0, 37.45, 0.1°).
-- Dates are in the year before the current one (Y), so the events always fall
-- in the last two years; one frost in Y - 4 falls out of them.
begin;
create extension if not exists pgtap with schema extensions;
select plan(42);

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
-- Local midnight (Europe/Istanbul) of MM-DD in year Y - p_back.
create function pg_temp.d(p_md text, p_back int default 1) returns timestamptz language sql stable
as $$
  select (make_date(extract(year from now())::int - p_back, left(p_md, 2)::int, right(p_md, 2)::int)::timestamp)
    at time zone 'Europe/Istanbul'
$$;
create function pg_temp.day(p_md text, p_back int default 1) returns date language sql stable
as $$ select make_date(extract(year from now())::int - p_back, left(p_md, 2)::int, right(p_md, 2)::int) $$;
-- A block of the synthetic cell; p_over overrides keys.
create function pg_temp.block(p_start timestamptz, p_t jsonb, p_over jsonb default '{}') returns jsonb
language sql stable
as $$
  select jsonb_build_object(
    'source', 'synthetic', 'grid_lat', 37.0, 'grid_lon', 37.45,
    'start_utc', to_char(p_start at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'status', 'final', 't_c', p_t) || p_over
$$;
create function pg_temp.rec(variadic p_blocks jsonb[]) returns jsonb language sql
as $$
  select private.record_weather_hourly(jsonb_build_object(
    'fetched_at', '2026-01-01T00:00:00Z', 'dataset', 'orchados-synthetic-weather-v1', 'method_version', '1.0.0',
    'cells', jsonb_build_array(jsonb_build_object(
      'source', 'synthetic', 'grid_lat', 37.0, 'grid_lon', 37.45, 'resolution_deg', 0.1, 'elevation_m', 850)),
    'hourly', to_jsonb(p_blocks)))
$$;
create function pg_temp.rec_error(p_block jsonb) returns text language sql
as $$
  select pg_temp.error_of(format('select private.record_weather_hourly(%L::jsonb)',
    jsonb_build_object('fetched_at', '2026-01-01T00:00:00Z', 'dataset', 'x', 'method_version', '1.0.0',
                       'hourly', jsonb_build_array(p_block))))
$$;
-- 24 values: p_base everywhere, p_set {"hour": value} overrides.
create function pg_temp.day24(p_base float8, p_set jsonb default '{}') returns jsonb language sql immutable
as $$
  select jsonb_agg(coalesce((p_set ->> k::text)::float8, p_base) order by k) from generate_series(0, 23) k
$$;
-- A reader as a user (demo claim optional); text, or the error.
create function pg_temp.as_user(p_user uuid, p_sql text, p_demo boolean default false) returns text language plpgsql
as $$
declare v text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated',
    'app_metadata', json_build_object('demo', p_demo))::text, true);
  set local role authenticated;
  begin
    execute p_sql into v;
  exception when others then
    v := sqlstate || ' ' || sqlerrm;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return v;
end;
$$;
grant execute on all functions in schema pg_temp to authenticated;

-- Table and privileges ------------------------------------------------------------------------

select has_table('public', 'weather_hourly', 'weather_hourly exists');
select is(
  (select count(*)::int from pg_trigger where tgrelid = 'public.weather_hourly'::regclass and tgname = 'zz_demo_read_only'),
  1, 'weather_hourly carries the demo write guard');
select ok(
  not has_function_privilege('authenticated', 'private.record_weather_hourly(jsonb)', 'EXECUTE')
  and not has_function_privilege('service_role', 'private.record_weather_hourly(jsonb)', 'EXECUTE'),
  'record_weather_hourly has no API grant');
select ok(
  has_function_privilege('authenticated', 'public.parcel_weather_hourly(uuid, timestamptz, timestamptz)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.parcel_weather_hourly(uuid, timestamptz, timestamptz)', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.parcel_weather_events(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.parcel_weather_events(uuid)', 'EXECUTE'),
  'the readers are for signed-in users only');
select ok(
  not has_table_privilege('authenticated', 'public.weather_hourly', 'SELECT')
  and not has_table_privilege('anon', 'public.weather_hourly', 'SELECT'),
  'signed-in users do not read weather_hourly directly (only through the readers)');

-- record_weather_hourly -------------------------------------------------------------------------

-- Frost: 04-04 05:00 local -1.8, 04-05 05:00 -0.5 (one run); 01-10 -5 (outside the window).
-- Downpour: 06-10, ten hours of 2.5 mm ending 10:00..19:00 local. Hot: 07-20 39, 07-22 38.
select is(
  pg_temp.rec(
    pg_temp.block(pg_temp.d('04-04'), pg_temp.day24(3, '{"4": -1.2, "5": -1.8}')
      || pg_temp.day24(4, '{"5": -0.5}')),
    pg_temp.block(pg_temp.d('01-10'), pg_temp.day24(1, '{"6": -5}')),
    pg_temp.block(pg_temp.d('06-10'), pg_temp.day24(18), jsonb_build_object(
      'precip_mm', (select jsonb_agg(case when k between 10 and 19 then 2.5 else 0 end order by k) from generate_series(0, 23) k),
      'wind_u_ms', pg_temp.day24(-2), 'wind_v_ms', pg_temp.day24(1.5), 'dewpoint_c', pg_temp.day24(12))),
    pg_temp.block(pg_temp.d('07-20'), pg_temp.day24(30, '{"15": 39}')),
    pg_temp.block(pg_temp.d('07-22'), pg_temp.day24(30, '{"14": 38}')),
    pg_temp.block(pg_temp.d('04-04', 4), pg_temp.day24(2, '{"5": -3}'))),
  '{"cells_inserted": 1, "hourly_inserted": 168, "hourly_skipped": 0}'::jsonb,
  'record_weather_hourly writes the cell and every hour of the blocks');
select is(
  pg_temp.rec(pg_temp.block(pg_temp.d('07-20'), pg_temp.day24(30, '{"15": 39}'))),
  '{"cells_inserted": 0, "hourly_inserted": 0, "hourly_skipped": 24}'::jsonb,
  'a repeated load writes nothing');
select is(
  pg_temp.rec(pg_temp.block(pg_temp.d('07-20'), '[30, null, 31]'::jsonb, '{"fetched_at": "2026-02-01T00:00:00Z"}')),
  '{"cells_inserted": 0, "hourly_inserted": 1, "hourly_skipped": 1}'::jsonb,
  'a null t_c leaves the hour out; a changed value is a new row');
select is(
  pg_temp.rec(pg_temp.block(pg_temp.d('07-22'), '[25]'::jsonb,
    '{"status": "preliminary", "fetched_at": "2026-03-01T00:00:00Z"}')),
  '{"cells_inserted": 0, "hourly_inserted": 0, "hourly_skipped": 1}'::jsonb,
  'a preliminary row does not follow a final one');
-- A preliminary hour, then its final value.
select pg_temp.rec(pg_temp.block(pg_temp.d('08-01'), '[20]'::jsonb,
  '{"status": "preliminary", "fetched_at": "2026-01-02T00:00:00Z"}'));
select is(
  pg_temp.rec(pg_temp.block(pg_temp.d('08-01'), '[21]'::jsonb, '{"fetched_at": "2026-01-01T12:00:00Z"}')),
  '{"cells_inserted": 0, "hourly_inserted": 1, "hourly_skipped": 0}'::jsonb,
  'the final row comes next to the preliminary one');
select is(
  (select t_c from private.weather_hourly_valid(
    (select id from public.weather_cell where source = 'synthetic'), pg_temp.d('08-01'), pg_temp.d('08-01'))),
  21::float8, 'the valid row is the final one, even when fetched before the preliminary one');
select is(
  (select count(*)::int from public.weather_hourly where hour_utc = pg_temp.d('07-20')),
  1, 'the repeated hour has one row');
select is(
  (select array_agg(distinct method) from public.weather_hourly),
  array['weather_hourly'], 'a block without method gets weather_hourly, not the daily default');
select pg_temp.rec(pg_temp.block(pg_temp.d('02-15'), '[22]'::jsonb, '{"method": "weather_hourly_test"}'));
select is(
  (select method from public.weather_hourly where hour_utc = pg_temp.d('02-15')),
  'weather_hourly_test', 'the block''s method is stored');

select is(pg_temp.rec_error(pg_temp.block('2026-01-01T00:30:00Z', '[1]')),
  '22023 invalid_input / hourly[0].start_utc', 'start_utc must be on the hour');
select is(pg_temp.rec_error(pg_temp.block('2026-01-01T00:00:00Z', '[1, 2]', '{"precip_mm": [0]}')),
  '22023 invalid_input / hourly[0].precip_mm', 'every array has the length of t_c');
select is(pg_temp.rec_error(pg_temp.block('2026-01-01T00:00:00Z', '[71]')),
  '22023 invalid_input / hourly[0].t_c', 't_c above 70 °C is rejected');
select is(pg_temp.rec_error(pg_temp.block('2026-01-01T00:00:00Z', '[1]', '{"precip_mm": [-0.1]}')),
  '22023 invalid_input / hourly[0].precip_mm', 'negative rain is rejected');
select is(pg_temp.rec_error(pg_temp.block('2026-01-01T00:00:00Z', '[1]', '{"wind_u_ms": ["2"]}')),
  '22023 invalid_input / hourly[0].wind_u_ms', 'a value must be a number or null');
select is(pg_temp.rec_error(pg_temp.block('2026-01-01T00:00:00Z', '[1]', '{"status": "draft"}')),
  '22023 invalid_input / hourly[0].status', 'status is preliminary or final');
select is(pg_temp.rec_error(pg_temp.block('2026-01-01T00:00:00Z', '[]')),
  '22023 invalid_input / hourly[0].t_c', 'an empty block is rejected');
select is(pg_temp.rec_error(pg_temp.block('2026-01-01T00:00:00Z', '[1]', '{"grid_lat": 10.0}')),
  '22023 invalid_input / hourly[0].cell', 'an unknown cell is rejected');
select isnt(pg_temp.error_of($$ update public.weather_hourly set t_c = 0 $$), null,
  'weather_hourly is insert-only');

-- parcel_weather_hourly --------------------------------------------------------------------------

select is(
  pg_temp.as_user('a0000000-0000-4000-8000-000000000001', format(
    $$ select jsonb_agg(jsonb_build_array(to_char(hour_utc at time zone 'Europe/Istanbul', 'HH24'), t_c, source)
         order by hour_utc)::text
       from public.parcel_weather_hourly('c0000000-0000-4000-8000-000000000001', %L, %L) $$,
    pg_temp.d('04-04') + interval '4 hours', pg_temp.d('04-04') + interval '6 hours'))::jsonb,
  '[["04", -1.2, "synthetic"], ["05", -1.8, "synthetic"], ["06", 3, "synthetic"]]'::jsonb,
  'the owner reads the hours of the range, the source on every row');
select is(
  pg_temp.as_user('a0000000-0000-4000-8000-000000000001', format(
    $$ select jsonb_build_array(sum(precip_mm), min(wind_u_ms), max(dewpoint_c), count(*))::text
       from public.parcel_weather_hourly('c0000000-0000-4000-8000-000000000001', %L, %L) $$,
    pg_temp.d('06-10'), pg_temp.d('06-10') + interval '23 hours'))::jsonb,
  '[25, -2, 12, 24]'::jsonb, 'rain, wind and dewpoint come with the hours');
select is(
  pg_temp.as_user('a0000000-0000-4000-8000-000000000002', format(
    $$ select count(*)::text from public.parcel_weather_hourly('c0000000-0000-4000-8000-000000000001', %L, %L) $$,
    pg_temp.d('04-04'), pg_temp.d('04-11'))),
  '48', 'the viewer reads seven days (168 hours apart)');
select is(
  pg_temp.as_user('a0000000-0000-4000-8000-000000000004', format(
    $$ select count(*)::text from public.parcel_weather_hourly('c0000000-0000-4000-8000-000000000001', %L, %L) $$,
    pg_temp.d('05-01'), pg_temp.d('05-03'))),
  '0', 'an org member (expert) reads; no data is no rows');
select is(
  pg_temp.as_user('a0000000-0000-4000-8000-000000000001', format(
    $$ select count(*)::text from public.parcel_weather_hourly('c0000000-0000-4000-8000-000000000001', %L, %L) $$,
    pg_temp.d('04-04'), pg_temp.d('04-11') + interval '1 hour')),
  '22023 invalid_input', 'more than seven days is rejected');
select is(
  pg_temp.as_user('a0000000-0000-4000-8000-000000000001', format(
    $$ select count(*)::text from public.parcel_weather_hourly('c0000000-0000-4000-8000-000000000001', %L, %L) $$,
    pg_temp.d('04-05'), pg_temp.d('04-04'))),
  '22023 invalid_input', 'from after to is rejected');

-- Another org and a demo org.
insert into public.org (id, name, kind) values
  ('d2400000-0000-4000-8000-000000000001', 'pgTAP replay other org', 'other'),
  ('d2400000-0000-4000-8000-00000000000d', 'pgTAP replay demo org', 'other');
insert into public.parcel (id, org_id, name, status, position, position_uncertainty_m) values
  ('d2410000-0000-4000-8000-000000000001', 'd2400000-0000-4000-8000-000000000001', 'Other', 'registered',
   extensions.st_setsrid(extensions.st_makepoint(37.46, 37.01), 4326), 50),
  ('d2410000-0000-4000-8000-00000000000d', 'd2400000-0000-4000-8000-00000000000d', 'Demo', 'active_monitoring',
   extensions.st_setsrid(extensions.st_makepoint(36.0, 36.0), 4326), 50);
insert into private.demo_org (org_id, enabled, loaded_at) values ('d2400000-0000-4000-8000-00000000000d', false, now());
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_app_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', 'd24a0000-0000-4000-8000-00000000000d', 'authenticated',
        'authenticated', 'ziyaretci-95@demo.orchados.invalid', '', '{"demo": true}', now(), now());
insert into public.parcel_access (org_id, parcel_id, user_id, role, granted_by) values
  ('d2400000-0000-4000-8000-00000000000d', 'd2410000-0000-4000-8000-00000000000d',
   'd24a0000-0000-4000-8000-00000000000d', 'owner', null);

select is(
  pg_temp.as_user('a0000000-0000-4000-8000-000000000001',
    $$ select count(*)::text from public.parcel_weather_hourly('d2410000-0000-4000-8000-000000000001', now() - interval '1 day', now()) $$),
  '42501 forbidden', 'a parcel of another org is forbidden');
select is(
  pg_temp.as_user('a0000000-0000-4000-8000-000000000001',
    $$ select count(*)::text from public.parcel_weather_events('d2410000-0000-4000-8000-000000000001') $$),
  '42501 forbidden', 'its events too');
select is(
  pg_temp.as_user('d24a0000-0000-4000-8000-00000000000d',
    $$ select count(*)::text from public.parcel_weather_hourly('d2410000-0000-4000-8000-00000000000d', now() - interval '1 day', now()) $$,
    true),
  '0', 'a demo visitor reads the demo parcel (no cell there: no rows)');
select is(
  pg_temp.as_user('d24a0000-0000-4000-8000-00000000000d',
    $$ select count(*)::text from public.parcel_weather_hourly('c0000000-0000-4000-8000-000000000001', now() - interval '1 day', now()) $$,
    true),
  '42501 forbidden', 'a demo visitor cannot read a real parcel');

-- parcel_weather_events ----------------------------------------------------------------------------

select is(
  pg_temp.as_user('a0000000-0000-4000-8000-000000000001', $$
    select jsonb_agg(jsonb_build_array(kind, first_day, last_day, peak_value,
      to_char(peak_hour_utc at time zone 'Europe/Istanbul', 'MM-DD HH24')))::text
    from public.parcel_weather_events('c0000000-0000-4000-8000-000000000001') $$)::jsonb,
  jsonb_build_array(
    jsonb_build_array('hot', pg_temp.day('07-22'), pg_temp.day('07-22'), 38, '07-22 14'),
    jsonb_build_array('hot', pg_temp.day('07-20'), pg_temp.day('07-20'), 39, '07-20 15'),
    jsonb_build_array('downpour', pg_temp.day('06-10'), pg_temp.day('06-10'), 25, '06-10 10'),
    jsonb_build_array('late_frost', pg_temp.day('04-04'), pg_temp.day('04-05'), -1.8, '04-04 05')),
  'events: hot days, a downpour, one late frost run of two nights; newest first; not the January frost nor Y - 4');
select is(
  pg_temp.as_user('a0000000-0000-4000-8000-000000000002',
    $$ select count(*)::text from public.parcel_weather_events('c0000000-0000-4000-8000-000000000001') $$),
  '4', 'the viewer reads the events');
select is(
  pg_temp.as_user('d24a0000-0000-4000-8000-00000000000d',
    $$ select count(*)::text from public.parcel_weather_events('d2410000-0000-4000-8000-00000000000d') $$, true),
  '0', 'no hourly data: no events, no error');

-- A downpour day: the rain of the hours ending in the local day (00:00 ends the day before).
select pg_temp.rec(pg_temp.block(pg_temp.d('09-01') - interval '1 hour', '[15, 15]'::jsonb,
  '{"precip_mm": [0, 20]}'));
select is(
  pg_temp.as_user('a0000000-0000-4000-8000-000000000001', $$
    select string_agg(first_day::text, ',' order by first_day desc) from public.parcel_weather_events('c0000000-0000-4000-8000-000000000001')
    where kind = 'downpour' $$),
  pg_temp.day('08-31')::text || ',' || pg_temp.day('06-10')::text,
  'rain stamped local 00:00 belongs to the day before');

-- At most 12: fourteen single hot days every other day of August.
select pg_temp.rec(variadic array(
  select pg_temp.block(pg_temp.d('08-02') + make_interval(days => 2 * k), pg_temp.day24(30, '{"14": 40}'))
  from generate_series(0, 13) k));
select is(
  pg_temp.as_user('a0000000-0000-4000-8000-000000000001',
    $$ select count(*)::text from public.parcel_weather_events('c0000000-0000-4000-8000-000000000001') $$),
  '12', 'at most twelve events');
select is(
  pg_temp.as_user('a0000000-0000-4000-8000-000000000001', $$
    select (min(last_day) > make_date(extract(year from now())::int - 1, 7, 1))::text
    from public.parcel_weather_events('c0000000-0000-4000-8000-000000000001') $$),
  'true', 'the newest twelve');

-- Source priority: an era5_land cell with hourly rows outranks the synthetic one.
select private.record_weather_hourly(jsonb_build_object(
  'fetched_at', '2026-01-01T00:00:00Z', 'dataset', 'reanalysis-era5-land', 'method_version', '1.0.0',
  'cells', jsonb_build_array(jsonb_build_object(
    'source', 'era5_land', 'grid_lat', 37.0, 'grid_lon', 37.45, 'resolution_deg', 0.1)),
  'hourly', jsonb_build_array(jsonb_build_object(
    'source', 'era5_land', 'grid_lat', 37.0, 'grid_lon', 37.45,
    'start_utc', to_char(pg_temp.d('04-04') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'status', 'preliminary', 't_c', '[7.5]'::jsonb))));
select is(
  pg_temp.as_user('a0000000-0000-4000-8000-000000000001', format(
    $$ select jsonb_agg(jsonb_build_array(t_c, status, source, dataset))::text
       from public.parcel_weather_hourly('c0000000-0000-4000-8000-000000000001', %L, %L) $$,
    pg_temp.d('04-04'), pg_temp.d('04-04') + interval '2 hours'))::jsonb,
  '[[7.5, "preliminary", "era5_land", "reanalysis-era5-land"]]'::jsonb,
  'era5_land outranks synthetic once its cell has hourly rows');
select is(
  pg_temp.as_user('a0000000-0000-4000-8000-000000000001',
    $$ select count(*)::text from public.parcel_weather_events('c0000000-0000-4000-8000-000000000001') $$),
  '0', 'the events follow the same source');

select is(
  (select jsonb_object_agg(table_name, deleted) -> 'public.weather_hourly' from testing.purge_weather('era5_land')),
  '1'::jsonb, 'purge_weather removes the hourly rows of its source');

select * from finish();
rollback;
