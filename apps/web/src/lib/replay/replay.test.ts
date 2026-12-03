import { describe, expect, it } from "vitest";
import type { TerrainField } from "@/lib/terrain/layers";
import { replayChart } from "./chart";
import { eventLabel, formatDays, readout } from "./format";
import { replayFrame } from "./frame";
import { illumination, lightRgba, NIGHT_ALPHA, nightAlpha, shadeAlpha } from "./light";
import { sunPosition } from "./sun";
import { addLocalDays, formatLocalHour, HOUR_MS, localParts, localToUtcMs } from "./time";
import {
  buildTimeline,
  clampRange,
  eventRange,
  hasData,
  indexOf,
  keyStep,
  MAX_RANGE_HOURS,
  rangeHours,
  type HourlyRow,
} from "./timeline";
import { frostLevel, precipClass, RAIN_DROPS, wind } from "./weather";

const GAZIANTEP = { lat: 37.06, lon: 37.38 };
const utc = (iso: string) => Date.parse(iso);

function row(iso: string, over: Partial<HourlyRow> = {}): HourlyRow {
  return {
    hour_utc: iso,
    t_c: 5,
    dewpoint_c: 1,
    precip_mm: 0,
    wind_u_ms: 1,
    wind_v_ms: -1,
    status: "final",
    source: "era5_land",
    dataset: "reanalysis-era5-land",
    ...over,
  };
}

describe("local time", () => {
  it("is UTC+3 all year and labelled in Turkish", () => {
    // 4 April 2025 05:00 local is 02:00 UTC; July the same offset (no DST).
    expect(localToUtcMs("2025-04-04T05:00")).toBe(utc("2025-04-04T02:00:00Z"));
    expect(localToUtcMs("2025-07-01")).toBe(utc("2025-06-30T21:00:00Z"));
    expect(localParts(utc("2025-06-30T21:00:00Z"))).toMatchObject({
      date: "2025-07-01",
      hour: 0,
      input: "2025-07-01T00:00",
    });
    expect(formatLocalHour(utc("2025-04-04T02:00:00Z"))).toBe("4 Nisan 2025 05:00");
    // 22:00 UTC on 31 December is already the new year locally.
    expect(formatLocalHour(utc("2024-12-31T22:00:00Z"))).toBe("1 Ocak 2025 01:00");
  });

  it("rejects what is not a local date", () => {
    expect(localToUtcMs("2025-02-30")).toBeNull();
    expect(localToUtcMs("04.04.2025")).toBeNull();
    expect(addLocalDays("2025-03-01", -1)).toBe("2025-02-28");
  });
});

describe("sun position (NOAA)", () => {
  it("stands about 76° high in the south at solar noon of the June solstice", () => {
    // Solar noon at 37.38 E: 12:00 − 149.5 min − equation of time ≈ 09:32 UTC.
    const s = sunPosition(utc("2025-06-21T09:32:00Z"), GAZIANTEP.lat, GAZIANTEP.lon);
    expect(s.elevationDeg).toBeCloseTo(90 - 37.06 + 23.44, 0);
    expect(Math.abs(s.azimuthDeg - 180)).toBeLessThan(3);
  });

  it("rises in the east and sets in the west at the equinox, below the horizon at night", () => {
    const morning = sunPosition(utc("2025-03-20T04:00:00Z"), GAZIANTEP.lat, GAZIANTEP.lon);
    expect(morning.elevationDeg).toBeGreaterThan(0);
    expect(morning.elevationDeg).toBeLessThan(15);
    expect(morning.azimuthDeg).toBeGreaterThan(80);
    expect(morning.azimuthDeg).toBeLessThan(110);
    const evening = sunPosition(utc("2025-03-20T15:00:00Z"), GAZIANTEP.lat, GAZIANTEP.lon);
    expect(evening.azimuthDeg).toBeGreaterThan(250);
    const night = sunPosition(utc("2025-03-20T22:00:00Z"), GAZIANTEP.lat, GAZIANTEP.lon);
    expect(night.elevationDeg).toBeLessThan(-30);
  });
});

