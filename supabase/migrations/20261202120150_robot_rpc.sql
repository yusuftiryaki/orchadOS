-- Robot bridge / 3: the robot's RPCs, its track and its last state
-- (docs/veri-modeli.md, "Robot köprüsü"; docs/superpowers/specs/2026-12-02-robot-koprusu-design.md
-- §5.3, §5.4, §5.9; message format docs/arayuzler.md "Robot görev protokolü").
--
-- 1. public.robot_track_chunk: append-only track chunks of a mission,
--    (mission_id, chunk_seq) unique: a resent chunk is ignored.
-- 2. public.robot_state: the robot's last state, one row per robot,
--    overwritten only by a higher seq. History is in robot_mission_event.
-- 3. private.robot_try_coverage: a stub returning null;
--    20261202120200_robot_coverage.sql replaces it.
-- 4. The RPCs the robot agent calls (robot_fetch_order, robot_ack_order,
--    robot_report_state, robot_append_track, robot_ack_action,
--    robot_finish_order). Each finds the caller's robot with
--    private.robot_for_caller() (forbidden otherwise) and answers not_found for
--    an order or command of another robot. The message's own robot_id is not
--    used: the caller is the robot. Every resend is harmless.
--    public.ops_close_robot_mission: ops' last resort when the robot does not
--    answer; closes the mission without it.
-- 5. Task 3 review fixes (create or replace): ops_dispatch_robot_mission reads
--    the boundary, the tree positions check and the site in one statement and
--    enforces the request's robot model; private.robot_site suffixes a
--    repeated name with Z-<id>.
--
-- Error codes as 20261106100100_service_layer.sql: forbidden 42501,
-- not_found P0002, invalid_status P0001, invalid_input 22023 with the message
-- or field as detail (ack, work_width_m, state, track, action_result, result;
-- robot for dispatch; reason for ops_close_robot_mission).

-- ---------------------------------------------------------------------------
-- 1. Track chunks
-- ---------------------------------------------------------------------------

create table public.robot_track_chunk (
  mission_id uuid not null,
  chunk_seq integer not null check (chunk_seq >= 0),
  org_id uuid not null,
  robot_id uuid not null,
  -- [[t (epoch s), lat, lon, work], ...], at most 600 points (robot_append_track).
  points jsonb not null check (jsonb_typeof(points) = 'array'),
  created_at timestamptz not null default now(),
  primary key (mission_id, chunk_seq),
  foreign key (mission_id, robot_id, org_id) references public.robot_mission (id, robot_id, org_id)
);
comment on table public.robot_track_chunk is
  'Robot bridge: append-only track chunks of a mission ([t, lat, lon, work] points); a resent chunk_seq is ignored. Written by robot_append_track only.';
create index robot_track_chunk_org_idx on public.robot_track_chunk (org_id);
create index robot_track_chunk_robot_idx on public.robot_track_chunk (robot_id);
alter table public.robot_track_chunk enable row level security;
select private.attach_demo_guard('public.robot_track_chunk');
create trigger robot_track_chunk_append_only before update or delete on public.robot_track_chunk
for each row execute function private.append_only();

-- ---------------------------------------------------------------------------
-- 2. The robot's last state
-- ---------------------------------------------------------------------------

create table public.robot_state (
  robot_id uuid primary key,
  org_id uuid not null,
  -- The state's order when it is this robot's mission; null otherwise.
  mission_id uuid,
  seq bigint not null check (seq >= 0),
  mission_state text not null check (mission_state in
    ('received', 'starting', 'running', 'paused', 'charging', 'done', 'failed', 'aborted', 'idle')),
  -- The whole state message as received.
  state jsonb not null,
  -- The message's ts (the robot's clock).
  reported_at timestamptz not null,
  received_at timestamptz not null default now(),
  foreign key (robot_id, org_id) references public.robot (id, org_id),
  foreign key (mission_id, robot_id, org_id) references public.robot_mission (id, robot_id, org_id)
);
comment on table public.robot_state is
  'Robot bridge: the last state a robot reported (one row per robot, replaced only by a higher seq). Written by robot_report_state only.';
