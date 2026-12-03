-- Robot bridge / 2: missions (orders), the site file, dispatch and commands
-- (docs/veri-modeli.md, "Robot köprüsü"; docs/superpowers/specs/2026-12-02-robot-koprusu-design.md
-- §5.3-5.5, §5.9; message format docs/arayuzler.md "Robot görev protokolü").
--
-- 1. public.robot_mission: an order to a robot for a scheduled weed_mowing
--    request. The site file (GeoJSON) and the mission JSON are an immutable
--    snapshot: what the robot received stays. At most one open mission per
--    robot and per request (partial unique indexes).
-- 2. public.robot_mission_event: append-only history (dispatched, ack,
--    rejected, state, command, command_result, finished, coverage_failed,
--    ops_closed).
-- 3. public.robot_mission_command: pause / resume / abort, written before it
--    is broadcast; the robot also gets pending commands with robot_fetch_order.
-- 4. private.robot_site: the site file from PostGIS (approved boundary, active
--    trees, keep-out zones, points of interest), no personal data.
-- 5. Messages: private.robot_order_message, private.robot_instant_action_message.
-- 6. public.ops_dispatch_robot_mission, public.ops_robot_command.
-- 7. A cancelled request aborts its open mission (trigger on service_request).
-- 8. Controller rulings on 20261202120000_robot_identity.sql: the channel
--    policies also require the row's topic to be the joined channel's;
--    ops_set_robot_active authorizes before locking, answers not_found to
--    everyone but the robot org's ops and refuses to turn off a robot with an
--    open mission (invalid_status / robot_busy).
--
-- Error codes as 20261106100100_service_layer.sql: forbidden 42501,
-- not_found P0002, invalid_status P0001, invalid_input 22023 with the field
-- as detail (service_type, robot, tree_radius, angle_deg, boundary,
-- tree_positions, robot_busy, request_busy, action, immutable); invalid_status
-- with detail robot_busy from ops_set_robot_active.

-- ---------------------------------------------------------------------------
-- 1. Missions
-- ---------------------------------------------------------------------------

create type public.robot_mission_status as enum (
  'dispatched', 'accepted', 'rejected', 'running', 'paused', 'done', 'failed', 'aborted'
);
create type public.robot_action as enum ('pause', 'resume', 'abort');

-- The open states; the partial unique indexes below list the same values.
create function private.robot_mission_open(p_status public.robot_mission_status)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_status in ('dispatched', 'accepted', 'running', 'paused');
$$;
comment on function private.robot_mission_open(public.robot_mission_status) is
  'Robot bridge: a mission in this state is open (dispatched, accepted, running, paused).';

create table public.robot_mission (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  robot_id uuid not null,
  service_request_id uuid not null,
  -- The request's mowing session.
  session_id uuid not null,
  parcel_id uuid not null,
  -- The boundary version the site's area was made from.
  boundary_id uuid not null references public.boundary (id),
  -- Immutable snapshot of what the robot received.
  site jsonb not null,
  mission jsonb not null,
  order_update integer not null default 0 check (order_update >= 0),
  status public.robot_mission_status not null default 'dispatched',
  -- The robot's reason for a rejection or its closing message.
  reason text,
  -- Reported by the robot in order_ack.
  work_width_m real check (work_width_m > 0 and work_width_m <= 5),
  -- From order_result; -1 when the robot recorded no track.
  last_chunk_seq integer check (last_chunk_seq >= -1),
  dispatched_by uuid references auth.users (id) on delete set null,
  dispatched_at timestamptz not null default now(),
  accepted_at timestamptz,
  finished_at timestamptz,
  foreign key (robot_id, org_id) references public.robot (id, org_id),
  foreign key (service_request_id, parcel_id, org_id) references public.service_request (id, parcel_id, org_id),
  foreign key (session_id, parcel_id, org_id) references public.session (id, parcel_id, org_id),
  unique (id, robot_id, org_id)
);
comment on table public.robot_mission is
  'Robot bridge: an order to a robot for a scheduled mowing request; site and mission are an immutable snapshot. Written by RPCs only.';
