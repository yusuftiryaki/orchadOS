import { describe, expect, it } from "vitest";
import {
  coordsOf,
  distanceM,
  edgeProblems,
  lineLengthM,
  metersPerPixel,
  nearestNode,
  parsePathInput,
  parseRouteImport,
  selfIntersects,
  snapPoint,
  type LonLat,
  type NetNode,
} from "./network";

// A synthetic place (no real field): 1e-5° of latitude ≈ 1.11 m.
const A: LonLat = [37.38, 37.06];
const J: LonLat = [37.38, 37.061];

function node(over: Partial<NetNode> & { id: string; lon: number; lat: number }): NetNode {
  return {
    kind: "junction",
    name: over.id,
    active: true,
    stationKind: null,
    parcelId: null,
    ...over,
  };
}

const nodes: NetNode[] = [
  node({ id: "st", kind: "station", stationKind: "charge", lon: A[0], lat: A[1] }),
  node({ id: "j", lon: J[0], lat: J[1] }),
  node({ id: "off", lon: 37.39, lat: 37.07, active: false }),
];

describe("distances", () => {
  it("measures metres on the ground", () => {
    expect(distanceM(A, J)).toBeCloseTo(111.2, 0);
    expect(lineLengthM([A, [37.38, 37.0605], J])).toBeCloseTo(111.2, 0);
    expect(lineLengthM([A])).toBe(0);
  });

  it("gives the metres of a map pixel", () => {
    expect(metersPerPixel(0, 0)).toBeCloseTo(78271.5, 0);
    expect(metersPerPixel(60, 17)).toBeCloseTo(78271.5 / 2 / 2 ** 17, 3);
  });
});

describe("selfIntersects", () => {
  it("finds a line that crosses itself", () => {
    const loop: LonLat[] = [A, [37.381, 37.0605], [37.381, 37.0603], [37.3795, 37.0603], J];
    expect(selfIntersects(loop)).toBe(true);
  });

  it("finds a line that doubles back on itself (as st_issimple does)", () => {
    expect(selfIntersects([A, J, [37.38, 37.0605]])).toBe(true);
    expect(selfIntersects([A, [37.38, 37.0605], [37.38, 37.0602], J])).toBe(true);
  });

  it("lets a bent line and repeated points through", () => {
    expect(selfIntersects([A, [37.3801, 37.0605], [37.3801, 37.0605], J])).toBe(false);
    expect(selfIntersects([A, J])).toBe(false);
  });
});

describe("snapping", () => {
  it("snaps to the nearest node within the distance", () => {
    expect(nearestNode(nodes, [37.38001, 37.06001], 3)?.id).toBe("st");
    expect(nearestNode(nodes, [37.3802, 37.0602], 3)).toBeNull();
    expect(snapPoint(nodes, [37.38001, 37.06001], 3)).toEqual({ point: A, node: nodes[0] });
    expect(snapPoint(nodes, [37.385, 37.065], 3).node).toBeNull();
  });

  it("skips nodes without a place", () => {
    const blind = [{ ...nodes[0], lon: null, lat: null }];
    expect(nearestNode(blind, A, 10)).toBeNull();
  });
});

describe("edgeProblems", () => {
  it("passes a path whose ends sit on two nodes", () => {
    expect(
      edgeProblems({ from: "st", to: "j", coords: [A, [37.38001, 37.0605], J] }, nodes),
    ).toEqual([]);
  });

  it("names every broken rule", () => {
    expect(edgeProblems({ from: "st", to: "j", coords: [A] }, nodes)).toEqual(["too_few_points"]);
    expect(edgeProblems({ from: "st", to: "st", coords: [A, J] }, nodes)).toEqual(["same_node"]);
    expect(edgeProblems({ from: "st", to: "gone", coords: [A, J] }, nodes)).toEqual([
      "node_missing",
    ]);
    expect(
      edgeProblems(
        {
          from: "st",
          to: "j",
          coords: [
            [37.38004, 37.06],
            [37.38, 37.06104],
          ],
        },
        nodes,
      ),
    ).toEqual(["from_far", "to_far"]);
    // ~2.6 km.
    const far = node({ id: "far", lon: 37.38, lat: 37.0835 });
    expect(
      edgeProblems({ from: "st", to: "far", coords: [A, [37.38, 37.0835]] }, [...nodes, far]),
    ).toEqual(["too_long"]);
    expect(edgeProblems({ from: "st", to: "off", coords: [A, [37.39, 37.07]] }, nodes)).toEqual([
      "node_inactive",
    ]);
  });
});

describe("parsePathInput", () => {
  it("reads an array of positions or a LineString", () => {
    expect(parsePathInput("[[37.38,37.06],[37.38,37.061]]")).toEqual([A, J]);
    expect(
      parsePathInput('{"type":"LineString","coordinates":[[37.38,37.06,812],[37.38,37.061]]}'),
    ).toEqual([A, J]);
  });

  it("refuses anything else", () => {
    expect(parsePathInput("")).toBeNull();
    expect(parsePathInput("[[37.38,37.06]]")).toBeNull();
    expect(parsePathInput('[[37.38,"37.06"],[1,2]]')).toBeNull();
    expect(parsePathInput("[[200,37.06],[1,2]]")).toBeNull();
    expect(parsePathInput('{"type":"Point","coordinates":[1,2]}')).toBeNull();
  });
});

describe("parseRouteImport", () => {
  const site = {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: { type: "Polygon", coordinates: [[A, J, [37.381, 37.06], A]] },
        properties: { kind: "area", name: "H-1" },
      },
      {
        type: "Feature",
        geometry: { type: "LineString", coordinates: [A, J] },
        properties: { kind: "route", name: "kayit_1" },
      },
      {
        type: "Feature",
        geometry: { type: "LineString", coordinates: [J, A] },
        properties: { kind: "route", name: "kayit_2" },
      },
      {
        type: "Feature",
        geometry: { type: "LineString", coordinates: [A, [1, 1]] },
        properties: { kind: "fence" },
      },
    ],
  };

  it("asks which route when the site file has several", () => {
    expect(parseRouteImport(JSON.stringify(site))).toEqual({
      ok: false,
      error: "pick_route",
      names: ["kayit_1", "kayit_2"],
    });
  });

  it("takes the named route", () => {
    expect(parseRouteImport(JSON.stringify(site), "kayit_2")).toEqual({
      ok: true,
      coords: [J, A],
      name: "kayit_2",
    });
    expect(parseRouteImport(JSON.stringify(site), "yok")).toMatchObject({
      ok: false,
      error: "route_not_found",
    });
  });

  it("reads one feature or a bare line", () => {
    expect(parseRouteImport(JSON.stringify({ type: "LineString", coordinates: [A, J] }))).toEqual({
      ok: true,
      coords: [A, J],
      name: null,
    });
    expect(
      parseRouteImport(
        JSON.stringify({
          type: "Feature",
          geometry: { type: "LineString", coordinates: [A, J] },
          properties: { name: " yol " },
        }),
      ),
    ).toEqual({ ok: true, coords: [A, J], name: "yol" });
  });

  it("says what is wrong", () => {
    expect(parseRouteImport("{")).toEqual({ ok: false, error: "json" });
    expect(parseRouteImport('{"type":"FeatureCollection","features":[]}')).toEqual({
      ok: false,
      error: "no_route",
    });
  });
});

describe("coordsOf", () => {
  it("reads a PostgREST LineString", () => {
    expect(coordsOf({ type: "LineString", coordinates: [A, J] })).toEqual([A, J]);
    expect(coordsOf(null)).toEqual([]);
  });
});
