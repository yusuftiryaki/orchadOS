-- Robot bridge / 1: robot identity (docs/veri-modeli.md, "Robot köprüsü";
-- docs/superpowers/specs/2026-12-02-robot-koprusu-design.md §5.2, §5.4).
--
-- A robot signs in as a Supabase Auth user of its own. It is no member of any
-- org (org_role gains no value) and reads no table directly: its rights come
-- only from security definer RPCs that find the caller's robot row by
-- robot.auth_user_id = auth.uid() (private.robot_for_caller()).
--
-- 1. public.robot: the robot unit, a device (kind robot) of the operating org
--    plus its model and its Auth user. Read by the org's ops and field staff,
--    written by the RPCs below only.
-- 2. private.robot_for_caller(): the caller's active robot, or forbidden.
-- 3. public.ops_register_robot, public.ops_set_robot_active: ops registers an
--    existing Auth user as a robot (device + robot rows) and turns it off or on.
--    Creating the Auth user itself is a script or an Edge path (service role).
-- 4. The live channel robot:<robot_id> (Realtime Authorization): the robot
--    and ops and field staff of its org listen on it
--    (private.can_use_robot_channel); only the active robot itself sends on
--    it (private.can_send_robot_channel), and only its state. Orders and
--    commands reach it from the server alone: private.robot_broadcast
--    (realtime.send as the function owner, past row level security), best
--    effort: the durable path is always the database.
-- 5. Policies on realtime.messages, when the Realtime schema has the table.
--
-- Error codes as 20261106100100_service_layer.sql: forbidden 42501,
-- not_found P0002, invalid_input 22023 with the field as detail
-- (email, email_in_use, robot_model, name, manufacturer, serial_number, active).

-- ---------------------------------------------------------------------------
-- 1. Robots
-- ---------------------------------------------------------------------------

create table public.robot (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  device_id uuid not null unique,
  robot_model_id uuid not null references public.robot_model (id),
  -- The robot's own Auth user; never a member of an org.
  auth_user_id uuid not null unique references auth.users (id) on delete restrict,
  name text not null check (length(btrim(name)) between 1 and 80),
  active boolean not null default true,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (device_id, org_id) references public.device (id, org_id),
  unique (id, org_id)
);
comment on table public.robot is
  'Robot bridge: a robot unit (device kind robot), its model and its own Auth user. Written by RPCs only.';
create index robot_org_id_idx on public.robot (org_id);
create index robot_model_id_idx on public.robot (robot_model_id);
alter table public.robot enable row level security;
select private.attach_demo_guard('public.robot');
select private.attach_demo_account_guard('public.robot', 'auth_user_id');
create trigger robot_touch before update on public.robot
for each row execute function private.touch_updated_at();

alter table public.audit_event drop constraint audit_event_entity_type_check;
alter table public.audit_event add constraint audit_event_entity_type_check
  check (entity_type in (
    'signup', 'consent', 'billing_profile', 'owner_profile', 'application', 'application_garden',
    'quote', 'order', 'payment', 'refund', 'price_list', 'package', 'billing_setting', 'garden_removal',
    'staff_profile', 'media_suppression', 'boundary', 'boundary_dispute', 'viewer_invitation', 'kvkk_request',
    'session', 'missed_visit', 'visit_reconciliation', 'parcel',
    'service_type', 'service_request',
    -- Robot bridge.
    'robot'
  ));

revoke all on public.robot from anon, authenticated;
grant select on public.robot to authenticated, service_role;
create policy robot_select on public.robot for select to authenticated
using (org_id in (select authz.user_org_ids('{ops,field_staff}')));

-- ---------------------------------------------------------------------------
-- 2. The caller's robot
-- ---------------------------------------------------------------------------

create function private.robot_for_caller()
returns public.robot
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r public.robot;
begin
  select * into r from public.robot x where x.auth_user_id = (select auth.uid()) and x.active;
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return r;
end;
$$;
comment on function private.robot_for_caller() is
  'Robot bridge: the active robot whose Auth user is the caller; forbidden (42501) otherwise.';

-- ---------------------------------------------------------------------------
-- 3. Registration
-- ---------------------------------------------------------------------------

