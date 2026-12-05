// The schematic root zone of the tree card's 3D (`root-zone-v1`): a drawing
// rule, not a measurement or an estimate. Rules, numbers and limits are
// docs/uzman-ajan-onerileri.md section 13 (13.1 shape, 13.2 sizes, 13.3
// limits and missing measures; not calibrated, not approved by a human
// agronomist); design docs/superpowers/specs/2026-12-05-zemin-kok-bolgesi-design.md
// §5. Pure, no three.js. The result is never stored, exported or put in a
// report (13.8/1): it is computed on the client and only drawn.

export const ROOT_ZONE_METHOD = "root-zone-v1";

export type Irrigation = "irrigated" | "rainfed" | "unknown";
export type GeneralClass = "healthy" | "attention" | "problem" | "dead" | "absent";

// 13.2: the crown diameter at which the zone reaches its full size.
export const FULL_SIZE_CROWN_M = 4.0;
// 13.2 limits.
export const MIN_DEEP_DEPTH_M = 0.6;
export const MIN_UPPER_DEPTH_M = 0.3;
export const MIN_UPPER_RADIUS_M = 0.5;
export const MAX_UPPER_RADIUS_M = 6.0;
export const MIN_DEEP_RADIUS_M = 0.3;
export const MAX_DEEP_RADIUS_M = 4.0;
// 13.3: valid measures, the height-to-crown factor and the fallback window.
export const CROWN_VALID_RANGE_M: [number, number] = [0.3, 12];
export const HEIGHT_VALID_RANGE_M: [number, number] = [0.5, 10];
export const HEIGHT_TO_CROWN_FACTOR = 1.0;
export const CROWN_FALLBACK_MONTHS = 18;
// 13.4: the outer share of both layers fades to transparent; the soil block.
export const EDGE_FADE_FRACTION = 0.3;
export const UPPER_MAX_OPACITY = 0.3;
export const DEEP_MAX_OPACITY = 0.15;
export const SOIL_BLOCK_DEPTH_M = 2.5;
// 13.4: one neutral colour, off-white (fine feeder roots).
export const ROOT_ZONE_COLOR = "#f1ead8";

interface Coefficients {
  upperRadiusFactor: number;
  upperDepthMaxM: number;
  deepRadiusFactor: number;
  deepDepthMaxM: number;
}

// 13.2 table; `unknown` takes the rainfed numbers (most Gaziantep orchards
// are dry), the label says "sulama bilinmiyor" (13.6).
export const COEFFICIENTS: Record<"rainfed" | "irrigated", Coefficients> = {
  rainfed: {
    upperRadiusFactor: 1.5,
    upperDepthMaxM: 0.6,
    deepRadiusFactor: 1.0,
    deepDepthMaxM: 2.0,
  },
  irrigated: {
    upperRadiusFactor: 1.0,
    upperDepthMaxM: 0.75,
    deepRadiusFactor: 0.6,
    deepDepthMaxM: 1.5,
  },
};

export interface RootZoneInput {
  crownDiameterM: number | null;
  treeHeightM: number | null;
  irrigation: Irrigation;
  // Published overall_class (health_class) of the tree in that visit, if any
  // (methodology §5); "dead" and "absent" draw nothing.
  generalClass: GeneralClass | null;
  // The visit day of crown values taken from another visit (13.3, the
  // 18-month fallback), else null; kept only for a crown diameter (a height
  // from another visit adds nothing to the label beyond the height suffix).
  crownFromVisitDate: string | null;
}

export type RootZone =
  | { kind: "none"; reason: "no_crown" | "dead_or_missing" }
  | {
      kind: "zone";
      R1: number;
      D1: number;
      R2: number;
      D2: number;
      source: "crown" | "height";
      crownFromVisitDate: string | null;
      irrigationUnknown: boolean;
    };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const within = (v: number | null | undefined, [lo, hi]: [number, number]): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;

// 13.3: a crown diameter, a tree height the zone can be drawn from.
export const validCrownDiameter = (v: number | null | undefined): v is number =>
  within(v, CROWN_VALID_RANGE_M);
export const validTreeHeight = (v: number | null | undefined): v is number =>
  within(v, HEIGHT_VALID_RANGE_M);

