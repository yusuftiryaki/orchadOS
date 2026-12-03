import { z } from "zod";
import type { Position } from "@/lib/map/geo";

// The descent's raindrops (İP23, docs/arazi-katmani.md §9a): the flow field of
// public.parcel_flow_field and the pure particle motion over it. Positions are
// lon/lat, never screen pixels: the canvas projects them every frame, so the
// drops stay on the ground whatever the camera does.

export interface FlowField {
  // [west, south, east, north], EPSG:4326.
  bbox: [number, number, number, number];
  cols: number;
  rows: number;
  // Row-major, row 0 = north. dir: where water goes, degrees clockwise from
  // north; speed and acc 0–100.
  dir: number[];
  speed: number[];
  acc: number[];
}

export interface Particle {
  lon: number;
  lat: number;
  // Seconds.
  age: number;
  life: number;
}

export type Rng = () => number;

// Motion (docs/arazi-katmani.md §9a, plan global constraints).
export const FLOW_PARTICLES = 2000;
export const LIFE_MIN_S = 2;
export const LIFE_MAX_S = 5;
export const STREAMLINES = 400;
export const STREAMLINE_STEPS = 40;
const FRAMES_PER_S = 60;

const METRES_PER_DEG = 111_320;
const EARTH_CIRCUMFERENCE_M = 40_075_016.7;

const int = (max: number) => z.array(z.number().int().min(0).max(max));

const flowFieldSchema = z
  .object({
    bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
    cols: z.number().int().min(1).max(100),
    rows: z.number().int().min(1).max(100),
    dir: int(359),
    speed: int(100),
    acc: int(100),
  })
  .refine(({ bbox: [w, s, e, n] }) => w < e && s < n)
  .refine(({ cols, rows, dir, speed, acc }) =>
    [dir, speed, acc].every((a) => a.length === cols * rows),
  );

const flowAnswerSchema = z.object({ version: z.literal("flow-v1"), field: flowFieldSchema });

// parcel_flow_field's answer; null for "no field" (every real parcel) and for
// anything unexpected.
export function parseFlowField(value: unknown): FlowField | null {
  const parsed = flowAnswerSchema.safeParse(value);
  return parsed.success ? (parsed.data.field as FlowField) : null;
}

// Index of the cell holding (lon, lat), null outside the box.
export function cellAt(f: FlowField, lon: number, lat: number): number | null {
  const [w, s, e, n] = f.bbox;
  const col = Math.floor(((lon - w) / (e - w)) * f.cols);
  const row = Math.floor(((n - lat) / (n - s)) * f.rows);
  if (!(col >= 0 && col < f.cols && row >= 0 && row < f.rows)) return null;
  return row * f.cols + col;
}

// Screen speed in px per frame (at 60 fps) of a cell's 0–100 speed.
export function speedPx(speed: number): number {
  return 0.4 + (2.6 * speed) / 100;
}

// The drop's colour: brighter where the flow gathers.
export function flowColor(acc: number): string {
  const a = Number((0.35 + (0.65 * acc) / 100).toFixed(2));
  return `rgba(173, 216, 255, ${a})`;
}

// Screen pixels per ground metre at `zoom` and latitude `lat` (web mercator,
// 512 px tiles as MapLibre draws them).
export function pxPerMetreAt(zoom: number, lat: number): number {
  return (512 * 2 ** zoom) / (EARTH_CIRCUMFERENCE_M * Math.cos((lat * Math.PI) / 180));
}

// Cells drops start in: those with speed > 0, or all when the field is flat.
const starts = new WeakMap<FlowField, number[]>();
function startCells(f: FlowField): number[] {
  let cells = starts.get(f);
  if (!cells) {
    cells = f.speed.flatMap((s, i) => (s > 0 ? [i] : []));
    if (cells.length === 0) cells = f.speed.map((_, i) => i);
    starts.set(f, cells);
  }
  return cells;
}

// A new drop at a random place of a random start cell, with a 2–5 s life.
export function spawn(f: FlowField, rng: Rng): Particle {
  const cells = startCells(f);
  const cell = cells[Math.min(cells.length - 1, Math.floor(rng() * cells.length))]!;
  const [w, s, e, n] = f.bbox;
  const col = cell % f.cols;
  const row = Math.floor(cell / f.cols);
  // Kept off the cell's edges: rounding must not carry the drop out of it.
  const inside = () => Math.min(0.999, Math.max(0.001, rng()));
  const lon = w + ((col + inside()) / f.cols) * (e - w);
  const lat = n - ((row + inside()) / f.rows) * (n - s);
  return { lon, lat, age: 0, life: LIFE_MIN_S + (LIFE_MAX_S - LIFE_MIN_S) * rng() };
}

// The first population: ages spread over their lives, so the drops do not all
// respawn in the same frame.
export function seedParticles(f: FlowField, rng: Rng, n = FLOW_PARTICLES): Particle[] {
  return Array.from({ length: n }, () => {
    const p = spawn(f, rng);
    return { ...p, age: rng() * p.life };
  });
}

// The drop moved along its cell's direction by its screen speed, turned into
// metres; null when it is (or lands) outside the field.
export function advance(
  f: FlowField,
  p: Particle,
  pxPerMetre: number,
  dtFrames: number,
): Particle | null {
  const cell = cellAt(f, p.lon, p.lat);
  if (cell === null) return null;
  const metres = (speedPx(f.speed[cell]!) * dtFrames) / pxPerMetre;
  const rad = (f.dir[cell]! * Math.PI) / 180;
  const east = metres * Math.sin(rad);
  const north = metres * Math.cos(rad);
  const lat = p.lat + north / METRES_PER_DEG;
  const lon = p.lon + east / (METRES_PER_DEG * Math.cos((p.lat * Math.PI) / 180));
  return cellAt(f, lon, lat) === null ? null : { ...p, lon, lat };
}

// One frame of a drop: it ages, moves, and respawns at the end of its life or
// when it leaves the field.
export function step(
  f: FlowField,
  p: Particle,
  pxPerMetre: number,
  dtFrames: number,
  rng: Rng,
): Particle {
  const age = p.age + dtFrames / FRAMES_PER_S;
  if (age >= p.life) return spawn(f, rng);
  const moved = advance(f, p, pxPerMetre, dtFrames);
  return moved ? { ...moved, age } : spawn(f, rng);
}

export interface Streamline {
  points: Position[];
  // Accumulation of the start cell (its colour).
  acc: number;
}

// Reduced motion: drop paths traced once, `steps` frames each, in lon/lat.
export function streamlines(
  f: FlowField,
  rng: Rng,
  pxPerMetre: number,
  n = STREAMLINES,
  steps = STREAMLINE_STEPS,
): Streamline[] {
  return Array.from({ length: n }, () => {
    let p: Particle | null = spawn(f, rng);
    const acc = f.acc[cellAt(f, p.lon, p.lat)!]!;
    const points: Position[] = [[p.lon, p.lat]];
    for (let i = 0; i < steps && p; i++) {
      p = advance(f, p, pxPerMetre, 1);
      if (p) points.push([p.lon, p.lat]);
    }
    return { points, acc };
  });
}
