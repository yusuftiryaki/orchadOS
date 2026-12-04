-- Robot camera (docs/superpowers/specs/2026-12-04-filo-haritasi-design.md §5;
-- migration 20261209100600_robot_camera.sql): who may ask for a photo and open
-- the live view (ops and field staff of the robot's org; never the owner, a
-- viewer, another org's ops or a demo visitor), one request per robot per
-- 10 s, the robot's upload into its own folder and its report (idempotent,
-- size and kind caps), camera_result, robot_fetch_order's camera_requests,
-- the live view session (replacement, signals to closed or expired sessions,
-- extension cap, close), storage policies and the 30-day retention.
-- Seed: org b0..01, owner a0..01, viewer a0..02, field staff a0..03, ops
-- a0..05, robot user a0..07 (robot 92..01). One transaction.
begin;
create extension if not exists pgtap with schema extensions;
select plan(76);

select testing.reset_to_seed();

create function pg_temp.as_user(p_id uuid) returns void language sql
as $$ select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true) $$;
create function pg_temp.as_demo() returns void language sql
as $$ select set_config('request.jwt.claims', json_build_object('sub', 'e9900000-0000-4000-8000-000000000009',
  'role', 'authenticated', 'app_metadata', json_build_object('demo', true))::text, true) $$;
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
create function pg_temp.msg(p_body jsonb) returns jsonb language sql stable
as $$ select jsonb_build_object('schema', 'orchados.robot/1', 'robot_id', '92000000-0000-4000-8000-000000000001',
  'ts', private.robot_ts(now())) || p_body $$;
-- The robot's folder and a JPEG object of `p_bytes` bytes named by `p_seed`'s hash.
create function pg_temp.sha(p_seed text) returns text language sql immutable
as $$ select encode(sha256(p_seed::bytea), 'hex') $$;
create function pg_temp.path(p_seed text) returns text language sql immutable
as $$ select 'b0000000-0000-4000-8000-000000000001/92000000-0000-4000-8000-000000000001/' || pg_temp.sha(p_seed) || '.jpg' $$;
create function pg_temp.snapshot(p_seed text, p_request uuid, p_bytes int default 40000,
  p_kind text default 'front', p_reason text default 'requested') returns jsonb language sql stable
as $$ select pg_temp.msg(jsonb_build_object('snapshot_id', md5('snap:' || p_seed)::uuid, 'request_id', p_request,
  'kind', p_kind, 'reason', p_reason, 'sha256', pg_temp.sha(p_seed), 'bytes', p_bytes, 'width', 640,
  'height', 360, 'taken_at', private.robot_ts(now()), 'order_id', null,
  'position', jsonb_build_object('lat', 37.06, 'lon', 37.38, 'fix', 'rtk_fixed'), 'heading_deg', 90)) $$;
grant execute on all functions in schema pg_temp to authenticated, service_role;

-- Fixture (postgres): another org with its ops, a demo visitor, and the
-- robot's last state with a front camera only.
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_app_meta_data, created_at, updated_at)
values
  ('00000000-0000-0000-0000-000000000000', 'e9900000-0000-4000-8000-000000000001', 'authenticated',
   'authenticated', 'ops-99@example.com', '', '{"provider": "email"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'e9900000-0000-4000-8000-000000000009', 'authenticated',
   'authenticated', 'ziyaretci-99@demo.orchados.invalid', '', '{"demo": true}', now(), now());
insert into public.org (id, name) values ('e9900000-0000-4000-8000-0000000000b2', 'Camera test org');
insert into public.membership (org_id, user_id, role)
values ('e9900000-0000-4000-8000-0000000000b2', 'e9900000-0000-4000-8000-000000000001', 'ops');
insert into public.robot_state (robot_id, org_id, seq, mission_state, state, reported_at)
values ('92000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 1, 'idle',
  '{"camera": {"front": true, "live": false, "pano360": false}}', now());

-- Schema ------------------------------------------------------------------------------

