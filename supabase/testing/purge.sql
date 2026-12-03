-- Test data cleanup: local and CI databases only.
--
-- Loaded after supabase/seed.sql by `supabase db reset` / `supabase start`
-- ([db.seed] sql_paths in supabase/config.toml). It is not a migration:
-- `supabase db push` (deploy-db) never sends it to the test or production
-- project. See supabase/testing/README.md.
--
-- Insert-only tables (capture, asset, measurement, session_event, trunk_label
-- ...) and the publication lock refuse deletes from every API user. These
-- functions delete a test's rows with triggers off (session_replication_role =
-- replica, for the calling transaction only). With triggers off foreign keys do
-- not cascade either, so every table is emptied explicitly: tables are found by
-- their session_id / parcel_id / org_id column, so new tables are covered
-- without changing this file; tables reached only through a parent id are
-- listed by hand.
--
-- Callable by service_role (web and Python tests through PostgREST:
-- schema "testing") and by the postgres role (pgTAP).

create schema if not exists testing;
revoke all on schema testing from public;
grant usage on schema testing to service_role;

-- Rows in public and private tables that have the column, as (table, count).
create or replace function testing._delete_by(p_column text, p_ids uuid[])
returns table (table_name text, deleted bigint)
language plpgsql
set search_path = ''
as $$
declare
  t record;
  n bigint;
begin
  for t in
    select c.table_schema, c.table_name
    from information_schema.columns c
    join information_schema.tables tb
      on tb.table_schema = c.table_schema and tb.table_name = c.table_name
    where c.table_schema in ('public', 'private')
      and c.column_name = p_column
      and tb.table_type = 'BASE TABLE'
    order by 1, 2
  loop
    execute format('delete from %I.%I where %I = any($1)', t.table_schema, t.table_name, p_column)
      using p_ids;
    get diagnostics n = row_count;
    if n > 0 then
      table_name := t.table_schema || '.' || t.table_name;
      deleted := n;
      return next;
    end if;
  end loop;
end;
$$;

-- Media objects of the given "<parcel_id>/<content_hash>" pairs that no asset or
-- capture row points to any more (object name org/<org>/parcel/<parcel>/<hash>).
create or replace function testing._delete_orphan_objects(p_files text[])
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  n bigint;
begin
  delete from storage.objects o
  where o.bucket_id = 'media'
    and (storage.foldername(o.name))[4] || '/' || storage.filename(o.name) = any(p_files)
    and not exists (
      select 1 from public.asset a
      where a.parcel_id::text = (storage.foldername(o.name))[4]
        and a.content_hash = storage.filename(o.name))
    and not exists (
      select 1 from public.capture c
      where c.parcel_id::text = (storage.foldername(o.name))[4]
        and c.content_hash = storage.filename(o.name));
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Children reached only through a parent id (no session_id / parcel_id of their own
-- that would catch them), deleted before their parents.
create or replace function testing._delete_children(
  p_assessments uuid[], p_measurements uuid[], p_findings uuid[], p_assets uuid[],
  p_captures uuid[], p_notifications uuid[]
)
returns void
language sql
set search_path = ''
as $$
  delete from public.assessment_measurement
    where assessment_id = any(p_assessments) or measurement_id = any(p_measurements);
  delete from public.measurement_evidence
    where measurement_id = any(p_measurements) or asset_id = any(p_assets);
  delete from public.finding_evidence where finding_id = any(p_findings) or asset_id = any(p_assets);
  -- Proof photos of service requests (IP15) that link a purged asset.
  delete from public.service_request_photo where asset_id = any(p_assets);
  delete from public.question_reply where question_id in
    (select id from public.question where finding_id = any(p_findings));
  delete from public.question where finding_id = any(p_findings);
  delete from public.asset_source
    where asset_id = any(p_assets) or source_asset_id = any(p_assets)
       or source_capture_id = any(p_captures);
  delete from private.message_outbox where notification_id = any(p_notifications);
$$;

