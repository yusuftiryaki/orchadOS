import { describe, expect, it } from "vitest";
import {
  edgeAlpha,
  groundSurface,
  heightAt,
  NEUTRAL_SOIL,
  shadeAt,
  SMOOTH_SOIL,
  smoothShadeAt,
  surfaceRadius,
} from "./ground-surface";

// ground-surface-v1 (design docs/superpowers/specs/2026-12-05-zemin-kok-bolgesi-design.md §3).

// Synthetic context points: a grid every `step` metres within `radius`,
// heights from `z`, a grey colour; tree points first (excluded).
function cloud(z: (x: number, y: number) => number, radius = 2, step = 0.1, treePoints = 10) {
  const pts: number[] = [];
  const col: number[] = [];
  for (let i = 0; i < treePoints; i++) {
    pts.push(0, 0, 3 + i * 0.1);
    col.push(0, 255, 0);
  }
  for (let x = -radius; x <= radius; x += step)
    for (let y = -radius; y <= radius; y += step) {
      if (Math.hypot(x, y) > radius) continue;
      pts.push(x, y, z(x, y));
      col.push(100, 100, 100);
    }
  return {
    local: new Float32Array(pts),
    color: new Uint8Array(col),
    from: treePoints,
    to: pts.length / 3,
  };
}

describe("groundSurface", () => {
  it("a flat ground stays flat, the tree's points do not enter", () => {
    const s = groundSurface({ ...cloud(() => 0), radius: 2 });
    expect(s.flat).toBe(false);
    expect(heightAt(s, 0, 0)).toBeCloseTo(0, 5);
    expect(heightAt(s, 1, -1)).toBeCloseTo(0, 5);
    expect(s.groundAtTrunk).toBeCloseTo(0, 5);
    expect(s.cellM).toBe(0.25);
    // The mean colour of grey points is grey.
    const k = (s.size / 2) * s.size + s.size / 2;
    expect([...s.colors.slice(3 * k, 3 * k + 3)]).toEqual([100, 100, 100]);
  });

  it("keeps a slope", () => {
    const s = groundSurface({ ...cloud((x) => 0.1 * x), radius: 2 });
    expect(heightAt(s, 1, 0) - heightAt(s, -1, 0)).toBeCloseTo(0.2, 1);
    expect(heightAt(s, 0, 1) - heightAt(s, 0, -1)).toBeCloseTo(0, 2);
  });

  it("the 20th percentile leaves grass tops out", () => {
    // Every fifth point is a 40 cm grass top.
    let n = 0;
    const c = cloud(() => (n++ % 5 === 0 ? 0.4 : 0));
    const s = groundSurface({ ...c, radius: 2 });
    expect(heightAt(s, 0.5, 0.5)).toBeLessThan(0.05);
  });

  it("fills empty cells by inverse distance and flags them", () => {
    // A hole of 0.6 m round (1, 0).
    const c = cloud((x) => 0.1 * x);
    const keep: number[] = [];
    for (let p = 0; p < c.to; p++) {
      const x = c.local[3 * p];
      const y = c.local[3 * p + 1];
      if (p < c.from || Math.hypot(x - 1, y) > 0.3) keep.push(p);
    }
    const local = new Float32Array(keep.flatMap((p) => [...c.local.slice(3 * p, 3 * p + 3)]));
    const color = new Uint8Array(keep.flatMap((p) => [...c.color.slice(3 * p, 3 * p + 3)]));
    const s = groundSurface({ local, color, from: c.from, to: keep.length, radius: 2 });
    const origin = (-s.size * s.cellM) / 2;
    const k = (x: number, y: number) =>
      Math.floor((y - origin) / s.cellM) * s.size + Math.floor((x - origin) / s.cellM);
    expect(s.interpolated[k(1.05, 0.05)]).toBe(1);
    expect(s.interpolated[k(0.05, 0.05)]).toBe(0);
    expect(heightAt(s, 1, 0)).toBeCloseTo(0.1, 1);
    // Interpolated cells are drawn at 70 %.
    expect(shadeAt(s, 1.12, 0.12)[0]).toBeCloseTo((0.7 * 100) / 255, 2);
  });

  it("is a flat plane through the trunk's ground with fewer than 3 filled cells", () => {
    const local = new Float32Array([0, 0, 2, 1, 1, 0.3, -1, -1, 0.5]);
    const color = new Uint8Array(9).fill(200);
    const s = groundSurface({ local, color, from: 1, to: 3, radius: 2 });
    expect(s.flat).toBe(true);
    expect(heightAt(s, 1, 1)).toBe(0);
    expect(s.groundAtTrunk).toBe(0);
    expect(s.interpolated.every((v) => v === 1)).toBe(true);
    expect([...s.colors.slice(0, 3)]).toEqual(NEUTRAL_SOIL);
  });

  it("covers its radius", () => {
    const s = groundSurface({ ...cloud(() => 0), radius: 3.3 });
    expect(s.size * s.cellM).toBeGreaterThanOrEqual(2 * 3.3);
    expect(s.radius).toBe(3.3);
  });
});