create unique index robot_mission_one_open_per_robot on public.robot_mission (robot_id)
  where status in ('dispatched', 'accepted', 'running', 'paused');
create unique index robot_mission_one_open_per_request on public.robot_mission (service_request_id)
  where status in ('dispatched', 'accepted', 'running', 'paused');
create index robot_mission_org_idx on public.robot_mission (org_id, dispatched_at desc);
create index robot_mission_robot_idx on public.robot_mission (robot_id, dispatched_at desc);
create index robot_mission_request_idx on public.robot_mission (service_request_id, dispatched_at desc);
create index robot_mission_session_idx on public.robot_mission (session_id);
create index robot_mission_parcel_idx on public.robot_mission (parcel_id);
create index robot_mission_boundary_idx on public.robot_mission (boundary_id);
create index robot_mission_dispatched_by_idx on public.robot_mission (dispatched_by);
alter table public.robot_mission enable row level security;
select private.attach_demo_guard('public.robot_mission');

-- What the robot received never changes: the snapshot and the keys it hangs on.
-- dispatched_by stays out (on delete set null of its user).
create function private.robot_mission_guard_snapshot()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.id, new.org_id, new.robot_id, new.service_request_id, new.session_id, new.parcel_id, new.boundary_id,
      new.site, new.mission, new.dispatched_at)
     is distinct from
     (old.id, old.org_id, old.robot_id, old.service_request_id, old.session_id, old.parcel_id, old.boundary_id,
      old.site, old.mission, old.dispatched_at) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'immutable';
  end if;
  return new;
end;
$$;
create trigger robot_mission_guard_snapshot before update on public.robot_mission
for each row execute function private.robot_mission_guard_snapshot();

-- ---------------------------------------------------------------------------
-- 2. Events (append-only)
-- ---------------------------------------------------------------------------

create table public.robot_mission_event (
  -- An identity: a total order within a transaction, where created_at ties.
  id bigint generated always as identity primary key,
  org_id uuid not null,
  mission_id uuid not null,
  robot_id uuid not null,
  -- coverage_failed: the coverage computation raised (payload: sqlstate and
  -- method_version only). ops_closed: ops closed the mission without the
  -- robot (ops_close_robot_mission).
  kind text not null check (kind in ('dispatched', 'ack', 'rejected', 'state', 'command', 'command_result', 'finished',
    'coverage_failed', 'ops_closed')),
  -- The protocol's mission_state for kind state.
  mission_state text,
  payload jsonb not null default '{}',
  created_at timestamptz not null default now(),
  foreign key (mission_id, robot_id, org_id) references public.robot_mission (id, robot_id, org_id)
);
comment on table public.robot_mission_event is
  'Robot bridge: append-only history of a mission (dispatch, ack, rejection, state transitions, commands, result).';
create index robot_mission_event_mission_idx on public.robot_mission_event (mission_id, id);
create index robot_mission_event_org_idx on public.robot_mission_event (org_id);
create index robot_mission_event_robot_idx on public.robot_mission_event (robot_id);
alter table public.robot_mission_event enable row level security;
select private.attach_demo_guard('public.robot_mission_event');
create trigger robot_mission_event_append_only before update or delete on public.robot_mission_event
for each row execute function private.append_only();

-- ---------------------------------------------------------------------------
-- 3. Commands
-- ---------------------------------------------------------------------------

create table public.robot_mission_command (
  -- The protocol's action_id.
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  mission_id uuid not null,
  robot_id uuid not null,
  action public.robot_action not null,
  status text not null default 'pending' check (status in ('pending', 'ok', 'failed')),
  -- The robot's action_result message.
  message text,
  -- Null: the system (a cancelled request).
  requested_by uuid references auth.users (id) on delete set null,
  requested_at timestamptz not null default now(),
  resolved_at timestamptz,
  check ((status = 'pending') = (resolved_at is null)),
  foreign key (mission_id, robot_id, org_id) references public.robot_mission (id, robot_id, org_id)
);
comment on table public.robot_mission_command is
  'Robot bridge: pause / resume / abort for a mission (id = action_id); written before it is broadcast, resolved by the robot.';
