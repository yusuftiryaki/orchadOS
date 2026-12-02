-- IP22 pruning link for the worker (docs/veri-modeli.md "Budama bağlantısı
-- (İP22)"): owners and ops create, list and revoke account-free links to a
-- parcel's current-season pruning advice; only the token's hash is stored; a
-- link dies with its creator's owner access, the parcel's read-only window, its
-- revocation or its expiry.
-- Seed: org b0..01, owner a0..01 and viewer a0..02 of parcel c0..01, ops a0..05.
-- The feature clock private.pruning_now() is pinned to 2 Dec 2026 12:00
-- Istanbul for this transaction (rolled back). One transaction.
begin;
create extension if not exists pgtap with schema extensions;
select plan(40);

select testing.reset_to_seed();

create or replace function private.pruning_now() returns timestamptz language sql stable set search_path = ''
as $$ select '2026-12-02 12:00:00+03'::timestamptz $$;

create function pg_temp.as_user(p_id text) returns void language sql
as $$ select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true) $$;
create function pg_temp.as_demo(p_id text) returns void language sql
as $$ select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated',
       'app_metadata', json_build_object('demo', true))::text, true) $$;
create function pg_temp.error_of(p_sql text) returns text language plpgsql
as $$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlstate || ' ' || sqlerrm;
end;
$$;
create temporary table links (k text primary key, id uuid, token text, expires_at timestamptz) on commit drop;
grant select, insert on links to authenticated;
create function pg_temp.link(p_k text) returns uuid language sql stable as $$ select id from links where k = p_k $$;
create function pg_temp.valid(p_k text) returns boolean language sql stable
as $$ select private.pruning_link_valid(l) from private.pruning_link l where l.id = pg_temp.link(p_k) $$;
grant execute on all functions in schema pg_temp to authenticated;

-- Fixtures (as postgres) ------------------------------------------------------------------
-- P1 = seed parcel c0..01 (owner a0..01, second owner 86..01, viewer a0..02), advice
-- of this season's published scan. P2 = second seed-org parcel (owner 86..02), advice
-- of last season only. D = demo-org parcel (visitor owner 86..04, ops 86..03), advice
-- of last season (the demo story's dates are fixed).

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', '86000000-0000-4000-8000-000000000001', 'authenticated',
        'authenticated', 'coowner-86@example.test', '{}', now(), now()),
       ('00000000-0000-0000-0000-000000000000', '86000000-0000-4000-8000-000000000002', 'authenticated',
        'authenticated', 'owner2-86@example.test', '{}', now(), now()),
       ('00000000-0000-0000-0000-000000000000', '86000000-0000-4000-8000-000000000003', 'authenticated',
        'authenticated', 'demo-ops-86@example.test', '{}', now(), now()),
       ('00000000-0000-0000-0000-000000000000', '86000000-0000-4000-8000-000000000004', 'authenticated',
        'authenticated', 'ziyaretci-86@demo.orchados.invalid', '{"demo": true}', now(), now());

insert into public.parcel (id, org_id, name)
values ('86100000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', 'Bahçe 86-2');
insert into public.org (id, name, kind) values ('86200000-0000-4000-8000-000000000001', 'pgTAP demo 86', 'other');
insert into public.parcel (id, org_id, name)
values ('86100000-0000-4000-8000-000000000003', '86200000-0000-4000-8000-000000000001', 'Demo 86');
insert into private.demo_org (org_id, enabled, loaded_at) values ('86200000-0000-4000-8000-000000000001', true, now());
insert into public.membership (org_id, user_id, role)
values ('86200000-0000-4000-8000-000000000001', '86000000-0000-4000-8000-000000000003', 'ops');

insert into public.parcel_access (org_id, parcel_id, user_id, role, granted_by) values
  ('b0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001',
   '86000000-0000-4000-8000-000000000001', 'owner', 'a0000000-0000-4000-8000-000000000005'),
  ('b0000000-0000-4000-8000-000000000001', '86100000-0000-4000-8000-000000000002',
   '86000000-0000-4000-8000-000000000002', 'owner', 'a0000000-0000-4000-8000-000000000005'),
  ('86200000-0000-4000-8000-000000000001', '86100000-0000-4000-8000-000000000003',
   '86000000-0000-4000-8000-000000000004', 'owner', null);

