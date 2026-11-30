import { describe, expect, it } from "vitest";
import { makeCell, PLACE, type CellOptions } from "../../../tests/workability-forecast";
import { assessDays, mudClassOf } from "./engine";
import { mudThreshold, mudUnknown, mudVerdict, snowPossible, wetness } from "./mud";
import { Series } from "./series";
import { dayOfHour, dayStart, toHour } from "./time";

// 9.3 of docs/uzman-ajan-onerileri.md.

const month = (m: number, day = 5) =>
  `2026-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}T00:00:00Z`;

function setup(o: CellOptions) {
  const today = dayOfHour(toHour(o.now));
  return { series: new Series(makeCell(o), today), today };
}

describe("antecedent precipitation", () => {
  // "25 mm'lik bir yağıştan sonra tekerlekli iş": days unsuitable, last risky day.
  it.each([
    ["January", 1, 6, 10],
    ["February", 2, 6, 10],
    ["March", 3, 5, 8],
    ["April", 4, 4, 6],
    ["May", 5, 3, 4],
    ["June", 6, 2, 3],
    ["July", 7, 2, 3],
    ["August", 8, 2, 3],
    ["September", 9, 3, 4],
    ["October", 10, 4, 6],
    ["November", 11, 5, 8],
    ["December", 12, 6, 10],
  ])("25 mm in %s", (_name, m, unsuitable, risky) => {
    // It rained yesterday: today is day 1. S of today + n.
    const { series, today } = setup({ now: month(m), rain: (o) => (o === -1 ? 25 : 0) });
    const s = wetness(series, today);
    const verdicts = s.map((mm) => mudVerdict(mm, "wheeled"));
    const count = (v: string) => verdicts.filter((x) => x === v).length;
    expect(count("unsuitable")).toBe(unsuitable);
    expect(verdicts.slice(0, unsuitable)).toEqual(Array(unsuitable).fill("unsuitable"));
    expect(unsuitable + count("risky")).toBe(Math.min(risky, 10));
    expect(verdicts.slice(unsuitable, risky)).toEqual(Array(risky - unsuitable).fill("risky"));
  });

  it("in January the tenth day is risky and the eleventh is dry", () => {
    // The rain was two days before yesterday's: look ten and eleven days on.
    const { series, today } = setup({ now: month(1, 15), rain: (o) => (o === -2 ? 25 : 0) });
    const s = wetness(series, today); // s[0] is day 2
    expect(mudVerdict(s[8], "wheeled")).toBe("risky");
    expect(mudVerdict(s[9], "wheeled")).toBe("suitable");
  });

  it("uses the month of the day before for k", () => {
    // 1 June: k(May) = 0.65 on yesterday's wetness.
    const { series, today } = setup({
      now: "2026-06-01T05:00:00Z",
      rain: (o) => (o === -2 ? 20 : 0),
    });
    const s = wetness(series, today);
    expect(s[0]).toBeCloseTo(0.65 * 20, 6);
    expect(s[1]).toBeCloseTo(0.5 * 0.65 * 20, 6);
  });

  it("starts at zero 30 days ago and stops at 30 mm", () => {
    const all = setup({ now: month(1, 20), rain: () => 20 });
    expect(wetness(all.series, all.today)[0]).toBe(30);
    const { series, today } = setup({ now: month(1, 20), rain: (o) => (o === -30 ? 10 : 0) });
    expect(wetness(series, today)[0]).toBeCloseTo(10 * 0.85 ** 29, 5);
  });

  it("goes on with the forecast rain", () => {
    const { series, today } = setup({
      now: month(1, 20),
      at: (s) => (s.offset === 0 && s.hour === 12 ? { p: 4 } : s.offset === 5 ? { p: 1 } : {}),
    });
    const s = wetness(series, today);
    expect(s[0]).toBe(0);
    expect(s[1]).toBe(4);
    expect(s[2]).toBeCloseTo(3.4, 6);
    // Day 5: three six-hour steps start in it (03, 09, 15) and 3 hours of the
    // fourth (21-03) belong to it.
    expect(s[6]).toBeCloseTo(4 * 0.85 ** 5 + 3.5, 5);
  });
});

describe("thresholds", () => {
  it.each([
    ["wheeled", 4.99, "suitable"],
    ["wheeled", 5, "risky"],
    ["wheeled", 9.99, "risky"],
    ["wheeled", 10, "unsuitable"],
    ["walk", 9.99, "suitable"],
    ["walk", 10, "risky"],
    ["walk", 30, "risky"],
  ] as const)("%s at %f mm is %s", (cls, m, verdict) => expect(mudVerdict(m, cls)).toBe(verdict));

  it("names the threshold reached", () => {
    expect(mudThreshold("risky", "wheeled")).toBe(5);
    expect(mudThreshold("unsuitable", "wheeled")).toBe(10);
    expect(mudThreshold("risky", "walk")).toBe(10);
  });

  it("the platform decides the class; empty is wheeled", () => {
    expect(mudClassOf("walk")).toBe("walk");
    for (const p of ["atv", "robot", "motorcycle", null]) expect(mudClassOf(p)).toBe("wheeled");
  });

  it("M adds the rain from midnight to the start of the window", () => {
    // Day 1: 6 mm at 03:00, the window opens around 07:00 in March.
    const days = (hour: number) =>
      assessDays({
        ...PLACE,
        activity: "scan",
        mudClass: "wheeled",
        now: month(3, 10),
        cell: makeCell({
          now: month(3, 10),
          at: (s) => (s.offset === 1 && s.hour === hour ? { p: 6 } : {}),
        }),
      });
    expect(days(3)[1].mud).toEqual({ m: 6, verdict: "risky" });
    // Rain after the window started is not in M.
    expect(days(12)[1].mud).toEqual({ m: 0, verdict: "suitable" });
  });

  it("mowing is wheeled whatever is asked", () => {
    const cell = makeCell({ now: month(3, 10), rain: (o) => (o === -1 ? 25 : 0) });
    const input = { ...PLACE, activity: "mowing" as const, now: month(3, 10), cell };
    const walk = assessDays({ ...input, mudClass: "walk" });
    expect(walk).toEqual(assessDays({ ...input, mudClass: "wheeled" }));
    expect(walk[1].verdict).toBe("unsuitable");
  });
});

