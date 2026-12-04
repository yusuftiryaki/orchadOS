-- İP17 single-tree 3D (docs/superpowers/specs/2026-12-04-tek-agac-design.md §3.2):
-- the tree clouds file follows the world cloud's rules exactly. Parcel readers
-- read and sign the one of a published visit, while its registration run (if
-- any) is the session's accepted run; staff read all; strangers nothing.
-- A shareholder (second owner) reads as the owner, a demo visitor only its demo
-- org's file, a hidden (T20) file is out of every parcel reader's reach, and
-- of two rows of one visit and run the newest by created_at is the one to read.
-- Seed: org b0..01, owner a0..01 and viewer a0..02 of parcel c0..01,
-- field_staff a0..03, expert a0..04, ops a0..05. One transaction.
begin;
create extension if not exists pgtap with schema extensions;
select plan(26);

select testing.reset_to_seed();

create function pg_temp.as_user(p_id text) returns void language sql
as $$ select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true) $$;
create function pg_temp.as_demo(p_id text) returns void language sql
as $$ select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated',
       'app_metadata', json_build_object('demo', true))::text, true) $$;
grant execute on all functions in schema pg_temp to authenticated;

-- Fixtures (as postgres) -----------------------------------------------------------------

-- A published and an unpublished scan, and a second published scan with two
-- registration runs: one accepted, one still recording.
insert into public.session (id, org_id, parcel_id, kind, status, started_at)
values ('79100000-0000-4000-8000-000000000010', 'b0000000-0000-4000-8000-000000000001',
        'c0000000-0000-4000-8000-000000000001', 'periodic_scan', 'published', '2026-11-01 07:00:00+00'),
       ('79100000-0000-4000-8000-000000000011', 'b0000000-0000-4000-8000-000000000001',
        'c0000000-0000-4000-8000-000000000001', 'periodic_scan', 'in_review', '2026-11-02 07:00:00+00'),
       ('79100000-0000-4000-8000-000000000012', 'b0000000-0000-4000-8000-000000000001',
        'c0000000-0000-4000-8000-000000000001', 'periodic_scan', 'published', '2026-11-03 07:00:00+00');

insert into public.lidar_registration (id, run_id, org_id, parcel_id, session_id, method, method_version,
                                       params_hash, ppk_status, auto_verdict, status)
values ('79100000-0000-4000-8000-0000000000e1', '79100000-0000-4000-8000-0000000000f1',
        'b0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001',
        '79100000-0000-4000-8000-000000000012', 'fake+gtsam_ppk', '0.1.0', 'ph1', 'ppk', 'accepted_auto',
        'accepted'),
       ('79100000-0000-4000-8000-0000000000e2', '79100000-0000-4000-8000-0000000000f2',
        'b0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001',
        '79100000-0000-4000-8000-000000000012', 'fake+gtsam_ppk', '0.1.0', 'ph2', 'ppk', 'accepted_auto',
        'recording');

-- 31 tree clouds of the published scan, 32 the raw point cloud, 33 tree clouds of
-- the unpublished scan, 34 and 35 tree clouds of the accepted and the recording run.
insert into public.asset (id, org_id, parcel_id, session_id, kind, uri, content_hash, mime_type, pipeline,
                          pipeline_version, position, position_uncertainty_m, pose)
select ('79100000-0000-4000-8000-0000000000' || n)::uuid, 'b0000000-0000-4000-8000-000000000001',
       'c0000000-0000-4000-8000-000000000001', s::uuid, k::public.asset_kind, 'storage://media/t' || n,
       encode(sha256(('t79-' || n)::bytea), 'hex'), 'application/vnd.orchados.tree-clouds', 'orchados-pipeline',
       '0.1.0', 'SRID=4326;POINT(37.38 37.07)', 0.1,
       jsonb_strip_nulls(jsonb_build_object('schema', 'orchados.tree_clouds/1', 'tree_count', 14,
                                            'crs', 'local_enu', 'registration_id', r))
from (values ('31', 'tree_clouds', '79100000-0000-4000-8000-000000000010', null),
             ('32', 'point_cloud', '79100000-0000-4000-8000-000000000010', null),
             ('33', 'tree_clouds', '79100000-0000-4000-8000-000000000011', null),
             ('34', 'tree_clouds', '79100000-0000-4000-8000-000000000012', '79100000-0000-4000-8000-0000000000e1'),
             ('35', 'tree_clouds', '79100000-0000-4000-8000-000000000012', '79100000-0000-4000-8000-0000000000e2')
     ) v(n, k, s, r);

-- A shareholder: a second owner of the parcel.
insert into auth.users (instance_id, id, aud, role, email, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', '79100000-0000-4000-8000-0000000000a1',
        'authenticated', 'authenticated', 'shareholder-791@example.test', now(), now());
insert into public.parcel_access (org_id, parcel_id, user_id, role)
values ('b0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001',
        '79100000-0000-4000-8000-0000000000a1', 'owner');

