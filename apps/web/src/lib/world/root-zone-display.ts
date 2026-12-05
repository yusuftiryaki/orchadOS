// How the schematic root zone (`root-zone-v1`, root-zone.ts) is painted on
// the soil block's two cut faces in the tree card's 3D: the readability
// revision of docs/uzman-ajan-onerileri.md 13.12 (supersedes the faint
// volume of 13.4). The sizes and the shape rule are root-zone.ts rootZone()
// unchanged; only how strongly and where it is drawn lives here. Pure, no
// three.js: the soil face shader (tree-viewer-scene.ts SOIL_FRAGMENT)
// follows the same rules, constant for constant.
//
// Frame: on a cut face, r is the horizontal distance from the trunk along
// the face, d the depth below the local ground surface, `below` the depth
// below the ground at the trunk (the deep layer hangs from there).

import type { RootZone } from "./root-zone";

type Zone = Extract<RootZone, { kind: "zone" }>;

// 13.12: strong enough to read as a shape, still not a hard contour.
export const UPPER_MAX_OPACITY = 0.85;
export const DEEP_MAX_OPACITY = 0.45;
// The outer share of both layers fading to nothing.
export const EDGE_FADE_FRACTION = 0.15;
// Between the hair-root strokes the zone is tinted at this share of its
// opacity, so the band reads as one region and the strokes as roots in it.
export const FIBRE_UNDERLAY = 0.22;
// The soil block reaches this far past the upper layer (13.12: the zone,
// not the context, sets the proportion).
export const SOIL_BLOCK_MARGIN_M = 0.6;

// 1 inside (u ≤ 1 − EDGE_FADE_FRACTION), falling linearly to 0 at the
// boundary (u = 1), 0 outside. `u`: 0 at the centre, 1 on the boundary.
export function edgeFade(u: number): number {
  const inner = 1 - EDGE_FADE_FRACTION;
  if (u <= inner) return 1;
  if (u >= 1) return 0;
  return (1 - u) / EDGE_FADE_FRACTION;
}

// The upper layer (13.1): a flat cylinder of radius R1 and thickness D1
// under the local surface, its lower outer edge rounded with radius D1 / 2;
// at most UPPER_MAX_OPACITY.
export function upperOpacity(zone: { R1: number; D1: number }, r: number, d: number): number {
  if (d < 0) return 0;
  const k = zone.D1 / 2;
  const cx = r - (zone.R1 - k);
  const cy = d - k;
  if (cx > 0 && cy > 0 && cx * cx + cy * cy > k * k) return 0;
  return UPPER_MAX_OPACITY * edgeFade(r / zone.R1) * edgeFade(d / zone.D1);
}

// The deep layer: a vertical half ellipsoid (R2, D2) hanging from the ground
// at the trunk, drawn only deeper than the upper layer (d > D1); at most
// DEEP_MAX_OPACITY.
export function deepOpacity(
  zone: { R2: number; D1: number; D2: number },
  r: number,
  below: number,
  d: number,
): number {
  if (below < 0 || d <= zone.D1) return 0;
  const e = Math.sqrt((r / zone.R2) ** 2 + (below / zone.D2) ** 2);
  return DEEP_MAX_OPACITY * edgeFade(e);
}

// How much of a cut face's pixel is root cream: each layer's opacity times
// its stroke coverage (`fibre`, 0–1: 1 on a stroke, 0 between), lifted by
// the underlay; the two layers combine like stacked veils.
export function rootCoverage(upper: number, deep: number, fibreUpper: number, fibreDeep: number) {
  const veil = (alpha: number, fibre: number) =>
    alpha * (FIBRE_UNDERLAY + (1 - FIBRE_UNDERLAY) * Math.min(1, Math.max(0, fibre)));
  return 1 - (1 - veil(upper, fibreUpper)) * (1 - veil(deep, fibreDeep));
}

// Horizontal radius of the soil block with the zone drawn (13.12), else the
// surface's own radius.
export function soilBlockRadius(zone: RootZone | null, surfaceRadius: number): number {
  return zone?.kind === "zone" ? zone.R1 + SOIL_BLOCK_MARGIN_M : surfaceRadius;
}

// The measured crown's radius the yellow crown-edge lines are drawn at: only
// for a zone drawn from a crown diameter (source "crown"), never from the
// tree's height (13.12).
export function crownEdgeRadius(zone: RootZone | null, crownDiameterM: number | null) {
  if (zone?.kind !== "zone" || zone.source !== "crown") return null;
  if (typeof crownDiameterM !== "number" || !Number.isFinite(crownDiameterM)) return null;
  return crownDiameterM > 0 ? crownDiameterM / 2 : null;
}

// Where the words of the scene sit on a cut face (13.12, no numbers):
// "Emici kökler" on the upper band, "Taç kenarı" over the top of the
// crown-edge line (when it is drawn), "Seyrek derin kökler" just under the
// deep layer's lowest point near the trunk: on a young or irrigated tree the
// deep layer is small, and a pill over its middle would hide it.
export interface RootLabelAnchors {
  // r along the face, d below the local surface.
  upper: { r: number; d: number };
  // r along the face, `below` the ground at the trunk (the pill hangs
  // under this point).
  deep: { r: number; below: number };
  // r along the face; at the surface.
  crown: { r: number } | null;
}

export function rootLabelAnchors(zone: Zone, crownRadiusM: number | null): RootLabelAnchors {
  return {
    upper: { r: 0.7 * zone.R1, d: zone.D1 / 2 },
    deep: { r: 0.3 * zone.R2, below: zone.D2 * Math.sqrt(1 - 0.3 ** 2) },
    crown: crownRadiusM === null ? null : { r: crownRadiusM },
  };
}
