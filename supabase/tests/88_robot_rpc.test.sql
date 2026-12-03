-- Robot RPCs (robot bridge, docs/veri-modeli.md "Robot köprüsü";
-- docs/superpowers/specs/2026-12-02-robot-koprusu-design.md §5.3, §5.4, §5.9;
-- messages docs/arayuzler.md "Robot görev protokolü"): robot_fetch_order,
-- robot_ack_order, robot_report_state, robot_append_track, robot_ack_action,
-- robot_finish_order, the tables robot_track_chunk and robot_state. Also the
-- Task 3 review fixes: dispatch enforces the request's robot model, the site's
-- duplicate names get a Z-<id> suffix, an owner's cancel aborts the mission.
-- Seed: org b0..01, owner a0..01, field_staff a0..03, ops a0..05, robot user
-- a0..07 (robot 92..01, MARABA-I sim), weed_mowing 91500000-..01, MARABA-I
-- 91600000-..01. The file builds its own parcels (as postgres). One transaction.
begin;
create extension if not exists pgtap with schema extensions;
select plan(132);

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
grant select, insert, update on ids to authenticated;
create temporary table fetched (k text primary key, v jsonb) on commit drop;
grant select, insert on fetched to authenticated;
create function pg_temp.id(p_k text) returns uuid language sql stable as $$ select v from ids where k = p_k $$;
create function pg_temp.mission(p_k text) returns public.robot_mission language sql stable
as $$ select * from public.robot_mission where id = pg_temp.id(p_k) $$;

-- Protocol messages (docs/robot-protocol/v1/vectors/valid).
create function pg_temp.msg(p_body jsonb) returns jsonb language sql stable
as $$ select jsonb_build_object('schema', 'orchados.robot/1', 'robot_id', '11111111-1111-4111-8111-111111111111',
  'ts', '2026-12-02T08:00:00Z') || p_body $$;
create function pg_temp.ack(p_order uuid, p_accepted boolean, p_width numeric, p_reason text default null)
returns jsonb language sql stable
as $$ select pg_temp.msg(jsonb_build_object('order_id', p_order, 'accepted', p_accepted, 'reason', p_reason,
  'work_width_m', p_width, 'agent_version', '0.1.0')) $$;
create function pg_temp.state(p_order uuid, p_seq bigint, p_state text) returns jsonb language sql stable
as $$ select pg_temp.msg(jsonb_build_object('order_id', p_order, 'seq', p_seq, 'mission_state', p_state,
  'progress', jsonb_build_object('index', 5, 'total', 20, 'lap', 1), 'work', true,
  'position', jsonb_build_object('lat', 37.0602, 'lon', 37.3805, 'fix', 'rtk_fixed', 'sigma_m', 0.02),
  'heading_deg', 90.5, 'battery', jsonb_build_object('soc', 0.8, 'supervisor', 'ok'), 'skipped', 0,
  'errors', '[]'::jsonb)) $$;
create function pg_temp.chunk(p_order uuid, p_seq int, p_points int) returns jsonb language sql stable
as $$ select pg_temp.msg(jsonb_build_object('order_id', p_order, 'chunk_seq', p_seq, 'points',
  coalesce((select jsonb_agg(jsonb_build_array(i, 37.06 + i * 0.000001, 37.38 + i * 0.000001, i > 0) order by i)
            from generate_series(0, p_points - 1) i), '[]'::jsonb))) $$;
create function pg_temp.action_result(p_action uuid, p_ok boolean, p_message text default '') returns jsonb
language sql stable
as $$ select pg_temp.msg(jsonb_build_object('action_id', p_action, 'ok', p_ok, 'message', p_message)) $$;
create function pg_temp.result(p_order uuid, p_outcome text, p_last int, p_message text default '') returns jsonb
language sql stable
as $$ select pg_temp.msg(jsonb_build_object('order_id', p_order, 'outcome', p_outcome, 'last_chunk_seq', p_last,
  'message', p_message)) $$;
create function pg_temp.events(p_k text, p_kind text) returns int language sql stable
as $$ select count(*)::int from public.robot_mission_event where mission_id = pg_temp.id(p_k) and kind = p_kind $$;
grant execute on all functions in schema pg_temp to authenticated;

-- ---------------------------------------------------------------------------
-- Fixture (postgres): three parcels with approved boundaries and no trees;
-- scheduled weed_mowing requests with their mowing sessions (H-2026-880003
-- asks for MARABA-I); the owner holds P1 and P3. A second MARABA-I robot and
-- a robot of another model that can also mow.
-- ---------------------------------------------------------------------------

insert into ids values
  ('p1', 'e8800000-0000-4000-8000-0000000000a1'), ('p2', 'e8800000-0000-4000-8000-0000000000a2'),
  ('p3', 'e8800000-0000-4000-8000-0000000000a3'),
  ('ses1', 'e8800000-0000-4000-8000-0000000000e1'), ('ses2', 'e8800000-0000-4000-8000-0000000000e2'),
  ('ses3', 'e8800000-0000-4000-8000-0000000000e3'),
  ('r1', 'e8800000-0000-4000-8000-0000000000f1'), ('r2', 'e8800000-0000-4000-8000-0000000000f2'),
  ('r3', 'e8800000-0000-4000-8000-0000000000f3'),
  ('model2', 'e8800000-0000-4000-8000-000000000401'),
  ('robot1', '92000000-0000-4000-8000-000000000001');

