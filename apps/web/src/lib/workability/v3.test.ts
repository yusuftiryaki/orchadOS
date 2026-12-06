import { describe, expect, it } from "vitest";
import {
  makeCell,
  PLACE,
  type CellOptions,
  type Slot,
  type Values,
} from "../../../tests/workability-forecast";
import { aggregateHours, sprayNeed } from "./aggregate";
import { lightDispatchCheck, sprayDispatchCheck } from "./dispatch";
import { assessDays } from "./engine";
import {
  calmDay,
  dewNight,
  dewNightAt,
  eveningFrost,
  frostAfter,
  isNight,
  nightInversion,
} from "./night";
import { PARAMS_V3, WORKABILITY_VERSION_V3 } from "./params";
import { frostBlocked, type HourResult } from "./rules";
import { Series } from "./series";
import { hourSlots } from "./slots";
import { sunTimes } from "./sun";
import { dayOfHour, dayStart, parseDay, toHour } from "./time";
import type { DayAssessment, ParcelFlags } from "./types";
import { robotWindow } from "./windows";

// workability-v3: robots 07:00-24:00 (docs/uzman-ajan-onerileri.md §14).
// v1 and v2 tests (engine.test.ts, rules.test.ts, v2.test.ts) are unchanged.

type Robot = "mowing" | "spraying" | "tillage";

const JUNE = "2026-06-15T00:00:00Z"; // 03:00 local; tomorrow is 16 June
const MARCH = "2026-03-10T03:00:00Z";
const APRIL = "2026-04-14T03:00:00Z";
const DECEMBER = "2026-12-09T03:00:00Z";

function assess(
  activity: Robot,
  o: Partial<CellOptions> = {},
  extra: { flags?: ParcelFlags; sprayHours?: number } = {},
) {
  const now = o.now ?? JUNE;
  return assessDays({
    ...PLACE,
    activity,
    mudClass: "wheeled",
    now,
    cell: makeCell({ now, ...o }),
    version: WORKABILITY_VERSION_V3,
    ...extra,
  });
}
const on =
  (offset: number, pick: (hour: number) => Partial<Values> | undefined) =>
  (s: Slot): Partial<Values> | undefined =>
    s.offset === offset ? pick(s.hour) : undefined;
const codes = (d: DayAssessment) => d.reasons.map((r) => r.code);
// "2026-06-16T04:00:00Z" -> 7 (local hour).
const local = (iso: string) => (new Date(iso).getUTCHours() + 3) % 24 || 24;
const spans = (d: DayAssessment) =>
  (d.slots ?? []).map((s) => `${local(s.start)}-${local(s.end)} ${s.cls}`);

const day = (s: string) => parseDay(s);
const sunOf = (s: string) => sunTimes(day(s), PLACE.lat, PLACE.lon);
const at = (s: string, hour: number) => dayStart(day(s)) + hour;

