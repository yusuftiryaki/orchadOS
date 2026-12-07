-- Lock order of the station network's legs lock (private.fleet_legs_lock,
-- docs/superpowers/specs/2026-12-05-istasyon-agi-design.md §7.1).
--
-- The planner's apply (fleet_planner_apply) and the minute job
-- (fleet_next_leg) take the org's legs lock first and then lock order rows
-- (the evening pause and the morning resume select the open order FOR
-- UPDATE). A robot's report took them the other way round: robot_report_state
-- locked its order's row, moved it to running or paused, and the status
-- change's trigger (robot_mission_legs_end) then waited for the legs lock. In
-- about one fleet sim run in twenty the two met and Postgres killed the
-- robot's report with a deadlock (seen in the local database log:
-- robot_report_state waiting for the advisory lock, fleet_planner_apply for
-- the report's transaction).
--
-- Now every function that changes an order's status in an org with the
-- station network takes the legs lock before it locks any row:
-- - robot_report_state, when the report moves its open order to another
--   status (read without a lock first; a heartbeat that changes nothing
--   takes no legs lock, so it never waits for an apply);
-- - robot_ack_order, robot_finish_order and ops_close_robot_mission, always
--   (once per order).
-- Each is its latest definition with only that added. Without the station
-- network nothing changes.

create or replace function public.robot_report_state(p_state jsonb)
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

  v_status := case v_state
    when 'starting' then 'running' when 'running' then 'running' when 'charging' then 'running'
    when 'paused' then 'paused'
  end;
  -- Lock order (station network): a report that moves its open order to
  -- running or paused fires robot_mission_legs_end, which takes the org's
  -- legs lock. It is taken here first, before any row lock, as the planner's
  -- apply and the minute job take it before the order rows they lock; the
  -- other way round the two deadlocked. The order's status is read without
  -- a lock: a report that changes no status (a heartbeat) takes no legs lock
  -- and never waits for an apply.
  if v_order is not null and v_status is not null and private.station_network_enabled(rb.org_id)
     and exists (select 1 from public.robot_mission x where x.id = v_order and x.robot_id = rb.id
                 and private.robot_mission_open(x.status) and x.status <> v_status) then
    perform private.fleet_legs_lock(rb.org_id);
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
  if v_status is not null and v_status <> m.status then
    update public.robot_mission x set status = v_status where x.id = m.id;
  end if;
end;
$$;


create or replace function public.robot_ack_order(p_ack jsonb)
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
  v_ready timestamptz;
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

  -- Lock order (station network): the org's legs lock before the order's
  -- row; robot_mission_legs_end takes it on the status change (see
  -- robot_report_state).
  if private.station_network_enabled(rb.org_id) then
    perform private.fleet_legs_lock(rb.org_id);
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
    -- Only a charging refusal has a ready time; elsewhere it is ignored.
    if private.robot_json_text(p_ack -> 'reason') = 'charging' then
      v_ready := private.robot_ack_ready_at(p_ack);
    end if;
    update public.robot_mission x set status = 'rejected', reason = private.robot_json_text(p_ack -> 'reason'),
      finished_at = now(), ready_at = v_ready
    where x.id = m.id;
    insert into public.robot_mission_event (org_id, mission_id, robot_id, kind, payload)
    values (m.org_id, m.id, m.robot_id, 'rejected', jsonb_strip_nulls(jsonb_build_object(
      'reason', private.robot_json_text(p_ack -> 'reason'),
      'ready_at', private.robot_ts(v_ready),
      'agent_version', private.robot_json_text(p_ack -> 'agent_version'))));
    perform private.robot_close_pending_commands(m);
  end if;
end;
$$;


create or replace function public.robot_finish_order(p_result jsonb)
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
  v_result jsonb := case when jsonb_typeof(p_result -> 'result') = 'object' then p_result -> 'result' end;
begin
  perform private.assert_not_demo();
  rb := private.robot_for_caller();
  if not private.robot_json_message(p_result) or v_order is null
     or jsonb_typeof(p_result -> 'outcome') is distinct from 'string'
     or v_outcome not in ('done', 'failed', 'aborted')
     or v_last is null or v_last not between -1 and 2147483647
     or not private.robot_json_text_ok(p_result -> 'message')
     or (p_result ? 'result' and jsonb_typeof(p_result -> 'result') not in ('object', 'null')) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'result';
  end if;
  -- Lock order (station network): the org's legs lock before the order's
  -- row; robot_mission_legs_end takes it on the status change (see
  -- robot_report_state).
  if private.station_network_enabled(rb.org_id) then
    perform private.fleet_legs_lock(rb.org_id);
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
  -- The result of the mission's type (multi-service, docs/arayuzler.md).
  if not private.robot_result_ok(m, v_outcome, v_result) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'result';
  end if;
  update public.robot_mission x
  set status = v_outcome::public.robot_mission_status, reason = private.robot_json_text(p_result -> 'message'),
    last_chunk_seq = v_last, finished_at = now(), result = v_result
  where x.id = m.id;
  insert into public.robot_mission_event (org_id, mission_id, robot_id, kind, payload)
  values (m.org_id, m.id, m.robot_id, 'finished', jsonb_strip_nulls(jsonb_build_object(
    'outcome', v_outcome, 'last_chunk_seq', v_last, 'message', private.robot_json_text(p_result -> 'message'))));
  perform private.robot_close_pending_commands(m);
  -- Locking contract: callers hold a lock on the mission row (here FOR
  -- UPDATE, taken above; robot_append_track FOR SHARE); the coverage
  -- migration must re-read the chunks in a new statement.
  perform private.robot_try_coverage(m.id);
  -- A done spraying, or one that stopped after spraying some of its mix.
  perform private.spray_record_application(m.id);
end;
$$;


create or replace function public.ops_close_robot_mission(p_mission_id uuid, p_reason text default null)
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
  -- Lock order (station network): the org's legs lock before the order's
  -- row; robot_mission_legs_end takes it on the status change (see
  -- robot_report_state).
  if private.station_network_enabled(m.org_id) then
    perform private.fleet_legs_lock(m.org_id);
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

