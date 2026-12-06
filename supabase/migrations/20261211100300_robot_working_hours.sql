-- Robot working hours 07:00-24:00, package P
-- (docs/superpowers/specs/2026-12-06-calisma-saatleri-design.md §4.1, §5).
--
-- 1. public.fleet_planner_org.work_start_hour / work_end_hour: an org's local
--    working hours for its robots (whole hours, 0 <= start < end <= 24; 7
--    and 24 by default; every existing org moves to 24). Not edited in the
--    app: every org works 07:00-24:00; tests and the sims change them in
--    the database.
-- 2. public.fleet_planner_claim gives them to the planner (workStartHour,
--    workEndHour) instead of the fixed 7 and 19; the run's input summary
--    records them. Everything that followed 19:00 (the evening pause of a
--    job over days, the trip home or to the night station, planner-v3's
--    end of the day, the morning resume) follows the org's hours in the
--    planner.
-- 3. public.plan_run.workability_version: the weather rules' version a run
--    placed its jobs by hour slots with (result_summary.workabilityVersion,
--    written by fleet_planner_apply from the planner's stats; null for a run
--    without hour slots).
-- 4. Hourly rentals: the owner's window lies within 07:00-24:00
--    (public.customer_request_service; was 07:00-19:00), and a time
--    parameter (orchados.params/1) may be 24:00, the end of the day
--    (private.service_params_check; the web form and checkParams the same).
-- 5. private.fleet_robot_anchor: a robot whose job's order ended at the
--    parcel starts its day there also when today's last leg is of that
--    order (found by the fleet sim at 07:00-24:00).

-- ---------------------------------------------------------------------------
-- 1. Working hours
-- ---------------------------------------------------------------------------

alter table public.fleet_planner_org
  add column work_start_hour smallint not null default 7,
  add column work_end_hour smallint not null default 24,
  add constraint fleet_planner_org_work_hours_check
    check (work_start_hour >= 0 and work_start_hour < work_end_hour and work_end_hour <= 24);
comment on column public.fleet_planner_org.work_start_hour is
  'Fleet planner: the local hour the robots'' working day starts (07 for every org; not edited in the app).';
comment on column public.fleet_planner_org.work_end_hour is
  'Fleet planner: the local hour the robots'' working day ends, 24 = midnight (every org; not edited in the app). Jobs over days pause then and the robots are docked by it.';

-- ---------------------------------------------------------------------------
-- 3. The weather rules' version of a run with hour slots
-- ---------------------------------------------------------------------------

alter table public.plan_run
  add column workability_version text
    generated always as (left(result_summary ->> 'workabilityVersion', 40)) stored;
comment on column public.plan_run.workability_version is
  'Fleet planner: the workability version whose hour slots the run placed jobs in (null: whole working hours). From result_summary.';

-- ---------------------------------------------------------------------------
-- 4. A time parameter may be 24:00 (as 20261209100100_multi_service_catalog.sql)
-- ---------------------------------------------------------------------------

create or replace function private.service_params_check(p_schema jsonb, p_params jsonb)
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
      if jsonb_typeof(v) <> 'string' or v_text !~ '^(([01]\d|2[0-3]):[0-5]\d|24:00)$' then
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

-- ---------------------------------------------------------------------------
-- 4b. Hourly rental window 07:00-24:00 (as 20261209100100_multi_service_catalog.sql)
-- ---------------------------------------------------------------------------

create or replace function public.customer_request_service(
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
    if v_start < time '07:00' or v_end > time '24:00' then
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

-- ---------------------------------------------------------------------------
-- 2. The claim gives the org's working hours (as
--    20261210100200_station_network_charging_ready.sql)
-- ---------------------------------------------------------------------------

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
  -- Station network (planner-v3): the switch, and the network's input.
  v_net boolean;
  -- The org's local working hours (fleet_planner_org; 7 and 24 by default).
  v_start_hour smallint;
  v_end_hour smallint;
  v_network jsonb;
  v_v3 jsonb := '{}'::jsonb;
  i integer;