export function rootZone(input: RootZoneInput): RootZone {
  if (input.generalClass === "dead" || input.generalClass === "absent") {
    return { kind: "none", reason: "dead_or_missing" };
  }
  let c: number;
  let source: "crown" | "height";
  if (within(input.crownDiameterM, CROWN_VALID_RANGE_M)) {
    c = input.crownDiameterM;
    source = "crown";
  } else if (within(input.treeHeightM, HEIGHT_VALID_RANGE_M)) {
    c = input.treeHeightM * HEIGHT_TO_CROWN_FACTOR;
    source = "height";
  } else {
    // No default size: without a measure the shape has no tie to the tree.
    return { kind: "none", reason: "no_crown" };
  }
  const k = COEFFICIENTS[input.irrigation === "irrigated" ? "irrigated" : "rainfed"];
  const rc = c / 2;
  const s = Math.min(1, c / FULL_SIZE_CROWN_M);
  const D2 = clamp(k.deepDepthMaxM * s, MIN_DEEP_DEPTH_M, k.deepDepthMaxM);
  const D1 = clamp(Math.min(k.upperDepthMaxM, 0.5 * D2), MIN_UPPER_DEPTH_M, k.upperDepthMaxM);
  const R1 = clamp(k.upperRadiusFactor * rc, MIN_UPPER_RADIUS_M, MAX_UPPER_RADIUS_M);
  const R2 = Math.min(clamp(k.deepRadiusFactor * rc, MIN_DEEP_RADIUS_M, MAX_DEEP_RADIUS_M), R1);
  return {
    kind: "zone",
    R1,
    D1,
    R2,
    D2,
    source,
    // The "<tarih> taramasından" suffix names a crown diameter's scan; a
    // height from another visit says no more than the height suffix.
    crownFromVisitDate: source === "crown" ? input.crownFromVisitDate : null,
    irrigationUnknown: input.irrigation === "unknown",
  };
}

// Whether two zones draw the same shape (the "shape changed with the crown"
// note shows when a visit switch changes it).
export function sameShape(a: RootZone | null, b: RootZone | null): boolean {
  if (!a || !b || a.kind !== "zone" || b.kind !== "zone") return a?.kind === b?.kind;
  const eq = (x: number, y: number) => Math.abs(x - y) < 1e-6;
  return eq(a.R1, b.R1) && eq(a.D1, b.D1) && eq(a.R2, b.R2) && eq(a.D2, b.D2);
}

// Opacity share of the outer fade: 1 inside (u ≤ 1 − EDGE_FADE_FRACTION),
// falling linearly to 0 at the boundary (u = 1), 0 outside. `u` is the
// normalised distance from the centre (0) to the boundary (1).
export function edgeFade(u: number): number {
  const inner = 1 - EDGE_FADE_FRACTION;
  if (u <= inner) return 1;
  if (u >= 1) return 0;
  return (1 - u) / EDGE_FADE_FRACTION;
}

// Opacity of the upper layer at horizontal distance r from the trunk and
// depth d below the local ground surface (13.1, 13.4): a flat cylinder of
// radius R1 and thickness D1, its lower edge rounded with radius D1 / 2,
// fading over the outer 30 % horizontally and in depth; at most 30 %.
// The volume shader (tree-viewer-scene.ts) follows the same rule.
export function upperOpacity(zone: { R1: number; D1: number }, r: number, d: number): number {
  if (d < 0) return 0;
  const k = zone.D1 / 2;
  const cx = r - (zone.R1 - k);
  const cy = d - k;
  if (cx > 0 && cy > 0 && cx * cx + cy * cy > k * k) return 0;
  return UPPER_MAX_OPACITY * edgeFade(r / zone.R1) * edgeFade(d / zone.D1);
}

// Opacity of the deep layer: a vertical half ellipsoid hanging from the
// ground at the trunk (`below`: metres below it), drawn only deeper than
// the upper layer (`d` > D1 below the local surface); at most 15 %.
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

// Months before a date (UTC calendar; the day clamps to the month's end).
export function monthsBefore(iso: string, months: number): Date {
  const d = new Date(iso);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() - months;
  const target = new Date(Date.UTC(y, m, 1));
  const last = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(d.getUTCDate(), last));
  target.setUTCHours(d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds());
  return target;
}
