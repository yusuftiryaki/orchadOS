"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ReplayBar, type ReplayPlace } from "@/components/replay/replay-bar";
import { WindBadge } from "@/components/replay/replay-layers";
import type { ReplayAudience } from "@/lib/i18n/messages/replay";
import { prefersReducedMotion } from "@/lib/map/motion";
import type { ReplayFrame } from "@/lib/replay/frame";
import type { Client } from "@/lib/supabase/types";
import { replayLook, type ReplayLook } from "@/lib/world/replay-3d";
import styles from "./world.module.css";

// Replaying past weather in the 3D world (İP24 Faz 2,
// docs/gecmisi-canlandirma.md §9): the map's replay bar (view "world") under
// the world, the wind badge at its corner, and the link to the scene: each
// frame under the playhead becomes the scene's look of that hour
// (lib/world/replay-3d.ts replayLook); closing, or the world going away,
// hands the scene null, which restores it exactly. Mounted by world-view.tsx
// only while open.

// The weed estimate is drawn while its switch is on and the replay closed:
// the replay bar takes its legend's corner (and its caveat) away, and the
// squares would stay full-bright at night. Closing brings it back.
export function weedShown(weedOn: boolean, replayOpen: boolean): boolean {
  return weedOn && !replayOpen;
}

// What the bar needs of the scene.
export interface ReplayTarget {
  setReplay: (look: ReplayLook | null) => void;
}

// The frame -> scene link (the bar's onFrame): the look of the hour, or null.
// `target` is called each time (the scene may come and go); pass a stable one.
export function replayLink(target: () => ReplayTarget | null, reduced: boolean) {
  return (frame: ReplayFrame | null) => {
    target()?.setReplay(frame ? replayLook(frame, reduced) : null);
  };
}

export function WorldReplay({
  parcelId,
  place,
  audience,
  target,
  onClose,
  onHeight,
  client,
}: {
  parcelId: string;
  // Where the sun is computed: the cloud's origin.
  place: ReplayPlace;
  audience: ReplayAudience;
  // Stable (a useCallback): a new one restores the scene and relinks.
  target: () => ReplayTarget | null;
  onClose: () => void;
  // The dock's height in pixels (the world's bottom corners move above it).
  onHeight?: (px: number) => void;
  client?: Client;
}) {
  const [frame, setFrame] = useState<ReplayFrame | null>(null);
  const [reduced] = useState(() => prefersReducedMotion());
  const link = useMemo(() => replayLink(target, reduced), [target, reduced]);
  const onFrame = useCallback(
    (f: ReplayFrame | null) => {
      setFrame(f);
      link(f);
    },
    [link],
  );
  // Gone (closed, the world left): the scene as it was.
  useEffect(() => () => target()?.setReplay(null), [target]);

  const dockRef = useRef<HTMLDivElement>(null);
  const heightRef = useRef(onHeight);
  useEffect(() => {
    heightRef.current = onHeight;
  });
  useEffect(() => {
    const el = dockRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => heightRef.current?.(el.offsetHeight));
    observer.observe(el);
    return () => {
      observer.disconnect();
      heightRef.current?.(0);
    };
  }, []);

  return (
    <div ref={dockRef} className={styles.replayDock} data-world-chrome data-testid="world-replay">
      <div className={styles.replayWind}>
        <WindBadge frame={frame} />
      </div>
      <div className={styles.replayBar}>
        <ReplayBar
          parcelId={parcelId}
          place={place}
          onFrame={onFrame}
          client={client}
          audience={audience}
          view="world"
          open
          onClose={onClose}
        />
      </div>
    </div>
  );
}