insert into public.session (id, org_id, parcel_id, kind, status, started_at) values
  ('86300000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001',
   'c0000000-0000-4000-8000-000000000001', 'periodic_scan', 'published', '2026-11-20 08:00:00+03'),
  ('86300000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001',
   '86100000-0000-4000-8000-000000000002', 'periodic_scan', 'published', '2026-01-20 08:00:00+03'),
  ('86300000-0000-4000-8000-000000000003', '86200000-0000-4000-8000-000000000001',
   '86100000-0000-4000-8000-000000000003', 'periodic_scan', 'published', '2026-01-20 08:00:00+03');

insert into public.asset (id, org_id, parcel_id, session_id, kind, uri, content_hash, mime_type, pipeline,
                          pipeline_version, pose)
select ('86400000-0000-4000-8000-00000000000' || n)::uuid, o::uuid, p::uuid, s::uuid, 'pruning_advice',
       'storage://media/org/' || o || '/parcel/' || p || '/' || encode(sha256(('p86-' || n)::bytea), 'hex'),
       encode(sha256(('p86-' || n)::bytea), 'hex'), 'application/json', 'orchados-pipeline', '0.1.0',
       '{"schema": "orchados.pruning_advice_link/1"}'::jsonb
from (values ('1', 'b0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001',
              '86300000-0000-4000-8000-000000000001'),
             ('2', 'b0000000-0000-4000-8000-000000000001', '86100000-0000-4000-8000-000000000002',
              '86300000-0000-4000-8000-000000000002'),
             ('3', '86200000-0000-4000-8000-000000000001', '86100000-0000-4000-8000-000000000003',
              '86300000-0000-4000-8000-000000000003')) v(n, o, p, s);

-- Season and expiry helpers -------------------------------------------------------------

select is(private.pruning_season_start('2026-12-02'), '2026-11-01'::date, 'December is in the season opened on 1 Nov');
select is(private.pruning_season_start('2027-03-31'), '2026-11-01'::date, '31 March still belongs to it');
select is(private.pruning_season_start('2026-06-01'), null::date, 'June is outside any season');
select is(private.pruning_link_expiry('b0000000-0000-4000-8000-000000000001', '2026-12-02 12:00+03'),
  '2027-04-01 00:00:00+03'::timestamptz, 'a December link expires at 1 April 00:00 Istanbul');
select is(private.pruning_link_expiry('86200000-0000-4000-8000-000000000001', '2026-06-01 12:00+03'),
  '2026-07-01 12:00:00+03'::timestamptz, 'a demo link outside the season lives 30 days');
select is(private.pruning_link_expiry('b0000000-0000-4000-8000-000000000001', '2026-06-01 12:00+03'),
  null::timestamptz, 'no expiry outside the season for a real org');

-- Owner creates ----------------------------------------------------------------------------

set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
select ok(public.pruning_link_available('c0000000-0000-4000-8000-000000000001'),
  'the owner sees that a link is available (this season''s published advice)');
insert into links select 'owner', * from public.create_pruning_link('c0000000-0000-4000-8000-000000000001');
select ok((select token ~ '^[0-9a-f]{64}$' from links where k = 'owner'), 'the plain token is 64 lowercase hex');
select is((select expires_at from links where k = 'owner'), '2027-04-01 00:00:00+03'::timestamptz,
  'the link expires at the end of the season');
reset role;
select results_eq(
  $$ select l.token_sha256 = encode(extensions.digest(x.token, 'sha256'), 'hex'), l.created_role, l.created_by,
            l.org_id, l.parcel_id
     from private.pruning_link l join links x on x.id = l.id where x.k = 'owner' $$,
  $$ values (true, 'owner'::text, 'a0000000-0000-4000-8000-000000000001'::uuid,
             'b0000000-0000-4000-8000-000000000001'::uuid, 'c0000000-0000-4000-8000-000000000001'::uuid) $$,
  'the row stores the token''s SHA-256 only, made by the owner');
select is((select count(*)::integer from private.pruning_link l join links x on x.id = l.id
           where x.k = 'owner' and l.token_sha256 = x.token), 0, 'never the plain token');
select is((select count(*)::integer from public.audit_event where action like 'pruning_link.%'), 0,
  'an owner''s link writes no audit row');