describe("windows (14.1)", () => {
  const hours = (a: Robot, d: string) =>
    robotWindow(a, day(d), PLACE.lat, PLACE.lon).hours.map((h) => h - dayStart(day(d)));

  it("June: 07:00 (later than sunrise + 30), no midday break", () => {
    // Night mowing is on (14.3): mowing runs to 24:00 like tillage.
    expect(hours("mowing", "2026-06-16")).toEqual([
      7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23,
    ]);
    expect(hours("spraying", "2026-06-16")[0]).toBe(7);
    expect(hours("spraying", "2026-06-16").at(-1)).toBe(22);
    expect(hours("tillage", "2026-06-16")).toEqual([
      7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23,
    ]);
  });

  it("December: sunrise + 30 is later than 07:00; mowing ends at 24:00; tillage keeps 07:00", () => {
    const sun = sunOf("2026-12-10");
    expect((sun.sunrise - dayStart(day("2026-12-10"))) * 60).toBeGreaterThan(7 * 60 + 15);
    expect(hours("mowing", "2026-12-10")[0]).toBe(8);
    expect(hours("mowing", "2026-12-10").at(-1)).toBe(23);
    expect(hours("spraying", "2026-12-10")[0]).toBe(8);
    expect(hours("tillage", "2026-12-10")[0]).toBe(7);
    expect(hours("tillage", "2026-12-10").at(-1)).toBe(23);
  });

  it("v1 and v2 keep their windows", () => {
    const v1 = assessDays({
      ...PLACE,
      activity: "mowing",
      mudClass: "wheeled",
      now: JUNE,
      cell: makeCell({ now: JUNE }),
    });
    expect(v1[1].bestWindow?.window).toBe("mowing_summer_am");
    expect(v1[1].slots).toBeUndefined();
    const v3 = assess("mowing")[1];
    expect(v3.bestWindow).toMatchObject({ window: "mowing_robot", from: 7, to: 24 });
    expect(v3.sunset).toMatch(/^2026-06-16T1[67]:\d\d:\d\dZ$/);
  });

  it("scan stays v1 even when v3 is asked for", () => {
    const scan = assessDays({
      ...PLACE,
      activity: "scan",
      mudClass: "wheeled",
      now: JUNE,
      cell: makeCell({ now: JUNE }),
      version: WORKABILITY_VERSION_V3,
    });
    expect(scan[1].slots).toBeUndefined();
    expect(scan[1].bestWindow?.window).toBe("scan_summer_am");
  });
});

