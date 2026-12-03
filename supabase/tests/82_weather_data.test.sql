-- İP19 weather data (20261127100000_weather_data; docs/veri-modeli.md "Hava
-- verisi (İP19)", docs/metodoloji.md 9.1): tables and privileges, insert-only,
-- record_weather (no rewrites, invalid input), the valid row and p_as_of
-- (preliminary -> final keeps a published report), chill season, water year,
-- late frost window, hot days, GDD, normal ratios, coverage, source fallback,
-- fetch points, readers' authorization (owner, viewer, expert, other org,
-- demo visitor, anon), testing.purge_weather.
-- Seed: org b0..01, owner a0..01 and viewer a0..02 of parcel c0..01 (boundary
-- v2 near 37.00 N, 37.45 E), expert a0..04. One transaction.
--
-- Synthetic data in cell A (37.00 N, 37.45 E, 0.1°), 2023-10-01 .. 2025-10-31,
-- all final, fetched 2026-01-01: t_min 5, t_max 20, t_mean 12, precip 1,
-- et0 3, chill 2 h and 0.5 portions a day, except
--   2024-01-10 t_min -16       2024-05-15 t_min 2      2024-08-20 t_max 38
--   2024-03-14 t_min -1        2024-05-16 t_min -2     2024-08-21 t_max 37.9
--   2024-03-15 t_min -0.5      2024-06-30 t_max 38     2024-04-11 precip 0.9
--   2024-04-20 t_min 1.5       2024-07-01 t_max 39
-- Normals 1991-2020 for every calendar day: precip 0.8, chill 2.5 h,
-- 0.4 portions; 02-29 precip 10.
begin;
create extension if not exists pgtap with schema extensions;
select plan(103);

