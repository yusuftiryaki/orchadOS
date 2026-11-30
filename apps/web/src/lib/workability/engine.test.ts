import { describe, expect, it } from "vitest";
import {
  makeCell,
  PLACE,
  type CellOptions,
  type Slot,
  type Values,
} from "../../../tests/workability-forecast";
import { assessDays } from "./engine";
import { sunTimes } from "./sun";
import { dayOfHour, dayStart, dayString, localHour, parseDay, toHour } from "./time";
import type { Activity, DayAssessment, MudClass, ReasonCode } from "./types";
import { workWindows } from "./windows";

// 9.2, 9.6 and 9.7 of docs/uzman-ajan-onerileri.md.

// 10 March, 06:00 local: a scan window of 08:00-18:00.
const MARCH = "2026-03-10T03:00:00Z";
// 15 June, 03:00 local.
const JUNE = "2026-06-15T00:00:00Z";

interface Options extends Partial<CellOptions> {
  activity?: Activity;
  mudClass?: MudClass;
}

function assess({ activity = "scan", mudClass = "wheeled", now = MARCH, ...o }: Options = {}) {
  return assessDays({
    ...PLACE,
    activity,
    mudClass,
    now,
    cell: makeCell({ now, ...o }),
  });
}

const codes = (d: DayAssessment) => d.reasons.map((r) => r.code);
const levels = (d: DayAssessment) => d.reasons.map((r) => [r.code, r.level]);

// Values for the local hours of one day.
const on =
  (offset: number, pick: (hour: number) => Partial<Values> | undefined) =>
  (s: Slot): Partial<Values> | undefined =>
    s.offset === offset ? pick(s.hour) : undefined;

