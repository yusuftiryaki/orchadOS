import { describe, expect, it } from "vitest";
import { makeCell, type CellOptions } from "../../../tests/workability-forecast";
import {
  angstrom,
  assessHour,
  curedGrass,
  dryGrass,
  fireClass,
  fogClass,
  frostBlocked,
  heatClass,
  rainClass,
  wetClass,
  windClass,
} from "./rules";
import { Series } from "./series";
import { dayOfHour, dayStart, toHour } from "./time";

// 9.4 and 9.5 of docs/uzman-ajan-onerileri.md at every threshold.

// 06:00 local on 10 March (dormant season for the wetness rule).
const NOW = "2026-03-10T03:00:00Z";

function setup(o: Partial<CellOptions> = {}) {
  const now = o.now ?? NOW;
  const today = dayOfHour(toHour(now));
  const series = new Series(makeCell({ ...o, now }), today);
  // Hour `h` local of day `offset`.
  const at = (h: number, offset = 0) => dayStart(today + offset) + h;
  return { series, today, at };
}

describe("rain", () => {
  it.each([
    [0, "ok"],
    [0.01, "risky"],
    [0.19, "risky"],
    [0.2, "blocked"],
  ])("hourly %f mm is %s", (p, cls) => expect(rainClass({ res: 1, p })).toBe(cls));

  it.each([
    [0.49, "ok"],
    [0.5, "risky"],
    [2.99, "risky"],
    [3, "blocked"],
  ])("a six-hour step of %f mm is %s", (p, cls) => expect(rainClass({ res: 6, p })).toBe(cls));
});

describe("wet vegetation", () => {
  // Rain at the local hours given, today.
  const rainAt = (mm: Record<number, number>, now = NOW) =>
    setup({ now, at: (s) => (s.offset === 0 && s.h === 1 ? { p: mm[s.hour] ?? 0 } : {}) });

  it("scan, April-October: 0.5 mm in the 3 hours before blocks", () => {
    const { series, at } = rainAt({ 9: 0.1, 10: 0.2, 11: 0.2 });
    expect(wetClass(series, at(12), 50, "scan", 4)).toBe("blocked");
    expect(wetClass(series, at(12), 50, "scan", 10)).toBe("blocked");
    // 11 and 12 only: 0.4 mm of the 9-11 window has moved on.
    expect(wetClass(series, at(13), 50, "scan", 4)).toBe("ok");
    expect(wetClass(rainAt({ 9: 0.49 }).series, at(12), 50, "scan", 4)).toBe("ok");
    expect(wetClass(rainAt({ 9: 0.5 }).series, at(12), 50, "scan", 4)).toBe("blocked");
    expect(wetClass(rainAt({ 9: 0.5 }).series, at(13), 50, "scan", 4)).toBe("ok");
  });

  it("scan, November-March: only the hour before", () => {
    const { series, at } = rainAt({ 9: 0.5 });
    for (const month of [11, 12, 1, 2, 3]) {
      expect(wetClass(series, at(10), 50, "scan", month)).toBe("blocked");
      expect(wetClass(series, at(11), 50, "scan", month)).toBe("ok");
    }
    expect(wetClass(rainAt({ 9: 0.49 }).series, at(10), 50, "scan", 3)).toBe("ok");
  });

  it("mowing: 1.0 mm in the 4 hours before, all year", () => {
    const { series, at } = rainAt({ 8: 0.5, 11: 0.5 });
    expect(wetClass(series, at(12), 50, "mowing", 4)).toBe("blocked");
    expect(wetClass(series, at(12), 50, "mowing", 1)).toBe("blocked");
    expect(wetClass(series, at(13), 50, "mowing", 4)).toBe("ok");
    expect(wetClass(rainAt({ 8: 0.99 }).series, at(12), 50, "mowing", 4)).toBe("ok");
  });

  it("counts the recent hours before the run", () => {
    const { series, at } = setup({
      now: "2026-03-10T05:00:00Z",
      recent: (s) => ({ p: s.offset === 0 && s.hour === 7 ? 0.5 : 0 }),
    });
    expect(wetClass(series, at(8), 50, "scan", 4)).toBe("blocked");
    expect(wetClass(series, at(10), 50, "scan", 4)).toBe("blocked");
    expect(wetClass(series, at(11), 50, "scan", 4)).toBe("ok");
  });

  it("dew: RH 90 is risky for a scan in April-October only", () => {
    const { series, at } = setup();
    expect(wetClass(series, at(12), 90, "scan", 4)).toBe("risky");
    expect(wetClass(series, at(12), 89.9, "scan", 4)).toBe("ok");
    expect(wetClass(series, at(12), 100, "scan", 3)).toBe("ok");
    expect(wetClass(series, at(12), 100, "mowing", 6)).toBe("ok");
    // On six-hour data as well.
    expect(wetClass(series, at(12, 5), 90, "scan", 4)).toBe("risky");
  });

  it("a six-hour step of 1 mm that ended within the hours before is risky", () => {
    // The step 03-09 local of day 4.
    const wet = (p: number) => setup({ at: (s) => (s.offset === 4 && s.hour === 3 ? { p } : {}) });
    const { series, at } = wet(1);
    expect(wetClass(series, at(9, 4), 50, "scan", 4)).toBe("risky");
    expect(wetClass(series, at(12, 4), 50, "scan", 4)).toBe("risky");
    expect(wetClass(series, at(13, 4), 50, "scan", 4)).toBe("ok");
    expect(wetClass(series, at(10, 4), 50, "scan", 1)).toBe("risky");
    expect(wetClass(series, at(11, 4), 50, "scan", 1)).toBe("ok");
    expect(wetClass(series, at(13, 4), 50, "mowing", 4)).toBe("risky");
    expect(wetClass(series, at(14, 4), 50, "mowing", 4)).toBe("ok");
    expect(wetClass(wet(0.99).series, at(9, 4), 50, "scan", 4)).toBe("ok");
    // However much: six-hour data never blocks by wetness.
    expect(wetClass(wet(20).series, at(9, 4), 50, "mowing", 4)).toBe("risky");
  });
});

