import { PARAMS_V3 } from "./params.ts";
import type { HourResult } from "./rules.ts";
import { HOUR_MS } from "./time.ts";
import { REASON_CODES, type HourSlot, type ReasonCode, type Verdict } from "./types.ts";

// workability-v3, 14.7: from the hours of a robot window to the day's verdict
// and its hour slots. Pure.
//
// - mowing, tillage (divisible): slots of >= 1 hour; suitable with >= 3 ok
//   hours in all, risky with >= 2 ok or risky hours in all, else unsuitable.
//   The robot needs no hours in a row.
// - spraying (contiguous): suitable with one run of >= ceil(D) ok hours in a
//   row (D: the parcel's longest job; unknown: 3), risky with a run of >= 2
//   ok or risky hours. Ok runs are given as they are, also when shorter than
//   ceil(D): the planner applies ">= ceil(D) ok hours in a row" per request
//   (a parcel may hold a short and a long job). Runs of risky hours shorter
//   than 2 hours are dropped.
// - Caps of the day (snow_possible, mud_unknown, forecast_stale, trend_only):
//   at best risky; their ok slots turn risky with the cap's code.
// - An unsuitable day has no slots, except today when its window is cut by
//   the clock (`partial`): the hours left are given as they are, so that the
//   planner can finish today's work in them (package P: the last hours of a
//   day made it unsuitable and paused every robot at work).

export type SlotActivity = "mowing" | "spraying" | "tillage";

export interface SlotRun {
  from: number;
  length: number;
  cls: "ok" | "risky";
  codes: Set<ReasonCode>;
}

export interface Aggregate {
  // From the hours alone, and with the caps.
  base: Verdict;
  verdict: Verdict;
  runs: SlotRun[];
  // Spraying: an ok run that is shorter than ceil(D) made the day risky.
  shortOk: boolean;
}

const RANK: Record<Verdict, number> = { suitable: 0, risky: 1, unsuitable: 2 };

function codesOf(h: HourResult): Set<ReasonCode> {
  const out = new Set<ReasonCode>();
  for (const [code, cls] of Object.entries(h.codes)) if (cls !== "ok") out.add(code as ReasonCode);
  return out;
}

// Consecutive hours of the same class (blocked hours end a run).
function classRuns(hours: HourResult[]): SlotRun[] {
  const runs: SlotRun[] = [];
  for (const h of hours) {
    if (h.cls === "blocked") continue;
    const last = runs[runs.length - 1];
    if (last && last.cls === h.cls && last.from + last.length === h.hour) {
      last.length++;
      for (const c of codesOf(h)) last.codes.add(c);
    } else runs.push({ from: h.hour, length: 1, cls: h.cls, codes: codesOf(h) });
  }
  return runs;
}

function merge(runs: SlotRun[]): SlotRun[] {
  const out: SlotRun[] = [];
  for (const r of runs) {
    const last = out[out.length - 1];
    if (last && last.cls === r.cls && last.from + last.length === r.from) {
      last.length += r.length;
      for (const c of r.codes) last.codes.add(c);
    } else out.push({ ...r, codes: new Set(r.codes) });
  }
  return out;
}

const total = (runs: SlotRun[], cls?: "ok" | "risky") =>
  runs.filter((r) => !cls || r.cls === cls).reduce((n, r) => n + r.length, 0);

// The hours of ceil(D) a spraying job needs in a row; D unknown or not a
// positive number: 3.
export function sprayNeed(sprayHours: number | null | undefined): number {
  const S = PARAMS_V3.slots;
  return sprayHours !== null && sprayHours !== undefined && sprayHours > 0
    ? Math.ceil(sprayHours - 1e-9)
    : S.sprayDefaultHours;
}

function divisible(hours: HourResult[]): { base: Verdict; runs: SlotRun[]; shortOk?: boolean } {
  const S = PARAMS_V3.slots;
  const runs = classRuns(hours).filter((r) => r.length >= S.minHours);
  const base: Verdict =
    total(runs, "ok") >= S.okHours
      ? "suitable"
      : total(runs) >= S.usableHours
        ? "risky"
        : "unsuitable";
  return { base, runs };
}

function contiguous(
  hours: HourResult[],
  sprayHours: number | null | undefined,
): { base: Verdict; runs: SlotRun[]; shortOk: boolean } {
  const S = PARAMS_V3.slots;
  const need = sprayNeed(sprayHours);
  // Runs of usable (ok or risky) hours in a row, each as its class segments.
  const groups: SlotRun[][] = [];
  for (const r of classRuns(hours)) {
    const group = groups[groups.length - 1];
    const last = group?.[group.length - 1];
    if (last && last.from + last.length === r.from) group.push(r);
    else groups.push([r]);
  }
  const runs: SlotRun[] = [];
  let ok = false;
  let usable = false;
  let shortOk = false;
  for (const group of groups) {
    const fits = group.some((s) => s.cls === "ok" && s.length >= need);
    const hasOk = group.some((s) => s.cls === "ok");
    if (!hasOk && total(group) < S.sprayRiskyHours) continue;
    ok ||= fits;
    usable ||= total(group) >= S.sprayRiskyHours;
    shortOk ||= !fits && hasOk;
    runs.push(...group);
  }
  return {
    base: ok ? "suitable" : usable ? "risky" : "unsuitable",
    runs,
    shortOk: !ok && shortOk,
  };
}

export function aggregateHours(
  hours: HourResult[],
  activity: SlotActivity,
  caps: ReasonCode[],
  sprayHours?: number | null,
  partial = false,
): Aggregate {
  const {
    base,
    runs,
    shortOk = false,
  } = activity === "spraying" ? contiguous(hours, sprayHours) : divisible(hours);
  const verdict: Verdict = caps.length > 0 && RANK[base] < RANK.risky ? "risky" : base;
  if (verdict === "unsuitable" && !partial) return { base, verdict, runs: [], shortOk };
  const capped =
    caps.length === 0
      ? runs
      : merge(
          runs.map((r) =>
            r.cls === "ok"
              ? { ...r, cls: "risky" as const, codes: new Set(caps) }
              : { ...r, codes: new Set([...r.codes, ...caps]) },
          ),
        );
  return { base, verdict, runs: capped, shortOk };
}

// Whole hours since the epoch -> "2026-12-06T04:00:00Z".
export function hourIso(hour: number): string {
  return new Date(Math.round(hour * HOUR_MS)).toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function toSlots(runs: SlotRun[]): HourSlot[] {
  return runs.map((r) => ({
    start: hourIso(r.from),
    end: hourIso(r.from + r.length),
    cls: r.cls,
    codes: REASON_CODES.filter((c) => r.codes.has(c)),
  }));
}