begin
  if p_trigger is null or p_trigger not in ('tick', 'event', 'manual') or not isfinite(v_now) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'trigger';
  end if;
  if not private.fleet_planner_enabled(p_org_id) then
    return jsonb_build_object('skipped', 'disabled');
  end if;
  select f.work_start_hour, f.work_end_hour into v_start_hour, v_end_hour
  from public.fleet_planner_org f where f.org_id = p_org_id for update;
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
  v_net := private.station_network_enabled(p_org_id);

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id, 'lat', extensions.st_y(s.location), 'lon', extensions.st_x(s.location),
      'chargeSlots', s.charge_slots, 'chemicalStorage', s.chemical_storage)
      -- planner-v3 (switch on only: off, the input stays as it was).
      || case when v_net then jsonb_build_object('kind', s.kind,
           'fillLat', extensions.st_y(s.fill_point), 'fillLon', extensions.st_x(s.fill_point),
           'hasHeading', s.dock_heading_deg is not null) else '{}'::jsonb end
      order by s.id), '[]'::jsonb)
  into v_stations
  from public.station s where s.org_id = p_org_id and s.active;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', rb.id, 'name', rb.name, 'modelId', rb.robot_model_id,
      'stationId', st.id, 'active', rb.active,
      -- A model without a mowing figure still plans its other services (their
      -- pairs carry the rates); mowRateM2H 0 then (planner-v2).
      'spec', case when m.battery_work_min is not null and m.charge_min is not null
                    and m.travel_kmh is not null and m.range_km is not null
               then jsonb_build_object('mowRateM2H', coalesce(m.mow_rate_m2_h, 0), 'batteryWorkMin', m.battery_work_min,
                      'chargeMin', m.charge_min, 'travelKmh', m.travel_kmh, 'rangeKm', m.range_km) end,
      'attachmentModelId', private.robot_attachment_model(rb.id),
      'tankL', private.robot_tank_l(rb.id),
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
      -- As 20261208100200_robot_evening_dock.sql: its latest `charging`
      -- refusal of one of today's jobs, on the planning clock
      -- (private.fleet_planning_time). readyAt is the robot's estimate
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
        -- A service order; a robot walking a transit leg is planned from its
        -- anchor (the leg's end) instead.
        where x.robot_id = rb.id and x.status in ('dispatched', 'accepted', 'running', 'paused')
          and x.kind = 'service')
    )
    -- planner-v3 (switch on only).
    || case when v_net then jsonb_build_object(
         'currentStationId', (select cs.id from public.station cs where cs.id = rb.current_station_id and cs.active),
         'transit', coalesce(rs.state -> 'transit' = 'true'::jsonb, false),
         'transitFailed', rb.transit_failed_at is not null,
         'anchor', private.fleet_robot_anchor(rb.id, v_today, v_now),
         'relocation', (
           select jsonb_build_object('id', x.id, 'toStationId', x.to_station_id, 'fromStationId', x.from_station_id,
             'mode', x.mode, 'status', x.status, 'plannedDay', x.planned_day,
             'proposedAt', private.robot_ts(x.proposed_at))
           from public.robot_relocation x
           where x.robot_id = rb.id and x.status in ('proposed', 'approved', 'in_progress')))
       else '{}'::jsonb end
    order by rb.id), '[]'::jsonb)
  into v_robots
  from public.robot rb
  join public.robot_model m on m.id = rb.robot_model_id
  left join public.station st on st.id = rb.home_station_id and st.active
  left join public.robot_state rs on rs.robot_id = rb.id
  where rb.org_id = p_org_id;

  with req as (
    select r.*, d.earliest, d.deadline, private.weather_parcel_point(r.parcel_id) as pt,
      t.work_mode, t.operation_kind as op, x.id as rx_id, x.status as rx_status,
      x.prescribed_on + x.valid_days as rx_valid_until, x.phi_days, x.rei_hours, x.dose_per_donum,
      x.water_l_per_donum
    from public.service_request r
    -- Robot services (planner-v2): mowing and the others some model can do.
    join public.service_type t on t.id = r.service_type_id
      and (t.operation_kind = 'mowing'
           or exists (select 1 from public.service_type_robot_model sm where sm.service_type_id = t.id))
    left join public.prescription x on x.id = r.prescription_id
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
        or exists (select 1 from public.plan_assignment a where a.service_request_id = r.id and a.status = 'done'),
      'workMode', r.work_mode,
      'activity', case r.op when 'spraying' then 'spraying' when 'tillage' then 'tillage' else 'mowing' end,
      'capabilities', coalesce((
          select jsonb_agg(jsonb_build_object('modelId', sm.robot_model_id,
              'attachmentModelId', sm.attachment_model_id,
              'areaRateM2H', coalesce(sm.area_rate_m2_h, case when r.op = 'mowing' then m.mow_rate_m2_h end),
              'treesPerH', sm.tree_rate_per_h) order by sm.robot_model_id)
          from public.service_type_robot_model sm
          join public.robot_model m on m.id = sm.robot_model_id and m.active
          where sm.service_type_id = r.service_type_id
            and (r.robot_model_id is null or sm.robot_model_id = r.robot_model_id)), '[]'::jsonb),
      'trees', case when r.work_mode = 'per_tree' then private.service_tree_count(r.parcel_id, r.params) end,
      'rental', case when r.rental_start is not null then jsonb_build_object(
          'start', to_char(r.rental_start at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
          'end', to_char(r.rental_end at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')) end,
      'spray', case when r.op = 'spraying' then jsonb_build_object(
          'prescription', coalesce(r.rx_status, 'none'),
          'validUntil', r.rx_valid_until,
          'phiDays', coalesce(r.phi_days, 0), 'reiHours', coalesce(r.rei_hours, 0),
          'mixL', round(coalesce(r.water_l_per_donum, 0) * r.area_m2 / 1000, 1),
          'productNeeded', round(coalesce(r.dose_per_donum, 0) * r.area_m2 / 1000, 2),
          'stockByStation', coalesce((
              select jsonb_object_agg(k.station_id, k.qty) from (
                select k.station_id, sum(private.chemical_balance(k.id)) as qty
                from public.chemical_stock k
                where k.service_request_id = r.id and k.prescription_id = r.rx_id
                group by k.station_id) k), '{}'::jsonb),
          'preparedByRobot', coalesce((
              select jsonb_object_agg(p.robot_id, p.n) from (
                select p.robot_id, count(*) as n from public.spray_preparation p
                where p.service_request_id = r.id and p.status = 'prepared' and p.day = v_today
                group by p.robot_id) p), '{}'::jsonb)) end
    )
    -- planner-v3 (switch on only): the parcel's entry node.
    || case when v_net then jsonb_build_object('entryNodeId', (
         select n.id from public.transit_node n
         where n.parcel_id = r.parcel_id and n.kind = 'parcel_entry' and n.active and n.org_id = p_org_id
           and private.transit_node_geom(n.id) is not null
         order by n.id limit 1))
       else '{}'::jsonb end
    order by r.id), '[]'::jsonb),
    array_agg(r.parcel_id)
  into v_requests, v_parcels
  from req r;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', a.id, 'requestId', a.service_request_id, 'robotId', a.robot_id, 'startDay', a.start_day,
      'dayCount', a.day_count, 'slots', a.slots, 'seq', a.seq, 'status', a.status, 'locked', a.locked,
      'missionId', a.mission_id)
      -- planner-v3 (switch on only): the job's dock station: its order's
      -- (order.dock) once dispatched, else the one the plan chose (fleet sim,
      -- package D: a kept job keeps it; the nearest may have no place).
      || case when v_net then jsonb_build_object('dockStationId', coalesce(
           (select s.id from public.robot_mission m join public.station s
              on s.org_id = m.org_id and private.station_dock_name(s.id) = m.dock ->> 'station'
            where m.id = a.mission_id),
           (select s.id from public.station s
            where s.org_id = p_org_id and s.id::text = a.reason #>> '{path,dock_station_id}')))
         else '{}'::jsonb end
      order by a.id), '[]'::jsonb)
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

  if v_net then
    v_network := private.fleet_network_input(p_org_id);
    v_v3 := jsonb_build_object(
      'network', v_network,
      'openRelocations', coalesce((
        select jsonb_agg(private.relocation_record(x) order by x.proposed_at, x.id)
        from public.robot_relocation x
        where x.org_id = p_org_id and x.status in ('proposed', 'approved', 'in_progress')), '[]'::jsonb),
      'relocationHistory', coalesce((
        select jsonb_agg(private.relocation_record(x) order by x.proposed_at, x.id)
        from public.robot_relocation x
        where x.org_id = p_org_id and x.status not in ('proposed', 'approved', 'in_progress')
          and coalesce(x.completed_at, x.decided_at, x.proposed_at) >= v_now - interval '7 days'), '[]'::jsonb));
  end if;

  update public.plan_run x
  set input_summary = jsonb_build_object('requests', jsonb_array_length(v_requests),
    'robots', jsonb_array_length(v_robots), 'stations', jsonb_array_length(v_stations),
    'assignments', jsonb_array_length(v_assignments), 'parcels', coalesce(cardinality(v_parcels), 0),
    'nightly_done', v_nightly_done, 'work_start_hour', coalesce(v_start_hour, 7),
    'work_end_hour', coalesce(v_end_hour, 24))
    || case when v_net then jsonb_build_object(
         'network_nodes', jsonb_array_length(v_network -> 'nodes'),
         'network_edges', jsonb_array_length(v_network -> 'edges')) else '{}'::jsonb end
  where x.id = v_run;

  return jsonb_build_object(
    'run_id', v_run,
    'input', jsonb_build_object(
      'now', to_char(v_now at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      'mode', v_mode, 'commit', v_commit, 'horizonDays', 14, 'workStartHour', coalesce(v_start_hour, 7), 'workEndHour', coalesce(v_end_hour, 24),
      'nightlyDone', v_nightly_done, 'stations', v_stations, 'robots', v_robots, 'requests', v_requests,
      'assignments', v_assignments, 'sprayWindows', private.fleet_spray_windows(p_org_id, v_now)) || v_v3,
    'forecast', v_forecast);
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. The anchor after a job that ended at the parcel (as
--    20261210100200_station_network_charging_ready.sql)
-- ---------------------------------------------------------------------------


-- Today's start of a robot in an intraday replan (types.ts Anchor): the end
-- node of its last dispatched or done leg today; at its planned end while
-- dispatched (not before now), now when done. No leg today went out: the
-- entry of the parcel of its last order when that was a job (done, aborted or
-- failed) and the robot is not docked now (it stayed at the parcel), now. Else null (the day starts at its current station).
-- Package P: the same entry when today's last leg belongs to that job's order
-- (its work leg, or the night leg of a job over days or past its day that
-- ended early in the morning): the robot is at the parcel, not at the leg's
-- night station (found by the fleet sim at 07:00-24:00: a job paused at the
-- end of the day finished the next morning, and the next walk from its night
-- station was refused transit_far).
create or replace function private.fleet_robot_anchor(p_robot_id uuid, p_day date, p_now timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with battery as (
    select round(least(1, greatest(0, (rs.state #>> '{battery,soc}')::numeric)) * m.battery_work_min) as minutes
    from public.robot_state rs
    join public.robot rb on rb.id = rs.robot_id
    join public.robot_model m on m.id = rb.robot_model_id
    where rs.robot_id = p_robot_id and jsonb_typeof(rs.state #> '{battery,soc}') = 'number'
      and m.battery_work_min is not null
  ),
  leg as (
    select jsonb_build_object('nodeId', l.to_node,
      'at', private.robot_ts(case when l.status = 'dispatched' then greatest(l.end_at, p_now) else p_now end),
      -- Where the robot is now (its last leg done): its battery as it reports
      -- it (state.battery.soc × the model's work minutes). A charging stop or
      -- an order still under way: the engine's own (full at a station at the
      -- stop's end, half at a parcel entry).
      'batteryMin', case when l.status = 'done' then (select minutes from battery) end) as anchor,
      coalesce(l.mission_id, (select a.mission_id from public.plan_assignment a where a.id = l.assignment_id))
        as mission_id
    from public.plan_leg l
    join public.transit_node n on n.id = l.to_node and n.active
    where l.robot_id = p_robot_id and l.day = p_day and l.status in ('dispatched', 'done')
    order by l.seq desc
    limit 1
  ),
  last_order as (
    select m.* from public.robot_mission m
    where m.robot_id = p_robot_id and m.finished_at is not null and m.status <> 'rejected'
    order by m.finished_at desc
    limit 1
  ),
  at_parcel as (
    select jsonb_build_object('nodeId', n.id, 'at', private.robot_ts(p_now),
      'batteryMin', (select minutes from battery)) as anchor
    from last_order m
    join public.service_request r on r.id = m.service_request_id
    join public.transit_node n on n.parcel_id = r.parcel_id and n.kind = 'parcel_entry' and n.active
    where m.kind = 'service' and m.status in ('done', 'aborted', 'failed')
      -- Not docked now (a docking after the job reports state.dock).
      and not exists (select 1 from public.robot_state rs
                      where rs.robot_id = p_robot_id and jsonb_typeof(rs.state -> 'dock') = 'string')
    order by n.id
    limit 1
  )
  select case
    when (select anchor from at_parcel) is not null
         and (select mission_id from leg) = (select id from last_order) then (select anchor from at_parcel)
    else coalesce((select anchor from leg), (select anchor from at_parcel)) end;
$$;
revoke all on function private.fleet_robot_anchor(uuid, date, timestamptz) from public, anon, authenticated;