create index robot_mission_command_mission_idx on public.robot_mission_command (mission_id, requested_at);
create index robot_mission_command_pending_idx on public.robot_mission_command (robot_id, requested_at)
  where status = 'pending';
create index robot_mission_command_org_idx on public.robot_mission_command (org_id);
create index robot_mission_command_requested_by_idx on public.robot_mission_command (requested_by);
alter table public.robot_mission_command enable row level security;
select private.attach_demo_guard('public.robot_mission_command');

-- Reading: the org's ops and field staff. No direct writes.
revoke all on public.robot_mission, public.robot_mission_event, public.robot_mission_command from anon, authenticated;
grant select on public.robot_mission, public.robot_mission_event, public.robot_mission_command
  to authenticated, service_role;
create policy robot_mission_select on public.robot_mission for select to authenticated
using (org_id in (select authz.user_org_ids('{ops,field_staff}')));
create policy robot_mission_event_select on public.robot_mission_event for select to authenticated
using (org_id in (select authz.user_org_ids('{ops,field_staff}')));
create policy robot_mission_command_select on public.robot_mission_command for select to authenticated
using (org_id in (select authz.user_org_ids('{ops,field_staff}')));

alter table public.audit_event drop constraint audit_event_entity_type_check;
alter table public.audit_event add constraint audit_event_entity_type_check
  check (entity_type in (
    'signup', 'consent', 'billing_profile', 'owner_profile', 'application', 'application_garden',
    'quote', 'order', 'payment', 'refund', 'price_list', 'package', 'billing_setting', 'garden_removal',
    'staff_profile', 'media_suppression', 'boundary', 'boundary_dispute', 'viewer_invitation', 'kvkk_request',
    'session', 'missed_visit', 'visit_reconciliation', 'parcel',
    'service_type', 'service_request',
    -- Robot bridge.
    'robot', 'robot_mission'
  ));

-- ---------------------------------------------------------------------------
-- 4. The site file
-- ---------------------------------------------------------------------------

