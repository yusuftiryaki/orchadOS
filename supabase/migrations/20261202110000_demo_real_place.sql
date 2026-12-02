-- The demo's parcel A on a real orchard (owner decision of 2 December 2026;
-- docs/uydu-izleme.md §2, §5, docs/demo-turu.md §8.1): a demo parcel may lie on
-- a real place its owner lent to the demo. The satellite loader then fetches
-- real observations for it, and the demo's weed layer shows them; its
-- synthetic rows stay as the fallback. Real parcels are unchanged: their
-- estimate stays with the staff.
--
-- 1. private.demo_parcel.real_location.
-- 2. private.satellite_valid, private.parcel_weed_signal: one source at a time
--    (a demo parcel on a real place has both).
-- 3. private.record_satellite: real rows also for a demo parcel on a real place.
-- 4. private.satellite_targets: such demo parcels too.
-- 5. public.parcel_weed_layer: a demo parcel's real rows first, else synthetic.

-- ---------------------------------------------------------------------------
-- 1. Real place
-- ---------------------------------------------------------------------------

alter table private.demo_parcel add column real_location boolean not null default false;
comment on column private.demo_parcel.real_location is
  'The parcel lies on a real orchard lent to the demo by its owner: real satellite observations are fetched for it (docs/uydu-izleme.md §5). False: a made-up place, synthetic rows only.';

create function private.is_demo_real_place(p_parcel_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from private.demo_parcel d where d.parcel_id = p_parcel_id and d.real_location);
$$;
comment on function private.is_demo_real_place(uuid) is
  'The demo parcel lies on a real place (private.demo_parcel.real_location).';

-- ---------------------------------------------------------------------------
-- 2. One source at a time
-- ---------------------------------------------------------------------------

-- p_source null: every source (a real parcel has only real rows, a made-up demo
-- parcel only synthetic ones).
drop function private.satellite_valid(uuid, timestamptz, double precision);
create function private.satellite_valid(
  p_parcel_id uuid, p_as_of timestamptz, p_clear_min double precision, p_source text default null)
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
      and (p_source is null or o.source = p_source)
      and o.observed_at <= p_as_of and o.fetched_at <= p_as_of
      and o.clear_fraction >= p_clear_min
  ) x
  order by x.d, x.fetched_at desc, x.created_at desc, x.clear_fraction desc, x.id;
$$;

drop function private.parcel_weed_signal(uuid, timestamptz);
create function private.parcel_weed_signal(
  p_parcel_id uuid, p_as_of timestamptz default null, p_source text default null)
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
  select count(*) into v_n from private.satellite_valid(p_parcel_id, v_as_of, v_clear, p_source);
  select s.* into v_last from private.satellite_valid(p_parcel_id, v_as_of, v_clear, p_source) s
  order by s.day desc limit 1;
  if v_last.day is null then
    return jsonb_build_object('version', v_params ->> 'version', 'calibrated', false,
      'status', 'no_data', 'level', null, 'observations', 0);
  end if;
  select s.* into v_prev from private.satellite_valid(p_parcel_id, v_as_of, v_clear, p_source) s
  where s.day < v_last.day order by s.day desc limit 1;

  -- The last summer that ended before the observation.
  v_md := to_char(v_last.day, 'MM-DD');
  v_base_year := extract(year from v_last.day)::int - case when v_md > v_params ->> 'base_to' then 0 else 1 end;
  select percentile_cont(0.5) within group (order by s.ndvi), count(*) into v_base, v_base_n
  from private.satellite_valid(p_parcel_id, v_as_of, v_clear, p_source) s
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
comment on function private.parcel_weed_signal(uuid, timestamptz, text) is
  'İP21: weed signal of a parcel (weed-signal-v1, uncalibrated) from observations known at p_as_of (null: now), of one source (null: all).';

-- ---------------------------------------------------------------------------
-- 3. record_satellite
-- ---------------------------------------------------------------------------

-- As in 20261201100000, but the source rule: synthetic rows only for demo
-- orgs; real rows for every other org and for a demo parcel on a real place.
create or replace function private.record_satellite(p_payload jsonb)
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
    perform private.weather_require(
      case when v_source = 'synthetic' then private.is_demo_org(v_org)
           else not private.is_demo_org(v_org) or private.is_demo_real_place(v_parcel) end,
      v_path || '.source');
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

-- ---------------------------------------------------------------------------
-- 4. Targets
-- ---------------------------------------------------------------------------

create or replace function private.satellite_targets(p_source text default 'sentinel2_l2a')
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
  where p.status <> 'passive'
    and (not private.is_demo_org(p.org_id) or private.is_demo_real_place(p.id))
  order by p.id;
$$;
comment on function private.satellite_targets(text) is
  'İP21: parcels the satellite loader fetches (not passive, with a boundary, not demo unless on a real place).';

-- ---------------------------------------------------------------------------
-- 5. The owner's layer
-- ---------------------------------------------------------------------------

-- As in 20261201100000, but of one source: a demo parcel's real rows when they
-- make a layer, else its synthetic ones. Still null for every real parcel.
create or replace function public.parcel_weed_layer(p_parcel_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_params jsonb := private.weed_signal_params('weed-signal-v1');
  v_org uuid;
  v_source text;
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
  foreach v_source in array array['sentinel2_l2a', 'synthetic'] loop
    v_obs := null;
    -- The newest clear scene in season.
    select o.* into v_obs
    from public.satellite_observation o
    where o.parcel_id = p_parcel_id and o.source = v_source
      and o.clear_fraction >= (v_params ->> 'clear_min')::float8
      and jsonb_array_length(o.cells) > 0
      and (to_char(o.observed_at at time zone 'Europe/Istanbul', 'MM-DD') >= v_params ->> 'season_from'
        or to_char(o.observed_at at time zone 'Europe/Istanbul', 'MM-DD') <= v_params ->> 'season_to')
    order by o.observed_at desc, o.fetched_at desc, o.id
    limit 1;
    continue when v_obs.id is null;
    v_base := (private.parcel_weed_signal(
      p_parcel_id, greatest(v_obs.observed_at, v_obs.fetched_at), v_source) ->> 'base')::float8;
    continue when v_base is null;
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
  end loop;
  return null;
end;
$$;
comment on function public.parcel_weed_layer(uuid) is
  'İP21: weed layer cells [lon, lat, level 0-3] of a demo parcel (its real rows when they make a layer, else synthetic); null for every other parcel.';

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on function private.is_demo_real_place(uuid) from public, anon, authenticated, service_role;
revoke all on function private.satellite_valid(uuid, timestamptz, double precision, text)
  from public, anon, authenticated, service_role;
revoke all on function private.parcel_weed_signal(uuid, timestamptz, text) from public, anon, authenticated, service_role;
