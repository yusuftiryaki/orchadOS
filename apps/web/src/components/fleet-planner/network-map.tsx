"use client";

import type { GeoJSONSource, Map as MapLibreMap, MapMouseEvent } from "maplibre-gl";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { MapStatus } from "@/components/map/map-status";
import mapStyles from "@/components/map/map.module.css";
import { useMapLibre } from "@/components/map/use-maplibre";
import type { EntryCandidate } from "@/lib/fleet-planner/data";
import {
  metersPerPixel,
  SNAP_PX,
  type LonLat,
  type NetEdge,
  type NetNode,
} from "@/lib/fleet-planner/network";
import { satelliteStyle } from "@/lib/map/basemap";
import { collection, EMPTY_COLLECTION, feature } from "@/lib/map/features";
import { boundsOf } from "@/lib/map/geo";
import { MAP_COLORS } from "@/lib/map/tree-style";
import type { FleetBasemap } from "@/lib/robots/fleet-basemap";
import styles from "./network.module.css";

// The station network map (spec 2026-12-05-istasyon-agi-design.md §9):
// paths by status (approved solid, draft dashed, retired faint), stations
// (depot / charge), parcel entries, junctions, the parcels' entry points not
// yet in the network, and the line being drawn with draggable points. The
// style has no glyphs: names are in the side panel, not on the map.

export type NetworkSelection =
  { type: "edge"; id: string } | { type: "node"; id: string } | { type: "candidate"; id: string };

export type NetworkMode = "view" | "draw" | "junction";

const SOURCES = ["edges", "nodes", "candidates", "draft", "pick"] as const;

const EDGE_COLOR = {
  approved: MAP_COLORS.accent,
  draft: MAP_COLORS.warning,
  retired: MAP_COLORS.muted,
};

function nodeColor(n: NetNode): string {
  if (!n.active) return MAP_COLORS.emptyRing;
  if (n.kind === "station")
    return n.stationKind === "depot" ? MAP_COLORS.info : MAP_COLORS.highlight;
  if (n.kind === "parcel_entry") return MAP_COLORS.accent;
  return MAP_COLORS.ink;
}