describe("time", () => {
  it("is the same on any host time zone", () => {
    const before = process.env.TZ;
    const outputs = ["UTC", "America/Los_Angeles", "Asia/Tokyo", "Europe/Istanbul"].map((tz) => {
      process.env.TZ = tz;
      return JSON.stringify([
        assess({ now: "2026-03-10T21:30:00Z" }),
        assess({ activity: "mowing", now: JUNE }),
      ]);
    });
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
    expect(new Set(outputs).size).toBe(1);
  });

  it("the day changes at midnight in Turkey", () => {
    expect(assess({ now: "2026-03-10T20:59:59Z" })[0].day).toBe("2026-03-10");
    expect(assess({ now: "2026-03-10T21:00:00Z" })[0].day).toBe("2026-03-11");
  });

  it("gives today and the next nine days", () => {
    const days = assess();
    expect(days.map((d) => d.offset)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(days[9].day).toBe("2026-03-19");
  });

  it("local hours and days", () => {
    expect(localHour(toHour("2026-03-10T21:00:00Z"))).toBe(0);
    expect(localHour(toHour("2026-03-10T20:00:00Z"))).toBe(23);
    expect(dayString(dayOfHour(toHour("2026-12-31T21:00:00Z")))).toBe("2027-01-01");
    expect(dayStart(parseDay("2026-03-10")) * 3_600_000).toBe(Date.parse("2026-03-09T21:00:00Z"));
  });
});

describe("sun", () => {
  const local = (hours: number) => (((hours + 3) % 24) + 24) % 24;
  // Gaziantep: solar noon about 12:30, 9 h 39 min to 14 h 41 min of daylight.
  it.each([
    ["2026-12-21", 7.65, 17.3],
    ["2026-06-21", 5.2, 19.88],
    ["2026-03-20", 6.57, 18.7],
    // 9.2: mid January about 08:45-16:30 with the 60 minutes.
    ["2026-01-15", 7.72, 17.6],
  ])("%s", (day, sunrise, sunset) => {
    const sun = sunTimes(parseDay(day), PLACE.lat, PLACE.lon);
    expect(Math.abs(local(sun.sunrise) - sunrise)).toBeLessThan(0.1);
    expect(Math.abs(local(sun.sunset) - sunset)).toBeLessThan(0.1);
  });

  it("stays a number beyond the polar circle", () => {
    for (const day of ["2026-06-21", "2026-12-21"]) {
      const { sunrise, sunset } = sunTimes(parseDay(day), 80, 20);
      expect(Number.isFinite(sunrise)).toBe(true);
      expect(sunset).toBeGreaterThanOrEqual(sunrise);
    }
  });
});

describe("windows", () => {
  const hours = (activity: Activity, day: string) =>
    workWindows(activity, parseDay(day), PLACE.lat, PLACE.lon).map((w) => [
      w.key,
      localHour(w.hours[0]),
      localHour(w.hours[w.hours.length - 1]) + 1,
    ]);

  it("scan: two summer windows in June-August, the day's light otherwise", () => {
    // Sunrise 05:12 + 60 min; sunset 19:53 − 60 min.
    expect(hours("scan", "2026-06-21")).toEqual([
      ["scan_summer_am", 6, 11],
      ["scan_summer_pm", 16, 19],
    ]);
    for (const day of ["2026-06-01", "2026-08-31"])
      expect(hours("scan", day).map((w) => w[0])).toEqual(["scan_summer_am", "scan_summer_pm"]);
    for (const day of ["2026-05-31", "2026-09-01"])
      expect(hours("scan", day).map((w) => w[0])).toEqual(["scan_day"]);
    // About 08:45-16:35: the slots whose midpoint is inside.
    const [january] = workWindows("scan", parseDay("2026-01-15"), PLACE.lat, PLACE.lon);
    for (const h of january.hours) {
      expect(h + 0.5).toBeGreaterThanOrEqual(january.start);
      expect(h + 0.5).toBeLessThanOrEqual(january.end);
    }
    expect(january.hours[0] - 0.5).toBeLessThan(january.start);
    expect(january.hours[january.hours.length - 1] + 1.5).toBeGreaterThan(january.end);
    expect(hours("scan", "2026-01-15")).toEqual([["scan_day", 9, 17]]);
  });

  it("mowing: the morning in June-September, until an hour before sunset otherwise", () => {
    // Sunrise 05:12 + 30 min: the slot 05:00 is out (midpoint 05:30).
    expect(hours("mowing", "2026-06-21")).toEqual([["mowing_summer_am", 6, 11]]);
    expect(hours("mowing", "2026-06-01")[0][0]).toBe("mowing_summer_am");
    expect(hours("mowing", "2026-09-30")[0][0]).toBe("mowing_summer_am");
    expect(hours("mowing", "2026-05-31")[0][0]).toBe("mowing_day");
    expect(hours("mowing", "2026-10-01")[0][0]).toBe("mowing_day");
  });

  it("today's past hours do not count, nor the hour that has begun", () => {
    const at = (now: string) => assess({ now })[0];
    expect(at("2026-03-10T07:00:00Z").bestWindow).toMatchObject({ from: 10 });
    expect(at("2026-03-10T07:01:00Z").bestWindow).toMatchObject({ from: 11 });
  });

  it("a day that has run out of hours", () => {
    // The last slot of the window is 17:00-18:00 (sunset 18:33).
    const left = (now: string) => assess({ now })[0];
    expect(left("2026-03-10T12:00:00Z").verdict).toBe("suitable"); // 15-18
    const two = left("2026-03-10T13:00:00Z"); // 16-18
    expect(two.verdict).toBe("risky");
    expect(levels(two)).toEqual([["short_window", "risk"]]);
    const one = left("2026-03-10T14:00:00Z"); // 17-18
    expect(one.verdict).toBe("unsuitable");
    expect(one.bestWindow).toBeNull();
    expect(levels(one)).toEqual([["short_window", "blocking"]]);
    const none = left("2026-03-10T17:00:00Z");
    expect(none.verdict).toBe("unsuitable");
    expect(levels(none)).toEqual([["short_window", "blocking"]]);
  });

  it("a summer window that is over says nothing while the other is ahead", () => {
    const base = { t: 26, rh: 40 };
    // 13:00 local: the afternoon is wet.
    const now = "2026-06-15T10:00:00Z";
    const wet = assess({ now, base, at: on(0, (h) => (h >= 16 ? { p: 1 } : {})) })[0];
    expect(wet.verdict).toBe("unsuitable");
    expect(codes(wet)).toEqual(["rain", "wet_vegetation"]);
    const dry = assess({ now, base })[0];
    expect(dry.verdict).toBe("suitable");
    expect(dry.bestWindow).toEqual({ window: "scan_summer_pm", from: 16, to: 19 });
  });
});

describe("hours to a day", () => {
  // March windows: scan 08:00-18:00, mowing 07:00-18:00.
  it("a fair day is suitable without reasons", () => {
    const [today, tomorrow] = assess();
    for (const d of [today, tomorrow]) {
      expect(d.verdict).toBe("suitable");
      expect(d.confidence).toBe("high");
      expect(d.reasons).toEqual([]);
      expect(d.mud).toEqual({ m: 0, verdict: "suitable" });
    }
    expect(tomorrow.bestWindow).toEqual({ window: "scan_day", from: 8, to: 18 });
  });

  // Blocks every hour but [from, to) of tomorrow with wind.
  const only = (from: number, to: number, w = 20) =>
    on(1, (h) => (h >= from && h < to ? {} : { w }));
  const tomorrow = (o: Options) => assess(o)[1];

  it("scan: 3 ok hours suitable, 2 usable risky, less unsuitable", () => {
    expect(tomorrow({ at: only(9, 12) })).toMatchObject({
      verdict: "suitable",
      bestWindow: { from: 9, to: 12 },
    });
    expect(tomorrow({ at: only(9, 11) })).toMatchObject({
      verdict: "risky",
      bestWindow: { from: 9, to: 11 },
    });
    expect(tomorrow({ at: only(9, 10) })).toMatchObject({
      verdict: "unsuitable",
      bestWindow: null,
    });
  });

  it("mowing: 4 ok hours suitable, 2 usable risky, less unsuitable", () => {
    const mow = (from: number, to: number) =>
      tomorrow({ activity: "mowing", at: only(from, to) }).verdict;
    expect(mow(9, 13)).toBe("suitable");
    expect(mow(9, 12)).toBe("risky");
    expect(mow(9, 11)).toBe("risky");
    expect(mow(9, 10)).toBe("unsuitable");
  });

  it("the hours must be in a row; risky hours join a usable run", () => {
    const gaps = tomorrow({ at: on(1, (h) => (h % 3 === 0 ? { w: 20 } : {})) });
    expect(gaps.verdict).toBe("risky");
    const single = tomorrow({ at: on(1, (h) => (h % 2 === 0 ? { w: 20 } : {})) });
    expect(single.verdict).toBe("unsuitable");
    const risky = tomorrow({ at: on(1, () => ({ w: 6 })) });
    expect(risky).toMatchObject({ verdict: "risky", bestWindow: { from: 8, to: 18 } });
    expect(levels(risky)).toEqual([["wind", "risk"]]);
  });

  it("the earliest of equal runs", () => {
    const d = tomorrow({ at: on(1, (h) => ([11, 15].includes(h) || h > 17 ? { w: 20 } : {})) });
    expect(d.bestWindow).toMatchObject({ from: 8, to: 11 });
  });

  it("the better of the two summer windows, with its own reasons", () => {
    const summer = (o: Options) => assess({ now: JUNE, base: { t: 28, rh: 40 }, ...o })[1];
    const hotAfternoon = summer({ at: on(1, (h) => (h >= 16 ? { t: 39 } : {})) });
    expect(hotAfternoon.verdict).toBe("suitable");
    expect(hotAfternoon.bestWindow?.window).toBe("scan_summer_am");
    expect(hotAfternoon.reasons).toEqual([]);
    const windyMorning = summer({
      at: on(1, (h) => (h < 12 ? { w: 9 } : h >= 16 ? { t: 36 } : {})),
    });
    expect(windyMorning.verdict).toBe("risky");
    expect(windyMorning.bestWindow?.window).toBe("scan_summer_pm");
    expect(levels(windyMorning)).toEqual([["heat", "risk"]]);
    expect(windyMorning.reasons[0].values).toEqual({ t: 36 });
  });

  it("the worst of hours, mud and caps", () => {
    const muddy = tomorrow({ rain: (o) => (o === -1 ? 25 : 0) });
    expect(muddy.verdict).toBe("unsuitable");
    expect(levels(muddy)).toEqual([["mud", "blocking"]]);
    expect(muddy.reasons[0].values).toEqual({ m: 20, threshold: 10 });
    expect(muddy.mud).toEqual({ m: 20, verdict: "unsuitable" });
    const walk = tomorrow({ mudClass: "walk", rain: (o) => (o === -1 ? 25 : 0) });
    expect(walk.verdict).toBe("risky");
    expect(levels(walk)).toEqual([["mud", "risk"]]);
    expect(walk.bestWindow).toMatchObject({ from: 8, to: 18 });
  });

  it("reasons: what makes the day unsuitable first, then the screen order", () => {
    const d = tomorrow({
      rain: (o) => (o === -1 ? 8 : 0), // M = 6.4: risky
      at: on(1, () => ({ w: 9, t: 36, fog: 30 })),
    });
    expect(levels(d)).toEqual([
      ["wind", "blocking"],
      ["mud", "risk"],
      ["fog", "risk"],
      ["heat", "risk"],
    ]);
    expect(d.reasons[0].values.kmh).toBeCloseTo(32.4, 6);
    // A blocked hour of a day that is only risky does not block the day.
    const risky = tomorrow({ at: only(9, 11) });
    expect(levels(risky)).toEqual([["wind", "risk"]]);
  });

  it("rain in working hours, six-hour steps counted once", () => {
    const hourly = tomorrow({ at: on(1, (h) => (h >= 8 && h < 18 ? { p: 0.2 } : {})) });
    expect(hourly.verdict).toBe("unsuitable");
    expect(hourly.reasons[0]).toEqual({ code: "rain", level: "blocking", values: { mm: 2 } });
    const step = assess({ at: on(4, (h) => (h === 9 ? { p: 3 } : {})) })[4];
    expect(step.reasons[0]).toMatchObject({ code: "rain", values: { mm: 3 } });
  });

  it("frost names the hour it lifts", () => {
    const frost = (o: Options) => assess({ now: MARCH, ...o })[1];
    const morning = frost({ at: on(1, (h) => (h >= 4 && h < 10 ? { t: 1 } : { t: 8 })) });
    // Ok from 10:00 to 18:00.
    expect(morning.verdict).toBe("suitable");
    const late = frost({ at: on(1, (h) => (h >= 4 && h < 16 ? { t: 0 } : { t: 8 })) });
    expect(late.verdict).toBe("risky");
    expect(late.reasons).toEqual([{ code: "frost", level: "risk", values: { hour: 16 } }]);
    const allDay = frost({ at: on(1, () => ({ t: 0 })) });
    expect(allDay.verdict).toBe("unsuitable");
    expect(allDay.reasons[0]).toEqual({ code: "frost", level: "blocking", values: { hour: null } });
    // The thaw may come after the window.
    const evening = frost({ at: on(1, (h) => (h < 19 ? { t: 0 } : { t: 8 })) });
    expect(evening.reasons[0].values).toEqual({ hour: 19 });
    // Frost later in the day has no such hour.
    const afternoon = frost({
      at: on(1, (h) => (h === 9 || h === 12 ? { t: 0 } : h % 2 ? { w: 20 } : {})),
    });
    expect(afternoon.reasons.find((r) => r.code === "frost")?.values).toEqual({ hour: null });
  });
});

describe("dry grass", () => {
  // The June morning of 9.5: ok at 07:00, risky at 08:00, blocked from 09:00.
  const juneMorning = (s: Slot): Partial<Values> => {
    if (s.hour <= 7) return { t: 22, rh: 50 };
    if (s.hour === 8) return { t: 24, rh: 40 };
    return { t: 26, rh: 35 };
  };
  const mow = (o: Options = {}) => assess({ activity: "mowing", now: JUNE, ...o });

  it("a dry June day has no four hours", () => {
    const d = mow({ at: juneMorning })[1];
    expect(d.verdict).toBe("risky");
    expect(d.bestWindow).toEqual({ window: "mowing_summer_am", from: 6, to: 9 });
    expect(levels(d)).toEqual([
      ["dry_grass_fire", "risk"],
      ["fire_watch", "info"],
    ]);
    expect(d.reasons[0].values).toEqual({ hour: 8 });
  });

  it("blocks a hot dry day", () => {
    const d = mow({ base: { t: 29, rh: 20 } })[1];
    expect(d.verdict).toBe("unsuitable");
    expect(levels(d)[0]).toEqual(["dry_grass_fire", "blocking"]);
  });

  it("fire_watch also on a suitable day, and not when the grass is wet", () => {
    const calm = mow({ base: { t: 20, rh: 60 } })[1];
    expect(calm.verdict).toBe("suitable");
    expect(levels(calm)).toEqual([["fire_watch", "info"]]);
    const wet = mow({ base: { t: 29, rh: 20 }, at: on(0, (h) => (h === 12 ? { p: 4 } : {})) })[1];
    expect(codes(wet)).not.toContain("dry_grass_fire");
    expect(codes(wet)).not.toContain("fire_watch");
  });

  it("is not a scan rule, nor one of green grass", () => {
    expect(codes(assess({ now: JUNE, base: { t: 29, rh: 20 } })[1])).toEqual([]);
    const april = mow({ now: "2026-04-15T00:00:00Z", base: { t: 25, rh: 20 } })[1];
    expect(april.verdict).toBe("suitable");
    expect(april.reasons).toEqual([]);
  });

  it("in May it follows the last ten days' rain", () => {
    const may = (rain: CellOptions["rain"]) =>
      codes(mow({ now: "2026-05-15T00:00:00Z", base: { t: 25, rh: 20 }, rain })[1]);
    expect(may(() => 0)).toContain("dry_grass_fire");
    expect(may((o) => (o === -8 ? 10 : 0))).not.toContain("dry_grass_fire");
    expect(may((o) => (o === -8 ? 10 : o === -5 ? null : 0))).toContain("dry_grass_fire");
  });
});

describe("age and distance", () => {
  it("confidence: hourly high, six-hourly medium with a note, day 6-9 low", () => {
    const days = assess({ hourlyHours: 48 });
    expect(days.map((d) => d.confidence)).toEqual([
      "high",
      "high",
      "medium",
      "medium",
      "medium",
      "medium",
      "low",
      "low",
      "low",
      "low",
    ]);
    expect(levels(days[2])).toEqual([["coarse_steps", "info"]]);
    expect(days[5].verdict).toBe("suitable");
    expect(levels(days[5])).toEqual([["coarse_steps", "info"]]);
    expect(days[6].verdict).toBe("risky");
    expect(levels(days[6])).toEqual([["trend_only", "risk"]]);
    expect(days[9].verdict).toBe("risky");
  });

  it("day 6-9 can be unsuitable", () => {
    const d = assess({ at: on(7, () => ({ p: 10 })) })[7];
    expect(d.verdict).toBe("unsuitable");
    expect(d.confidence).toBe("low");
    expect(levels(d)).toContainEqual(["rain", "blocking"]);
    expect(codes(d)).toContain("trend_only");
  });

  it("stale after 24 hours, missing after 48", () => {
    const at = (issuedHoursAgo: number) => assess({ issuedHoursAgo })[1];
    expect(at(24).verdict).toBe("suitable");
    const stale = at(24.5);
    expect(stale.verdict).toBe("risky");
    expect(stale.reasons).toEqual([
      { code: "forecast_stale", level: "risk", values: { ageHours: 24 } },
    ]);
    expect(at(48).verdict).toBe("risky");
    expect(at(48).reasons[0].values).toEqual({ ageHours: 48 });
    const missing = assess({ issuedHoursAgo: 48.1 });
    for (const d of missing) {
      expect(d).toMatchObject({ verdict: null, confidence: null, bestWindow: null, mud: null });
      expect(levels(d)).toEqual([["forecast_missing", "info"]]);
    }
  });

  it("no place, no cell, no run: no forecast", () => {
    const cell = makeCell({ now: MARCH });
    const input = { ...PLACE, activity: "scan", mudClass: "wheeled", now: MARCH, cell } as const;
    for (const missing of [
      { ...input, cell: null },
      { ...input, lat: null },
      { ...input, lon: null },
      { ...input, cell: { ...cell, steps: [] } },
      { ...input, cell: { ...cell, issued_at: null } },
    ]) {
      const days = assessDays(missing);
      expect(days).toHaveLength(10);
      expect(days.every((d) => d.verdict === null)).toBe(true);
    }
  });

  it("a window hour without a forecast: no verdict, never unsuitable", () => {
    const days = assess({ lastOffset: 4 });
    expect(days[4].verdict).toBe("suitable");
    expect(days.slice(5).map((d) => d.verdict)).toEqual([null, null, null, null, null]);
    // One hour missing in the middle of tomorrow's window.
    const cell = makeCell({ now: MARCH });
    const hole = toHour("2026-03-11T09:00:00Z");
    const steps = cell.steps.filter((s) => toHour(s.at) !== hole);
    const [, d] = assessDays({
      ...PLACE,
      activity: "scan",
      mudClass: "walk",
      now: MARCH,
      cell: { ...cell, steps },
    });
    expect(d.verdict).toBeNull();
    expect(codes(d)).toEqual(["forecast_missing"]);
  });

  it("an unknown summer afternoon does not hide a good morning, nor prove a bad day", () => {
    const summer = (w: number) => {
      const cell = makeCell({ now: JUNE, base: { t: 28, rh: 40, w } });
      const cut = toHour("2026-06-16T12:00:00Z");
      const steps = cell.steps.filter((s) => toHour(s.at) < cut);
      return assessDays({
        ...PLACE,
        activity: "scan",
        mudClass: "walk",
        now: JUNE,
        cell: { ...cell, steps },
      })[1];
    };
    expect(summer(2).verdict).toBe("suitable");
    expect(summer(9).verdict).toBeNull();
  });

  it("never throws on sparse data", () => {
    for (const now of [MARCH, JUNE, "2026-12-31T20:30:00Z"])
      for (const activity of ["scan", "mowing"] as const)
        expect(
          assess({
            now,
            activity,
            recent: null,
            rain: () => null,
            hourlyHours: 0,
            lastOffset: 1,
          }),
        ).toHaveLength(10);
  });
});

describe("day 6-9 is never suitable", () => {
  const WEATHER: Partial<Values>[] = [
    { t: 18, rh: 50, w: 0, p: 0 },
    { t: 18, rh: 50, w: 0, p: 0, fog: 0, tn: 15, tx: 25 },
    { t: 10, rh: 20, w: 3, p: 0 },
    { t: 25, rh: 70, w: 5, p: 0 },
    { t: 33, rh: 30, w: 2, p: 0 },
    { t: 4, rh: 95, w: 1, p: 0.1 },
    { t: -3, rh: 80, w: 6, p: 2 },
  ];
  it("whatever the month, weather, resolution, age, time of day, activity and carrier", () => {
    const seen = new Set<string>();
    let best = 0;
    for (let month = 1; month <= 12; month++)
      for (const clock of ["00:00", "12:00", "20:59"])
        for (const base of WEATHER)
          for (const hourlyHours of [0, 60, 300])
            for (const issuedHoursAgo of [0, 25])
              for (const [activity, mudClass] of [
                ["scan", "wheeled"],
                ["scan", "walk"],
                ["mowing", "wheeled"],
              ] as const) {
                const now = `2026-${String(month).padStart(2, "0")}-12T${clock}:00Z`;
                const days = assess({
                  now,
                  base,
                  hourlyHours,
                  issuedHoursAgo,
                  activity,
                  mudClass,
                  lastOffset: 10,
                });
                for (const d of days) {
                  seen.add(`${d.offset >= 6} ${d.verdict}`);
                  if (d.offset < 6) {
                    if (d.verdict === "suitable") best++;
                    continue;
                  }
                  if (d.verdict === "suitable" || d.verdict === null)
                    throw new Error(`${now} ${activity} day ${d.offset}: ${d.verdict}`);
                  if (d.confidence !== "low" || !codes(d).includes("trend_only"))
                    throw new Error(`${now} ${activity} day ${d.offset}: ${d.confidence}`);
                }
              }
    // The sweep is not trivially bad weather.
    expect(best).toBeGreaterThan(1000);
    expect(seen).toContain("true risky");
    expect(seen).toContain("true unsuitable");
  }, 60_000);
});

it("only known codes, each once per day", () => {
  const all = new Set<ReasonCode>();
  for (const base of [{ p: 1 }, { t: 0 }, { t: 40, rh: 10, w: 9 }, { fog: 60, rh: 95 }])
    for (const now of [MARCH, JUNE])
      for (const activity of ["scan", "mowing"] as const)
        for (const d of assess({ now, activity, base, issuedHoursAgo: 30 })) {
          expect(new Set(codes(d)).size).toBe(codes(d).length);
          codes(d).forEach((c) => all.add(c));
        }
  expect(all.size).toBeGreaterThan(9);
});