create function public.ops_register_robot(
  p_org_id uuid,
  p_email text,
  p_name text,
  p_robot_model_id uuid,
  p_manufacturer text,
  p_serial_number text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  m public.robot_model;
  v_name text := btrim(p_name);
  v_manufacturer text := btrim(p_manufacturer);
  v_serial text := btrim(p_serial_number);
  v_device uuid;
  v_id uuid;
begin
  perform private.assert_not_demo();
  perform private.require_ops(p_org_id);

  -- An existing account; demo visitor accounts are never found.
  select u.id into v_user from auth.users u
  where lower(u.email) = lower(btrim(p_email))
    and coalesce(u.raw_app_meta_data ->> 'demo', '') <> 'true';
  if v_user is null then
    raise exception 'invalid_input' using errcode = '22023', detail = 'email';
  end if;
  -- A robot account holds no other right: no robot yet, no membership, no
  -- parcel access, no self sign-up.
  if exists (select 1 from public.robot r where r.auth_user_id = v_user)
     or exists (select 1 from public.membership x where x.user_id = v_user)
     or exists (select 1 from public.parcel_access x where x.user_id = v_user)
     or exists (select 1 from private.customer_signup x where x.user_id = v_user) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'email_in_use';
  end if;

  select * into m from public.robot_model x where x.id = p_robot_model_id and x.active;
  if not found then
    raise exception 'invalid_input' using errcode = '22023', detail = 'robot_model';
  end if;
  if v_name is null or length(v_name) not between 1 and 80 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'name';
  end if;
  if v_manufacturer is null or length(v_manufacturer) not between 1 and 80 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'manufacturer';
  end if;
  if v_serial is null or length(v_serial) not between 1 and 80
     or exists (
       select 1 from public.device d
       where d.org_id = p_org_id and d.manufacturer = v_manufacturer and d.model = m.code
         and d.serial_number = v_serial
     ) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'serial_number';
  end if;

  insert into public.device (org_id, kind, name, manufacturer, model, serial_number)
  values (p_org_id, 'robot', v_name, v_manufacturer, m.code, v_serial)
  returning id into v_device;
  insert into public.robot (org_id, device_id, robot_model_id, auth_user_id, name, created_by)
  values (p_org_id, v_device, m.id, v_user, v_name, (select auth.uid()))
  returning id into v_id;

  perform private.audit(p_org_id, (select auth.uid()), 'ops', 'robot.register', 'robot', v_id,
    jsonb_build_object('device_id', v_device, 'robot_model', m.code, 'name', v_name));
  return v_id;
end;
$$;
comment on function public.ops_register_robot(uuid, text, text, uuid, text, text) is
  'Robot bridge: ops registers an existing Auth user (by e-mail; no member, owner or customer) as a robot of the org: a device (kind robot) and a robot row. Returns the robot id.';

create function public.ops_set_robot_active(p_robot_id uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.robot;
begin
  perform private.assert_not_demo();
  select * into r from public.robot x where x.id = p_robot_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.require_ops(r.org_id);
  if p_active is null then
    raise exception 'invalid_input' using errcode = '22023', detail = 'active';
  end if;
  if r.active = p_active then
    return;
  end if;
  update public.robot set active = p_active where id = r.id;
  perform private.audit(r.org_id, (select auth.uid()), 'ops', 'robot.set_active', 'robot', r.id,
    jsonb_build_object('active', p_active));
end;
$$;
comment on function public.ops_set_robot_active(uuid, boolean) is
  'Robot bridge: ops turns a robot of the org off or on. An inactive robot calls no robot RPC and joins no channel.';

-- ---------------------------------------------------------------------------
-- 4. The live channel robot:<robot_id>
-- ---------------------------------------------------------------------------

create function private.can_use_robot_channel(p_topic text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.robot r
    where 'robot:' || r.id = p_topic
      and (
        (r.auth_user_id = (select auth.uid()) and r.active)
        or r.org_id in (select authz.user_org_ids('{ops,field_staff}'))
      )
  );
$$;
comment on function private.can_use_robot_channel(text) is
  'Robot bridge: the caller may listen on the Realtime channel p_topic = robot:<robot_id>: the active robot itself, or ops and field staff of its org.';

-- Sending is the robot's alone: a staff member who could broadcast on the
-- channel could send the robot an instant_action (abort, pause) past
-- ops_robot_command, its command row and the audit.
create function private.can_send_robot_channel(p_topic text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.robot r
    where 'robot:' || r.id = p_topic
      and r.auth_user_id = (select auth.uid())
      and r.active
  );
$$;
comment on function private.can_send_robot_channel(text) is
  'Robot bridge: the caller may broadcast on the Realtime channel p_topic = robot:<robot_id>: the active robot itself only.';

-- Policies run as authenticated, which has no usage on private.
create function authz.can_use_robot_channel(p_topic text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.can_use_robot_channel(p_topic);
$$;
comment on function authz.can_use_robot_channel(text) is
  'Robot bridge: private.can_use_robot_channel for the policies on realtime.messages.';

create function authz.can_send_robot_channel(p_topic text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.can_send_robot_channel(p_topic);
$$;
comment on function authz.can_send_robot_channel(text) is
  'Robot bridge: private.can_send_robot_channel for the insert policy on realtime.messages.';

-- Best effort: the durable path is the database (a command row, robot_fetch_order);
-- a lost broadcast only delays. Without Realtime (no realtime.send) nothing happens.
-- realtime.send is security invoker: it inserts as this function's owner
-- (postgres, bypassrls), so the channel's insert policy does not apply.
create function private.robot_broadcast(p_robot_id uuid, p_event text, p_payload jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- No robot or no event: no topic to send on (realtime.send would build
  -- SET realtime.topic TO NULL and only warn).
  if p_robot_id is null or p_event is null
     or to_regprocedure('realtime.send(jsonb,text,text,boolean)') is null then
    return;
  end if;
  perform realtime.send(p_payload, p_event, 'robot:' || p_robot_id, true);
exception
  when others then
    raise warning 'robot_broadcast: % %', sqlstate, sqlerrm;
end;
$$;
comment on function private.robot_broadcast(uuid, text, jsonb) is
  'Robot bridge: broadcasts p_event with p_payload on the private channel robot:<p_robot_id>; best effort, never raises; nothing without a robot or an event.';

-- ---------------------------------------------------------------------------
-- 5. Realtime Authorization (private channels): broadcast on robot:<id> only
-- ---------------------------------------------------------------------------

-- Insert: the robot itself, event state. Realtime (2.143) authorizes a
-- client's sends once, at join, with a probe row that has no event
-- (realtime.authorize); client broadcasts are not written to the table. So a
-- null event is admitted (the probe) and the event check holds for rows that
-- name one; what Realtime enforces on the wire is the sender: the robot.

do $$
begin
  if to_regclass('realtime.messages') is null then
    raise warning 'robot channel: realtime.messages not found; no channel policies';
    return;
  end if;
  drop policy if exists robot_channel_select on realtime.messages;
  create policy robot_channel_select on realtime.messages for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and authz.can_use_robot_channel((select realtime.topic()))
  );
  drop policy if exists robot_channel_insert on realtime.messages;
  create policy robot_channel_insert on realtime.messages for insert to authenticated
  with check (
    realtime.messages.extension = 'broadcast'
    and (realtime.messages.event is null or realtime.messages.event = 'state')
    and authz.can_send_robot_channel((select realtime.topic()))
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on function private.robot_for_caller() from public;
revoke all on function private.can_use_robot_channel(text) from public;
revoke all on function private.can_send_robot_channel(text) from public;
revoke all on function private.robot_broadcast(uuid, text, jsonb) from public;
revoke all on function authz.can_use_robot_channel(text) from public, anon;
revoke all on function authz.can_send_robot_channel(text) from public, anon;
grant execute on function authz.can_use_robot_channel(text) to authenticated, service_role;
grant execute on function authz.can_send_robot_channel(text) to authenticated, service_role;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.ops_register_robot(uuid, text, text, uuid, text, text)',
    'public.ops_set_robot_active(uuid, boolean)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end;
$$;
