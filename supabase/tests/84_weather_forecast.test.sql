-- İP20-A weather forecast (20261129100000_weather_forecast;
-- docs/calisma-takvimi.md §1-4): tables and privileges, insert-only, claiming
-- cells (pacing, error wait, demo and passive left out, one claim per cell),
-- record_weather_forecast (state, validation, same issued_at), work_forecast
-- (authorization, newest run, recent, rain source order, local day split of 6
-- hour steps, p_as_of), dispatch, testing.purge_forecast.
-- Seed: org b0..01, owner a0..01 and viewer a0..02 of parcel c0..01 (37.0008 N,
-- 37.4505 E: cell 37.0,37.5), staff a0..03 (field), a0..04 (expert), a0..05
-- (ops). One transaction. Read scenarios use fixed moments around 10 November
-- 2026 and an explicit p_as_of.
begin;
create extension if not exists pgtap with schema extensions;
select plan(108);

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
-- work_forecast as an authenticated user (demo claim optional).
create function pg_temp.wf(p_user uuid, p_parcels uuid[], p_as_of timestamptz default null, p_demo boolean default false)
returns jsonb language plpgsql
as $$
declare
  v jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated',
    'app_metadata', json_build_object('demo', p_demo))::text, true);
  set local role authenticated;
  v := public.work_forecast(p_parcels, p_as_of);
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return v;
end;
$$;
create function pg_temp.wf_error(p_user uuid, p_parcels uuid[], p_as_of timestamptz default null, p_demo boolean default false)
returns text language plpgsql
as $$
declare
  v text;
begin
  v := pg_temp.error_of(format('select pg_temp.wf(%L, %L, %L, %L)', p_user, p_parcels, p_as_of, p_demo));
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return v;
end;
$$;
-- p_n steps of p_h hours from p_from.
create function pg_temp.steps(p_from timestamptz, p_n integer, p_h integer, p_p numeric, p_t numeric) returns jsonb language sql
as $$
  select jsonb_agg(jsonb_build_object(
    'at', to_char((p_from + make_interval(hours => i * p_h)) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'h', p_h, 't', p_t, 'rh', 60, 'w', 2.5, 'p', p_p) order by i)
  from generate_series(0, p_n - 1) i
$$;
-- An ok payload; p_extra overrides keys.
create function pg_temp.ok_payload(p_source text, p_lat numeric, p_lon numeric, p_issued timestamptz, p_fetched timestamptz,
                                   p_steps jsonb, p_extra jsonb default '{}') returns jsonb language sql
as $$
  select jsonb_build_object('source', p_source, 'grid_lat', p_lat, 'grid_lon', p_lon, 'status', 'ok', 'http_status', 200,
    'issued_at', p_issued, 'fetched_at', p_fetched, 'expires_at', p_fetched + interval '30 minutes',
    'last_modified', 'Sun, 08 Nov 2026 19:30:00 GMT', 'elevation_m', 640, 'method_version', 'pgtap-1', 'steps', p_steps)
    || p_extra
$$;
create function pg_temp.record_error(p_extra jsonb) returns text language sql
as $$
  select pg_temp.error_of(format('select public.record_weather_forecast(%L::jsonb)',
    pg_temp.ok_payload('synthetic', 39.9, 39.9, '2026-11-08T19:19:20Z', '2026-11-08T19:30:00Z',
                       pg_temp.steps('2026-11-08T19:00:00Z', 2, 1, 0, 10), p_extra)))
$$;
-- One step with fields replaced, as steps of a payload.
create function pg_temp.step_error(p_fields jsonb) returns text language sql
as $$
  select pg_temp.record_error(jsonb_build_object('steps', jsonb_build_array(
    '{"at": "2026-11-08T19:00:00Z", "h": 1, "t": 10, "rh": 60, "w": 2, "p": 0}'::jsonb || p_fields)))
$$;
create function pg_temp.claimed(p_limit integer default 20) returns text language sql
as $$
  select string_agg(c.grid_lat::float8 || ',' || c.grid_lon::float8, ' ' order by c.grid_lat, c.grid_lon)
  from public.forecast_claim_targets(p_limit) c
$$;

-- Tables and privileges --------------------------------------------------------------------

select has_table('private', 'weather_forecast', 'weather_forecast exists');
select has_table('private', 'weather_forecast_fetch', 'weather_forecast_fetch exists');
select is(
  (select count(*)::int from pg_trigger
   where tgrelid in ('private.weather_forecast'::regclass, 'private.weather_forecast_fetch'::regclass)
     and tgname = 'zz_demo_read_only'),
  2, 'both tables carry the demo write guard');
select is(
  (select string_agg(r || ' ' || t || ' ' || p, ', ')
   from unnest(array['anon', 'authenticated', 'service_role']) r,
        unnest(array['private.weather_forecast', 'private.weather_forecast_fetch']) t,
        unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) p
   where has_table_privilege(r, t, p)),
  null, 'no API role reads or writes the tables');
select is(
  (select bool_and(relrowsecurity) from pg_class
   where oid in ('private.weather_forecast'::regclass, 'private.weather_forecast_fetch'::regclass)),
  true, 'row level security is on');
select is(
  (select string_agg(r, ',' order by r) from unnest(array['anon', 'authenticated', 'service_role']) r
   where has_function_privilege(r, 'public.forecast_claim_targets(integer)', 'EXECUTE')),
  'service_role', 'only the service role claims');
