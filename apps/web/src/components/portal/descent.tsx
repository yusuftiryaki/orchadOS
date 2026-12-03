"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMapLibre } from "@/components/map/use-maplibre";
import { formatDate, t } from "@/lib/i18n";
import { satelliteText } from "@/lib/i18n/messages/satellite";
import { satelliteStyle } from "@/lib/map/basemap";
import type { Bounds, PolygonGeometry } from "@/lib/map/geo";
import { prefersReducedMotion } from "@/lib/map/motion";
import { MAP_COLORS } from "@/lib/map/tree-style";
import type { WeedLayer } from "@/lib/satellite/types";
import { WEED_COLORS, weedFeatures } from "@/lib/satellite/weed";
import type { FlowField } from "@/lib/terrain/flow";
import {
  arrivalZoom,
  centreOf,
  DWELL_FLOW_MS,
  DWELL_LAYER_MS,
  DWELL_MS,
  FLY_MS,
  HOLD_MAX_MS,
  HOLD_MIN_MS,
  PITCH_DEG,
  START_ZOOM,
  startCentre,
} from "@/lib/world/descent";
import { FlowLegend } from "./flow-legend";
import FlowParticles from "./flow-particles";
import styles from "./world.module.css";
import { WeedLegend } from "./weed-legend";

// From the country's satellite view down to the orchard (İP21, docs/uydu-izleme.md §5):
// flies to the boundary, shows the weed layer and the raindrops (İP23,
// docs/arazi-katmani.md §9a) when the parcel has them, then
// hands over to the 3D world, which loads under it meanwhile. "Geç" hands over
// at once, Escape and "Vazgeç" go back to the panorama. With reduced motion there is no
// flight; without a map it hands over directly.

const T = satelliteText.descent;

export default function Descent({
  name,
  boundary,
  bounds,
  weed,
  flow,
  ready,
  onArrive,
  onDone,
  onCancel,
}: {
  name: string;
  boundary: PolygonGeometry | null;
  bounds: Bounds;
  weed: WeedLayer | null;
  // The raindrops' flow field; null for every real parcel.
  flow: FlowField | null;
  // What comes next (the 3D world, opening underneath since onArrive) is there.
  ready: boolean;
  onArrive: () => void;
  onDone: () => void;
  onCancel: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [arrived, setArrived] = useState(false);
  const [dwelt, setDwelt] = useState(false);
  const features = useMemo(() => weedFeatures(weed), [weed]);
  const arrive = useRef(onArrive);
  const done = useRef(onDone);
  const cancel = useRef(onCancel);
  useEffect(() => {
    arrive.current = onArrive;
    done.current = onDone;
    cancel.current = onCancel;
  });

  const state = useMapLibre(
    containerRef,
    {
      label: T.region,
      // Satellite imagery, not the map (docs/uydu-izleme.md §5).
      style: () => satelliteStyle(),
      scale: false,
      overlaySources: ["descent-boundary", "descent-weed"],
      options: () => ({
        center: startCentre(centreOf(bounds)),
        zoom: START_ZOOM,
        maxZoom: 22,
        interactive: false,
      }),
      onStyle: (m) => {
        m.addSource("descent-weed", { type: "geojson", data: features });
        m.addLayer({
          id: "descent-weed",
          type: "fill",
          source: "descent-weed",
          paint: {
            "fill-color": [
              "match",
              ["get", "level"],
              1,
              WEED_COLORS[1],
              2,
              WEED_COLORS[2],
              WEED_COLORS[3],
            ],
            "fill-opacity": 0.55,
          },
        });
        if (boundary) {
          m.addSource("descent-boundary", {
            type: "geojson",
            data: { type: "Feature", geometry: boundary, properties: {} },
          });
          m.addLayer({
            id: "descent-boundary",
            type: "line",
            source: "descent-boundary",
            paint: { "line-color": MAP_COLORS.accent, "line-width": 4 },
          });
        }
        const el = m.getContainer();
        const camera = {
          center: centreOf(bounds),
          zoom: arrivalZoom(bounds, el.clientWidth, el.clientHeight),
          pitch: PITCH_DEG,
        };
        m.once("moveend", () => setArrived(true));
        if (prefersReducedMotion()) {
          m.jumpTo(camera);
          return;
        }
        let flying = false;
        const fly = () => {
          if (flying) return;
          flying = true;
          m.flyTo({ ...camera, duration: FLY_MS, essential: true });
        };
        let drawn = false;
        let held = false;
        const timers = [
          setTimeout(() => {
            held = true;
            if (drawn) fly();
          }, HOLD_MIN_MS),
          setTimeout(fly, HOLD_MAX_MS),
        ];
        m.once("idle", () => {
          drawn = true;
          if (held) fly();
        });
        m.once("remove", () => timers.forEach(clearTimeout));
      },
    },
    [],
  );

  // No map here: hand over, the 3D world does not need one.
  useEffect(() => {
    if (state.unsupported) done.current();
  }, [state.unsupported]);

  // The orchard stays on screen for a moment (longer with a layer to read), and
  // until the 3D world under it has loaded: no dark wait in between.
  useEffect(() => {
    if (!arrived) return;
    arrive.current();
    const dwell = flow ? DWELL_FLOW_MS : weed ? DWELL_LAYER_MS : DWELL_MS;
    const id = setTimeout(() => setDwelt(true), dwell);
    return () => clearTimeout(id);
  }, [arrived, weed, flow]);
  useEffect(() => {
    if (dwelt && ready) done.current();
  }, [dwelt, ready]);

  useEffect(() => {
    rootRef.current?.focus({ preventScroll: true });
  }, []);
  const onKeyDown = useCallback((event: React.KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    cancel.current();
  }, []);

  return (
    <div
      ref={rootRef}
      className={styles.world}
      role="region"
      aria-label={T.region}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      data-testid="descent"
      data-arrived={arrived}
    >
      <div ref={containerRef} className={styles.descentMap} />
      {/* Drops while the orchard is on screen; unmounting stops their frame loop. */}
      {arrived && flow && <FlowParticles mapRef={state.mapRef} field={flow} />}
      <div className={styles.bar}>
        <button
          type="button"
          className={styles.button}
          onClick={() => onCancel()}
          data-testid="descent-cancel"
        >
          <span aria-hidden="true">←</span> {T.cancel}
        </button>
        <button
          type="button"
          className={styles.button}
          onClick={() => onDone()}
          data-testid="descent-skip"
        >
          {T.skip}
        </button>
      </div>
      {arrived && (weed || flow) && (
        <div className={styles.descentLegend}>
          {weed && <WeedLegend layer={weed} />}
          {flow && <FlowLegend />}
        </div>
      )}
      <p className={styles.note} role="status">
        {!arrived
          ? T.status(name)
          : dwelt && !ready
            ? t.portal.tour.world.loading
            : weed
              ? satelliteText.layer.day(formatDate(weed.day))
              : T.arrived}
      </p>
    </div>
  );
}
