"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { MapStatus } from "@/components/map/map-status";
import mapStyles from "@/components/map/map.module.css";
import { useMapLibre } from "@/components/map/use-maplibre";
import { Field } from "@/components/operations/field";
import ops from "@/components/operations/operations.module.css";
import { Checkbox } from "@/components/ui/field";
import type { Station } from "@/lib/fleet-planner/data";
import { parseDegree } from "@/lib/fleet-planner/view";
import { fleetPlannerText } from "@/lib/i18n/messages/fleet-planner";
import { satelliteStyle } from "@/lib/map/basemap";
import { collection, EMPTY_COLLECTION, feature } from "@/lib/map/features";
import { boundsOf, type Position } from "@/lib/map/geo";
import { MAP_COLORS } from "@/lib/map/tree-style";
import { currentBasemap, DEFAULT_BASEMAP, subscribeBasemap } from "@/lib/robots/fleet-basemap";
import styles from "./network.module.css";

const T = fleetPlannerText.stations;

// A degree as typed in Turkey ("38,4237").
const degree = (v: number | null) => (v === null ? "" : String(v).replace(".", ","));
const typed = (v: number) => String(Math.round(v * 1e7) / 1e7).replace(".", ",");

// The fields of the station form (spec 2026-12-05-istasyon-agi-design.md §9):
// kind (depot / charge), name, place (typed or clicked on the map), docking
// heading, charging places, active, and only at a depot chemical storage and
// the fill point. The server action reads the same names.
export function StationFields({
  prefix,
  station,
  others,
}: {
  prefix: string;
  station?: Station;
  // The org's other stations, faint on the map.
  others: Station[];
}) {
  const [kind, setKind] = useState<"depot" | "charge">(station?.kind ?? "charge");
  const [lat, setLat] = useState(degree(station?.lat ?? null));
  const [lon, setLon] = useState(degree(station?.lon ?? null));
  const [fillLat, setFillLat] = useState(degree(station?.fillLat ?? null));
  const [fillLon, setFillLon] = useState(degree(station?.fillLon ?? null));
  const [target, setTarget] = useState<"location" | "fill">("location");
  const depot = kind === "depot";

  const point = (a: string, b: string): Position | null => {
    const y = parseDegree(a);
    const x = parseDegree(b);
    return y === null || x === null || Math.abs(y) > 90 || Math.abs(x) > 180 ? null : [x, y];
  };

  return (
    <>
      <div className={ops.grid}>
        <Field label={T.kind} hint={T.kindHint}>
          <select
            id={`${prefix}-kind`}
            name="kind"
            value={kind}
            onChange={(e) => {
              const next = e.currentTarget.value === "depot" ? "depot" : "charge";
              setKind(next);
              if (next === "charge") setTarget("location");
            }}
          >
            <option value="charge">{T.kinds.charge}</option>
            <option value="depot">{T.kinds.depot}</option>
          </select>
        </Field>
        <Field label={T.name}>
          <input
            id={`${prefix}-name`}
            name="name"
            maxLength={80}
            defaultValue={station?.name ?? ""}
            required
          />
        </Field>
        <Field label={T.lat} hint={T.latHint}>
          <input
            id={`${prefix}-lat`}
            name="lat"
            inputMode="decimal"
            value={lat}
            onChange={(e) => setLat(e.currentTarget.value)}
            required
          />
        </Field>
        <Field label={T.lon} hint={T.lonHint}>
          <input
            id={`${prefix}-lon`}
            name="lon"
            inputMode="decimal"
            value={lon}
            onChange={(e) => setLon(e.currentTarget.value)}
            required
          />
        </Field>
        <Field label={T.heading} hint={T.headingHint} optional>
          <input
            id={`${prefix}-heading`}
            name="dock_heading"
            inputMode="decimal"
            defaultValue={degree(station?.dockHeading ?? null)}
          />
        </Field>
        <Field label={T.slots} hint={T.slotsHint}>
          <input
            id={`${prefix}-slots`}
            name="charge_slots"
            type="number"
            min={1}
            max={50}
            defaultValue={station?.chargeSlots ?? 1}
            required
          />
        </Field>
      </div>

      <fieldset className={ops.fieldset}>
        <legend>{T.mapTitle}</legend>
        <p className={ops.hint}>{T.mapHint}</p>
        {depot && (
          <div className={ops.inline} role="radiogroup" aria-label={T.mapTarget}>
            {(["location", "fill"] as const).map((t) => (
              <label key={t}>
                <input
                  type="radio"
                  name={`${prefix}-map-target`}
                  checked={target === t}
                  onChange={() => setTarget(t)}
                />{" "}
                {T.mapTargets[t]}
              </label>
            ))}
          </div>
        )}
        <StationPickerMap
          testId={`${prefix}-map`}
          location={point(lat, lon)}
          fill={depot ? point(fillLat, fillLon) : null}
          others={others.flatMap((s) =>
            s.id !== station?.id && s.lat !== null && s.lon !== null
              ? [[s.lon, s.lat] as Position]
              : [],
          )}
          onPick={([x, y]) => {
            if (depot && target === "fill") {
              setFillLat(typed(y));
              setFillLon(typed(x));
            } else {
              setLat(typed(y));
              setLon(typed(x));
            }
          }}
        />
      </fieldset>

      <Checkbox
        id={`${prefix}-active`}
        name="active"
        label={T.activeLabel}
        defaultChecked={station?.active ?? true}
      />
      {depot && (
        <>
          <Checkbox
            id={`${prefix}-chemical-storage`}
            name="chemical_storage"
            label={T.chemicalStorage}
            hint={T.chemicalStorageHint}
            defaultChecked={station?.chemicalStorage ?? false}
          />
          <fieldset className={ops.fieldset}>
            <legend>{T.fillTitle}</legend>
            <p className={ops.hint}>{T.fillHint}</p>
            <div className={ops.grid}>
              <Field label={T.fillLat} hint={T.latHint} optional>
                <input
                  id={`${prefix}-fill-lat`}
                  name="fill_lat"
                  inputMode="decimal"
                  value={fillLat}
                  onChange={(e) => setFillLat(e.currentTarget.value)}
                />
              </Field>
              <Field label={T.fillLon} hint={T.lonHint} optional>
                <input
                  id={`${prefix}-fill-lon`}
                  name="fill_lon"
                  inputMode="decimal"
                  value={fillLon}
                  onChange={(e) => setFillLon(e.currentTarget.value)}
                />
              </Field>
            </div>
            {station?.fillLat != null && (
              <Checkbox id={`${prefix}-fill-clear`} name="fill_clear" label={T.fillClear} />
            )}
          </fieldset>
        </>
      )}
    </>
  );
}

