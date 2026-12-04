import type { Position } from "@/lib/map/geo";
import { NO_TREE } from "./format";

// Geometry of the 3D world (docs/3d-dunya.md): the cloud's local frame, the
// three.js scene axes, the ground under a point, the depth seen from a
// panorama, the timeline of the panorama → world transition and the camera
// poses at both ends of it. Pure functions; the three.js code is in
// components/portal/world-scene.ts.

const RAD = Math.PI / 180;

// WGS84, as services/pipeline geo.LocalFrame: east/north metres around a
// reference point with the meridian and prime-vertical radii at its latitude.
const A = 6378137.0;
const F = 1 / 298.257223563;
const E2 = F * (2 - F);

export interface LocalFrame {
  lat0: number;
  lon0: number;
  rN: number;
  rE: number;
}

export function localFrame(lat0: number, lon0: number): LocalFrame {
  const s = Math.sin(lat0 * RAD);
  const w = Math.sqrt(1 - E2 * s * s);
  return { lat0, lon0, rN: (A * (1 - E2)) / w ** 3, rE: (A / w) * Math.cos(lat0 * RAD) };
}

// [lng, lat] -> [east, north] metres.
export function toEN(frame: LocalFrame, position: Position): [number, number] {
  return [(position[0] - frame.lon0) * RAD * frame.rE, (position[1] - frame.lat0) * RAD * frame.rN];
}

// Scene axes (three.js is y-up, right-handed): x east, y up, z south.
export type Vec3 = [number, number, number];

export function sceneOf(e: number, n: number, u: number): Vec3 {
  return [e, u, -n];
}

// Unit vector of an azimuth (clockwise from north) and elevation, in scene axes.
export function directionOf(azimuthDeg: number, elevationDeg: number): Vec3 {
  const a = azimuthDeg * RAD;
  const el = elevationDeg * RAD;
  return [Math.cos(el) * Math.sin(a), Math.sin(el), -Math.cos(el) * Math.cos(a)];
}

// ---------------------------------------------------------------------------
// Ground
// ---------------------------------------------------------------------------

// Ground height on a coarse grid: the lowest ground point (tree index
// NO_TREE) of each cell; empty cells take their nearest filled neighbour.
export interface GroundGrid {
  minE: number;
  minN: number;
  cell: number;
  cols: number;
  rows: number;
  z: Float32Array;
}

export function groundGrid(
  enu: Float32Array,
  tree: Uint16Array,
  count: number,
  cell = 2,
): GroundGrid {
  let minE = Infinity;
  let minN = Infinity;
  let maxE = -Infinity;
  let maxN = -Infinity;
  for (let i = 0; i < count; i++) {
    const e = enu[i * 3];
    const n = enu[i * 3 + 1];
    if (e < minE) minE = e;
    if (e > maxE) maxE = e;
    if (n < minN) minN = n;
    if (n > maxN) maxN = n;
  }
  if (count === 0) {
    return { minE: 0, minN: 0, cell, cols: 1, rows: 1, z: new Float32Array([0]) };
  }
  const cols = Math.max(1, Math.ceil((maxE - minE) / cell) + 1);
  const rows = Math.max(1, Math.ceil((maxN - minN) / cell) + 1);
  const z = new Float32Array(cols * rows).fill(Infinity);
  const anyGround = tree.some((t) => t === NO_TREE);
  for (let i = 0; i < count; i++) {
    if (anyGround && tree[i] !== NO_TREE) continue;
    const c = Math.floor((enu[i * 3] - minE) / cell);
    const r = Math.floor((enu[i * 3 + 1] - minN) / cell);
    const k = r * cols + c;
    if (enu[i * 3 + 2] < z[k]) z[k] = enu[i * 3 + 2];
  }
  fillEmpty(z, cols, rows);
  return { minE, minN, cell, cols, rows, z };
}

