-- İP23 water-flow animation of the demo descent (docs/arazi-katmani.md §9a,
-- docs/veri-modeli.md "Arazi katmanı (İP23)").
--
-- A 30 m grid of flow direction, speed and accumulation around a parcel (2 km
-- square), computed by the pipeline (`flow-v1`, uncalibrated) from the same filled
-- surface as the upslope area. Not a measurement. Only the demo reads it.
--
-- 1. Table: public.terrain_flow_field. Insert-only, demo guarded, staff read.
-- 2. private.flow_field_valid(): the shape and limits of `field`.
-- 3. private.record_terrain_flow(payload): the only write path (loader over psql).
-- 4. private.terrain_flow_targets(): the parcels the loader computes.
-- 5. public.parcel_flow_field(): the demo's read; null for every real parcel.

-- ---------------------------------------------------------------------------
-- 1. Shape check
-- ---------------------------------------------------------------------------

-- {bbox: [w, s, e, n], cols, rows, dir, speed, acc}: cols and rows 1..100, three
-- integer arrays of length cols x rows, dir 0..359, speed and acc 0..100.
create function private.flow_field_valid(p_field jsonb)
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
  foreach v_key in array array['dir', 'speed', 'acc'] loop
    v_hi := case when v_key = 'dir' then 359 else 100 end;
    if jsonb_typeof(p_field -> v_key) is distinct from 'array' or jsonb_array_length(p_field -> v_key) <> v_cols * v_rows then
      return false;
    end if;
    select coalesce(bool_and(jsonb_typeof(e) = 'number' and e::text ~ '^[0-9]{1,3}$'
                             and case when e::text ~ '^[0-9]{1,3}$' then e::text::integer <= v_hi else false end), true)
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
  'İP23: the shape and limits of a flow field (cols and rows at most 100, integer arrays of cols x rows, dir 0-359, speed and acc 0-100).';

-- ---------------------------------------------------------------------------
-- 2. Table
-- ---------------------------------------------------------------------------

create table public.terrain_flow_field (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  parcel_id uuid not null,
  -- The boundary version the field was computed for; a redrawn boundary is a new target.
  boundary_id uuid not null references public.boundary (id),
  field jsonb not null check (private.flow_field_valid(field)),
  method text not null check (length(btrim(method)) between 1 and 80),
  method_version text not null check (length(btrim(method_version)) between 1 and 80),
  -- The parameter set; every row says it is not calibrated.
  params jsonb not null check (jsonb_typeof(params) = 'object' and params -> 'calibrated' = 'false'::jsonb),
  computed_at timestamptz not null,
  created_at timestamptz not null default now(),
  foreign key (parcel_id, org_id) references public.parcel (id, org_id),
  unique (parcel_id, boundary_id, method_version)
);
comment on table public.terrain_flow_field is
  'İP23: flow direction, speed and accumulation grid around a demo parcel for one boundary version (flow-v1, uncalibrated). Insert-only; staff read, the demo through parcel_flow_field().';
create index terrain_flow_field_parcel_idx on public.terrain_flow_field (parcel_id, computed_at desc);
create index terrain_flow_field_org_idx on public.terrain_flow_field (org_id);
create index terrain_flow_field_boundary_idx on public.terrain_flow_field (boundary_id);

create trigger terrain_flow_field_insert_only before update or delete on public.terrain_flow_field
for each row execute function private.forbid_mutation();
create trigger terrain_flow_field_no_truncate before truncate on public.terrain_flow_field
for each statement execute function private.forbid_mutation();

select private.attach_demo_guard('public.terrain_flow_field');

alter table public.terrain_flow_field enable row level security;
revoke all on public.terrain_flow_field from anon, authenticated, service_role;
grant select on public.terrain_flow_field to authenticated, service_role;
create policy terrain_flow_field_select on public.terrain_flow_field for select to authenticated
  using (org_id in (select authz.user_org_ids()));

-- ---------------------------------------------------------------------------
-- 3. record_terrain_flow
-- ---------------------------------------------------------------------------

-- Payload: {"flows": [{parcel_id, boundary_id, field, method, method_version,
--   params, computed_at?}]}
-- As record_terrain: the org comes from the parcel, the boundary must be one of
-- that parcel, only a demo parcel on a real place is taken (the feature is
-- demo-only, owner decision 3 Dec 2026), a field already
-- recorded for (parcel, boundary, version) is skipped.
-- Returns {inserted, skipped}. Errors: invalid_input (detail: the field).
create function private.record_terrain_flow(p_payload jsonb)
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
    select p.org_id into v_org from public.parcel p where p.id = v_parcel;
    perform private.weather_require(v_org is not null, v_path || '.parcel_id');
    -- Demo-only: a real parcel gets no flow field, and a made-up demo parcel has no terrain.
    perform private.weather_require(
      private.is_demo_org(v_org) and private.is_demo_real_place(v_parcel), v_path || '.parcel_id');
    perform private.weather_require(
      coalesce(v_item ->> 'boundary_id', '') ~* '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$', v_path || '.boundary_id');
    v_boundary := (v_item ->> 'boundary_id')::uuid;
    perform private.weather_require(
      exists (select 1 from public.boundary b where b.id = v_boundary and b.parcel_id = v_parcel), v_path || '.boundary_id');
    perform private.weather_require(private.flow_field_valid(v_item -> 'field'), v_path || '.field');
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
  'İP23: the only write path for flow fields (loader over psql; no API grant).';

-- ---------------------------------------------------------------------------
-- 4. Targets
-- ---------------------------------------------------------------------------

-- Demo parcels on a real place (the feature is demo-only), without a flow field of
-- the version for their newest boundary.
create function private.terrain_flow_targets(p_version text default 'flow-v1')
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
    and private.is_demo_org(p.org_id)
    and private.is_demo_real_place(p.id)
    and not exists (
      select 1 from public.terrain_flow_field t where t.boundary_id = b.id and t.method_version = p_version)
  order by p.id;
$$;
comment on function private.terrain_flow_targets(text) is
  'İP23: parcels the flow loader computes (newest boundary without a row of the version; not passive; demo org on a real place only).';

-- ---------------------------------------------------------------------------
-- 5. The demo's read
-- ---------------------------------------------------------------------------

-- {version, field} of the newest boundary's flow-v1 row; null unless the parcel is
-- in the demo org (real parcels show no flow, even for staff and owners).
-- Errors: forbidden.
create function public.parcel_flow_field(p_parcel_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_field jsonb;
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
  select t.field into v_field
  from public.terrain_flow_field t
  where t.parcel_id = p_parcel_id and t.method_version = 'flow-v1'
    and t.boundary_id = (select x.id from public.boundary x where x.parcel_id = p_parcel_id order by x.version desc limit 1)
  order by t.computed_at desc, t.created_at desc, t.id
  limit 1;
  if v_field is null then
    return null;
  end if;
  return jsonb_build_object('version', 'flow-v1', 'field', v_field);
end;
$$;
comment on function public.parcel_flow_field(uuid) is
  'İP23: the demo parcel''s water-flow grid {version, field}; null for every real parcel and when there is no row.';

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on function private.flow_field_valid(jsonb) from public, anon, authenticated, service_role;
revoke all on function private.record_terrain_flow(jsonb) from public, anon, authenticated, service_role;
revoke all on function private.terrain_flow_targets(text) from public, anon, authenticated, service_role;
revoke all on function public.parcel_flow_field(uuid) from public, anon;
grant execute on function public.parcel_flow_field(uuid) to authenticated;
