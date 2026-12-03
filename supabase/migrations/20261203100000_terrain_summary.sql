-- İP23 terrain layer (docs/arazi-katmani.md, docs/veri-modeli.md "Arazi katmanı (İP23)").
--
-- Elevation, slope, aspect, relative position, pits and upslope water of a
-- parcel from open elevation data (GEM-15 and Copernicus GLO-30), computed by the
-- pipeline (`terrain-v1`, uncalibrated). Not a measurement: it is not written to
-- public.measurement and does not change service recommendations. Staff read the
-- whole summary; the owner reads three plain facts, and only when the data is
-- reliable (public.parcel_terrain).
--
-- 1. Table: public.terrain_summary. Insert-only, demo guarded, staff read.
-- 2. private.record_terrain(payload): the only write path (loader over psql).
-- 3. private.terrain_targets(): the parcels the loader computes.
-- 4. public.parcel_terrain(): the owner's line.
-- 5. private.parcel_weather_cell(): elevation_diff_m from the terrain row.

-- ---------------------------------------------------------------------------
-- 1. Table
-- ---------------------------------------------------------------------------

create table public.terrain_summary (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  parcel_id uuid not null,
  -- The boundary version the summary was computed for; a redrawn boundary is a new target.
  boundary_id uuid not null references public.boundary (id),
  source text not null check (source in ('combined')),
  -- Indicators, classes and statuses (docs/veri-modeli.md lists the keys).
  values jsonb not null check (jsonb_typeof(values) = 'object'),
  -- Flow lines and pits: a GeoJSON FeatureCollection.
  geometry jsonb not null
    check (jsonb_typeof(geometry) = 'object' and geometry ->> 'type' = 'FeatureCollection'
      and jsonb_typeof(geometry -> 'features') = 'array' and jsonb_array_length(geometry -> 'features') <= 200),
  method text not null check (length(btrim(method)) between 1 and 80),
  method_version text not null check (length(btrim(method_version)) between 1 and 80),
  -- The parameter set; every row says it is not calibrated.
  params jsonb not null check (jsonb_typeof(params) = 'object' and params -> 'calibrated' = 'false'::jsonb),
  computed_at timestamptz not null,
  created_at timestamptz not null default now(),
  foreign key (parcel_id, org_id) references public.parcel (id, org_id),
  unique (parcel_id, boundary_id, source, method_version)
);
comment on table public.terrain_summary is
  'İP23: terrain indicators of a parcel for one boundary version (terrain-v1, uncalibrated). Insert-only; staff read, owners through parcel_terrain().';
create index terrain_summary_parcel_idx on public.terrain_summary (parcel_id, computed_at desc);
create index terrain_summary_org_idx on public.terrain_summary (org_id);
create index terrain_summary_boundary_idx on public.terrain_summary (boundary_id);

create trigger terrain_summary_insert_only before update or delete on public.terrain_summary
for each row execute function private.forbid_mutation();
create trigger terrain_summary_no_truncate before truncate on public.terrain_summary
for each statement execute function private.forbid_mutation();

select private.attach_demo_guard('public.terrain_summary');

alter table public.terrain_summary enable row level security;
revoke all on public.terrain_summary from anon, authenticated, service_role;
grant select on public.terrain_summary to authenticated, service_role;
create policy terrain_summary_select on public.terrain_summary for select to authenticated
  using (org_id in (select authz.user_org_ids()));

-- ---------------------------------------------------------------------------
-- 2. record_terrain
-- ---------------------------------------------------------------------------