select is((select count(*)::int from pg_trigger
  where tgname = 'zz_demo_read_only' and tgrelid in ('public.robot_camera_request'::regclass,
    'public.robot_snapshot'::regclass, 'public.robot_video_session'::regclass)), 3,
  'demo write guard on the three camera tables');
select is((select row(public, file_size_limit, allowed_mime_types)::text from storage.buckets where id = 'robot-snapshots'),
  row(false, 4194304::bigint, array['image/jpeg'])::text, 'robot-snapshots: private, 4 MB, JPEG only');
select ok(exists (select 1 from cron.job where jobname = 'robot-snapshot-purge' and active),
  'pg_cron robot-snapshot-purge is scheduled');
select ok(exists (select 1 from cron.job where jobname = 'robot-video-expire' and schedule = '* * * * *' and active),
  'pg_cron robot-video-expire runs every minute');

-- Photo requests: rights ------------------------------------------------------------

select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
select is(pg_temp.error_of($$select public.ops_robot_camera_request('92000000-0000-4000-8000-000000000001', 'front')$$),
  'P0002 not_found', 'request: the owner does not find the robot');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000002');
select is(pg_temp.error_of($$select public.ops_robot_camera_request('92000000-0000-4000-8000-000000000001', 'front')$$),
  'P0002 not_found', 'request: a viewer does not find the robot');
select pg_temp.as_user('e9900000-0000-4000-8000-000000000001');
select is(pg_temp.error_of($$select public.ops_robot_camera_request('92000000-0000-4000-8000-000000000001', 'front')$$),
  'P0002 not_found', 'request: ops of another org do not find the robot');
select pg_temp.as_demo();
select is(pg_temp.error_of($$select public.ops_robot_camera_request('92000000-0000-4000-8000-000000000001', 'front')$$),
  '42501 demo_read_only', 'request: demo_read_only');

select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select is(pg_temp.error_of($$select public.ops_robot_camera_request('92000000-0000-4000-8000-000000000001', 'thermal')$$),
  '22023 invalid_input / kind', 'request: an unknown kind');
select is(pg_temp.error_of($$select public.ops_robot_camera_request('92000000-0000-4000-8000-000000000001', 'pano360')$$),
  '22023 invalid_input / camera', 'request: 360° while the robot reports none');
insert into ids select 'q1', public.ops_robot_camera_request('92000000-0000-4000-8000-000000000001', 'front');
select is((select row(status, kind, requested_by)::text from public.robot_camera_request where id = pg_temp.id('q1')),
  row('pending', 'front', 'a0000000-0000-4000-8000-000000000005'::uuid)::text, 'request: ops ask; pending');
select is((select count(*)::int from public.audit_event where action = 'robot.camera_requested'
  and details ->> 'request_id' = pg_temp.id('q1')::text), 1, 'request: audited');
select is(pg_temp.error_of($$select public.ops_robot_camera_request('92000000-0000-4000-8000-000000000001', 'front')$$),
  '22023 invalid_input / too_soon', 'request: a second within 10 s is too_soon');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000003');
select is(pg_temp.error_of($$select public.ops_robot_camera_request('92000000-0000-4000-8000-000000000001', 'front')$$),
  '22023 invalid_input / too_soon', 'request: too_soon for anyone asking the same robot');

-- 11 s later field staff ask too; 61 s later the first one is past its time.
update public.robot_camera_request set requested_at = now() - interval '61 seconds' where id = pg_temp.id('q1');
insert into ids select 'q2', public.ops_robot_camera_request('92000000-0000-4000-8000-000000000001', 'front');
select is((select status from public.robot_camera_request where id = pg_temp.id('q1')), 'expired',
  'request: a pending one older than 60 s is written expired by the next');

-- robot_fetch_order hands the robot pending requests younger than 60 s.
select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
select is((select jsonb_agg(r ->> 'request_id') from jsonb_array_elements(public.robot_fetch_order() -> 'camera_requests') r),
  jsonb_build_array(pg_temp.id('q2')), 'fetch: camera_requests lists the young pending request only');
select is(public.robot_fetch_order() ->> 'snapshot_prefix',
  'b0000000-0000-4000-8000-000000000001/92000000-0000-4000-8000-000000000001/', 'fetch: the robot''s upload folder');
