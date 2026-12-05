import type { Enums } from "@/lib/database.types";
import type { LatLon } from "@/lib/office/local-frame";
import {
  parseRobotState,
  type MissionState,
  type RobotAction,
  type RobotState,
} from "@/lib/robots/protocol";
import { areaGeometry, type AreaGeometry } from "@/lib/services/coverage";
import type { Client } from "@/lib/supabase/types";

// Reads of the ops robots page: robot + model + last state, as the signed-in
// ops user (row level security: ops and field staff of the org).

export interface RobotRow {
  id: string;
  orgId: string;
  name: string;
  modelId: string;
  modelName: string;
  active: boolean;
  lastSeenAt: string | null;
  missionState: MissionState | null;
  missionId: string | null;
  // Fleet planner: the station the robot lives at.
  homeStationId: string | null;
  // Station network: its last transit leg failed and it has not docked since
  // (off the plan until it docks or ops marks it at a station).
  transitFailed: boolean;
}

// No state for this long means the robot is not connected.
export const STALE_AFTER_MS = 60_000;

export function isStale(lastSeenAt: string | null, now: Date): boolean {
  if (!lastSeenAt) return true;
  return now.getTime() - new Date(lastSeenAt).getTime() > STALE_AFTER_MS;
}

export async function listRobots(supabase: Client): Promise<RobotRow[]> {
  const [robots, states, models] = await Promise.all([
    supabase
      .from("robot")
      .select("id, org_id, name, active, robot_model_id, home_station_id, transit_failed_at")
      .order("name"),
    supabase.from("robot_state").select("robot_id, mission_id, mission_state, received_at"),
    supabase.from("robot_model").select("id, name"),
  ]);
  if (robots.error) throw robots.error;
  if (states.error) throw states.error;
  if (models.error) throw models.error;
  const stateOf = new Map(states.data.map((s) => [s.robot_id, s]));
  const modelName = new Map(models.data.map((m) => [m.id, m.name]));
  return robots.data.map((r) => {
    const s = stateOf.get(r.id);
    return {
      id: r.id,
      orgId: r.org_id,
      name: r.name,
      modelId: r.robot_model_id,
      modelName: modelName.get(r.robot_model_id) ?? "",
      active: r.active,
      lastSeenAt: s?.received_at ?? null,
      missionState: (s?.mission_state as MissionState | undefined) ?? null,
      missionId: s?.mission_id ?? null,
      homeStationId: r.home_station_id,
      transitFailed: r.transit_failed_at !== null,
    };
  });
}

// Active robot models for the registration form.
export async function listRobotModels(supabase: Client): Promise<{ id: string; name: string }[]> {
  const { data, error } = await supabase
    .from("robot_model")
    .select("id, name")
    .eq("active", true)
    .order("name");
  if (error) throw error;
  return data;
}

// Multi-service fleet: attachment models (sprayer, tiller, carrier) and the
// one mounted on each robot (robot_attachment, removed_at null).
export interface AttachmentModel {
  id: string;
  name: string;
  kind: string;
  tankL: number | null;
  active: boolean;
}

export interface MountedAttachment {
  robotId: string;
  model: AttachmentModel;
  mountedAt: string;
}

export async function listAttachmentModels(supabase: Client): Promise<AttachmentModel[]> {
  const { data, error } = await supabase
    .from("attachment_model")
    .select("id, name, kind, tank_l, active")
    .order("name");
  if (error) throw error;
  return data.map((m) => ({
    id: m.id,
    name: m.name,
    kind: m.kind,
    tankL: m.tank_l,
    active: m.active,
  }));
}

// robot id -> its mounted attachment.
export async function listMountedAttachments(
  supabase: Client,
  models: AttachmentModel[],
): Promise<Map<string, MountedAttachment>> {
  const { data, error } = await supabase
    .from("robot_attachment")
    .select("robot_id, attachment_model_id, mounted_at")
    .is("removed_at", null);
  if (error) throw error;
  const byId = new Map(models.map((m) => [m.id, m]));
  const out = new Map<string, MountedAttachment>();
  for (const a of data) {
    const model = byId.get(a.attachment_model_id);
    if (model) out.set(a.robot_id, { robotId: a.robot_id, model, mountedAt: a.mounted_at });
  }
  return out;
}

// Robots ops may send a service request to: active, of a model linked to the
// service and, when the request names a model, of that model (as
// ops_dispatch_robot_mission checks; it decides).
export async function listDispatchRobots(
  supabase: Client,
  request: { serviceTypeId: string; robotModelId: string | null },
): Promise<RobotRow[]> {
  const [robots, links] = await Promise.all([
    listRobots(supabase),
    supabase
      .from("service_type_robot_model")
      .select("robot_model_id")
      .eq("service_type_id", request.serviceTypeId),
  ]);
  if (links.error) throw links.error;
  const models = new Set(links.data.map((l) => l.robot_model_id));
  return robots.filter(
    (r) =>
      r.active &&
      models.has(r.modelId) &&
      (request.robotModelId === null || r.modelId === request.robotModelId),
  );
}

export type MissionStatus = Enums<"robot_mission_status">;

// Open missions take commands (private.robot_mission_open).
export const OPEN_MISSION_STATUSES: readonly MissionStatus[] = [
  "dispatched",
  "accepted",
  "running",
  "paused",
];