select testing.reset_to_seed();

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
-- Numbers rounded to 6 decimals (sums of doubles), recursively.
create function pg_temp.rj(p jsonb) returns jsonb language plpgsql immutable
as $$
begin
  return case jsonb_typeof(p)
    when 'number' then to_jsonb(round((p #>> '{}')::numeric, 6))
    when 'object' then (select coalesce(jsonb_object_agg(e.k, pg_temp.rj(e.v)), '{}') from jsonb_each(p) e (k, v))
    when 'array' then (select coalesce(jsonb_agg(pg_temp.rj(a.v) order by a.i), '[]')
                       from jsonb_array_elements(p) with ordinality a (v, i))
    else p end;
end;
$$;
-- The summary as an authenticated user (demo claim optional), numbers rounded.
create function pg_temp.summary(p_user uuid, p_parcel uuid, p_from date, p_to date, p_as_of timestamptz default null,
                                p_demo boolean default false)
returns jsonb language plpgsql
as $$
declare
  v jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated',
    'app_metadata', json_build_object('demo', p_demo))::text, true);
  set local role authenticated;
  v := public.parcel_weather_summary(p_parcel, p_from, p_to, p_as_of);
  reset role;
  return pg_temp.rj(v);
end;
$$;
-- The seed owner's summary of the seed parcel.
create function pg_temp.s(p_from date, p_to date, p_as_of timestamptz default null) returns jsonb language sql
as $$ select pg_temp.summary('a0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001',
                             p_from, p_to, p_as_of) $$;
create function pg_temp.n(p jsonb, p_path text) returns numeric language sql immutable
as $$ select round((p #>> string_to_array(p_path, '.'))::numeric, 6) $$;
create function pg_temp.t(p jsonb, p_path text) returns text language sql immutable
as $$ select p #>> string_to_array(p_path, '.') $$;
create function pg_temp.daily_item(p_day date, p_fields jsonb) returns jsonb language sql immutable
as $$
  select jsonb_build_object(
    'source', 'synthetic', 'grid_lat', 37.0, 'grid_lon', 37.45, 'day', p_day,
    't_min_c', 5, 't_max_c', 20, 't_mean_c', 12, 'precip_mm', 1, 'et0_mm', 3,
    'chill_hours', 2, 'chill_portions', 0.5, 'hours_count', 24, 'status', 'final') || p_fields
$$;
create function pg_temp.record_error(p_payload jsonb) returns text language sql
as $$ select pg_temp.error_of(format('select private.record_weather(%L::jsonb)', p_payload)) $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

-- Tables and privileges --------------------------------------------------------------------

select has_table('public', 'weather_cell', 'weather_cell exists');
select has_table('public', 'weather_daily', 'weather_daily exists');
select has_table('public', 'weather_normal', 'weather_normal exists');
select is(
  (select count(*)::int from pg_trigger
   where tgrelid in ('public.weather_cell'::regclass, 'public.weather_daily'::regclass, 'public.weather_normal'::regclass)
     and tgname = 'zz_demo_read_only'),
  3, 'the three weather tables carry the demo write guard');
select ok(
  has_table_privilege('authenticated', 'public.weather_cell', 'SELECT')
  and has_table_privilege('authenticated', 'public.weather_daily', 'SELECT')
  and has_table_privilege('authenticated', 'public.weather_normal', 'SELECT'),
  'authenticated reads the weather tables');
select ok(
  not has_table_privilege('anon', 'public.weather_cell', 'SELECT')
  and not has_table_privilege('anon', 'public.weather_daily', 'SELECT')
  and not has_table_privilege('anon', 'public.weather_normal', 'SELECT'),
  'anon reads no weather table');
select ok(
  not has_table_privilege('authenticated', 'public.weather_daily', 'INSERT')
  and not has_table_privilege('authenticated', 'public.weather_daily', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.weather_daily', 'DELETE')
  and not has_table_privilege('service_role', 'public.weather_daily', 'INSERT')
  and not has_table_privilege('service_role', 'public.weather_cell', 'INSERT')
  and not has_table_privilege('service_role', 'public.weather_normal', 'INSERT'),
  'no API role writes weather rows');
select ok(
  not has_function_privilege('authenticated', 'private.record_weather(jsonb)', 'EXECUTE')
  and not has_function_privilege('anon', 'private.record_weather(jsonb)', 'EXECUTE')
  and not has_function_privilege('service_role', 'private.record_weather(jsonb)', 'EXECUTE'),
  'record_weather has no API grant');
select ok(
  has_function_privilege('authenticated', 'public.parcel_weather_summary(uuid, date, date, timestamptz)', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.parcel_weather_daily(uuid, date, date, timestamptz)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.parcel_weather_summary(uuid, date, date, timestamptz)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.parcel_weather_daily(uuid, date, date, timestamptz)', 'EXECUTE'),
  'the readers are granted to authenticated, not anon');
select is(
  (select array_agg(k order by k) from jsonb_object_keys(private.weather_params()) k
   where k in ('chill_hours_min_c', 'chill_hours_max_c', 'chill_start', 'hot_day_tmax_c', 'kernel_fill_window',
               'frost_day_tmin_c', 'late_frost_window', 'late_frost_alert_tmin_c', 'severe_cold_tmin_c', 'gdd_base_c',
               'gdd_start', 'water_year_start', 'bloom_window', 'bloom_rainy_day_mm', 'normal_period',
               'precip_normal_band', 'chill_normal_band', 'chill_reference_kerman_cp', 'coverage_min',
               'first_visit_days', 'elevation_note_m', 'water_year_min_days')),
  array['bloom_rainy_day_mm', 'bloom_window', 'chill_hours_max_c', 'chill_hours_min_c', 'chill_normal_band',
        'chill_reference_kerman_cp', 'chill_start', 'coverage_min', 'elevation_note_m', 'first_visit_days',
        'frost_day_tmin_c', 'gdd_base_c', 'gdd_start', 'hot_day_tmax_c', 'kernel_fill_window',
        'late_frost_alert_tmin_c', 'late_frost_window', 'normal_period', 'precip_normal_band',
        'severe_cold_tmin_c', 'water_year_min_days', 'water_year_start'],
  'weather_params carries every key of metodoloji 9.1');
select is(
  private.weather_params() -> 'kernel_fill_window', '{"from": "07-01", "to": "08-20"}'::jsonb,
  'kernel_fill_window is a machine-readable window');
select ok(
  pg_temp.error_of($$ select private.weather_params('weather-v0') $$) like '22023 invalid_input%',
  'an unknown parameter set is invalid_input');

-- record_weather ---------------------------------------------------------------------------

create temporary table loads (k text primary key, r jsonb) on commit drop;
create temporary table base_payload on commit drop as
select jsonb_build_object(
  'dataset', 'pgtap', 'method_version', 'pgtap-1', 'fetched_at', '2026-01-01T00:00:00Z',
  'cells', jsonb_build_array(jsonb_build_object(
    'source', 'synthetic', 'grid_lat', 37.0, 'grid_lon', 37.45, 'resolution_deg', 0.1, 'elevation_m', 850)),
  'daily', (
    select jsonb_agg(pg_temp.daily_item(g::date, coalesce(o.fields, '{}')) order by g)
    from generate_series('2023-10-01'::timestamp, '2025-10-31'::timestamp, interval '1 day') g
    left join (values
      ('2024-01-10'::date, '{"t_min_c": -16}'::jsonb),
      ('2024-03-14', '{"t_min_c": -1}'),
      ('2024-03-15', '{"t_min_c": -0.5}'),
      ('2024-04-20', '{"t_min_c": 1.5}'),
      ('2024-05-15', '{"t_min_c": 2}'),
      ('2024-05-16', '{"t_min_c": -2}'),
      ('2024-06-30', '{"t_max_c": 38}'),
      ('2024-07-01', '{"t_max_c": 39}'),
      ('2024-08-20', '{"t_max_c": 38}'),
      ('2024-08-21', '{"t_max_c": 37.9}'),
      ('2024-04-11', '{"precip_mm": 0.9}')
    ) o (day, fields) on o.day = g::date),
  'normals', (
    select jsonb_agg(jsonb_build_object(
      'source', 'synthetic', 'grid_lat', 37.0, 'grid_lon', 37.45, 'period', '1991-2020',
      'month_day', to_char(g, 'MM-DD'), 'precip_mm', case when to_char(g, 'MM-DD') = '02-29' then 10 else 0.8 end,
      'chill_hours', 2.5, 'chill_portions', 0.4) order by g)
    from generate_series('2024-01-01'::timestamp, '2024-12-31'::timestamp, interval '1 day') g)
) as p;

insert into loads select 'first', private.record_weather(p) from base_payload;
select is((select r from loads where k = 'first'),
  '{"cells_inserted": 1, "daily_inserted": 762, "daily_skipped": 0, "normals_inserted": 366, "normals_skipped": 0}'::jsonb,
  'record_weather inserts the cell, 762 days and 366 normals');
insert into loads select 'again', private.record_weather(p) from base_payload;
select is((select r from loads where k = 'again'),
  '{"cells_inserted": 0, "daily_inserted": 0, "daily_skipped": 762, "normals_inserted": 0, "normals_skipped": 366}'::jsonb,
  'the same payload again writes nothing');
select ok(
  (select extensions.st_hausdorffdistance(geom, extensions.st_makeenvelope(37.4, 36.95, 37.5, 37.05, 4326)) < 1e-9
          and extensions.st_npoints(geom) = 5
   from public.weather_cell where source = 'synthetic' and grid_lat = 37 and grid_lon = 37.45),
  'a new cell is the square of resolution_deg around its centre');

-- Re-derived value: a new row; the same value with method_version changed: skipped.
insert into loads select 'changed', private.record_weather(jsonb_build_object(
  'fetched_at', '2026-01-02T00:00:00Z', 'dataset', 'pgtap', 'method_version', 'pgtap-2',
  'daily', jsonb_build_array(
    pg_temp.daily_item('2025-10-30', '{"et0_mm": 3.5}'),
    pg_temp.daily_item('2025-10-31', '{}'))));
select is((select r ->> 'daily_inserted' || '/' || (r ->> 'daily_skipped') from loads where k = 'changed'), '1/1',
  'a changed value is a new row, an equal one under a new method_version is skipped');
select is((select count(*)::int from public.weather_daily d join public.weather_cell c on c.id = d.weather_cell_id
           where c.source = 'synthetic' and d.day = '2025-10-30'), 2, 'the old row of a re-derived day stays');

select is(pg_temp.record_error('{"daily": [{"source": "synthetic", "grid_lat": 37, "grid_lon": 37.45, "day": "2025-01-01",
  "t_max_c": 20, "t_mean_c": 12, "precip_mm": 1, "hours_count": 24, "status": "final", "dataset": "d", "method_version": "v"}]}'),
  '22023 invalid_input / daily[0].t_min_c', 'a missing temperature is invalid_input with the field');
select is(pg_temp.record_error(jsonb_build_object('dataset', 'd', 'method_version', 'v',
  'daily', jsonb_build_array(pg_temp.daily_item('2025-01-01', '{}'), pg_temp.daily_item('2025-01-02', '{"day": "2025-02-30"}')))),
  '22023 invalid_input / daily[1].day', 'an impossible day is invalid_input');
select is(pg_temp.record_error(jsonb_build_object('dataset', 'd', 'method_version', 'v',
  'daily', jsonb_build_array(pg_temp.daily_item('2025-01-01', '{"grid_lat": 38.0}')))),
  '22023 invalid_input / daily[0].cell', 'a daily row of an unknown cell is invalid_input');
select is(pg_temp.record_error(jsonb_build_object('dataset', 'd', 'method_version', 'v',
  'daily', jsonb_build_array(pg_temp.daily_item('2025-01-01', '{"hours_count": 25}')))),
  '22023 invalid_input / daily[0].hours_count', 'hours_count above 24 is invalid_input');
select is(pg_temp.record_error(jsonb_build_object('dataset', 'd', 'method_version', 'v',
  'daily', jsonb_build_array(pg_temp.daily_item('2025-01-01', '{"status": "draft"}')))),
  '22023 invalid_input / daily[0].status', 'an unknown status is invalid_input');
select is(pg_temp.record_error(jsonb_build_object('dataset', 'd', 'method_version', 'v',
  'daily', jsonb_build_array(pg_temp.daily_item('2025-01-01', '{"precip_mm": -0.1}')))),
  '22023 invalid_input / daily[0].precip_mm', 'negative precipitation is invalid_input');
select is(pg_temp.record_error(jsonb_build_object('dataset', 'd',
  'daily', jsonb_build_array(pg_temp.daily_item('2025-01-01', '{"t_min_c": 1}')))),
  '22023 invalid_input / daily[0].method_version', 'a daily row needs a method_version (item or payload)');
select is(pg_temp.record_error('{"cells": {"source": "synthetic"}}'),
  '22023 invalid_input / cells', 'cells must be an array');
select is(pg_temp.record_error('{"cells": [{"source": "open_meteo", "grid_lat": 37, "grid_lon": 37, "resolution_deg": 0.1}]}'),
  '22023 invalid_input / cells[0].source', 'an unknown source is invalid_input');
select is(pg_temp.record_error('{"method_version": "v", "normals": [{"source": "synthetic", "grid_lat": 37, "grid_lon": 37.45,
  "period": "1991-2020", "month_day": "02-30", "precip_mm": 1}]}'),
  '22023 invalid_input / normals[0].month_day', 'an impossible calendar day is invalid_input');

-- Insert-only.
select ok(pg_temp.error_of($$ update public.weather_daily set precip_mm = 0 $$) like '%insert-only%',
  'weather_daily rows are not updated');
select ok(pg_temp.error_of($$ delete from public.weather_normal $$) like '%insert-only%',
  'weather_normal rows are not deleted');
select ok(pg_temp.error_of($$ truncate public.weather_cell cascade $$) like '%insert-only%',
  'weather_cell is not truncated');

-- Readers: authorization -------------------------------------------------------------------

insert into public.org (id, name, kind) values
  ('d1900000-0000-4000-8000-000000000001', 'pgTAP weather other org', 'other'),
  ('d1900000-0000-4000-8000-00000000000d', 'pgTAP weather demo org', 'other');
insert into public.parcel (id, org_id, name, status, position, position_uncertainty_m) values
  ('d1910000-0000-4000-8000-000000000001', 'd1900000-0000-4000-8000-000000000001', 'Other 1', 'registered',
   extensions.st_setsrid(extensions.st_makepoint(37.46, 37.01), 4326), 50),
  ('d1910000-0000-4000-8000-000000000002', 'd1900000-0000-4000-8000-000000000001', 'Other passive', 'passive',
   extensions.st_setsrid(extensions.st_makepoint(37.46, 37.01), 4326), 50),
  ('d1910000-0000-4000-8000-00000000000d', 'd1900000-0000-4000-8000-00000000000d', 'Demo', 'active_monitoring',
   extensions.st_setsrid(extensions.st_makepoint(36.0, 36.0), 4326), 50);
insert into public.parcel (id, org_id, name) values
  ('d1910000-0000-4000-8000-000000000003', 'd1900000-0000-4000-8000-000000000001', 'Other without a place');
insert into private.demo_org (org_id, enabled, loaded_at) values ('d1900000-0000-4000-8000-00000000000d', false, now());
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_app_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', 'd19a0000-0000-4000-8000-00000000000d', 'authenticated',
        'authenticated', 'ziyaretci-82@demo.orchados.invalid', '', '{"demo": true}', now(), now());