insert into public.parcel (id, org_id, name) values
  (pg_temp.id('p1'), 'b0000000-0000-4000-8000-000000000001', 'Bahçe 88a'),
  (pg_temp.id('p2'), 'b0000000-0000-4000-8000-000000000001', 'Bahçe 88b'),
  (pg_temp.id('p3'), 'b0000000-0000-4000-8000-000000000001', 'Bahçe 88c');
insert into public.parcel_access (org_id, parcel_id, user_id, role) values
  ('b0000000-0000-4000-8000-000000000001', pg_temp.id('p1'), 'a0000000-0000-4000-8000-000000000001', 'owner'),
  ('b0000000-0000-4000-8000-000000000001', pg_temp.id('p3'), 'a0000000-0000-4000-8000-000000000001', 'owner');
insert into public.boundary (org_id, parcel_id, version, geom, source, owner_approved_at, owner_approved_by)
select 'b0000000-0000-4000-8000-000000000001', pg_temp.id(v.k), 1,
  extensions.st_geomfromtext(format('POLYGON((%1$s 37.06, %2$s 37.06, %2$s 37.060135, %1$s 37.060135, %1$s 37.06))',
    v.x, v.x + 0.00025), 4326), 'field_survey', now(), 'a0000000-0000-4000-8000-000000000001'
from (values ('p1', 37.382), ('p2', 37.383), ('p3', 37.384)) v(k, x);
insert into public.session (id, org_id, parcel_id, kind, performer, status, planned_date)
select pg_temp.id(v.s), 'b0000000-0000-4000-8000-000000000001', pg_temp.id(v.p), 'mowing', 'robot', 'planned',
  private.istanbul_today() + 1
from (values ('ses1', 'p1'), ('ses2', 'p2'), ('ses3', 'p3')) v(s, p);
insert into public.service_request (id, org_id, parcel_id, service_type_id, number, status, season_year,
  terms_version, area_m2, area_source, scheduled_date, quote_total_kurus, session_id, robot_model_id)
select pg_temp.id(v.r), 'b0000000-0000-4000-8000-000000000001', pg_temp.id(v.p),
  '91500000-0000-4000-8000-000000000001', v.number, 'scheduled', 2026, 'test', 330, 'boundary',
  private.istanbul_today() + 1, 100000, pg_temp.id(v.s), v.model
from (values
  ('r1', 'p1', 'ses1', 'H-2026-880001', null::uuid),
  ('r2', 'p2', 'ses2', 'H-2026-880002', null::uuid),
  ('r3', 'p3', 'ses3', 'H-2026-880003', '91600000-0000-4000-8000-000000000001'::uuid)
) v(r, p, s, number, model);

insert into public.robot_model (id, code, name, short_description)
values (pg_temp.id('model2'), 'test_mower_88', 'Test biçici 88', 'Başka bir biçme robotu');
insert into public.service_type_robot_model (org_id, service_type_id, robot_model_id)
values ('b0000000-0000-4000-8000-000000000001', '91500000-0000-4000-8000-000000000001', pg_temp.id('model2'));
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_app_meta_data, created_at, updated_at)
values
  ('00000000-0000-0000-0000-000000000000', 'e8800000-0000-4000-8000-000000000201', 'authenticated',
   'authenticated', 'robot-88b@example.com', '', '{"provider": "email"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'e8800000-0000-4000-8000-000000000202', 'authenticated',
   'authenticated', 'robot-88c@example.com', '', '{"provider": "email"}', now(), now());

select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
insert into ids values ('robot2', public.ops_register_robot('b0000000-0000-4000-8000-000000000001',
  'robot-88b@example.com', 'MARABA-I 88', '91600000-0000-4000-8000-000000000001', 'orchadOS', 'SIM-0880'));
insert into ids values ('robot3', public.ops_register_robot('b0000000-0000-4000-8000-000000000001',
  'robot-88c@example.com', 'Biçici 88', pg_temp.id('model2'), 'orchadOS', 'SIM-0881'));
insert into ids values ('m1', public.ops_dispatch_robot_mission(pg_temp.id('r1'), pg_temp.id('robot1')));
insert into ids values ('mb', public.ops_dispatch_robot_mission(pg_temp.id('r2'), pg_temp.id('robot2')));
reset role;

-- ---------------------------------------------------------------------------
-- Schema
-- ---------------------------------------------------------------------------

select has_table('public', 'robot_track_chunk', 'robot_track_chunk exists');
select has_table('public', 'robot_state', 'robot_state exists');
select col_is_pk('public', 'robot_track_chunk', array['mission_id', 'chunk_seq'], 'track chunk key (mission, chunk_seq)');
select col_is_pk('public', 'robot_state', 'robot_id', 'one state row per robot');
select is(
  (select count(*)::int from pg_trigger where tgname = 'zz_demo_read_only' and tgrelid in
    ('public.robot_track_chunk'::regclass, 'public.robot_state'::regclass)), 2, 'demo write guard on both tables');
select ok(
  not has_table_privilege('authenticated', 'public.robot_track_chunk', 'INSERT')
  and not has_table_privilege('authenticated', 'public.robot_state', 'INSERT')
  and not has_table_privilege('authenticated', 'public.robot_state', 'UPDATE'),
  'both tables are written by RPCs only');