-- maraba's site file (robot_missions/site.py): a FeatureCollection in WGS84,
-- [lon, lat], names unique within a kind. Features in order:
--   area      the parcel's latest approved boundary, named p_area_name (the
--             request number; the parcel's name never goes to the robot);
--   obstacle  active trees at their slot position, named by slot code, radius
--             p_tree_radius_m; then point zones of the keep-out kinds (radius 1 m);
--   keepout   polygon zones no_go, well, pool, shed (multi-polygons in parts),
--             by name, then id;
--   poi       point zones entry_point and gate, labelled with the kind.
-- A zone without a name, and every point zone, is called Z-<first 8 of its id>;
-- a repeated name within a kind gets " (2)", " (3)"... Other zone kinds and
-- geometries are left out. Without an approved boundary there is no area: the
-- caller checks that first (ops_dispatch_robot_mission does).
create function private.robot_site(p_parcel_id uuid, p_area_name text, p_tree_radius_m real)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with zone_part as (
    select z.id, z.kind, z.name, d.geom, coalesce(d.path[1], 0) as part
    from public.zone z
    cross join lateral extensions.st_dump(z.geom) d
    where z.parcel_id = p_parcel_id
      and z.kind in ('no_go', 'well', 'pool', 'shed', 'entry_point', 'gate')
  ),
  feature as (
    select 1 as grp, 0 as o1, 0 as o2, ''::text as o3, null::uuid as o4, 0 as part,
      'area'::text as kind, p_area_name as base, b.geom, null::real as radius_m, null::text as label
    from (
      select x.geom from public.boundary x
      where x.parcel_id = p_parcel_id and x.owner_approved_at is not null
      order by x.version desc limit 1
    ) b
    union all
    select 2, s.row_no, s.position_no, coalesce(s.suffix, ''), s.id, 0,
      'obstacle', s.code, s.position, p_tree_radius_m, null
    from public.tree t
    join public.slot s on s.id = t.slot_id
    where t.parcel_id = p_parcel_id and t.status = 'active' and s.position is not null
    union all
    select 3, 0, 0, '', z.id, z.part,
      'obstacle', 'Z-' || left(z.id::text, 8), z.geom, 1.0::real, null
    from zone_part z
    where z.kind in ('no_go', 'well', 'pool', 'shed') and extensions.st_geometrytype(z.geom) = 'ST_Point'
    union all
    select 4, 0, 0, coalesce(nullif(btrim(z.name), ''), 'Z-' || left(z.id::text, 8)), z.id, z.part,
      'keepout', coalesce(nullif(btrim(z.name), ''), 'Z-' || left(z.id::text, 8)), z.geom, null, null
    from zone_part z
    where z.kind in ('no_go', 'well', 'pool', 'shed') and extensions.st_geometrytype(z.geom) = 'ST_Polygon'
    union all
    select 5, 0, 0, '', z.id, z.part,
      'poi', 'Z-' || left(z.id::text, 8), z.geom, null, z.kind::text
    from zone_part z
    where z.kind in ('entry_point', 'gate') and extensions.st_geometrytype(z.geom) = 'ST_Point'
  ),
  named as (
    select f.*,
      row_number() over (partition by f.kind, f.base order by f.grp, f.o1, f.o2, f.o3, f.o4, f.part) as rn
    from feature f
  )
  select jsonb_build_object(
    'type', 'FeatureCollection',
    'features', coalesce(jsonb_agg(
      jsonb_build_object(
        'type', 'Feature',
        'properties', jsonb_strip_nulls(jsonb_build_object(
          'kind', n.kind,
          'name', case when n.rn = 1 then n.base else n.base || ' (' || n.rn || ')' end,
          'radius_m', n.radius_m,
          'label', n.label)),
        'geometry', extensions.st_asgeojson(n.geom, 8)::jsonb)
      order by n.grp, n.o1, n.o2, n.o3, n.o4, n.part), '[]'::jsonb))
  from named n;
$$;
comment on function private.robot_site(uuid, text, real) is
  'Robot bridge: the site file of a parcel for maraba (area = latest approved boundary named p_area_name, tree obstacles, keep-outs, pois); no personal data.';

-- ---------------------------------------------------------------------------
-- 5. Messages (schema orchados.robot/1)
-- ---------------------------------------------------------------------------

-- UTC, ISO 8601, milliseconds.
create function private.robot_ts(p_at timestamptz)
returns text
language sql
stable
set search_path = ''
as $$
  select to_char(p_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
$$;
comment on function private.robot_ts(timestamptz) is
  'Robot bridge: a timestamp as the protocol writes it (UTC, ISO 8601, milliseconds, Z).';

create function private.robot_order_message(m public.robot_mission)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'schema', 'orchados.robot/1',
    'robot_id', m.robot_id,
    'ts', private.robot_ts(now()),
    'order_id', m.id,
    'order_update', m.order_update,
    'site', m.site,
    'mission', m.mission,
    'issued_at', private.robot_ts(m.dispatched_at));
$$;
comment on function private.robot_order_message(public.robot_mission) is
  'Robot bridge: the protocol''s order message for a mission (schema orchados.robot/1).';

create function private.robot_instant_action_message(c public.robot_mission_command)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'schema', 'orchados.robot/1',
    'robot_id', c.robot_id,
    'ts', private.robot_ts(now()),
    'action_id', c.id,
    'order_id', c.mission_id,
    'action', c.action);