-- Payload: {"summaries": [{parcel_id, boundary_id, source, values, geometry, method,
--   method_version, params, computed_at?}]}
-- The org comes from the parcel; the boundary must be one of that parcel. A demo
-- parcel is taken only when it lies on a real place. A summary already recorded
-- for (parcel, boundary, source, version) is skipped.
-- Returns {inserted, skipped}. Errors: invalid_input (detail: the field).
create function private.record_terrain(p_payload jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_item jsonb;
  v_i bigint;
  v_path text;
  v_parcel uuid;
  v_org uuid;
  v_boundary uuid;
  v_inserted integer := 0;
  v_skipped integer := 0;
  v_n integer;
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'invalid_input' using errcode = '22023', detail = 'payload';
  end if;
  perform private.weather_require(
    coalesce(jsonb_typeof(p_payload -> 'summaries'), 'null') in ('array', 'null'), 'summaries');
  perform pg_advisory_xact_lock(hashtextextended('private.record_terrain', 0));

  for v_item, v_i in
    select e.value, e.ordinality - 1
    from jsonb_array_elements(coalesce(nullif(p_payload -> 'summaries', 'null'::jsonb), '[]'::jsonb))
      with ordinality e
  loop
    v_path := format('summaries[%s]', v_i);
    perform private.weather_require(jsonb_typeof(v_item) = 'object', v_path);
    perform private.weather_require(
      coalesce(v_item ->> 'parcel_id', '') ~* '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$', v_path || '.parcel_id');
    v_parcel := (v_item ->> 'parcel_id')::uuid;
    select p.org_id into v_org from public.parcel p where p.id = v_parcel;
    perform private.weather_require(v_org is not null, v_path || '.parcel_id');
    -- A made-up demo parcel has no terrain; one on a real place does.
    perform private.weather_require(
      not private.is_demo_org(v_org) or private.is_demo_real_place(v_parcel), v_path || '.parcel_id');
    perform private.weather_require(
      coalesce(v_item ->> 'boundary_id', '') ~* '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$', v_path || '.boundary_id');
    v_boundary := (v_item ->> 'boundary_id')::uuid;
    perform private.weather_require(
      exists (select 1 from public.boundary b where b.id = v_boundary and b.parcel_id = v_parcel), v_path || '.boundary_id');
    perform private.weather_require(private.weather_field_text(v_item, 'source', v_path) = 'combined', v_path || '.source');
    perform private.weather_require(jsonb_typeof(v_item -> 'values') = 'object', v_path || '.values');
    perform private.weather_require(
      jsonb_typeof(v_item -> 'geometry') = 'object' and v_item -> 'geometry' ->> 'type' = 'FeatureCollection'
      and jsonb_typeof(v_item -> 'geometry' -> 'features') = 'array'
      and jsonb_array_length(v_item -> 'geometry' -> 'features') <= 200, v_path || '.geometry');
    perform private.weather_require(
      jsonb_typeof(v_item -> 'params') = 'object' and v_item -> 'params' -> 'calibrated' = 'false'::jsonb,
      v_path || '.params');

    begin
      insert into public.terrain_summary (
        org_id, parcel_id, boundary_id, source, values, geometry, method, method_version, params, computed_at)
      values (
        v_org, v_parcel, v_boundary, 'combined', v_item -> 'values', v_item -> 'geometry',
        private.weather_field_text(v_item, 'method', v_path),
        private.weather_field_text(v_item, 'method_version', v_path),
        v_item -> 'params',
        private.weather_field_time(v_item, 'computed_at', v_path, now()))
      on conflict (parcel_id, boundary_id, source, method_version) do nothing;
      get diagnostics v_n = row_count;
    exception when check_violation or not_null_violation or foreign_key_violation then
      raise exception 'invalid_input' using errcode = '22023', detail = v_path;
    end;
    v_inserted := v_inserted + v_n;
    v_skipped := v_skipped + 1 - v_n;
  end loop;
  return jsonb_build_object('inserted', v_inserted, 'skipped', v_skipped);
end;
$$;
comment on function private.record_terrain(jsonb) is
  'İP23: the only write path for terrain summaries (loader over psql; no API grant).';

-- ---------------------------------------------------------------------------
-- 3. Targets
-- ---------------------------------------------------------------------------

-- The newest boundary of every parcel that is not passive and not in a demo org
-- (unless on a real place), when it has no summary of the version yet. A redrawn
-- boundary is a new version and lists the parcel again.
create function private.terrain_targets(p_version text default 'terrain-v1')
returns table (parcel_id uuid, boundary_id uuid, boundary jsonb)
language sql
stable
set search_path = ''
as $$
  select p.id, b.id, extensions.st_asgeojson(b.geom)::jsonb
  from public.parcel p
  cross join lateral (
    select x.id, x.geom from public.boundary x where x.parcel_id = p.id order by x.version desc limit 1) b
  where p.status <> 'passive'
    and (not private.is_demo_org(p.org_id) or private.is_demo_real_place(p.id))
    and not exists (
      select 1 from public.terrain_summary t where t.boundary_id = b.id and t.method_version = p_version)
  order by p.id;
$$;
comment on function private.terrain_targets(text) is
  'İP23: parcels the terrain loader computes (newest boundary without a row of the version; not passive, not demo unless on a real place).';

-- ---------------------------------------------------------------------------
-- 4. The owner's line
-- ---------------------------------------------------------------------------

-- {version, elevation_m, slope_pct, slope_class, direction, relief_m, runoff}
-- of the newest boundary's terrain-v1 row, rounded for display: elevation 10 m
-- (GLO-30), slope percent and relief 0.5, upslope area in dönüm (1 ha = 10) to
-- 10, the smaller of the two sources' 30 m values. Null unless the slope and
-- the relief are reliable (and the aspect on a sloped parcel), the canopy data
-- is not suspect and at most half of the active trees are productive or old
-- (a suspect inventory).
-- direction is null for a flat parcel; runoff is null unless there is a runoff path.
-- Errors: forbidden.
create function public.parcel_terrain(p_parcel_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_ok uuid;
  v jsonb;
  v_trees integer;
  v_old integer;
  v_class text;
  v_slope float8;
  v_glo float8;
  v_relief float8;
  v_up float8;
begin
  select p.id into v_ok from public.parcel p
  where p.id = p_parcel_id
    and (p.org_id in (select authz.user_org_ids()) or p.id in (select authz.user_parcel_ids()));
  if v_ok is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select t.values into v
  from public.terrain_summary t
  where t.parcel_id = p_parcel_id and t.method_version = 'terrain-v1'
    and t.boundary_id = (select x.id from public.boundary x where x.parcel_id = p_parcel_id order by x.version desc limit 1)
  order by t.computed_at desc, t.created_at desc, t.id
  limit 1;
  if v is null or v -> 'slope_deg' ->> 'status' is distinct from 'ok'
     or v -> 'relief_p5_p95_m' ->> 'status' is distinct from 'ok'
     or coalesce((v -> 'canopy' ->> 'data_suspect')::boolean, true) then
    return null;
  end if;

  select count(*), count(*) filter (where age_class in ('productive', 'old')) into v_trees, v_old
  from public.tree where parcel_id = p_parcel_id and status = 'active';
  if v_old * 2 > v_trees then
    return null;
  end if;

  v_class := v ->> 'slope_class';
  v_slope := (v -> 'slope_deg' ->> 'gem')::float8;
  v_glo := (v -> 'elevation_m' ->> 'glo')::float8;
  v_relief := (v -> 'relief_p5_p95_m' ->> 'gem')::float8;
  -- A sloped parcel shows a compass direction: the two sources must agree on it.
  if v_class <> 'flat' and v -> 'aspect_deg' ->> 'status' is distinct from 'ok' then
    return null;
  end if;
  if v_class is null or v_slope is null or v_glo is null or v_relief is null then
    return null;
  end if;
  v_up := least((v -> 'upslope_area_ha' ->> 'gem')::float8, (v -> 'upslope_area_ha' ->> 'glo')::float8);

  return jsonb_build_object(
    'version', 'terrain-v1',
    'elevation_m', round(v_glo / 10) * 10,
    'slope_pct', round(tan(radians(v_slope)) * 100 * 2) / 2,
    'slope_class', v_class,
    'direction', case when v_class = 'flat' then null else v ->> 'direction' end,
    'relief_m', round(v_relief * 2) / 2,
    'runoff', case
      when v ->> 'runoff_path' = 'true' and jsonb_typeof(v -> 'runoff') = 'object' and v_up is not null
      then jsonb_build_object('upslope_donum', round(v_up) * 10, 'in', v -> 'runoff' ->> 'in', 'out', v -> 'runoff' ->> 'out')
      else null end);
end;
$$;
comment on function public.parcel_terrain(uuid) is
  'İP23: the owner''s rounded terrain line (elevation, slope, direction, relief, upslope water); null unless the data is reliable.';

-- ---------------------------------------------------------------------------
-- 5. Weather cell elevation difference
-- ---------------------------------------------------------------------------

-- As in 20261127100000, but elevation_diff_m (parcel - cell) is the GLO-30
-- elevation of the parcel's newest terrain-v1 row minus the cell's elevation;
-- null when either is unknown.
create or replace function private.parcel_weather_cell(p_parcel_id uuid, p_source text)
returns table (weather_cell_id uuid, distance_m double precision, elevation_diff_m double precision)
language sql
stable
set search_path = ''
as $$
  select c.id,
         extensions.st_distance(
           x.pt::extensions.geography,
           extensions.st_setsrid(extensions.st_makepoint(c.grid_lon::float8, c.grid_lat::float8), 4326)::extensions.geography),
         ((select t.values -> 'elevation_m' ->> 'glo'
           from public.terrain_summary t
           where t.parcel_id = p_parcel_id and t.method_version = 'terrain-v1'
             and t.boundary_id = (select b.id from public.boundary b where b.parcel_id = p_parcel_id order by b.version desc limit 1)
           order by t.computed_at desc, t.created_at desc, t.id
           limit 1)::double precision) - c.elevation_m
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
  'elevation difference (GLO-30 elevation of the newest terrain-v1 row minus the cell''s; null when unknown).';

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on function private.record_terrain(jsonb) from public, anon, authenticated, service_role;
revoke all on function private.terrain_targets(text) from public, anon, authenticated, service_role;
revoke all on function public.parcel_terrain(uuid) from public, anon;
grant execute on function public.parcel_terrain(uuid) to authenticated;
