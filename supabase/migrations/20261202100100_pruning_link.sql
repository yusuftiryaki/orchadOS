-- IP22 pruning link for the worker (docs/veri-modeli.md "Budama bağlantısı
-- (İP22)", docs/superpowers/specs/2026-12-02-budama-usta-baglantisi-design.md §2).
--
-- The parcel owner or back office creates an account-free link
-- (https://<site>/budama#<token>) for a pruning worker. The pattern is the
-- contract sweep ticket's (20261105100500_contract_document_sweep.sql): a
-- random token, only its SHA-256 stored, read later from a request header.
--
-- 1. private.pruning_link: one row per link (several per parcel: one per
--    worker). No API privileges; the functions below are the only way in.
-- 2. Helpers: the feature clock, the pruning season (1 Nov - 31 Mar,
--    Istanbul), the expiry, the advice asset a link serves (demo orgs only
--    until budama-onerisi.md §7), link validity. A link dies with its
--    revocation, its expiry, the parcel's read-only window or a later
--    completed removal, and its creator's owner access (an ops link: the
--    parcel's last owner). Demo orgs: no season limit, no owner clauses.
-- 3. Owner and ops RPCs: create, revoke, list, available. Ops calls are
--    audited.
-- 4. The worker's anonymous read: the link from the request header
--    x-orchados-pruning-link (PostgREST and Storage set request.headers), its
--    view (parcel name, trees, advice) and a storage policy that opens the
--    advice object only.

-- ---------------------------------------------------------------------------
-- 1. Table
-- ---------------------------------------------------------------------------

create table private.pruning_link (
  id uuid primary key default gen_random_uuid(),
  parcel_id uuid not null,
  org_id uuid not null,
  token_sha256 text not null unique check (token_sha256 ~ '^[0-9a-f]{64}$'),
  created_by uuid references auth.users (id) on delete set null,
  created_role text not null check (created_role in ('owner', 'ops')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  revoked_by uuid references auth.users (id) on delete set null,
  foreign key (parcel_id, org_id) references public.parcel (id, org_id) on delete cascade
);
comment on table private.pruning_link is
  'IP22: an account-free pruning link of a parcel for a worker (hash of the token only); owner or ops made, revocable, expires at the season end.';
create index pruning_link_parcel_idx on private.pruning_link (parcel_id, created_at desc);
alter table private.pruning_link enable row level security;
revoke all on private.pruning_link from public, anon, authenticated;
select private.attach_demo_guard('private.pruning_link');
select private.attach_demo_account_guard('private.pruning_link', 'created_by');
select private.attach_demo_account_guard('private.pruning_link', 'revoked_by');

-- ---------------------------------------------------------------------------
-- 2. Helpers
-- ---------------------------------------------------------------------------

-- The feature's clock. pgTAP pins it inside its own transaction (create or
-- replace as postgres, rolled back) so season tests do not depend on the date
-- they run; API roles cannot change it.
create function private.pruning_now()
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select now();
$$;
comment on function private.pruning_now() is 'IP22: the pruning link clock (now()); tests pin it in their transaction.';
revoke all on function private.pruning_now() from public;

-- The 1 November that opens the pruning season containing p_day, or null
-- (April - October).
create function private.pruning_season_start(p_day date)
returns date
language sql
immutable
set search_path = ''
as $$
  select case
    when extract(month from p_day) >= 11 then make_date(extract(year from p_day)::integer, 11, 1)
    when extract(month from p_day) <= 3 then make_date(extract(year from p_day)::integer - 1, 11, 1)
  end;
$$;
comment on function private.pruning_season_start(date) is
  'IP22: the 1 Nov opening the pruning season (1 Nov - 31 Mar) that contains the day; null in April - October.';
revoke all on function private.pruning_season_start(date) from public;

-- When a link created at p_now expires: 1 April 00:00 Istanbul after the
-- season start; a demo org outside the season: 30 days; otherwise null.
create function private.pruning_link_expiry(p_org_id uuid, p_now timestamptz)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when s.start is not null
      then make_date(extract(year from s.start)::integer + 1, 4, 1)::timestamp at time zone 'Europe/Istanbul'
    when private.is_demo_org(p_org_id) then p_now + interval '30 days'
  end
  from (select private.pruning_season_start((p_now at time zone 'Europe/Istanbul')::date) as start) s;
$$;
comment on function private.pruning_link_expiry(uuid, timestamptz) is
  'IP22: a link''s expiry: the season end (1 Apr 00:00 Istanbul); a demo org outside the season: 30 days; else null.';
revoke all on function private.pruning_link_expiry(uuid, timestamptz) from public;

-- The advice candidate of the parcel on p_day: the newest pruning_advice
-- asset of a published visit whose LiDAR registration gate passes (as
-- authz.parcel_reader_media_object, 20261118100000), not hidden (as
-- asset_not_hidden, 20261104100300), of this season's scans (a demo org: any).
-- Last winter's advice is not served: those trees were pruned. Only
-- private.pruning_advice_asset below decides what a link serves.
create function private.pruning_advice_candidate(p_parcel_id uuid, p_day date)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select a.id
  from public.asset a
  join public.session s on s.id = a.session_id
  where a.parcel_id = p_parcel_id
    and a.kind = 'pruning_advice'
    and s.status = 'published'
    and ((a.pose ->> 'registration_id') is null
         or (a.pose ->> 'registration_id') in (select r::text from authz.accepted_lidar_registration_ids() r))
    and a.id not in (select authz.hidden_asset_ids())
    and (private.is_demo_org(a.org_id)
         or coalesce((s.started_at at time zone 'Europe/Istanbul')::date, s.planned_date)
              >= private.pruning_season_start(p_day))
  order by coalesce((s.started_at at time zone 'Europe/Istanbul')::date, s.planned_date) desc nulls last,
           s.started_at desc nulls last, a.created_at desc, a.id desc
  limit 1;
$$;
comment on function private.pruning_advice_candidate(uuid, date) is
  'IP22: the newest pruning_advice asset of a published, registration-accepted, unhidden visit of the parcel in the season of the day (demo orgs: any season), else null. Not gated: see pruning_advice_asset.';
revoke all on function private.pruning_advice_candidate(uuid, date) from public;

-- The advice a link of the parcel serves on p_day: the candidate, on demo
-- orgs only. The first release runs on demo data only; real gardens open when
-- docs/budama-onerisi.md §7 (validation on real gardens) is done
-- (docs/superpowers/specs/2026-12-02-budama-usta-baglantisi-design.md §1
-- "Koruma aynen kalır"). Until then a real org has no available link, cannot
-- create one (no_pruning_advice), and a link's view carries no advice.
create function private.pruning_advice_asset(p_parcel_id uuid, p_day date)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select private.pruning_advice_candidate(p.id, p_day)
  from public.parcel p
  where p.id = p_parcel_id and private.is_demo_org(p.org_id);
$$;
comment on function private.pruning_advice_asset(uuid, date) is
  'IP22: the advice a pruning link serves: pruning_advice_candidate on demo-org parcels only (real gardens wait for budama-onerisi.md §7), else null.';
revoke all on function private.pruning_advice_asset(uuid, date) from public;

-- A link is valid while not revoked, not expired, the parcel not read-only,
-- no garden removal of the parcel completed after the link was made (re-adding
-- a removed garden restores owner access but not its old links), and its
-- creator still owns the parcel (an ops link: the parcel has an owner, even if
-- its creator has left ops: the org issued it). Demo orgs skip the owner
-- clauses: their owners are short-lived visitor accounts.
-- private.parcel_served_on is not used: it would close pilot parcels without
-- an order and the demo parcel.
create function private.pruning_link_valid(l private.pruning_link)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select l.id is not null
    and l.revoked_at is null
    and l.expires_at > private.pruning_now()
    and not private.parcel_read_only(l.parcel_id)
    and not exists (
      select 1 from public.garden_removal r
      where r.parcel_id = l.parcel_id and r.status = 'completed' and r.completed_at >= l.created_at)
    and (private.is_demo_org(l.org_id)
         or exists (
           select 1 from public.parcel_access pa
           where pa.parcel_id = l.parcel_id and pa.role = 'owner'
             and (l.created_role = 'ops' or pa.user_id = l.created_by)));
$$;
comment on function private.pruning_link_valid(private.pruning_link) is
  'IP22: the link is not revoked or expired, its parcel not read-only nor removed since it was made, and its creator still owns the parcel (ops link: an owner exists); demo orgs skip the owner clauses.';
revoke all on function private.pruning_link_valid(private.pruning_link) from public;

-- The caller's role for the parcel's links: 'owner' (parcel_access owner) or
-- 'ops' (ops of the parcel's org); anyone else (unknown parcel included):
-- forbidden (42501).
create function private.pruning_link_role(p_parcel_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_parcel_id is not null and p_parcel_id in (select authz.user_parcel_ids('{owner}')) then
    return 'owner';
  end if;
  if exists (
    select 1 from public.parcel p
    where p.id = p_parcel_id and p.org_id in (select authz.user_org_ids('{ops}'))
  ) then
    return 'ops';
  end if;
  raise exception 'forbidden' using errcode = '42501';
end;
$$;
comment on function private.pruning_link_role(uuid) is
  'IP22: owner or ops for the parcel''s pruning links; forbidden (42501) otherwise.';
revoke all on function private.pruning_link_role(uuid) from public;

-- ---------------------------------------------------------------------------
-- 3. Owner and ops RPCs
-- ---------------------------------------------------------------------------

-- A new link. The plain token is returned here once and never stored.
create function public.create_pruning_link(p_parcel_id uuid)
returns table (id uuid, token text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_org uuid;
  v_now timestamptz := private.pruning_now();
  v_expires timestamptz;
  v_token text;
  v_id uuid;
begin
  perform private.assert_not_demo();
  v_role := private.pruning_link_role(p_parcel_id);
  select p.org_id into v_org from public.parcel p where p.id = p_parcel_id;
  if private.parcel_read_only(p_parcel_id) then
    raise exception 'parcel_read_only' using errcode = 'P0001';
  end if;
  if private.pruning_advice_asset(p_parcel_id, (v_now at time zone 'Europe/Istanbul')::date) is null then
    raise exception 'no_pruning_advice' using errcode = 'P0001';
  end if;
  v_expires := private.pruning_link_expiry(v_org, v_now);
  if v_expires is null then
    raise exception 'no_pruning_advice' using errcode = 'P0001';
  end if;
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into private.pruning_link as l (parcel_id, org_id, token_sha256, created_by, created_role, expires_at)
  values (p_parcel_id, v_org, encode(extensions.digest(v_token, 'sha256'), 'hex'), (select auth.uid()), v_role,
          v_expires)
  returning l.id into v_id;
  if v_role = 'ops' then
    perform private.audit(v_org, (select auth.uid()), 'ops', 'pruning_link.create', 'parcel', p_parcel_id,
                          jsonb_build_object('link_id', v_id));
  end if;
  id := v_id;
  token := v_token;
  expires_at := v_expires;
  return next;
end;
$$;
comment on function public.create_pruning_link(uuid) is
  'IP22: owner or ops of the parcel creates a worker pruning link; returns the plain token once. Errors: demo_read_only, forbidden, parcel_read_only, no_pruning_advice.';
revoke all on function public.create_pruning_link(uuid) from public, anon;
grant execute on function public.create_pruning_link(uuid) to authenticated;

-- Revokes a link of a parcel the caller owns or operates. Idempotent; an
-- unknown id is forbidden (it reveals nothing).
create function public.revoke_pruning_link(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  l private.pruning_link;
  v_role text;
begin
  perform private.assert_not_demo();
  select * into l from private.pruning_link x where x.id = p_id;
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_role := private.pruning_link_role(l.parcel_id);
  if l.revoked_at is not null then
    return;
  end if;
  update private.pruning_link x set revoked_at = private.pruning_now(), revoked_by = (select auth.uid()) where x.id = l.id;
  if v_role = 'ops' then
    perform private.audit(l.org_id, (select auth.uid()), 'ops', 'pruning_link.revoke', 'parcel', l.parcel_id,
                          jsonb_build_object('link_id', l.id));
  end if;
end;
$$;
comment on function public.revoke_pruning_link(uuid) is
  'IP22: owner or ops of the parcel revokes a pruning link; idempotent. Errors: demo_read_only, forbidden.';
revoke all on function public.revoke_pruning_link(uuid) from public, anon;
grant execute on function public.revoke_pruning_link(uuid) to authenticated;

-- The parcel's active links, newest first; never the token.
create function public.pruning_links(p_parcel_id uuid)
returns table (id uuid, created_role text, created_by_me boolean, created_at timestamptz, expires_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.pruning_link_role(p_parcel_id);
  return query
    select l.id, l.created_role, l.created_by is not distinct from auth.uid(), l.created_at, l.expires_at
    from private.pruning_link l
    where l.parcel_id = p_parcel_id and private.pruning_link_valid(l)
    order by l.created_at desc, l.id desc;
end;
$$;
comment on function public.pruning_links(uuid) is
  'IP22: the parcel''s active pruning links (no token, no creator; created_by_me: made by the caller), newest first; owner or ops of the parcel.';
revoke all on function public.pruning_links(uuid) from public, anon;
grant execute on function public.pruning_links(uuid) to authenticated;

-- A link can be created now: this season's published advice, parcel not
-- read-only. The cards show and enable themselves from it.
create function public.pruning_link_available(p_parcel_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.pruning_link_role(p_parcel_id);
  return not private.parcel_read_only(p_parcel_id)
    and private.pruning_advice_asset(p_parcel_id, (private.pruning_now() at time zone 'Europe/Istanbul')::date)
        is not null;
end;
$$;
comment on function public.pruning_link_available(uuid) is
  'IP22: the parcel has this season''s published pruning advice and is not read-only; owner or ops of the parcel.';
revoke all on function public.pruning_link_available(uuid) from public, anon;
grant execute on function public.pruning_link_available(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. The worker's anonymous read
-- ---------------------------------------------------------------------------

-- The valid link of the request's header x-orchados-pruning-link, else null.
-- Validation and hashing as public.contract_sweep_ticket_orders(). Not
-- callable from the API: only the view and the storage policy's helper use it.
create function public.pruning_link_from_header()
returns private.pruning_link
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_headers text := nullif(current_setting('request.headers', true), '');
  v_token text;
  l private.pruning_link;
begin
  if v_headers is null or not pg_input_is_valid(v_headers, 'json') then
    return null;
  end if;
  v_token := v_headers::json ->> 'x-orchados-pruning-link';
  if v_token is null or v_token !~ '^[0-9a-f]{64}$' then
    return null;
  end if;
  select * into l from private.pruning_link x
  where x.token_sha256 = encode(extensions.digest(v_token, 'sha256'), 'hex');
  if not found or not private.pruning_link_valid(l) then
    return null;
  end if;
  return l;
end;
$$;
comment on function public.pruning_link_from_header() is
  'IP22: the valid pruning link of the request header x-orchados-pruning-link, else null. Internal (no API grant).';
revoke all on function public.pruning_link_from_header() from public, anon, authenticated;

-- What the worker's page needs: the parcel name, the link's expiry, whether
-- it is the demo, the parcel's current trees (code, [lng, lat]) and this
-- season's advice (null when none). No owner identity, no other media.
-- Any invalid link: pruning_link_invalid (the reason is not revealed).
create function public.pruning_link_view()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  l private.pruning_link := public.pruning_link_from_header();
  v_asset uuid;
  v_advice jsonb;
begin
  if l.id is null then
    raise exception 'pruning_link_invalid' using errcode = 'P0001';
  end if;
  v_asset := private.pruning_advice_asset(l.parcel_id, (private.pruning_now() at time zone 'Europe/Istanbul')::date);
  if v_asset is not null then
    select jsonb_build_object(
             'asset_id', a.id,
             'object_path', regexp_replace(a.uri, '^storage://media/', ''),
             'scanned_on', coalesce((s.started_at at time zone 'Europe/Istanbul')::date, s.planned_date))
      into v_advice
    from public.asset a join public.session s on s.id = a.session_id
    where a.id = v_asset;
  end if;
  return jsonb_build_object(
    'parcel_name', (select p.name from public.parcel p where p.id = l.parcel_id),
    'expires_at', l.expires_at,
    'demo', private.is_demo_org(l.org_id),
    'trees', coalesce((
      select jsonb_agg(
               jsonb_build_object(
                 'tree_id', t.id,
                 'code', s.code,
                 'position', case when s.position is not null
                               then jsonb_build_array(extensions.st_x(s.position), extensions.st_y(s.position)) end)
               order by s.row_no, s.position_no, s.code)
      from public.tree t join public.slot s on s.id = t.slot_id
      where t.parcel_id = l.parcel_id and t.status = 'active'), '[]'::jsonb),
    'advice', coalesce(v_advice, 'null'::jsonb));
end;
$$;
comment on function public.pruning_link_view() is
  'IP22: the worker''s view of the pruning link in the request header: parcel name, expiry, demo flag, current trees, this season''s advice (or null). Error: pruning_link_invalid.';
revoke all on function public.pruning_link_view() from public;
grant execute on function public.pruning_link_view() to anon, authenticated;

-- The media object path of the header link's advice, else null. Used by the
-- storage policy below.
create function public.pruning_link_object()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select regexp_replace(a.uri, '^storage://media/', '')
  from (select public.pruning_link_from_header() as l) h
  join public.asset a
    on a.id = private.pruning_advice_asset((h.l).parcel_id,
                                           (private.pruning_now() at time zone 'Europe/Istanbul')::date)
  where (h.l).id is not null;
$$;
comment on function public.pruning_link_object() is
  'IP22: the media path of the advice served by the valid pruning link in the request header, else null.';
revoke all on function public.pruning_link_object() from public;
grant execute on function public.pruning_link_object() to anon, authenticated;

create policy media_pruning_link_select on storage.objects for select to anon
  using (bucket_id = 'media' and name = (select public.pruning_link_object()));
comment on policy media_pruning_link_select on storage.objects is
  'IP22: anon with a valid x-orchados-pruning-link header reads that link''s advice object only.';
