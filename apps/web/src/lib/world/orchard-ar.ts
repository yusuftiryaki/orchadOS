import type { Position } from "@/lib/map/geo";
import { localFrame, toEN, type LocalFrame } from "./geometry";

// AR standing in the orchard (İP21, docs/uydu-izleme.md §6.2): how the phone's
// own coordinates are tied to the tree map. A phone's GPS (3–5 m) and compass
// cannot tell trees 6–8 m apart, so they are not used for it: the visitor
// touches the foot of trees they know, and two such touches fix the map.
// Pure functions; the WebXR session is in components/portal/orchard-ar.ts.

// The touched trees have to lie this far apart: closer, a hand's width of
// error turns the far trees by metres.
export const MIN_BASELINE_M = 4;
// Distances between touched trees in AR and on the map may differ this much
// (map error up to 0.5 m per tree, a touch beside the trunk), else a wrong
// tree was named.
export const MAX_RESIDUAL_M = 1.2;
// Trees farther than this are not drawn (tracking drifts as one walks).
export const VIEW_M = 30;
// Walked this far from the touched trees: suggest aligning again.
export const DRIFT_WARN_M = 25;

// Horizontal coordinates: AR x, z (metres, y is up, gravity aligned).
export type ArPoint = [number, number];

export interface Touch {
  treeId: string;
  ar: ArPoint;
  en: [number, number];
}

export interface Alignment {
  yawRad: number;
  // AR position of the map's origin.
  tx: number;
  tz: number;
  // Largest distance between a touch and where the alignment puts its tree.
  residualM: number;
}

export type AlignProblem = "need_two" | "too_close" | "mismatch";

// East, north -> AR x, z.
export function toAr(a: Pick<Alignment, "yawRad" | "tx" | "tz">, en: [number, number]): ArPoint {
  const c = Math.cos(a.yawRad);
  const s = Math.sin(a.yawRad);
  // Scene axes: x east, z south.
  const x = en[0];
  const z = -en[1];
  return [a.tx + c * x + s * z, a.tz - s * x + c * z];
}

// Rigid fit (turn about the vertical and shift, true scale) over the touches.
export function align(touches: Touch[]): Alignment | AlignProblem {
  if (touches.length < 2) return "need_two";
  const n = touches.length;
  let baseline = 0;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const [p, q] = [touches[i], touches[j]];
      const onMap = Math.hypot(p.en[0] - q.en[0], p.en[1] - q.en[1]);
      const inAr = Math.hypot(p.ar[0] - q.ar[0], p.ar[1] - q.ar[1]);
      if (Math.abs(onMap - inAr) > MAX_RESIDUAL_M) return "mismatch";
      baseline = Math.max(baseline, Math.min(onMap, inAr));
    }
  }
  if (baseline < MIN_BASELINE_M) return "too_close";

  const mean = (f: (t: Touch) => number) => touches.reduce((sum, t) => sum + f(t), 0) / n;
  const mx = mean((t) => t.en[0]);
  const mz = mean((t) => -t.en[1]);
  const ax = mean((t) => t.ar[0]);
  const az = mean((t) => t.ar[1]);
  let cos = 0;
  let sin = 0;
  for (const t of touches) {
    const x = t.en[0] - mx;
    const z = -t.en[1] - mz;
    const u = t.ar[0] - ax;
    const v = t.ar[1] - az;
    cos += u * x + v * z;
    sin += u * z - v * x;
  }
  const yawRad = Math.atan2(sin, cos);
  const [ox, oz] = toAr({ yawRad, tx: 0, tz: 0 }, [mx, -mz]);
  const fit = { yawRad, tx: ax - ox, tz: az - oz };
  const residualM = Math.max(
    ...touches.map((t) => {
      const [x, z] = toAr(fit, t.en);
      return Math.hypot(x - t.ar[0], z - t.ar[1]);
    }),
  );
  return residualM > MAX_RESIDUAL_M ? "mismatch" : { ...fit, residualM };
}

export interface OrchardTree {
  id: string;
  code: string;
  en: [number, number];
}

// Trees by distance from a point of the map (the phone's rough position), or
// by code without one. Only the order of a list: never the alignment.
export function treesNear<T extends OrchardTree>(trees: T[], from: [number, number] | null): T[] {
  const byCode = (a: T, b: T) => a.code.localeCompare(b.code, "tr", { numeric: true });
  if (!from) return [...trees].sort(byCode);
  const d = (t: T) => Math.hypot(t.en[0] - from[0], t.en[1] - from[1]);
  return [...trees].sort((a, b) => d(a) - d(b) || byCode(a, b));
}

// The tree in the middle of the view: within `maxM`, at most `maxDeg` off the
// looking direction, the nearest to it.
export function treeInView(
  trees: { id: string; at: ArPoint }[],
  eye: ArPoint,
  dir: ArPoint,
  maxM = VIEW_M,
  maxDeg = 9,
): string | null {
  const len = Math.hypot(dir[0], dir[1]);
  if (len < 1e-6) return null;
  let best: { id: string; score: number } | null = null;
  for (const t of trees) {
    const dx = t.at[0] - eye[0];
    const dz = t.at[1] - eye[1];
    const d = Math.hypot(dx, dz);
    if (d < 0.3 || d > maxM) continue;
    const cos = (dx * dir[0] + dz * dir[1]) / (d * len);
    const deg = (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI;
    // Of two trees in one line the nearer one is meant.
    const score = deg + d * 0.25;
    if (deg <= maxDeg && (!best || score < best.score)) best = { id: t.id, score };
  }
  return best?.id ?? null;
}

// How far the phone is from the nearest touched tree (drift warning).
export function distanceFromTouches(touches: Touch[], eye: ArPoint): number {
  return Math.min(...touches.map((t) => Math.hypot(t.ar[0] - eye[0], t.ar[1] - eye[1])), Infinity);
}

// The frame of the parcel's trees: its first tree is the origin.
export function treeFrame(positions: Position[]): LocalFrame | null {
  const first = positions[0];
  return first ? localFrame(first[1], first[0]) : null;
}

export function enOf(frame: LocalFrame, position: Position): [number, number] {
  return toEN(frame, position);
}
