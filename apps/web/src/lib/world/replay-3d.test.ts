import { describe, expect, it } from "vitest";
import type { ReplayFrame } from "@/lib/replay/frame";
import { wind } from "@/lib/replay/weather";
import type { GroundGrid } from "./geometry";
import {
  downslope,
  FROST_HALF_M,
  frostAt,
  frostMix,
  groundNormal,
  heightAboveGround,
  MAX_RAIN,
  MAX_SWAY_M,
  MAX_WATER,
  MIN_BUDGET,
  newWater,
  nextBudget,
  pointFactor,
  pointLight,
  rainFor,
  replayLook,
  skyColor,
  stepWater,
  sunVector,
  swayAmplitude,
  waterFor,
} from "./replay-3d";

const luminance = ([r, g, b]: readonly number[]) => 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;

// A 10 × 10 grid of 2 m cells, falling 0.1 m per metre towards the east.
function slope(): GroundGrid {
  const cols = 10;
  const rows = 10;
  const z = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) z[r * cols + c] = 5 - c * 0.2;
  return { minE: 0, minN: 0, cell: 2, cols, rows, z };
}
const flat = (): GroundGrid => ({
  minE: 0,
  minN: 0,
  cell: 2,
  cols: 4,
  rows: 4,
  z: new Float32Array(16).fill(1),
});

function frame(over: Partial<ReplayFrame> = {}): ReplayFrame {
  return {
    hourUtc: 0,
    hour: {
      hourUtc: 0,
      tC: 10,
      dewpointC: null,
      precipMm: 0,
      windU: 0,
      windV: 0,
      status: "final",
    },
    sun: { azimuthDeg: 180, elevationDeg: 40 },
    precip: "none",
    frost: "none",
    wind: wind(0, 0),
    ...over,
  };
}

describe("sky", () => {
  it("is dark navy at night, warm at dawn and light by day", () => {
    const night = skyColor(-20);
    expect(luminance(night)).toBeLessThan(0.08);
    expect(night[2]).toBeGreaterThan(night[0]);
    const dawn = skyColor(2);
    expect(dawn[0]).toBeGreaterThan(dawn[2]);
    expect(dawn[0]).toBeGreaterThan(dawn[1]);
    const day = skyColor(45);
    expect(luminance(day)).toBeGreaterThan(0.6);
    expect(day[2]).toBeGreaterThan(day[0]);
    // Continuous: no jump across the horizon.
    expect(Math.abs(luminance(skyColor(0.01)) - luminance(skyColor(-0.01)))).toBeLessThan(0.01);
    for (const c of [...night, ...dawn, ...day]) {
      expect(c).toBeGreaterThanOrEqual(0);
      expect(c).toBeLessThanOrEqual(1);
    }
  });
});

describe("point light", () => {
  it("dims the points at night, warms them at a low sun, is neutral by day", () => {
    const night = pointLight(-20);
    const dawn = pointLight(3);
    const day = pointLight(45);
    expect(night.brightness).toBeLessThan(0.4);
    expect(day.brightness).toBe(1);
    expect(dawn.brightness).toBeGreaterThan(night.brightness);
    expect(dawn.brightness).toBeLessThan(day.brightness);
    expect(night.tint[2]).toBeGreaterThan(night.tint[0]);
    expect(dawn.tint[0]).toBeGreaterThan(dawn.tint[2]);
    expect(day.tint).toEqual([1, 1, 1]);
    // No direct light once the sun is down.
    expect(night.direct).toBe(0);
    expect(day.direct).toBeGreaterThan(0);
  });

  it("lights ground facing the sun more than ground turned away, never by night", () => {
    const sun = sunVector({ azimuthDeg: 90, elevationDeg: 30 });
    // Scene axes: x east, y up, z south.
    expect(sun[0]).toBeGreaterThan(0.8);
    expect(sun[1]).toBeCloseTo(0.5);
    const day = pointLight(30);
    const facing = pointFactor(day, [0.5, 0.86, 0], sun);
    const away = pointFactor(day, [-0.5, 0.86, 0], sun);
    expect(facing).toBeGreaterThan(away);
    const night = pointLight(-20);
    expect(pointFactor(night, [0.5, 0.86, 0], sun)).toBeCloseTo(
      pointFactor(night, [-0.5, 0.86, 0], sun),
    );
    // Midday on flat ground keeps the photo's own brightness.
    const noon = pointLight(60);
    const up = pointFactor(noon, [0, 1, 0], sunVector({ azimuthDeg: 180, elevationDeg: 60 }));
    expect(up).toBeGreaterThan(0.95);
    expect(up).toBeLessThan(1.15);
  });
});

