// The measured ground surface of the tree card's 3D (`ground-surface-v1`,
// docs/superpowers/specs/2026-12-05-zemin-kok-bolgesi-design.md §3;
// docs/3d-dunya.md §13). Pure, no three.js: a square grid round the trunk
// from the block's context points (ground and grass, never the tree's own),
// each cell's height the 20th percentile of its points (grass and stone tops
// stay out) and its colour their mean; empty cells filled by inverse
// distance weighting and flagged. Fewer than 3 filled cells: a flat plane
// through the trunk's ground (docs/uzman-ajan-onerileri.md 13.5, source 3).
//
// Frame: the viewer's tree frame (tree-viewer.ts toTreeFrame): metres east,
// north, up from the trunk at its ground.

export const GROUND_SURFACE_METHOD = "ground-surface-v1";
// Grid cell, metres.
export const GROUND_CELL_M = 0.25;
// Height of a cell: this percentile of its points.
export const GROUND_PERCENTILE = 0.2;
// Empty cells: inverse distance weighting over this many nearest filled cells.
export const IDW_NEIGHBOURS = 8;
// Fewer filled cells than this: a flat plane.
export const MIN_FILLED_CELLS = 3;
// The surface fades out over its outer metres (13.8/3: round edge).
export const EDGE_FADE_M = 0.5;
// The extra radius past the root zone's upper layer (13.8/4).
export const ROOT_ZONE_MARGIN_M = 0.5;
// Neutral soil colour of a flat plane (sRGB).
export const NEUTRAL_SOIL: [number, number, number] = [0x6b, 0x5a, 0x45];
// Interpolated cells are drawn this bright (13.8/3: honesty).
export const INTERPOLATED_SHARE = 0.7;

export interface GroundSurface {
  cellM: number;
  // Cells per side; cell (i, j) covers east [origin + i·cell, +cell) and
  // north [origin + j·cell, +cell); origin = −size·cell / 2.
  size: number;
  // Per cell (index j·size + i): height (up, metres), sRGB colour (3 bytes),
  // 1 when interpolated (or the flat plane), else 0.
  heights: Float32Array;
  colors: Uint8Array;
  interpolated: Uint8Array;
  // Horizontal radius round the trunk the surface is drawn to.
  radius: number;
  // The surface's height at the trunk (heightAt(0, 0)).
  groundAtTrunk: number;
  // A flat plane (fewer than MIN_FILLED_CELLS cells had points).
  flat: boolean;
}

// The surface radius: max(context radius, R1 + 0.5) (13.8/4); the context
// radius alone when no root zone is drawn (R1 null).
export function surfaceRadius(contextRadiusM: number, upperRadiusM: number | null): number {
  return upperRadiusM === null
    ? contextRadiusM
    : Math.max(contextRadiusM, upperRadiusM + ROOT_ZONE_MARGIN_M);
}

const toLinear = (c: number) => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const toSrgb = (l: number) => {
  const s = l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, s)) * 255);
};

// The q-quantile of values (sorted in place), linear between ranks.
export function quantile(values: number[], q: number): number {
  values.sort((a, b) => a - b);
  const at = (values.length - 1) * q;
  const lo = Math.floor(at);
  const hi = Math.min(values.length - 1, lo + 1);
  return values[lo] + (values[hi] - values[lo]) * (at - lo);
}

export interface GroundInput {
  // Tree-frame positions (x0 y0 z0 x1 …) and sRGB colours of the block.
  local: Float32Array;
  color: Uint8Array;
  // The context points are [from, to) (the tree's own come first).
  from: number;
  to: number;
  radius: number;
  cellM?: number;
}

