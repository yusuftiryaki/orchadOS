import { aggregateHours, hourIso, toSlots, type SlotRun } from "./aggregate.ts";
import { mudThreshold, mudUnknown, mudVerdict, snowPossible, wetness } from "./mud.ts";
import { assessHourV3, type RobotActivity } from "./night.ts";
import { PARAMS, PARAMS_V3, WORKABILITY_VERSION_V3 } from "./params.ts";
import { assessHour, curedGrass, deltaT, frostBlocked, type HourResult } from "./rules.ts";
import { Series } from "./series.ts";
import { sunTimes, type SunTimes } from "./sun.ts";
import { dayOfHour, dayStart, dayString, exact, localHour, toHour } from "./time.ts";
import {
  REASON_CODES,
  type Confidence,
  type DayAssessment,
  type DayMud,
  type EngineInput,
  type HourRange,
  type MudClass,
  type Reason,
  type ReasonCode,
  type ReasonLevel,
  type ReasonValues,
  type Verdict,
} from "./types.ts";
import { robotWindow, workWindows, type WorkWindow } from "./windows.ts";

// The rule engine workability-v1 (docs/uzman-ajan-onerileri.md section 9):
// today and the next nine days of one parcel and activity. Pure: the same
// input gives the same output on any machine and in any time zone.

const VERDICT_RANK: Record<Verdict, number> = {
  suitable: 0,
  risky: 1,
  unsuitable: 2,
};

function worst(a: Verdict, b: Verdict): Verdict {
  return VERDICT_RANK[a] >= VERDICT_RANK[b] ? a : b;
}

interface Run {
  from: number;
  length: number;
}

const NO_RUN: Run = { from: 0, length: 0 };

// The longest run of consecutive hours that pass; the earliest of equals.
function longestRun(hours: HourResult[], pass: (h: HourResult) => boolean): Run {
  let best = NO_RUN;
  let run = NO_RUN;
  for (const h of hours) {
    if (!pass(h)) run = NO_RUN;
    else if (run.length > 0 && run.from + run.length === h.hour)
      run = { from: run.from, length: run.length + 1 };
    else run = { from: h.hour, length: 1 };
    if (run.length > best.length) best = run;
  }
  return best;
}

interface Context {
  input: EngineInput;
  mudClass: MudClass;
  series: Series;
  today: number;
  // Whole hours from here on count (an hour that has begun is past).
  firstHour: number;
  wetness: number[];
  ageHours: number;
}

interface WindowResult {
  window: WorkWindow;
  // The window's hours that are still ahead.
  hours: HourResult[];
  verdict: Verdict;
  // From the hours alone (9.6 step 3).
  base: Verdict;
  okRun: Run;
  usableRun: Run;
  mud: DayMud;
  caps: ReasonCode[];
  // Rain data is missing but does not cap (walk).
  mudUnknownInfo: boolean;
  // workability-v3: mud is an hour rule (the "mud" code of the hours), not
  // the window's.
  hourlyMud?: boolean;
  // workability-v3: the night frost rule counts from this hour (the previous
  // sunset).
  nightFrom?: number;
  // workability-v3: codes of the slots not tied to an hour (short_window of
  // a spraying run too short for the job).
  slotCodes?: ReasonCode[];
}

// Null: some hour of the window has no forecast.
function assessWindow(
  ctx: Context,
  window: WorkWindow,
  day: number,
  cured: boolean,
  sun: SunTimes | null,
): WindowResult | null {
  const { series, mudClass, input } = ctx;
  const offset = day - ctx.today;
  const hours: HourResult[] = [];
  for (const h of window.hours) {
    if (h < ctx.firstHour) continue;
    const result = assessHour(series, h, day, input.activity, cured, sun);
    if (!result) return null;
    hours.push(result);
  }

  const need = PARAMS.crewHours[input.activity];
  const okRun = longestRun(hours, (h) => h.cls === "ok");
  const usableRun = longestRun(hours, (h) => h.cls !== "blocked");
  const base: Verdict =
    okRun.length >= need.ok ? "suitable" : usableRun.length >= need.min ? "risky" : "unsuitable";

  // Rain up to the start of the window; on a window that has begun, up to the
  // first hour that still counts.
  const until = Math.max(Math.ceil(window.start), hours[0]?.hour ?? 0);
  const sameDay = series.rainBetween(dayStart(day), until);
  const m = Math.min(PARAMS.mud.capMm, exact(ctx.wetness[offset] + sameDay.mm));
  const mud: DayMud = { m, verdict: mudVerdict(m, mudClass) };

  const unknown = mudUnknown(series, ctx.today, day, sameDay.complete);
  const caps: ReasonCode[] = [];
  if (snowPossible(series, day)) caps.push("snow_possible");
  if (unknown && mudClass !== "walk") caps.push("mud_unknown");
  if (ctx.ageHours > PARAMS.age.staleHours) caps.push("forecast_stale");
  if (offset >= PARAMS.trendFromDay) caps.push("trend_only");

  let verdict = worst(base, mud.verdict);
  if (caps.length > 0) verdict = worst(verdict, "risky");
  return {
    window,
    hours,
    verdict,
    base,
    okRun,
    usableRun,
    mud,
    caps,
    mudUnknownInfo: unknown && mudClass === "walk",
  };
}