describe("hour rules (night.ts)", () => {
  const W = (o: Partial<{ t: number; rh: number; w: number; cloud: number | null }>) => ({
    t: 10,
    rh: 60,
    w: 3,
    cloud: 50,
    ...o,
  });

  it("dew_night: 85 %, or 80 % clear and calm; blocked only for mowing at 95 %", () => {
    expect(dewNightAt(W({ rh: 85 }), "spraying")).toBe("risky");
    expect(dewNightAt(W({ rh: 84 }), "spraying")).toBe("ok");
    expect(dewNightAt(W({ rh: 80, cloud: 20, w: 1.5 }), "spraying")).toBe("risky");
    expect(dewNightAt(W({ rh: 80, cloud: 40, w: 1.5 }), "spraying")).toBe("ok");
    expect(dewNightAt(W({ rh: 80, cloud: 20, w: 2 }), "spraying")).toBe("ok");
    expect(dewNightAt(W({ rh: 95 }), "mowing")).toBe("blocked");
    expect(dewNightAt(W({ rh: 95 }), "spraying")).toBe("risky");
    expect(dewNightAt(W({ rh: 99 }), "tillage")).toBe("ok");
  });

  it("dew_night: missing cloud is a clear sky", () => {
    expect(dewNightAt(W({ rh: 81, cloud: null, w: 1 }), "spraying")).toBe("risky");
  });

  it("dew_night: night hours only, and the latch until 24:00", () => {
    const now = "2026-06-16T00:00:00Z";
    const d = "2026-06-16";
    const cell = makeCell({
      now,
      at: on(0, (h) =>
        h === 21 ? { rh: 90 } : h === 12 ? { rh: 95 } : h === 4 ? { rh: 88 } : undefined,
      ),
    });
    const series = new Series(cell, dayOfHour(toHour(now)));
    const sun = sunOf(d);
    expect(dewNight(series, at(d, 12), sun, "spraying")).toBe("ok");
    expect(dewNight(series, at(d, 21), sun, "spraying")).toBe("risky");
    expect(dewNight(series, at(d, 22), sun, "spraying")).toBe("risky");
    expect(dewNight(series, at(d, 23), sun, "spraying")).toBe("risky");
    expect(dewNight(series, at(d, 20), sun, "spraying")).toBe("ok");
    // Before sunrise: the hour's own value, no latch.
    expect(dewNight(series, at(d, 4), sun, "spraying")).toBe("risky");
    expect(dewNight(series, at(d, 3), sun, "spraying")).toBe("ok");
  });

  it("dew_night: the latch reads past night hours from the recent series", () => {
    // 21:30 local; the run starts at 21:00, 20:00 is only in the recent hours.
    const now = "2026-06-16T18:30:00Z";
    const d = "2026-06-16";
    const sun = sunOf(d);
    const cell = (rh: number) =>
      makeCell({ now, recent: (s) => (s.offset === 0 && s.hour === 20 ? { rh } : {}) });
    const series = (rh: number) => new Series(cell(rh), dayOfHour(toHour(now)));
    expect(series(90).hour(at(d, 20))).toBeNull();
    expect(dewNight(series(90), at(d, 22), sun, "spraying")).toBe("risky");
    expect(dewNight(series(84), at(d, 22), sun, "spraying")).toBe("ok");
  });

  it("night_inversion: clear and w < 3, or w < 1.5, blocks; overcast 1.5-3 is risky", () => {
    const d = "2026-06-16";
    const sun = sunOf(d);
    const night = at(d, 21);
    expect(isNight(night, sun)).toBe(true);
    expect(nightInversion(W({ cloud: 50, w: 2.5 }), night, sun)).toBe("blocked");
    expect(nightInversion(W({ cloud: 80, w: 2 }), night, sun)).toBe("risky");
    expect(nightInversion(W({ cloud: 80, w: 1.2 }), night, sun)).toBe("blocked");
    expect(nightInversion(W({ cloud: 20, w: 3 }), night, sun)).toBe("ok");
    expect(nightInversion(W({ cloud: null, w: 2.5 }), night, sun)).toBe("blocked");
    expect(nightInversion(W({ cloud: 0, w: 0.5 }), at(d, 12), sun)).toBe("ok");
  });

  it("calm stays on the day side of sunrise and sunset only", () => {
    const d = "2026-06-16";
    const sun = sunOf(d);
    expect(calmDay(W({ w: 1 }), at(d, 18), sun)).toBe("risky");
    expect(calmDay(W({ w: 1 }), at(d, 6), sun)).toBe("risky");
    expect(calmDay(W({ w: 1 }), at(d, 13), sun)).toBe("ok");
    expect(calmDay(W({ w: 1 }), at(d, 21), sun)).toBe("ok");
  });

  it("evening_frost: clear and calm evening at 3 °C, mowing and spraying", () => {
    const d = "2026-12-10";
    const sun = sunOf(d);
    const cold = W({ t: 3, cloud: 10, w: 1 });
    expect(eveningFrost(cold, at(d, 17), sun, "spraying")).toBe("risky");
    expect(eveningFrost(cold, at(d, 15), sun, "mowing")).toBe("risky");
    expect(eveningFrost(cold, at(d, 10), sun, "mowing")).toBe("ok");
    expect(eveningFrost({ ...cold, cloud: 50 }, at(d, 17), sun, "spraying")).toBe("ok");
    expect(eveningFrost({ ...cold, w: 2 }, at(d, 17), sun, "spraying")).toBe("ok");
    expect(eveningFrost({ ...cold, t: 3.5 }, at(d, 17), sun, "spraying")).toBe("ok");
    expect(eveningFrost({ ...cold, cloud: null }, at(d, 17), sun, "spraying")).toBe("risky");
    expect(eveningFrost(cold, at(d, 17), sun, "tillage")).toBe("ok");
  });

  it("frost_after: March-May, 0 °C in the 12 hours after", () => {
    const now = "2026-04-14T21:00:00Z"; // 15 April 00:00 local
    const cell = makeCell({ now, at: on(0, (h) => (h === 22 ? { t: -0.5 } : undefined)) });
    const series = new Series(cell, dayOfHour(toHour(now)) - 1);
    const d = "2026-04-15";
    expect(frostAfter(series, at(d, 10), day(d))).toBe("risky");
    expect(frostAfter(series, at(d, 9), day(d))).toBe("ok");
    expect(frostAfter(series, at(d, 22), day(d))).toBe("ok");
    const june = "2026-06-14T21:00:00Z";
    const warm = new Series(
      makeCell({ now: june, at: on(0, (h) => (h === 22 ? { t: -0.5 } : undefined)) }),
      dayOfHour(toHour(june)),
    );
    expect(frostAfter(warm, at("2026-06-15", 12), day("2026-06-15"))).toBe("ok");
  });

  it("night frost counts from the previous sunset, not 18:00", () => {
    const now = "2026-12-09T12:00:00Z"; // 15:00 local, 9 December
    const cell = makeCell({
      now,
      base: { t: 2.5 },
      at: on(0, (h) => (h === 17 ? { t: 1.5 } : undefined)),
    });
    const series = new Series(cell, dayOfHour(toHour(now)));
    const d = "2026-12-10";
    const prevSunset = sunOf("2026-12-09").sunset;
    expect(frostBlocked(series, at(d, 8), day(d))).toBe(false);
    expect(frostBlocked(series, at(d, 8), day(d), prevSunset)).toBe(true);
  });
});