describe("fog", () => {
  it.each([
    [null, "ok"],
    [24.9, "ok"],
    [25, "risky"],
    [49.9, "risky"],
    [50, "blocked"],
  ])("%s %% is %s", (fog, cls) => expect(fogClass(fog)).toBe(cls));
});

describe("frost", () => {
  const hourly = (temps: Record<number, number>, evening: Record<number, number> = {}) =>
    setup({
      now: "2026-03-10T01:00:00Z", // 04:00 local
      base: { t: 10 },
      at: (s) => (s.offset === 0 && s.hour in temps ? { t: temps[s.hour] } : {}),
      recent: (s) => ({ t: s.offset === -1 && s.hour in evening ? evening[s.hour] : 10 }),
    });

  it("T ≤ 1 °C blocks the hour", () => {
    const { series, at, today } = hourly({ 8: 1 });
    expect(frostBlocked(series, at(8), today)).toBe(true);
  });

  it("a night minimum ≤ 2 °C blocks until T ≥ 3 °C", () => {
    const { series, at, today } = hourly({ 5: 2, 6: 2.5, 7: 2.9, 8: 3, 9: 2.5 });
    expect(frostBlocked(series, at(4), today)).toBe(false);
    expect(frostBlocked(series, at(5), today)).toBe(true);
    expect(frostBlocked(series, at(7), today)).toBe(true);
    expect(frostBlocked(series, at(8), today)).toBe(false);
    // "First ≥ 3 °C": it stays over once thawed.
    expect(frostBlocked(series, at(9), today)).toBe(false);
    const mild = hourly({ 5: 2.1, 6: 2.5, 7: 2.9 });
    expect(frostBlocked(mild.series, at(7), today)).toBe(false);
  });

  it("the night starts at 18:00 of the evening before", () => {
    const cold = { 18: 2, 19: 2.5, 20: 2.5, 21: 2.5, 22: 2.5, 23: 2.5 };
    const morning = Object.fromEntries([4, 5, 6, 7].map((h) => [h, 2.5]));
    const night = (evening: Record<number, number>) =>
      setup({
        now: "2026-03-10T01:00:00Z",
        base: { t: 2.5 },
        at: (s) => (s.offset === 0 && s.hour in morning ? { t: morning[s.hour] } : {}),
        recent: (s) => ({ t: s.offset === -1 && s.hour in evening ? evening[s.hour] : 2.5 }),
      });
    const { series, at, today } = night(cold);
    expect(frostBlocked(series, at(7), today)).toBe(true);
    const before = night({ 17: 2 });
    expect(frostBlocked(before.series, at(7), today)).toBe(false);
  });

  it("works with the hours there are when the night is unknown", () => {
    const { series, at, today } = setup({ now: "2026-03-10T05:00:00Z", recent: null });
    expect(frostBlocked(series, at(9), today)).toBe(false);
  });

  it("takes a six-hour step's minimum for every hour of it", () => {
    // Day 4: 03-09 local has the minimum, then 09-15.
    const step = (tn: number, tnNext: number) =>
      setup({
        base: { t: 8 },
        at: (s) =>
          s.offset === 4 && s.hour === 3
            ? { tn }
            : s.offset === 4 && s.hour === 9
              ? { tn: tnNext }
              : {},
      });
    const cold = step(1, 8);
    expect(frostBlocked(cold.series, cold.at(8, 4), cold.today + 4)).toBe(true);
    expect(frostBlocked(cold.series, cold.at(9, 4), cold.today + 4)).toBe(false);
    const night = step(2, 2.9);
    expect(frostBlocked(night.series, night.at(8, 4), night.today + 4)).toBe(true);
    expect(frostBlocked(night.series, night.at(14, 4), night.today + 4)).toBe(true);
    const thaw = step(2, 3);
    expect(frostBlocked(thaw.series, thaw.at(9, 4), thaw.today + 4)).toBe(false);
    const mild = step(2.1, 2.1);
    expect(frostBlocked(mild.series, mild.at(9, 4), mild.today + 4)).toBe(false);
  });

  it("keeps a step's minimum when the next step is missing", () => {
    // Day 4: 21-03 local before it is cold, 03-09 is missing.
    const now = NOW;
    const cell = makeCell({
      now,
      base: { t: 2.5 },
      at: (s) => (s.offset === 3 && s.hour === 21 ? { tn: 1.5 } : {}),
    });
    const today = dayOfHour(toHour(now));
    const missing = dayStart(today + 4) + 3;
    const steps = cell.steps.filter((s) => toHour(s.at) !== missing);
    const series = new Series({ ...cell, steps }, today);
    expect(series.hour(missing - 1)).toBeNull();
    expect(series.hour(missing)).toBeNull();
    expect(frostBlocked(series, dayStart(today + 4) + 10, today + 4)).toBe(true);
  });

  it("without a step minimum takes the colder end", () => {
    const { series, at, today } = setup({
      base: { t: 8 },
      at: (s) => (s.offset === 4 && s.hour === 9 ? { t: 1 } : {}),
    });
    expect(frostBlocked(series, at(8, 4), today + 4)).toBe(true);
  });
});

