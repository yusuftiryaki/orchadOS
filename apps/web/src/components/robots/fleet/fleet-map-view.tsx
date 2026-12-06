"use client";

import type { Map as MapLibreMap, MapMouseEvent, SymbolLayerSpecification } from "maplibre-gl";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import { MapStatus } from "@/components/map/map-status";
import mapStyles from "@/components/map/map.module.css";
import { TERRAIN_SOURCES, useTerrainLayers } from "@/components/map/terrain-layers";
import { useMapLibre } from "@/components/map/use-maplibre";
import { collection, EMPTY_COLLECTION, feature, ringOutline } from "@/lib/map/features";
import { satelliteStyle } from "@/lib/map/basemap";
import { boundsOf, type Position } from "@/lib/map/geo";
import { prefersReducedMotion } from "@/lib/map/motion";
import { MAP_COLORS } from "@/lib/map/tree-style";
import type { LatLon } from "@/lib/office/local-frame";
import {
  glidePosition,
  isGliding,
  PAINTED_WIDTH,
  retarget,
  type Glide,
} from "@/lib/robots/fleet-paint";
import type { FleetBasemap } from "@/lib/robots/fleet-basemap";
import type { BatteryBand, MarkerTone } from "@/lib/robots/fleet-view";
import type { FlowField } from "@/lib/terrain/flow";
import type { TerrainLayer } from "@/lib/terrain/layers";
import styles from "./fleet.module.css";

// The fleet map (spec §4.3): faint parcels, the open missions' site areas,
// the painted (mowed) area, the fading trails, stations and the robots: an
// arrow along the heading (a dot without one) coloured by the mission state,
// a battery ring, a position-quality badge when not RTK fixed; a robot not
// heard from is grey with a dashed outline. Built once; every overlay is a
// GeoJSON source whose data is replaced. The style has no glyphs, so every
// mark with text (badges, station counts) is a canvas-drawn image.

export interface MapRobot {
  id: string;
  lat: number;
  lon: number;
  heading: number | null;
  tone: MarkerTone;
  battery: BatteryBand;
  // rtk_fixed, or the badge to show.
  fix: string;
  stale: boolean;
}

// Where the map looks (kept across a basemap change).
export interface FleetMapViewport {
  center: [number, number];
  zoom: number;
}

export interface MapStation {
  id: string;
  lat: number;
  lon: number;
  // "2/4": charging now / charging places.
  count: string;
}

const TONE_COLOR: Record<MarkerTone, string> = {
  working: MAP_COLORS.accent,
  paused: MAP_COLORS.warning,
  charging: MAP_COLORS.info,
  idle: MAP_COLORS.muted,
  failed: MAP_COLORS.danger,
};

const BAND_COLOR: Record<BatteryBand, string> = {
  ok: MAP_COLORS.accent,
  low: MAP_COLORS.warning,
  critical: MAP_COLORS.danger,
  unknown: MAP_COLORS.emptyRing,
};

const FIX_BADGE: Record<string, string> = {
  none: "YOK",
  gps: "GPS",
  dgps: "DGPS",
  rtk_float: "FLT",
};

// The marker moves to a new position in this long (none with reduced motion).
const MOVE_MS = 800;
const ICON_PX = 2; // pixel ratio of the drawn images

const SOURCES = [
  "parcels",
  "network",
  "areas",
  "painted",
  "painted-live",
  "trail",
  "stations",
  "robots",
] as const;

const pos = (p: LatLon): Position => [p.lon, p.lat];

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w * ICON_PX;
  c.height = h * ICON_PX;
  const ctx = c.getContext("2d");
  ctx?.scale(ICON_PX, ICON_PX);
  return { c, ctx };
}

function image(c: HTMLCanvasElement) {
  const ctx = c.getContext("2d")!;
  return ctx.getImageData(0, 0, c.width, c.height);
}

function arrowPath(ctx: CanvasRenderingContext2D) {
  ctx.beginPath();
  ctx.moveTo(12, 2);
  ctx.lineTo(21, 21);
  ctx.lineTo(12, 16);
  ctx.lineTo(3, 21);
  ctx.closePath();
}

