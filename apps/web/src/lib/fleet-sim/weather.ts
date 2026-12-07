import { dayOfHour, dayStart, dayString, HOUR_MS, localHour, monthOf } from "../workability/time";

// Synthetic weather of the fleet sim orgs (`fleet-sim refresh`; migration
// 20261211100500_sim_synthetic_weather.sql). The sim's parcels are synthetic
// places; with the real forecast a winter week came out unsuitable and the
// work calendar and the plan stayed empty. This weather is mostly fair, with
// one rainy, one windy and one cold day a week, so the screens show all three
// verdicts and the planner has work to commit.
//
// The weather of a day is fixed by its date (not by the day the forecast is
// written): a daily refresh writes the same rainy Thursday every time, so
// days come closer the way real ones do and the mud after a rain follows it.
// Not a weather model: the numbers are picked to land on the rule engine's
// thresholds (supabase/functions/_shared/workability/params.ts).

export const SIM_WEATHER_VERSION = "fleet-sim-weather-v1";

export type SimDayKind = "fair" | "rain" | "wind" | "cold";

// By local days since the epoch, mod 7.
const WEEK: readonly SimDayKind[] = ["fair", "fair", "rain", "fair", "wind", "fair", "cold"];

export function simDayKind(day: number): SimDayKind {
  return WEEK[((day % 7) + 7) % 7];
}

export interface SimValues {
  t: number;
  rh: number;
  w: number;
  p: number; // mm in the hour
  cloud: number;
}

// The day's lowest and highest temperature by month (a mild climate).
function range(month: number): { min: number; max: number } {
  if (month >= 6 && month <= 9) return { min: 17, max: 29 };
  if (month === 4 || month === 5 || month === 10) return { min: 9, max: 21 };
  return { min: 4, max: 14 };
}

// 0 at 05:00 local, 1 at 14:00, smoothly between.
function warmth(hour: number): number {
  const x = ((hour - 5 + 24) % 24) / 24;
  const peak = 9 / 24;
  return x <= peak
    ? (1 - Math.cos((Math.PI * x) / peak)) / 2
    : (1 + Math.cos((Math.PI * (x - peak)) / (1 - peak))) / 2;
}

const round1 = (v: number) => Math.round(v * 10) / 10;
const round2 = (v: number) => Math.round(v * 100) / 100;

/** The weather of one UTC hour (hours since the epoch). */
export function simHour(hour: number): SimValues {
  const day = dayOfHour(hour);
  const local = localHour(hour);
  const kind = simDayKind(day);
  const month = monthOf(day);
  const { min, max } = range(month);
  const k = warmth(local);
  // Dry enough at night not to count as dew (v3: 85 %), drier at midday.
  const v: SimValues = {
    t: min + (max - min) * k,
    rh: 74 - 26 * k,
    w: 2.5 + 0.8 * k,
    p: 0,
    cloud: 45,
  };
  if (kind === "rain" && local >= 7 && local < 19) {
    // Light rain all day (3.6 mm): every hour over the rain block (0.2 mm), a
    // six-hourly step only risky (1.8 mm); little enough that the mud is gone
    // the next day.
    Object.assign(v, { p: 0.3, rh: 95, cloud: 100, w: 4, t: v.t - 3 });
  } else if (kind === "rain" && local >= 19) {
    // A soaked evening: over the night mowing block (95 %).
    Object.assign(v, { rh: 96, cloud: 95 });
  } else if (kind === "wind" && local >= 9 && local < 18) {
    // Over the mowing risk line (8 m/s), under its block (10).
    v.w = 9;
  } else if (kind === "cold") {
    if (month >= 6 && month <= 9) {
      // A hot day: over the mowing heat block (35 °C) at midday.
      v.t = min + (37 - min) * k;
    } else if (local < 9) {
      // A clear, calm frosty night into the morning.
      Object.assign(v, { t: -2 + (3 * Math.max(0, local - 6)) / 3, cloud: 10, w: 1 });
    }
  }
  return { t: round1(v.t), rh: Math.round(v.rh), w: round1(v.w), p: round2(v.p), cloud: v.cloud };
}

export interface SimStep extends Omit<SimValues, "p"> {
  at: string;
  h: 1 | 6;
  p: number; // mm in the step
}

const iso = (hour: number) => new Date(hour * HOUR_MS).toISOString();

/** A step of `h` hours from `hour`: the values at its middle, the rain summed. */
export function simStep(hour: number, h: 1 | 6): SimStep {
  const mid = simHour(hour + Math.floor(h / 2));
  let p = 0;
  for (let i = 0; i < h; i++) p += simHour(hour + i).p;
  return { at: iso(hour), h, ...mid, p: round2(p) };
}

/** A record_weather_forecast payload without its cell. */
export interface SimRun {
  source: "synthetic";
  status: "ok";
  http_status: 200;
  issued_at: string;
  fetched_at: string;
  elevation_m: number;
  method_version: string;
  steps: SimStep[];
}

function run(issued: number, fetched: number, steps: SimStep[]): SimRun {
  return {
    source: "synthetic",
    status: "ok",
    http_status: 200,
    issued_at: iso(issued),
    fetched_at: iso(fetched),
    elevation_m: 850,
    method_version: SIM_WEATHER_VERSION,
    steps,
  };
}

/**
 * The two runs of a refresh at `now`:
 * - past: six-hourly from 31 days ago to now, issued before it starts: the
 *   last 30 days' rain and the last 48 hours come from it;
 * - current: from this hour, hourly for 60 hours, then six-hourly on the
 *   00/06/12/18 UTC grid past the end of day 9 (as MET Norway's).
 */
export function simRuns(now: Date): { past: SimRun; current: SimRun } {
  const nowHour = Math.floor(now.getTime() / HOUR_MS);
  const today = dayOfHour(nowHour);
  const first = Math.floor((dayStart(today - 31) - 3) / 6) * 6;
  const past: SimStep[] = [];
  for (let h = first; h < nowHour; h += 6) past.push(simStep(h, 6));
  const current: SimStep[] = [];
  const end = dayStart(today + 10) + 6;
  let h = nowHour;
  while (h < end && (h < nowHour + 60 || h % 6 !== 0)) current.push(simStep(h++, 1));
  for (; h < end; h += 6) current.push(simStep(h, 6));
  return { past: run(first - 1, first, past), current: run(nowHour - 1, nowHour, current) };
}

/** The kinds of today and the next nine days ("2026-12-08 rain"). */
export function simWeek(now: Date): { day: string; kind: SimDayKind }[] {
  const today = dayOfHour(Math.floor(now.getTime() / HOUR_MS));
  return Array.from({ length: 10 }, (_, i) => ({
    day: dayString(today + i),
    kind: simDayKind(today + i),
  }));
}