describe("wind and heat", () => {
  it.each([
    ["scan", 5.49, "ok"],
    ["scan", 5.5, "risky"],
    ["scan", 7.99, "risky"],
    ["scan", 8, "blocked"],
    ["mowing", 7.99, "ok"],
    ["mowing", 8, "risky"],
    ["mowing", 9.99, "risky"],
    ["mowing", 10, "blocked"],
  ] as const)("%s at %f m/s is %s", (a, w, cls) => expect(windClass(w, a)).toBe(cls));

  it.each([
    ["scan", 34.9, "ok"],
    ["scan", 35, "risky"],
    ["scan", 37.9, "risky"],
    ["scan", 38, "blocked"],
    ["mowing", 29.9, "ok"],
    ["mowing", 30, "risky"],
    ["mowing", 34.9, "risky"],
    ["mowing", 35, "blocked"],
  ] as const)("%s at %f °C is %s", (a, temp, cls) => expect(heatClass(temp, a)).toBe(cls));
});

describe("dry grass fire", () => {
  it("the June morning of 9.5", () => {
    expect(angstrom(22, 50)).toBe(3);
    expect(angstrom(24, 40)).toBe(2.3);
    expect(angstrom(26, 35)).toBe(1.85);
    expect(fireClass({ t: 22, rh: 50, w: 2 })).toBe("ok");
    expect(fireClass({ t: 24, rh: 40, w: 2 })).toBe("risky");
    expect(fireClass({ t: 26, rh: 35, w: 2 })).toBe("blocked");
  });

  it("thresholds of the index", () => {
    expect(fireClass({ t: 27, rh: 40, w: 0 })).toBe("blocked"); // 2.0
    expect(fireClass({ t: 27, rh: 40.02, w: 0 })).toBe("risky"); // 2.001
    expect(fireClass({ t: 27, rh: 50, w: 0 })).toBe("risky"); // 2.5
    expect(fireClass({ t: 27, rh: 50.02, w: 0 })).toBe("ok"); // 2.501
  });

  it("wind from 5.5 m/s is one class worse", () => {
    expect(fireClass({ t: 22, rh: 50, w: 5.49 })).toBe("ok");
    expect(fireClass({ t: 22, rh: 50, w: 5.5 })).toBe("risky");
    expect(fireClass({ t: 24, rh: 40, w: 5.49 })).toBe("risky");
    expect(fireClass({ t: 24, rh: 40, w: 5.5 })).toBe("blocked");
    expect(fireClass({ t: 26, rh: 35, w: 5.5 })).toBe("blocked");
  });

  it("grass is cured in June-October; not in the other months", () => {
    for (let month = 1; month <= 12; month++) {
      if (month === 5) continue;
      const now = `2026-${String(month).padStart(2, "0")}-15T03:00:00Z`;
      const { series, today } = setup({ now });
      expect(curedGrass(series, today)).toBe(month >= 6 && month <= 10);
    }
  });

  it("in May it is cured when the last 10 days had less than 10 mm", () => {
    const may = (rain: (offset: number) => number | null) => {
      const { series, today } = setup({ now: "2026-05-15T03:00:00Z", rain });
      return curedGrass(series, today);
    };
    expect(may(() => 1)).toBe(false); // 10 mm
    expect(may((o) => (o === -10 ? 0.9 : 1))).toBe(true); // 9.9 mm
    expect(may((o) => (o === -10 ? 10 : 0))).toBe(false);
    expect(may((o) => (o === -11 ? 50 : 0))).toBe(true);
    // A missing day counts as cured, whatever the rest.
    expect(may((o) => (o === -4 ? null : 20))).toBe(true);
    expect(may((o) => (o === -11 ? null : 20))).toBe(false);
  });

  it("May's ten days go on into the forecast", () => {
    const { series, today } = setup({
      now: "2026-05-14T21:00:00Z", // 00:00 local
      at: (s) => (s.offset === 1 && s.hour === 12 ? { p: 10 } : {}),
    });
    expect(curedGrass(series, today + 1)).toBe(true);
    expect(curedGrass(series, today + 2)).toBe(false);
  });

  it("2 mm in the 24 hours before make the grass wet; unknown counts as dry", () => {
    const wet = (p: number) =>
      setup({ now: "2026-06-15T03:00:00Z", recent: (s) => ({ p: s.hour === 12 ? p : 0 }) });
    // 12:00 yesterday.
    expect(dryGrass(wet(2).series, wet(2).at(12), true)).toBe(false);
    expect(dryGrass(wet(2).series, wet(2).at(13), true)).toBe(true);
    expect(dryGrass(wet(1.99).series, wet(1.99).at(12), true)).toBe(true);
    const unknown = setup({ now: "2026-06-15T03:00:00Z", recent: null });
    expect(dryGrass(unknown.series, unknown.at(7), true)).toBe(true);
    expect(dryGrass(unknown.series, unknown.at(7), false)).toBe(false);
  });
});