export function NetworkMap({
  nodes,
  edges,
  candidates,
  selected,
  draft,
  pick,
  mode,
  basemap,
  label,
  onSelect,
  onDrawClick,
  onPick,
  onDraftMove,
}: {
  nodes: readonly NetNode[];
  edges: readonly NetEdge[];
  candidates: readonly EntryCandidate[];
  selected: NetworkSelection | null;
  // The line being drawn ([lon, lat]); null when not drawing.
  draft: readonly LonLat[] | null;
  // A junction's place being chosen.
  pick: LonLat | null;
  mode: NetworkMode;
  basemap: FleetBasemap;
  label: string;
  onSelect: (s: NetworkSelection | null) => void;
  // A click while drawing, with the metres of the snapping radius there.
  onDrawClick: (p: LonLat, snapM: number) => void;
  onPick: (p: LonLat) => void;
  // A dragged point of the line, dropped (with the snapping radius).
  onDraftMove: (index: number, p: LonLat, snapM: number) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const handlers = useRef({ onSelect, onDrawClick, onPick, onDraftMove, mode, draft });
  // In the same commit as the DOM (data-mode): a click right after a mode
  // change already sees the new mode.
  useLayoutEffect(() => {
    handlers.current = { onSelect, onDrawClick, onPick, onDraftMove, mode, draft };
  });

  const fit = useMemo(() => {
    const marks: LonLat[] = nodes.flatMap((n) =>
      n.lon === null || n.lat === null ? [] : [[n.lon, n.lat] as LonLat],
    );
    for (const c of candidates) marks.push([c.lon, c.lat]);
    for (const e of edges) marks.push(...e.coords);
    return marks;
  }, [nodes, candidates, edges]);
  const fitRef = useRef(fit);

  const state = useMapLibre(
    containerRef,
    {
      label,
      overlaySources: SOURCES,
      style: basemap === "satellite" ? () => satelliteStyle() : undefined,
      options: () => {
        const bounds = boundsOf(fitRef.current);
        return {
          bounds: bounds ?? undefined,
          fitBoundsOptions: { padding: 72, maxZoom: 18 },
          center: bounds ? undefined : [37.38, 37.07],
          zoom: bounds ? undefined : 9,
          maxZoom: 22,
          canvasContextAttributes: { preserveDrawingBuffer: true },
        };
      },
      onStyle: (m) => {
        for (const id of SOURCES) m.addSource(id, { type: "geojson", data: EMPTY_COLLECTION });
        m.addLayer({
          id: "edges-retired",
          type: "line",
          source: "edges",
          filter: ["==", ["get", "status"], "retired"],
          paint: {
            "line-color": EDGE_COLOR.retired,
            "line-width": 2,
            "line-opacity": 0.6,
            "line-dasharray": [1, 2],
          },
        });
        m.addLayer({
          id: "edges-selected",
          type: "line",
          source: "edges",
          filter: ["==", ["get", "selected"], true],
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": MAP_COLORS.surface, "line-width": 9, "line-opacity": 0.85 },
        });
        m.addLayer({
          id: "edges-approved",
          type: "line",
          source: "edges",
          filter: ["==", ["get", "status"], "approved"],
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": EDGE_COLOR.approved, "line-width": 4 },
        });
        m.addLayer({
          id: "edges-draft",
          type: "line",
          source: "edges",
          filter: ["==", ["get", "status"], "draft"],
          paint: { "line-color": EDGE_COLOR.draft, "line-width": 4, "line-dasharray": [2, 1.5] },
        });
        m.addLayer({
          id: "candidates",
          type: "circle",
          source: "candidates",
          paint: {
            "circle-radius": 6,
            "circle-color": MAP_COLORS.surface,
            "circle-opacity": 0.6,
            "circle-stroke-color": MAP_COLORS.accent,
            "circle-stroke-width": 2,
          },
        });
        m.addLayer({
          id: "nodes",
          type: "circle",
          source: "nodes",
          paint: {
            "circle-radius": ["case", ["==", ["get", "kind"], "station"], 9, 6],
            "circle-color": ["get", "color"],
            "circle-stroke-color": [
              "case",
              ["get", "selected"],
              MAP_COLORS.highlight,
              MAP_COLORS.surface,
            ],
            "circle-stroke-width": ["case", ["get", "selected"], 4, 2],
          },
        });
        m.addLayer({
          id: "draft-line",
          type: "line",
          source: "draft",
          filter: ["==", ["geometry-type"], "LineString"],
          paint: { "line-color": MAP_COLORS.highlight, "line-width": 3 },
        });
        m.addLayer({
          id: "draft-vertices",
          type: "circle",
          source: "draft",
          filter: ["==", ["geometry-type"], "Point"],
          paint: {
            "circle-radius": 6,
            "circle-color": MAP_COLORS.surface,
            "circle-stroke-color": MAP_COLORS.highlight,
            "circle-stroke-width": 3,
          },
        });
        m.addLayer({
          id: "pick",
          type: "circle",
          source: "pick",
          paint: {
            "circle-radius": 7,
            "circle-color": MAP_COLORS.highlight,
            "circle-stroke-color": MAP_COLORS.surface,
            "circle-stroke-width": 2,
          },
        });
        wire(m);
      },
    },
    [],
  );
  const { mapRef, ready, setData: set } = state;

  // Clicks and dragging a drawn point.
  function wire(m: MapLibreMap) {
    const snapM = (lat: number) => metersPerPixel(lat, m.getZoom()) * SNAP_PX;
    let drag: number | null = null;
    m.on("mousedown", "draft-vertices", (e) => {
      if (handlers.current.mode !== "draw") return;
      const index = e.features?.[0]?.properties?.index;
      if (typeof index !== "number") return;
      e.preventDefault();
      drag = index;
      m.getCanvas().style.cursor = "grabbing";
    });
    m.on("mousemove", (e) => {
      if (drag === null) return;
      const line = [...(handlers.current.draft ?? [])];
      line[drag] = [e.lngLat.lng, e.lngLat.lat];
      (m.getSource("draft") as GeoJSONSource | undefined)?.setData(draftData(line));
    });
    m.on("mouseup", (e) => {
      if (drag === null) return;
      const index = drag;
      drag = null;
      m.getCanvas().style.cursor = "";
      handlers.current.onDraftMove(index, [e.lngLat.lng, e.lngLat.lat], snapM(e.lngLat.lat));
    });
    m.on("click", (event: MapMouseEvent) => {
      const h = handlers.current;
      const p: LonLat = [event.lngLat.lng, event.lngLat.lat];
      if (h.mode === "draw") {
        const onVertex = m.queryRenderedFeatures(event.point, { layers: ["draft-vertices"] });
        if (onVertex.length === 0) h.onDrawClick(p, snapM(p[1]));
        return;
      }
      if (h.mode === "junction") {
        h.onPick(p);
        return;
      }
      const box: [[number, number], [number, number]] = [
        [event.point.x - 6, event.point.y - 6],
        [event.point.x + 6, event.point.y + 6],
      ];
      for (const [layer, type] of [
        ["nodes", "node"],
        ["candidates", "candidate"],
        ["edges-approved", "edge"],
        ["edges-draft", "edge"],
        ["edges-retired", "edge"],
      ] as const) {
        const hit = m.queryRenderedFeatures(box, { layers: [layer] })[0];
        const id = hit?.properties?.id;
        if (typeof id === "string") {
          h.onSelect({ type, id });
          return;
        }
      }
      h.onSelect(null);
    });
    for (const layer of [
      "nodes",
      "candidates",
      "edges-approved",
      "edges-draft",
      "draft-vertices",
    ]) {
      m.on("mouseenter", layer, () => {
        m.getCanvas().style.cursor = "pointer";
      });
      m.on("mouseleave", layer, () => {
        m.getCanvas().style.cursor = "";
      });
    }
  }

  useEffect(() => {
    if (!ready) return;
    set(
      "edges",
      collection(
        edges
          .filter((e) => e.coords.length >= 2)
          .map((e) =>
            feature(
              { type: "LineString", coordinates: e.coords },
              {
                id: e.id,
                status: e.status,
                selected: selected?.type === "edge" && selected.id === e.id,
              },
            ),
          ),
      ),
    );
  }, [ready, set, edges, selected]);

  useEffect(() => {
    if (!ready) return;
    set(
      "nodes",
      collection(
        nodes.flatMap((n) =>
          n.lon === null || n.lat === null
            ? []
            : [
                feature(
                  { type: "Point", coordinates: [n.lon, n.lat] },
                  {
                    id: n.id,
                    kind: n.kind,
                    color: nodeColor(n),
                    selected: selected?.type === "node" && selected.id === n.id,
                  },
                ),
              ],
        ),
      ),
    );
  }, [ready, set, nodes, selected]);

  useEffect(() => {
    if (!ready) return;
    set(
      "candidates",
      collection(
        candidates.map((c) =>
          feature({ type: "Point", coordinates: [c.lon, c.lat] }, { id: c.zoneId }),
        ),
      ),
    );
  }, [ready, set, candidates]);

  useEffect(() => {
    if (ready) set("draft", draft ? draftData(draft) : EMPTY_COLLECTION);
  }, [ready, set, draft]);

  useEffect(() => {
    if (ready)
      set(
        "pick",
        pick ? collection([feature({ type: "Point", coordinates: pick })]) : EMPTY_COLLECTION,
      );
  }, [ready, set, pick]);

  // Drawing: no double-click zoom (a double click adds points quickly).
  useEffect(() => {
    const m = mapRef.current;
    if (!ready || !m) return;
    if (mode === "view") m.doubleClickZoom.enable();
    else m.doubleClickZoom.disable();
    m.getCanvas().style.cursor = mode === "view" ? "" : "crosshair";
  }, [ready, mapRef, mode]);

  return (
    <>
      <div
        ref={containerRef}
        className={`${styles.map} ${mapStyles.base}`}
        data-testid="network-map"
        data-mode={mode}
        aria-label={label}
        role="region"
      />
      <MapStatus state={state} testId="network-map-status" />
    </>
  );
}

function draftData(line: readonly LonLat[]) {
  const features = line.map((p, i) =>
    feature({ type: "Point", coordinates: [...p] }, { index: i }),
  );
  if (line.length >= 2)
    features.push(feature({ type: "LineString", coordinates: line.map((p) => [...p]) }));
  return collection(features);
}