// Breadth-first fill of empty (Infinity) cells from their filled neighbours.
function fillEmpty(z: Float32Array, cols: number, rows: number) {
  let queue: number[] = [];
  for (let k = 0; k < z.length; k++) if (Number.isFinite(z[k])) queue.push(k);
  if (queue.length === 0) {
    z.fill(0);
    return;
  }
  while (queue.length > 0) {
    const next: number[] = [];
    for (const k of queue) {
      const c = k % cols;
      const r = (k - c) / cols;
      for (const [dc, dr] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const cc = c + dc;
        const rr = r + dr;
        if (cc < 0 || rr < 0 || cc >= cols || rr >= rows) continue;
        const kk = rr * cols + cc;
        if (Number.isFinite(z[kk])) continue;
        z[kk] = z[k];
        next.push(kk);
      }
    }
    queue = next;
  }
}

export function groundAt(grid: GroundGrid, e: number, n: number): number {
  const c = Math.min(grid.cols - 1, Math.max(0, Math.floor((e - grid.minE) / grid.cell)));
  const r = Math.min(grid.rows - 1, Math.max(0, Math.floor((n - grid.minN) / grid.cell)));
  return grid.z[r * grid.cols + c];
}

// ---------------------------------------------------------------------------
// Depth seen from the panorama
// ---------------------------------------------------------------------------

// Distance to the nearest point in each cell of an equirectangular grid
// around `eye` ([e, n, u]), laid out like the panorama: row 0 is the zenith,
// the centre column looks along `headingDeg`, azimuth grows to the right.
// Cells without a point are Infinity (sky, or too sparse); one pass of a 3×3
// minimum closes the gaps between far points.
export function depthPanorama(
  enu: Float32Array,
  count: number,
  eye: Vec3,
  headingDeg: number,
  width: number,
  height: number,
): Float32Array {
  const raw = new Float32Array(width * height).fill(Infinity);
  for (let i = 0; i < count; i++) {
    const de = enu[i * 3] - eye[0];
    const dn = enu[i * 3 + 1] - eye[1];
    const du = enu[i * 3 + 2] - eye[2];
    const horizontal = Math.hypot(de, dn);
    const d = Math.hypot(horizontal, du);
    if (d < 0.2) continue;
    const az = Math.atan2(de, dn) / RAD - headingDeg;
    const el = Math.atan2(du, horizontal) / RAD;
    let u = (az / 360 + 0.5) % 1;
    if (u < 0) u += 1;
    const col = Math.min(width - 1, Math.floor(u * width));
    const row = Math.min(height - 1, Math.max(0, Math.floor((0.5 - el / 180) * height)));
    const k = row * width + col;
    if (d < raw[k]) raw[k] = d;
  }
  const out = new Float32Array(width * height);
  for (let r = 0; r < height; r++) {
    for (let c = 0; c < width; c++) {
      let m = raw[r * width + c];
      for (let dr = -1; dr <= 1; dr++) {
        const rr = r + dr;
        if (rr < 0 || rr >= height) continue;
        for (let dc = -1; dc <= 1; dc++) {
          const cc = (c + dc + width) % width;
          const v = raw[rr * width + cc];
          if (v < m) m = v;
        }
      }
      out[r * width + c] = m;
    }
  }
  return out;
}

// Farthest point of the cloud from `eye`: where the reveal wave ends.
export function farthest(enu: Float32Array, count: number, eye: Vec3): number {
  let max = 0;
  for (let i = 0; i < count; i++) {
    const d = Math.hypot(enu[i * 3] - eye[0], enu[i * 3 + 1] - eye[1], enu[i * 3 + 2] - eye[2]);
    if (d > max) max = d;
  }
  return max;
}

// ---------------------------------------------------------------------------
// Transition
// ---------------------------------------------------------------------------

export interface TransitionState {
  // Share of the cloud revealed by the wave, 0..1 of the farthest distance.
  reveal: number;
  // Opacity of the photo sphere.
  photo: number;
  // 0 at the panorama's camera, 1 at the overview pose.
  rise: number;
  // Opacity of the measurement drawings and labels.
  overlay: number;
}

export const ENTER_MS = 2800;
export const EXIT_MS = 1300;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const span = (t: number, from: number, to: number) => clamp01((t - from) / (to - from));
export const easeInOut = (x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);

// Entering: the wave sweeps out from the camera (slow near it, so the first
// trees visibly turn into points), the photo fades once the wave has passed
// the nearby trees, then the camera rises and the measurements appear.
export function enterState(ms: number): TransitionState {
  return {
    reveal: span(ms, 100, 1500) ** 1.6,
    photo: 1 - span(ms, 1000, 1500),
    rise: easeInOut(span(ms, 1500, ENTER_MS)),
    overlay: span(ms, 1900, 2700),
  };
}

