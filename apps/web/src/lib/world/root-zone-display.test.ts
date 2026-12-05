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
  soilBlockRadius,
  upperOpacity,
  UPPER_MAX_OPACITY,
} from "./root-zone-display";

// The cross-section display of root-zone-v1 (docs/uzman-ajan-onerileri.md 13.12).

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
    expect(DEEP_MAX_OPACITY).toBe(0.45);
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

describe("crownEdgeRadius", () => {
  it("is the measured crown's radius for a crown-drawn zone only", () => {
    expect(crownEdgeRadius(zone, 4)).toBe(2);
    expect(crownEdgeRadius(fromHeight, 4)).toBeNull();
    expect(crownEdgeRadius(zone, null)).toBeNull();
    expect(crownEdgeRadius({ kind: "none", reason: "no_crown" }, 4)).toBeNull();
  });
});

describe("rootLabelAnchors", () => {
  it("puts the words inside their layers", () => {
    if (zone.kind !== "zone") throw new Error("zone");
    const a = rootLabelAnchors(zone, 2);
    expect(upperOpacity(zone, a.upper.r, a.upper.d)).toBeGreaterThan(0.5);
    // The deep pill hangs from the deep layer's bottom edge, under the
    // upper layer; just above it the deep layer is drawn.
    expect(a.deep.below).toBeGreaterThan(zone.D1);
    expect(deepOpacity(zone, a.deep.r, a.deep.below, a.deep.below)).toBe(0);
    expect(deepOpacity(zone, a.deep.r, a.deep.below - 0.2, a.deep.below - 0.2)).toBeGreaterThan(
      0.2,
    );
    expect(a.crown).toEqual({ r: 2 });
    expect(rootLabelAnchors(zone, null).crown).toBeNull();
  });
});
