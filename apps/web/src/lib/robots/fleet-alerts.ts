import type { LatLon } from "@/lib/office/local-frame";
import { unreachedCommand } from "./commands";
import { isStale, OPEN_MISSION_STATUSES, type MissionCommand, type MissionStatus } from "./data";
import type { RobotState } from "./protocol";

// The fleet map's attention list (docs/superpowers/specs/2026-12-04-filo-haritasi-design.md
// §4.4): which robots need a person now, most urgent first. Pure: the screen
// hands in what it knows (the robot's newest state, its open mission and that
// mission's commands, what this browser has seen of its battery and position
// quality) and the clock.

export type AlertLevel = "critical" | "warning";

// In the spec's table order: within a level, the earlier rule is the heavier.
export const ALERT_RULES = [
  "out_of_bounds",
  "error",
  "silent",
  "battery_critical",
  "self_paused",
  "command_unreached",
  "battery_low",
  "battery_dropping",
  "fix_quality",
  "mission_failed",
] as const;
export type AlertRule = (typeof ALERT_RULES)[number];

export const ALERT_LEVEL: Record<AlertRule, AlertLevel> = {
  out_of_bounds: "critical",
  error: "critical",
  silent: "critical",
  battery_critical: "critical",
  self_paused: "warning",
  command_unreached: "warning",
  battery_low: "warning",
  battery_dropping: "warning",
  fix_quality: "warning",
  mission_failed: "warning",
};

// Thresholds of the table.
export const OUT_OF_BOUNDS_M = 2;
export const BATTERY_CRITICAL = 0.15;
export const BATTERY_LOW = 0.25;
export const BATTERY_DROP_WINDOW_MS = 10 * 60_000;
export const BATTERY_DROP = 0.1;
export const FIX_GRACE_MS = 30_000;

export interface FleetAlertMission {
  id: string;
  status: MissionStatus;
  // The site's area (outer ring), as the robot received it; null when the
  // site has none.
  area: LatLon[] | null;
}

export interface SocSample {
  // This browser's clock (ms) when the state arrived.
  at: number;
  soc: number;
}

export interface FleetAlertInput {
  robotId: string;
  robotName: string;
  // The newest state known (live or the server's) and when it was heard.
  state: RobotState | null;
  seenAt: string | null;
  // The robot's open mission, if any.
  mission: FleetAlertMission | null;
  // That mission's commands, oldest first: the recent ones and the latest
  // pause or resume of any age (the self-pause rule).
  commands: readonly MissionCommand[];
  // Battery seen in this browser session, oldest first (trackSoc).
  socHistory: readonly SocSample[];
  // Since when (ms) this browser has seen the robot working without
  // rtk_fixed (nextFixOnset); null when it is not.
  notFixedSince: number | null;
}

export interface FleetAlert {
  rule: AlertRule;
  level: AlertLevel;
  // When the condition began, as far as is known (ms); orders the list.
  since: number;
}

export interface AttentionRow {
  robotId: string;
  robotName: string;
  // The heaviest alert; the others follow, heaviest first.
  primary: FleetAlert;
  others: FleetAlert[];
}

const M_PER_DEG = 111_320;

// How far (m) a point lies outside a ring (0 inside or on it). Local
// equirectangular metres around the point: exact enough for a parcel.
export function distanceOutside(p: LatLon, ring: readonly LatLon[]): number {
  if (ring.length < 3) return 0;
  const kx = M_PER_DEG * Math.cos((p.lat * Math.PI) / 180);
  const xy = ring.map((v) => [(v.lon - p.lon) * kx, (v.lat - p.lat) * M_PER_DEG] as const);
  let inside = false;
  let best = Infinity;
  for (let i = 0, j = xy.length - 1; i < xy.length; j = i++) {
    const [xi, yi] = xy[i];
    const [xj, yj] = xy[j];
    if (yi > 0 !== yj > 0 && 0 < ((xj - xi) * (0 - yi)) / (yj - yi) + xi) inside = !inside;
    best = Math.min(best, segmentDistance(xj, yj, xi, yi));
  }
  return inside ? 0 : best;
}

// Distance from the origin to the segment (ax, ay)–(bx, by).
function segmentDistance(ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
  return Math.hypot(ax + t * dx, ay + t * dy);
}

// The battery samples to keep after a state arrives: the new one appended
// (when the state has a soc), older than the window dropped.
export function trackSoc(
  history: readonly SocSample[],
  state: RobotState | null,
  at: number,
): SocSample[] {
  const soc = state?.battery?.soc;
  const kept = history.filter((s) => at - s.at <= BATTERY_DROP_WINDOW_MS);
  return soc == null ? kept : [...kept, { at, soc }];
}

// The battery fell by more than BATTERY_DROP within the window, as seen here.
export function batteryDropping(history: readonly SocSample[], now: number): boolean {
  const recent = history.filter((s) => now - s.at <= BATTERY_DROP_WINDOW_MS);
  if (recent.length < 2) return false;
  const last = recent[recent.length - 1].soc;
  const highest = Math.max(...recent.map((s) => s.soc));
  return highest - last > BATTERY_DROP + 1e-9;
}

// Since when the robot has been working without rtk_fixed: kept while it
// lasts, started at `at`, cleared when the robot stops working or has a fix.
// No position while working counts as no fix.
export function nextFixOnset(
  prev: number | null,
  state: RobotState | null,
  at: number,
): number | null {
  if (!state || !state.work) return null;
  if (state.position?.fix === "rtk_fixed") return null;
  return prev ?? at;
}

