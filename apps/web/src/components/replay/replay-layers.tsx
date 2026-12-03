"use client";

import type { GeoJSONSource, ImageSource, Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { type FlowMap, startFlow } from "@/components/portal/flow-particles";
import { replayText as T } from "@/lib/i18n/messages/replay";
import type { PolygonGeometry } from "@/lib/map/geo";
import { prefersReducedMotion } from "@/lib/map/motion";
import type { ReplayFrame } from "@/lib/replay/frame";
import { lightRgba, nightAlpha, SHADE_RGB } from "@/lib/replay/light";
import { FROST_COLOR, FROST_OPACITY, RAIN_DROPS, type PrecipClass } from "@/lib/replay/weather";
import { trNumber } from "@/lib/weather/format";
import type { FlowField } from "@/lib/terrain/flow";
import { hasTerrain, imageCorners, type TerrainField } from "@/lib/terrain/layers";
import styles from "./replay.module.css";

// The replay on a parcel map (İP24, docs/gecmisi-canlandirma.md): for the hour
// under the playhead, the night tint over the whole map (everyone), the shade
// of the terrain (needs the elevation field; off for an owner without the
// terrain line), the frost tint over the parcel,
// rain drops whose number and speed follow the hour's rain along the water
// field, and the wind arrow in the corner. The frame comes from
// components/replay/replay-bar.tsx; nothing here knows about time.

const SOURCES = { light: "replay-light", frost: "replay-frost", night: "replay-night" } as const;
const LAYERS = { light: "replay-light", frost: "replay-frost", night: "replay-night" } as const;

// The host maps' overlaySources: a replay source failing is not a basemap failure.
export const REPLAY_SOURCES: readonly string[] = Object.values(SOURCES);

// The replay goes under the first of these the host map has (over the terrain layers).
const BELOW = ["boundary-fill", "boundary-line", "panoramas", "cells", "view", "slots"];

// The night tint covers the whole map viewport, not the parcel: Web Mercator's
// whole square. It sits over the basemap and the terrain, under the parcel's
// own layers (boundary, trees).
export const WORLD: GeoJSON.Feature<GeoJSON.Polygon> = {
  type: "Feature",
  geometry: {
    type: "Polygon",
    coordinates: [
      [
        [-180, -85.06],
        [180, -85.06],
        [180, 85.06],
        [-180, 85.06],
        [-180, -85.06],
      ],
    ],
  },
  properties: {},
};
const NIGHT_COLOR = `rgb(${SHADE_RGB.join(", ")})`;

function dataUrl(cols: number, rows: number, px: Uint8ClampedArray): string | null {
  const canvas = document.createElement("canvas");
  canvas.width = cols;
  canvas.height = rows;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const image = ctx.createImageData(cols, rows);
  image.data.set(px);
  ctx.putImageData(image, 0, 0);
  return canvas.toDataURL("image/png");
}

// The polygon the frost tint covers: the boundary, else the terrain field's square.
export function frostArea(
  boundary: PolygonGeometry | null,
  field: FlowField | null,
): GeoJSON.Feature<GeoJSON.Polygon> | null {
  if (boundary) return { type: "Feature", geometry: boundary, properties: {} };
  if (!field) return null;
  const corners = imageCorners(field);
  return {
    type: "Feature",
    geometry: { type: "Polygon", coordinates: [[...corners, corners[0]]] },
    properties: {},
  };
}

// The part of MapLibre's map the replay uses (a fake in tests).
export type ReplayMap = Pick<
  MapLibreMap,
  | "addSource"
  | "addLayer"
  | "getLayer"
  | "getSource"
  | "removeLayer"
  | "removeSource"
  | "setPaintProperty"
>;

type PngUrl = (cols: number, rows: number, px: Uint8ClampedArray) => string | null;

function removeReplay(map: ReplayMap) {
  for (const id of Object.values(LAYERS)) if (map.getLayer(id)) map.removeLayer(id);
  for (const id of Object.values(SOURCES)) if (map.getSource(id)) map.removeSource(id);
}

// Adds the replay's sources and layers (nothing visible yet: paintReplay sets
// the hour). The light needs a field with elevation; the frost an area; the
// night tint nothing.
export function setupReplay(
  map: ReplayMap,
  {
    terrain,
    area,
    png = dataUrl,
  }: {
    terrain: TerrainField | null;
    area: GeoJSON.Feature<GeoJSON.Polygon> | null;
    png?: PngUrl;
  },
) {
  const before = BELOW.find((id) => map.getLayer(id));
  map.addSource(SOURCES.night, { type: "geojson", data: WORLD });
  map.addLayer(
    {
      id: LAYERS.night,
      type: "fill",
      source: SOURCES.night,
      paint: { "fill-color": NIGHT_COLOR, "fill-opacity": 0, "fill-antialias": false },
    },
    before,
  );
  if (terrain) {
    const corners = imageCorners(terrain) as [
      [number, number],
      [number, number],
      [number, number],
      [number, number],
    ];
    const empty = png(1, 1, new Uint8ClampedArray(4));
    if (empty) {
      map.addSource(SOURCES.light, { type: "image", url: empty, coordinates: corners });
      map.addLayer(
        {
          id: LAYERS.light,
          type: "raster",
          source: SOURCES.light,
          paint: {
            "raster-opacity": 1,
            "raster-resampling": "linear",
            "raster-fade-duration": 0,
          },
        },
        before,
      );
    }
  }
  if (area) {
    map.addSource(SOURCES.frost, { type: "geojson", data: area });
    map.addLayer(
      {
        id: LAYERS.frost,
        type: "fill",
        source: SOURCES.frost,
        paint: { "fill-color": FROST_COLOR, "fill-opacity": 0 },
      },
      before,
    );
  }
}

// The hour on the map: the night tint, the frost tint and the terrain's shade.
export function paintReplay(
  map: ReplayMap,
  terrain: TerrainField | null,
  frame: ReplayFrame,
  png: PngUrl = dataUrl,
) {
  if (map.getLayer(LAYERS.night)) {
    map.setPaintProperty(LAYERS.night, "fill-opacity", nightAlpha(frame.sun.elevationDeg));
  }
  if (map.getLayer(LAYERS.frost)) {
    map.setPaintProperty(LAYERS.frost, "fill-opacity", FROST_OPACITY[frame.frost]);
  }
  const light = map.getSource(SOURCES.light) as ImageSource | undefined;
  if (terrain && light) {
    const url = png(terrain.cols, terrain.rows, lightRgba(terrain, frame.sun));
    if (url) light.updateImage({ url, coordinates: light.coordinates });
  }
}

// The replay's rain: a drop canvas over the map whose number and speed follow
// the hour's rain class, null (no canvas) when it does not rain. While a
// replay is open this is the map's only drop canvas (the Su yolu drops pause).
export function startReplayRain({
  map,
  field,
  precip,
  reduced = false,
  createCanvas = () => document.createElement("canvas"),
  start = startFlow,
}: {
  map: Pick<MapLibreMap, "getContainer"> & FlowMap;
  field: FlowField;
  precip: PrecipClass;
  reduced?: boolean;
  createCanvas?: () => HTMLCanvasElement;
  start?: typeof startFlow;
}): (() => void) | null {
  const drops = RAIN_DROPS[precip];
  if (drops.count === 0) return null;
  const canvas = createCanvas();
  canvas.className = styles.rainCanvas;
  canvas.setAttribute("aria-hidden", "true");
  canvas.dataset.testid = "replay-rain";
  canvas.dataset.precip = precip;
  map.getContainer().appendChild(canvas);
  const stop = start({ canvas, map, field, reduced, count: drops.count, speed: drops.speed });
  return () => {
    stop();
    canvas.remove();
  };
}

// Draws the frame on the map while `frame` is set; removes everything when it
// becomes null (the replay closed).
export function useReplayLayers(
  mapRef: RefObject<MapLibreMap | null>,
  ready: boolean,
  field: FlowField | null,
  boundary: PolygonGeometry | null,
  frame: ReplayFrame | null,
) {
  const on = frame !== null;
  const terrain = field && hasTerrain(field) ? field : null;
  // The latest boundary and frame, for a (re)setup: a new boundary identity
  // only updates the frost source (below), it never rebuilds the layers.
  const latest = useRef({ boundary, frame });
  useEffect(() => {
    latest.current = { boundary, frame };
  });

  // Sources and layers, once per replay (and per terrain field); the current
  // hour is painted right away so a rebuild never loses the light or tint.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !on) return;
    try {
      setupReplay(map, { terrain, area: frostArea(latest.current.boundary, field) });
      if (latest.current.frame) paintReplay(map, terrain, latest.current.frame);
    } catch (error) {
      // An extra of the map: a failure hides the replay layers, never the map.
      console.error(error);
      try {
        removeReplay(map);
      } catch {
        // Nothing more to clean up.
      }
      return;
    }
    return () => {
      try {
        if (map.getStyle()) removeReplay(map);
      } catch {
        // The map is already gone.
      }
    };
  }, [mapRef, ready, on, terrain, field]);

  // Night, light and frost of the hour.
  const hourUtc = frame?.hourUtc ?? null;
  const frost = frame?.frost ?? "none";
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !frame) return;
    paintReplay(map, terrain, frame);
    // frame changes with hourUtc; the paint depends on nothing else.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapRef, ready, terrain, hourUtc, frost]);

  // Rain: restarted whenever the class changes (a few times a day at most).
  const precip = frame?.precip ?? "none";
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !field) return;
    const stop = startReplayRain({ map, field, precip, reduced: prefersReducedMotion() });
    return stop ?? undefined;
  }, [mapRef, ready, field, precip]);

  // The frost source follows a new boundary (another parcel).
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const source = map.getSource(SOURCES.frost) as GeoJSONSource | undefined;
    const area = frostArea(boundary, field);
    if (source && area) source.setData(area);
  }, [mapRef, ready, boundary, field]);
}

