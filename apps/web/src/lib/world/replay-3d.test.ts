import { describe, expect, it } from "vitest";
import type { ReplayFrame } from "@/lib/replay/frame";
import { wind } from "@/lib/replay/weather";
import type { GroundGrid } from "./geometry";
import {
  BUDGET_RECOVER_MS,
  BUDGET_WINDOW_MS,
  downslope,
  FROST_HALF_M,
  FROST_RGB,
  groundBilinear,
  frostAt,
  frostMix,
  groundNormal,
  heightAboveGround,
  MAX_RAIN,
  MAX_SWAY_M,
  MAX_WATER,
  MIN_BUDGET,
  newBudget,
  newWater,
  pointFactor,
  pointLight,
  rainFor,
  REPLAY_POINT_GLSL,
  replayLook,
  restartBudget,
  stepBudget,
  skyColor,
  stepWater,
  sunVector,
  swayAmplitude,
  SWAY_HZ,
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

  it("samples the ground bilinearly between cell centres", () => {
    const g = slope();
    // Cell centres at 1, 3, 5 … m east: 5, 4.8, 4.6 … m high.
    expect(groundBilinear(g, 3, 9).z).toBeCloseTo(4.8);
    expect(groundBilinear(g, 4, 9).z).toBeCloseTo(4.7);
    expect(groundBilinear(g, 4.5, 9).z).toBeCloseTo(4.65);
    expect(groundBilinear(g, 4, 9).gx).toBeCloseTo(-0.1);
    expect(groundBilinear(g, 4, 9).gy).toBeCloseTo(0);
    // A ridge between two cells: the height changes smoothly across the edge.
    const z = new Float32Array(4).fill(0);
    z[1] = 1;
    const ridge: GroundGrid = { minE: 0, minN: 0, cell: 2, cols: 2, rows: 2, z };
    const left = groundBilinear(ridge, 1.99, 1).z;
    const right = groundBilinear(ridge, 2.01, 1).z;
    expect(Math.abs(right - left)).toBeLessThan(0.02);
    expect(groundBilinear(flat(), 3, 3)).toEqual({ z: 1, gx: 0, gy: 0 });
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

  it("moves water downhill and respawns it near the centre when its time is up", () => {
    const grid = slope();
    let seed = 1;
    const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const w = newWater(50, [9, 9], 4, rand);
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

describe("budget", () => {
  // Frames of `ms` from `from` for `forMs`; the time after the last one.
  function run(b: ReturnType<typeof newBudget>, from: number, ms: number, forMs: number) {
    const changes: number[] = [];
    let now = from;
    while (now < from + forMs) {
      now += ms;
      if (stepBudget(b, now, ms)) {
        changes.push(b.share);
        restartBudget(b, now);
      }
    }
    return { now, changes };
  }

  it("keeps the whole count at 60 and at 30 frames a second", () => {
    const b = newBudget(0);
    expect(run(b, 0, 16.7, 10_000).changes).toEqual([]);
    const phone = newBudget(0);
    expect(run(phone, 0, 33.4, 10_000).changes).toEqual([]);
    expect(phone.share).toBe(1);
  });

  it("halves after a slow window, down to a quarter", () => {
    const b = newBudget(0);
    const { changes } = run(b, 0, 60, BUDGET_WINDOW_MS * 4);
    expect(changes.slice(0, 2)).toEqual([0.5, MIN_BUDGET]);
    expect(b.share).toBe(MIN_BUDGET);
  });

  it("ignores a hidden tab coming back and starts the window again", () => {
    const b = newBudget(0);
    run(b, 0, 16.7, 1500);
    // 30 s away: one huge gap, then normal frames.
    expect(stepBudget(b, 31_500, 30_000)).toBe(false);
    expect(b.ema).toBe(0);
    expect(b.judgeAt).toBe(31_500 + BUDGET_WINDOW_MS);
    expect(run(b, 31_500, 16.7, 5000).changes).toEqual([]);
    expect(b.share).toBe(1);
  });

  it("a slow frame or two right after a restart (shaders compiling) does not halve", () => {
    const b = newBudget(0);
    run(b, 0, 16.7, 1900);
    restartBudget(b, 1900);
    // Two slow frames right after the restart, then normal ones.
    stepBudget(b, 2100, 200);
    stepBudget(b, 2300, 200);
    expect(run(b, 2300, 16.7, 3000).changes).toEqual([]);
    expect(b.share).toBe(1);
  });

  it("steps back up one level after a sustained fast period", () => {
    const b = newBudget(0);
    run(b, 0, 60, BUDGET_WINDOW_MS * 2 + 100);
    expect(b.share).toBe(MIN_BUDGET);
    const fast = run(b, 10_000, 16.7, BUDGET_RECOVER_MS + 500);
    expect(fast.changes).toEqual([0.5]);
    const again = run(b, fast.now, 16.7, BUDGET_RECOVER_MS + 500);
    expect(again.changes).toEqual([1]);
    // Whole: no step above it.
    expect(run(b, again.now, 16.7, BUDGET_RECOVER_MS * 2).changes).toEqual([]);
  });

  it("does not step up while frames are merely acceptable", () => {
    const b = newBudget(0);
    run(b, 0, 60, BUDGET_WINDOW_MS * 2 + 100);
    const share = b.share;
    expect(run(b, 10_000, 33.4, BUDGET_RECOVER_MS * 3).changes).toEqual([]);
    expect(b.share).toBe(share);
  });
});

describe("the shader's per-point part", () => {
  // The numbers written into the GLSL (four decimals).
  const numbers = (pattern: RegExp) => {
    const m = REPLAY_POINT_GLSL.match(pattern);
    expect(m).not.toBeNull();
    return m!.slice(1).map(Number);
  };

  it("fades the frost with height as frostAt does, towards FROST_RGB", () => {
    const [half] = numbers(/uFrost \/ \(1\.0 \+ h \/ ([\d.]+)\)/);
    for (const h of [0, 0.5, 2, 5]) expect(0.5 / (1 + h / half!)).toBeCloseTo(frostAt(0.5, h), 4);
    const rgb = numbers(/mix\(lit, vec3\(([\d.]+), ([\d.]+), ([\d.]+)\), frost\)/);
    rgb.forEach((c, i) => expect(c).toBeCloseTo(FROST_RGB[i]!, 4));
  });

  it("lights as pointFactor does", () => {
    expect(REPLAY_POINT_GLSL).toContain("float lambert = max(0.0, dot(normal, uSun));");
    expect(REPLAY_POINT_GLSL).toContain("uBright * (uAmbient + uDirect * lambert)");
    const light = pointLight(30);
    const sun = sunVector({ azimuthDeg: 90, elevationDeg: 30 });
    const n: [number, number, number] = [0, 1, 0];
    const lambert = Math.max(0, n[0] * sun[0] + n[1] * sun[1] + n[2] * sun[2]);
    expect(light.brightness * (light.ambient + light.direct * lambert)).toBeCloseTo(
      pointFactor(light, n, sun),
    );
  });

  it("sways as swayAmplitude does, at SWAY_HZ", () => {
    const [max, perMs] = numbers(/float amp = min\(([\d.]+), ([\d.]+) \* uWindSpeed \* h\)/);
    for (const [wind, h] of [
      [4, 1],
      [8, 3],
      [40, 20],
    ] as const) {
      expect(Math.min(max!, perMs! * wind * h)).toBeCloseTo(swayAmplitude(wind, h), 4);
    }
    const [omega] = numbers(/sin\(uTime \* ([\d.]+) \+ phase\)/);
    expect(omega).toBeCloseTo(2 * Math.PI * SWAY_HZ, 3);
    expect(REPLAY_POINT_GLSL).toContain("vec3(uWindDir.x, 0.0, uWindDir.y)");
  });
});
