import { describe, expect, it } from "vitest";
import { rootZone } from "./root-zone";
import {
  crownEdgeRadius,
  deepOpacity,
  DEEP_MAX_OPACITY,
  edgeFade,
  FIBRE_UNDERLAY,
  rootCoverage,
  rootLabelAnchors,
  soilBlockDepth,
  soilBlockRadius,
  upperOpacity,
  UPPER_MAX_OPACITY,
} from "./root-zone-display";

// The cross-section display of the schematic root zone (docs/uzman-ajan-onerileri.md 13.12; sizes per species,
// 13.13).

const z = { R1: 3, D1: 0.6, R2: 2, D2: 2 };
const zone = rootZone({
  crownDiameterM: 4,
  treeHeightM: 3,
  irrigation: "rainfed",
  generalClass: null,
  crownFromVisitDate: null,
});
const fromHeight = rootZone({
  crownDiameterM: null,
  treeHeightM: 3,
  irrigation: "rainfed",
  generalClass: null,
  crownFromVisitDate: null,
});

describe("display constants (13.12)", () => {
  it("are the readable ones", () => {
    expect(UPPER_MAX_OPACITY).toBe(0.85);
    expect(DEEP_MAX_OPACITY).toBe(0.8);
  });
});

describe("edgeFade", () => {
  it("fades over the outer 15 %", () => {
    expect(edgeFade(0)).toBe(1);
    expect(edgeFade(0.85)).toBe(1);
    expect(edgeFade(0.925)).toBeCloseTo(0.5, 6);
    expect(edgeFade(1)).toBe(0);
    expect(edgeFade(1.2)).toBe(0);
  });
});

describe("upperOpacity and deepOpacity", () => {
  it("caps the upper layer at 85 % and the deep at 45 %", () => {
    expect(upperOpacity(z, 0, 0.1)).toBeCloseTo(UPPER_MAX_OPACITY, 6);
    expect(upperOpacity(z, 2, 0.2)).toBeCloseTo(UPPER_MAX_OPACITY, 6);
    expect(upperOpacity(z, 0, -0.1)).toBe(0);
    expect(upperOpacity(z, 3.1, 0.1)).toBe(0);
    expect(deepOpacity(z, 0, 1, 1)).toBeCloseTo(DEEP_MAX_OPACITY, 6);
  });
  it("keeps the shape rule: rounded lower edge, deep only below D1", () => {
    expect(upperOpacity(z, 2.99, 0.59)).toBe(0);
    expect(deepOpacity(z, 0, 0.3, 0.3)).toBe(0);
    expect(deepOpacity(z, 0, -0.1, 0.7)).toBe(0);
    expect(deepOpacity(z, 2.1, 1, 1)).toBe(0);
  });
  it("is densest in the shallow wide band, not at the trunk's depth", () => {
    // Under the crown edge in the upper soil vs. deep at the trunk.
    expect(upperOpacity(z, 2, 0.3)).toBeGreaterThan(deepOpacity(z, 0, 1.2, 1.2));
  });
});

describe("rootCoverage", () => {
  it("is the underlay between strokes and the full opacity on one", () => {
    expect(rootCoverage(0.85, 0, 0, 0)).toBeCloseTo(0.85 * FIBRE_UNDERLAY, 6);
    expect(rootCoverage(0.85, 0, 1, 0)).toBeCloseTo(0.85, 6);
    expect(rootCoverage(0, 0, 1, 1)).toBe(0);
  });
  it("stacks the layers as veils, never past 1", () => {
    expect(rootCoverage(0.85, 0.45, 1, 1)).toBeCloseTo(1 - 0.15 * 0.55, 6);
    expect(rootCoverage(1, 1, 2, 2)).toBe(1);
  });
});

describe("soilBlockRadius", () => {
  it("is R1 + 0.6 m with a zone, else the surface's", () => {
    if (zone.kind !== "zone") throw new Error("zone");
    expect(soilBlockRadius(zone, 2)).toBeCloseTo(zone.R1 + 0.6, 9);
    expect(soilBlockRadius({ kind: "none", reason: "no_crown" }, 2)).toBe(2);
    expect(soilBlockRadius(null, 2.5)).toBe(2.5);
  });
});

describe("soilBlockDepth", () => {
  it("is D2 + 0.6 m, at least 1.2 m, with the zone drawn; else 2.5 m", () => {
    expect(soilBlockDepth({ ...zone, D2: 1.5 } as typeof zone)).toBeCloseTo(2.1, 9);
    expect(soilBlockDepth({ ...zone, D2: 0.6 } as typeof zone)).toBeCloseTo(1.2, 9);
    expect(soilBlockDepth({ kind: "none", reason: "no_crown" })).toBe(2.5);
    expect(soilBlockDepth(null)).toBe(2.5);
  });
});

describe("crownEdgeRadius", () => {
  it("is the measured crown's radius for a crown-drawn zone only", () => {
    expect(crownEdgeRadius(zone, 4)).toBe(2);
    expect(crownEdgeRadius(fromHeight, 4)).toBeNull();
    expect(crownEdgeRadius(zone, null)).toBeNull();
    expect(crownEdgeRadius({ kind: "none", reason: "no_crown" }, 4)).toBeNull();
  });
});

describe("rootLabelAnchors", () => {
  it("puts the upper word on its band and the others beside their lines", () => {
    for (const irrigation of ["rainfed", "irrigated"] as const) {
      for (const crown of [1, 2.5, 4.5, 8]) {
        const z = rootZone({
          crownDiameterM: crown,
          treeHeightM: 3,
          irrigation,
          generalClass: null,
          crownFromVisitDate: null,
        });
        if (z.kind !== "zone") throw new Error("zone");
        const a = rootLabelAnchors(z, crown / 2);
        expect(upperOpacity(z, a.upper.r, a.upper.d)).toBeGreaterThan(0.5);
        // The deep pill: just outside R2 at mid-depth between D1 and D2.
        expect(a.deep.below).toBeCloseTo((z.D1 + z.D2) / 2, 9);
        expect(a.deep.r).toBeGreaterThan(z.R2);
        // Its leader ends where the deep layer is drawn whole.
        expect(deepOpacity(z, a.deep.leaderR, a.deep.below, a.deep.below)).toBeCloseTo(
          DEEP_MAX_OPACITY,
          6,
        );
        // "Taç kenarı" just outside the line, towards the rim.
        expect(a.crown!.r).toBeGreaterThan(crown / 2);
        expect(a.crown!.r).toBeLessThan(crown / 2 + 0.2);
      }
    }
    if (zone.kind !== "zone") throw new Error("zone");
    expect(rootLabelAnchors(zone, null).crown).toBeNull();
  });
});
