-- Multi-service robot fleet, 1/3: catalogue, attachments, request parameters
-- (docs/superpowers/specs/2026-12-03-coklu-hizmet-design.md §5.1–5.3;
-- docs/veri-modeli.md "Çok hizmetli filo").
--
-- 1. public.service_type: work_mode (area_coverage | per_tree |
--    hourly_rental), param_schema (orchados.params/1, the web form is made
--    from it), notice_name (the service's name in owner messages),
--    rental_min_minutes and rental_step_minutes (hourly rental).
--    private.service_params_check: the server's check of a request's
--    parameters (the same rules as supabase/functions/_shared/service-params.ts;
--    shared vectors).
-- 2. public.attachment_model (global lookup, like robot_model: sprayer, tiller,
--    carrier; tank volume; defaults such as the tiller's radius and depth) and
--    public.robot_attachment (what is mounted on a robot, history; ops mounts
--    and removes by hand: ops_set_robot_attachment).
-- 3. public.service_type_robot_model: the work rate of a (service, model)
--    pair (m²/h for area work, trees/h per tree) and the attachment the
--    service needs. robot_model.mow_rate_m2_h moves to the mowing pairs; the
--    column stays as the model's mowing figure (the planner's fallback for a
--    mowing pair without a rate), so mowing plans the same.
-- 4. public.station: chemical_storage and fill_point (spraying fills there).
-- 5. Prices per hour: price_list_service_item.unit (donum | hour), set from
--    the service's work mode. service-v1's hour twin: minutes / 60 × price,
--    the minimum fee, VAT.
-- 6. public.service_request: params, param_schema_version, price_unit,
--    rental_start and rental_end (hourly rental: the owner's window).
--    customer_request_service takes p_params; service_offers names the work
--    mode, the price unit, the schema and the notice name.
-- 7. Jobs of robot services record the robot as performer by default.
--
-- Error codes as 20261106100100_service_layer.sql; invalid_input with detail
-- params.<field> and the check's code as hint (required, type, min, max,
-- step, length, option, unknown, schema; hourly rental also order,
-- min_duration, hours, too_far); withdrawal_period (P0001) with the earliest
-- day for a rental day inside the withdrawal period; invalid_input
-- robot_busy / attachment for ops_set_robot_attachment.

-- ---------------------------------------------------------------------------
-- 0. Audit entity types
-- ---------------------------------------------------------------------------

alter table public.audit_event drop constraint audit_event_entity_type_check;
alter table public.audit_event add constraint audit_event_entity_type_check
  check (entity_type in (
    'signup', 'consent', 'billing_profile', 'owner_profile', 'application', 'application_garden',
    'quote', 'order', 'payment', 'refund', 'price_list', 'package', 'billing_setting', 'garden_removal',
    'staff_profile', 'media_suppression', 'boundary', 'boundary_dispute', 'viewer_invitation', 'kvkk_request',
    'session', 'missed_visit', 'visit_reconciliation', 'parcel',
    'service_type', 'service_request',
    -- Robot bridge.
    'robot', 'robot_mission',
    -- Fleet planner.
    'station', 'plan_assignment', 'fleet_planner',
    -- Multi-service fleet.
    'robot_attachment', 'prescription', 'chemical_stock', 'spray_preparation'
  ));

-- ---------------------------------------------------------------------------
-- 1. Parameter schemas
-- ---------------------------------------------------------------------------

-- A well formed orchados.params/1 schema (service-params.ts schemaProblem).
create function private.service_params_schema_ok(p_schema jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  f jsonb;
  o jsonb;
  v_keys text[] := '{}';
  v_key text;
  n text;
begin
  if jsonb_typeof(p_schema) is distinct from 'object' or p_schema ->> 'schema' is distinct from 'orchados.params/1'
     or jsonb_typeof(p_schema -> 'version') is distinct from 'number'
     or (p_schema ->> 'version')::numeric <> trunc((p_schema ->> 'version')::numeric)
     or (p_schema ->> 'version')::numeric < 1
     or jsonb_typeof(p_schema -> 'fields') is distinct from 'array'
     or jsonb_array_length(p_schema -> 'fields') > 20 then
    return false;
  end if;
  for f in select * from jsonb_array_elements(p_schema -> 'fields') loop
    v_key := f ->> 'key';
    if jsonb_typeof(f) <> 'object' or jsonb_typeof(f -> 'key') is distinct from 'string'
       or v_key !~ '^[a-z][a-z0-9_]{0,31}$' or v_key = any (v_keys)
       or coalesce(f ->> 'type', '') not in ('number', 'text', 'choice', 'row_list', 'date', 'time')
       or jsonb_typeof(f -> 'label') is distinct from 'string'
       or length(btrim(f ->> 'label')) = 0 or length(f ->> 'label') > 80 then
      return false;
    end if;
    v_keys := v_keys || v_key;
    foreach n in array array['min', 'max', 'step'] loop
      if f ? n and jsonb_typeof(f -> n) <> 'number' then
        return false;
      end if;
    end loop;
    if (f ? 'step' and (f ->> 'step')::numeric <= 0)
       or (f ? 'min' and f ? 'max' and (f ->> 'min')::numeric > (f ->> 'max')::numeric) then
      return false;
    end if;
    if f ->> 'type' = 'choice' then
      if jsonb_typeof(f -> 'options') is distinct from 'array' or jsonb_array_length(f -> 'options') = 0 then
        return false;
      end if;
      for o in select * from jsonb_array_elements(f -> 'options') loop
        if jsonb_typeof(o) <> 'object' or jsonb_typeof(o -> 'value') is distinct from 'string'
           or jsonb_typeof(o -> 'label') is distinct from 'string' then
          return false;
        end if;
      end loop;
    end if;
    if f ? 'max_length' and (jsonb_typeof(f -> 'max_length') <> 'number'
         or (f ->> 'max_length')::numeric <> trunc((f ->> 'max_length')::numeric)
         or (f ->> 'max_length')::numeric not between 1 and 1000) then
      return false;
    end if;
  end loop;
  return true;
end;
$$;

create function private.service_params_fail(p_field text, p_code text)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  raise exception 'invalid_input' using errcode = '22023', detail = 'params.' || p_field, hint = p_code;
end;
$$;

-- Checks a request's parameters against a schema and returns them normalized
-- (service-params.ts checkParams; the first problem in schema order raises
-- invalid_input, detail params.<field>, hint the code).
create function private.service_params_check(p_schema jsonb, p_params jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  f jsonb;
  v jsonb;
  v_key text;
  v_type text;
  v_out jsonb := '{}';
  v_num numeric;
  v_base numeric;
  v_step numeric;
  v_n numeric;
  v_text text;
  v_rows integer[];
  v_date date;
  v_minutes integer;
  v_dec integer;
begin
  if not private.service_params_schema_ok(p_schema) then
    perform private.service_params_fail('schema', 'schema');
  end if;
  if p_params is null or jsonb_typeof(p_params) = 'null' then
    p_params := '{}';
  end if;
  if jsonb_typeof(p_params) <> 'object' then
    perform private.service_params_fail('params', 'type');
  end if;
  for v_key in select k from jsonb_object_keys(p_params) k order by k collate "C" loop
    if not exists (select 1 from jsonb_array_elements(p_schema -> 'fields') x where x ->> 'key' = v_key) then
      perform private.service_params_fail(v_key, 'unknown');
    end if;
  end loop;
  for f in select * from jsonb_array_elements(p_schema -> 'fields') loop
    v_key := f ->> 'key';
    v_type := f ->> 'type';
    v := p_params -> v_key;
    -- Missing: absent, null, a blank text, an empty list.
    if v is null or jsonb_typeof(v) = 'null'
       or (jsonb_typeof(v) = 'string' and btrim(v #>> '{}') = '')
       or (jsonb_typeof(v) = 'array' and jsonb_array_length(v) = 0) then
      if coalesce((f ->> 'optional')::boolean, false) then
        continue;
      end if;
      perform private.service_params_fail(v_key, 'required');
    end if;
    if v_type = 'number' then
      if jsonb_typeof(v) <> 'number' then
        perform private.service_params_fail(v_key, 'type');
      end if;
      v_num := (v #>> '{}')::numeric;
      if f ? 'min' and v_num < (f ->> 'min')::numeric - 1e-9 then
        perform private.service_params_fail(v_key, 'min');
      end if;
      if f ? 'max' and v_num > (f ->> 'max')::numeric + 1e-9 then
        perform private.service_params_fail(v_key, 'max');
      end if;
      if f ? 'step' then
        v_step := (f ->> 'step')::numeric;
        v_base := coalesce((f ->> 'min')::numeric, 0);
        v_n := (v_num - v_base) / v_step;
        if abs(v_n - round(v_n)) >= 1e-9 * greatest(1, abs(v_n)) then
          perform private.service_params_fail(v_key, 'step');
        end if;
        v_dec := least(6, coalesce(length(split_part(f ->> 'step', '.', 2)), 0));
      else
        v_dec := 6;
      end if;
      v_out := v_out || jsonb_build_object(v_key, trim_scale(round(v_num, v_dec)));
    elsif v_type = 'text' then
      if jsonb_typeof(v) <> 'string' then
        perform private.service_params_fail(v_key, 'type');
      end if;
      v_text := btrim(v #>> '{}');
      if length(v_text) > coalesce((f ->> 'max_length')::integer, 200) then
        perform private.service_params_fail(v_key, 'length');
      end if;
      v_out := v_out || jsonb_build_object(v_key, v_text);
    elsif v_type = 'choice' then
      if jsonb_typeof(v) <> 'string' then
        perform private.service_params_fail(v_key, 'type');
      end if;
      if not exists (select 1 from jsonb_array_elements(f -> 'options') o where o ->> 'value' = v #>> '{}') then
        perform private.service_params_fail(v_key, 'option');
      end if;
      v_out := v_out || jsonb_build_object(v_key, v #>> '{}');
    elsif v_type = 'row_list' then
      if jsonb_typeof(v) <> 'array' then
        perform private.service_params_fail(v_key, 'type');
      end if;
      if jsonb_array_length(v) > 200 then
        perform private.service_params_fail(v_key, 'length');
      end if;
      if exists (
        select 1 from jsonb_array_elements(v) e
        where jsonb_typeof(e) <> 'number' or (e #>> '{}')::numeric <> trunc((e #>> '{}')::numeric)
          or (e #>> '{}')::numeric not between 1 and 9999
      ) then
        perform private.service_params_fail(v_key, 'type');
      end if;
      select array_agg(distinct (e #>> '{}')::integer order by (e #>> '{}')::integer) into v_rows
      from jsonb_array_elements(v) e;
      v_out := v_out || jsonb_build_object(v_key, to_jsonb(v_rows));
    elsif v_type = 'date' then
      v_text := v #>> '{}';
      if jsonb_typeof(v) <> 'string' or v_text !~ '^\d{4}-\d{2}-\d{2}$' then
        perform private.service_params_fail(v_key, 'type');
      end if;
      begin
        v_date := v_text::date;
      exception when others then
        v_date := null;
      end;
      if v_date is null or to_char(v_date, 'YYYY-MM-DD') <> v_text then
        perform private.service_params_fail(v_key, 'type');
      end if;
      v_out := v_out || jsonb_build_object(v_key, v_text);
    elsif v_type = 'time' then
      v_text := v #>> '{}';
      if jsonb_typeof(v) <> 'string' or v_text !~ '^([01]\d|2[0-3]):[0-5]\d$' then
        perform private.service_params_fail(v_key, 'type');
      end if;
      v_minutes := split_part(v_text, ':', 1)::integer * 60 + split_part(v_text, ':', 2)::integer;
      if f ? 'step' then
        v_n := v_minutes / (f ->> 'step')::numeric;
        if abs(v_n - round(v_n)) >= 1e-9 * greatest(1, abs(v_n)) then
          perform private.service_params_fail(v_key, 'step');
        end if;
      end if;
      v_out := v_out || jsonb_build_object(v_key, v_text);
    end if;
  end loop;
  return v_out;
end;
$$;
comment on function private.service_params_check(jsonb, jsonb) is
  'Multi-service fleet: checks parameters against an orchados.params/1 schema and returns them normalized; invalid_input detail params.<field>, hint the code (service-params.ts).';

-- A rental service's schema has date, start and end of the right types.
create function private.service_rental_schema_ok(p_schema jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select (select count(*) from jsonb_array_elements(p_schema -> 'fields') f
          where (f ->> 'key', f ->> 'type') in (('date', 'date'), ('start', 'time'), ('end', 'time'))
            and not coalesce((f ->> 'optional')::boolean, false)) = 3;
$$;

alter table public.service_type
  add column work_mode text not null default 'area_coverage'
    check (work_mode in ('area_coverage', 'per_tree', 'hourly_rental')),
  add column param_schema jsonb not null default '{"schema": "orchados.params/1", "version": 1, "fields": []}'
    check (private.service_params_schema_ok(param_schema)),
  -- The service in an owner message ("ilaçlama işi"); null: "ot biçme".
  add column notice_name text check (notice_name ~ '^[a-zçğıöşüâîû ]{3,40}$'),
  add column rental_min_minutes smallint check (rental_min_minutes between 30 and 720),
  add column rental_step_minutes smallint check (rental_step_minutes between 15 and 240),
  add constraint service_type_rental_check check (
    (work_mode = 'hourly_rental') = (rental_min_minutes is not null and rental_step_minutes is not null)
    and (work_mode <> 'hourly_rental' or private.service_rental_schema_ok(param_schema)));
comment on column public.service_type.work_mode is
  'Multi-service fleet: area_coverage (mowing, spraying), per_tree (tree-base tillage) or hourly_rental (harvest helper).';
comment on column public.service_type.param_schema is
  'Multi-service fleet: orchados.params/1 schema of the request''s parameters; the web form is made from it.';
comment on column public.service_type.notice_name is 'Multi-service fleet: the service''s name in owner messages; null: ot biçme.';
update public.service_type set notice_name = 'ot biçme' where operation_kind = 'mowing' and notice_name is null;

-- ---------------------------------------------------------------------------
-- 2. Attachments
-- ---------------------------------------------------------------------------

create table public.attachment_model (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z][a-z0-9_]{1,31}$'),
  name text not null check (length(btrim(name)) between 1 and 60),
  kind text not null check (kind in ('sprayer', 'tiller', 'carrier')),
  short_description text not null check (length(btrim(short_description)) between 1 and 200),
  -- Sprayers: litres of mix a tank takes.
  tank_l numeric(7, 1) check (tank_l > 0 and tank_l <= 5000),
  -- Defaults of the job's parameters when the request leaves them empty
  -- (tiller: radius_m, depth_cm).
  defaults jsonb not null default '{}' check (jsonb_typeof(defaults) = 'object'),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((kind = 'sprayer') = (tank_l is not null))
);
comment on table public.attachment_model is
  'Multi-service fleet: attachment models (sprayer, tiller, carrier); global lookup; written by migrations and the simulation loader.';
alter table public.attachment_model enable row level security;
select private.attach_demo_guard('public.attachment_model');
create trigger attachment_model_touch before update on public.attachment_model
for each row execute function private.touch_updated_at();

create table public.robot_attachment (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  robot_id uuid not null,
  attachment_model_id uuid not null references public.attachment_model (id),
  mounted_at timestamptz not null default now(),
  mounted_by uuid references auth.users (id) on delete set null,
  removed_at timestamptz,
  removed_by uuid references auth.users (id) on delete set null,
  foreign key (robot_id, org_id) references public.robot (id, org_id),
  check (removed_at is null or removed_at >= mounted_at)
);
comment on table public.robot_attachment is
  'Multi-service fleet: an attachment mounted on a robot (history; one mounted at a time). Written by ops_set_robot_attachment.';
create unique index robot_attachment_one_mounted on public.robot_attachment (robot_id) where removed_at is null;
create index robot_attachment_org_idx on public.robot_attachment (org_id);
create index robot_attachment_robot_idx on public.robot_attachment (robot_id, mounted_at desc);
create index robot_attachment_model_idx on public.robot_attachment (attachment_model_id);
create index robot_attachment_mounted_by_idx on public.robot_attachment (mounted_by);
create index robot_attachment_removed_by_idx on public.robot_attachment (removed_by);
alter table public.robot_attachment enable row level security;
select private.attach_demo_guard('public.robot_attachment');

revoke all on public.attachment_model, public.robot_attachment from anon, authenticated;
grant select on public.attachment_model, public.robot_attachment to authenticated;
grant all on public.attachment_model, public.robot_attachment to service_role;
create policy attachment_model_select on public.attachment_model for select to authenticated using (true);
create policy robot_attachment_select on public.robot_attachment for select to authenticated
using (org_id in (select authz.user_org_ids('{ops,field_staff}')));

-- The attachment mounted on a robot now, or null.
create function private.robot_attachment_model(p_robot_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select a.attachment_model_id from public.robot_attachment a where a.robot_id = p_robot_id and a.removed_at is null;
$$;

-- Ops mounts an attachment (null: removes it). Not while the robot has an
-- open mission; the planner looks again.
create function public.ops_set_robot_attachment(p_robot_id uuid, p_attachment_model_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  rb public.robot;
  v_old uuid;
begin
  perform private.assert_not_demo();
  select * into rb from public.robot x where x.id = p_robot_id;
  if not found or rb.org_id not in (select authz.user_org_ids('{ops}')) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.require_ops(rb.org_id);
  select * into rb from public.robot x where x.id = p_robot_id for update;
  if p_attachment_model_id is not null
     and not exists (select 1 from public.attachment_model m where m.id = p_attachment_model_id and m.active) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'attachment';
  end if;
  if exists (select 1 from public.robot_mission m
             where m.robot_id = rb.id and m.status in ('dispatched', 'accepted', 'running', 'paused')) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'robot_busy';
  end if;
  v_old := private.robot_attachment_model(rb.id);
  if v_old is not distinct from p_attachment_model_id then
    return;
  end if;
  update public.robot_attachment a set removed_at = now(), removed_by = (select auth.uid())
  where a.robot_id = rb.id and a.removed_at is null;
  if p_attachment_model_id is not null then
    insert into public.robot_attachment (org_id, robot_id, attachment_model_id, mounted_by)
    values (rb.org_id, rb.id, p_attachment_model_id, (select auth.uid()));
  end if;
  perform private.audit(rb.org_id, (select auth.uid()), 'ops',
    case when p_attachment_model_id is null then 'robot.attachment_remove' else 'robot.attachment_mount' end,
    'robot_attachment', rb.id, jsonb_strip_nulls(jsonb_build_object('robot_id', rb.id, 'from', v_old,
      'attachment_model_id', p_attachment_model_id)));
  perform private.fleet_planner_poke(rb.org_id, 'robot_attachment');
end;
$$;
comment on function public.ops_set_robot_attachment(uuid, uuid) is
  'Multi-service fleet (ops): mounts an attachment on a robot, or removes it (null); not while the robot has an open mission.';

-- ---------------------------------------------------------------------------
-- 3. Work rates and the needed attachment per (service, model)
-- ---------------------------------------------------------------------------

alter table public.service_type_robot_model
  add column area_rate_m2_h numeric(10, 2) check (area_rate_m2_h > 0),
  add column tree_rate_per_h numeric(7, 2) check (tree_rate_per_h > 0),
  add column attachment_model_id uuid references public.attachment_model (id);
comment on column public.service_type_robot_model.area_rate_m2_h is
  'Multi-service fleet: area worked per hour by this model on this service (area_coverage), m²/h.';
comment on column public.service_type_robot_model.tree_rate_per_h is
  'Multi-service fleet: trees worked per hour by this model on this service (per_tree).';
comment on column public.service_type_robot_model.attachment_model_id is
  'Multi-service fleet: the attachment the service needs on this model; null: none.';
create index service_type_robot_model_attachment_idx on public.service_type_robot_model (attachment_model_id);
comment on column public.robot_model.mow_rate_m2_h is
  'Fleet planner: the model''s mowing figure (m²/h); the mowing pairs of service_type_robot_model carry it as area_rate_m2_h, a pair without one falls back to it.';

-- The mowing figure moves to the mowing pairs (planning stays the same).
update public.service_type_robot_model sm
set area_rate_m2_h = m.mow_rate_m2_h
from public.robot_model m, public.service_type t
where m.id = sm.robot_model_id and t.id = sm.service_type_id and t.operation_kind = 'mowing'
  and sm.area_rate_m2_h is null and m.mow_rate_m2_h is not null;

-- ---------------------------------------------------------------------------
-- 4. Stations: chemical storage and fill point
-- ---------------------------------------------------------------------------

alter table public.station
  add column chemical_storage boolean not null default false,
  add column fill_point extensions.geometry(Point, 4326);
comment on column public.station.chemical_storage is
  'Multi-service fleet: the station keeps plant protection products (a robot of a station without one takes no spraying).';
comment on column public.station.fill_point is 'Multi-service fleet: where tanks are filled; null: the station''s place.';

drop function public.ops_save_station(uuid, uuid, text, double precision, double precision, integer, boolean);
create function public.ops_save_station(
  p_station_id uuid,
  p_org_id uuid,
  p_name text,
  p_lat double precision,
  p_lon double precision,
  p_charge_slots integer,
  p_active boolean default true,
  p_chemical_storage boolean default null,
  p_fill_lat double precision default null,
  p_fill_lon double precision default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.station;
  v_id uuid;
  v_fill extensions.geometry;
begin
  perform private.assert_not_demo();
  perform private.require_ops(p_org_id);
  if p_station_id is not null then
    select * into s from public.station x where x.id = p_station_id for update;
    if not found or s.org_id <> p_org_id then
      raise exception 'not_found' using errcode = 'P0002';
    end if;
  end if;
  if p_name is null or length(btrim(p_name)) not between 1 and 80 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'name';
  end if;
  if p_lat is null or p_lon is null or not (p_lat between -90 and 90) or not (p_lon between -180 and 180) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'position';
  end if;
  if p_charge_slots is null or p_charge_slots not between 1 and 50 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'charge_slots';
  end if;
  if (p_fill_lat is null) <> (p_fill_lon is null)
     or (p_fill_lat is not null and (not (p_fill_lat between -90 and 90) or not (p_fill_lon between -180 and 180))) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'fill_point';
  end if;
  if p_fill_lat is not null then
    v_fill := extensions.st_setsrid(extensions.st_makepoint(p_fill_lon, p_fill_lat), 4326);
  end if;
  if p_station_id is null then
    insert into public.station (org_id, name, location, charge_slots, active, created_by, chemical_storage, fill_point)
    values (p_org_id, btrim(p_name), extensions.st_setsrid(extensions.st_makepoint(p_lon, p_lat), 4326),
      p_charge_slots, coalesce(p_active, true), (select auth.uid()), coalesce(p_chemical_storage, false), v_fill)
    returning id into v_id;
  else
    update public.station x
    set name = btrim(p_name), location = extensions.st_setsrid(extensions.st_makepoint(p_lon, p_lat), 4326),
        charge_slots = p_charge_slots, active = coalesce(p_active, x.active),
        chemical_storage = coalesce(p_chemical_storage, x.chemical_storage),
        fill_point = case when p_fill_lat is null then x.fill_point else v_fill end
    where x.id = p_station_id
    returning id into v_id;
  end if;
  perform private.audit(p_org_id, (select auth.uid()), 'ops',
    case when p_station_id is null then 'station.create' else 'station.update' end, 'station', v_id,
    jsonb_strip_nulls(jsonb_build_object('charge_slots', p_charge_slots, 'active', coalesce(p_active, true),
      'chemical_storage', p_chemical_storage)));
  perform private.fleet_planner_poke(p_org_id, 'station');
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Prices per hour
-- ---------------------------------------------------------------------------

alter table public.price_list_service_item
  add column unit text not null default 'donum' check (unit in ('donum', 'hour'));
comment on column public.price_list_service_item.unit is
  'Multi-service fleet: what unit_price_kurus is per: donum (area work) or hour (hourly rental); set from the service''s work mode.';

create function private.price_item_unit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.unit := case when (select t.work_mode from public.service_type t where t.id = new.service_type_id)
                        = 'hourly_rental' then 'hour' else 'donum' end;
  return new;
end;
$$;
create trigger price_list_service_item_unit before insert or update of service_type_id, unit
on public.price_list_service_item
for each row execute function private.price_item_unit();

-- service-v1's hour twin: max(minutes / 60 × price per hour, minimum fee) +
-- VAT, in kuruş; null without a price.
create function private.service_quote_hours(
  p_minutes integer,
  p_price_per_hour_kurus bigint,
  p_minimum_fee_kurus bigint,
  p_vat_rate_bp integer,
  out subtotal_kurus bigint,
  out vat_kurus bigint,
  out total_kurus bigint
)
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_minutes is null or p_price_per_hour_kurus is null then
    return;
  end if;
  if p_minutes <= 0 or p_price_per_hour_kurus <= 0 or p_minimum_fee_kurus is null or p_minimum_fee_kurus < 0
     or p_vat_rate_bp is null or p_vat_rate_bp not between 0 and 10000 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'quote';
  end if;
  subtotal_kurus := greatest(round(p_minutes::numeric * p_price_per_hour_kurus / 60)::bigint, p_minimum_fee_kurus);
  vat_kurus := round(subtotal_kurus::numeric * p_vat_rate_bp / 10000)::bigint;
  total_kurus := subtotal_kurus + vat_kurus;
end;
$$;
comment on function private.service_quote_hours(integer, bigint, bigint, integer) is
  'Multi-service fleet: service-v1 per hour: max(minutes/60 x price per hour, minimum fee) + VAT, in kuruş.';

-- ---------------------------------------------------------------------------
-- 6. Request parameters and rental windows
-- ---------------------------------------------------------------------------

alter table public.service_request
  add column params jsonb not null default '{}' check (jsonb_typeof(params) = 'object'),
  add column param_schema_version integer check (param_schema_version > 0),
  add column price_unit text not null default 'donum' check (price_unit in ('donum', 'hour')),
  add column rental_start timestamptz,
  add column rental_end timestamptz,
  add constraint service_request_rental_check check (
    (rental_start is null) = (rental_end is null) and (rental_end is null or rental_end > rental_start));
comment on column public.service_request.params is
  'Multi-service fleet: the request''s parameters checked against the service''s schema (param_schema_version). May hold a name (rental operator): never sent to an LLM.';
comment on column public.service_request.price_unit is
  'Multi-service fleet: what price_per_donum_kurus is per: donum, or hour (hourly rental; the column then holds the price per hour).';
comment on column public.service_request.rental_start is 'Multi-service fleet: hourly rental window, from the owner''s day and hours.';
create index service_request_rental_idx on public.service_request (parcel_id, rental_start) where rental_start is not null;
grant select (params, param_schema_version, price_unit, rental_start, rental_end) on public.service_request
  to authenticated;

-- Robot services record the robot by default (mowing as before).
create or replace function private.service_default_performer(p_kind public.operation_kind)
returns public.performer_kind
language sql
immutable
set search_path = ''
as $$
  select case when p_kind in ('mowing', 'spraying', 'tillage', 'harvest') then 'robot' else 'crew' end::public.performer_kind;
$$;

drop function public.customer_request_service(uuid, uuid, public.service_window, text, text, boolean, uuid);
create function public.customer_request_service(
  p_parcel_id uuid,
  p_service_type_id uuid,
  p_window public.service_window,
  p_note text,
  p_terms_version text,
  p_early_performance boolean default false,
  p_robot_model_id uuid default null,
  p_params jsonb default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.parcel;
  t public.service_type;
  a record;
  q record;
  w record;
  sp record;
  r public.service_request;
  pr public.service_request;
  v_today date := private.istanbul_today();
  v_in_season boolean;
  v_model uuid;
  v_params jsonb;
  v_day date;
  v_start time;
  v_end time;
  v_minutes integer;
  v_earliest date;
  v_rental_start timestamptz;
  v_rental_end timestamptz;
begin
  perform private.assert_not_demo();
  select * into p from public.parcel x where x.id = p_parcel_id;
  if not found or p.id not in (select authz.user_parcel_ids('{owner}')) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if not private.services_enabled(p.org_id) then
    raise exception 'services_disabled' using errcode = 'P0001';
  end if;
  select * into t from public.service_type x where x.id = p_service_type_id and x.org_id = p.org_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if not t.active or p.status = 'passive' then
    raise exception 'service_inactive' using errcode = 'P0001';
  end if;
  if p_terms_version is null or length(btrim(p_terms_version)) not between 1 and 60
     or btrim(p_terms_version) is distinct from coalesce(
       (private.legal_text_current('service_terms')).version, btrim(p_terms_version)) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'terms_version';
  end if;
  if p_note is not null and length(p_note) > 1000 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'note';
  end if;
  -- The service's parameters (multi-service fleet).
  v_params := private.service_params_check(t.param_schema, p_params);
  if t.work_mode = 'hourly_rental' then
    v_day := (v_params ->> 'date')::date;
    v_start := (v_params ->> 'start')::time;
    v_end := (v_params ->> 'end')::time;
    v_minutes := (extract(epoch from v_end - v_start) / 60)::integer;
    if v_end <= v_start then
      raise exception 'invalid_input' using errcode = '22023', detail = 'params.end', hint = 'order';
    end if;
    if v_start < time '07:00' or v_end > time '19:00' then
      raise exception 'invalid_input' using errcode = '22023', detail = 'params.start', hint = 'hours';
    end if;
    if v_minutes < t.rental_min_minutes then
      raise exception 'invalid_input' using errcode = '22023', detail = 'params.end', hint = 'min_duration';
    end if;
    if v_minutes % t.rental_step_minutes <> 0 then
      raise exception 'invalid_input' using errcode = '22023', detail = 'params.end', hint = 'step';
    end if;
    -- H37: inside the withdrawal period only with early performance, and
    -- never the same day (the owner learns the robot one day before).
    v_earliest := v_today + case when coalesce(p_early_performance, false) then 1 else 15 end;
    if v_day < v_earliest then
      raise exception 'withdrawal_period' using errcode = 'P0001', detail = to_char(v_earliest, 'YYYY-MM-DD');
    end if;
    if v_day > v_today + 90 then
      raise exception 'invalid_input' using errcode = '22023', detail = 'params.date', hint = 'too_far';
    end if;
    v_rental_start := (v_day + v_start) at time zone 'Europe/Istanbul';
    v_rental_end := (v_day + v_end) at time zone 'Europe/Istanbul';
  end if;
  -- The robot model: with the fleet planner on the owner picks the service
  -- and the planner the robot, so a request names no model (the "any robot"
  -- price); otherwise one that can do this service and is active.
  if p_robot_model_id is null then
    v_model := case when private.fleet_planner_enabled(p.org_id) then null
                    else private.service_default_robot_model(t.id) end;
  elsif private.fleet_planner_enabled(p.org_id) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'robot_model';
  elsif exists (
    select 1 from public.service_type_robot_model sm
    join public.robot_model m on m.id = sm.robot_model_id and m.active
    where sm.service_type_id = t.id and sm.robot_model_id = p_robot_model_id
  ) then
    v_model := p_robot_model_id;
  else
    raise exception 'invalid_input' using errcode = '22023', detail = 'robot_model';
  end if;
  select * into a from private.parcel_service_area(p.id) x;
  if a.area_m2 is null then
    raise exception 'area_unknown' using errcode = 'P0001';
  end if;
  t := private.service_type_for_species(t, p.species);
  v_in_season := private.service_in_season(t, v_today);
  if exists (
    select 1 from public.service_request x
    where x.parcel_id = p.id and x.service_type_id = t.id
      and (x.status in ('requested', 'scheduled') or (x.status = 'pre_request' and not v_in_season))
  ) then
    raise exception 'request_open' using errcode = 'P0001';
  end if;
  for pr in
    update public.service_request x
    set status = 'cancelled', cancelled_at = now(), cancelled_by_role = 'owner',
        cancel_reason = 'Talebe çevrildi'
    where x.parcel_id = p.id and x.service_type_id = t.id and x.status = 'pre_request'
    returning *
  loop
    perform private.log_service_event(pr, 'pre_request', 'owner', 'Talebe çevrildi');
  end loop;
  select * into sp from private.service_price(t, v_today, v_model) x;
  if t.work_mode = 'hourly_rental' then
    select * into q from private.service_quote_hours(v_minutes, sp.unit_price_kurus, sp.minimum_fee_kurus,
      sp.vat_rate_bp) x;
  else
    select * into q from private.service_quote(a.area_m2, sp.unit_price_kurus, sp.minimum_fee_kurus,
      sp.vat_rate_bp) x;
  end if;
  select * into w from private.latest_weed_observation(p.id) x;

  insert into public.service_request (
    org_id, parcel_id, service_type_id, number, status, requested_by, season_year, preferred_window,
    customer_note, terms_version, early_performance_requested, recommended_measurement_id, recommended_weed_height,
    area_m2, area_source, price_list_id, price_list_version, price_per_donum_kurus, minimum_fee_kurus, vat_rate_bp,
    estimate_subtotal_kurus, estimate_vat_kurus, estimate_total_kurus, robot_model_id,
    params, param_schema_version, price_unit, rental_start, rental_end
  ) values (
    p.org_id, p.id, t.id, private.next_service_request_number(p.org_id),
    case when v_in_season then 'requested' else 'pre_request' end::public.service_request_status,
    (select auth.uid()), extract(year from private.service_season_start(t, v_today))::integer,
    coalesce(p_window, 'flexible'), nullif(btrim(p_note), ''), btrim(p_terms_version), coalesce(p_early_performance, false),
    case when private.service_recommended(t, p.id, w.weed_height, w.observed_at, v_today) then w.measurement_id end,
    case when private.service_recommended(t, p.id, w.weed_height, w.observed_at, v_today) then w.weed_height end,
    a.area_m2, a.area_source,
    case when q.total_kurus is not null then sp.price_list_id end,
    case when q.total_kurus is not null then sp.price_list_version end,
    case when q.total_kurus is not null then sp.unit_price_kurus end,
    case when q.total_kurus is not null then sp.minimum_fee_kurus end,
    case when q.total_kurus is not null then sp.vat_rate_bp end,
    q.subtotal_kurus, q.vat_kurus, q.total_kurus, v_model,
    v_params, (t.param_schema ->> 'version')::integer,
    case when t.work_mode = 'hourly_rental' then 'hour' else 'donum' end,
    v_rental_start, v_rental_end
  )
  returning * into r;
  perform private.log_service_event(r, null, 'owner', null);
  perform private.audit(r.org_id, (select auth.uid()), 'customer', 'service_request.create', 'service_request', r.id,
    jsonb_build_object('status', r.status, 'service', t.code, 'season_year', r.season_year,
      'terms_version', r.terms_version, 'early_performance', r.early_performance_requested,
      'price_list_version', r.price_list_version, 'estimate_total_kurus', r.estimate_total_kurus,
      'robot_model', (select m.code from public.robot_model m where m.id = v_model),
      'param_schema_version', r.param_schema_version));
  return r.id;
exception
  when unique_violation then
    raise exception 'request_open' using errcode = 'P0001';
end;
$$;
comment on function public.customer_request_service(uuid, uuid, public.service_window, text, text, boolean, uuid, jsonb) is
  'IP15 owner: requests a service (or a pre-request out of season); p_params checked against the service''s schema; an hourly rental''s day and hours become its window and its estimate is per hour.';

-- Portal cards: as 20261107100000_robot_fleet.sql, plus the work mode, the
-- price unit, the schema and the notice name; an hourly service has no area
-- estimate (the hours come with the request).
drop function public.service_offers(uuid);
create function public.service_offers(p_parcel_id uuid default null)
returns table (
  parcel_id uuid,
  parcel_name text,
  service_type_id uuid,
  service_code text,
  service_name text,
  service_description text,
  state text,
  in_season boolean,
  season_start date,
  season_end date,
  weed_height text,
  observed_at timestamptz,
  measurement_id uuid,
  area_m2 numeric,
  area_source text,
  species text,
  price_list_version integer,
  price_per_donum_kurus bigint,
  minimum_fee_kurus bigint,
  vat_rate_bp integer,
  estimate_subtotal_kurus bigint,
  estimate_vat_kurus bigint,
  estimate_total_kurus bigint,
  open_request_id uuid,
  open_request_status text,
  open_request_number text,
  robot_model_id uuid,
  robot_model_code text,
  robot_model_name text,
  work_mode text,
  price_unit text,
  param_schema jsonb,
  notice_name text,
  rental_min_minutes smallint,
  rental_step_minutes smallint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := private.istanbul_today();
begin
  return query
  with parcels as (
    select p.id, p.name, p.org_id, p.species
    from public.parcel p
    where (p_parcel_id is null or p.id = p_parcel_id)
      and (
        p.id in (select authz.user_parcel_ids('{owner}'))
        or (p_parcel_id is not null and p.org_id in (select authz.user_org_ids()))
      )
      and p.status <> 'passive'
      and private.services_enabled(p.org_id)
  )
  select
    p.id, p.name, t.id, t.code, t.name, t.description,
    case
      when o.id is not null and not (o.status = 'pre_request' and private.service_in_season(ts, v_today)) then 'open'
      when not private.service_in_season(ts, v_today) then 'pre_request'
      when private.service_recommended(ts, p.id, w.weed_height, w.observed_at, v_today) then 'recommended'
      else 'available'
    end,
    private.service_in_season(ts, v_today),
    private.service_season_start(ts, v_today),
    private.service_season_end(ts, private.service_season_start(ts, v_today)),
    w.weed_height, w.observed_at, w.measurement_id,
    a.area_m2, a.area_source,
    p.species,
    sp.price_list_version, sp.unit_price_kurus, sp.minimum_fee_kurus, sp.vat_rate_bp,
    q.subtotal_kurus, q.vat_kurus, q.total_kurus,
    o.id, o.status::text, o.number,
    -- The open request's model, else the service's default model.
    m.id, m.code, m.name,
    t.work_mode, case when t.work_mode = 'hourly_rental' then 'hour' else 'donum' end,
    t.param_schema, t.notice_name, t.rental_min_minutes, t.rental_step_minutes
  from parcels p
  join public.service_type t on t.org_id = p.org_id and t.active
  cross join lateral private.service_type_for_species(t, p.species) ts
  cross join lateral private.parcel_service_area(p.id) a
  left join lateral (
    select r.id, r.status, r.number, r.robot_model_id from public.service_request r
    where r.parcel_id = p.id and r.service_type_id = t.id
      and r.status in ('pre_request', 'requested', 'scheduled')
    limit 1
  ) o on true
  left join public.robot_model m on m.id = coalesce(o.robot_model_id, private.service_default_robot_model(t.id))
  left join lateral private.service_price(t, v_today, m.id) sp on true
  left join lateral private.service_quote(a.area_m2, sp.unit_price_kurus, sp.minimum_fee_kurus, sp.vat_rate_bp) q
    on t.work_mode <> 'hourly_rental'
  left join lateral private.latest_weed_observation(p.id) w on true
  where a.area_m2 is not null
  order by p.name, p.id, t.sort_order, t.code;
end;
$$;
comment on function public.service_offers(uuid) is
  'IP15 portal: service cards per owned parcel (state, season, estimate for the default robot model or null when unpriced or per hour, latest weed observation; work mode, price unit, parameter schema).';

-- ---------------------------------------------------------------------------
-- 7. Owner messages name the service
-- ---------------------------------------------------------------------------

-- vars may carry days (the planner's multi-day notice: missing from the
-- check until 20261208100200_robot_evening_dock.sql: a number 2..14) and service.
alter table public.notification drop constraint notification_vars_check;
alter table public.notification add constraint notification_vars_check
  check (jsonb_typeof(vars) = 'object'
    and (vars - array['parcel_name', 'date', 'path', 'ref', 'days', 'service']) = '{}'::jsonb
    -- As 20261208100200_robot_evening_dock.sql: days is a number 2..14.
    and (not vars ? 'days' or (jsonb_typeof(vars -> 'days') = 'number' and (vars ->> 'days')::numeric between 2 and 14)));
comment on column public.notification.vars is
  'parcel_name, date (YYYY-MM-DD), path (portal path), ref (document number), days (service_scheduled of a job over 2..14 days), service (service notices); nothing else.';

-- As 20261106100100_service_layer.sql, plus vars.service: the request's
-- service notice name (looked up by the org and request number).
create or replace function private.enqueue_service_notification(
  p_template public.notification_template,
  p_org_id uuid,
  p_parcel_id uuid,
  p_ref_id uuid,
  p_ref text,
  p_date date,
  p_path text
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
  v_service text;
begin
  if private.is_demo_org(p_org_id) then
    return 0;
  end if;
  select t.notice_name into v_service
  from public.service_request r join public.service_type t on t.id = r.service_type_id
  where r.org_id = p_org_id and r.number = p_ref;
  insert into public.notification (org_id, parcel_id, recipient_user_id, channel, template, vars, ref_id)
  select
    p_org_id, p_parcel_id, pa.user_id,
    case when op.contact_preference = 'whatsapp' then 'whatsapp' else 'sms' end::public.notification_channel,
    p_template,
    jsonb_strip_nulls(jsonb_build_object('parcel_name', p.name, 'date', to_char(p_date, 'YYYY-MM-DD'),
      'ref', p_ref, 'path', p_path, 'service', v_service)),
    p_ref_id
  from public.parcel_access pa
  join public.parcel p on p.id = pa.parcel_id
  left join private.owner_profile op on op.org_id = p_org_id and op.user_id = pa.user_id
  where pa.parcel_id = p_parcel_id
    and pa.role = 'owner'
    and not authz.is_demo_account(pa.user_id)
  on conflict do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create or replace function private.enqueue_service_scheduled(
  r public.service_request,
  p_day date,
  p_days integer,
  p_ref_id uuid
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if private.is_demo_org(r.org_id) then
    return 0;
  end if;
  insert into public.notification (org_id, parcel_id, recipient_user_id, channel, template, vars, ref_id)
  select
    r.org_id, r.parcel_id, pa.user_id,
    case when op.contact_preference = 'whatsapp' then 'whatsapp' else 'sms' end::public.notification_channel,
    'service_scheduled',
    jsonb_strip_nulls(jsonb_build_object('parcel_name', p.name, 'date', to_char(p_day, 'YYYY-MM-DD'),
      'ref', r.number, 'path', '/portal/hizmetler/' || r.id::text,
      'days', case when p_days > 1 then p_days end,
      'service', (select t.notice_name from public.service_type t where t.id = r.service_type_id))),
    p_ref_id
  from public.parcel_access pa
  join public.parcel p on p.id = pa.parcel_id
  left join private.owner_profile op on op.org_id = r.org_id and op.user_id = pa.user_id
  where pa.parcel_id = r.parcel_id
    and pa.role = 'owner'
    and not authz.is_demo_account(pa.user_id)
  on conflict do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Grants
-- ---------------------------------------------------------------------------

do $$
declare
  f text;
begin
  foreach f in array array[
    'private.service_params_schema_ok(jsonb)',
    'private.service_params_fail(text, text)',
    'private.service_params_check(jsonb, jsonb)',
    'private.service_rental_schema_ok(jsonb)',
    'private.robot_attachment_model(uuid)',
    'private.price_item_unit()',
    'private.service_quote_hours(integer, bigint, bigint, integer)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  -- Check constraints of service_type run as the writer.
  grant execute on function private.service_params_schema_ok(jsonb), private.service_rental_schema_ok(jsonb)
    to authenticated, service_role;
  foreach f in array array[
    'public.ops_set_robot_attachment(uuid, uuid)',
    'public.ops_save_station(uuid, uuid, text, double precision, double precision, integer, boolean, boolean, double precision, double precision)',
    'public.customer_request_service(uuid, uuid, public.service_window, text, text, boolean, uuid, jsonb)',
    'public.service_offers(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end;
$$;
