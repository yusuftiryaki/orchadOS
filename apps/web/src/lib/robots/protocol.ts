// Parser for the robot protocol `orchados.robot/1` (docs/arayuzler.md, "Robot görev protokolü").
// Hand-written validation: unknown fields are dropped, unknown enum values reject the message.

export const MISSION_STATES = [
  "received",
  "starting",
  "running",
  "paused",
  "charging",
  "done",
  "failed",
  "aborted",
  "idle",
] as const;
export type MissionState = (typeof MISSION_STATES)[number];

export const ROBOT_ACTIONS = ["pause", "resume", "abort"] as const;
export type RobotAction = (typeof ROBOT_ACTIONS)[number];

const FIX_TYPES = ["none", "gps", "dgps", "rtk_float", "rtk_fixed"] as const;
type FixType = (typeof FIX_TYPES)[number];

export interface RobotState {
  schema: string;
  robot_id: string;
  ts: string;
  order_id: string | null;
  seq: number;
  mission_state: MissionState;
  progress: { index: number; total: number; lap: number };
  work: boolean;
  position: { lat: number; lon: number; fix: FixType; sigma_m?: number } | null;
  heading_deg: number | null;
  battery: { soc?: number; supervisor: string } | null;
  skipped: number;
  errors: string[];
  // Optional (camera, docs/arayuzler.md "Kamera"): what the robot can do now.
  camera?: CameraCaps;
  // Optional (station network, docs/arayuzler.md "İstasyon ağı"): the station
  // the robot is docked at (`ST-…`), null when it is not docked; left out by
  // an agent that does not know it.
  dock?: string | null;
  // Optional: true when the agent runs `transit` missions and `order.dock`.
  transit?: boolean;
}

export interface CameraCaps {
  front: boolean;
  live: boolean;
  pano360: boolean;
}

export interface InstantAction {
  schema: string;
  robot_id: string;
  ts: string;
  action_id: string;
  order_id: string;
  action: RobotAction;
  // Optional: planner_evening / planner_morning from the fleet planner; any
  // other text is kept and means nothing (docs/arayuzler.md).
  reason?: string;
}

type Obj = Record<string, unknown>;

const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);
const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const isInt = (x: unknown): x is number => Number.isInteger(x);
const isStr = (x: unknown): x is string => typeof x === "string";
const oneOf = <T extends string>(list: readonly T[], x: unknown): x is T =>
  isStr(x) && (list as readonly string[]).includes(x);

function parseEnvelope(o: Obj): { schema: string; robot_id: string; ts: string } | null {
  if (o.schema !== "orchados.robot/1") return null;
  if (!isStr(o.robot_id) || !isStr(o.ts)) return null;
  return { schema: o.schema, robot_id: o.robot_id, ts: o.ts };
}

function parsePosition(x: unknown): RobotState["position"] | undefined {
  if (x === null) return null;
  if (!isObj(x) || !isNum(x.lat) || !isNum(x.lon) || !oneOf(FIX_TYPES, x.fix)) return undefined;
  if (x.sigma_m !== undefined && !isNum(x.sigma_m)) return undefined;
  return x.sigma_m === undefined
    ? { lat: x.lat, lon: x.lon, fix: x.fix }
    : { lat: x.lat, lon: x.lon, fix: x.fix, sigma_m: x.sigma_m };
}

function parseBattery(x: unknown): RobotState["battery"] | undefined {
  if (x === null) return null;
  if (!isObj(x) || !isStr(x.supervisor)) return undefined;
  if (x.soc !== undefined && !isNum(x.soc)) return undefined;
  return x.soc === undefined
    ? { supervisor: x.supervisor }
    : { soc: x.soc, supervisor: x.supervisor };
}

