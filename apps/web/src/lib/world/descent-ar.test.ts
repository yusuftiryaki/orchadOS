import { describe, expect, it } from "vitest";
import type { Bounds } from "@/lib/map/geo";
import { arModel, arSupported, clampSize, MAX_SIZE_M, scaleText, tableScale } from "./ar";
import {
  arrivalZoom,
  centreOf,
  HOLD_MAX_MS,
  HOLD_MIN_MS,
  MAX_ZOOM,
  START_ZOOM,
  startCentre,
} from "./descent";
import { NO_TREE } from "./format";

const bounds: Bounds = [
  [37.564, 37.138],
  [37.565, 37.1385],
];

describe("descent", () => {
  it("holds the country for a bounded time", () => {
    expect(HOLD_MIN_MS).toBeLessThan(HOLD_MAX_MS);
    expect(HOLD_MAX_MS).toBeLessThanOrEqual(4000);
  });

  it("starts over the country, drawn towards the orchard", () => {
    const [lon, lat] = startCentre(centreOf(bounds));
    expect(lon).toBeGreaterThan(35.2);
    expect(lon).toBeLessThan(37.56);
    expect(lat).toBeGreaterThan(37.1);
    expect(lat).toBeLessThan(39);
  });

  it("arrives closer to a smaller parcel and in a larger view, within limits", () => {
    // ~900 m and ~1.8 km wide: both below the limit.
    const middle: Bounds = [
      [37.56, 37.135],
      [37.57, 37.14],
    ];
    const small = arrivalZoom(middle, 800, 500);
    const large = arrivalZoom(
      [
        [37.56, 37.13],
        [37.58, 37.14],
      ],
      800,
      500,
    );
    expect(small).toBeLessThan(MAX_ZOOM);
    expect(small).toBeGreaterThan(large);
    expect(arrivalZoom(middle, 400, 250)).toBeLessThan(small);
    // A small parcel stops at the limit: the imagery is a blur closer in.
    expect(MAX_ZOOM).toBe(16);
    expect(arrivalZoom(bounds, 800, 500)).toBe(MAX_ZOOM);
    expect(arrivalZoom([bounds[0], bounds[0]], 800, 500)).toBe(MAX_ZOOM);
    expect(
      arrivalZoom(
        [
          [-170, -60],
          [170, 60],
        ],
        300,
        200,
      ),
    ).toBe(START_ZOOM);
  });
});

describe("table-top AR", () => {
  const cloud = {
    enu: new Float32Array([0, 0, 5, 100, 0, 5.2, 100, 50, 9, 0, 50, 5.1]),
    color: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]),
    tree: new Uint16Array([NO_TREE, NO_TREE, 0, NO_TREE]),
    count: 4,
  };

  it("centres the cloud on its ground and keeps its colours", () => {
    const m = arModel(cloud)!;
    expect(m.centre[0]).toBe(50);
    expect(m.centre[1]).toBe(25);
    expect(m.centre[2]).toBeCloseTo(5);
    expect(m.extentM).toBe(100);
    // Scene axes: north is -z.
    expect([...m.positions.slice(0, 3)]).toEqual([-50, 0, 25]);
    expect([...m.colors.slice(0, 3)]).toEqual([1, 2, 3]);
  });

  it("draws a prefix of a large cloud and nothing of an empty one", () => {
    expect(arModel(cloud, 2)!.count).toBe(2);
    expect(arModel({ ...cloud, count: 0 })).toBeNull();
  });

  it("scales to the table within limits", () => {
    expect(tableScale(80, 0.8)).toBeCloseTo(0.01);
    expect(scaleText(0.01)).toBe("1:100");
    expect(clampSize(100)).toBe(MAX_SIZE_M);
  });

  it("is offered only where the browser says so", async () => {
    expect(await arSupported(undefined)).toBe(false);
    expect(await arSupported({ isSessionSupported: async () => true })).toBe(true);
    expect(await arSupported({ isSessionSupported: async () => false })).toBe(false);
    expect(
      await arSupported({
        isSessionSupported: async () => {
          throw new Error("blocked");
        },
      }),
    ).toBe(false);
  });
});
