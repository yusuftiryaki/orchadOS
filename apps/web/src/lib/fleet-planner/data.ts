import {
  OPEN_ASSIGNMENT_STATUSES,
  parseSlots,
  type OpenAssignmentStatus,
  type PlanAssignment,
} from "@/lib/fleet-planner/view";
import type { Client } from "@/lib/supabase/types";

// Reads of the ops fleet plan screens (design §5.5), as the signed-in ops
// user (row level security: ops and field staff of the org). Nobody writes
// these tables directly; the ops_* functions do.

export async function plannerEnabled(supabase: Client, orgId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from("fleet_planner_org")
    .select("fleet_planner_enabled")
    .eq("org_id", orgId)
    .maybeSingle();
  if (error) throw error;
  return data?.fleet_planner_enabled === true;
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
    .select("id, org_id, name, location, charge_slots, active, chemical_storage, fill_point");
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
