-- Robot identity (robot bridge, docs/veri-modeli.md "Robot köprüsü";
-- docs/superpowers/specs/2026-12-02-robot-koprusu-design.md §5.2, §5.4):
-- public.robot, ops_register_robot, ops_set_robot_active,
-- private.robot_for_caller, the channel rules (private.can_use_robot_channel,
-- private.can_send_robot_channel) and the Realtime policies on realtime.messages.
-- Seed: org b0..01, owner a0..01, field_staff a0..03, ops a0..05, robot user
-- a0..07 (robot@example.com, no membership), robot 92..01 on device d0..02,
-- MARABA-I 91600000-..01. One transaction.
begin;
create extension if not exists pgtap with schema extensions;
select plan(66);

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
create function pg_temp.id(p_k text) returns uuid language sql stable as $$ select v from ids where k = p_k $$;
grant execute on all functions in schema pg_temp to authenticated;

-- A fresh account for a second robot, an inactive model, a demo visitor.
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_app_meta_data, created_at, updated_at)
values
  ('00000000-0000-0000-0000-000000000000', 'e8600000-0000-4000-8000-000000000001', 'authenticated',
   'authenticated', 'robot-86@example.com', '', '{"provider": "email"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'e8600000-0000-4000-8000-000000000002', 'authenticated',
   'authenticated', 'ziyaretci-86@demo.orchados.invalid', '', '{"demo": true}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'e8600000-0000-4000-8000-000000000003', 'authenticated',
   'authenticated', 'robot-87@example.com', '', '{"provider": "email"}', now(), now());
insert into public.robot_model (id, code, name, short_description, active) values
  ('91600000-0000-4000-8000-0000000000cc', 'retired_bot', 'RETIRED-BOT', 'Emekli robot', false);

-- Schema -------------------------------------------------------------------------------

select has_table('public', 'robot', 'robot exists');
select is((select count(*)::int from pg_trigger where tgrelid = 'public.robot'::regclass
           and tgname in ('zz_demo_read_only', 'demo_account_scope_auth_user_id')), 2,
  'demo write guard and demo account guard on robot');