insert into public.parcel_access (org_id, parcel_id, user_id, role, granted_by) values
  ('d1900000-0000-4000-8000-00000000000d', 'd1910000-0000-4000-8000-00000000000d',
   'd19a0000-0000-4000-8000-00000000000d', 'owner', null);

select is(pg_temp.t(pg_temp.s('2024-03-01', '2024-05-31'), 'source'), 'synthetic', 'the owner reads the summary');
select is(
  pg_temp.n(pg_temp.summary('a0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001',
                            '2024-03-01', '2024-05-31'), 'coverage.days_with_data'),
  92::numeric, 'the viewer reads the summary');
select is(
  pg_temp.n(pg_temp.summary('a0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000001',
                            '2024-03-01', '2024-05-31'), 'coverage.days_with_data'),
  92::numeric, 'an org member (expert) reads the summary');
select is(
  pg_temp.error_of($$ select pg_temp.summary('a0000000-0000-4000-8000-000000000001',
                      'd1910000-0000-4000-8000-000000000001', '2024-03-01', '2024-05-31') $$),
  '42501 forbidden', 'a parcel of another org is forbidden');
select is(
  pg_temp.error_of($$ select pg_temp.summary('a0000000-0000-4000-8000-000000000001',
                      'd1910000-0000-4000-8000-0000000000ff', '2024-03-01', '2024-05-31') $$),
  '42501 forbidden', 'an unknown parcel is forbidden too');
