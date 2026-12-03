import { describe, expect, it } from "vitest";
import {
  advance,
  cellAt,
  type FlowField,
  flowColor,
  type Particle,
  parseFlowField,
  pxPerMetreAt,
  seedParticles,
  spawn,
  speedPx,
  step,
  streamlines,
  visibleCells,
} from "./flow";

// Synthetic grids only: a 10 × 10 field over a 0.01° square.
function field(overrides: Partial<FlowField> = {}): FlowField {
  const n = 100;
  return {
    bbox: [37.0, 37.0, 37.01, 37.01],
    cols: 10,
    rows: 10,
    dir: Array(n).fill(0),
    speed: Array(n).fill(50),
    acc: Array(n).fill(20),
    ...overrides,
  };
}

// A deterministic RNG cycling through the given values.
function seq(...values: number[]) {
  let i = 0;
  return () => values[i++ % values.length]!;
}

describe("parseFlowField", () => {
  it("accepts parcel_flow_field's answer", () => {
    const f = field();
    expect(parseFlowField({ version: "flow-v1", field: f })).toEqual(f);
  });

  it("rejects a wrong array length", () => {
    const f = field();
    expect(parseFlowField({ version: "flow-v1", field: { ...f, dir: f.dir.slice(1) } })).toBeNull();
    expect(parseFlowField({ version: "flow-v1", field: { ...f, acc: [...f.acc, 1] } })).toBeNull();
  });

  it("accepts a flow-v2 field with elevation and slope", () => {
    const f = field({
      elev: Array(100).fill(20000),
      elev_min_m: 481.3,
      slope: Array(100).fill(1000),
    });
    expect(parseFlowField({ version: "flow-v2", field: f })).toEqual(f);
  });

  it("rejects a flow-v2 field without terrain or with a short terrain array", () => {
    expect(parseFlowField({ version: "flow-v2", field: field() })).toBeNull();
    const f = field({ elev: Array(99).fill(0), elev_min_m: 400, slope: Array(100).fill(0) });
    expect(parseFlowField({ version: "flow-v2", field: f })).toBeNull();
    const g = field({ elev: Array(100).fill(20001), elev_min_m: 400, slope: Array(100).fill(0) });
    expect(parseFlowField({ version: "flow-v2", field: g })).toBeNull();
  });

  it("rejects null, another version and values out of range", () => {
    expect(parseFlowField(null)).toBeNull();
    expect(parseFlowField({ version: "flow-v3", field: field() })).toBeNull();
    const speed = Array(100).fill(0);
    speed[3] = 101;
    expect(parseFlowField({ version: "flow-v1", field: field({ speed }) })).toBeNull();
    expect(parseFlowField({ version: "flow-v1", field: field({ cols: 101, rows: 1 }) })).toBeNull();
    expect(
      parseFlowField({ version: "flow-v1", field: field({ bbox: [37.01, 37, 37, 37.01] }) }),
    ).toBeNull();
  });
});

describe("cellAt", () => {
  it("indexes row-major from the north-west corner", () => {
    const f = field();
    expect(cellAt(f, 37.0005, 37.0095)).toBe(0);
    expect(cellAt(f, 37.0095, 37.0095)).toBe(9);
    expect(cellAt(f, 37.0005, 37.0005)).toBe(90);
    expect(cellAt(f, 37.0095, 37.0005)).toBe(99);
  });

  it("is null outside the box", () => {
    const f = field();
    expect(cellAt(f, 36.9999, 37.005)).toBeNull();
    expect(cellAt(f, 37.005, 37.0101)).toBeNull();
    expect(cellAt(f, 37.01, 37.005)).toBeNull();
  });
});

describe("motion constants", () => {
  it("maps speed and accumulation to px/frame and colour", () => {
    expect(speedPx(0)).toBeCloseTo(0.4);
    expect(speedPx(100)).toBeCloseTo(3.0);
    expect(flowColor(0)).toBe("rgba(173, 216, 255, 0.35)");
    expect(flowColor(100)).toBe("rgba(173, 216, 255, 1)");
  });

  it("gives about 0.5 m per px at zoom 18 on the equator (512 px tiles)", () => {
    expect(1 / pxPerMetreAt(18, 0)).toBeCloseTo(40_075_016.7 / 512 / 2 ** 18, 6);
    expect(pxPerMetreAt(16, 60)).toBeCloseTo(2 * pxPerMetreAt(16, 0), 6);
  });
});

