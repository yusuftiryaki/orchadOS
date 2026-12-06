-- Station network, package A: data and ops functions
-- (docs/superpowers/specs/2026-12-05-istasyon-agi-design.md §5; docs/veri-modeli.md
-- "İstasyon ağı").
--
-- 1. fleet_planner_org.station_network_enabled (default off) and
--    ops_set_station_network_enabled: only with the planner on. Off: nothing
--    changes (planner-v2, today's orders); the network may be edited but is
--    not planned with.
-- 2. public.station: kind (depot | charge; chemical storage and a fill point
--    only at a depot; existing stations with storage or a fill point become
--    depots), dock_heading_deg. ops_save_station takes p_kind,
--    p_dock_heading_deg and explicit clear flags (p_clear_fill_point,
--    p_clear_dock_heading): a stored fill point can be cleared at last. A
--    station's robot name ST-<first 8 hex> is unique in the org
--    (station_dock_name_unique; ops_save_station picks such an id). A node
--    (station, junction, entry zone) may only move while every draft or
--    approved path at it keeps that end within 3 m (node_in_use).
--    private.zone_transit_guard on public.zone: an entry zone with such paths
--    is not moved away, retyped or deleted; without them a deleted zone
--    detaches its node (zone_id null, inactive; retired paths keep it).
-- 3. public.transit_node (station | parcel_entry | junction) and
--    public.transit_edge (draft -> approved -> retired; drawn | taught). A
--    station's node is made by a trigger and follows the station's active
--    flag; a node's place is never copied (view public.transit_node_point,
--    private.transit_node_geom). Path rules: at least 2 points, simple (does
--    not cross itself), two different nodes, the ends < 3 m from the nodes
--    (edge_endpoint_far), ≤ 2 500 m (edge_too_long). An approved path is
--    never changed: editing it opens (or edits the one open) draft that
--    retires it when approved; approval refuses when the replaced path is no
--    longer approved (invalid_status / replaced_not_approved).
--    ops_save_transit_node, ops_save_transit_edge, ops_approve_transit_edge,
--    ops_retire_transit_edge, ops_import_transit_route.
-- 4. public.robot.current_station_id: written by a trigger on robot_state
--    from state.dock ("ST-<first 8 hex of the station id>"); a null dock
--    keeps the last station. ops_set_robot_current_station.
-- 5. public.robot_relocation (proposed -> approved -> in_progress -> done |
--    failed; rejected, expired, cancelled), one open per robot.
--    ops_propose_relocation, ops_decide_relocation,
--    ops_complete_vehicle_relocation, ops_cancel_relocation. A self-walking
--    relocation in progress is done when the robot reports state.dock at the
--    target station (or ops marks it there): home_station_id and
--    current_station_id change, audited. Proposals expire after 2 days: the
--    hourly pg_cron job relocation-expiry (audited as system, pokes the
--    planner; ops_decide_relocation refuses an older proposal with
--    invalid_status / expired).
-- 6. public.plan_leg (the planner's robot-day pieces; written by the planner
--    in package B2) and robot_mission.plan_leg_id, kind (service | transit);
--    a transit mission has no request, session, parcel or boundary.
-- 7. New plan_warning codes (§5.8).
--
-- Every new table: row level security (the org's ops and field staff read),
-- no direct writes, the demo guard. The functions: private.assert_not_demo,
-- ops of the org, an audit row, fleet_planner_poke(org, 'network') (a no-op
-- with the planner off). The planner and the dispatch are not changed here.
--
-- Error codes: forbidden (42501), not_found (P0002), invalid_input (22023,
-- detail = field), invalid_status (P0001, detail = reason), and for paths
-- edge_endpoint_far (22023, detail from | to), edge_too_long (22023, detail =
-- metres), node_in_use (P0001, detail = what).

-- ---------------------------------------------------------------------------
-- 0. Audit entity types
-- ---------------------------------------------------------------------------

alter table public.audit_event drop constraint audit_event_entity_type_check;
alter table public.audit_event add constraint audit_event_entity_type_check
  check (entity_type in (
    'signup', 'consent', 'billing_profile', 'owner_profile', 'application', 'application_garden',
    'quote', 'order', 'payment', 'refund', 'price_list', 'package', 'billing_setting', 'garden_removal',
    'staff_profile', 'media_suppression', 'boundary', 'boundary_dispute', 'viewer_invitation', 'kvkk_request',
    'session', 'missed_visit', 'visit_reconciliation', 'parcel',
    'service_type', 'service_request',
    -- Robot bridge.
    'robot', 'robot_mission',
    -- Fleet planner.
    'station', 'plan_assignment', 'fleet_planner',
    -- Multi-service fleet.
    'robot_attachment', 'prescription', 'chemical_stock', 'spray_preparation',
    -- Station network.
    'transit_node', 'transit_edge', 'robot_relocation'
  ));

-- ---------------------------------------------------------------------------
-- 1. The org switch
-- ---------------------------------------------------------------------------

alter table public.fleet_planner_org add column station_network_enabled boolean not null default false;
comment on column public.fleet_planner_org.station_network_enabled is
  'Station network: plan over the approved path network (planner-v3); only with fleet_planner_enabled. Default off.';

create function private.station_network_enabled(p_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.fleet_planner_enabled(p_org_id)
    and coalesce((select f.station_network_enabled from public.fleet_planner_org f where f.org_id = p_org_id), false);
$$;

create function public.ops_set_station_network_enabled(p_org_id uuid, p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.assert_not_demo();
  perform private.require_ops(p_org_id);
  if p_enabled is null then
    raise exception 'invalid_input' using errcode = '22023', detail = 'enabled';
  end if;
  if p_enabled and not private.fleet_planner_enabled(p_org_id) then
    raise exception 'invalid_status' using errcode = 'P0001', detail = 'planner_disabled';
  end if;
  insert into public.fleet_planner_org as f (org_id, station_network_enabled, updated_by, updated_at)
  values (p_org_id, p_enabled, (select auth.uid()), now())
  on conflict (org_id) do update
  set station_network_enabled = excluded.station_network_enabled, updated_by = excluded.updated_by, updated_at = now();
  perform private.audit(p_org_id, (select auth.uid()), 'ops',
    case when p_enabled then 'station_network.enable' else 'station_network.disable' end, 'fleet_planner', p_org_id,
    '{}');
  perform private.fleet_planner_poke(p_org_id, 'network');
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Stations: kind and docking heading
-- ---------------------------------------------------------------------------

alter table public.station
  add column kind text not null default 'charge' check (kind in ('depot', 'charge')),
  add column dock_heading_deg real check (dock_heading_deg >= 0 and dock_heading_deg < 360);
comment on column public.station.kind is
  'Station network: depot (charging places plus chemical storage, tank fill point, maintenance) or charge (charging and waiting only).';
comment on column public.station.dock_heading_deg is
  'Station network: compass heading of a docked robot (degrees, 0 ≤ x < 360; maraba station.heading_deg); required for a station used in the network.';
comment on column public.station.location is
  'Where a docked robot stands (maraba''s station point).';
-- Existing stations with storage or a fill point are depots.
update public.station set kind = 'depot' where chemical_storage or fill_point is not null;
-- The robot's name of a station, ST-<first 8 hex of its id>
-- (private.station_dock_name), names one station of the org.
create unique index station_dock_name_unique on public.station (org_id, left(id::text, 8));
alter table public.station add constraint station_depot_only_check
  check (kind = 'depot' or (not chemical_storage and fill_point is null));

-- Writers that only set chemical_storage or fill_point (older fixtures and
-- loaders) get a depot; an explicit change of kind to charge with storage or a
-- fill point still fails the check.
create function private.station_infer_depot()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.chemical_storage or new.fill_point is not null) and new.kind = 'charge'
     and (tg_op = 'INSERT' or old.kind = 'charge') then
    new.kind := 'depot';
  end if;
  return new;
end;
$$;
create trigger station_infer_depot before insert or update on public.station
for each row execute function private.station_infer_depot();

-- ---------------------------------------------------------------------------
-- 3. The network: nodes and paths
-- ---------------------------------------------------------------------------

create table public.transit_node (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.org (id),
  kind text not null check (kind in ('station', 'parcel_entry', 'junction')),
  station_id uuid,
  -- The parcel's entry_point zone (a point).
  zone_id uuid,
  parcel_id uuid,
  -- Junctions only; a station or entry node reads its place from the station
  -- or the zone.
  location extensions.geometry(Point, 4326),
  name text check (name is null or length(btrim(name)) between 1 and 80),
  active boolean not null default true,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, org_id),
  foreign key (station_id, org_id) references public.station (id, org_id),
  foreign key (zone_id, parcel_id, org_id) references public.zone (id, parcel_id, org_id),
  check ((kind = 'station') = (station_id is not null)),
  -- An entry node whose zone was deleted keeps its row (path history),
  -- inactive and without a zone (private.zone_transit_guard).
  check (kind = 'parcel_entry' or zone_id is null),
  check (kind <> 'parcel_entry' or zone_id is not null or not active),
  check ((kind = 'parcel_entry') = (parcel_id is not null)),
  check ((kind = 'junction') = (location is not null)),
  check (kind <> 'junction' or name is not null)
);
comment on table public.transit_node is
  'Station network: a node of the approved path network (a station, a parcel entry or a junction). Written by ops_save_transit_node and the station trigger.';
create unique index transit_node_one_per_station on public.transit_node (station_id) where kind = 'station';
create unique index transit_node_one_per_zone on public.transit_node (zone_id) where kind = 'parcel_entry';
create index transit_node_org_idx on public.transit_node (org_id);
create index transit_node_station_idx on public.transit_node (station_id);
create index transit_node_zone_idx on public.transit_node (zone_id, parcel_id, org_id);
create index transit_node_parcel_idx on public.transit_node (parcel_id);
create index transit_node_created_by_idx on public.transit_node (created_by);
alter table public.transit_node enable row level security;
select private.attach_demo_guard('public.transit_node');
create trigger transit_node_touch before update on public.transit_node
for each row execute function private.touch_updated_at();

create table public.transit_edge (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.org (id),
  from_node uuid not null,
  to_node uuid not null,
  path extensions.geometry(LineString, 4326) not null,
  -- Geographic length, computed when saved.
  length_m real not null check (length_m > 0 and length_m <= 2500),
  bidirectional boolean not null default true,
  status text not null default 'draft' check (status in ('draft', 'approved', 'retired')),
  source text not null default 'drawn' check (source in ('drawn', 'taught')),
  name text check (name is null or length(btrim(name)) between 1 and 80),
  note text check (length(note) <= 500),
  -- A draft that edits an approved path; approving it retires that path.
  replaces_id uuid references public.transit_edge (id),
  created_by uuid references auth.users (id) on delete set null,
  approved_by uuid references auth.users (id) on delete set null,
  approved_at timestamptz,
  retired_by uuid references auth.users (id) on delete set null,
  retired_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, org_id),
  foreign key (from_node, org_id) references public.transit_node (id, org_id),
  foreign key (to_node, org_id) references public.transit_node (id, org_id),
  check (from_node <> to_node),
  check (status = 'draft' or approved_at is not null or status = 'retired'),
  check ((status = 'retired') = (retired_at is not null))
);
comment on table public.transit_edge is
  'Station network: a path between two nodes (drawn or taught), draft -> approved -> retired. An approved path''s line is never changed: an edit is a new draft (replaces_id). Only approved paths with both nodes active are planned with.';
