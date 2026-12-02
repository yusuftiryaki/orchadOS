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
