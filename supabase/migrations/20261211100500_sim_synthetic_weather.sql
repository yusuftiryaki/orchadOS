-- Synthetic weather for the fleet sim orgs on the test project (docs/
-- deployment.md › Test projesinde deneme; docs/calisma-takvimi.md §3).
--
-- The fleet sim's parcels ("Filo sim", "Filo sim ağ") are synthetic places,
-- but until now they used the real MET Norway forecast and the real ERA5-Land
-- rain of their 0.1° cells: in winter the next nine days came out unsuitable,
-- nothing was committed and the work calendar and the plan stayed empty.
-- `fleet-sim refresh` now registers the sim's cells here and writes a
-- synthetic forecast for them (apps/web/src/lib/fleet-sim/weather.ts: mostly
-- fair days, a rainy, a windy and a cold one every week, fixed by date).
--
-- For a registered cell:
-- - work_forecast (and the planner's payload) reads the synthetic run only,
--   never the MET Norway one (private.forecast_cell);
-- - the last 30 days' rain comes from the synthetic runs only, not from
--   ERA5-Land daily rows (private.forecast_rain), so mud follows the sim's
--   own rain;
-- - the hourly forecast job leaves the cell alone (forecast_claim_targets).
--
-- Only the fleet sim writes rows (as the database owner, over psql); it
-- registers a cell only when every parcel in it is the sim org's. Nothing
-- reads or writes this table through the API. Unregistered cells, the pilot's
-- among them (the table stays empty there), behave exactly as before.

create table private.forecast_synthetic_cell (
  grid_lat numeric not null,
  grid_lon numeric not null,
  org_id uuid not null references public.org (id) on delete cascade,
  note text not null check (length(note) between 1 and 200),
  created_at timestamptz not null default now(),
  primary key (grid_lat, grid_lon)
);
comment on table private.forecast_synthetic_cell is
  'Forecast cells of the fleet sim orgs (test project): their forecast and past rain are synthetic only; '
  'the MET Norway job skips them. Written by fleet-sim refresh.';
alter table private.forecast_synthetic_cell enable row level security;
select private.attach_demo_guard('private.forecast_synthetic_cell');
revoke all on table private.forecast_synthetic_cell from public, anon, authenticated, service_role;

create function private.forecast_is_synthetic_cell(p_lat numeric, p_lon numeric)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from private.forecast_synthetic_cell c where c.grid_lat = p_lat and c.grid_lon = p_lon);
$$;
revoke all on function private.forecast_is_synthetic_cell(numeric, numeric) from public, anon, authenticated, service_role;

-- As in 20261129100000_weather_forecast.sql, plus: a registered cell reads its
-- synthetic run only.
create or replace function private.forecast_cell(p_lat numeric, p_lon numeric, p_as_of timestamptz)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  r private.weather_forecast;
  v_synthetic_only boolean := private.forecast_is_synthetic_cell(p_lat, p_lon);
begin
  if not v_synthetic_only then
    select f.* into r
    from private.weather_forecast f
    where f.source = 'met_norway' and f.grid_lat = p_lat and f.grid_lon = p_lon and f.fetched_at <= p_as_of
    order by f.issued_at desc
    limit 1;
  end if;
  if v_synthetic_only or not found then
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
revoke all on function private.forecast_cell(numeric, numeric, timestamptz) from public, anon, authenticated, service_role;

-- As in 20261129100000_weather_forecast.sql, plus: a registered cell takes no
-- ERA5-Land daily rows (its past rain is the sim's own).
create or replace function private.forecast_rain(p_source text, p_lat numeric, p_lon numeric, p_as_of timestamptz)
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
      and ((c.source = 'era5_land' and not private.forecast_is_synthetic_cell(p_lat, p_lon))
           or (c.source = 'synthetic' and p_source = 'synthetic'))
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
revoke all on function private.forecast_rain(text, numeric, numeric, timestamptz) from public, anon, authenticated, service_role;

-- As in 20261129100000_weather_forecast.sql, plus: registered cells are not
-- fetched from MET Norway.
create or replace function public.forecast_claim_targets(p_limit integer default 20)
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
  where not private.forecast_is_synthetic_cell(private.forecast_snap(p.lat), private.forecast_snap(p.lon))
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
      and not private.forecast_is_synthetic_cell(f.grid_lat, f.grid_lon)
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
revoke all on function public.forecast_claim_targets(integer) from public, anon, authenticated;
grant execute on function public.forecast_claim_targets(integer) to service_role;