describe("an hour", () => {
  it("takes the worst of its rules and names each", () => {
    const { series, at, today } = setup({
      at: (s) => (s.hour === 10 && s.offset === 0 ? { p: 0.1, w: 8, t: 36 } : {}),
    });
    const hour = assessHour(series, at(10), today, "scan", false);
    expect(hour?.cls).toBe("blocked");
    expect(hour?.codes).toEqual({ rain: "risky", wind: "blocked", heat: "risky" });
    expect(assessHour(series, at(9), today, "scan", false)?.cls).toBe("ok");
  });

  it("interpolates six-hour T, RH and wind between two steps", () => {
    const { series, at } = setup({
      at: (s) =>
        s.offset === 4 && s.hour === 9
          ? { t: 10, rh: 80, w: 2 }
          : s.offset === 4 && s.hour === 15
            ? { t: 22, rh: 50, w: 8 }
            : {},
    });
    expect(series.hour(at(9, 4))).toMatchObject({ res: 6, t: 10, rh: 80, w: 2 });
    expect(series.hour(at(12, 4))).toMatchObject({ t: 16, rh: 65, w: 5 });
    expect(series.hour(at(14, 4))).toMatchObject({ t: 20, rh: 55, w: 7 });
  });

  it("has no values past the run's end or in a gap", () => {
    const cell = makeCell({ now: NOW, lastOffset: 3 });
    const today = dayOfHour(toHour(NOW));
    const series = new Series(cell, today);
    expect(series.hour(dayStart(today + 4) + 12)).toBeNull();
    const last = cell.steps[cell.steps.length - 1];
    expect(series.hour(toHour(last.at))).not.toBeNull();
    expect(series.hour(toHour(last.at) + 1)).toBeNull();
    const holed = new Series({ ...cell, steps: cell.steps.filter((_, i) => i !== 5) }, today);
    expect(holed.hour(dayStart(today) + 11)).toBeNull();
    expect(holed.hour(dayStart(today) + 10)).not.toBeNull();
  });
});
