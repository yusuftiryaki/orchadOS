-- Evening return to the dock and a charging robot's ready time
-- (docs/superpowers/specs/2026-12-03-robot-aksam-donus-design.md §1–2;
-- docs/arayuzler.md "Robot görev protokolü").
--
-- 1. public.robot_mission_command.reason: why the command was given (the
--    fleet planner's planner_evening / planner_morning; null for ops and the
--    system). private.robot_enqueue_command stores it, and
--    private.robot_instant_action_message puts it in the instant_action
--    message (an optional field: old agents ignore it).
-- 2. public.robot_mission.ready_at: a `charging` refusal's ready time, on the
--    server's clock: received + (ready_at - ts) of the robot's order_ack,
--    clamped to 0..24 h (the robot's clock is not trusted). Null: no estimate
--    (an old agent) or another reason. public.robot_ack_order reads it.
-- 3. public.fleet_planner_claim: a robot's `charging` refusal of today is no
--    longer downToday; it comes as `charging` {rejectedAt, readyAt} on the
--    planning clock (private.fleet_planning_time) and the engine keeps the
--    robot off work until it is ready (planner-v1).
--
-- 4. public.notification.vars may carry `days` (service_scheduled of a job
--    over several days, written by private.fleet_commit since
--    20261208100100_fleet_planner.sql; the check forgot it, so committing a
--    multi-day job failed the whole apply).
--
-- No new table (no demo guard to attach). Error codes as
-- 20261202120150_robot_rpc.sql: invalid_input 22023 with detail ready_at.

-- ---------------------------------------------------------------------------
-- 1. The command's reason
-- ---------------------------------------------------------------------------

alter table public.robot_mission_command
  add column reason text check (reason ~ '^[a-z][a-z0-9_]{0,39}$');
comment on column public.robot_mission_command.reason is
  'Robot bridge: why the command was given, sent as instant_action.reason (planner_evening, planner_morning); null: ops or the system.';

create or replace function private.robot_instant_action_message(c public.robot_mission_command)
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
    'action', c.action)
    || case when c.reason is null then '{}'::jsonb else jsonb_build_object('reason', c.reason) end;
$$;
comment on function private.robot_instant_action_message(public.robot_mission_command) is
  'Robot bridge: the protocol''s instant_action message for a command (action_id = the command id; reason when the command has one).';