select is(
  (select string_agg(r, ',' order by r) from unnest(array['anon', 'authenticated', 'service_role']) r
   where has_function_privilege(r, 'public.record_weather_forecast(jsonb)', 'EXECUTE')),
  'service_role', 'only the service role records');
select ok(
  has_function_privilege('authenticated', 'public.work_forecast(uuid[], timestamptz)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.work_forecast(uuid[], timestamptz)', 'EXECUTE'),
  'work_forecast: authenticated, not anon');
select is(
  (select string_agg(p.proname, ',') from pg_proc p
   where p.pronamespace = 'private'::regnamespace
     and (p.proname like 'forecast\_%' or p.proname = 'dispatch_weather_forecast')
     and (has_function_privilege('authenticated', p.oid, 'EXECUTE') or has_function_privilege('anon', p.oid, 'EXECUTE')
          or has_function_privilege('service_role', p.oid, 'EXECUTE'))),
  null, 'the private helpers have no API grant');
select is(
  (select string_agg(p.proname, ',' order by p.proname) from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.prosecdef and p.proconfig = array['search_path=""']
     and p.proname in ('forecast_claim_targets', 'record_weather_forecast', 'work_forecast')),
  'forecast_claim_targets,record_weather_forecast,work_forecast', 'security definer with an empty search_path');

-- Snapping (the values of the pipeline's snap())
select is(
  (select string_agg(private.forecast_snap(v)::float8::text, ' ' order by n)
   from unnest(array[37.35, 37.25, -37.35, 37.45, 0.05, -0.04, 37.0499999]::float8[]) with ordinality x (v, n)),
  '37.4 37.3 -37.4 37.5 0.1 0 37', 'forecast_snap: nearest 0.1°, half away from zero');

-- Claiming -----------------------------------------------------------------------------------

insert into public.org (id, name, kind) values
  ('d2000000-0000-4000-8000-000000000001', 'pgTAP forecast other org', 'other'),
  ('d2000000-0000-4000-8000-00000000000d', 'pgTAP forecast demo org', 'other');
insert into public.parcel (id, org_id, name, status, position, position_uncertainty_m) values
  ('d2010000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'M1', 'registered',
   extensions.st_setsrid(extensions.st_makepoint(36.92, 37.21), 4326), 50),
  ('d2010000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', 'M2', 'active_monitoring',
   extensions.st_setsrid(extensions.st_makepoint(36.94, 37.18), 4326), 50),
  ('d2010000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000001', 'Passive', 'passive',
   extensions.st_setsrid(extensions.st_makepoint(38.5, 38.5), 4326), 50),
  ('d2010000-0000-4000-8000-000000000005', 'd2000000-0000-4000-8000-000000000001', 'Other org', 'registered',
   extensions.st_setsrid(extensions.st_makepoint(37.92, 37.61), 4326), 50),
  ('d2010000-0000-4000-8000-00000000000d', 'd2000000-0000-4000-8000-00000000000d', 'Demo', 'active_monitoring',
   extensions.st_setsrid(extensions.st_makepoint(36.0, 36.0), 4326), 50);
insert into public.parcel (id, org_id, name) values
  ('d2010000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000001', 'No place');
insert into private.demo_org (org_id, enabled, loaded_at) values ('d2000000-0000-4000-8000-00000000000d', false, now());
select private.record_weather('{"cells": [
  {"source": "era5_land", "grid_lat": 37.2, "grid_lon": 36.9, "resolution_deg": 0.1, "elevation_m": 512.4},
  {"source": "synthetic", "grid_lat": 37.2, "grid_lon": 36.9, "resolution_deg": 0.1, "elevation_m": 99},
  {"source": "synthetic", "grid_lat": 37.0, "grid_lon": 37.5, "resolution_deg": 0.1, "elevation_m": 98}]}');

create temporary table claim1 on commit drop as select * from public.forecast_claim_targets(2);
select is((select string_agg(grid_lat::float8 || ',' || grid_lon::float8, ' ' order by grid_lat) from claim1),
  '37,37.5 37.2,36.9', 'at most p_limit cells; parcels of one cell are one target, the passive and demo ones are none');
select is((select elevation_m from claim1 where grid_lat = 37.2), 512.4::float8, 'the elevation of the era5_land cell');
select is((select elevation_m from claim1 where grid_lat = 37.0), null::float8, 'no era5_land cell: no elevation');
select is((select string_agg(last_modified, ',') from claim1), null, 'nothing fetched yet: no Last-Modified');
select is(
  (select count(*)::int from private.weather_forecast_fetch where last_attempt_at = now() and last_status is null),
  2, 'claiming writes last_attempt_at');
select is(pg_temp.claimed(), '37.6,37.9', 'the next claim takes only the rest (other org included)');
select is(pg_temp.claimed(), null, 'everything is claimed');
select is(
  (select count(*)::int from private.weather_forecast_fetch), 3, 'no state for demo or passive cells');

-- A claim without an outcome waits one hour.
update private.weather_forecast_fetch set last_attempt_at = now() - interval '59 minutes';
select is(pg_temp.claimed(), null, 'a claim without an outcome: not within the hour');
update private.weather_forecast_fetch set last_attempt_at = now() - interval '1 hour';
select is(pg_temp.claimed(0), '37,37.5', 'again after an hour (a limit below 1 is 1)');

