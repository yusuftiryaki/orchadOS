-- Robot field readiness (docs/veri-modeli.md "Robot köprüsü";
-- docs/superpowers/specs/2026-12-03-robot-saha-hazirligi-design.md §1, §3, §4):
-- keep-out names in private.robot_site, the coverage timeout in
-- private.robot_try_coverage, private.retry_robot_coverage and its pg_cron
-- job, ops_service_coverage's coverage_retry_pending, public.ops_robot_account, ops_find_user_id never returning a robot.
-- Seed: org b0..01, owner a0..01, field_staff a0..03, ops a0..05, robot user
-- a0..07 (robot 92..01, MARABA-I sim), weed_mowing 91500000-..01. The file
-- builds its own parcels (as postgres): P1, an exact 20 x 10 m rectangle in
-- UTM 37N (EPSG:32637) with a scheduled weed_mowing request; P2, zones only.
-- private.compute_mission_coverage is swapped inside the transaction for a
-- wrapper that fails on demand (pgtap90.compute: cancel = query_canceled,
-- fail = XX000, else the real computation). One transaction.
begin;
create extension if not exists pgtap with schema extensions;
select plan(44);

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

create function pg_temp.ll(p_e0 double precision, p_x double precision, p_y double precision)
returns extensions.geometry language sql immutable
as $$ select extensions.st_transform(extensions.st_setsrid(extensions.st_makepoint(p_e0 + p_x, 4102800 + p_y), 32637), 4326) $$;
create function pg_temp.rect(p_e0 double precision, p_x double precision, p_y double precision, p_w double precision,
  p_h double precision)
returns extensions.geometry language sql immutable
as $$ select extensions.st_transform(extensions.st_makeenvelope(p_e0 + p_x, 4102800 + p_y, p_e0 + p_x + p_w,
  4102800 + p_y + p_h, 32637), 4326) $$;

-- One strip along x at y = 0.5, points 0.5 m and 1 s apart, mowing.
create function pg_temp.pts(p_e0 double precision) returns jsonb language sql immutable
as $$
  select jsonb_agg(jsonb_build_array(1000 + i, round(extensions.st_y(g)::numeric, 9),
    round(extensions.st_x(g)::numeric, 9), true) order by i)
  from generate_series(0, 40) i
  cross join lateral (select pg_temp.ll(p_e0, i * 0.5, 0.5) as g) x;
$$;
create function pg_temp.msg(p_body jsonb) returns jsonb language sql stable
as $$ select jsonb_build_object('schema', 'orchados.robot/1', 'robot_id', '11111111-1111-4111-8111-111111111111',
  'ts', '2026-12-03T08:00:00Z') || p_body $$;

-- Dispatch (ops) and ack with work_width_m 1.0 (robot): the mission id.
create function pg_temp.start() returns uuid language plpgsql
as $$
declare
  v uuid;
begin
  perform pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
  v := public.ops_dispatch_robot_mission(pg_temp.id('r1'), '92000000-0000-4000-8000-000000000001');
  perform pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
  perform public.robot_ack_order(pg_temp.msg(jsonb_build_object('order_id', v, 'accepted', true,
    'work_width_m', 1.0, 'agent_version', '0.1.0')));
  return v;
end;
$$;
-- The robot sends one chunk and finishes as done with last_chunk_seq 0.
create function pg_temp.mow(p_order uuid) returns void language plpgsql
as $$
begin
  perform pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
  perform public.robot_append_track(pg_temp.msg(jsonb_build_object('order_id', p_order, 'chunk_seq', 0,
    'points', pg_temp.pts(357000))));
  perform public.robot_finish_order(pg_temp.msg(jsonb_build_object('order_id', p_order, 'outcome', 'done',
    'last_chunk_seq', 0, 'message', '')));
end;
$$;
create function pg_temp.failures(p_k text) returns jsonb language sql stable
as $$ select coalesce(jsonb_agg(payload order by id), '[]') from public.robot_mission_event
  where mission_id = pg_temp.id(p_k) and kind = 'coverage_failed' $$;
