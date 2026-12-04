-- Evening return to the dock and a charging robot's ready time
-- (docs/superpowers/specs/2026-12-03-robot-aksam-donus-design.md §1–2;
-- migration 20261208100200_robot_evening_dock.sql): the command's reason in
-- the command row and the instant_action message (none for ops), order_ack's
-- ready_at on the server's clock (charging only, clamped, invalid refused),
-- and the planner's input: a charging refusal is `charging`, not downToday;
-- any other refusal still is.
-- Seed: org b0..01, owner a0..01, ops a0..05, robot user a0..07 (robot
-- 92..01), weed_mowing 91500000-..01. One transaction.
begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

select testing.reset_to_seed();

create function pg_temp.as_user(p_id uuid) returns void language sql
as $$ select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true) $$;
create function pg_temp.error_of(p_sql text) returns text language plpgsql
as $$
declare
  v_detail text;
begin
  execute p_sql;
  return null;
exception when others then
  get stacked diagnostics v_detail = pg_exception_detail;
  return sqlstate || ' ' || sqlerrm || coalesce(' / ' || nullif(v_detail, ''), '');
end;
$$;
create temporary table ids (k text primary key, v uuid) on commit drop;
grant select, insert, update on ids to authenticated, service_role;
create function pg_temp.id(p_k text) returns uuid language sql stable as $$ select v from ids where k = p_k $$;
-- A robot message stamped now (ts is the robot's clock; here the server's).
create function pg_temp.msg(p_body jsonb) returns jsonb language sql stable
as $$ select jsonb_build_object('schema', 'orchados.robot/1', 'robot_id', '92000000-0000-4000-8000-000000000001',
  'ts', private.robot_ts(now())) || p_body $$;
create function pg_temp.mission_of(p_k text) returns uuid language sql stable
as $$ select id from public.robot_mission where service_request_id = pg_temp.id(p_k) order by dispatched_at desc limit 1 $$;
-- Ops sends the robot to a request (scheduled by hand, dispatched today).
create function pg_temp.dispatch(p_k text) returns uuid language plpgsql
as $$
begin
  perform pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
  perform public.ops_schedule_service_request(pg_temp.id(p_k), private.istanbul_today() + 5, 70000, null);
  update public.service_request set scheduled_date = private.istanbul_today() where id = pg_temp.id(p_k);
  perform public.ops_dispatch_robot_mission(pg_temp.id(p_k), '92000000-0000-4000-8000-000000000001');
  -- The planner's assignment is today's (ops gave day +5, the dispatch is today).
  update public.plan_assignment set start_day = private.istanbul_today()
  where service_request_id = pg_temp.id(p_k) and status = 'dispatched';
  return pg_temp.mission_of(p_k);
end;
$$;
create function pg_temp.claim_robot() returns jsonb language sql
as $$ select r from jsonb_array_elements(
  public.fleet_planner_claim('b0000000-0000-4000-8000-000000000001', 'manual', null) -> 'input' -> 'robots') r
  where r ->> 'id' = '92000000-0000-4000-8000-000000000001' $$;
grant execute on all functions in schema pg_temp to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Fixture (postgres): three parcels near a station, requests made 20 days ago
-- ---------------------------------------------------------------------------

insert into ids values
  ('p1', 'e9800000-0000-4000-8000-0000000000a1'), ('p2', 'e9800000-0000-4000-8000-0000000000a2'),
  ('p3', 'e9800000-0000-4000-8000-0000000000a3'),
  ('r1', 'e9800000-0000-4000-8000-0000000000f1'), ('r2', 'e9800000-0000-4000-8000-0000000000f2'),
  ('r3', 'e9800000-0000-4000-8000-0000000000f3');
insert into public.parcel (id, org_id, name, estimated_area_m2)
select pg_temp.id(k), 'b0000000-0000-4000-8000-000000000001', 'Bahçe 98' || k, 1500
from unnest(array['p1', 'p2', 'p3']) k;
insert into public.parcel_access (org_id, parcel_id, user_id, role)
select 'b0000000-0000-4000-8000-000000000001', pg_temp.id(k), 'a0000000-0000-4000-8000-000000000001', 'owner'
from unnest(array['p1', 'p2', 'p3']) k;
insert into public.boundary (org_id, parcel_id, version, geom, source, owner_approved_at, owner_approved_by)
select 'b0000000-0000-4000-8000-000000000001', pg_temp.id(k), 1,
  extensions.st_setsrid(extensions.st_makeenvelope(37.381 + n * 0.001, 37.061, 37.3815 + n * 0.001, 37.0614), 4326),
  'field_survey', now(), 'a0000000-0000-4000-8000-000000000001'
