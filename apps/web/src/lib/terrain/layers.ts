import type { Position } from "@/lib/map/geo";
import type { FlowField } from "./flow";
import type { SlopeClass } from "./types";

// The terrain map layers (İP23 Faz 2, docs/arazi-katmani.md §5, §9a): Kot
// (elevation tint and contours), Eğim (slope classes) and Su yolu (flow lines,
// drops in components/map/terrain-layers.tsx), all drawn in the browser from
// the flow-v2 field of public.parcel_flow_field. Pure functions: no canvas, no
// map. Colours are neutral (no red, nothing that reads as risk); pits are never
// drawn (the pipeline gives the filled surface).

export const TERRAIN_LAYERS = ["elevation", "slope", "water"] as const;
export type TerrainLayer = (typeof TERRAIN_LAYERS)[number];

// ?katman= words of the owner's report.
const LAYER_WORDS: Record<string, TerrainLayer> = { kot: "elevation", egim: "slope", su: "water" };
export const TERRAIN_LAYER_WORDS: Record<TerrainLayer, string> = {
  elevation: "kot",
  slope: "egim",
  water: "su",
};

export function parseTerrainLayers(value: string | undefined): TerrainLayer[] {
  return (value ?? "")
    .split(",")
    .map((v) => LAYER_WORDS[v])
    .filter((v): v is TerrainLayer => Boolean(v));
}

export const LAYER_OPACITY = 0.6;
// Cells whose accumulation (0–100, log scale) reaches this draw a flow line.
export const FLOW_LINE_ACC = 50;
// slope_class_pct of terrain-v1 (services/pipeline terrain/params.py), percent.
export const SLOPE_CLASS_PCT = [2, 5, 10] as const;
// At most this many contour levels across the parcel's surroundings
// (CONTOUR_RADIUS_M); above it the interval grows. MAX_FIELD_CONTOURS bounds
// the levels drawn over the whole field (work per level is the whole grid).
const MAX_CONTOURS = 150;
const MAX_FIELD_CONTOURS = 500;
// The contour interval follows the relief within this radius of the field's
// centre (the parcel), not the whole 2 km square.
const CONTOUR_RADIUS_M = 500;
const METRES_PER_DEG = 111_320;
const CONTOUR_STEPS_M = [1, 2, 5, 10, 20, 50, 100];
const MAJOR_EVERY = 5;

export type Rgb = readonly [number, number, number];

export interface TerrainField extends FlowField {
  elev: number[];
  elev_min_m: number;
  slope: number[];
}

export function hasTerrain(f: FlowField): f is TerrainField {
  return Array.isArray(f.elev) && Array.isArray(f.slope) && typeof f.elev_min_m === "number";
}

// The owner's field (docs/arazi-katmani.md §5): Kot and Eğim only when the
// owner's terrain line exists (public.parcel_terrain). parcel_terrain hides the
// line when the canopy is suspect, the slope or relief is not ok, or most trees
// are productive or old; then a mature orchard's canopy bump could read as a
// hill or a closed contour ring. Su yolu stays whenever there is a field.
export function ownerTerrainField(f: FlowField | null, hasOwnerLine: boolean): FlowField | null {
  if (!f || hasOwnerLine || !hasTerrain(f)) return f;
  const { bbox, cols, rows, dir, speed, acc } = f;
  return { bbox, cols, rows, dir, speed, acc };
}

// Light beige → dark brown, each stop darker than the one before.
export const ELEVATION_RAMP: readonly Rgb[] = [
  [246, 238, 220],
  [228, 208, 168],
  [201, 168, 120],
  [160, 120, 76],
  [111, 78, 46],
];

// Flat light green, gentle green, moderate yellow-orange, steep orange.
export const SLOPE_COLORS: Record<SlopeClass, Rgb> = {
  flat: [214, 238, 196],
  gentle: [140, 196, 122],
  moderate: [242, 193, 78],
  steep: [232, 137, 43],
};

// Flow lines and the legend's water swatch: the drops' light blue, a shade
// deeper so the line holds on a satellite basemap.
export const WATER_LINE_COLOR = "rgb(140, 200, 245)";

