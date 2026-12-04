import { describe, expect, it } from "vitest";
import {
  makeCell,
  PLACE,
  type CellOptions,
  type Slot,
  type Values,
} from "../../../tests/workability-forecast";
import { sprayDispatchCheck } from "./dispatch";
import { assessDays } from "./engine";
import { PARAMS } from "./params";
import { deltaT } from "./rules";
import type { Activity, DayAssessment } from "./types";
import { workWindows } from "./windows";
import { parseDay } from "./time";

// workability-v2: spraying and tillage (docs/uzman-ajan-onerileri.md §11).
// scan and mowing are untouched (engine.test.ts holds them).

const MARCH = "2026-03-10T03:00:00Z";
const JUNE = "2026-06-15T00:00:00Z";

function assess(activity: Activity, o: Partial<CellOptions> = {}) {
  const now = o.now ?? MARCH;
  return assessDays({
    ...PLACE,
    activity,
    mudClass: "wheeled",
    now,
    cell: makeCell({ now, ...o }),
  });
}
const codes = (d: DayAssessment) => d.reasons.map((r) => r.code);
const on =
  (offset: number, pick: (hour: number) => Partial<Values> | undefined) =>
  (s: Slot): Partial<Values> | undefined =>
    s.offset === offset ? pick(s.hour) : undefined;

describe("windows", () => {
  it("spraying: summer morning and evening, else the day", () => {
    const summer = workWindows("spraying", parseDay("2026-06-16"), PLACE.lat, PLACE.lon);
    expect(summer.map((w) => w.key)).toEqual(["spraying_summer_am", "spraying_summer_pm"]);
    const march = workWindows("spraying", parseDay("2026-03-11"), PLACE.lat, PLACE.lon);
    expect(march.map((w) => w.key)).toEqual(["spraying_day"]);
  });
  it("tillage: the summer morning, else the day", () => {
    expect(workWindows("tillage", parseDay("2026-07-01"), PLACE.lat, PLACE.lon)[0].key).toBe(
      "tillage_summer_am",
    );
    expect(workWindows("tillage", parseDay("2026-03-11"), PLACE.lat, PLACE.lon)[0].key).toBe(
      "tillage_day",
    );
  });
});

describe("spraying", () => {
  it("a mild calm-free day is suitable", () => {
    expect(assess("spraying", { base: { w: 2 } })[1].verdict).toBe("suitable");
  });

  it("wind of 3 m/s is risky, 4 m/s blocks (mowing still fine)", () => {
    expect(assess("spraying", { base: { w: 3.2 } })[1].verdict).toBe("risky");
    const windy = assess("spraying", { base: { w: 4.5 } })[1];
    expect(windy.verdict).toBe("unsuitable");
    expect(codes(windy)).toContain("wind");
    expect(assess("mowing", { base: { w: 4.5 } })[1].verdict).toBe("suitable");
  });

  it("heat of 27 °C is risky, 32 °C blocks", () => {
    expect(codes(assess("spraying", { base: { t: 28, rh: 70 } })[1])).toContain("heat");
    expect(assess("spraying", { base: { t: 33, rh: 70 } })[1].verdict).toBe("unsuitable");
  });

  it("dry air: ΔT above 8 is risky, above 10 blocks", () => {
    expect(deltaT(20, 50)).toBeGreaterThan(5);
    expect(deltaT(20, 50)).toBeLessThan(8);
    const dry = assess("spraying", { base: { t: 24, rh: 20 } })[1];
    expect(dry.verdict).toBe("unsuitable");
    expect(codes(dry)).toContain("dry_air");
    expect(dry.reasons.find((r) => r.code === "dry_air")?.values.dt).toBeGreaterThan(10);
  });

  it("cold below 5 °C is risky", () => {
    const d = assess("spraying", { base: { t: 4, rh: 70 } })[1];
    expect(codes(d)).toContain("cold");
    expect(d.verdict).toBe("risky");
  });

  it("calm air near sunrise and sunset is risky, not in the middle of the day", () => {
    // March: the long midday run is free of the rule.
    expect(assess("spraying", { base: { w: 0.5 } })[1].verdict).toBe("suitable");
    // June: the first morning hour is within 120 minutes of sunrise.
    const d = assess("spraying", {
      now: JUNE,
      base: { w: 0.5, t: 20, rh: 60 },
      at: on(1, (h) => (h >= 8 && h < 17 ? { w: 3.5 } : undefined)),
    })[1];
    expect(codes(d)).toContain("calm_inversion");
    expect(d.verdict).toBe("risky");
  });

  it("rain after the job: 1 mm in the next six hours blocks those hours", () => {
    const d = assess("spraying", {
      at: on(1, (h) => (h >= 10 && h <= 17 ? { p: 0.5 } : undefined)),
    })[1];
    expect(codes(d)).toContain("rain_after");
    const r = d.reasons.find((x) => x.code === "rain_after");
    expect(r?.values.hours).toBe(PARAMS.rainfast.hours);
  });

  it("uses the wheeled mud thresholds", () => {
    const wet = assess("spraying", { rain: (o) => (o === -1 ? 8 : 0) })[1];
    expect(wet.mud?.verdict).toBe("risky");
  });
});