select ok(not has_table_privilege('authenticated', 'public.robot', 'INSERT')
  and not has_table_privilege('authenticated', 'public.robot', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.robot', 'DELETE'),
  'robot is written by RPCs only');

-- Seed ---------------------------------------------------------------------------------

select is(
  (select row(r.org_id, r.device_id, r.robot_model_id, r.auth_user_id, r.name, r.active)::text
   from public.robot r where r.id = '92000000-0000-4000-8000-000000000001'),
  row('b0000000-0000-4000-8000-000000000001'::uuid, 'd0000000-0000-4000-8000-000000000002'::uuid,
      '91600000-0000-4000-8000-000000000001'::uuid, 'a0000000-0000-4000-8000-000000000007'::uuid,
      'MARABA-I sim', true)::text,
  'seed: the simulated MARABA-I of the ops org');
select is(
  (select row(kind, manufacturer, model, serial_number)::text from public.device
   where id = 'd0000000-0000-4000-8000-000000000002'),
  row('robot'::public.device_kind, 'orchadOS', 'maraba_i', 'SIM-0001')::text, 'seed: the robot''s device');
select ok(
  (select email from auth.users where id = 'a0000000-0000-4000-8000-000000000007') = 'robot@example.com'
  and not exists (select 1 from public.membership where user_id = 'a0000000-0000-4000-8000-000000000007')
  and not exists (select 1 from public.parcel_access where user_id = 'a0000000-0000-4000-8000-000000000007'),
  'seed: robot@example.com is no member of any org');

-- Registration -------------------------------------------------------------------------

select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
insert into ids values ('robot2', public.ops_register_robot('b0000000-0000-4000-8000-000000000001',
  ' Robot-86@Example.com ', ' MARABA-I #2 ', '91600000-0000-4000-8000-000000000001', 'orchadOS', 'SIM-0086'));
select is(pg_temp.error_of($$select public.ops_register_robot('b0000000-0000-4000-8000-000000000001',
  'nobody-86@example.com', 'X', '91600000-0000-4000-8000-000000000001', 'orchadOS', 'SIM-0087')$$),
  '22023 invalid_input / email', 'register: an unknown e-mail');
select is(pg_temp.error_of($$select public.ops_register_robot('b0000000-0000-4000-8000-000000000001',
  'ops@example.com', 'X', '91600000-0000-4000-8000-000000000001', 'orchadOS', 'SIM-0087')$$),
  '22023 invalid_input / email_in_use', 'register: an org member is no robot');
select is(pg_temp.error_of($$select public.ops_register_robot('b0000000-0000-4000-8000-000000000001',
  'owner@example.com', 'X', '91600000-0000-4000-8000-000000000001', 'orchadOS', 'SIM-0087')$$),
  '22023 invalid_input / email_in_use', 'register: a parcel owner is no robot');
select is(pg_temp.error_of($$select public.ops_register_robot('b0000000-0000-4000-8000-000000000001',
  'customer@example.com', 'X', '91600000-0000-4000-8000-000000000001', 'orchadOS', 'SIM-0087')$$),
  '22023 invalid_input / email_in_use', 'register: a self sign-up customer is no robot');
select is(pg_temp.error_of($$select public.ops_register_robot('b0000000-0000-4000-8000-000000000001',
  'robot-86@example.com', 'X', '91600000-0000-4000-8000-000000000001', 'orchadOS', 'SIM-0087')$$),
  '22023 invalid_input / email_in_use', 'register: the same robot account twice');
select is(pg_temp.error_of($$select public.ops_register_robot('b0000000-0000-4000-8000-000000000001',
  'ziyaretci-86@demo.orchados.invalid', 'X', '91600000-0000-4000-8000-000000000001', 'orchadOS', 'SIM-0087')$$),
  '22023 invalid_input / email', 'register: a demo account is not found');
select is(pg_temp.error_of($$select public.ops_register_robot('b0000000-0000-4000-8000-000000000001',
  'robot-87@example.com', 'X', '91600000-0000-4000-8000-0000000000cc', 'orchadOS', 'SIM-0087')$$),
  '22023 invalid_input / robot_model', 'register: an inactive model');
select is(pg_temp.error_of($$select public.ops_register_robot('b0000000-0000-4000-8000-000000000001',
  'robot-87@example.com', 'X', '91600000-0000-4000-8000-0000000000dd', 'orchadOS', 'SIM-0087')$$),
  '22023 invalid_input / robot_model', 'register: an unknown model');
select is(pg_temp.error_of($$select public.ops_register_robot('b0000000-0000-4000-8000-000000000001',
  'robot-87@example.com', '  ', '91600000-0000-4000-8000-000000000001', 'orchadOS', 'SIM-0087')$$),
  '22023 invalid_input / name', 'register: a blank name');
select is(pg_temp.error_of($$select public.ops_register_robot('b0000000-0000-4000-8000-000000000001',
  'robot-87@example.com', 'X', '91600000-0000-4000-8000-000000000001', '', 'SIM-0087')$$),
  '22023 invalid_input / manufacturer', 'register: a blank manufacturer');
select is(pg_temp.error_of($$select public.ops_register_robot('b0000000-0000-4000-8000-000000000001',
  'robot-87@example.com', 'X', '91600000-0000-4000-8000-000000000001', 'orchadOS', 'SIM-0001')$$),
  '22023 invalid_input / serial_number', 'register: a serial number the org already has for the model');
reset role;

select is(
  (select row(r.org_id, r.auth_user_id, r.name, r.active, r.created_by, d.kind, d.manufacturer, d.model,
              d.serial_number, d.name, d.org_id)::text
   from public.robot r join public.device d on d.id = r.device_id where r.id = pg_temp.id('robot2')),
  row('b0000000-0000-4000-8000-000000000001'::uuid, 'e8600000-0000-4000-8000-000000000001'::uuid, 'MARABA-I #2',
      true, 'a0000000-0000-4000-8000-000000000005'::uuid, 'robot'::public.device_kind, 'orchadOS', 'maraba_i',
      'SIM-0086', 'MARABA-I #2', 'b0000000-0000-4000-8000-000000000001'::uuid)::text,
  'register: a robot row and its device (kind robot, model = the model''s code)');
select is(
  (select row(org_id, actor_user_id, actor_role, entity_type)::text || ' ' || (details ? 'email')::text
   from public.audit_event where action = 'robot.register' and entity_id = pg_temp.id('robot2')),
  row('b0000000-0000-4000-8000-000000000001'::uuid, 'a0000000-0000-4000-8000-000000000005'::uuid, 'ops',
      'robot')::text || ' false',
  'register: audited, without the e-mail');

select pg_temp.as_user('a0000000-0000-4000-8000-000000000003');
set local role authenticated;
select throws_ok($$select public.ops_register_robot('b0000000-0000-4000-8000-000000000001',
  'robot-87@example.com', 'X', '91600000-0000-4000-8000-000000000001', 'orchadOS', 'SIM-0087')$$,
  '42501', null, 'register: field staff may not');
select throws_ok(format('select public.ops_set_robot_active(%L, false)', pg_temp.id('robot2')),
  'P0002', null, 'set active: field staff may not (not_found: no existence leak)');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select is(pg_temp.error_of($$select public.ops_set_robot_active('92000000-0000-4000-8000-0000000000ff', false)$$),
  'P0002 not_found', 'set active: an unknown robot');
select is(pg_temp.error_of(format('select public.ops_set_robot_active(%L, null)', pg_temp.id('robot2'))),
  '22023 invalid_input / active', 'set active: null');
reset role;

-- Demo visitors write nothing.
select set_config('request.jwt.claims', json_build_object('sub', 'a0000000-0000-4000-8000-000000000005',
  'role', 'authenticated', 'app_metadata', json_build_object('demo', true))::text, true);
set local role authenticated;
select is(pg_temp.error_of($$select public.ops_register_robot('b0000000-0000-4000-8000-000000000001',
  'robot-87@example.com', 'X', '91600000-0000-4000-8000-000000000001', 'orchadOS', 'SIM-0087')$$),
  '42501 demo_read_only', 'register: demo_read_only');
select is(pg_temp.error_of(format('select public.ops_set_robot_active(%L, false)', pg_temp.id('robot2'))),
  '42501 demo_read_only', 'set active: demo_read_only');
reset role;

-- Reading -------------------------------------------------------------------------------

select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
set local role authenticated;
select is((select count(*)::int from public.robot), 0, 'RLS: a robot reads no robot row, not even its own');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.robot), 0, 'RLS: an owner reads no robot');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000003');
select is(
  (select count(*)::int from public.robot where id in ('92000000-0000-4000-8000-000000000001', pg_temp.id('robot2'))),
  2, 'RLS: field staff read the robots of their org');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select ok(exists (select 1 from public.robot where id = '92000000-0000-4000-8000-000000000001'),
  'RLS: ops sees the seed robot');
