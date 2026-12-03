"use client";

import { useMemo, useState } from "react";
import { ClassDot } from "@/components/ui/badge";
import { formatNumber, t } from "@/lib/i18n";
import type { Bounds, FeatureCollection, PointGeometry, PolygonGeometry } from "@/lib/map/geo";
import { legendStates } from "@/lib/map/tree-style";
import type { SlotProperties } from "@/lib/parcels";
import { TerrainLegend, TerrainToggles } from "@/components/map/terrain-layers";
import { ReplayBar } from "@/components/replay/replay-bar";
import { replayPlace, type ReplayFrame } from "@/lib/replay/frame";
import type { FlowField } from "@/lib/terrain/flow";
import { hasTerrain, type TerrainLayer } from "@/lib/terrain/layers";
import { terrainText } from "@/lib/i18n/messages/terrain";
import { ParcelMap } from "./parcel-map";
import { TreePanel } from "./tree-panel";
import styles from "./parcel-explorer.module.css";

export function ParcelExplorer({
  parcelId,
  boundary,
  slots,
  bounds,
  terrain = null,
  canopySuspect = false,
}: {
  // İP24: the replay reads the parcel's hourly weather; without it no replay.
  parcelId?: string;
  boundary: PolygonGeometry | null;
  slots: FeatureCollection<PointGeometry, SlotProperties>;
  bounds: Bounds | null;
  // İP23 Faz 2: the parcel's terrain field (Kot, Eğim, Su yolu); null hides them.
  terrain?: FlowField | null;
  // The staff terrain row flags the canopy (values.canopy.data_suspect).
  canopySuspect?: boolean;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [terrainLayers, setTerrainLayers] = useState<TerrainLayer[]>([]);
  const [replayFrame, setReplayFrame] = useState<ReplayFrame | null>(null);
  const place = useMemo(() => replayPlace(bounds, terrain?.bbox ?? null), [bounds, terrain]);
  const toggleTerrain = (layer: TerrainLayer) =>
    setTerrainLayers((current) =>
      current.includes(layer) ? current.filter((l) => l !== layer) : [...current, layer],
    );
  const selected = useMemo(
    () => slots.features.find((f) => f.properties.slotId === selectedId)?.properties ?? null,
    [slots, selectedId],
  );
  const legend = useMemo(() => {
    const counts = new Map<string, number>();
    for (const f of slots.features) {
      counts.set(f.properties.state, (counts.get(f.properties.state) ?? 0) + 1);
    }
    return legendStates(slots.features.map((f) => f.properties.state)).map((state) => ({
      state,
      count: counts.get(state) ?? 0,
    }));
  }, [slots]);

  return (
    <section className={styles.layout} aria-label={t.parcel.mapTitle}>
      <div className={styles.mapColumn}>
        <ParcelMap
          boundary={boundary}
          slots={slots}
          bounds={bounds}
          selectedId={selectedId}
          onSelect={setSelectedId}
          terrainField={terrain}
          terrainLayers={terrainLayers}
          replayFrame={replayFrame}
        />
        {parcelId && (
          <ReplayBar
            parcelId={parcelId}
            place={place}
            onFrame={setReplayFrame}
            hasLight={Boolean(terrain && hasTerrain(terrain))}
            hasRain={terrain !== null}
            audience="staff"
          />
        )}
        {terrain && (
          <fieldset className={styles.terrain} data-testid="terrain-controls">
            <legend>{terrainText.layers.group}</legend>
            <TerrainToggles field={terrain} active={terrainLayers} onToggle={toggleTerrain} />
          </fieldset>
        )}
        <TerrainLegend field={terrain} active={terrainLayers} canopySuspect={canopySuspect} />
        {legend.length > 0 && (
          <ul className={styles.legend} aria-label={t.parcel.legend}>
            {legend.map(({ state, count }) => (
              <li key={state}>
                <ClassDot value={state} />
                {state === "empty" ? t.parcel.emptySlot : t.tree.values.health[state]}
                <span className={styles.count}>{t.parcel.legendCount(formatNumber(count))}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <aside className={styles.panel}>
        {selected ? (
          <TreePanel slot={selected} onClose={() => setSelectedId(null)} />
        ) : (
          <div className={styles.hint}>
            <p className={styles.hintTitle}>{t.parcel.selectHintTitle}</p>
            <p className="muted">{t.parcel.selectHint}</p>
          </div>
        )}
      </aside>
    </section>
  );
}