select ok(
  not has_function_privilege('anon', 'public.robot_fetch_order()', 'EXECUTE')
  and not has_function_privilege('anon', 'public.robot_report_state(jsonb)', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.robot_finish_order(jsonb)', 'EXECUTE'),
  'robot RPCs: authenticated only, the right is checked inside');
select is(private.robot_try_coverage(pg_temp.id('m1')), null::uuid, 'robot_try_coverage: a stub until Task 5');

-- ---------------------------------------------------------------------------
-- Fetch
-- ---------------------------------------------------------------------------

select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
set local role authenticated;
select is(public.robot_fetch_order() -> 'order' ->> 'order_id', pg_temp.id('m1')::text, 'fetch_returns_order');
select is(public.robot_fetch_order() -> 'order' ->> 'schema', 'orchados.robot/1', 'fetch: the protocol''s order');
select is(public.robot_fetch_order() -> 'commands', '[]'::jsonb, 'fetch: no pending command');
insert into fetched values ('first', public.robot_fetch_order());
reset role;
select is((select v -> 'order' from fetched where k = 'first'), private.robot_order_message(pg_temp.mission('m1')) - 'ts'
  || jsonb_build_object('ts', (select v -> 'order' -> 'ts' from fetched where k = 'first')),
  'fetch: the order message of the mission (stored site and mission)');
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
select is(pg_temp.error_of('select public.robot_fetch_order()'), '42501 forbidden', 'other_user_cannot_fetch');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select is(pg_temp.error_of('select public.robot_fetch_order()'), '42501 forbidden', 'ops is no robot');
reset role;
select set_config('request.jwt.claims', json_build_object('sub', 'a0000000-0000-4000-8000-000000000007',
  'role', 'authenticated', 'app_metadata', json_build_object('demo', true))::text, true);
set local role authenticated;
select is(pg_temp.error_of('select public.robot_fetch_order()'), '42501 demo_read_only', 'fetch: demo_read_only');
reset role;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
update public.robot set active = false where id = pg_temp.id('robot1');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
set local role authenticated;
select is(pg_temp.error_of('select public.robot_fetch_order()'), '42501 forbidden', 'fetch: an inactive robot');
reset role;
update public.robot set active = true where id = pg_temp.id('robot1');

-- ---------------------------------------------------------------------------
-- Ack
-- ---------------------------------------------------------------------------

select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
set local role authenticated;
select is(pg_temp.error_of(format('select public.robot_ack_order(%L)', pg_temp.ack(pg_temp.id('m1'), true, 0))),
  '22023 invalid_input / work_width_m', 'ack: a zero width');
select is(pg_temp.error_of(format('select public.robot_ack_order(%L)', pg_temp.ack(pg_temp.id('m1'), true, 5.5))),
  '22023 invalid_input / work_width_m', 'ack: a width above 5 m');
select is(pg_temp.error_of(format('select public.robot_ack_order(%L)', pg_temp.ack(pg_temp.id('m1'), true, null))),
  '22023 invalid_input / work_width_m', 'ack: accepting needs a width');
select is(pg_temp.error_of(format('select public.robot_ack_order(%L)',
  pg_temp.ack(pg_temp.id('m1'), true, 0.3) || '{"schema": "orchados.robot/2"}')),
  '22023 invalid_input / ack', 'ack: another schema');
select is(pg_temp.error_of(format('select public.robot_ack_order(%L)',
  pg_temp.ack(pg_temp.id('m1'), true, 0.3) || '{"accepted": "yes"}')),
  '22023 invalid_input / ack', 'ack: accepted is a boolean');
select is(pg_temp.error_of(format('select public.robot_ack_order(%L)',
  pg_temp.ack(pg_temp.id('m1'), true, 0.3) || '{"order_id": "m1"}')),
  '22023 invalid_input / ack', 'ack: order_id is a uuid');
select is(pg_temp.error_of(format('select public.robot_ack_order(%L)',
  pg_temp.ack('e8800000-0000-4000-8000-0000000000ff', true, 0.3))), 'P0002 not_found', 'ack: an unknown order');
select is(pg_temp.error_of(format('select public.robot_ack_order(%L)', pg_temp.ack(pg_temp.id('mb'), true, 0.3))),
  'P0002 not_found', 'ack: another robot''s order');
select lives_ok(format('select public.robot_ack_order(%L)', pg_temp.ack(pg_temp.id('m1'), true, 0.3)), 'ack: accepted');
reset role;
select is(
  (select row(status, work_width_m, accepted_at is not null, finished_at)::text from public.robot_mission
   where id = pg_temp.id('m1')),
  row('accepted'::public.robot_mission_status, 0.3::real, true, null::timestamptz)::text,
  'ack_accepts_and_stores_width');
select is(
  (select payload from public.robot_mission_event where mission_id = pg_temp.id('m1') and kind = 'ack'),
  '{"work_width_m": 0.3, "agent_version": "0.1.0"}'::jsonb, 'ack: an ack event with the width and the agent');
set local role authenticated;
select lives_ok(format('select public.robot_ack_order(%L)', pg_temp.ack(pg_temp.id('m1'), true, 0.3)),
  'ack: the same ack again');
select is(pg_temp.error_of(format('select public.robot_ack_order(%L)',
  pg_temp.ack(pg_temp.id('m1'), false, null, 'robot_busy'))), 'P0001 invalid_status',
  'ack: a different decision on an accepted order');
reset role;
select is(pg_temp.events('m1', 'ack'), 1, 'ack: a repeated ack adds no event');

-- Rejection, then the robot can be sent again. A pause waits unanswered.
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
insert into ids values ('cb', public.ops_robot_command(pg_temp.id('mb'), 'pause'));
select pg_temp.as_user('e8800000-0000-4000-8000-000000000201');
select lives_ok(format('select public.robot_ack_order(%L)',
  pg_temp.ack(pg_temp.id('mb'), false, 1.2, 'site_invalid')), 'ack: rejected');
reset role;
select is(
  (select row(status, reason, finished_at is not null, work_width_m, accepted_at)::text from public.robot_mission
   where id = pg_temp.id('mb')),
  row('rejected'::public.robot_mission_status, 'site_invalid', true, null::real, null::timestamptz)::text,
  'ack_reject_closes_mission');
select is(
  (select payload from public.robot_mission_event where mission_id = pg_temp.id('mb') and kind = 'rejected'),
  '{"reason": "site_invalid", "agent_version": "0.1.0"}'::jsonb, 'ack: a rejected event with the reason');
select is(
  (select row(c.status, c.message, c.resolved_at is not null, (select e.payload from public.robot_mission_event e
     where e.mission_id = c.mission_id and e.kind = 'command_result'))::text
   from public.robot_mission_command c where c.id = pg_temp.id('cb')),
  row('failed', 'order_closed', true, jsonb_build_object('action_id', pg_temp.id('cb'), 'action', 'pause', 'ok', false,
    'message', 'order_closed'))::text,
  'pending_commands_closed_on_reject');
select pg_temp.as_user('e8800000-0000-4000-8000-000000000201');
set local role authenticated;
select lives_ok(format('select public.robot_ack_order(%L)',
  pg_temp.ack(pg_temp.id('mb'), false, null, 'site_invalid')), 'ack: the same rejection again');
select is(pg_temp.error_of(format('select public.robot_ack_order(%L)', pg_temp.ack(pg_temp.id('mb'), true, 0.3))),
  'P0001 invalid_status', 'ack: accepting a rejected order');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
insert into ids values ('mb2', public.ops_dispatch_robot_mission(pg_temp.id('r2'), pg_temp.id('robot2')));
reset role;
select is((pg_temp.mission('mb2')).status, 'dispatched'::public.robot_mission_status,
  'ack: after a rejection the request goes to the robot again');
select is(pg_temp.events('mb', 'rejected'), 1, 'ack: a repeated rejection adds no event');

-- ---------------------------------------------------------------------------
-- State
-- ---------------------------------------------------------------------------

select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
set local role authenticated;
select lives_ok(format('select public.robot_report_state(%L)', pg_temp.state(pg_temp.id('m1'), 1, 'running')),
  'state: running');
reset role;
select is((pg_temp.mission('m1')).status, 'running'::public.robot_mission_status, 'state_running_moves_mission');
select is(
  (select row(org_id, mission_id, seq, mission_state, reported_at, state -> 'position' ->> 'fix')::text
   from public.robot_state where robot_id = pg_temp.id('robot1')),
  row('b0000000-0000-4000-8000-000000000001'::uuid, pg_temp.id('m1'), 1::bigint, 'running',
    '2026-12-02T08:00:00Z'::timestamptz, 'rtk_fixed')::text,
  'state: the robot''s row holds the last state, reported at the message''s ts');
select is(
  (select string_agg(row(mission_state, payload ->> 'seq')::text, ' ') from public.robot_mission_event
   where mission_id = pg_temp.id('m1') and kind = 'state'), '(running,1)', 'state: one state event');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000003');
set local role authenticated;
select is((select count(*)::int from public.robot_state where robot_id = pg_temp.id('robot1')), 1,
  'state: field staff read the robot''s state');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.robot_state) + (select count(*)::int from public.robot_track_chunk), 0,
  'state: the owner reads no state and no track');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