describe("days and slots", () => {
  it("a mild June day: one ok slot 07:00 to 24:00 for mowing (night mowing on)", () => {
    const d = assess("mowing")[1];
    expect(d.verdict).toBe("suitable");
    expect(spans(d)).toEqual(["7-24 ok"]);
    expect(d.slots?.[0]).toEqual({
      start: "2026-06-16T04:00:00Z",
      end: "2026-06-16T21:00:00Z",
      cls: "ok",
      codes: [],
    });
  });

  it("night mowing: the night rules decide its hours (dew at 95 % closes them)", () => {
    const d = assess("mowing", { at: on(1, (h) => (h >= 21 ? { rh: 96 } : undefined)) })[1];
    expect(spans(d)).toEqual(["7-21 ok"]);
    const damp = assess("mowing", { at: on(1, (h) => (h >= 21 ? { rh: 88 } : undefined)) })[1];
    expect(spans(damp)).toEqual(["7-21 ok", "21-24 risky"]);
    expect(damp.slots!.at(-1)!.codes).toEqual(["dew_night"]);
  });

  it("daytime dew on grass (90 %) makes mowing hours risky", () => {
    const d = assess("mowing", { at: on(1, (h) => (h < 9 ? { rh: 92 } : undefined)) })[1];
    expect(spans(d)).toEqual(["7-9 risky", "9-24 ok"]);
    expect(d.slots?.[0].codes).toEqual(["wet_vegetation"]);
    expect(d.verdict).toBe("suitable");
  });

  it("divisible: 3 scattered ok hours are suitable, 2 risky, 1 unsuitable", () => {
    const only = (ok: number[]) =>
      assess("mowing", { at: on(1, (h) => (ok.includes(h) ? undefined : { w: 11 })) })[1];
    const three = only([8, 11, 14]);
    expect(three.verdict).toBe("suitable");
    expect(spans(three)).toEqual(["8-9 ok", "11-12 ok", "14-15 ok"]);
    expect(only([8, 14]).verdict).toBe("risky");
    const one = only([8]);
    expect(one.verdict).toBe("unsuitable");
    expect(one.slots).toEqual([]);
    expect(codes(one)).toContain("wind");
  });

  it("divisible: ok and risky hours add up to risky", () => {
    const d = assess("tillage", {
      at: on(1, (h) => (h === 8 ? undefined : h === 9 ? { w: 8.5 } : { w: 11 })),
    })[1];
    expect(spans(d)).toEqual(["8-9 ok", "9-10 risky"]);
    expect(d.verdict).toBe("risky");
  });

  it("spraying is contiguous: ceil(D) ok hours in a row", () => {
    const ok = (h: number) => h >= 9 && h < 12;
    const o = { at: on(1, (h) => (ok(h) ? undefined : { w: 5 })) };
    const three = assess("spraying", o)[1];
    expect(three.verdict).toBe("suitable");
    expect(spans(three)).toEqual(["9-12 ok"]);
    // A longer job: the day is risky, the ok run is given as it is (the
    // planner checks ceil(D) per request).
    const long = assess("spraying", o, { sprayHours: 3.5 })[1];
    expect(long.verdict).toBe("risky");
    expect(long.slots).toEqual([
      { start: "2026-06-16T06:00:00Z", end: "2026-06-16T09:00:00Z", cls: "ok", codes: [] },
    ]);
    expect(codes(long)).toContain("short_window");
    // Scattered ok hours do not add up for spraying.
    const scattered = assess("spraying", {
      at: on(1, (h) => ([8, 10, 12].includes(h) ? undefined : { w: 5 })),
    })[1];
    expect(scattered.verdict).toBe("unsuitable");
    expect(scattered.slots).toEqual([]);
  });

  it("spraying: two ok-or-risky hours in a row are risky", () => {
    const d = assess("spraying", {
      at: on(1, (h) => (h === 9 ? { w: 3.2 } : h === 10 ? undefined : { w: 5 })),
    })[1];
    expect(d.verdict).toBe("risky");
    expect(spans(d)).toEqual(["9-10 risky", "10-11 ok"]);
    expect(d.slots?.[0].codes).toEqual(["wind"]);
    expect(codes(d)).toContain("short_window");
  });

  it("spraying: the clear calm night is blocked (night_inversion); no slot after 23:00", () => {
    const calm = assess("spraying")[1];
    expect(calm.verdict).toBe("suitable");
    const end = local(calm.slots!.at(-1)!.end);
    expect(end).toBeLessThanOrEqual(21);
    const overcast = assess("spraying", {
      at: on(1, (h) => (h >= 20 ? { cloud: 90, w: 3.5 } : undefined)),
    })[1];
    const last = overcast.slots!.at(-1)!;
    expect(local(last.end)).toBe(23);
    expect(last.cls).toBe("risky");
    expect(last.codes).toContain("wind");
  });

  it("missing cloud is a clear sky: the overcast-only risky night becomes blocked", () => {
    const night = (cloud: number | null) =>
      assess("spraying", {
        at: on(1, (h) => (h >= 21 ? { cloud, w: 2.5 } : { w: 3.5, cloud: 90 })),
      })[1];
    expect(night(80).slots!.at(-1)).toMatchObject({ cls: "risky" });
    expect(night(80).slots!.at(-1)!.codes).toContain("night_inversion");
    expect(local(night(80).slots!.at(-1)!.end)).toBe(23);
    expect(local(night(null).slots!.at(-1)!.end)).toBe(21);
  });

  it("night_spraying_blocked: no spraying after sunset", () => {
    const windy = { at: on(1, (h) => (h >= 20 ? { cloud: 90, w: 3.5 } : undefined)) };
    // Sunset ~19:52: the 19:00 hour reaches past it and is closed too.
    const flagged = assess("spraying", windy, { flags: { nightSprayingBlocked: true } })[1];
    expect(local(flagged.slots!.at(-1)!.end)).toBe(19);
    const free = assess("spraying", windy)[1];
    expect(local(free.slots!.at(-1)!.end)).toBe(23);
  });

  it("night_irrigated: no tillage or mowing after sunset", () => {
    expect(spans(assess("tillage")[1])).toEqual(["7-24 ok"]);
    const mowing = assess("mowing", {}, { flags: { nightIrrigated: true } })[1];
    expect(spans(mowing)).toEqual(["7-19 ok"]);
    const flagged = assess("tillage", {}, { flags: { nightIrrigated: true } })[1];
    expect(spans(flagged)).toEqual(["7-19 ok"]);
    const winter = assess("tillage", { now: DECEMBER }, { flags: { nightIrrigated: true } })[1];
    expect(spans(winter)).toEqual(["7-17 ok"]);
  });

  it("night_irrigated reason when it empties the day", () => {
    const d = assess(
      "tillage",
      { at: on(1, (h) => (h < 20 ? { w: 11 } : undefined)) },
      { flags: { nightIrrigated: true } },
    )[1];
    expect(d.verdict).toBe("unsuitable");
    expect(codes(d)).toEqual(expect.arrayContaining(["wind", "night_irrigated"]));
  });

  it("frost_after makes April spraying hours risky", () => {
    const d = assess("spraying", {
      now: APRIL,
      base: { w: 3.5, cloud: 90 },
      at: on(1, (h) => (h >= 22 || h < 6 ? { t: -1 } : undefined)),
    })[1];
    expect(d.slots!.some((s) => s.codes.includes("frost_after"))).toBe(true);
  });

  it("evening frost on a clear December evening (mowing)", () => {
    const d = assess("mowing", {
      now: DECEMBER,
      base: { w: 3, cloud: 90, t: 8 },
      at: on(1, (h) => (h >= 15 ? { t: 2.5, cloud: 10, w: 1 } : undefined)),
    })[1];
    expect(d.slots!.at(-1)).toMatchObject({ cls: "risky", codes: ["evening_frost"] });
    expect(local(d.slots!.at(-1)!.start)).toBe(15);
  });

  it("mud is an hour rule: rain at noon closes the afternoon for tillage", () => {
    const d = assess("tillage", {
      now: MARCH,
      at: on(1, (h) => (h === 12 ? { p: 8 } : undefined)),
    })[1];
    expect(d.verdict).toBe("suitable");
    expect(spans(d)[0]).toBe("7-12 ok");
    expect(d.slots!.every((s) => local(s.end) <= 12)).toBe(true);
    expect(d.mud?.verdict).toBe("unsuitable");
  });

  it("caps turn ok slots risky with their code", () => {
    const d = assess("mowing")[7];
    expect(d.verdict).toBe("risky");
    expect(d.slots!.length).toBeGreaterThan(0);
    expect(d.slots!.every((s) => s.cls === "risky" && s.codes.includes("trend_only"))).toBe(true);
  });

  it("a day the forecast does not cover has no verdict and no slots", () => {
    const d = assess("mowing", { lastOffset: 3 })[5];
    expect(d.verdict).toBeNull();
    expect(d.slots).toBeUndefined();
  });

  it("late today: too few hours left is short_window", () => {
    // 23:10 local: one hour left.
    const d = assess("mowing", { now: "2026-06-16T20:10:00Z" })[0];
    expect(d.verdict).toBe("unsuitable");
    expect(codes(d)).toEqual(["short_window"]);
  });
});