export function groundSurface(input: GroundInput): GroundSurface {
  const cellM = input.cellM ?? GROUND_CELL_M;
  const radius = input.radius;
  const half = Math.max(1, Math.ceil(radius / cellM));
  const size = 2 * half;
  const origin = -half * cellM;
  const n = size * size;
  const zs: number[][] = Array.from({ length: n }, () => []);
  const lin = new Float64Array(3 * n);
  for (let p = input.from; p < input.to; p++) {
    const x = input.local[3 * p];
    const y = input.local[3 * p + 1];
    const i = Math.floor((x - origin) / cellM);
    const j = Math.floor((y - origin) / cellM);
    if (i < 0 || j < 0 || i >= size || j >= size) continue;
    const k = j * size + i;
    zs[k].push(input.local[3 * p + 2]);
    for (let c = 0; c < 3; c++) lin[3 * k + c] += toLinear(input.color[3 * p + c]);
  }
  const heights = new Float32Array(n);
  const colors = new Uint8Array(3 * n);
  const interpolated = new Uint8Array(n);
  const filled: number[] = [];
  for (let k = 0; k < n; k++) {
    const count = zs[k].length;
    if (count === 0) continue;
    heights[k] = quantile(zs[k], GROUND_PERCENTILE);
    for (let c = 0; c < 3; c++) colors[3 * k + c] = toSrgb(lin[3 * k + c] / count);
    filled.push(k);
  }
  const centre = (k: number): [number, number] => [
    origin + ((k % size) + 0.5) * cellM,
    origin + (Math.floor(k / size) + 0.5) * cellM,
  ];

  if (filled.length < MIN_FILLED_CELLS) {
    heights.fill(0);
    interpolated.fill(1);
    for (let k = 0; k < n; k++) colors.set(NEUTRAL_SOIL, 3 * k);
    return { cellM, size, heights, colors, interpolated, radius, groundAtTrunk: 0, flat: true };
  }

  // Inverse distance weighting (power 2) over the nearest filled cells, for
  // the empty cells within the radius plus a cell (the mesh samples there).
  const reach = radius + 2 * cellM;
  const fc = filled.map(centre);
  const near = new Array<number>(IDW_NEIGHBOURS);
  const nearD = new Array<number>(IDW_NEIGHBOURS);
  for (let k = 0; k < n; k++) {
    if (zs[k].length > 0) continue;
    const [x, y] = centre(k);
    if (Math.hypot(x, y) > reach) {
      interpolated[k] = 1;
      continue;
    }
    let m = 0;
    for (let f = 0; f < filled.length; f++) {
      const d = (fc[f][0] - x) ** 2 + (fc[f][1] - y) ** 2;
      if (m < IDW_NEIGHBOURS) {
        let at = m++;
        while (at > 0 && nearD[at - 1] > d) {
          nearD[at] = nearD[at - 1];
          near[at] = near[at - 1];
          at--;
        }
        nearD[at] = d;
        near[at] = f;
      } else if (d < nearD[m - 1]) {
        let at = m - 1;
        while (at > 0 && nearD[at - 1] > d) {
          nearD[at] = nearD[at - 1];
          near[at] = near[at - 1];
          at--;
        }
        nearD[at] = d;
        near[at] = f;
      }
    }
    let w = 0;
    let h = 0;
    const col = [0, 0, 0];
    for (let q = 0; q < m; q++) {
      const src = filled[near[q]];
      const wq = 1 / Math.max(1e-9, nearD[q]);
      w += wq;
      h += wq * heights[src];
      for (let c = 0; c < 3; c++) col[c] += wq * toLinear(colors[3 * src + c]);
    }
    heights[k] = h / w;
    for (let c = 0; c < 3; c++) colors[3 * k + c] = toSrgb(col[c] / w);
    interpolated[k] = 1;
  }
  const surface: GroundSurface = {
    cellM,
    size,
    heights,
    colors,
    interpolated,
    radius,
    groundAtTrunk: 0,
    flat: false,
  };
  surface.groundAtTrunk = heightAt(surface, 0, 0);
  return surface;
}

