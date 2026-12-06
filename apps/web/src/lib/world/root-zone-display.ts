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

import { SOIL_BLOCK_DEPTH_M, type RootZone } from "./root-zone";

type Zone = Extract<RootZone, { kind: "zone" }>;

// 13.12: strong enough to read as a shape, still not a hard contour.
export const UPPER_MAX_OPACITY = 0.85;
export const DEEP_MAX_OPACITY = 0.8;
// The outer share of both layers fading to nothing.
export const EDGE_FADE_FRACTION = 0.15;
// Between the hair-root strokes the zone is tinted at this share of its
// opacity, so the band reads as one region and the strokes as roots in it.
export const FIBRE_UNDERLAY = 0.22;
// The soil block reaches this far past the upper layer (13.12: the zone,
// not the context, sets the proportion).
export const SOIL_BLOCK_MARGIN_M = 0.6;
// With the zone drawn the block reaches this far under the deep layer, and
// is at least this deep (13.12); it still fades out over its lower half.
export const SOIL_DEPTH_MARGIN_M = 0.6;
export const MIN_SOIL_BLOCK_DEPTH_M = 1.2;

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

// Depth of the soil block under the ground at the trunk with the zone drawn
// (13.12: D2 + SOIL_DEPTH_MARGIN_M, at least MIN_SOIL_BLOCK_DEPTH_M), else
// the 13.4 depth (SOIL_BLOCK_DEPTH_M).
export function soilBlockDepth(zone: RootZone | null): number {
  if (zone?.kind !== "zone") return SOIL_BLOCK_DEPTH_M;
  return Math.max(MIN_SOIL_BLOCK_DEPTH_M, zone.D2 + SOIL_DEPTH_MARGIN_M);
}

// Where the words of the scene sit on a cut face (13.12, no numbers):
// "Emici kökler" on the upper band; "Taç kenarı" just outside the top of the
// crown-edge line (towards the block's rim, not on the line, when it is
// drawn); "Seyrek derin kökler" beside the deep layer, just outside R2 at
// mid-depth between D1 and D2, with a short leader line to a point inside
// the deep layer's fully drawn part at that depth (never where no strokes
// are).
export const DEEP_LABEL_GAP_M = 0.1;
export const CROWN_LABEL_GAP_M = 0.08;

export interface RootLabelAnchors {
  // r along the face, d below the local surface.
  upper: { r: number; d: number };
  // r along the face where the pill's inner edge starts, `below` the ground
  // at the trunk (the pill is centred on it vertically); `leaderR`: the r
  // the leader line ends at, at the same depth.
  deep: { r: number; below: number; leaderR: number };
  // r along the face where the pill's inner edge starts; at the surface.
  crown: { r: number } | null;
}

export function rootLabelAnchors(zone: Zone, crownRadiusM: number | null): RootLabelAnchors {
  const below = (zone.D1 + zone.D2) / 2;
  // At this depth the deep layer is whole out to r = R2·sqrt(inner² − (below/D2)²);
  // the leader ends halfway out.
  const inner = 1 - EDGE_FADE_FRACTION;
  const whole = zone.R2 * Math.sqrt(Math.max(0, inner ** 2 - (below / zone.D2) ** 2));
  return {
    upper: { r: 0.7 * zone.R1, d: zone.D1 / 2 },
    deep: { r: zone.R2 + DEEP_LABEL_GAP_M, below, leaderR: whole / 2 },
    crown: crownRadiusM === null ? null : { r: crownRadiusM + CROWN_LABEL_GAP_M },
  };
}

// The scene's words on a narrow viewer (canvas narrower than this, px): only
// "Emici kökler", smaller; the legend under the viewer carries the rest.
export const COMPACT_LABELS_PX = 480;
