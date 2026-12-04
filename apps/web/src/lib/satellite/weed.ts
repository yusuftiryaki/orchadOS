import type { Feature, FeatureCollection, PolygonGeometry, Position } from "@/lib/map/geo";
import { toEN, type LocalFrame } from "@/lib/world/geometry";
import { weedLayerSchema, type WeedLayer } from "./types";

// Pure helpers of the weed layer (map and 3D world). One ordered green ramp,
// light (low) to dark (high): weeds read as vegetation, as the owner asked,
// and the legend, the map, the 3D squares and AR all draw these same values.

export const WEED_COLORS: Record<1 | 2 | 3, string> = {
  1: "#d9f0a3",
  2: "#78c679",
  3: "#238443",
};

// parcel_weed_layer's answer; null for "no layer" and for anything unexpected.
export function parseWeedLayer(value: unknown): WeedLayer | null {
  const parsed = weedLayerSchema.safeParse(value);
  if (!parsed.success) return null;
  const { source, day, cell_size_m, cells } = parsed.data;
  return {
    source,
    day,
    sizeM: cell_size_m,
    cells: cells.map(([lon, lat, level]) => ({
      position: [lon, lat] as Position,
      level: level as 0 | 1 | 2 | 3,
    })),
  };
}

const METRES_PER_DEG = 111_320;

// The cell's square as a closed ring (counter-clockwise).
export function cellSquare(centre: Position, sizeM: number): Position[] {
  const dLat = sizeM / 2 / METRES_PER_DEG;
  const dLon = dLat / Math.cos((centre[1] * Math.PI) / 180);
  const [lon, lat] = centre;
  return [
    [lon - dLon, lat - dLat],
    [lon + dLon, lat - dLat],
    [lon + dLon, lat + dLat],
    [lon - dLon, lat + dLat],
    [lon - dLon, lat - dLat],
  ];
}

// Cells with weeds as map features (level 0 is not drawn).
export function weedFeatures(
  layer: WeedLayer | null,
): FeatureCollection<PolygonGeometry, { level: number }> {
  const features: Feature<PolygonGeometry, { level: number }>[] = (layer?.cells ?? [])
    .filter((c) => c.level > 0)
    .map((c) => ({
      type: "Feature",
      geometry: { type: "Polygon", coordinates: [cellSquare(c.position, layer!.sizeM)] },
      properties: { level: c.level },
    }));
  return { type: "FeatureCollection", features };
}

// A cell in the 3D world's frame (east, north metres).
export interface WorldWeedCell {
  en: [number, number];
  sizeM: number;
  level: 1 | 2 | 3;
}

export function worldWeedCells(layer: WeedLayer | null, frame: LocalFrame): WorldWeedCell[] {
  return (layer?.cells ?? []).flatMap((c) =>
    c.level === 0
      ? []
      : [{ en: toEN(frame, c.position), sizeM: layer!.sizeM, level: c.level as 1 | 2 | 3 }],
  );
}

// Share of the cells with weeds (any level), 0 to 1.
export function weedShare(layer: WeedLayer): number {
  return layer.cells.filter((c) => c.level > 0).length / layer.cells.length;
}