// Better first: verdict, then the longer runs, then the earlier window.
function compareWindows(a: WindowResult, b: WindowResult): number {
  return (
    VERDICT_RANK[a.verdict] - VERDICT_RANK[b.verdict] ||
    b.okRun.length - a.okRun.length ||
    b.usableRun.length - a.usableRun.length ||
    a.window.start - b.window.start
  );
}

function rangeOf(w: WindowResult, activity: EngineInput["activity"]): HourRange | null {
  if (w.verdict === "unsuitable") return null;
  const run = w.okRun.length >= PARAMS.crewHours[activity].ok ? w.okRun : w.usableRun;
  const from = localHour(run.from);
  return { window: w.window.key, from, to: from + run.length };
}

// The first hour without frost, when frost holds from the window's first hour
// on; null when unknown.
function thawHour(ctx: Context, w: WindowResult, day: number): number | null {
  if (!w.hours[0]?.codes.frost) return null;
  const end = dayStart(day) + 24;
  for (let h = w.hours[0].hour + 1; h < end; h++) {
    if (!ctx.series.temp(h)) return null;
    if (!frostBlocked(ctx.series, h, day, w.nightFrom ?? null)) return localHour(h);
  }
  return null;
}

function rainTotal(hours: HourResult[]): number {
  const steps = new Set<number>();
  let mm = 0;
  for (const { data } of hours) {
    if (steps.has(data.stepStart)) continue;
    steps.add(data.stepStart);
    mm += data.p;
  }
  return exact(mm);
}

function reasonValues(ctx: Context, code: ReasonCode, w: WindowResult, day: number): ReasonValues {
  const flagged = w.hours.filter((h) => h.codes[code]);
  switch (code) {
    case "mud":
      return {
        m: w.mud.m,
        threshold: mudThreshold(w.mud.verdict, ctx.mudClass),
      };
    case "rain":
      return { mm: rainTotal(w.hours) };
    case "frost":
      return { hour: thawHour(ctx, w, day) };
    case "wind":
      return { kmh: exact(Math.max(...flagged.map((h) => h.data.w)) * 3.6) };
    case "heat":
      return { t: Math.max(...flagged.map((h) => h.data.t)) };
    case "cold":
      return { t: Math.min(...flagged.map((h) => h.data.t)) };
    case "dry_air":
      return {
        dt: Math.max(...flagged.map((h) => deltaT(h.data.t, h.data.rh))),
      };
    case "rain_after": {
      const last = flagged[flagged.length - 1].hour + 1;
      return {
        mm: ctx.series.rainBetween(last, last + PARAMS.rainfast.hours).mm,
        hours: PARAMS.rainfast.hours,
      };
    }
    case "dry_grass_fire":
      return { hour: localHour(flagged[0].hour) };
    case "evening_frost":
      return { t: Math.min(...flagged.map((h) => h.data.t)) };
    case "frost_after":
      return { hours: PARAMS_V3.frostAfter.hours };
    case "forecast_stale":
      return { ageHours: Math.floor(ctx.ageHours) };
    default:
      return {};
  }
}

const LEVEL_RANK: Record<ReasonLevel, number> = {
  blocking: 0,
  risk: 1,
  info: 2,
};