describe("tillage", () => {
  it("has stricter mud thresholds: 3 risky, 6 unsuitable", () => {
    const d = assess("tillage", { rain: (o) => (o === -1 ? 8 : 0) })[1];
    expect(d.mud?.verdict).toBe("unsuitable");
    expect(assess("mowing", { rain: (o) => (o === -1 ? 8 : 0) })[1].mud?.verdict).toBe("risky");
  });
  it("wet leaves do not matter, wind as mowing", () => {
    expect(assess("tillage", { base: { rh: 95 } })[1].verdict).toBe("suitable");
    expect(assess("tillage", { base: { w: 9 } })[1].verdict).toBe("risky");
  });
  it("watches dry grass like mowing in summer", () => {
    const d = assess("tillage", { now: JUNE, base: { t: 29, rh: 15 } })[1];
    expect(codes(d)).toContain("fire_watch");
  });
});

describe("dispatch check (11.4)", () => {
  // 10 March, 09:00 local; the job 09:00-12:00.
  const now = "2026-03-10T06:00:00Z";
  const start = "2026-03-10T06:00:00Z";
  const end = "2026-03-10T09:00:00Z";
  const check = (o: Partial<CellOptions> = {}) =>
    sprayDispatchCheck(makeCell({ now, ...o }), now, start, end);

  it("sends on a mild morning", () => {
    expect(check()).toEqual({ ok: true, holds: [], notes: [] });
  });
  it("holds on wind: one hour of 4 m/s, or 3 m/s in the first hour", () => {
    expect(check({ at: on(0, (h) => (h === 11 ? { w: 4.2 } : undefined)) }).holds).toEqual([
      "wind",
    ]);
    expect(check({ at: on(0, (h) => (h === 9 ? { w: 3.1 } : undefined)) }).holds).toEqual(["wind"]);
    expect(check({ at: on(0, (h) => (h === 10 ? { w: 3.1 } : undefined)) }).ok).toBe(true);
  });
  it("holds on rain during the job and after it; a little after is a note", () => {
    expect(check({ at: on(0, (h) => (h === 10 ? { p: 0.3 } : undefined)) }).holds).toContain(
      "rain",
    );
    expect(check({ at: on(0, (h) => (h === 13 ? { p: 1.2 } : undefined)) }).holds).toEqual([
      "rain_after",
    ]);
    expect(check({ at: on(0, (h) => (h === 13 ? { p: 0.3 } : undefined)) })).toEqual({
      ok: true,
      holds: [],
      notes: ["rain_after"],
    });
  });
  it("holds on wet leaves and on a stale or missing forecast", () => {
    expect(check({ base: { rh: 92 } }).holds).toContain("wet_vegetation");
    expect(check({ issuedHoursAgo: 13 }).holds).toEqual(["forecast_missing"]);
    expect(sprayDispatchCheck(null, now, start, end).holds).toEqual(["forecast_missing"]);
  });
});