$$;
comment on function private.robot_instant_action_message(public.robot_mission_command) is
  'Robot bridge: the protocol''s instant_action message for a command (action_id = the command id).';

-- A command row, its event and its broadcast. The caller holds the mission
-- row lock and has checked that the mission is open.
create function private.robot_enqueue_command(
  m public.robot_mission,
  p_action public.robot_action,
  p_requested_by uuid,
  p_reason text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.robot_mission_command;
begin
  insert into public.robot_mission_command (org_id, mission_id, robot_id, action, requested_by)
  values (m.org_id, m.id, m.robot_id, p_action, p_requested_by)
  returning * into c;
  insert into public.robot_mission_event (org_id, mission_id, robot_id, kind, payload)
  values (m.org_id, m.id, m.robot_id, 'command',
    jsonb_build_object('action_id', c.id, 'action', c.action)
      || case when p_reason is null then '{}'::jsonb else jsonb_build_object('reason', p_reason) end);
  perform private.robot_broadcast(m.robot_id, 'instant_action', private.robot_instant_action_message(c));
  return c.id;
end;
$$;
comment on function private.robot_enqueue_command(public.robot_mission, public.robot_action, uuid, text) is
  'Robot bridge: writes a pending command and its event, then broadcasts instant_action (best effort).';

-- ---------------------------------------------------------------------------
-- 6. Ops: dispatch and commands
-- ---------------------------------------------------------------------------

create function public.ops_dispatch_robot_mission(
  p_request_id uuid,
  p_robot_id uuid,
  p_tree_radius_m real default 0.5,
  p_angle_deg real default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.service_request;
  t public.service_type;
  rb public.robot;
  v_boundary uuid;
  v_site jsonb;
  v_mission jsonb;
  v_id uuid;
  v_constraint text;
begin
  perform private.assert_not_demo();
  r := private.service_request_for_ops(p_request_id);
  select * into r from public.service_request x where x.id = p_request_id for update;
  if r.status <> 'scheduled' then
    raise exception 'invalid_status' using errcode = 'P0001';
  end if;
  select * into t from public.service_type x where x.id = r.service_type_id;
  if t.operation_kind <> 'mowing' then
    raise exception 'invalid_input' using errcode = '22023', detail = 'service_type';
  end if;
  -- One answer for unknown, foreign, inactive and unable robots.
  select * into rb from public.robot x where x.id = p_robot_id for share;
  if not found or rb.org_id <> r.org_id or not rb.active
     or not exists (
       select 1 from public.service_type_robot_model sm
       where sm.service_type_id = t.id and sm.robot_model_id = rb.robot_model_id
     ) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'robot';
  end if;
  if p_tree_radius_m is null or not (p_tree_radius_m between 0.1::real and 3::real) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'tree_radius';
  end if;
  if p_angle_deg is not null and not (p_angle_deg between 0::real and 360::real) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'angle_deg';
  end if;
  select b.id into v_boundary from public.boundary b
  where b.parcel_id = r.parcel_id and b.owner_approved_at is not null
  order by b.version desc limit 1;
  if v_boundary is null then
    raise exception 'invalid_input' using errcode = '22023', detail = 'boundary';
  end if;
  -- A tree missing from the site is a tree the robot drives into.
  if exists (
    select 1 from public.tree x join public.slot s on s.id = x.slot_id
    where x.parcel_id = r.parcel_id and x.status = 'active' and s.position is null
  ) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'tree_positions';
  end if;
  if exists (
    select 1 from public.robot_mission m
    where m.robot_id = rb.id and m.status in ('dispatched', 'accepted', 'running', 'paused')
  ) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'robot_busy';
  end if;
  if exists (
    select 1 from public.robot_mission m
    where m.service_request_id = r.id and m.status in ('dispatched', 'accepted', 'running', 'paused')
  ) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'request_busy';
  end if;

  v_site := private.robot_site(r.parcel_id, r.number, p_tree_radius_m);
  -- maraba's coverage params; its own defaults unless ops gives the angle.
  v_mission := jsonb_build_object('type', 'coverage', 'area', r.number, 'params',
    case when p_angle_deg is null then '{}'::jsonb else jsonb_build_object('angle_deg', p_angle_deg) end);
  begin
    insert into public.robot_mission (org_id, robot_id, service_request_id, session_id, parcel_id, boundary_id,
      site, mission, dispatched_by)
    values (r.org_id, rb.id, r.id, r.session_id, r.parcel_id, v_boundary, v_site, v_mission, (select auth.uid()))
    returning id into v_id;
  exception
    -- A dispatch in another tab won the race for the same robot.
    when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint = 'robot_mission_one_open_per_robot' then
        raise exception 'invalid_input' using errcode = '22023', detail = 'robot_busy';
      elsif v_constraint = 'robot_mission_one_open_per_request' then
        raise exception 'invalid_input' using errcode = '22023', detail = 'request_busy';
      end if;
      raise;
  end;

  insert into public.robot_mission_event (org_id, mission_id, robot_id, kind, payload)
  values (r.org_id, v_id, rb.id, 'dispatched',
    jsonb_strip_nulls(jsonb_build_object('boundary_id', v_boundary, 'tree_radius_m', p_tree_radius_m,
      'angle_deg', p_angle_deg)));
  perform private.audit(r.org_id, (select auth.uid()), 'ops', 'robot_mission.dispatch', 'robot_mission', v_id,
    jsonb_strip_nulls(jsonb_build_object('service_request_id', r.id, 'robot_id', rb.id, 'boundary_id', v_boundary,
      'tree_radius_m', p_tree_radius_m, 'angle_deg', p_angle_deg)));
  perform private.robot_broadcast(rb.id, 'order_available', jsonb_build_object('order_id', v_id));
  return v_id;
end;
$$;
comment on function public.ops_dispatch_robot_mission(uuid, uuid, real, real) is
  'Robot bridge: ops sends a scheduled weed_mowing request to a robot: checks, builds the site file and the coverage mission, writes the mission and announces order_available. Returns the mission (order) id.';

create function public.ops_robot_command(p_mission_id uuid, p_action public.robot_action)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.robot_mission;
  v_id uuid;
begin
  perform private.assert_not_demo();
  select * into m from public.robot_mission x where x.id = p_mission_id;
  if not found or m.org_id not in (select authz.user_org_ids()) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.require_ops(m.org_id);
  select * into m from public.robot_mission x where x.id = p_mission_id for update;
  if not private.robot_mission_open(m.status) then
    raise exception 'invalid_status' using errcode = 'P0001';
  end if;
  if p_action is null then
    raise exception 'invalid_input' using errcode = '22023', detail = 'action';
  end if;
  v_id := private.robot_enqueue_command(m, p_action, (select auth.uid()));
  perform private.audit(m.org_id, (select auth.uid()), 'ops', 'robot_mission.command', 'robot_mission', m.id,
    jsonb_build_object('action', p_action, 'action_id', v_id));
  return v_id;
end;
$$;
comment on function public.ops_robot_command(uuid, public.robot_action) is
  'Robot bridge: ops pauses, resumes or aborts an open mission: a pending command row (its id is the action_id), then instant_action on the robot''s channel.';

-- ---------------------------------------------------------------------------
-- 7. A cancelled request aborts its open mission
-- ---------------------------------------------------------------------------

-- Any path to cancelled (owner or ops): an abort command for the robot, by
-- the system (requested_by null).
create function private.service_request_abort_robot_mission()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.robot_mission;
begin
  for m in
    select * from public.robot_mission x
    where x.service_request_id = new.id and x.status in ('dispatched', 'accepted', 'running', 'paused')
    for update
  loop
    perform private.robot_enqueue_command(m, 'abort', null, 'service_request_cancelled');
  end loop;
  return null;
end;
$$;
comment on function private.service_request_abort_robot_mission() is
  'Robot bridge: when a service request is cancelled, sends abort to its open robot mission.';
create trigger service_request_abort_robot_mission after update of status on public.service_request
for each row when (new.status = 'cancelled' and old.status is distinct from 'cancelled')
execute function private.service_request_abort_robot_mission();

-- ---------------------------------------------------------------------------
-- 8. Rulings on the robot identity migration
-- ---------------------------------------------------------------------------

-- Defence in depth: a row's own topic must be the joined channel's. Sending
-- stays the active robot's alone, event state (see the identity migration).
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
    and realtime.messages.topic = (select realtime.topic())
    and authz.can_use_robot_channel((select realtime.topic()))
  );
  drop policy if exists robot_channel_insert on realtime.messages;
  create policy robot_channel_insert on realtime.messages for insert to authenticated
  with check (
    realtime.messages.extension = 'broadcast'
    and realtime.messages.topic = (select realtime.topic())
    and (realtime.messages.event is null or realtime.messages.event = 'state')
    and authz.can_send_robot_channel((select realtime.topic()))
  );
end;
$$;

-- Authorize before the row lock; not_found for anyone but the robot org's ops,
-- whether or not the robot exists. A robot with an open mission is not turned
-- off: inactive, it could call no robot RPC (forbidden), so it could neither
-- take a command nor close the mission; its agent keeps the messages and
-- retries, and the mission stays open until the robot is reactivated
-- (invalid_status / robot_busy). Abort the mission first, or, when the robot
-- does not answer (offline, broken, stolen, leaked credentials), close it
-- without the robot (ops_close_robot_mission, 20261202120150_robot_rpc.sql)
-- and then turn the robot off. The robot row lock (FOR UPDATE) serialises this with
-- ops_dispatch_robot_mission (FOR SHARE, then the active check).
create or replace function public.ops_set_robot_active(p_robot_id uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.robot;
begin
  perform private.assert_not_demo();
  select * into r from public.robot x where x.id = p_robot_id;
  if not found or r.org_id not in (select authz.user_org_ids('{ops}')) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  select * into r from public.robot x where x.id = p_robot_id for update;
  if p_active is null then
    raise exception 'invalid_input' using errcode = '22023', detail = 'active';
  end if;
  if r.active = p_active then
    return;
  end if;
  if not p_active and exists (
    select 1 from public.robot_mission m
    where m.robot_id = r.id and m.status in ('dispatched', 'accepted', 'running', 'paused')
  ) then
    raise exception 'invalid_status' using errcode = 'P0001', detail = 'robot_busy';
  end if;
  update public.robot set active = p_active where id = r.id;
  perform private.audit(r.org_id, (select auth.uid()), 'ops', 'robot.set_active', 'robot', r.id,
    jsonb_build_object('active', p_active));
end;
$$;
comment on function public.ops_set_robot_active(uuid, boolean) is
  'Robot bridge: ops turns a robot of the org off or on (not_found to anyone else); not off while it has an open mission (invalid_status / robot_busy). An inactive robot calls no robot RPC at once and joins no channel from its next join or token refresh.';

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on function private.robot_mission_open(public.robot_mission_status) from public;
revoke all on function private.robot_mission_guard_snapshot() from public;
revoke all on function private.robot_site(uuid, text, real) from public;
revoke all on function private.robot_ts(timestamptz) from public;
revoke all on function private.robot_order_message(public.robot_mission) from public;
revoke all on function private.robot_instant_action_message(public.robot_mission_command) from public;
revoke all on function private.robot_enqueue_command(public.robot_mission, public.robot_action, uuid, text) from public;
revoke all on function private.service_request_abort_robot_mission() from public;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.ops_dispatch_robot_mission(uuid, uuid, real, real)',
    'public.ops_robot_command(uuid, public.robot_action)',
    'public.ops_set_robot_active(uuid, boolean)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end;
$$;
