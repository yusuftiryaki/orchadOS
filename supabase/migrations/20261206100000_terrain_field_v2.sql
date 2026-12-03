-- İP23 Faz 2, terrain view (docs/superpowers/specs/2026-12-03-arazi-gorunumu-design.md,
-- docs/arazi-katmani.md §5, §9a; docs/veri-modeli.md "Arazi katmanı (İP23)").
--
-- The water-flow field grows into a terrain field (`flow-v2`): flow-v1's arrays plus
-- elevation and slope for the owner's and staff's map layers (Kot, Eğim, Su yolu). It
-- is computed for every active parcel, not only the demo (owner decision 3 Dec 2026),
-- and read by everyone who can read the parcel. flow-v1 rows stay.
--
-- 1. private.flow_field_valid(): also accepts elev, elev_min_m and slope (all or none).
-- 2. terrain_flow_field: a flow-v2 row carries elevation and slope.
-- 3. private.record_terrain_flow(): real parcels again; made-up demo parcels still not.
-- 4. private.terrain_flow_targets(): non-passive real parcels and demo parcels on a
--    real place lacking a row of the version (default flow-v2).
-- 5. public.parcel_flow_field(p_parcel_id, p_version): open to every reader of the parcel.

-- ---------------------------------------------------------------------------
-- 1. Shape check
-- ---------------------------------------------------------------------------

