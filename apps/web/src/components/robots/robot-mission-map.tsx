"use client";

import { useMemo } from "react";
import {
  InventoryMap,
  type InventoryMapSlot,
  type InventoryMapZone,
} from "@/components/office/inventory-map";
import type { LatLon } from "@/lib/office/local-frame";

// Map of a robot mission: what the robot received in its site file (the area,
// the tree obstacles, keep-outs and points of interest), its track and its
// live position.

export interface SiteOverlays {
  boundary: LatLon[] | null;
  slots: InventoryMapSlot[];
  zones: InventoryMapZone[];
}

type Position = GeoJSON.Position;
const latLon = (p: Position): LatLon => ({ lat: p[1], lon: p[0] });
const outline = (ring: Position[]): GeoJSON.LineString => ({
  type: "LineString",
  coordinates: ring,
});

// The site file (docs/arayuzler.md "Robot görev protokolü") as map overlays:
// the area's outer ring is the boundary; obstacles are trees, except point
// keep-outs (always named Z-<id>); keep-out polygons are drawn as outlines,
// points of interest as points. Unknown kinds and geometries are left out.
export function siteOverlays(site: GeoJSON.FeatureCollection): SiteOverlays {
  let boundary: LatLon[] | null = null;
  const slots: InventoryMapSlot[] = [];
  const zones: InventoryMapZone[] = [];
  for (const [i, f] of site.features.entries()) {
    const kind = f.properties?.kind;
    const name = typeof f.properties?.name === "string" ? f.properties.name : "";
    const g = f.geometry;
    if (!g) continue;
    if (kind === "area" && g.type === "Polygon" && !boundary) {
      boundary = g.coordinates[0]?.map(latLon) ?? null;
    } else if (kind === "obstacle" && g.type === "Point") {
      if (name.startsWith("Z-")) {
        zones.push({ id: `site-${i}`, kind: "no_go", geometry: g });
      } else {
        slots.push({
          id: `site-${i}`,
          code: name,
          position: latLon(g.coordinates),
          state: "tree",
          selected: false,
          flagged: false,
        });
      }
    } else if (kind === "keepout" && (g.type === "Polygon" || g.type === "MultiPolygon")) {
      const polygons = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
      polygons.forEach((p, j) => {
        if (p[0]) zones.push({ id: `site-${i}-${j}`, kind: "no_go", geometry: outline(p[0]) });
      });
    } else if (kind === "poi" && g.type === "Point") {
      const label = f.properties?.label;
      zones.push({ id: `site-${i}`, kind: typeof label === "string" ? label : "poi", geometry: g });
    }
  }
  return { boundary, slots, zones };
}

const NO_TRACK: LatLon[] = [];

export function RobotMissionMap({
  site,
  track = NO_TRACK,
  robot = null,
  coverage = null,
  label,
  height = 320,
  testId = "robot-mission-map",
}: {
  site: GeoJSON.FeatureCollection;
  track?: LatLon[];
  robot?: LatLon | null;
  // The mowed area (coverage-v1), filled under the rest.
  coverage?: GeoJSON.Polygon | GeoJSON.MultiPolygon | null;
  label: string;
  height?: number;
  testId?: string;
}) {
  const overlays = useMemo(() => siteOverlays(site), [site]);
  return (
    <InventoryMap
      boundary={overlays.boundary}
      slots={overlays.slots}
      zones={overlays.zones}
      track={track}
      robot={robot}
      coverage={coverage}
      showCodes
      height={height}
      testId={testId}
      label={label}
    />
  );
}
