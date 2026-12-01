"use client";

import { useEffect, useRef, useState } from "react";
import { satelliteText } from "@/lib/i18n/messages/satellite";
import type { WeedLayer } from "@/lib/satellite/types";
import { worldWeedCells } from "@/lib/satellite/weed";
import { scaleText, TURN_STEP_DEG } from "@/lib/world/ar";
import type { WorldCloud } from "@/lib/world/format";
import { localFrame } from "@/lib/world/geometry";
import { WorldAr } from "./world-ar";
import { WeedLegend } from "./weed-legend";
import styles from "./world.module.css";

// The overlay of the table-top AR view (İP21, docs/uydu-izleme.md §6): what to
// do, turning and sizing, the way out. It is the WebXR DOM overlay, so it stays
// over the camera image. The session starts with it and ends with it.

const T = satelliteText.ar;
type Phase = "starting" | "finding" | "placed" | "error";

export function WorldArOverlay({
  cloud,
  weed,
  onClose,
}: {
  cloud: WorldCloud;
  weed: WeedLayer | null;
  onClose: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const arRef = useRef<WorldAr | null>(null);
  const [phase, setPhase] = useState<Phase>("starting");
  const [scale, setScale] = useState<number | null>(null);
  // Read once, when the session starts.
  const initial = useRef({ cloud, weed, onClose });
  useEffect(() => {
    initial.current.onClose = onClose;
  });

  useEffect(() => {
    const overlay = rootRef.current;
    if (!overlay) return;
    // A tap on a control must not place the orchard too.
    const controls = overlay.querySelector("[data-ar-controls]");
    const keep = (event: Event) => event.preventDefault();
    controls?.addEventListener("beforexrselect", keep);
    let live = true;
    const { cloud: first, weed: layer } = initial.current;
    void (async () => {
      try {
        const { origin_lat, origin_lon } = first.header;
        const ar = new WorldAr({
          cloud: first,
          weed: worldWeedCells(layer, localFrame(origin_lat, origin_lon)),
          overlay,
          onPlaced: () => live && setPhase("placed"),
          onScale: (s) => live && setScale(s),
          onEnd: () => live && initial.current.onClose(),
        });
        arRef.current = ar;
        await ar.start();
        if (live) setPhase("finding");
      } catch {
        if (live) setPhase("error");
      }
    })();
    return () => {
      live = false;
      controls?.removeEventListener("beforexrselect", keep);
      arRef.current?.stop();
      arRef.current = null;
    };
  }, []);

  const running = phase === "finding" || phase === "placed";
  const message = {
    starting: T.starting,
    finding: T.find,
    placed: T.placed,
    error: T.error,
  }[phase];

  return (
    <div
      ref={rootRef}
      className={styles.ar}
      role="region"
      aria-label={T.region}
      data-testid="world-ar-overlay"
      data-phase={phase}
      data-running={running}
    >
      <p className={styles.arNote} role={phase === "error" ? "alert" : "status"}>
        {message}
        {running && scale !== null && ` (${scaleText(scale)})`}
      </p>
      <div className={styles.arControls} data-ar-controls>
        {weed && <WeedLegend layer={weed} />}
        {running && (
          <>
            <Control
              label={T.turnLeft}
              symbol="⟲"
              onClick={() => arRef.current?.turn(-TURN_STEP_DEG)}
            />
            <Control
              label={T.turnRight}
              symbol="⟳"
              onClick={() => arRef.current?.turn(TURN_STEP_DEG)}
            />
            <Control label={T.smaller} symbol="−" onClick={() => arRef.current?.resize(-1)} />
            <Control label={T.larger} symbol="+" onClick={() => arRef.current?.resize(1)} />
          </>
        )}
        <button
          type="button"
          className={styles.button}
          onClick={() => onClose()}
          data-testid="world-ar-exit"
        >
          {T.exit}
        </button>
      </div>
    </div>
  );
}

function Control({
  label,
  symbol,
  onClick,
}: {
  label: string;
  symbol: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={styles.button}
      onClick={onClick}
      aria-label={label}
      title={label}
    >
      <span aria-hidden="true">{symbol}</span>
    </button>
  );
}