// Leaving: the measurements go, the camera flies back down to the
// panorama's viewpoint and the photo returns over the points.
export function exitState(ms: number): TransitionState {
  return {
    reveal: 1,
    photo: span(ms, 1000, 1300),
    rise: 1 - easeInOut(span(ms, 0, 1000)),
    overlay: 1 - span(ms, 0, 300),
  };
}

export interface Pose {
  position: Vec3;
  target: Vec3;
  fovDeg: number;
}

export const OVERVIEW_FOV = 50;
const OVERVIEW_ELEVATION = 38;

// The panorama's camera (scene axes) looking where the visitor looked.
export function panoramaPose(
  eye: Vec3,
  azimuthDeg: number,
  pitchDeg: number,
  fovDeg: number,
): Pose {
  const d = directionOf(azimuthDeg, pitchDeg);
  return {
    position: eye,
    target: [eye[0] + d[0] * 10, eye[1] + d[1] * 10, eye[2] + d[2] * 10],
    fovDeg,
  };
}

// The overview (docs/3d-dunya.md §3, point 5): the whole parcel framed from
// the direction the visitor was looking. `ParcelBox` is an axis-aligned box in
// east, north, up metres of the scene's frame.
export interface ParcelBox {
  minE: number;
  minN: number;
  maxE: number;
  maxN: number;
  // Ground height at the box's centre, and the top of what stands in it.
  groundZ: number;
  topZ: number;
}

export const OVERVIEW_MIN_DISTANCE_M = 25;

// The camera at `elevationDeg` above the box's centre (on the ground), seen
// from `azimuthDeg` (the camera looks along it), as near as all eight corners
// of the box still fit in the frame with `margin` (of the half-width / half-
// height, in normalised device coordinates) on every side, for the screen's
// `aspect` (width / height): both the vertical and the horizontal field of
// view bind. Closed form: in the camera's frame a corner at (x, y) across and
// `z` deep fits when z >= |x| / ((1 - margin) tan(hfov / 2)) and likewise for
// y; z grows one for one with the distance, so each corner gives a lower
// bound on it. At least OVERVIEW_MIN_DISTANCE_M.
export function framedOverviewPose({
  box,
  azimuthDeg,
  aspect,
  fovDeg = OVERVIEW_FOV,
  elevationDeg = OVERVIEW_ELEVATION,
  margin = 0.08,
}: {
  box: ParcelBox;
  azimuthDeg: number;
  aspect: number;
  fovDeg?: number;
  elevationDeg?: number;
  margin?: number;
}): Pose {
  const ce = (box.minE + box.maxE) / 2;
  const cn = (box.minN + box.maxN) / 2;
  const target = sceneOf(ce, cn, box.groundZ);
  // Forward (camera -> target), right and up, in scene axes.
  const f = directionOf(azimuthDeg, -elevationDeg);
  const r: Vec3 = [-f[2], 0, f[0]];
  const rl = Math.hypot(r[0], r[2]) || 1;
  r[0] /= rl;
  r[2] /= rl;
  const u: Vec3 = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  const tanV = Math.tan((fovDeg * RAD) / 2) * (1 - margin);
  const tanH = tanV * (Number.isFinite(aspect) && aspect > 0 ? aspect : 1);
  let distance = OVERVIEW_MIN_DISTANCE_M;
  for (const e of [box.minE, box.maxE]) {
    for (const n of [box.minN, box.maxN]) {
      for (const z of [box.groundZ, box.topZ]) {
        const p = sceneOf(e, n, z);
        const rel: Vec3 = [p[0] - target[0], p[1] - target[1], p[2] - target[2]];
        const x = rel[0] * r[0] + rel[1] * r[1] + rel[2] * r[2];
        const y = rel[0] * u[0] + rel[1] * u[1] + rel[2] * u[2];
        const depth = rel[0] * f[0] + rel[1] * f[1] + rel[2] * f[2];
        distance = Math.max(distance, Math.abs(x) / tanH - depth, Math.abs(y) / tanV - depth);
      }
    }
  }
  return {
    position: [
      target[0] - f[0] * distance,
      target[1] - f[1] * distance,
      target[2] - f[2] * distance,
    ],
    target,
    fovDeg,
  };
}

