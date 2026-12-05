// The soil block of the tree card's 3D and how it is looked at (design
// docs/superpowers/specs/2026-12-05-zemin-kok-bolgesi-design.md §4–5;
// docs/uzman-ajan-onerileri.md 13.4, 13.11/4). Pure, no three.js: the
// camera-facing quarter cut away from the block, the block's fade with
// depth, and the camera pull-back when the block is switched on.
//
// Frame: the viewer's tree frame (east, north, up; trunk at its ground 0).
// Azimuths are clockwise from north, degrees, the way the camera looks.

import { fitDistance, type V3 } from "./tree-focus";
import { SOIL_BLOCK_DEPTH_M } from "./root-zone";

const RAD = Math.PI / 180;

// The camera rises to at least this elevation when the block switches on.
export const SOIL_MIN_ELEVATION_DEG = 25;
// The pull-back takes this long (instant with reduced motion).
export const SOIL_CAMERA_MS = 600;
// The block's colour (sRGB) and its darkening towards the bottom.
export const SOIL_COLOR = "#5a4632";
export const SOIL_DARKEN = 0.25;

// The quarter of the block cut away towards the camera: the 90° wedge round
// the trunk centred on the direction from the trunk towards the camera.
// `a` and `b` are its two edges (unit east, north): a point p is in the cut
// iff p·a > 0 and p·b > 0 (a right angle wedge: each edge is the other's
// inward normal). The GLSL of the scene uses the same test.
export interface CutQuarter {
  a: [number, number];
  b: [number, number];
}

export function cutQuarter(viewAzimuthDeg: number): CutQuarter {
  // Towards the camera: opposite to where it looks.
  const centre = (viewAzimuthDeg + 180) * RAD;
  const edge = (angle: number): [number, number] => [Math.sin(angle), Math.cos(angle)];
  return { a: edge(centre - 45 * RAD), b: edge(centre + 45 * RAD) };
}

export function inCutQuarter(p: [number, number], cut: CutQuarter): boolean {
  return p[0] * cut.a[0] + p[1] * cut.a[1] > 0 && p[0] * cut.b[0] + p[1] * cut.b[1] > 0;
}

// Opacity of the block at `below` metres under the ground at the trunk: whole
// in the upper half, falling linearly to 0 at the bottom (13.11/4: no bottom
// edge, so it does not read as "2.5 m of soil under me").
export function soilAlpha(below: number, depth = SOIL_BLOCK_DEPTH_M): number {
  const half = depth / 2;
  if (below <= half) return 1;
  if (below >= depth) return 0;
  return (depth - below) / half;
}

// The camera after the pull-back: around the same target, at least as far as
// it is and far enough to hold the tree and the block (a cylinder of
// `blockRadius` from the surface `blockTop` down to `blockBottom`), at least
// SOIL_MIN_ELEVATION_DEG high, the azimuth kept. `treeRadius` is the radius
// of the tree's sphere round the target.
export function soilPullBack(options: {
  camera: V3;
  target: V3;
  treeRadius: number;
  blockRadius: number;
  blockTop: number;
  blockBottom: number;
  fovDeg: number;
  aspect: number;
}): { position: V3; radius: number } {
  const { camera, target } = options;
  const radius = soilRadius(options);
  const de = camera[0] - target[0];
  const dn = camera[1] - target[1];
  const du = camera[2] - target[2];
  const now = Math.hypot(de, dn, du);
  const distance = Math.max(now, fitDistance(radius, options.fovDeg, options.aspect));
  const horizontal = Math.hypot(de, dn);
  const elevation = Math.max(Math.atan2(du, horizontal), SOIL_MIN_ELEVATION_DEG * RAD);
  // Without a horizontal direction (straight above), look from the south.
  const az = horizontal > 1e-9 ? Math.atan2(de, dn) : Math.PI;
  return {
    position: [
      target[0] + Math.sin(az) * Math.cos(elevation) * distance,
      target[1] + Math.cos(az) * Math.cos(elevation) * distance,
      target[2] + Math.sin(elevation) * distance,
    ],
    radius,
  };
}

// Radius of the sphere round the target holding the tree's sphere and the
// soil block (its rim at the top and the bottom).
export function soilRadius(options: {
  target: V3;
  treeRadius: number;
  blockRadius: number;
  blockTop: number;
  blockBottom: number;
}): number {
  const { target, blockRadius } = options;
  const horizontal = blockRadius + Math.hypot(target[0], target[1]);
  const up = Math.max(
    Math.abs(options.blockTop - target[2]),
    Math.abs(options.blockBottom - target[2]),
  );
  return Math.max(options.treeRadius, Math.hypot(horizontal, up));
}

// Easing of the pull-back (smooth start and end), t in 0–1.
export function easeInOut(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2;
}

// The zoom-out limit given the computed one and the camera's distance: never
// below the distance (a lowered limit does not move the camera), and while
// above the computed limit, no higher than `current` (it only comes down as
// the user zooms in). `target`: the computed limit still to reach, or null.
export function softMaxDistance(
  computed: number,
  distance: number,
  current = Infinity,
): { max: number; target: number | null } {
  if (distance <= computed + 1e-6) return { max: computed, target: null };
  return { max: Math.min(current, distance), target: computed };
}