export function parseRobotState(x: unknown): RobotState | null {
  if (!isObj(x)) return null;
  const env = parseEnvelope(x);
  if (!env) return null;
  if (x.order_id !== null && !isStr(x.order_id)) return null;
  if (!isInt(x.seq) || !oneOf(MISSION_STATES, x.mission_state)) return null;
  const p = x.progress;
  if (!isObj(p) || !isNum(p.index) || !isNum(p.total) || !isNum(p.lap)) return null;
  if (typeof x.work !== "boolean") return null;
  const position = parsePosition(x.position);
  if (position === undefined) return null;
  if (x.heading_deg !== null && !isNum(x.heading_deg)) return null;
  const battery = parseBattery(x.battery);
  if (battery === undefined) return null;
  if (!isNum(x.skipped)) return null;
  if (!Array.isArray(x.errors) || !x.errors.every(isStr)) return null;
  const camera = parseCameraCaps(x.camera);
  // state.dock and state.transit: additive, so a malformed one is left out
  // rather than rejecting the state (the camera rule).
  const dock = x.dock === null || (isStr(x.dock) && x.dock.length > 0) ? x.dock : undefined;
  return {
    ...(camera ? { camera } : {}),
    ...(dock !== undefined ? { dock } : {}),
    ...(x.transit === true ? { transit: true } : {}),
    ...env,
    order_id: x.order_id,
    seq: x.seq,
    mission_state: x.mission_state,
    progress: { index: p.index, total: p.total, lap: p.lap },
    work: x.work,
    position,
    heading_deg: x.heading_deg,
    battery,
    skipped: x.skipped,
    errors: x.errors,
  };
}

// state.camera: an additive field, so a malformed one is no camera rather
// than a rejected state.
function parseCameraCaps(x: unknown): CameraCaps | null {
  if (!isObj(x)) return null;
  const { front, live, pano360 } = x;
  if (typeof front !== "boolean" || typeof live !== "boolean" || typeof pano360 !== "boolean")
    return null;
  return { front, live, pano360 };
}

export function parseInstantAction(x: unknown): InstantAction | null {
  if (!isObj(x)) return null;
  const env = parseEnvelope(x);
  if (!env) return null;
  if (!isStr(x.action_id) || !isStr(x.order_id) || !oneOf(ROBOT_ACTIONS, x.action)) return null;
  const action: InstantAction = {
    ...env,
    action_id: x.action_id,
    order_id: x.order_id,
    action: x.action,
  };
  if (isStr(x.reason)) action.reason = x.reason;
  return action;
}

/** Percentage of waypoints done, or null when the total is unknown. */
export function progressPercent(s: RobotState): number | null {
  const { index, total } = s.progress;
  if (total <= 0) return null;
  return Math.min(100, Math.max(0, (index / total) * 100));
}

// Multi-service fleet (docs/arayuzler.md "Görev türleri"): the mission types
// an order carries and the result an order_result carries for each. An agent
// that does not know a type rejects the order with reason
// `unsupported_mission`.
// `transit` (station network, docs/arayuzler.md "İstasyon ağı"): follow an
// approved route of the order's site, optionally docking at its end.
export const MISSION_TYPES = ["coverage", "per_tree", "rental", "transit"] as const;
export type MissionType = (typeof MISSION_TYPES)[number];

export interface TreeTarget {
  id: string;
  name: string;
  lat: number;
  lon: number;
}

export type Mission =
  | {
      type: "coverage";
      area: string;
      spray: {
        product: string;
        registration_no: string;
        dose_per_donum: number;
        dose_unit: string;
        water_l_per_donum: number;
        tank_l: number;
        tanks: number;
        refill_at: { lat: number; lon: number } | null;
      } | null;
    }
  | {
      type: "per_tree";
      area: string;
      trees: TreeTarget[];
      radius_m: number | null;
      depth_cm: number | null;
    }
  | {
      type: "rental";
      area: string;
      entry: { lat: number; lon: number };
      window_start: string;
      window_end: string;
      remote_control: boolean;
      warn_before_end_min: number;
    }
  | {
      type: "transit";
      route: string;
      // The parcel the route starts from: inside it the robot drives freely
      // to the route's start (otherwise it must be within 15 m of it).
      area: string | null;
      // Dock at order.dock's station at the end of the route.
      dock: boolean;
      max_offset_m: number;
    };

/** The robot's default allowed cross-track offset on a route (NEO-6M). */
export const TRANSIT_DEFAULT_MAX_OFFSET_M = 3.0;
/** The bounds maraba accepts for params.max_offset_m (mission.py); outside
 * them the robot would refuse to start, so the order is invalid here. */
