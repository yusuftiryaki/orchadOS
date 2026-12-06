-- workability-v3: robots work 07:00-24:00 when the weather allows
-- (docs/superpowers/specs/2026-12-06-calisma-saatleri-design.md, package W;
-- docs/uzman-ajan-onerileri.md §14; docs/calisma-takvimi.md "workability-v3").
--
-- 1. Forecast steps carry the cloud cover (MET cloud_area_fraction, `cloud`,
--    0-100 %): public.record_weather_forecast validates and keeps it. No new
--    column: steps are jsonb (private.weather_forecast.steps); older runs
--    simply have no cloud, which the engine reads as a clear sky.
-- 2. public.parcel_night_setting: the parcel's two night flags (§4.2),
--    night_spraying_blocked (a house, an apiary or a low settlement nearby:
--    no spraying after sunset) and night_irrigated (irrigated at night: no
--    tillage or mowing after sunset). One row per parcel, no row = both off. Org
--    members and the parcel's owners read; field staff and ops write (under
--    row level security, like parcel_robot_note). Demo write guard.
-- 3. private.work_forecast_payload (work_forecast and the planner claim): a
--    parcel entry carries "night_spraying_blocked": true and
--    "night_irrigated": true when set (keys left out when off, so entries of
--    unflagged parcels are as before).

-- ---------------------------------------------------------------------------
-- 1. Cloud cover in forecast steps
-- ---------------------------------------------------------------------------

create or replace function public.record_weather_forecast(p_payload jsonb)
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
      -- workability-v3: cloud, like fog, is an optional percentage.
      foreach v_key in array array['rh', 'fog', 'cloud'] loop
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
        'fog', v_item -> 'fog', 'cloud', v_item -> 'cloud', 'tn', v_item -> 'tn', 'tx', v_item -> 'tx',
        'sym', v_item -> 'sym')));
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
  'once per issued_at. Steps: at, h, t, rh, w, p, fog?, cloud? (workability-v3), tn?, tx?, sym?. '
  'Errors: invalid_input (detail: the field).';
comment on column private.weather_forecast.steps is
  '[{at, h, t, rh, w, p, fog?, cloud?, tn?, tx?, sym?}], ascending (docs/calisma-takvimi.md §2); cloud since workability-v3.';

-- ---------------------------------------------------------------------------
-- 2. Parcel night flags
-- ---------------------------------------------------------------------------

create table public.parcel_night_setting (
  parcel_id uuid primary key,
  org_id uuid not null,
  night_spraying_blocked boolean not null default false,
  night_irrigated boolean not null default false,
  updated_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (parcel_id, org_id) references public.parcel (id, org_id) on delete cascade
);
comment on table public.parcel_night_setting is
  'workability-v3 (§4.2): night flags of a parcel. night_spraying_blocked: a house, an apiary or a low settlement '
  'nearby, no spraying after sunset; night_irrigated: irrigated at night, no tillage or mowing after sunset. No row: both off. '
  'Staff write, owners read.';
create index parcel_night_setting_org_idx on public.parcel_night_setting (org_id);
alter table public.parcel_night_setting enable row level security;
select private.attach_demo_guard('public.parcel_night_setting');

create function private.touch_parcel_night_setting()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end;
$$;
create trigger parcel_night_setting_touch before insert or update on public.parcel_night_setting
for each row execute function private.touch_parcel_night_setting();

-- Org members and the parcel's owners read; field staff and ops write.
create policy parcel_night_setting_select on public.parcel_night_setting for select to authenticated
  using (org_id in (select authz.user_org_ids()) or parcel_id in (select authz.user_parcel_ids('{owner}')));
create policy parcel_night_setting_insert on public.parcel_night_setting for insert to authenticated
  with check (org_id in (select authz.user_org_ids('{field_staff,ops}')));
create policy parcel_night_setting_update on public.parcel_night_setting for update to authenticated
  using (org_id in (select authz.user_org_ids('{field_staff,ops}')))
  with check (org_id in (select authz.user_org_ids('{field_staff,ops}')));
-- update also on parcel_id and org_id: PostgREST's upsert (on conflict do
-- update) sets every given column. The update policy's with check and the
-- composite foreign key keep the row in the parcel's org.
grant select on public.parcel_night_setting to authenticated;
grant insert (parcel_id, org_id, night_spraying_blocked, night_irrigated),
      update (parcel_id, org_id, night_spraying_blocked, night_irrigated)
  on public.parcel_night_setting to authenticated;

-- ---------------------------------------------------------------------------
-- 3. The flags in the forecast payload (work_forecast and the planner)
-- ---------------------------------------------------------------------------

create or replace function private.work_forecast_payload(p_parcel_ids uuid[], p_as_of timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_parcels jsonb;
  v_cells jsonb;
begin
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
              'cell', private.forecast_cell_key(p.grid_lat, p.grid_lon))
              || case when s.night_spraying_blocked then '{"night_spraying_blocked": true}'::jsonb
                      else '{}'::jsonb end
              || case when s.night_irrigated then '{"night_irrigated": true}'::jsonb
                      else '{}'::jsonb end
              order by p.n)
     from place p
     left join public.parcel_night_setting s on s.parcel_id = p.id),
    (select coalesce(jsonb_object_agg(
              private.forecast_cell_key(c.grid_lat, c.grid_lon),
              private.forecast_cell(c.grid_lat, c.grid_lon, p_as_of)), '{}'::jsonb)
     from (select distinct p.grid_lat, p.grid_lon from place p where p.grid_lat is not null) c)
  into v_parcels, v_cells;

  return jsonb_build_object(
    -- With microseconds: passing it back as p_as_of reads the same rows.
    'as_of', to_char(p_as_of at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'parcels', coalesce(v_parcels, '[]'::jsonb),
    'cells', v_cells
  );
end;
$$;