create index transit_edge_org_idx on public.transit_edge (org_id, status);
create index transit_edge_from_idx on public.transit_edge (from_node);
create index transit_edge_to_idx on public.transit_edge (to_node);
create index transit_edge_replaces_idx on public.transit_edge (replaces_id);
create unique index transit_edge_one_replacement on public.transit_edge (replaces_id) where status = 'draft';
create index transit_edge_created_by_idx on public.transit_edge (created_by);
create index transit_edge_approved_by_idx on public.transit_edge (approved_by);
create index transit_edge_retired_by_idx on public.transit_edge (retired_by);
alter table public.transit_edge enable row level security;
select private.attach_demo_guard('public.transit_edge');
create trigger transit_edge_touch before update on public.transit_edge
for each row execute function private.touch_updated_at();

-- A node's place: the station's, the entry zone's (a point) or its own.
create function private.transit_node_geom(p_node_id uuid)
returns extensions.geometry
language sql
stable
security definer
set search_path = ''
as $$
  select case n.kind
    when 'station' then s.location
    when 'parcel_entry' then case when extensions.st_geometrytype(z.geom) = 'ST_Point' then z.geom end
    else n.location
  end
  from public.transit_node n
  left join public.station s on s.id = n.station_id
  left join public.zone z on z.id = n.zone_id
  where n.id = p_node_id;
$$;

