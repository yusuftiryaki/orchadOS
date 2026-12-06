-- workability-v3 (20261211100000_workability_v3; docs/calisma-takvimi.md
-- "workability-v3"): cloud cover in forecast steps, the parcel night flags
-- (public.parcel_night_setting: privileges, demo guard) and the flags in the
-- work_forecast payload.
-- Seed: org b0..01, owner a0..01 and viewer a0..02 of parcel c0..01 (cell
-- 37.0,37.5), staff a0..03 (field), a0..04 (expert), a0..05 (ops).
begin;
create extension if not exists pgtap with schema extensions;
select plan(30);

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
create function pg_temp.as_user(p_id uuid, p_demo boolean default false) returns void language sql
as $$ select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated',
  'app_metadata', json_build_object('demo', p_demo))::text, true) $$;
create function pg_temp.wf(p_user uuid, p_parcels uuid[]) returns jsonb language plpgsql
as $$
declare
  v jsonb;
begin
  perform pg_temp.as_user(p_user);
  set local role authenticated;
  v := public.work_forecast(p_parcels, '2026-12-06T09:30:00Z');
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return v;
end;
$$;
create function pg_temp.forecast(p_steps jsonb, p_issued text default '2026-12-06T08:00:00Z') returns jsonb
language sql as $$
  select public.record_weather_forecast(jsonb_build_object(
    'source', 'met_norway', 'grid_lat', 37.0, 'grid_lon', 37.5, 'status', 'ok',
    'issued_at', p_issued, 'fetched_at', '2026-12-06T08:10:00Z',
    'method_version', 'met-locationforecast-2.0-complete/2', 'steps', p_steps))
$$;

-- ---------------------------------------------------------------------------
-- Cloud cover
-- ---------------------------------------------------------------------------

select is(pg_temp.forecast('[{"at": "2026-12-06T09:00:00Z", "h": 1, "t": 4, "rh": 80, "w": 1, "p": 0, "cloud": 62.5},
                            {"at": "2026-12-06T10:00:00Z", "h": 1, "t": 5, "rh": 78, "w": 1, "p": 0}]') ->> 'status',
  'ok', 'a run with cloud cover is recorded');
select is((select f.steps -> 0 -> 'cloud' from private.weather_forecast f
           where f.grid_lat = 37.0 and f.grid_lon = 37.5 and f.issued_at = '2026-12-06T08:00:00Z'),
  '62.5'::jsonb, 'cloud is kept in the step');
select ok((select not (f.steps -> 1 ? 'cloud') from private.weather_forecast f
           where f.grid_lat = 37.0 and f.grid_lon = 37.5 and f.issued_at = '2026-12-06T08:00:00Z'),
  'a step without cloud has no cloud key');
select is(pg_temp.error_of($$select pg_temp.forecast(
    '[{"at": "2026-12-06T11:00:00Z", "h": 1, "t": 4, "rh": 80, "w": 1, "p": 0, "cloud": 100.5}]', '2026-12-06T08:30:00Z')$$),
  '22023 invalid_input / steps[0].cloud', 'cloud above 100 is refused');
select is(pg_temp.error_of($$select pg_temp.forecast(
    '[{"at": "2026-12-06T11:00:00Z", "h": 1, "t": 4, "rh": 80, "w": 1, "p": 0, "cloud": "x"}]', '2026-12-06T08:30:00Z')$$),
  '22023 invalid_input / steps[0].cloud', 'cloud must be a number');
select is((pg_temp.wf('a0000000-0000-4000-8000-000000000005', array['c0000000-0000-4000-8000-000000000001']::uuid[])
           -> 'cells' -> '37.0,37.5' -> 'steps' -> 0 ->> 'cloud'),
  '62.5', 'work_forecast passes cloud on');

-- ---------------------------------------------------------------------------
-- parcel_night_setting: table and privileges
-- ---------------------------------------------------------------------------

select has_table('public', 'parcel_night_setting', 'parcel_night_setting exists');
select columns_are('public', 'parcel_night_setting',
  array['parcel_id', 'org_id', 'night_spraying_blocked', 'night_irrigated', 'updated_by', 'created_at', 'updated_at'],
  'parcel_night_setting columns');
select col_default_is('public', 'parcel_night_setting', 'night_spraying_blocked', 'false', 'flags are off by default');
select ok((select c.relrowsecurity from pg_class c where c.oid = 'public.parcel_night_setting'::regclass),
  'row level security is on');
select ok(exists (select 1 from pg_trigger t where t.tgrelid = 'public.parcel_night_setting'::regclass
                  and t.tgname = 'zz_demo_read_only'), 'demo write guard');

-- Without a row the payload entry is as before.
select is((pg_temp.wf('a0000000-0000-4000-8000-000000000005', array['c0000000-0000-4000-8000-000000000001']::uuid[])
           -> 'parcels' -> 0) - 'lat' - 'lon',
  '{"parcel_id": "c0000000-0000-4000-8000-000000000001", "cell": "37.0,37.5"}'::jsonb,
  'no flags: the parcel entry has no flag keys');

