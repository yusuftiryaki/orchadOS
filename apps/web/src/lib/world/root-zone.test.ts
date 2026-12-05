import { describe, expect, it } from "vitest";
import {
  deepOpacity,
  DEEP_MAX_OPACITY,
  edgeFade,
  monthsBefore,
  ROOT_ZONE_METHOD,
  rootZone,
  sameShape,
  upperOpacity,
  UPPER_MAX_OPACITY,
  type RootZoneInput,
} from "./root-zone";

// root-zone-v1 (docs/uzman-ajan-onerileri.md 13.2, 13.3).

const input = (over: Partial<RootZoneInput>): RootZoneInput => ({
  crownDiameterM: null,
  treeHeightM: null,
  irrigation: "rainfed",
  generalClass: null,
  crownFromVisitDate: null,
  ...over,
});

const zoneOf = (over: Partial<RootZoneInput>) => {
  const z = rootZone(input(over));
  if (z.kind !== "zone") throw new Error(`no zone: ${z.reason}`);
  return z;
};

describe("rootZone", () => {
  it("is named root-zone-v1", () => {
    expect(ROOT_ZONE_METHOD).toBe("root-zone-v1");
  });

  // 13.2 examples (m). The table rounds to one decimal: the young tree's R1
  // is 1.5 × 1.25 = 1.875 (shown as 1.9).
  it.each([
    ["seedling, crown 1 m, rainfed", 1, "rainfed", [0.75, 0.3, 0.5, 0.6]],
    ["young, crown 2.5 m, rainfed", 2.5, "rainfed", [1.875, 0.6, 1.25, 1.25]],
    ["bearing, crown 5 m, rainfed", 5, "rainfed", [3.75, 0.6, 2.5, 2.0]],
    ["bearing, crown 5 m, irrigated", 5, "irrigated", [2.5, 0.75, 1.5, 1.5]],
    ["old, crown 8 m, rainfed", 8, "rainfed", [6.0, 0.6, 4.0, 2.0]],
  ] as const)("%s", (_, crown, irrigation, [R1, D1, R2, D2]) => {
    const z = zoneOf({ crownDiameterM: crown, irrigation });
    expect(z.R1).toBeCloseTo(R1, 2);
    expect(z.D1).toBeCloseTo(D1, 2);
    expect(z.R2).toBeCloseTo(R2, 2);
    expect(z.D2).toBeCloseTo(D2, 2);
    expect(z.source).toBe("crown");
  });

  it("matches the 13.2 table as printed within its rounding", () => {
    expect(Math.abs(zoneOf({ crownDiameterM: 2.5 }).R1 - 1.9)).toBeLessThan(0.05);
  });

  it("keeps every size inside the 13.3 limits", () => {
    for (const irrigation of ["rainfed", "irrigated", "unknown"] as const) {
      for (let c = 0.3; c <= 12; c += 0.1) {
        const z = zoneOf({ crownDiameterM: c, irrigation });
        expect(z.R1).toBeGreaterThanOrEqual(0.5);
        expect(z.R1).toBeLessThanOrEqual(6);
        expect(z.R2).toBeGreaterThanOrEqual(0.3);
        expect(z.R2).toBeLessThanOrEqual(Math.min(4, z.R1));
        expect(z.D1).toBeGreaterThanOrEqual(0.3);
        expect(z.D1).toBeLessThanOrEqual(0.75);
        expect(z.D2).toBeGreaterThanOrEqual(0.6);
        expect(z.D2).toBeLessThanOrEqual(2);
      }
    }
  });

  it("falls back to the height (factor 1.0) without a crown diameter", () => {
    const z = zoneOf({ treeHeightM: 5 });
    expect(z.source).toBe("height");
    expect(z.R1).toBeCloseTo(3.75, 6);
  });

  it("treats an out-of-range crown as missing", () => {
    expect(zoneOf({ crownDiameterM: 0.2, treeHeightM: 2 }).source).toBe("height");
    expect(zoneOf({ crownDiameterM: 13, treeHeightM: 2 }).source).toBe("height");
    expect(rootZone(input({ crownDiameterM: 13 }))).toEqual({ kind: "none", reason: "no_crown" });
  });

  it("draws nothing without a measure, or with an out-of-range height", () => {
    expect(rootZone(input({}))).toEqual({ kind: "none", reason: "no_crown" });
    expect(rootZone(input({ treeHeightM: 0.4 }))).toEqual({ kind: "none", reason: "no_crown" });
    expect(rootZone(input({ treeHeightM: 11 }))).toEqual({ kind: "none", reason: "no_crown" });
  });

  it("draws nothing for a dead or absent tree", () => {
    for (const generalClass of ["dead", "absent"] as const) {
      expect(rootZone(input({ crownDiameterM: 5, generalClass }))).toEqual({
        kind: "none",
        reason: "dead_or_missing",
      });
    }
    expect(zoneOf({ crownDiameterM: 5, generalClass: "problem" }).R1).toBeCloseTo(3.75, 6);
  });

  it("unknown irrigation takes the rainfed numbers and says so", () => {
    const unknown = zoneOf({ crownDiameterM: 5, irrigation: "unknown" });
    const rainfed = zoneOf({ crownDiameterM: 5, irrigation: "rainfed" });
    expect([unknown.R1, unknown.D1, unknown.R2, unknown.D2]).toEqual([
      rainfed.R1,
      rainfed.D1,
      rainfed.R2,
      rainfed.D2,
    ]);
    expect(unknown.irrigationUnknown).toBe(true);
    expect(rainfed.irrigationUnknown).toBe(false);
  });

  it("carries the fallback scan's day", () => {
    expect(zoneOf({ crownDiameterM: 3, crownFromVisitDate: "2025-08-01" }).crownFromVisitDate).toBe(
      "2025-08-01",
    );
  });

  it("compares shapes", () => {
    const a = rootZone(input({ crownDiameterM: 5 }));
    expect(sameShape(a, rootZone(input({ crownDiameterM: 5 })))).toBe(true);
    expect(sameShape(a, rootZone(input({ crownDiameterM: 4 })))).toBe(false);
  });
});

