import { describe, expect, it } from "vitest";
import {
  BELOW_GROUND_M,
  CONTEXT_SHARE,
  clampToBox,
  contextRadius,
  fadeAt,
  fitDistance,
  focusBrightness,
  focusCamera,
  focusOf,
  horizontalSlice,
  inSlice,
  lowestCamera,
  sliceDistance,
  sliceRange,
  SLICE_OUTSIDE_SHARE,
  SLICE_STEP_M,
  treeBox,
  treeFade,
  treeIndexOf,
  treesWithPoints,
  turnDeg,
  verticalSlice,
  zoomLimits,
  type V3,
} from "./tree-focus";

const NO_TREE = 65535;

// Two clouds of the same orchard: tree "a" is index 0 in the first and 1 in
// the second; "b" has points only in the first; "c" is in the second's
// header but has no point.
function cloud(points: [number, number, number, number][]) {
  const enu = new Float32Array(points.length * 3);
  const tree = new Uint16Array(points.length);
  points.forEach(([e, n, u, t], i) => {
    enu.set([e, n, u], i * 3);
    tree[i] = t;
  });
  return { enu, tree, count: points.length };
}

const first = cloud([
  [10, 20, 100.2, 0],
  [11, 21, 103, 0],
  [9.5, 19, 101, 0],
  [30, 30, 102, 1],
  [12, 20, 100, NO_TREE],
]);
const firstIds = new Map([
  [0, "a"],
  [1, "b"],
]);
const second = cloud([
  [10.2, 20, 100.1, 1],
  [10.4, 20.5, 103.5, 1],
  [0, 0, 100, NO_TREE],
]);
const secondIds = new Map([
  [0, "c"],
  [1, "a"],
]);

const close = (a: number[], b: number[], digits = 6) =>
  a.forEach((x, i) => expect(x).toBeCloseTo(b[i], digits));

describe("tree index across visits", () => {
  it("maps a tree id to each cloud's own index", () => {
    expect(treeIndexOf(firstIds, "a")).toBe(0);
    expect(treeIndexOf(secondIds, "a")).toBe(1);
    expect(treeIndexOf(secondIds, "b")).toBeNull();
  });

  it("knows which trees have points", () => {
    expect([...treesWithPoints(first.tree, first.count, firstIds)].sort()).toEqual(["a", "b"]);
    // "c" is in the header, but no point is its.
    expect([...treesWithPoints(second.tree, second.count, secondIds)]).toEqual(["a"]);
  });

  it("boxes a tree's points by its index in that cloud", () => {
    const a1 = treeBox(first.enu, first.tree, first.count, treeIndexOf(firstIds, "a"))!;
    expect(a1.count).toBe(3);
    close(a1.min, [9.5, 19, 100.2], 4);
    close(a1.max, [11, 21, 103], 4);
    const a2 = treeBox(second.enu, second.tree, second.count, treeIndexOf(secondIds, "a"))!;
    expect(a2.count).toBe(2);
    close(a2.max, [10.4, 20.5, 103.5], 4);
  });

  it("has no box for a tree without points", () => {
    expect(treeBox(second.enu, second.tree, second.count, treeIndexOf(secondIds, "c"))).toBeNull();
    expect(treeBox(second.enu, second.tree, second.count, treeIndexOf(secondIds, "b"))).toBeNull();
  });
});