-- Ops creates ------------------------------------------------------------------------------

set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
insert into links select 'ops', * from public.create_pruning_link('c0000000-0000-4000-8000-000000000001');
reset role;
select is((select created_role from private.pruning_link where id = pg_temp.link('ops')), 'ops',
  'ops creates a link of its own role');
select results_eq(
  $$ select org_id, actor_user_id, actor_role, entity_type, entity_id, details ->> 'link_id'
     from public.audit_event where action = 'pruning_link.create' $$,
  $$ values ('b0000000-0000-4000-8000-000000000001'::uuid, 'a0000000-0000-4000-8000-000000000005'::uuid, 'ops'::text,
             'parcel'::text, 'c0000000-0000-4000-8000-000000000001'::uuid, pg_temp.link('ops')::text) $$,
  'and one audit row names the link');

-- Who may not ------------------------------------------------------------------------------

set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000002');
select is(pg_temp.error_of($$ select public.create_pruning_link('c0000000-0000-4000-8000-000000000001') $$),
  '42501 forbidden', 'a viewer cannot create a link');
select is(pg_temp.error_of($$ select public.pruning_links('c0000000-0000-4000-8000-000000000001') $$),
  '42501 forbidden', 'nor list the links');
select pg_temp.as_user('86000000-0000-4000-8000-000000000002');
select is(pg_temp.error_of($$ select public.create_pruning_link('c0000000-0000-4000-8000-000000000001') $$),
  '42501 forbidden', 'the owner of another parcel cannot create a link');
select is(pg_temp.error_of(format('select public.revoke_pruning_link(%L)', pg_temp.link('ops'))),
  '42501 forbidden', 'nor revoke one');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000004');
select is(pg_temp.error_of($$ select public.create_pruning_link('c0000000-0000-4000-8000-000000000001') $$),
  '42501 forbidden', 'an expert of the org cannot create a link');
select pg_temp.as_demo('86000000-0000-4000-8000-000000000004');
select is(pg_temp.error_of($$ select public.create_pruning_link('86100000-0000-4000-8000-000000000003') $$),
  '42501 demo_read_only', 'a demo visitor cannot create a link, even on the demo parcel');

-- No advice of this season, read-only parcel --------------------------------------------

select pg_temp.as_user('86000000-0000-4000-8000-000000000002');
select ok(not public.pruning_link_available('86100000-0000-4000-8000-000000000002'),
  'last season''s advice: no link available');
select is(pg_temp.error_of($$ select public.create_pruning_link('86100000-0000-4000-8000-000000000002') $$),
  'P0001 no_pruning_advice', 'last season''s advice is not shown: no_pruning_advice');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select is(public.ops_set_parcel_passive('86100000-0000-4000-8000-000000000002', true), 'passive'::public.parcel_status,
  'the second parcel is set passive (read-only window)');
select pg_temp.as_user('86000000-0000-4000-8000-000000000002');
select is(pg_temp.error_of($$ select public.create_pruning_link('86100000-0000-4000-8000-000000000002') $$),
  'P0001 parcel_read_only', 'a read-only parcel: parcel_read_only comes first');

-- Demo org: the season is exempt -------------------------------------------------------

select pg_temp.as_user('86000000-0000-4000-8000-000000000003');
insert into links select 'demo', * from public.create_pruning_link('86100000-0000-4000-8000-000000000003');
select ok(pg_temp.link('demo') is not null, 'the demo org''s ops creates a link on last season''s demo advice');

-- List and revoke --------------------------------------------------------------------------

select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
select set_eq($$ select id from public.pruning_links('c0000000-0000-4000-8000-000000000001') $$,
  $$ select id from links where k in ('owner', 'ops') $$, 'the owner lists the parcel''s active links');
select public.revoke_pruning_link(pg_temp.link('owner'));
select set_eq($$ select id from public.pruning_links('c0000000-0000-4000-8000-000000000001') $$,
  $$ select id from links where k = 'ops' $$, 'a revoked link disappears from the list');
select is(pg_temp.error_of(format('select public.revoke_pruning_link(%L)', pg_temp.link('owner'))), null,
  'revoking twice does not throw');