-- Nodes with their place and a label, for the screens (row level security of
-- the caller: the org's ops and field staff).
create view public.transit_node_point with (security_invoker = true) as
select n.id, n.org_id, n.kind, n.station_id, n.zone_id, n.parcel_id, n.active,
  coalesce(n.name, s.name, p.name) as name,
  s.kind as station_kind,
  case n.kind
    when 'station' then s.location
    when 'parcel_entry' then case when extensions.st_geometrytype(z.geom) = 'ST_Point' then z.geom end
    else n.location
  end::extensions.geometry(Point, 4326) as location
from public.transit_node n
left join public.station s on s.id = n.station_id
left join public.zone z on z.id = n.zone_id
left join public.parcel p on p.id = n.parcel_id;
comment on view public.transit_node_point is
  'Station network: every node with its resolved place (station, entry zone or its own) and a name.';

-- A station's node: made with the station, active with it.
create function private.station_transit_node()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.transit_node (org_id, kind, station_id, active, created_by)
    values (new.org_id, 'station', new.id, new.active, new.created_by);
  elsif new.active is distinct from old.active then
    update public.transit_node n set active = new.active where n.station_id = new.id and n.kind = 'station';
  end if;
  return null;
end;
$$;
create trigger station_transit_node after insert or update of active on public.station
for each row execute function private.station_transit_node();

-- Nodes for the stations there already are.
insert into public.transit_node (org_id, kind, station_id, active, created_by)
select s.org_id, 'station', s.id, s.active, s.created_by from public.station s;

-- A node of the org with a place, or invalid_input (detail p_detail).
create function private.transit_node_point_of(p_org_id uuid, p_node_id uuid, p_detail text)
returns extensions.geometry
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_geom extensions.geometry;
begin
  if p_node_id is null or not exists (
    select 1 from public.transit_node n where n.id = p_node_id and n.org_id = p_org_id
  ) then
    raise exception 'invalid_input' using errcode = '22023', detail = p_detail;
  end if;
  v_geom := private.transit_node_geom(p_node_id);
  if v_geom is null then
    raise exception 'invalid_input' using errcode = '22023', detail = p_detail || '_point';
  end if;
  return v_geom;
end;
$$;

-- A GeoJSON LineString (a geometry, or a Feature with one) as a geometry, or
-- invalid_input path: 2..5000 positions of [lon, lat] in range.
create function private.transit_path_of(p_path jsonb)
returns extensions.geometry
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_geom jsonb := case when p_path ->> 'type' = 'Feature' then p_path -> 'geometry' else p_path end;
  v_line extensions.geometry;
  v_pos jsonb;
begin
  if v_geom is null or jsonb_typeof(v_geom) <> 'object' or v_geom ->> 'type' is distinct from 'LineString'
     or jsonb_typeof(v_geom -> 'coordinates') is distinct from 'array'
     or jsonb_array_length(v_geom -> 'coordinates') not between 2 and 5000 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'path';
  end if;
  for v_pos in select e from jsonb_array_elements(v_geom -> 'coordinates') e loop
    if jsonb_typeof(v_pos) <> 'array' or jsonb_array_length(v_pos) not between 2 and 3
       or jsonb_typeof(v_pos -> 0) <> 'number' or jsonb_typeof(v_pos -> 1) <> 'number'
       or not ((v_pos ->> 0)::double precision between -180 and 180)
       or not ((v_pos ->> 1)::double precision between -90 and 90) then
      raise exception 'invalid_input' using errcode = '22023', detail = 'path';
    end if;
  end loop;
  v_line := extensions.st_force2d(extensions.st_setsrid(extensions.st_geomfromgeojson(v_geom::text), 4326));
  return v_line;
end;
$$;

-- The path rules (§5.3) against the nodes' current places; returns the length
-- in metres.
create function private.transit_edge_check(p_org_id uuid, p_from uuid, p_to uuid, p_path extensions.geometry)
returns real
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_from extensions.geometry := private.transit_node_point_of(p_org_id, p_from, 'from_node');
  v_to extensions.geometry := private.transit_node_point_of(p_org_id, p_to, 'to_node');
  v_len double precision;
begin
  if p_from = p_to then
    raise exception 'invalid_input' using errcode = '22023', detail = 'same_node';
  end if;
  if extensions.st_npoints(extensions.st_removerepeatedpoints(p_path)) < 2 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'path';
  end if;
  if not extensions.st_issimple(p_path) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'self_intersecting';
  end if;
  if extensions.st_distance(extensions.st_startpoint(p_path)::extensions.geography, v_from::extensions.geography) >= 3 then
    raise exception 'edge_endpoint_far' using errcode = '22023', detail = 'from';
  end if;
  if extensions.st_distance(extensions.st_endpoint(p_path)::extensions.geography, v_to::extensions.geography) >= 3 then
    raise exception 'edge_endpoint_far' using errcode = '22023', detail = 'to';
  end if;
  v_len := extensions.st_length(p_path::extensions.geography);
  if v_len > 2500 then
    raise exception 'edge_too_long' using errcode = '22023', detail = round(v_len)::text;
  end if;
  return greatest(v_len, 0.01)::real;
end;
$$;

-- Whether a node's place may become p_new: every draft or approved path that
-- starts or ends there keeps that end within 3 m of it (else node_in_use,
-- detail p_detail). Compared with the paths' ends, not with the old place, so
-- small moves cannot add up.
create function private.transit_node_move_check(p_node_id uuid, p_new extensions.geometry, p_detail text default 'moved')
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_node_id is null then
    return;
  end if;
  if exists (
    select 1 from public.transit_edge e
    where e.status in ('draft', 'approved')
      and ((e.from_node = p_node_id and (p_new is null or extensions.st_distance(
              extensions.st_startpoint(e.path)::extensions.geography, p_new::extensions.geography) >= 3))
        or (e.to_node = p_node_id and (p_new is null or extensions.st_distance(
              extensions.st_endpoint(e.path)::extensions.geography, p_new::extensions.geography) >= 3)))
  ) then
    raise exception 'node_in_use' using errcode = 'P0001', detail = p_detail;
  end if;
end;
$$;

-- An entry point zone that is a network node (zone rows are written by the
-- office tool and the field app directly, under row level security):
-- - update: while the node has draft or approved paths, the zone stays an
--   entry_point point within 3 m of those paths' ends (node_in_use / zone);
-- - delete: refused the same way with such paths; otherwise the node is
--   detached (zone_id null, inactive) and stays as the history of retired
--   paths.
create function private.zone_transit_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_node uuid;
begin
  select n.id into v_node from public.transit_node n where n.zone_id = old.id and n.kind = 'parcel_entry';
  if v_node is null then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'DELETE' then
    perform private.transit_node_move_check(v_node, null, 'zone');
    update public.transit_node n set zone_id = null, active = false where n.id = v_node;
    return old;
  end if;
  if new.kind is distinct from old.kind
     or extensions.st_asewkb(new.geom) is distinct from extensions.st_asewkb(old.geom) then
    perform private.transit_node_move_check(v_node,
      case when new.kind = 'entry_point' and extensions.st_geometrytype(new.geom) = 'ST_Point' then new.geom end,
      'zone');
  end if;
  return new;
end;
$$;
create trigger zone_transit_guard before update or delete on public.zone
for each row execute function private.zone_transit_guard();

-- ---------------------------------------------------------------------------
-- 4. ops_save_station: kind, heading, clearing the fill point
-- ---------------------------------------------------------------------------

drop function public.ops_save_station(uuid, uuid, text, double precision, double precision, integer, boolean, boolean,
  double precision, double precision);
create function public.ops_save_station(
  p_station_id uuid,
  p_org_id uuid,
  p_name text,
  p_lat double precision,
  p_lon double precision,
  p_charge_slots integer,
  p_active boolean default true,
  p_chemical_storage boolean default null,
  p_fill_lat double precision default null,
  p_fill_lon double precision default null,
  -- Null: kept (new: depot when storage or a fill point is given, else charge).
  p_kind text default null,
  -- Null: kept unless p_clear_dock_heading.
  p_dock_heading_deg double precision default null,
  p_clear_fill_point boolean default false,
  p_clear_dock_heading boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.station;
  v_id uuid;
  v_fill extensions.geometry;
  v_location extensions.geometry;
  v_kind text;
  v_storage boolean;
  v_heading real;
begin
  perform private.assert_not_demo();
  perform private.require_ops(p_org_id);
  if p_station_id is not null then
    select * into s from public.station x where x.id = p_station_id for update;
    if not found or s.org_id <> p_org_id then
      raise exception 'not_found' using errcode = 'P0002';
    end if;
  end if;
  if p_name is null or length(btrim(p_name)) not between 1 and 80 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'name';
  end if;
  if p_lat is null or p_lon is null or not (p_lat between -90 and 90) or not (p_lon between -180 and 180) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'position';
  end if;
  if p_charge_slots is null or p_charge_slots not between 1 and 50 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'charge_slots';
  end if;
  if (p_fill_lat is null) <> (p_fill_lon is null)
     or (p_fill_lat is not null and (not (p_fill_lat between -90 and 90) or not (p_fill_lon between -180 and 180)))
     or (p_fill_lat is not null and coalesce(p_clear_fill_point, false)) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'fill_point';
  end if;
  if p_kind is not null and p_kind not in ('depot', 'charge') then
    raise exception 'invalid_input' using errcode = '22023', detail = 'kind';
  end if;
  if (p_dock_heading_deg is not null and (not (p_dock_heading_deg >= 0 and p_dock_heading_deg < 360)
      or coalesce(p_clear_dock_heading, false))) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'dock_heading';
  end if;
  if p_fill_lat is not null then
    v_fill := extensions.st_setsrid(extensions.st_makepoint(p_fill_lon, p_fill_lat), 4326);
  elsif not coalesce(p_clear_fill_point, false) then
    v_fill := s.fill_point;
  end if;
  v_storage := coalesce(p_chemical_storage, s.chemical_storage, false);
  v_kind := coalesce(p_kind, case when v_storage or v_fill is not null then 'depot' end, s.kind, 'charge');
  -- Storage and a fill point only at a depot.
  if v_kind = 'charge' and (v_storage or v_fill is not null) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'kind';
  end if;
  v_heading := case when coalesce(p_clear_dock_heading, false) then null
    else coalesce(p_dock_heading_deg::real, s.dock_heading_deg) end;
  v_location := extensions.st_setsrid(extensions.st_makepoint(p_lon, p_lat), 4326);
  if p_station_id is not null then
    perform private.transit_node_move_check(
      (select n.id from public.transit_node n where n.station_id = s.id and n.kind = 'station'), v_location);
  end if;
  if p_station_id is null then
    -- The robot's name of a station (ST-<first 8 hex>) is unique in the org
    -- (station_dock_name_unique): a new id until it is.
    loop
      v_id := gen_random_uuid();
      exit when not exists (select 1 from public.station x
        where x.org_id = p_org_id and left(x.id::text, 8) = left(v_id::text, 8));
    end loop;
    insert into public.station (id, org_id, name, location, charge_slots, active, created_by, chemical_storage,
      fill_point, kind, dock_heading_deg)
    values (v_id, p_org_id, btrim(p_name), v_location, p_charge_slots, coalesce(p_active, true), (select auth.uid()),
      v_storage, v_fill, v_kind, v_heading);
  else
    update public.station x
    set name = btrim(p_name), location = v_location,
        charge_slots = p_charge_slots, active = coalesce(p_active, x.active),
        chemical_storage = v_storage, fill_point = v_fill, kind = v_kind, dock_heading_deg = v_heading
    where x.id = p_station_id
    returning id into v_id;
  end if;
  perform private.audit(p_org_id, (select auth.uid()), 'ops',
    case when p_station_id is null then 'station.create' else 'station.update' end, 'station', v_id,
    jsonb_strip_nulls(jsonb_build_object('charge_slots', p_charge_slots, 'active', coalesce(p_active, true),
      'chemical_storage', p_chemical_storage, 'kind', v_kind, 'dock_heading_deg', v_heading,
      'fill_point_cleared', case when p_clear_fill_point then true end)));
  perform private.fleet_planner_poke(p_org_id, 'station');
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Network functions
-- ---------------------------------------------------------------------------

-- A junction (p_kind junction: name, place) or a parcel entry node (p_kind
-- parcel_entry: the parcel's entry_point zone; an existing node of the zone is
-- returned and updated). p_node_id: edit (a junction's name and place, any
-- non-station node's active flag). A station's node follows its station.
create function public.ops_save_transit_node(
  p_node_id uuid,
  p_org_id uuid,
  p_kind text,
  p_name text default null,
  p_lat double precision default null,
  p_lon double precision default null,
  p_zone_id uuid default null,
  p_active boolean default true
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  n public.transit_node;
  z public.zone;
  v_id uuid;
  v_point extensions.geometry;
begin
  perform private.assert_not_demo();
  perform private.require_ops(p_org_id);
  if p_node_id is not null then
    select * into n from public.transit_node x where x.id = p_node_id for update;
    if not found or n.org_id <> p_org_id then
      raise exception 'not_found' using errcode = 'P0002';
    end if;
    if p_kind is distinct from n.kind or n.kind = 'station' then
      raise exception 'invalid_input' using errcode = '22023', detail = 'kind';
    end if;
  end if;
  if p_kind is null or p_kind not in ('parcel_entry', 'junction') then
    raise exception 'invalid_input' using errcode = '22023', detail = 'kind';
  end if;
  if p_name is not null and length(btrim(p_name)) not between 1 and 80 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'name';
  end if;

  if p_kind = 'junction' then
    if p_name is null then
      raise exception 'invalid_input' using errcode = '22023', detail = 'name';
    end if;
    if p_lat is null or p_lon is null or not (p_lat between -90 and 90) or not (p_lon between -180 and 180) then
      raise exception 'invalid_input' using errcode = '22023', detail = 'position';
    end if;
    v_point := extensions.st_setsrid(extensions.st_makepoint(p_lon, p_lat), 4326);
    if p_node_id is null then
      insert into public.transit_node (org_id, kind, location, name, active, created_by)
      values (p_org_id, 'junction', v_point, btrim(p_name), coalesce(p_active, true), (select auth.uid()))
      returning id into v_id;
    else
      perform private.transit_node_move_check(n.id, v_point);
      update public.transit_node x set location = v_point, name = btrim(p_name), active = coalesce(p_active, x.active)
      where x.id = n.id returning id into v_id;
    end if;
  else
    if p_node_id is null then
      select * into z from public.zone x where x.id = p_zone_id;
      if not found or z.org_id <> p_org_id or z.kind <> 'entry_point'
         or extensions.st_geometrytype(z.geom) <> 'ST_Point' then
        raise exception 'invalid_input' using errcode = '22023', detail = 'zone';
      end if;
      select * into n from public.transit_node x where x.zone_id = z.id and x.kind = 'parcel_entry' for update;
    elsif p_zone_id is not null and p_zone_id <> n.zone_id then
      raise exception 'invalid_input' using errcode = '22023', detail = 'zone';
    end if;
    if n.id is null then
      insert into public.transit_node (org_id, kind, zone_id, parcel_id, name, active, created_by)
      values (p_org_id, 'parcel_entry', z.id, z.parcel_id, nullif(btrim(p_name), ''), coalesce(p_active, true),
        (select auth.uid()))
      returning id into v_id;
    else
      -- A detached entry node (its zone was deleted) cannot be turned on.
      if n.zone_id is null and coalesce(p_active, n.active) then
        raise exception 'invalid_input' using errcode = '22023', detail = 'zone';
      end if;
      update public.transit_node x set name = coalesce(nullif(btrim(p_name), ''), x.name),
        active = coalesce(p_active, x.active)
      where x.id = n.id returning id into v_id;
    end if;
  end if;
  perform private.audit(p_org_id, (select auth.uid()), 'ops',
    case when p_node_id is null and n.id is null then 'transit_node.create' else 'transit_node.update' end,
    'transit_node', v_id, jsonb_build_object('kind', p_kind, 'active', coalesce(p_active, true)));
  perform private.fleet_planner_poke(p_org_id, 'network');
  return v_id;
end;
$$;

-- A draft path: new (p_edge_id null), a draft edited in place, or an approved
-- path edited (a new draft that replaces it when approved). p_path: a GeoJSON
-- LineString ([lon, lat]) or a Feature with one.
create function public.ops_save_transit_edge(
  p_edge_id uuid,
  p_org_id uuid,
  p_from_node uuid,
  p_to_node uuid,
  p_path jsonb,
  p_bidirectional boolean default true,
  p_name text default null,
  p_note text default null,
  p_source text default 'drawn'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.transit_edge;
  d public.transit_edge;
  v_path extensions.geometry;
  v_len real;
  v_id uuid;
begin
  perform private.assert_not_demo();
  perform private.require_ops(p_org_id);
  if p_edge_id is not null then
    select * into e from public.transit_edge x where x.id = p_edge_id for update;
    if not found or e.org_id <> p_org_id then
      raise exception 'not_found' using errcode = 'P0002';
    end if;
    if e.status = 'retired' then
      raise exception 'invalid_status' using errcode = 'P0001', detail = 'retired';
    end if;
    -- At most one open replacement draft per approved path: editing the
    -- approved path again edits that draft.
    if e.status = 'approved' then
      select * into d from public.transit_edge x where x.replaces_id = e.id and x.status = 'draft' for update;
      if found then
        e := d;
      end if;
    end if;
  end if;
  if p_source is null or p_source not in ('drawn', 'taught') then
    raise exception 'invalid_input' using errcode = '22023', detail = 'source';
  end if;
  if p_name is not null and length(btrim(p_name)) not between 1 and 80 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'name';
  end if;
  if p_note is not null and length(p_note) > 500 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'note';
  end if;
  v_path := private.transit_path_of(p_path);
  v_len := private.transit_edge_check(p_org_id, p_from_node, p_to_node, v_path);
  if e.id is not null and e.status = 'draft' then
    update public.transit_edge x
    set from_node = p_from_node, to_node = p_to_node, path = v_path, length_m = v_len,
        bidirectional = coalesce(p_bidirectional, true), name = nullif(btrim(p_name), ''), note = p_note,
        source = p_source
    where x.id = e.id
    returning id into v_id;
  else
    insert into public.transit_edge (org_id, from_node, to_node, path, length_m, bidirectional, source, name, note,
      replaces_id, created_by)
    values (p_org_id, p_from_node, p_to_node, v_path, v_len, coalesce(p_bidirectional, true), p_source,
      nullif(btrim(p_name), ''), coalesce(p_note, e.note), e.id, (select auth.uid()))
    returning id into v_id;
  end if;
  perform private.audit(p_org_id, (select auth.uid()), 'ops',
    case when e.id is not null and e.status = 'draft' then 'transit_edge.update' else 'transit_edge.create' end,
    'transit_edge', v_id, jsonb_strip_nulls(jsonb_build_object('source', p_source, 'length_m', round(v_len),
      'replaces_id', case when e.status = 'approved' then e.id end)));
  perform private.fleet_planner_poke(p_org_id, 'network');
  return v_id;
end;
$$;

-- Approve a draft: the rules again against the nodes' current places; the
-- approved path it replaces is retired.
create function public.ops_approve_transit_edge(p_edge_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.transit_edge;
  v_len real;
begin
  perform private.assert_not_demo();
  select * into e from public.transit_edge x where x.id = p_edge_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.require_ops(e.org_id);
  if e.status <> 'draft' then
    raise exception 'invalid_status' using errcode = 'P0001', detail = e.status;
  end if;
  if e.replaces_id is not null then
    perform 1 from public.transit_edge x where x.id = e.replaces_id and x.status = 'approved' for update;
    if not found then
      raise exception 'invalid_status' using errcode = 'P0001', detail = 'replaced_not_approved';
    end if;
  end if;
  v_len := private.transit_edge_check(e.org_id, e.from_node, e.to_node, e.path);
  update public.transit_edge x
  set status = 'approved', length_m = v_len, approved_by = (select auth.uid()), approved_at = now()
  where x.id = e.id;
  if e.replaces_id is not null then
    update public.transit_edge x set status = 'retired', retired_by = (select auth.uid()), retired_at = now()
    where x.id = e.replaces_id;
  end if;
  perform private.audit(e.org_id, (select auth.uid()), 'ops', 'transit_edge.approve', 'transit_edge', e.id,
    jsonb_strip_nulls(jsonb_build_object('length_m', round(v_len), 'replaces_id', e.replaces_id)));
  perform private.fleet_planner_poke(e.org_id, 'network');
end;
$$;

-- Retire a draft or an approved path (it stays as history).
create function public.ops_retire_transit_edge(p_edge_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.transit_edge;
begin
  perform private.assert_not_demo();
  select * into e from public.transit_edge x where x.id = p_edge_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.require_ops(e.org_id);
  if e.status = 'retired' then
    raise exception 'invalid_status' using errcode = 'P0001', detail = 'retired';
  end if;
  update public.transit_edge x set status = 'retired', retired_by = (select auth.uid()), retired_at = now()
  where x.id = e.id;
  perform private.audit(e.org_id, (select auth.uid()), 'ops', 'transit_edge.retire', 'transit_edge', e.id,
    jsonb_build_object('was', e.status));
  perform private.fleet_planner_poke(e.org_id, 'network');
end;
$$;

-- A taught route (a route LineString of maraba's site file, or a Feature with
-- one) as a taught draft: each end sits on the nearest active node within 3 m.
create function public.ops_import_transit_route(
  p_org_id uuid,
  p_route jsonb,
  p_name text default null,
  p_bidirectional boolean default true,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_path extensions.geometry;
  v_from uuid;
  v_to uuid;
begin
  perform private.assert_not_demo();
  perform private.require_ops(p_org_id);
  v_path := private.transit_path_of(p_route);
  select n.id into v_from
  from public.transit_node n
  cross join lateral (select private.transit_node_geom(n.id) as g) p
  where n.org_id = p_org_id and n.active and p.g is not null
    and extensions.st_distance(p.g::extensions.geography, extensions.st_startpoint(v_path)::extensions.geography) < 3
  order by extensions.st_distance(p.g::extensions.geography, extensions.st_startpoint(v_path)::extensions.geography)
  limit 1;
  if v_from is null then
    raise exception 'edge_endpoint_far' using errcode = '22023', detail = 'from';
  end if;
  select n.id into v_to
  from public.transit_node n
  cross join lateral (select private.transit_node_geom(n.id) as g) p
  where n.org_id = p_org_id and n.active and p.g is not null
    and extensions.st_distance(p.g::extensions.geography, extensions.st_endpoint(v_path)::extensions.geography) < 3
  order by extensions.st_distance(p.g::extensions.geography, extensions.st_endpoint(v_path)::extensions.geography)
  limit 1;
  if v_to is null then
    raise exception 'edge_endpoint_far' using errcode = '22023', detail = 'to';
  end if;
  return public.ops_save_transit_edge(null, p_org_id, v_from, v_to, p_route, p_bidirectional,
    coalesce(p_name, case when p_route ->> 'type' = 'Feature' then left(p_route #>> '{properties,name}', 80) end),
    p_note, 'taught');
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Relocations
-- ---------------------------------------------------------------------------

create table public.robot_relocation (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.org (id),
  robot_id uuid not null,
  from_station_id uuid,
  to_station_id uuid not null,
  origin text not null check (origin in ('planner', 'ops')),
  mode text not null default 'self' check (mode in ('self', 'vehicle')),
  status text not null default 'proposed' check (status in
    ('proposed', 'approved', 'rejected', 'expired', 'in_progress', 'done', 'failed', 'cancelled')),
  -- The planner's figures (§6.5); never personal data.
  reason jsonb not null default '{}' check (jsonb_typeof(reason) = 'object' and octet_length(reason::text) <= 4096),
  planned_day date,
  proposed_by uuid references auth.users (id) on delete set null,
  proposed_at timestamptz not null default now(),
  decided_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  note text check (length(note) <= 500),
  unique (id, org_id),
  foreign key (robot_id, org_id) references public.robot (id, org_id),
  foreign key (from_station_id, org_id) references public.station (id, org_id),
  foreign key (to_station_id, org_id) references public.station (id, org_id),
  check (from_station_id is distinct from to_station_id),
  check (status <> 'done' or completed_at is not null)
);
comment on table public.robot_relocation is
  'Station network: moving a robot''s home to another station; the planner (or ops) proposes, ops decides, the robot walks (self) or is carried (vehicle). One open (proposed, approved, in_progress) per robot. A proposal expires after 2 days.';
create unique index robot_relocation_one_open on public.robot_relocation (robot_id)
  where status in ('proposed', 'approved', 'in_progress');
create index robot_relocation_org_idx on public.robot_relocation (org_id, proposed_at desc);
create index robot_relocation_robot_idx on public.robot_relocation (robot_id, proposed_at desc);
create index robot_relocation_from_idx on public.robot_relocation (from_station_id);
create index robot_relocation_to_idx on public.robot_relocation (to_station_id);
create index robot_relocation_proposed_by_idx on public.robot_relocation (proposed_by);
create index robot_relocation_decided_by_idx on public.robot_relocation (decided_by);
alter table public.robot_relocation enable row level security;
select private.attach_demo_guard('public.robot_relocation');

alter table public.robot add column current_station_id uuid;
alter table public.robot add constraint robot_current_station_fk
  foreign key (current_station_id, org_id) references public.station (id, org_id);
comment on column public.robot.current_station_id is
  'Station network: the last station the robot reported docked at (state.dock) or ops marked; a null dock keeps it.';
create index robot_current_station_idx on public.robot (current_station_id);

-- The robot's name for a station (maraba site file): ST-<first 8 hex>.
create function private.station_dock_name(p_station_id uuid)
returns text
language sql
immutable
set search_path = ''
as $$
  select 'ST-' || left(p_station_id::text, 8);
$$;

-- The robot is at p_station: its self relocation in progress to there is done,
-- the home and the current station change (audited).
create function private.relocation_arrived(p_robot_id uuid, p_station_id uuid, p_actor uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.robot_relocation;
begin
  select * into r from public.robot_relocation x
  where x.robot_id = p_robot_id and x.status = 'in_progress' and x.mode = 'self' and x.to_station_id = p_station_id
  for update;
  if not found then
    return;
  end if;
  update public.robot_relocation x set status = 'done', completed_at = now() where x.id = r.id;
  update public.robot x set home_station_id = p_station_id, current_station_id = p_station_id where x.id = p_robot_id;
  perform private.audit(r.org_id, p_actor, case when p_actor is null then 'system' else 'ops' end,
    'robot_relocation.done', 'robot_relocation', r.id,
    jsonb_build_object('robot_id', r.robot_id, 'from_station_id', r.from_station_id, 'to_station_id', r.to_station_id,
      'mode', r.mode));
end;
$$;

-- robot_state: state.dock "ST-…" of one of the org's stations becomes the
-- robot's current station (null or unknown: nothing changes).
create function private.robot_state_dock()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_dock text;
  v_station uuid;
  v_count integer;
begin
  if jsonb_typeof(new.state -> 'dock') is distinct from 'string' then
    return null;
  end if;
  v_dock := new.state ->> 'dock';
  if v_dock !~ '^ST-[0-9a-f]{8}$' then
    return null;
  end if;
  select min(s.id::text)::uuid, count(*) into v_station, v_count
  from public.station s
  where s.org_id = new.org_id and s.active and private.station_dock_name(s.id) = v_dock;
  if v_count <> 1 then
    return null;
  end if;
  update public.robot x set current_station_id = v_station
  where x.id = new.robot_id and x.current_station_id is distinct from v_station;
  perform private.relocation_arrived(new.robot_id, v_station, null);
  return null;
end;
$$;
create trigger robot_state_dock after insert or update of state on public.robot_state
for each row execute function private.robot_state_dock();

-- Ops: the robot was brought to a station (it stalled on the way).
create function public.ops_set_robot_current_station(p_robot_id uuid, p_station_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  rb public.robot;
begin
  perform private.assert_not_demo();
  select * into rb from public.robot x where x.id = p_robot_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.require_ops(rb.org_id);
  if p_station_id is null or not exists (
    select 1 from public.station s where s.id = p_station_id and s.org_id = rb.org_id and s.active
  ) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'station';
  end if;
  update public.robot x set current_station_id = p_station_id where x.id = rb.id;
  perform private.audit(rb.org_id, (select auth.uid()), 'ops', 'robot.current_station', 'robot', rb.id,
    jsonb_build_object('station_id', p_station_id, 'was', rb.current_station_id));
  perform private.relocation_arrived(rb.id, p_station_id, (select auth.uid()));
  perform private.fleet_planner_poke(rb.org_id, 'robot_station');
end;
$$;

-- Ops' own proposal (origin ops); a decision follows (ops_decide_relocation).
create function public.ops_propose_relocation(
  p_robot_id uuid,
  p_to_station_id uuid,
  p_mode text default 'self',
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  rb public.robot;
  v_id uuid;
begin
  perform private.assert_not_demo();
  select * into rb from public.robot x where x.id = p_robot_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.require_ops(rb.org_id);
  if not rb.active then
    raise exception 'invalid_status' using errcode = 'P0001', detail = 'robot_inactive';
  end if;
  if p_mode is null or p_mode not in ('self', 'vehicle') then
    raise exception 'invalid_input' using errcode = '22023', detail = 'mode';
  end if;
  if p_note is not null and length(p_note) > 500 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'note';
  end if;
  if p_to_station_id is null or p_to_station_id is not distinct from rb.home_station_id or not exists (
    select 1 from public.station s where s.id = p_to_station_id and s.org_id = rb.org_id and s.active
  ) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'station';
  end if;
  if exists (select 1 from public.robot_relocation x
    where x.robot_id = rb.id and x.status in ('proposed', 'approved', 'in_progress')) then
    raise exception 'invalid_status' using errcode = 'P0001', detail = 'open_relocation';
  end if;
  insert into public.robot_relocation (org_id, robot_id, from_station_id, to_station_id, origin, mode, note,
    proposed_by)
  values (rb.org_id, rb.id, rb.home_station_id, p_to_station_id, 'ops', p_mode, p_note, (select auth.uid()))
  returning id into v_id;
  perform private.audit(rb.org_id, (select auth.uid()), 'ops', 'robot_relocation.propose', 'robot_relocation', v_id,
    jsonb_build_object('robot_id', rb.id, 'to_station_id', p_to_station_id, 'mode', p_mode));
  perform private.fleet_planner_poke(rb.org_id, 'relocation');
  return v_id;
end;
$$;

-- Approve or reject a proposal younger than 2 days.
create function public.ops_decide_relocation(p_id uuid, p_approve boolean, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.robot_relocation;
begin
  perform private.assert_not_demo();
  select * into r from public.robot_relocation x where x.id = p_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.require_ops(r.org_id);
  if p_approve is null then
    raise exception 'invalid_input' using errcode = '22023', detail = 'approve';
  end if;
  if p_note is not null and length(p_note) > 500 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'note';
  end if;
  if r.status <> 'proposed' then
    raise exception 'invalid_status' using errcode = 'P0001', detail = r.status;
  end if;
  if r.proposed_at < now() - interval '2 days' then
    raise exception 'invalid_status' using errcode = 'P0001', detail = 'expired';
  end if;
  update public.robot_relocation x
  set status = case when p_approve then 'approved' else 'rejected' end,
      decided_by = (select auth.uid()), decided_at = now(), note = coalesce(p_note, x.note)
  where x.id = r.id;
  perform private.audit(r.org_id, (select auth.uid()), 'ops',
    case when p_approve then 'robot_relocation.approve' else 'robot_relocation.reject' end,
    'robot_relocation', r.id, jsonb_build_object('robot_id', r.robot_id, 'to_station_id', r.to_station_id));
  perform private.fleet_planner_poke(r.org_id, 'relocation');
end;
$$;

-- The robot was carried to the target station: done now (a proposal counts as
-- approved by this), the home and current station change.
create function public.ops_complete_vehicle_relocation(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.robot_relocation;
begin
  perform private.assert_not_demo();
  select * into r from public.robot_relocation x where x.id = p_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.require_ops(r.org_id);
  if r.status not in ('proposed', 'approved', 'in_progress', 'failed') then
    raise exception 'invalid_status' using errcode = 'P0001', detail = r.status;
  end if;
  if r.status = 'proposed' and r.proposed_at < now() - interval '2 days' then
    raise exception 'invalid_status' using errcode = 'P0001', detail = 'expired';
  end if;
  -- A failed relocation is not moved under another open one.
  if r.status = 'failed' and exists (select 1 from public.robot_relocation x
    where x.robot_id = r.robot_id and x.id <> r.id and x.status in ('proposed', 'approved', 'in_progress')) then
    raise exception 'invalid_status' using errcode = 'P0001', detail = 'open_relocation';
  end if;
  if not exists (select 1 from public.station s where s.id = r.to_station_id and s.active) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'station';
  end if;
  update public.robot_relocation x
  set status = 'done', mode = 'vehicle', completed_at = now(),
      decided_by = coalesce(x.decided_by, (select auth.uid())), decided_at = coalesce(x.decided_at, now())
  where x.id = r.id;
  update public.robot x set home_station_id = r.to_station_id, current_station_id = r.to_station_id
  where x.id = r.robot_id;
  perform private.audit(r.org_id, (select auth.uid()), 'ops', 'robot_relocation.done', 'robot_relocation', r.id,
    jsonb_build_object('robot_id', r.robot_id, 'from_station_id', r.from_station_id,
      'to_station_id', r.to_station_id, 'mode', 'vehicle', 'was', r.status));
  perform private.fleet_planner_poke(r.org_id, 'relocation');
end;
$$;

create function public.ops_cancel_relocation(p_id uuid, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.robot_relocation;
begin
  perform private.assert_not_demo();
  select * into r from public.robot_relocation x where x.id = p_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.require_ops(r.org_id);
  if p_note is not null and length(p_note) > 500 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'note';
  end if;
  if r.status not in ('proposed', 'approved', 'in_progress') then
    raise exception 'invalid_status' using errcode = 'P0001', detail = r.status;
  end if;
  update public.robot_relocation x set status = 'cancelled', note = coalesce(p_note, x.note),
    decided_by = coalesce(x.decided_by, (select auth.uid())), decided_at = coalesce(x.decided_at, now())
  where x.id = r.id;
  perform private.audit(r.org_id, (select auth.uid()), 'ops', 'robot_relocation.cancel', 'robot_relocation', r.id,
    jsonb_build_object('robot_id', r.robot_id, 'was', r.status));
  perform private.fleet_planner_poke(r.org_id, 'relocation');
end;
$$;

-- pg_cron, hourly: proposals older than 2 days expire.
create function private.expire_relocation_proposals()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_count integer := 0;
  v_org uuid;
begin
  for r in
    update public.robot_relocation x set status = 'expired', decided_at = now()
    where x.status = 'proposed' and x.proposed_at < now() - interval '2 days'
    returning x.id, x.org_id, x.robot_id, x.to_station_id, x.origin
  loop
    perform private.audit(r.org_id, null, 'system', 'robot_relocation.expire', 'robot_relocation', r.id,
      jsonb_build_object('robot_id', r.robot_id, 'to_station_id', r.to_station_id, 'origin', r.origin));
    v_count := v_count + 1;
  end loop;
  for v_org in
    select distinct x.org_id from public.robot_relocation x
    where x.status = 'expired' and x.decided_at = now()
  loop
    perform private.fleet_planner_poke(v_org, 'relocation');
  end loop;
  return v_count;
end;
$$;
select cron.schedule('relocation-expiry', '17 * * * *', 'select private.expire_relocation_proposals()');

-- ---------------------------------------------------------------------------
-- 7. Plan legs and transit missions
-- ---------------------------------------------------------------------------

-- plan_leg refers to an assignment with its org.
alter table public.plan_assignment add constraint plan_assignment_id_org_key unique (id, org_id);

create table public.plan_leg (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  -- The run that wrote it.
  run_id uuid,
  robot_id uuid not null,
  day date not null,
  seq smallint not null check (seq > 0),
  kind text not null check (kind in ('transit', 'work', 'charge', 'refill', 'night')),
  assignment_id uuid,
  relocation_id uuid,
  station_id uuid,
  from_node uuid,
  to_node uuid,
  -- In order; edge_dirs[i]: the path i is walked from from_node to to_node.
  edge_ids uuid[] not null default '{}',
  edge_dirs boolean[] not null default '{}',
  start_at timestamptz not null,
  end_at timestamptz not null,
  status text not null default 'planned' check (status in
    ('planned', 'committed', 'dispatched', 'done', 'failed', 'skipped')),
  mission_id uuid,
  created_at timestamptz not null default now(),
  unique (id, org_id),
  foreign key (run_id, org_id) references public.plan_run (id, org_id),
  foreign key (assignment_id, org_id) references public.plan_assignment (id, org_id),
  foreign key (relocation_id, org_id) references public.robot_relocation (id, org_id),
  foreign key (mission_id, robot_id, org_id) references public.robot_mission (id, robot_id, org_id),
  foreign key (robot_id, org_id) references public.robot (id, org_id),
  foreign key (station_id, org_id) references public.station (id, org_id),
  foreign key (from_node, org_id) references public.transit_node (id, org_id),
  foreign key (to_node, org_id) references public.transit_node (id, org_id),
  check (end_at >= start_at),
  check (cardinality(edge_ids) = cardinality(edge_dirs)),
  check (kind not in ('work', 'refill') or assignment_id is not null),
  check (kind not in ('charge', 'refill', 'night') or station_id is not null),
  check (kind <> 'transit' or (from_node is not null and to_node is not null and cardinality(edge_ids) > 0)),
  check (status <> 'dispatched' or mission_id is not null)
);
comment on table public.plan_leg is
  'Station network: one piece of a robot''s planned day (transit, work, charge, refill, night); the planner rewrites the uncommitted ones each run.';
create index plan_leg_robot_day_idx on public.plan_leg (robot_id, day, seq);
create index plan_leg_org_day_idx on public.plan_leg (org_id, day);
create index plan_leg_run_idx on public.plan_leg (run_id);
create index plan_leg_assignment_idx on public.plan_leg (assignment_id);
create index plan_leg_relocation_idx on public.plan_leg (relocation_id);
create index plan_leg_station_idx on public.plan_leg (station_id, day);
create index plan_leg_from_idx on public.plan_leg (from_node);
create index plan_leg_to_idx on public.plan_leg (to_node);
create index plan_leg_mission_idx on public.plan_leg (mission_id);
alter table public.plan_leg enable row level security;
select private.attach_demo_guard('public.plan_leg');

alter table public.robot_mission
  add column kind text not null default 'service' check (kind in ('service', 'transit')),
  add column plan_leg_id uuid;
alter table public.robot_mission add constraint robot_mission_plan_leg_fk
  foreign key (plan_leg_id, org_id) references public.plan_leg (id, org_id);
comment on column public.robot_mission.kind is
  'Station network: service (a request''s work) or transit (a path between nodes; no request, session, parcel or boundary needed).';
comment on column public.robot_mission.plan_leg_id is 'Station network: the plan leg this mission carries out.';
create index robot_mission_plan_leg_idx on public.robot_mission (plan_leg_id);
alter table public.robot_mission
  alter column service_request_id drop not null,
  alter column session_id drop not null,
  alter column parcel_id drop not null,
  alter column boundary_id drop not null;
-- Ops' own dispatch bookkeeping (fleet_on_mission_insert) is for service
-- missions only.
drop trigger robot_mission_fleet_insert on public.robot_mission;
create trigger robot_mission_fleet_insert after insert on public.robot_mission
for each row when (new.kind = 'service') execute function private.fleet_on_mission_insert();
alter table public.robot_mission add constraint robot_mission_service_fields_check
  check (kind = 'transit' or (service_request_id is not null and session_id is not null and parcel_id is not null
    and boundary_id is not null));

-- ---------------------------------------------------------------------------
-- 8. Warning codes
-- ---------------------------------------------------------------------------

alter table public.plan_warning drop constraint plan_warning_code_check;
alter table public.plan_warning add constraint plan_warning_code_check check (code in (
  'no_capable_robot', 'out_of_range', 'no_boundary', 'no_price', 'deadline_missed', 'weather',
  'weather_unknown', 'capacity',
  'robot_paused', 'robot_offline', 'robot_rejected', 'robot_no_station', 'dispatch_failed',
  -- Multi-service fleet (planner-v2).
  'no_prescription', 'no_product', 'no_trees', 'phi_conflict', 'no_attachment', 'prep_missing',
  -- Station network (planner-v3).
  'no_path', 'no_depot', 'no_berth', 'station_no_heading', 'robot_no_transit', 'relocation_proposed',
  'relocation_failed', 'transit_failed'));

-- ---------------------------------------------------------------------------
-- 9. Reading and grants
-- ---------------------------------------------------------------------------

revoke all on public.transit_node, public.transit_edge, public.robot_relocation, public.plan_leg
  from anon, authenticated;
grant select on public.transit_node, public.transit_edge, public.robot_relocation, public.plan_leg to authenticated;
grant all on public.transit_node, public.transit_edge, public.robot_relocation, public.plan_leg to service_role;
revoke all on public.transit_node_point from anon, authenticated;
grant select on public.transit_node_point to authenticated, service_role;
create policy transit_node_select on public.transit_node for select to authenticated
using (org_id in (select authz.user_org_ids('{ops,field_staff}')));
create policy transit_edge_select on public.transit_edge for select to authenticated
using (org_id in (select authz.user_org_ids('{ops,field_staff}')));
create policy robot_relocation_select on public.robot_relocation for select to authenticated
using (org_id in (select authz.user_org_ids('{ops,field_staff}')));
create policy plan_leg_select on public.plan_leg for select to authenticated
using (org_id in (select authz.user_org_ids('{ops,field_staff}')));

do $$
declare
  f text;
begin
  foreach f in array array[
    'private.station_network_enabled(uuid)',
    'private.station_infer_depot()',
    'private.transit_node_geom(uuid)',
    'private.station_transit_node()',
    'private.transit_node_point_of(uuid, uuid, text)',
    'private.transit_path_of(jsonb)',
    'private.transit_edge_check(uuid, uuid, uuid, extensions.geometry)',
    'private.transit_node_move_check(uuid, extensions.geometry, text)',
    'private.zone_transit_guard()',
    'private.station_dock_name(uuid)',
    'private.relocation_arrived(uuid, uuid, uuid)',
    'private.robot_state_dock()',
    'private.expire_relocation_proposals()'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'public.ops_set_station_network_enabled(uuid, boolean)',
    'public.ops_save_station(uuid, uuid, text, double precision, double precision, integer, boolean, boolean, double precision, double precision, text, double precision, boolean, boolean)',
    'public.ops_save_transit_node(uuid, uuid, text, text, double precision, double precision, uuid, boolean)',
    'public.ops_save_transit_edge(uuid, uuid, uuid, uuid, jsonb, boolean, text, text, text)',
    'public.ops_approve_transit_edge(uuid)',
    'public.ops_retire_transit_edge(uuid)',
    'public.ops_import_transit_route(uuid, jsonb, text, boolean, text)',
    'public.ops_set_robot_current_station(uuid, uuid)',
    'public.ops_propose_relocation(uuid, uuid, text, text)',
    'public.ops_decide_relocation(uuid, boolean, text)',
    'public.ops_complete_vehicle_relocation(uuid)',
    'public.ops_cancel_relocation(uuid, text)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end;
$$;