describe("missing rain", () => {
  const unknown = (o: Partial<CellOptions>, day = 1, sameDay = true) => {
    const { series, today } = setup({ now: month(3, 20), ...o });
    return mudUnknown(series, today, today + day, sameDay);
  };
  it("one of the last 7 days", () => {
    expect(unknown({})).toBe(false);
    for (let d = -7; d < 0; d++) expect(unknown({ rain: (o) => (o === d ? null : 0) })).toBe(true);
    expect(unknown({ rain: (o) => (o === -8 ? null : 0) })).toBe(false);
  });
  it("fewer than 24 of the last 30", () => {
    expect(unknown({ rain: (o) => (o < -24 ? null : 0) })).toBe(false);
    expect(unknown({ rain: (o) => (o < -23 ? null : 0) })).toBe(true);
  });
  it("today's unknown hours and the forecast's", () => {
    // Without the recent hours today's morning is unknown (it is 03:00 local).
    expect(unknown({ recent: null }, 0, true)).toBe(false);
    expect(unknown({ recent: null }, 1, true)).toBe(true);
    expect(unknown({ lastOffset: 3 }, 4)).toBe(false);
    expect(unknown({ lastOffset: 3 }, 5)).toBe(true);
    expect(unknown({ lastOffset: 3 }, 0)).toBe(false);
    expect(unknown({}, 1, false)).toBe(true);
  });

  const scan = (mudClass: "wheeled" | "walk", o: Partial<CellOptions> = {}) =>
    assessDays({
      ...PLACE,
      activity: "scan",
      mudClass,
      now: month(3, 20),
      cell: makeCell({ now: month(3, 20), rain: (d) => (d === -3 ? null : 0), ...o }),
    })[1];

  it("caps wheeled work at risky and only informs a scan on foot", () => {
    const wheeled = scan("wheeled");
    expect(wheeled.verdict).toBe("risky");
    expect(wheeled.reasons).toEqual([{ code: "mud_unknown", level: "risk", values: {} }]);
    const walk = scan("walk");
    expect(walk.verdict).toBe("suitable");
    expect(walk.reasons).toEqual([{ code: "mud_unknown", level: "info", values: {} }]);
  });

  it("never makes mud better", () => {
    const wheeled = scan("wheeled", { rain: (d) => (d === -3 ? null : d === -1 ? 25 : 0) });
    expect(wheeled.verdict).toBe("unsuitable");
    expect(wheeled.reasons.map((r) => r.code)).toEqual(["mud", "mud_unknown"]);
  });
});

describe("snow", () => {
  const snow = (mm: number, mean: number | null, offset: number, day = 0) => {
    const { series, today } = setup({
      now: month(1, 20),
      rain: (o) => (o === offset ? mm : 0),
      meanC: (o) => (o === offset ? mean : 8),
    });
    return snowPossible(series, today + day);
  };
  it("2 mm on a day with a mean of 1 °C or less, that day or the 3 before", () => {
    expect(snow(2, 1, -1)).toBe(true);
    expect(snow(1.99, 1, -1)).toBe(false);
    expect(snow(2, 1.01, -1)).toBe(false);
    expect(snow(2, null, -1)).toBe(false);
    expect(snow(2, 1, -3)).toBe(true);
    expect(snow(2, 1, -4)).toBe(false);
    expect(snow(2, 1, -1, 2)).toBe(true);
    expect(snow(2, 1, -1, 3)).toBe(false);
  });

  it("counts the day itself and the days of the forecast", () => {
    const { series, today } = setup({
      now: month(1, 20),
      at: (s) => (s.offset === 2 ? { t: 0, p: s.hour === 20 ? 2 : 0 } : {}),
      hourlyHours: 120,
    });
    expect(snowPossible(series, today + 1)).toBe(false);
    for (const d of [2, 3, 4, 5]) expect(snowPossible(series, today + d)).toBe(true);
    expect(snowPossible(series, today + 6)).toBe(false);
  });

  it("caps both activities at risky", () => {
    for (const activity of ["scan", "mowing"] as const) {
      const day = assessDays({
        ...PLACE,
        activity,
        mudClass: "walk",
        now: month(1, 20),
        cell: makeCell({
          now: month(1, 20),
          rain: (o) => (o === -2 ? 2 : 0),
          meanC: () => 0,
        }),
      })[1];
      expect(day.verdict).toBe("risky");
      expect(day.reasons.map((r) => [r.code, r.level])).toEqual([["snow_possible", "risk"]]);
    }
  });
});

it("a day starts at 00:00 in Turkey", () => {
  expect(new Date(dayStart(20_000) * 3_600_000).toISOString()).toBe("2024-10-03T21:00:00.000Z");
});