describe("weather of an hour", () => {
  it("sorts rain into classes", () => {
    expect([null, 0, 0.05, 0.1, 1.9, 2, 10, 10.1].map(precipClass)).toEqual([
      "none",
      "none",
      "none",
      "light",
      "light",
      "moderate",
      "moderate",
      "heavy",
    ]);
    expect(RAIN_DROPS.none.count).toBe(0);
    expect(RAIN_DROPS.light.count).toBeLessThan(RAIN_DROPS.moderate.count);
    expect(RAIN_DROPS.moderate.speed).toBeLessThan(RAIN_DROPS.heavy.speed);
  });

  it("tints frost below 0 °C, more at −2 °C", () => {
    expect([0, -0.1, -1.9, -2, -5, null].map(frostLevel)).toEqual([
      "none",
      "light",
      "light",
      "strong",
      "strong",
      "none",
    ]);
  });

  it("names the wind by where it comes from", () => {
    // u −2, v +2 blows towards the north-west: the wind comes from the south-east.
    const w = wind(-2, 2)!;
    expect(w.toDeg).toBeCloseTo(315);
    expect(w.fromDeg).toBeCloseTo(135);
    expect(w.compass).toBe("GD");
    expect(wind(2, -2)!.compass).toBe("KB");
    expect(wind(0, -3)!.compass).toBe("K");
    expect(wind(0, -3)!.speedMs).toBe(3);
    expect(wind(null, 1)).toBeNull();
  });
});

describe("time line", () => {
  const range = { from: utc("2025-04-03T15:00:00Z"), to: utc("2025-04-04T09:00:00Z") };

  it("holds one slot per hour, null where the cell has no row", () => {
    const t = buildTimeline(
      [
        row("2025-04-04T02:00:00Z", { t_c: -1.8 }),
        row("2025-04-03T15:00:00Z", { status: "preliminary" }),
        row("2025-05-01T00:00:00Z"),
      ],
      range,
    );
    expect(rangeHours(range)).toBe(18);
    expect(t.hours).toHaveLength(19);
    expect(t.hours[11]).toMatchObject({ tC: -1.8, hourUtc: utc("2025-04-04T02:00:00Z") });
    expect(t.hours.filter(Boolean)).toHaveLength(2);
    expect(t.source).toBe("era5_land");
    expect(t.preliminary).toBe(true);
    expect(hasData(t)).toBe(true);
    expect(hasData(buildTimeline([], range))).toBe(false);
  });

  it("keeps a range on the hour and within seven days", () => {
    const a = utc("2025-04-01T10:30:00Z");
    expect(clampRange(a + 10 * 24 * HOUR_MS, a)).toEqual({
      from: utc("2025-04-01T10:00:00Z"),
      to: utc("2025-04-01T10:00:00Z") + MAX_RANGE_HOURS * HOUR_MS,
    });
    expect(clampRange(a, a)).toEqual({
      from: utc("2025-04-01T10:00:00Z"),
      to: utc("2025-04-01T11:00:00Z"),
    });
    expect(clampRange(Number.NaN, a)).toBeNull();
  });

  it("moves the scrubber an hour, a day with Shift, to the ends with Home and End", () => {
    expect(keyStep(5, 100, "ArrowRight", false)).toBe(6);
    expect(keyStep(5, 100, "ArrowLeft", false)).toBe(4);
    expect(keyStep(5, 100, "ArrowRight", true)).toBe(29);
    expect(keyStep(5, 100, "ArrowLeft", true)).toBe(0);
    expect(keyStep(90, 100, "ArrowRight", true)).toBe(99);
    expect(keyStep(5, 100, "End", false)).toBe(99);
    expect(keyStep(5, 100, "Home", false)).toBe(0);
    expect(keyStep(5, 100, "Enter", false)).toBeNull();
  });

  it("opens a suggestion around its nights, days or hours", () => {
    const frost = eventRange({
      kind: "late_frost",
      firstDay: "2025-04-04",
      lastDay: "2025-04-05",
      peakValue: -1.8,
      peakHourUtc: utc("2025-04-04T02:00:00Z"),
    });
    // 3 April 18:00 to 5 April 12:00 local.
    expect(frost).toEqual({ from: utc("2025-04-03T15:00:00Z"), to: utc("2025-04-05T09:00:00Z") });
    expect(indexOf(frost, utc("2025-04-04T02:00:00Z"))).toBe(11);
    const rain = eventRange({
      kind: "downpour",
      firstDay: "2025-06-10",
      lastDay: "2025-06-10",
      peakValue: 25,
      peakHourUtc: 0,
    });
    expect(rangeHours(rain)).toBe(24);
    // A ten-day heat wave keeps its peak within the seven days.
    const peak = utc("2025-07-28T12:00:00Z");
    const hot = eventRange({
      kind: "hot",
      firstDay: "2025-07-20",
      lastDay: "2025-07-29",
      peakValue: 41,
      peakHourUtc: peak,
    });
    expect(rangeHours(hot)).toBe(MAX_RANGE_HOURS);
    expect(hot.from).toBeLessThanOrEqual(peak);
    expect(hot.to).toBeGreaterThanOrEqual(peak);
  });
});

