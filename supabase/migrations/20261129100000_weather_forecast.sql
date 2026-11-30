-- İP20-A weather forecast for the work calendar (docs/calisma-takvimi.md §1-4).
--
-- Forecast runs per 0.1° grid cell, fetched from MET Norway Locationforecast
-- by the Edge Function weather-forecast, kept for the staff's work calendar
-- (workability-v1). A forecast is not a measurement: nothing here is written to
-- public.measurement or public.weather_daily, and no report reads it.
--
-- 1. Tables private.weather_forecast (runs, insert-only) and
--    private.weather_forecast_fetch (fetch state per cell). No API role reads
--    or writes them; both carry the demo write guard.
-- 2. Helpers: grid snapping, cell key, UTC text.
-- 3. public.forecast_claim_targets(), public.record_weather_forecast(): the
--    Edge Function's calls (service role only).
-- 4. public.work_forecast(): the staff's read, as of any moment.
-- 5. private.dispatch_weather_forecast() and its pg_cron job.

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

create table private.weather_forecast (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('met_norway', 'synthetic')),
  -- Centre of the 0.1° cell, as in public.weather_cell.
  grid_lat numeric(9, 6) not null check (grid_lat between -90 and 90),
  grid_lon numeric(9, 6) not null check (grid_lon between -180 and 180),
  -- The forecast's own update time (properties.meta.updated_at).
  issued_at timestamptz not null,
  fetched_at timestamptz not null,
  -- Elevation in the response; may be unknown.
  elevation_m double precision check (elevation_m between -500 and 9000),
  -- [{at, h, t, rh, w, p, fog?, tn?, tx?, sym?}], ascending (§2).
  steps jsonb not null check (jsonb_typeof(steps) = 'array' and jsonb_array_length(steps) between 1 and 200),
  -- Start of the first step and end of the last one.
  first_at timestamptz not null,
  last_at timestamptz not null,
  method_version text not null check (length(btrim(method_version)) between 1 and 80),
  created_at timestamptz not null default now(),
  check (first_at < last_at),
  unique (source, grid_lat, grid_lon, issued_at)
);
comment on table private.weather_forecast is
  'İP20: one forecast run of a 0.1° cell (docs/calisma-takvimi.md §2). Staff planning data, not a measurement. Insert-only.';

create table private.weather_forecast_fetch (
  source text not null check (source in ('met_norway', 'synthetic')),
  grid_lat numeric(9, 6) not null check (grid_lat between -90 and 90),
  grid_lon numeric(9, 6) not null check (grid_lon between -180 and 180),
  -- Written by the claim (or by the first record of a cell that was not claimed).
  last_attempt_at timestamptz,
  -- Last ok or not_modified answer.
  last_success_at timestamptz,
  expires_at timestamptz,
  -- Last-Modified of the last success, sent back unchanged as If-Modified-Since.
  last_modified text check (length(last_modified) <= 80),
  last_status text check (last_status in ('ok', 'not_modified', 'error')),
  http_status integer check (http_status between 100 and 599),
  error text check (error ~ '^[a-z][a-z0-9_]{0,39}$'),
  primary key (source, grid_lat, grid_lon),
  check (error is null or last_status = 'error')
);
comment on table private.weather_forecast_fetch is
  'İP20: fetch state per cell (docs/calisma-takvimi.md §1, §2): pacing, Expires, Last-Modified, last outcome. Updated in place.';

create trigger weather_forecast_insert_only before update or delete on private.weather_forecast
for each row execute function private.forbid_mutation();
create trigger weather_forecast_no_truncate before truncate on private.weather_forecast
for each statement execute function private.forbid_mutation();

select private.attach_demo_guard('private.weather_forecast');
select private.attach_demo_guard('private.weather_forecast_fetch');

alter table private.weather_forecast enable row level security;
alter table private.weather_forecast_fetch enable row level security;
revoke all on private.weather_forecast, private.weather_forecast_fetch from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Helpers
-- ---------------------------------------------------------------------------