export const TRANSIT_MAX_OFFSET_M = { min: 0.5, max: 50 } as const;

const isPoint = (x: unknown): x is { lat: number; lon: number } =>
  isObj(x) && isNum(x.lat) && isNum(x.lon);

export function parseMission(x: unknown): Mission | null {
  if (!isObj(x) || !oneOf(MISSION_TYPES, x.type)) return null;
  if (x.type === "transit") {
    if (!isStr(x.route) || x.route.length === 0) return null;
    // `area`: a name, or absent / null (no area) — the robot's rule too.
    if (x.area !== undefined && x.area !== null && !(isStr(x.area) && x.area.length > 0))
      return null;
    const p = isObj(x.params) ? x.params : {};
    if (p.dock !== undefined && typeof p.dock !== "boolean") return null;
    if (
      p.max_offset_m !== undefined &&
      !(
        isNum(p.max_offset_m) &&
        p.max_offset_m >= TRANSIT_MAX_OFFSET_M.min &&
        p.max_offset_m <= TRANSIT_MAX_OFFSET_M.max
      )
    )
      return null;
    return {
      type: "transit",
      route: x.route,
      area: isStr(x.area) ? x.area : null,
      dock: p.dock === true,
      max_offset_m: isNum(p.max_offset_m) ? p.max_offset_m : TRANSIT_DEFAULT_MAX_OFFSET_M,
    };
  }
  if (!isStr(x.area)) return null;
  if (x.type === "coverage") {
    const params = isObj(x.params) ? x.params : {};
    const s = params.spray;
    if (s === undefined) return { type: "coverage", area: x.area, spray: null };
    if (
      !isObj(s) ||
      !isStr(s.product) ||
      !isStr(s.registration_no) ||
      !isNum(s.dose_per_donum) ||
      !isStr(s.dose_unit) ||
      !isNum(s.water_l_per_donum) ||
      !isNum(s.tank_l) ||
      !isInt(s.tanks) ||
      (s.refill_at !== undefined && !isPoint(s.refill_at))
    )
      return null;
    return {
      type: "coverage",
      area: x.area,
      spray: {
        product: s.product,
        registration_no: s.registration_no,
        dose_per_donum: s.dose_per_donum,
        dose_unit: s.dose_unit,
        water_l_per_donum: s.water_l_per_donum,
        tank_l: s.tank_l,
        tanks: s.tanks,
        refill_at: isPoint(s.refill_at) ? { lat: s.refill_at.lat, lon: s.refill_at.lon } : null,
      },
    };
  }
  if (x.type === "per_tree") {
    if (!Array.isArray(x.trees) || x.trees.length === 0) return null;
    const trees: TreeTarget[] = [];
    for (const t of x.trees) {
      if (!isObj(t) || !isStr(t.id) || !isStr(t.name) || !isNum(t.lat) || !isNum(t.lon))
        return null;
      trees.push({ id: t.id, name: t.name, lat: t.lat, lon: t.lon });
    }
    const p = isObj(x.params) ? x.params : {};
    if (p.radius_m !== undefined && !isNum(p.radius_m)) return null;
    if (p.depth_cm !== undefined && !isNum(p.depth_cm)) return null;
    return {
      type: "per_tree",
      area: x.area,
      trees,
      radius_m: isNum(p.radius_m) ? p.radius_m : null,
      depth_cm: isNum(p.depth_cm) ? p.depth_cm : null,
    };
  }
  if (
    !isPoint(x.entry) ||
    !isStr(x.window_start) ||
    !isStr(x.window_end) ||
    Number.isNaN(Date.parse(x.window_start)) ||
    !(Date.parse(x.window_end) > Date.parse(x.window_start)) ||
    typeof x.remote_control !== "boolean" ||
    !isInt(x.warn_before_end_min)
  )
    return null;
  return {
    type: "rental",
    area: x.area,
    entry: { lat: x.entry.lat, lon: x.entry.lon },
    window_start: x.window_start,
    window_end: x.window_end,
    remote_control: x.remote_control,
    warn_before_end_min: x.warn_before_end_min,
  };
}