create function pg_temp.covered(p_k text) returns integer language sql stable
as $$ select count(*)::int from public.robot_mission_coverage where mission_id = pg_temp.id(p_k) $$;
-- What ops see of the request's last done mission: coverage_failed and
-- coverage_retry_pending, as 'failed/pending' (t or f).
create function pg_temp.coverage_flags() returns text language plpgsql
as $$
declare
  v text;
begin
  perform pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
  select format('%s/%s', c.coverage_failed, c.coverage_retry_pending) into v
  from public.ops_service_coverage(pg_temp.id('r1')) c;
  perform set_config('request.jwt.claims', '', true);
  return v;
end;
$$;
grant execute on all functions in schema pg_temp to authenticated;

-- ---------------------------------------------------------------------------
-- Fixture (postgres)
-- ---------------------------------------------------------------------------

insert into ids values
  ('p1', 'e9000000-0000-4000-8000-0000000000a1'), ('p2', 'e9000000-0000-4000-8000-0000000000a2'),
  ('ses1', 'e9000000-0000-4000-8000-0000000000e1'), ('r1', 'e9000000-0000-4000-8000-0000000000f1');
insert into public.parcel (id, org_id, name) values
  (pg_temp.id('p1'), 'b0000000-0000-4000-8000-000000000001', 'Bahçe 90a'),
  (pg_temp.id('p2'), 'b0000000-0000-4000-8000-000000000001', 'Bahçe 90b');
insert into public.parcel_access (org_id, parcel_id, user_id, role) values
  ('b0000000-0000-4000-8000-000000000001', pg_temp.id('p1'), 'a0000000-0000-4000-8000-000000000001', 'owner');
insert into public.boundary (org_id, parcel_id, version, geom, source, owner_approved_at, owner_approved_by) values
  ('b0000000-0000-4000-8000-000000000001', pg_temp.id('p1'), 1, pg_temp.rect(357000, 0, 0, 20, 10), 'field_survey',
   now(), 'a0000000-0000-4000-8000-000000000001');
insert into public.session (id, org_id, parcel_id, kind, performer, status, planned_date) values
  (pg_temp.id('ses1'), 'b0000000-0000-4000-8000-000000000001', pg_temp.id('p1'), 'mowing', 'robot', 'planned',
   private.istanbul_today() + 1);
insert into public.service_request (id, org_id, parcel_id, service_type_id, number, status, season_year,
  terms_version, area_m2, area_source, scheduled_date, quote_total_kurus, session_id) values
  (pg_temp.id('r1'), 'b0000000-0000-4000-8000-000000000001', pg_temp.id('p1'),
   '91500000-0000-4000-8000-000000000001', 'H-2026-900001', 'scheduled', 2026, 'test', 200, 'boundary',
   private.istanbul_today() + 1, 100000, pg_temp.id('ses1'));

-- ---------------------------------------------------------------------------
-- 1. Keep-out names: never the zone's name
-- ---------------------------------------------------------------------------

insert into public.zone (id, org_id, parcel_id, kind, name, geom) values
  ('e9000000-0000-4000-8000-000000000301', 'b0000000-0000-4000-8000-000000000001', pg_temp.id('p2'), 'no_go',
   'Ahmet kuyusu', pg_temp.rect(357100, 2, 2, 2, 2)),
  ('e9000001-0000-4000-8000-000000000302', 'b0000000-0000-4000-8000-000000000001', pg_temp.id('p2'), 'no_go',
   'İki parça', extensions.st_multi(extensions.st_union(pg_temp.rect(357100, 6, 2, 2, 2),
     pg_temp.rect(357100, 10, 2, 2, 2))));
select ok(position('Ahmet' in private.robot_site(pg_temp.id('p2'), 'A', 0.5)::text) = 0
  and position('parça' in private.robot_site(pg_temp.id('p2'), 'A', 0.5)::text) = 0,
  'site_has_no_zone_name: no keep-out name reaches the robot');