function dotPath(ctx: CanvasRenderingContext2D) {
  ctx.beginPath();
  ctx.arc(12, 12, 7, 0, Math.PI * 2);
}

// The robot images: an arrow and a dot, as SDF (coloured by the layer) and
// grey with a dashed outline for a robot not heard from.
function addRobotImages(map: MapLibreMap) {
  for (const [name, path] of [
    ["arrow", arrowPath],
    ["dot", dotPath],
  ] as const) {
    const sdf = canvas(24, 24);
    if (sdf.ctx) {
      path(sdf.ctx);
      sdf.ctx.fillStyle = "#000";
      sdf.ctx.fill();
      map.addImage(`robot-${name}`, image(sdf.c), { sdf: true, pixelRatio: ICON_PX });
    }
    const stale = canvas(24, 24);
    if (stale.ctx) {
      path(stale.ctx);
      stale.ctx.fillStyle = MAP_COLORS.emptyRing;
      stale.ctx.fill();
      stale.ctx.setLineDash([3, 2]);
      stale.ctx.lineWidth = 2;
      stale.ctx.strokeStyle = MAP_COLORS.ink;
      stale.ctx.stroke();
      map.addImage(`robot-${name}-stale`, image(stale.c), { pixelRatio: ICON_PX });
    }
  }
  for (const [fix, text] of Object.entries(FIX_BADGE)) {
    const b = canvas(30, 14);
    if (!b.ctx) continue;
    b.ctx.fillStyle = MAP_COLORS.warning;
    b.ctx.beginPath();
    b.ctx.roundRect(0.5, 0.5, 29, 13, 3);
    b.ctx.fill();
    b.ctx.fillStyle = MAP_COLORS.surface;
    b.ctx.font = "bold 9px sans-serif";
    b.ctx.textAlign = "center";
    b.ctx.textBaseline = "middle";
    b.ctx.fillText(text, 15, 7.5);
    map.addImage(`fix-${fix}`, image(b.c), { pixelRatio: ICON_PX });
  }
}

// A station's image with its count ("2/4"), made once per count.
function stationImage(map: MapLibreMap, count: string): string {
  const name = `station-${count}`;
  if (map.hasImage(name)) return name;
  const s = canvas(44, 22);
  if (!s.ctx) return name;
  const ctx = s.ctx;
  ctx.fillStyle = MAP_COLORS.surface;
  ctx.strokeStyle = MAP_COLORS.info;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(1, 1, 42, 20, 4);
  ctx.fill();
  ctx.stroke();
  // A house: the station.
  ctx.fillStyle = MAP_COLORS.info;
  ctx.beginPath();
  ctx.moveTo(4, 11);
  ctx.lineTo(10, 5);
  ctx.lineTo(16, 11);
  ctx.lineTo(14, 11);
  ctx.lineTo(14, 17);
  ctx.lineTo(6, 17);
  ctx.lineTo(6, 11);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = MAP_COLORS.ink;
  ctx.font = "bold 10px sans-serif";
  ctx.textBaseline = "middle";
  ctx.fillText(count, 19, 11.5);
  map.addImage(name, image(s.c), { pixelRatio: ICON_PX });
  return name;
}

function robotData(
  robots: readonly MapRobot[],
  at: ReadonlyMap<string, LatLon>,
  selected: string | null,
) {
  return collection(
    robots.map((r) =>
      feature(
        { type: "Point", coordinates: pos(at.get(r.id) ?? r) },
        {
          id: r.id,
          icon: `robot-${r.heading === null ? "dot" : "arrow"}${r.stale ? "-stale" : ""}`,
          heading: r.heading ?? 0,
          color: TONE_COLOR[r.tone],
          ring: r.stale ? MAP_COLORS.emptyRing : BAND_COLOR[r.battery],
          stale: r.stale,
          fix: r.fix === "rtk_fixed" ? "" : `fix-${r.fix in FIX_BADGE ? r.fix : "none"}`,
          selected: r.id === selected,
        },
      ),
    ),
  );
}