select is((select count(*)::int from public.robot_state), 0, 'state: the robot reads no state table directly');
reset role;

set local role authenticated;
select lives_ok(format('select public.robot_report_state(%L)', pg_temp.state(pg_temp.id('m1'), 1, 'paused')),
  'state: a repeated seq is no error');
reset role;
select is((pg_temp.mission('m1')).status, 'running'::public.robot_mission_status, 'stale_state_is_ignored');
select is((select mission_state from public.robot_state where robot_id = pg_temp.id('robot1')), 'running',
  'stale state: the last state stays');
select is(pg_temp.events('m1', 'state'), 1, 'stale state: no event');

set local role authenticated;
select is(pg_temp.error_of(format('select public.robot_report_state(%L)', pg_temp.state(pg_temp.id('m1'), 2, 'flying'))),
  '22023 invalid_input / state', 'invalid_state_rejected');
select is(pg_temp.error_of(format('select public.robot_report_state(%L)',
  pg_temp.state(pg_temp.id('m1'), 2, 'running') - 'seq')), '22023 invalid_input / state',
  'state: seq is required (vector state.missing_seq)');
select is(pg_temp.error_of(format('select public.robot_report_state(%L)',
  pg_temp.state(pg_temp.id('m1'), 2, 'running') || '{"seq": 2.5}')), '22023 invalid_input / state',
  'state: seq is an integer');
select is(pg_temp.error_of(format('select public.robot_report_state(%L)',
  pg_temp.state(pg_temp.id('m1'), 2, 'running') || '{"schema": "orchados.robot/2"}')), '22023 invalid_input / state',
  'state: another schema');
select is(pg_temp.error_of(format('select public.robot_report_state(%L)',
  pg_temp.state(pg_temp.id('m1'), 2, 'running') || '{"ts": "yesterday"}')), '22023 invalid_input / state',
  'state: ts is an ISO 8601 time');