select is((public.robot_fetch_order() -> 'camera_requests' -> 0) - 'ts',
  jsonb_build_object('schema', 'orchados.robot/1', 'robot_id', '92000000-0000-4000-8000-000000000001',
    'request_id', pg_temp.id('q2'), 'kind', 'front'), 'fetch: a camera_request message, no requester');

update public.robot set active = false where id = '92000000-0000-4000-8000-000000000001';
update public.robot_camera_request set requested_at = now() - interval '20 seconds' where id = pg_temp.id('q2');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select is(pg_temp.error_of($$select public.ops_robot_camera_request('92000000-0000-4000-8000-000000000001', 'front')$$),
  '22023 invalid_input / robot', 'request: an inactive robot');
update public.robot set active = true where id = '92000000-0000-4000-8000-000000000001';

-- Upload: the robot into its own folder only -----------------------------------------

set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
select lives_ok(format($$insert into storage.objects (bucket_id, name, metadata)
  values ('robot-snapshots', %L, '{"size": 40000, "mimetype": "image/jpeg"}')$$, pg_temp.path('a')),
  'upload: the robot into <org>/<robot>/<sha256>.jpg');
select throws_ok(format($$insert into storage.objects (bucket_id, name)
  values ('robot-snapshots', %L)$$, 'b0000000-0000-4000-8000-000000000001/92000000-0000-4000-8000-000000000001/photo.jpg'),
  '42501', null, 'upload: a name that is not a sha256 is refused');
select throws_ok(format($$insert into storage.objects (bucket_id, name)
  values ('robot-snapshots', %L)$$, 'b0000000-0000-4000-8000-000000000001/92000000-0000-4000-8000-000000000099/'
  || pg_temp.sha('x') || '.jpg'), '42501', null, 'upload: not into another robot''s folder');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select throws_ok(format($$insert into storage.objects (bucket_id, name)
  values ('robot-snapshots', %L)$$, pg_temp.path('ops')), '42501', null, 'upload: ops may not upload');
select is_empty($$update storage.objects set metadata = '{"x": 1}' where bucket_id = 'robot-snapshots' returning id$$,
  'upload: no one changes an object');
reset role;
insert into storage.objects (bucket_id, name, metadata) values
  ('robot-snapshots', pg_temp.path('big'), '{"size": 600000, "mimetype": "image/jpeg"}'),
  ('robot-snapshots', pg_temp.path('pano'), '{"size": 3000000, "mimetype": "image/jpeg"}'),
  ('robot-snapshots', pg_temp.path('auto'), '{"size": 30000, "mimetype": "image/jpeg"}');

-- Report ------------------------------------------------------------------------------

select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
select is(pg_temp.error_of(format('select public.robot_report_snapshot(%L)', pg_temp.snapshot('missing', pg_temp.id('q2')))),
  '22023 invalid_input / object', 'report: no uploaded object');
select is(pg_temp.error_of(format('select public.robot_report_snapshot(%L)', pg_temp.snapshot('a', pg_temp.id('q2'), 39999))),
  '22023 invalid_input / object', 'report: the object''s size must be the reported one');
select is(pg_temp.error_of(format('select public.robot_report_snapshot(%L)', pg_temp.snapshot('big', pg_temp.id('q2'), 600000))),
  '22023 invalid_input / bytes', 'report: a front photo is at most 512 KB');
select is(pg_temp.error_of(format('select public.robot_report_snapshot(%L)', pg_temp.snapshot('pano', pg_temp.id('q2'), 3000000, 'pano360'))),
  '22023 invalid_input / kind', 'report: the photo''s kind must be the request''s');
select is(pg_temp.error_of(format('select public.robot_report_snapshot(%L)', pg_temp.snapshot('a', null))),
  '22023 invalid_input / snapshot', 'report: requested without a request');
select is(pg_temp.error_of(format('select public.robot_report_snapshot(%L)', pg_temp.snapshot('a', gen_random_uuid()))),
  'P0002 not_found', 'report: a request that is not this robot''s');