describe("frame and readout", () => {
  it("reads like the design's example", () => {
    const range = { from: utc("2025-04-04T02:00:00Z"), to: utc("2025-04-04T03:00:00Z") };
    const t = buildTimeline(
      [
        row("2025-04-04T02:00:00Z", {
          t_c: -1.8,
          precip_mm: 0,
          wind_u_ms: 1.414,
          wind_v_ms: -1.414,
        }),
      ],
      range,
    );
    const f = replayFrame(t, 0, GAZIANTEP);
    expect(f.frost).toBe("light");
    expect(f.precip).toBe("none");
    expect(f.sun.elevationDeg).toBeLessThan(0);
    expect(readout(f)).toBe("4 Nisan 2025 05:00 · −1,8 °C · yağış yok · rüzgâr KB 2 m/sn");
    const empty = replayFrame(t, 1, GAZIANTEP);
    expect(readout(empty)).toBe("4 Nisan 2025 06:00 · bu saat için veri yok");
    const rainy = replayFrame(
      buildTimeline(
        [row("2025-04-04T02:00:00Z", { precip_mm: 3.24, wind_u_ms: 0, wind_v_ms: 0.2 })],
        range,
      ),
      0,
      GAZIANTEP,
    );
    expect(rainy.precip).toBe("moderate");
    expect(readout(rainy)).toBe("4 Nisan 2025 05:00 · 5,0 °C · yağış 3,2 mm · rüzgâr sakin");
  });

  it("labels the suggestions", () => {
    expect(
      eventLabel({
        kind: "late_frost",
        firstDay: "2025-04-04",
        lastDay: "2025-04-05",
        peakValue: -1.8,
        peakHourUtc: 0,
      }),
    ).toBe("Geç don · 4–5 Nisan 2025 · en düşük −1,8 °C");
    expect(
      eventLabel({
        kind: "downpour",
        firstDay: "2025-06-10",
        lastDay: "2025-06-10",
        peakValue: 25.4,
        peakHourUtc: 0,
      }),
    ).toBe("Sağanak · 10 Haziran 2025 · 25 mm");
    expect(
      eventLabel({
        kind: "hot",
        firstDay: "2025-07-20",
        lastDay: "2025-07-20",
        peakValue: 39.04,
        peakHourUtc: 0,
      }),
    ).toBe("Sıcak gün · 20 Temmuz 2025 · en yüksek 39,0 °C");
    expect(formatDays("2025-04-30", "2025-05-01")).toBe("30 Nisan – 1 Mayıs 2025");
    expect(formatDays("2024-12-31", "2025-01-01")).toBe("31 Aralık 2024 – 1 Ocak 2025");
  });
});