-- Transitions: charging keeps running, paused pauses, received changes nothing.
select lives_ok(format('select public.robot_report_state(%L)', pg_temp.state(pg_temp.id('m1'), 2, 'charging')),
  'state: charging');
select lives_ok(format('select public.robot_report_state(%L)', pg_temp.state(pg_temp.id('m1'), 3, 'charging')),
  'state: still charging');
reset role;
select is((pg_temp.mission('m1')).status, 'running'::public.robot_mission_status, 'state: charging is running');
select is(pg_temp.events('m1', 'state'), 2, 'state: an event per transition, not per report');
set local role authenticated;
select lives_ok(format('select public.robot_report_state(%L)', pg_temp.state(pg_temp.id('m1'), 4, 'paused')),
  'state: paused');
reset role;
select is((pg_temp.mission('m1')).status, 'paused'::public.robot_mission_status, 'state: paused pauses the mission');
set local role authenticated;
select lives_ok(format('select public.robot_report_state(%L)', pg_temp.state(pg_temp.id('m1'), 5, 'done')),
  'state: done');
reset role;
select is((pg_temp.mission('m1')).status, 'paused'::public.robot_mission_status,
  'state: done does not close the mission (finish does)');
set local role authenticated;
select lives_ok(format('select public.robot_report_state(%L)', pg_temp.state(pg_temp.id('m1'), 6, 'starting')),
  'state: starting');
reset role;
select is((pg_temp.mission('m1')).status, 'running'::public.robot_mission_status, 'state: starting is running');

-- ---------------------------------------------------------------------------
-- Track
-- ---------------------------------------------------------------------------

set local role authenticated;
select lives_ok(format('select public.robot_append_track(%L)', pg_temp.chunk(pg_temp.id('m1'), 0, 3)), 'track: chunk 0');
select lives_ok(format('select public.robot_append_track(%L)', pg_temp.chunk(pg_temp.id('m1'), 0, 5)),
  'track: chunk 0 again');
reset role;
select is(
  (select row(count(*), min(jsonb_array_length(points)), min(org_id::text), min(robot_id::text))::text
   from public.robot_track_chunk where mission_id = pg_temp.id('m1')),
  row(1::bigint, 3, 'b0000000-0000-4000-8000-000000000001', pg_temp.id('robot1')::text)::text,
  'duplicate_chunk_is_ignored');
select is((select points -> 1 from public.robot_track_chunk where mission_id = pg_temp.id('m1')),
  '[1, 37.060001, 37.380001, true]'::jsonb, 'track: points as sent, [t, lat, lon, work]');
set local role authenticated;
select is(pg_temp.error_of(format('select public.robot_append_track(%L)', pg_temp.chunk(pg_temp.id('m1'), 1, 601))),
  '22023 invalid_input / track', 'track: at most 600 points');
select lives_ok(format('select public.robot_append_track(%L)', pg_temp.chunk(pg_temp.id('m1'), 1, 600)),
  'track: 600 points');
-- docs/robot-protocol/v1/vectors/invalid/track_chunk.bad_point.json with this order.
select is(pg_temp.error_of(format('select public.robot_append_track(%L)', pg_temp.msg(jsonb_build_object(
  'order_id', pg_temp.id('m1'), 'chunk_seq', 2,
  'points', '[[0, 37.0600, 37.3800, false], [1, "x", 37.3801, true], [2, 37.0602, 37.3802, true]]'::jsonb)))),
  '22023 invalid_input / track', 'track: a point with a text latitude (vector track_chunk.bad_point)');
select is(pg_temp.error_of(format('select public.robot_append_track(%L)', pg_temp.msg(jsonb_build_object(
  'order_id', pg_temp.id('m1'), 'chunk_seq', 2, 'points', '[[0, 91, 37.38, true]]'::jsonb)))),
  '22023 invalid_input / track', 'track: a latitude out of range');
select is(pg_temp.error_of(format('select public.robot_append_track(%L)', pg_temp.msg(jsonb_build_object(
  'order_id', pg_temp.id('m1'), 'chunk_seq', 2, 'points', '[[0, 37.06, 37.38, 1]]'::jsonb)))),
  '22023 invalid_input / track', 'track: work is a boolean');
select is(pg_temp.error_of(format('select public.robot_append_track(%L)', pg_temp.msg(jsonb_build_object(
  'order_id', pg_temp.id('m1'), 'chunk_seq', 2, 'points', '[[0, 37.06, 37.38]]'::jsonb)))),
  '22023 invalid_input / track', 'track: a point has four values');
select is(pg_temp.error_of(format('select public.robot_append_track(%L)', pg_temp.chunk(pg_temp.id('m1'), -1, 3))),
  '22023 invalid_input / track', 'track: chunk_seq starts at 0');
reset role;
select is((select count(*)::int from public.robot_track_chunk where mission_id = pg_temp.id('m1')), 2,
  'track: no rejected chunk was written');

-- ---------------------------------------------------------------------------
-- Commands
-- ---------------------------------------------------------------------------

select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
insert into ids values ('c1', public.ops_robot_command(pg_temp.id('m1'), 'pause'));
select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
select is(
  (select row(jsonb_array_length(c), c -> 0 ->> 'action', c -> 0 ->> 'action_id', c -> 0 ->> 'order_id',
     c -> 0 ->> 'schema')::text from (select public.robot_fetch_order() -> 'commands' as c) x),
  row(1, 'pause', pg_temp.id('c1')::text, pg_temp.id('m1')::text, 'orchados.robot/1')::text,
  'fetch_returns_pending_commands');
