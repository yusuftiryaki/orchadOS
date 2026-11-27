import { describe, expect, it } from "vitest";
import { CHART, chartGeometry } from "./chart";
import type { WeatherDay } from "./types";

const day = (d: string, tMin: number, tMax: number, mm = 0): WeatherDay => ({
  day: d,
  t_min_c: tMin,
  t_max_c: tMax,
  t_mean_c: (tMin + tMax) / 2,
  precip_mm: mm,
  et0_mm: null,
  chill_hours: null,
  chill_portions: null,
  status: "final",
});

const windows = {
  lateFrost: { from: "03-15", to: "05-15" },
  kernelFill: { from: "07-01", to: "08-20" },
};

describe("chartGeometry", () => {
  const range = { from: "2026-05-10", to: "2026-05-19" };
  const days = [
    day("2026-05-10", 4, 20, 2),
    day("2026-05-11", 5, 22),
    // 12 May missing: the lines break.
    day("2026-05-13", 6, 24, 8),
    day("2026-05-14", 7, 25),
  ];
  const g = chartGeometry(days, range, windows, true);

  it("breaks the temperature lines at missing days", () => {
    expect(g.tMax.match(/M/g)).toHaveLength(2);
    expect(g.tMin.match(/L/g)).toHaveLength(2);
  });

  it("draws one bar per rainy day, the wettest at full height", () => {
    expect(g.bars.map((b) => b.day)).toEqual(["2026-05-10", "2026-05-13"]);
    expect(g.precipMax).toBe(8);
    expect(g.bars[1].height).toBeCloseTo(CHART.precipHeight);
    expect(g.bars[0].height).toBeCloseTo(CHART.precipHeight / 4);
  });

  it("shades the late frost window part and marks both visits", () => {
    const plotW = CHART.width - CHART.left - CHART.right;
    expect(g.bands).toHaveLength(1);
    expect(g.bands[0].kind).toBe("lateFrost");
    expect(g.bands[0].x).toBeCloseTo(CHART.left);
    expect(g.bands[0].width).toBeCloseTo((6 * plotW) / 10);
    expect(g.marks.map((m) => m.kind)).toEqual(["previous", "current"]);
    expect(chartGeometry(days, range, windows, false).marks.map((m) => m.kind)).toEqual([
      "current",
    ]);
  });

  it("labels temperature ticks on 5 °C steps and month starts", () => {
    expect(g.tempTicks.map((t) => t.label)).toEqual([0, 5, 10, 15, 20, 25, 30]);
    const long = chartGeometry([], { from: "2026-04-20", to: "2026-07-05" }, windows, false);
    expect(long.months.map((m) => m.month)).toEqual([4, 5, 6, 7]);
    const late = chartGeometry([], { from: "2026-04-25", to: "2026-06-05" }, windows, false);
    expect(late.months.map((m) => m.month)).toEqual([5, 6]);
    expect(long.bands.map((b) => b.kind)).toEqual(["lateFrost", "kernelFill"]);
  });
});