describe("aggregateHours", () => {
  const hour = (h: number, cls: HourResult["cls"], codes: HourResult["codes"] = {}) =>
    ({ hour: h, cls, codes, dryGrass: false, data: {} }) as unknown as HourResult;

  it("merges hours of one class and keeps the codes", () => {
    const a = aggregateHours(
      [
        hour(1, "ok"),
        hour(2, "ok"),
        hour(3, "risky", { wind: "risky" }),
        hour(4, "blocked"),
        hour(5, "ok"),
      ],
      "mowing",
      [],
    );
    expect(a.verdict).toBe("suitable");
    expect(a.runs.map((r) => [r.from, r.length, r.cls, [...r.codes]])).toEqual([
      [1, 2, "ok", []],
      [3, 1, "risky", ["wind"]],
      [5, 1, "ok", []],
    ]);
  });

  it("a gap between hours ends a slot", () => {
    const a = aggregateHours([hour(1, "ok"), hour(3, "ok")], "spraying", [], 2);
    expect(a.verdict).toBe("unsuitable");
  });

  it("D: ceil, unknown is 3", () => {
    expect(sprayNeed(undefined)).toBe(3);
    expect(sprayNeed(0)).toBe(3);
    expect(sprayNeed(2)).toBe(2);
    expect(sprayNeed(2.1)).toBe(3);
    expect(PARAMS_V3.slots.sprayRiskyHours).toBe(2);
  });

  it("caps keep a short spraying slot as risky", () => {
    const a = aggregateHours([hour(1, "ok")], "spraying", ["trend_only"], 1);
    expect(a.base).toBe("suitable");
    expect(a.verdict).toBe("risky");
    expect([...a.runs[0].codes]).toEqual(["trend_only"]);
  });
});

