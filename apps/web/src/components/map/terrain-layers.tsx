"use client";

import type { Map as MapLibreMap } from "maplibre-gl";
import { useEffect, type RefObject } from "react";
import { startFlow } from "@/components/portal/flow-particles";
import { formatNumber } from "@/lib/i18n";
import { terrainText } from "@/lib/i18n/messages/terrain";
import { prefersReducedMotion } from "@/lib/map/motion";
import type { FlowField } from "@/lib/terrain/flow";
import {
  contourInterval,
  contours,
  ELEVATION_RAMP,
  elevationRange,
  elevationRgba,
  flowLines,
  hasTerrain,
  hex,
  imageCorners,
  LAYER_OPACITY,
  SLOPE_COLORS,
  slopeRgba,
  TERRAIN_LAYERS,
  type TerrainField,
  type TerrainLayer,
  WATER_LINE_COLOR,
} from "@/lib/terrain/layers";
import { SLOPE_CLASSES } from "@/lib/terrain/types";
import styles from "./terrain-layers.module.css";

// The terrain layers of the owner's health map and the staff's parcel map
// (İP23 Faz 2, docs/arazi-katmani.md §5, §9a): Kot, Eğim and Su yolu over a
// MapLibre map, drawn from the parcel's terrain field. Off by default; "Su
// yolu" also lets the descent's drops flow (static paths with reduced
// motion). Under the parcel's own layers (boundary, trees, findings).

const T = terrainText.layers;

const SOURCES = {
  elevation: "terrain-elevation",
  contours: "terrain-contours",
  slope: "terrain-slope",
  water: "terrain-water",
} as const;

// The host maps' overlaySources: a terrain source failing to load is not a
// basemap failure (classifyMapError).
export const TERRAIN_SOURCES: readonly string[] = Object.values(SOURCES);

// MapLibre layer ids of each terrain layer.
const LAYER_IDS: Record<TerrainLayer, string[]> = {
  elevation: ["terrain-elevation", "terrain-contours"],
  slope: ["terrain-slope"],
  water: ["terrain-water"],
};

// The terrain goes under the first of these the host map has.
const BELOW = ["boundary-fill", "boundary-line", "panoramas", "cells", "view", "slots"];

// The layers a field can draw: Kot and Eğim need flow-v2, Su yolu any field.
export function availableLayers(field: FlowField | null): TerrainLayer[] {
  if (!field) return [];
  return hasTerrain(field) ? [...TERRAIN_LAYERS] : ["water"];
}

// A data URL of one pixel per cell (nearest-neighbour or linear on the map).
function imageUrl(f: FlowField, px: Uint8ClampedArray): string | null {
  const canvas = document.createElement("canvas");
  canvas.width = f.cols;
  canvas.height = f.rows;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const image = ctx.createImageData(f.cols, f.rows);
  image.data.set(px);
  ctx.putImageData(image, 0, 0);
  return canvas.toDataURL("image/png");
}

function addTerrain(map: MapLibreMap, field: FlowField) {
  const before = BELOW.find((id) => map.getLayer(id));
  const coordinates = imageCorners(field) as [
    [number, number],
    [number, number],
    [number, number],
    [number, number],
  ];
  const hidden = { visibility: "none" as const };
  if (hasTerrain(field)) {
    const elevation = imageUrl(field, elevationRgba(field));
    const slope = imageUrl(field, slopeRgba(field));
    if (elevation) {
      map.addSource(SOURCES.elevation, { type: "image", url: elevation, coordinates });
      map.addLayer(
        {
          id: "terrain-elevation",
          type: "raster",
          source: SOURCES.elevation,
          layout: hidden,
          paint: {
            "raster-opacity": LAYER_OPACITY,
            "raster-resampling": "linear",
            "raster-fade-duration": 0,
          },
        },
        before,
      );
    }
    map.addSource(SOURCES.contours, {
      type: "geojson",
      data: contours(field, contourInterval(field)),
    });
    map.addLayer(
      {
        id: "terrain-contours",
        type: "line",
        source: SOURCES.contours,
        layout: hidden,
        paint: {
          "line-color": hex(ELEVATION_RAMP[ELEVATION_RAMP.length - 1]!),
          "line-opacity": LAYER_OPACITY,
          "line-width": ["case", ["get", "major"], 1.4, 0.7],
        },
      },
      before,
    );
    if (slope) {
      map.addSource(SOURCES.slope, { type: "image", url: slope, coordinates });
      map.addLayer(
        {
          id: "terrain-slope",
          type: "raster",
          source: SOURCES.slope,
          layout: hidden,
          paint: {
            "raster-opacity": LAYER_OPACITY,
            "raster-resampling": "nearest",
            "raster-fade-duration": 0,
          },
        },
        before,
      );
    }
  }
  map.addSource(SOURCES.water, { type: "geojson", data: flowLines(field) });
  map.addLayer(
    {
      id: "terrain-water",
      type: "line",
      source: SOURCES.water,
      layout: { ...hidden, "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": WATER_LINE_COLOR,
        "line-opacity": LAYER_OPACITY,
        "line-width": ["interpolate", ["linear"], ["get", "acc"], 50, 1, 100, 4],
      },
    },
    before,
  );
}

