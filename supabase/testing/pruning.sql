-- Pruning link test helper (IP22, docs/superpowers/specs/2026-12-02-budama-usta-baglantisi-design.md):
-- local and CI databases only, like the rest of this folder (README.md).
-- Browser tests need a link to a demo parcel without signing in as the demo
-- org's ops persona; this inserts one as back office would (created_role
-- 'ops', no creator) and returns the plain token once.

create schema if not exists testing;
revoke all on schema testing from public;
grant usage on schema testing to service_role;

create or replace function testing.pruning_link_for(p_parcel_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_token text;
begin
  select org_id into v_org from public.parcel where id = p_parcel_id;
  if v_org is null then
    raise exception 'no parcel %', p_parcel_id;
  end if;
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into private.pruning_link (parcel_id, org_id, token_sha256, created_by, created_role, expires_at)
  values (p_parcel_id, v_org, encode(extensions.digest(v_token, 'sha256'), 'hex'), null, 'ops',
          coalesce(private.pruning_link_expiry(v_org, now()), now() + interval '1 day'));
  return v_token;
end;
$$;

revoke all on function testing.pruning_link_for(uuid) from public;
grant execute on function testing.pruning_link_for(uuid) to service_role;

-- A role in an org for a local test user, by e-mail, and its removal: the
-- pruning link browser test makes the local ops user ops of the demo org for
-- its run (IP22). Idempotent both ways.
create or replace function testing.grant_org_role(p_email text, p_org uuid, p_role public.org_role)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
begin
  select id into v_user from auth.users where email = lower(p_email);
  if v_user is null then
    raise exception 'no user %', p_email;
  end if;
  insert into public.membership (org_id, user_id, role)
  values (p_org, v_user, p_role)
  on conflict (org_id, user_id, role) do nothing;
end;
$$;

create or replace function testing.revoke_org_role(p_email text, p_org uuid, p_role public.org_role)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.membership m
  using auth.users u
  where u.email = lower(p_email) and m.user_id = u.id and m.org_id = p_org and m.role = p_role;
end;
$$;

revoke all on function testing.grant_org_role(text, uuid, public.org_role) from public;
revoke all on function testing.revoke_org_role(text, uuid, public.org_role) from public;
grant execute on function testing.grant_org_role(text, uuid, public.org_role) to service_role;
grant execute on function testing.revoke_org_role(text, uuid, public.org_role) to service_role;
