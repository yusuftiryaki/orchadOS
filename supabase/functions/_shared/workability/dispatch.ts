// workability-v2, 11.4: the hourly check when a spraying job goes out (the
// day's verdict was given at planning; the hours of the job and after it are
// looked at again at dispatch). Pure; hours are whole hours since the epoch.

import { hourIso } from "./aggregate.ts";
import { dewNightAt, isNight, nightInversion } from "./night.ts";
import { PARAMS, PARAMS_V3 } from "./params.ts";
import { frostBlocked, windClass } from "./rules.ts";
import { Series } from "./series.ts";
import { sunTimes } from "./sun.ts";
import { dayOfHour, dayStart, toHour } from "./time.ts";
import type { CellForecast } from "./types.ts";

// Why a job is held: no usable forecast (G1), wind (G2), rain during the job
// (G3), rain after it (G4), wet leaves (G6); workability-v3 (14.8, with the
// parcel's place): an inversion hour after sunset (G8), the job ending after
// 23:00 (G9), spraying after sunset on a parcel flagged
// night_spraying_blocked (§4.2).
export type DispatchHold =
  | "forecast_missing"
  | "wind"
  | "rain"
  | "rain_after"
  | "wet_vegetation"
  | "night_inversion"
  | "late_finish"
  | "night_spraying_blocked";

// workability-v3: the parcel's place and night flag; without it the check is
// v2's (11.4) as it was.
export interface SprayPlace {
  lat: number;
  lon: number;
  nightSprayingBlocked?: boolean;
}

export interface DispatchCheck {
  ok: boolean;
  holds: DispatchHold[];
  // Rain after the job between the risky and the blocked amount (sent, noted).
  notes: "rain_after"[];
}

export function sprayDispatchCheck(
  cell: CellForecast | null,
  now: string,
  start: string,
  end: string,
  place: SprayPlace | null = null,
): DispatchCheck {
  const D = PARAMS.dispatch;
  const holds = new Set<DispatchHold>();
  const notes: "rain_after"[] = [];
  const nowH = toHour(now);
  const from = Math.floor(toHour(start));
  const to = Math.max(from + 1, Math.ceil(toHour(end)));
  if (
    !cell ||
    cell.steps.length === 0 ||
    !cell.issued_at ||
    nowH - toHour(cell.issued_at) > D.maxAgeHours
  )
    return { ok: false, holds: ["forecast_missing"], notes };
  const series = new Series(
    { ...cell, recent: cell.recent ?? [], rain: cell.rain ?? [] },
    dayOfHour(nowH),
  );
  const winds: number[] = [];
  for (let h = from; h < to; h++) {
    const data = series.hour(h);
    if (!data) {
      holds.add("forecast_missing");
      continue;
    }
    winds.push(data.w);
    const p = series.rainBetween(h, h + 1);
    if (p.mm >= D.rainMm) holds.add("rain");
  }
  if (winds.length > 0) {
    const strong = winds.filter((w) => w >= D.firstHourWindMs).length;
    if (
      winds.some((w) => w >= D.windMs) ||
      winds[0] >= D.firstHourWindMs ||
      strong * 2 > winds.length
    )
      holds.add("wind");
  }
  const after = series.rainBetween(to, to + D.afterHours);
  if (!after.complete) holds.add("forecast_missing");
  else if (after.mm >= PARAMS.rainfast.blockedMm) holds.add("rain_after");
  else if (after.mm >= PARAMS.rainfast.riskyMm) notes.push("rain_after");
  const nowHour = Math.floor(nowH);
  const before = series.rainBetween(nowHour - D.wetHours, nowHour);
  const current = series.hour(nowHour) ?? series.hour(from);
  if (before.mm >= D.wetMm || (current !== null && current.rh >= D.wetRh))
    holds.add("wet_vegetation");
  if (place) {
    // G9: the job is done by 23:00 local (the end of its day's hours); a job
    // starting after midnight, before 07:00, is held too.
    const startH = toHour(start);
    const endH = toHour(end);
    const startDay = dayOfHour(Math.floor(startH));
    const W = PARAMS_V3.windows;
    if (
      endH > dayStart(startDay) + W.sprayingJobEndHour ||
      startH < dayStart(startDay) + W.earliestHour
    )
      holds.add("late_finish");
    // A flagged parcel: no spraying after sunset at all (the job's end).
    if (place.nightSprayingBlocked && endH > sunTimes(startDay, place.lat, place.lon).sunset)
      holds.add("night_spraying_blocked");
    // G8: hours after sunset are looked at again with the newest cloud and
    // wind; a blocked inversion hour holds the job.
    for (let h = from; h < to; h++) {
      const sun = sunTimes(dayOfHour(h), place.lat, place.lon);
      if (!isNight(h, sun)) continue;
      const data = series.hour(h);
      if (data && nightInversion(data, h, sun) === "blocked") holds.add("night_inversion");
    }
  }
  const order: DispatchHold[] = [
    "forecast_missing",
    "wind",
    "rain",
    "rain_after",
    "wet_vegetation",
    "night_inversion",
    "late_finish",
    "night_spraying_blocked",
  ];
  const list = order.filter((h) => holds.has(h));
  return { ok: list.length === 0, holds: list, notes };
}

