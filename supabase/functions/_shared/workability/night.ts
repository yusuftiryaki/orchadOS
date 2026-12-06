import { mudVerdict } from "./mud.ts";
import { PARAMS, PARAMS_V3 } from "./params.ts";
import {
  dryGrass,
  fireClass,
  fogClass,
  frostBlocked,
  heatClass,
  rainClass,
  sprayClasses,
  wetClass,
  windClass,
  type HourClass,
  type HourResult,
} from "./rules.ts";
import type { ForecastHour, Series } from "./series.ts";
import type { SunTimes } from "./sun.ts";
import { monthOf } from "./time.ts";
import type { MudClass, ParcelFlags, ReasonCode } from "./types.ts";

// workability-v3 (docs/uzman-ajan-onerileri.md §14): the hour rules of the
// robot activities in 07:00-24:00. The v1 and v2 rules of rules.ts apply as
// they are, with the changes of §14: night dew (dew_night), the night
// inversion (night_inversion), night frost from the previous sunset, the
// clear-evening frost (evening_frost), frost after spraying (frost_after),
// the parcel's night flags and mud hour by hour. Hours are whole hours since
// the epoch; "night" is an hour whose midpoint is after sunset or before
// sunrise (the window rule of 9.2).

export type RobotActivity = "mowing" | "spraying" | "tillage";

export interface NightContext {
  // The day's sunrise and sunset, and the previous day's sunset.
  sun: SunTimes;
  prevSunset: number;
  flags: ParcelFlags;
}

const RANK: Record<HourClass, number> = { ok: 0, risky: 1, blocked: 2 };

export function isNight(hour: number, sun: SunTimes): boolean {
  const mid = hour + 0.5;
  return mid > sun.sunset || mid < sun.sunrise;
}

export function afterSunset(hour: number, sun: SunTimes): boolean {
  return hour + 0.5 > sun.sunset;
}

// The hour reaches past sunset (its end is after sunset): the parcel's night
// flags close it (no spraying, or no tillage and mowing, after sunset, §4.2).
export function pastSunset(hour: number, sun: SunTimes): boolean {
  return hour + 1 > sun.sunset;
}

// The first hour whose midpoint is after sunset.
export function firstNightHour(sun: SunTimes): number {
  return Math.floor(sun.sunset - 0.5) + 1;
}

// A missing cloud cover counts as a clear sky: the cautious side of every
// night rule (§14.8).
export function cloudOf(h: Pick<ForecastHour, "cloud">): number {
  return h.cloud ?? 0;
}

type Weather = Pick<ForecastHour, "t" | "rh" | "w" | "cloud">;

// 14.2 at one night hour, without the latch.
export function dewNightAt(data: Weather, activity: RobotActivity): HourClass {
  const D = PARAMS_V3.dewNight;
  if (activity === "tillage") return "ok";
  if (activity === "mowing" && data.rh >= D.mowingBlockedRh) return "blocked";
  if (
    data.rh >= D.riskyRh ||
    (data.rh >= D.clearRh && cloudOf(data) < D.clearCloudBelow && data.w < D.clearWindBelowMs)
  )
    return "risky";
  return "ok";
}

// 14.2: night dew; once triggered after sunset, at best risky until 24:00
// (dew does not dry at night). Earlier night hours come from the run, else
// from the recent series (RH only); hours known to neither are skipped.
export function dewNight(
  series: Series,
  hour: number,
  sun: SunTimes,
  activity: RobotActivity,
): HourClass {
  if (activity === "tillage" || !isNight(hour, sun)) return "ok";
  const data = series.hour(hour);
  const cls = data ? dewNightAt(data, activity) : "ok";
  if (cls !== "ok" || !afterSunset(hour, sun)) return cls;
  for (let h = firstNightHour(sun); h < hour; h++) {
    const before = series.hour(h);
    if (before) {
      if (dewNightAt(before, activity) !== "ok") return "risky";
      continue;
    }
    // A night hour already past (before the run): the recent series has no
    // wind or cloud, so only the humidity threshold that needs neither.
    const past = series.recentHour(h);
    if (past && past.rh >= PARAMS_V3.dewNight.riskyRh) return "risky";
  }
  return "ok";
}

// 14.4: spraying at night. Blocked: clear (cloud < 70) and w < 3, or w < 1.5
// whatever the cloud; risky: overcast and 1.5 <= w < 3; w >= 3 is the wind
// rule's.
export function nightInversion(data: Weather, hour: number, sun: SunTimes): HourClass {
  const N = PARAMS_V3.nightInversion;
  if (!isNight(hour, sun)) return "ok";
  if (data.w < N.calmBelowMs || (cloudOf(data) < N.cloudBelow && data.w < N.windBelowMs))
    return "blocked";
  if (data.w < N.windBelowMs) return "risky";
  return "ok";
}

