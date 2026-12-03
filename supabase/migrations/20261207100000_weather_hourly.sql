-- İP24 replaying past weather (docs/gecmisi-canlandirma.md; docs/veri-modeli.md
-- "Hava verisi (İP19)", "Saatlik hava (İP24)").
--
-- Hourly weather of a grid cell for the replay on the parcel maps: owners,
-- viewers, demo visitors and staff pick up to 7 days and watch the hours pass
-- over the terrain. The values belong to a reanalysis cell (ERA5-Land, about
-- 9 km) or the synthetic source, never to the orchard; they are not
-- measurements and are not written to public.measurement.
--
-- 1. public.weather_hourly: insert-only, demo guarded, read by every
--    authenticated user like weather_daily. A row's hour_utc is an instant:
--    t_c, dewpoint_c and the wind at that instant; precip_mm is the amount of
--    the hour ENDING at hour_utc (the ERA5-Land stamp). Several rows per
--    (cell, hour) are kept: the final value arrives as a new row next to the
--    preliminary one; the valid row is final first, then newest fetched_at.
-- 2. private.record_weather_hourly(payload): the write path (loader over psql),
--    columnar blocks in hourly[], cells[] through private.record_weather.
-- 3. private.replay_params(): thresholds of the events (replay-v1).
-- 4. public.parcel_weather_hourly(parcel, from, to): the valid rows of at most
--    7 days; public.parcel_weather_events(parcel): late frosts, downpours and
--    hot days of the last two years, for the replay's suggestions. Both with
--    parcel_weather_summary's access rule (whoever reads the parcel).

-- ---------------------------------------------------------------------------
-- 1. Table
-- ---------------------------------------------------------------------------

create table public.weather_hourly (
  id uuid primary key default gen_random_uuid(),
  weather_cell_id uuid not null references public.weather_cell (id),
  hour_utc timestamptz not null check (date_trunc('hour', hour_utc) = hour_utc),
  t_c double precision not null check (t_c between -80 and 70),
  dewpoint_c double precision check (dewpoint_c between -90 and 70),
  -- Amount of the hour ending at hour_utc.
  precip_mm double precision check (precip_mm between 0 and 500),
  -- 10 m wind components: u towards east, v towards north.
  wind_u_ms double precision check (wind_u_ms between -150 and 150),
  wind_v_ms double precision check (wind_v_ms between -150 and 150),
  status text not null check (status in ('preliminary', 'final')),
  dataset text not null check (length(btrim(dataset)) between 1 and 80),
  method text not null default 'weather_hourly' check (length(btrim(method)) between 1 and 80),
  method_version text not null check (length(btrim(method_version)) between 1 and 80),
  fetched_at timestamptz not null,
  created_at timestamptz not null default now(),
  -- fetched_at is part of the key: a final row may follow the preliminary one.
  unique (weather_cell_id, hour_utc, method_version, fetched_at)
);
comment on table public.weather_hourly is
  'İP24: hourly weather of a cell (instant values at hour_utc; precip_mm of the hour ending then). '
  'Several rows per (cell, hour); the valid one is final first, then newest fetched_at. Insert-only.';
create index weather_hourly_cell_hour_idx on public.weather_hourly (weather_cell_id, hour_utc);

create trigger weather_hourly_insert_only before update or delete on public.weather_hourly
for each row execute function private.forbid_mutation();
create trigger weather_hourly_no_truncate before truncate on public.weather_hourly
for each statement execute function private.forbid_mutation();

select private.attach_demo_guard('public.weather_hourly');

alter table public.weather_hourly enable row level security;
revoke all on public.weather_hourly from anon, authenticated, service_role;
-- No direct read for signed-in users: the app reads through parcel_weather_hourly
-- and parcel_weather_events (security definer, parcel access checked there).
grant select on public.weather_hourly to service_role;

-- ---------------------------------------------------------------------------
-- 2. record_weather_hourly
-- ---------------------------------------------------------------------------

