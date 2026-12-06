// The schematic root zone of the tree card's 3D (`root-zone-v2`): a drawing
// rule, not a measurement or an estimate. Rules, numbers and limits are
// docs/uzman-ajan-onerileri.md section 13 (13.1 shape, 13.2 formula, 13.3
// missing measures) with the species table of 13.13 (13.13.3 parameters,
// 13.13.5 unknown irrigation; not calibrated, not approved by a human
// agronomist); design docs/superpowers/specs/2026-12-05-zemin-kok-bolgesi-design.md
// §5. Pure, no three.js. The result is never stored, exported or put in a
// report (13.8/1): it is computed on the client and only drawn.

import { PILOT_SPECIES } from "@/lib/species";

export const ROOT_ZONE_METHOD = "root-zone-v2";

export type Irrigation = "irrigated" | "rainfed" | "unknown";
export type GeneralClass = "healthy" | "attention" | "problem" | "dead" | "absent";
// The irrigation row a zone is drawn with (13.13.2).
export type IrrigationRow = "rainfed" | "irrigated";

// 13.2 lower limits, the same for every species (13.13).
export const MIN_DEEP_DEPTH_M = 0.6;
export const MIN_UPPER_DEPTH_M = 0.3;
export const MIN_UPPER_RADIUS_M = 0.5;
export const MIN_DEEP_RADIUS_M = 0.3;
// 13.3: valid measures, the height-to-crown factor and the fallback window
// (13.13.7: the same for every species).
export const CROWN_VALID_RANGE_M: [number, number] = [0.3, 12];
export const HEIGHT_VALID_RANGE_M: [number, number] = [0.5, 10];
export const HEIGHT_TO_CROWN_FACTOR = 1.0;
export const CROWN_FALLBACK_MONTHS = 18;
// 13.4: the soil block's depth without a zone. How strongly the zone is
// drawn (opacities, edge fade) is the display's: root-zone-display.ts (13.12).
export const SOIL_BLOCK_DEPTH_M = 2.5;
// 13.4: one neutral colour, off-white (fine feeder roots).
export const ROOT_ZONE_COLOR = "#f1ead8";

export interface Coefficients {
  upperRadiusFactor: number;
  upperDepthMaxM: number;
  deepRadiusFactor: number;
  deepDepthMaxM: number;
}

export interface SpeciesRootParams {
  // The crown diameter at which the zone reaches its full depth.
  fullSizeCrownM: number;
  // The row drawn when the parcel's irrigation is unknown (13.13.5).
  unknownIrrigationAs: IrrigationRow;
  rainfed: Coefficients;
  irrigated: Coefficients;
  maxUpperRadiusM: number;
  maxDeepRadiusM: number;
  // Not in the formula: the larger of the two rows' deepDepthMaxM (a test
  // bound, 13.13.1).
  maxDeepDepthM: number;
}

// The species with a row of their own; any other code takes `diger`.
export type RootZoneSpecies =
  | "antep_fistigi"
  | "zeytin"
  | "mandalina"
  | "portakal"
  | "limon"
  | "greyfurt"
  | "nar"
  | "incir"
  | "kayisi"
  | "kiraz"
  | "elma"
  | "ceviz"
  | "badem"
  | "diger";

export const GENERIC_SPECIES: RootZoneSpecies = "diger";
export const CITRUS_SPECIES: readonly string[] = ["mandalina", "portakal", "limon", "greyfurt"];

const row = (
  upperRadiusFactor: number,
  upperDepthMaxM: number,
  deepRadiusFactor: number,
  deepDepthMaxM: number,
): Coefficients => ({ upperRadiusFactor, upperDepthMaxM, deepRadiusFactor, deepDepthMaxM });

const params = (
  fullSizeCrownM: number,
  unknownIrrigationAs: IrrigationRow,
  rainfed: Coefficients,
  irrigated: Coefficients,
  maxUpperRadiusM: number,
  maxDeepRadiusM: number,
  maxDeepDepthM: number,
): SpeciesRootParams => ({
  fullSizeCrownM,
  unknownIrrigationAs,
  rainfed,
  irrigated,
  maxUpperRadiusM,
  maxDeepRadiusM,
  maxDeepDepthM,
});

const CITRUS = params(
  4.0,
  "irrigated",
  row(1.2, 0.6, 0.6, 1.4),
  row(1.0, 0.5, 0.5, 1.2),
  5.0,
  3.0,
  1.4,
);

