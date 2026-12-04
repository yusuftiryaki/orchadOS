-- İP17 single-tree 3D (docs/superpowers/specs/2026-12-04-tek-agac-design.md §3.2):
-- tree_clouds follows exactly the rules of world_cloud. Like the world cloud it
-- carries no capture time, no trajectory and no frame order (H05), so parcel
-- readers (owner, shareholder, viewer, demo visitor) read and sign the file of
-- a published visit; org roles read all.
--
-- 1. asset_parcel_reader_kinds (latest: 20261107500100) also lets tree_clouds
--    rows through; asset_select still limits parcel readers to published
--    visits and asset_not_hidden to media that are not hidden.
-- 2. authz.parcel_reader_media_object (latest: 20261118100000) signs the file
--    of a published visit while its registration run (pose.registration_id), if
--    any, is the session's accepted run.
-- 3. private.media_target (latest: 20261107500100): ops can hide it (T20, H01).
-- The registration gate on rows (asset_lidar_registration_gate, 20261118100000)
-- is kind-independent and already covers it. No new table.

-- 1. Rows ------------------------------------------------------------------------------

drop policy asset_parcel_reader_kinds on public.asset;
create policy asset_parcel_reader_kinds on public.asset as restrictive for select to authenticated
  using (
    org_id in (select authz.user_org_ids())
    or kind in ('tree_crop', 'photo', 'world_cloud', 'tree_clouds')
  );
comment on policy asset_parcel_reader_kinds on public.asset is
  'T23 (H05), İP17: parcel readers read crops, photos and the timeless 3D world cloud and tree clouds; panoramas through portal_panorama_frames (no capture time), trajectories and raw point clouds never.';

-- 2. Files ------------------------------------------------------------------------------

create or replace function authz.parcel_reader_media_object(p_org_id uuid, p_parcel_id uuid, p_hash text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.asset a
    where a.org_id = p_org_id and a.content_hash = p_hash and a.parcel_id = p_parcel_id
      and a.kind in ('panorama', 'world_cloud', 'tree_clouds')
      and a.session_id in (select authz.user_published_session_ids())
      and ((a.pose ->> 'registration_id') is null
           or (a.pose ->> 'registration_id') in (select r::text from authz.accepted_lidar_registration_ids() r))
  ) or exists (
    select 1 from public.capture c
    where c.org_id = p_org_id and c.content_hash = p_hash and c.parcel_id = p_parcel_id
      and c.kind = 'photo' and c.tree_id is not null
      and c.session_id in (select authz.user_published_session_ids())
  );
$$;

-- 3. Hiding -----------------------------------------------------------------------------

create or replace function private.media_target(p_id uuid)
returns table (target_table text, org_id uuid, parcel_id uuid, session_id uuid, kind text)
language sql
stable
security definer
set search_path = ''
as $$
  select 'asset', a.org_id, a.parcel_id, a.session_id, a.kind::text
  from public.asset a
  where a.id = p_id and a.kind in ('panorama', 'tree_crop', 'photo', 'world_cloud', 'tree_clouds')
  union all
  select 'capture', c.org_id, c.parcel_id, c.session_id, c.kind::text
  from public.capture c where c.id = p_id and c.kind = 'photo'
$$;
