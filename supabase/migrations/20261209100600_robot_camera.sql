-- Robot camera (docs/superpowers/specs/2026-12-04-filo-haritasi-design.md §5,
-- work package B; messages docs/arayuzler.md "Robot görev protokolü" › "Kamera";
-- docs/veri-modeli.md "Robot kamerası").
--
-- Ops and field staff of the robot's org ask a robot for a photo (its front
-- camera, or the kit's 360° camera) and watch it live over WebRTC. Owners,
-- viewers and other orgs never see any of it; images go to no LLM.
--
-- 1. public.robot_camera_request: a photo request (pending, done, failed,
--    expired). A pending one older than 60 s counts as expired when read and
--    is written expired by the robot's next request; robot_fetch_order hands
--    the robot only younger ones. A late photo still lands and answers it.
-- 2. public.robot_snapshot: an uploaded photo's record, append-only, keyed by
--    the robot's snapshot_id (a resend is harmless). Kept 30 days.
-- 3. public.robot_video_session: a live view session: 5 minutes, extended by
--    5 up to 30 from its opening; one open per robot. The video never touches
--    the server and is never recorded.
-- 4. Private bucket robot-snapshots, <org_id>/<robot_id>/<sha256>.jpg: the
--    robot uploads into its own folder with its own account (content
--    addressed: an existing object is never replaced), the org's ops and
--    field staff read it (signed URLs). image/jpeg, at most 4 MB (360°; the
--    front camera's 512 KB is robot_report_snapshot's).
-- 5. RPCs: ops_robot_camera_request (ops, field staff; one per robot per
--    10 s), robot_report_snapshot, robot_report_camera_result (the robot);
--    ops_robot_video_open (through the robot-video Edge Function),
--    robot_video_session (the robot, through robot-video `ice`),
--    ops_robot_video_signal, ops_robot_video_extend, ops_robot_video_close
--    (the session's opener). Every public function starts with
--    private.assert_not_demo().
-- 6. robot_fetch_order gains snapshot_prefix (the robot's folder in
--    robot-snapshots: it reads no table, so it learns its org here) and
--    camera_requests (pending, younger than 60 s); an older agent ignores both. On the channel the robot may also send
--    video_signal (its answer, its bye).
-- 7. Retention: rows and objects older than 30 days go, and objects older
--    than 30 days that no row references (a report that never landed). pg_cron
--    robot-snapshot-purge (daily) calls the robot-snapshot-purge Edge
--    Function (Vault robot_snapshot_purge_url, cron secret), which deletes
--    the objects through the Storage API and then the rows
--    (robot_snapshot_purge_due, robot_snapshot_purge_done; service role).
--
-- 8. pg_cron robot-video-expire (every minute) closes sessions past their
--    time that no browser closed.
--
-- Audit: robot.camera_requested, robot.video_opened, robot.video_closed
-- (with the duration; the opener's, or the system's when expired), entity
-- robot.
--
-- Error codes as 20261202120150_robot_rpc.sql: forbidden 42501, not_found
-- P0002, invalid_status P0001, invalid_input 22023 with detail (kind, robot,
-- camera, too_soon, snapshot, bytes, object, camera_result, live, type, sdp,
-- candidate, reason).

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

create table public.robot_camera_request (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  robot_id uuid not null,
  kind text not null check (kind in ('front', 'pano360')),
  requested_by uuid references auth.users (id) on delete set null,
  requested_at timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending', 'done', 'failed', 'expired')),
  -- The robot's failure code (camera_unavailable, camera_busy, too_soon, upload_failed, …).
  message text check (length(message) <= 60),
  snapshot_id uuid,
  answered_at timestamptz,
  foreign key (robot_id, org_id) references public.robot (id, org_id),
  unique (id, robot_id),
  check ((status = 'pending') = (answered_at is null)),
  check ((status = 'done') = (snapshot_id is not null))
);
comment on table public.robot_camera_request is
  'Robot camera: a photo request of ops or field staff to a robot (front or 360°). Pending for 60 s, then expired; done with the snapshot, failed with the robot''s code. Written by RPCs only.';
create index robot_camera_request_robot_idx on public.robot_camera_request (robot_id, requested_at desc);
create index robot_camera_request_org_idx on public.robot_camera_request (org_id);
alter table public.robot_camera_request enable row level security;
select private.attach_demo_guard('public.robot_camera_request');

create table public.robot_snapshot (
  -- The robot's snapshot_id.
  id uuid primary key,
  org_id uuid not null,
  robot_id uuid not null,
  mission_id uuid,
  request_id uuid,
  kind text not null check (kind in ('front', 'pano360')),
  reason text not null check (reason in ('requested', 'self_paused', 'error')),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  bytes integer not null check (bytes > 0 and bytes <= case kind when 'front' then 524288 else 4194304 end),
  width integer not null check (width between 1 and 20000),
  height integer not null check (height between 1 and 20000),
  -- The robot's clock.
  taken_at timestamptz not null,
  received_at timestamptz not null default now(),
  position extensions.geometry(Point, 4326),
  heading_deg real,
  storage_path text not null check (storage_path = org_id || '/' || robot_id || '/' || sha256 || '.jpg'),
  foreign key (robot_id, org_id) references public.robot (id, org_id),
  foreign key (mission_id, robot_id, org_id) references public.robot_mission (id, robot_id, org_id),
  foreign key (request_id, robot_id) references public.robot_camera_request (id, robot_id),
  check ((reason = 'requested') = (request_id is not null))
);
comment on table public.robot_snapshot is
  'Robot camera: a photo the robot uploaded to robot-snapshots (path org/robot/sha256.jpg) and reported. Append-only; rows and objects older than 30 days are deleted (robot-snapshot-purge). Ops and field staff of the org only.';
create index robot_snapshot_robot_idx on public.robot_snapshot (robot_id, taken_at desc);
create index robot_snapshot_org_idx on public.robot_snapshot (org_id);
create index robot_snapshot_mission_idx on public.robot_snapshot (mission_id);
create index robot_snapshot_received_idx on public.robot_snapshot (received_at);
create index robot_snapshot_path_idx on public.robot_snapshot (storage_path);
alter table public.robot_snapshot enable row level security;
select private.attach_demo_guard('public.robot_snapshot');

-- Append-only; the retention purge alone deletes, and only rows past 30 days.
create function private.robot_snapshot_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and old.received_at < now() - interval '30 days' then
    return old;
  end if;
  raise exception 'robot_snapshot is append-only' using errcode = '42501';
end;
$$;
create trigger robot_snapshot_append_only before update or delete on public.robot_snapshot
for each row execute function private.robot_snapshot_guard();

create table public.robot_video_session (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  robot_id uuid not null,
  opened_by uuid references auth.users (id) on delete set null,
  opened_at timestamptz not null default now(),
  expires_at timestamptz not null,
  closed_at timestamptz,
  close_reason text check (close_reason in ('closed', 'expired', 'replaced', 'no_connection', 'robot_ended')),
  foreign key (robot_id, org_id) references public.robot (id, org_id),
  check ((closed_at is null) = (close_reason is null)),
  check (expires_at > opened_at and expires_at <= opened_at + interval '30 minutes')
);
comment on table public.robot_video_session is
  'Robot camera: a live view session (WebRTC between the opener''s browser and the robot; nothing recorded). 5 minutes, extended up to 30; one open per robot. Written by RPCs only.';
create unique index robot_video_session_one_open on public.robot_video_session (robot_id) where closed_at is null;
create index robot_video_session_org_idx on public.robot_video_session (org_id);
alter table public.robot_video_session enable row level security;
select private.attach_demo_guard('public.robot_video_session');

-- Reading: the org's ops and field staff. No direct writes.
revoke all on public.robot_camera_request, public.robot_snapshot, public.robot_video_session
  from anon, authenticated;
grant select on public.robot_camera_request, public.robot_snapshot, public.robot_video_session
  to authenticated, service_role;
create policy robot_camera_request_select on public.robot_camera_request for select to authenticated
using (org_id in (select authz.user_org_ids('{ops,field_staff}')));
create policy robot_snapshot_select on public.robot_snapshot for select to authenticated
using (org_id in (select authz.user_org_ids('{ops,field_staff}')));
create policy robot_video_session_select on public.robot_video_session for select to authenticated
using (org_id in (select authz.user_org_ids('{ops,field_staff}')));

-- ---------------------------------------------------------------------------
-- 2. Bucket robot-snapshots
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('robot-snapshots', 'robot-snapshots', false, 4194304, array['image/jpeg'])
on conflict (id) do nothing;

-- The caller is the active robot of the path's folders <org_id>/<robot_id>/.
create function authz.robot_snapshot_own_path(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.robot r
    where r.auth_user_id = (select auth.uid()) and r.active
      and r.org_id = authz.uuid_or_null((storage.foldername(p_name))[1])
      and r.id = authz.uuid_or_null((storage.foldername(p_name))[2])
  );
$$;
comment on function authz.robot_snapshot_own_path(text) is
  'Robot camera: the caller is the active robot whose folder <org_id>/<robot_id>/ holds p_name (robot-snapshots policies).';
revoke all on function authz.robot_snapshot_own_path(text) from public, anon;
grant execute on function authz.robot_snapshot_own_path(text) to authenticated, service_role;

create policy robot_snapshots_select on storage.objects for select to authenticated
  using (
    bucket_id = 'robot-snapshots' and not (select authz.is_demo_user())
    and (
      authz.uuid_or_null((storage.foldername(objects.name))[1]) in (select authz.user_org_ids('{ops,field_staff}'))
      or authz.robot_snapshot_own_path(objects.name)
    )
  );
-- The robot only, into its own folder, named by the content's sha256. No
-- update or delete policy: an object is never replaced; the purge deletes
-- with the service role.
create policy robot_snapshots_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'robot-snapshots' and not (select authz.is_demo_user())
    and objects.name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f]{64}\.jpg$'
    and authz.robot_snapshot_own_path(objects.name)
  );