describe("step", () => {
  const ppm = 1; // 1 px per metre: speed 50 → 1.7 m per frame
  // A fresh drop each time: step moves it in place.
  const at = (lon: number, lat: number, age = 0, life = 4): Particle => ({
    lon,
    lat,
    age,
    life,
    cell: cellAt(field(), lon, lat)!,
  });

  it("moves north for dir 0, in place", () => {
    const p = at(37.005, 37.005);
    const out = step(field(), p, ppm, 1, seq(0.5));
    expect(out).toBe(p);
    expect(p.lon).toBe(37.005);
    expect((p.lat - 37.005) * 111_320).toBeCloseTo(speedPx(50), 6);
    expect(p.age).toBeCloseTo(1 / 60);
    expect(p.cell).toBe(cellAt(field(), p.lon, p.lat));
  });

  it("moves east for dir 90", () => {
    const p = at(37.005, 37.005);
    step(field({ dir: Array(100).fill(90) }), p, ppm, 1, seq(0.5));
    expect(p.lat).toBeCloseTo(37.005, 12);
    const east = (p.lon - 37.005) * 111_320 * Math.cos((37.005 * Math.PI) / 180);
    expect(east).toBeCloseTo(speedPx(50), 6);
  });

  it("covers fewer metres on a closer zoom (more px per metre)", () => {
    const p = at(37.005, 37.005);
    step(field(), p, 4, 1, seq(0.5));
    expect((p.lat - 37.005) * 111_320).toBeCloseTo(speedPx(50) / 4, 6);
  });

  it("advance returns the landing cell, null outside", () => {
    const p = at(37.005, 37.00995);
    expect(advance(field(), p, ppm, 1)).toBe(5);
    expect(advance(field(), p, ppm, 10)).toBeNull();
  });

  it("respawns after its life", () => {
    const p = at(37.005, 37.005, 3.99, 4);
    // spawn: cell 0.25 → 25, inside the cell 0.5, 0.5, life 2 + 3 × 0.5.
    step(field(), p, ppm, 1, seq(0.25, 0.5, 0.5, 0.5));
    expect(p.age).toBe(0);
    expect(p.life).toBeCloseTo(3.5);
    expect(p.cell).toBe(25);
    expect(cellAt(field(), p.lon, p.lat)).toBe(25);
  });

  it("respawns when it leaves the box", () => {
    const p = at(37.005, 37.00999);
    step(field(), p, ppm, 10, seq(0.25, 0.5, 0.5, 0.5));
    expect(p.age).toBe(0);
    expect(cellAt(field(), p.lon, p.lat)).toBe(25);
  });

  it("respawns into the given cells", () => {
    const p = at(37.005, 37.005, 3.99, 4);
    step(field(), p, ppm, 1, Math.random, [77]);
    expect(p.cell).toBe(77);
    expect(cellAt(field(), p.lon, p.lat)).toBe(77);
  });

  it("keeps particles moving and respawning on a flat field", () => {
    const flat = field({ speed: Array(100).fill(0) });
    const p = spawn(flat, Math.random);
    const first = { ...p };
    let respawned = 0;
    for (let i = 0; i < 6 * 60; i++) {
      step(flat, p, ppm, 1, Math.random);
      if (p.age === 0) respawned++;
    }
    expect(respawned).toBeGreaterThan(0);
    expect(p).not.toEqual(first);
  });
});

describe("spawn", () => {
  it("never picks a speed 0 cell when others exist", () => {
    const speed = Array(100).fill(0);
    speed[42] = 10;
    const f = field({ speed });
    for (let i = 0; i < 500; i++) {
      const p = spawn(f, Math.random);
      expect(cellAt(f, p.lon, p.lat)).toBe(42);
      expect(p.cell).toBe(42);
      expect(p.age).toBe(0);
      expect(p.life).toBeGreaterThanOrEqual(2);
      expect(p.life).toBeLessThanOrEqual(5);
    }
  });

  it("picks any cell when every speed is 0", () => {
    const f = field({ speed: Array(100).fill(0) });
    const cells = new Set<number>();
    for (let i = 0; i < 2000; i++) {
      const p = spawn(f, Math.random);
      cells.add(cellAt(f, p.lon, p.lat)!);
    }
    expect(cells.size).toBeGreaterThan(90);
  });

  it("seeds a population with staggered ages", () => {
    const ps = seedParticles(field(), Math.random, 2000);
    expect(ps).toHaveLength(2000);
    expect(ps.every((p) => p.age >= 0 && p.age < p.life)).toBe(true);
    expect(new Set(ps.map((p) => p.age)).size).toBeGreaterThan(1000);
  });
});

describe("visibleCells", () => {
  // The north-west quadrant of the field.
  const NW: [number, number, number, number] = [36.99, 37.005, 37.005, 37.02];

  it("spawns only in the quadrant the camera looks at", () => {
    const f = field();
    const cells = visibleCells(f, NW);
    expect(cells).toHaveLength(25);
    for (let i = 0; i < 1000; i++) {
      const p = spawn(f, Math.random, cells);
      expect(p.lon).toBeLessThan(37.005);
      expect(p.lat).toBeGreaterThan(37.005);
    }
    for (const p of seedParticles(f, Math.random, 500, cells)) {
      expect(p.lon).toBeLessThan(37.005);
      expect(p.lat).toBeGreaterThan(37.005);
    }
  });

  it("prefers moving cells within the view", () => {
    const speed = Array(100).fill(0);
    speed[11] = 30; // in the NW quadrant
    speed[99] = 30; // outside it
    expect(visibleCells(field({ speed }), NW)).toEqual([11]);
    // Nothing moves in view: every visible cell.
    expect(visibleCells(field({ speed: Array(100).fill(0) }), NW)).toHaveLength(25);
  });

  it("falls back to the whole field when no cell is in view", () => {
    expect(visibleCells(field(), [10, 10, 11, 11])).toHaveLength(100);
  });
});

describe("streamlines", () => {
  it("draws 400 lines of at most 41 points along the flow", () => {
    const lines = streamlines(field({ dir: Array(100).fill(90) }), Math.random, 1);
    expect(lines).toHaveLength(400);
    for (const line of lines) {
      expect(line.points.length).toBeGreaterThanOrEqual(1);
      expect(line.points.length).toBeLessThanOrEqual(41);
      const [first, last] = [line.points[0]!, line.points.at(-1)!];
      expect(last[0]).toBeGreaterThanOrEqual(first[0]);
      expect(last[1]).toBeCloseTo(first[1], 9);
      expect(line.acc).toBe(20);
    }
  });
});