create or replace function private.robot_enqueue_command(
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
  insert into public.robot_mission_command (org_id, mission_id, robot_id, action, requested_by, reason)
  values (m.org_id, m.id, m.robot_id, p_action, p_requested_by, p_reason)
  returning * into c;
  insert into public.robot_mission_event (org_id, mission_id, robot_id, kind, payload)
  values (m.org_id, m.id, m.robot_id, 'command',
    jsonb_build_object('action_id', c.id, 'action', c.action)
      || case when p_reason is null then '{}'::jsonb else jsonb_build_object('reason', p_reason) end);
  perform private.robot_broadcast(m.robot_id, 'instant_action', private.robot_instant_action_message(c));
  return c.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. A charging refusal's ready time
-- ---------------------------------------------------------------------------

alter table public.robot_mission
  add column ready_at timestamptz;
comment on column public.robot_mission.ready_at is
  'Robot bridge: a `charging` refusal''s estimate of when the robot can work, on the server''s clock (received + ready_at - ts of the order_ack, 0..24 h); null: none.';

-- order_ack's ready_at as a server time: received + (ready_at - ts), clamped
-- to 0..24 h. Null when absent; invalid_input/ready_at when not a timestamp.
create function private.robot_ack_ready_at(p_ack jsonb)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
declare
  v_ready timestamptz;
  v_ts timestamptz;
begin
  if not (p_ack ? 'ready_at') or jsonb_typeof(p_ack -> 'ready_at') = 'null' then
    return null;
  end if;
  v_ready := private.robot_json_ts(p_ack -> 'ready_at');
  v_ts := private.robot_json_ts(p_ack -> 'ts');
  if v_ready is null or v_ts is null then
    raise exception 'invalid_input' using errcode = '22023', detail = 'ready_at';
  end if;
  return now() + least(greatest(v_ready - v_ts, interval '0'), interval '24 hours');
end;
$$;
revoke all on function private.robot_ack_ready_at(jsonb) from public;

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
comment on function public.robot_ack_order(jsonb) is
  'Robot bridge (robot): order_ack. Accepted: the mission is accepted with the reported work width; rejected: closed with the reason (and, for charging, the ready time). A resent decision is a no-op, a different one invalid_status.';

-- ---------------------------------------------------------------------------
-- 3. The planner's input: a charging robot
-- ---------------------------------------------------------------------------

-- A server time on an org's planning clock: through the latest run that had
-- started by then (its now_at + the time since it started). A run's now_at is
-- its start but when p_now is given (tests and the fake fleet move a clock),
-- so this is p_at itself in production; without a run, p_at.
create function private.fleet_planning_time(p_org_id uuid, p_at timestamptz)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select coalesce((
    select r.now_at + (p_at - r.started_at)
    from public.plan_run r
    where r.org_id = p_org_id and r.started_at <= p_at
    order by r.started_at desc limit 1), p_at);
$$;
revoke all on function private.fleet_planning_time(uuid, timestamptz) from public;

create or replace function public.fleet_planner_claim(p_org_id uuid, p_trigger text default 'tick', p_now timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := coalesce(p_now, now());
  v_local timestamp := v_now at time zone 'Europe/Istanbul';
  v_today date := (v_now at time zone 'Europe/Istanbul')::date;
  v_nightly_done boolean;
  v_commit boolean;
  v_mode text;
  v_run uuid;
  v_requests jsonb;
  v_robots jsonb;
  v_stations jsonb;
  v_assignments jsonb;
  v_parcels uuid[];
  v_forecast jsonb := jsonb_build_object('parcels', '[]'::jsonb, 'cells', '{}'::jsonb);
  v_part jsonb;
  i integer;
begin
  if p_trigger is null or p_trigger not in ('tick', 'event', 'manual') or not isfinite(v_now) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'trigger';
  end if;
  if not private.fleet_planner_enabled(p_org_id) then
    return jsonb_build_object('skipped', 'disabled');
  end if;
  perform 1 from public.fleet_planner_org f where f.org_id = p_org_id for update;
  -- A run that never came back (the function died) is over after 10 minutes.
  update public.plan_run x set status = 'failed', finished_at = now(), error = 'stale'
  where x.org_id = p_org_id and x.status = 'running' and x.started_at < now() - interval '10 minutes';
  if exists (select 1 from public.plan_run x where x.org_id = p_org_id and x.status = 'running') then
    update public.fleet_planner_org f set rerun_requested = true where f.org_id = p_org_id;
    return jsonb_build_object('skipped', 'busy');
  end if;

  v_nightly_done := exists (
    select 1 from public.plan_run x
    where x.org_id = p_org_id and x.status = 'done' and x.commit_day = v_today + 1);
  v_commit := v_local::time >= time '20:00' and not v_nightly_done;
  v_mode := case when v_commit or p_trigger = 'manual' then 'nightly' else 'event' end;

  insert into public.plan_run (org_id, trigger, mode, commit_day, now_at, reason)
  values (p_org_id, p_trigger, v_mode, case when v_commit then v_today + 1 end, v_now,
    (select f.poke_reason from public.fleet_planner_org f where f.org_id = p_org_id))
  returning id into v_run;
  update public.fleet_planner_org f set rerun_requested = false, poke_reason = null where f.org_id = p_org_id;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id, 'lat', extensions.st_y(s.location), 'lon', extensions.st_x(s.location),
      'chargeSlots', s.charge_slots) order by s.id), '[]'::jsonb)
  into v_stations
  from public.station s where s.org_id = p_org_id and s.active;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', rb.id, 'name', rb.name, 'modelId', rb.robot_model_id,
      'stationId', st.id, 'active', rb.active,
      'spec', case when m.mow_rate_m2_h is not null and m.battery_work_min is not null and m.charge_min is not null
                    and m.travel_kmh is not null and m.range_km is not null
               then jsonb_build_object('mowRateM2H', m.mow_rate_m2_h, 'batteryWorkMin', m.battery_work_min,
                      'chargeMin', m.charge_min, 'travelKmh', m.travel_kmh, 'rangeKm', m.range_km) end,
      'downToday', case
        -- Silent for 15 minutes (the robot's own clock is not trusted).
        when rs.received_at is null or rs.received_at < now() - interval '15 minutes' then 'offline'
        -- It refused (other than `charging`) or failed one of today's
        -- planned jobs (the planning day, not the clock of the mission row).
        else (select case when x.end_reason like 'mission\_rejected%' then 'rejected' else 'failed' end
              from public.plan_assignment x
              where x.robot_id = rb.id and x.status = 'failed'
                and ((x.end_reason like 'mission\_rejected%' and x.end_reason <> 'mission_rejected:charging')
                     or x.end_reason like 'mission\_failed%')
                and x.start_day <= v_today and x.start_day + x.day_count > v_today
              order by x.ended_at desc limit 1)
      end,
      -- Its latest `charging` refusal of one of today's jobs, on the planning
      -- clock (private.fleet_planning_time). readyAt is the robot's estimate
      -- (robot_mission.ready_at, null for an old agent); the engine adds its
      -- margin or the model's charge_min.
      'charging', (
        select jsonb_build_object(
          'rejectedAt', private.robot_ts(t.at),
          'readyAt', private.robot_ts(t.at + (y.ready_at - y.finished_at)))
        from public.plan_assignment x
        join public.robot_mission y on y.id = x.mission_id
        cross join lateral (select private.fleet_planning_time(p_org_id, y.finished_at) as at) t
        where x.robot_id = rb.id and x.status = 'failed' and x.end_reason = 'mission_rejected:charging'
          and y.finished_at is not null
          and x.start_day <= v_today and x.start_day + x.day_count > v_today
        order by x.ended_at desc limit 1),
      'openMission', (
        select jsonb_build_object('missionId', x.id, 'requestId', x.service_request_id, 'status', x.status,
          'pausedBy', case when x.status <> 'paused' then null
            else coalesce((
              select case when c.action = 'pause' and c.status <> 'failed'
                            then case when c.requested_by is null then 'planner' else 'ops' end
                          else 'robot' end
              from public.robot_mission_command c
              where c.mission_id = x.id and c.action in ('pause', 'resume')
              order by c.requested_at desc limit 1), 'robot') end)
        from public.robot_mission x
        where x.robot_id = rb.id and x.status in ('dispatched', 'accepted', 'running', 'paused'))
    ) order by rb.id), '[]'::jsonb)
  into v_robots
  from public.robot rb
  join public.robot_model m on m.id = rb.robot_model_id
  left join public.station st on st.id = rb.home_station_id and st.active
  left join public.robot_state rs on rs.robot_id = rb.id
  where rb.org_id = p_org_id;

  with req as (
    select r.*, d.earliest, d.deadline, private.weather_parcel_point(r.parcel_id) as pt
    from public.service_request r
    join public.service_type t on t.id = r.service_type_id and t.operation_kind = 'mowing'
    cross join lateral private.fleet_request_days(r) d
    where r.org_id = p_org_id and r.status in ('requested', 'scheduled')
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'number', r.number, 'parcelId', r.parcel_id,
      'createdAt', to_char(r.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      'status', r.status, 'scheduledDate', r.scheduled_date, 'areaM2', r.area_m2,
      'lat', extensions.st_y(r.pt), 'lon', extensions.st_x(r.pt),
      'siteReady', exists (
          select 1 from public.boundary b where b.parcel_id = r.parcel_id and b.owner_approved_at is not null)
        and not exists (
          select 1 from public.tree x join public.slot s on s.id = x.slot_id
          where x.parcel_id = r.parcel_id and x.status = 'active' and s.position is null),
      'hasPrice', coalesce(r.quote_total_kurus, r.estimate_total_kurus) is not null,
      'modelIds', coalesce((
          select jsonb_agg(sm.robot_model_id order by sm.robot_model_id)
          from public.service_type_robot_model sm
          join public.robot_model m on m.id = sm.robot_model_id and m.active
          where sm.service_type_id = r.service_type_id
            and (r.robot_model_id is null or sm.robot_model_id = r.robot_model_id)), '[]'::jsonb),
      'earliest', r.earliest, 'deadline', r.deadline,
      'pinned', r.status = 'scheduled' and r.scheduled_date >= v_today
        and not exists (select 1 from public.plan_assignment a where a.service_request_id = r.id),
      'plannedBefore', exists (select 1 from public.plan_assignment a where a.service_request_id = r.id),
      'inProgress', exists (
          select 1 from public.robot_mission x
          where x.service_request_id = r.id and x.status in ('dispatched', 'accepted', 'running', 'paused'))
        or exists (select 1 from public.plan_assignment a where a.service_request_id = r.id and a.status = 'done')
    ) order by r.id), '[]'::jsonb),
    array_agg(r.parcel_id)
  into v_requests, v_parcels
  from req r;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', a.id, 'requestId', a.service_request_id, 'robotId', a.robot_id, 'startDay', a.start_day,
      'dayCount', a.day_count, 'slots', a.slots, 'seq', a.seq, 'status', a.status, 'locked', a.locked,
      'missionId', a.mission_id) order by a.id), '[]'::jsonb)
  into v_assignments
  from public.plan_assignment a
  where a.org_id = p_org_id and a.status in ('proposed', 'committed', 'dispatched');

  -- work_forecast takes 500 parcels at a time.
  v_parcels := array(select distinct x from unnest(coalesce(v_parcels, '{}')) x order by x);
  i := 1;
  while i <= coalesce(cardinality(v_parcels), 0) loop
    v_part := private.work_forecast_payload(v_parcels[i:i + 499], v_now);
    v_forecast := jsonb_build_object('as_of', v_part -> 'as_of',
      'parcels', (v_forecast -> 'parcels') || (v_part -> 'parcels'),
      'cells', (v_forecast -> 'cells') || (v_part -> 'cells'));
    i := i + 500;
  end loop;

  update public.plan_run x
  set input_summary = jsonb_build_object('requests', jsonb_array_length(v_requests),
    'robots', jsonb_array_length(v_robots), 'stations', jsonb_array_length(v_stations),
    'assignments', jsonb_array_length(v_assignments), 'parcels', coalesce(cardinality(v_parcels), 0),
    'nightly_done', v_nightly_done)
  where x.id = v_run;

  return jsonb_build_object(
    'run_id', v_run,
    'input', jsonb_build_object(
      'now', to_char(v_now at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      'mode', v_mode, 'commit', v_commit, 'horizonDays', 14, 'workStartHour', 7, 'workEndHour', 19,
      'nightlyDone', v_nightly_done, 'stations', v_stations, 'robots', v_robots, 'requests', v_requests,
      'assignments', v_assignments),
    'forecast', v_forecast);
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. A multi-day job's notice
-- ---------------------------------------------------------------------------

alter table public.notification drop constraint notification_vars_check;
alter table public.notification add constraint notification_vars_check
  check (jsonb_typeof(vars) = 'object' and (vars - array['parcel_name', 'date', 'path', 'ref', 'days']) = '{}'::jsonb
    and (not vars ? 'days' or (jsonb_typeof(vars -> 'days') = 'number' and (vars ->> 'days')::numeric between 2 and 14)));
comment on column public.notification.vars is
  'parcel_name, date (YYYY-MM-DD), path (portal path), ref (document number), days (service_scheduled of a job over 2..14 days); nothing else.';