// 9.6 step 6. A code is blocking when it makes the day unsuitable.
function reasonsOf(ctx: Context, w: WindowResult, day: number, coarse: boolean): Reason[] {
  const levels = new Map<ReasonCode, ReasonLevel>();
  if (w.verdict !== "suitable") {
    if (w.mud.verdict !== "suitable" && !w.hourlyMud)
      levels.set("mud", w.mud.verdict === "unsuitable" ? "blocking" : "risk");
    for (const h of w.hours) {
      for (const code of REASON_CODES) {
        const cls = h.codes[code];
        if (!cls) continue;
        if (w.base === "unsuitable" && cls === "blocked") levels.set(code, "blocking");
        else if (!levels.has(code)) levels.set(code, "risk");
      }
    }
    // Too few hours, and no rule that took hours away.
    if (w.base === "unsuitable" && !w.hours.some((h) => h.cls === "blocked"))
      levels.set("short_window", "blocking");
    else if (w.base === "risky" && !w.hours.some((h) => h.cls !== "ok"))
      levels.set("short_window", "risk");
    for (const code of w.slotCodes ?? []) if (!levels.has(code)) levels.set(code, "risk");
    for (const cap of w.caps) levels.set(cap, "risk");
  }
  if (w.mudUnknownInfo) levels.set("mud_unknown", "info");
  if (coarse) levels.set("coarse_steps", "info");
  if (w.hours.some((h) => h.dryGrass)) levels.set("fire_watch", "info");
  return [...levels]
    .map(([code, level]) => ({
      code,
      level,
      values: reasonValues(ctx, code, w, day),
    }))
    .sort(
      (a, b) =>
        LEVEL_RANK[a.level] - LEVEL_RANK[b.level] ||
        REASON_CODES.indexOf(a.code) - REASON_CODES.indexOf(b.code),
    );
}

function missingDay(today: number, offset: number): DayAssessment {
  return {
    offset,
    day: dayString(today + offset),
    verdict: null,
    confidence: null,
    bestWindow: null,
    reasons: [{ code: "forecast_missing", level: "info", values: {} }],
    mud: null,
  };
}

function assessDay(ctx: Context, offset: number, lat: number, lon: number): DayAssessment {
  const day = ctx.today + offset;
  const { activity } = ctx.input;
  const cured = (activity === "mowing" || activity === "tillage") && curedGrass(ctx.series, day);
  const windows = workWindows(activity, day, lat, lon);
  const sun = activity === "spraying" ? sunTimes(day, lat, lon) : null;
  // A window that is over says nothing while another is still ahead.
  const ahead = windows.filter((w) => w.hours.some((h) => h >= ctx.firstHour));
  const results = (ahead.length > 0 ? ahead : windows).map((w) =>
    assessWindow(ctx, w, day, cured, sun),
  );
  const known = results.filter((r) => r !== null).sort(compareWindows);
  const best = known[0];
  // No window known; or the known ones are unsuitable and another is unknown
  // (a lack of data is never written as unsuitable).
  if (!best || (best.verdict === "unsuitable" && known.length < results.length))
    return missingDay(ctx.today, offset);

  const sixHourly = best.hours.some((h) => h.data.res === 6);
  const confidence: Confidence =
    offset >= PARAMS.trendFromDay ? "low" : sixHourly ? "medium" : "high";
  return {
    offset,
    day: dayString(day),
    verdict: best.verdict,
    confidence,
    bestWindow: rangeOf(best, activity),
    reasons: reasonsOf(ctx, best, day, confidence === "medium"),
    mud: best.mud,
  };
}

// Today and the next nine days; every day has an entry.
export function assessDays(input: EngineInput): DayAssessment[] {
  const now = toHour(input.now);
  const today = dayOfHour(now);
  const offsets = Array.from({ length: PARAMS.lastDay + 1 }, (_, i) => i);
  const { cell, lat, lon } = input;
  const ageHours = cell?.issued_at ? now - toHour(cell.issued_at) : Infinity;
  if (
    !cell ||
    lat === null ||
    lon === null ||
    cell.steps.length === 0 ||
    ageHours > PARAMS.age.missingHours
  )
    return offsets.map((o) => missingDay(today, o));

  const series = new Series(cell, today);
  const ctx: Context = {
    input,
    // 9.1: mowing and spraying robots are wheeled; tillage has its own
    // thresholds (11.3).
    mudClass:
      input.activity === "tillage"
        ? "tillage"
        : input.activity === "scan"
          ? input.mudClass
          : "wheeled",
    series,
    today,
    firstHour: Math.ceil(now),
    wetness: wetness(series, today),
    ageHours,
  };
  const v3 = input.version === WORKABILITY_VERSION_V3 && input.activity !== "scan";
  return offsets.map((o) => (v3 ? assessDayV3(ctx, o, lat, lon) : assessDay(ctx, o, lat, lon)));
}