function removeTerrain(map: MapLibreMap) {
  for (const id of Object.values(LAYER_IDS).flat()) if (map.getLayer(id)) map.removeLayer(id);
  for (const id of Object.values(SOURCES)) if (map.getSource(id)) map.removeSource(id);
}

// Adds the terrain; on a failure removes whatever was half added and returns
// false. An extra of the map: a failure hides the layers, never the map.
export function tryAddTerrain(map: MapLibreMap, field: FlowField): boolean {
  try {
    addTerrain(map, field);
    return true;
  } catch (error) {
    console.error(error);
    try {
      removeTerrain(map);
    } catch {
      // Nothing more to clean up.
    }
    return false;
  }
}

// Whether the Su yolu drops run: while a replay is open (İP24) the replay's
// rain is the map's only drop canvas, so in a dry hour no drops flow; they come
// back when the replay closes.
export function terrainDropsOn(active: readonly TerrainLayer[], replayActive: boolean): boolean {
  return active.includes("water") && !replayActive;
}

// Adds the terrain to the map once it is ready and shows the active layers.
export function useTerrainLayers(
  mapRef: RefObject<MapLibreMap | null>,
  ready: boolean,
  field: FlowField | null,
  active: readonly TerrainLayer[],
  replayActive = false,
) {
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !field) return;
    if (!tryAddTerrain(map, field)) return;
    return () => {
      // The map may already be gone (unmount removes it first).
      try {
        if (map.getStyle()) removeTerrain(map);
      } catch {
        // Nothing left to remove.
      }
    };
  }, [mapRef, ready, field]);

  const key = active.join(",");
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !field) return;
    const on = new Set(key.split(","));
    for (const layer of TERRAIN_LAYERS) {
      for (const id of LAYER_IDS[layer]) {
        if (map.getLayer(id))
          map.setLayoutProperty(id, "visibility", on.has(layer) ? "visible" : "none");
      }
    }
  }, [mapRef, ready, field, key]);

  const water = terrainDropsOn(active, replayActive);
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !field || !water) return;
    const canvas = document.createElement("canvas");
    canvas.className = styles.flowCanvas;
    canvas.setAttribute("aria-hidden", "true");
    canvas.dataset.testid = "terrain-drops";
    map.getContainer().appendChild(canvas);
    const stop = startFlow({ canvas, map, field, reduced: prefersReducedMotion() });
    return () => {
      stop();
      canvas.remove();
    };
  }, [mapRef, ready, field, water]);
}

// The layer checkboxes (labels around native inputs), for a host's fieldset.
export function TerrainToggles({
  field,
  active,
  onToggle,
  className = styles.check,
}: {
  field: FlowField | null;
  active: readonly TerrainLayer[];
  onToggle: (layer: TerrainLayer) => void;
  className?: string;
}) {
  return (
    <>
      {availableLayers(field).map((layer) => (
        <label key={layer} className={className}>
          <input
            type="checkbox"
            checked={active.includes(layer)}
            onChange={() => onToggle(layer)}
            data-testid={`layer-terrain-${layer}`}
          />
          <span>{T[layer]}</span>
        </label>
      ))}
    </>
  );
}

// The legend of the active layers, always with the source note.
export function TerrainLegend({
  field,
  active,
  canopySuspect = false,
}: {
  field: FlowField | null;
  active: readonly TerrainLayer[];
  // Staff only: the terrain summary flags the canopy (values.canopy.data_suspect).
  canopySuspect?: boolean;
}) {
  const shown = availableLayers(field).filter((l) => active.includes(l));
  if (!field || shown.length === 0) return null;
  const terrain = hasTerrain(field) ? field : null;
  return (
    <div className={styles.legend} data-testid="terrain-legend">
      {terrain && shown.includes("elevation") && <ElevationLegend field={terrain} />}
      {shown.includes("slope") && (
        <div className={styles.legendRow}>
          <strong>{T.slope}</strong>
          {SLOPE_CLASSES.map((c) => (
            <span key={c} className={styles.item}>
              <span
                className={styles.swatch}
                style={{ background: hex(SLOPE_COLORS[c]) }}
                aria-hidden="true"
              />
              {T.slopeClasses[c]}
            </span>
          ))}
        </div>
      )}
      {shown.includes("water") && (
        <div className={styles.legendRow}>
          <strong>{T.water}</strong>
          <span className={styles.item}>
            <span
              className={styles.waterSwatch}
              style={{ background: WATER_LINE_COLOR }}
              aria-hidden="true"
            />
            {T.waterLegend}
          </span>
        </div>
      )}
      {canopySuspect && (shown.includes("elevation") || shown.includes("slope")) && (
        <span className={styles.note} data-testid="terrain-canopy-note">
          {T.canopySuspect}
        </span>
      )}
      <span className={styles.note}>{T.note}</span>
    </div>
  );
}

function ElevationLegend({ field }: { field: TerrainField }) {
  const { minM, maxM } = elevationRange(field);
  const ramp = `linear-gradient(90deg, ${ELEVATION_RAMP.map(hex).join(", ")})`;
  return (
    <div className={styles.legendRow}>
      <strong>{T.elevation}</strong>
      <span className={styles.item}>
        <span className={styles.ramp} style={{ background: ramp }} aria-hidden="true" />
        {T.elevationRange(formatNumber(minM), formatNumber(maxM))}
      </span>
      <span>{T.contourStep(formatNumber(contourInterval(field)))}</span>
    </div>
  );
}