-- ---------------------------------------------------------------------------
-- 3. Helpers
-- ---------------------------------------------------------------------------

-- The robot the caller may use the camera of: ops or field staff of its org.
-- not_found for everyone else, whether or not the robot exists.
create function private.robot_for_camera_staff(p_robot_id uuid, p_lock boolean default false)
returns public.robot
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.robot;
begin
  select * into r from public.robot x where x.id = p_robot_id;
  if not found or r.org_id not in (select authz.user_org_ids('{ops,field_staff}')) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p_lock then
    select * into r from public.robot x where x.id = p_robot_id for update;
  end if;
  return r;
end;
$$;

-- The robot's last reported camera capability `p_cap` (front, live, pano360).
create function private.robot_camera_can(p_robot_id uuid, p_cap text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select s.state -> 'camera' -> p_cap = 'true'::jsonb
    from public.robot_state s where s.robot_id = p_robot_id), false);
$$;

create function private.robot_camera_request_message(c public.robot_camera_request)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('schema', 'orchados.robot/1', 'robot_id', c.robot_id,
    'ts', private.robot_ts(now()), 'request_id', c.id, 'kind', c.kind);
$$;

-- A protocol position {lat, lon, fix, sigma_m?} or JSON null.
create function private.robot_json_position_ok(p jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when coalesce(jsonb_typeof(p), 'null') = 'null' then true
    when jsonb_typeof(p) <> 'object' then false
    when jsonb_typeof(p -> 'lat') <> 'number' or jsonb_typeof(p -> 'lon') <> 'number' then false
    else (p ->> 'lat')::numeric between -90 and 90 and (p ->> 'lon')::numeric between -180 and 180
  end;
$$;

-- A session the caller opened (not_found otherwise), locked.
create function private.robot_video_own_session(p_session_id uuid)
returns public.robot_video_session
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.robot_video_session;
begin
  select * into v from public.robot_video_session x
  where x.id = p_session_id and x.opened_by = (select auth.uid())
    and x.org_id in (select authz.user_org_ids('{ops,field_staff}'))
  for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  return v;
end;
$$;

-- Closes a session (reason, or expired when its time is up), audits it with
-- its duration and tells the robot (bye) unless its time is up. The caller
-- holds the row lock. The event is the opener's (a replacement names the new
-- opener in replaced_by); an expiry is the system's, whoever notices it (the
-- opener's browser, the next open, or the robot-video-expire job).
create function private.robot_video_close(v public.robot_video_session, p_reason text, p_actor uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := case when v.expires_at <= now() then 'expired' else p_reason end;
  v_end timestamptz := least(now(), v.expires_at);
  v_actor uuid := case when v_reason = 'expired' then null else v.opened_by end;
begin
  update public.robot_video_session x set closed_at = now(), close_reason = v_reason where x.id = v.id;
  perform private.audit(v.org_id, v_actor, case when v_actor is null then 'system' else 'ops' end,
    'robot.video_closed', 'robot', v.robot_id,
    jsonb_build_object('session_id', v.id, 'reason', v_reason,
      'duration_s', greatest(0, floor(extract(epoch from v_end - v.opened_at)))::integer)
    || case when v_reason = 'replaced' and p_actor is not null
         then jsonb_build_object('replaced_by', p_actor) else '{}'::jsonb end);
  -- Past its time the robot ends the session itself (robot-video ice).
  if v.expires_at > now() then
    perform private.robot_broadcast(v.robot_id, 'video_signal', jsonb_build_object(
      'schema', 'orchados.robot/1', 'robot_id', v.robot_id, 'ts', private.robot_ts(now()),
      'video_session_id', v.id, 'type', 'bye', 'reason', v_reason));
  end if;
end;
$$;

-- pg_cron robot-video-expire (every minute): sessions past their time that no
-- browser closed (tab gone, connection lost) are closed as expired, so
-- robot.video_closed with the duration is always written.
create function private.close_expired_robot_video_sessions()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.robot_video_session;
  n integer := 0;
begin
  for v in
    select * from public.robot_video_session x
    where x.closed_at is null and x.expires_at <= now()
    for update skip locked
  loop
    perform private.robot_video_close(v, 'expired', null);
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Photos
-- ---------------------------------------------------------------------------

create function public.ops_robot_camera_request(p_robot_id uuid, p_kind text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  rb public.robot;
  c public.robot_camera_request;
begin
  perform private.assert_not_demo();
  rb := private.robot_for_camera_staff(p_robot_id);
  if p_kind is null or p_kind not in ('front', 'pano360') then
    raise exception 'invalid_input' using errcode = '22023', detail = 'kind';
  end if;
  -- The robot row lock serialises requests: one per robot per 10 s.
  rb := private.robot_for_camera_staff(p_robot_id, true);
  if not rb.active then
    raise exception 'invalid_input' using errcode = '22023', detail = 'robot';
  end if;
  if not private.robot_camera_can(rb.id, p_kind) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'camera';
  end if;
  if exists (
    select 1 from public.robot_camera_request x
    where x.robot_id = rb.id and x.requested_at > now() - interval '10 seconds'
  ) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'too_soon';
  end if;
  update public.robot_camera_request x set status = 'expired', answered_at = now()
  where x.robot_id = rb.id and x.status = 'pending' and x.requested_at <= now() - interval '60 seconds';
  insert into public.robot_camera_request (org_id, robot_id, kind, requested_by)
  values (rb.org_id, rb.id, p_kind, (select auth.uid()))
  returning * into c;
  perform private.audit(rb.org_id, (select auth.uid()), 'ops', 'robot.camera_requested', 'robot', rb.id,
    jsonb_build_object('request_id', c.id, 'kind', p_kind));
  perform private.robot_broadcast(rb.id, 'camera_request', private.robot_camera_request_message(c));
  return c.id;
end;
$$;
comment on function public.ops_robot_camera_request(uuid, text) is
  'Robot camera: ops or field staff ask an active robot for a photo (front or pano360, as its last state''s camera says): a pending request, then camera_request on the robot''s channel. One per robot per 10 s (too_soon). Returns the request id.';

-- snapshot: the robot uploaded the photo to its folder first; this records it.
create function public.robot_report_snapshot(p_snapshot jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  rb public.robot;
  c public.robot_camera_request;
  m uuid;
  o record;
  v_id uuid := private.robot_json_uuid(p_snapshot -> 'snapshot_id');
  v_request uuid := private.robot_json_uuid(p_snapshot -> 'request_id');
  v_order uuid := private.robot_json_uuid(p_snapshot -> 'order_id');
  v_kind text := p_snapshot ->> 'kind';
  v_reason text := p_snapshot ->> 'reason';
  v_sha text := p_snapshot ->> 'sha256';
  v_bytes bigint := private.robot_json_int(p_snapshot -> 'bytes');
  v_width bigint := private.robot_json_int(p_snapshot -> 'width');
  v_height bigint := private.robot_json_int(p_snapshot -> 'height');
  v_taken timestamptz := private.robot_json_ts(p_snapshot -> 'taken_at');
  v_path text;
  v_owner uuid;
  v_new uuid;
begin
  perform private.assert_not_demo();
  rb := private.robot_for_caller();
  if not private.robot_json_message(p_snapshot) or v_id is null
     or jsonb_typeof(p_snapshot -> 'kind') is distinct from 'string' or v_kind not in ('front', 'pano360')
     or jsonb_typeof(p_snapshot -> 'reason') is distinct from 'string'
     or v_reason not in ('requested', 'self_paused', 'error')
     or (v_request is null and coalesce(jsonb_typeof(p_snapshot -> 'request_id'), 'null') <> 'null')
     or (v_reason = 'requested') <> (v_request is not null)
     or jsonb_typeof(p_snapshot -> 'sha256') is distinct from 'string' or v_sha !~ '^[0-9a-f]{64}$'
     or v_bytes is null or v_width is null or v_height is null
     or v_width not between 1 and 20000 or v_height not between 1 and 20000
     or v_taken is null
     or (v_order is null and coalesce(jsonb_typeof(p_snapshot -> 'order_id'), 'null') <> 'null')
     or not private.robot_json_position_ok(p_snapshot -> 'position')
     or coalesce(jsonb_typeof(p_snapshot -> 'heading_deg'), 'null') not in ('number', 'null')
     or octet_length(p_snapshot::text) > 4096 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'snapshot';
  end if;
  if v_bytes <= 0 or v_bytes > (case v_kind when 'front' then 524288 else 4194304 end) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'bytes';
  end if;

  -- A resend: nothing to do. Another robot's id: not this robot's to reuse.
  select x.robot_id into v_owner from public.robot_snapshot x where x.id = v_id;
  if found then
    if v_owner = rb.id then
      return;
    end if;
    raise exception 'invalid_input' using errcode = '22023', detail = 'snapshot';
  end if;

  if v_request is not null then
    select * into c from public.robot_camera_request x where x.id = v_request and x.robot_id = rb.id for update;
    if not found then
      raise exception 'not_found' using errcode = 'P0002';
    end if;
    if c.kind <> v_kind then
      raise exception 'invalid_input' using errcode = '22023', detail = 'kind';
    end if;
  end if;

  -- The upload: in the robot's folder, of the reported size, a JPEG.
  v_path := rb.org_id || '/' || rb.id || '/' || v_sha || '.jpg';
  select o2.metadata into o from storage.objects o2 where o2.bucket_id = 'robot-snapshots' and o2.name = v_path;
  if not found or (o.metadata ->> 'size') is distinct from v_bytes::text
     or coalesce(o.metadata ->> 'mimetype', '') <> 'image/jpeg' then
    raise exception 'invalid_input' using errcode = '22023', detail = 'object';
  end if;

  -- The robot's own mission only; another robot's order id is not kept.
  if v_order is not null then
    select x.id into m from public.robot_mission x where x.id = v_order and x.robot_id = rb.id;
  end if;

  insert into public.robot_snapshot (id, org_id, robot_id, mission_id, request_id, kind, reason, sha256,
    bytes, width, height, taken_at, position, heading_deg, storage_path)
  values (v_id, rb.org_id, rb.id, m, v_request, v_kind, v_reason, v_sha, v_bytes, v_width, v_height, v_taken,
    case when jsonb_typeof(p_snapshot -> 'position') = 'object' then
      extensions.st_setsrid(extensions.st_makepoint((p_snapshot #>> '{position,lon}')::float8,
        (p_snapshot #>> '{position,lat}')::float8), 4326) end,
    case when jsonb_typeof(p_snapshot -> 'heading_deg') = 'number' then (p_snapshot ->> 'heading_deg')::real end,
    v_path)
  on conflict (id) do nothing
  returning id into v_new;
  if v_new is null then
    return;
  end if;
  -- A late photo still answers its request (also when it was written expired).
  if v_request is not null and c.status in ('pending', 'expired') then
    update public.robot_camera_request x set status = 'done', snapshot_id = v_id, message = null,
      answered_at = now()
    where x.id = v_request;
  end if;
  perform private.robot_broadcast(rb.id, 'snapshot', jsonb_build_object(
    'snapshot_id', v_id, 'request_id', v_request, 'kind', v_kind, 'reason', v_reason));
end;
$$;
comment on function public.robot_report_snapshot(jsonb) is
  'Robot camera (robot): snapshot. Records a photo the robot uploaded to robot-snapshots/<org>/<robot>/<sha256>.jpg (size and type checked against the object; front 512 KB, 360° 4 MB) and answers its request. A resent snapshot_id is a no-op.';

-- camera_result: a failed request (only failures are reported).
create function public.robot_report_camera_result(p_result jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  rb public.robot;
  c public.robot_camera_request;
  v_request uuid := private.robot_json_uuid(p_result -> 'request_id');
  v_message text := private.robot_json_text(p_result -> 'message');
begin
  perform private.assert_not_demo();
  rb := private.robot_for_caller();
  if not private.robot_json_message(p_result) or v_request is null
     or p_result -> 'ok' is distinct from 'false'::jsonb
     or v_message is null or length(v_message) > 60 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'camera_result';
  end if;
  select * into c from public.robot_camera_request x where x.id = v_request and x.robot_id = rb.id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if c.status <> 'pending' then
    return;
  end if;
  update public.robot_camera_request x set status = 'failed', message = v_message, answered_at = now()
  where x.id = c.id;
  perform private.robot_broadcast(rb.id, 'camera_result', jsonb_build_object(
    'request_id', c.id, 'message', v_message));
end;
$$;
comment on function public.robot_report_camera_result(jsonb) is
  'Robot camera (robot): camera_result. A pending request becomes failed with the robot''s code; an answered one stays as it is.';

-- ---------------------------------------------------------------------------
-- 5. Live view
-- ---------------------------------------------------------------------------

-- Called by the robot-video Edge Function (open) with the caller's token.
create function public.ops_robot_video_open(p_robot_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  rb public.robot;
  v public.robot_video_session;
begin
  perform private.assert_not_demo();
  rb := private.robot_for_camera_staff(p_robot_id);
  rb := private.robot_for_camera_staff(p_robot_id, true);
  if not rb.active then
    raise exception 'invalid_input' using errcode = '22023', detail = 'robot';
  end if;
  if not private.robot_camera_can(rb.id, 'live') then
    raise exception 'invalid_input' using errcode = '22023', detail = 'live';
  end if;
  -- One session per robot: an open one is replaced (or was expired).
  for v in
    select * from public.robot_video_session x where x.robot_id = rb.id and x.closed_at is null for update
  loop
    perform private.robot_video_close(v, 'replaced', (select auth.uid()));
  end loop;
  insert into public.robot_video_session (org_id, robot_id, opened_by, expires_at)
  values (rb.org_id, rb.id, (select auth.uid()), now() + interval '5 minutes')
  returning * into v;
  perform private.audit(rb.org_id, (select auth.uid()), 'ops', 'robot.video_opened', 'robot', rb.id,
    jsonb_build_object('session_id', v.id));
  return jsonb_build_object('session_id', v.id, 'expires_at', v.expires_at);
end;
$$;
comment on function public.ops_robot_video_open(uuid) is
  'Robot camera: ops or field staff open a 5 minute live view session of an active robot whose last state says camera.live; an open session of the robot is closed (replaced, bye to the robot). {session_id, expires_at}.';

-- The robot: one of its sessions, still open ({session_id, expires_at});
-- invalid_status once closed or past its time. robot-video `ice` calls it.
create function public.robot_video_session(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  rb public.robot;
  v public.robot_video_session;
begin
  perform private.assert_not_demo();
  rb := private.robot_for_caller();
  select * into v from public.robot_video_session x where x.id = p_session_id and x.robot_id = rb.id;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if v.closed_at is not null or v.expires_at <= now() then
    raise exception 'invalid_status' using errcode = 'P0001';
  end if;
  return jsonb_build_object('session_id', v.id, 'expires_at', v.expires_at);
end;
$$;
comment on function public.robot_video_session(uuid) is
  'Robot camera (robot): its open live view session {session_id, expires_at}; invalid_status when closed or expired.';

-- The opener's offer or late ICE candidate, broadcast to the robot.
create function public.ops_robot_video_signal(p_session_id uuid, p_type text, p_payload jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.robot_video_session;
  v_body jsonb;
begin
  perform private.assert_not_demo();
  v := private.robot_video_own_session(p_session_id);
  if v.closed_at is not null or v.expires_at <= now() then
    raise exception 'invalid_status' using errcode = 'P0001';
  end if;
  if p_type = 'offer' then
    if jsonb_typeof(p_payload -> 'sdp') is distinct from 'string'
       or length(p_payload ->> 'sdp') not between 1 and 16384 then
      raise exception 'invalid_input' using errcode = '22023', detail = 'sdp';
    end if;
    v_body := jsonb_build_object('sdp', p_payload ->> 'sdp');
  elsif p_type = 'ice' then
    if jsonb_typeof(p_payload -> 'candidate') is distinct from 'object'
       or jsonb_typeof(p_payload -> 'candidate' -> 'candidate') is distinct from 'string'
       or length(p_payload -> 'candidate' ->> 'candidate') > 1024
       or coalesce(jsonb_typeof(p_payload -> 'candidate' -> 'sdpMid'), 'null') not in ('string', 'null')
       or coalesce(jsonb_typeof(p_payload -> 'candidate' -> 'sdpMLineIndex'), 'null') not in ('number', 'null') then
      raise exception 'invalid_input' using errcode = '22023', detail = 'candidate';
    end if;
    v_body := jsonb_build_object('candidate', jsonb_build_object(
      'candidate', p_payload -> 'candidate' ->> 'candidate',
      'sdpMid', p_payload -> 'candidate' -> 'sdpMid',
      'sdpMLineIndex', p_payload -> 'candidate' -> 'sdpMLineIndex'));
  else
    -- answer is the robot's (on its channel); bye is ops_robot_video_close.
    raise exception 'invalid_input' using errcode = '22023', detail = 'type';
  end if;
  perform private.robot_broadcast(v.robot_id, 'video_signal', jsonb_build_object(
    'schema', 'orchados.robot/1', 'robot_id', v.robot_id, 'ts', private.robot_ts(now()),
    'video_session_id', v.id, 'type', p_type) || v_body);
end;
$$;
comment on function public.ops_robot_video_signal(uuid, text, jsonb) is
  'Robot camera: the session opener''s offer ({sdp}) or late ICE candidate ({candidate}) to the robot as video_signal. Open sessions only (invalid_status otherwise).';

create function public.ops_robot_video_extend(p_session_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.robot_video_session;
  v_until timestamptz;
begin
  perform private.assert_not_demo();
  v := private.robot_video_own_session(p_session_id);
  if v.closed_at is not null or v.expires_at <= now() then
    raise exception 'invalid_status' using errcode = 'P0001';
  end if;
  v_until := least(greatest(v.expires_at, now()) + interval '5 minutes', v.opened_at + interval '30 minutes');
  update public.robot_video_session x set expires_at = v_until where x.id = v.id;
  return v_until;
end;
$$;
comment on function public.ops_robot_video_extend(uuid) is
  'Robot camera: the opener extends an open session by 5 minutes, at most 30 from its opening. Returns the new end; the robot learns it from robot-video ice.';

create function public.ops_robot_video_close(p_session_id uuid, p_reason text default 'closed')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.robot_video_session;
begin
  perform private.assert_not_demo();
  v := private.robot_video_own_session(p_session_id);
  if p_reason is null or p_reason not in ('closed', 'no_connection', 'robot_ended', 'expired') then
    raise exception 'invalid_input' using errcode = '22023', detail = 'reason';
  end if;
  if v.closed_at is not null then
    return;
  end if;
  perform private.robot_video_close(v, p_reason, (select auth.uid()));
end;
$$;
comment on function public.ops_robot_video_close(uuid, text) is
  'Robot camera: the opener closes the session (closed, no_connection, robot_ended, expired: the browser''s timer; expired whenever past its time), audited with its duration; bye to the robot unless its time is up. Closing a closed session is a no-op.';

-- ---------------------------------------------------------------------------
-- 6. robot_fetch_order and the channel
-- ---------------------------------------------------------------------------

create or replace function public.robot_fetch_order()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  rb public.robot;
  m public.robot_mission;
begin
  perform private.assert_not_demo();
  rb := private.robot_for_caller();
  select * into m from public.robot_mission x
  where x.robot_id = rb.id and x.status in ('dispatched', 'accepted', 'running', 'paused');
  return jsonb_build_object(
    'order', case when m.id is null then null else private.robot_order_message(m) end,
    'commands', coalesce((
      select jsonb_agg(private.robot_instant_action_message(c) order by c.requested_at, c.id)
      from public.robot_mission_command c
      where c.robot_id = rb.id and c.status = 'pending'), '[]'::jsonb),
    -- Camera (additive): where the robot uploads its photos, and pending
    -- photo requests younger than 60 s.
    'snapshot_prefix', rb.org_id || '/' || rb.id || '/',
    'camera_requests', coalesce((
      select jsonb_agg(private.robot_camera_request_message(c) order by c.requested_at, c.id)
      from public.robot_camera_request c
      where c.robot_id = rb.id and c.status = 'pending' and c.requested_at > now() - interval '60 seconds'),
      '[]'::jsonb));
end;
$$;
comment on function public.robot_fetch_order() is
  'Robot bridge (robot): {"order": the open order message or null, "commands": pending instant_action messages, oldest first, "snapshot_prefix": "<org_id>/<robot_id>/" in robot-snapshots, "camera_requests": pending camera_request messages younger than 60 s}.';

-- The robot sends its state and its video signals (answer, bye); see the
-- identity migration for what Realtime enforces on the wire.
do $$
begin
  if to_regclass('realtime.messages') is null then
    raise warning 'robot channel: realtime.messages not found; no channel policies';
    return;
  end if;
  drop policy if exists robot_channel_insert on realtime.messages;
  create policy robot_channel_insert on realtime.messages for insert to authenticated
  with check (
    realtime.messages.extension = 'broadcast'
    and realtime.messages.topic = (select realtime.topic())
    and (realtime.messages.event is null or realtime.messages.event in ('state', 'video_signal'))
    and authz.can_send_robot_channel((select realtime.topic()))
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Retention: 30 days
-- ---------------------------------------------------------------------------

-- Rows past 30 days with their object (remove_object false while a younger
-- row still points at the same object: the same image again), and orphan
-- objects past 30 days that no row references (id null: an upload whose
-- report never landed: refused, the robot deactivated meanwhile, the agent
-- crashed, test rows purged), oldest first.
create function public.robot_snapshot_purge_due(p_limit integer default 500)
returns table (id uuid, storage_path text, remove_object boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.assert_not_demo();
  return query
  select d.id, d.storage_path, d.remove_object
  from (
    select s.id, s.storage_path, not exists (
      select 1 from public.robot_snapshot t
      where t.storage_path = s.storage_path and t.received_at >= now() - interval '30 days') as remove_object,
      s.received_at as at
    from public.robot_snapshot s
    where s.received_at < now() - interval '30 days'
    union all
    select null::uuid, o.name, true, o.created_at
    from storage.objects o
    where o.bucket_id = 'robot-snapshots' and o.created_at < now() - interval '30 days'
      and not exists (select 1 from public.robot_snapshot t where t.storage_path = o.name)
  ) d
  order by d.at, d.storage_path, d.id
  limit greatest(1, least(coalesce(p_limit, 500), 1000));
end;
$$;
comment on function public.robot_snapshot_purge_due(integer) is
  'Robot camera retention (service role): snapshots older than 30 days and whether their object may go, and objects older than 30 days that no snapshot row references (id null).';

-- After the objects are gone: the rows (still past 30 days) of p_ids.
create function public.robot_snapshot_purge_done(p_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  perform private.assert_not_demo();
  delete from public.robot_snapshot s
  where s.id = any(coalesce(p_ids, '{}')) and s.received_at < now() - interval '30 days';
  get diagnostics n = row_count;
  return n;
end;
$$;
comment on function public.robot_snapshot_purge_done(uuid[]) is
  'Robot camera retention (service role): deletes the snapshot rows of p_ids that are past 30 days; returns how many.';

-- pg_cron: daily, when there is something to delete and Vault knows the URL.
create function private.dispatch_robot_snapshot_purge()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  if not exists (select 1 from public.robot_snapshot s where s.received_at < now() - interval '30 days')
     and not exists (
       select 1 from storage.objects o
       where o.bucket_id = 'robot-snapshots' and o.created_at < now() - interval '30 days'
         and not exists (select 1 from public.robot_snapshot t where t.storage_path = o.name)) then
    return null;
  end if;
  select s.decrypted_secret into v_url from vault.decrypted_secrets s where s.name = 'robot_snapshot_purge_url';
  select s.decrypted_secret into v_secret from vault.decrypted_secrets s where s.name = 'orchados_cron_secret';
  if coalesce(v_url, '') = '' or coalesce(v_secret, '') = '' then
    raise warning 'robot-snapshot-purge: Vault robot_snapshot_purge_url or orchados_cron_secret missing';
    return null;
  end if;
  return net.http_post(
    url := v_url,
    headers := jsonb_build_object('content-type', 'application/json', 'x-orchados-cron-secret', v_secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
end;
$$;

select cron.schedule('robot-snapshot-purge', '53 2 * * *', 'select private.dispatch_robot_snapshot_purge()');
select cron.schedule('robot-video-expire', '* * * * *', 'select private.close_expired_robot_video_sessions()');

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

do $$
declare
  f text;
begin
  foreach f in array array[
    'private.robot_snapshot_guard()',
    'private.robot_for_camera_staff(uuid, boolean)',
    'private.robot_camera_can(uuid, text)',
    'private.robot_camera_request_message(public.robot_camera_request)',
    'private.robot_json_position_ok(jsonb)',
    'private.robot_video_own_session(uuid)',
    'private.robot_video_close(public.robot_video_session, text, uuid)',
    'private.close_expired_robot_video_sessions()',
    'private.dispatch_robot_snapshot_purge()'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
  foreach f in array array[
    'public.ops_robot_camera_request(uuid, text)',
    'public.robot_report_snapshot(jsonb)',
    'public.robot_report_camera_result(jsonb)',
    'public.ops_robot_video_open(uuid)',
    'public.robot_video_session(uuid)',
    'public.ops_robot_video_signal(uuid, text, jsonb)',
    'public.ops_robot_video_extend(uuid)',
    'public.ops_robot_video_close(uuid, text)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
  foreach f in array array[
    'public.robot_snapshot_purge_due(integer)',
    'public.robot_snapshot_purge_done(uuid[])'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end;
$$;