select is(
  (select jsonb_agg(f -> 'properties' order by o)
   from jsonb_array_elements(private.robot_site(pg_temp.id('p2'), 'A', 0.5) -> 'features') with ordinality x(f, o)
   where f -> 'properties' ->> 'kind' = 'keepout'),
  '[{"kind": "keepout", "name": "Z-e9000000"}, {"kind": "keepout", "name": "Z-e9000001"},
    {"kind": "keepout", "name": "Z-e9000001 (Z-e9000001.2)"}]'::jsonb,
  'keepout_named_by_id: Z-<first 8 of the id>; a second part keeps the (Z-<id>.<part>) form');

-- ---------------------------------------------------------------------------
-- The coverage computation, failing on demand
-- ---------------------------------------------------------------------------

alter function private.compute_mission_coverage(uuid, real) rename to pgtap90_compute_real;
create function private.compute_mission_coverage(p_mission_id uuid, p_max_gap_s real default 5)
returns uuid language plpgsql security definer set search_path = ''
as $$
begin
  if current_setting('pgtap90.compute', true) = 'cancel' then
    raise exception 'canceling statement due to statement timeout' using errcode = 'query_canceled';
  elsif current_setting('pgtap90.compute', true) = 'fail' then
    raise exception 'forced coverage failure' using errcode = 'XX000';
  end if;
  return private.pgtap90_compute_real(p_mission_id, p_max_gap_s);
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. A timeout does not fail the robot's result
-- ---------------------------------------------------------------------------

select set_config('pgtap90.compute', 'cancel', true);
insert into ids values ('m_cancel', pg_temp.start());
reset role;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
set local role authenticated;
select lives_ok(format('select pg_temp.mow(%L)', pg_temp.id('m_cancel')),
  'finish_survives_coverage_timeout: the chunk and the result succeed');
reset role;
select is((select status from public.robot_mission where id = pg_temp.id('m_cancel')),
  'done'::public.robot_mission_status, 'coverage timeout: the mission is closed as done');
select is(pg_temp.covered('m_cancel'), 0, 'coverage timeout: no coverage row');
select is(pg_temp.failures('m_cancel'), '[{"sqlstate": "57014", "method_version": "coverage-v1"}]'::jsonb,
  'coverage timeout: a coverage_failed event with SQLSTATE 57014');
select is(pg_temp.coverage_flags(), 't/t',
  'ops_service_coverage: a timed-out computation is pending a retry');

-- A mission whose computation fails otherwise (XX000) is not retried.
select set_config('pgtap90.compute', 'fail', true);
insert into ids values ('m_other', pg_temp.start());
select pg_temp.mow(pg_temp.id('m_other'));
reset role;
select is(pg_temp.failures('m_other'), '[{"sqlstate": "XX000", "method_version": "coverage-v1"}]'::jsonb,
  'another failure: its own SQLSTATE');
select is(pg_temp.coverage_flags(), 't/f',
  'ops_service_coverage: a failure other than 57014 is not pending a retry');

