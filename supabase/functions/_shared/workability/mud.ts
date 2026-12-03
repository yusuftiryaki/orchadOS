import { PARAMS } from "./params.ts";
import type { Series } from "./series.ts";
import { exact, monthOf } from "./time.ts";
import type { MudClass, Verdict } from "./types.ts";

// 9.3: mud from an antecedent precipitation index.

const P = PARAMS.mud;

// S[d], wetness at 00:00 of each day today..today+9, in mm. S[today−30] = 0; a
// day without rain data adds nothing (mudUnknown says when that matters).
export function wetness(series: Series, today: number): number[] {
  const out: number[] = [];
  let s = 0;
  for (let d = today - P.days; d <= today + PARAMS.lastDay; d++) {
    if (d > today - P.days) {
      const k = P.k[monthOf(d - 1) - 1];
      s = Math.min(P.capMm, exact(k * s + series.day(d - 1).mm));
    }
    if (d >= today) out.push(s);
  }
  return out;
}

export function mudVerdict(m: number, mudClass: MudClass): Verdict {
  const limit = P[mudClass];
  if (limit.unsuitable !== null && m >= limit.unsuitable) return "unsuitable";
  return m >= limit.risky ? "risky" : "suitable";
}

// The threshold a verdict reached (the reason text).
export function mudThreshold(verdict: Verdict, mudClass: MudClass): number {
  const limit = P[mudClass];
  return verdict === "unsuitable" && limit.unsuitable !== null
    ? limit.unsuitable
    : limit.risky;
}

// Missing rain never counts as dry: a gap in the last 7 days, fewer than 24 of
// the last 30, or a gap from today to the start of the window.
export function mudUnknown(
  series: Series,
  today: number,
  day: number,
  sameDayComplete: boolean,
): boolean {
  if (series.knownPastDays(P.recentDays) < P.recentDays) return true;
  if (series.knownPastDays(P.days) < P.minKnownDays) return true;
  for (let d = today; d < day; d++) if (!series.day(d).complete) return true;
  return !sameDayComplete;
}

export function snowPossible(series: Series, day: number): boolean {
  for (let d = day - PARAMS.snow.previousDays; d <= day; d++) {
    const { mm, mean } = series.day(d);
    if (
      mm >= PARAMS.snow.minMm &&
      mean !== null &&
      mean <= PARAMS.snow.maxMeanC
    )
      return true;
  }
  return false;
}