// 13.13.3, verbatim: full, unk, rainfed (fu ud fd dd), irrigated (fu ud fd
// dd), maxR1, maxR2, maxD2. The pistachio row is v1's 13.2 table unchanged.
export const SPECIES_PARAMS: Readonly<Record<RootZoneSpecies, SpeciesRootParams>> = {
  antep_fistigi: params(
    4.0,
    "rainfed",
    row(1.5, 0.6, 1.0, 2.0),
    row(1.0, 0.75, 0.6, 1.5),
    6.0,
    4.0,
    2.0,
  ),
  zeytin: params(5.0, "rainfed", row(1.5, 0.6, 0.8, 1.8), row(1.0, 0.6, 0.6, 1.4), 6.0, 4.0, 1.8),
  mandalina: CITRUS,
  portakal: CITRUS,
  limon: CITRUS,
  greyfurt: CITRUS,
  nar: params(3.0, "irrigated", row(1.4, 0.6, 0.8, 1.5), row(1.0, 0.6, 0.6, 1.2), 4.0, 2.5, 1.5),
  incir: params(5.0, "irrigated", row(1.5, 0.6, 0.8, 1.6), row(1.0, 0.6, 0.6, 1.2), 6.0, 4.0, 1.6),
  kayisi: params(5.0, "rainfed", row(1.4, 0.6, 0.8, 1.8), row(1.0, 0.6, 0.6, 1.4), 6.0, 4.0, 1.8),
  kiraz: params(5.0, "irrigated", row(1.4, 0.6, 0.8, 1.8), row(1.0, 0.6, 0.6, 1.4), 6.0, 4.0, 1.8),
  elma: params(4.0, "irrigated", row(1.3, 0.6, 0.7, 1.6), row(1.0, 0.6, 0.5, 1.2), 5.0, 3.0, 1.6),
  badem: params(5.0, "rainfed", row(1.5, 0.6, 1.0, 2.0), row(1.0, 0.7, 0.6, 1.6), 6.0, 4.0, 2.0),
  ceviz: params(
    8.0,
    "irrigated",
    row(1.4, 0.75, 1.0, 2.5),
    row(1.0, 0.75, 0.6, 2.2),
    8.0,
    5.0,
    2.5,
  ),
  diger: params(4.0, "irrigated", row(1.4, 0.6, 0.8, 1.6), row(1.0, 0.6, 0.6, 1.3), 6.0, 4.0, 1.6),
};

// The table row of an effective species code (13.13.2): null counts as the
// pilot (effectiveSpecies, 13.13.10/3), a code without a row as `diger`.
export function rootZoneSpecies(code: string | null | undefined): RootZoneSpecies {
  const c = code || PILOT_SPECIES;
  return Object.hasOwn(SPECIES_PARAMS, c) ? (c as RootZoneSpecies) : GENERIC_SPECIES;
}

// The irrigation row drawn (13.13.2): the parcel's, unknown (or empty) the
// species' unknown_irrigation_as.
export function irrigationRow(
  species: RootZoneSpecies,
  irrigation: Irrigation | null,
): IrrigationRow {
  if (irrigation === "rainfed" || irrigation === "irrigated") return irrigation;
  return SPECIES_PARAMS[species].unknownIrrigationAs;
}

export interface RootZoneInput {
  // The tree's effective species code (effectiveSpecies: the tree's own,
  // else the parcel's; null counts as the pilot).
  species?: string | null;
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
      // The table row drawn and the irrigation row used (13.13.2).
      species: RootZoneSpecies;
      row: IrrigationRow;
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
  const species = rootZoneSpecies(input.species);
  const p = SPECIES_PARAMS[species];
  const irrigation = irrigationRow(species, input.irrigation);
  const k = p[irrigation];
  const rc = c / 2;
  const s = Math.min(1, c / p.fullSizeCrownM);
  const D2 = clamp(k.deepDepthMaxM * s, MIN_DEEP_DEPTH_M, k.deepDepthMaxM);
  const D1 = clamp(Math.min(k.upperDepthMaxM, 0.5 * D2), MIN_UPPER_DEPTH_M, k.upperDepthMaxM);
  const R1 = clamp(k.upperRadiusFactor * rc, MIN_UPPER_RADIUS_M, p.maxUpperRadiusM);
  const R2 = Math.min(clamp(k.deepRadiusFactor * rc, MIN_DEEP_RADIUS_M, p.maxDeepRadiusM), R1);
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
    irrigationUnknown: input.irrigation !== "rainfed" && input.irrigation !== "irrigated",
    species,
    row: irrigation,
  };
}

// Whether two zones draw the same shape (the "shape changed with the crown"
// note shows when a visit switch changes it).
export function sameShape(a: RootZone | null, b: RootZone | null): boolean {
  if (!a || !b || a.kind !== "zone" || b.kind !== "zone") return a?.kind === b?.kind;
  const eq = (x: number, y: number) => Math.abs(x - y) < 1e-6;
  return eq(a.R1, b.R1) && eq(a.D1, b.D1) && eq(a.R2, b.R2) && eq(a.D2, b.D2);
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
