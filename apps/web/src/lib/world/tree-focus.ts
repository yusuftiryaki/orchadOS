// The single-tree mode of the 3D world (docs/3d-dunya.md §11, design
// docs/superpowers/specs/2026-12-04-tek-agac-design.md §2): the pure part.
// Which points are the tree's, its box and bounding sphere, the context
// radius, the camera that frames it, the zoom limits, the slices and the
// turntable. No three.js: the tree card's viewer (design §3.4) reuses it.
//
// Coordinates are the cloud's local east, north, up metres (ENU); the scene
// turns them into its own axes. Azimuths are clockwise from north, degrees.

export type V3 = [number, number, number];

// Fade of everything but the tree and its context, entering and leaving.
export const FADE_MS = 400;
// Ground and grass round the trunk stay as context, this bright.
export const CONTEXT_SHARE = 0.4;
// Context radius: the crown radius plus this, or the default without a crown.
export const CONTEXT_MARGIN_M = 1;
export const CONTEXT_DEFAULT_M = 2.5;
// Camera flight into the mode and back.
export const CAMERA_MS = 800;
// The bounding sphere fits the view with this margin, seen from this high.
export const FIT_MARGIN = 0.15;
export const ELEVATION_DEG = 20;
// Zoom limits, shares of the bounding sphere's radius.
export const ZOOM_MIN_SHARE = 0.3;
export const ZOOM_MAX_SHARE = 4;
// The camera never goes lower than this below the ground.
export const BELOW_GROUND_M = 0.2;
// Turntable: one turn in this long.
export const TURN_MS = 40_000;
// A slice is this thick; the tree's points outside it stay this bright.
export const SLICE_M = 0.3;
export const SLICE_OUTSIDE_SHARE = 0.08;
// The slice slider moves this much a step; its ends are multiples of it.
export const SLICE_STEP_M = 0.05;
// Tree index of a point that belongs to no tree (format.ts NO_TREE).
const NO_TREE = 65535;

const RAD = Math.PI / 180;

export interface TreeBox {
  min: V3;
  max: V3;
  // How many of the cloud's points are the tree's.
  count: number;
}

// The tree index of a tree id in one cloud (indices differ between clouds:
// a visit switch maps the tree by its id), null when the cloud has none.
export function treeIndexOf(treeIds: Map<number, string>, treeId: string): number | null {
  for (const [index, id] of treeIds) if (id === treeId) return index;
  return null;
}

// The ids of the trees with at least one point in the cloud (the "only this
// tree" button is offered for these only).
export function treesWithPoints(
  tree: Uint16Array,
  count: number,
  treeIds: Map<number, string>,
): Set<string> {
  const seen = new Set<number>();
  for (let i = 0; i < count; i++) {
    const t = tree[i];
    if (t !== NO_TREE) seen.add(t);
  }
  const out = new Set<string>();
  for (const index of seen) {
    const id = treeIds.get(index);
    if (id) out.add(id);
  }
  return out;
}

// The box round a tree's points; null when the cloud has none of them.
export function treeBox(
  enu: Float32Array,
  tree: Uint16Array,
  count: number,
  index: number | null,
): TreeBox | null {
  if (index === null) return null;
  const min: V3 = [Infinity, Infinity, Infinity];
  const max: V3 = [-Infinity, -Infinity, -Infinity];
  let n = 0;
  for (let i = 0; i < count; i++) {
    if (tree[i] !== index) continue;
    for (let k = 0; k < 3; k++) {
      const v = enu[i * 3 + k];
      if (v < min[k]) min[k] = v;
      if (v > max[k]) max[k] = v;
    }
    n++;
  }
  return n === 0 ? null : { min, max, count: n };
}

export interface Focus {
  // Where the camera looks: the trunk (east, north), the box's middle (up).
  target: V3;
  // Radius of the sphere round the target holding the whole box.
  radius: number;
}

export function focusOf(box: TreeBox, trunk: [number, number]): Focus {
  const target: V3 = [trunk[0], trunk[1], (box.min[2] + box.max[2]) / 2];
  let r2 = 0;
  for (const e of [box.min[0], box.max[0]])
    for (const n of [box.min[1], box.max[1]])
      for (const u of [box.min[2], box.max[2]])
        r2 = Math.max(r2, (e - target[0]) ** 2 + (n - target[1]) ** 2 + (u - target[2]) ** 2);
  // A single point still gets a sphere one can look at.
  return { target, radius: Math.max(0.5, Math.sqrt(r2)) };
}

// Horizontal radius round the trunk whose ground stays as context.
export function contextRadius(crownDiameterM: number | null | undefined): number {
  return typeof crownDiameterM === "number" && Number.isFinite(crownDiameterM) && crownDiameterM > 0
    ? crownDiameterM / 2 + CONTEXT_MARGIN_M
    : CONTEXT_DEFAULT_M;
}

// Distance at which a sphere of `radius` fits the vertical field of view
// with the margin. On a screen narrower than tall the horizontal field of
// view is the narrower one and is used instead (else the crown is cut).
export function fitDistance(radius: number, fovDeg: number, aspect = 1): number {
  const half = (fovDeg * RAD) / 2;
  const horizontal = Math.atan(Math.tan(half) * Math.min(1, aspect));
  return (radius * (1 + FIT_MARGIN)) / Math.sin(Math.min(half, horizontal));
}

// Where the camera stands to frame the tree: ELEVATION_DEG above the
// target, keeping the azimuth it looks along now.
export function focusCamera(focus: Focus, fovDeg: number, aspect: number, azimuthDeg: number): V3 {
  const d = fitDistance(focus.radius, fovDeg, aspect);
  const el = ELEVATION_DEG * RAD;
  const az = azimuthDeg * RAD;
  const [te, tn, tu] = focus.target;
  return [
    te - Math.sin(az) * Math.cos(el) * d,
    tn - Math.cos(az) * Math.cos(el) * d,
    tu + Math.sin(el) * d,
  ];
}