export type OrderResultDetail =
  | { type: "transit" }
  | { type: "coverage"; applied_mix_l?: number; refills?: number }
  | { type: "per_tree"; trees: { id: string; done: boolean; reason?: string }[] }
  | { type: "rental"; remote_min?: number; distance_m?: number; stops?: number };

const nonNegative = (x: unknown) => x === undefined || (isNum(x) && x >= 0);

/** The `result` of an order_result for a mission type; null when invalid. */
export function parseOrderResultDetail(type: MissionType, x: unknown): OrderResultDetail | null {
  if (!isObj(x)) return null;
  // A transit carries no result of its own (its track and outcome say it all).
  if (type === "transit") return { type };
  if (type === "per_tree") {
    if (!Array.isArray(x.trees)) return null;
    const trees: { id: string; done: boolean; reason?: string }[] = [];
    const seen = new Set<string>();
    for (const t of x.trees) {
      if (!isObj(t) || !isStr(t.id) || typeof t.done !== "boolean" || seen.has(t.id)) return null;
      if (t.reason !== undefined && (!isStr(t.reason) || t.reason.length > 60)) return null;
      seen.add(t.id);
      trees.push(
        t.reason === undefined
          ? { id: t.id, done: t.done }
          : { id: t.id, done: t.done, reason: t.reason },
      );
    }
    return { type, trees };
  }
  const keys =
    type === "rental" ? ["remote_min", "distance_m", "stops"] : ["applied_mix_l", "refills"];
  if (!keys.every((k) => nonNegative(x[k]))) return null;
  return {
    type,
    ...Object.fromEntries(keys.filter((k) => x[k] !== undefined).map((k) => [k, x[k]])),
  } as OrderResultDetail;
}

// --- orders and the station network (docs/arayuzler.md "İstasyon ağı") ------

/** A station of the order's site: the docked robot's position and heading. */
export interface SiteStation {
  name: string;
  lat: number;
  lon: number;
  heading_deg: number;
}

/** A route of the order's site (GeoJSON LineString, [lon, lat] points). */
export interface SiteRoute {
  name: string;
  points: { lat: number; lon: number }[];
}

/** What the protocol checks of an order's site: the names missions and
 * `order.dock` refer to. The robot validates the full geometry itself (maraba
 * site file rules). */
export interface OrderSite {
  areas: string[];
  stations: SiteStation[];
  routes: SiteRoute[];
}

/** `order.dock`: where the robot charges during this order, and the route
 * (from the parcel's entry) to it; both name features of the order's site. */
export interface OrderDock {
  station: string;
  route: string;
}

export interface RobotOrder {
  schema: string;
  robot_id: string;
  ts: string;
  order_id: string;
  order_update: number;
  issued_at: string | null;
  mission: Mission;
  site: OrderSite;
  dock: OrderDock | null;
}

const isLonLat = (c: unknown): c is [number, number] =>
  Array.isArray(c) &&
  (c.length === 2 || c.length === 3) &&
  c.every(isNum) &&
  Math.abs(c[1] as number) <= 90 &&
  Math.abs(c[0] as number) <= 180;

/** The names of the site's areas, stations and routes; null when a station or
 * route is malformed or a name repeats within its kind. */
export function parseOrderSite(x: unknown): OrderSite | null {
  if (!isObj(x) || x.type !== "FeatureCollection" || !Array.isArray(x.features)) return null;
  const site: OrderSite = { areas: [], stations: [], routes: [] };
  for (const f of x.features) {
    if (!isObj(f) || !isObj(f.properties) || !isObj(f.geometry)) return null;
    const { kind, name } = f.properties;
    if (!isStr(name) || name.length === 0) return null;
    const g = f.geometry;
    if (kind === "area") {
      if (site.areas.includes(name)) return null;
      site.areas.push(name);
    } else if (kind === "station") {
      const h = f.properties.heading_deg;
      if (g.type !== "Point" || !isLonLat(g.coordinates) || !isNum(h) || h < 0 || h >= 360)
        return null;
      if (site.stations.some((st) => st.name === name)) return null;
      site.stations.push({ name, lon: g.coordinates[0], lat: g.coordinates[1], heading_deg: h });
    } else if (kind === "route") {
      const c = g.coordinates;
      if (g.type !== "LineString" || !Array.isArray(c) || c.length < 2 || !c.every(isLonLat))
        return null;
      if (site.routes.some((r) => r.name === name)) return null;
      site.routes.push({ name, points: c.map(([lon, lat]) => ({ lat, lon })) });
    }
  }
  return site;
}

