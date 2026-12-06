import {
  OPEN_ASSIGNMENT_STATUSES,
  parseSlots,
  type OpenAssignmentStatus,
  type PlanAssignment,
} from "@/lib/fleet-planner/view";
import {
  coordsOf,
  type EdgeStatus,
  type NetEdge,
  type NetNode,
  type NodeKind,
} from "@/lib/fleet-planner/network";
import {
  LEG_KINDS,
  LEG_STATUSES,
  OPEN_RELOCATION_STATUSES,
  type LegKind,
  type LegStatus,
  type PlanLeg,
  type Relocation,
} from "@/lib/fleet-planner/legs";
import type { Client } from "@/lib/supabase/types";

// Reads of the ops fleet plan screens (design §5.5), as the signed-in ops
// user (row level security: ops and field staff of the org). Nobody writes
// these tables directly; the ops_* functions do.

export async function plannerEnabled(supabase: Client, orgId: string): Promise<boolean> {
  return (await plannerSwitches(supabase, orgId)).planner;
}

// The org's planner switch and the station network switch (spec
// 2026-12-05-istasyon-agi-design.md §5.1; the network only counts with the
// planner on).
export async function plannerSwitches(
  supabase: Client,
  orgId: string,
): Promise<{ planner: boolean; network: boolean }> {
  const { data, error } = await supabase
    .from("fleet_planner_org")
    .select("fleet_planner_enabled, station_network_enabled")
    .eq("org_id", orgId)
    .maybeSingle();
  if (error) throw error;
  return {
    planner: data?.fleet_planner_enabled === true,
    network: data?.station_network_enabled === true,
  };
}

export interface Station {
  id: string;
  orgId: string;
  name: string;
  lat: number | null;
  lon: number | null;
  chargeSlots: number;
  active: boolean;
  // Multi-service fleet: keeps plant protection products; where tanks are
  // filled (null: the station's place).
  chemicalStorage: boolean;
  fillLat: number | null;
  fillLon: number | null;
  // Station network: depot or charge; compass heading of a docked robot.
  kind: "depot" | "charge";
  dockHeading: number | null;
}

// PostgREST returns a geometry column as GeoJSON.
function pointOf(value: unknown): { lat: number; lon: number } | null {
  const p = value as { type?: unknown; coordinates?: unknown } | null;
  if (p?.type !== "Point" || !Array.isArray(p.coordinates)) return null;
  const [lon, lat] = p.coordinates as unknown[];
  return typeof lat === "number" && typeof lon === "number" ? { lat, lon } : null;
}

// The stations of one org, or (null) of every org the user may read.
export async function listStations(supabase: Client, orgId: string | null): Promise<Station[]> {
  let q = supabase
    .from("station")
    .select(
      "id, org_id, name, location, charge_slots, active, chemical_storage, fill_point, kind, dock_heading_deg",
    );
  if (orgId) q = q.eq("org_id", orgId);
  const { data, error } = await q.order("name");
  if (error) throw error;
  return data.map((s) => {
    const p = pointOf(s.location);
    const fill = pointOf(s.fill_point);
    return {
      id: s.id,
      orgId: s.org_id,
      name: s.name,
      lat: p?.lat ?? null,
      lon: p?.lon ?? null,
      chargeSlots: s.charge_slots,
      active: s.active,
      chemicalStorage: s.chemical_storage,
      fillLat: fill?.lat ?? null,
      fillLon: fill?.lon ?? null,
      kind: s.kind === "depot" ? "depot" : "charge",
      dockHeading: s.dock_heading_deg,
    };
  });
}

export interface FleetRobot {
  id: string;
  name: string;
  active: boolean;
  homeStationId: string | null;
}

export async function listFleetRobots(supabase: Client, orgId: string): Promise<FleetRobot[]> {
  const { data, error } = await supabase
    .from("robot")
    .select("id, name, active, home_station_id")
    .eq("org_id", orgId)
    .order("name");
  if (error) throw error;
  return data.map((r) => ({
    id: r.id,
    name: r.name,
    active: r.active,
    homeStationId: r.home_station_id,
  }));
}

export interface PlanRun {
  id: string;
  trigger: string;
  reason: string | null;
  mode: string;
  status: string;
  resultSummary: unknown;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
}

