import { NO_TREE } from "./format";

// The orchard on a table (İP21, docs/uydu-izleme.md §6): how a cloud is scaled
// down. Pure functions; the WebXR session is in components/portal/world-ar.ts.

// The longer side of the orchard on the table, and how far it can be scaled.
export const TABLE_SIZE_M = 0.8;
export const MIN_SIZE_M = 0.3;
export const MAX_SIZE_M = 4;
export const SIZE_STEP = 1.25;
export const TURN_STEP_DEG = 30;
// Points drawn: a phone holds 60 frames a second with this many.
export const MAX_POINTS = 300_000;

export interface ArModel {
  // Scene axes (x east, y up, z south), metres, the middle of the orchard's
  // ground at the origin.
  positions: Float32Array;
  colors: Uint8Array;
  count: number;
  // The middle subtracted, east/north/up in the cloud's frame.
  centre: [number, number, number];
  extentM: number;
}

// The first points of the cloud (they are in random order, so any prefix is an
// even sample), centred on the ground.
export function arModel(
  cloud: { enu: Float32Array; color: Uint8Array; tree: Uint16Array; count: number },
  maxPoints = MAX_POINTS,
): ArModel | null {
  const count = Math.min(cloud.count, maxPoints);
  if (count === 0) return null;
  let minE = Infinity;
  let maxE = -Infinity;
  let minN = Infinity;
  let maxN = -Infinity;
  const ground: number[] = [];
  for (let i = 0; i < count; i++) {
    const e = cloud.enu[i * 3];
    const n = cloud.enu[i * 3 + 1];
    minE = Math.min(minE, e);
    maxE = Math.max(maxE, e);
    minN = Math.min(minN, n);
    maxN = Math.max(maxN, n);
    if (cloud.tree[i] === NO_TREE) ground.push(cloud.enu[i * 3 + 2]);
  }
  // The table is the orchard's low ground (5th percentile, or 0 without ground).
  ground.sort((a, b) => a - b);
  const up = ground.length ? ground[Math.floor(ground.length * 0.05)] : 0;
  const centre: [number, number, number] = [(minE + maxE) / 2, (minN + maxN) / 2, up];
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = cloud.enu[i * 3] - centre[0];
    positions[i * 3 + 1] = cloud.enu[i * 3 + 2] - centre[2];
    positions[i * 3 + 2] = -(cloud.enu[i * 3 + 1] - centre[1]);
  }
  return {
    positions,
    colors: cloud.color.slice(0, count * 3),
    count,
    centre,
    extentM: Math.max(maxE - minE, maxN - minN, 1),
  };
}

// Scale of the model for a wanted size on the table (metres), within limits.
export function tableScale(extentM: number, sizeM: number): number {
  return clampSize(sizeM) / extentM;
}

export function clampSize(sizeM: number): number {
  return Math.min(MAX_SIZE_M, Math.max(MIN_SIZE_M, sizeM));
}

// "1:90" for a scale.
export function scaleText(scale: number): string {
  return `1:${Math.max(1, Math.round(1 / scale))}`;
}

interface XrLike {
  isSessionSupported?: (mode: string) => Promise<boolean>;
}

// Does this browser offer immersive AR (Android Chrome; not Safari on iOS)?
export async function arSupported(
  xr: XrLike | undefined = typeof navigator === "undefined"
    ? undefined
    : (navigator as Navigator & { xr?: XrLike }).xr,
): Promise<boolean> {
  try {
    return (await xr?.isSessionSupported?.("immersive-ar")) === true;
  } catch {
    return false;
  }
}