export const hex = ([r, g, b]: Rgb) =>
  `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;

// t in 0..1 along the elevation ramp.
export function elevationColor(t: number): Rgb {
  const x = Math.min(1, Math.max(0, t)) * (ELEVATION_RAMP.length - 1);
  const i = Math.min(ELEVATION_RAMP.length - 2, Math.floor(x));
  const k = x - i;
  const a = ELEVATION_RAMP[i]!;
  const b = ELEVATION_RAMP[i + 1]!;
  if (k === 0) return a;
  if (k === 1) return b;
  return [0, 1, 2].map((j) => Math.round(a[j]! + (b[j]! - a[j]!) * k)) as unknown as Rgb;
}

// Percent × 10 → class (as slope_class of terrain-v1).
export function slopeClassOf(slope10: number): SlopeClass {
  const pct = slope10 / 10;
  if (pct < SLOPE_CLASS_PCT[0]) return "flat";
  if (pct < SLOPE_CLASS_PCT[1]) return "gentle";
  if (pct < SLOPE_CLASS_PCT[2]) return "moderate";
  return "steep";
}

function rgba(n: number, colorAt: (i: number) => Rgb): Uint8ClampedArray {
  const px = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) {
    const [r, g, b] = colorAt(i);
    px[i * 4] = r;
    px[i * 4 + 1] = g;
    px[i * 4 + 2] = b;
    px[i * 4 + 3] = 255;
  }
  return px;
}

// One RGBA pixel per cell, row 0 north (an ImageData of cols × rows).
export function elevationRgba(f: TerrainField): Uint8ClampedArray {
  const top = Math.max(...f.elev);
  return rgba(f.elev.length, (i) => elevationColor(top > 0 ? f.elev[i]! / top : 0));
}

export function slopeRgba(f: TerrainField): Uint8ClampedArray {
  return rgba(f.slope.length, (i) => SLOPE_COLORS[slopeClassOf(f.slope[i]!)]);
}

// The image source's corners: north-west, north-east, south-east, south-west.
export function imageCorners(f: FlowField): [Position, Position, Position, Position] {
  const [w, s, e, n] = f.bbox;
  return [
    [w, n],
    [e, n],
    [e, s],
    [w, s],
  ];
}

// The field's (the 2 km square's) lowest and highest cell, whole metres: the
// legend never reads as the orchard's own range (the owner line rounds to 10 m).
export function elevationRange(f: TerrainField): { minM: number; maxM: number } {
  const top = Math.max(...f.elev);
  return { minM: Math.round(f.elev_min_m), maxM: Math.round(f.elev_min_m + top / 10) };
}

// Elevation difference (m) of the cells within `radiusM` of the field's centre.
export function centralRelief(f: TerrainField, radiusM = CONTOUR_RADIUS_M): number {
  const [w, s, e, n] = f.bbox;
  const latC = (s + n) / 2;
  const kx = METRES_PER_DEG * Math.cos((latC * Math.PI) / 180);
  const lonC = (w + e) / 2;
  let lo = Infinity;
  let hi = -Infinity;
  for (let r = 0; r < f.rows; r++) {
    const dy = (n - ((r + 0.5) / f.rows) * (n - s) - latC) * METRES_PER_DEG;
    for (let c = 0; c < f.cols; c++) {
      const dx = (w + ((c + 0.5) / f.cols) * (e - w) - lonC) * kx;
      if (dx * dx + dy * dy > radiusM * radiusM) continue;
      const v = f.elev[r * f.cols + c]!;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  }
  // A field coarser than the radius: no cell inside, use the whole field.
  if (lo > hi) return Math.max(...f.elev) / 10;
  return (hi - lo) / 10;
}

// 1 m, or the next step that keeps the parcel's surroundings (CONTOUR_RADIUS_M)
// under MAX_CONTOURS lines and the whole field under MAX_FIELD_CONTOURS.
export function contourInterval(f: TerrainField): number {
  const reliefM = centralRelief(f);
  const totalM = Math.max(...f.elev) / 10;
  return (
    CONTOUR_STEPS_M.find((m) => reliefM / m <= MAX_CONTOURS && totalM / m <= MAX_FIELD_CONTOURS) ??
    100
  );
}

export interface ContourProps {
  elevation_m: number;
  major: boolean;
}

type Lines<P> = GeoJSON.FeatureCollection<GeoJSON.MultiLineString, P>;

// Contour lines at whole multiples of `intervalM` (absolute metres), marching
// squares over the cell centres, one MultiLineString of segments per level.
// A value equal to the level counts as above it.
export function contours(f: TerrainField, intervalM: number): Lines<ContourProps> {
  const { cols, rows, elev, elev_min_m: base } = f;
  const [w, s, e, n] = f.bbox;
  const lon = (c: number) => w + ((c + 0.5) / cols) * (e - w);
  const lat = (r: number) => n - ((r + 0.5) / rows) * (n - s);
  // Absolute metres of a cell.
  const z = (r: number, c: number) => base + elev[r * cols + c]! / 10;
  const top = base + Math.max(...elev) / 10;
  const features: Lines<ContourProps>["features"] = [];
  const first = Math.floor(base / intervalM) + 1;
  for (let k = first; k * intervalM <= top + 1e-9; k++) {
    const level = Math.round(k * intervalM * 1000) / 1000;
    const segments: Position[][] = [];
    for (let r = 0; r + 1 < rows; r++) {
      for (let c = 0; c + 1 < cols; c++) {
        // Corners clockwise from the north-west: a, b (north-east), d (south-east), cc.
        const a = z(r, c);
        const b = z(r, c + 1);
        const d = z(r + 1, c + 1);
        const cc = z(r + 1, c);
        const idx =
          (a >= level ? 8 : 0) |
          (b >= level ? 4 : 0) |
          (d >= level ? 2 : 0) |
          (cc >= level ? 1 : 0);
        if (idx === 0 || idx === 15) continue;
        const t = (p: number, q: number) => (p === q ? 0.5 : (level - p) / (q - p));
        // Edge crossings: north, east, south, west.
        const N = (): Position => [lon(c) + t(a, b) * (lon(c + 1) - lon(c)), lat(r)];
        const E = (): Position => [lon(c + 1), lat(r) + t(b, d) * (lat(r + 1) - lat(r))];
        const S = (): Position => [lon(c) + t(cc, d) * (lon(c + 1) - lon(c)), lat(r + 1)];
        const W = (): Position => [lon(c), lat(r) + t(a, cc) * (lat(r + 1) - lat(r))];
        const centreAbove = (a + b + d + cc) / 4 >= level;
        switch (idx) {
          case 1:
          case 14:
            segments.push([W(), S()]);
            break;
          case 2:
          case 13:
            segments.push([S(), E()]);
            break;
          case 3:
          case 12:
            segments.push([W(), E()]);
            break;
          case 4:
          case 11:
            segments.push([N(), E()]);
            break;
          case 6:
          case 9:
            segments.push([N(), S()]);
            break;
          case 7:
          case 8:
            segments.push([W(), N()]);
            break;
          // Saddles: the centre decides which corners join.
          case 5:
            if (centreAbove) segments.push([W(), N()], [S(), E()]);
            else segments.push([W(), S()], [N(), E()]);
            break;
          case 10:
            if (centreAbove) segments.push([W(), S()], [N(), E()]);
            else segments.push([W(), N()], [S(), E()]);
            break;
        }
      }
    }
    if (segments.length > 0) {
      features.push({
        type: "Feature",
        properties: { elevation_m: level, major: k % MAJOR_EVERY === 0 },
        geometry: { type: "MultiLineString", coordinates: segments },
      });
    }
  }
  return { type: "FeatureCollection", features };
}

// Neighbour steps of the eight compass directions, from north clockwise.
const STEPS: readonly (readonly [number, number])[] = [
  [-1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, -1],
];

// Water lines: every cell gathering at least `threshold` joined to the
// neighbour its direction points at (rounded to eight directions), when that
// neighbour lies in the field.
export function flowLines(
  f: FlowField,
  threshold = FLOW_LINE_ACC,
): GeoJSON.FeatureCollection<GeoJSON.LineString, { acc: number }> {
  const [w, s, e, n] = f.bbox;
  const centre = (r: number, c: number): Position => [
    w + ((c + 0.5) / f.cols) * (e - w),
    n - ((r + 0.5) / f.rows) * (n - s),
  ];
  const features: GeoJSON.Feature<GeoJSON.LineString, { acc: number }>[] = [];
  for (let i = 0; i < f.acc.length; i++) {
    const acc = f.acc[i]!;
    if (acc < threshold) continue;
    const r = Math.floor(i / f.cols);
    const c = i % f.cols;
    const [dr, dc] = STEPS[Math.round(f.dir[i]! / 45) % 8]!;
    const r2 = r + dr;
    const c2 = c + dc;
    if (r2 < 0 || r2 >= f.rows || c2 < 0 || c2 >= f.cols) continue;
    features.push({
      type: "Feature",
      properties: { acc },
      geometry: { type: "LineString", coordinates: [centre(r, c), centre(r2, c2)] },
    });
  }
  return { type: "FeatureCollection", features };
}