// `fitM`: the fit distance on this screen (fitDistance). On a narrow
// portrait screen it is more than ZOOM_MAX_SHARE × r; the limit must not
// pull the camera closer than the distance that shows the whole crown.
export function zoomLimits(radius: number, fitM = 0): { min: number; max: number } {
  return { min: ZOOM_MIN_SHARE * radius, max: Math.max(ZOOM_MAX_SHARE * radius, fitM) };
}

// Panning keeps the target inside the tree's box.
export function clampToBox(p: V3, box: TreeBox): V3 {
  return [0, 1, 2].map((k) => Math.min(box.max[k], Math.max(box.min[k], p[k]))) as V3;
}

// The box holding both (a visit switch only ever widens where one may pan).
export function unionBox(a: TreeBox, b: TreeBox): TreeBox {
  return {
    min: [0, 1, 2].map((k) => Math.min(a.min[k], b.min[k])) as V3,
    max: [0, 1, 2].map((k) => Math.max(a.max[k], b.max[k])) as V3,
    count: Math.max(a.count, b.count),
  };
}

// Lowest the camera may go (up, metres) over ground at `groundU`.
export function lowestCamera(groundU: number): number {
  return groundU - BELOW_GROUND_M;
}

// A slice: the points p with |normal · p − offset| <= half.
export interface Slice {
  normal: V3;
  offset: number;
  half: number;
}

export type SliceKind = "none" | "horizontal" | "vertical";

// Horizontal: `heightM` above the ground at the trunk.
export function horizontalSlice(groundU: number, heightM: number): Slice {
  return { normal: [0, 0, 1], offset: groundU + heightM, half: SLICE_M / 2 };
}

// Vertical: through the trunk, facing the camera (the plane is perpendicular
// to its horizontal view), moved `shiftM` along the view (away from the
// camera when positive).
export function verticalSlice(trunk: [number, number], azimuthDeg: number, shiftM: number): Slice {
  const az = azimuthDeg * RAD;
  const normal: V3 = [Math.sin(az), Math.cos(az), 0];
  return {
    normal,
    offset: normal[0] * trunk[0] + normal[1] * trunk[1] + shiftM,
    half: SLICE_M / 2,
  };
}

export function sliceDistance(p: V3, slice: Slice): number {
  const [a, b, c] = slice.normal;
  return a * p[0] + b * p[1] + c * p[2] - slice.offset;
}

export function inSlice(p: V3, slice: Slice): boolean {
  return Math.abs(sliceDistance(p, slice)) <= slice.half;
}

// A whole number of slider steps (no float residue: 0.1 + 0.2 stays 0.3).
function steps(value: number, round: (x: number) => number): number {
  return Number((round(value / SLICE_STEP_M - 1e-9 * Math.sign(value)) * SLICE_STEP_M).toFixed(4));
}

// The slider of a slice: its range and where it starts, on whole steps of
// SLICE_STEP_M (a range input counts its steps from `min`: an odd `min`
// would make 0 unreachable). Horizontal: height above the ground from 0 to
// the tree's top (rounded up, so the top is reachable), starting at the
// crown's middle (`middleM`, else the box's). Vertical: −r…+r from the trunk
// (rounded out), starting at exactly 0.
export function sliceRange(
  kind: Exclude<SliceKind, "none">,
  box: TreeBox,
  groundU: number,
  radius: number,
  middleM: number | null = null,
): { min: number; max: number; initial: number } {
  if (kind === "vertical") {
    const r = steps(Math.max(0, radius), Math.ceil);
    return { min: r === 0 ? 0 : -r, max: r, initial: 0 };
  }
  const top = steps(Math.max(0, box.max[2] - groundU), Math.ceil);
  const middle = middleM ?? (box.min[2] + box.max[2]) / 2 - groundU;
  return { min: 0, max: top, initial: steps(Math.min(top, Math.max(0, middle)), Math.round) };
}

// Degrees the turntable turns in `dtMs`.
export function turnDeg(dtMs: number): number {
  return (360 * dtMs) / TURN_MS;
}

// How far the fade has gone after `ms` (0 at the start, 1 done).
export function fadeAt(ms: number): number {
  return Math.min(1, Math.max(0, ms / FADE_MS));
}

// One frame of the mode's fade, `ms` after it (re)started: the uniform's
// value (1: everything but the tree faded out) and whether the mode is over
// (left and faded back in). `over` holds even when the value did not move
// (entered and left before a frame): the scene must still end the mode.
export function treeFade(ms: number, leaving: boolean): { fade: number; over: boolean } {
  const p = fadeAt(ms);
  return { fade: leaving ? 1 - p : p, over: leaving && p >= 1 };
}

// How bright one point is drawn in the mode (the vertex shader's rule,
// world-scene.ts POINT_VERTEX): the tree's own points whole (in a slice,
// those outside it SLICE_OUTSIDE_SHARE), ground within the context radius
// fading to CONTEXT_SHARE, everything else fading out; 0: not drawn.
export function focusBrightness(
  point: { own: boolean; onTree: boolean; horizontalM: number; inSlice: boolean | null },
  contextM: number,
  fade: number,
): number {
  if (point.own) return point.inSlice === false ? SLICE_OUTSIDE_SHARE : 1;
  if (!point.onTree && point.horizontalM <= contextM) return 1 + (CONTEXT_SHARE - 1) * fade;
  return 1 - fade;
}