export interface RequestMission {
  id: string;
  status: MissionStatus;
  robotId: string;
  robotName: string;
  // The site file the robot received (immutable snapshot).
  site: GeoJSON.FeatureCollection;
  dispatchedAt: string;
  finishedAt: string | null;
  // The robot's rejection reason or closing message.
  reason: string | null;
}

export interface MissionCommand {
  id: string;
  action: RobotAction;
  status: "pending" | "ok" | "failed";
  requestedAt: string;
  message: string | null;
}

export interface RequestMissionView {
  mission: RequestMission | null;
  // The robot's last state while it was on this mission.
  lastState: RobotState | null;
  // When that state arrived (the server's clock).
  lastSeenAt: string | null;
  track: LatLon[];
  commands: MissionCommand[];
}

const EMPTY_SITE: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

function asSite(x: unknown): GeoJSON.FeatureCollection {
  const o = x as { type?: unknown; features?: unknown } | null;
  return o && o.type === "FeatureCollection" && Array.isArray(o.features)
    ? (o as GeoJSON.FeatureCollection)
    : EMPTY_SITE;
}

// Track chunk points [t, lat, lon, work] in order; malformed points are skipped.
export function trackPoints(chunks: { points: unknown }[]): LatLon[] {
  const out: LatLon[] = [];
  for (const c of chunks) {
    if (!Array.isArray(c.points)) continue;
    for (const p of c.points) {
      if (!Array.isArray(p)) continue;
      const [, lat, lon] = p as unknown[];
      if (typeof lat === "number" && typeof lon === "number") out.push({ lat, lon });
    }
  }
  return out;
}

// The latest mission of a service request with the robot's last state on it,
// its track (chunks joined in order) and its commands, as the ops user.
export async function getRequestMission(
  supabase: Client,
  requestId: string,
): Promise<RequestMissionView> {
  const { data: m, error } = await supabase
    .from("robot_mission")
    .select("id, status, robot_id, site, dispatched_at, finished_at, reason")
    .eq("service_request_id", requestId)
    .order("dispatched_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!m) return { mission: null, lastState: null, lastSeenAt: null, track: [], commands: [] };
  const [robot, state, chunks, commands] = await Promise.all([
    supabase.from("robot").select("name").eq("id", m.robot_id).maybeSingle(),
    supabase
      .from("robot_state")
      .select("state, received_at")
      .eq("robot_id", m.robot_id)
      .eq("mission_id", m.id)
      .maybeSingle(),
    supabase.from("robot_track_chunk").select("points").eq("mission_id", m.id).order("chunk_seq"),
    supabase
      .from("robot_mission_command")
      .select("id, action, status, requested_at, message")
      .eq("mission_id", m.id)
      .order("requested_at"),
  ]);
  for (const r of [robot, state, chunks, commands]) if (r.error) throw r.error;
  return {
    mission: {
      id: m.id,
      status: m.status,
      robotId: m.robot_id,
      robotName: robot.data?.name ?? "",
      site: asSite(m.site),
      dispatchedAt: m.dispatched_at,
      finishedAt: m.finished_at,
      reason: m.reason,
    },
    lastState: state.data ? parseRobotState(state.data.state) : null,
    lastSeenAt: state.data?.received_at ?? null,
    track: trackPoints(chunks.data ?? []),
    commands: (commands.data ?? []).map((c) => ({
      id: c.id,
      action: c.action,
      status: c.status as MissionCommand["status"],
      requestedAt: c.requested_at,
      message: c.message,
    })),
  };
}

// The coverage of a request's last done mission, as ops sees it before
// closing the job (ops_service_coverage): ratio and areas, or null while
// unknown (track incomplete, not computed, or the computation failed:
// coverageFailed); whether ops showed it to the owner; the site file of that
// mission for the map. Null without a done mission.
export interface ServiceCoverage {
  missionId: string;
  coverageId: string | null;
  ratio: number | null;
  mowableAreaM2: number | null;
  coveredAreaM2: number | null;
  // No coverage because its computation failed (a coverage_failed event).
  coverageFailed: boolean;
  // That failure was a timeout the job robot-coverage-retry will still retry.
  coverageRetryPending: boolean;
  // Ops chose a coverage for the owner when completing the job.
  shownToOwner: boolean;
  covered: AreaGeometry | null;
  site: GeoJSON.FeatureCollection;
}

export async function getServiceCoverage(
  supabase: Client,
  requestId: string,
): Promise<ServiceCoverage | null> {
  const { data, error } = await supabase.rpc("ops_service_coverage", {
    p_request_id: requestId,
  });
  if (error) throw error;
  const row = data?.[0];
  if (!row) return null;
  const mission = await supabase
    .from("robot_mission")
    .select("site")
    .eq("id", row.mission_id)
    .maybeSingle();
  if (mission.error) throw mission.error;
  return {
    missionId: row.mission_id,
    coverageId: row.coverage_id ?? null,
    ratio: row.ratio ?? null,
    mowableAreaM2: row.mowable_area_m2 ?? null,
    coveredAreaM2: row.covered_area_m2 ?? null,
    coverageFailed: row.coverage_failed === true,
    coverageRetryPending: row.coverage_retry_pending === true,
    shownToOwner: row.shown_to_owner === true,
    covered: areaGeometry(row.covered_geojson),
    site: asSite(mission.data?.site),
  };
}