-- After a success: 5 hours and Expires.
update private.weather_forecast_fetch
set last_attempt_at = now() - interval '5 hours', last_success_at = now() - interval '5 hours',
    expires_at = now() - interval '4 hours', last_status = 'ok', last_modified = 'Sun, 29 Nov 2026 22:10:11 GMT';
update private.weather_forecast_fetch set last_success_at = now() - interval '4 hours 59 minutes' where grid_lat = 37.0;
update private.weather_forecast_fetch set expires_at = now() + interval '1 minute' where grid_lat = 37.6;
create temporary table claim2 on commit drop as select * from public.forecast_claim_targets();
select is((select string_agg(grid_lat::float8 || ' ' || last_modified, ',') from claim2),
  '37.2 Sun, 29 Nov 2026 22:10:11 GMT',
  'due only 5 hours after the last success and past Expires; Last-Modified comes back unchanged');

-- After an error: one hour, and still no request before Expires.
update private.weather_forecast_fetch
set last_attempt_at = now() - interval '61 minutes', last_success_at = null, expires_at = null,
    last_status = 'error', error = 'http_500';
update private.weather_forecast_fetch set last_attempt_at = now() - interval '30 minutes' where grid_lat = 37.0;
update private.weather_forecast_fetch set last_success_at = now() - interval '3 hours' where grid_lat = 37.6;
select is(pg_temp.claimed(), '37.2,36.9', 'an error waits an hour; a recent success still counts after an error');

-- A cell whose parcels became passive is no longer fetched.
update private.weather_forecast_fetch set last_attempt_at = null, last_success_at = null;
update public.parcel set status = 'passive' where id = 'd2010000-0000-4000-8000-000000000005';
select is(pg_temp.claimed(), '37,37.5 37.2,36.9', 'a cell without active parcels is skipped');
update public.parcel set status = 'registered' where id = 'd2010000-0000-4000-8000-000000000005';

-- Grid equality with the pipeline for a place on the boundary of two cells.
select is(private.forecast_cell_key(private.forecast_snap(37.04::float8), private.forecast_snap(36.95::float8)),
  '37.0,37.0', 'cell key with one decimal');

-- record_weather_forecast --------------------------------------------------------------------

delete from private.weather_forecast_fetch;
create temporary table rec (k text, r jsonb) on commit drop;
insert into rec select 'first', public.record_weather_forecast(pg_temp.ok_payload('synthetic', 39.9, 39.9,
  '2026-11-08T19:19:20Z', '2026-11-08T19:30:00Z',
  '[{"at": "2026-11-08T22:00:00+03:00", "h": 1, "t": 11.6, "rh": 83.9, "w": 1.9, "p": 0, "fog": 0, "sym": "clearsky_night", "extra": 1},
    {"at": "2026-11-08T20:00:00Z", "h": 6, "t": 8, "rh": 70, "w": 1, "p": 0.6, "tn": 5, "tx": 9, "fog": null}]'));
select is((select r - 'forecast_id' from rec where k = 'first'), '{"status": "ok", "inserted": true}'::jsonb, 'a run is inserted');
select results_eq(
  $$ select steps, first_at, last_at, elevation_m, method_version, fetched_at from private.weather_forecast
     where id = (select (r ->> 'forecast_id')::uuid from rec where k = 'first') $$,
  $$ values ('[{"at": "2026-11-08T19:00:00Z", "h": 1, "t": 11.6, "rh": 83.9, "w": 1.9, "p": 0, "fog": 0, "sym": "clearsky_night"},
               {"at": "2026-11-08T20:00:00Z", "h": 6, "t": 8, "rh": 70, "w": 1, "p": 0.6, "tn": 5, "tx": 9}]'::jsonb,
             '2026-11-08T19:00:00Z'::timestamptz, '2026-11-09T02:00:00Z'::timestamptz, 640::float8, 'pgtap-1'::text,
             '2026-11-08T19:30:00Z'::timestamptz) $$,
  'known fields only, UTC text, span from the first start to the last end');
select results_eq(
  $$ select last_attempt_at, last_success_at, expires_at, last_modified, last_status, http_status, error
     from private.weather_forecast_fetch where source = 'synthetic' and grid_lat = 39.9 $$,
  $$ values ('2026-11-08T19:30:00Z'::timestamptz, '2026-11-08T19:30:00Z'::timestamptz, '2026-11-08T20:00:00Z'::timestamptz,
             'Sun, 08 Nov 2026 19:30:00 GMT'::text, 'ok'::text, 200, null::text) $$,
  'and the fetch state');

insert into rec select 'again', public.record_weather_forecast(pg_temp.ok_payload('synthetic', 39.9, 39.9,
  '2026-11-08T19:19:20Z', '2026-11-08T23:30:00Z', pg_temp.steps('2026-11-08T23:00:00Z', 3, 1, 5, 1)));
select is((select r -> 'inserted' from rec where k = 'again'), 'false'::jsonb, 'the same issued_at is not written again');
select is(
  (select (a.r -> 'forecast_id') = (b.r -> 'forecast_id') from rec a, rec b where a.k = 'first' and b.k = 'again'),
  true, 'it names the existing run');