select pg_temp.as_user('a0000000-0000-4000-8000-000000000003');
set local role authenticated;
select lives_ok($$insert into public.parcel_night_setting (parcel_id, org_id, night_spraying_blocked)
  values ('c0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', true)$$,
  'field staff set a flag');
reset role;
select is((select updated_by from public.parcel_night_setting), 'a0000000-0000-4000-8000-000000000003'::uuid,
  'updated_by is the writer');

select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
select lives_ok($$update public.parcel_night_setting set night_irrigated = true
  where parcel_id = 'c0000000-0000-4000-8000-000000000001'$$, 'ops update the flags');
-- PostgREST's upsert (the parcel page's form) sets every given column.
select lives_ok($$insert into public.parcel_night_setting (parcel_id, org_id, night_spraying_blocked, night_irrigated)
  values ('c0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', true, true)
  on conflict (parcel_id) do update set parcel_id = excluded.parcel_id, org_id = excluded.org_id,
    night_spraying_blocked = excluded.night_spraying_blocked, night_irrigated = excluded.night_irrigated$$,
  'ops upsert all four columns (as PostgREST does)');
select is(pg_temp.error_of($$update public.parcel_night_setting set org_id = 'b0000000-0000-4000-8000-0000000000ff'$$),
  '42501 new row violates row-level security policy for table "parcel_night_setting"',
  'the row cannot move to another org');
reset role;
select is((select updated_by from public.parcel_night_setting), 'a0000000-0000-4000-8000-000000000005'::uuid,
  'updated_by follows the last writer');

-- The owner reads, cannot write.
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
set local role authenticated;
select is((select night_spraying_blocked::text || ',' || night_irrigated::text from public.parcel_night_setting),
  'true,true', 'the owner reads the flags');
update public.parcel_night_setting set night_spraying_blocked = false;
select is(pg_temp.error_of($$insert into public.parcel_night_setting (parcel_id, org_id)
  values ('c0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001')
  on conflict (parcel_id) do update set night_irrigated = false$$),
  '42501 new row violates row-level security policy for table "parcel_night_setting"', 'the owner cannot write');
reset role;
select is((select night_spraying_blocked from public.parcel_night_setting), true, 'the owner''s update changed nothing');

-- A viewer of the parcel and an outsider see nothing; an expert reads only.
select pg_temp.as_user('a0000000-0000-4000-8000-000000000002');
set local role authenticated;
select is((select count(*)::integer from public.parcel_night_setting), 0, 'a viewer does not see the flags');
reset role;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000004');
set local role authenticated;
select is((select count(*)::integer from public.parcel_night_setting), 1, 'an expert of the org reads');
update public.parcel_night_setting set night_irrigated = false;
reset role;
select is((select night_irrigated from public.parcel_night_setting), true, 'an expert cannot write');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
set local role authenticated;
select is((select count(*)::integer from public.parcel_night_setting), 0, 'the robot account sees nothing');
reset role;

-- A demo session cannot write.
select pg_temp.as_user('a0000000-0000-4000-8000-000000000003', true);
set local role authenticated;
select is(pg_temp.error_of($$update public.parcel_night_setting set night_irrigated = false$$),
  '42501 demo_read_only / public.parcel_night_setting', 'refused to a demo session');
reset role;

-- ---------------------------------------------------------------------------
-- The flags in the payload
-- ---------------------------------------------------------------------------

select is((pg_temp.wf('a0000000-0000-4000-8000-000000000005', array['c0000000-0000-4000-8000-000000000001']::uuid[])
           -> 'parcels' -> 0) - 'lat' - 'lon',
  '{"parcel_id": "c0000000-0000-4000-8000-000000000001", "cell": "37.0,37.5",
    "night_spraying_blocked": true, "night_irrigated": true}'::jsonb,
  'both flags in the parcel entry');
update public.parcel_night_setting set night_spraying_blocked = false;
select is((pg_temp.wf('a0000000-0000-4000-8000-000000000005', array['c0000000-0000-4000-8000-000000000001']::uuid[])
           -> 'parcels' -> 0) - 'lat' - 'lon',
  '{"parcel_id": "c0000000-0000-4000-8000-000000000001", "cell": "37.0,37.5", "night_irrigated": true}'::jsonb,
  'a flag that is off is left out');
select is((private.work_forecast_payload(array['c0000000-0000-4000-8000-000000000001']::uuid[], now())
           -> 'parcels' -> 0 -> 'night_irrigated'),
  'true'::jsonb, 'the planner''s payload carries the flags too');

-- The row goes with the parcel.
delete from public.parcel_night_setting;
select is((pg_temp.wf('a0000000-0000-4000-8000-000000000005', array['c0000000-0000-4000-8000-000000000001']::uuid[])
           -> 'parcels' -> 0) ? 'night_irrigated', false, 'no row: no flags');

select * from finish();
rollback;