-- One value array of a block: absent (when not required) or an array of
-- p_len numbers or nulls within [p_lo, p_hi]; invalid_input with the path.
create function private.weather_hourly_check_array(
  p_item jsonb, p_key text, p_path text, p_len integer, p_lo double precision, p_hi double precision,
  p_required boolean
)
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  v jsonb := p_item -> p_key;
begin
  if v is null or jsonb_typeof(v) = 'null' then
    perform private.weather_require(not p_required, p_path || '.' || p_key);
    return;
  end if;
  perform private.weather_require(
    jsonb_typeof(v) = 'array' and (p_len is null or jsonb_array_length(v) = p_len), p_path || '.' || p_key);
  perform private.weather_require(
    not exists (
      select 1 from jsonb_array_elements(v) e
      where jsonb_typeof(e) not in ('number', 'null')
         or (jsonb_typeof(e) = 'number' and not ((e #>> '{}')::double precision between p_lo and p_hi))),
    p_path || '.' || p_key);
end;
$$;

-- The valid row per hour of a cell in [p_from, p_to]: final before
-- preliminary, then the newest fetched_at.
create function private.weather_hourly_valid(p_cell uuid, p_from timestamptz, p_to timestamptz)
returns setof public.weather_hourly
language sql
stable
set search_path = ''
as $$
  select distinct on (h.hour_utc) h.*
  from public.weather_hourly h
  where h.weather_cell_id = p_cell
    and h.hour_utc between p_from and p_to
  order by h.hour_utc, (h.status = 'final') desc, h.fetched_at desc, h.created_at desc, h.id desc;
$$;
comment on function private.weather_hourly_valid(uuid, timestamptz, timestamptz) is
  'İP24: the valid weather_hourly row per hour (final first, then newest fetched_at).';

-- Payload (docs/veri-modeli.md "Saatlik hava (İP24)"):
--   {"cells": [...as record_weather...], "fetched_at", "dataset", "method_version",
--    "hourly": [{"source", "grid_lat", "grid_lon" | "weather_cell_id",
--                "start_utc": "2025-01-01T00:00:00Z", "status": "final",
--                "t_c": [...], "dewpoint_c": [...], "precip_mm": [...],
--                "wind_u_ms": [...], "wind_v_ms": [...],
--                "dataset", "method", "method_version", "fetched_at"}]}
-- Value k of a block belongs to start_utc + k hours; an hour whose t_c is null
-- is left out. A block's method defaults to 'weather_hourly' (the payload's
-- top-level method belongs to the daily rows). Keys other than cells and hourly are ignored, so the payload of
-- record_weather (daily[], normals[]) can be passed as it is. A row equal to
-- the valid one (same status and values), and a preliminary row where a final
-- one exists, are skipped. Returns inserted and skipped counts.
create function private.record_weather_hourly(p_payload jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_item jsonb;
  v_i bigint;
  v_path text;
  v_cells integer := 0;
  v_rows integer := 0;
  v_inserted integer := 0;
  v_n integer;
  v_len integer;
  v_cell uuid;
  v_start timestamptz;
  v_status text;
  v_dataset text;
  v_method text;
  v_version text;
  v_fetched timestamptz;
  v_default_fetched timestamptz;
  v_default_dataset text;
  v_default_version text;
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'invalid_input' using errcode = '22023', detail = 'payload';
  end if;
  perform private.weather_require(
    p_payload -> 'hourly' is null or jsonb_typeof(p_payload -> 'hourly') in ('array', 'null'), 'hourly');
  v_default_fetched := private.weather_field_time(p_payload, 'fetched_at', 'payload', now());
  v_default_dataset := nullif(btrim(coalesce(p_payload ->> 'dataset', '')), '');
  v_default_version := nullif(btrim(coalesce(p_payload ->> 'method_version', '')), '');

  -- Cells through the daily path (same rules); it takes the same lock.
  if jsonb_typeof(p_payload -> 'cells') = 'array' and jsonb_array_length(p_payload -> 'cells') > 0 then
    v_cells := (private.record_weather(jsonb_build_object('cells', p_payload -> 'cells')) ->> 'cells_inserted')::int;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('private.record_weather_hourly', 0));

  for v_item, v_i in
    select e.value, e.ordinality - 1
    from jsonb_array_elements(coalesce(nullif(p_payload -> 'hourly', 'null'::jsonb), '[]'::jsonb)) with ordinality e
  loop
    v_path := format('hourly[%s]', v_i);
    perform private.weather_require(jsonb_typeof(v_item) = 'object', v_path);
    v_cell := private.weather_item_cell(v_item, v_path);
    v_start := private.weather_field_time(v_item, 'start_utc', v_path, null);
    perform private.weather_require(v_start is not null and date_trunc('hour', v_start) = v_start, v_path || '.start_utc');
    v_status := private.weather_field_text(v_item, 'status', v_path);
    perform private.weather_require(v_status in ('preliminary', 'final'), v_path || '.status');
    v_dataset := private.weather_field_text(v_item, 'dataset', v_path, v_default_dataset);
    v_method := private.weather_field_text(v_item, 'method', v_path, 'weather_hourly');
    v_version := private.weather_field_text(v_item, 'method_version', v_path, v_default_version);
    perform private.weather_require(length(v_dataset) <= 80, v_path || '.dataset');
    perform private.weather_require(length(v_method) <= 80, v_path || '.method');
    perform private.weather_require(length(v_version) <= 80, v_path || '.method_version');
    v_fetched := private.weather_field_time(v_item, 'fetched_at', v_path, v_default_fetched);

    perform private.weather_hourly_check_array(v_item, 't_c', v_path, null, -80, 70, true);
    v_len := jsonb_array_length(v_item -> 't_c');
    -- About two years and a half: one block is one cell's contiguous span.
    perform private.weather_require(v_len between 1 and 24000, v_path || '.t_c');
    perform private.weather_hourly_check_array(v_item, 'dewpoint_c', v_path, v_len, -90, 70, false);
    perform private.weather_hourly_check_array(v_item, 'precip_mm', v_path, v_len, 0, 500, false);
    perform private.weather_hourly_check_array(v_item, 'wind_u_ms', v_path, v_len, -150, 150, false);
    perform private.weather_hourly_check_array(v_item, 'wind_v_ms', v_path, v_len, -150, 150, false);

    select count(*) into v_n
    from jsonb_array_elements(v_item -> 't_c') e
    where jsonb_typeof(e) = 'number';
    v_rows := v_rows + v_n;

    insert into public.weather_hourly (
      weather_cell_id, hour_utc, t_c, dewpoint_c, precip_mm, wind_u_ms, wind_v_ms,
      status, dataset, method, method_version, fetched_at
    )
    select v_cell, x.hour_utc, x.t_c, x.dewpoint_c, x.precip_mm, x.wind_u_ms, x.wind_v_ms,
           v_status, v_dataset, v_method, v_version, v_fetched
    from (
      select v_start + make_interval(hours => k) as hour_utc,
             (v_item -> 't_c' ->> k)::double precision as t_c,
             (v_item -> 'dewpoint_c' ->> k)::double precision as dewpoint_c,
             (v_item -> 'precip_mm' ->> k)::double precision as precip_mm,
             (v_item -> 'wind_u_ms' ->> k)::double precision as wind_u_ms,
             (v_item -> 'wind_v_ms' ->> k)::double precision as wind_v_ms
      from generate_series(0, v_len - 1) k
    ) x
    left join lateral (
      select h.status, h.t_c, h.dewpoint_c, h.precip_mm, h.wind_u_ms, h.wind_v_ms
      from public.weather_hourly h
      where h.weather_cell_id = v_cell and h.hour_utc = x.hour_utc
      order by (h.status = 'final') desc, h.fetched_at desc, h.created_at desc, h.id desc
      limit 1
    ) cur on true
    where x.t_c is not null
      and not coalesce(
        (cur.status = 'final' and v_status = 'preliminary')
        or (cur.status = v_status
            and cur.t_c = x.t_c
            and cur.dewpoint_c is not distinct from x.dewpoint_c
            and cur.precip_mm is not distinct from x.precip_mm
            and cur.wind_u_ms is not distinct from x.wind_u_ms
            and cur.wind_v_ms is not distinct from x.wind_v_ms),
        false)
    on conflict (weather_cell_id, hour_utc, method_version, fetched_at) do nothing;
    get diagnostics v_n = row_count;
    v_inserted := v_inserted + v_n;
  end loop;

  return jsonb_build_object(
    'cells_inserted', coalesce(v_cells, 0),
    'hourly_inserted', v_inserted,
    'hourly_skipped', v_rows - v_inserted
  );
end;
$$;
comment on function private.record_weather_hourly(jsonb) is
  'İP24: the write path for hourly weather (loader over psql; no API grant). Columnar blocks in hourly[], '
  'cells[] through record_weather; skips rows equal to the valid ones. Returns inserted and skipped counts.';

-- ---------------------------------------------------------------------------
-- 3. Parameters of the replay (docs/gecmisi-canlandirma.md)
-- ---------------------------------------------------------------------------

create function private.replay_params()
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'version', 'replay-v1',
    -- The longest replay: p_to - p_from.
    'max_range_hours', 168,
    -- Late frost: an hour at or below frost_day_tmin_c (weather-v1, 0 °C) in
    -- late_frost_window (weather-v1, 03-15..05-15). Hot day: an hour at or above
    -- hot_day_tmax_c (weather-v1, 38 °C). Downpour: a local day with at least
    -- this much rain.
    'downpour_day_mm', 20,
    'events_years', 2,
    'max_events', 12
  );
$$;

-- ---------------------------------------------------------------------------
-- 4. Readers
-- ---------------------------------------------------------------------------

-- The source of a parcel's hourly rows: era5_land, else synthetic; a source
-- counts when the parcel's cell of it has hourly rows.
create function private.weather_hourly_source(p_parcel_id uuid)
returns table (source text, weather_cell_id uuid, distance_m double precision)
language sql
stable
set search_path = ''
as $$
  select s.source, c.weather_cell_id, c.distance_m
  from unnest(array['era5_land', 'synthetic']) with ordinality s (source, priority)
  cross join lateral private.parcel_weather_cell(p_parcel_id, s.source) c
  where exists (select 1 from public.weather_hourly h where h.weather_cell_id = c.weather_cell_id)
  order by s.priority
  limit 1;
$$;

-- Forbidden unless the caller reads the parcel (parcel_weather_summary's rule).
create function private.weather_hourly_check_access(p_parcel_id uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_parcel_id is null then
    raise exception 'invalid_input' using errcode = '22023', detail = 'parcel';
  end if;
  perform private.weather_check_request(p_parcel_id, current_date, current_date, null);
end;
$$;

-- The valid hourly rows of the parcel's cell from p_from to p_to (inclusive,
-- at most replay_params.max_range_hours apart). No rows: no data for the range
-- (the replay says so). source and dataset repeat on every row.
-- Errors: invalid_input / period, forbidden.
create function public.parcel_weather_hourly(p_parcel_id uuid, p_from timestamptz, p_to timestamptz)
returns table (
  hour_utc timestamptz,
  t_c double precision,
  dewpoint_c double precision,
  precip_mm double precision,
  wind_u_ms double precision,
  wind_v_ms double precision,
  status text,
  source text,
  dataset text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_source text;
  v_cell uuid;
begin
  if p_from is null or p_to is null or p_from > p_to
     or p_to - p_from > make_interval(hours => (private.replay_params() ->> 'max_range_hours')::int) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'period';
  end if;
  perform private.weather_hourly_check_access(p_parcel_id);
  select s.source, s.weather_cell_id into v_source, v_cell from private.weather_hourly_source(p_parcel_id) s;
  if v_cell is null then
    return;
  end if;
  return query
    select h.hour_utc, h.t_c, h.dewpoint_c, h.precip_mm, h.wind_u_ms, h.wind_v_ms, h.status, v_source, h.dataset
    from private.weather_hourly_valid(v_cell, p_from, p_to) h
    order by h.hour_utc;
end;
$$;
comment on function public.parcel_weather_hourly(uuid, timestamptz, timestamptz) is
  'İP24: valid hourly weather of a parcel''s cell (era5_land, else synthetic) for at most 7 days; parcel readers.';

-- Suggestions of the replay: runs of consecutive local days (Europe/Istanbul)
-- of one kind in the last events_years years, newest first, at most
-- max_events. kind: late_frost (peak = lowest °C), downpour (peak = the day's
-- mm), hot (peak = highest °C); peak_hour_utc is the coldest, rainiest or
-- hottest hour of the run. Days come from the valid hourly rows (what the
-- replay can show); the rain of a local day is that of the hours ending in it.
create function public.parcel_weather_events(p_parcel_id uuid)
returns table (
  kind text,
  first_day date,
  last_day date,
  peak_value double precision,
  peak_hour_utc timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_weather jsonb := private.weather_params('weather-v1');
  v_params jsonb := private.replay_params();
  v_cell uuid;
  v_today date := (now() at time zone 'Europe/Istanbul')::date;
  v_from date;
begin
  perform private.weather_hourly_check_access(p_parcel_id);
  select s.weather_cell_id into v_cell from private.weather_hourly_source(p_parcel_id) s;
  if v_cell is null then
    return;
  end if;
  v_from := (v_today - make_interval(years => (v_params ->> 'events_years')::int))::date;
  return query
  with h as (
    select v.hour_utc, v.t_c, v.precip_mm,
           (v.hour_utc at time zone 'Europe/Istanbul')::date as day,
           ((v.hour_utc - interval '1 hour') at time zone 'Europe/Istanbul')::date as precip_day
    from private.weather_hourly_valid(
      v_cell, v_from::timestamp at time zone 'Europe/Istanbul', now()) v
  ),
  t_days as (
    select h.day,
           min(h.t_c) as t_min,
           max(h.t_c) as t_max,
           (array_agg(h.hour_utc order by h.t_c, h.hour_utc))[1] as cold_hour,
           (array_agg(h.hour_utc order by h.t_c desc, h.hour_utc))[1] as hot_hour
    from h
    group by h.day
  ),
  p_days as (
    select h.precip_day as day,
           sum(h.precip_mm) as mm,
           (array_agg(h.hour_utc order by h.precip_mm desc nulls last, h.hour_utc))[1] as wet_hour
    from h
    where h.precip_mm is not null
    group by h.precip_day
  ),
  days as (
    select 'late_frost'::text as kind, d.day, d.t_min as value, d.cold_hour as hour, d.t_min as rank_value
    from t_days d
    where d.t_min <= (v_weather ->> 'frost_day_tmin_c')::float8
      and to_char(d.day, 'MM-DD') between v_weather #>> '{late_frost_window,from}'
                                      and v_weather #>> '{late_frost_window,to}'
    union all
    select 'hot', d.day, d.t_max, d.hot_hour, -d.t_max
    from t_days d
    where d.t_max >= (v_weather ->> 'hot_day_tmax_c')::float8
    union all
    select 'downpour', p.day, p.mm, p.wet_hour, -p.mm
    from p_days p
    where p.mm >= (v_params ->> 'downpour_day_mm')::float8
  ),
  runs as (
    select d.*, d.day - (row_number() over (partition by d.kind order by d.day))::int as grp
    from days d
    where d.day >= v_from
  ),
  events as (
    select r.kind,
           min(r.day) as first_day,
           max(r.day) as last_day,
           (array_agg(r.value order by r.rank_value, r.day))[1] as peak_value,
           (array_agg(r.hour order by r.rank_value, r.day))[1] as peak_hour_utc
    from runs r
    group by r.kind, r.grp
  )
  select e.kind, e.first_day, e.last_day, e.peak_value, e.peak_hour_utc
  from events e
  order by e.last_day desc, e.kind
  limit (v_params ->> 'max_events')::int;
end;
$$;
comment on function public.parcel_weather_events(uuid) is
  'İP24: late frosts, downpours and hot days (runs of local days) of a parcel''s hourly weather in the last two '
  'years, newest first, at most 12; parcel readers.';

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on function private.weather_hourly_check_array(jsonb, text, text, integer, double precision, double precision, boolean)
  from public, anon, authenticated, service_role;
revoke all on function private.weather_hourly_valid(uuid, timestamptz, timestamptz) from public, anon, authenticated, service_role;
revoke all on function private.record_weather_hourly(jsonb) from public, anon, authenticated, service_role;
revoke all on function private.replay_params() from public, anon, authenticated, service_role;
revoke all on function private.weather_hourly_source(uuid) from public, anon, authenticated, service_role;
revoke all on function private.weather_hourly_check_access(uuid) from public, anon, authenticated, service_role;

revoke all on function public.parcel_weather_hourly(uuid, timestamptz, timestamptz) from public, anon;
revoke all on function public.parcel_weather_events(uuid) from public, anon;
grant execute on function public.parcel_weather_hourly(uuid, timestamptz, timestamptz) to authenticated;
grant execute on function public.parcel_weather_events(uuid) to authenticated;