select is((select jsonb_array_length(steps) from private.weather_forecast where grid_lat = 39.9), 2, 'which is unchanged');
select is((select last_success_at from private.weather_forecast_fetch where grid_lat = 39.9),
  '2026-11-08T23:30:00Z'::timestamptz, 'but the fetch state moves on');

insert into rec select 'error', public.record_weather_forecast(
  '{"source": "synthetic", "grid_lat": 39.9, "grid_lon": 39.9, "status": "error", "http_status": 429, "error": "rate_limited",
    "expires_at": "2026-12-01T00:00:00Z", "last_modified": "x", "fetched_at": "2026-11-09T05:00:00Z"}');
select results_eq(
  $$ select last_success_at, expires_at, last_modified, last_status, http_status, error
     from private.weather_forecast_fetch where grid_lat = 39.9 $$,
  $$ values ('2026-11-08T23:30:00Z'::timestamptz, '2026-11-09T00:00:00Z'::timestamptz, 'Sun, 08 Nov 2026 19:30:00 GMT'::text,
             'error'::text, 429, 'rate_limited'::text) $$,
  'an error keeps the last success, Expires and Last-Modified');
select is((select r from rec where k = 'error'), '{"status": "error", "inserted": false, "forecast_id": null}'::jsonb,
  'an error writes no run');
insert into rec select 'not_modified', public.record_weather_forecast(
  '{"source": "synthetic", "grid_lat": 39.9, "grid_lon": 39.9, "status": "not_modified", "http_status": 304,
    "expires_at": "2026-11-09T06:30:00Z", "fetched_at": "2026-11-09T06:00:00Z"}');
select results_eq(
  $$ select last_success_at, expires_at, last_modified, last_status, http_status, error
     from private.weather_forecast_fetch where grid_lat = 39.9 $$,
  $$ values ('2026-11-09T06:00:00Z'::timestamptz, '2026-11-09T06:30:00Z'::timestamptz, 'Sun, 08 Nov 2026 19:30:00 GMT'::text,
             'not_modified'::text, 304, null::text) $$,
  'not_modified is a success, clears the error and keeps Last-Modified when none is sent');
select is((select count(*)::int from private.weather_forecast where grid_lat = 39.9), 1, 'and writes no run');

-- The claim's attempt time stays, so the pacing follows the claim.
insert into private.weather_forecast_fetch (source, grid_lat, grid_lon, last_attempt_at)
values ('synthetic', 39.8, 39.8, '2026-11-08T19:23:00Z');
insert into rec select 'claimed', public.record_weather_forecast(pg_temp.ok_payload('synthetic', 39.8, 39.8,
  '2026-11-08T19:19:20Z', '2026-11-08T19:30:00Z', pg_temp.steps('2026-11-08T19:00:00Z', 2, 1, 0, 10)));
select is((select last_attempt_at from private.weather_forecast_fetch where grid_lat = 39.8),
  '2026-11-08T19:23:00Z'::timestamptz, 'recording keeps the claim''s attempt time');

-- Validation
select is(pg_temp.error_of('select public.record_weather_forecast(null)'), '22023 invalid_input / payload', 'null payload');
select is(pg_temp.error_of('select public.record_weather_forecast(''[]'')'), '22023 invalid_input / payload', 'not an object');
select is(pg_temp.record_error('{"source": "era5_land"}'), '22023 invalid_input / payload.source', 'unknown source');
select is(pg_temp.record_error('{"grid_lat": 91}'), '22023 invalid_input / payload.grid_lat', 'latitude range');
select is(pg_temp.record_error('{"grid_lon": 37.45}'), '22023 invalid_input / payload.grid_lon', 'off the 0.1° grid');
select is(pg_temp.record_error('{"status": "done"}'), '22023 invalid_input / payload.status', 'unknown status');
select is(pg_temp.record_error('{"http_status": 99}'), '22023 invalid_input / payload.http_status', 'HTTP status range');
select is(pg_temp.record_error('{"status": "error", "error": null}'), '22023 invalid_input / payload.error', 'an error needs a code');
select is(pg_temp.record_error('{"status": "error", "error": "Some text"}'), '22023 invalid_input / payload.error', 'a short code');
select is(pg_temp.record_error('{"expires_at": "tomorrow"}'), '22023 invalid_input / payload.expires_at', 'expires_at');
select is(pg_temp.record_error('{"fetched_at": "2026-11-08T19:30:00"}'), '22023 invalid_input / payload.fetched_at',
  'a moment without an offset');
select is(pg_temp.record_error('{"issued_at": null}'), '22023 invalid_input / payload.issued_at', 'issued_at is required');
select is(pg_temp.record_error('{"elevation_m": 9001}'), '22023 invalid_input / payload.elevation_m', 'elevation range');
select is(pg_temp.record_error('{"method_version": ""}'), '22023 invalid_input / payload.method_version', 'method_version is required');
select is(pg_temp.record_error('{"last_modified": 5}'), '22023 invalid_input / payload.last_modified', 'last_modified is text');
select is(pg_temp.record_error('{"steps": {}}'), '22023 invalid_input / payload.steps', 'steps is an array');
select is(pg_temp.record_error('{"steps": []}'), '22023 invalid_input / payload.steps', 'at least one step');
select is(pg_temp.record_error(jsonb_build_object('steps', pg_temp.steps('2026-11-08T19:00:00Z', 201, 1, 0, 10))),
  '22023 invalid_input / payload.steps', 'at most 200 steps');