const RUN_COLUMNS =
  "id, trigger, reason, mode, status, result_summary, error, started_at, finished_at";

type RunRow = {
  id: string;
  trigger: string;
  reason: string | null;
  mode: string;
  status: string;
  result_summary: unknown;
  error: string | null;
  started_at: string;
  finished_at: string | null;
};

const toRun = (r: RunRow): PlanRun => ({
  id: r.id,
  trigger: r.trigger,
  reason: r.reason,
  mode: r.mode,
  status: r.status,
  resultSummary: r.result_summary,
  error: r.error,
  startedAt: r.started_at,
  finishedAt: r.finished_at,
});

// The latest run of the org (any status) and the latest done one (whose
// warnings are the current list).
export async function latestRuns(
  supabase: Client,
  orgId: string,
): Promise<{ last: PlanRun | null; lastDone: PlanRun | null }> {
  const [last, done] = await Promise.all([
    supabase
      .from("plan_run")
      .select(RUN_COLUMNS)
      .eq("org_id", orgId)
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("plan_run")
      .select(RUN_COLUMNS)
      .eq("org_id", orgId)
      .eq("status", "done")
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  if (last.error) throw last.error;
  if (done.error) throw done.error;
  return {
    last: last.data ? toRun(last.data) : null,
    lastDone: done.data ? toRun(done.data) : null,
  };
}

const ASSIGNMENT_COLUMNS =
  "id, service_request_id, parcel_id, robot_id, start_day, day_count, slots, seq, status, locked, reason, service_request(number, parcel(name), service_type(work_mode))";

type AssignmentRow = {
  id: string;
  service_request_id: string;
  parcel_id: string;
  robot_id: string | null;
  start_day: string;
  day_count: number;
  slots: unknown;
  seq: number | null;
  status: string;
  locked: boolean;
  reason: unknown;
  service_request: {
    number: string;
    parcel: { name: string } | null;
    service_type: { work_mode: string } | null;
  } | null;
};

function toAssignment(a: AssignmentRow): PlanAssignment {
  const reason = a.reason;
  return {
    id: a.id,
    serviceRequestId: a.service_request_id,
    requestNumber: a.service_request?.number ?? "",
    parcelId: a.parcel_id,
    parcelName: a.service_request?.parcel?.name ?? "",
    robotId: a.robot_id,
    startDay: a.start_day,
    dayCount: a.day_count,
    slots: parseSlots(a.slots),
    seq: a.seq,
    status: a.status as OpenAssignmentStatus,
    locked: a.locked,
    reason:
      reason && typeof reason === "object" && !Array.isArray(reason)
        ? (reason as Record<string, unknown>)
        : {},
    rental: a.service_request?.service_type?.work_mode === "hourly_rental",
  };
}

// Open assignments (proposed, committed, dispatched) of the org.
export async function listOpenAssignments(
  supabase: Client,
  orgId: string,
): Promise<PlanAssignment[]> {
  const { data, error } = await supabase
    .from("plan_assignment")
    .select(ASSIGNMENT_COLUMNS)
    .eq("org_id", orgId)
    .in("status", [...OPEN_ASSIGNMENT_STATUSES])
    .order("start_day")
    .order("seq");
  if (error) throw error;
  return (data as unknown as AssignmentRow[]).map(toAssignment);
}

// The open assignment of one request, or null.
export async function requestAssignment(
  supabase: Client,
  requestId: string,
): Promise<PlanAssignment | null> {
  const { data, error } = await supabase
    .from("plan_assignment")
    .select(ASSIGNMENT_COLUMNS)
    .eq("service_request_id", requestId)
    .in("status", [...OPEN_ASSIGNMENT_STATUSES])
    .maybeSingle();
  if (error) throw error;
  return data ? toAssignment(data as unknown as AssignmentRow) : null;
}

export interface PlanWarningRow {
  id: string;
  code: string;
  serviceRequestId: string | null;
  requestNumber: string | null;
  parcelId: string | null;
  parcelName: string | null;
  robotId: string | null;
  detail: Record<string, unknown>;
}

export async function listWarnings(supabase: Client, runId: string): Promise<PlanWarningRow[]> {
  const { data, error } = await supabase
    .from("plan_warning")
    .select(
      "id, code, service_request_id, robot_id, detail, created_at, service_request(number, parcel_id, parcel(name))",
    )
    .eq("run_id", runId)
    .order("created_at")
    .order("id");
  if (error) throw error;
  type Row = {
    id: string;
    code: string;
    service_request_id: string | null;
    robot_id: string | null;
    detail: unknown;
    service_request: { number: string; parcel_id: string; parcel: { name: string } | null } | null;
  };
  return (data as unknown as Row[]).map((w) => ({
    id: w.id,
    code: w.code,
    serviceRequestId: w.service_request_id,
    requestNumber: w.service_request?.number ?? null,
    parcelId: w.service_request?.parcel_id ?? null,
    parcelName: w.service_request?.parcel?.name ?? null,
    robotId: w.robot_id,
    detail:
      w.detail && typeof w.detail === "object" && !Array.isArray(w.detail)
        ? (w.detail as Record<string, unknown>)
        : {},
  }));
}

export interface OpenMowingRequest {
  id: string;
  number: string;
  status: string;
  parcelId: string;
  parcelName: string;
}

// Open (requested or scheduled) mowing requests of the org.
export async function listOpenMowingRequests(
  supabase: Client,
  orgId: string,
): Promise<OpenMowingRequest[]> {
  const { data, error } = await supabase
    .from("service_request")
    .select("id, number, status, parcel_id, parcel(name), service_type!inner(operation_kind)")
    .eq("org_id", orgId)
    .in("status", ["requested", "scheduled"])
    .eq("service_type.operation_kind", "mowing")
    .order("created_at");
  if (error) throw error;
  return data.map((r) => ({
    id: r.id,
    number: r.number,
    status: r.status,
    parcelId: r.parcel_id,
    parcelName: r.parcel?.name ?? "",
  }));
}

// ---------------------------------------------------------------------------
// Station network (spec 2026-12-05-istasyon-agi-design.md §5.3, §9)
// ---------------------------------------------------------------------------

// A parcel's entry point (an entry_point zone that is a point) not yet a node.
export interface EntryCandidate {
  zoneId: string;
  parcelId: string;
  parcelName: string;
  lon: number;
  lat: number;
}

export interface Network {
  nodes: NetNode[];
  edges: NetEdge[];
  candidates: EntryCandidate[];
}

const NODE_KINDS: readonly NodeKind[] = ["station", "parcel_entry", "junction"];
const EDGE_STATUSES: readonly EdgeStatus[] = ["draft", "approved", "retired"];

// The org's nodes (with their resolved places), every path (retired too, as
// history) and the parcels' entry points that are not nodes yet.
export async function loadNetwork(supabase: Client, orgId: string): Promise<Network> {
  const [nodes, edges, zones] = await Promise.all([
    supabase
      .from("transit_node_point")
      .select("id, kind, name, location, active, station_kind, parcel_id, zone_id")
      .eq("org_id", orgId),
    supabase
      .from("transit_edge")
      .select(
        "id, from_node, to_node, path, length_m, bidirectional, status, source, name, note, replaces_id",
      )
      .eq("org_id", orgId)
      .order("created_at"),
    supabase
      .from("zone")
      .select("id, parcel_id, geom, parcel(name)")
      .eq("org_id", orgId)
      .eq("kind", "entry_point"),
  ]);
  if (nodes.error) throw nodes.error;
  if (edges.error) throw edges.error;
  if (zones.error) throw zones.error;
  const netNodes: NetNode[] = nodes.data.flatMap((n) => {
    const kind = n.kind as NodeKind;
    if (!n.id || !NODE_KINDS.includes(kind)) return [];
    const p = pointOf(n.location);
    return [
      {
        id: n.id,
        kind,
        name: n.name ?? "",
        lon: p?.lon ?? null,
        lat: p?.lat ?? null,
        active: n.active === true,
        stationKind:
          n.station_kind === "depot" || n.station_kind === "charge" ? n.station_kind : null,
        parcelId: n.parcel_id,
      },
    ];
  });
  const nodeZones = new Set(nodes.data.map((n) => n.zone_id).filter(Boolean));
  const candidates: EntryCandidate[] = zones.data.flatMap((z) => {
    const p = pointOf(z.geom);
    if (!p || nodeZones.has(z.id)) return [];
    return [
      {
        zoneId: z.id,
        parcelId: z.parcel_id,
        parcelName: z.parcel?.name ?? "",
        lon: p.lon,
        lat: p.lat,
      },
    ];
  });
  return {
    nodes: netNodes,
    edges: edges.data.map((e) => ({
      id: e.id,
      from: e.from_node,
      to: e.to_node,
      coords: coordsOf(e.path),
      lengthM: e.length_m,
      bidirectional: e.bidirectional,
      status: EDGE_STATUSES.includes(e.status as EdgeStatus) ? (e.status as EdgeStatus) : "retired",
      source: e.source === "taught" ? "taught" : "drawn",
      name: e.name,
      note: e.note,
      replacesId: e.replaces_id,
    })),
    candidates,
  };
}

// Org memberships of the user with the roles that may see the network.
export async function networkOrgs(
  supabase: Client,
  userId: string,
): Promise<{ id: string; name: string; ops: boolean }[]> {
  const { data, error } = await supabase
    .from("membership")
    .select("org_id, role, org(name)")
    .eq("user_id", userId)
    .in("role", ["ops", "field_staff"]);
  if (error) throw error;
  const byOrg = new Map<string, { id: string; name: string; ops: boolean }>();
  for (const m of data) {
    const o = byOrg.get(m.org_id) ?? { id: m.org_id, name: m.org?.name ?? m.org_id, ops: false };
    o.ops ||= m.role === "ops";
    byOrg.set(m.org_id, o);
  }
  return [...byOrg.values()].sort((a, b) => a.name.localeCompare(b.name, "tr"));
}

// ---------------------------------------------------------------------------
// Plan legs and relocations (spec 2026-12-05-istasyon-agi-design.md §9)
// ---------------------------------------------------------------------------

// The org's legs from a day on (the plan screen's horizon), in order.
export async function listPlanLegs(
  supabase: Client,
  orgId: string,
  fromDay: string,
): Promise<PlanLeg[]> {
  const { data, error } = await supabase
    .from("plan_leg")
    .select(
      "id, robot_id, day, seq, kind, status, station_id, assignment_id, relocation_id, start_at, end_at",
    )
    .eq("org_id", orgId)
    .gte("day", fromDay)
    .order("day")
    .order("seq");
  if (error) throw error;
  return data.flatMap((l) =>
    (LEG_KINDS as readonly string[]).includes(l.kind) &&
    (LEG_STATUSES as readonly string[]).includes(l.status)
      ? [
          {
            id: l.id,
            robotId: l.robot_id,
            day: l.day,
            seq: l.seq,
            kind: l.kind as LegKind,
            status: l.status as LegStatus,
            stationId: l.station_id,
            assignmentId: l.assignment_id,
            relocationId: l.relocation_id,
            startAt: l.start_at,
            endAt: l.end_at,
          },
        ]
      : [],
  );
}

// Open relocations (proposed, approved, in_progress) and failed ones of the
// last 2 days, newest first.
export async function listRelocations(supabase: Client, orgId: string): Promise<Relocation[]> {
  const since = new Date(Date.now() - 2 * 86_400_000).toISOString();
  const { data, error } = await supabase
    .from("robot_relocation")
    .select(
      "id, robot_id, from_station_id, to_station_id, origin, mode, status, reason, planned_day, proposed_at, completed_at",
    )
    .eq("org_id", orgId)
    .or(
      `status.in.(${OPEN_RELOCATION_STATUSES.join(",")}),and(status.eq.failed,completed_at.gte.${since})`,
    )
    .order("proposed_at", { ascending: false });
  if (error) throw error;
  return data.map((r) => ({
    id: r.id,
    robotId: r.robot_id,
    fromStationId: r.from_station_id,
    toStationId: r.to_station_id,
    origin: r.origin === "ops" ? "ops" : "planner",
    mode: r.mode === "vehicle" ? "vehicle" : "self",
    status: r.status,
    reason:
      r.reason && typeof r.reason === "object" && !Array.isArray(r.reason)
        ? (r.reason as Record<string, unknown>)
        : {},
    plannedDay: r.planned_day,
    proposedAt: r.proposed_at,
  }));
}