// session.scan_platform → class of the mud rule (9.1); empty: wheeled.
export function mudClassOf(platform: string | null): MudClass {
  return platform === "walk" ? "walk" : "wheeled";
}

// workability-v3 (docs/uzman-ajan-onerileri.md §14): one window per robot
// activity in 07:00-24:00, the night rules of night.ts, mud hour by hour, and
// the day from its hour slots (aggregate.ts) instead of hours in a row.

function longestSlot(runs: SlotRun[], cls?: "ok"): SlotRun | null {
  let best: SlotRun | null = null;
  for (const r of runs) if ((!cls || r.cls === cls) && (!best || r.length > best.length)) best = r;
  return best;
}

function assessDayV3(ctx: Context, offset: number, lat: number, lon: number): DayAssessment {
  const day = ctx.today + offset;
  const { series, input } = ctx;
  const activity = input.activity as RobotActivity;
  const cured = activity !== "spraying" && curedGrass(series, day);
  const window = robotWindow(activity, day, lat, lon);
  const sun = sunTimes(day, lat, lon);
  const night = { sun, prevSunset: sunTimes(day - 1, lat, lon).sunset, flags: input.flags ?? {} };
  const mudAt = (hour: number) =>
    Math.min(
      PARAMS.mud.capMm,
      exact(ctx.wetness[offset] + series.rainBetween(dayStart(day), hour).mm),
    );

  const hours: HourResult[] = [];
  for (const h of window.hours) {
    if (h < ctx.firstHour) continue;
    const result = assessHourV3(series, h, day, activity, cured, night, mudAt(h), ctx.mudClass);
    if (!result) return missingDay(ctx.today, offset);
    hours.push(result);
  }

  const first = hours[0]?.hour ?? Math.max(Math.ceil(window.start), ctx.firstHour);
  const sameDay = series.rainBetween(dayStart(day), first);
  const caps: ReasonCode[] = [];
  if (snowPossible(series, day)) caps.push("snow_possible");
  if (mudUnknown(series, ctx.today, day, sameDay.complete)) caps.push("mud_unknown");
  if (ctx.ageHours > PARAMS.age.staleHours) caps.push("forecast_stale");
  if (offset >= PARAMS.trendFromDay) caps.push("trend_only");

  // Today with the window cut by the clock: the hours left keep their slots
  // even when too few for the day's verdict (aggregate.ts, package P).
  const partial = offset === 0 && ctx.firstHour > Math.ceil(window.start);
  const agg = aggregateHours(hours, activity, caps, input.sprayHours, partial);
  // The wettest hour (mud only grows through the day).
  const last = hours[hours.length - 1]?.hour ?? first;
  const m = mudAt(last);
  const mud: DayMud = { m, verdict: mudVerdict(m, ctx.mudClass) };
  const okRun = longestRun(hours, (h) => h.cls === "ok");
  const usableRun = longestRun(hours, (h) => h.cls !== "blocked");
  const result: WindowResult = {
    window,
    hours,
    verdict: agg.verdict,
    base: agg.base,
    okRun,
    usableRun,
    mud,
    caps,
    mudUnknownInfo: false,
    hourlyMud: true,
    nightFrom: night.prevSunset,
    slotCodes: agg.shortOk ? ["short_window"] : [],
  };
  const best =
    agg.verdict === "unsuitable"
      ? null
      : agg.verdict === "suitable"
        ? longestSlot(agg.runs, "ok")
        : longestSlot(agg.runs);
  const sixHourly = hours.some((h) => h.data.res === 6);
  const confidence: Confidence =
    offset >= PARAMS.trendFromDay ? "low" : sixHourly ? "medium" : "high";
  return {
    offset,
    day: dayString(day),
    verdict: agg.verdict,
    confidence,
    bestWindow: best
      ? { window: window.key, from: localHour(best.from), to: localHour(best.from) + best.length }
      : null,
    reasons: reasonsOf(ctx, result, day, confidence === "medium"),
    mud,
    slots: toSlots(agg.runs),
    sunset: hourIso(sun.sunset),
  };
}
