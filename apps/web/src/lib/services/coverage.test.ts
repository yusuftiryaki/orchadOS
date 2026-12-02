import { describe, expect, it } from "vitest";
import { areaGeometry, coveragePercent, outerRing } from "./coverage";

describe("coverage percent", () => {
  it("whole percent, rounded down: a coverage is never overstated", () => {
    expect(coveragePercent(0.876)).toBe(87);
    expect(coveragePercent(0.999)).toBe(99);
    expect(coveragePercent(1)).toBe(100);
    expect(coveragePercent(0.29)).toBe(29);
    expect(coveragePercent(0)).toBe(0);
  });
});

describe("area geometry", () => {
  const square = [
    [
      [37.38, 37.06],
      [37.3801, 37.06],
      [37.3801, 37.0601],
      [37.38, 37.06],
    ],
  ];

  it("keeps polygons and multipolygons, nothing else", () => {
    expect(areaGeometry({ type: "Polygon", coordinates: square })).toEqual({
      type: "Polygon",
      coordinates: square,
    });
    expect(areaGeometry({ type: "MultiPolygon", coordinates: [] })).toEqual({
      type: "MultiPolygon",
      coordinates: [],
    });
    expect(areaGeometry({ type: "Point", coordinates: [37.38, 37.06] })).toBeNull();
    expect(areaGeometry({ type: "Polygon" })).toBeNull();
    expect(areaGeometry(null)).toBeNull();
  });

  it("outer ring as lat/lon: the polygon's, or the first polygon's of a multipolygon", () => {
    const ring = [
      { lat: 37.06, lon: 37.38 },
      { lat: 37.06, lon: 37.3801 },
      { lat: 37.0601, lon: 37.3801 },
      { lat: 37.06, lon: 37.38 },
    ];
    expect(outerRing({ type: "Polygon", coordinates: square })).toEqual(ring);
    expect(outerRing({ type: "MultiPolygon", coordinates: [square] })).toEqual(ring);
    expect(outerRing({ type: "MultiPolygon", coordinates: [] })).toBeNull();
  });
});