describe("light over the terrain", () => {
  // A 3 x 3 field: a ridge running north-south in the middle column (+20 m).
  const field: TerrainField = {
    bbox: [37.37, 37.05, 37.373, 37.0527],
    cols: 3,
    rows: 3,
    dir: [0, 0, 0, 0, 0, 0, 0, 0, 0],
    speed: [0, 0, 0, 0, 0, 0, 0, 0, 0],
    acc: [0, 0, 0, 0, 0, 0, 0, 0, 0],
    elev: [0, 200, 0, 0, 200, 0, 0, 200, 0],
    elev_min_m: 850,
    slope: [0, 0, 0, 0, 0, 0, 0, 0, 0],
  };

  it("lights the slope facing a low eastern sun and shades the other one", () => {
    const sun = { azimuthDeg: 90, elevationDeg: 15 };
    const illum = illumination(field, sun);
    // Column 0 rises to the east (faces west), column 2 falls to the east (faces east).
    expect(illum[5]!).toBeGreaterThan(illum[3]!);
    const px = lightRgba(field, sun);
    expect(px.length).toBe(36);
    expect(px[3 * 4 + 3]!).toBeGreaterThan(px[5 * 4 + 3]!);
  });

  const flat: TerrainField = { ...field, elev: [300, 300, 300, 300, 300, 300, 300, 300, 300] };
  const east = (elevationDeg: number) => ({ azimuthDeg: 90, elevationDeg });
  const alphaAt = (f: TerrainField, elevationDeg: number, i: number) =>
    shadeAlpha(illumination(f, east(elevationDeg))[i]!, elevationDeg);

  it("leaves flat ground clear by day, however low the sun", () => {
    for (const el of [10, 30]) {
      for (let i = 0; i < 9; i++) expect(alphaAt(flat, el, i)).toBeCloseTo(0, 5);
      expect(nightAlpha(el)).toBe(0);
    }
  });

  it("shades only the slope turned away from the sun, more so when it is low", () => {
    // Column 0 faces west (away from the eastern sun), column 2 faces east.
    for (const el of [10, 30]) {
      expect(alphaAt(field, el, 3)).toBeGreaterThan(0.1);
      expect(alphaAt(field, el, 5)).toBe(0);
    }
    expect(alphaAt(field, 10, 3)).toBeGreaterThan(alphaAt(field, 30, 3));
  });

  it("draws no shade with the sun below the horizon and tints the night evenly", () => {
    for (const f of [flat, field]) {
      for (const el of [-3, -12]) {
        for (let i = 0; i < 9; i++) expect(alphaAt(f, el, i)).toBe(0);
      }
    }
    // Civil twilight: a faint tint at −3°, the full night at −12°.
    expect(nightAlpha(-3)).toBeGreaterThan(0);
    expect(nightAlpha(-3)).toBeLessThan(0.1);
    expect(nightAlpha(-6)).toBeCloseTo(NIGHT_ALPHA / 2);
    expect(nightAlpha(-12)).toBeCloseTo(NIGHT_ALPHA);
    expect(nightAlpha(0)).toBe(0);
  });
});

describe("chart", () => {
  it("breaks the line at missing hours, draws rain bars, the 0 °C line and day ticks", () => {
    const range = { from: utc("2025-04-03T19:00:00Z"), to: utc("2025-04-04T02:00:00Z") };
    const t = buildTimeline(
      [
        row("2025-04-03T19:00:00Z", { t_c: 2 }),
        row("2025-04-03T20:00:00Z", { t_c: 1, precip_mm: 1 }),
        row("2025-04-03T21:00:00Z", { t_c: 0.5, precip_mm: 2 }),
        row("2025-04-04T01:00:00Z", { t_c: -1 }),
        row("2025-04-04T02:00:00Z", { t_c: -1.8 }),
      ],
      range,
    );
    const g = replayChart(t);
    expect(g.line.match(/M/g)).toHaveLength(2);
    expect(g.bars).toHaveLength(2);
    expect(g.bars[1]!.height).toBeGreaterThan(g.bars[0]!.height);
    expect(g.zeroY).not.toBeNull();
    // Local midnight of 4 April is 21:00 UTC: slot 2.
    expect(g.days).toEqual([{ x: g.x(2), date: "2025-04-04" }]);
    const hot = { from: utc("2025-07-20T12:00:00Z"), to: utc("2025-07-20T13:00:00Z") };
    const warm = replayChart(buildTimeline([row("2025-07-20T12:00:00Z", { t_c: 38 })], hot));
    expect(warm.zeroY).toBeNull();
  });
});