-- Demo org: a published visit with its tree clouds (no registration run), and its visitor.
insert into public.org (id, name, kind) values ('79100000-0000-4000-8000-0000000000d0', 'pgTAP demo 79', 'other');
insert into public.parcel (id, org_id, name)
values ('79100000-0000-4000-8000-0000000000d1', '79100000-0000-4000-8000-0000000000d0', 'Demo 79');
insert into private.demo_org (org_id, enabled, loaded_at) values ('79100000-0000-4000-8000-0000000000d0', true, now());
insert into private.demo_parcel (parcel_id, org_id)
values ('79100000-0000-4000-8000-0000000000d1', '79100000-0000-4000-8000-0000000000d0');
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_change, phone_change,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', '79100000-0000-4000-8000-0000000000d9', 'authenticated',
        'authenticated', 'ziyaretci-79@demo.orchados.invalid', '', '', '', '{"demo": true}',
        '{"email_verified": true}', now(), now());
insert into public.parcel_access (org_id, parcel_id, user_id, role)
values ('79100000-0000-4000-8000-0000000000d0', '79100000-0000-4000-8000-0000000000d1',
        '79100000-0000-4000-8000-0000000000d9', 'owner');
insert into public.session (id, org_id, parcel_id, kind, status, started_at)
values ('79100000-0000-4000-8000-0000000000d4', '79100000-0000-4000-8000-0000000000d0',
        '79100000-0000-4000-8000-0000000000d1', 'periodic_scan', 'published', '2026-11-10 07:00:00+00');
insert into public.asset (id, org_id, parcel_id, session_id, kind, uri, content_hash, mime_type, pipeline,
                          pipeline_version, pose)
values ('79100000-0000-4000-8000-0000000000d8', '79100000-0000-4000-8000-0000000000d0',
        '79100000-0000-4000-8000-0000000000d1', '79100000-0000-4000-8000-0000000000d4', 'tree_clouds',
        'storage://media/t79-demo', encode(sha256('t79-demo'::bytea), 'hex'),
        'application/vnd.orchados.tree-clouds', 'orchados-pipeline', '0.1.0',
        '{"schema": "orchados.tree_clouds/1", "tree_count": 2, "crs": "local_enu"}');

create function pg_temp.signable(p_n text) returns boolean language sql
as $$
  select authz.parcel_reader_media_object('b0000000-0000-4000-8000-000000000001',
                                          'c0000000-0000-4000-8000-000000000001',
                                          encode(sha256(('t79-' || p_n)::bytea), 'hex'))
$$;
create function pg_temp.demo_signable(p_org text, p_parcel text, p_key text) returns boolean language sql
as $$ select authz.parcel_reader_media_object(p_org::uuid, p_parcel::uuid, encode(sha256(p_key::bytea), 'hex')) $$;
create function pg_temp.rows() returns text[] language sql
as $$ select coalesce(array_agg(right(id::text, 2) order by id), '{}') from public.asset
      where id::text like '79100000-%' $$;
grant execute on all functions in schema pg_temp to authenticated;

select ok('tree_clouds' = any(enum_range(null::public.asset_kind)::text[]), 'asset_kind has tree_clouds');

set local role authenticated;

-- Owner --------------------------------------------------------------------------------

select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
select is(pg_temp.rows(), array['31', '34'],
  'the owner reads the tree clouds of published visits of accepted (or no) runs, never the raw cloud');
select ok(pg_temp.signable('31'), 'the owner can sign the tree clouds file of a published visit');
select ok(not pg_temp.signable('32'), 'but not the raw point cloud file');
select ok(not pg_temp.signable('33'), 'nor the tree clouds of an unpublished visit');
select ok(pg_temp.signable('34'), 'the tree clouds of the accepted run are signable');
select ok(not pg_temp.signable('35'), 'those of a run still recording are not');
select is_empty($$ select pose ->> 'gps_time_ns' from public.asset where kind = 'tree_clouds' and pose ? 'gps_time_ns' $$,
  'the tree clouds row carries no capture time');

-- Shareholder --------------------------------------------------------------------------

select pg_temp.as_user('79100000-0000-4000-8000-0000000000a1');
select is(pg_temp.rows(), array['31', '34'], 'a shareholder reads the same rows as the owner');
select ok(pg_temp.signable('31') and not pg_temp.signable('35'),
  'and signs the same files (not those of a run still recording)');

-- Viewer -------------------------------------------------------------------------------

select pg_temp.as_user('a0000000-0000-4000-8000-000000000002');
select is(pg_temp.rows(), array['31', '34'], 'the viewer reads the same rows');
select ok(pg_temp.signable('31'), 'and signs the same file');

-- Staff --------------------------------------------------------------------------------

select pg_temp.as_user('a0000000-0000-4000-8000-000000000004');
select is(pg_temp.rows(), array['31', '32', '33', '34', '35'], 'the expert reads every cloud of the org');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select is(pg_temp.rows(), array['31', '32', '33', '34', '35'], 'so does ops');

-- Demo visitor -------------------------------------------------------------------------