select is(pg_temp.record_error(jsonb_build_object('steps', pg_temp.steps('2026-11-08T19:00:00Z', 200, 1, 0, 10))), null,
  '200 steps are fine');
select is(pg_temp.step_error('{"at": "2026-11-08T19:00:00"}'), '22023 invalid_input / steps[0].at', 'step time without an offset');
select is(pg_temp.step_error('{"h": 3}'), '22023 invalid_input / steps[0].h', 'steps are 1 or 6 hours');
select is(pg_temp.step_error('{"t": null}'), '22023 invalid_input / steps[0].t', 'temperature is required');
select is(pg_temp.step_error('{"t": 70.1}'), '22023 invalid_input / steps[0].t', 'temperature range');
select is(pg_temp.step_error('{"tn": -81}'), '22023 invalid_input / steps[0].tn', 'tn range');
select is(pg_temp.step_error('{"rh": 100.5}'), '22023 invalid_input / steps[0].rh', 'humidity range');
select is(pg_temp.step_error('{"fog": -1}'), '22023 invalid_input / steps[0].fog', 'fog range');
select is(pg_temp.step_error('{"w": -0.1}'), '22023 invalid_input / steps[0].w', 'wind is not negative');
select is(pg_temp.step_error('{"p": -0.1}'), '22023 invalid_input / steps[0].p', 'precipitation is not negative');
select is(pg_temp.step_error('{"p": "0"}'), '22023 invalid_input / steps[0].p', 'numbers only');
select is(pg_temp.record_error(jsonb_build_object('steps',
    pg_temp.steps('2026-11-08T18:00:00Z', 1, 6, 0, 10) || pg_temp.steps('2026-11-08T23:00:00Z', 1, 1, 0, 10))),
  '22023 invalid_input / steps[1].at', 'overlapping steps');
select is(pg_temp.record_error(jsonb_build_object('steps',
    pg_temp.steps('2026-11-08T18:00:00Z', 1, 1, 0, 10) || pg_temp.steps('2026-11-08T17:00:00Z', 1, 1, 0, 10))),
  '22023 invalid_input / steps[1].at', 'steps ascend');

-- Insert-only
select is(pg_temp.error_of('update private.weather_forecast set elevation_m = 1'),
  'P0001 UPDATE on private.weather_forecast is not allowed: table is insert-only', 'runs are never updated');
select is(pg_temp.error_of('delete from private.weather_forecast'),
  'P0001 DELETE on private.weather_forecast is not allowed: table is insert-only', 'runs are never deleted');
select is(pg_temp.error_of('truncate private.weather_forecast'),
  'P0001 TRUNCATE on private.weather_forecast is not allowed: table is insert-only', 'nor truncated');

-- The service role's own calls, and the demo write guard.
create function pg_temp.as_service() returns text language plpgsql
as $$
declare
  n integer;
  v jsonb;
begin
  set local role service_role;
  select count(*) into n from public.forecast_claim_targets(1);
  v := public.record_weather_forecast('{"source": "synthetic", "grid_lat": 39.7, "grid_lon": 39.7, "status": "error", "error": "timeout"}');
  reset role;
  return n || ' ' || (v ->> 'status');
end;
$$;
select is(pg_temp.as_service(), '1 error', 'the service role claims and records');
select set_config('request.jwt.claims', '{"role": "authenticated", "app_metadata": {"demo": true}}', true);
select is(
  pg_temp.error_of($$ insert into private.weather_forecast_fetch (source, grid_lat, grid_lon) values ('synthetic', 1, 1) $$),
  '42501 demo_read_only / private.weather_forecast_fetch', 'the demo write guard holds');
select set_config('request.jwt.claims', '', true);

-- work_forecast: authorization ------------------------------------------------------------