// A tree for the parcel's box: where it stands (scene frame, east/north) and
// its crown radius, if measured.
export interface BoxTree {
  id: string;
  en: [number, number];
  crownRadiusM: number | null;
}

const BOX_SAMPLE = 60000;
const BOX_MIN_TREES = 3;
const BOX_TREE_PAD_M = 3;

// The box the overview frames: the footprint of the trees that have points in
// the cloud, widened by their crown radius (3 m without one), when there are
// at least three of them; otherwise the 2nd-98th percentile east/north extent
// of the points (stray points left out). Up: from the ground at the box's
// centre to the 98th percentile of the heights of the points in the box. The
// cloud's points are offset by `offset` (east, north, up: another visit's
// origin in the scene's frame); `groundZ` is the scene's ground. A sample of
// the points (evenly strided) is enough. Null for an empty cloud.
export function parcelBox(
  cloud: { enu: Float32Array; count: number; tree: Uint16Array; treeIds: Map<number, string> },
  trees: BoxTree[],
  groundZ: (e: number, n: number) => number,
  offset: Vec3 = [0, 0, 0],
): ParcelBox | null {
  const stride = Math.max(1, Math.ceil(cloud.count / BOX_SAMPLE));
  const es: number[] = [];
  const ns: number[] = [];
  const us: number[] = [];
  const present = new Set<number>();
  for (let i = 0; i < cloud.count; i++) {
    const t = cloud.tree[i];
    if (t !== NO_TREE) present.add(t);
  }
  for (let i = 0; i < cloud.count; i += stride) {
    const e = cloud.enu[i * 3] + offset[0];
    const n = cloud.enu[i * 3 + 1] + offset[1];
    const u = cloud.enu[i * 3 + 2] + offset[2];
    if (!Number.isFinite(e) || !Number.isFinite(n) || !Number.isFinite(u)) continue;
    es.push(e);
    ns.push(n);
    us.push(u);
  }
  if (es.length === 0) return null;
  const ids = new Set([...present].map((index) => cloud.treeIds.get(index)).filter(Boolean));
  const withPoints = trees.filter((t) => ids.has(t.id));
  let minE: number;
  let minN: number;
  let maxE: number;
  let maxN: number;
  if (withPoints.length >= BOX_MIN_TREES) {
    minE = minN = Infinity;
    maxE = maxN = -Infinity;
    for (const t of withPoints) {
      const pad = t.crownRadiusM != null && t.crownRadiusM > 0 ? t.crownRadiusM : BOX_TREE_PAD_M;
      minE = Math.min(minE, t.en[0] - pad);
      maxE = Math.max(maxE, t.en[0] + pad);
      minN = Math.min(minN, t.en[1] - pad);
      maxN = Math.max(maxN, t.en[1] + pad);
    }
  } else {
    [minE, maxE] = percentiles(es, 0.02, 0.98);
    [minN, maxN] = percentiles(ns, 0.02, 0.98);
  }
  const ground = groundZ((minE + maxE) / 2, (minN + maxN) / 2);
  const inside: number[] = [];
  for (let k = 0; k < es.length; k++) {
    if (es[k] >= minE && es[k] <= maxE && ns[k] >= minN && ns[k] <= maxN) inside.push(us[k]);
  }
  const top = inside.length > 0 ? percentiles(inside, 0.98, 0.98)[0] : ground;
  return { minE, minN, maxE, maxN, groundZ: ground, topZ: Math.max(ground, top) };
}

// Two quantiles (nearest rank) of the values.
function percentiles(values: number[], lo: number, hi: number): [number, number] {
  const v = Float64Array.from(values).sort();
  const at = (q: number) => v[Math.min(v.length - 1, Math.max(0, Math.round(q * (v.length - 1))))];
  return [at(lo), at(hi)];
}

