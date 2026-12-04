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
  return {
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
