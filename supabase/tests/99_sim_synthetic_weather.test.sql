-- Synthetic weather cells of the fleet sim (20261211100500_sim_synthetic_
-- weather): the table and its privileges; a registered cell reads its
-- synthetic run only (work_forecast), takes no ERA5-Land daily rain, and the
-- MET Norway job does not claim it; an unregistered cell is as before. Its
-- synthetic runs may be deleted (fleet-sim refresh), nothing else
-- (20261211100800_sim_forecast_purge).
-- Seed: org b0..01, parcel c0..01 (cell 37.0,37.5), ops a0..05. One
-- transaction; fixed moments around 10 November 2026 and an explicit p_as_of.
begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

select testing.reset_to_seed();

create function pg_temp.wf(p_as_of timestamptz) returns jsonb language plpgsql
as $$
declare
  v jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'a0000000-0000-4000-8000-000000000005',
    'role', 'authenticated')::text, true);
  set local role authenticated;
  v := public.work_forecast(array['c0000000-0000-4000-8000-000000000001']::uuid[], p_as_of);
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return v -> 'cells' -> '37.0,37.5';
end;
$$;
create function pg_temp.run(p_source text, p_issued timestamptz, p_t numeric, p_n integer) returns void language sql
as $$
  select public.record_weather_forecast(jsonb_build_object(
    'source', p_source, 'grid_lat', 37.0, 'grid_lon', 37.5, 'status', 'ok', 'http_status', 200,
    'issued_at', p_issued, 'fetched_at', p_issued + interval '10 minutes', 'elevation_m', 640,
    'method_version', 'pgtap-1',
    'steps', (select jsonb_agg(jsonb_build_object(
                'at', to_char((p_issued + make_interval(hours => i * 6)) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:00:00"Z"'),
                'h', 6, 't', p_t, 'rh', 60, 'w', 2, 'p', 0) order by i)
              from generate_series(0, p_n - 1) i)));
$$;
create function pg_temp.claims_cell() returns boolean language sql
as $$
  select exists (select 1 from public.forecast_claim_targets(100) c where c.grid_lat = 37.0 and c.grid_lon = 37.5);
$$;

-- Table and privileges.
select has_table('private', 'forecast_synthetic_cell', 'forecast_synthetic_cell exists');
select is(
  (select count(*)::int from pg_trigger
   where tgrelid = 'private.forecast_synthetic_cell'::regclass and tgname = 'zz_demo_read_only'),
  1, 'the demo write guard is on');
select is(
  (select string_agg(r || ' ' || p, ', ')
   from unnest(array['anon', 'authenticated', 'service_role']) r,
        unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) p
   where has_table_privilege(r, 'private.forecast_synthetic_cell', p)),
  null, 'no API role reads or writes it');
select is(
  (select relrowsecurity from pg_class where oid = 'private.forecast_synthetic_cell'::regclass),
  true, 'row level security is on');

-- Runs: a synthetic one (12 °C) and a newer MET Norway one (20 °C), 31 days of
-- six-hourly steps from 9 October; ERA5-Land rain on 8 November.
select pg_temp.run('synthetic', '2026-10-09T00:00:00Z', 12, 130);
select pg_temp.run('met_norway', '2026-10-09T06:00:00Z', 20, 130);
select private.record_weather('{"dataset": "pgtap", "method_version": "pgtap-1", "fetched_at": "2026-11-09T00:00:00Z",
  "cells": [{"source": "era5_land", "grid_lat": 37.0, "grid_lon": 37.5, "resolution_deg": 0.1}],
  "daily": [{"source": "era5_land", "grid_lat": 37.0, "grid_lon": 37.5, "day": "2026-11-08", "t_min_c": 1,
    "t_max_c": 9, "t_mean_c": 6, "precip_mm": 4, "hours_count": 24, "status": "final"}]}');