select pg_temp.as_demo('79100000-0000-4000-8000-0000000000d9');
select results_eq($$ select id from public.asset where kind = 'tree_clouds' $$,
  array['79100000-0000-4000-8000-0000000000d8'::uuid], 'the demo visitor reads only its demo visit''s tree clouds');
select ok(pg_temp.demo_signable('79100000-0000-4000-8000-0000000000d0', '79100000-0000-4000-8000-0000000000d1', 't79-demo'),
  'and signs that file');
select ok(not pg_temp.demo_signable('b0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 't79-31'),
  'but not a tree clouds file of another org');

-- Hiding (T20) ------------------------------------------------------------------------

select pg_temp.as_user('a0000000-0000-4000-8000-000000000005'); -- drop the demo claim
reset role;
select results_eq($$ select kind from private.media_target('79100000-0000-4000-8000-000000000031') $$,
  array['tree_clouds'], 'ops can hide a tree clouds file');
select is_empty($$ select kind from private.media_target('79100000-0000-4000-8000-000000000032') $$,
  'the raw point cloud is not a portal medium');

-- 36: a second tree clouds file of the published visit (no run), hidden by ops.
insert into public.asset (id, org_id, parcel_id, session_id, kind, uri, content_hash, mime_type, pipeline,
                          pipeline_version, pose)
values ('79100000-0000-4000-8000-000000000036', 'b0000000-0000-4000-8000-000000000001',
        'c0000000-0000-4000-8000-000000000001', '79100000-0000-4000-8000-000000000010', 'tree_clouds',
        'storage://media/t36', encode(sha256('t79-36'::bytea), 'hex'), 'application/vnd.orchados.tree-clouds',
        'orchados-pipeline', '0.1.0', '{"schema": "orchados.tree_clouds/1", "tree_count": 14, "crs": "local_enu"}');
-- Hiding works on the media bucket's read policy (as for panoramas, 63_media_suppression).
create function pg_temp.obj(p_n text) returns text language sql immutable
as $$ select 'org/b0000000-0000-4000-8000-000000000001/parcel/c0000000-0000-4000-8000-000000000001/'
             || encode(sha256(('t79-' || p_n)::bytea), 'hex') $$;
create function pg_temp.files() returns text[] language sql
as $$ select coalesce(array_agg(right(name, 2) order by name), '{}') from storage.objects
      where name in (pg_temp.obj('31'), pg_temp.obj('36')) $$;
grant execute on all functions in schema pg_temp to authenticated;
insert into storage.objects (bucket_id, name) values ('media', pg_temp.obj('31')), ('media', pg_temp.obj('36'));
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select lives_ok($$ select public.ops_hide_media('79100000-0000-4000-8000-000000000036', 'kvkk_objection') $$,
  'ops hides a tree clouds file');
select is(pg_temp.rows(), array['31', '32', '33', '34', '35', '36'], 'ops still reads the hidden row');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
select is(pg_temp.rows(), array['31', '34'], 'the owner does not read the hidden row');
select is(pg_temp.files(), array[right(pg_temp.obj('31'), 2)],
  'nor sign its file (the visible one stays signable)');
select pg_temp.as_user('79100000-0000-4000-8000-0000000000a1');
select ok(not ('36' = any(pg_temp.rows())) and pg_temp.files() = array[right(pg_temp.obj('31'), 2)],
  'nor does the shareholder');

-- Newest row per visit and run ----------------------------------------------------------

-- A rerun of the tree stage on the same run uploads a new file and row (37, later
-- than 34); readers take the newest by created_at per (session, registration).
reset role;
insert into public.asset (id, org_id, parcel_id, session_id, kind, uri, content_hash, mime_type, pipeline,
                          pipeline_version, pose, created_at)
values ('79100000-0000-4000-8000-000000000037', 'b0000000-0000-4000-8000-000000000001',
        'c0000000-0000-4000-8000-000000000001', '79100000-0000-4000-8000-000000000012', 'tree_clouds',
        'storage://media/t37', encode(sha256('t79-37'::bytea), 'hex'), 'application/vnd.orchados.tree-clouds',
        'orchados-pipeline', '0.1.0',
        '{"schema": "orchados.tree_clouds/1", "tree_count": 14, "crs": "local_enu",
          "registration_id": "79100000-0000-4000-8000-0000000000e1"}',
        now() + interval '1 minute');
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
select results_eq($$
  select distinct on (session_id, pose ->> 'registration_id') right(id::text, 2)
  from public.asset where kind = 'tree_clouds'
  order by session_id, pose ->> 'registration_id', created_at desc, id desc $$,
  array['31', '37'], 'the newest tree clouds row of each visit and run is the one read');
reset role;

-- Another org's owner -------------------------------------------------------------------

insert into auth.users (instance_id, id, aud, role, email, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', '79100000-0000-4000-8000-000000000001',
        'authenticated', 'authenticated', 'stranger-791@example.test', now(), now());
set local role authenticated;
select pg_temp.as_user('79100000-0000-4000-8000-000000000001');
select is(pg_temp.rows(), '{}'::text[], 'a stranger reads nothing');

select * from finish();
rollback;
