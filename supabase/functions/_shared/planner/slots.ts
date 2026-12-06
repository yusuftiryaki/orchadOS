// Hour slots in the planner (docs/superpowers/specs/2026-12-06-calisma-saatleri-design.md
// §3): the minutes of a robot day a job may be worked in. Pure; minutes as in
// time.ts.
//
// - A pass that takes only suitable days takes only ok slots; the second
//   pass (risky, late) takes ok and risky ones; the `any` pass ignores them.
// - Mowing and tillage are divisible: worked in pieces inside the slots, a
//   piece at least MIN_PIECE_MIN (or what is left of the job), the robot
//   travelling, charging and waiting outside them.
// - Spraying is not: the whole job in one run of consecutive slots.

import { toMin } from "./time.ts";
import type { HourSlot } from "./types.ts";

// The shortest piece of divisible work in a slot (minutes).
export const MIN_PIECE_MIN = 60;

export interface Interval {
  start: number;
  end: number;
}

// The slots of the given classes as merged intervals within [from, to),
// earliest first (consecutive slots are one interval).
export function allowedIntervals(
  slots: HourSlot[],
  risky: boolean,
  from: number,
  to: number,
): Interval[] {
  const raw = slots
    .filter((s) => s.cls === "ok" || (risky && s.cls === "risky"))
    .map((s) => ({ start: Math.max(from, toMin(s.start)), end: Math.min(to, toMin(s.end)) }))
    .filter((s) => s.end > s.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);
  const out: Interval[] = [];
  for (const s of raw) {
    const last = out[out.length - 1];
    if (last && s.start <= last.end) last.end = Math.max(last.end, s.end);
    else out.push({ ...s });
  }
  return out;
}

// The earliest piece starting at or after `from` that is at least `need`
// minutes long and ends by `until`: [start, end) inside one interval.
export function nextPiece(
  win: Interval[],
  from: number,
  need: number,
  until: number,
): Interval | null {
  for (const w of win) {
    const start = Math.max(w.start, from);
    const end = Math.min(w.end, until);
    if (end - start >= Math.max(1, need)) return { start, end };
  }
  return null;
}

// The interval that holds `at` (start <= at < end), if any.
export function intervalAt(win: Interval[], at: number): Interval | null {
  return win.find((w) => w.start <= at && at < w.end) ?? null;
}