-- flow-v1: {bbox: [w, s, e, n], cols, rows, dir, speed, acc}: cols and rows 1..100,
-- integer arrays of length cols x rows, dir 0..359, speed and acc 0..100.
-- flow-v2 adds, all three or none: elev (integer dm above the field's lowest cell,
-- 0..20000) and slope (integer percent x 10, 0..1000), arrays of cols x rows, and
-- elev_min_m (a number, -500..9000).
create or replace function private.flow_field_valid(p_field jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_cols integer;
  v_rows integer;
  v_key text;
  v_hi integer;
  v_ok boolean;
  v_keys text[] := array['dir', 'speed', 'acc'];
  v_terrain integer;
begin
  if p_field is null or jsonb_typeof(p_field) <> 'object' then
    return false;
  end if;
  if jsonb_typeof(p_field -> 'bbox') is distinct from 'array' or jsonb_array_length(p_field -> 'bbox') <> 4
     or exists (select 1 from jsonb_array_elements(p_field -> 'bbox') e where jsonb_typeof(e) <> 'number') then
    return false;
  end if;
  if not ((p_field -> 'bbox' ->> 0)::float8 between -180 and 180 and (p_field -> 'bbox' ->> 2)::float8 between -180 and 180
          and (p_field -> 'bbox' ->> 1)::float8 between -90 and 90 and (p_field -> 'bbox' ->> 3)::float8 between -90 and 90
          and (p_field -> 'bbox' ->> 0)::float8 < (p_field -> 'bbox' ->> 2)::float8
          and (p_field -> 'bbox' ->> 1)::float8 < (p_field -> 'bbox' ->> 3)::float8) then
    return false;
  end if;
  if coalesce(p_field ->> 'cols', '') !~ '^[0-9]{1,3}$' or coalesce(p_field ->> 'rows', '') !~ '^[0-9]{1,3}$' then
    return false;
  end if;
  v_cols := (p_field ->> 'cols')::integer;
  v_rows := (p_field ->> 'rows')::integer;
  if v_cols not between 1 and 100 or v_rows not between 1 and 100 then
    return false;
  end if;
  -- The terrain keys of flow-v2: all three or none.
  v_terrain := (p_field ? 'elev')::integer + (p_field ? 'slope')::integer + (p_field ? 'elev_min_m')::integer;
  if v_terrain not in (0, 3) then
    return false;
  end if;
  if v_terrain = 3 then
    if jsonb_typeof(p_field -> 'elev_min_m') is distinct from 'number'
       or (p_field ->> 'elev_min_m')::float8 not between -500 and 9000 then
      return false;
    end if;
    v_keys := v_keys || array['elev', 'slope'];
  end if;
  foreach v_key in array v_keys loop
    v_hi := case v_key when 'dir' then 359 when 'elev' then 20000 when 'slope' then 1000 else 100 end;
    if jsonb_typeof(p_field -> v_key) is distinct from 'array' or jsonb_array_length(p_field -> v_key) <> v_cols * v_rows then
      return false;
    end if;
    select coalesce(bool_and(jsonb_typeof(e) = 'number' and e::text ~ '^[0-9]{1,5}$'
                             and case when e::text ~ '^[0-9]{1,5}$' then e::text::integer <= v_hi else false end), true)
    into v_ok
    from jsonb_array_elements(p_field -> v_key) e;
    if not v_ok then
      return false;
    end if;
  end loop;
  return true;
end;
$$;
comment on function private.flow_field_valid(jsonb) is
  'İP23: the shape and limits of a flow field (cols and rows at most 100, integer arrays of cols x rows, dir 0-359, speed and acc 0-100; flow-v2 also elev 0-20000 dm, slope 0-1000 (percent x 10), elev_min_m).';

-- ---------------------------------------------------------------------------
-- 2. Table
-- ---------------------------------------------------------------------------

alter table public.terrain_flow_field
  add constraint terrain_flow_field_v2_terrain
  check (method_version <> 'flow-v2' or (field ? 'elev' and field ? 'slope' and field ? 'elev_min_m'));
comment on table public.terrain_flow_field is
  'İP23: the terrain field around a parcel for one boundary version: flow direction, speed and accumulation (flow-v1), plus elevation and slope (flow-v2); uncalibrated. Insert-only; staff read, every reader of the parcel through parcel_flow_field().';

-- ---------------------------------------------------------------------------
-- 3. record_terrain_flow
-- ---------------------------------------------------------------------------

-- Payload: {"flows": [{parcel_id, boundary_id, field, method, method_version,
--   params, computed_at?}]}
-- As record_terrain: the org comes from the parcel, the boundary must be one of
-- that parcel, a demo parcel is taken only on a real place (a made-up one has no
-- terrain), a flow-v2 field carries elevation and slope, a field already recorded
-- for (parcel, boundary, version) is skipped.
-- Returns {inserted, skipped}. Errors: invalid_input (detail: the field).
create or replace function private.record_terrain_flow(p_payload jsonb)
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
    coalesce(jsonb_typeof(p_payload -> 'flows'), 'null') in ('array', 'null'), 'flows');
  perform pg_advisory_xact_lock(hashtextextended('private.record_terrain_flow', 0));

  for v_item, v_i in
    select e.value, e.ordinality - 1
    from jsonb_array_elements(coalesce(nullif(p_payload -> 'flows', 'null'::jsonb), '[]'::jsonb))
      with ordinality e
  loop
    v_path := format('flows[%s]', v_i);
    perform private.weather_require(jsonb_typeof(v_item) = 'object', v_path);
    perform private.weather_require(
      coalesce(v_item ->> 'parcel_id', '') ~* '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$', v_path || '.parcel_id');
    v_parcel := (v_item ->> 'parcel_id')::uuid;
    v_org := null;
    select p.org_id into v_org from public.parcel p where p.id = v_parcel;
    perform private.weather_require(v_org is not null, v_path || '.parcel_id');
    -- A made-up demo parcel has no terrain; every other parcel may have a field.
    perform private.weather_require(
      not private.is_demo_org(v_org) or private.is_demo_real_place(v_parcel), v_path || '.parcel_id');
    perform private.weather_require(
      coalesce(v_item ->> 'boundary_id', '') ~* '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$', v_path || '.boundary_id');
    v_boundary := (v_item ->> 'boundary_id')::uuid;
    perform private.weather_require(
      exists (select 1 from public.boundary b where b.id = v_boundary and b.parcel_id = v_parcel), v_path || '.boundary_id');
    perform private.weather_require(private.flow_field_valid(v_item -> 'field'), v_path || '.field');
    perform private.weather_require(
      v_item ->> 'method_version' is distinct from 'flow-v2' or (v_item -> 'field') ? 'elev', v_path || '.field');
    perform private.weather_require(
      jsonb_typeof(v_item -> 'params') = 'object' and v_item -> 'params' -> 'calibrated' = 'false'::jsonb,
      v_path || '.params');

    begin
      insert into public.terrain_flow_field (
        org_id, parcel_id, boundary_id, field, method, method_version, params, computed_at)
      values (
        v_org, v_parcel, v_boundary, v_item -> 'field',
        private.weather_field_text(v_item, 'method', v_path),
        private.weather_field_text(v_item, 'method_version', v_path),
        v_item -> 'params',
        private.weather_field_time(v_item, 'computed_at', v_path, now()))
      on conflict (parcel_id, boundary_id, method_version) do nothing;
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
comment on function private.record_terrain_flow(jsonb) is
  'İP23: the only write path for flow and terrain fields (loader over psql; no API grant).';

