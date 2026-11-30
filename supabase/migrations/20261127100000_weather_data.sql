-- İP19 weather data (docs/veri-modeli.md "Hava verisi (İP19)"; parameters
-- docs/metodoloji.md 9.1, weather-v1).
--
-- Daily weather per grid cell near a parcel: context for the parcel report
-- ("Ziyaretler arası hava") and the expert panel, input for the İP18 yield
-- model. Values belong to a reanalysis grid cell, not to the orchard, so they
-- are not measurements and are not written to public.measurement.
--
-- 1. Tables: public.weather_cell, public.weather_daily, public.weather_normal.
--    Global reference data (no org, no personal data, no publication rule),
--    insert-only, demo guarded; every authenticated user reads, no API writes.
-- 2. private.weather_params(version): the weather-v1 parameter set as jsonb.
-- 3. private.record_weather(payload): the only write path (loader over psql).
-- 4. private.weather_fetch_points(), private.parcel_weather_cell(): where to
--    fetch, which cell serves a parcel.
-- 5. private.weather_daily_asof(): the valid row per cell and day at a moment
--    (final first, then newest fetched_at), used by every reader.
-- 6. public.parcel_weather_summary(), public.parcel_weather_daily(): readers
--    for parcel readers (owner, viewer, org roles, demo visitor).

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

create table public.weather_cell (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('era5_land', 'synthetic')),
  -- Cell centre; numeric so that the loader's grid values compare exactly.
  grid_lat numeric(9, 6) not null check (grid_lat between -90 and 90),
  grid_lon numeric(9, 6) not null check (grid_lon between -180 and 180),
  resolution_deg double precision not null check (resolution_deg > 0 and resolution_deg <= 5),
  geom extensions.geometry(Polygon, 4326) not null check (extensions.st_isvalid(geom)),
  -- Elevation the source gives for the cell (ERA5-Land: geopotential / g); may be unknown.
  elevation_m double precision check (elevation_m between -500 and 9000),
  created_at timestamptz not null default now(),
  unique (source, grid_lat, grid_lon)
);
comment on table public.weather_cell is
  'İP19: grid cell of a weather source (ERA5-Land ~0.1°, or synthetic). Global reference data; insert-only.';
create index weather_cell_geom_gist on public.weather_cell using gist (geom);

create table public.weather_daily (
  id uuid primary key default gen_random_uuid(),
  weather_cell_id uuid not null references public.weather_cell (id),
  -- Local day (Europe/Istanbul, UTC+3).
  day date not null,
  t_min_c double precision not null check (t_min_c between -80 and 70),
  t_max_c double precision not null check (t_max_c between -80 and 70),
  t_mean_c double precision not null check (t_mean_c between -80 and 70),
  precip_mm double precision not null check (precip_mm >= 0),
  -- FAO-56 Penman-Monteith reference evapotranspiration.
  et0_mm double precision check (et0_mm >= 0),
  rh_mean_pct double precision check (rh_mean_pct between 0 and 100),
  -- Mean wind speed at 2 m.
  wind_mean_ms double precision check (wind_mean_ms >= 0),
  solar_mj_m2 double precision check (solar_mj_m2 >= 0),
  -- Hours with 0 <= T <= 7.2 °C.
  chill_hours double precision check (chill_hours >= 0 and chill_hours <= 24),
  -- Dynamic Model: this day's contribution (the season is computed hour by hour from 1 November).
  chill_portions double precision check (chill_portions >= 0),
  -- How many hourly values the day was aggregated from.
  hours_count smallint not null check (hours_count between 1 and 24),
  status text not null check (status in ('preliminary', 'final')),
  dataset text not null check (length(btrim(dataset)) between 1 and 80),
  method text not null default 'weather_daily' check (length(btrim(method)) between 1 and 80),
  method_version text not null check (length(btrim(method_version)) between 1 and 80),
  fetched_at timestamptz not null,
  created_at timestamptz not null default now(),
  check (t_min_c <= t_mean_c and t_mean_c <= t_max_c),
  check (chill_hours is null or chill_hours <= hours_count)
);
comment on table public.weather_daily is
  'İP19: daily weather of a cell. Several rows per (cell, day) are kept (preliminary, final, re-derived); '
  'the valid one at a moment is private.weather_daily_asof. Insert-only.';
create index weather_daily_cell_day_idx on public.weather_daily (weather_cell_id, day);

create table public.weather_normal (
  id uuid primary key default gen_random_uuid(),
  weather_cell_id uuid not null references public.weather_cell (id),
  period text not null check (period ~ '^[0-9]{4}-[0-9]{4}$' and left(period, 4) < right(period, 4)),
  -- Calendar day MM-DD, 02-29 included.
  month_day text not null check (
    month_day ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'
    and month_day not in ('02-30', '02-31', '04-31', '06-31', '09-31', '11-31')
  ),
  -- Mean of this calendar day over the period.
  precip_mm double precision not null check (precip_mm >= 0),
  chill_hours double precision check (chill_hours >= 0 and chill_hours <= 24),
  chill_portions double precision check (chill_portions >= 0),
  method_version text not null check (length(btrim(method_version)) between 1 and 80),
  fetched_at timestamptz not null,
  created_at timestamptz not null default now()
);
comment on table public.weather_normal is
  'İP19: calendar-day normals of a cell (1991-2020). A period''s normal is the sum over the same calendar days. '
  'The newest row per (cell, period, month_day) wins. Insert-only.';
create index weather_normal_cell_period_day_idx on public.weather_normal (weather_cell_id, period, month_day);

create trigger weather_cell_insert_only before update or delete on public.weather_cell
for each row execute function private.forbid_mutation();
create trigger weather_cell_no_truncate before truncate on public.weather_cell
for each statement execute function private.forbid_mutation();
create trigger weather_daily_insert_only before update or delete on public.weather_daily
for each row execute function private.forbid_mutation();
create trigger weather_daily_no_truncate before truncate on public.weather_daily
for each statement execute function private.forbid_mutation();
create trigger weather_normal_insert_only before update or delete on public.weather_normal
for each row execute function private.forbid_mutation();
create trigger weather_normal_no_truncate before truncate on public.weather_normal
for each statement execute function private.forbid_mutation();