select is(
  (select string_agg((pg_temp.wf(u, array['c0000000-0000-4000-8000-000000000001']::uuid[]) #>> '{parcels,0,cell}'), ' ')
   from unnest(array['a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000004',
                     'a0000000-0000-4000-8000-000000000005']::uuid[]) u),
  '37.0,37.5 37.0,37.5 37.0,37.5', 'field staff, expert and ops read');
select is(pg_temp.wf_error('a0000000-0000-4000-8000-000000000001', array['c0000000-0000-4000-8000-000000000001']::uuid[]),
  '42501 forbidden', 'the owner does not');
select is(pg_temp.wf_error('a0000000-0000-4000-8000-000000000002', array['c0000000-0000-4000-8000-000000000001']::uuid[]),
  '42501 forbidden', 'nor the viewer');
select is(pg_temp.wf_error('a0000000-0000-4000-8000-000000000005', array['c0000000-0000-4000-8000-000000000001']::uuid[], null, true),
  '42501 forbidden', 'nor a request with the demo claim');
select is(
  pg_temp.wf_error('a0000000-0000-4000-8000-000000000005',
    array['c0000000-0000-4000-8000-000000000001', 'd2010000-0000-4000-8000-000000000005']::uuid[]),
  '42501 forbidden', 'one parcel of another org: the whole request is refused');
select is(pg_temp.wf_error('a0000000-0000-4000-8000-000000000005', array['d2010000-0000-4000-8000-0000000000ff']::uuid[]),
  '42501 forbidden', 'an unknown parcel');
set local role anon;
select throws_ok($$ select public.work_forecast(array['c0000000-0000-4000-8000-000000000001']::uuid[]) $$, '42501',
  null, 'anon cannot call it');
reset role;
select is(pg_temp.wf_error('a0000000-0000-4000-8000-000000000005', '{}'), '22023 invalid_input / p_parcel_ids', 'no parcel');
select is(pg_temp.wf_error('a0000000-0000-4000-8000-000000000005', null), '22023 invalid_input / p_parcel_ids', 'null');
select is(pg_temp.wf_error('a0000000-0000-4000-8000-000000000005', array['c0000000-0000-4000-8000-000000000001', null]::uuid[]),
  '22023 invalid_input / p_parcel_ids', 'a null parcel');
select is(
  pg_temp.wf_error('a0000000-0000-4000-8000-000000000005', array(select gen_random_uuid() from generate_series(1, 501))),
  '22023 invalid_input / p_parcel_ids', 'more than 500');
select is(
  pg_temp.wf_error('a0000000-0000-4000-8000-000000000005', array['c0000000-0000-4000-8000-000000000001']::uuid[], 'infinity'),
  '22023 invalid_input / p_as_of', 'p_as_of is a moment');

-- work_forecast: shape ---------------------------------------------------------------------

create function pg_temp.ops_wf(p_parcels uuid[], p_as_of timestamptz default null) returns jsonb language sql
as $$ select pg_temp.wf('a0000000-0000-4000-8000-000000000005', p_parcels, p_as_of) $$;

create temporary table w0 on commit drop as
select pg_temp.ops_wf(array['d2010000-0000-4000-8000-000000000002', 'd2010000-0000-4000-8000-000000000004',
                            'd2010000-0000-4000-8000-000000000001', 'd2010000-0000-4000-8000-000000000002']::uuid[],
                      '2026-11-10T12:30:00.123456Z') as w;
select is((select w -> 'parcels' from w0),
  '[{"parcel_id": "d2010000-0000-4000-8000-000000000002", "lat": 37.18, "lon": 36.94, "cell": "37.2,36.9"},
    {"parcel_id": "d2010000-0000-4000-8000-000000000004", "lat": null, "lon": null, "cell": null},
    {"parcel_id": "d2010000-0000-4000-8000-000000000001", "lat": 37.21, "lon": 36.92, "cell": "37.2,36.9"}]'::jsonb,
  'parcels in request order, once each; a parcel without a place has no cell');
select is((select w -> 'cells' from w0),
  '{"37.2,36.9": {"source": null, "issued_at": null, "fetched_at": null, "elevation_m": null, "steps": [], "recent": [], "rain": []}}'::jsonb,
  'a cell without a run: empty steps');
select is((select w ->> 'as_of' from w0), '2026-11-10T12:30:00.123456Z', 'as_of is returned exactly');
select is(
  (pg_temp.ops_wf(array['d2010000-0000-4000-8000-000000000004']::uuid[]) -> 'cells'), '{}'::jsonb, 'no place: no cells');

-- work_forecast: runs of the met_norway cell 37.2,36.9 -------------------------------------
-- R0  issued 06 Nov 20:00Z: 6 h steps from 18:00Z for 48 h, p 6, t 2.
-- R0b issued 06 Nov 20:30Z but fetched 22:10Z: hours from 22:00Z only, p 9.
-- R0c issued 06 Nov 22:00Z (after the local 00:00 of 7 November): 6 h steps, p 60.
-- R1  issued 08 Nov 19:19Z: 17 hours (p 0.1, t 10) from 19:00Z, then 6 h steps (p 3, t 4) for 30 h.
-- R2  issued 10 Nov 09:10Z: 30 hours from 09:00Z, p 0.2, t 5.
-- S   synthetic, issued later than all of them, and one in October.
insert into rec values
  ('R0', public.record_weather_forecast(pg_temp.ok_payload('met_norway', 37.2, 36.9, '2026-11-06T20:00:00Z', '2026-11-06T20:05:00Z',
    pg_temp.steps('2026-11-06T18:00:00Z', 8, 6, 6, 2)))),
  ('R0b', public.record_weather_forecast(pg_temp.ok_payload('met_norway', 37.2, 36.9, '2026-11-06T20:30:00Z', '2026-11-06T22:10:00Z',
    pg_temp.steps('2026-11-06T22:00:00Z', 10, 1, 9, 2)))),
  ('R0c', public.record_weather_forecast(pg_temp.ok_payload('met_norway', 37.2, 36.9, '2026-11-06T22:00:00Z', '2026-11-06T22:30:00Z',
    pg_temp.steps('2026-11-06T18:00:00Z', 6, 6, 60, 2)))),
  ('R1', public.record_weather_forecast(pg_temp.ok_payload('met_norway', 37.2, 36.9, '2026-11-08T19:19:20Z', '2026-11-08T19:30:00Z',
    pg_temp.steps('2026-11-08T19:00:00Z', 17, 1, 0.1, 10) || pg_temp.steps('2026-11-09T12:00:00Z', 5, 6, 3, 4)))),
  ('R2', public.record_weather_forecast(pg_temp.ok_payload('met_norway', 37.2, 36.9, '2026-11-10T09:10:00Z', '2026-11-10T09:20:00Z',
    pg_temp.steps('2026-11-10T09:00:00Z', 30, 1, 0.2, 5)))),
  ('S', public.record_weather_forecast(pg_temp.ok_payload('synthetic', 37.2, 36.9, '2026-11-10T10:00:00Z', '2026-11-10T10:00:00Z',
    pg_temp.steps('2026-10-09T00:00:00Z', 200, 6, 99, 40)))),
  ('S0', public.record_weather_forecast(pg_temp.ok_payload('synthetic', 37.2, 36.9, '2026-10-01T00:00:00Z', '2026-10-01T00:00:00Z',
    pg_temp.steps('2026-10-01T00:00:00Z', 100, 6, 1, 20))));
-- Daily rows of the same cell: era5_land 8 November (preliminary, then final),
-- synthetic 5 and 8 November.
select private.record_weather(jsonb_build_object('dataset', 'pgtap', 'method_version', 'pgtap-1', 'daily', (
  select jsonb_agg(jsonb_build_object('source', x.source, 'grid_lat', x.lat, 'grid_lon', x.lon, 'day', x.day,
    't_min_c', 0, 't_max_c', 20, 't_mean_c', x.t, 'precip_mm', x.p, 'hours_count', 24, 'status', x.status, 'fetched_at', x.f))
  from (values
    ('era5_land', 37.2, 36.9, '2026-11-08', 7, 4.0, 'preliminary', '2026-11-09T06:00:00Z'),
    ('era5_land', 37.2, 36.9, '2026-11-08', 7.5, 4.5, 'final', '2026-11-10T13:00:00Z'),
    ('synthetic', 37.2, 36.9, '2026-11-05', 8, 11, 'final', '2026-11-06T00:00:00Z'),
    ('synthetic', 37.2, 36.9, '2026-11-08', 8, 12, 'final', '2026-11-09T00:00:00Z'),
    ('era5_land', 37.2, 36.9, '2026-10-11', 15, 1, 'final', '2026-10-20T00:00:00Z'),
    ('era5_land', 37.2, 36.9, '2026-10-10', 15, 1, 'final', '2026-10-20T00:00:00Z')
  ) x (source, lat, lon, day, t, p, status, f))));
create function pg_temp.cell(p_as_of timestamptz) returns jsonb language sql
as $$ select pg_temp.ops_wf(array['d2010000-0000-4000-8000-000000000001']::uuid[], p_as_of) -> 'cells' -> '37.2,36.9' $$;
create temporary table w1 on commit drop as select pg_temp.cell('2026-11-10T12:30:00Z') as c;

select is((select c - 'steps' - 'recent' - 'rain' from w1),
  '{"source": "met_norway", "issued_at": "2026-11-10T09:10:00Z", "fetched_at": "2026-11-10T09:20:00Z", "elevation_m": 640}'::jsonb,
  'the newest met_norway run, over a newer synthetic one');
select is((select c -> 'steps' from w1), pg_temp.steps('2026-11-10T09:00:00Z', 30, 1, 0.2, 5), 'with its steps');
select is((select jsonb_build_object('issued_at', c -> 'issued_at', 'steps', jsonb_array_length(c -> 'steps'))
           from (select pg_temp.cell('2026-11-10T09:19:00Z') as c) x),
  '{"issued_at": "2026-11-08T19:19:20Z", "steps": 22}'::jsonb, 'p_as_of before the fetch of R2: R1');
select is((select jsonb_build_object('source', c -> 'source', 'issued_at', c -> 'issued_at')
           from (select pg_temp.cell('2026-11-01T00:00:00Z') as c) x),
  '{"source": "synthetic", "issued_at": "2026-10-01T00:00:00Z"}'::jsonb, 'no met_norway run by then: synthetic');

-- recent: 46 of 48 hours; 08 Nov 18:00Z and 19:00Z are covered by no run issued before them.
select is((select jsonb_array_length(c -> 'recent') from w1), 46, 'recent: covered hours only');
select is((select string_agg(e ->> 'at', ' ') from w1, jsonb_array_elements(c -> 'recent') with ordinality a (e, i)
           where i in (1, 5, 6, 46)),
  '2026-11-08T13:00:00Z 2026-11-08T17:00:00Z 2026-11-08T20:00:00Z 2026-11-10T12:00:00Z',
  'hours that start within the last 48 hours, the running one included');
select is((select jsonb_agg(e order by e ->> 'at') from w1, jsonb_array_elements(c -> 'recent') e
           where e ->> 'at' in ('2026-11-08T17:00:00Z', '2026-11-08T20:00:00Z', '2026-11-10T09:00:00Z', '2026-11-10T10:00:00Z')),
  '[{"at": "2026-11-08T17:00:00Z", "t": 2, "rh": 60, "p": 1},
    {"at": "2026-11-08T20:00:00Z", "t": 10, "rh": 60, "p": 0.1},
    {"at": "2026-11-10T09:00:00Z", "t": 4, "rh": 60, "p": 0.5},
    {"at": "2026-11-10T10:00:00Z", "t": 5, "rh": 60, "p": 0.2}]'::jsonb,
  'each hour from the newest run issued by its start; a 6 hour step gives p/6');