// Bilinear weights of (x, y) between the four nearest cell centres (clamped
// at the grid's edge): [k00, k10, k01, k11] cells and their weights.
function bilinear(s: GroundSurface, x: number, y: number) {
  const origin = (-s.size * s.cellM) / 2;
  const fx = Math.min(s.size - 1, Math.max(0, (x - origin) / s.cellM - 0.5));
  const fy = Math.min(s.size - 1, Math.max(0, (y - origin) / s.cellM - 0.5));
  const i0 = Math.floor(fx);
  const j0 = Math.floor(fy);
  const i1 = Math.min(s.size - 1, i0 + 1);
  const j1 = Math.min(s.size - 1, j0 + 1);
  const tx = fx - i0;
  const ty = fy - j0;
  return {
    cells: [j0 * s.size + i0, j0 * s.size + i1, j1 * s.size + i0, j1 * s.size + i1],
    weights: [(1 - tx) * (1 - ty), tx * (1 - ty), (1 - tx) * ty, tx * ty],
  };
}

// The surface's height at (east, north), bilinear between cell centres (the
// root zone's upper layer hangs from it, 13.5).
export function heightAt(s: GroundSurface, x: number, y: number): number {
  const { cells, weights } = bilinear(s, x, y);
  let h = 0;
  for (let q = 0; q < 4; q++) h += weights[q] * s.heights[cells[q]];
  return h;
}

// The colour (sRGB 0–1, interpolated cells at INTERPOLATED_SHARE) at
// (east, north), bilinear between cell centres; for the mesh's vertices.
export function shadeAt(s: GroundSurface, x: number, y: number): [number, number, number] {
  const { cells, weights } = bilinear(s, x, y);
  const out: [number, number, number] = [0, 0, 0];
  for (let q = 0; q < 4; q++) {
    const k = cells[q];
    const dim = s.interpolated[k] ? INTERPOLATED_SHARE : 1;
    for (let c = 0; c < 3; c++) out[c] += (weights[q] * dim * s.colors[3 * k + c]) / 255;
  }
  return out;
}

// With the soil block on (docs/uzman-ajan-onerileri.md 13.12) the block's
// top is drawn smooth: the colour averaged over SMOOTH_REACH_M round the
// point (a 5 × 5 sample grid), most of its saturation taken out and pulled
// towards the soil's own colour, so the top reads as ground, not as speckle.
export const SMOOTH_REACH_M = 0.6;
export const SMOOTH_DESATURATE = 0.6;
export const SMOOTH_SOIL_SHARE = 0.45;
// sRGB 0–1; a little lighter than the block's sides (soil-view.ts SOIL_COLOR).
export const SMOOTH_SOIL: [number, number, number] = [0x9a / 255, 0x7a / 255, 0x5a / 255];

export function smoothShadeAt(s: GroundSurface, x: number, y: number): [number, number, number] {
  const sum: [number, number, number] = [0, 0, 0];
  let n = 0;
  for (let i = -2; i <= 2; i++) {
    for (let j = -2; j <= 2; j++) {
      const c = shadeAt(s, x + (i * SMOOTH_REACH_M) / 2, y + (j * SMOOTH_REACH_M) / 2);
      for (let k = 0; k < 3; k++) sum[k] += c[k];
      n++;
    }
  }
  const mean = sum.map((v) => v / n);
  const grey = 0.3 * mean[0] + 0.59 * mean[1] + 0.11 * mean[2];
  return mean.map((v, k) => {
    const flat = v + (grey - v) * SMOOTH_DESATURATE;
    return flat + (SMOOTH_SOIL[k] - flat) * SMOOTH_SOIL_SHARE;
  }) as [number, number, number];
}

// Opacity of the surface at a horizontal distance from the trunk: whole
// inside, falling to 0 over the outer EDGE_FADE_M, none past the radius.
export function edgeAlpha(radius: number, distanceM: number): number {
  if (distanceM >= radius) return 0;
  return Math.min(1, (radius - distanceM) / EDGE_FADE_M);
}
