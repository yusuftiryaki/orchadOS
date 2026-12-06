-- Robot working hours 07:00-24:00, package N: owner notices for evening and
-- night robot work (docs/superpowers/specs/2026-12-06-calisma-saatleri-design.md
-- §6; the orchard owner's answers docs/uzman-ajan-onerileri.md §14.10).
--
-- 1. private.sunset_at(day, lat, lon): the sunrise equation of
--    supabase/functions/_shared/workability/sun.ts ported line by line (upper
--    limb, refraction -0.833°, about two minutes in Turkey), so that the
--    evening cut in SQL and the weather rules agree. private.parcel_sunset:
--    at the parcel's weather point (boundary centroid, else its position);
--    without one, Gaziantep's centre (the pilot region).
-- 2. Quiet hours: owner-facing robot and planner messages (the service_* and
--    robot_* templates, private.notification_quiet_templates) are held from
--    22:00 to 08:00 local and go at 08:00. A BEFORE trigger on
--    public.notification moves next_attempt_at of a pending held message out
--    of the quiet hours, on insert, on a retry (notification_report) and on
--    ops' retry. The emergency class (private.notification_emergency_templates:
--    fire or smoke, robot taken or tampered with, robot left the parcel,
--    spill) is exempt; it is empty until the robot reports those events.
--    The two robot notices expire instead of waiting
--    (private.notification_expires_at): the evening notice at 22:00 of its
--    day, the morning summary at 12:00 of the morning. The trigger fails a
--    message whose next attempt would fall after that (last_error expired);
--    private.dispatch_notifications fails the pending ones whose time passed.
-- 3. private.enqueue_robot_evening_notices(now): from 18:00 to 22:00 local,
--    one robot_evening_notice per owner (org, user) and day listing today's
--    planned robot work: committed or dispatched assignments, committed by
--    18:00, with today's slots ending after sunset and after 18:00. The time
--    range is the evening part: from the first such slot's start (not before
--    18:00) to the last end (local HH:MM; midnight shows 24:00). Only planned
--    work: without the planner's slots (ops' own dispatch, planner off) no
--    time is known and no evening notice goes; the morning summary still
--    covers such work from the mission's events.
-- 4. private.enqueue_robot_morning_summaries(now): from 07:50 to 12:00 local
--    (queued in the quiet hours, so it goes at 08:00), one
--    robot_morning_summary per owner and day for last night's work after
--    sunset: yesterday's evening set as it stood at 18:00 (assignments open at
--    18:00, any later state) and requests whose mission reported `running`
--    after yesterday's sunset. Outcome per request, never robot internals:
--    done (request done, assignment done or latest mission done since
--    yesterday noon), problem (assignment failed or latest mission failed,
--    aborted or rejected since yesterday noon), continues (request scheduled,
--    open mission, dispatched assignment), not_done (anything else).
--    The summary replaces the night's held service_completed and
--    service_postponed messages of the requests it lists (status
--    superseded): one message at 08:00, not two.
-- 3-4. Items: parcel names without control characters, cut to 40 characters;
--    at most five items and about 420 characters of items, `more` counts the
--    rest. Idempotent: the ref_id comes from the template, org, user and day
--    (notification_ref_once). An owner with parcels in two orgs gets one
--    message per org (the phone is per org, private.owner_profile).
-- 5. pg_cron: robot-evening-notice every 10 minutes 18:00-19:50 local;
--    robot-morning-summary at 07:50 and every 10 minutes 08:00-09:50 local
--    (Turkey is UTC+3 all year; the schedules are in UTC). The later runs only
--    catch up a missed one.
-- 6. public.service_request_plan(request): the owner portal's planned time
--    ranges of a scheduled request (its committed or dispatched assignment's
--    slots) with the parcel's sunset and whether the range runs past it.
-- 7. public.notification.vars may carry items (the notices' list) and more.
--
-- Demo: demo orgs and demo accounts get no notices (private.is_demo_org,
-- authz.is_demo_account), as every other enqueue. No new table.

-- ---------------------------------------------------------------------------
-- 1. Sunset
-- ---------------------------------------------------------------------------

create function private.sunset_at(p_day date, p_lat double precision, p_lon double precision)
returns timestamptz
language plpgsql
immutable
set search_path = ''
as $$
declare
  -- Days since 1970-01-01 of the local day; 10957 = 2000-01-01.
  v_mean double precision := (p_day - date '1970-01-01') - 10957 - p_lon / 360;
  v_anomaly double precision;
  v_centre double precision;
  v_longitude double precision;
  v_transit double precision;
  v_sin_decl double precision;
  v_cos_decl double precision;
  v_cos_angle double precision;
  v_angle double precision;
begin
  v_anomaly := radians(357.5291 + 0.98560028 * v_mean);
  v_centre := 1.9148 * sin(v_anomaly) + 0.02 * sin(2 * v_anomaly) + 0.0003 * sin(3 * v_anomaly);
  v_longitude := v_anomaly + radians(v_centre + 180 + 102.9372);
  v_transit := 2451545 + v_mean + 0.0053 * sin(v_anomaly) - 0.0069 * sin(2 * v_longitude);
  v_sin_decl := sin(v_longitude) * sin(radians(23.4397));
  v_cos_decl := sqrt(1 - v_sin_decl * v_sin_decl);
  v_cos_angle := (sin(radians(-0.833)) - sin(radians(p_lat)) * v_sin_decl) / (cos(radians(p_lat)) * v_cos_decl);
  v_angle := degrees(acos(least(1, greatest(-1, v_cos_angle))));
  -- Julian day 2440587.5 is the epoch.
  return to_timestamp((v_transit + v_angle / 360 - 2440587.5) * 86400);
end;
$$;
comment on function private.sunset_at(date, double precision, double precision) is
  'Sunset of a local day at a place; the sunrise equation of supabase/functions/_shared/workability/sun.ts (about two minutes in Turkey).';

create function private.parcel_sunset(p_parcel_id uuid, p_day date)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select private.sunset_at(p_day,
    coalesce(extensions.st_y(pt), 37.066), coalesce(extensions.st_x(pt), 37.383))
  from (select private.weather_parcel_point(p_parcel_id) as pt) x;
$$;
comment on function private.parcel_sunset(uuid, date) is
  'Sunset at the parcel''s weather point (boundary centroid, else position; without one Gaziantep''s centre).';

-- ---------------------------------------------------------------------------
-- 2. Quiet hours and expiry
-- ---------------------------------------------------------------------------

-- Owner-facing robot and planner messages: held 22:00-08:00 local.
create function private.notification_quiet_templates()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    'service_scheduled', 'service_postponed', 'service_unavailable', 'service_completed', 'service_cancelled',
    'robot_evening_notice', 'robot_morning_summary'
  ]::text[];