describe("focus and camera", () => {
  const box = { min: [9, 19, 100] as V3, max: [11, 21, 104] as V3, count: 10 };

  it("targets the trunk at the box's middle height, with a sphere holding the box", () => {
    const f = focusOf(box, [10, 20]);
    close(f.target, [10, 20, 102]);
    expect(f.radius).toBeCloseTo(Math.sqrt(1 + 1 + 4));
    // A trunk off the box's middle: the sphere still holds every corner.
    const g = focusOf(box, [9, 19]);
    expect(g.radius).toBeCloseTo(Math.sqrt(4 + 4 + 4));
  });

  it("context radius: crown radius + 1 m, else 2.5 m", () => {
    expect(contextRadius(4)).toBe(3);
    expect(contextRadius(null)).toBe(2.5);
    expect(contextRadius(undefined)).toBe(2.5);
    expect(contextRadius(0)).toBe(2.5);
  });

  it("fits the sphere in the vertical field of view with a 15 % margin", () => {
    // fov 60: half angle 30°, sin = 0.5.
    expect(fitDistance(2, 60)).toBeCloseTo((2 * 1.15) / 0.5);
    expect(fitDistance(2, 60, 1.6)).toBeCloseTo((2 * 1.15) / 0.5);
    // A portrait screen: the narrower horizontal view decides.
    const half = Math.atan(Math.tan(Math.PI / 6) * 0.5);
    expect(fitDistance(2, 60, 0.5)).toBeCloseTo((2 * 1.15) / Math.sin(half));
  });

  it("looks 20° down at the target, keeping the azimuth", () => {
    const f = { target: [0, 0, 2] as V3, radius: 2 };
    const d = fitDistance(2, 60, 1.5);
    // Looking north: the camera is south of the target.
    const north = focusCamera(f, 60, 1.5, 0);
    close(north, [0, -d * Math.cos(Math.PI / 9), 2 + d * Math.sin(Math.PI / 9)]);
    // Looking east: west of it.
    const east = focusCamera(f, 60, 1.5, 90);
    close(east, [-d * Math.cos(Math.PI / 9), 0, 2 + d * Math.sin(Math.PI / 9)]);
    expect(Math.hypot(east[0], east[1], east[2] - 2)).toBeCloseTo(d);
  });

  it("zoom limits are 0.3 r to 4 r", () => {
    const z = zoomLimits(2);
    expect(z.min).toBeCloseTo(0.6);
    expect(z.max).toBeCloseTo(8);
  });

  it("never zooms closer than the fit on a portrait phone (390 x 844)", () => {
    const r = 2;
    const fit = fitDistance(r, 50, 390 / 844);
    // The narrow horizontal view needs about 5.5 r, more than 4 r.
    expect(fit / r).toBeGreaterThan(5.4);
    expect(fit / r).toBeLessThan(5.6);
    const z = zoomLimits(r, fit);
    expect(z.max).toBeCloseTo(fit);
    expect(z.min).toBeCloseTo(0.6);
    // A wide screen: the fit is inside 4 r, the share decides.
    expect(zoomLimits(r, fitDistance(r, 50, 1.6)).max).toBeCloseTo(8);
  });

  it("keeps the panned target inside the box, and the camera above the ground", () => {
    expect(clampToBox([12, 18, 102], box)).toEqual([11, 19, 102]);
    expect(clampToBox([10, 20, 103], box)).toEqual([10, 20, 103]);
    expect(lowestCamera(100)).toBeCloseTo(100 - BELOW_GROUND_M);
  });
});

describe("slices", () => {
  it("horizontal: 0.3 m thick at a height above the ground", () => {
    const s = horizontalSlice(100, 2.4);
    expect(s.half).toBeCloseTo(0.15);
    expect(inSlice([5, 5, 102.4], s)).toBe(true);
    expect(inSlice([5, 5, 102.54], s)).toBe(true);
    expect(inSlice([5, 5, 102.56], s)).toBe(false);
    expect(inSlice([5, 5, 102.24], s)).toBe(false);
    expect(sliceDistance([0, 0, 103], s)).toBeCloseTo(0.6);
  });

  it("vertical: through the trunk, facing the camera's view, shifted along it", () => {
    // Looking north: the slice is an east-west wall through the trunk.
    const s = verticalSlice([10, 20], 0, 0);
    close(s.normal, [0, 1, 0]);
    expect(inSlice([13, 20.1, 104], s)).toBe(true);
    expect(inSlice([10, 20.2, 101], s)).toBe(false);
    // Shifted 0.6 m away from the camera.
    const t = verticalSlice([10, 20], 0, 0.6);
    expect(inSlice([10, 20.6, 101], t)).toBe(true);
    expect(inSlice([10, 20, 101], t)).toBe(false);
    // Turning with the camera: looking east, the wall runs north-south.
    const e = verticalSlice([10, 20], 90, 0);
    close(e.normal, [1, 0, 0]);
    expect(inSlice([10.1, 25, 101], e)).toBe(true);
    expect(inSlice([10.5, 20, 101], e)).toBe(false);
    // Diagonal: points along the wall stay in, across it fall out.
    const d = verticalSlice([0, 0], 45, 0);
    expect(inSlice([1, -1, 0], d)).toBe(true);
    expect(inSlice([0.2, 0.2, 0], d)).toBe(false);
  });

  it("slider ranges: ground to the top, −r…+r from the trunk", () => {
    const box = { min: [9, 19, 100.3] as V3, max: [11, 21, 104] as V3, count: 10 };
    const h = sliceRange("horizontal", box, 100, 3, 2.4);
    expect(h).toEqual({ min: 0, max: 4, initial: 2.4 });
    // Without a measured crown: the box's middle.
    expect(sliceRange("horizontal", box, 100, 3).initial).toBeCloseTo(2.15);
    expect(sliceRange("vertical", box, 100, 3)).toEqual({ min: -3, max: 3, initial: 0 });
  });

  it("puts the slider's ends on whole steps: 0 and the top reachable", () => {
    const box = { min: [9, 19, 100.3] as V3, max: [11, 21, 104] as V3, count: 10 };
    const steps = (x: number) => Math.abs(x / SLICE_STEP_M - Math.round(x / SLICE_STEP_M));
    // An odd radius: −r…+r rounded out, so 0 is a step from min.
    const v = sliceRange("vertical", box, 100, 2.3456);
    expect(v).toEqual({ min: -2.35, max: 2.35, initial: 0 });
    expect(steps(v.initial - v.min)).toBeLessThan(1e-9);
    // An odd top: rounded up, so the top is on the slider.
    const odd = { ...box, max: [11, 19, 104.2345] as V3 };
    const h = sliceRange("horizontal", odd, 100, 3, 2.4321);
    expect(h).toEqual({ min: 0, max: 4.25, initial: 2.45 });
    expect(h.max).toBeGreaterThanOrEqual(4.2345);
    expect(steps(h.max)).toBeLessThan(1e-9);
  });
});