select is(pg_temp.error_of($$update public.robot set name = 'Y'$$),
  '42501 permission denied for table robot', 'RLS: ops does not write robot rows directly');
reset role;

-- The caller's robot ------------------------------------------------------------------------
-- private is not reachable by authenticated: the claim alone, as postgres (as the
-- robot_* RPCs call it).

select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
select is((private.robot_for_caller()).id, '92000000-0000-4000-8000-000000000001'::uuid,
  'robot_for_caller: the seed robot for robot@example.com');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select is(pg_temp.error_of('select private.robot_for_caller()'), '42501 forbidden',
  'robot_for_caller: ops is no robot');

-- The channel rule ------------------------------------------------------------------------

select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
select ok(private.can_use_robot_channel('robot:92000000-0000-4000-8000-000000000001'),
  'channel: the robot joins its own channel');
select ok(not private.can_use_robot_channel('robot:' || pg_temp.id('robot2')),
  'channel: the robot does not join another robot''s channel');
select ok(not private.can_use_robot_channel('robot:not-a-uuid') and not private.can_use_robot_channel(null),
  'channel: a malformed or null topic');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select ok(private.can_use_robot_channel('robot:92000000-0000-4000-8000-000000000001'),
  'channel: ops joins the channels of its org''s robots');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000003');