describe("surfaceRadius (13.8/4)", () => {
  it("is max(context radius, R1 + 0.5), the context radius without a zone", () => {
    expect(surfaceRadius(3.5, 3.75)).toBeCloseTo(4.25, 6);
    expect(surfaceRadius(3.5, 2.5)).toBe(3.5);
    expect(surfaceRadius(2.5, null)).toBe(2.5);
  });
});

describe("heightAt", () => {
  it("is bilinear between cell centres", () => {
    // One point per cell, at its centre: the cell's height is exact.
    const pts: number[] = [];
    for (let i = 0; i < 16; i++)
      for (let j = 0; j < 16; j++) {
        const x = -2 + 0.125 + i * 0.25;
        const y = -2 + 0.125 + j * 0.25;
        pts.push(x, y, 0.2 * x + 0.1 * y);
      }
    const local = new Float32Array(pts);
    const color = new Uint8Array(pts.length).fill(90);
    const s = groundSurface({ local, color, from: 0, to: pts.length / 3, radius: 2 });
    expect(heightAt(s, 0.3, 0.2)).toBeCloseTo(0.2 * 0.3 + 0.1 * 0.2, 5);
    expect(heightAt(s, -0.9, 1.4)).toBeCloseTo(0.2 * -0.9 + 0.1 * 1.4, 5);
  });
});

describe("edgeAlpha", () => {
  it("fades over the outer half metre", () => {
    expect(edgeAlpha(3, 0)).toBe(1);
    expect(edgeAlpha(3, 2.5)).toBe(1);
    expect(edgeAlpha(3, 2.75)).toBeCloseTo(0.5, 6);
    expect(edgeAlpha(3, 3)).toBe(0);
  });
});

describe("smoothShadeAt", () => {
  it("evens out speckle and pulls towards the soil colour", () => {
    // A checkerboard of dark and bright points every 0.25 m.
    const c = cloud(() => 0, 2, 0.125);
    for (let p = c.from; p < c.to; p++) {
      const x = c.local[3 * p];
      const y = c.local[3 * p + 1];
      const v = (Math.floor(x / 0.25) + Math.floor(y / 0.25)) % 2 === 0 ? 30 : 220;
      c.color.set([v, v, v], 3 * p);
    }
    const s = groundSurface({ ...c, radius: 2 });
    const a = smoothShadeAt(s, 0.1, 0.1);
    const b = smoothShadeAt(s, 0.35, 0.1);
    expect(Math.abs(a[0] - b[0])).toBeLessThan(0.05);
    const raw = shadeAt(s, 0.1, 0.1);
    // Warmer than the grey input: red above blue like the soil colour.
    expect(a[0] - a[2]).toBeGreaterThan(0.05);
    expect(SMOOTH_SOIL[0]).toBeGreaterThan(SMOOTH_SOIL[2]);
    expect(raw[0]).toBeCloseTo(raw[2], 6);
  });
});