select lives_ok(format('select public.robot_ack_action(%L)', pg_temp.action_result(pg_temp.id('c1'), true)),
  'action result: ok');
reset role;
select is(
  (select row(status, message, resolved_at is not null)::text from public.robot_mission_command
   where id = pg_temp.id('c1')), row('ok', null::text, true)::text, 'action result: the command is ok');
select is(
  (select payload from public.robot_mission_event where mission_id = pg_temp.id('m1') and kind = 'command_result'),
  jsonb_build_object('action_id', pg_temp.id('c1'), 'action', 'pause', 'ok', true),
  'action result: a command_result event');
set local role authenticated;
select lives_ok(format('select public.robot_ack_action(%L)',
  pg_temp.action_result(pg_temp.id('c1'), false, 'late')), 'action result: a second result is no error');
reset role;
select is(
  (select row(status, message)::text from public.robot_mission_command where id = pg_temp.id('c1')),
  row('ok', null::text)::text, 'duplicate_action_result_is_ignored');
select is(pg_temp.events('m1', 'command_result'), 1, 'duplicate action result: no event');
set local role authenticated;
select is(public.robot_fetch_order() -> 'commands', '[]'::jsonb, 'fetch: a resolved command is not sent again');
select is(pg_temp.error_of(format('select public.robot_ack_action(%L)',
  pg_temp.action_result('e8800000-0000-4000-8000-0000000000ff', true))), 'P0002 not_found',
  'action result: an unknown action');
select is(pg_temp.error_of(format('select public.robot_ack_action(%L)',
  pg_temp.action_result(pg_temp.id('c1'), true) || '{"ok": "true"}')), '22023 invalid_input / action_result',
  'action result: ok is a boolean');

-- ---------------------------------------------------------------------------
-- Another robot's mission
-- ---------------------------------------------------------------------------

select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
insert into ids values ('c2', public.ops_robot_command(pg_temp.id('m1'), 'resume'));
select pg_temp.as_user('e8800000-0000-4000-8000-000000000201');
select lives_ok(format('select public.robot_report_state(%L)', pg_temp.state(pg_temp.id('m1'), 1, 'paused')),
  'other robot: a state naming another robot''s order is stored as its own');
reset role;
select is(
  (select row(r.mission_id, r.mission_state, m.status, (select count(*) from public.robot_mission_event e
     where e.mission_id = m.id and e.kind = 'state'))::text
   from public.robot_state r, public.robot_mission m
   where r.robot_id = pg_temp.id('robot2') and m.id = pg_temp.id('m1')),
  row(null::uuid, 'paused', 'running'::public.robot_mission_status, 5::bigint)::text,
  'robot_cannot_touch_other_robots_mission: no mission on its row, no event, the mission unchanged');
set local role authenticated;
select is(pg_temp.error_of(format('select public.robot_append_track(%L)', pg_temp.chunk(pg_temp.id('m1'), 5, 3))),
  'P0002 not_found', 'other robot: no track on another robot''s order');
select is(pg_temp.error_of(format('select public.robot_finish_order(%L)', pg_temp.result(pg_temp.id('m1'), 'done', 1))),
  'P0002 not_found', 'other robot: does not finish another robot''s order');
select is(pg_temp.error_of(format('select public.robot_ack_action(%L)', pg_temp.action_result(pg_temp.id('c2'), true))),
  'P0002 not_found', 'other robot: does not resolve another robot''s command');
select is(public.robot_fetch_order() -> 'commands', '[]'::jsonb, 'other robot: does not get another robot''s command');

-- ---------------------------------------------------------------------------
-- Finish
-- ---------------------------------------------------------------------------

select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
select is(pg_temp.error_of(format('select public.robot_finish_order(%L)', pg_temp.result(pg_temp.id('m1'), 'stopped', 1))),
  '22023 invalid_input / result', 'finish: an unknown outcome');
select is(pg_temp.error_of(format('select public.robot_finish_order(%L)', pg_temp.result(pg_temp.id('m1'), 'done', -2))),
  '22023 invalid_input / result', 'finish: last_chunk_seq is -1 or more');
select lives_ok(format('select public.robot_finish_order(%L)', pg_temp.result(pg_temp.id('m1'), 'done', 1)),
  'finish: done');
reset role;
select is(
  (select row(status, reason, last_chunk_seq, finished_at is not null)::text from public.robot_mission
   where id = pg_temp.id('m1')),
  row('done'::public.robot_mission_status, null::text, 1, true)::text, 'finish_closes_and_is_idempotent');
select is(
  (select payload from public.robot_mission_event where mission_id = pg_temp.id('m1') and kind = 'finished'),
  '{"outcome": "done", "last_chunk_seq": 1}'::jsonb, 'finish: a finished event');
select is(
  (select row(c.status, c.message, c.resolved_at is not null, (select count(*) from public.robot_mission_event e
     where e.mission_id = c.mission_id and e.kind = 'command_result' and e.payload ->> 'action_id' = c.id::text
       and e.payload ->> 'message' = 'order_closed'))::text
   from public.robot_mission_command c where c.id = pg_temp.id('c2')),
  row('failed', 'order_closed', true, 1::bigint)::text, 'pending_commands_closed_on_finish');