-- Unregistered: as before.
select is(pg_temp.wf('2026-11-10T12:00:00Z') ->> 'source', 'met_norway', 'unregistered: the MET Norway run');
select is(
  (select r ->> 'source' from jsonb_array_elements(pg_temp.wf('2026-11-10T12:00:00Z') -> 'rain') r
   where r ->> 'day' = '2026-11-08'),
  'era5_land', 'unregistered: the ERA5-Land rain');
select ok(pg_temp.claims_cell(), 'unregistered: the forecast job claims the cell');

-- Registered.
update private.weather_forecast_fetch set last_attempt_at = null, last_success_at = null, expires_at = null
where grid_lat = 37.0 and grid_lon = 37.5;
insert into private.forecast_synthetic_cell (grid_lat, grid_lon, org_id, note)
values (37.0, 37.5, 'b0000000-0000-4000-8000-000000000001', 'pgtap');
select is(pg_temp.wf('2026-11-10T12:00:00Z') ->> 'source', 'synthetic', 'registered: the synthetic run');
select is(
  (select (s ->> 't')::numeric from jsonb_array_elements(pg_temp.wf('2026-11-10T12:00:00Z') -> 'steps') s limit 1),
  12::numeric, 'registered: the synthetic steps');
select is(
  (select r ->> 'source' from jsonb_array_elements(pg_temp.wf('2026-11-10T12:00:00Z') -> 'rain') r
   where r ->> 'day' = '2026-11-08'),
  'forecast', 'registered: the day''s rain from the synthetic run, not ERA5-Land');
select is(
  (select count(*)::int from jsonb_array_elements(pg_temp.wf('2026-11-10T12:00:00Z') -> 'recent') r
   where (r ->> 't')::numeric <> 12),
  0, 'registered: the last hours from the synthetic run');
select ok(not pg_temp.claims_cell(), 'registered: the forecast job leaves the cell alone');

-- Deletes: the registered cell's synthetic run only.
create function pg_temp.error_of(p_sql text) returns text language plpgsql
as $$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlstate || ' ' || sqlerrm;
end;
$$;
select is(pg_temp.error_of('delete from private.weather_forecast where source = ''met_norway'' and grid_lat = 37.0 and grid_lon = 37.5'),
  'P0001 DELETE on private.weather_forecast is not allowed: table is insert-only',
  'registered: its MET Norway run is not deleted');
select is(pg_temp.error_of('update private.weather_forecast set elevation_m = 1 where source = ''synthetic'' and grid_lat = 37.0 and grid_lon = 37.5'),
  'P0001 UPDATE on private.weather_forecast is not allowed: table is insert-only',
  'registered: its synthetic run is not updated');
select is(pg_temp.error_of('delete from private.weather_forecast where source = ''synthetic'' and grid_lat = 37.0 and grid_lon = 37.5'),
  null, 'registered: its synthetic run is deleted');
select is((select string_agg(source, ',') from private.weather_forecast where grid_lat = 37.0 and grid_lon = 37.5),
  'met_norway', 'registered: only the MET Norway run is left');
delete from private.forecast_synthetic_cell where grid_lat = 37.0 and grid_lon = 37.5;
select public.record_weather_forecast(jsonb_build_object(
  'source', 'synthetic', 'grid_lat', 37.0, 'grid_lon', 37.5, 'status', 'ok', 'http_status', 200,
  'issued_at', '2026-10-10T00:00:00Z', 'fetched_at', '2026-10-10T00:10:00Z', 'elevation_m', 640,
  'method_version', 'pgtap-1', 'steps', jsonb_build_array(jsonb_build_object(
    'at', '2026-10-10T00:00:00Z', 'h', 6, 't', 12, 'rh', 60, 'w', 2, 'p', 0))));
select is(pg_temp.error_of('delete from private.weather_forecast where source = ''synthetic'' and grid_lat = 37.0 and grid_lon = 37.5'),
  'P0001 DELETE on private.weather_forecast is not allowed: table is insert-only',
  'unregistered: a synthetic run is not deleted');

select * from finish();
rollback;
