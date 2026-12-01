import type { Position } from "@/lib/map/geo";
import { distanceM, normalize180, offsetM, type Neighbour, type TourPanorama } from "./tour";

// Street View-like navigation in the 360° tour (components/portal/tour.tsx):
// chevrons lying on the ground towards the neighbouring panoramas, a disc
// on the ground under the pointer, a click on the ground to walk to the
// panorama nearest that point, forward and back steps from the keyboard,
// and walking that keeps the view's compass direction. Pure geometry for
// unit tests; angles in degrees, yaw from the panorama's centre column
// (rightwards), pitch up positive, distances in metres on the ground.

const RAD = Math.PI / 180;
const EARTH_RADIUS_M = 6_371_008.8;

export interface SpherePoint {
  yawDeg: number;
  pitchDeg: number;
}

// The ground point `forwardM` ahead and `rightM` to the right of the camera,
// along view yaw `yawDeg`, seen from `cameraHeightM` above the ground.
export function groundToSphere(
  yawDeg: number,
  forwardM: number,
  rightM: number,
  cameraHeightM: number,
): SpherePoint {
  return {
    yawDeg: normalize180(yawDeg + Math.atan2(rightM, forwardM) / RAD),
    pitchDeg: -Math.atan2(cameraHeightM, Math.hypot(forwardM, rightM)) / RAD,
  };
}

// The horizontal distance to the ground point seen at `pitchDeg`, or null
// at or above the horizon (and beyond `maxM`).
export function groundDistance(
  pitchDeg: number,
  cameraHeightM: number,
  { minPitchDeg = 1.5, maxM = 40 } = {},
): number | null {
  if (pitchDeg > -minPitchDeg) return null;
  const d = cameraHeightM / Math.tan(-pitchDeg * RAD);
  return d > maxM ? null : d;
}

// Where the chevrons lie: their middle this far from the camera, along the
// neighbour's direction (Street View draws them in a ring at the feet).
export const CHEVRON_DISTANCE_M = 2.6;

// A chevron on the ground in its own frame (metres: x to the right, y along
// the walk): an arrowhead with a shallow notch, so the middle of its
// bounding box is on the shape (a click there hits the arrow).
const CHEVRON: [number, number][] = [
  [0, 0.4],
  [0.44, -0.2],
  [0, -0.04],
  [-0.44, -0.2],
];

// The chevron towards yaw `yawDeg` as points on the sphere.
export function chevronPolygon(
  yawDeg: number,
  cameraHeightM: number,
  distance = CHEVRON_DISTANCE_M,
): SpherePoint[] {
  return CHEVRON.map(([x, y]) => groundToSphere(yawDeg, distance + y, x, cameraHeightM));
}

// Radius of the disc under the pointer, on the ground.
export const DISC_RADIUS_M = 0.45;

// A circle on the ground `distance` away along `yawDeg`, as points on the
// sphere (drawn as an ellipse in perspective).
export function groundDisc(
  yawDeg: number,
  distance: number,
  cameraHeightM: number,
  { radiusM = DISC_RADIUS_M, steps = 24 } = {},
): SpherePoint[] {
  const out: SpherePoint[] = [];
  for (let i = 0; i < steps; i++) {
    const a = (2 * Math.PI * i) / steps;
    out.push(
      groundToSphere(
        yawDeg,
        distance + radiusM * Math.cos(a),
        radiusM * Math.sin(a),
        cameraHeightM,
      ),
    );
  }
  return out;
}

// The point `distance` metres from `from` towards `azimuthDeg` (clockwise
// from north); the inverse of offsetM, exact enough within a parcel.
export function destination(from: Position, azimuthDeg: number, distance: number): Position {
  const east = Math.sin(azimuthDeg * RAD) * distance;
  const north = Math.cos(azimuthDeg * RAD) * distance;
  const lat = from[1] + north / (RAD * EARTH_RADIUS_M);
  const lat0 = ((from[1] + lat) / 2) * RAD;
  return [from[0] + east / (RAD * EARTH_RADIUS_M * Math.cos(lat0)), lat];
}