select is(
  pg_temp.error_of($$ select pg_temp.summary('d19a0000-0000-4000-8000-00000000000d',
                      'c0000000-0000-4000-8000-000000000001', '2024-03-01', '2024-05-31', null, true) $$),
  '42501 forbidden', 'a demo visitor cannot read a real parcel');
create temporary table demo_summary on commit drop as
select pg_temp.summary('d19a0000-0000-4000-8000-00000000000d', 'd1910000-0000-4000-8000-00000000000d',
                       '2024-03-01', '2024-05-31', null, true) as s;
select is(
  (select jsonb_build_object('source', s -> 'source', 'cell', s -> 'cell', 'coverage', s -> 'coverage') from demo_summary),
  '{"source": null, "cell": null, "coverage": {"ratio": 0, "days_with_data": 0, "preliminary_days": 0}}'::jsonb,
  'a demo visitor reads the demo parcel; without data the summary still returns, coverage 0');
select is((select s -> 'precip' ->> 'total_mm' from demo_summary), null, 'without data the totals are null');
select is(
  (select set_config('request.jwt.claims', '{"sub": "d19a0000-0000-4000-8000-00000000000d", "role": "authenticated", "app_metadata": {"demo": true}}', true) is not null),
  true, 'as the demo visitor');
set local role authenticated;
select ok((select count(*) from public.weather_daily) > 0, 'a demo visitor reads the weather tables');
reset role;
set local role anon;
select ok(
  pg_temp.error_of($$ select public.parcel_weather_summary('c0000000-0000-4000-8000-000000000001', '2024-03-01', '2024-05-31') $$)
    like '42501%permission denied%',
  'anon cannot call the summary');
