-- Multi-service robot fleet, 2/3: spraying records
-- (docs/superpowers/specs/2026-12-03-coklu-hizmet-design.md §5.4;
-- docs/veri-modeli.md "Çok hizmetli filo").
--
-- 1. Private bucket service-documents: the owner's e-prescription (PDF or
--    photo) and the station's product label photos, <org>/<parcel>/<sha256>.<ext>.
--    Read by the org's ops and field staff and the parcel's owner; never by
--    anyone else, never sent to an LLM.
-- 2. public.prescription: what the owner's own agronomist prescribed (product
--    and registration number, dose per dönüm and unit, water per dönüm,
--    target, pre-harvest interval in days, re-entry interval in hours, date
--    and validity). Ops compares it with the document and approves or rejects
--    with a reason; a reviewed prescription never changes (a new one is a new
--    row). service_request.prescription_id: the request's current one. We do
--    not judge its content.
-- 3. public.chemical_stock (a product received at a station for one request
--    and owner, with its label photo) and public.chemical_stock_movement
--    (append-only: receipt, prepared, returned, disposed, mix_disposed;
--    mix_disposed records the product in a wasted mix and does not change the
--    stock). The balance: receipts minus prepared, returned and disposed.
-- 4. public.spray_preparation: one tank prepared for a request on a day
--    (robot, tank number, product, water). Bound to the request, not to an
--    assignment: a move to another robot the same day carries it over (fleet
--    planner apply); a move to another day, a fall-out or the night disposes
--    of it (mix_disposed, at_our_cost recorded; payment is ops' business).
-- 5. public.spray_application: written when the robot finishes, never changed:
--    prescription, product and amount, mix, area, start and end, the weather
--    of those hours, robot. The pre-harvest interval runs from its end.
-- 6. Functions: customer_submit_prescription, ops_review_prescription,
--    ops_receive_chemical, ops_return_chemical, ops_dispose_chemical,
--    ops_spray_prep_list, ops_record_spray_preparation, ops_dispose_spray_mix;
--    private.spray_tanks (the tank plan), private.chemical_balance,
--    private.spray_dispose_mixes.
--
-- Error codes: not_found P0002, forbidden 42501, invalid_status P0001,
-- invalid_input 22023 with detail (document, product_name, registration_no,
-- dose, water, target, phi_days, rei_hours, prescribed_on, valid_days, reason,
-- service_type, station, quantity, unit, label, registration_mismatch,
-- stock, tank, prescription, not_today, no_storage, insufficient_stock).

-- ---------------------------------------------------------------------------
-- 1. Bucket
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('service-documents', 'service-documents', false, 10485760,
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy service_documents_select on storage.objects for select to authenticated
  using (
    bucket_id = 'service-documents' and not (select authz.is_demo_user())
    and (
      authz.uuid_or_null((storage.foldername(objects.name))[1]) in (select authz.user_org_ids('{ops,field_staff}'))
      or authz.uuid_or_null((storage.foldername(objects.name))[2]) in (select authz.user_parcel_ids('{owner}'))
    )
  );
create policy service_documents_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'service-documents' and not (select authz.is_demo_user())
    and exists (
      select 1 from public.parcel p
      where p.id = authz.uuid_or_null((storage.foldername(objects.name))[2])
        and p.org_id = authz.uuid_or_null((storage.foldername(objects.name))[1])
        and (p.org_id in (select authz.user_org_ids('{ops,field_staff}'))
             or p.id in (select authz.user_parcel_ids('{owner}'))))
  );

-- A stored object of the bucket under the parcel's folder.
create function private.service_document_ok(p_org_id uuid, p_parcel_id uuid, p_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_path ~ ('^' || p_org_id::text || '/' || p_parcel_id::text || '/[0-9a-f]{64}\.(pdf|jpg|jpeg|png|webp)$')
    and exists (select 1 from storage.objects o where o.bucket_id = 'service-documents' and o.name = p_path);
$$;

create function private.require_station_staff(p_org_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_org_id is null or p_org_id not in (select authz.user_org_ids('{ops,field_staff}')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Prescriptions
-- ---------------------------------------------------------------------------

create table public.prescription (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  parcel_id uuid not null,
  service_request_id uuid not null,
  document_path text not null check (length(document_path) <= 300),
  product_name text not null check (length(btrim(product_name)) between 1 and 120),
  registration_no text not null check (length(btrim(registration_no)) between 1 and 60),
  dose_per_donum numeric(10, 2) not null check (dose_per_donum > 0),
  dose_unit text not null check (dose_unit in ('ml', 'l', 'g', 'kg')),
  water_l_per_donum numeric(8, 1) not null check (water_l_per_donum > 0 and water_l_per_donum <= 2000),
  target_pest text not null check (length(btrim(target_pest)) between 1 and 120),
  -- Pre-harvest interval (days) and re-entry interval (hours) of the label.
  phi_days smallint not null check (phi_days between 0 and 365),
  rei_hours smallint not null check (rei_hours between 0 and 720),
  prescribed_on date not null,
  valid_days smallint not null check (valid_days between 1 and 365),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  submitted_by uuid references auth.users (id) on delete set null,
  submitted_at timestamptz not null default now(),
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  reject_reason text check (length(reject_reason) <= 500),
  unique (id, org_id),
  foreign key (service_request_id, parcel_id, org_id) references public.service_request (id, parcel_id, org_id),
  check ((status = 'pending') = (reviewed_at is null)),
  check ((status = 'rejected') = (reject_reason is not null))
);
comment on table public.prescription is
  'Multi-service fleet: the e-prescription the owner brings for a spraying request (fields and the document in service-documents); ops approves or rejects; a reviewed one never changes.';
create index prescription_request_idx on public.prescription (service_request_id, submitted_at desc);
create index prescription_org_idx on public.prescription (org_id);
create index prescription_parcel_idx on public.prescription (parcel_id);
create index prescription_submitted_by_idx on public.prescription (submitted_by);
create index prescription_reviewed_by_idx on public.prescription (reviewed_by);
alter table public.prescription enable row level security;
select private.attach_demo_guard('public.prescription');

-- Only the review of a pending prescription changes it, once; no delete.
create function private.prescription_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'DELETE on public.prescription is not allowed' using errcode = 'P0001';
  end if;
  if old.status <> 'pending'
     or (to_jsonb(new) - array['status', 'reviewed_by', 'reviewed_at', 'reject_reason', 'submitted_by'])
        is distinct from (to_jsonb(old) - array['status', 'reviewed_by', 'reviewed_at', 'reject_reason', 'submitted_by'])
     or (new.submitted_by is distinct from old.submitted_by and new.submitted_by is not null) then
    -- A deleted user only clears the link.
    if old.status <> 'pending' and (to_jsonb(new) - array['submitted_by', 'reviewed_by'])
         = (to_jsonb(old) - array['submitted_by', 'reviewed_by'])
       and (new.submitted_by is null or new.submitted_by = old.submitted_by)
       and (new.reviewed_by is null or new.reviewed_by = old.reviewed_by) then
      return new;
    end if;
    raise exception 'invalid_input' using errcode = '22023', detail = 'immutable';
  end if;
  return new;
end;
$$;
create trigger prescription_guard before update or delete on public.prescription
for each row execute function private.prescription_guard();

alter table public.service_request add column prescription_id uuid;
alter table public.service_request add constraint service_request_prescription_fk
  foreign key (prescription_id, org_id) references public.prescription (id, org_id);
create index service_request_prescription_idx on public.service_request (prescription_id);
comment on column public.service_request.prescription_id is
  'Multi-service fleet: the spraying request''s current prescription (the last one submitted).';
grant select (prescription_id) on public.service_request to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Stock and its movements
-- ---------------------------------------------------------------------------

create table public.chemical_stock (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  station_id uuid not null,
  parcel_id uuid not null,
  service_request_id uuid not null,
  -- The prescription it was checked against.
  prescription_id uuid not null,
  product_name text not null check (length(btrim(product_name)) between 1 and 120),
  registration_no text not null check (length(btrim(registration_no)) between 1 and 60),
  unit text not null check (unit in ('ml', 'l', 'g', 'kg')),
  label_path text not null check (length(label_path) <= 300),
  received_by uuid references auth.users (id) on delete set null,
  received_at timestamptz not null default now(),
  note text check (length(note) <= 500),
  unique (id, org_id),
  foreign key (station_id, org_id) references public.station (id, org_id),
  foreign key (service_request_id, parcel_id, org_id) references public.service_request (id, parcel_id, org_id),
  foreign key (prescription_id, org_id) references public.prescription (id, org_id)
);
comment on table public.chemical_stock is
  'Multi-service fleet: a plant protection product received at a station for one request and owner (never used for another), with its label photo; quantities in chemical_stock_movement.';
create index chemical_stock_org_idx on public.chemical_stock (org_id);
create index chemical_stock_station_idx on public.chemical_stock (station_id);
create index chemical_stock_request_idx on public.chemical_stock (service_request_id);
create index chemical_stock_parcel_idx on public.chemical_stock (parcel_id);
create index chemical_stock_prescription_idx on public.chemical_stock (prescription_id);
create index chemical_stock_received_by_idx on public.chemical_stock (received_by);
alter table public.chemical_stock enable row level security;
select private.attach_demo_guard('public.chemical_stock');
create trigger chemical_stock_append_only before update or delete on public.chemical_stock
for each row execute function private.insert_only_unlink_user('received_by');

create table public.spray_preparation (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  parcel_id uuid not null,
  service_request_id uuid not null,
  prescription_id uuid not null,
  stock_id uuid not null,
  station_id uuid not null,
  -- The robot the tank is for; a same-day move to another robot carries it.
  robot_id uuid not null,
  day date not null,
  tank_no smallint not null check (tank_no between 1 and 50),
  tanks smallint not null check (tanks between 1 and 50 and tank_no <= tanks),
  product_qty numeric(10, 2) not null check (product_qty > 0),
  water_l numeric(8, 1) not null check (water_l > 0),
  status text not null default 'prepared' check (status in ('prepared', 'used', 'disposed')),
  prepared_by uuid references auth.users (id) on delete set null,
  prepared_at timestamptz not null default now(),
  ended_at timestamptz,
  end_reason text check (length(end_reason) <= 120),
  at_our_cost boolean,
  unique (id, org_id),
  foreign key (service_request_id, parcel_id, org_id) references public.service_request (id, parcel_id, org_id),
  foreign key (prescription_id, org_id) references public.prescription (id, org_id),
  foreign key (stock_id, org_id) references public.chemical_stock (id, org_id),
  foreign key (station_id, org_id) references public.station (id, org_id),
  foreign key (robot_id, org_id) references public.robot (id, org_id),
  check ((status = 'prepared') = (ended_at is null)),
  check ((status = 'disposed') = (at_our_cost is not null))
);
comment on table public.spray_preparation is
  'Multi-service fleet: a tank mixed for a spraying request on a day (station staff); prepared -> used (the job is done) or disposed (never overnight).';
create unique index spray_preparation_one_tank on public.spray_preparation (service_request_id, day, tank_no)
  where status in ('prepared', 'used');
create index spray_preparation_org_day_idx on public.spray_preparation (org_id, day);
create index spray_preparation_parcel_idx on public.spray_preparation (parcel_id);
create index spray_preparation_prescription_idx on public.spray_preparation (prescription_id);
create index spray_preparation_stock_idx on public.spray_preparation (stock_id);
create index spray_preparation_station_idx on public.spray_preparation (station_id);
create index spray_preparation_robot_idx on public.spray_preparation (robot_id);
create index spray_preparation_prepared_by_idx on public.spray_preparation (prepared_by);
alter table public.spray_preparation enable row level security;
select private.attach_demo_guard('public.spray_preparation');

create table public.chemical_stock_movement (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  stock_id uuid not null,
  kind text not null check (kind in ('receipt', 'prepared', 'returned', 'disposed', 'mix_disposed')),
  quantity numeric(10, 2) not null check (quantity > 0),
  preparation_id uuid,
  -- mix_disposed and disposed: our fault (robot, our cancellation, weather
  -- after the mix) or not; the cost is settled by ops, here only recorded.
  at_our_cost boolean,
  reason text check (length(reason) <= 200),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (stock_id, org_id) references public.chemical_stock (id, org_id),
  foreign key (preparation_id, org_id) references public.spray_preparation (id, org_id),
  check ((kind in ('prepared', 'mix_disposed')) = (preparation_id is not null)),
  check ((kind in ('disposed', 'mix_disposed')) = (at_our_cost is not null and reason is not null))
);
comment on table public.chemical_stock_movement is
  'Multi-service fleet: append-only movements of a product: receipt, prepared, returned (to the owner), disposed (unopened), mix_disposed (the product in a wasted mix; not a stock change).';
create index chemical_stock_movement_stock_idx on public.chemical_stock_movement (stock_id, created_at);
create index chemical_stock_movement_org_idx on public.chemical_stock_movement (org_id);
create index chemical_stock_movement_preparation_idx on public.chemical_stock_movement (preparation_id);
create index chemical_stock_movement_created_by_idx on public.chemical_stock_movement (created_by);
alter table public.chemical_stock_movement enable row level security;
select private.attach_demo_guard('public.chemical_stock_movement');
create trigger chemical_stock_movement_append_only before update or delete on public.chemical_stock_movement
for each row execute function private.insert_only_unlink_user('created_by');

-- Product left in stock (receipts minus prepared, returned, disposed).
create function private.chemical_balance(p_stock_id uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(case m.kind when 'receipt' then m.quantity when 'mix_disposed' then 0 else -m.quantity end), 0)
  from public.chemical_stock_movement m where m.stock_id = p_stock_id;
$$;

-- ---------------------------------------------------------------------------
-- 4. Applications
-- ---------------------------------------------------------------------------

create table public.spray_application (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  parcel_id uuid not null,
  service_request_id uuid not null,
  prescription_id uuid not null,
  mission_id uuid not null unique references public.robot_mission (id),
  robot_id uuid not null,
  product_name text not null,
  registration_no text not null,
  product_qty numeric(10, 2) not null check (product_qty >= 0),
  product_unit text not null check (product_unit in ('ml', 'l', 'g', 'kg')),
  mix_l numeric(8, 1) not null check (mix_l >= 0),
  area_m2 numeric(12, 2) not null check (area_m2 > 0),
  started_at timestamptz not null,
  finished_at timestamptz not null check (finished_at >= started_at),
  -- The hours of the job as the forecast and recent observations had them.
  weather jsonb not null default '{}' check (jsonb_typeof(weather) = 'object'),
  phi_days smallint not null,
  rei_hours smallint not null,
  created_at timestamptz not null default now(),
  foreign key (service_request_id, parcel_id, org_id) references public.service_request (id, parcel_id, org_id),
  foreign key (prescription_id, org_id) references public.prescription (id, org_id),
  foreign key (robot_id, org_id) references public.robot (id, org_id)
);
comment on table public.spray_application is
  'Multi-service fleet: the application record of a spraying job, written when the robot finishes, never changed; the pre-harvest interval runs from finished_at.';
create index spray_application_org_idx on public.spray_application (org_id);
create index spray_application_parcel_idx on public.spray_application (parcel_id, finished_at desc);
create index spray_application_request_idx on public.spray_application (service_request_id);
create index spray_application_prescription_idx on public.spray_application (prescription_id);
create index spray_application_robot_idx on public.spray_application (robot_id);
alter table public.spray_application enable row level security;
select private.attach_demo_guard('public.spray_application');
create trigger spray_application_insert_only before update or delete on public.spray_application
for each row execute function private.forbid_mutation();

-- Reading: the org's ops and field staff; the owner the rows of their own
-- parcels. No direct writes.
revoke all on public.prescription, public.chemical_stock, public.chemical_stock_movement, public.spray_preparation,
  public.spray_application from anon, authenticated;
grant select on public.prescription, public.chemical_stock, public.chemical_stock_movement, public.spray_preparation,
  public.spray_application to authenticated;
grant all on public.prescription, public.chemical_stock, public.chemical_stock_movement, public.spray_preparation,
  public.spray_application to service_role;
create policy prescription_select on public.prescription for select to authenticated
using (org_id in (select authz.user_org_ids('{ops,field_staff}')) or parcel_id in (select authz.user_parcel_ids('{owner}')));
create policy chemical_stock_select on public.chemical_stock for select to authenticated
using (org_id in (select authz.user_org_ids('{ops,field_staff}')) or parcel_id in (select authz.user_parcel_ids('{owner}')));
create policy chemical_stock_movement_select on public.chemical_stock_movement for select to authenticated
using (org_id in (select authz.user_org_ids('{ops,field_staff}'))
  or stock_id in (select s.id from public.chemical_stock s where s.parcel_id in (select authz.user_parcel_ids('{owner}'))));
create policy spray_preparation_select on public.spray_preparation for select to authenticated
using (org_id in (select authz.user_org_ids('{ops,field_staff}')) or parcel_id in (select authz.user_parcel_ids('{owner}')));
create policy spray_application_select on public.spray_application for select to authenticated
using (org_id in (select authz.user_org_ids('{ops,field_staff}')) or parcel_id in (select authz.user_parcel_ids('{owner}')));

-- ---------------------------------------------------------------------------
-- 5. The tank plan
-- ---------------------------------------------------------------------------

-- The tanks of a spraying job: the mix (water per dönüm × area) in full tanks
-- and a last one of what is left, so nothing stays in the tank; product in
-- proportion. Product to 0.01 of its unit, water to 0.1 L.
create function private.spray_tanks(
  p_area_m2 numeric,
  p_dose_per_donum numeric,
  p_water_l_per_donum numeric,
  p_tank_l numeric
)
returns table (tank_no smallint, tanks smallint, product_qty numeric, water_l numeric)
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_water numeric := p_water_l_per_donum * p_area_m2 / 1000;
  v_product numeric := p_dose_per_donum * p_area_m2 / 1000;
  v_tanks integer;
  v_left numeric;
  v_this numeric;
  i integer;
begin
  if p_area_m2 is null or p_area_m2 <= 0 or p_tank_l is null or p_tank_l <= 0 or v_water is null or v_water <= 0 then
    return;
  end if;
  v_tanks := ceil(round(v_water, 1) / p_tank_l)::integer;
  v_left := v_water;
  for i in 1 .. v_tanks loop
    v_this := least(p_tank_l, v_left);
    v_left := v_left - v_this;
    tank_no := i;
    tanks := v_tanks;
    product_qty := greatest(0.01, round(v_product * v_this / v_water, 2));
    water_l := greatest(0.1, round(v_this, 1));
    return next;
  end loop;
end;
$$;
comment on function private.spray_tanks(numeric, numeric, numeric, numeric) is
  'Multi-service fleet: the tanks of a spraying job (full tanks, the last one only what is left), product in proportion.';

-- The tank volume a robot carries now (its mounted sprayer), or null.
create function private.robot_tank_l(p_robot_id uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select m.tank_l from public.robot_attachment a join public.attachment_model m on m.id = a.attachment_model_id
  where a.robot_id = p_robot_id and a.removed_at is null;
$$;

-- Disposes of a request's prepared tanks (all, or those not on p_keep_robot
-- today): mix_disposed movements with the reason. Returns how many.
create function private.spray_dispose_mixes(
  p_request_id uuid,
  p_reason text,
  p_at_our_cost boolean,
  p_before date default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  x public.spray_preparation;
  v_count integer := 0;
begin
  for x in
    select * from public.spray_preparation y
    where y.service_request_id = p_request_id and y.status = 'prepared'
      and (p_before is null or y.day < p_before)
    order by y.day, y.tank_no
    for update
  loop
    update public.spray_preparation y
    set status = 'disposed', ended_at = now(), end_reason = left(p_reason, 120), at_our_cost = p_at_our_cost
    where y.id = x.id;
    insert into public.chemical_stock_movement (org_id, stock_id, kind, quantity, preparation_id, at_our_cost, reason)
    values (x.org_id, x.stock_id, 'mix_disposed', x.product_qty, x.id, p_at_our_cost, left(p_reason, 200));
    v_count := v_count + 1;
  end loop;
  if v_count > 0 then
    perform private.audit(x.org_id, (select auth.uid()), case when (select auth.uid()) is null then 'system' else 'ops' end,
      'spray_preparation.dispose', 'spray_preparation', x.id,
      jsonb_build_object('service_request_id', p_request_id, 'tanks', v_count, 'reason', left(p_reason, 120),
        'at_our_cost', p_at_our_cost));
  end if;
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Owner: prescription
-- ---------------------------------------------------------------------------

-- The owner submits the prescription of a spraying request (requested or a
-- pre-request; not after it is scheduled): the fields and the document
-- already uploaded to service-documents under the parcel's folder. A new
-- one replaces the request's current one (which stays as it was).
create function public.customer_submit_prescription(p_request_id uuid, p_document_path text, p_fields jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.service_request;
  t public.service_type;
  v_id uuid;
  v_text text;
  f jsonb := coalesce(p_fields, '{}');
begin
  perform private.assert_not_demo();
  select * into r from public.service_request x where x.id = p_request_id;
  if not found or r.parcel_id not in (select authz.user_parcel_ids('{owner}')) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  select * into r from public.service_request x where x.id = p_request_id for update;
  select * into t from public.service_type x where x.id = r.service_type_id;
  if t.operation_kind <> 'spraying' then
    raise exception 'invalid_input' using errcode = '22023', detail = 'service_type';
  end if;
  if r.status not in ('pre_request', 'requested') then
    raise exception 'invalid_status' using errcode = 'P0001';
  end if;
  if p_document_path is null or not private.service_document_ok(r.org_id, r.parcel_id, p_document_path) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'document';
  end if;
  if jsonb_typeof(f) <> 'object' then
    raise exception 'invalid_input' using errcode = '22023', detail = 'fields';
  end if;
  foreach v_text in array array['product_name', 'registration_no', 'target_pest'] loop
    if jsonb_typeof(f -> v_text) is distinct from 'string' or length(btrim(f ->> v_text)) = 0
       or length(btrim(f ->> v_text)) > (case when v_text = 'registration_no' then 60 else 120 end) then
      raise exception 'invalid_input' using errcode = '22023',
        detail = case v_text when 'target_pest' then 'target' else v_text end;
    end if;
  end loop;
  if jsonb_typeof(f -> 'dose_per_donum') is distinct from 'number' or (f ->> 'dose_per_donum')::numeric <= 0
     or (f ->> 'dose_per_donum')::numeric > 100000
     or coalesce(f ->> 'dose_unit', '') not in ('ml', 'l', 'g', 'kg') then
    raise exception 'invalid_input' using errcode = '22023', detail = 'dose';
  end if;
  if jsonb_typeof(f -> 'water_l_per_donum') is distinct from 'number'
     or (f ->> 'water_l_per_donum')::numeric not between 1 and 2000 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'water';
  end if;
  if jsonb_typeof(f -> 'phi_days') is distinct from 'number' or (f ->> 'phi_days')::numeric not between 0 and 365
     or (f ->> 'phi_days')::numeric <> trunc((f ->> 'phi_days')::numeric) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'phi_days';
  end if;
  if jsonb_typeof(f -> 'rei_hours') is distinct from 'number' or (f ->> 'rei_hours')::numeric not between 0 and 720
     or (f ->> 'rei_hours')::numeric <> trunc((f ->> 'rei_hours')::numeric) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'rei_hours';
  end if;
  if coalesce(f ->> 'prescribed_on', '') !~ '^\d{4}-\d{2}-\d{2}$'
     or (f ->> 'prescribed_on')::date > private.istanbul_today()
     or (f ->> 'prescribed_on')::date < private.istanbul_today() - 365 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'prescribed_on';
  end if;
  if jsonb_typeof(f -> 'valid_days') is distinct from 'number' or (f ->> 'valid_days')::numeric not between 1 and 365
     or (f ->> 'valid_days')::numeric <> trunc((f ->> 'valid_days')::numeric) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'valid_days';
  end if;
  insert into public.prescription (org_id, parcel_id, service_request_id, document_path, product_name, registration_no,
    dose_per_donum, dose_unit, water_l_per_donum, target_pest, phi_days, rei_hours, prescribed_on, valid_days,
    submitted_by)
  values (r.org_id, r.parcel_id, r.id, p_document_path, btrim(f ->> 'product_name'), btrim(f ->> 'registration_no'),
    (f ->> 'dose_per_donum')::numeric, f ->> 'dose_unit', (f ->> 'water_l_per_donum')::numeric,
    btrim(f ->> 'target_pest'), (f ->> 'phi_days')::smallint, (f ->> 'rei_hours')::smallint,
    (f ->> 'prescribed_on')::date, (f ->> 'valid_days')::smallint, (select auth.uid()))
  returning id into v_id;
  update public.service_request x set prescription_id = v_id where x.id = r.id;
  perform private.audit(r.org_id, (select auth.uid()), 'customer', 'prescription.submit', 'prescription', v_id,
    jsonb_build_object('service_request_id', r.id, 'replaces', r.prescription_id));
  perform private.fleet_planner_poke(r.org_id, 'prescription');
  return v_id;
end;
$$;
comment on function public.customer_submit_prescription(uuid, text, jsonb) is
  'Multi-service fleet (owner): the e-prescription of a spraying request (fields and the uploaded document); becomes the request''s current one, pending review.';

-- ---------------------------------------------------------------------------
-- 7. Ops: review
-- ---------------------------------------------------------------------------

create function public.ops_review_prescription(p_id uuid, p_approve boolean, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  x public.prescription;
begin
  perform private.assert_not_demo();
  select * into x from public.prescription y where y.id = p_id;
  if not found or x.org_id not in (select authz.user_org_ids('{ops}')) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.require_ops(x.org_id);
  select * into x from public.prescription y where y.id = p_id for update;
  if x.status <> 'pending' then
    raise exception 'invalid_status' using errcode = 'P0001';
  end if;
  if p_approve is null or (not p_approve and (p_reason is null or length(btrim(p_reason)) not between 1 and 500)) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'reason';
  end if;
  update public.prescription y
  set status = case when p_approve then 'approved' else 'rejected' end, reviewed_by = (select auth.uid()),
      reviewed_at = now(), reject_reason = case when p_approve then null else btrim(p_reason) end
  where y.id = x.id;
  perform private.audit(x.org_id, (select auth.uid()), 'ops',
    case when p_approve then 'prescription.approve' else 'prescription.reject' end, 'prescription', x.id,
    jsonb_build_object('service_request_id', x.service_request_id));
  perform private.fleet_planner_poke(x.org_id, 'prescription');
end;
$$;
comment on function public.ops_review_prescription(uuid, boolean, text) is
  'Multi-service fleet (ops): approves a pending prescription after comparing it with its document, or rejects it with a reason. Final.';

-- ---------------------------------------------------------------------------
-- 8. Station staff: products
-- ---------------------------------------------------------------------------

-- Receives a product for a spraying request at a station with chemical
-- storage: the registration number must match the request's current
-- prescription; the label photo is in service-documents under the parcel.
create function public.ops_receive_chemical(
  p_request_id uuid,
  p_station_id uuid,
  p_registration_no text,
  p_quantity numeric,
  p_unit text,
  p_label_path text,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.service_request;
  x public.prescription;
  v_id uuid;
begin
  perform private.assert_not_demo();
  select * into r from public.service_request y where y.id = p_request_id;
  if not found or r.org_id not in (select authz.user_org_ids('{ops,field_staff}')) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.require_station_staff(r.org_id);
  if r.status not in ('pre_request', 'requested', 'scheduled') then
    raise exception 'invalid_status' using errcode = 'P0001';
  end if;
  select * into x from public.prescription y where y.id = r.prescription_id;
  if not found or x.status = 'rejected' then
    raise exception 'invalid_input' using errcode = '22023', detail = 'prescription';
  end if;
  if not exists (select 1 from public.station s
                 where s.id = p_station_id and s.org_id = r.org_id and s.active and s.chemical_storage) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'no_storage';
  end if;
  if p_registration_no is null or upper(btrim(p_registration_no)) <> upper(x.registration_no) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'registration_mismatch';
  end if;
  if p_quantity is null or p_quantity <= 0 or p_quantity > 1000000 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'quantity';
  end if;
  if p_unit is null or p_unit <> x.dose_unit then
    raise exception 'invalid_input' using errcode = '22023', detail = 'unit';
  end if;
  if p_label_path is null or not private.service_document_ok(r.org_id, r.parcel_id, p_label_path) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'label';
  end if;
  if p_note is not null and length(p_note) > 500 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'note';
  end if;
  insert into public.chemical_stock (org_id, station_id, parcel_id, service_request_id, prescription_id,
    product_name, registration_no, unit, label_path, received_by, note)
  values (r.org_id, p_station_id, r.parcel_id, r.id, x.id, x.product_name, x.registration_no, p_unit, p_label_path,
    (select auth.uid()), nullif(btrim(p_note), ''))
  returning id into v_id;
  insert into public.chemical_stock_movement (org_id, stock_id, kind, quantity, created_by)
  values (r.org_id, v_id, 'receipt', p_quantity, (select auth.uid()));
  perform private.audit(r.org_id, (select auth.uid()), 'ops', 'chemical_stock.receive', 'chemical_stock', v_id,
    jsonb_build_object('service_request_id', r.id, 'station_id', p_station_id, 'quantity', p_quantity, 'unit', p_unit));
  perform private.fleet_planner_poke(r.org_id, 'chemical_stock');
  return v_id;
end;
$$;
comment on function public.ops_receive_chemical(uuid, uuid, text, numeric, text, text, text) is
  'Multi-service fleet (station staff): receives a product for a spraying request (registration number matches the prescription, label photo); a receipt movement.';

-- Returns unopened product to the owner, or disposes of it (expired, damaged).
create function private.chemical_out(p_stock_id uuid, p_kind text, p_quantity numeric, p_reason text, p_our boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.chemical_stock;
begin
  perform private.assert_not_demo();
  select * into s from public.chemical_stock x where x.id = p_stock_id;
  if not found or s.org_id not in (select authz.user_org_ids('{ops,field_staff}')) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.require_station_staff(s.org_id);
  perform 1 from public.chemical_stock x where x.id = s.id for update;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'quantity';
  end if;
  if p_quantity > private.chemical_balance(s.id) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'insufficient_stock';
  end if;
  if p_kind = 'disposed' and (p_reason is null or length(btrim(p_reason)) not between 1 and 200 or p_our is null) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'reason';
  end if;
  insert into public.chemical_stock_movement (org_id, stock_id, kind, quantity, at_our_cost, reason, created_by)
  values (s.org_id, s.id, p_kind, p_quantity, case when p_kind = 'disposed' then p_our end,
    nullif(btrim(p_reason), ''), (select auth.uid()));
  perform private.audit(s.org_id, (select auth.uid()), 'ops', 'chemical_stock.' || p_kind, 'chemical_stock', s.id,
    jsonb_strip_nulls(jsonb_build_object('quantity', p_quantity, 'at_our_cost', p_our)));
end;
$$;

create function public.ops_return_chemical(p_stock_id uuid, p_quantity numeric, p_note text default null)
returns void
language sql
security definer
set search_path = ''
as $$
  select private.chemical_out(p_stock_id, 'returned', p_quantity, p_note, null);
$$;

create function public.ops_dispose_chemical(p_stock_id uuid, p_quantity numeric, p_reason text, p_at_our_cost boolean)
returns void
language sql
security definer
set search_path = ''
as $$
  select private.chemical_out(p_stock_id, 'disposed', p_quantity, p_reason, p_at_our_cost);
$$;

-- ---------------------------------------------------------------------------
-- 9. Station staff: the day's tanks
-- ---------------------------------------------------------------------------

-- The tanks to prepare on a day: per spraying job planned (committed or
-- dispatched) on that day, its robot and station, the prescription, the
-- product in stock, each tank's product and water, and what is prepared.
create function public.ops_spray_prep_list(p_org_id uuid, p_day date default null)
returns table (
  service_request_id uuid,
  request_number text,
  parcel_id uuid,
  parcel_name text,
  robot_id uuid,
  robot_name text,
  station_id uuid,
  station_name text,
  assignment_status text,
  start_at timestamptz,
  prescription_id uuid,
  prescription_status text,
  product_name text,
  registration_no text,
  dose_unit text,
  stock_id uuid,
  stock_balance numeric,
  tank_no smallint,
  tanks smallint,
  product_qty numeric,
  water_l numeric,
  preparation_id uuid,
  prepared_product_qty numeric,
  prepared_water_l numeric,
  prepared_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_day date := coalesce(p_day, private.istanbul_today());
begin
  perform private.require_station_staff(p_org_id);
  return query
  select r.id, r.number, r.parcel_id, p.name, rb.id, rb.name, st.id, st.name, a.status::text,
    (select (s ->> 'start')::timestamptz from jsonb_array_elements(coalesce(a.slots, '[]')) s
     where s ->> 'day' = v_day::text limit 1),
    x.id, x.status, x.product_name, x.registration_no, x.dose_unit,
    sk.id, case when sk.id is null then null else private.chemical_balance(sk.id) end,
    tk.tank_no, tk.tanks, tk.product_qty, tk.water_l,
    sp.id, sp.product_qty, sp.water_l, sp.prepared_at
  from public.plan_assignment a
  join public.service_request r on r.id = a.service_request_id
  join public.service_type t on t.id = r.service_type_id and t.operation_kind = 'spraying'
  join public.parcel p on p.id = r.parcel_id
  join public.robot rb on rb.id = a.robot_id
  left join public.station st on st.id = rb.home_station_id
  left join public.prescription x on x.id = r.prescription_id
  left join lateral (
    select k.id from public.chemical_stock k
    where k.service_request_id = r.id and k.station_id = st.id and k.prescription_id = x.id
    order by private.chemical_balance(k.id) desc, k.received_at limit 1) sk on true
  left join lateral private.spray_tanks(r.area_m2, x.dose_per_donum, x.water_l_per_donum,
    private.robot_tank_l(rb.id)) tk on true
  left join public.spray_preparation sp on sp.service_request_id = r.id and sp.day = v_day
    and sp.tank_no = tk.tank_no and sp.status in ('prepared', 'used')
  where a.org_id = p_org_id and a.status in ('committed', 'dispatched')
    and a.start_day <= v_day and a.start_day + a.day_count > v_day
  order by 10, rb.name, r.number, tk.tank_no;
end;
$$;
comment on function public.ops_spray_prep_list(uuid, date) is
  'Multi-service fleet (station staff): the day''s spraying tanks per planned job (robot, station, prescription, stock, product and water per tank, what is prepared).';

-- Records a prepared tank (the amounts actually put in) for today's job of
-- the request on its robot, from the request's stock at the robot's station.
create function public.ops_record_spray_preparation(
  p_request_id uuid,
  p_tank_no integer,
  p_product_qty numeric,
  p_water_l numeric
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.service_request;
  x public.prescription;
  a public.plan_assignment;
  rb public.robot;
  v_today date := private.istanbul_today();
  v_stock uuid;
  v_tanks integer;
  v_id uuid;
begin
  perform private.assert_not_demo();
  select * into r from public.service_request y where y.id = p_request_id;
  if not found or r.org_id not in (select authz.user_org_ids('{ops,field_staff}')) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.require_station_staff(r.org_id);
  select * into r from public.service_request y where y.id = p_request_id for update;
  select * into x from public.prescription y where y.id = r.prescription_id;
  if not found or x.status <> 'approved' or x.prescribed_on + x.valid_days < v_today then
    raise exception 'invalid_input' using errcode = '22023', detail = 'prescription';
  end if;
  select * into a from public.plan_assignment y
  where y.service_request_id = r.id and y.status in ('committed', 'dispatched') and y.robot_id is not null
    and y.start_day <= v_today and y.start_day + y.day_count > v_today;
  if not found then
    raise exception 'invalid_input' using errcode = '22023', detail = 'not_today';
  end if;
  select * into rb from public.robot y where y.id = a.robot_id;
  select max(k.tanks) into v_tanks
  from private.spray_tanks(r.area_m2, x.dose_per_donum, x.water_l_per_donum, private.robot_tank_l(rb.id)) k;
  if v_tanks is null or p_tank_no is null or p_tank_no not between 1 and v_tanks then
    raise exception 'invalid_input' using errcode = '22023', detail = 'tank';
  end if;
  if p_product_qty is null or p_product_qty <= 0 or p_water_l is null or p_water_l <= 0 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'quantity';
  end if;
  -- The receipt with the most left (a product may come in several).
  select k.id into v_stock from public.chemical_stock k
  where k.service_request_id = r.id and k.prescription_id = x.id and k.station_id = rb.home_station_id
  order by private.chemical_balance(k.id) desc, k.received_at limit 1;
  perform 1 from public.chemical_stock k where k.id = v_stock for update;
  if v_stock is null then
    raise exception 'invalid_input' using errcode = '22023', detail = 'stock';
  end if;
  if p_product_qty > private.chemical_balance(v_stock) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'insufficient_stock';
  end if;
  begin
    insert into public.spray_preparation (org_id, parcel_id, service_request_id, prescription_id, stock_id,
      station_id, robot_id, day, tank_no, tanks, product_qty, water_l, prepared_by)
    values (r.org_id, r.parcel_id, r.id, x.id, v_stock, rb.home_station_id, rb.id, v_today, p_tank_no, v_tanks,
      p_product_qty, p_water_l, (select auth.uid()))
    returning id into v_id;
  exception when unique_violation then
    raise exception 'invalid_status' using errcode = 'P0001', detail = 'tank_prepared';
  end;
  insert into public.chemical_stock_movement (org_id, stock_id, kind, quantity, preparation_id, created_by)
  values (r.org_id, v_stock, 'prepared', p_product_qty, v_id, (select auth.uid()));
  perform private.audit(r.org_id, (select auth.uid()), 'ops', 'spray_preparation.prepare', 'spray_preparation', v_id,
    jsonb_build_object('service_request_id', r.id, 'robot_id', rb.id, 'tank_no', p_tank_no, 'tanks', v_tanks,
      'product_qty', p_product_qty, 'water_l', p_water_l));
  perform private.fleet_planner_poke(r.org_id, 'spray_preparation');
  return v_id;
end;
$$;
comment on function public.ops_record_spray_preparation(uuid, integer, numeric, numeric) is
  'Multi-service fleet (station staff): records a tank prepared today for the request''s job (approved prescription, the request''s stock at the robot''s station); a prepared movement.';

-- Disposes of a request's prepared tanks by hand (ops: spilled, the job
-- cancelled after mixing).
create function public.ops_dispose_spray_mix(p_request_id uuid, p_reason text, p_at_our_cost boolean)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.service_request;
begin
  perform private.assert_not_demo();
  select * into r from public.service_request y where y.id = p_request_id;
  if not found or r.org_id not in (select authz.user_org_ids('{ops,field_staff}')) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.require_station_staff(r.org_id);
  if p_reason is null or length(btrim(p_reason)) not between 1 and 120 or p_at_our_cost is null then
    raise exception 'invalid_input' using errcode = '22023', detail = 'reason';
  end if;
  return private.spray_dispose_mixes(r.id, btrim(p_reason), p_at_our_cost);
end;
$$;

-- ---------------------------------------------------------------------------
-- 10. Grants
-- ---------------------------------------------------------------------------

do $$
declare
  f text;
begin
  foreach f in array array[
    'private.service_document_ok(uuid, uuid, text)',
    'private.require_station_staff(uuid)',
    'private.prescription_guard()',
    'private.chemical_balance(uuid)',
    'private.spray_tanks(numeric, numeric, numeric, numeric)',
    'private.robot_tank_l(uuid)',
    'private.spray_dispose_mixes(uuid, text, boolean, date)',
    'private.chemical_out(uuid, text, numeric, text, boolean)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'public.customer_submit_prescription(uuid, text, jsonb)',
    'public.ops_review_prescription(uuid, boolean, text)',
    'public.ops_receive_chemical(uuid, uuid, text, numeric, text, text, text)',
    'public.ops_return_chemical(uuid, numeric, text)',
    'public.ops_dispose_chemical(uuid, numeric, text, boolean)',
    'public.ops_spray_prep_list(uuid, date)',
    'public.ops_record_spray_preparation(uuid, integer, numeric, numeric)',
    'public.ops_dispose_spray_mix(uuid, text, boolean)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end;
$$;