from unnest(array['p1', 'p2', 'p3']) with ordinality u (k, n);
insert into public.service_request (id, org_id, parcel_id, service_type_id, number, status, season_year,
  preferred_window, terms_version, area_m2, area_source, quote_total_kurus, created_at)
select pg_temp.id('r' || n), 'b0000000-0000-4000-8000-000000000001', pg_temp.id('p' || n),
  '91500000-0000-4000-8000-000000000001', 'H-2026-98000' || n, 'requested', 2026, 'asap', 'test', 1500,
  'boundary', 100000, now() - interval '20 days'
from generate_series(1, 3) n;
insert into public.robot_state (robot_id, org_id, seq, mission_state, state, reported_at)
values ('92000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 1, 'idle', '{}', now());
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select public.ops_set_fleet_planner_enabled('b0000000-0000-4000-8000-000000000001', true);
select public.ops_set_robot_home_station('92000000-0000-4000-8000-000000000001',
  public.ops_save_station(null, 'b0000000-0000-4000-8000-000000000001', 'Köy istasyonu', 37.06, 37.38, 2));

-- ---------------------------------------------------------------------------
-- 1. The command's reason
-- ---------------------------------------------------------------------------

insert into ids select 'm1', pg_temp.dispatch('r1');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
select public.robot_ack_order(pg_temp.msg(jsonb_build_object('order_id', pg_temp.id('m1'), 'accepted', true,
  'work_width_m', 0.5, 'agent_version', 'test')));

-- Ops' pause: no reason, in the row or the message.
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
insert into ids select 'c_ops', public.ops_robot_command(pg_temp.id('m1'), 'pause');
select is((select reason from public.robot_mission_command where id = pg_temp.id('c_ops')), null,
  'reason: ops'' command has none');
select ok(not (private.robot_instant_action_message(
  (select c from public.robot_mission_command c where c.id = pg_temp.id('c_ops'))) ? 'reason'),
  'reason: no field in ops'' instant_action (old messages unchanged)');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
select public.robot_ack_action(pg_temp.msg(jsonb_build_object('action_id', pg_temp.id('c_ops'), 'ok', true,
  'message', '')));

-- The planner's evening pause and morning resume carry theirs.
insert into ids select 'c_eve', private.robot_enqueue_command(
  (select m from public.robot_mission m where m.id = pg_temp.id('m1')), 'pause', null, 'planner_evening');
select is((select reason from public.robot_mission_command where id = pg_temp.id('c_eve')), 'planner_evening',
  'reason: stored with the command');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
select is((select c ->> 'reason' from jsonb_array_elements(public.robot_fetch_order() -> 'commands') c
  where c ->> 'action_id' = pg_temp.id('c_eve')::text), 'planner_evening',
  'reason: robot_fetch_order hands it to the robot');
select is((select payload ->> 'reason' from public.robot_mission_event
  where mission_id = pg_temp.id('m1') and kind = 'command' and payload ->> 'action_id' = pg_temp.id('c_eve')::text),
  'planner_evening', 'reason: in the command event as before');
select public.robot_ack_action(pg_temp.msg(jsonb_build_object('action_id', pg_temp.id('c_eve'), 'ok', true,
  'message', '')));
insert into ids select 'c_morn', private.robot_enqueue_command(
  (select m from public.robot_mission m where m.id = pg_temp.id('m1')), 'resume', null, 'planner_morning');
select is(private.robot_instant_action_message(
  (select c from public.robot_mission_command c where c.id = pg_temp.id('c_morn'))) ->> 'reason', 'planner_morning',
  'reason: the morning resume');
select ok(pg_temp.error_of(format($$ select private.robot_enqueue_command(
  (select m from public.robot_mission m where m.id = %L), 'pause', null, 'Not A Code') $$, pg_temp.id('m1')))
  like '23514 %robot_mission_command_reason_check%', 'reason: a code, nothing else');
-- A failed morning resume (the robot could not leave the dock) is the robot's pause for the planner.
select public.robot_ack_action(pg_temp.msg(jsonb_build_object('action_id', pg_temp.id('c_morn'), 'ok', false,
  'message', 'undock_failed')));
select is((select status || ' ' || message from public.robot_mission_command where id = pg_temp.id('c_morn')),
  'failed undock_failed', 'undock_failed: the command fails with the robot''s message');
select public.robot_finish_order(pg_temp.msg(jsonb_build_object('order_id', pg_temp.id('m1'), 'outcome', 'aborted',
  'last_chunk_seq', -1, 'message', 'local_abort')));

-- ---------------------------------------------------------------------------
-- 2. A charging refusal's ready time
-- ---------------------------------------------------------------------------

insert into ids select 'm2', pg_temp.dispatch('r2');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
select is(pg_temp.error_of(format('select public.robot_ack_order(%L::jsonb)', pg_temp.msg(jsonb_build_object(
  'order_id', pg_temp.id('m2'), 'accepted', false, 'reason', 'charging', 'ready_at', 'soon')))),
  '22023 invalid_input / ready_at', 'ready_at: a timestamp or nothing');
-- 40 minutes after the robot's ts, whatever its clock says: the server's now + 40 min.
select public.robot_ack_order(pg_temp.msg(jsonb_build_object('order_id', pg_temp.id('m2'), 'accepted', false,
  'reason', 'charging', 'ts', '2026-01-01T08:00:00Z', 'ready_at', '2026-01-01T08:40:00Z')));
select is((select ready_at - now() from public.robot_mission where id = pg_temp.id('m2')), interval '40 minutes',
  'ready_at: on the server''s clock (received + ready_at - ts)');
select is((select (payload ->> 'ready_at')::timestamptz from public.robot_mission_event
  where mission_id = pg_temp.id('m2') and kind = 'rejected'),
  date_trunc('milliseconds', now() + interval '40 minutes'),
  'ready_at: in the rejected event');
select is((select status::text || ' ' || end_reason from public.plan_assignment
  where service_request_id = pg_temp.id('r2') and mission_id = pg_temp.id('m2')),
  'failed mission_rejected:charging', 'refusal: the assignment fails as before');

-- The planner's input: charging, not down; ready on the planning clock.
set local role service_role;
select set_config('request.jwt.claims', '{"role": "service_role"}', true);
create temporary table c1 on commit drop as select pg_temp.claim_robot() as r;
reset role;
select is((select r ->> 'downToday' from c1), null, 'claim: a charging refusal is not the whole day');
select is((select ((r -> 'charging' ->> 'readyAt')::timestamptz - (r -> 'charging' ->> 'rejectedAt')::timestamptz)
  from c1), interval '40 minutes', 'claim: charging carries the ready time and the refusal''s');
update public.plan_run set status = 'done', finished_at = now() where status = 'running';

-- Clamped to 0..24 h; another reason keeps no ready time.
update public.robot_mission set ready_at = null where id = pg_temp.id('m2');
select is(private.robot_ack_ready_at(pg_temp.msg(jsonb_build_object('ts', '2026-01-01T08:00:00Z',
  'ready_at', '2026-01-03T08:00:00Z'))) - now(), interval '24 hours', 'ready_at: at most a day ahead');
select is(private.robot_ack_ready_at(pg_temp.msg(jsonb_build_object('ts', '2026-01-01T08:00:00Z',
  'ready_at', '2026-01-01T07:00:00Z'))) - now(), interval '0', 'ready_at: never in the past');
insert into ids select 'm3', pg_temp.dispatch('r3');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
select public.robot_ack_order(pg_temp.msg(jsonb_build_object('order_id', pg_temp.id('m3'), 'accepted', false,
  'reason', 'busy', 'ready_at', private.robot_ts(now() + interval '1 hour'))));
select is((select ready_at from public.robot_mission where id = pg_temp.id('m3')), null,
  'ready_at: ignored for another reason');

-- Any other refusal today still takes the robot off work for the day.
set local role service_role;
select set_config('request.jwt.claims', '{"role": "service_role"}', true);
create temporary table c2 on commit drop as select pg_temp.claim_robot() as r;
reset role;
select is((select r ->> 'downToday' from c2), 'rejected', 'claim: a busy refusal is the whole day, as before');

-- ---------------------------------------------------------------------------
-- 3. A multi-day job's notice may say how many days
-- ---------------------------------------------------------------------------

select is(pg_temp.error_of($$ insert into public.notification (org_id, parcel_id, recipient_user_id, channel, template,
  vars, ref_id) values ('b0000000-0000-4000-8000-000000000001', 'e9800000-0000-4000-8000-0000000000a1',
  'a0000000-0000-4000-8000-000000000001', 'sms', 'service_scheduled',
  '{"parcel_name": "B", "date": "2027-05-10", "ref": "H-2026-980001", "path": "/portal/hizmetler/x", "days": 3}',
  gen_random_uuid()) $$), null, 'notification: days for a multi-day job');
select ok(pg_temp.error_of($$ insert into public.notification (org_id, parcel_id, recipient_user_id, channel, template,
  vars, ref_id) values ('b0000000-0000-4000-8000-000000000001', 'e9800000-0000-4000-8000-0000000000a1',
  'a0000000-0000-4000-8000-000000000001', 'sms', 'service_scheduled',
  '{"parcel_name": "B", "date": "2027-05-10", "ref": "H-2026-980001", "path": "/p", "days": "many"}',
  'e9800000-0000-4000-8000-0000000000f1') $$) like '23514 %notification_vars_check%',
  'notification: days is a number of days, nothing else');

select * from finish();
rollback;
