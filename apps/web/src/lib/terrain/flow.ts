import { z } from "zod";
import type { Position } from "@/lib/map/geo";

// The descent's raindrops and the map's water layer (İP23, docs/arazi-katmani.md
// §9a): the terrain field of public.parcel_flow_field and the particle motion over it (in place: the frame
// loop allocates nothing per drop). Positions are lon/lat, never screen pixels:
// the canvas projects them every frame, so the drops stay on the ground
// whatever the camera does.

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
  // flow-v2 only (the Kot and Eğim layers, lib/terrain/layers.ts): elevation in
  // dm above the field's lowest cell (0–20000), that cell in metres, slope in
  // percent × 10 (0–1000). Same order and length as dir.
  elev?: number[];
  elev_min_m?: number;
  slope?: number[];
}

export interface Particle {
  lon: number;
  lat: number;
  // Seconds.
  age: number;
  life: number;
  // The field cell the drop is in (kept with the position: no lookup twice).
  cell: number;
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

const flowShape = {
  bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  cols: z.number().int().min(1).max(100),
  rows: z.number().int().min(1).max(100),
  dir: int(359),
  speed: int(100),
  acc: int(100),
};

// Every grid array has cols × rows values.
const GRID_KEYS = ["dir", "speed", "acc", "elev", "slope"] as const;

function fieldSchema<T extends z.ZodRawShape>(shape: T) {
  return z
    .object(shape)
    .refine((f) => {
      const [w, s, e, n] = (f as { bbox: [number, number, number, number] }).bbox;
      return w < e && s < n;
    })
    .refine((f) => {
      const grid = f as Record<string, unknown> & { cols: number; rows: number };
      return GRID_KEYS.every((k) => {
        const a = grid[k];
        return a === undefined || (a as unknown[]).length === grid.cols * grid.rows;
      });
    });
}

const flowAnswerSchema = z.discriminatedUnion("version", [
  z.object({ version: z.literal("flow-v1"), field: fieldSchema(flowShape) }),
  z.object({
    version: z.literal("flow-v2"),
    field: fieldSchema({
      ...flowShape,
      elev: int(20000),
      elev_min_m: z.number(),
      slope: int(1000),
    }),
  }),
]);

// parcel_flow_field's answer (flow-v1 or flow-v2); null for "no field" and for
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
    cells = preferMoving(
      f,
      f.speed.map((_, i) => i),
    );
    starts.set(f, cells);
  }
  return cells;
}

function preferMoving(f: FlowField, cells: number[]): number[] {
  const moving = cells.filter((i) => f.speed[i]! > 0);
  return moving.length > 0 ? moving : cells;
}

// Start cells where the camera looks: cells whose centre lies in `bounds`
// ([west, south, east, north]), those with speed > 0 among them when there are
// any; the whole field's start cells when none is in view. (A deviation from
// "a random cell" of the plan, ruled for the density on a phone's screen.)
export function visibleCells(f: FlowField, bounds: [number, number, number, number]): number[] {
  const [w, s, e, n] = f.bbox;
  const [bw, bs, be, bn] = bounds;
  const cells: number[] = [];
  for (let row = 0; row < f.rows; row++) {
    const lat = n - ((row + 0.5) / f.rows) * (n - s);
    if (lat < bs || lat > bn) continue;
    for (let col = 0; col < f.cols; col++) {
      const lon = w + ((col + 0.5) / f.cols) * (e - w);
      if (lon >= bw && lon <= be) cells.push(row * f.cols + col);
    }
  }
  return cells.length > 0 ? preferMoving(f, cells) : startCells(f);
}

// Puts the drop at a random place of a random cell of `cells`, with a new
// 2–5 s life (in place).
function place(f: FlowField, p: Particle, rng: Rng, cells: number[]): Particle {
  const cell = cells[Math.min(cells.length - 1, Math.floor(rng() * cells.length))]!;
  const [w, s, e, n] = f.bbox;
  const col = cell % f.cols;
  const row = Math.floor(cell / f.cols);
  // Kept off the cell's edges: rounding must not carry the drop out of it.
  const inside = () => Math.min(0.999, Math.max(0.001, rng()));
  p.lon = w + ((col + inside()) / f.cols) * (e - w);
  p.lat = n - ((row + inside()) / f.rows) * (n - s);
  p.cell = cell;
  p.age = 0;
  p.life = LIFE_MIN_S + (LIFE_MAX_S - LIFE_MIN_S) * rng();
  return p;
}

// A new drop in one of `cells` (by default the whole field's start cells).
export function spawn(f: FlowField, rng: Rng, cells: number[] = startCells(f)): Particle {
  return place(f, { lon: 0, lat: 0, age: 0, life: 0, cell: 0 }, rng, cells);
}

// The first population: ages spread over their lives, so the drops do not all
// respawn in the same frame.
export function seedParticles(
  f: FlowField,
  rng: Rng,
  n = FLOW_PARTICLES,
  cells: number[] = startCells(f),
): Particle[] {
  return Array.from({ length: n }, () => {
    const p = spawn(f, rng, cells);
    p.age = rng() * p.life;
    return p;
  });
}

// Moves the drop (in place) along its cell's direction by its screen speed,
// turned into metres. Returns the cell it lands in, null when it leaves the
// field (its position is then meaningless until it is placed again).
export function advance(
  f: FlowField,
  p: Particle,
  pxPerMetre: number,
  dtFrames: number,
): number | null {
  const cell = p.cell;
  const metres = (speedPx(f.speed[cell]!) * dtFrames) / pxPerMetre;
  const rad = (f.dir[cell]! * Math.PI) / 180;
  const cosLat = Math.cos((p.lat * Math.PI) / 180);
  p.lat += (metres * Math.cos(rad)) / METRES_PER_DEG;
  p.lon += (metres * Math.sin(rad)) / (METRES_PER_DEG * cosLat);
  const next = cellAt(f, p.lon, p.lat);
  if (next !== null) p.cell = next;
  return next;
}

// One frame of a drop (in place): it ages, moves, and respawns in one of
// `cells` at the end of its life or when it leaves the field.
export function step(
  f: FlowField,
  p: Particle,
  pxPerMetre: number,
  dtFrames: number,
  rng: Rng,
  cells: number[] = startCells(f),
): Particle {
  p.age += dtFrames / FRAMES_PER_S;
  if (p.age >= p.life) return place(f, p, rng, cells);
  if (advance(f, p, pxPerMetre, dtFrames) === null) return place(f, p, rng, cells);
  return p;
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
  cells: number[] = startCells(f),
): Streamline[] {
  return Array.from({ length: n }, () => {
    const p = spawn(f, rng, cells);
    const acc = f.acc[p.cell]!;
    const points: Position[] = [[p.lon, p.lat]];
    for (let i = 0; i < steps && advance(f, p, pxPerMetre, 1) !== null; i++) {
      points.push([p.lon, p.lat]);
    }
    return { points, acc };
  });
}