select ok(private.can_use_robot_channel('robot:92000000-0000-4000-8000-000000000001'),
  'channel: field staff too');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
select ok(not private.can_use_robot_channel('robot:92000000-0000-4000-8000-000000000001'),
  'channel: an owner does not');
-- Sending: the robot itself only.
select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
select ok(private.can_send_robot_channel('robot:92000000-0000-4000-8000-000000000001')
  and not private.can_send_robot_channel('robot:' || pg_temp.id('robot2')),
  'channel send: the robot on its own channel, not on another''s');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select ok(not private.can_send_robot_channel('robot:92000000-0000-4000-8000-000000000001'),
  'channel send: not ops');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000003');
select ok(not private.can_send_robot_channel('robot:92000000-0000-4000-8000-000000000001'),
  'channel send: not field staff');

-- Realtime Authorization: on joining, Realtime sets realtime.topic and, as the
-- user, inserts and reads a broadcast row of realtime.messages (supabase/config.toml
-- enables Realtime; the table is Realtime's own).

-- p_event null: Realtime's own probe at join (realtime.authorize), which
-- names no event.
create function pg_temp.channel_write(p_topic text, p_event text default 'state') returns text language sql
as $$
  select set_config('realtime.topic', p_topic, true);
  select pg_temp.error_of(format(
    $q$insert into realtime.messages (topic, extension, private, event, payload)
       values (realtime.topic(), 'broadcast', true, %L, '{"pgtap": 86}')$q$, p_event));
$$;
grant execute on function pg_temp.channel_write(text, text) to authenticated;
select ok(
  (select count(*) from pg_policies where schemaname = 'realtime' and tablename = 'messages'
     and policyname in ('robot_channel_select', 'robot_channel_insert') and roles = '{authenticated}') = 2,
  'realtime.messages: the two robot channel policies');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
set local role authenticated;
select is(pg_temp.channel_write('robot:92000000-0000-4000-8000-000000000001'), null,
  'realtime: the robot writes on its own channel');
select is((select count(*)::int from realtime.messages
           where topic = 'robot:92000000-0000-4000-8000-000000000001' and payload ->> 'pgtap' = '86'), 1,
  'realtime: and reads it');
select is(pg_temp.channel_write('robot:' || pg_temp.id('robot2')),
  '42501 new row violates row-level security policy for table "messages"',
  'realtime: not on another robot''s channel');
select is(pg_temp.channel_write('robot:92000000-0000-4000-8000-000000000001', null), null,
  'realtime: the robot passes Realtime''s join probe (no event)');
select is(pg_temp.channel_write('robot:92000000-0000-4000-8000-000000000001', 'instant_action'),
  '42501 new row violates row-level security policy for table "messages"',
  'realtime: the robot sends state only, no instant_action');
select pg_temp.as_user('e8600000-0000-4000-8000-000000000001');
select is(pg_temp.channel_write('robot:92000000-0000-4000-8000-000000000001'),
  '42501 new row violates row-level security policy for table "messages"',
  'realtime: another robot may not write on this robot''s channel');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
select is(pg_temp.channel_write('robot:92000000-0000-4000-8000-000000000001'),
  '42501 new row violates row-level security policy for table "messages"', 'realtime: an owner may not');
-- Staff listen but never send: an instant_action from them would bypass
-- ops_robot_command, its command row and the audit.
select pg_temp.as_user('a0000000-0000-4000-8000-000000000003');
select is(pg_temp.channel_write('robot:92000000-0000-4000-8000-000000000001', 'instant_action'),
  '42501 new row violates row-level security policy for table "messages"',
  'realtime: field staff may not broadcast an instant_action');
select is(pg_temp.channel_write('robot:92000000-0000-4000-8000-000000000001', null),
  '42501 new row violates row-level security policy for table "messages"',
  'realtime: field staff fail Realtime''s write probe too');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select is(pg_temp.channel_write('robot:92000000-0000-4000-8000-000000000001', 'instant_action'),
  '42501 new row violates row-level security policy for table "messages"',
  'realtime: ops may not broadcast an instant_action (ops_robot_command does)');
select is(pg_temp.channel_write('robot:92000000-0000-4000-8000-000000000001', null),
  '42501 new row violates row-level security policy for table "messages"',
  'realtime: ops fail Realtime''s write probe too');
select set_config('realtime.topic', 'robot:92000000-0000-4000-8000-000000000001', true);
select is((select count(*)::int from realtime.messages where payload ->> 'pgtap' = '86' and event = 'state'), 1,
  'realtime: ops reads the robot''s channel');
reset role;
select set_config('realtime.topic', '', true);

-- Deactivation ------------------------------------------------------------------------------

select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
select lives_ok($$select public.ops_set_robot_active('92000000-0000-4000-8000-000000000001', false)$$,
  'set active: ops deactivates the seed robot');
reset role;
select is(
  (select count(*)::int from public.audit_event
   where action = 'robot.set_active' and entity_id = '92000000-0000-4000-8000-000000000001'
     and details = '{"active": false}'::jsonb and actor_user_id = 'a0000000-0000-4000-8000-000000000005'),
  1, 'set active: audited');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
select is(pg_temp.error_of('select private.robot_for_caller()'), '42501 forbidden',
  'robot_for_caller: an inactive robot is forbidden');
select ok(not private.can_use_robot_channel('robot:92000000-0000-4000-8000-000000000001'),
  'channel: an inactive robot does not join');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select ok(private.can_use_robot_channel('robot:92000000-0000-4000-8000-000000000001'),
  'channel: ops still joins an inactive robot''s channel');
set local role authenticated;
select public.ops_set_robot_active('92000000-0000-4000-8000-000000000001', true);
reset role;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
select is((private.robot_for_caller()).id, '92000000-0000-4000-8000-000000000001'::uuid,
  'set active: reactivated');

-- Broadcast is best effort ------------------------------------------------------------------

select lives_ok($$select private.robot_broadcast('92000000-0000-4000-8000-000000000001', 'order_available', '{"pgtap": 86}')$$,
  'robot_broadcast: lives');
select is(
  (select row(event, private, payload ->> 'pgtap')::text from realtime.messages
   where topic = 'robot:92000000-0000-4000-8000-000000000001' and event = 'order_available' and payload ->> 'pgtap' = '86'),
  row('order_available', true, '86')::text, 'robot_broadcast: a private broadcast on robot:<id>');
create temporary table messages_before on commit drop as select count(*)::int as n from realtime.messages;
select lives_ok($$select private.robot_broadcast(null, null, null)$$, 'robot_broadcast: never raises');
select lives_ok($$select private.robot_broadcast('92000000-0000-4000-8000-000000000001', null, '{}')$$,
  'robot_broadcast: no event, no error');
select is((select count(*)::int from realtime.messages), (select n from messages_before),
  'robot_broadcast: nothing sent without a robot or an event');
-- The server's own instant_action: robot_broadcast runs as its owner, past
-- the insert policy that refuses everyone but the robot.
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select private.robot_broadcast('92000000-0000-4000-8000-000000000001', 'instant_action', '{"pgtap": 862}');
select is(
  (select count(*)::int from realtime.messages
   where topic = 'robot:92000000-0000-4000-8000-000000000001' and event = 'instant_action'
     and payload ->> 'pgtap' = '862'),
  1, 'robot_broadcast: the server sends instant_action past the channel''s insert policy');

select * from finish();
rollback;