// workability-v3, 14.8: the light check of a mowing or tillage job when it
// is sent and on every return from charging. Over the next 2 hours: rain
// >= 0.2 mm in all, wind or frost blocked, fog >= 50 %, for mowing night
// dew blocked; a forecast older than 12 hours (or none) holds too. A held
// job is looked at again on the next whole hour (recheckAt).
export type LightHold =
  "forecast_missing" | "forecast_stale" | "rain" | "wind" | "frost" | "fog" | "dew_night";

export interface LightCheck {
  ok: boolean;
  holds: LightHold[];
  // The next whole hour, UTC ISO.
  recheckAt: string;
}

const LIGHT_ORDER: LightHold[] = [
  "forecast_missing",
  "forecast_stale",
  "rain",
  "wind",
  "frost",
  "fog",
  "dew_night",
];

export function lightDispatchCheck(
  cell: CellForecast | null,
  now: string,
  activity: "mowing" | "tillage",
  lat: number,
  lon: number,
): LightCheck {
  const L = PARAMS_V3.light;
  const nowH = toHour(now);
  const recheckAt = hourIso(Math.floor(nowH) + 1);
  if (!cell || cell.steps.length === 0 || !cell.issued_at)
    return { ok: false, holds: ["forecast_missing"], recheckAt };
  const holds = new Set<LightHold>();
  if (nowH - toHour(cell.issued_at) > L.maxAgeHours) holds.add("forecast_stale");
  const series = new Series(
    { ...cell, recent: cell.recent ?? [], rain: cell.rain ?? [] },
    dayOfHour(nowH),
  );
  const from = Math.floor(nowH);
  const to = Math.ceil(nowH + L.hours);
  // Rain of the 2 hours in all (14.8), not hour by hour.
  if (series.rainBetween(from, to).mm >= L.rainMm) holds.add("rain");
  for (let h = from; h < to; h++) {
    const data = series.hour(h);
    if (!data) {
      holds.add("forecast_missing");
      continue;
    }
    const day = dayOfHour(h);
    const sun = sunTimes(day, lat, lon);
    if (windClass(data.w, activity) === "blocked") holds.add("wind");
    if (frostBlocked(series, h, day, sunTimes(day - 1, lat, lon).sunset)) holds.add("frost");
    if (data.fog !== null && data.fog >= L.fogBlocked) holds.add("fog");
    if (activity === "mowing" && isNight(h, sun) && dewNightAt(data, "mowing") === "blocked")
      holds.add("dew_night");
  }
  const list = LIGHT_ORDER.filter((h) => holds.has(h));
  return { ok: list.length === 0, holds: list, recheckAt };
}
