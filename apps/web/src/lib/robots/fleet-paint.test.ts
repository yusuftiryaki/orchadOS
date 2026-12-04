import { describe, expect, it } from "vitest";
import {
  addChunks,
  chunkPoints,
  contiguousSince,
  EMPTY_TRACK,
  glidePosition,
  heldAbove,
  isGliding,
  retarget,
  isGap,
  joinTrack,
  lerpPosition,
  metresPerPixel,
  metresToPixels,
  paintedCoverage,
  recentTrail,
  trimTrail,
  TRAIL_MS,
  widthStops,
  workSegments,
  type TrackPoint,
} from "./fleet-paint";

const M_PER_DEG = 111_320;
const LAT0 = 37.06;
const LON0 = 37.38;
const kx = M_PER_DEG * Math.cos((LAT0 * Math.PI) / 180);
const p = (x: number, y: number, t: number, work = true): TrackPoint => ({
  t,
  lat: LAT0 + y / M_PER_DEG,
  lon: LON0 + x / kx,
  work,
});

describe("metres to pixels", () => {
  it("matches MapLibre's 512 px tiles at the equator", () => {
    // Zoom 0: 40 075 016.686 m over 512 px.
    expect(metresPerPixel(0, 0)).toBeCloseTo(78271.517, 2);
    expect(metresPerPixel(1, 0)).toBeCloseTo(78271.517 / 2, 2);
  });

  it("shrinks with the cosine of the latitude", () => {
    expect(metresPerPixel(10, 60)).toBeCloseTo(metresPerPixel(10, 0) / 2, 6);
  });

  it("a 1 m swath at zoom 20 near 37° N is about 16.8 px", () => {
    expect(metresToPixels(1, 20, 37.06)).toBeCloseTo(16.76, 1);
  });

  it("width stops double every zoom level", () => {
    const [w0, w24] = widthStops(1.2, 37.06);
    expect(w24 / w0).toBeCloseTo(2 ** 24, 0);
    expect(w0 * 2 ** 20).toBeCloseTo(metresToPixels(1.2, 20, 37.06), 6);
  });
});

describe("chunkPoints", () => {
  it("reads [t, lat, lon, work] in seconds as ms, skipping malformed points", () => {
    expect(
      chunkPoints([
        [10, 37, 38, true],
        [11, "x", 38, true],
        "bad",
        [12, 37.1, 38.1, false],
        [13, 37, 38],
      ]),
    ).toEqual([
      { t: 10_000, lat: 37, lon: 38, work: true },
      { t: 12_000, lat: 37.1, lon: 38.1, work: false },
      { t: 13_000, lat: 37, lon: 38, work: false },
    ]);
    expect(chunkPoints(null)).toEqual([]);
  });
});

describe("workSegments", () => {
  it("joins consecutive working points and breaks where work stops", () => {
    const runs = workSegments([
      p(0, 0, 0),
      p(1, 0, 1000),
      p(2, 0, 2000, false),
      p(3, 0, 3000, false),
      p(4, 0, 4000),
      p(5, 0, 5000),
      p(6, 0, 6000),
    ]);
    expect(runs.map((r) => r.length)).toEqual([2, 3]);
  });

  it("breaks at a jump in place or time and drops single points", () => {
    expect(
      workSegments([p(0, 0, 0), p(1, 0, 1000), p(40, 0, 2000), p(41, 0, 3000)]).map(
        (r) => r.length,
      ),
    ).toEqual([2, 2]);
    expect(
      workSegments([p(0, 0, 0), p(1, 0, 1000), p(2, 0, 120_000)]).map((r) => r.length),
    ).toEqual([2]);
    expect(workSegments([p(0, 0, 0)])).toEqual([]);
  });

  it("breaks where time goes backwards", () => {
    expect(isGap(p(0, 0, 2000), p(1, 0, 1000))).toBe(true);
    expect(isGap(p(0, 0, 1000), p(1, 0, 2000))).toBe(false);
    expect(
      workSegments([p(0, 0, 0), p(1, 0, 1000), p(2, 0, 500), p(3, 0, 1500)]).map((r) => r.length),
    ).toEqual([2, 2]);
  });
});

describe("stored tracks: chunks out of order", () => {
  const chunk = (seq: number, from: number) => ({
    seq,
    points: [p(from, 0, from * 1000), p(from + 1, 0, (from + 1) * 1000)],
  });

  it("the contiguous mark stops at the first missing seq", () => {
    expect(contiguousSince(new Set())).toBe(-1);
    expect(contiguousSince(new Set([0, 1, 3]))).toBe(1);
    expect(contiguousSince(new Set([1, 2]))).toBe(-1);
    expect(contiguousSince(new Set([0, 1, 2, 3]), 1)).toBe(3);
  });

  it("a late chunk is sorted in by time and moves the mark past the gap", () => {
    const a = addChunks(EMPTY_TRACK, [chunk(0, 0), chunk(2, 4)]);
    expect(a.since).toBe(0);
    expect(heldAbove(a)).toEqual([2]);
    const b = addChunks(a, [chunk(1, 2)]);
    expect(b.since).toBe(2);
    expect(heldAbove(b)).toEqual([]);
    expect(b.points.map((x) => x.t)).toEqual([0, 1000, 2000, 3000, 4000, 5000]);
    expect(workSegments(b.points).map((r) => r.length)).toEqual([6]);
  });

  it("a chunk held already is ignored (no copy)", () => {
    const a = addChunks(EMPTY_TRACK, [chunk(0, 0), chunk(1, 2)]);
    expect(addChunks(a, [chunk(1, 2), chunk(0, 0)])).toBe(a);
    expect(addChunks(EMPTY_TRACK, [chunk(0, 0), chunk(0, 0)]).points).toHaveLength(2);
  });
});