// The newest pause or resume command (by request time), or null.
export function latestPauseOrResume(
  commands: readonly MissionCommand[],
): MissionCommand | null {
  let best: MissionCommand | null = null;
  for (const c of commands) {
    if (c.action !== "pause" && c.action !== "resume") continue;
    if (!best || Date.parse(c.requestedAt) >= Date.parse(best.requestedAt)) best = c;
  }
  return best;
}

const isOpen = (m: FleetAlertMission | null) =>
  m !== null && OPEN_MISSION_STATUSES.includes(m.status);

// The alerts of one robot now, heaviest first; `since` is when the condition
// began when the inputs say (silent: last heard; unreached: the command's
// time; position quality: its onset), else null for the caller to fill
// (withOnsets).
export function robotAlerts(
  input: FleetAlertInput,
  now: number,
): { rule: AlertRule; since: number | null }[] {
  const { state, mission } = input;
  const open = isOpen(mission);
  const phase = state?.mission_state ?? null;
  const running = phase === "running";
  const soc = state?.battery?.soc;
  const out: { rule: AlertRule; since: number | null }[] = [];

  if (
    open &&
    state?.position &&
    (phase === "running" || phase === "starting") &&
    state.order_id === mission!.id &&
    mission!.area
  ) {
    const limit = Math.max(OUT_OF_BOUNDS_M, state.position.sigma_m ?? 0);
    if (distanceOutside(state.position, mission!.area) > limit) {
      out.push({ rule: "out_of_bounds", since: null });
    }
  }
  if (state && state.errors.length > 0) out.push({ rule: "error", since: null });
  if (open && isStale(input.seenAt, new Date(now))) {
    out.push({ rule: "silent", since: input.seenAt ? Date.parse(input.seenAt) : null });
  }
  if (running && soc != null && soc < BATTERY_CRITICAL) {
    out.push({ rule: "battery_critical", since: null });
  }
  // Paused while the mission's latest pause/resume command (of any age) is
  // not a pause (none at all, or a resume): the robot stopped itself (an
  // obstacle, stuck). A pause by ops or the planner (planner_evening) keeps
  // it silent for as long as it lasts.
  if (open && phase === "paused" && latestPauseOrResume(input.commands)?.action !== "pause") {
    out.push({ rule: "self_paused", since: null });
  }
  const unreached = open ? unreachedCommand(input.commands, now) : null;
  if (unreached) out.push({ rule: "command_unreached", since: Date.parse(unreached.requestedAt) });
  // Low is implied by critical: one of the two.
  if (running && soc != null && soc >= BATTERY_CRITICAL && soc < BATTERY_LOW) {
    out.push({ rule: "battery_low", since: null });
  }
  if (running && batteryDropping(input.socHistory, now)) {
    out.push({ rule: "battery_dropping", since: null });
  }
  if (state?.work && input.notFixedSince !== null && now - input.notFixedSince > FIX_GRACE_MS) {
    out.push({ rule: "fix_quality", since: input.notFixedSince });
  }
  if (open && phase === "failed") out.push({ rule: "mission_failed", since: null });

  return out.sort((a, b) => ALERT_RULES.indexOf(a.rule) - ALERT_RULES.indexOf(b.rule));
}

// When this browser first saw each robot's rule hold ("<robot>:<rule>" -> ms).
export type Onsets = ReadonlyMap<string, number>;

// The attention list: one row per robot with at least one alert, the
// heaviest alert first and the others as tags; rows critical first, then
// warnings, within a level the oldest first (then by name). A rule without its
// own start time dates from when this browser first saw it (onsets; now for
// a new one). Returns the onsets to keep: the rules that still hold.
export function attentionList(
  inputs: readonly FleetAlertInput[],
  now: number,
  onsets: Onsets = new Map(),
): { rows: AttentionRow[]; onsets: Map<string, number> } {
  const next = new Map<string, number>();
  const rows: AttentionRow[] = [];
  for (const input of inputs) {
    const alerts = robotAlerts(input, now).map(({ rule, since }) => {
      const key = `${input.robotId}:${rule}`;
      const seen = onsets.get(key) ?? now;
      next.set(key, seen);
      return { rule, level: ALERT_LEVEL[rule], since: since ?? seen };
    });
    alerts.sort(
      (a, b) =>
        levelRank(a.level) - levelRank(b.level) ||
        ALERT_RULES.indexOf(a.rule) - ALERT_RULES.indexOf(b.rule),
    );
    if (alerts.length === 0) continue;
    const [primary, ...others] = alerts;
    rows.push({ robotId: input.robotId, robotName: input.robotName, primary, others });
  }
  rows.sort(
    (a, b) =>
      levelRank(a.primary.level) - levelRank(b.primary.level) ||
      oldest(a) - oldest(b) ||
      a.robotName.localeCompare(b.robotName, "tr"),
  );
  return { rows, onsets: next };
}

const levelRank = (l: AlertLevel) => (l === "critical" ? 0 : 1);

// The earliest start among the row's alerts of its heaviest level.
function oldest(row: AttentionRow): number {
  return Math.min(
    row.primary.since,
    ...row.others.filter((o) => o.level === row.primary.level).map((o) => o.since),
  );
}