/** An `order` (merkez → robot). Null when the envelope, the mission or the
 * site is invalid, or when the mission or `order.dock` names an area, route or
 * station the site does not have; a `transit` that docks needs `order.dock`. */
export function parseRobotOrder(x: unknown): RobotOrder | null {
  if (!isObj(x)) return null;
  const env = parseEnvelope(x);
  if (!env || !isStr(x.order_id) || !isInt(x.order_update) || x.order_update < 0) return null;
  if (x.issued_at !== undefined && x.issued_at !== null && !isStr(x.issued_at)) return null;
  const mission = parseMission(x.mission);
  const site = parseOrderSite(x.site);
  if (!mission || !site) return null;
  let dock: OrderDock | null = null;
  if (x.dock !== undefined && x.dock !== null) {
    const d = x.dock;
    if (!isObj(d) || !isStr(d.station) || !isStr(d.route)) return null;
    if (!site.stations.some((st) => st.name === d.station)) return null;
    if (!site.routes.some((r) => r.name === d.route)) return null;
    dock = { station: d.station, route: d.route };
  }
  if (mission.type === "transit") {
    if (!site.routes.some((r) => r.name === mission.route)) return null;
    if (mission.area !== null && !site.areas.includes(mission.area)) return null;
    if (mission.dock && dock === null) return null;
  } else if (!site.areas.includes(mission.area)) {
    return null;
  }
  return {
    ...env,
    order_id: x.order_id,
    order_update: x.order_update,
    issued_at: isStr(x.issued_at) ? x.issued_at : null,
    mission,
    site,
    dock,
  };
}