// A click on the ground is this close to a panorama at most, or this share
// of its distance when farther (far clicks are less precise: a pixel there
// covers more ground, and panoramas along a row can be 15 m apart).
export const GROUND_PICK_RADIUS_M = 6;
export const GROUND_PICK_SHARE = 0.6;
// ...and that panorama this far from the camera at most.
export const GROUND_PICK_RANGE_M = 40;

export interface GroundTarget<T> {
  panorama: T;
  distanceM: number;
  // Direction of the walk, as yaw in the current panorama.
  yawDeg: number;
}

// The panorama to walk to after a click on the ground `groundM` away along
// `yawDeg`: the one nearest that point. Null when the current panorama is
// the nearest (a click at one's feet) or none is near enough.
export function groundTarget<T extends TourPanorama>(
  panoramas: T[],
  current: T,
  yawDeg: number,
  groundM: number,
  { radiusM = GROUND_PICK_RADIUS_M, share = GROUND_PICK_SHARE, rangeM = GROUND_PICK_RANGE_M } = {},
): GroundTarget<T> | null {
  const point = destination(current.position, current.headingDeg + yawDeg, groundM);
  let best: T | null = null;
  let bestDistance = distanceM(current.position, point);
  for (const p of panoramas) {
    if (p.id === current.id) continue;
    const d = distanceM(p.position, point);
    if (d >= bestDistance) continue;
    if (distanceM(current.position, p.position) > rangeM) continue;
    best = p;
    bestDistance = d;
  }
  if (!best || bestDistance > Math.max(radiusM, share * groundM)) return null;
  const [e, n] = offsetM(current.position, best.position);
  return {
    panorama: best,
    distanceM: Math.hypot(e, n),
    yawDeg: normalize180(Math.atan2(e, n) / RAD - current.headingDeg),
  };
}

// The neighbour a forward (1) or back (-1) step walks to: the one closest to
// the view direction (or its opposite) within `coneDeg`, ties to the nearer.
export function stepTarget<T>(
  neighbours: Neighbour<T>[],
  viewYawDeg: number,
  dir: 1 | -1,
  coneDeg = 50,
): Neighbour<T> | null {
  const aim = dir === 1 ? viewYawDeg : viewYawDeg + 180;
  let best: Neighbour<T> | null = null;
  let bestOff = Infinity;
  for (const n of neighbours) {
    const off = Math.abs(normalize180(n.yawDeg - aim));
    if (off > coneDeg) continue;
    if (
      off < bestOff - 1e-9 ||
      (Math.abs(off - bestOff) <= 1e-9 && best && n.distanceM < best.distanceM)
    ) {
      best = n;
      bestOff = off;
    }
  }
  return best;
}

// The yaw in `next` that looks the same compass direction as `viewYawDeg`
// in `current`: walking keeps the view's direction, as in Street View.
export function keepHeading(
  current: Pick<TourPanorama, "headingDeg">,
  viewYawDeg: number,
  next: Pick<TourPanorama, "headingDeg">,
): number {
  return normalize180(current.headingDeg + viewYawDeg - next.headingDeg);
}

// How the old view leaves when walking: flying into the walk's direction
// when it is in front, shrinking away when behind, a plain fade sideways.
export type WalkMotion = "forward" | "back" | "side";

export function walkMotion(viewYawDeg: number, walkYawDeg: number): WalkMotion {
  const off = Math.abs(normalize180(walkYawDeg - viewYawDeg));
  if (off <= 60) return "forward";
  if (off >= 120) return "back";
  return "side";
}

// How much the old view grows when flying `distance` metres forward.
export function walkScale(distance: number): number {
  return 1.3 + Math.min(Math.max(distance, 0), 10) * 0.07;
}