select is((select c -> 'recent' -> 0 ->> 'at' || ' ' || (c -> 'recent' -> -1 ->> 'at')
           from (select pg_temp.cell('2026-11-10T10:00:00Z') as c) x),
  '2026-11-08T10:00:00Z 2026-11-10T09:00:00Z', 'a whole hour: the hour starting at p_as_of is not recent');

-- rain. 9 November (08 Nov 21:00Z - 09 Nov 21:00Z) from R1: 15 h x 0.1 + 3 + 3/6 x 3 = 6, t (15 x 10 + 9 x 4) / 24.
-- 7 November from R0: half steps at both ends, 4 x 6 = 24.
select is((select c -> 'rain' from w1),
  '[{"day": "2026-10-11", "p": 1, "t_mean": 15, "source": "era5_land"},
    {"day": "2026-11-07", "p": 24, "t_mean": 2, "source": "forecast"},
    {"day": "2026-11-08", "p": 4, "t_mean": 7, "source": "era5_land"},
    {"day": "2026-11-09", "p": 6, "t_mean": 7.75, "source": "forecast"}]'::jsonb,
  'rain: the daily row, else the newest run issued before 00:00 covering the day, else nothing; 30 days without today; no synthetic day');
select is((select jsonb_agg(e order by e ->> 'day') from jsonb_array_elements(pg_temp.cell('2026-11-10T14:00:00Z') -> 'rain') e
           where e ->> 'day' = '2026-11-08'),
  '[{"day": "2026-11-08", "p": 4.5, "t_mean": 7.5, "source": "era5_land"}]'::jsonb, 'the final row once it was fetched');