describe("opacity rules (13.4)", () => {
  const z = { R1: 3, D1: 0.6, R2: 2, D2: 2 };
  it("fades over the outer 30 %", () => {
    expect(edgeFade(0)).toBe(1);
    expect(edgeFade(0.7)).toBe(1);
    expect(edgeFade(0.85)).toBeCloseTo(0.5, 6);
    expect(edgeFade(1)).toBe(0);
  });
  it("caps the upper layer at 30 % and the deep at 15 %", () => {
    expect(upperOpacity(z, 0, 0.1)).toBeCloseTo(UPPER_MAX_OPACITY, 6);
    expect(upperOpacity(z, 0, -0.1)).toBe(0);
    expect(upperOpacity(z, 3.1, 0.1)).toBe(0);
    expect(deepOpacity(z, 0, 1, 1)).toBeCloseTo(DEEP_MAX_OPACITY, 6);
    // Not inside the upper layer's depth.
    expect(deepOpacity(z, 0, 0.3, 0.3)).toBe(0);
  });
  it("rounds the upper layer's lower edge", () => {
    // In the corner square but outside the rounding circle.
    expect(upperOpacity(z, 2.99, 0.59)).toBe(0);
  });
});

describe("monthsBefore", () => {
  it("counts calendar months, clamping the day", () => {
    expect(monthsBefore("2026-01-15T09:00:00Z", 18).toISOString()).toBe("2024-07-15T09:00:00.000Z");
    expect(monthsBefore("2026-08-31T00:00:00Z", 18).toISOString()).toBe("2025-02-28T00:00:00.000Z");
  });
});