describe("hourSlots", () => {
  const now = JUNE;
  const cell = makeCell({ now, at: on(1, (h) => (h >= 20 ? { cloud: 90, w: 3.5 } : undefined)) });
  const forecast = {
    parcels: [
      { parcel_id: "p1", lat: PLACE.lat, lon: PLACE.lon, cell: "c" },
      { parcel_id: "p2", lat: PLACE.lat, lon: PLACE.lon, cell: "c", night_spraying_blocked: true },
      { parcel_id: "p3", lat: null, lon: null, cell: null },
    ],
    cells: { c: cell },
  };

  it("parcel -> day -> {verdict, slots}; parcels without a forecast are left out", () => {
    const out = hourSlots(forecast, now, "spraying", [{ id: "p1" }, { id: "p3" }, { id: "p9" }]);
    expect(Object.keys(out)).toEqual(["p1"]);
    expect(Object.keys(out.p1)).toHaveLength(10);
    expect(out.p1["2026-06-16"].verdict).toBe("suitable");
    expect(local(out.p1["2026-06-16"].slots.at(-1)!.end)).toBe(23);
  });

  it("reads the flags from the facts and from the payload", () => {
    const out = hourSlots(forecast, now, "spraying", [
      { id: "p1", nightSprayingBlocked: true },
      { id: "p2" },
    ]);
    expect(local(out.p1["2026-06-16"].slots.at(-1)!.end)).toBe(19);
    expect(local(out.p2["2026-06-16"].slots.at(-1)!.end)).toBe(19);
  });

  it("D per request: the longest of the parcel's requests", () => {
    const narrow = makeCell({ now, at: on(1, (h) => (h >= 9 && h < 13 ? undefined : { w: 5 })) });
    const f = { parcels: [forecast.parcels[0]], cells: { c: narrow } };
    const facts = [{ id: "p1", requestIds: ["r1", "r2"] }];
    expect(
      hourSlots(f, now, "spraying", facts, { sprayHours: { r1: 2 } }).p1["2026-06-16"].verdict,
    ).toBe("suitable");
    expect(
      hourSlots(f, now, "spraying", facts, { sprayHours: { r1: 2, r2: 4.5 } }).p1["2026-06-16"]
        .verdict,
    ).toBe("risky");
    // The 4-hour ok run stays ok for the short job (the planner checks D per
    // request).
    expect(
      hourSlots(f, now, "spraying", facts, { sprayHours: { r1: 2, r2: 4.5 } }).p1["2026-06-16"]
        .slots,
    ).toEqual([
      { start: "2026-06-16T06:00:00Z", end: "2026-06-16T10:00:00Z", cls: "ok", codes: [] },
    ]);
  });
});