describe("joinTrack", () => {
  it("adds only live points newer than the stored track", () => {
    const stored = [p(0, 0, 1000), p(1, 0, 2000)];
    const live = [p(1, 0, 2000), p(2, 0, 3000)];
    expect(joinTrack(stored, live).map((x) => x.t)).toEqual([1000, 2000, 3000]);
    expect(joinTrack([], live)).toHaveLength(2);
  });
});

describe("paintedCoverage", () => {
  it("one line per run, as wide as the mission's work width (1 m when unknown)", () => {
    const fc = paintedCoverage([
      { missionId: "m1", workWidthM: 2, points: [p(0, 0, 0), p(1, 0, 1000), p(2, 0, 2000)] },
      { missionId: "m2", workWidthM: null, points: [p(0, 5, 0), p(1, 5, 1000)] },
      { missionId: "m3", workWidthM: 1, points: [p(0, 9, 0, false)] },
    ]);
    expect(fc.features).toHaveLength(2);
    const [a, b] = fc.features.map((f) => f.properties as { mission: string; w24: number });
    expect(a.mission).toBe("m1");
    expect(a.w24 / b.w24).toBeCloseTo(2, 3);
  });
});

describe("recentTrail", () => {
  it("keeps two minutes, fading with age", () => {
    const now = 1_000_000;
    const points = [
      p(0, 0, now - 170_000),
      p(1, 0, now - 130_000),
      p(2, 0, now - 100_000),
      p(3, 0, now - 60_000),
      p(4, 0, now - 30_000),
      p(40, 0, now),
    ];
    expect(TRAIL_MS).toBe(120_000);
    const fc = recentTrail([{ robotId: "r1", points }], now);
    const fades = fc.features.map((f) => (f.properties as { fade: number }).fade);
    // The oldest segment is out of the window; the last one is a jump.
    expect(fades.map((f) => Number(f.toFixed(3)))).toEqual([0.167, 0.5, 0.75]);
  });

  it("trimTrail keeps the window and one point before it", () => {
    const now = 1_000_000;
    const points = [p(0, 0, now - 200_000), p(1, 0, now - 150_000), p(2, 0, now - 10_000)];
    expect(trimTrail(points, now).map((x) => x.t)).toEqual([now - 150_000, now - 10_000]);
  });
});

describe("lerpPosition", () => {
  it("goes from a to b, eased and clamped", () => {
    const a = { lat: 0, lon: 0 };
    const b = { lat: 1, lon: 2 };
    expect(lerpPosition(a, b, 0)).toEqual(a);
    expect(lerpPosition(a, b, 1)).toEqual(b);
    expect(lerpPosition(a, b, 0.5)).toEqual({ lat: 0.5, lon: 1 });
    expect(lerpPosition(a, b, 2)).toEqual(b);
  });
});

describe("marker glides", () => {
  const A = { lat: 37, lon: 37 };
  const B = { lat: 37.001, lon: 37 };
  const C = { lat: 37.002, lon: 37 };
  const MS = 800;

  it("a re-render with the same target does not restart the glide", () => {
    let g = retarget(new Map(), new Map([["r", A]]), 0, MS);
    expect(isGliding(g.get("r")!, 0, MS)).toBe(false);
    g = retarget(g, new Map([["r", B]]), 1000, MS);
    const glide = g.get("r")!;
    expect(glide).toEqual({ from: A, to: B, start: 1000 });
    // Renders every 100 ms with the same target: the same glide, which ends.
    for (let t = 1100; t <= 2000; t += 100) {
      g = retarget(g, new Map([["r", B]]), t, MS);
      expect(g.get("r")).toBe(glide);
    }
    expect(glidePosition(glide, 1800, MS)).toEqual(B);
    expect(isGliding(glide, 1800, MS)).toBe(false);
  });

  it("a new target starts from where the marker is drawn; robots that left go", () => {
    let g = retarget(new Map([["r", { from: A, to: B, start: 0 }]]), new Map([["r", C]]), 400, MS);
    const mid = glidePosition({ from: A, to: B, start: 0 }, 400, MS);
    expect(g.get("r")).toEqual({ from: mid, to: C, start: 400 });
    g = retarget(g, new Map(), 500, MS);
    expect(g.size).toBe(0);
  });

  it("without motion the marker is at its target at once", () => {
    const g = retarget(new Map([["r", { from: A, to: A, start: 0 }]]), new Map([["r", B]]), 5, 0);
    expect(glidePosition(g.get("r")!, 5, 0)).toEqual(B);
    expect(isGliding(g.get("r")!, 5, 0)).toBe(false);
  });
});