select is(pg_temp.error_of(format('select public.robot_report_snapshot(%L)',
  pg_temp.snapshot('a', pg_temp.id('q2')) || '{"sha256": "x"}')),
  '22023 invalid_input / snapshot', 'report: a bad sha256');
select lives_ok(format('select public.robot_report_snapshot(%L)', pg_temp.snapshot('a', pg_temp.id('q2'))),
  'report: the uploaded photo');
select lives_ok(format('select public.robot_report_snapshot(%L)', pg_temp.snapshot('a', pg_temp.id('q2'))),
  'report: a resend is harmless');
select is((select count(*)::int from public.robot_snapshot where id = md5('snap:a')::uuid), 1, 'report: one row');
select is((select row(status, snapshot_id)::text from public.robot_camera_request where id = pg_temp.id('q2')),
  row('done', md5('snap:a')::uuid)::text, 'report: the request is done with the photo');
select lives_ok(format('select public.robot_report_snapshot(%L)', pg_temp.snapshot('auto', null, 30000, 'front', 'self_paused')),
  'report: a photo the robot took itself (self_paused)');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
select is(pg_temp.error_of(format('select public.robot_report_snapshot(%L)', pg_temp.snapshot('auto', null, 30000, 'front', 'error'))),
  '42501 forbidden', 'report: only a robot reports');

-- camera_result ---------------------------------------------------------------------

update public.robot_camera_request set requested_at = now() - interval '20 seconds';
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
insert into ids select 'q3', public.ops_robot_camera_request('92000000-0000-4000-8000-000000000001', 'front');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
select is(pg_temp.error_of(format('select public.robot_report_camera_result(%L)',
  pg_temp.msg(jsonb_build_object('request_id', pg_temp.id('q3'), 'ok', true, 'message', '')))),
  '22023 invalid_input / camera_result', 'camera_result: only failures');
select lives_ok(format('select public.robot_report_camera_result(%L)',
  pg_temp.msg(jsonb_build_object('request_id', pg_temp.id('q3'), 'ok', false, 'message', 'camera_busy'))),
  'camera_result: a failure');
select lives_ok(format('select public.robot_report_camera_result(%L)',
  pg_temp.msg(jsonb_build_object('request_id', pg_temp.id('q2'), 'ok', false, 'message', 'upload_failed'))),
  'camera_result: to an answered request, harmless');
select is((select string_agg(status || ':' || coalesce(message, '-'), ',' order by requested_at)
  from public.robot_camera_request where id in (pg_temp.id('q2'), pg_temp.id('q3'))),
  'done:-,failed:camera_busy', 'camera_result: the failed one keeps the code; the done one stays done');

-- Reading: ops and field staff of the org only --------------------------------------

set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select is((select count(*)::int from public.robot_snapshot), 2, 'read: ops see the photos');
select is((select count(*)::int from storage.objects where bucket_id = 'robot-snapshots'), 4, 'read: ops see the objects');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000003');
select is((select count(*)::int from public.robot_snapshot), 2, 'read: field staff see the photos');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.robot_snapshot) + (select count(*)::int from public.robot_camera_request)
  + (select count(*)::int from storage.objects where bucket_id = 'robot-snapshots'), 0,
  'read: the owner sees no photo, request or object');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000002');
select is((select count(*)::int from public.robot_snapshot)
  + (select count(*)::int from storage.objects where bucket_id = 'robot-snapshots'), 0, 'read: a viewer sees nothing');
select pg_temp.as_user('e9900000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.robot_snapshot)
  + (select count(*)::int from storage.objects where bucket_id = 'robot-snapshots'), 0, 'read: another org''s ops see nothing');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select throws_ok($$update public.robot_snapshot set reason = 'error'$$, '42501', null, 'read: no direct writes');
reset role;
select is(pg_temp.error_of($$delete from public.robot_snapshot where id = md5('snap:a')::uuid$$),
  '42501 robot_snapshot is append-only', 'append-only: a young photo is not deleted');

-- Live view --------------------------------------------------------------------------

