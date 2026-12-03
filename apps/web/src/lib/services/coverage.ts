import type { LatLon } from "@/lib/office/local-frame";

// Robot coverage as shown on the ops request page and, when ops chooses, to
// the owner (spec 2026-12-02-robot-koprusu-design.md §5.8): the ratio as a
// whole percent and the GeoJSON areas the database returns.

export type AreaGeometry = GeoJSON.Polygon | GeoJSON.MultiPolygon;

// The ratio (0–1) as a whole percent, rounded down so that a coverage is
// never shown larger than measured (99.9 % is not "100").
export function coveragePercent(ratio: number): number {
  return Math.min(100, Math.max(0, Math.floor(ratio * 100 + 1e-9)));
}

// A Polygon or MultiPolygon from the database's GeoJSON; anything else null.
export function areaGeometry(x: unknown): AreaGeometry | null {
  const g = x as { type?: unknown; coordinates?: unknown } | null;
  if (!g || (g.type !== "Polygon" && g.type !== "MultiPolygon")) return null;
  return Array.isArray(g.coordinates) ? (g as AreaGeometry) : null;
}

// The outer ring as lat/lon: the polygon's, or a multipolygon's first.
export function outerRing(g: AreaGeometry): LatLon[] | null {
  const ring = g.type === "Polygon" ? g.coordinates[0] : g.coordinates[0]?.[0];
  return ring?.length ? ring.map((p) => ({ lat: p[1], lon: p[0] })) : null;
}