describe("ground", () => {
  it("has an up normal on flat ground and tilts towards the downhill side", () => {
    expect(groundNormal(flat(), 3, 3)).toEqual([0, 0, 1]);
    const n = groundNormal(slope(), 9, 9);
    // East-north-up: the ground falls towards the east.
    expect(n[0]).toBeGreaterThan(0);
    expect(n[1]).toBeCloseTo(0);
    expect(Math.hypot(...n)).toBeCloseTo(1);
  });

  it("measures heights above the ground, never below it", () => {
    expect(heightAboveGround(flat(), 3, 3, 3)).toBe(2);
    expect(heightAboveGround(flat(), 3, 3, 0.5)).toBe(0);
  });

  it("finds the way down", () => {
    const d = downslope(slope(), 9, 9);
    expect(d.e).toBeCloseTo(1);
    expect(d.n).toBeCloseTo(0);
    expect(d.slope).toBeCloseTo(0.1);
    expect(downslope(flat(), 3, 3).slope).toBe(0);
  });
});

describe("frost", () => {
  it("blends only below 0 °C, stronger at −2 °C and below", () => {
    expect(frostMix(null)).toBe(0);
    expect(frostMix(0)).toBe(0);
    expect(frostMix(3)).toBe(0);
    const light = frostMix(-0.5);
    const strong = frostMix(-2);
    expect(light).toBeGreaterThan(0);
    expect(strong).toBeGreaterThan(light);
    expect(frostMix(-1.99)).toBe(light);
    expect(frostMix(-8)).toBe(strong);
  });

  it("fades with height: full on the ground, half at 2 m", () => {
    expect(frostAt(0.5, 0)).toBe(0.5);
    expect(frostAt(0.5, FROST_HALF_M)).toBeCloseTo(0.25);
    expect(FROST_HALF_M).toBe(2);
    expect(frostAt(0.5, 4)).toBeLessThan(frostAt(0.5, 1));
    expect(frostAt(0.5, -1)).toBe(0.5);
    expect(frostAt(0, 0)).toBe(0);
  });
});

describe("sway", () => {
  it("is zero at the trunk foot and grows with height and wind", () => {
    expect(swayAmplitude(8, 0)).toBe(0);
    expect(swayAmplitude(8, -0.5)).toBe(0);
    expect(swayAmplitude(0, 4)).toBe(0);
    expect(swayAmplitude(8, 2)).toBeGreaterThan(swayAmplitude(8, 1));
    expect(swayAmplitude(8, 1)).toBeGreaterThan(0);
    expect(swayAmplitude(8, 2)).toBeGreaterThan(swayAmplitude(4, 2));
    expect(swayAmplitude(40, 20)).toBe(MAX_SWAY_M);
  });
});

