import { describe, expect, it } from "vitest";
import { routeLeftM, siteRoute } from "./fleet-transit";

// A route east along a parallel: 0.001° of longitude at 37° N is ~88.8 m.
const route = Array.from({ length: 11 }, (_, i) => ({ lat: 37.06, lon: 37.38 + i * 0.001 }));

describe("transit progress", () => {
  it("measures what is left from the nearest route point", () => {
    expect(routeLeftM(route, { lat: 37.06, lon: 37.38 })).toBeCloseTo(888, -1);
    expect(routeLeftM(route, { lat: 37.0601, lon: 37.385 })).toBeCloseTo(444, -1);
    expect(routeLeftM(route, { lat: 37.06, lon: 37.39 })).toBe(0);
    expect(routeLeftM(route.slice(0, 1), { lat: 37.06, lon: 37.38 })).toBeNull();
  });

  it("reads the order's named route from its site", () => {
    const site = {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: { kind: "station", name: "ST-5a000001", heading_deg: 90 },
          geometry: { type: "Point", coordinates: [37.38, 37.06] },
        },
        {
          type: "Feature",
          properties: { kind: "route", name: "R-1" },
          geometry: { type: "LineString", coordinates: route.map((p) => [p.lon, p.lat]) },
        },
      ],
    };
    expect(siteRoute(site, "R-1")).toHaveLength(11);
    expect(siteRoute(site, "R-2")).toBeNull();
    expect(siteRoute(site, null)).toBeNull();
  });
});