-- Test sessions and everything hanging off them; media objects nothing points to
-- any more. The parcel, its slots and trees of other sessions stay.
create or replace function testing.purge_sessions(p_session_ids uuid[])
returns table (table_name text, deleted bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_files text[];
  n bigint;
begin
  set local session_replication_role = replica;
  v_files := array(
    select parcel_id || '/' || content_hash from public.asset
      where session_id = any(p_session_ids)
    union
    select parcel_id || '/' || content_hash from public.capture
      where session_id = any(p_session_ids));
  perform testing._delete_children(
    array(select id from public.assessment where session_id = any(p_session_ids)),
    array(select id from public.measurement where session_id = any(p_session_ids)),
    array(select id from public.finding where session_id = any(p_session_ids)),
    array(select id from public.asset where session_id = any(p_session_ids)),
    array(select id from public.capture where session_id = any(p_session_ids)),
    array(select id from public.notification where session_id = any(p_session_ids))
  );
  -- Follow-up requests name their visits in source_session_id / target_session_id.
  delete from public.followup_request
    where source_session_id = any(p_session_ids) or target_session_id = any(p_session_ids);
  get diagnostics n = row_count;
  if n > 0 then
    table_name := 'public.followup_request'; deleted := n; return next;
  end if;
  return query select * from testing._delete_by('session_id', p_session_ids);
  delete from public.session where id = any(p_session_ids);
  get diagnostics n = row_count;
  table_name := 'public.session'; deleted := n; return next;
  table_name := 'storage.objects'; deleted := testing._delete_orphan_objects(v_files); return next;
  set local session_replication_role = origin;
end;
$$;

-- Test parcels with everything under them: sessions and their rows, slots, trees,
-- boundaries, notifications, questions, private details, media objects.
create or replace function testing.purge_parcels(p_parcel_ids uuid[])
returns table (table_name text, deleted bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  n bigint;
begin
  set local session_replication_role = replica;
  perform testing._delete_children(
    '{}', '{}', '{}', '{}', '{}',
    array(select id from public.notification where parcel_id = any(p_parcel_ids))
  );
  -- Stock movements hang off their stock only (multi-service fleet).
  delete from public.chemical_stock_movement
    where stock_id in (select id from public.chemical_stock where parcel_id = any(p_parcel_ids));
  get diagnostics n = row_count;
  if n > 0 then
    table_name := 'public.chemical_stock_movement'; deleted := n; return next;
  end if;
  return query select * from testing._delete_by('parcel_id', p_parcel_ids);
  delete from public.parcel where id = any(p_parcel_ids);
  get diagnostics n = row_count;
  table_name := 'public.parcel'; deleted := n; return next;
  delete from storage.objects
    where (bucket_id in ('media', 'demo-media') and (storage.foldername(name))[4] = any(p_parcel_ids::text[]))
       -- Missed-visit evidence (T07) and service documents: <org>/<parcel>/<file>.
       or (bucket_id in ('visit-evidence', 'service-documents')
           and (storage.foldername(name))[2] = any(p_parcel_ids::text[]));
  get diagnostics n = row_count;
  table_name := 'storage.objects'; deleted := n; return next;
  set local session_replication_role = origin;
end;
$$;

-- A test organisation: its parcels (as purge_parcels), then devices, rigs,
-- memberships, owner profiles, demo registry rows (demo_org, demo_parcel,
-- demo_session), its notifications and media (media and demo-media), the org row.
-- Auth users are not deleted (the tests remove theirs with the admin API).
create or replace function testing.purge_org(p_org_id uuid)
returns table (table_name text, deleted bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  n bigint;
begin
  return query select * from testing.purge_parcels(
    array(select id from public.parcel where org_id = p_org_id));
  set local session_replication_role = replica;
  perform testing._delete_children(
    '{}', '{}', '{}', '{}', '{}',
    array(select id from public.notification where org_id = p_org_id)
  );
  return query select * from testing._delete_by('org_id', array[p_org_id]);
  delete from public.org where id = p_org_id;
  get diagnostics n = row_count;
  table_name := 'public.org'; deleted := n; return next;
  delete from storage.objects
    where (bucket_id in ('media', 'demo-media') and (storage.foldername(name))[2] = p_org_id::text)
       or (bucket_id in ('contract-documents', 'visit-evidence', 'service-documents')
           and (storage.foldername(name))[1] = p_org_id::text);
  get diagnostics n = row_count;
  table_name := 'storage.objects'; deleted := n; return next;
  set local session_replication_role = origin;
end;
$$;

-- Co-owner invitations of the given phones (tests that invite on the seed
-- parcel, which purge_parcels must not touch).
create or replace function testing.purge_viewer_invitations(p_phones text[])
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  n bigint;
begin
  delete from private.viewer_invitation where phone = any(p_phones);
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Customers of the billing tests (IP12): every row with their id in
-- customer_user_id, user_id or subject_id (applications, quotes, orders,
-- payments, refunds, profiles, consents, pending sign-ups, memberships, parcel
-- access), the rows reached through those (garden details, payment snapshots
-- and events) and the audit rows about them. Run before deleting the auth
-- users: customer_user_id is on delete restrict. Parcels opened for them stay
-- (purge_parcels).
create or replace function testing.purge_billing_users(p_user_ids uuid[])
returns table (table_name text, deleted bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entities uuid[];
  n bigint;
begin
  set local session_replication_role = replica;
  v_entities := p_user_ids || array(
    select id from public.service_application where customer_user_id = any(p_user_ids)
    union all select id from public.application_garden where customer_user_id = any(p_user_ids)
    union all select id from public.quote where customer_user_id = any(p_user_ids)
    union all select id from public.service_order where customer_user_id = any(p_user_ids)
    union all select id from public.payment where customer_user_id = any(p_user_ids)
    union all select id from public.refund where customer_user_id = any(p_user_ids)
    union all select id from public.garden_removal where customer_user_id = any(p_user_ids)
    union all select id from private.owner_profile where user_id = any(p_user_ids));
  delete from private.application_garden_detail where application_garden_id = any(v_entities);
  get diagnostics n = row_count;
  if n > 0 then table_name := 'private.application_garden_detail'; deleted := n; return next; end if;
  delete from private.payment_billing_snapshot where payment_id = any(v_entities);
  get diagnostics n = row_count;
  if n > 0 then table_name := 'private.payment_billing_snapshot'; deleted := n; return next; end if;
  delete from private.payment_event where payment_id = any(v_entities) or refund_id = any(v_entities);
  get diagnostics n = row_count;
  if n > 0 then table_name := 'private.payment_event'; deleted := n; return next; end if;
  -- Contract PDFs of their orders (T04; the immutability trigger is off here).
  delete from storage.objects
    where bucket_id = 'contract-documents' and (storage.foldername(name))[2] = any(
      select id::text from public.service_order where customer_user_id = any(p_user_ids));
  get diagnostics n = row_count;
  if n > 0 then table_name := 'storage.objects'; deleted := n; return next; end if;
  delete from public.audit_event where actor_user_id = any(p_user_ids) or entity_id = any(v_entities);
  get diagnostics n = row_count;
  if n > 0 then table_name := 'public.audit_event'; deleted := n; return next; end if;
  return query select * from testing._delete_by('customer_user_id', p_user_ids);
  return query select * from testing._delete_by('user_id', p_user_ids);
  return query select * from testing._delete_by('subject_id', p_user_ids);
  set local session_replication_role = origin;
end;
$$;

-- Sign-up attempts (rate limit rows; hashed IPs and phones), so that the
-- sign-up integration tests can run again within the hour.
create or replace function testing.purge_signup_attempts()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  n bigint;
begin
  delete from private.signup_attempt where true;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Weather data of one source (İP19): its cells with their daily rows and
-- normals. The weather tables are global (no org, parcel or session column),
-- so purge_parcels and purge_org never reach them; web tests write synthetic
-- data and remove it with this. Returns the deleted rows per table.
create or replace function testing.purge_weather(p_source text default 'synthetic')
returns table (table_name text, deleted bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  n bigint;
  v_cells uuid[];
begin
  set local session_replication_role = replica;
  v_cells := array(select c.id from public.weather_cell c where c.source = p_source);
  delete from public.weather_hourly where weather_cell_id = any(v_cells);
  get diagnostics n = row_count;
  table_name := 'public.weather_hourly'; deleted := n; return next;
  delete from public.weather_daily where weather_cell_id = any(v_cells);
  get diagnostics n = row_count;
  table_name := 'public.weather_daily'; deleted := n; return next;
  delete from public.weather_normal where weather_cell_id = any(v_cells);
  get diagnostics n = row_count;
  table_name := 'public.weather_normal'; deleted := n; return next;
  delete from public.weather_cell where id = any(v_cells);
  get diagnostics n = row_count;
  table_name := 'public.weather_cell'; deleted := n; return next;
  set local session_replication_role = origin;
end;
$$;

-- Forecast runs and fetch states of one source (İP20), global like the
-- weather tables. Returns the deleted rows per table.
create or replace function testing.purge_forecast(p_source text default 'synthetic')
returns table (table_name text, deleted bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  n bigint;
begin
  set local session_replication_role = replica;
  delete from private.weather_forecast where source = p_source;
  get diagnostics n = row_count;
  table_name := 'private.weather_forecast'; deleted := n; return next;
  delete from private.weather_forecast_fetch where source = p_source;
  get diagnostics n = row_count;
  table_name := 'private.weather_forecast_fetch'; deleted := n; return next;
  set local session_replication_role = origin;
end;
$$;

-- Moves the pending sign-ups (and the auth accounts) of these users back in
-- time, so that the sign-up tests can reach the stale-account grace period
-- without waiting.
create or replace function testing.age_signups(p_user_ids uuid[], p_minutes integer)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  n bigint;
begin
  update private.customer_signup
  set created_at = created_at - make_interval(mins => p_minutes)
  where user_id = any(p_user_ids);
  get diagnostics n = row_count;
  update auth.users
  set created_at = created_at - make_interval(mins => p_minutes)
  where id = any(p_user_ids);
  return n;
end;
$$;

-- The columns of these public tables a role may select (column or table
-- grants): the web test compares them with BILLING_COLUMNS.
create or replace function testing.selectable_columns(p_role text, p_tables text[])
returns table (table_name text, column_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select c.relname::text, a.attname::text
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
  join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
  where c.relname = any(p_tables)
    and has_column_privilege(p_role, c.oid, a.attnum, 'SELECT')
  order by 1, a.attnum;
$$;

-- Garden removals (IP14): the daily housekeeping on demand, and an order's
-- service period set directly (a test needs "the middle of a period" or
-- "the last add-on day" without waiting).
create or replace function testing.run_garden_removal_housekeeping()
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select private.garden_removal_housekeeping();
$$;

create or replace function testing.set_order_period(p_order_id uuid, p_start date, p_end date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.service_order set service_start = p_start, service_end = p_end where id = p_order_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
end;
$$;

-- Legal-text registry (T21): a test makes a version current (a "launch") and
-- puts the draft back afterwards; migrations do this on real projects.
create or replace function testing.register_legal_text(p_kind text, p_version text, p_sha256 text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.register_legal_text(p_kind, p_version, p_sha256);
end;
$$;

-- T15: records the portal KVKK notice acknowledgement of a test user (every
-- org where it is due), so that tests opening the portal as an ops-created
-- owner are not stopped by the first-login notice screen.
create or replace function testing.acknowledge_kvkk_notice(p_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  insert into private.consent_record (org_id, subject_id, user_id, kind, granted, text_version, source)
  select o, p_user_id, p_user_id, 'kvkk_notice', true, (private.legal_text_current('kvkk_notice')).version, 'portal'
  from private.notice_due_orgs(p_user_id) o;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Sign-up owner proof (review of PR #93, round 2): a pending sign-up as it was
-- written before tickets (ticket_hash null), a phone confirmed earlier than
-- the code at hand, and the review flag a refused completion leaves.
create or replace function testing.legacy_signup(p_user_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update private.customer_signup set ticket_hash = null where user_id = p_user_id;
$$;

-- Also moves the code send times back, so Auth's one code a minute per
-- account (auth.sms.max_frequency) does not hold the next step of a test.
create or replace function testing.age_phone_confirmation(p_user_id uuid, p_minutes integer)
returns void
language sql
security definer
set search_path = ''
as $$
  update auth.users
  set phone_confirmed_at = phone_confirmed_at - make_interval(mins => p_minutes),
      confirmation_sent_at = confirmation_sent_at - make_interval(mins => p_minutes),
      recovery_sent_at = recovery_sent_at - make_interval(mins => p_minutes),
      phone_change_sent_at = phone_change_sent_at - make_interval(mins => p_minutes)
  where id = p_user_id;
  -- customer-signup send_code's one-a-minute limit (signup_code_grant).
  update private.customer_signup
  set code_granted_at = code_granted_at - make_interval(mins => p_minutes)
  where user_id = p_user_id;
$$;

create or replace function testing.signup_review(p_user_id uuid)
returns text
language sql
security definer
set search_path = ''
as $$
  select review_reason from private.customer_signup where user_id = p_user_id;
$$;

-- Wave 3 (T04 sweep): a ticket for given orders (the token is returned, its
-- hash stored, as private.dispatch_contract_document_sweep does), the orders
-- the dispatcher would pick, the dispatcher itself, an order's acceptance
-- moved back in time, and the removal of every ticket.
create or replace function testing.issue_contract_sweep_ticket(p_order_ids uuid[])
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  insert into private.contract_sweep_ticket (token_sha256, order_ids, expires_at)
  values (encode(extensions.digest(v_token, 'sha256'), 'hex'), p_order_ids, now() + interval '10 minutes');
  return v_token;
end;
$$;

create or replace function testing.contract_sweep_candidates()
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select private.contract_sweep_candidates(20);
$$;

create or replace function testing.dispatch_contract_document_sweep()
returns bigint
language sql
security definer
set search_path = ''
as $$
  select private.dispatch_contract_document_sweep();
$$;

create or replace function testing.age_order_acceptance(p_order_id uuid, p_minutes integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  set local session_replication_role = replica;
  update public.service_order set created_at = created_at - make_interval(mins => p_minutes) where id = p_order_id;
  set local session_replication_role = origin;
end;
$$;

create or replace function testing.purge_contract_sweep_tickets()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  n bigint;
begin
  delete from private.contract_sweep_ticket where true;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Auth hardening tests: takes the self sign-up flag off an account (or puts
-- it back), so a test can open an e-mail code session on it as a project
-- without customer_account_guard (insufficient privilege) would.
create or replace function testing.set_self_signup(p_user_id uuid, p_self boolean)
returns void
language sql
security definer
set search_path = ''
as $$
  update auth.users
  set raw_app_meta_data = case when p_self then coalesce(raw_app_meta_data, '{}') || '{"signup": "self"}'
                               else coalesce(raw_app_meta_data, '{}') - 'signup' end
  where id = p_user_id;
$$;

create or replace function testing.run_signup_housekeeping()
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select private.signup_housekeeping();
$$;

revoke all on all functions in schema testing from public;
grant execute on function
  testing.purge_sessions(uuid[]), testing.purge_parcels(uuid[]), testing.purge_org(uuid),
  testing.purge_viewer_invitations(text[]), testing.purge_billing_users(uuid[]),
  testing.purge_signup_attempts(), testing.purge_weather(text), testing.purge_forecast(text),
  testing.age_signups(uuid[], integer),
  testing.selectable_columns(text, text[]), testing.run_garden_removal_housekeeping(),
  testing.set_order_period(uuid, date, date), testing.register_legal_text(text, text, text),
  testing.acknowledge_kvkk_notice(uuid),
  testing.legacy_signup(uuid), testing.age_phone_confirmation(uuid, integer),
  testing.signup_review(uuid), testing.set_self_signup(uuid, boolean),
  testing.run_signup_housekeeping(),
  testing.issue_contract_sweep_ticket(uuid[]), testing.contract_sweep_candidates(),
  testing.dispatch_contract_document_sweep(), testing.age_order_acceptance(uuid, integer),
  testing.purge_contract_sweep_tickets()
  to service_role;
