import { describe, expect, it } from "vitest";
import { assessDays } from "../workability/engine";
import { WORKABILITY_VERSION_V3 } from "../workability/params";
import { dayOfHour, dayStart, dayString, HOUR_MS } from "../workability/time";
import type { Activity, CellForecast, DayAssessment } from "../workability/types";
import { simDayKind, simHour, simRuns, simWeek } from "./weather";

// The sim's weather against the real rule engine: what the work calendar and
// the planner will make of it (a cell shaped like work_forecast's: the current
// run's steps, the last 48 hours and the last 30 days from the same weather).

const PLACE = { lat: 37.3, lon: 37.6 };

function cell(now: Date): CellForecast {
  const nowHour = Math.floor(now.getTime() / HOUR_MS);
  const today = dayOfHour(nowHour);
  const { current } = simRuns(now);
  const recent = Array.from({ length: 48 }, (_, i) => {
    const h = nowHour - 48 + i;
    const v = simHour(h);
    return { at: new Date(h * HOUR_MS).toISOString(), t: v.t, rh: v.rh, p: v.p };
  });
  const rain = Array.from({ length: 30 }, (_, i) => {
    const day = today - 30 + i;
    let p = 0;
    let t = 0;
    for (let h = dayStart(day); h < dayStart(day + 1); h++) {
      p += simHour(h).p;
      t += simHour(h).t / 24;
    }
    return { day: dayString(day), p, t_mean: t, source: "forecast" };
  });
  return {
    source: "synthetic",
    issued_at: current.issued_at,
    fetched_at: current.fetched_at,
    elevation_m: 850,
    steps: current.steps,
    recent,
    rain,
  };
}

const dayNumber = (d: DayAssessment) => dayOfHour(Date.parse(`${d.day}T12:00:00Z`) / HOUR_MS);
const kindOf = (d: DayAssessment) => simDayKind(dayNumber(d));

function assess(activity: Activity, now: Date): DayAssessment[] {
  return assessDays({
    ...PLACE,
    activity,
    mudClass: activity === "scan" ? "walk" : activity === "tillage" ? "tillage" : "wheeled",
    now: now.toISOString(),
    cell: cell(now),
    ...(activity === "scan" ? {} : { version: WORKABILITY_VERSION_V3 }),
  });
}

// Winter and summer mornings, on every weekday.
const NOWS = [
  ...Array.from({ length: 7 }, (_, i) => new Date(Date.UTC(2026, 11, 7 + i, 4))),
  ...Array.from({ length: 7 }, (_, i) => new Date(Date.UTC(2026, 6, 6 + i, 4))),
];

describe("fleet sim weather", () => {
  it("repeats a week: two rain-free fair days, then rain, fair, wind, fair, cold", () => {
    const kinds = Array.from({ length: 14 }, (_, d) => simDayKind(20_000 + d));
    expect(kinds.slice(0, 7)).toEqual(kinds.slice(7));
    expect(kinds.filter((k) => k === "fair")).toHaveLength(8);
    expect(new Set(kinds)).toEqual(new Set(["fair", "rain", "wind", "cold"]));
  });

  it("writes runs record_weather_forecast takes: at most 200 ascending steps, no overlap", () => {
    for (const now of NOWS) {
      const { past, current } = simRuns(now);
      for (const run of [past, current]) {
        expect(run.steps.length).toBeGreaterThan(0);
        expect(run.steps.length).toBeLessThanOrEqual(200);
        for (let i = 1; i < run.steps.length; i++) {
          const prev = run.steps[i - 1];
          expect(Date.parse(run.steps[i].at)).toBe(Date.parse(prev.at) + prev.h * HOUR_MS);
        }
        expect(Date.parse(run.issued_at)).toBeLessThanOrEqual(Date.parse(run.fetched_at));
      }
      // The past run reaches now; the current one starts at this hour and
      // covers day 9.
      const last = past.steps.at(-1)!;
      expect(Date.parse(last.at) + last.h * HOUR_MS).toBeGreaterThanOrEqual(
        Math.floor(now.getTime() / HOUR_MS) * HOUR_MS,
      );
      const end = current.steps.at(-1)!;
      const today = dayOfHour(Math.floor(now.getTime() / HOUR_MS));
      expect(Date.parse(end.at) + end.h * HOUR_MS).toBeGreaterThanOrEqual(
        dayStart(today + 10) * HOUR_MS,
      );
    }
  });

  it("gives mowing a mostly suitable near week, the rainy day never suitable", () => {
    for (const now of NOWS) {
      const days = assess("mowing", now).filter((d) => d.offset >= 1);
      const where = `${now.toISOString()}: ${days.map((d) => `${d.day} ${kindOf(d)} ${d.verdict}`).join(", ")}`;
      expect(
        days.map((d) => d.verdict),
        where,
      ).not.toContain(null);
      // Days 6 to 9 are trend only (at best risky).
      const near = days.filter((d) => d.offset <= 5);
      expect(near.filter((d) => d.verdict === "suitable").length, where).toBeGreaterThanOrEqual(2);
      expect(
        days.some((d) => d.verdict !== "suitable"),
        where,
      ).toBe(true);
      for (const d of days) {
        if (kindOf(d) === "rain") expect(d.verdict, where).not.toBe("suitable");
        // Tomorrow is all hourly steps: the rain blocks the day.
        if (kindOf(d) === "rain" && d.offset === 1) expect(d.verdict, where).toBe("unsuitable");
        const day = dayNumber(d);
        if (
          d.offset <= 5 &&
          kindOf(d) === "fair" &&
          simDayKind(day - 1) === "fair" &&
          simDayKind(day + 1) !== "cold"
        ) {
          expect(d.verdict, where).toBe("suitable");
        }
      }
    }
  });

  it("gives scans (the calendar's visits) a mix too", () => {
    for (const now of NOWS) {
      const verdicts = assess("scan", now)
        .filter((d) => d.offset >= 1)
        .map((d) => d.verdict);
      expect(verdicts).toContain("suitable");
      expect(verdicts.some((v) => v !== "suitable")).toBe(true);
    }
  });

  it("names the next ten days", () => {
    const week = simWeek(new Date("2026-12-07T04:00:00Z"));
    expect(week).toHaveLength(10);
    expect(week[0].day).toBe("2026-12-07");
  });
});