select private.attach_demo_guard('public.weather_cell');
select private.attach_demo_guard('public.weather_daily');
select private.attach_demo_guard('public.weather_normal');

alter table public.weather_cell enable row level security;
alter table public.weather_daily enable row level security;
alter table public.weather_normal enable row level security;
revoke all on public.weather_cell, public.weather_daily, public.weather_normal from anon, authenticated, service_role;
grant select on public.weather_cell, public.weather_daily, public.weather_normal to authenticated, service_role;

-- Reference data like robot_model: every signed-in user (demo included) reads.
create policy weather_cell_select on public.weather_cell for select to authenticated using (true);
create policy weather_daily_select on public.weather_daily for select to authenticated using (true);
create policy weather_normal_select on public.weather_normal for select to authenticated using (true);

-- ---------------------------------------------------------------------------
-- 2. Parameters (docs/metodoloji.md 9.1)
-- ---------------------------------------------------------------------------

-- Windows are inclusive {"from": "MM-DD", "to": "MM-DD"} within one calendar
-- year; bands are inclusive percentages of the normal; coverage_min is a ratio.
create function private.weather_params(p_version text default 'weather-v1')
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_version is distinct from 'weather-v1' then
    raise exception 'invalid_input' using errcode = '22023', detail = 'version';
  end if;
  return jsonb_build_object(
    'version', 'weather-v1',
    'chill_hours_min_c', 0,
    'chill_hours_max_c', 7.2,
    'chill_model_primary', 'dynamic',
    'chill_start', '11-01',
    -- The season ends on the day before this one (the last day of February).
    'chill_end_before', '03-01',
    'chill_reference_kerman_cp', jsonb_build_object('min', 54, 'max', 60),
    'hot_day_tmax_c', 38,
    'kernel_fill_window', jsonb_build_object('from', '07-01', 'to', '08-20'),
    'summer_window', jsonb_build_object('from', '05-01', 'to', '09-30'),
    'frost_day_tmin_c', 0,
    'late_frost_window', jsonb_build_object('from', '03-15', 'to', '05-15'),
    'late_frost_alert_tmin_c', 2,
    'severe_cold_tmin_c', -15,
    'gdd_base_c', 7,
    'gdd_start', '04-15',
    'water_year_start', '10-01',
    -- Within this many days of the water year start (day 1 = 1 Oct) the report
    -- card shows the water year that just ended (uzman-ajan-onerileri 8.10).
    'water_year_min_days', 60,
    'bloom_window', jsonb_build_object('from', '04-10', 'to', '05-05'),
    'bloom_rainy_day_mm', 1,
    'normal_period', '1991-2020',
    'precip_normal_band', jsonb_build_object('low_pct', 85, 'high_pct', 115),
    'chill_normal_band', jsonb_build_object('low_pct', 90, 'high_pct', 110),
    'coverage_min', 0.8,
    'first_visit_days', 90,
    'elevation_note_m', 200,
    'max_daily_days', 400,
    'source_priority', jsonb_build_array('era5_land', 'synthetic')
  );
end;
$$;
comment on function private.weather_params(text) is
  'İP19: the weather parameter set (docs/metodoloji.md 9.1) with machine-readable keys; returned in parcel_weather_summary.params.';

-- ---------------------------------------------------------------------------
-- 3. record_weather
-- ---------------------------------------------------------------------------

-- Payload readers: raise invalid_input with the field path as detail.
create function private.weather_field_num(p_item jsonb, p_key text, p_path text, p_required boolean)
returns double precision
language plpgsql
immutable
set search_path = ''
as $$
declare
  v jsonb := p_item -> p_key;