-- An incomplete track (chunk 1 missing) whose try timed out (the wrapper
-- fails before compute's own check): the real compute would return null, so
-- the retry leaves it alone.
select set_config('pgtap90.compute', 'cancel', true);
insert into ids values ('m_inc', pg_temp.start());
select public.robot_append_track(pg_temp.msg(jsonb_build_object('order_id', pg_temp.id('m_inc'), 'chunk_seq', 0,
  'points', pg_temp.pts(357000))));
select public.robot_finish_order(pg_temp.msg(jsonb_build_object('order_id', pg_temp.id('m_inc'), 'outcome', 'done',
  'last_chunk_seq', 1, 'message', '')));
reset role;
select set_config('request.jwt.claims', '', true);
select is(pg_temp.coverage_flags(), 't/f',
  'ops_service_coverage: an incomplete track is not pending a retry');

-- ---------------------------------------------------------------------------
-- 3. The retry
-- ---------------------------------------------------------------------------

select is((select schedule from cron.job where jobname = 'robot-coverage-retry'), '*/10 * * * *',
  'robot-coverage-retry every 10 minutes');
select is((select command from cron.job where jobname = 'robot-coverage-retry'),
  'select private.retry_robot_coverage()', 'robot-coverage-retry runs private.retry_robot_coverage');
select is((select username from cron.job where jobname = 'robot-coverage-retry'), 'postgres',
  'robot-coverage-retry runs as postgres (no statement timeout)');
select ok(not has_function_privilege('authenticated', 'private.retry_robot_coverage()', 'EXECUTE'),
  'retry_robot_coverage is private');

select set_config('pgtap90.compute', 'real', true);
select is(private.retry_robot_coverage(), 1, 'retry: the complete timed-out mission');
select is(pg_temp.covered('m_cancel'), 1, 'retry_computes_after_timeout: the coverage row exists');
select is(pg_temp.failures('m_cancel'), '[{"sqlstate": "57014", "method_version": "coverage-v1"}]'::jsonb,
  'retry success: no new failure event');
select is(pg_temp.covered('m_other'), 0, 'retry: a failure other than 57014 is not retried');
select is(pg_temp.failures('m_other'), '[{"sqlstate": "XX000", "method_version": "coverage-v1"}]'::jsonb,
  'retry: nothing written for a failure other than 57014');
select is(pg_temp.covered('m_inc'), 0, 'retry: an incomplete track is not retried');
select is(pg_temp.failures('m_inc'), '[{"sqlstate": "57014", "method_version": "coverage-v1"}]'::jsonb,
  'retry: nothing written for an incomplete track');
select is(private.retry_robot_coverage(), 0, 'retry_runs_once: a second run retries nothing');

-- ---------------------------------------------------------------------------
-- 4. A retry that fails too: marked, never picked again
-- ---------------------------------------------------------------------------

select set_config('pgtap90.compute', 'cancel', true);
insert into ids values ('m_twice', pg_temp.start());
select pg_temp.mow(pg_temp.id('m_twice'));
reset role;
select set_config('request.jwt.claims', '', true);
select set_config('pgtap90.compute', 'fail', true);
select is(private.retry_robot_coverage(), 1, 'retry failure: the mission was retried');
select is(pg_temp.covered('m_twice'), 0, 'retry failure: no coverage row');
select is(pg_temp.failures('m_twice'),
  '[{"sqlstate": "57014", "method_version": "coverage-v1"},
    {"sqlstate": "XX000", "method_version": "coverage-v1", "retry": true}]'::jsonb,
  'retry failure: a coverage_failed event marked retry');
select set_config('pgtap90.compute', 'real', true);
select is(private.retry_robot_coverage(), 0, 'retry_runs_once: a failed retry is not picked again');
select is(pg_temp.covered('m_twice'), 0, 'retry_runs_once: still no coverage, even once it would work');
select is(jsonb_array_length(pg_temp.failures('m_twice')), 2, 'retry_runs_once: no third failure event');
select is(pg_temp.coverage_flags(), 't/f',
  'ops_service_coverage: a failed retry is no longer pending');

-- A retry that is cancelled too (an operator's pg_cancel_backend) is a marked
-- failure as well.
select set_config('pgtap90.compute', 'cancel', true);
insert into ids values ('m_cancel2', pg_temp.start());
select pg_temp.mow(pg_temp.id('m_cancel2'));
reset role;
select set_config('request.jwt.claims', '', true);
select is(pg_temp.coverage_flags(), 't/t', 'ops_service_coverage: pending before the retry');
select is(private.retry_robot_coverage(), 1, 'retry: the next timed-out mission');
select is(pg_temp.failures('m_cancel2'),
  '[{"sqlstate": "57014", "method_version": "coverage-v1"},
    {"sqlstate": "57014", "method_version": "coverage-v1", "retry": true}]'::jsonb,
  'retry: a cancel of the retry itself is a marked failure');
select set_config('pgtap90.compute', 'real', true);
select is(private.retry_robot_coverage(), 0, 'retry: and it is not picked again');

-- ---------------------------------------------------------------------------
-- 5. ops_robot_account
-- ---------------------------------------------------------------------------

