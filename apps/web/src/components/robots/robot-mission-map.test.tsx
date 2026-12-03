import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { siteOverlays } from "./robot-mission-map";

// The order vector's site (supabase/testing/robot.sql as dispatched).
const vector = JSON.parse(
  readFileSync(
    resolve(__dirname, "../../../../../docs/robot-protocol/v1/vectors/valid/order.json"),
    "utf8",
  ),
);

describe("site overlays", () => {
  const o = siteOverlays(vector.site);

  it("the area is the boundary", () => {
    expect(o.boundary?.[0]).toEqual({ lat: 37.06, lon: 37.38 });
    expect(o.boundary!.length).toBeGreaterThanOrEqual(4);
  });

  it("tree obstacles are slots by their code", () => {
    expect(o.slots.map((s) => s.code)).toEqual(["S1-1", "S1-2", "S1-3", "S2-1", "S2-2", "S2-3"]);
    expect(o.slots.every((s) => s.state === "tree")).toBe(true);
  });

  it("keep-outs are outlines, points of interest points", () => {
    expect(o.zones.map((z) => [z.kind, z.geometry.type])).toEqual([
      ["no_go", "LineString"],
      ["entry_point", "Point"],
    ]);
  });

  it("an empty site has nothing", () => {
    expect(siteOverlays({ type: "FeatureCollection", features: [] })).toEqual({
      boundary: null,
      slots: [],
      zones: [],
    });
  });
});