describe("lightDispatchCheck (14.8)", () => {
  const check = (
    o: Partial<CellOptions> = {},
    activity: "mowing" | "tillage" = "mowing",
    now = "2026-06-16T06:00:00Z",
  ) => lightDispatchCheck(makeCell({ now, ...o }), now, activity, PLACE.lat, PLACE.lon);

  it("sends in mild weather; the recheck is the next whole hour", () => {
    expect(check()).toEqual({ ok: true, holds: [], recheckAt: "2026-06-16T07:00:00Z" });
    expect(
      lightDispatchCheck(
        makeCell({ now: "2026-06-16T06:20:00Z" }),
        "2026-06-16T06:20:00Z",
        "mowing",
        PLACE.lat,
        PLACE.lon,
      ).recheckAt,
    ).toBe("2026-06-16T07:00:00Z");
  });

  it("holds on rain of 0.2 mm in the next 2 hours, not later", () => {
    expect(check({ at: on(0, (h) => (h === 10 ? { p: 0.2 } : undefined)) }).holds).toEqual([
      "rain",
    ]);
    expect(check({ at: on(0, (h) => (h === 10 ? { p: 0.1 } : undefined)) }).ok).toBe(true);
    expect(check({ at: on(0, (h) => (h === 11 ? { p: 3 } : undefined)) }).ok).toBe(true);
    // The 2 hours in all: 0.1 + 0.15 mm.
    expect(
      check({ at: on(0, (h) => (h === 9 ? { p: 0.1 } : h === 10 ? { p: 0.15 } : undefined)) })
        .holds,
    ).toEqual(["rain"]);
  });

  it("holds on blocked wind, frost and fog", () => {
    expect(check({ at: on(0, (h) => (h === 9 ? { w: 10 } : undefined)) }).holds).toEqual(["wind"]);
    expect(check({ at: on(0, (h) => (h === 9 ? { w: 9 } : undefined)) }).ok).toBe(true);
    expect(check({ base: { t: 0.5 } }).holds).toEqual(["frost"]);
    expect(check({ at: on(0, (h) => (h === 10 ? { fog: 50 } : undefined)) }).holds).toEqual([
      "fog",
    ]);
    expect(check({ at: on(0, (h) => (h === 10 ? { fog: 49 } : undefined)) }).ok).toBe(true);
  });

  it("mowing at night holds on blocked dew; tillage does not", () => {
    const night = "2026-06-16T17:30:00Z"; // 20:30 local, after sunset
    const wet = { base: { rh: 96 } };
    expect(check(wet, "mowing", night).holds).toEqual(["dew_night"]);
    expect(check(wet, "tillage", night).ok).toBe(true);
    expect(check(wet, "mowing").ok).toBe(true);
  });

  it("holds on a forecast older than 12 hours or none", () => {
    expect(check({ issuedHoursAgo: 13 }).holds).toEqual(["forecast_stale"]);
    expect(check({ issuedHoursAgo: 11 }).ok).toBe(true);
    expect(
      lightDispatchCheck(null, "2026-06-16T06:00:00Z", "tillage", PLACE.lat, PLACE.lon).holds,
    ).toEqual(["forecast_missing"]);
  });
});

