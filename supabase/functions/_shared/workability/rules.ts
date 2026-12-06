import { PARAMS } from "./params.ts";
import type { ForecastHour, HourTemp, Series } from "./series.ts";
import { dayStart, exact, monthOf } from "./time.ts";
import type { SunTimes } from "./sun.ts";
import type { Activity, ReasonCode } from "./types.ts";

// 9.4 and 9.5: each hour of a window is ok, risky or blocked, per rule.

export type HourClass = "ok" | "risky" | "blocked";

export interface HourResult {
  hour: number;
  data: ForecastHour;
  cls: HourClass;
  // The rules that make the hour risky or blocked.
  codes: Partial<Record<ReasonCode, HourClass>>;
  dryGrass: boolean;
}

const RANK: Record<HourClass, number> = { ok: 0, risky: 1, blocked: 2 };

function above(value: number, limit: { risky: number; blocked: number }): HourClass {
  return value >= limit.blocked ? "blocked" : value >= limit.risky ? "risky" : "ok";
}

export function rainClass(h: Pick<ForecastHour, "res" | "p">): HourClass {
  const R = PARAMS.rain;
  if (h.res === 6) return above(h.p, { risky: R.stepRisky, blocked: R.stepBlocked });
  return h.p >= R.hourlyBlocked ? "blocked" : h.p > 0 ? "risky" : "ok";
}

// Wet leaves, bark or grass: rain in the hours before, or dew.
export function wetClass(
  series: Series,
  hour: number,
  rh: number,
  activity: Activity,
  month: number,
): HourClass {
  const W = PARAMS.wet;
  if (activity === "tillage") return "ok";
  const growing = (W.scanGrowing.months as readonly number[]).includes(month);
  const rule =
    activity === "mowing"
      ? W.mowing
      : activity === "spraying"
        ? W.spraying
        : growing
          ? W.scanGrowing
          : W.scanDormant;
  let sum = 0;
  for (let back = 1; back <= rule.hours; back++) sum += series.hourlyRain(hour - back) ?? 0;
  if (exact(sum) >= rule.hourlyMm) return "blocked";
  if (series.stepEndedWithin(hour, rule.hours) >= W.stepMm) return "risky";
  if ("dewRh" in rule && rh >= rule.dewRh) return "risky";
  return "ok";
}

// Null: the run has no fog at this hour (after ~60 hours); the rule is skipped.
export function fogClass(fog: number | null): HourClass {
  return fog === null ? "ok" : above(fog, PARAMS.fog);
}

// T ≤ 1 °C, or a night minimum ≤ 2 °C (since 18:00 of the evening before;
// workability-v3: since the previous day's sunset, `nightFrom`) until the
// temperature is first ≥ 3 °C again. In a six-hour step all three take the
// step's minimum. Unknown hours are skipped.
export function frostBlocked(
  series: Series,
  hour: number,
  day: number,
  nightFrom: number | null = null,
): boolean {
  const F = PARAMS.frost;
  let cold = false;
  let temp: HourTemp | null = null;
  const from = nightFrom === null ? dayStart(day) - 24 + F.nightFromHour : Math.floor(nightFrom);
  for (let h = from; h <= hour; h++) {
    temp = series.temp(h);
    if (!temp) continue;
    if (temp.frostT <= F.nightC) cold = true;
    if (temp.frostT >= F.thawC) cold = false;
  }
  return cold || (temp !== null && temp.frostT <= F.blockedC);
}

export function windClass(w: number, activity: Activity): HourClass {
  return above(w, PARAMS.wind[activity]);
}

export function heatClass(t: number, activity: Activity): HourClass {
  return above(t, PARAMS.heat[activity]);
}

// 9.5: cured grass on a day; a gap in May's ten days counts as cured.
export function curedGrass(series: Series, day: number): boolean {
  const F = PARAMS.fire;
  const month = monthOf(day);
  if ((F.curedMonths as readonly number[]).includes(month)) return true;
  if (month !== F.springMonth) return false;
  let mm = 0;
  for (let d = day - F.springDays; d < day; d++) {
    const rain = series.day(d);
    if (!rain.complete) return true;
    mm += rain.mm;
  }
  return exact(mm) < F.springMm;
}