// Where a world opened without a panorama starts (staff, docs/3d-dunya.md
// §9.4): the middle of the cloud's southern edge, looking north; the
// overview frames the whole parcel from that direction (framedOverviewPose).
// East, north metres; null for an empty cloud.
export function overviewStart(
  enu: Float32Array,
  count: number,
): { eyeEN: [number, number]; headingDeg: number } | null {
  let minE = Infinity;
  let maxE = -Infinity;
  let minN = Infinity;
  for (let i = 0; i < count; i++) {
    const e = enu[i * 3];
    const n = enu[i * 3 + 1];
    if (!Number.isFinite(e) || !Number.isFinite(n)) continue;
    if (e < minE) minE = e;
    if (e > maxE) maxE = e;
    if (n < minN) minN = n;
  }
  if (!Number.isFinite(minE)) return null;
  return { eyeEN: [(minE + maxE) / 2, minN], headingDeg: 0 };
}

export function lerpPose(a: Pose, b: Pose, t: number): Pose {
  const mix = (x: Vec3, y: Vec3): Vec3 => [
    x[0] + (y[0] - x[0]) * t,
    x[1] + (y[1] - x[1]) * t,
    x[2] + (y[2] - x[2]) * t,
  ];
  return {
    position: mix(a.position, b.position),
    target: mix(a.target, b.target),
    fovDeg: a.fovDeg + (b.fovDeg - a.fovDeg) * t,
  };
}

// ---------------------------------------------------------------------------
// Colours and picking
// ---------------------------------------------------------------------------

// Sequential ramp for a measured value (low: dark blue-violet, high: yellow),
// stops of viridis. Returns 0..1 RGB.
const RAMP: Vec3[] = [
  [0.267, 0.005, 0.329],
  [0.231, 0.322, 0.545],
  [0.129, 0.569, 0.549],
  [0.369, 0.788, 0.384],
  [0.993, 0.906, 0.144],
];

export function rampColor(t: number): Vec3 {
  const x = clamp01(Number.isFinite(t) ? t : 0) * (RAMP.length - 1);
  const i = Math.min(RAMP.length - 2, Math.floor(x));
  const f = x - i;
  const a = RAMP[i];
  const b = RAMP[i + 1];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

// Range of the values for a legend: min and max, widened when they meet.
export function valueRange(values: number[]): { min: number; max: number } | null {
  const v = values.filter(Number.isFinite);
  if (v.length === 0) return null;
  let min = Math.min(...v);
  let max = Math.max(...v);
  if (max - min < 1e-6) {
    min -= 0.5;
    max += 0.5;
  }
  return { min, max };
}

// The item whose screen point is nearest to (x, y), within `maxPx`.
export function pickNearest<T extends { x: number; y: number }>(
  items: T[],
  x: number,
  y: number,
  maxPx: number,
): T | null {
  let best: T | null = null;
  let bestD = maxPx;
  for (const item of items) {
    const d = Math.hypot(item.x - x, item.y - y);
    if (d <= bestD) {
      best = item;
      bestD = d;
    }
  }
  return best;
}

// Diverging ramp for a change between two visits: t = -1 shrank (orange-red),
// 0 unchanged (grey), 1 grew (green). Returns 0..1 RGB.
const LOSS: Vec3 = [0.85, 0.36, 0.16];
const SAME: Vec3 = [0.62, 0.62, 0.6];
const GAIN: Vec3 = [0.16, 0.68, 0.4];

export function divergingColor(t: number): Vec3 {
  const x = Math.max(-1, Math.min(1, Number.isFinite(t) ? t : 0));
  const [a, b] = x < 0 ? [SAME, LOSS] : [SAME, GAIN];
  const f = Math.abs(x);
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

// Half-width of a symmetric legend for changes: the largest change, at least
// `floor` (so a parcel that barely changed is not painted in full colours).
export function changeSpan(values: number[], floor = 0.1): number {
  const v = values.filter(Number.isFinite).map(Math.abs);
  return Math.max(floor, ...v);
}

// Offset of another visit's cloud in the scene's frame: its origin seen from
// the first cloud's origin (east, north, up metres).
export function originOffset(
  frame: LocalFrame,
  frameHeightM: number,
  origin: { lat: number; lon: number; heightM: number },
): Vec3 {
  const [e, n] = toEN(frame, [origin.lon, origin.lat]);
  return [e, n, origin.heightM - frameHeightM];
}