begin
  if v is null or jsonb_typeof(v) = 'null' then
    if p_required then
      raise exception 'invalid_input' using errcode = '22023', detail = p_path || '.' || p_key;
    end if;
    return null;
  end if;
  if jsonb_typeof(v) <> 'number' then
    raise exception 'invalid_input' using errcode = '22023', detail = p_path || '.' || p_key;
  end if;
  return (v #>> '{}')::double precision;
end;
$$;

create function private.weather_field_text(p_item jsonb, p_key text, p_path text, p_default text default null)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v jsonb := p_item -> p_key;
begin
  if v is null or jsonb_typeof(v) = 'null' then
    if p_default is not null then
      return p_default;
    end if;
    raise exception 'invalid_input' using errcode = '22023', detail = p_path || '.' || p_key;
  end if;
  if jsonb_typeof(v) <> 'string' or btrim(v #>> '{}') = '' then
    raise exception 'invalid_input' using errcode = '22023', detail = p_path || '.' || p_key;
  end if;
  return v #>> '{}';
end;
$$;

create function private.weather_field_day(p_item jsonb, p_key text, p_path text)
returns date
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := private.weather_field_text(p_item, p_key, p_path);
begin
  if v !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception 'invalid_input' using errcode = '22023', detail = p_path || '.' || p_key;
  end if;
  return v::date;
exception when datetime_field_overflow or invalid_datetime_format then
  raise exception 'invalid_input' using errcode = '22023', detail = p_path || '.' || p_key;
end;
$$;

create function private.weather_field_time(p_item jsonb, p_key text, p_path text, p_default timestamptz)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
declare
  v jsonb := p_item -> p_key;
begin
  if v is null or jsonb_typeof(v) = 'null' then
    return p_default;
  end if;
  if jsonb_typeof(v) <> 'string' or (v #>> '{}') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}[T ][0-9]{2}:[0-9]{2}' then
    raise exception 'invalid_input' using errcode = '22023', detail = p_path || '.' || p_key;
  end if;
  return (v #>> '{}')::timestamptz;
exception when datetime_field_overflow or invalid_datetime_format then
  raise exception 'invalid_input' using errcode = '22023', detail = p_path || '.' || p_key;
end;
$$;

create function private.weather_require(p_ok boolean, p_detail text)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_ok is not true then
    raise exception 'invalid_input' using errcode = '22023', detail = p_detail;
  end if;
end;
$$;

-- The cell an item of daily[] or normals[] refers to: weather_cell_id, or
-- source + grid_lat + grid_lon of a cell in the database or earlier in cells[].
create function private.weather_item_cell(p_item jsonb, p_path text)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_id uuid;
  v_ref jsonb := p_item -> 'weather_cell_id';
begin
  if v_ref is not null and jsonb_typeof(v_ref) <> 'null' then
    if jsonb_typeof(v_ref) <> 'string' or (v_ref #>> '{}') !~* '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$' then
      raise exception 'invalid_input' using errcode = '22023', detail = p_path || '.weather_cell_id';
    end if;
    select c.id into v_id from public.weather_cell c where c.id = (v_ref #>> '{}')::uuid;
    perform private.weather_require(v_id is not null, p_path || '.weather_cell_id');
    return v_id;
  end if;
  select c.id into v_id
  from public.weather_cell c
  where c.source = private.weather_field_text(p_item, 'source', p_path)
    and c.grid_lat = private.weather_field_num(p_item, 'grid_lat', p_path, true)::numeric(9, 6)
    and c.grid_lon = private.weather_field_num(p_item, 'grid_lon', p_path, true)::numeric(9, 6);
  perform private.weather_require(v_id is not null, p_path || '.cell');
  return v_id;
end;
$$;

-- The valid daily row per day of a cell at p_as_of (null: now): among rows
-- fetched by then, final before preliminary, then the newest fetched_at.
create function private.weather_daily_asof(p_cell uuid, p_from date, p_to date, p_as_of timestamptz)
returns setof public.weather_daily
language sql
stable
set search_path = ''
as $$
  select distinct on (d.day) d.*
  from public.weather_daily d
  where d.weather_cell_id = p_cell
    and d.day between p_from and p_to
    and d.fetched_at <= coalesce(p_as_of, now())
  order by d.day, (d.status = 'final') desc, d.fetched_at desc, d.created_at desc, d.id desc;
$$;
comment on function private.weather_daily_asof(uuid, date, date, timestamptz) is
  'İP19: the valid weather_daily row per day at p_as_of (null: now): fetched_at <= p_as_of, final first, then newest fetched_at.';

-- The newest normal per calendar day of a cell and period at p_as_of.
create function private.weather_normal_asof(p_cell uuid, p_period text, p_as_of timestamptz)
returns setof public.weather_normal
language sql
stable
set search_path = ''
as $$
  select distinct on (n.month_day) n.*
  from public.weather_normal n
  where n.weather_cell_id = p_cell
    and n.period = p_period
    and n.fetched_at <= coalesce(p_as_of, now())
  order by n.month_day, n.fetched_at desc, n.created_at desc, n.id desc;
$$;

-- Payload:
--   {
--     "fetched_at": "...", "dataset": "...", "method": "weather_daily", "method_version": "...",  -- defaults for items
--     "cells":   [{source, grid_lat, grid_lon, resolution_deg, elevation_m?}],
--     "daily":   [{<cell>, day, t_min_c, t_max_c, t_mean_c, precip_mm, et0_mm?, rh_mean_pct?, wind_mean_ms?,
--                  solar_mj_m2?, chill_hours?, chill_portions?, hours_count, status,
--                  dataset?, method?, method_version?, fetched_at?}],
--     "normals": [{<cell>, period, month_day, precip_mm, chill_hours?, chill_portions?, method_version?, fetched_at?}]
--   }
-- <cell> is weather_cell_id or source + grid_lat + grid_lon. The geometry of
-- a new cell is the square of resolution_deg around its centre. An existing
-- cell is left as it is. A daily row equal to the valid row of its cell and
-- day (all values and status) is skipped, so is a preliminary row for a day
-- that already has a final one; a normal equal to the newest normal of its
-- cell, period and day is skipped. fetched_at defaults to now().
-- Returns {cells_inserted, daily_inserted, daily_skipped, normals_inserted, normals_skipped}.
-- Errors: invalid_input (detail: the field, e.g. daily[3].t_min_c).
create function private.record_weather(p_payload jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_item jsonb;
  v_i bigint;
  v_path text;
  v_key text;
  v_cells integer := 0;
  v_daily integer := 0;
  v_daily_skipped integer := 0;
  v_normals integer := 0;
  v_normals_skipped integer := 0;
  v_default_fetched timestamptz;
  v_default_dataset text;
  v_default_method text;
  v_default_version text;
  v_source text;
  v_lat numeric(9, 6);
  v_lon numeric(9, 6);
  v_res double precision;
  v_n integer;
  v_num double precision;
  v_row public.weather_daily;
  v_cur public.weather_daily;
  v_norm public.weather_normal;
  v_cur_norm public.weather_normal;
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'invalid_input' using errcode = '22023', detail = 'payload';
  end if;
  foreach v_key in array array['cells', 'daily', 'normals'] loop
    perform private.weather_require(
      p_payload -> v_key is null or jsonb_typeof(p_payload -> v_key) in ('array', 'null'), v_key);
  end loop;
  v_default_fetched := private.weather_field_time(p_payload, 'fetched_at', 'payload', now());
  v_default_dataset := nullif(btrim(coalesce(p_payload ->> 'dataset', '')), '');
  v_default_method := coalesce(nullif(btrim(coalesce(p_payload ->> 'method', '')), ''), 'weather_daily');
  v_default_version := nullif(btrim(coalesce(p_payload ->> 'method_version', '')), '');

  -- One loader at a time: the skip rule compares with rows of earlier loads.
  perform pg_advisory_xact_lock(hashtextextended('private.record_weather', 0));

  -- Cells ----------------------------------------------------------------------------
  for v_item, v_i in
    select e.value, e.ordinality - 1
    from jsonb_array_elements(coalesce(nullif(p_payload -> 'cells', 'null'::jsonb), '[]'::jsonb)) with ordinality e
  loop
    v_path := format('cells[%s]', v_i);
    perform private.weather_require(jsonb_typeof(v_item) = 'object', v_path);
    v_source := private.weather_field_text(v_item, 'source', v_path);
    perform private.weather_require(v_source in ('era5_land', 'synthetic'), v_path || '.source');
    v_lat := private.weather_field_num(v_item, 'grid_lat', v_path, true);
    perform private.weather_require(v_lat between -90 and 90, v_path || '.grid_lat');
    v_lon := private.weather_field_num(v_item, 'grid_lon', v_path, true);
    perform private.weather_require(v_lon between -180 and 180, v_path || '.grid_lon');
    v_res := private.weather_field_num(v_item, 'resolution_deg', v_path, true);
    perform private.weather_require(v_res > 0 and v_res <= 5, v_path || '.resolution_deg');
    perform private.weather_require(
      coalesce(private.weather_field_num(v_item, 'elevation_m', v_path, false) between -500 and 9000, true),
      v_path || '.elevation_m');
    insert into public.weather_cell (source, grid_lat, grid_lon, resolution_deg, geom, elevation_m)
    values (
      v_source, v_lat, v_lon, v_res,
      extensions.st_makeenvelope(
        v_lon::float8 - v_res / 2, v_lat::float8 - v_res / 2,
        v_lon::float8 + v_res / 2, v_lat::float8 + v_res / 2, 4326),
      private.weather_field_num(v_item, 'elevation_m', v_path, false)
    )
    on conflict (source, grid_lat, grid_lon) do nothing;
    get diagnostics v_n = row_count;
    v_cells := v_cells + v_n;
  end loop;

  -- Daily rows -----------------------------------------------------------------------
  for v_item, v_i in
    select e.value, e.ordinality - 1
    from jsonb_array_elements(coalesce(nullif(p_payload -> 'daily', 'null'::jsonb), '[]'::jsonb)) with ordinality e
  loop
    v_path := format('daily[%s]', v_i);
    perform private.weather_require(jsonb_typeof(v_item) = 'object', v_path);
    v_row := null;
    v_row.weather_cell_id := private.weather_item_cell(v_item, v_path);
    v_row.day := private.weather_field_day(v_item, 'day', v_path);
    v_row.t_min_c := private.weather_field_num(v_item, 't_min_c', v_path, true);
    v_row.t_max_c := private.weather_field_num(v_item, 't_max_c', v_path, true);
    v_row.t_mean_c := private.weather_field_num(v_item, 't_mean_c', v_path, true);
    perform private.weather_require(v_row.t_min_c between -80 and 70, v_path || '.t_min_c');
    perform private.weather_require(v_row.t_max_c between -80 and 70, v_path || '.t_max_c');
    perform private.weather_require(
      v_row.t_mean_c between v_row.t_min_c and v_row.t_max_c, v_path || '.t_mean_c');
    v_row.precip_mm := private.weather_field_num(v_item, 'precip_mm', v_path, true);
    perform private.weather_require(v_row.precip_mm >= 0, v_path || '.precip_mm');
    v_row.et0_mm := private.weather_field_num(v_item, 'et0_mm', v_path, false);
    perform private.weather_require(coalesce(v_row.et0_mm >= 0, true), v_path || '.et0_mm');
    v_row.rh_mean_pct := private.weather_field_num(v_item, 'rh_mean_pct', v_path, false);
    perform private.weather_require(coalesce(v_row.rh_mean_pct between 0 and 100, true), v_path || '.rh_mean_pct');
    v_row.wind_mean_ms := private.weather_field_num(v_item, 'wind_mean_ms', v_path, false);
    perform private.weather_require(coalesce(v_row.wind_mean_ms >= 0, true), v_path || '.wind_mean_ms');
    v_row.solar_mj_m2 := private.weather_field_num(v_item, 'solar_mj_m2', v_path, false);
    perform private.weather_require(coalesce(v_row.solar_mj_m2 >= 0, true), v_path || '.solar_mj_m2');
    v_num := private.weather_field_num(v_item, 'hours_count', v_path, true);
    perform private.weather_require(v_num = trunc(v_num) and v_num between 1 and 24, v_path || '.hours_count');
    v_row.hours_count := v_num;
    v_row.chill_hours := private.weather_field_num(v_item, 'chill_hours', v_path, false);
    perform private.weather_require(
      coalesce(v_row.chill_hours >= 0 and v_row.chill_hours <= v_row.hours_count, true), v_path || '.chill_hours');
    v_row.chill_portions := private.weather_field_num(v_item, 'chill_portions', v_path, false);
    perform private.weather_require(coalesce(v_row.chill_portions >= 0, true), v_path || '.chill_portions');
    v_row.status := private.weather_field_text(v_item, 'status', v_path);
    perform private.weather_require(v_row.status in ('preliminary', 'final'), v_path || '.status');
    v_row.dataset := private.weather_field_text(v_item, 'dataset', v_path, v_default_dataset);
    v_row.method := private.weather_field_text(v_item, 'method', v_path, v_default_method);
    v_row.method_version := private.weather_field_text(v_item, 'method_version', v_path, v_default_version);
    perform private.weather_require(length(v_row.dataset) <= 80, v_path || '.dataset');
    perform private.weather_require(length(v_row.method) <= 80, v_path || '.method');
    perform private.weather_require(length(v_row.method_version) <= 80, v_path || '.method_version');
    v_row.fetched_at := private.weather_field_time(v_item, 'fetched_at', v_path, v_default_fetched);

    v_cur := null;
    select * into v_cur
    from private.weather_daily_asof(v_row.weather_cell_id, v_row.day, v_row.day, greatest(now(), v_row.fetched_at));
    if v_cur.id is not null and (
         (v_cur.status = 'final' and v_row.status = 'preliminary')
         or (v_cur.status = v_row.status
             and v_cur.t_min_c = v_row.t_min_c and v_cur.t_max_c = v_row.t_max_c
             and v_cur.t_mean_c = v_row.t_mean_c and v_cur.precip_mm = v_row.precip_mm
             and v_cur.et0_mm is not distinct from v_row.et0_mm
             and v_cur.rh_mean_pct is not distinct from v_row.rh_mean_pct
             and v_cur.wind_mean_ms is not distinct from v_row.wind_mean_ms
             and v_cur.solar_mj_m2 is not distinct from v_row.solar_mj_m2
             and v_cur.chill_hours is not distinct from v_row.chill_hours
             and v_cur.chill_portions is not distinct from v_row.chill_portions
             and v_cur.hours_count = v_row.hours_count)) then
      v_daily_skipped := v_daily_skipped + 1;
      continue;
    end if;
    insert into public.weather_daily (
      weather_cell_id, day, t_min_c, t_max_c, t_mean_c, precip_mm, et0_mm, rh_mean_pct, wind_mean_ms,
      solar_mj_m2, chill_hours, chill_portions, hours_count, status, dataset, method, method_version, fetched_at
    ) values (
      v_row.weather_cell_id, v_row.day, v_row.t_min_c, v_row.t_max_c, v_row.t_mean_c, v_row.precip_mm,
      v_row.et0_mm, v_row.rh_mean_pct, v_row.wind_mean_ms, v_row.solar_mj_m2, v_row.chill_hours,
      v_row.chill_portions, v_row.hours_count, v_row.status, v_row.dataset, v_row.method, v_row.method_version,
      v_row.fetched_at
    );
    v_daily := v_daily + 1;
  end loop;

  -- Normals --------------------------------------------------------------------------
  for v_item, v_i in
    select e.value, e.ordinality - 1
    from jsonb_array_elements(coalesce(nullif(p_payload -> 'normals', 'null'::jsonb), '[]'::jsonb)) with ordinality e
  loop
    v_path := format('normals[%s]', v_i);
    perform private.weather_require(jsonb_typeof(v_item) = 'object', v_path);
    v_norm := null;
    v_norm.weather_cell_id := private.weather_item_cell(v_item, v_path);
    v_norm.period := private.weather_field_text(v_item, 'period', v_path);
    perform private.weather_require(
      v_norm.period ~ '^[0-9]{4}-[0-9]{4}$' and left(v_norm.period, 4) < right(v_norm.period, 4),
      v_path || '.period');
    v_norm.month_day := private.weather_field_text(v_item, 'month_day', v_path);
    perform private.weather_require(
      v_norm.month_day ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'
        and v_norm.month_day not in ('02-30', '02-31', '04-31', '06-31', '09-31', '11-31'),
      v_path || '.month_day');
    v_norm.precip_mm := private.weather_field_num(v_item, 'precip_mm', v_path, true);
    perform private.weather_require(v_norm.precip_mm >= 0, v_path || '.precip_mm');
    v_norm.chill_hours := private.weather_field_num(v_item, 'chill_hours', v_path, false);
    perform private.weather_require(
      coalesce(v_norm.chill_hours between 0 and 24, true), v_path || '.chill_hours');
    v_norm.chill_portions := private.weather_field_num(v_item, 'chill_portions', v_path, false);
    perform private.weather_require(coalesce(v_norm.chill_portions >= 0, true), v_path || '.chill_portions');
    v_norm.method_version := private.weather_field_text(v_item, 'method_version', v_path, v_default_version);
    perform private.weather_require(length(v_norm.method_version) <= 80, v_path || '.method_version');
    v_norm.fetched_at := private.weather_field_time(v_item, 'fetched_at', v_path, v_default_fetched);

    v_cur_norm := null;
    select n.* into v_cur_norm
    from private.weather_normal_asof(v_norm.weather_cell_id, v_norm.period, greatest(now(), v_norm.fetched_at)) n
    where n.month_day = v_norm.month_day;
    if v_cur_norm.id is not null
       and v_cur_norm.precip_mm = v_norm.precip_mm
       and v_cur_norm.chill_hours is not distinct from v_norm.chill_hours
       and v_cur_norm.chill_portions is not distinct from v_norm.chill_portions then
      v_normals_skipped := v_normals_skipped + 1;
      continue;
    end if;
    insert into public.weather_normal (
      weather_cell_id, period, month_day, precip_mm, chill_hours, chill_portions, method_version, fetched_at
    ) values (
      v_norm.weather_cell_id, v_norm.period, v_norm.month_day, v_norm.precip_mm, v_norm.chill_hours,
      v_norm.chill_portions, v_norm.method_version, v_norm.fetched_at
    );
    v_normals := v_normals + 1;
  end loop;

  return jsonb_build_object(
    'cells_inserted', v_cells,
    'daily_inserted', v_daily,
    'daily_skipped', v_daily_skipped,
    'normals_inserted', v_normals,
    'normals_skipped', v_normals_skipped
  );
end;
$$;
comment on function private.record_weather(jsonb) is
  'İP19: the only write path for weather data (loader over psql; no API grant). Inserts cells, daily rows and '
  'normals, skips rows equal to the valid ones. Returns inserted and skipped counts.';

-- ---------------------------------------------------------------------------
-- 4. Fetch points and the cell of a parcel
-- ---------------------------------------------------------------------------

-- The point weather is taken for: centroid of the parcel's current (highest
-- version) boundary, else parcel.position; null when it has neither.
create function private.weather_parcel_point(p_parcel_id uuid)
returns extensions.geometry
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select extensions.st_centroid(b.geom) from public.boundary b
     where b.parcel_id = p.id order by b.version desc limit 1),
    p.position)
  from public.parcel p
  where p.id = p_parcel_id;
$$;

-- Points the loader fetches: every parcel that is not passive and not in a
-- demo org (demo parcels carry synthetic data from the demo loader, İP19-D).
create function private.weather_fetch_points()
returns table (parcel_id uuid, lat double precision, lon double precision)
language sql
stable
set search_path = ''
as $$
  select p.id, extensions.st_y(x.pt), extensions.st_x(x.pt)
  from public.parcel p
  cross join lateral (select private.weather_parcel_point(p.id) as pt) x
  where p.status <> 'passive'
    and not private.is_demo_org(p.org_id)
    and x.pt is not null
  order by p.id;
$$;
comment on function private.weather_fetch_points() is
  'İP19: parcel_id, lat, lon of every parcel that is not passive and not in a demo org: boundary centroid, else position.';

-- The cell of p_source serving a parcel: the cell containing its point, else
-- the nearest one within one cell size of it; no row when the parcel has no
-- point or no cell is that close. distance_m: point to cell centre.
-- elevation_diff_m (parcel - cell) stays null: parcels carry no elevation yet
-- (boundary and position are 2D).
create function private.parcel_weather_cell(p_parcel_id uuid, p_source text)
returns table (weather_cell_id uuid, distance_m double precision, elevation_diff_m double precision)
language sql
stable
set search_path = ''
as $$
  select c.id,
         extensions.st_distance(
           x.pt::extensions.geography,
           extensions.st_setsrid(extensions.st_makepoint(c.grid_lon::float8, c.grid_lat::float8), 4326)::extensions.geography),
         null::double precision
  from (select private.weather_parcel_point(p_parcel_id) as pt) x
  join public.weather_cell c
    on c.source = p_source
   and extensions.st_dwithin(c.geom, x.pt, c.resolution_deg)
  where x.pt is not null
  order by c.geom operator(extensions.<->) x.pt,
           extensions.st_distance(
             x.pt, extensions.st_setsrid(extensions.st_makepoint(c.grid_lon::float8, c.grid_lat::float8), 4326)),
           c.id
  limit 1;
$$;
comment on function private.parcel_weather_cell(uuid, text) is
  'İP19: the cell of a source for a parcel (containing or nearest within one cell size), distance to its centre, '
  'elevation difference (null: no parcel elevation).';

-- The source a parcel's readers see at p_as_of: era5_land, else synthetic;
-- a source counts when the parcel has a cell of it with a row fetched by then.
create function private.weather_parcel_source(p_parcel_id uuid, p_as_of timestamptz)
returns table (source text, weather_cell_id uuid, distance_m double precision, elevation_diff_m double precision)
language sql
stable
set search_path = ''
as $$
  select s.source, c.weather_cell_id, c.distance_m, c.elevation_diff_m
  from unnest(array['era5_land', 'synthetic']) with ordinality s (source, priority)
  cross join lateral private.parcel_weather_cell(p_parcel_id, s.source) c
  where exists (
    select 1 from public.weather_daily d
    where d.weather_cell_id = c.weather_cell_id and d.fetched_at <= coalesce(p_as_of, now()))
  order by s.priority
  limit 1;
$$;

-- ---------------------------------------------------------------------------
-- 5. Readers
-- ---------------------------------------------------------------------------

-- Arguments of the readers; forbidden unless the caller reads the parcel
-- (org member, or owner / viewer / demo visitor through parcel_access).
create function private.weather_check_request(p_parcel_id uuid, p_from date, p_to date, p_max_days integer)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_parcel_id is null or p_from is null or p_to is null or p_from > p_to then
    raise exception 'invalid_input' using errcode = '22023', detail = 'period';
  end if;
  if p_max_days is not null and p_to - p_from + 1 > p_max_days then
    raise exception 'invalid_input' using errcode = '22023', detail = 'period';
  end if;
  if not exists (
    select 1 from public.parcel p
    where p.id = p_parcel_id
      and (p.org_id in (select authz.user_org_ids()) or p.id in (select authz.user_parcel_ids()))
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end;
$$;

-- Sums of the newest normals over the calendar days of [p_from, p_to] (02-29
-- only in leap years); each sum is null unless every day has a value.
create function private.weather_normal_sum(p_cell uuid, p_period text, p_from date, p_to date, p_as_of timestamptz)
returns table (precip_mm double precision, chill_hours double precision, chill_portions double precision)
language sql
stable
set search_path = ''
as $$
  select case when count(*) > 0 and count(n.precip_mm) = count(*) then sum(n.precip_mm) end,
         case when count(*) > 0 and count(n.chill_hours) = count(*) then sum(n.chill_hours) end,
         case when count(*) > 0 and count(n.chill_portions) = count(*) then sum(n.chill_portions) end
  from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') g
  left join private.weather_normal_asof(p_cell, p_period, p_as_of) n on n.month_day = to_char(g, 'MM-DD');
$$;

-- Does [p_from, p_to] meet the yearly window {"from": "MM-DD", "to": "MM-DD"} in any year?
create function private.weather_period_overlaps(p_from date, p_to date, p_window jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select exists (
    select 1
    from generate_series(p_from::timestamp, least(p_to, p_from + 366)::timestamp, interval '1 day') g
    where to_char(g, 'MM-DD') between p_window ->> 'from' and p_window ->> 'to'
  );
$$;

-- The latest date with month-day p_md (MM-DD) on or before p_day.
create function private.weather_md_on_or_before(p_day date, p_md text)
returns date
language sql
immutable
set search_path = ''
as $$
  select case when d <= p_day then d else (d - interval '1 year')::date end
  from (select make_date(extract(year from p_day)::int, left(p_md, 2)::int, right(p_md, 2)::int) as d) x;
$$;

-- Period summary for the parcel report and the expert panel (weather-v1).
-- Keys: docs/veri-modeli.md "Hava verisi (İP19)". p_as_of: rows fetched by
-- then (the report of a published visit passes session.published_at), null:
-- now. Without data the summary still returns (source null, coverage 0).
-- Errors: invalid_input (p_from > p_to, nulls), forbidden.
create function public.parcel_weather_summary(
  p_parcel_id uuid,
  p_from date,
  p_to date,
  p_as_of timestamptz default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_params jsonb := private.weather_params('weather-v1');
  v_period text := v_params ->> 'normal_period';
  v_frost float8 := (v_params ->> 'frost_day_tmin_c')::float8;
  v_alert float8 := (v_params ->> 'late_frost_alert_tmin_c')::float8;
  v_severe float8 := (v_params ->> 'severe_cold_tmin_c')::float8;
  v_hot float8 := (v_params ->> 'hot_day_tmax_c')::float8;
  v_gdd_base float8 := (v_params ->> 'gdd_base_c')::float8;
  v_rainy float8 := (v_params ->> 'bloom_rainy_day_mm')::float8;
  v_late_from text := v_params #>> '{late_frost_window,from}';
  v_late_to text := v_params #>> '{late_frost_window,to}';
  v_kf_from text := v_params #>> '{kernel_fill_window,from}';
  v_kf_to text := v_params #>> '{kernel_fill_window,to}';
  v_bloom_from text := v_params #>> '{bloom_window,from}';
  v_bloom_to text := v_params #>> '{bloom_window,to}';
  v_source text;
  v_cell uuid;
  v_distance float8;
  v_elev_diff float8;
  v_days integer;
  v_wy_from date;
  v_season_from date;
  v_season_end date;
  v_through date;
  v_gdd_from date;
  v_min_day date;
  v_max_day date;
  p record;
  wy record;
  wyn record;
  ch record;
  chn record;
  v_gdd float8;
begin
  perform private.weather_check_request(p_parcel_id, p_from, p_to, null);

  select s.source, s.weather_cell_id, s.distance_m, s.elevation_diff_m
  into v_source, v_cell, v_distance, v_elev_diff
  from private.weather_parcel_source(p_parcel_id, p_as_of) s;

  v_days := p_to - p_from + 1;
  v_wy_from := private.weather_md_on_or_before(p_to, v_params ->> 'water_year_start');
  v_season_from := private.weather_md_on_or_before(p_to, v_params ->> 'chill_start');
  v_season_end := make_date(extract(year from v_season_from)::int + 1,
                            left(v_params ->> 'chill_end_before', 2)::int,
                            right(v_params ->> 'chill_end_before', 2)::int) - 1;
  v_through := least(p_to, v_season_end);
  v_gdd_from := make_date(extract(year from p_to)::int,
                          left(v_params ->> 'gdd_start', 2)::int, right(v_params ->> 'gdd_start', 2)::int);
  if v_gdd_from > p_to then
    v_gdd_from := null;
  end if;

  -- The period.
  select count(*) as n,
         count(*) filter (where d.status = 'preliminary') as preliminary,
         sum(d.precip_mm) as precip,
         min(d.t_min_c) as t_min,
         max(d.t_max_c) as t_max,
         count(*) filter (where d.t_min_c < v_frost) as frost_nights,
         count(*) filter (where d.t_min_c < v_frost and not (m.md between v_late_from and v_late_to)) as winter_nights,
         coalesce(jsonb_agg(jsonb_build_object('day', d.day, 't_min_c', d.t_min_c) order by d.day)
                  filter (where d.t_min_c < v_frost and m.md between v_late_from and v_late_to), '[]') as late_nights,
         coalesce(jsonb_agg(jsonb_build_object('day', d.day, 't_min_c', d.t_min_c) order by d.day)
                  filter (where d.t_min_c <= v_alert and m.md between v_late_from and v_late_to), '[]') as late_alert,
         coalesce(jsonb_agg(jsonb_build_object('day', d.day, 't_min_c', d.t_min_c) order by d.day)
                  filter (where d.t_min_c <= v_severe), '[]') as severe,
         count(*) filter (where d.t_max_c >= v_hot) as hot_days,
         count(*) filter (where d.t_max_c >= v_hot and m.md between v_kf_from and v_kf_to) as kernel_hot,
         sum(d.et0_mm) as et0,
         sum(d.et0_mm - d.precip_mm) as deficit,
         count(*) filter (where d.precip_mm >= v_rainy and m.md between v_bloom_from and v_bloom_to) as bloom_rainy
  into p
  from private.weather_daily_asof(v_cell, p_from, p_to, p_as_of) d
  cross join lateral (select to_char(d.day, 'MM-DD') as md) m;

  select d.day into v_min_day from private.weather_daily_asof(v_cell, p_from, p_to, p_as_of) d
  order by d.t_min_c, d.day limit 1;
  select d.day into v_max_day from private.weather_daily_asof(v_cell, p_from, p_to, p_as_of) d
  order by d.t_max_c desc, d.day limit 1;

  -- Water year (1 October up to p_to).
  select count(*) as n, sum(d.precip_mm) as precip into wy
  from private.weather_daily_asof(v_cell, v_wy_from, p_to, p_as_of) d;
  select * into wyn from private.weather_normal_sum(v_cell, v_period, v_wy_from, p_to, p_as_of);

  -- Chill season (1 November up to p_to, at most to the end of February).
  select count(*) as n, sum(d.chill_hours) as hours, sum(d.chill_portions) as portions into ch
  from private.weather_daily_asof(v_cell, v_season_from, v_through, p_as_of) d;
  select * into chn from private.weather_normal_sum(v_cell, v_period, v_season_from, v_through, p_as_of);

  -- Growing degree days from 15 April.
  if v_gdd_from is not null then
    select sum(greatest(0, d.t_mean_c - v_gdd_base)) into v_gdd
    from private.weather_daily_asof(v_cell, v_gdd_from, p_to, p_as_of) d;
  end if;

  return jsonb_build_object(
    'version', v_params ->> 'version',
    'params', v_params,
    'source', v_source,
    'cell', case when v_cell is null then null else jsonb_build_object(
      'id', v_cell, 'distance_m', v_distance, 'elevation_diff_m', v_elev_diff) end,
    'period', jsonb_build_object('from', p_from, 'to', p_to, 'days', v_days),
    'coverage', jsonb_build_object(
      'days_with_data', p.n,
      'ratio', p.n::float8 / v_days,
      'preliminary_days', p.preliminary),
    'precip', jsonb_build_object(
      'total_mm', p.precip,
      'water_year_from', v_wy_from,
      'water_year_mm', wy.precip,
      'water_year_normal_mm', wyn.precip_mm,
      'water_year_ratio_pct', case when wyn.precip_mm > 0 then 100 * wy.precip / wyn.precip_mm end,
      'water_year_coverage', wy.n::float8 / (p_to - v_wy_from + 1)),
    'temp', jsonb_build_object(
      'min_c', p.t_min, 'min_day', v_min_day, 'max_c', p.t_max, 'max_day', v_max_day),
    'frost', jsonb_build_object(
      'nights', p.frost_nights,
      'winter_nights', p.winter_nights,
      'late_nights', p.late_nights,
      'late_alert_nights', p.late_alert,
      'severe_cold_nights', p.severe,
      'period_overlaps_late_window', private.weather_period_overlaps(p_from, p_to, v_params -> 'late_frost_window')),
    'heat', jsonb_build_object(
      'hot_days', p.hot_days,
      'kernel_fill_hot_days', p.kernel_hot,
      'period_overlaps_summer', private.weather_period_overlaps(p_from, p_to, v_params -> 'summer_window')),
    'chill', jsonb_build_object(
      'season_from', v_season_from,
      'through', v_through,
      'hours', ch.hours,
      'portions', ch.portions,
      'hours_normal', chn.chill_hours,
      'portions_normal', chn.chill_portions,
      'hours_ratio_pct', case when chn.chill_hours > 0 then 100 * ch.hours / chn.chill_hours end,
      'portions_ratio_pct', case when chn.chill_portions > 0 then 100 * ch.portions / chn.chill_portions end,
      'season_complete', p_to > v_season_end,
      'coverage', ch.n::float8 / (v_through - v_season_from + 1)),
    'gdd', jsonb_build_object('from', v_gdd_from, 'value', v_gdd),
    'water', jsonb_build_object('et0_mm', p.et0, 'deficit_mm', p.deficit),
    'bloom', jsonb_build_object('rainy_days', p.bloom_rainy)
  );
end;
$$;
comment on function public.parcel_weather_summary(uuid, date, date, timestamptz) is
  'İP19: weather summary of a parcel for [p_from, p_to] as of p_as_of (weather-v1; keys in docs/veri-modeli.md).';

-- Daily rows of the expert chart, at most max_daily_days (400) days.
create function public.parcel_weather_daily(
  p_parcel_id uuid,
  p_from date,
  p_to date,
  p_as_of timestamptz default null
)
returns table (
  day date,
  t_min_c double precision,
  t_max_c double precision,
  t_mean_c double precision,
  precip_mm double precision,
  et0_mm double precision,
  chill_hours double precision,
  chill_portions double precision,
  status text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cell uuid;
begin
  perform private.weather_check_request(
    p_parcel_id, p_from, p_to, (private.weather_params('weather-v1') ->> 'max_daily_days')::int);
  select s.weather_cell_id into v_cell from private.weather_parcel_source(p_parcel_id, p_as_of) s;
  return query
    select d.day, d.t_min_c, d.t_max_c, d.t_mean_c, d.precip_mm, d.et0_mm, d.chill_hours, d.chill_portions, d.status
    from private.weather_daily_asof(v_cell, p_from, p_to, p_as_of) d
    order by d.day;
end;
$$;
comment on function public.parcel_weather_daily(uuid, date, date, timestamptz) is
  'İP19: valid daily weather rows of a parcel''s cell for the expert chart (at most 400 days), as of p_as_of.';

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on function private.weather_params(text) from public, anon, authenticated, service_role;
revoke all on function private.weather_field_num(jsonb, text, text, boolean) from public, anon, authenticated, service_role;
revoke all on function private.weather_field_text(jsonb, text, text, text) from public, anon, authenticated, service_role;
revoke all on function private.weather_field_day(jsonb, text, text) from public, anon, authenticated, service_role;
revoke all on function private.weather_field_time(jsonb, text, text, timestamptz) from public, anon, authenticated, service_role;
revoke all on function private.weather_require(boolean, text) from public, anon, authenticated, service_role;
revoke all on function private.weather_item_cell(jsonb, text) from public, anon, authenticated, service_role;
revoke all on function private.weather_daily_asof(uuid, date, date, timestamptz) from public, anon, authenticated, service_role;
revoke all on function private.weather_normal_asof(uuid, text, timestamptz) from public, anon, authenticated, service_role;
revoke all on function private.record_weather(jsonb) from public, anon, authenticated, service_role;
revoke all on function private.weather_parcel_point(uuid) from public, anon, authenticated, service_role;
revoke all on function private.weather_fetch_points() from public, anon, authenticated, service_role;
revoke all on function private.parcel_weather_cell(uuid, text) from public, anon, authenticated, service_role;
revoke all on function private.weather_parcel_source(uuid, timestamptz) from public, anon, authenticated, service_role;
revoke all on function private.weather_check_request(uuid, date, date, integer) from public, anon, authenticated, service_role;
revoke all on function private.weather_normal_sum(uuid, text, date, date, timestamptz) from public, anon, authenticated, service_role;
revoke all on function private.weather_period_overlaps(date, date, jsonb) from public, anon, authenticated, service_role;
revoke all on function private.weather_md_on_or_before(date, text) from public, anon, authenticated, service_role;

revoke all on function public.parcel_weather_summary(uuid, date, date, timestamptz) from public, anon;
revoke all on function public.parcel_weather_daily(uuid, date, date, timestamptz) from public, anon;
grant execute on function public.parcel_weather_summary(uuid, date, date, timestamptz) to authenticated;
grant execute on function public.parcel_weather_daily(uuid, date, date, timestamptz) to authenticated;