// 9.5: cured, and little rain in the 24 hours before; an unknown hour counts
// as dry.
export function dryGrass(series: Series, hour: number, cured: boolean): boolean {
  const F = PARAMS.fire;
  return cured && series.rainBetween(hour - F.wetHours, hour).mm < F.wetMm;
}

export function angstrom(t: number, rh: number): number {
  return exact(rh / 20 + (27 - t) / 10);
}

export function fireClass(h: Pick<ForecastHour, "t" | "rh" | "w">): HourClass {
  const F = PARAMS.fire;
  const index = angstrom(h.t, h.rh);
  const cls: HourClass =
    index <= F.blockedIndex ? "blocked" : index <= F.riskyIndex ? "risky" : "ok";
  if (h.w < F.windMs) return cls;
  return cls === "ok" ? "risky" : "blocked";
}

// Wet-bulb depression ΔT (°C) from T and RH (Stull 2011).
export function deltaT(t: number, rh: number): number {
  const tw =
    t * Math.atan(0.151977 * Math.sqrt(rh + 8.313659)) +
    Math.atan(t + rh) -
    Math.atan(rh - 1.676331) +
    0.00391838 * rh ** 1.5 * Math.atan(0.023101 * rh) -
    4.686035;
  return exact(t - tw);
}

// 11.2: spraying-only rules of an hour (calm near sunrise or sunset, dry
// air, cold, rain in the hours after the job).
export function sprayClasses(
  series: Series,
  hour: number,
  data: Pick<ForecastHour, "t" | "rh" | "w">,
  sun: SunTimes | null,
): [ReasonCode, HourClass][] {
  const P = PARAMS;
  const mid = hour + 0.5;
  const nearSun =
    sun !== null &&
    (Math.abs(mid - sun.sunrise) * 60 <= P.calm.sunMin ||
      Math.abs(sun.sunset - mid) * 60 <= P.calm.sunMin);
  const after = series.rainBetween(hour + 1, hour + 1 + P.rainfast.hours).mm;
  const day = series.rainBetween(hour + 1, hour + 1 + P.rainfast.dayHours).mm;
  return [
    ["calm_inversion", nearSun && data.w < P.calm.belowMs ? "risky" : "ok"],
    ["dry_air", above(deltaT(data.t, data.rh), P.dryAir)],
    ["cold", data.t < P.cold.riskyBelowC ? "risky" : "ok"],
    [
      "rain_after",
      after >= P.rainfast.blockedMm
        ? "blocked"
        : after >= P.rainfast.riskyMm || day >= P.rainfast.dayRiskyMm
          ? "risky"
          : "ok",
    ],
  ];
}

// Every rule of one window hour; null when the run does not cover the hour.
export function assessHour(
  series: Series,
  hour: number,
  day: number,
  activity: Activity,
  cured: boolean,
  sun: SunTimes | null = null,
): HourResult | null {
  const data = series.hour(hour);
  if (!data) return null;
  const dry = (activity === "mowing" || activity === "tillage") && dryGrass(series, hour, cured);
  const rules: [ReasonCode, HourClass][] = [
    ["rain", rainClass(data)],
    ["wet_vegetation", wetClass(series, hour, data.rh, activity, monthOf(day))],
    ["fog", fogClass(data.fog)],
    ["frost", frostBlocked(series, hour, day) ? "blocked" : "ok"],
    ["wind", windClass(data.w, activity)],
    ["heat", heatClass(data.t, activity)],
    ["dry_grass_fire", dry ? fireClass(data) : "ok"],
    ...(activity === "spraying" ? sprayClasses(series, hour, data, sun) : []),
  ];
  let cls: HourClass = "ok";
  const codes: HourResult["codes"] = {};
  for (const [code, c] of rules) {
    if (c === "ok") continue;
    codes[code] = c;
    if (RANK[c] > RANK[cls]) cls = c;
  }
  return { hour, data, cls, codes, dryGrass: dry };
}
