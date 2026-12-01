-- İP21 satellite observations (docs/uydu-izleme.md).
--
-- Vegetation index (NDVI) of a parcel per clear satellite scene, and a weed
-- signal derived from it: "weeds have increased, a visit or a mowing offer may
-- be due". The signal is an uncalibrated estimate at parcel level; it is not a
-- measurement, is not written to public.measurement, does not change service
-- recommendations and is not shown to owners (silent collection). Staff compare
-- it with the field answer weed_height.
--
-- 1. Table: public.satellite_observation. Insert-only, demo guarded, staff read.
-- 2. private.weed_signal_params(version): the weed-signal-v1 parameters.
-- 3. private.record_satellite(payload): the only write path (loader over psql).
-- 4. private.satellite_targets(): the parcels the loader fetches.
-- 5. private.parcel_weed_signal(), public.ops_weed_signals(): the signal.
-- 6. public.parcel_weed_layer(): the owner's layer; synthetic demo rows only.

-- ---------------------------------------------------------------------------
-- 1. Table
-- ---------------------------------------------------------------------------

create table public.satellite_observation (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  parcel_id uuid not null,
  source text not null check (source in ('sentinel2_l2a', 'synthetic')),
  -- The provider's scene identifier.
  scene_id text not null check (length(btrim(scene_id)) between 1 and 120),
  observed_at timestamptz not null,
  -- Share of the parcel's pixels that are clear (no cloud, shadow, snow).
  clear_fraction double precision not null check (clear_fraction between 0 and 1),
  pixel_count integer not null check (pixel_count > 0),
  ndvi_median double precision not null check (ndvi_median between -1 and 1),
  ndvi_p10 double precision not null check (ndvi_p10 between -1 and 1),
  ndvi_p90 double precision not null check (ndvi_p90 between -1 and 1),
  -- Clear pixels: [[lon, lat, ndvi], ...] (pixel centres); empty for very large parcels.
  cell_size_m double precision not null check (cell_size_m > 0 and cell_size_m <= 100),
  cells jsonb not null default '[]'::jsonb
    check (jsonb_typeof(cells) = 'array' and jsonb_array_length(cells) <= 5000),
  method text not null check (length(btrim(method)) between 1 and 80),
  method_version text not null check (length(btrim(method_version)) between 1 and 80),
  fetched_at timestamptz not null,
  created_at timestamptz not null default now(),
  check (ndvi_p10 <= ndvi_median and ndvi_median <= ndvi_p90),
  foreign key (parcel_id, org_id) references public.parcel (id, org_id),
  unique (parcel_id, source, scene_id, method_version)
);
comment on table public.satellite_observation is
  'İP21: NDVI of a parcel in one satellite scene. Several method versions of a scene are kept. Insert-only; staff only.';
create index satellite_observation_parcel_time_idx on public.satellite_observation (parcel_id, observed_at desc);
create index satellite_observation_org_idx on public.satellite_observation (org_id);

create trigger satellite_observation_insert_only before update or delete on public.satellite_observation
for each row execute function private.forbid_mutation();
create trigger satellite_observation_no_truncate before truncate on public.satellite_observation
for each statement execute function private.forbid_mutation();

select private.attach_demo_guard('public.satellite_observation');

alter table public.satellite_observation enable row level security;
revoke all on public.satellite_observation from anon, authenticated, service_role;
grant select on public.satellite_observation to authenticated, service_role;
create policy satellite_observation_select on public.satellite_observation for select to authenticated
  using (org_id in (select authz.user_org_ids()));

-- ---------------------------------------------------------------------------
-- 2. Parameters (docs/uydu-izleme.md §3)
-- ---------------------------------------------------------------------------