export function FleetMapView({
  robots,
  stations,
  parcels,
  network = [],
  areas,
  painted,
  paintedLive,
  trail,
  selectedId,
  onSelect,
  selectedStationId = null,
  onSelectStation,
  fitKey,
  terrainField,
  terrainLayers,
  basemap,
  viewRef,
  label,
}: {
  robots: readonly MapRobot[];
  stations: readonly MapStation[];
  // Faint: the org's parcels ([lon, lat] rings).
  parcels: readonly [number, number][][];
  // Station network: the approved paths (empty: the layer is off).
  network?: readonly LatLon[][];
  // Bold: the open missions' site areas.
  areas: readonly LatLon[][];
  // The stored tracks' painting (changes after a read) and the live tails
  // after them (at most once a second).
  painted: GeoJSON.FeatureCollection;
  paintedLive: GeoJSON.FeatureCollection;
  trail: GeoJSON.FeatureCollection;
  selectedId: string | null;
  onSelect: (robotId: string) => void;
  // The station whose panel is open (a ring), and a click on a station.
  selectedStationId?: string | null;
  onSelectStation?: (stationId: string) => void;
  // A new value fits the map to the robots and stations ("Sığdır").
  fitKey: number;
  terrainField: FlowField | null;
  terrainLayers: readonly TerrainLayer[];
  // Satellite (default) or the street map. The caller remounts this
  // component on a change (key) and keeps the view in `viewRef`, so the new
  // map opens where the old one was.
  basemap: FleetBasemap;
  viewRef: RefObject<FleetMapViewport | null>;
  label: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const onSelectRef = useRef(onSelect);
  const onSelectStationRef = useRef(onSelectStation);
  useEffect(() => {
    onSelectRef.current = onSelect;
    onSelectStationRef.current = onSelectStation;
  });

  // What to fit: robots and stations; without them the mission areas, then parcels.
  const fitPositions = useMemo(() => {
    const marks = [...robots.map(pos), ...stations.map(pos)];
    if (marks.length) return marks;
    const missionAreas = areas.flat().map(pos);
    return missionAreas.length ? missionAreas : parcels.flat();
  }, [robots, stations, areas, parcels]);
  const fitRef = useRef(fitPositions);
  useEffect(() => {
    fitRef.current = fitPositions;
  });

  const state = useMapLibre(
    containerRef,
    {
      label,
      overlaySources: [...SOURCES, ...TERRAIN_SOURCES],
      // undefined: the map's own street basemap (basemapStyle).
      style: basemap === "satellite" ? () => satelliteStyle() : undefined,
      options: () => {
        const view = viewRef.current;
        if (view)
          return {
            center: view.center,
            zoom: view.zoom,
            maxZoom: 22,
            canvasContextAttributes: { preserveDrawingBuffer: true },
          };
        const bounds = boundsOf(fitRef.current);
        return {
          bounds: bounds ?? undefined,
          fitBoundsOptions: { padding: 48, maxZoom: 19 },
          center: bounds ? undefined : [37.38, 37.07],
          zoom: bounds ? undefined : 9,
          maxZoom: 22,
          canvasContextAttributes: { preserveDrawingBuffer: true },
        };
      },
      onStyle: (m) => {
        m.on("moveend", () => {
          const c = m.getCenter();
          viewRef.current = { center: [c.lng, c.lat], zoom: m.getZoom() };
        });
        for (const id of SOURCES) m.addSource(id, { type: "geojson", data: EMPTY_COLLECTION });
        addRobotImages(m);
        // "boundary-line" first: the terrain layers go under it (terrain-layers.tsx).
        m.addLayer({
          id: "boundary-line",
          type: "line",
          source: "parcels",
          paint: { "line-color": MAP_COLORS.muted, "line-width": 1, "line-opacity": 0.5 },
        });
        m.addLayer({
          id: "network",
          type: "line",
          source: "network",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": MAP_COLORS.highlight, "line-width": 2, "line-opacity": 0.8 },
        });
        m.addLayer({
          id: "areas",
          type: "line",
          source: "areas",
          paint: { "line-color": MAP_COLORS.accent, "line-width": 3 },
        });
        for (const id of ["painted", "painted-live"]) {
          m.addLayer({
            id,
            type: "line",
            source: id,
            layout: { "line-cap": "round", "line-join": "round" },
            paint: {
              "line-color": MAP_COLORS.interstitial,
              "line-opacity": 0.45,
              "line-width": PAINTED_WIDTH as unknown as number,
            },
          });
        }
        m.addLayer({
          id: "trail",
          type: "line",
          source: "trail",
          layout: { "line-cap": "round" },
          paint: {
            "line-color": MAP_COLORS.highlight,
            "line-width": 2.5,
            "line-opacity": ["get", "fade"],
          },
        });
        m.addLayer({
          id: "station-selected",
          type: "circle",
          source: "stations",
          filter: ["==", ["get", "selected"], true],
          paint: {
            "circle-radius": 24,
            "circle-color": MAP_COLORS.highlight,
            "circle-opacity": 0.2,
            "circle-stroke-color": MAP_COLORS.highlight,
            "circle-stroke-width": 2,
          },
        });
        m.addLayer({
          id: "stations",
          type: "symbol",
          source: "stations",
          layout: { "icon-image": ["get", "icon"], "icon-allow-overlap": true },
        });
        m.addLayer({
          id: "robot-selected",
          type: "circle",
          source: "robots",
          filter: ["==", ["get", "selected"], true],
          paint: {
            "circle-radius": 20,
            "circle-color": MAP_COLORS.highlight,
            "circle-opacity": 0.2,
            "circle-stroke-color": MAP_COLORS.highlight,
            "circle-stroke-width": 2,
          },
        });
        m.addLayer({
          id: "robot-battery",
          type: "circle",
          source: "robots",
          paint: {
            "circle-radius": 14,
            "circle-color": MAP_COLORS.surface,
            "circle-opacity": 0.85,
            "circle-stroke-color": ["get", "ring"],
            "circle-stroke-width": 3,
          },
        });
        const icon: SymbolLayerSpecification["layout"] = {
          "icon-image": ["get", "icon"],
          "icon-rotate": ["get", "heading"],
          "icon-rotation-alignment": "map",
          "icon-allow-overlap": true,
          "icon-ignore-placement": true,
        };
        m.addLayer({
          id: "robots",
          type: "symbol",
          source: "robots",
          filter: ["==", ["get", "stale"], false],
          layout: icon,
          paint: { "icon-color": ["get", "color"] },
        });
        m.addLayer({
          id: "robots-stale",
          type: "symbol",
          source: "robots",
          filter: ["==", ["get", "stale"], true],
          layout: icon,
        });
        m.addLayer({
          id: "robot-fix",
          type: "symbol",
          source: "robots",
          filter: ["!=", ["get", "fix"], ""],
          layout: {
            "icon-image": ["get", "fix"],
            "icon-offset": [0, 13],
            "icon-allow-overlap": true,
            "icon-ignore-placement": true,
          },
        });

        // A robot over a station (docked) is the robot; the station is
        // picked where no robot is.
        const hitLayers = ["robots", "robots-stale", "robot-battery"];
        m.on("click", (event: MapMouseEvent) => {
          const hit = m.queryRenderedFeatures(event.point, { layers: hitLayers });
          const id = hit[0]?.properties?.id;
          if (typeof id === "string") {
            onSelectRef.current(id);
            return;
          }
          const station = m.queryRenderedFeatures(event.point, { layers: ["stations"] });
          const sid = station[0]?.properties?.id;
          if (typeof sid === "string") onSelectStationRef.current?.(sid);
        });
        for (const layer of [...hitLayers, "stations"]) {
          m.on("mouseenter", layer, () => {
            m.getCanvas().style.cursor = "pointer";
          });
          m.on("mouseleave", layer, () => {
            m.getCanvas().style.cursor = "";
          });
        }
      },
    },
    [],
  );
  const { mapRef, ready, setData: set } = state;

  useTerrainLayers(mapRef, ready, terrainField, terrainLayers);

  useEffect(() => {
    if (!ready) return;
    set("parcels", collection(parcels.flatMap((ring) => ringOutline(ring).features)));
  }, [ready, set, parcels]);

  useEffect(() => {
    if (!ready) return;
    set(
      "network",
      collection(
        network.map((line) => feature({ type: "LineString", coordinates: line.map(pos) }, {})),
      ),
    );
  }, [ready, set, network]);

  useEffect(() => {
    if (!ready) return;
    set("areas", collection(areas.flatMap((ring) => ringOutline(ring.map(pos)).features)));
  }, [ready, set, areas]);

  useEffect(() => {
    if (ready) set("painted", painted);
  }, [ready, set, painted]);

  useEffect(() => {
    if (ready) set("painted-live", paintedLive);
  }, [ready, set, paintedLive]);

  useEffect(() => {
    if (ready) set("trail", trail);
  }, [ready, set, trail]);

  useEffect(() => {
    const m = mapRef.current;
    if (!ready || !m) return;
    set(
      "stations",
      collection(
        stations.map((s) =>
          feature(
            { type: "Point", coordinates: pos(s) },
            { id: s.id, icon: stationImage(m, s.count), selected: s.id === selectedStationId },
          ),
        ),
      ),
    );
  }, [ready, set, mapRef, stations, selectedStationId]);

  // Robots: a marker glides from where it is drawn to its new position,
  // only when its target changes (a re-render with the same positions does
  // not restart a glide). Frames run only while something glides.
  const glides = useRef(new Map<string, Glide>());
  const latest = useRef({ robots, selectedId });
  const frame = useRef(0);
  useEffect(() => {
    latest.current = { robots, selectedId };
    if (!ready) return;
    const duration = prefersReducedMotion() ? 0 : MOVE_MS;
    const targets = new Map(robots.map((r) => [r.id, { lat: r.lat, lon: r.lon }]));
    glides.current = retarget(glides.current, targets, performance.now(), duration);
    const draw = (now: number) => {
      const at = new Map<string, LatLon>();
      let moving = false;
      for (const [id, g] of glides.current) {
        at.set(id, glidePosition(g, now, duration));
        moving ||= isGliding(g, now, duration);
      }
      set("robots", robotData(latest.current.robots, at, latest.current.selectedId));
      return moving;
    };
    const step = (now: number) => {
      frame.current = draw(now) ? requestAnimationFrame(step) : 0;
    };
    // A frame already running draws the new data; else draw now and start
    // one if a glide began.
    if (frame.current === 0 && draw(performance.now())) {
      frame.current = requestAnimationFrame(step);
    }
  }, [ready, set, robots, selectedId]);
  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    },
    [],
  );

  // Fit on "Sığdır" (the first fit is the map's own, at creation).
  const firstFit = useRef(fitKey);
  useEffect(() => {
    const m = mapRef.current;
    if (!ready || !m || fitKey === firstFit.current) return;
    const bounds = boundsOf(fitRef.current);
    if (bounds) {
      m.fitBounds(bounds, { padding: 48, maxZoom: 19, animate: !prefersReducedMotion() });
    }
  }, [ready, mapRef, fitKey]);

  // The selected robot comes into view.
  const selected = robots.find((r) => r.id === selectedId) ?? null;
  const selectedLat = selected?.lat;
  const selectedLon = selected?.lon;
  useEffect(() => {
    const m = mapRef.current;
    if (!ready || !m || selectedLat == null || selectedLon == null) return;
    m.easeTo({
      center: [selectedLon, selectedLat],
      zoom: Math.max(m.getZoom(), 17),
      duration: prefersReducedMotion() ? 0 : 600,
    });
    // Only when the selection changes, not on every position.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, mapRef, selectedId]);

  // The selected station comes into view.
  const station = stations.find((s) => s.id === selectedStationId) ?? null;
  const stationLat = station?.lat;
  const stationLon = station?.lon;
  useEffect(() => {
    const m = mapRef.current;
    if (!ready || !m || stationLat == null || stationLon == null) return;
    m.easeTo({
      center: [stationLon, stationLat],
      zoom: Math.max(m.getZoom(), 16),
      duration: prefersReducedMotion() ? 0 : 600,
    });
    // Only when the selection changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, mapRef, selectedStationId]);

  return (
    <>
      <div
        ref={containerRef}
        className={`${styles.map} ${mapStyles.base}`}
        data-testid="fleet-map"
        data-robots={robots.map((r) => r.id).join(",")}
        data-stations={stations.map((s) => s.id).join(",")}
        data-basemap={basemap}
        aria-label={label}
        role="region"
      />
      <MapStatus state={state} testId="fleet-map-status" />
    </>
  );
}