-- Nearest 0.1° grid coordinate, half away from zero: the same double
-- arithmetic as the pipeline's snap() (weather/sources.py).
create function private.forecast_snap(p_value double precision)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select ((case when p_value < 0 then -1 else 1 end)
          * floor(abs(p_value) / 0.1::float8 + 0.5)::numeric / 10)::numeric(9, 6);
$$;
comment on function private.forecast_snap(double precision) is
  'İP20: nearest 0.1° grid coordinate, half away from zero (as the pipeline''s snap).';

-- "37.1,37.4"
create function private.forecast_cell_key(p_lat numeric, p_lon numeric)
returns text
language sql
immutable
set search_path = ''
as $$
  select round(p_lat, 1)::text || ',' || round(p_lon, 1)::text;
$$;

-- UTC ISO text, the form of steps[].at.
create function private.forecast_utc(p_at timestamptz)
returns text
language sql
stable
set search_path = ''
as $$
  select to_char(p_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
$$;

-- A moment in a payload, with an explicit UTC offset; null only when optional.
create function private.forecast_field_time(p_item jsonb, p_key text, p_path text, p_required boolean)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
declare
  v timestamptz := private.weather_field_time(p_item, p_key, p_path, null);
begin
  perform private.weather_require(
    case when v is null then not p_required else (p_item ->> p_key) ~ '(Z|[+-][0-9]{2}(:?[0-9]{2})?)$' end,
    p_path || '.' || p_key);
  return v;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. The Edge Function's calls
-- ---------------------------------------------------------------------------

-- Cells due for a MET Norway request, marked as attempted: the 0.1° cells of
-- private.weather_fetch_points() (no passive parcel, no demo org) whose last
-- attempt is at least 1 hour old and whose last success is at least 5 hours
-- old and expired. Cells never attempted come first. Two runs never take the
-- same cell. Only cell centres leave the database, no parcel.
create function public.forecast_claim_targets(p_limit integer default 20)
returns table (grid_lat numeric, grid_lon numeric, elevation_m double precision, last_modified text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  insert into private.weather_forecast_fetch (source, grid_lat, grid_lon)
  select distinct 'met_norway', private.forecast_snap(p.lat), private.forecast_snap(p.lon)
  from private.weather_fetch_points() p
  order by 2, 3
  on conflict do nothing;

  return query
  with cell as (
    select distinct private.forecast_snap(p.lat) as lat, private.forecast_snap(p.lon) as lon
    from private.weather_fetch_points() p
  ),
  due as (
    select f.source, f.grid_lat, f.grid_lon
    from private.weather_forecast_fetch f
    where f.source = 'met_norway'
      and exists (select 1 from cell c where c.lat = f.grid_lat and c.lon = f.grid_lon)
      and (f.last_attempt_at is null or f.last_attempt_at <= now() - interval '1 hour')
      and (f.last_success_at is null or f.last_success_at <= now() - interval '5 hours')
      and (f.expires_at is null or f.expires_at <= now())
    order by f.last_attempt_at nulls first, f.grid_lat, f.grid_lon
    limit least(greatest(coalesce(p_limit, 20), 1), 100)
    for update of f skip locked
  ),
  claimed as (
    update private.weather_forecast_fetch f
    set last_attempt_at = now()
    from due d
    where f.source = d.source and f.grid_lat = d.grid_lat and f.grid_lon = d.grid_lon
    returning f.grid_lat, f.grid_lon, f.last_modified
  )
  select x.grid_lat, x.grid_lon, w.elevation_m, x.last_modified
  from claimed x
  left join public.weather_cell w
    on w.source = 'era5_land' and w.grid_lat = x.grid_lat and w.grid_lon = x.grid_lon
  order by x.grid_lat, x.grid_lon;
end;
$$;
comment on function public.forecast_claim_targets(integer) is
  'İP20: claims the forecast cells due for a request (service role): grid centre, era5_land cell elevation, Last-Modified. '
  'At most p_limit (1..100).';

-- The only write path of the forecast tables (service role). Payload:
--   {source, grid_lat, grid_lon, status, http_status?, error?, expires_at?, last_modified?, fetched_at?,
--    issued_at, elevation_m?, method_version, steps}
-- The second line is read only with status ok. The cell's fetch state follows
-- the payload; ok also inserts the run, unless the cell already has one with
-- that issued_at. error keeps expires_at, last_modified and last_success_at.
-- Returns {status, inserted, forecast_id}. Errors: invalid_input (detail: the
-- field, e.g. steps[3].t).
create function public.record_weather_forecast(p_payload jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_source text;
  v_lat numeric;
  v_lon numeric;
  v_status text;
  v_http double precision;
  v_error text;
  v_expires timestamptz;
  v_last_modified text;
  v_fetched timestamptz;
  v_issued timestamptz;
  v_elevation double precision;
  v_version text;
  v_steps jsonb := '[]'::jsonb;
  v_item jsonb;
  v_i bigint;
  v_path text;
  v_at timestamptz;
  v_end timestamptz;
  v_first timestamptz;
  v_h double precision;
  v_num double precision;
  v_key text;
  v_id uuid;
  v_new uuid;
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'invalid_input' using errcode = '22023', detail = 'payload';
  end if;

  v_source := private.weather_field_text(p_payload, 'source', 'payload');
  perform private.weather_require(v_source in ('met_norway', 'synthetic'), 'payload.source');
  -- Cell centres only: a value off the 0.1° grid would never be read (and
  -- could be a parcel's place).
  v_lat := private.weather_field_num(p_payload, 'grid_lat', 'payload', true)::numeric;
  perform private.weather_require(v_lat between -90 and 90 and v_lat = round(v_lat, 1), 'payload.grid_lat');
  v_lon := private.weather_field_num(p_payload, 'grid_lon', 'payload', true)::numeric;
  perform private.weather_require(v_lon between -180 and 180 and v_lon = round(v_lon, 1), 'payload.grid_lon');
  v_status := private.weather_field_text(p_payload, 'status', 'payload');
  perform private.weather_require(v_status in ('ok', 'not_modified', 'error'), 'payload.status');
  v_http := private.weather_field_num(p_payload, 'http_status', 'payload', false);
  perform private.weather_require(
    coalesce(v_http = trunc(v_http) and v_http between 100 and 599, true), 'payload.http_status');
  if v_status = 'error' then
    v_error := private.weather_field_text(p_payload, 'error', 'payload');
    perform private.weather_require(v_error ~ '^[a-z][a-z0-9_]{0,39}$', 'payload.error');
  end if;
  v_expires := private.forecast_field_time(p_payload, 'expires_at', 'payload', false);
  if coalesce(p_payload -> 'last_modified', 'null'::jsonb) <> 'null'::jsonb then
    v_last_modified := private.weather_field_text(p_payload, 'last_modified', 'payload');
    perform private.weather_require(length(v_last_modified) <= 80, 'payload.last_modified');
  end if;
  v_fetched := coalesce(private.forecast_field_time(p_payload, 'fetched_at', 'payload', false), now());

  if v_status = 'ok' then
    v_issued := private.forecast_field_time(p_payload, 'issued_at', 'payload', true);
    v_elevation := private.weather_field_num(p_payload, 'elevation_m', 'payload', false);
    perform private.weather_require(coalesce(v_elevation between -500 and 9000, true), 'payload.elevation_m');
    v_version := private.weather_field_text(p_payload, 'method_version', 'payload');
    perform private.weather_require(length(v_version) <= 80, 'payload.method_version');
    perform private.weather_require(jsonb_typeof(p_payload -> 'steps') = 'array', 'payload.steps');
    perform private.weather_require(jsonb_array_length(p_payload -> 'steps') between 1 and 200, 'payload.steps');

    for v_item, v_i in
      select e.value, e.ordinality - 1 from jsonb_array_elements(p_payload -> 'steps') with ordinality e
    loop
      v_path := format('steps[%s]', v_i);
      perform private.weather_require(jsonb_typeof(v_item) = 'object', v_path);
      v_at := private.forecast_field_time(v_item, 'at', v_path, true);
      -- Ascending, without overlap.
      perform private.weather_require(v_end is null or v_at >= v_end, v_path || '.at');
      v_h := private.weather_field_num(v_item, 'h', v_path, true);
      perform private.weather_require(v_h in (1, 6), v_path || '.h');
      foreach v_key in array array['t', 'tn', 'tx'] loop
        v_num := private.weather_field_num(v_item, v_key, v_path, v_key = 't');
        perform private.weather_require(coalesce(v_num between -80 and 70, true), v_path || '.' || v_key);
      end loop;
      foreach v_key in array array['rh', 'fog'] loop
        v_num := private.weather_field_num(v_item, v_key, v_path, v_key = 'rh');
        perform private.weather_require(coalesce(v_num between 0 and 100, true), v_path || '.' || v_key);
      end loop;
      foreach v_key in array array['w', 'p'] loop
        v_num := private.weather_field_num(v_item, v_key, v_path, true);
        perform private.weather_require(v_num >= 0, v_path || '.' || v_key);
      end loop;
      if coalesce(v_item -> 'sym', 'null'::jsonb) <> 'null'::jsonb then
        perform private.weather_require(
          length(private.weather_field_text(v_item, 'sym', v_path)) <= 60, v_path || '.sym');
      end if;
      v_first := coalesce(v_first, v_at);
      v_end := v_at + make_interval(hours => v_h::int);
      -- Known fields only, the moment as UTC text.
      v_steps := v_steps || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
        'at', private.forecast_utc(v_at), 'h', v_h::int,
        't', v_item -> 't', 'rh', v_item -> 'rh', 'w', v_item -> 'w', 'p', v_item -> 'p',
        'fog', v_item -> 'fog', 'tn', v_item -> 'tn', 'tx', v_item -> 'tx', 'sym', v_item -> 'sym')));
    end loop;
  end if;

  -- The state row also serialises two records of one cell.
  insert into private.weather_forecast_fetch as f (
    source, grid_lat, grid_lon, last_attempt_at, last_success_at, expires_at, last_modified,
    last_status, http_status, error
  ) values (
    v_source, v_lat, v_lon, v_fetched,
    case when v_status <> 'error' then v_fetched end,
    case when v_status <> 'error' then v_expires end,
    case when v_status <> 'error' then v_last_modified end,
    v_status, v_http::int, v_error
  )
  on conflict (source, grid_lat, grid_lon) do update set
    last_attempt_at = coalesce(f.last_attempt_at, excluded.last_attempt_at),
    last_success_at = greatest(f.last_success_at, excluded.last_success_at),
    expires_at = case when v_status = 'error' then f.expires_at else excluded.expires_at end,
    last_modified = case v_status
      when 'ok' then excluded.last_modified
      when 'not_modified' then coalesce(excluded.last_modified, f.last_modified)
      else f.last_modified end,
    last_status = excluded.last_status,
    http_status = excluded.http_status,
    error = excluded.error;

  if v_status = 'ok' then
    insert into private.weather_forecast (
      source, grid_lat, grid_lon, issued_at, fetched_at, elevation_m, steps, first_at, last_at, method_version
    ) values (
      v_source, v_lat, v_lon, v_issued, v_fetched, v_elevation, v_steps, v_first, v_end, v_version
    )
    on conflict (source, grid_lat, grid_lon, issued_at) do nothing
    returning id into v_new;
    select r.id into v_id from private.weather_forecast r
    where r.source = v_source and r.grid_lat = v_lat and r.grid_lon = v_lon and r.issued_at = v_issued;
  end if;

  return jsonb_build_object('status', v_status, 'inserted', v_new is not null, 'forecast_id', v_id);
end;
$$;
comment on function public.record_weather_forecast(jsonb) is
  'İP20: records a forecast fetch (service role): updates the cell''s fetch state, inserts the run of an ok answer '
  'once per issued_at. Errors: invalid_input (detail: the field).';

-- ---------------------------------------------------------------------------
-- 4. work_forecast
-- ---------------------------------------------------------------------------

-- The last 48 hours, hour by hour: hours that start in [p_as_of - 48 h,
-- p_as_of). Each takes the step of the newest run issued by the hour's start
-- that covers it (a 6 hour step: p / 6); an hour no such run covers is left out.
create function private.forecast_recent(p_source text, p_lat numeric, p_lon numeric, p_as_of timestamptz)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'at', private.forecast_utc(g.hour),
           't', x.s -> 't', 'rh', x.s -> 'rh',
           'p', round((x.s ->> 'p')::numeric / (x.s ->> 'h')::int, 6)) order by g.hour), '[]'::jsonb)
  from (select date_trunc('hour', p_as_of - interval '48 hours', 'UTC') as h) b
  cross join lateral generate_series(
    case when b.h = p_as_of - interval '48 hours' then b.h else b.h + interval '1 hour' end,
    p_as_of - interval '1 microsecond', interval '1 hour') g (hour)
  cross join lateral (
    select s.value as s
    from private.weather_forecast r
    cross join lateral jsonb_array_elements(r.steps) s
    where r.source = p_source and r.grid_lat = p_lat and r.grid_lon = p_lon
      and r.issued_at <= g.hour
      and r.fetched_at <= p_as_of
      and r.first_at <= g.hour and r.last_at >= g.hour + interval '1 hour'
      and (s.value ->> 'at')::timestamptz <= g.hour
      and (s.value ->> 'at')::timestamptz + make_interval(hours => (s.value ->> 'h')::int) >= g.hour + interval '1 hour'
    order by r.issued_at desc
    limit 1
  ) x;