set local role authenticated;
select lives_ok(format('select public.robot_finish_order(%L)', pg_temp.result(pg_temp.id('m1'), 'done', 1)),
  'finish: the same result again');
select is(pg_temp.error_of(format('select public.robot_finish_order(%L)', pg_temp.result(pg_temp.id('m1'), 'failed', 1))),
  'P0001 invalid_status', 'finish: another outcome on a closed order');
-- The offline buffer: chunks of a closed order are still taken.
select lives_ok(format('select public.robot_append_track(%L)', pg_temp.chunk(pg_temp.id('m1'), 2, 3)),
  'track: a chunk of a closed order');
select lives_ok(format('select public.robot_report_state(%L)', pg_temp.state(pg_temp.id('m1'), 7, 'paused')),
  'state: a state naming a closed order');
select is(public.robot_fetch_order() -> 'order', 'null'::jsonb, 'fetch: no open order');
select is(public.robot_fetch_order() -> 'commands', '[]'::jsonb,
  'fetch: the closed order''s unanswered resume is not sent again');
reset role;
select is(
  (select row((pg_temp.mission('m1')).status, pg_temp.events('m1', 'finished'),
     (select count(*) from public.robot_track_chunk where mission_id = pg_temp.id('m1')))::text),
  row('done'::public.robot_mission_status, 1, 3::bigint)::text,
  'finish: a closed order stays closed, one finished event, late chunks kept');

-- A local abort on the robot: the reason travels in message.
select pg_temp.as_user('e8800000-0000-4000-8000-000000000201');
set local role authenticated;
select lives_ok(format('select public.robot_finish_order(%L)',
  pg_temp.result(pg_temp.id('mb2'), 'aborted', -1, 'local_abort')), 'finish: aborted without a track');
reset role;
select is(
  (select row(status, reason, last_chunk_seq)::text from public.robot_mission where id = pg_temp.id('mb2')),
  row('aborted'::public.robot_mission_status, 'local_abort', -1)::text, 'finish: local_abort is the reason');

-- ---------------------------------------------------------------------------
-- Task 3 review fixes
-- ---------------------------------------------------------------------------

-- The owner chose (and was priced for) MARABA-I.
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
select is(pg_temp.error_of(format('select public.ops_dispatch_robot_mission(%L, %L)', pg_temp.id('r3'),
  pg_temp.id('robot3'))), '22023 invalid_input / robot', 'dispatch: a robot of another model than the request''s');
insert into ids values ('m3', public.ops_dispatch_robot_mission(pg_temp.id('r3'), pg_temp.id('robot1')));
reset role;
select is((pg_temp.mission('m3')).robot_id, pg_temp.id('robot1'), 'dispatch: a robot of the request''s model');

-- The owner cancels a scheduled request (before its day) with an open mission.
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
set local role authenticated;
select public.customer_cancel_service_request(pg_temp.id('r3'), 'Vazgeçtim');
reset role;
select is(
  (select count(*)::int from public.robot_mission_command
   where mission_id = pg_temp.id('m3') and action = 'abort' and status = 'pending' and requested_by is null),
  1, 'owner_cancel_with_open_mission_enqueues_abort');

-- A state before the ack (the ack was late): the ack still gives the width.
select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
set local role authenticated;
select public.robot_report_state(pg_temp.state(pg_temp.id('m3'), 8, 'running'));
select lives_ok(format('select public.robot_ack_order(%L)', pg_temp.ack(pg_temp.id('m3'), true, 1.0)),
  'ack: after a state moved the order on');
reset role;
select is(
  (select row(status, work_width_m, accepted_at is not null)::text from public.robot_mission where id = pg_temp.id('m3')),
  row('running'::public.robot_mission_status, 1.0::real, true)::text, 'ack: a late ack still stores the width');

-- Keep-outs are named Z-<first 8 of the id>, never by their name (20261203100000);
-- a repeated prefix gets the zone's (Z-<id>), and when that repeats too, the full id.
insert into public.zone (id, org_id, parcel_id, kind, name, geom)
select v.id::uuid, 'b0000000-0000-4000-8000-000000000001', pg_temp.id('p1'), 'no_go', v.name,
  extensions.st_geomfromtext(format('POLYGON((%1$s 37.0601, %2$s 37.0601, %2$s 37.06012, %1$s 37.0601))',
    v.x, v.x + 0.00002), 4326)
from (values
  ('e8800000-0000-4000-8000-000000000301', 'A', 37.38201),
  ('e8800001-0000-4000-8000-000000000302', 'A', 37.38205),
  ('e8800001-0000-4000-8000-000000000303', 'A', 37.38209),
  ('e8800001-0000-4000-8000-000000000304', 'A (2)', 37.38213)
) v(id, name, x);
select is(
  (select jsonb_agg(f -> 'properties' ->> 'name' order by o)
   from jsonb_array_elements(private.robot_site(pg_temp.id('p1'), 'A', 0.5) -> 'features') with ordinality x(f, o)
   where f -> 'properties' ->> 'kind' = 'keepout'),
  '["Z-e8800000", "Z-e8800001", "Z-e8800001 (Z-e8800001)",
    "Z-e8800001 (Z-e8800001-0000-4000-8000-000000000304)"]'::jsonb,
  'robot_site: a repeated prefix gets the zone''s Z-<id>, then the full id');
select is(
  (select count(distinct f -> 'properties' ->> 'name')::int
   from jsonb_array_elements(private.robot_site(pg_temp.id('p1'), 'A', 0.5) -> 'features') f
   where f -> 'properties' ->> 'kind' = 'keepout'), 4, 'robot_site: all keepout names are unique');

