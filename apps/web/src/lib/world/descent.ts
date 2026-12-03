import type { Bounds, Position } from "@/lib/map/geo";

// The descent from the satellite view down to the orchard (İP21,
// docs/uydu-izleme.md §5): where the map starts and how long it flies.

// The whole country, so the visitor sees where the orchard lies.
export const START_ZOOM = 5;
export const PITCH_DEG = 52;
export const FLY_MS = 7000;
// The country stays on screen until its tiles are drawn, at least HOLD_MIN_MS
// and at most HOLD_MAX_MS (a slow connection must not hold the descent up).
export const HOLD_MIN_MS = 1200;
export const HOLD_MAX_MS = 3500;
// How long the orchard (and its weed layer) is shown before the 3D world opens.
export const DWELL_MS = 1600;
export const DWELL_LAYER_MS = 3200;
// With the raindrops (docs/arazi-katmani.md §9a), with or without a weed layer.
export const DWELL_FLOW_MS = 6000;
// The flight ends here even over a small parcel: the satellite imagery has
// 10 m pixels (docs/uydu-izleme.md §5), closer in it is only a blur. At
// zoom 16 a 20-dönüm parcel is about 150 px across.
export const MAX_ZOOM = 16;

// Start over the country's middle, drawn towards the orchard so that it is in view.
const COUNTRY: Position = [35.2, 39.0];
export function startCentre(target: Position): Position {
  return [COUNTRY[0] + (target[0] - COUNTRY[0]) * 0.5, COUNTRY[1] + (target[1] - COUNTRY[1]) * 0.5];
}

export function centreOf(bounds: Bounds): Position {
  return [(bounds[0][0] + bounds[1][0]) / 2, (bounds[0][1] + bounds[1][1]) / 2];
}

// Zoom at which the bounds fill about 60 % of a view `widthPx` × `heightPx`
// (web mercator, 512 px tiles).
export function arrivalZoom(bounds: Bounds, widthPx: number, heightPx: number): number {
  const lat = (centreOf(bounds)[1] * Math.PI) / 180;
  const world = 40_075_016.7 * Math.cos(lat);
  const widthM = ((bounds[1][0] - bounds[0][0]) / 360) * world;
  const heightM = ((bounds[1][1] - bounds[0][1]) / 360) * 40_075_016.7;
  const perPixel = Math.max(
    widthM / Math.max(1, widthPx * 0.6),
    heightM / Math.max(1, heightPx * 0.6),
    1e-3,
  );
  return Math.min(MAX_ZOOM, Math.max(START_ZOOM, Math.log2(world / (512 * perPixel))));
}