reset role;

select is(
  pg_temp.error_of($$ select pg_temp.s('2024-05-31', '2024-03-01') $$),
  '22023 invalid_input / period', 'p_from after p_to is invalid_input');

-- Summary: spring 2024 (2024-03-01 .. 2024-05-31) -----------------------------------------

create temporary table spring on commit drop as select pg_temp.s('2024-03-01', '2024-05-31') as s;
select is((select s -> 'period' from spring), '{"from": "2024-03-01", "to": "2024-05-31", "days": 92}'::jsonb, 'period');
select is((select s ->> 'version' from spring), 'weather-v1', 'version');
select is((select s -> 'params' from spring), private.weather_params(), 'params is the whole parameter set');
select is((select s -> 'coverage' from spring), '{"ratio": 1, "days_with_data": 92, "preliminary_days": 0}'::jsonb,
  'full coverage, no preliminary day');
select is((select pg_temp.n(s, 'cell.distance_m') < 200 and s #> '{cell,elevation_diff_m}' = 'null'::jsonb from spring),
  true, 'cell: near the parcel, no elevation difference (parcels carry no elevation)');
select is((select pg_temp.n(s, 'precip.total_mm') from spring), 91.9::numeric, 'precipitation total of the period');
select is((select pg_temp.t(s, 'precip.water_year_from') from spring), '2023-10-01', 'the water year starts on 1 October');
select is((select pg_temp.n(s, 'precip.water_year_mm') from spring), 243.9::numeric, 'water-year precipitation (244 days)');
select is((select pg_temp.n(s, 'precip.water_year_normal_mm') from spring), 204.4::numeric,
  'water-year normal: 243 days x 0.8 + 02-29 (10) in a leap year');
select is((select pg_temp.n(s, 'precip.water_year_ratio_pct') from spring), round(100 * 243.9 / 204.4, 6),
  'water-year ratio to the normal');
select is((select pg_temp.n(s, 'precip.water_year_coverage') from spring), 1::numeric, 'water-year coverage');
select is((select s -> 'temp' from spring),
  '{"min_c": -2, "min_day": "2024-05-16", "max_c": 20, "max_day": "2024-03-01"}'::jsonb, 'extremes and their first day');
select is((select jsonb_build_object('nights', s #> '{frost,nights}', 'winter', s #> '{frost,winter_nights}') from spring),
  '{"nights": 3, "winter": 2}'::jsonb,
  'frost nights (t_min < 0), two outside the late frost window');
select is((select s #> '{frost,late_nights}' from spring), '[{"day": "2024-03-15", "t_min_c": -0.5}]'::jsonb,
  'late frost nights: in the window (15 March inclusive)');
select is((select s #> '{frost,late_alert_nights}' from spring),
  '[{"day": "2024-03-15", "t_min_c": -0.5}, {"day": "2024-04-20", "t_min_c": 1.5}, {"day": "2024-05-15", "t_min_c": 2}]'::jsonb,
  'late alert nights: t_min <= 2 in the window (15 May inclusive)');
select is((select s #> '{frost,severe_cold_nights}' from spring), '[]'::jsonb, 'no severe cold in spring');
select is((select s #> '{frost,period_overlaps_late_window}' from spring), 'true'::jsonb, 'spring meets the late frost window');
select is((select s -> 'heat' from spring),
  '{"hot_days": 0, "kernel_fill_hot_days": 0, "period_overlaps_summer": true}'::jsonb, 'no hot day; May is summer');
select is((select s -> 'gdd' from spring), '{"from": "2024-04-15", "value": 235}'::jsonb,
  'GDD from 15 April: 47 days x (12 - 7)');
select is((select s -> 'water' from spring), '{"et0_mm": 276, "deficit_mm": 184.1}'::jsonb, 'ET0 and deficit of the period');
select is((select s #> '{bloom,rainy_days}' from spring), '25'::jsonb, 'rainy bloom days: 26 window days, one below 1 mm');
select is((select s -> 'chill' from spring), jsonb_build_object(
    'season_from', '2023-11-01', 'through', '2024-02-29', 'hours', 242, 'portions', 60.5,
    'hours_normal', 302.5, 'portions_normal', 48.4, 'hours_ratio_pct', 80, 'portions_ratio_pct', 125,
    'season_complete', true, 'coverage', 1),
  'chill after the season: last winter, 121 days to 29 February (leap year)');

-- Chill season boundaries.
select is((select jsonb_build_object('from', s #> '{chill,season_from}', 'through', s #> '{chill,through}',
                                     'complete', s #> '{chill,season_complete}')
           from (select pg_temp.s('2024-10-01', '2024-10-31') s) x),
  '{"from": "2023-11-01", "through": "2024-02-29", "complete": true}'::jsonb, 'October: still last winter''s season');
select is((select jsonb_build_object('from', s #> '{chill,season_from}', 'through', s #> '{chill,through}',
                                     'complete', s #> '{chill,season_complete}', 'hours', s #> '{chill,hours}',
                                     'ratio', s #> '{chill,hours_ratio_pct}')
           from (select pg_temp.s('2024-10-15', '2024-11-01') s) x),
  '{"from": "2024-11-01", "through": "2024-11-01", "complete": false, "hours": 2, "ratio": 80}'::jsonb,
  '1 November: this winter''s season begins');
select is((select jsonb_build_object('through', s #> '{chill,through}', 'complete', s #> '{chill,season_complete}',
                                     'hours', s #> '{chill,hours}', 'normal', s #> '{chill,hours_normal}')
           from (select pg_temp.s('2025-02-01', '2025-02-28') s) x),
  '{"through": "2025-02-28", "complete": false, "hours": 240, "normal": 300}'::jsonb,
  'end of February (not a leap year): 120 days, not complete yet');
select is((select jsonb_build_object('through', s #> '{chill,through}', 'complete', s #> '{chill,season_complete}',
                                     'hours', s #> '{chill,hours}')
           from (select pg_temp.s('2025-02-15', '2025-03-01') s) x),
  '{"through": "2025-02-28", "complete": true, "hours": 240}'::jsonb, '1 March: the season is complete');
select is((select jsonb_build_object('through', s #> '{chill,through}', 'complete', s #> '{chill,season_complete}',
                                     'hours', s #> '{chill,hours}', 'normal', s #> '{chill,hours_normal}')
           from (select pg_temp.s('2024-02-01', '2024-02-29') s) x),
  '{"through": "2024-02-29", "complete": false, "hours": 242, "normal": 302.5}'::jsonb,
  '29 February of a leap year is in the season');
select is((select s #> '{chill,hours_normal}' from (select pg_temp.s('2024-02-01', '2024-02-28') s) x),
  '300'::jsonb, 'the normal counts 02-29 only when the range reaches it');

-- Water year boundaries.
select is((select pg_temp.t(s, 'precip.water_year_from') from (select pg_temp.s('2024-09-01', '2024-09-30') s) x),
  '2023-10-01', '30 September: still the water year of last October');
select is((select jsonb_build_object('from', s #> '{precip,water_year_from}', 'mm', s #> '{precip,water_year_mm}',
                                     'normal', s #> '{precip,water_year_normal_mm}', 'ratio', s #> '{precip,water_year_ratio_pct}')
           from (select pg_temp.s('2024-09-25', '2024-10-01') s) x),
  '{"from": "2024-10-01", "mm": 1, "normal": 0.8, "ratio": 125}'::jsonb, '1 October: a new water year');

-- GDD start.
select is((select s -> 'gdd' from (select pg_temp.s('2024-04-01', '2024-04-14') s) x),
  '{"from": null, "value": null}'::jsonb, 'GDD is empty before 15 April');
select is((select s -> 'gdd' from (select pg_temp.s('2024-04-01', '2024-04-15') s) x),
  '{"from": "2024-04-15", "value": 5}'::jsonb, 'GDD counts 15 April');

-- Summer and winter.
create temporary table summer on commit drop as select pg_temp.s('2024-06-01', '2024-08-31') as s;
select is((select s -> 'heat' from summer),
  '{"hot_days": 3, "kernel_fill_hot_days": 2, "period_overlaps_summer": true}'::jsonb,
  'hot days (t_max >= 38): 30 June, 1 July, 20 August; two in the kernel fill window');
select is((select jsonb_build_object('max', s #> '{temp,max_c}', 'day', s #> '{temp,max_day}',
                                     'late', s #> '{frost,period_overlaps_late_window}', 'nights', s #> '{frost,late_nights}')
           from summer),
  '{"max": 39, "day": "2024-07-01", "late": false, "nights": []}'::jsonb, 'summer: hottest day, no late frost window');
create temporary table winter on commit drop as select pg_temp.s('2024-01-01', '2024-01-31') as s;
select is((select s -> 'frost' from winter), '{"nights": 1, "winter_nights": 1, "late_nights": [], "late_alert_nights": [],
  "severe_cold_nights": [{"day": "2024-01-10", "t_min_c": -16}], "period_overlaps_late_window": false}'::jsonb,
  'winter: a severe cold night (t_min <= -15)');
select is((select s #> '{heat,period_overlaps_summer}' from winter), 'false'::jsonb, 'January is not summer');

-- Coverage.
select is((select s -> 'coverage' from (select pg_temp.s('2025-10-25', '2025-11-03') s) x),
  '{"ratio": 0.7, "days_with_data": 7, "preliminary_days": 0}'::jsonb, 'coverage: 7 of 10 days');
select is((select jsonb_build_object('hours', s #> '{chill,hours}', 'coverage', s #> '{chill,coverage}')
           from (select pg_temp.s('2025-10-25', '2025-11-03') s) x),
  '{"hours": null, "coverage": 0}'::jsonb, 'a season without data: no hours, coverage 0');

-- Daily rows (as the seed owner).
select is(
  (select set_config('request.jwt.claims', '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}', true)
     is not null),
  true, 'as the seed owner');
set local role authenticated;
select is(
  (select array_agg(d.day order by d.day)::text
   from public.parcel_weather_daily('c0000000-0000-4000-8000-000000000001', '2024-03-13', '2024-03-15') d),
  '{2024-03-13,2024-03-14,2024-03-15}', 'parcel_weather_daily returns the days of the range');
select is(
  (select row(d.t_min_c, d.t_max_c, d.t_mean_c, d.precip_mm, d.et0_mm, d.chill_hours, d.chill_portions, d.status)::text
   from public.parcel_weather_daily('c0000000-0000-4000-8000-000000000001', '2024-03-15', '2024-03-15') d),
  '(-0.5,20,12,1,3,2,0.5,final)', 'a daily row carries the chart values');
select is(
  (select count(*)::int from public.parcel_weather_daily('c0000000-0000-4000-8000-000000000001', '2024-01-01', '2025-02-03')),
  400, '400 days are allowed');
select is(
  pg_temp.error_of($$ select public.parcel_weather_daily('c0000000-0000-4000-8000-000000000001', '2024-01-01', '2025-02-04') $$),
  '22023 invalid_input / period', 'more than 400 days is invalid_input');
select is(
  pg_temp.error_of($$ select public.parcel_weather_daily('c0000000-0000-4000-8000-000000000001', '2024-01-02', '2024-01-01') $$),
  '22023 invalid_input / period', 'p_from after p_to is invalid_input for the daily rows');
select is(
  pg_temp.error_of($$ select public.parcel_weather_daily('d1910000-0000-4000-8000-000000000001', '2024-01-01', '2024-01-02') $$),
  '42501 forbidden', 'daily rows of another org''s parcel are forbidden');
reset role;

-- Valid row and p_as_of: preliminary -> final ------------------------------------------------

insert into loads select 'preliminary', private.record_weather(jsonb_build_object('dataset', 'pgtap', 'method_version', 'pgtap-1',
  'daily', jsonb_build_array(pg_temp.daily_item('2025-11-05',
    '{"t_min_c": 3, "t_max_c": 15, "t_mean_c": 8, "precip_mm": 0, "status": "preliminary", "fetched_at": "2026-01-10T00:00:00Z"}'))));
insert into loads select 'final', private.record_weather(jsonb_build_object('dataset', 'pgtap', 'method_version', 'pgtap-1',
  'daily', jsonb_build_array(pg_temp.daily_item('2025-11-05',
    '{"t_min_c": 4, "t_max_c": 15, "t_mean_c": 8, "precip_mm": 2, "status": "final", "fetched_at": "2026-03-10T00:00:00Z"}'))));
insert into loads select 'late preliminary', private.record_weather(jsonb_build_object('dataset', 'pgtap', 'method_version', 'pgtap-1',
  'daily', jsonb_build_array(pg_temp.daily_item('2025-11-05',
    '{"t_min_c": 9, "t_max_c": 15, "t_mean_c": 9, "precip_mm": 0, "status": "preliminary", "fetched_at": "2026-04-01T00:00:00Z"}'))));
select is((select string_agg(r ->> 'daily_inserted', ',' order by k) from loads
           where k in ('final', 'late preliminary', 'preliminary')),
  '1,0,1', 'preliminary and final rows are written; a preliminary row after the final one is skipped');
-- A newer preliminary row written past record_weather still loses to the final row.
insert into public.weather_daily (weather_cell_id, day, t_min_c, t_max_c, t_mean_c, precip_mm, hours_count, status,
  dataset, method_version, fetched_at)
select id, '2025-11-05', 9, 15, 9, 0, 24, 'preliminary', 'pgtap', 'pgtap-1', '2026-05-01T00:00:00Z'
from public.weather_cell where source = 'synthetic' and grid_lat = 37 and grid_lon = 37.45;

select is((select jsonb_build_object('min', s #> '{temp,min_c}', 'preliminary', s #> '{coverage,preliminary_days}')
           from (select pg_temp.s('2025-11-05', '2025-11-05', '2026-02-01T00:00:00Z') s) x),
  '{"min": 3, "preliminary": 1}'::jsonb, 'published before the final data: the preliminary row');
select is((select jsonb_build_object('min', s #> '{temp,min_c}', 'preliminary', s #> '{coverage,preliminary_days}',
                                     'precip', s #> '{precip,total_mm}')
           from (select pg_temp.s('2025-11-05', '2025-11-05') s) x),
  '{"min": 4, "preliminary": 0, "precip": 2}'::jsonb, 'now: the final row, also over a newer preliminary one');
select is((select jsonb_build_object('source', s -> 'source', 'days', s #> '{coverage,days_with_data}')
           from (select pg_temp.s('2025-11-05', '2025-11-05', '2025-12-31T00:00:00Z') s) x),
  '{"source": null, "days": 0}'::jsonb, 'before anything was fetched: no source, no data');
select is(
  (select d.status || ' ' || d.t_min_c
   from private.weather_daily_asof(
     (select id from public.weather_cell where source = 'synthetic' and grid_lat = 37 and grid_lon = 37.45),
     '2025-11-05', '2025-11-05', '2026-03-09T00:00:00Z') d),
  'preliminary 3', 'weather_daily_asof: only rows fetched by p_as_of');

-- Normals follow p_as_of as well: a newer normal is skipped when equal, written when changed.
insert into loads select 'normals', private.record_weather(jsonb_build_object('method_version', 'pgtap-2',
  'fetched_at', '2026-06-01T00:00:00Z',
  'normals', jsonb_build_array(
    jsonb_build_object('source', 'synthetic', 'grid_lat', 37.0, 'grid_lon', 37.45, 'period', '1991-2020',
                       'month_day', '10-01', 'precip_mm', 1.6, 'chill_hours', 2.5, 'chill_portions', 0.4),
    jsonb_build_object('source', 'synthetic', 'grid_lat', 37.0, 'grid_lon', 37.45, 'period', '1991-2020',
                       'month_day', '10-02', 'precip_mm', 0.8, 'chill_hours', 2.5, 'chill_portions', 0.4))));
select is((select r ->> 'normals_inserted' || '/' || (r ->> 'normals_skipped') from loads where k = 'normals'), '1/1',
  'a changed normal is a new row, an equal one is skipped');
select is((select jsonb_build_object('now', a #> '{precip,water_year_normal_mm}', 'then', b #> '{precip,water_year_normal_mm}')
           from (select pg_temp.s('2024-10-01', '2024-10-01') a, pg_temp.s('2024-10-01', '2024-10-01', '2026-05-01T00:00:00Z') b) x),
  '{"now": 1.6, "then": 0.8}'::jsonb, 'the newest normal by p_as_of');

-- Source priority and fetch points ----------------------------------------------------------

insert into loads select 'era5 cell', private.record_weather(
  '{"cells": [{"source": "era5_land", "grid_lat": 37.0, "grid_lon": 37.5, "resolution_deg": 0.1}]}');
select is(pg_temp.t(pg_temp.s('2024-03-01', '2024-03-31'), 'source'), 'synthetic',
  'an era5_land cell without rows: synthetic stays');
insert into loads select 'era5 day', private.record_weather(jsonb_build_object('dataset', 'reanalysis-era5-land',
  'method_version', 'pgtap-1', 'fetched_at', '2026-06-01T00:00:00Z',
  'daily', jsonb_build_array(pg_temp.daily_item('2024-03-02', '{"source": "era5_land", "grid_lat": 37.0, "grid_lon": 37.5}'))));
select is((select jsonb_build_object('source', s -> 'source', 'days', s #> '{coverage,days_with_data}')
           from (select pg_temp.s('2024-03-01', '2024-03-31') s) x),
  '{"source": "era5_land", "days": 1}'::jsonb, 'era5_land comes first once it has rows (coverage is its own)');
select is(pg_temp.t(pg_temp.s('2024-03-01', '2024-03-31', '2026-05-01T00:00:00Z'), 'source'), 'synthetic',
  'a report published before the first era5_land fetch keeps synthetic');
select is(
  (select array_agg(parcel_id order by parcel_id) from private.weather_fetch_points()
   where parcel_id in ('c0000000-0000-4000-8000-000000000001', 'd1910000-0000-4000-8000-000000000001',
                       'd1910000-0000-4000-8000-000000000002', 'd1910000-0000-4000-8000-000000000003',
                       'd1910000-0000-4000-8000-00000000000d')),
  array['c0000000-0000-4000-8000-000000000001', 'd1910000-0000-4000-8000-000000000001']::uuid[],
  'fetch points: active parcels with a place; not passive, not without a place, not demo');
select is(
  (select round(f.lat::numeric, 9) = round(extensions.st_y(extensions.st_centroid(b.geom))::numeric, 9)
          and round(f.lon::numeric, 9) = round(extensions.st_x(extensions.st_centroid(b.geom))::numeric, 9)
   from private.weather_fetch_points() f
   join public.boundary b on b.parcel_id = f.parcel_id and b.version = 2
   where f.parcel_id = 'c0000000-0000-4000-8000-000000000001'),
  true, 'a parcel with a boundary: the centroid of its current boundary');
select is(
  (select f.lat || ',' || f.lon from private.weather_fetch_points() f
   where f.parcel_id = 'd1910000-0000-4000-8000-000000000001'),
  '37.01,37.46', 'a parcel without a boundary: its position');
select is(
  (select count(*)::int from private.parcel_weather_cell('d1910000-0000-4000-8000-00000000000d', 'synthetic')),
  0, 'no cell within one cell size: no cell');

-- testing.purge_weather ---------------------------------------------------------------------

select is(
  (select jsonb_object_agg(table_name, deleted) from testing.purge_weather()),
  '{"public.weather_cell": 1, "public.weather_daily": 766, "public.weather_hourly": 0, "public.weather_normal": 367}'::jsonb,
  'purge_weather removes the synthetic cell with its rows');
select is(
  (select string_agg(source, ',') from public.weather_cell), 'era5_land', 'other sources stay');

select * from finish();
rollback;