create index robot_state_org_idx on public.robot_state (org_id);
create index robot_state_mission_idx on public.robot_state (mission_id);
alter table public.robot_state enable row level security;
select private.attach_demo_guard('public.robot_state');

-- Reading: the org's ops and field staff. No direct writes.
revoke all on public.robot_track_chunk, public.robot_state from anon, authenticated;
grant select on public.robot_track_chunk, public.robot_state to authenticated, service_role;
create policy robot_track_chunk_select on public.robot_track_chunk for select to authenticated
using (org_id in (select authz.user_org_ids('{ops,field_staff}')));
create policy robot_state_select on public.robot_state for select to authenticated
using (org_id in (select authz.user_org_ids('{ops,field_staff}')));

-- ---------------------------------------------------------------------------
-- 3. Coverage (stub)
-- ---------------------------------------------------------------------------

-- Replaced by 20261202120200_robot_coverage.sql with the same signature.
create function private.robot_try_coverage(p_mission_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  return null;
end;
$$;
comment on function private.robot_try_coverage(uuid) is
  'Robot bridge: computes the coverage of a closed mission once its track is complete; returns its id or null. Stub until the coverage migration.';

-- ---------------------------------------------------------------------------
-- 4. Message helpers
-- ---------------------------------------------------------------------------

-- A message of this protocol: a JSON object with schema orchados.robot/1.
create function private.robot_json_message(p jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_typeof(p) = 'object' and p ->> 'schema' = 'orchados.robot/1', false);
$$;

-- A uuid string, or null.
create function private.robot_json_uuid(p jsonb)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when jsonb_typeof(p) is distinct from 'string' then null
    when (p #>> '{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then null
    else (p #>> '{}')::uuid
  end;
$$;

-- An integral number that fits a bigint, or null.
create function private.robot_json_int(p jsonb)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select case
    when jsonb_typeof(p) is distinct from 'number' then null
    when (p #>> '{}')::numeric <> trunc((p #>> '{}')::numeric) then null
    when abs((p #>> '{}')::numeric) > 9223372036854775807 then null
    else (p #>> '{}')::numeric::bigint
  end;
$$;

-- A finite ISO 8601 time string (the protocol's ts), or null.
create function private.robot_json_ts(p jsonb)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
declare
  v timestamptz;
begin
  if jsonb_typeof(p) is distinct from 'string'
     or (p #>> '{}') !~ '^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:?\d\d)$' then
    return null;
  end if;
  v := (p #>> '{}')::timestamptz;
  return case when isfinite(v) then v end;
exception
  when others then
    return null;
end;
$$;

-- A string or JSON null / absent; anything else is not text.
create function private.robot_json_text_ok(p jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_typeof(p), 'null') in ('string', 'null');
$$;

-- Robot text kept: trimmed, empty as null, at most 500 characters.
create function private.robot_json_text(p jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when jsonb_typeof(p) = 'string' then left(nullif(btrim(p #>> '{}'), ''), 500) end;
$$;

-- A track point [t (epoch s), lat (-90..90), lon (-180..180), work (boolean)].
create function private.robot_track_point_ok(p jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when jsonb_typeof(p) is distinct from 'array' then false
    when jsonb_array_length(p) <> 4 then false
    when jsonb_typeof(p -> 0) <> 'number' or jsonb_typeof(p -> 1) <> 'number'
      or jsonb_typeof(p -> 2) <> 'number' or jsonb_typeof(p -> 3) <> 'boolean' then false
    else (p ->> 1)::numeric between -90 and 90 and (p ->> 2)::numeric between -180 and 180
  end;
$$;

-- A chunk's points: an array of at most 600 valid points.
create function private.robot_track_points_ok(p jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when jsonb_typeof(p) is distinct from 'array' then false
    when jsonb_array_length(p) > 600 then false
    else not exists (select 1 from jsonb_array_elements(p) x where not private.robot_track_point_ok(x))
  end;
$$;

-- A mission that closes takes its unanswered commands with it: each pending
-- command becomes failed (order_closed) with a command_result event, so no
-- stale pause, resume or abort reaches the robot during a later order. The
-- caller holds the mission row lock (FOR UPDATE) and closes the mission.
create function private.robot_close_pending_commands(m public.robot_mission)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.robot_mission_command;
begin
  for c in
    update public.robot_mission_command x
    set status = 'failed', message = 'order_closed', resolved_at = now()
    where x.mission_id = m.id and x.status = 'pending'
    returning *
  loop
    insert into public.robot_mission_event (org_id, mission_id, robot_id, kind, payload)
    values (c.org_id, c.mission_id, c.robot_id, 'command_result',
      jsonb_build_object('action_id', c.id, 'action', c.action, 'ok', false, 'message', 'order_closed'));
  end loop;
end;
$$;
comment on function private.robot_close_pending_commands(public.robot_mission) is
  'Robot bridge: a closing mission''s pending commands become failed (order_closed), each with a command_result event.';

-- ---------------------------------------------------------------------------
-- 5. The robot's RPCs
-- ---------------------------------------------------------------------------

-- The robot's open order (or null) and its pending commands, oldest first.
-- The agent calls it on start, on a Realtime reconnect and when the channel is
-- quiet; a command whose broadcast was lost reaches the robot here.
create function public.robot_fetch_order()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  rb public.robot;
  m public.robot_mission;
begin
  perform private.assert_not_demo();
  rb := private.robot_for_caller();
  select * into m from public.robot_mission x
  where x.robot_id = rb.id and x.status in ('dispatched', 'accepted', 'running', 'paused');
  return jsonb_build_object(
    'order', case when m.id is null then null else private.robot_order_message(m) end,
    'commands', coalesce((
      select jsonb_agg(private.robot_instant_action_message(c) order by c.requested_at, c.id)
      from public.robot_mission_command c
      where c.robot_id = rb.id and c.status = 'pending'), '[]'::jsonb));
end;
$$;
comment on function public.robot_fetch_order() is
  'Robot bridge (robot): {"order": the open order message or null, "commands": pending instant_action messages, oldest first}.';

-- order_ack: accepted -> accepted (work_width_m 0 < w <= 5); not accepted ->
-- rejected (closed, reason kept). The same decision again is a no-op.
create function public.robot_ack_order(p_ack jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  rb public.robot;
  m public.robot_mission;
  v_order uuid := private.robot_json_uuid(p_ack -> 'order_id');
  v_accepted boolean;
  v_width numeric;
begin
  perform private.assert_not_demo();
  rb := private.robot_for_caller();
  if not private.robot_json_message(p_ack) or v_order is null
     or jsonb_typeof(p_ack -> 'accepted') is distinct from 'boolean'
     or not private.robot_json_text_ok(p_ack -> 'reason')
     or not private.robot_json_text_ok(p_ack -> 'agent_version') then
    raise exception 'invalid_input' using errcode = '22023', detail = 'ack';
  end if;
  v_accepted := (p_ack -> 'accepted')::boolean;
  if v_accepted then
    if jsonb_typeof(p_ack -> 'work_width_m') is distinct from 'number' then
      raise exception 'invalid_input' using errcode = '22023', detail = 'work_width_m';
    end if;
    v_width := (p_ack ->> 'work_width_m')::numeric;
    if not (v_width > 0 and v_width <= 5) then
      raise exception 'invalid_input' using errcode = '22023', detail = 'work_width_m';
    end if;
  end if;

  select * into m from public.robot_mission x where x.id = v_order and x.robot_id = rb.id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if m.status <> 'dispatched' then
    if v_accepted = (m.status <> 'rejected') then
      -- A resend of the decision already taken; or an ack that came after a
      -- state had moved the mission on: the width is still the robot's.
      if v_accepted and m.work_width_m is null then
        update public.robot_mission x set accepted_at = now(), work_width_m = v_width where x.id = m.id;
        insert into public.robot_mission_event (org_id, mission_id, robot_id, kind, payload)
        values (m.org_id, m.id, m.robot_id, 'ack', jsonb_strip_nulls(jsonb_build_object(
          'work_width_m', p_ack -> 'work_width_m',
          'agent_version', private.robot_json_text(p_ack -> 'agent_version'))));
      end if;
      return;
    end if;
    raise exception 'invalid_status' using errcode = 'P0001';
  end if;

  if v_accepted then
    update public.robot_mission x set status = 'accepted', accepted_at = now(), work_width_m = v_width
    where x.id = m.id;
    insert into public.robot_mission_event (org_id, mission_id, robot_id, kind, payload)
    values (m.org_id, m.id, m.robot_id, 'ack', jsonb_strip_nulls(jsonb_build_object(
      'work_width_m', p_ack -> 'work_width_m', 'agent_version', private.robot_json_text(p_ack -> 'agent_version'))));
  else
    update public.robot_mission x set status = 'rejected', reason = private.robot_json_text(p_ack -> 'reason'),
      finished_at = now()
    where x.id = m.id;
    insert into public.robot_mission_event (org_id, mission_id, robot_id, kind, payload)
    values (m.org_id, m.id, m.robot_id, 'rejected', jsonb_strip_nulls(jsonb_build_object(
      'reason', private.robot_json_text(p_ack -> 'reason'),
      'agent_version', private.robot_json_text(p_ack -> 'agent_version'))));
    perform private.robot_close_pending_commands(m);
  end if;
end;
$$;
comment on function public.robot_ack_order(jsonb) is
  'Robot bridge (robot): order_ack. Accepted: the mission is accepted with the reported work width; rejected: closed with the reason. A resent decision is a no-op, a different one invalid_status.';

-- state: replaces the robot's row when seq is higher (else nothing). For the
-- robot's own open order a change of mission_state is an event, and
-- starting|running|charging -> running, paused -> paused. done, failed and
-- aborted do not close the mission: robot_finish_order does.
create function public.robot_report_state(p_state jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  rb public.robot;
  prev public.robot_state;
  m public.robot_mission;
  v_seq bigint := private.robot_json_int(p_state -> 'seq');
  v_state text := p_state ->> 'mission_state';
  v_ts timestamptz := private.robot_json_ts(p_state -> 'ts');
  v_order uuid := private.robot_json_uuid(p_state -> 'order_id');
  v_done uuid;
  v_status public.robot_mission_status;
begin
  perform private.assert_not_demo();
  rb := private.robot_for_caller();
  if not private.robot_json_message(p_state) or v_seq is null or v_seq < 0 or v_ts is null
     or jsonb_typeof(p_state -> 'mission_state') is distinct from 'string'
     or v_state not in ('received', 'starting', 'running', 'paused', 'charging', 'done', 'failed', 'aborted', 'idle')
     or (v_order is null and coalesce(jsonb_typeof(p_state -> 'order_id'), 'null') <> 'null')
     or octet_length(p_state::text) > 16384 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'state';
  end if;

  select * into prev from public.robot_state x where x.robot_id = rb.id for update;
  if found and prev.seq >= v_seq then
    return;
  end if;
  -- The robot's own mission only; another robot's order id is not kept.
  if v_order is not null then
    select * into m from public.robot_mission x where x.id = v_order and x.robot_id = rb.id for update;
  end if;

  insert into public.robot_state as s (robot_id, org_id, mission_id, seq, mission_state, state, reported_at)
  values (rb.id, rb.org_id, m.id, v_seq, v_state, p_state, v_ts)
  on conflict (robot_id) do update
  set mission_id = excluded.mission_id, seq = excluded.seq, mission_state = excluded.mission_state,
    state = excluded.state, reported_at = excluded.reported_at, received_at = now()
  where s.seq < excluded.seq
  returning s.robot_id into v_done;
  -- A concurrent report with a higher seq won.
  if v_done is null or m.id is null or not private.robot_mission_open(m.status) then
    return;
  end if;
  if prev.mission_id is not distinct from m.id and prev.mission_state = v_state then
    return;
  end if;

  insert into public.robot_mission_event (org_id, mission_id, robot_id, kind, mission_state, payload)
  values (m.org_id, m.id, m.robot_id, 'state', v_state, jsonb_strip_nulls(jsonb_build_object(
    'seq', v_seq,
    'errors', case when jsonb_typeof(p_state -> 'errors') = 'array' and jsonb_array_length(p_state -> 'errors') > 0
                then p_state -> 'errors' end)));
  v_status := case v_state
    when 'starting' then 'running' when 'running' then 'running' when 'charging' then 'running'
    when 'paused' then 'paused'
  end;
  if v_status is not null and v_status <> m.status then
    update public.robot_mission x set status = v_status where x.id = m.id;
  end if;
end;
$$;
comment on function public.robot_report_state(jsonb) is
  'Robot bridge (robot): state. Keeps the last state per robot (higher seq only); a mission_state change of the robot''s open order is an event and moves the mission to running or paused.';

-- track_chunk: at most 600 points; a resent chunk_seq is ignored. Chunks of a
-- closed order are still taken (the agent's offline outbox).
create function public.robot_append_track(p_chunk jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  rb public.robot;
  m public.robot_mission;
  v_order uuid := private.robot_json_uuid(p_chunk -> 'order_id');
  v_seq bigint := private.robot_json_int(p_chunk -> 'chunk_seq');
  v_inserted boolean;
begin
  perform private.assert_not_demo();
  rb := private.robot_for_caller();
  if not private.robot_json_message(p_chunk) or v_order is null or v_seq is null
     or v_seq not between 0 and 2147483647
     or not private.robot_track_points_ok(p_chunk -> 'points') then
    raise exception 'invalid_input' using errcode = '22023', detail = 'track';
  end if;
  -- FOR SHARE conflicts with robot_finish_order's FOR UPDATE: a last chunk
  -- and the finish run one after the other, so one of the two coverage tries
  -- sees both.
  select * into m from public.robot_mission x where x.id = v_order and x.robot_id = rb.id for share;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  insert into public.robot_track_chunk (mission_id, chunk_seq, org_id, robot_id, points)
  values (m.id, v_seq, m.org_id, m.robot_id, p_chunk -> 'points')
  on conflict (mission_id, chunk_seq) do nothing
  returning true into v_inserted;
  if v_inserted then
    -- Locking contract: callers hold a lock on the mission row (here FOR
    -- SHARE, in robot_finish_order FOR UPDATE); the coverage migration must
    -- re-read the chunks in a new statement.
    perform private.robot_try_coverage(m.id);
  end if;
end;
$$;
comment on function public.robot_append_track(jsonb) is
  'Robot bridge (robot): track_chunk. Stores a chunk of [t, lat, lon, work] points (at most 600) once per chunk_seq, also for a closed order, then tries the coverage.';

-- action_result: resolves a pending command; a resend is a no-op.
create function public.robot_ack_action(p_result jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  rb public.robot;
  c public.robot_mission_command;
  v_action uuid := private.robot_json_uuid(p_result -> 'action_id');
  v_ok boolean;
begin
  perform private.assert_not_demo();
  rb := private.robot_for_caller();
  if not private.robot_json_message(p_result) or v_action is null
     or jsonb_typeof(p_result -> 'ok') is distinct from 'boolean'
     or not private.robot_json_text_ok(p_result -> 'message') then
    raise exception 'invalid_input' using errcode = '22023', detail = 'action_result';
  end if;
  v_ok := (p_result -> 'ok')::boolean;
  select * into c from public.robot_mission_command x where x.id = v_action and x.robot_id = rb.id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if c.status <> 'pending' then
    return;
  end if;
  update public.robot_mission_command x
  set status = case when v_ok then 'ok' else 'failed' end, message = private.robot_json_text(p_result -> 'message'),
    resolved_at = now()
  where x.id = c.id;
  insert into public.robot_mission_event (org_id, mission_id, robot_id, kind, payload)
  values (c.org_id, c.mission_id, c.robot_id, 'command_result', jsonb_strip_nulls(jsonb_build_object(
    'action_id', c.id, 'action', c.action, 'ok', v_ok, 'message', private.robot_json_text(p_result -> 'message'))));
end;
$$;
comment on function public.robot_ack_action(jsonb) is
  'Robot bridge (robot): action_result. A pending command becomes ok or failed with the robot''s message; a resend is a no-op.';

-- order_result: closes the open order (done, failed, aborted). message is the
-- reason (local_abort for an abort on the robot itself). The same outcome
-- again is a no-op.
create function public.robot_finish_order(p_result jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  rb public.robot;
  m public.robot_mission;
  v_order uuid := private.robot_json_uuid(p_result -> 'order_id');
  v_last bigint := private.robot_json_int(p_result -> 'last_chunk_seq');
  v_outcome text := p_result ->> 'outcome';
begin
  perform private.assert_not_demo();
  rb := private.robot_for_caller();
  if not private.robot_json_message(p_result) or v_order is null
     or jsonb_typeof(p_result -> 'outcome') is distinct from 'string'
     or v_outcome not in ('done', 'failed', 'aborted')
     or v_last is null or v_last not between -1 and 2147483647
     or not private.robot_json_text_ok(p_result -> 'message') then
    raise exception 'invalid_input' using errcode = '22023', detail = 'result';
  end if;
  select * into m from public.robot_mission x where x.id = v_order and x.robot_id = rb.id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if not private.robot_mission_open(m.status) then
    if m.status::text = v_outcome then
      return;
    end if;
    raise exception 'invalid_status' using errcode = 'P0001';
  end if;
  update public.robot_mission x
  set status = v_outcome::public.robot_mission_status, reason = private.robot_json_text(p_result -> 'message'),
    last_chunk_seq = v_last, finished_at = now()
  where x.id = m.id;
  insert into public.robot_mission_event (org_id, mission_id, robot_id, kind, payload)
  values (m.org_id, m.id, m.robot_id, 'finished', jsonb_strip_nulls(jsonb_build_object(
    'outcome', v_outcome, 'last_chunk_seq', v_last, 'message', private.robot_json_text(p_result -> 'message'))));
  perform private.robot_close_pending_commands(m);
  -- Locking contract: callers hold a lock on the mission row (here FOR
  -- UPDATE, taken above; robot_append_track FOR SHARE); the coverage
  -- migration must re-read the chunks in a new statement.
  perform private.robot_try_coverage(m.id);
end;
$$;
comment on function public.robot_finish_order(jsonb) is
  'Robot bridge (robot): order_result. Closes the open order as done, failed or aborted with last_chunk_seq (-1: no track) and the message as reason, then tries the coverage. The same outcome again is a no-op.';

-- Ops' last resort: a mission leaves the open states only through the robot
-- (robot_ack_order, robot_finish_order), and an open mission keeps the robot
-- from being turned off (ops_set_robot_active, robot_busy). When the robot
-- does not answer (offline, broken, stolen, its credentials leaked), ops close
-- the record: aborted with reason ops_closed, its pending commands failed
-- (order_closed), an ops_closed event (the previous status and ops' note),
-- audited. It does not stop the robot: nothing is sent to it. No coverage is
-- tried: last_chunk_seq stays null, the ratio unknown.
--
-- Lock order mission -> commands, as robot_finish_order: the two serialise on
-- the mission row; the second sees a closed mission. Afterwards the robot's
-- calls get what they get for any closed mission:
-- - robot_finish_order: outcome aborted is a no-op (the same outcome),
--   done or failed invalid_status (P0001); either way the agent is done
--   with the message (P0001 is final for it);
-- - robot_ack_order: a rejection invalid_status; an acceptance a no-op (the
--   late width is still kept, as for any acknowledgement after a closing);
-- - robot_append_track: the chunk is kept, no coverage (last_chunk_seq null);
-- - robot_ack_action: the command was failed already, a no-op;
-- - robot_fetch_order: no order, no commands.
create function public.ops_close_robot_mission(p_mission_id uuid, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.robot_mission;
  v_note text := nullif(btrim(p_reason), '');
begin
  perform private.assert_not_demo();
  select * into m from public.robot_mission x where x.id = p_mission_id;
  if not found or m.org_id not in (select authz.user_org_ids()) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.require_ops(m.org_id);
  if v_note is not null and length(v_note) > 500 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'reason';
  end if;
  select * into m from public.robot_mission x where x.id = p_mission_id for update;
  if not private.robot_mission_open(m.status) then
    raise exception 'invalid_status' using errcode = 'P0001';
  end if;
  update public.robot_mission x
  set status = 'aborted', reason = 'ops_closed', finished_at = now()
  where x.id = m.id;
  insert into public.robot_mission_event (org_id, mission_id, robot_id, kind, payload)
  values (m.org_id, m.id, m.robot_id, 'ops_closed',
    jsonb_strip_nulls(jsonb_build_object('previous_status', m.status, 'note', v_note)));
  perform private.robot_close_pending_commands(m);
  perform private.audit(m.org_id, (select auth.uid()), 'ops', 'robot_mission.ops_close', 'robot_mission', m.id,
    jsonb_strip_nulls(jsonb_build_object('previous_status', m.status, 'note', v_note)));
end;
$$;
comment on function public.ops_close_robot_mission(uuid, text) is
  'Robot bridge (ops): last resort when the robot does not answer. Closes an open mission as aborted (reason ops_closed) without the robot: pending commands failed (order_closed), an ops_closed event, audited; nothing is sent to the robot and no coverage is computed. invalid_status for a closed mission.';

-- ---------------------------------------------------------------------------
-- 6. Task 3 review fixes
-- ---------------------------------------------------------------------------

-- As 20261202120100_robot_missions.sql, except that a repeated name within a
-- kind gets the feature's Z-<first 8 of its id> (a part number for a
-- multi-polygon's parts), not " (2)", which a real zone name can be; when
-- that still repeats (an 8-character prefix shared), the full id.
create or replace function private.robot_site(p_parcel_id uuid, p_area_name text, p_tree_radius_m real)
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
  named1 as (
    select f.*,
      case when row_number() over (partition by f.kind, f.base order by f.grp, f.o1, f.o2, f.o3, f.o4, f.part) = 1
        then f.base
        else f.base || ' (Z-' || left(f.o4::text, 8) || case when f.part > 0 then '.' || f.part else '' end || ')'
      end as name1
    from feature f
  ),
  named as (
    select n.*,
      case when row_number() over (partition by n.kind, n.name1 order by n.grp, n.o1, n.o2, n.o3, n.o4, n.part) = 1
        then n.name1
        else n.base || ' (Z-' || n.o4::text || case when n.part > 0 then '.' || n.part else '' end || ')'
      end as name
    from named1 n
  )
  select jsonb_build_object(
    'type', 'FeatureCollection',
    'features', coalesce(jsonb_agg(
      jsonb_build_object(
        'type', 'Feature',
        'properties', jsonb_strip_nulls(jsonb_build_object(
          'kind', n.kind,
          'name', n.name,
          'radius_m', n.radius_m,
          'label', n.label)),
        'geometry', extensions.st_asgeojson(n.geom, 8)::jsonb)
      order by n.grp, n.o1, n.o2, n.o3, n.o4, n.part), '[]'::jsonb))
  from named n;
$$;
comment on function private.robot_site(uuid, text, real) is
  'Robot bridge: the site file of a parcel for maraba (area = latest approved boundary named p_area_name, tree obstacles, keep-outs, pois; a repeated name gets Z-<id>); no personal data.';

-- As 20261202120100_robot_missions.sql, except:
-- - the request's robot model (the owner chose and was priced for it), when
--   set, must be the robot's (invalid_input / robot);
-- - the latest approved boundary, the tree positions check and the site are
--   read in one statement, so one snapshot: boundary_id is always the
--   boundary of the site's area, and no tree can lose its position between
--   the check and the site.
create or replace function public.ops_dispatch_robot_mission(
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
  v_unplaced boolean;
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
  -- One answer for unknown, foreign, inactive and unable robots, and for a
  -- robot of another model than the request's.
  select * into rb from public.robot x where x.id = p_robot_id for share;
  if not found or rb.org_id <> r.org_id or not rb.active
     or not exists (
       select 1 from public.service_type_robot_model sm
       where sm.service_type_id = t.id and sm.robot_model_id = rb.robot_model_id
     )
     or (r.robot_model_id is not null and r.robot_model_id <> rb.robot_model_id) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'robot';
  end if;
  if p_tree_radius_m is null or not (p_tree_radius_m between 0.1::real and 3::real) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'tree_radius';
  end if;
  if p_angle_deg is not null and not (p_angle_deg between 0::real and 360::real) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'angle_deg';
  end if;
  -- One statement, one snapshot: robot_site is stable, so it reads with this
  -- query's snapshot and builds its area from the same boundary row as b.
  -- No approved boundary: no row, all three null.
  select b.id,
    exists (
      -- A tree missing from the site is a tree the robot drives into.
      select 1 from public.tree x join public.slot s on s.id = x.slot_id
      where x.parcel_id = r.parcel_id and x.status = 'active' and s.position is null),
    private.robot_site(r.parcel_id, r.number, p_tree_radius_m)
  into v_boundary, v_unplaced, v_site
  from (
    select x.id from public.boundary x
    where x.parcel_id = r.parcel_id and x.owner_approved_at is not null
    order by x.version desc limit 1
  ) b;
  if v_boundary is null then
    raise exception 'invalid_input' using errcode = '22023', detail = 'boundary';
  end if;
  if v_unplaced then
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
  'Robot bridge: ops sends a scheduled weed_mowing request to a robot (of the request''s model when it names one): checks, builds the site file and the coverage mission, writes the mission and announces order_available. Returns the mission (order) id.';

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on function private.robot_try_coverage(uuid) from public;
revoke all on function private.robot_close_pending_commands(public.robot_mission) from public;
revoke all on function private.robot_json_message(jsonb) from public;
revoke all on function private.robot_json_uuid(jsonb) from public;
revoke all on function private.robot_json_int(jsonb) from public;
revoke all on function private.robot_json_ts(jsonb) from public;
revoke all on function private.robot_json_text_ok(jsonb) from public;
revoke all on function private.robot_json_text(jsonb) from public;
revoke all on function private.robot_track_point_ok(jsonb) from public;
revoke all on function private.robot_track_points_ok(jsonb) from public;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.robot_fetch_order()',
    'public.robot_ack_order(jsonb)',
    'public.robot_report_state(jsonb)',
    'public.robot_append_track(jsonb)',
    'public.robot_ack_action(jsonb)',
    'public.robot_finish_order(jsonb)',
    'public.ops_close_robot_mission(uuid, text)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end;
$$;