$$;

-- The last 30 local days (Europe/Istanbul, today left out). A day comes from
-- the valid weather_daily row of the same cell, else from the newest run
-- issued by its 00:00 that covers it whole: a 6 hour step is split into the
-- local day by its share of hours, t_mean is the mean of t weighted by hours.
-- A day with neither is left out. Synthetic daily rows count only where the
-- forecast itself is synthetic.
create function private.forecast_rain(p_source text, p_lat numeric, p_lon numeric, p_as_of timestamptz)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with span as (
    select (p_as_of at time zone 'Europe/Istanbul')::date as today
  ),
  daily as (
    select distinct on (d.day) d.day, c.source, d.precip_mm, d.t_mean_c
    from span s
    cross join public.weather_cell c
    cross join lateral private.weather_daily_asof(c.id, s.today - 30, s.today - 1, p_as_of) d
    where c.grid_lat = p_lat and c.grid_lon = p_lon
      and (c.source = 'era5_land' or (c.source = 'synthetic' and p_source = 'synthetic'))
    order by d.day, (c.source = 'era5_land') desc
  ),
  days as (
    select s.today - n as day,
           (s.today - n)::timestamp at time zone 'Europe/Istanbul' as day_start,
           (s.today - n + 1)::timestamp at time zone 'Europe/Istanbul' as day_end
    from span s
    cross join generate_series(1, 30) n
  ),
  resolved as (
    select g.day,
           coalesce(d.source, case when f.p is not null then 'forecast' end) as source,
           coalesce(round(d.precip_mm::numeric, 6), f.p) as p,
           coalesce(round(d.t_mean_c::numeric, 6), f.t) as t_mean
    from days g
    left join daily d on d.day = g.day
    left join lateral (
      select round(x.p, 6) as p, round(x.t, 6) as t
      from private.weather_forecast r
      cross join lateral (
        select sum(o.p * o.hours / o.h) as p, sum(o.t * o.hours) / nullif(sum(o.hours), 0) as t, sum(o.hours) as hours
        from (
          select (s.value ->> 'p')::numeric as p, (s.value ->> 't')::numeric as t, (s.value ->> 'h')::int as h,
                 extract(epoch from
                   least((s.value ->> 'at')::timestamptz + make_interval(hours => (s.value ->> 'h')::int), g.day_end)
                   - greatest((s.value ->> 'at')::timestamptz, g.day_start)) / 3600 as hours
          from jsonb_array_elements(r.steps) s
        ) o
        where o.hours > 0
      ) x
      where d.day is null
        and r.source = p_source and r.grid_lat = p_lat and r.grid_lon = p_lon
        and r.issued_at <= g.day_start
        and r.fetched_at <= p_as_of
        and r.first_at <= g.day_start and r.last_at >= g.day_end
        and x.hours = extract(epoch from g.day_end - g.day_start) / 3600
      order by r.issued_at desc
      limit 1
    ) f on true
  )
  select coalesce(jsonb_agg(jsonb_build_object('day', r.day, 'p', r.p, 't_mean', r.t_mean, 'source', r.source)
                            order by r.day), '[]'::jsonb)
  from resolved r
  where r.source is not null;
