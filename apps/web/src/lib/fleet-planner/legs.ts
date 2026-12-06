import { formatNumber } from "@/lib/i18n";
import { fleetPlannerText } from "@/lib/i18n/messages/fleet-planner";
import { localTime } from "@/lib/fleet-planner/view";
import { shortDay } from "@/lib/workability/format";

// Pure helpers of the plan screen's station network parts (spec
// 2026-12-05-istasyon-agi-design.md §9): a robot day's leg strip and the
// relocation card's rows. No reads.

const T = fleetPlannerText;

export const LEG_KINDS = ["transit", "work", "charge", "refill", "night"] as const;
export type LegKind = (typeof LEG_KINDS)[number];
export const LEG_STATUSES = [
  "planned",
  "committed",
  "dispatched",
  "done",
  "failed",
  "skipped",
] as const;
export type LegStatus = (typeof LEG_STATUSES)[number];

export interface PlanLeg {
  id: string;
  robotId: string;
  day: string;
  seq: number;
  kind: LegKind;
  status: LegStatus;
  stationId: string | null;
  assignmentId: string | null;
  relocationId: string | null;
  startAt: string;
  endAt: string;
}

// One piece of the strip: transit grey, charge yellow, work coloured (by its
// job), refill, night with the station's name.
export interface LegPiece {
  id: string;
  kind: LegKind;
  label: string;
  title: string;
  status: LegStatus;
  relocation: boolean;
  // The job's assignment (work, refill, a charge inside its order).
  assignmentId: string | null;
}

export interface LegNames {
  stations: Map<string, string>;
  // assignment id -> the request's number.
  jobs: Map<string, string>;
}

const stationName = (names: LegNames, id: string | null) =>
  (id ? names.stations.get(id) : undefined) ?? T.legs.unknownStation;

// The legs of one robot day as pieces, in order. A charge or refill inside a
// job's order is shown at its station; the night names where the robot sleeps.
export function legStrip(
  legs: PlanLeg[],
  robotId: string,
  day: string,
  names: LegNames,
): LegPiece[] {
  return legs
    .filter((l) => l.robotId === robotId && l.day === day)
    .sort((a, b) => a.seq - b.seq)
    .map((l) => {
      const kind = T.legs.kind[l.kind] ?? l.kind;
      let label = kind;
      if (l.kind === "work") label = (l.assignmentId && names.jobs.get(l.assignmentId)) || kind;
      else if (l.kind === "night") label = T.legs.night(stationName(names, l.stationId));
      else if (l.kind === "charge" || l.kind === "refill")
        label = `${kind} ${T.legs.at(stationName(names, l.stationId))}`;
      else if (l.kind === "transit" && l.stationId)
        label = `${kind} ${T.legs.at(stationName(names, l.stationId))}`;
      const range = `${localTime(l.startAt)}–${localTime(l.endAt)}`;
      const status = T.legs.status[l.status] ?? l.status;
      const title =
        T.legs.title(label, range, status) + (l.relocationId ? ` · ${T.legs.relocation}` : "");
      return {
        id: l.id,
        kind: l.kind,
        label,
        title,
        status: l.status,
        relocation: l.relocationId !== null,
        assignmentId: l.assignmentId,
      };
    });
}

// The station a robot sleeps at on a day (its night leg), or null.
export function nightStationOf(legs: PlanLeg[], robotId: string, day: string): string | null {
  const nights = legs
    .filter((l) => l.robotId === robotId && l.day === day && l.kind === "night")
    .sort((a, b) => b.seq - a.seq);
  return nights[0]?.stationId ?? null;
}

// ---------------------------------------------------------------------------
// Relocations
// ---------------------------------------------------------------------------

export const OPEN_RELOCATION_STATUSES = ["proposed", "approved", "in_progress"] as const;

export interface Relocation {
  id: string;
  robotId: string;
  fromStationId: string | null;
  toStationId: string;
  origin: "planner" | "ops";
  mode: "self" | "vehicle";
  status: string;
  reason: Record<string, unknown>;
  plannedDay: string | null;
  proposedAt: string;
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

// The planner's reason (§6.5: u_min_target, robot_utilization, path_km,
// charge_stops, est_days) as the card's sentence; ops' own record says so.
export function relocationReasonText(
  r: Pick<Relocation, "origin" | "reason" | "toStationId">,
  robotName: string,
  stationNames: Map<string, string>,
): string {
  const R = T.relocations;
  const u = num(r.reason.u_min_target);
  if (r.origin !== "planner" || u === null) return R.byOps;
  const util = num(r.reason.robot_utilization) ?? 0;
  const km = num(r.reason.path_km) ?? 0;
  const stops = num(r.reason.charge_stops) ?? 0;
  const target = stationNames.get(r.toStationId) ?? T.legs.unknownStation;
  const text = R.reason(
    target,
    formatNumber(u / 60, 1),
    robotName,
    formatNumber(Math.round(util * 100)),
    formatNumber(km, 1),
    R.stops(Math.round(stops)),
  );
  const days = num(r.reason.est_days);
  return days ? `${text} ${R.estDays(formatNumber(days))}` : text;
}

// What ops may do with a relocation row: decide a proposal, mark a carried
// robot (ops_complete_vehicle_relocation accepts proposed, approved,
// in_progress and failed).
export function relocationActions(r: Pick<Relocation, "status">): {
  decide: boolean;
  vehicle: boolean;
} {
  return {
    decide: r.status === "proposed",
    vehicle: ["proposed", "approved", "in_progress", "failed"].includes(r.status),
  };
}

// The status line of a relocation: its status, how it goes and its day.
export function relocationStatusText(
  r: Pick<Relocation, "status" | "mode" | "plannedDay">,
): string {
  const R = T.relocations;
  const parts = [R.status[r.status] ?? r.status, R.mode[r.mode] ?? r.mode];
  if (r.status === "approved" || r.status === "in_progress")
    parts.push(r.plannedDay ? R.plannedDay(shortDay(r.plannedDay)) : R.noDay);
  return parts.join(", ");
}
