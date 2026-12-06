-- Owner notices for evening and night robot work (package N of
-- docs/superpowers/specs/2026-12-06-calisma-saatleri-design.md §6; migration
-- 20261211100201_owner_robot_notices.sql): the SQL sunset against sun.ts, the
-- evening notice (18:00 window, the sunset cut, work committed after 18:00,
-- one per owner and day, items), the morning summary (08:00 window, outcomes,
-- mission evidence, one per owner and day), quiet hours (insert, retry, the
-- commit notice at 20:00, other templates, the empty emergency class), the
-- owner portal's planned ranges, demo orgs and the cron jobs.
-- Seed: org b0..01, owner a0..01, viewer a0..02, robot 92..01, weed_mowing
-- 91500000-..01. Day D = 21 June of next year (Gaziantep sunset about 19:53 local). One
-- transaction.
begin;
create extension if not exists pgtap with schema extensions;
select plan(43);

select testing.reset_to_seed();

create function pg_temp.as_user(p_id uuid) returns void language sql
as $$ select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true) $$;
create temporary table ids (k text primary key, v uuid) on commit drop;
grant select on ids to authenticated, service_role;
create function pg_temp.id(p_k text) returns uuid language sql stable as $$ select v from ids where k = p_k $$;
-- The fixture's day D (+ offset): 21 June of next year, so that the robot
-- notices it queues have not expired yet (Gaziantep sunset about 19:53).
create function pg_temp.d(p_offset integer) returns date language sql stable
as $$ select make_date(extract(year from current_date)::integer + 1, 6, 21) + p_offset $$;
-- Local (Istanbul) time on a day.
create function pg_temp.at(p_day date, p_time text) returns timestamptz language sql immutable
as $$ select (p_day + p_time::time) at time zone 'Europe/Istanbul' $$;
create function pg_temp.slot(p_day date, p_start text, p_end text) returns jsonb language sql immutable
as $$ select jsonb_build_object('day', to_char(p_day, 'YYYY-MM-DD'),
  'start', to_char(pg_temp.at(p_day, p_start) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
  'end', to_char(case when p_end = '24:00' then pg_temp.at(p_day + 1, '00:00') else pg_temp.at(p_day, p_end) end
    at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')) $$;
create function pg_temp.notices(p_template text) returns setof public.notification language sql stable
as $$ select * from public.notification where template::text = p_template
  and recipient_user_id = 'a0000000-0000-4000-8000-000000000001' order by created_at, id $$;
grant execute on all functions in schema pg_temp to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 1. Sunset: the same as supabase/functions/_shared/workability/sun.ts
-- ---------------------------------------------------------------------------

-- Reference values from sunTimes(day, 37.066, 37.383).
select ok(abs(extract(epoch from private.sunset_at('2026-06-21', 37.066, 37.383)
  - '2026-06-21T16:53:26.787Z'::timestamptz)) < 1, 'sunset: 21 June at Gaziantep as sun.ts (19:53 local)');
select ok(abs(extract(epoch from private.sunset_at('2026-12-06', 37.066, 37.383)
  - '2026-12-06T14:13:30.261Z'::timestamptz)) < 1, 'sunset: 6 December at Gaziantep as sun.ts (17:13 local)');
select ok(abs(extract(epoch from private.sunset_at('2026-04-15', 37.066, 37.383)
  - '2026-04-15T16:04:14.458Z'::timestamptz)) < 1, 'sunset: 15 April at Gaziantep as sun.ts');

-- ---------------------------------------------------------------------------
-- Fixture (postgres): nine parcels of the seed owner near Gaziantep, one
-- request each, assignments on D written as the planner would.
-- ---------------------------------------------------------------------------

insert into ids
select 'p' || n, ('e9900000-0000-4000-8000-0000000000a' || n)::uuid from generate_series(1, 9) n
union all
select 'r' || n, ('e9900000-0000-4000-8000-0000000000f' || n)::uuid from generate_series(1, 9) n
union all
select 's' || n, ('e9900000-0000-4000-8000-0000000000c' || n)::uuid from generate_series(1, 9) n;
insert into public.parcel (id, org_id, name, estimated_area_m2)
select pg_temp.id('p' || n), 'b0000000-0000-4000-8000-000000000001',
  (array['Şark Kıraç', 'Öğle', 'Gün Batımı', 'Geç Gelen', 'Önerilen', 'Dere', 'Yamaç', 'Tepe', E'Ova\nBahçe'])[n], 1500
from generate_series(1, 9) n;
insert into public.parcel_access (org_id, parcel_id, user_id, role)
select 'b0000000-0000-4000-8000-000000000001', pg_temp.id('p' || n), 'a0000000-0000-4000-8000-000000000001', 'owner'
from generate_series(1, 9) n;
insert into public.boundary (org_id, parcel_id, version, geom, source, owner_approved_at, owner_approved_by)
select 'b0000000-0000-4000-8000-000000000001', pg_temp.id('p' || n), 1,
  extensions.st_setsrid(extensions.st_makeenvelope(37.381 + n * 0.001, 37.065, 37.3815 + n * 0.001, 37.0654), 4326),
  'field_survey', now(), 'a0000000-0000-4000-8000-000000000001'
from generate_series(1, 9) n;
insert into public.session (id, org_id, parcel_id, kind, performer, status, planned_date)
select pg_temp.id('s' || n), 'b0000000-0000-4000-8000-000000000001', pg_temp.id('p' || n), 'mowing', 'robot',
  'planned', pg_temp.d(0)
from generate_series(1, 9) n;
insert into public.service_request (id, org_id, parcel_id, service_type_id, number, status, season_year,
  preferred_window, terms_version, area_m2, area_source, quote_total_kurus, scheduled_date, session_id, created_at)
select pg_temp.id('r' || n), 'b0000000-0000-4000-8000-000000000001', pg_temp.id('p' || n),
  '91500000-0000-4000-8000-000000000001', 'H-2026-99000' || n,
  case when n = 5 then 'requested' else 'scheduled' end::public.service_request_status, 2026, 'asap', 'test', 1500,
  'boundary', 100000, case when n <> 5 then pg_temp.d(0) end, pg_temp.id('s' || n), now() - interval '20 days'
from generate_series(1, 9) n;

-- Missions (postgres, as the bridge would leave them): r6 paused at 24:00
-- (open), r8 failed at 21:00, r9 ops' dispatch without a plan slot, done.
create function pg_temp.mission(p_n integer, p_status text, p_finished timestamptz) returns uuid language sql
as $$
  insert into public.robot_mission (org_id, robot_id, service_request_id, session_id, parcel_id, boundary_id,
    site, mission, status, dispatched_at, finished_at)
  select 'b0000000-0000-4000-8000-000000000001', '92000000-0000-4000-8000-000000000001', pg_temp.id('r' || p_n),
    pg_temp.id('s' || p_n), pg_temp.id('p' || p_n),
    (select b.id from public.boundary b where b.parcel_id = pg_temp.id('p' || p_n)), '{}', '{}',
    p_status::public.robot_mission_status, pg_temp.at(pg_temp.d(0), '17:50'), p_finished
  returning id
$$;
insert into ids values ('m6', pg_temp.mission(6, 'paused', null)),
  ('m8', pg_temp.mission(8, 'failed', pg_temp.at(pg_temp.d(0), '21:00'))),
  ('m9', pg_temp.mission(9, 'done', pg_temp.at(pg_temp.d(0), '22:30')));
insert into public.robot_mission_event (org_id, mission_id, robot_id, kind, mission_state, created_at)
select 'b0000000-0000-4000-8000-000000000001', pg_temp.id(k), '92000000-0000-4000-8000-000000000001', 'state',
  'running', pg_temp.at(pg_temp.d(0), '20:30')
from unnest(array['m6', 'm8', 'm9']) k;

-- r1 19:30-23:00 committed the day before: evening. r2 08:00-17:00:
-- daytime (and an older assignment moved off D three days before).
-- r3 18:30-19:30: after 18:00 but ends before sunset. r4 20:00-23:00
-- committed at 18:30: too late. r5 proposed. r6 dispatched 09:00-24:00 and
-- the next morning. r7 20:00-22:00 done. r8 failed. r9: none.
insert into public.plan_assignment (org_id, service_request_id, parcel_id, robot_id, start_day, day_count, slots,
  status, committed_at, mission_id, ended_at)
values
  ('b0000000-0000-4000-8000-000000000001', pg_temp.id('r1'), pg_temp.id('p1'), '92000000-0000-4000-8000-000000000001',
   pg_temp.d(0), 1, jsonb_build_array(pg_temp.slot(pg_temp.d(0), '19:30', '23:00')), 'committed',
   pg_temp.at(pg_temp.d(-1), '20:00'), null, null),
  ('b0000000-0000-4000-8000-000000000001', pg_temp.id('r2'), pg_temp.id('p2'), '92000000-0000-4000-8000-000000000001',
   pg_temp.d(0), 1, jsonb_build_array(pg_temp.slot(pg_temp.d(0), '08:00', '17:00')), 'committed',
   pg_temp.at(pg_temp.d(-1), '20:00'), null, null),
  ('b0000000-0000-4000-8000-000000000001', pg_temp.id('r3'), pg_temp.id('p3'), '92000000-0000-4000-8000-000000000001',
   pg_temp.d(0), 1, jsonb_build_array(pg_temp.slot(pg_temp.d(0), '18:30', '19:30')), 'committed',
   pg_temp.at(pg_temp.d(-1), '20:00'), null, null),
  ('b0000000-0000-4000-8000-000000000001', pg_temp.id('r4'), pg_temp.id('p4'), '92000000-0000-4000-8000-000000000001',
   pg_temp.d(0), 1, jsonb_build_array(pg_temp.slot(pg_temp.d(0), '20:00', '23:00')), 'committed',
   pg_temp.at(pg_temp.d(0), '18:30'), null, null),
  ('b0000000-0000-4000-8000-000000000001', pg_temp.id('r5'), pg_temp.id('p5'), '92000000-0000-4000-8000-000000000001',
   pg_temp.d(0), 1, jsonb_build_array(pg_temp.slot(pg_temp.d(0), '20:00', '23:00')), 'proposed',
   null, null, null),
  ('b0000000-0000-4000-8000-000000000001', pg_temp.id('r6'), pg_temp.id('p6'), '92000000-0000-4000-8000-000000000001',
   pg_temp.d(0), 2, jsonb_build_array(pg_temp.slot(pg_temp.d(0), '09:00', '24:00'),
     pg_temp.slot(pg_temp.d(1), '07:00', '12:00')), 'dispatched',
   pg_temp.at(pg_temp.d(-1), '20:00'), pg_temp.id('m6'), null),
  ('b0000000-0000-4000-8000-000000000001', pg_temp.id('r7'), pg_temp.id('p7'), '92000000-0000-4000-8000-000000000001',
   pg_temp.d(0), 1, jsonb_build_array(pg_temp.slot(pg_temp.d(0), '20:00', '22:00')), 'committed',
   pg_temp.at(pg_temp.d(-1), '20:00'), null, null),
  ('b0000000-0000-4000-8000-000000000001', pg_temp.id('r8'), pg_temp.id('p8'), '92000000-0000-4000-8000-000000000001',
   pg_temp.d(0), 1, jsonb_build_array(pg_temp.slot(pg_temp.d(0), '19:00', '22:00')), 'committed',
   pg_temp.at(pg_temp.d(-1), '20:00'), null, null),
  ('b0000000-0000-4000-8000-000000000001', pg_temp.id('r2'), pg_temp.id('p2'), '92000000-0000-4000-8000-000000000001',
   pg_temp.d(0), 1, jsonb_build_array(pg_temp.slot(pg_temp.d(0), '20:00', '23:00')), 'moved',
   pg_temp.at(pg_temp.d(-4), '20:00'), null, pg_temp.at(pg_temp.d(-3), '20:00'));

-- ---------------------------------------------------------------------------
-- 2. Evening notice
-- ---------------------------------------------------------------------------

select is(private.enqueue_robot_evening_notices(pg_temp.at(pg_temp.d(0), '17:59')), 0,
  'evening: nothing before 18:00');
select is(private.enqueue_robot_evening_notices(pg_temp.at(pg_temp.d(0), '18:00')), 1,
  'evening: at 18:00 one message for the owner');
select is((select count(*)::integer from pg_temp.notices('robot_evening_notice')), 1,
  'evening: one message for all of the owner''s parcels');
select is((select vars -> 'items' from pg_temp.notices('robot_evening_notice')),
  jsonb_build_array(
    jsonb_build_object('parcel', 'Dere', 'service', 'ot biçme', 'from', '18:00', 'to', '24:00'),
    jsonb_build_object('parcel', 'Tepe', 'service', 'ot biçme', 'from', '19:00', 'to', '22:00'),
    jsonb_build_object('parcel', 'Şark Kıraç', 'service', 'ot biçme', 'from', '19:30', 'to', '23:00'),
    jsonb_build_object('parcel', 'Yamaç', 'service', 'ot biçme', 'from', '20:00', 'to', '22:00')),
  'evening: the evening part of today''s ranges past sunset (a 09:00-24:00 day from 18:00), in start order; daytime, before-sunset, late, moved and proposed left out; midnight 24:00');
select is((select vars - 'items' from pg_temp.notices('robot_evening_notice')),
  jsonb_build_object('date', to_char(pg_temp.d(0), 'YYYY-MM-DD'), 'path', '/portal/hizmetler'),
  'evening: the day and the services page; no more');
select ok((select parcel_id is null and channel = 'whatsapp' and status = 'pending'
  from pg_temp.notices('robot_evening_notice')),
  'evening: several parcels (no parcel id), the owner''s channel (WhatsApp), pending');
select is(private.enqueue_robot_evening_notices(pg_temp.at(pg_temp.d(0), '18:10')), 0,
  'evening: a catch-up run sends nothing twice');
select is(private.enqueue_robot_evening_notices(pg_temp.at(pg_temp.d(0), '22:00')), 0,
  'evening: nothing from 22:00 (it would wait for the morning)');

-- Only one parcel: the parcel id is kept.
delete from public.notification where template = 'robot_evening_notice';
update public.plan_assignment set status = 'moved', ended_at = now()
where service_request_id in (pg_temp.id('r1'), pg_temp.id('r7'), pg_temp.id('r8'));
select is(private.enqueue_robot_evening_notices(pg_temp.at(pg_temp.d(0), '18:00')), 1,
  'evening: again for the test');
select is((select parcel_id from pg_temp.notices('robot_evening_notice')), pg_temp.id('p6'),
  'evening: one parcel keeps its id');
-- A retry that would fall at or after 22:00: the notice expires instead of
-- going the next morning as "Bu akşam ...".
select public.notification_report((select id from pg_temp.notices('robot_evening_notice')), 'retry',
  'provider_error', pg_temp.at(pg_temp.d(0), '22:30'));
select is((select status::text || '/' || last_error from pg_temp.notices('robot_evening_notice')), 'failed/expired',
  'evening: a retry after 22:00 expires the notice');
update public.plan_assignment set status = 'committed', ended_at = null
where service_request_id in (pg_temp.id('r1'), pg_temp.id('r7'), pg_temp.id('r8'));

-- The night: r1 not dispatched (weather), r6 paused at 24:00 and continues,
-- r7's assignment done (the request stays scheduled until ops closes it with
-- photos), r8 failed, r9 ops' mission done (no plan slot, request scheduled).
update public.plan_assignment set status = 'done', ended_at = pg_temp.at(pg_temp.d(0), '22:00')
where service_request_id = pg_temp.id('r7');
update public.plan_assignment set status = 'failed', ended_at = pg_temp.at(pg_temp.d(0), '21:00'),
  mission_id = pg_temp.id('m8')
where service_request_id = pg_temp.id('r8');

-- ---------------------------------------------------------------------------
-- 3. Morning summary
-- ---------------------------------------------------------------------------

-- Held at night: r7's "tamamlandı" (the summary lists r7) and r2's (it does not).
insert into ids values ('h7', gen_random_uuid()), ('h2', gen_random_uuid());
insert into public.notification (id, org_id, parcel_id, recipient_user_id, channel, template, vars, ref_id,
  next_attempt_at, created_at)
select pg_temp.id('h' || n), 'b0000000-0000-4000-8000-000000000001', pg_temp.id('p' || n),
  'a0000000-0000-4000-8000-000000000001', 'sms', 'service_completed',
  jsonb_build_object('parcel_name', 'x', 'date', to_char(pg_temp.d(0), 'YYYY-MM-DD'), 'ref', 'H-2026-99000' || n,
    'path', '/portal/hizmetler/' || pg_temp.id('r' || n)),
  gen_random_uuid(), pg_temp.at(pg_temp.d(0), '23:10'), pg_temp.at(pg_temp.d(0), '23:10')
from unnest(array[7, 2]) n;

select is(private.enqueue_robot_morning_summaries(pg_temp.at(pg_temp.d(1), '07:49')), 0,
  'morning: nothing before 07:50');
select is(private.enqueue_robot_morning_summaries(pg_temp.at(pg_temp.d(1), '07:50')), 1,
  'morning: at 07:50 one summary for the owner');
select is((select next_attempt_at from pg_temp.notices('robot_morning_summary')), pg_temp.at(pg_temp.d(1), '08:00'),
  'morning: queued in the quiet hours, it goes at 08:00');
select is((select status::text from public.notification where id = pg_temp.id('h7')), 'superseded',
  'morning: the night''s held message of a listed request is replaced by the summary');
select is((select status::text from public.notification where id = pg_temp.id('h2')), 'pending',
  'morning: a held message of a request the summary does not list still goes');
select is((select vars -> 'items' from pg_temp.notices('robot_morning_summary')),
  jsonb_build_array(
    jsonb_build_object('parcel', 'Tepe', 'service', 'ot biçme', 'outcome', 'problem'),
    jsonb_build_object('parcel', 'Şark Kıraç', 'service', 'ot biçme', 'outcome', 'not_done'),
    jsonb_build_object('parcel', 'Dere', 'service', 'ot biçme', 'outcome', 'continues'),
    jsonb_build_object('parcel', 'Ova Bahçe', 'service', 'ot biçme', 'outcome', 'done'),
    jsonb_build_object('parcel', 'Yamaç', 'service', 'ot biçme', 'outcome', 'done')),
  'morning: problem, not done, continues, done (assignment or mission done, request still scheduled; ops'' mission that ran after sunset); daytime, late and moved work left out; line break in a name removed');
select is((select vars ->> 'date' from pg_temp.notices('robot_morning_summary')), to_char(pg_temp.d(0), 'YYYY-MM-DD'),
  'morning: names last night''s day');
select is(private.enqueue_robot_morning_summaries(pg_temp.at(pg_temp.d(1), '09:10')), 0,
  'morning: a catch-up run sends nothing twice');
select is(private.enqueue_robot_morning_summaries(pg_temp.at(pg_temp.d(1), '12:00')), 0,
  'morning: nothing from noon');
select is(private.enqueue_robot_morning_summaries(pg_temp.at(pg_temp.d(2), '08:00')), 0,
  'morning: no work after sunset last night, no summary');

-- ---------------------------------------------------------------------------
-- 4. Quiet hours
-- ---------------------------------------------------------------------------

select is(private.notification_quiet_release('service_scheduled', pg_temp.at(pg_temp.d(0), '22:30')),
  pg_temp.at(pg_temp.d(1), '08:00'), 'quiet: 22:30 goes at 08:00 the next morning');
select is(private.notification_quiet_release('service_completed', pg_temp.at(pg_temp.d(1), '03:00')),
  pg_temp.at(pg_temp.d(1), '08:00'), 'quiet: 03:00 goes at 08:00 the same morning');
select is(private.notification_quiet_release('service_scheduled', pg_temp.at(pg_temp.d(0), '20:05')),
  pg_temp.at(pg_temp.d(0), '20:05'), 'quiet: the commit notice at 20:00 is unaffected');
select is(private.notification_quiet_release('robot_evening_notice', pg_temp.at(pg_temp.d(0), '21:59')),
  pg_temp.at(pg_temp.d(0), '21:59'), 'quiet: 21:59 is not quiet');
select is(private.notification_quiet_release('report_ready', pg_temp.at(pg_temp.d(0), '23:00')),
  pg_temp.at(pg_temp.d(0), '23:00'), 'quiet: messages other than robot and planner ones are not held');
select is(cardinality(private.notification_emergency_templates()), 0,
  'quiet: the emergency class is empty until the robot reports those events');

insert into ids values ('n1', gen_random_uuid());
insert into public.notification (id, org_id, parcel_id, recipient_user_id, channel, template, vars, ref_id,
  next_attempt_at)
values (pg_temp.id('n1'), 'b0000000-0000-4000-8000-000000000001', pg_temp.id('p1'),
  'a0000000-0000-4000-8000-000000000001', 'sms', 'service_postponed',
  jsonb_build_object('parcel_name', 'Şark Kıraç', 'date', to_char(pg_temp.d(0), 'YYYY-MM-DD'), 'ref', 'H-2026-990001',
    'path', '/portal/hizmetler/' || pg_temp.id('r1')),
  gen_random_uuid(), pg_temp.at(pg_temp.d(0), '23:15'));
select is((select next_attempt_at from public.notification where id = pg_temp.id('n1')),
  pg_temp.at(pg_temp.d(1), '08:00'), 'quiet: a planner message queued at night waits for 08:00');
select public.notification_report(pg_temp.id('n1'), 'retry', 'provider_error', pg_temp.at(pg_temp.d(1), '23:30'));
select is((select next_attempt_at from public.notification where id = pg_temp.id('n1')),
  pg_temp.at(pg_temp.d(2), '08:00'), 'quiet: a retry that would fall at night waits for 08:00');
select public.notification_report(pg_temp.id('n1'), 'failed', 'provider_error');
select is((select status::text from public.notification where id = pg_temp.id('n1')), 'failed',
  'quiet: the outcome is still written');

-- ---------------------------------------------------------------------------
-- 5. The owner portal's planned ranges
-- ---------------------------------------------------------------------------

select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
set local role authenticated;
select is((select count(*)::integer from public.service_request_plan(pg_temp.id('r6'))), 2,
  'portal: one range per working day');
select is((select array_agg(evening order by day) from public.service_request_plan(pg_temp.id('r6'))),
  array[true, false], 'portal: the evening day is marked, the morning one is not');
select is((select to_char(starts_at at time zone 'Europe/Istanbul', 'HH24:MI') || '-'
    || to_char(ends_at at time zone 'Europe/Istanbul', 'HH24:MI')
  from public.service_request_plan(pg_temp.id('r1'))), '19:30-23:00', 'portal: the range of a committed job');
select is((select count(*)::integer from public.service_request_plan(pg_temp.id('r5'))), 0,
  'portal: a proposal is not shown');
reset role;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000002');
set local role authenticated;
select is((select count(*)::integer from public.service_request_plan(pg_temp.id('r6'))), 0,
  'portal: nothing for someone who is not the parcel''s owner');
reset role;

-- Pending robot notices past their time fail as expired before sending (the
-- summary's night moved into the past here; the fixture's day is ahead).
update public.notification set vars = vars || '{"date": "2020-01-01"}'
where template = 'robot_morning_summary';
select private.dispatch_notifications();
select is((select status::text || '/' || last_error from pg_temp.notices('robot_morning_summary')), 'failed/expired',
  'expiry: a morning summary still pending after noon is not sent');

-- ---------------------------------------------------------------------------
-- 6. Demo orgs and the schedule
-- ---------------------------------------------------------------------------

delete from public.notification where template in ('robot_evening_notice', 'robot_morning_summary');
update public.org_billing_setting set accepts_signups = false, allow_fake_payments = false
where org_id = 'b0000000-0000-4000-8000-000000000001';
insert into private.demo_org (org_id) values ('b0000000-0000-4000-8000-000000000001');
select is(private.enqueue_robot_evening_notices(pg_temp.at(pg_temp.d(0), '18:00'))
  + private.enqueue_robot_morning_summaries(pg_temp.at(pg_temp.d(1), '08:00')), 0,
  'demo: a demo org gets no evening notice and no morning summary');

select is((select schedule from cron.job where jobname = 'robot-evening-notice'), '*/10 15-16 * * *',
  'cron: evening notice 18:00-19:50 local');
select is((select schedule from cron.job where jobname = 'robot-morning-summary'), '50 4 * * *',
  'cron: morning summary 07:50 local');
select is((select schedule from cron.job where jobname = 'robot-morning-summary-catch-up'), '*/10 5-6 * * *',
  'cron: morning summary catch-up 08:00-09:50 local');

select * from finish();
rollback;
