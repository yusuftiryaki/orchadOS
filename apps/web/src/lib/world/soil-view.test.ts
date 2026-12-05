import { describe, expect, it } from "vitest";
import {
  cutQuarter,
  easeInOut,
  inCutQuarter,
  soilAlpha,
  soilPullBack,
  softMaxDistance,
} from "./soil-view";

// The soil block's cut quarter, fade and camera pull-back (docs/3d-dunya.md §13).

describe("cutQuarter", () => {
  it("cuts the quarter towards the camera", () => {
    // Looking north (azimuth 0): the camera is south of the trunk.
    const cut = cutQuarter(0);
    expect(inCutQuarter([0, -1], cut)).toBe(true);
    expect(inCutQuarter([0.6, -1], cut)).toBe(true);
    expect(inCutQuarter([1.2, -1], cut)).toBe(false);
    expect(inCutQuarter([0, 1], cut)).toBe(false);
    expect(inCutQuarter([1, 0], cut)).toBe(false);
  });

  it("follows the azimuth", () => {
    // Looking west (270°): the camera is east.
    const cut = cutQuarter(270);
    expect(inCutQuarter([1, 0], cut)).toBe(true);
    expect(inCutQuarter([-1, 0], cut)).toBe(false);
    expect(inCutQuarter([0, -1], cut)).toBe(false);
  });

  it("is a right angle: each edge is the other's inward normal", () => {
    const { a, b } = cutQuarter(37);
    expect(a[0] * b[0] + a[1] * b[1]).toBeCloseTo(0, 9);
  });
});

describe("soilAlpha", () => {
  it("is whole in the upper half and fades to nothing at 2.5 m", () => {
    expect(soilAlpha(0)).toBe(1);
    expect(soilAlpha(1.25)).toBe(1);
    expect(soilAlpha(1.875)).toBeCloseTo(0.5, 6);
    expect(soilAlpha(2.5)).toBe(0);
  });
});

describe("soilPullBack", () => {
  const base = {
    target: [0, 0, 2] as [number, number, number],
    treeTop: 4,
    treeHalfWidth: 2,
    blockRadius: 3,
    blockTop: 0,
    blockBottom: -2.5,
    fovDeg: 50,
    aspect: 4 / 3,
  };
  const elevationDeg = (p: number[], t: number[]) =>
    (Math.atan2(p[2] - t[2], Math.hypot(p[0] - t[0], p[1] - t[1])) * 180) / Math.PI;
  it("goes to 12°, keeps the azimuth, looks between the tree top and the block", () => {
    const { position, target } = soilPullBack({ ...base, camera: [0, -6, 2.5] });
    // From 4 m down to 0.6 × 2.5 m under the ground.
    expect(target).toEqual([0, 0, (4 - 1.5) / 2]);
    expect(elevationDeg(position, target)).toBeCloseTo(12, 6);
    expect(Math.abs(position[0])).toBeLessThan(1e-9);
    expect(position[1]).toBeLessThan(0);
  });
  it("frames the same from near or far, a high camera coming down", () => {
    const near = soilPullBack({ ...base, camera: [0, -2, 2] });
    const far = soilPullBack({ ...base, camera: [0, -40, 30] });
    for (let k = 0; k < 3; k++) expect(near.position[k]).toBeCloseTo(far.position[k], 6);
  });
  it("holds the block's width in a narrow view", () => {
    const wide = soilPullBack({ ...base, camera: [0, -6, 2] });
    const narrow = soilPullBack({ ...base, camera: [0, -6, 2], aspect: 0.5 });
    const dist = (p: number[], t: number[]) => Math.hypot(p[0] - t[0], p[1] - t[1], p[2] - t[2]);
    expect(dist(narrow.position, narrow.target)).toBeGreaterThan(dist(wide.position, wide.target));
  });
});

describe("easeInOut", () => {
  it("starts and ends still", () => {
    expect(easeInOut(0)).toBe(0);
    expect(easeInOut(1)).toBe(1);
    expect(easeInOut(0.5)).toBeCloseTo(0.5, 6);
  });
});

describe("softMaxDistance", () => {
  it("is the computed limit when the camera is within it", () => {
    expect(softMaxDistance(10, 8)).toEqual({ max: 10, target: null });
  });
  it("holds the camera's distance above it and follows it in", () => {
    expect(softMaxDistance(10, 20)).toEqual({ max: 20, target: 10 });
    // Zoomed in to 15: the limit comes down with it, never back up.
    expect(softMaxDistance(10, 15, 20)).toEqual({ max: 15, target: 10 });
    expect(softMaxDistance(10, 15, 12)).toEqual({ max: 12, target: 10 });
    expect(softMaxDistance(10, 9, 15)).toEqual({ max: 10, target: null });
  });
});