const PICKER_SOURCES = ["others", "fill", "location"] as const;

const pointData = (p: Position | null) =>
  p ? collection([feature({ type: "Point", coordinates: p })]) : EMPTY_COLLECTION;

// A small map: click to place the station (or its fill point).
function StationPickerMap({
  location,
  fill,
  others,
  onPick,
  testId,
}: {
  location: Position | null;
  fill: Position | null;
  others: Position[];
  onPick: (p: Position) => void;
  testId: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const pickRef = useRef(onPick);
  useEffect(() => {
    pickRef.current = onPick;
  });
  const basemap = useSyncExternalStore(subscribeBasemap, currentBasemap, () => DEFAULT_BASEMAP);
  const start = useRef([...(location ? [location] : []), ...others]);
  const state = useMapLibre(
    containerRef,
    {
      label: T.mapLabel,
      overlaySources: PICKER_SOURCES,
      style: basemap === "satellite" ? () => satelliteStyle() : undefined,
      options: () => {
        const bounds = boundsOf(start.current);
        return {
          bounds: bounds ?? undefined,
          fitBoundsOptions: { padding: 64, maxZoom: 18 },
          center: bounds ? undefined : [37.38, 37.07],
          zoom: bounds ? undefined : 9,
          maxZoom: 22,
        };
      },
      onStyle: (m) => {
        for (const id of PICKER_SOURCES)
          m.addSource(id, { type: "geojson", data: EMPTY_COLLECTION });
        m.addLayer({
          id: "others",
          type: "circle",
          source: "others",
          paint: {
            "circle-radius": 5,
            "circle-color": MAP_COLORS.muted,
            "circle-stroke-color": MAP_COLORS.surface,
            "circle-stroke-width": 1,
          },
        });
        m.addLayer({
          id: "fill",
          type: "circle",
          source: "fill",
          paint: {
            "circle-radius": 6,
            "circle-color": MAP_COLORS.info,
            "circle-stroke-color": MAP_COLORS.surface,
            "circle-stroke-width": 2,
          },
        });
        m.addLayer({
          id: "location",
          type: "circle",
          source: "location",
          paint: {
            "circle-radius": 8,
            "circle-color": MAP_COLORS.highlight,
            "circle-stroke-color": MAP_COLORS.surface,
            "circle-stroke-width": 2,
          },
        });
        m.getCanvas().style.cursor = "crosshair";
        m.on("click", (e) => pickRef.current([e.lngLat.lng, e.lngLat.lat]));
      },
    },
    [basemap],
  );
  const { ready, setData: set } = state;
  useEffect(() => {
    if (ready) set("location", pointData(location));
  }, [ready, set, location]);
  useEffect(() => {
    if (ready) set("fill", pointData(fill));
  }, [ready, set, fill]);
  useEffect(() => {
    if (ready)
      set("others", collection(others.map((p) => feature({ type: "Point", coordinates: p }))));
  }, [ready, set, others]);
  return (
    <>
      <div
        ref={containerRef}
        className={`${styles.pickerMap} ${mapStyles.base}`}
        data-testid={testId}
        aria-label={T.mapLabel}
        role="region"
      />
      <MapStatus state={state} testId={`${testId}-status`} />
    </>
  );
}