select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select is(pg_temp.error_of($$select public.ops_robot_video_open('92000000-0000-4000-8000-000000000001')$$),
  '22023 invalid_input / live', 'video: not while the robot reports no live view');
update public.robot_state set state = '{"camera": {"front": true, "live": true, "pano360": false}}'
where robot_id = '92000000-0000-4000-8000-000000000001';
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
select is(pg_temp.error_of($$select public.ops_robot_video_open('92000000-0000-4000-8000-000000000001')$$),
  'P0002 not_found', 'video: the owner does not find the robot');
select pg_temp.as_user('e9900000-0000-4000-8000-000000000001');
select is(pg_temp.error_of($$select public.ops_robot_video_open('92000000-0000-4000-8000-000000000001')$$),
  'P0002 not_found', 'video: ops of another org do not find the robot');
select pg_temp.as_demo();
select is(pg_temp.error_of($$select public.ops_robot_video_open('92000000-0000-4000-8000-000000000001')$$),
  '42501 demo_read_only', 'video: demo_read_only');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
insert into ids select 'v1', (public.ops_robot_video_open('92000000-0000-4000-8000-000000000001') ->> 'session_id')::uuid;
select is((select expires_at - opened_at from public.robot_video_session where id = pg_temp.id('v1')),
  interval '5 minutes', 'video: a session of 5 minutes');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000003');
insert into ids select 'v2', (public.ops_robot_video_open('92000000-0000-4000-8000-000000000001') ->> 'session_id')::uuid;
select is((select close_reason from public.robot_video_session where id = pg_temp.id('v1')), 'replaced',
  'video: field staff open one; the open session is replaced');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select is(pg_temp.error_of(format($$select public.ops_robot_video_signal(%L, 'offer', '{"sdp": "v=0"}')$$, pg_temp.id('v1'))),
  'P0001 invalid_status', 'video: no signal to a replaced session');
select is(pg_temp.error_of(format($$select public.ops_robot_video_signal(%L, 'offer', '{"sdp": "v=0"}')$$, pg_temp.id('v2'))),
  'P0002 not_found', 'video: only the opener signals');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000003');
select lives_ok(format($$select public.ops_robot_video_signal(%L, 'offer', '{"sdp": "v=0"}')$$, pg_temp.id('v2')),
  'video: the opener sends the offer');
select is(pg_temp.error_of(format($$select public.ops_robot_video_signal(%L, 'answer', '{"sdp": "v=0"}')$$, pg_temp.id('v2'))),
  '22023 invalid_input / type', 'video: the answer is the robot''s');
select is(pg_temp.error_of(format($$select public.ops_robot_video_signal(%L, 'offer', %L)$$, pg_temp.id('v2'),
  jsonb_build_object('sdp', repeat('x', 16385)))), '22023 invalid_input / sdp', 'video: an offer of at most 16 KB');
-- Extension: 5 minutes each, at most 30 from the opening.
select ok((select public.ops_robot_video_extend(pg_temp.id('v2')) = opened_at + interval '10 minutes'
  from public.robot_video_session where id = pg_temp.id('v2')), 'video: extended by 5 minutes');
select ok((select max(x) from (select public.ops_robot_video_extend(pg_temp.id('v2')) x from generate_series(1, 8)) e)
  = (select opened_at + interval '30 minutes' from public.robot_video_session where id = pg_temp.id('v2')),
  'video: never past 30 minutes');
-- The robot asks for its own open session (robot-video ice).
select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
select is(public.robot_video_session(pg_temp.id('v2')) ->> 'session_id', pg_temp.id('v2')::text,
  'video: the robot reads its open session');
select is(pg_temp.error_of(format('select public.robot_video_session(%L)', pg_temp.id('v1'))),
  'P0001 invalid_status', 'video: the robot is told a replaced session is over');
-- Past its time: no signal; closing records it as expired.
update public.robot_video_session set opened_at = now() - interval '40 minutes',
  expires_at = now() - interval '11 minutes' where id = pg_temp.id('v2');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000003');