create function private.weed_signal_params(p_version text default 'weed-signal-v1')
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_version is distinct from 'weed-signal-v1' then
    raise exception 'invalid_input' using errcode = '22023', detail = 'version';
  end if;
  return jsonb_build_object(
    'version', 'weed-signal-v1',
    -- The thresholds were chosen, not calibrated against field answers.
    'calibrated', false,
    'clear_min', 0.85,
    -- Base: the parcel's own last complete dry summer (weeds are dry then).
    'base_from', '07-01',
    'base_to', '08-31',
    'base_min_observations', 3,
    -- The signal is given between these days (it crosses the year end).
    'season_from', '10-01',
    'season_to', '05-31',
    -- NDVI above the base in both of the last two clear observations.
    'rise_low', 0.06,
    'rise_medium', 0.10,
    'rise_high', 0.15,
    'confirm_observations', 2,
    -- The two confirming observations lie at most this many days apart.
    'confirm_max_gap_days', 40,
    'stale_days', 30
  );
end;
$$;
comment on function private.weed_signal_params(text) is
  'İP21: the weed signal parameter set (docs/uydu-izleme.md); uncalibrated.';

-- ---------------------------------------------------------------------------
-- 3. record_satellite
-- ---------------------------------------------------------------------------

-- Payload: {"observations": [{parcel_id, source, scene_id, observed_at, clear_fraction, pixel_count,
--   ndvi_median, ndvi_p10, ndvi_p90, cell_size_m, cells?, method, method_version, fetched_at}]}
-- The org comes from the parcel. A scene already recorded with the same method
-- version is skipped. Synthetic rows are only taken for demo orgs and real ones
-- only for the others, so neither can stand in for the other.
-- Returns {inserted, skipped}. Errors: invalid_input (detail: the field).
create function private.record_satellite(p_payload jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_item jsonb;
  v_i bigint;
  v_path text;
  v_cell jsonb;
  v_parcel uuid;
  v_org uuid;
  v_source text;
  v_cells jsonb;
  v_count integer;
  v_inserted integer := 0;
  v_skipped integer := 0;
  v_n integer;
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'invalid_input' using errcode = '22023', detail = 'payload';
  end if;
  perform private.weather_require(
    coalesce(jsonb_typeof(p_payload -> 'observations'), 'null') in ('array', 'null'), 'observations');
  perform pg_advisory_xact_lock(hashtextextended('private.record_satellite', 0));

  for v_item, v_i in
    select e.value, e.ordinality - 1
    from jsonb_array_elements(coalesce(nullif(p_payload -> 'observations', 'null'::jsonb), '[]'::jsonb))
      with ordinality e
  loop
    v_path := format('observations[%s]', v_i);
    perform private.weather_require(jsonb_typeof(v_item) = 'object', v_path);
    perform private.weather_require(
      coalesce(v_item ->> 'parcel_id', '') ~* '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$', v_path || '.parcel_id');
    v_parcel := (v_item ->> 'parcel_id')::uuid;
    select p.org_id into v_org from public.parcel p where p.id = v_parcel;
    perform private.weather_require(v_org is not null, v_path || '.parcel_id');
    v_source := private.weather_field_text(v_item, 'source', v_path);
    perform private.weather_require(v_source in ('sentinel2_l2a', 'synthetic'), v_path || '.source');
    perform private.weather_require((v_source = 'synthetic') = private.is_demo_org(v_org), v_path || '.source');
    perform private.weather_require(
      private.weather_field_num(v_item, 'pixel_count', v_path, true) between 1 and 1000000, v_path || '.pixel_count');
    v_count := (v_item ->> 'pixel_count')::numeric::integer;

    v_cells := coalesce(nullif(v_item -> 'cells', 'null'::jsonb), '[]'::jsonb);
    perform private.weather_require(jsonb_typeof(v_cells) = 'array', v_path || '.cells');
    for v_cell in select c.value from jsonb_array_elements(v_cells) c loop
      perform private.weather_require(
        jsonb_typeof(v_cell) = 'array' and jsonb_array_length(v_cell) = 3, v_path || '.cells');
      perform private.weather_require(
        jsonb_typeof(v_cell -> 0) = 'number' and jsonb_typeof(v_cell -> 1) = 'number'
        and jsonb_typeof(v_cell -> 2) = 'number', v_path || '.cells');
      perform private.weather_require(
        (v_cell ->> 0)::float8 between -180 and 180 and (v_cell ->> 1)::float8 between -90 and 90
        and (v_cell ->> 2)::float8 between -1 and 1, v_path || '.cells');
    end loop;

    begin
      insert into public.satellite_observation (
        org_id, parcel_id, source, scene_id, observed_at, clear_fraction, pixel_count,
        ndvi_median, ndvi_p10, ndvi_p90, cell_size_m, cells, method, method_version, fetched_at)
      values (
        v_org, v_parcel, v_source,
        private.weather_field_text(v_item, 'scene_id', v_path),
        private.weather_field_time(v_item, 'observed_at', v_path, null),
        private.weather_field_num(v_item, 'clear_fraction', v_path, true),
        v_count,
        private.weather_field_num(v_item, 'ndvi_median', v_path, true),
        private.weather_field_num(v_item, 'ndvi_p10', v_path, true),
        private.weather_field_num(v_item, 'ndvi_p90', v_path, true),
        private.weather_field_num(v_item, 'cell_size_m', v_path, true),
        v_cells,
        private.weather_field_text(v_item, 'method', v_path),
        private.weather_field_text(v_item, 'method_version', v_path),
        private.weather_field_time(v_item, 'fetched_at', v_path, now()))
      on conflict (parcel_id, source, scene_id, method_version) do nothing;
      get diagnostics v_n = row_count;
    exception when check_violation or not_null_violation then
      raise exception 'invalid_input' using errcode = '22023', detail = v_path;
    end;
    v_inserted := v_inserted + v_n;
    v_skipped := v_skipped + 1 - v_n;
  end loop;
  return jsonb_build_object('inserted', v_inserted, 'skipped', v_skipped);
end;
$$;
comment on function private.record_satellite(jsonb) is
  'İP21: the only write path for satellite observations (loader over psql; no API grant).';

-- ---------------------------------------------------------------------------
-- 4. Targets
-- ---------------------------------------------------------------------------

-- Every parcel with a boundary that is not passive and not in a demo org: its
-- newest boundary and the last observation of the source, if any.
create function private.satellite_targets(p_source text default 'sentinel2_l2a')
returns table (parcel_id uuid, boundary jsonb, last_observed_at timestamptz)
language sql
stable
set search_path = ''
as $$
  select p.id, extensions.st_asgeojson(b.geom)::jsonb,
         (select max(o.observed_at) from public.satellite_observation o
          where o.parcel_id = p.id and o.source = p_source)
  from public.parcel p
  cross join lateral (
    select x.geom from public.boundary x where x.parcel_id = p.id order by x.version desc limit 1) b
  where p.status <> 'passive' and not private.is_demo_org(p.org_id)
  order by p.id;
$$;
comment on function private.satellite_targets(text) is
  'İP21: parcels the satellite loader fetches (not passive, not demo, with a boundary).';

-- ---------------------------------------------------------------------------
-- 5. The signal
-- ---------------------------------------------------------------------------

-- The valid observation per local day: clear enough, newest fetch. Real rows
-- and synthetic ones never mix (record_satellite).
create function private.satellite_valid(p_parcel_id uuid, p_as_of timestamptz, p_clear_min double precision)
returns table (day date, ndvi double precision, observation_id uuid)
language sql
stable
set search_path = ''
as $$
  select distinct on (x.d) x.d, x.ndvi_median, x.id
  from (
    select (o.observed_at at time zone 'Europe/Istanbul')::date as d, o.*
    from public.satellite_observation o
    where o.parcel_id = p_parcel_id
      and o.observed_at <= p_as_of and o.fetched_at <= p_as_of
      and o.clear_fraction >= p_clear_min
  ) x
  order by x.d, x.fetched_at desc, x.created_at desc, x.clear_fraction desc, x.id;
$$;

-- {version, calibrated, status, level, rise, base, ndvi, day, previous_day, base_year, observations}
-- status: no_data, stale, out_of_season, no_base, unconfirmed (one observation
-- above the threshold, or only one recent one) or ok; level (none, low, medium,
-- high) only with ok.
create function private.parcel_weed_signal(p_parcel_id uuid, p_as_of timestamptz default null)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_params jsonb := private.weed_signal_params('weed-signal-v1');
  v_as_of timestamptz := coalesce(p_as_of, now());
  v_today date := (v_as_of at time zone 'Europe/Istanbul')::date;
  v_clear float8 := (v_params ->> 'clear_min')::float8;
  v_md text;
  v_last record;
  v_prev record;
  v_base float8;
  v_base_n integer;
  v_base_year integer;
  v_rise float8;
  v_status text;
  v_level text;
  v_n integer;
begin
  select count(*) into v_n from private.satellite_valid(p_parcel_id, v_as_of, v_clear);
  select s.* into v_last from private.satellite_valid(p_parcel_id, v_as_of, v_clear) s order by s.day desc limit 1;
  if v_last.day is null then
    return jsonb_build_object('version', v_params ->> 'version', 'calibrated', false,
      'status', 'no_data', 'level', null, 'observations', 0);
  end if;
  select s.* into v_prev from private.satellite_valid(p_parcel_id, v_as_of, v_clear) s
  where s.day < v_last.day order by s.day desc limit 1;

  -- The last summer that ended before the observation.
  v_md := to_char(v_last.day, 'MM-DD');
  v_base_year := extract(year from v_last.day)::int - case when v_md > v_params ->> 'base_to' then 0 else 1 end;
  select percentile_cont(0.5) within group (order by s.ndvi), count(*) into v_base, v_base_n
  from private.satellite_valid(p_parcel_id, v_as_of, v_clear) s
  where extract(year from s.day)::int = v_base_year
    and to_char(s.day, 'MM-DD') between v_params ->> 'base_from' and v_params ->> 'base_to';

  v_rise := v_last.ndvi - v_base;
  if v_today - v_last.day > (v_params ->> 'stale_days')::int then
    v_status := 'stale';
  elsif v_md > v_params ->> 'season_to' and v_md < v_params ->> 'season_from' then
    v_status := 'out_of_season';
  elsif v_base_n < (v_params ->> 'base_min_observations')::int then
    v_status := 'no_base';
    v_base := null;
    v_rise := null;
  elsif v_rise < (v_params ->> 'rise_low')::float8 then
    v_status := 'ok';
    v_level := 'none';
  elsif v_prev.day is null
     or v_last.day - v_prev.day > (v_params ->> 'confirm_max_gap_days')::int
     or v_prev.ndvi - v_base < (v_params ->> 'rise_low')::float8 then
    v_status := 'unconfirmed';
  else
    v_status := 'ok';
    -- Both observations reach the level.
    v_rise := least(v_rise, v_prev.ndvi - v_base);
    v_level := case
      when v_rise >= (v_params ->> 'rise_high')::float8 then 'high'
      when v_rise >= (v_params ->> 'rise_medium')::float8 then 'medium'
      else 'low' end;
  end if;
  return jsonb_build_object(
    'version', v_params ->> 'version',
    'calibrated', false,
    'status', v_status,
    'level', v_level,
    'rise', v_rise,
    'base', v_base,
    'base_year', v_base_year,
    'base_observations', v_base_n,
    'ndvi', v_last.ndvi,
    'day', v_last.day,
    'previous_day', v_prev.day,
    'observations', v_n);
end;
$$;
comment on function private.parcel_weed_signal(uuid, timestamptz) is
  'İP21: weed signal of a parcel (weed-signal-v1, uncalibrated) from observations known at p_as_of (null: now).';

-- Ops: every parcel that is not passive in the caller's ops orgs, its signal and
-- the latest field answer, side by side.
create function public.ops_weed_signals()
returns table (
  parcel_id uuid, parcel_name text, org_id uuid, signal jsonb,
  weed_height text, weed_height_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if authz.is_demo_user() or not exists (select 1 from authz.user_org_ids('{ops}')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select p.id, p.name, p.org_id, private.parcel_weed_signal(p.id), w.weed_height, w.observed_at
    from public.parcel p
    left join lateral private.latest_weed_observation(p.id) w on true
    where p.org_id in (select authz.user_org_ids('{ops}'))
      and p.status <> 'passive'
    order by p.name, p.id;
end;
$$;
comment on function public.ops_weed_signals() is
  'İP21: weed signals of the caller''s ops parcels with the latest weed_height answer. Ops only; owners see none of it.';

-- ---------------------------------------------------------------------------
-- 6. The owner's layer: demo only
-- ---------------------------------------------------------------------------

-- Cells of the newest clear observation with their NDVI above the base and a
-- level. Only synthetic rows of demo parcels: a real parcel's estimate stays
-- with the staff until it is compared with field answers (docs/uydu-izleme.md
-- §2); opening it takes a migration. Null when there is nothing to show.
-- Errors: forbidden.
create function public.parcel_weed_layer(p_parcel_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_params jsonb := private.weed_signal_params('weed-signal-v1');
  v_org uuid;
  v_base float8;
  v_obs public.satellite_observation;
begin
  select p.org_id into v_org from public.parcel p
  where p.id = p_parcel_id
    and (p.org_id in (select authz.user_org_ids()) or p.id in (select authz.user_parcel_ids()));
  if v_org is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not private.is_demo_org(v_org) then
    return null;
  end if;
  -- The newest clear scene in season; the demo's dates are fixed in the past.
  select o.* into v_obs
  from public.satellite_observation o
  where o.parcel_id = p_parcel_id and o.source = 'synthetic'
    and o.clear_fraction >= (v_params ->> 'clear_min')::float8
    and jsonb_array_length(o.cells) > 0
    and (to_char(o.observed_at at time zone 'Europe/Istanbul', 'MM-DD') >= v_params ->> 'season_from'
      or to_char(o.observed_at at time zone 'Europe/Istanbul', 'MM-DD') <= v_params ->> 'season_to')
  order by o.observed_at desc, o.fetched_at desc, o.id
  limit 1;
  if v_obs.id is null then
    return null;
  end if;
  v_base := (private.parcel_weed_signal(p_parcel_id, greatest(v_obs.observed_at, v_obs.fetched_at)) ->> 'base')::float8;
  if v_base is null then
    return null;
  end if;
  return jsonb_build_object(
    'version', v_params ->> 'version',
    'calibrated', false,
    'source', v_obs.source,
    'day', (v_obs.observed_at at time zone 'Europe/Istanbul')::date,
    'cell_size_m', v_obs.cell_size_m,
    'cells', (
      select jsonb_agg(jsonb_build_array(c.value -> 0, c.value -> 1,
        case
          when (c.value ->> 2)::float8 - v_base >= (v_params ->> 'rise_high')::float8 then 3
          when (c.value ->> 2)::float8 - v_base >= (v_params ->> 'rise_medium')::float8 then 2
          when (c.value ->> 2)::float8 - v_base >= (v_params ->> 'rise_low')::float8 then 1
          else 0 end) order by c.ordinality)
      from jsonb_array_elements(v_obs.cells) with ordinality c));
end;
$$;
comment on function public.parcel_weed_layer(uuid) is
  'İP21: weed layer cells [lon, lat, level 0-3] of a demo parcel (synthetic rows); null for every other parcel.';

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on function private.weed_signal_params(text) from public, anon, authenticated, service_role;
revoke all on function private.record_satellite(jsonb) from public, anon, authenticated, service_role;
revoke all on function private.satellite_targets(text) from public, anon, authenticated, service_role;
revoke all on function private.satellite_valid(uuid, timestamptz, double precision) from public, anon, authenticated, service_role;
revoke all on function private.parcel_weed_signal(uuid, timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.ops_weed_signals() from public, anon;
revoke all on function public.parcel_weed_layer(uuid) from public, anon;
grant execute on function public.ops_weed_signals() to authenticated;
grant execute on function public.parcel_weed_layer(uuid) to authenticated;