select is((select string_agg((e ->> 'day') || ' ' || (e ->> 'source'), ', ' order by e ->> 'day')
           from jsonb_array_elements(pg_temp.cell('2026-11-08T22:00:00Z') -> 'rain') e where e ->> 'day' >= '2026-11-01'),
  '2026-11-07 forecast', 'p_as_of before the daily row: the day is missing (no run covers it whole)');

-- The synthetic environment: cell 37.0,37.5 of the seed parcel.
insert into rec values ('S1', public.record_weather_forecast(pg_temp.ok_payload('synthetic', 37.0, 37.5, '2026-11-08T12:00:00Z',
  '2026-11-08T12:00:00Z', pg_temp.steps('2026-11-08T12:00:00Z', 40, 6, 0.6, 9))));
select private.record_weather('{"dataset": "pgtap", "method_version": "pgtap-1", "fetched_at": "2026-11-09T00:00:00Z",
  "cells": [{"source": "era5_land", "grid_lat": 37.0, "grid_lon": 37.5, "resolution_deg": 0.1}],
  "daily": [
    {"source": "synthetic", "grid_lat": 37.0, "grid_lon": 37.5, "day": "2026-11-06", "t_min_c": 1, "t_max_c": 9, "t_mean_c": 5, "precip_mm": 2, "hours_count": 24, "status": "final"},
    {"source": "synthetic", "grid_lat": 37.0, "grid_lon": 37.5, "day": "2026-11-07", "t_min_c": 1, "t_max_c": 9, "t_mean_c": 5, "precip_mm": 3, "hours_count": 24, "status": "final"},
    {"source": "era5_land", "grid_lat": 37.0, "grid_lon": 37.5, "day": "2026-11-07", "t_min_c": 1, "t_max_c": 9, "t_mean_c": 6, "precip_mm": 4, "hours_count": 24, "status": "final"}]}');
select is(
  (pg_temp.ops_wf(array['c0000000-0000-4000-8000-000000000001']::uuid[], '2026-11-10T12:30:00Z') #> '{cells,"37.0,37.5",rain}'),
  '[{"day": "2026-11-06", "p": 2, "t_mean": 5, "source": "synthetic"},
    {"day": "2026-11-07", "p": 4, "t_mean": 6, "source": "era5_land"},
    {"day": "2026-11-09", "p": 2.4, "t_mean": 9, "source": "forecast"}]'::jsonb,
  'a synthetic cell: era5_land, else synthetic daily rows, else the synthetic run');

-- Dispatch --------------------------------------------------------------------------------

delete from vault.secrets where name in ('weather_forecast_url', 'orchados_cron_secret');
select is(private.dispatch_weather_forecast(), null::bigint, 'no Vault secrets: no call');
select vault.create_secret('http://127.0.0.1:9/functions/v1/weather-forecast', 'weather_forecast_url');
select is(private.dispatch_weather_forecast(), null::bigint, 'the URL alone: no call');
select vault.create_secret('cron-test-84', 'orchados_cron_secret');
select isnt(private.dispatch_weather_forecast(), null::bigint, 'both: one call');
select is((select url || ' ' || (headers ->> 'x-orchados-cron-secret') from net.http_request_queue order by id desc limit 1),
  'http://127.0.0.1:9/functions/v1/weather-forecast cron-test-84', 'with the cron secret');
select is((select schedule || ' ' || active from cron.job where jobname = 'weather-forecast'), '23 * * * * true', 'the pg_cron job');

-- testing.purge_forecast --------------------------------------------------------------------

select is((select jsonb_object_agg(table_name, deleted > 0) from testing.purge_forecast()),
  '{"private.weather_forecast": true, "private.weather_forecast_fetch": true}'::jsonb,
  'purge_forecast removes the synthetic runs and states');
select is((select string_agg(distinct source, ',') from private.weather_forecast), 'met_norway', 'other sources stay');

select * from finish();
rollback;