describe("turntable and fade", () => {
  it("turns once in 40 s", () => {
    expect(turnDeg(40_000)).toBeCloseTo(360);
    expect(turnDeg(1000 / 60)).toBeCloseTo(0.15);
  });

  it("fades in 0.4 s", () => {
    expect(fadeAt(0)).toBe(0);
    expect(fadeAt(200)).toBeCloseTo(0.5);
    expect(fadeAt(400)).toBe(1);
    expect(fadeAt(900)).toBe(1);
    expect(fadeAt(-5)).toBe(0);
  });

  it("ends the mode once faded back in, even when the value did not move", () => {
    expect(treeFade(200, false)).toEqual({ fade: 0.5, over: false });
    expect(treeFade(400, false)).toEqual({ fade: 1, over: false });
    expect(treeFade(100, true)).toEqual({ fade: 0.75, over: false });
    // Entered and left before a frame: the exit starts at the full fade
    // (value 0 still), so the first frame sees 0 -> 0 and must end the mode.
    expect(treeFade(400, true)).toEqual({ fade: 0, over: true });
  });

  it("brightness: the tree whole, the context at 40 %, the rest gone", () => {
    const own = { own: true, onTree: true, horizontalM: 0.5, inSlice: null };
    const ground = { own: false, onTree: false, horizontalM: 2, inSlice: null };
    const farGround = { own: false, onTree: false, horizontalM: 4, inSlice: null };
    const other = { own: false, onTree: true, horizontalM: 1, inSlice: null };
    expect(focusBrightness(own, 3, 1)).toBe(1);
    expect(focusBrightness(ground, 3, 1)).toBeCloseTo(CONTEXT_SHARE);
    expect(focusBrightness(ground, 3, 0)).toBe(1);
    expect(focusBrightness(ground, 3, 0.5)).toBeCloseTo(0.7);
    expect(focusBrightness(farGround, 3, 1)).toBe(0);
    // Another tree's points go even within the context radius.
    expect(focusBrightness(other, 3, 1)).toBe(0);
    expect(focusBrightness(other, 3, 0.25)).toBeCloseTo(0.75);
    // In a slice: the tree outside it at 8 %, the context unchanged.
    expect(focusBrightness({ ...own, inSlice: false }, 3, 1)).toBe(SLICE_OUTSIDE_SHARE);
    expect(focusBrightness({ ...own, inSlice: true }, 3, 1)).toBe(1);
    expect(focusBrightness({ ...ground, inSlice: false }, 3, 1)).toBeCloseTo(CONTEXT_SHARE);
  });
});
