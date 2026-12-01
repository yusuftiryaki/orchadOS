import { describe, expect, it } from "vitest";
import {
  align,
  distanceFromTouches,
  MAX_RESIDUAL_M,
  toAr,
  treeFrame,
  treeInView,
  treesNear,
  type Alignment,
  type Touch,
} from "./orchard-ar";

// A phone that started turned by `deg` somewhere in the orchard.
const truth = (deg: number): Alignment => ({
  yawRad: (deg * Math.PI) / 180,
  tx: 3.2,
  tz: -1.7,
  residualM: 0,
});
const touch = (a: Alignment, id: string, en: [number, number], off = [0, 0]): Touch => {
  const [x, z] = toAr(a, en);
  return { treeId: id, en, ar: [x + off[0], z + off[1]] };
};

describe("alignment in the orchard", () => {
  it.each([0, 37, 90, 180, -135])("finds the turn and the shift from two trees (%d°)", (deg) => {
    const a = truth(deg);
    const fit = align([touch(a, "1", [0, 0]), touch(a, "2", [7, 6])]) as Alignment;
    for (const en of [
      [20, -12],
      [-8, 15],
    ] as [number, number][]) {
      const want = toAr(a, en);
      const got = toAr(fit, en);
      expect(Math.hypot(got[0] - want[0], got[1] - want[1])).toBeLessThan(1e-6);
    }
    expect(fit.residualM).toBeLessThan(1e-6);
  });

  it("keeps lengths and handedness: east is right of north", () => {
    const a = truth(0);
    const o = toAr(a, [0, 0]);
    const east = toAr(a, [1, 0]);
    const north = toAr(a, [0, 1]);
    expect(east[0] - o[0]).toBeCloseTo(1);
    // North is -z, the direction a camera looks along.
    expect(north[1] - o[1]).toBeCloseTo(-1);
  });

  it("refuses one tree, trees too close together and a wrong tree", () => {
    const a = truth(20);
    expect(align([touch(a, "1", [0, 0])])).toBe("need_two");
    expect(align([touch(a, "1", [0, 0]), touch(a, "2", [3, 0])])).toBe("too_close");
    // The second touch was at [6, 0] but the neighbour at [12, 0] was named.
    const second = touch(a, "2", [6, 0]);
    expect(align([touch(a, "1", [0, 0]), { ...second, en: [12, 0] }])).toBe("mismatch");
  });

  it("stays within a metre 15 m away when each touch is 15 cm off", () => {
    const a = truth(50);
    const fit = align([
      touch(a, "1", [0, 0], [0.15, 0]),
      touch(a, "2", [8, 0], [0, -0.15]),
    ]) as Alignment;
    expect(fit.residualM).toBeLessThan(MAX_RESIDUAL_M);
    const want = toAr(a, [15, 0]);
    const got = toAr(fit, [15, 0]);
    expect(Math.hypot(got[0] - want[0], got[1] - want[1])).toBeLessThan(1);
  });
});

describe("trees around the phone", () => {
  const trees = [
    { id: "a", code: "S1-10", en: [0, 10] as [number, number] },
    { id: "b", code: "S1-2", en: [0, 0] as [number, number] },
    { id: "c", code: "S2-1", en: [7, 0] as [number, number] },
  ];

  it("orders the list by code, or by distance once the phone is located", () => {
    expect(treesNear(trees, null).map((x) => x.code)).toEqual(["S1-2", "S1-10", "S2-1"]);
    expect(treesNear(trees, [6, 1]).map((x) => x.id)).toEqual(["c", "b", "a"]);
  });

  it("picks the tree looked at, the nearer of two in a line", () => {
    const placed = [
      { id: "near", at: [0, -5] as [number, number] },
      { id: "far", at: [0, -12] as [number, number] },
      { id: "side", at: [5, 0] as [number, number] },
      { id: "away", at: [0, -80] as [number, number] },
    ];
    expect(treeInView(placed, [0, 0], [0, -1])).toBe("near");
    expect(treeInView(placed, [0, 0], [1, 0])).toBe("side");
    expect(treeInView(placed, [0, 0], [-1, 0])).toBeNull();
    expect(treeInView([placed[3]], [0, 0], [0, -1])).toBeNull();
    expect(treeInView(placed, [0, 0], [0, 0])).toBeNull();
  });

  it("measures the way from the touched trees", () => {
    const a = truth(0);
    const list = [touch(a, "1", [0, 0]), touch(a, "2", [8, 0])];
    expect(distanceFromTouches(list, list[1].ar)).toBe(0);
    expect(distanceFromTouches([], [0, 0])).toBe(Infinity);
    expect(treeFrame([])).toBeNull();
  });
});