describe("sprayDispatchCheck G8, G9 (14.8)", () => {
  const now = "2026-06-16T14:00:00Z"; // 17:00 local
  const run = (
    start: number,
    end: number,
    o: Partial<CellOptions> = {},
    nightSprayingBlocked = false,
  ) =>
    sprayDispatchCheck(
      makeCell({ now, ...o }),
      now,
      new Date(at("2026-06-16", start) * 3_600_000).toISOString(),
      new Date(at("2026-06-16", end) * 3_600_000).toISOString(),
      { ...PLACE, nightSprayingBlocked },
    );

  it("a daytime job is sent", () => {
    expect(run(17, 19)).toEqual({ ok: true, holds: [], notes: [] });
  });

  it("G8: a clear calm hour after sunset holds the job; overcast 2 m/s does not", () => {
    expect(run(19, 22).holds).toEqual(["night_inversion"]);
    expect(run(19, 22, { base: { cloud: 90, w: 2 } }).ok).toBe(true);
  });

  it("G9: the job ends by 23:00", () => {
    const overcast = { base: { cloud: 90, w: 2 } };
    expect(run(20, 23, overcast).ok).toBe(true);
    expect(run(21, 24, overcast).holds).toEqual(["late_finish"]);
    // After midnight, before 07:00 (00:10-01:30 of the next day).
    const next = (h: number) => new Date((at("2026-06-17", 0) + h) * 3_600_000).toISOString();
    const late = sprayDispatchCheck(
      makeCell({ now, base: { cloud: 90, w: 2 } }),
      now,
      next(1 / 6),
      next(1.5),
      PLACE,
    );
    expect(late.holds).toContain("late_finish");
  });

  it("night_spraying_blocked holds a job that runs past sunset", () => {
    const overcast = { base: { cloud: 90, w: 2 } };
    expect(run(19, 21, overcast, true).holds).toEqual(["night_spraying_blocked"]);
    expect(run(17, 19, overcast, true).ok).toBe(true);
    // Sunset ~19:52: the job's end decides, not the hour's midpoint.
    expect(run(18, 19.5, overcast, true).ok).toBe(true);
    expect(run(18, 20, overcast, true).holds).toEqual(["night_spraying_blocked"]);
  });

  it("without the place the check is v2's", () => {
    const start = new Date(at("2026-06-16", 21) * 3_600_000).toISOString();
    const end = new Date(at("2026-06-16", 24) * 3_600_000).toISOString();
    expect(sprayDispatchCheck(makeCell({ now }), now, start, end).ok).toBe(true);
  });
});