select is(pg_temp.error_of(format($$select public.ops_robot_video_signal(%L, 'ice', '{"candidate": {"candidate": "c"}}')$$,
  pg_temp.id('v2'))), 'P0001 invalid_status', 'video: no signal to an expired session');
select lives_ok(format('select public.ops_robot_video_close(%L)', pg_temp.id('v2')), 'video: the opener closes it');
select is((select details from public.audit_event where action = 'robot.video_closed'
  and details ->> 'session_id' = pg_temp.id('v2')::text),
  jsonb_build_object('session_id', pg_temp.id('v2'), 'reason', 'expired', 'duration_s', 1740),
  'video: the close is audited with the session''s length');
select is((select row(actor_user_id, actor_role)::text from public.audit_event where action = 'robot.video_closed'
  and details ->> 'session_id' = pg_temp.id('v2')::text), row(null::uuid, 'system')::text,
  'video: an expiry is the system''s, whoever notices it');
select is((select row(actor_user_id, actor_role, details)::text from public.audit_event where action = 'robot.video_closed'
  and details ->> 'session_id' = pg_temp.id('v1')::text),
  row('a0000000-0000-4000-8000-000000000005'::uuid, 'ops', jsonb_build_object('session_id', pg_temp.id('v1'),
    'reason', 'replaced', 'duration_s', 0, 'replaced_by', 'a0000000-0000-4000-8000-000000000003'))::text,
  'video: a replaced session is audited under its opener, naming the new opener');
-- Nobody closes it (tab gone): the robot-video-expire job does, as expired.
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
insert into ids select 'v3', (public.ops_robot_video_open('92000000-0000-4000-8000-000000000001') ->> 'session_id')::uuid;
update public.robot_video_session set opened_at = now() - interval '10 minutes',
  expires_at = now() - interval '5 minutes' where id = pg_temp.id('v3');
select is(private.close_expired_robot_video_sessions(), 1, 'video: the expiry job closes the expired session');
select is((select row(x.close_reason, a.actor_role, a.details ->> 'duration_s')::text
  from public.robot_video_session x join public.audit_event a on a.action = 'robot.video_closed'
    and a.details ->> 'session_id' = x.id::text where x.id = pg_temp.id('v3')),
  row('expired', 'system', '300')::text, 'video: expired by the job, audited by the system with its length');
-- The browser's timer closes it as expired (its clock may be a little ahead).
insert into ids select 'v4', (public.ops_robot_video_open('92000000-0000-4000-8000-000000000001') ->> 'session_id')::uuid;
select lives_ok(format($$select public.ops_robot_video_close(%L, 'expired')$$, pg_temp.id('v4')),
  'video: the opener''s browser closes the session at its end');
select is((select close_reason from public.robot_video_session where id = pg_temp.id('v4')), 'expired',
  'video: closed by the browser timer as expired');

-- Retention ---------------------------------------------------------------------------

reset role;
-- Age a row past the append-only guard (as replication would).
set local session_replication_role = replica;
update public.robot_snapshot set received_at = now() - interval '31 days' where id = md5('snap:auto')::uuid;
set local session_replication_role = origin;
-- An orphan object past 30 days (its report never landed: 'big' was refused),
-- a young orphan ('pano') and an old object a young row still uses ('a').
update storage.objects set created_at = now() - interval '32 days'
where bucket_id = 'robot-snapshots' and name in (pg_temp.path('big'), pg_temp.path('a'));
set local role service_role;
select is((select array_agg(row(id, storage_path, remove_object)::text) from public.robot_snapshot_purge_due(10)),
  array[row(null::uuid, pg_temp.path('big'), true)::text, row(md5('snap:auto')::uuid, pg_temp.path('auto'), true)::text],
  'retention: photos past 30 days and orphan objects past 30 days are due; young or referenced objects are not');
select is(public.robot_snapshot_purge_done(array[md5('snap:auto')::uuid, md5('snap:a')::uuid]), 1,
  'retention: the due row goes, a young one stays');
reset role;
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select throws_ok($$select * from public.robot_snapshot_purge_due(10)$$, '42501', null,
  'retention: staff may not call the purge');
reset role;

select * from finish();
rollback;