-- ---------------------------------------------------------------------------
-- ops_close_robot_mission: ops' last resort when the robot does not answer
-- (m3: running, its abort from the owner's cancel still pending)
-- ---------------------------------------------------------------------------

insert into public.org (id, name) values ('e8800000-0000-4000-8000-0000000000aa', 'Org 88');
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_app_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', 'e8800000-0000-4000-8000-000000000203', 'authenticated',
  'authenticated', 'ops-88@example.com', '', '{"provider": "email"}', now(), now());
insert into public.membership (org_id, user_id, role)
values ('e8800000-0000-4000-8000-0000000000aa', 'e8800000-0000-4000-8000-000000000203', 'ops');

select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
select is(pg_temp.error_of(format('select public.ops_set_robot_active(%L, false)', pg_temp.id('robot1'))),
  'P0001 invalid_status / robot_busy', 'ops close: before it, the robot cannot be turned off');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000003');
select is(pg_temp.error_of(format('select public.ops_close_robot_mission(%L)', pg_temp.id('m3'))),
  '42501 forbidden', 'ops close: field staff may not');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
select is(pg_temp.error_of(format('select public.ops_close_robot_mission(%L)', pg_temp.id('m3'))),
  'P0002 not_found', 'ops close: the owner does not find the mission');
select pg_temp.as_user('e8800000-0000-4000-8000-000000000203');
select is(pg_temp.error_of(format('select public.ops_close_robot_mission(%L)', pg_temp.id('m3'))),
  'P0002 not_found', 'ops close: ops of another org do not find the mission');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select is(pg_temp.error_of(format('select public.ops_close_robot_mission(%L, %L)', pg_temp.id('m3'), repeat('x', 501))),
  '22023 invalid_input / reason', 'ops close: a note of at most 500 characters');
reset role;
select set_config('request.jwt.claims', json_build_object('sub', 'a0000000-0000-4000-8000-000000000005',
  'role', 'authenticated', 'app_metadata', json_build_object('demo', true))::text, true);
set local role authenticated;
select is(pg_temp.error_of(format('select public.ops_close_robot_mission(%L)', pg_temp.id('m3'))),
  '42501 demo_read_only', 'ops close: demo_read_only');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select lives_ok(format('select public.ops_close_robot_mission(%L, %L)', pg_temp.id('m3'), '  Robot sahada yanıt vermiyor '),
  'ops_close_robot_mission: ops closes an open mission without the robot');
reset role;
select is(
  (select row(status, reason, finished_at is not null, last_chunk_seq)::text from public.robot_mission
   where id = pg_temp.id('m3')),
  row('aborted'::public.robot_mission_status, 'ops_closed', true, null::integer)::text,
  'ops close: aborted, reason ops_closed, no last_chunk_seq');
select is(
  (select jsonb_agg(jsonb_build_object('action', action, 'status', status, 'message', message))
   from public.robot_mission_command where mission_id = pg_temp.id('m3')),
  '[{"action": "abort", "status": "failed", "message": "order_closed"}]'::jsonb,
  'ops close: the pending command is failed (order_closed)');
select is(
  (select payload ->> 'message' from public.robot_mission_event
   where mission_id = pg_temp.id('m3') and kind = 'command_result'),
  'order_closed', 'ops close: a command_result event for it');
select is(
  (select jsonb_agg(payload) from public.robot_mission_event where mission_id = pg_temp.id('m3') and kind = 'ops_closed'),
  '[{"note": "Robot sahada yanıt vermiyor", "previous_status": "running"}]'::jsonb,
  'ops close: an ops_closed event with the previous status and the note');
select is(
  (select row(actor_user_id, actor_role, entity_type, details ->> 'previous_status')::text from public.audit_event
   where action = 'robot_mission.ops_close' and entity_id = pg_temp.id('m3')),
  row('a0000000-0000-4000-8000-000000000005'::uuid, 'ops', 'robot_mission', 'running')::text,
  'ops close: audited');
select is((select count(*)::int from public.robot_mission_coverage where mission_id = pg_temp.id('m3')), 0,
  'ops close: no coverage (no track: unknown)');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
select is(pg_temp.error_of(format('select public.ops_close_robot_mission(%L)', pg_temp.id('m3'))),
  'P0001 invalid_status', 'ops close: a closed mission cannot be closed again');
reset role;

-- The robot answers late: what it gets for any closed mission.
select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
set local role authenticated;
select lives_ok(format('select public.robot_finish_order(%L)', pg_temp.result(pg_temp.id('m3'), 'aborted', 0)),
  'ops close, then a late robot_finish_order aborted: a no-op');
select is(pg_temp.error_of(format('select public.robot_finish_order(%L)', pg_temp.result(pg_temp.id('m3'), 'done', 0))),
  'P0001 invalid_status', 'ops close, then a late robot_finish_order done: invalid_status (final for the agent)');
reset role;
select is(
  (select row(status, reason, last_chunk_seq)::text from public.robot_mission where id = pg_temp.id('m3')),
  row('aborted'::public.robot_mission_status, 'ops_closed', null::integer)::text,
  'ops close: the late result changes nothing');

select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
select lives_ok(format('select public.ops_set_robot_active(%L, false)', pg_temp.id('robot1')),
  'ops close, then the robot can be turned off');
reset role;

select * from finish();
rollback;