-- ---------------------------------------------------------------------------
-- 4. Targets
-- ---------------------------------------------------------------------------

-- Every parcel that is not passive and not a made-up demo parcel (as terrain-v1),
-- without a field of the version for its newest boundary.
drop function private.terrain_flow_targets(text);
create function private.terrain_flow_targets(p_version text default 'flow-v2')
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
      select 1 from public.terrain_flow_field t where t.boundary_id = b.id and t.method_version = p_version)
  order by p.id;
$$;
comment on function private.terrain_flow_targets(text) is
  'İP23: parcels the field loader computes (newest boundary without a row of the version; not passive; a demo parcel only on a real place).';

-- ---------------------------------------------------------------------------
-- 5. The read of every parcel reader
-- ---------------------------------------------------------------------------

-- {version, field} of the newest boundary's row of p_version; without a version the
-- newest one recorded (flow-v2 before flow-v1). Null when there is no such row (and
-- for a made-up demo parcel, which has none). Readers: the parcel's org (staff,
-- owner), its viewers and the demo visitor (authz). Errors: forbidden.
drop function public.parcel_flow_field(uuid);
create function public.parcel_flow_field(p_parcel_id uuid, p_version text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_row record;
begin
  select p.org_id into v_org from public.parcel p
  where p.id = p_parcel_id
    and (p.org_id in (select authz.user_org_ids()) or p.id in (select authz.user_parcel_ids()));
  if v_org is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if private.is_demo_org(v_org) and not private.is_demo_real_place(p_parcel_id) then
    return null;
  end if;
  select t.field, t.method_version into v_row
  from public.terrain_flow_field t
  where t.parcel_id = p_parcel_id
    and (p_version is null or t.method_version = p_version)
    and t.method_version in ('flow-v1', 'flow-v2')
    and t.boundary_id = (select x.id from public.boundary x where x.parcel_id = p_parcel_id order by x.version desc limit 1)
  -- Newest version by an explicit rank, not by text: 'flow-v10' would sort
  -- before 'flow-v2'. A new version adds its rank here.
  order by case t.method_version when 'flow-v2' then 2 when 'flow-v1' then 1 else 0 end desc,
    t.computed_at desc, t.created_at desc, t.id
  limit 1;
  if v_row.field is null then
    return null;
  end if;
  return jsonb_build_object('version', v_row.method_version, 'field', v_row.field);
end;
$$;
comment on function public.parcel_flow_field(uuid, text) is
  'İP23: the parcel''s terrain field {version, field} for every reader of the parcel (newest version unless p_version); null when there is no row.';

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on function private.flow_field_valid(jsonb) from public, anon, authenticated, service_role;
revoke all on function private.record_terrain_flow(jsonb) from public, anon, authenticated, service_role;
revoke all on function private.terrain_flow_targets(text) from public, anon, authenticated, service_role;
revoke all on function public.parcel_flow_field(uuid, text) from public, anon;
grant execute on function public.parcel_flow_field(uuid, text) to authenticated;