$$;
comment on function private.notification_quiet_templates() is
  'Templates held during the quiet hours 22:00-08:00 local (owner-facing robot and planner messages).';

-- The emergency class: sent at once, also at night (the owner: "gece telefon
-- yalnız gerçek acilde"). Intended members, once the robot reports them:
-- fire or smoke, robot taken or tampered with, robot left the parcel, spill.
-- Empty on purpose: nothing produces those events yet.
create function private.notification_emergency_templates()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[]::text[];
$$;
comment on function private.notification_emergency_templates() is
  'Emergency templates exempt from the quiet hours (fire or smoke, robot taken or tampered with, robot left the parcel, spill); empty until the robot reports them.';

-- The time a held message may go: p_at itself outside 22:00-08:00 local,
-- else 08:00 local of the next morning.
create function private.notification_quiet_release(p_template text, p_at timestamptz)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select case
    when not (p_template = any (private.notification_quiet_templates()))
      or p_template = any (private.notification_emergency_templates()) then p_at
    when extract(hour from p_at at time zone 'Europe/Istanbul') >= 22 then
      (((p_at at time zone 'Europe/Istanbul')::date + 1) + time '08:00') at time zone 'Europe/Istanbul'
    when extract(hour from p_at at time zone 'Europe/Istanbul') < 8 then
      ((p_at at time zone 'Europe/Istanbul')::date + time '08:00') at time zone 'Europe/Istanbul'
    else p_at
  end;
$$;
comment on function private.notification_quiet_release(text, timestamptz) is
  'Quiet hours: p_at, or 08:00 local after it when a held template would go between 22:00 and 08:00.';

-- When a robot notice stops being true: the evening notice at 22:00 of its
-- day ("Bu akşam ..."), the morning summary at 12:00 of the morning after its
-- night ("Dün akşamki ..."). Null: no expiry.
create function private.notification_expires_at(p_template text, p_vars jsonb)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select case
    when coalesce(p_vars ->> 'date', '') !~ '^\d{4}-\d{2}-\d{2}$' then null
    when p_template = 'robot_evening_notice' then
      ((p_vars ->> 'date')::date + time '22:00') at time zone 'Europe/Istanbul'
    when p_template = 'robot_morning_summary' then
      ((p_vars ->> 'date')::date + 1 + time '12:00') at time zone 'Europe/Istanbul'
  end;
$$;
comment on function private.notification_expires_at(text, jsonb) is
  'Robot notices: the evening notice expires at 22:00 of its day, the morning summary at 12:00 of the morning; null otherwise.';

-- Security definer: the service role and other writers of the queue have no
-- execute on the private helpers.
create function private.notification_quiet_hours()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_expires timestamptz;
begin
  if new.status = 'pending' then
    new.next_attempt_at := private.notification_quiet_release(new.template::text, new.next_attempt_at);
    v_expires := private.notification_expires_at(new.template::text, new.vars);
    if v_expires is not null and new.next_attempt_at >= v_expires then
      new.status := 'failed';
      new.last_error := 'expired';
      new.locked_until := null;
    end if;
  end if;
  return new;
end;
$$;
create trigger notification_quiet_hours
before insert or update of next_attempt_at, status on public.notification
for each row execute function private.notification_quiet_hours();

-- As 20261023140200_phone_login.sql, plus: pending robot notices whose time
-- passed fail as expired before the sender is called.
create or replace function private.dispatch_notifications()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_key text;
begin
  delete from private.message_outbox where created_at < now() - interval '7 days';
  delete from private.phone_login_attempt where created_at < now() - interval '1 day';

  update public.notification n
  set status = 'failed', last_error = 'expired', locked_until = null
  where n.status = 'pending'
    and n.template in ('robot_evening_notice', 'robot_morning_summary')
    and now() >= private.notification_expires_at(n.template::text, n.vars);

  if not exists (
    select 1 from public.notification n
    where n.status = 'pending' and n.next_attempt_at <= now()
      and (n.locked_until is null or n.locked_until < now())
  ) then
    return null;
  end if;

  select s.decrypted_secret into v_url from vault.decrypted_secrets s where s.name = 'notifications_dispatch_url';
  select s.decrypted_secret into v_key from vault.decrypted_secrets s where s.name = 'notifications_service_key';
  if coalesce(v_url, '') = '' or coalesce(v_key, '') = '' then
    return null;
  end if;

  return net.http_post(
    url := v_url,
    headers := jsonb_build_object('content-type', 'application/json', 'authorization', 'Bearer ' || v_key),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. vars: items and more
-- ---------------------------------------------------------------------------

alter table public.notification drop constraint notification_vars_check;
alter table public.notification add constraint notification_vars_check
  check (jsonb_typeof(vars) = 'object'
    and (vars - array['parcel_name', 'date', 'path', 'ref', 'days', 'service', 'items', 'more']) = '{}'::jsonb
    and (not vars ? 'days' or (jsonb_typeof(vars -> 'days') = 'number' and (vars ->> 'days')::numeric between 2 and 14))
    and (not vars ? 'items' or (jsonb_typeof(vars -> 'items') = 'array' and jsonb_array_length(vars -> 'items') between 1 and 5))
    and (not vars ? 'more' or (jsonb_typeof(vars -> 'more') = 'number' and (vars ->> 'more')::numeric between 1 and 99)));
comment on column public.notification.vars is
  'parcel_name, date (YYYY-MM-DD), path (portal path), ref (document number), days (service_scheduled of a job over 2..14 days), service (service notices), items (robot notices: up to 5 of {parcel, service, from, to} or {parcel, service, outcome}), more (items left out); nothing else.';

-- ---------------------------------------------------------------------------
-- 3-4. Evening notice and morning summary
-- ---------------------------------------------------------------------------

-- The idempotency key of a daily owner notice.
create function private.robot_notice_ref(p_template text, p_org_id uuid, p_user_id uuid, p_day date)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select md5(p_template || ':' || p_org_id::text || ':' || p_user_id::text || ':' || p_day::text)::uuid;
$$;

-- A service's name in a robot notice (letters and spaces, as messaging.ts).
create function private.robot_notice_service(p_service_type_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select case when t.notice_name ~ '^[a-zçğıöşüâîû ]{3,40}$' then t.notice_name end
  from public.service_type t where t.id = p_service_type_id;
$$;

-- A parcel's name in a robot notice: control characters (line breaks, tabs)
-- become spaces, cut to 40 characters; never empty.
create function private.robot_notice_parcel(p_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(nullif(btrim(left(btrim(regexp_replace(p_name, '[[:cntrl:]]+', ' ', 'g')), 40)), ''), 'Bahçe');
$$;

-- The evening set of a day: per request, the evening part of the day's
-- planned range (slots ending after sunset and after 18:00; from their first
-- start, not before 18:00, to their last end) of an assignment committed by
-- 18:00. p_as_of_cut false (the evening notice): committed or dispatched
-- now. True (the morning summary): any later state, but open at 18:00 (an
-- assignment moved or ended before then is not part of that evening).
create function private.robot_evening_work(p_day date, p_as_of_cut boolean)
returns table (org_id uuid, parcel_id uuid, service_request_id uuid, starts_at timestamptz, ends_at timestamptz)
language sql
stable
set search_path = ''
as $$
  with cut as (
    select (p_day + time '18:00') at time zone 'Europe/Istanbul' as cutoff
  ),
  slot as (
    select a.id, a.org_id, a.parcel_id, a.service_request_id, cut.cutoff,
      (sl ->> 'start')::timestamptz as s, (sl ->> 'end')::timestamptz as e,
      greatest(cut.cutoff, private.parcel_sunset(a.parcel_id, p_day)) as evening_from
    from public.plan_assignment a
    cross join cut
    cross join lateral jsonb_array_elements(a.slots) sl
    where a.slots is not null
      and a.robot_id is not null
      and coalesce(a.committed_at, a.created_at) <= cut.cutoff
      and (case when p_as_of_cut
             then a.status <> 'proposed' and (a.ended_at is null or a.ended_at > cut.cutoff)
             else a.status in ('committed', 'dispatched') end)
      and sl ->> 'day' = to_char(p_day, 'YYYY-MM-DD')
      and not private.is_demo_org(a.org_id)
  ),
  work as (
    select s.org_id, s.parcel_id, s.service_request_id,
      greatest(min(s.s), min(s.cutoff)) as starts_at, max(s.e) as ends_at
    from slot s
    where s.e > s.evening_from
    group by s.id, s.org_id, s.parcel_id, s.service_request_id
  )
  -- A request with more than one such row (moved and replanned): the latest range.
  select distinct on (w.service_request_id) w.org_id, w.parcel_id, w.service_request_id, w.starts_at, w.ends_at
  from work w
  order by w.service_request_id, w.ends_at desc;
$$;

-- Local HH:MM of a slot edge on its day; midnight at the end shows 24:00.
create function private.robot_notice_clock(p_at timestamptz, p_day date)
returns text
language sql
stable
set search_path = ''
as $$
  select case when (p_at at time zone 'Europe/Istanbul')::date > p_day then '24:00'
    else to_char(p_at at time zone 'Europe/Istanbul', 'HH24:MI') end;
$$;

-- The evening notice's items per owner: listed = in the message (at most five
-- and about 420 characters of items; the first always), the rest is `more`.
create function private.robot_evening_items(p_day date)
returns table (org_id uuid, user_id uuid, parcel_id uuid, item jsonb, n bigint, listed boolean)
language sql
stable
set search_path = ''
as $$
  with items as (
    select w.org_id, pa.user_id, w.parcel_id,
      jsonb_strip_nulls(jsonb_build_object(
        'parcel', private.robot_notice_parcel(p.name),
        'service', private.robot_notice_service(r.service_type_id),
        'from', private.robot_notice_clock(w.starts_at, p_day),
        'to', private.robot_notice_clock(w.ends_at, p_day))) as item,
      row_number() over (partition by w.org_id, pa.user_id order by w.starts_at, p.name, w.service_request_id) as n
    from private.robot_evening_work(p_day, false) w
    join public.service_request r on r.id = w.service_request_id
    join public.parcel p on p.id = w.parcel_id
    join public.parcel_access pa on pa.parcel_id = w.parcel_id and pa.role = 'owner'
    where not authz.is_demo_account(pa.user_id)
  )
  select i.org_id, i.user_id, i.parcel_id, i.item, i.n,
    i.n = 1 or (i.n <= 5 and sum(length(i.item ->> 'parcel') + length(coalesce(i.item ->> 'service', 'robot işi')) + 30)
      over (partition by i.org_id, i.user_id order by i.n) <= 420)
  from items i;
$$;

-- The morning summary's items per owner (as above), with the request number
-- the summary covers.
create function private.robot_morning_items(p_now timestamptz)
returns table (org_id uuid, user_id uuid, parcel_id uuid, number text, item jsonb, n bigint, listed boolean)
language sql
stable
set search_path = ''
as $$
  with bounds as (
    select x.today - 1 as day,
      (x.today + time '07:00') at time zone 'Europe/Istanbul' as morning,
      ((x.today - 1) + time '12:00') at time zone 'Europe/Istanbul' as noon
    from (select (p_now at time zone 'Europe/Istanbul')::date as today) x
  ),
  night as (
    select w.org_id, w.parcel_id, w.service_request_id
    from bounds b cross join lateral private.robot_evening_work(b.day, true) w
    union
    select m.org_id, m.parcel_id, m.service_request_id
    from public.robot_mission m cross join bounds b
    where m.service_request_id is not null
      and m.dispatched_at < b.morning
      and (m.finished_at is null or m.finished_at > b.noon)
      and not private.is_demo_org(m.org_id)
      and exists (
        select 1 from public.robot_mission_event e
        where e.mission_id = m.id and e.kind = 'state' and e.mission_state = 'running'
          and e.created_at >= private.parcel_sunset(m.parcel_id, b.day) and e.created_at < b.morning)
  ),
  outcome as (
    select n.org_id, n.parcel_id, r.number, r.service_type_id,
      case
        when r.status = 'done'
          or exists (
            select 1 from public.plan_assignment a
            where a.service_request_id = r.id and a.status = 'done' and a.ended_at >= b.noon)
          or (lm.status = 'done' and lm.finished_at >= b.noon)
          then 'done'
        when exists (
            select 1 from public.plan_assignment a
            where a.service_request_id = r.id and a.status = 'failed' and a.ended_at >= b.noon)
          or (lm.status in ('failed', 'aborted', 'rejected') and coalesce(lm.finished_at, lm.dispatched_at) >= b.noon)
          then 'problem'
        when r.status = 'scheduled' and lm.status in ('dispatched', 'accepted', 'running', 'paused')
          and exists (
            select 1 from public.plan_assignment a
            where a.service_request_id = r.id and a.status = 'dispatched')
          then 'continues'
        else 'not_done'
      end as outcome
    from night n
    cross join bounds b
    join public.service_request r on r.id = n.service_request_id
    left join lateral (
      select m.status, m.finished_at, m.dispatched_at
      from public.robot_mission m
      where m.service_request_id = r.id and m.dispatched_at < p_now
      order by m.dispatched_at desc
      limit 1
    ) lm on true
  ),
  items as (
    select o.org_id, pa.user_id, o.parcel_id, o.number,
      jsonb_strip_nulls(jsonb_build_object(
        'parcel', private.robot_notice_parcel(p.name),
        'service', private.robot_notice_service(o.service_type_id),
        'outcome', o.outcome)) as item,
      row_number() over (partition by o.org_id, pa.user_id
        -- Problems first, then what remains, then what is done.
        order by array_position(array['problem', 'not_done', 'continues', 'done'], o.outcome), p.name,
          o.number) as n
    from outcome o
    join public.parcel p on p.id = o.parcel_id
    join public.parcel_access pa on pa.parcel_id = o.parcel_id and pa.role = 'owner'
    where not authz.is_demo_account(pa.user_id)
  )
  select i.org_id, i.user_id, i.parcel_id, i.number, i.item, i.n,
    i.n = 1 or (i.n <= 5 and sum(length(i.item ->> 'parcel') + length(coalesce(i.item ->> 'service', 'robot işi')) + 30)
      over (partition by i.org_id, i.user_id order by i.n) <= 420)
  from items i;
$$;

create function private.enqueue_robot_evening_notices(p_now timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_day date := (p_now at time zone 'Europe/Istanbul')::date;
  v_local time := (p_now at time zone 'Europe/Istanbul')::time;
  v_count integer;
begin
  -- 18:00-22:00 local only: after that the notice would be stale.
  if v_local < time '18:00' or v_local >= time '22:00' then
    return 0;
  end if;
  insert into public.notification (org_id, parcel_id, recipient_user_id, channel, template, vars, ref_id,
    next_attempt_at)
  select o.org_id,
    case when cardinality(o.parcels) = 1 then o.parcels[1] end,
    o.user_id,
    case when op.contact_preference = 'whatsapp' then 'whatsapp' else 'sms' end::public.notification_channel,
    'robot_evening_notice',
    jsonb_strip_nulls(jsonb_build_object('date', to_char(v_day, 'YYYY-MM-DD'), 'path', '/portal/hizmetler',
      'items', o.items, 'more', case when o.total > o.shown then least(o.total - o.shown, 99) end)),
    private.robot_notice_ref('robot_evening_notice', o.org_id, o.user_id, v_day),
    p_now
  from (
    select i.org_id, i.user_id,
      jsonb_agg(i.item order by i.n) filter (where i.listed) as items,
      count(*) filter (where i.listed) as shown,
      count(*) as total,
      array_agg(distinct i.parcel_id) as parcels
    from private.robot_evening_items(v_day) i
    group by i.org_id, i.user_id
  ) o
  left join private.owner_profile op on op.org_id = o.org_id and op.user_id = o.user_id
  on conflict do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
comment on function private.enqueue_robot_evening_notices(timestamptz) is
  'pg_cron robot-evening-notice: 18:00-22:00 local, one notice per owner and day listing today''s planned robot work past sunset committed by 18:00.';

create function private.enqueue_robot_morning_summaries(p_now timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (p_now at time zone 'Europe/Istanbul')::date;
  v_local time := (p_now at time zone 'Europe/Istanbul')::time;
  v_quiet_from timestamptz := ((v_today - 1) + time '22:00') at time zone 'Europe/Istanbul';
  v_count integer;
begin
  -- From 07:50 (queued in the quiet hours: it goes at 08:00, after the night's
  -- held messages it replaces are marked) to noon.
  if v_local < time '07:50' or v_local >= time '12:00' then
    return 0;
  end if;
  insert into public.notification (org_id, parcel_id, recipient_user_id, channel, template, vars, ref_id,
    next_attempt_at)
  select o.org_id,
    case when cardinality(o.parcels) = 1 then o.parcels[1] end,
    o.user_id,
    case when op.contact_preference = 'whatsapp' then 'whatsapp' else 'sms' end::public.notification_channel,
    'robot_morning_summary',
    jsonb_strip_nulls(jsonb_build_object('date', to_char(v_today - 1, 'YYYY-MM-DD'), 'path', '/portal/hizmetler',
      'items', o.items, 'more', case when o.total > o.shown then least(o.total - o.shown, 99) end)),
    private.robot_notice_ref('robot_morning_summary', o.org_id, o.user_id, v_today),
    p_now
  from (
    select i.org_id, i.user_id,
      jsonb_agg(i.item order by i.n) filter (where i.listed) as items,
      count(*) filter (where i.listed) as shown,
      count(*) as total,
      array_agg(distinct i.parcel_id) as parcels
    from private.robot_morning_items(p_now) i
    group by i.org_id, i.user_id
  ) o
  left join private.owner_profile op on op.org_id = o.org_id and op.user_id = o.user_id
  on conflict do nothing;
  get diagnostics v_count = row_count;

  -- One message at 08:00, not two: the summary replaces the night's held
  -- "tamamlandı" and "ertelendi" messages of the requests it lists.
  update public.notification h
  set status = 'superseded', locked_until = null
  from private.robot_morning_items(p_now) i
  where i.listed
    and h.status = 'pending'
    and h.template in ('service_completed', 'service_postponed')
    and h.org_id = i.org_id
    and h.recipient_user_id = i.user_id
    and h.vars ->> 'ref' = i.number
    and h.created_at >= v_quiet_from
    and exists (
      select 1 from public.notification s
      where s.recipient_user_id = i.user_id and s.template = 'robot_morning_summary'
        and s.ref_id = private.robot_notice_ref('robot_morning_summary', i.org_id, i.user_id, v_today)
        and s.status in ('pending', 'sent'));
  return v_count;
end;
$$;
comment on function private.enqueue_robot_morning_summaries(timestamptz) is
  'pg_cron robot-morning-summary: 07:50-12:00 local, one summary per owner and day of last night''s robot work after sunset; replaces the night''s held completed / postponed messages of the requests it lists.';

-- ---------------------------------------------------------------------------
-- 6. The owner portal's planned time ranges
-- ---------------------------------------------------------------------------

create function public.service_request_plan(p_request_id uuid)
returns table (day date, starts_at timestamptz, ends_at timestamptz, sunset_at timestamptz, evening boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select x.day, x.starts_at, x.ends_at, x.sunset_at, x.ends_at > x.sunset_at
  from (
    select (sl ->> 'day')::date as day,
      min((sl ->> 'start')::timestamptz) as starts_at,
      max((sl ->> 'end')::timestamptz) as ends_at,
      private.parcel_sunset(a.parcel_id, (sl ->> 'day')::date) as sunset_at
    from public.service_request r
    join public.plan_assignment a on a.service_request_id = r.id and a.status in ('committed', 'dispatched')
    cross join lateral jsonb_array_elements(a.slots) sl
    where r.id = p_request_id
      and r.status = 'scheduled'
      and a.slots is not null
      and (r.org_id in (select authz.user_org_ids()) or r.parcel_id in (select authz.user_parcel_ids('{owner}')))
    group by a.parcel_id, (sl ->> 'day')::date
  ) x
  order by x.day;
$$;
comment on function public.service_request_plan(uuid) is
  'Owner portal: the planned time ranges per day of a scheduled request (committed or dispatched assignment), with the parcel''s sunset; empty when not planned or not visible.';

-- ---------------------------------------------------------------------------
-- Grants and schedule
-- ---------------------------------------------------------------------------

revoke all on function private.sunset_at(date, double precision, double precision) from public, anon, authenticated;
revoke all on function private.parcel_sunset(uuid, date) from public, anon, authenticated;
revoke all on function private.notification_quiet_templates() from public, anon, authenticated;
revoke all on function private.notification_emergency_templates() from public, anon, authenticated;
revoke all on function private.notification_quiet_release(text, timestamptz) from public, anon, authenticated;
revoke all on function private.notification_expires_at(text, jsonb) from public, anon, authenticated;
revoke all on function private.notification_quiet_hours() from public, anon, authenticated;
revoke all on function private.robot_notice_ref(text, uuid, uuid, date) from public, anon, authenticated;
revoke all on function private.robot_notice_service(uuid) from public, anon, authenticated;
revoke all on function private.robot_notice_parcel(text) from public, anon, authenticated;
revoke all on function private.robot_evening_work(date, boolean) from public, anon, authenticated;
revoke all on function private.robot_notice_clock(timestamptz, date) from public, anon, authenticated;
revoke all on function private.robot_evening_items(date) from public, anon, authenticated;
revoke all on function private.robot_morning_items(timestamptz) from public, anon, authenticated;
revoke all on function private.enqueue_robot_evening_notices(timestamptz) from public, anon, authenticated;
revoke all on function private.enqueue_robot_morning_summaries(timestamptz) from public, anon, authenticated;
revoke all on function public.service_request_plan(uuid) from public, anon;
grant execute on function public.service_request_plan(uuid) to authenticated;

-- 18:00-19:50 local; 07:50 and 08:00-09:50 local (UTC+3).
select cron.schedule('robot-evening-notice', '*/10 15-16 * * *', 'select private.enqueue_robot_evening_notices()');
select cron.schedule('robot-morning-summary', '50 4 * * *', 'select private.enqueue_robot_morning_summaries()');
select cron.schedule('robot-morning-summary-catch-up', '*/10 5-6 * * *',
  'select private.enqueue_robot_morning_summaries()');