// The wind arrow in the map's corner: points where the wind blows to; the
// label says where it comes from and how fast.
export function WindBadge({ frame }: { frame: ReplayFrame | null }) {
  const w = frame?.wind;
  if (!frame || !w) return null;
  const rounded = Math.round(w.speedMs);
  if (rounded === 0) {
    // Matches the readout: below 0,5 m/s the wind is calm and has no direction.
    return (
      <div
        className={styles.wind}
        data-testid="replay-wind"
        role="img"
        aria-label={T.windCalmLabel}
      >
        <span>{T.windCalm}</span>
      </div>
    );
  }
  const ms = trNumber(rounded);
  const label = T.windLabel(w.compass, ms);
  return (
    <div className={styles.wind} data-testid="replay-wind" role="img" aria-label={label}>
      <svg viewBox="-12 -12 24 24" width="28" height="28" aria-hidden="true">
        <g transform={`rotate(${w.toDeg.toFixed(0)})`}>
          <path d="M0 -10 L5 2 L1 0 L1 10 L-1 10 L-1 0 L-5 2 Z" />
        </g>
      </svg>
      <span>
        {w.compass} {ms} m/sn
      </span>
    </div>
  );
}

// The wind badge inside the MapLibre container (over the map, under its controls).
export function ReplayMapOverlay({
  mapRef,
  ready,
  frame,
}: {
  mapRef: RefObject<MapLibreMap | null>;
  ready: boolean;
  frame: ReplayFrame | null;
}) {
  const [container, setContainer] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setContainer(ready ? (mapRef.current?.getContainer() ?? null) : null);
  }, [mapRef, ready]);
  if (!container || !frame) return null;
  return createPortal(<WindBadge frame={frame} />, container);
}