insert into public.org (id, name) values ('e9000000-0000-4000-8000-0000000000aa', 'Org 90');
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_app_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', 'e9000000-0000-4000-8000-000000000203', 'authenticated',
  'authenticated', 'ops-90@example.com', '', '{"provider": "email"}', now(), now());
insert into public.membership (org_id, user_id, role)
values ('e9000000-0000-4000-8000-0000000000aa', 'e9000000-0000-4000-8000-000000000203', 'ops');

select ok(
  has_function_privilege('authenticated', 'public.ops_robot_account(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.ops_robot_account(uuid)', 'EXECUTE')
  and not has_function_privilege('service_role', 'public.ops_robot_account(uuid)', 'EXECUTE'),
  'ops_robot_account: authenticated only');

select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
select is(public.ops_robot_account('92000000-0000-4000-8000-000000000001'), 'a0000000-0000-4000-8000-000000000007'::uuid,
  'ops_robot_account: the robot''s Auth user for ops of its org');
select is(pg_temp.error_of($$select public.ops_robot_account('92000000-0000-4000-8000-0000000000ff')$$),
  'P0002 not_found', 'ops_robot_account: an unknown robot');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000003');
select is(pg_temp.error_of($$select public.ops_robot_account('92000000-0000-4000-8000-000000000001')$$),
  '42501 forbidden', 'ops_robot_account: field staff may not');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
select is(pg_temp.error_of($$select public.ops_robot_account('92000000-0000-4000-8000-000000000001')$$),
  '42501 forbidden', 'ops_robot_account: the owner may not');
select pg_temp.as_user('e9000000-0000-4000-8000-000000000203');
select is(pg_temp.error_of($$select public.ops_robot_account('92000000-0000-4000-8000-000000000001')$$),
  '42501 forbidden', 'ops_robot_account: ops of another org may not');
reset role;
select set_config('request.jwt.claims', json_build_object('sub', 'a0000000-0000-4000-8000-000000000005',
  'role', 'authenticated', 'app_metadata', json_build_object('demo', true))::text, true);
set local role authenticated;
select is(pg_temp.error_of($$select public.ops_robot_account('92000000-0000-4000-8000-000000000001')$$),
  '42501 demo_read_only', 'ops_robot_account: demo_read_only');
reset role;

select is(
  (select jsonb_agg(row(org_id, actor_user_id, actor_role, entity_type, entity_id, details)::text)
   from public.audit_event where action = 'robot.password_reset'),
  jsonb_build_array(row('b0000000-0000-4000-8000-000000000001'::uuid, 'a0000000-0000-4000-8000-000000000005'::uuid,
    'ops', 'robot', '92000000-0000-4000-8000-000000000001'::uuid, '{}'::jsonb)::text),
  'ops_robot_account: one audit row (robot.password_reset, actor ops), no personal data');

-- ops_find_user_id never returns a robot account: the seed robot's user
-- (registered as a robot) nor an account made for one (app_metadata.robot,
-- not yet registered), while another account is still found.
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, created_at, updated_at)
values
  ('e9000000-0000-4000-8000-0000000000b1', '00000000-0000-0000-0000-000000000000', 'authenticated',
   'authenticated', 'robot-pgtap90@robots.orchados.invalid', '{"robot": true}', now(), now()),
  ('e9000000-0000-4000-8000-0000000000b2', '00000000-0000-0000-0000-000000000000', 'authenticated',
   'authenticated', 'person-pgtap90@example.test', '{}', now(), now());
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
select is(public.ops_find_user_id('b0000000-0000-4000-8000-000000000001', 'robot@example.com'), null,
  'ops_find_user_id: not the Auth user of a registered robot');
select is(public.ops_find_user_id('b0000000-0000-4000-8000-000000000001', 'robot-pgtap90@robots.orchados.invalid'), null,
  'ops_find_user_id: not an account made for a robot');
select is(public.ops_find_user_id('b0000000-0000-4000-8000-000000000001', 'person-pgtap90@example.test'),
  'e9000000-0000-4000-8000-0000000000b2'::uuid, 'ops_find_user_id: other accounts are still found');
reset role;

select * from finish();
rollback;