// 11.2 calm_inversion, kept in v3 on the day side only: the 120 min after
// sunrise and before sunset (the night is night_inversion's).
export function calmDay(data: Weather, hour: number, sun: SunTimes): HourClass {
  const C = PARAMS.calm;
  const mid = hour + 0.5;
  const near =
    (mid >= sun.sunrise && (mid - sun.sunrise) * 60 <= C.sunMin) ||
    (mid <= sun.sunset && (sun.sunset - mid) * 60 <= C.sunMin);
  return near && data.w < C.belowMs ? "risky" : "ok";
}

// 14.5: on a clear, calm evening (from 120 min before sunset on) T <= 3 °C
// is risky for mowing and spraying (hoarfrost on the grass).
export function eveningFrost(
  data: Weather,
  hour: number,
  sun: SunTimes,
  activity: RobotActivity,
): HourClass {
  const E = PARAMS_V3.eveningFrost;
  if (activity === "tillage") return "ok";
  if (hour + 0.5 < sun.sunset - E.beforeSunsetMin / 60) return "ok";
  return data.t <= E.c && cloudOf(data) < E.cloudBelow && data.w < E.windBelowMs ? "risky" : "ok";
}

// 14.5: spraying in March-May, T <= 0 °C in the 12 hours after the hour (wet
// shoots and buds). A six-hour step counts with its minimum; unknown hours
// are skipped.
export function frostAfter(series: Series, hour: number, day: number): HourClass {
  const F = PARAMS_V3.frostAfter;
  if (!(F.months as readonly number[]).includes(monthOf(day))) return "ok";
  for (let h = hour + 1; h <= hour + F.hours; h++) {
    const temp = series.temp(h);
    if (temp && temp.frostT <= F.c) return "risky";
  }
  return "ok";
}

const MUD_CLASS = { suitable: "ok", risky: "risky", unsuitable: "blocked" } as const;

// Every v3 rule of one window hour; null when the run does not cover the
// hour. `m`: the mud wetness at the start of the hour (9.3 hour by hour).
export function assessHourV3(
  series: Series,
  hour: number,
  day: number,
  activity: RobotActivity,
  cured: boolean,
  ctx: NightContext,
  m: number,
  mudClass: MudClass,
): HourResult | null {
  const data = series.hour(hour);
  if (!data) return null;
  const { sun, flags } = ctx;
  const after = pastSunset(hour, sun);
  const dry = activity !== "spraying" && dryGrass(series, hour, cured);
  let wet = wetClass(series, hour, data.rh, activity, monthOf(day));
  if (
    activity === "mowing" &&
    wet === "ok" &&
    !isNight(hour, sun) &&
    data.rh >= PARAMS_V3.wet.mowing.dewRh
  )
    wet = "risky";
  const rules: [ReasonCode, HourClass][] = [
    ["mud", MUD_CLASS[mudVerdict(m, mudClass)]],
    ["rain", rainClass(data)],
    ["wet_vegetation", wet],
    ["fog", fogClass(data.fog)],
    ["frost", frostBlocked(series, hour, day, ctx.prevSunset) ? "blocked" : "ok"],
    ["wind", windClass(data.w, activity)],
    ["heat", heatClass(data.t, activity)],
    ["dry_grass_fire", dry ? fireClass(data) : "ok"],
    ["dew_night", dewNight(series, hour, sun, activity)],
    ["evening_frost", eveningFrost(data, hour, sun, activity)],
  ];
  if (activity === "spraying") {
    // dry_air, cold and rain_after as in v2; calm on the day side only.
    rules.push(
      ...sprayClasses(series, hour, data, null).filter(([code]) => code !== "calm_inversion"),
      ["calm_inversion", calmDay(data, hour, sun)],
      ["night_inversion", nightInversion(data, hour, sun)],
      ["frost_after", frostAfter(series, hour, day)],
      ["night_spraying_blocked", after && flags.nightSprayingBlocked ? "blocked" : "ok"],
    );
  }
  // Irrigated at night: wet ground at the trunk, no tillage or mowing after
  // sunset.
  if (activity === "tillage" || activity === "mowing")
    rules.push(["night_irrigated", after && flags.nightIrrigated ? "blocked" : "ok"]);
  let cls: HourClass = "ok";
  const codes: HourResult["codes"] = {};
  for (const [code, c] of rules) {
    if (c === "ok") continue;
    codes[code] = c;
    if (RANK[c] > RANK[cls]) cls = c;
  }
  return { hour, data, cls, codes, dryGrass: dry };
}