/** Haversine metres; for checks on server-drawn geometry, not navigation. */
export function distanceM(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The server's rules for a route sent to the robot: points at most 5 m
 * apart (docs/arayuzler.md "İstasyon ağı"). */
export const ROUTE_MAX_STEP_M = 5;
/** Every geometry of one order within this of its first point (the robot's
 * 5 km site rule, with a margin). */
export const ORDER_SITE_MAX_SPREAD_M = 4500;

// --- camera (docs/arayuzler.md "Kamera") -------------------------------------

export const CAMERA_KINDS = ["front", "pano360"] as const;
export type CameraKind = (typeof CAMERA_KINDS)[number];
export const SNAPSHOT_REASONS = ["requested", "self_paused", "error"] as const;
export type SnapshotReason = (typeof SNAPSHOT_REASONS)[number];
export const CAMERA_FAILURES = [
  "camera_unavailable",
  "camera_busy",
  "too_soon",
  "upload_failed",
] as const;
export const VIDEO_SIGNAL_TYPES = ["offer", "answer", "ice", "bye"] as const;
export type VideoSignalType = (typeof VIDEO_SIGNAL_TYPES)[number];
/** Byte caps by kind: front camera 512 KB, 360° 4 MB (the bucket's limit). */
export const SNAPSHOT_MAX_BYTES: Record<CameraKind, number> = {
  front: 512 * 1024,
  pano360: 4 * 1024 * 1024,
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (x: unknown): x is string => isStr(x) && UUID_RE.test(x);

export interface CameraRequest {
  schema: string;
  robot_id: string;
  ts: string;
  request_id: string;
  kind: CameraKind;
}

export function parseCameraRequest(x: unknown): CameraRequest | null {
  if (!isObj(x)) return null;
  const env = parseEnvelope(x);
  if (!env || !isUuid(x.request_id) || !oneOf(CAMERA_KINDS, x.kind)) return null;
  return { ...env, request_id: x.request_id, kind: x.kind };
}

export interface SnapshotMessage {
  schema: string;
  robot_id: string;
  ts: string;
  snapshot_id: string;
  request_id: string | null;
  kind: CameraKind;
  reason: SnapshotReason;
  sha256: string;
  bytes: number;
  width: number;
  height: number;
  taken_at: string;
  order_id: string | null;
  position: RobotState["position"];
  heading_deg: number | null;
}

/** The same rules as robot_report_snapshot (the server decides). */
export function parseSnapshot(x: unknown): SnapshotMessage | null {
  if (!isObj(x)) return null;
  const env = parseEnvelope(x);
  if (!env || !isUuid(x.snapshot_id)) return null;
  if (!oneOf(CAMERA_KINDS, x.kind) || !oneOf(SNAPSHOT_REASONS, x.reason)) return null;
  if (x.request_id !== null && !isUuid(x.request_id)) return null;
  if ((x.reason === "requested") !== (x.request_id !== null)) return null;
  if (!isStr(x.sha256) || !/^[0-9a-f]{64}$/.test(x.sha256)) return null;
  if (!isInt(x.bytes) || x.bytes <= 0 || x.bytes > SNAPSHOT_MAX_BYTES[x.kind]) return null;
  if (!isInt(x.width) || !isInt(x.height) || x.width <= 0 || x.height <= 0) return null;
  if (!isStr(x.taken_at) || Number.isNaN(Date.parse(x.taken_at))) return null;
  if (x.order_id !== null && !isUuid(x.order_id)) return null;
  const position = parsePosition(x.position);
  if (position === undefined) return null;
  if (x.heading_deg !== null && !isNum(x.heading_deg)) return null;
  return {
    ...env,
    snapshot_id: x.snapshot_id,
    request_id: x.request_id,
    kind: x.kind,
    reason: x.reason,
    sha256: x.sha256,
    bytes: x.bytes,
    width: x.width,
    height: x.height,
    taken_at: x.taken_at,
    order_id: x.order_id,
    position,
    heading_deg: x.heading_deg,
  };
}

export interface CameraResult {
  schema: string;
  robot_id: string;
  ts: string;
  request_id: string;
  ok: false;
  // A known failure code, or the robot's own text (shown as is).
  message: string;
}

export function parseCameraResult(x: unknown): CameraResult | null {
  if (!isObj(x)) return null;
  const env = parseEnvelope(x);
  if (!env || !isUuid(x.request_id) || x.ok !== false || !isStr(x.message)) return null;
  return { ...env, request_id: x.request_id, ok: false, message: x.message };
}

export interface IceCandidate {
  candidate: string;
  sdpMid: string | null;
  sdpMLineIndex: number | null;
}

export type VideoSignal = {
  schema: string;
  robot_id: string;
  ts: string;
  video_session_id: string;
} & (
  | { type: "offer" | "answer"; sdp: string }
  | { type: "ice"; candidate: IceCandidate }
  | { type: "bye"; reason?: string }
);

export function parseVideoSignal(x: unknown): VideoSignal | null {
  if (!isObj(x)) return null;
  const env = parseEnvelope(x);
  if (!env || !isUuid(x.video_session_id) || !oneOf(VIDEO_SIGNAL_TYPES, x.type)) return null;
  const base = { ...env, video_session_id: x.video_session_id };
  if (x.type === "offer" || x.type === "answer") {
    return isStr(x.sdp) && x.sdp.length > 0 ? { ...base, type: x.type, sdp: x.sdp } : null;
  }
  if (x.type === "ice") {
    const c = x.candidate;
    if (!isObj(c) || !isStr(c.candidate)) return null;
    if (c.sdpMid !== undefined && c.sdpMid !== null && !isStr(c.sdpMid)) return null;
    if (c.sdpMLineIndex !== undefined && c.sdpMLineIndex !== null && !isInt(c.sdpMLineIndex))
      return null;
    return {
      ...base,
      type: "ice",
      candidate: {
        candidate: c.candidate,
        sdpMid: isStr(c.sdpMid) ? c.sdpMid : null,
        sdpMLineIndex: isInt(c.sdpMLineIndex) ? c.sdpMLineIndex : null,
      },
    };
  }
  return isStr(x.reason) ? { ...base, type: "bye", reason: x.reason } : { ...base, type: "bye" };
}