$$;

-- One entry of work_forecast.cells: the newest run by p_as_of (met_norway
-- when the cell has one, else synthetic) and the weather before it.
create function private.forecast_cell(p_lat numeric, p_lon numeric, p_as_of timestamptz)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  r private.weather_forecast;
begin
  select f.* into r
  from private.weather_forecast f
  where f.source = 'met_norway' and f.grid_lat = p_lat and f.grid_lon = p_lon and f.fetched_at <= p_as_of
  order by f.issued_at desc
  limit 1;
  if not found then
    select f.* into r
    from private.weather_forecast f
    where f.source = 'synthetic' and f.grid_lat = p_lat and f.grid_lon = p_lon and f.fetched_at <= p_as_of
    order by f.issued_at desc
    limit 1;
  end if;
  return jsonb_build_object(
    'source', r.source,
    'issued_at', private.forecast_utc(r.issued_at),
    'fetched_at', private.forecast_utc(r.fetched_at),
    'elevation_m', r.elevation_m,
    'steps', coalesce(r.steps, '[]'::jsonb),
    'recent', private.forecast_recent(r.source, p_lat, p_lon, p_as_of),
    'rain', private.forecast_rain(r.source, p_lat, p_lon, p_as_of)
  );
end;
$$;

-- The work calendar's input for up to 500 parcels (staff only; shape in
-- docs/calisma-takvimi.md §3). p_as_of: only runs and daily rows fetched by
-- then, so a decision can be recomputed. Errors: invalid_input (detail: the
-- argument), forbidden (a parcel the caller's orgs do not hold; owners,
-- viewers and demo visitors hold none).
create function public.work_forecast(p_parcel_ids uuid[], p_as_of timestamptz default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_as_of timestamptz := coalesce(p_as_of, now());
  v_ids uuid[];
  v_parcels jsonb;
  v_cells jsonb;
begin
  if authz.is_demo_user() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_parcel_ids), 0) not between 1 and 500
     or array_position(p_parcel_ids, null) is not null then
    raise exception 'invalid_input' using errcode = '22023', detail = 'p_parcel_ids';
  end if;
  if not isfinite(v_as_of) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'p_as_of';
  end if;
  v_ids := array(select distinct i from unnest(p_parcel_ids) i);
  if (select count(*) from public.parcel p
      where p.id = any (v_ids) and p.org_id in (select authz.user_org_ids())) <> cardinality(v_ids) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  with place as materialized (
    select i.id, i.n, extensions.st_y(x.pt) as lat, extensions.st_x(x.pt) as lon,
           private.forecast_snap(extensions.st_y(x.pt)) as grid_lat,
           private.forecast_snap(extensions.st_x(x.pt)) as grid_lon
    from (select u.id, min(u.n) as n from unnest(p_parcel_ids) with ordinality u (id, n) group by u.id) i
    cross join lateral (select private.weather_parcel_point(i.id) as pt) x
  )
  select
    (select jsonb_agg(jsonb_build_object(
              'parcel_id', p.id, 'lat', p.lat, 'lon', p.lon,
              'cell', private.forecast_cell_key(p.grid_lat, p.grid_lon)) order by p.n)
     from place p),
    (select coalesce(jsonb_object_agg(
              private.forecast_cell_key(c.grid_lat, c.grid_lon),
              private.forecast_cell(c.grid_lat, c.grid_lon, v_as_of)), '{}'::jsonb)
     from (select distinct p.grid_lat, p.grid_lon from place p where p.grid_lat is not null) c)
  into v_parcels, v_cells;

  return jsonb_build_object(
    -- With microseconds: passing it back as p_as_of reads the same rows.
    'as_of', to_char(v_as_of at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'parcels', v_parcels,
    'cells', v_cells
  );
end;
$$;
comment on function public.work_forecast(uuid[], timestamptz) is
  'İP20: forecast, last 48 hours and last 30 days of rain for parcels of the caller''s orgs (staff only), as of p_as_of '
  '(docs/calisma-takvimi.md §3).';

-- ---------------------------------------------------------------------------
-- 5. Schedule
-- ---------------------------------------------------------------------------

create function private.dispatch_weather_forecast()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  select s.decrypted_secret into v_url from vault.decrypted_secrets s where s.name = 'weather_forecast_url';
  select s.decrypted_secret into v_secret from vault.decrypted_secrets s where s.name = 'orchados_cron_secret';
  if coalesce(v_url, '') = '' or coalesce(v_secret, '') = '' then
    return null;
  end if;
  -- Above the function's own run budget (requests are sequential).
  return net.http_post(
    url := v_url,
    headers := jsonb_build_object('content-type', 'application/json', 'x-orchados-cron-secret', v_secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
end;
$$;
comment on function private.dispatch_weather_forecast() is
  'Hourly (pg_cron): calls the weather-forecast Edge Function when Vault holds its URL and the cron secret.';

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on function private.forecast_snap(double precision) from public, anon, authenticated, service_role;
revoke all on function private.forecast_cell_key(numeric, numeric) from public, anon, authenticated, service_role;
revoke all on function private.forecast_utc(timestamptz) from public, anon, authenticated, service_role;
revoke all on function private.forecast_field_time(jsonb, text, text, boolean) from public, anon, authenticated, service_role;
revoke all on function private.forecast_recent(text, numeric, numeric, timestamptz) from public, anon, authenticated, service_role;
revoke all on function private.forecast_rain(text, numeric, numeric, timestamptz) from public, anon, authenticated, service_role;
revoke all on function private.forecast_cell(numeric, numeric, timestamptz) from public, anon, authenticated, service_role;
revoke all on function private.dispatch_weather_forecast() from public, anon, authenticated, service_role;

revoke all on function public.forecast_claim_targets(integer) from public, anon, authenticated;
revoke all on function public.record_weather_forecast(jsonb) from public, anon, authenticated;
revoke all on function public.work_forecast(uuid[], timestamptz) from public, anon;
grant execute on function public.forecast_claim_targets(integer) to service_role;
grant execute on function public.record_weather_forecast(jsonb) to service_role;
grant execute on function public.work_forecast(uuid[], timestamptz) to authenticated;

select cron.schedule('weather-forecast', '23 * * * *', 'select private.dispatch_weather_forecast()');