describe("rain and surface water", () => {
  it("draws more and faster streaks for heavier rain, within the phone limit", () => {
    expect(rainFor("none", false).count).toBe(0);
    const light = rainFor("light", false);
    const moderate = rainFor("moderate", false);
    const heavy = rainFor("heavy", false);
    expect(light.count).toBeGreaterThan(0);
    expect(moderate.count).toBeGreaterThan(light.count);
    expect(heavy.count).toBeGreaterThan(moderate.count);
    expect(heavy.speed).toBeGreaterThan(light.speed);
    expect(heavy.count).toBeLessThanOrEqual(MAX_RAIN);
    expect(MAX_RAIN).toBe(3000);
    expect(waterFor("none", false).count).toBe(0);
    expect(waterFor("heavy", false).count).toBeGreaterThan(waterFor("light", false).count);
    expect(waterFor("heavy", false).count).toBeLessThanOrEqual(MAX_WATER);
    expect(MAX_WATER).toBe(2000);
  });

  it("halves the counts while frames take longer than 33 ms", () => {
    expect(nextBudget(1, 20)).toBe(1);
    expect(nextBudget(1, 40)).toBe(0.5);
    expect(nextBudget(0.5, 40)).toBe(0.25);
    expect(nextBudget(MIN_BUDGET, 80)).toBe(MIN_BUDGET);
    expect(rainFor("heavy", false, 0.5).count).toBe(rainFor("heavy", false).count / 2);
    expect(waterFor("heavy", false, 0.5).count).toBe(waterFor("heavy", false).count / 2);
  });

  it("moves water downhill and respawns it near the centre when its time is up", () => {
    const grid = slope();
    let seed = 1;
    const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const w = newWater(50, [9, 9], 4, grid, rand);
    const before = Array.from(w.e.slice(0, 50));
    stepWater(w, grid, 0.5, 0.4, [9, 9], 4, rand);
    let east = 0;
    for (let i = 0; i < 50; i++) if (w.e[i]! > before[i]!) east++;
    // Every particle not respawned this step moved east (downhill).
    expect(east).toBeGreaterThan(40);
    // Long enough: every particle has been respawned within reach of the centre.
    for (let k = 0; k < 40; k++) stepWater(w, grid, 0.5, 0.4, [9, 9], 4, rand);
    for (let i = 0; i < 50; i++) {
      expect(Math.hypot(w.e[i]! - 9, w.n[i]! - 9)).toBeLessThan(4 + 0.4 * 1.5 * 6 + 0.01);
    }
  });
});

describe("replayLook", () => {
  it("turns an hour of the replay into what the scene draws", () => {
    const look = replayLook(
      frame({
        sun: { azimuthDeg: 90, elevationDeg: -15 },
        precip: "heavy",
        frost: "strong",
        hour: {
          hourUtc: 0,
          tC: -3,
          dewpointC: null,
          precipMm: 12,
          windU: 3,
          windV: 4,
          status: "final",
        },
        wind: wind(3, 4),
      }),
      false,
    );
    expect(look.sky).toEqual(skyColor(-15));
    expect(look.frost).toBe(frostMix(-3));
    expect(look.rain.count).toBe(rainFor("heavy", false).count);
    expect(look.water.count).toBe(waterFor("heavy", false).count);
    expect(look.wind.speedMs).toBeCloseTo(5);
    // Towards the north-east: scene x east, z south.
    expect(look.wind.x).toBeCloseTo(0.6);
    expect(look.wind.z).toBeCloseTo(-0.8);
    expect(look.sway).toBe(true);
    expect(look.animate).toBe(true);
  });

  it("draws no rain, water or sway with reduced motion; light and frost still follow", () => {
    const f = frame({
      sun: { azimuthDeg: 120, elevationDeg: 3 },
      precip: "moderate",
      wind: wind(5, 0),
      hour: {
        hourUtc: 0,
        tC: -1,
        dewpointC: null,
        precipMm: 5,
        windU: 5,
        windV: 0,
        status: "final",
      },
    });
    const look = replayLook(f, true);
    expect(look.rain.count).toBe(0);
    expect(look.water.count).toBe(0);
    expect(look.sway).toBe(false);
    expect(look.animate).toBe(false);
    expect(look.sky).toEqual(skyColor(3));
    expect(look.brightness).toBe(pointLight(3).brightness);
    expect(look.frost).toBe(frostMix(-1));
    expect(rainFor("heavy", true).count).toBe(0);
    expect(waterFor("heavy", true).count).toBe(0);
  });

  it("is calm and dry for an hour without data", () => {
    const look = replayLook(frame({ hour: null, wind: null }), false);
    expect(look.frost).toBe(0);
    expect(look.rain.count).toBe(0);
    expect(look.wind.speedMs).toBe(0);
    expect(look.sway).toBe(false);
    expect(look.animate).toBe(false);
  });
});