reset role;
select results_eq(
  $$ select revoked_by, revoked_at is not null, private.pruning_link_valid(l) from private.pruning_link l
     where id = pg_temp.link('owner') $$,
  $$ values ('a0000000-0000-4000-8000-000000000001'::uuid, true, false) $$,
  'the revocation names who revoked and invalidates the link');

-- Owner access gone --------------------------------------------------------------------

set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
insert into links select 'owner2', * from public.create_pruning_link('c0000000-0000-4000-8000-000000000001');
select pg_temp.as_user('86000000-0000-4000-8000-000000000001');
insert into links select 'coowner', * from public.create_pruning_link('c0000000-0000-4000-8000-000000000001');
reset role;
delete from public.parcel_access
where parcel_id = 'c0000000-0000-4000-8000-000000000001' and user_id = 'a0000000-0000-4000-8000-000000000001';
select ok(not pg_temp.valid('owner2'), 'the creator''s owner access removed: their link is invalid');
select ok(pg_temp.valid('coowner') and pg_temp.valid('ops'), 'the co-owner''s and ops'' links stay valid');
delete from public.parcel_access
where parcel_id = 'c0000000-0000-4000-8000-000000000001' and role = 'owner';
select ok(not pg_temp.valid('ops') and not pg_temp.valid('coowner'), 'no owner left: the ops link is invalid too');
delete from public.parcel_access where parcel_id = '86100000-0000-4000-8000-000000000003';
select ok(pg_temp.valid('demo'), 'on a demo-org parcel the owner clauses do not apply');

-- Availability follows publication -------------------------------------------------------
-- A published visit cannot be unpublished (guard_session_publication): a newer
-- scan of P1 in review, and a parcel P4 whose only advice is in review.

insert into public.parcel (id, org_id, name)
values ('86100000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000001', 'Bahçe 86-4');
insert into public.session (id, org_id, parcel_id, kind, status, started_at) values
  ('86300000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000001',
   'c0000000-0000-4000-8000-000000000001', 'periodic_scan', 'in_review', '2026-11-28 08:00:00+03'),
  ('86300000-0000-4000-8000-000000000005', 'b0000000-0000-4000-8000-000000000001',
   '86100000-0000-4000-8000-000000000004', 'periodic_scan', 'in_review', '2026-11-28 08:00:00+03');
insert into public.asset (id, org_id, parcel_id, session_id, kind, uri, content_hash, mime_type, pipeline,
                          pipeline_version)
select ('86400000-0000-4000-8000-00000000000' || n)::uuid, 'b0000000-0000-4000-8000-000000000001', p::uuid, s::uuid,
       'pruning_advice', 'storage://media/p86-' || n, encode(sha256(('p86-' || n)::bytea), 'hex'), 'application/json',
       'orchados-pipeline', '0.1.0'
from (values ('4', 'c0000000-0000-4000-8000-000000000001', '86300000-0000-4000-8000-000000000004'),
             ('5', '86100000-0000-4000-8000-000000000004', '86300000-0000-4000-8000-000000000005')) v(n, p, s);
select is(private.pruning_advice_asset('c0000000-0000-4000-8000-000000000001', '2026-12-02'),
  '86400000-0000-4000-8000-000000000001'::uuid, 'a newer scan in review: the published scan''s advice is still served');
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select ok(not public.pruning_link_available('86100000-0000-4000-8000-000000000004'),
  'only unpublished advice: no link available');
select is(pg_temp.error_of($$ select public.create_pruning_link('86100000-0000-4000-8000-000000000004') $$),
  'P0001 no_pruning_advice', 'and none can be created');
reset role;

-- Guards and privileges ------------------------------------------------------------------

select has_trigger('private', 'pruning_link', 'zz_demo_read_only', 'the demo write guard is attached');
select has_trigger('private', 'pruning_link', 'demo_account_scope_created_by', 'the account guard on created_by');
select has_trigger('private', 'pruning_link', 'demo_account_scope_revoked_by', 'and on revoked_by');
select ok(not has_table_privilege('anon', 'private.pruning_link', 'SELECT')
      and not has_table_privilege('authenticated', 'private.pruning_link', 'SELECT')
      and not has_table_privilege('authenticated', 'private.pruning_link', 'INSERT'),
  'no API role reads or writes the table');

select * from finish();
rollback;
