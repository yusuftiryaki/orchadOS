"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatMeasure, t } from "@/lib/i18n";
import { satelliteText } from "@/lib/i18n/messages/satellite";
import type { Position } from "@/lib/map/geo";
import { MARKER_COLORS, type MarkerState } from "@/lib/map/tree-style";
import type { CrownValues } from "@/lib/portal/crown-guide";
import {
  align,
  distanceFromTouches,
  DRIFT_WARN_M,
  enOf,
  treeFrame,
  treesNear,
  type AlignProblem,
  type ArPoint,
  type Touch,
} from "@/lib/world/orchard-ar";
import { OrchardAr, type OrchardArTree } from "./orchard-ar";
import styles from "./world.module.css";

// AR in the orchard (İP21, docs/uydu-izleme.md §6.2): the visitor touches the
// foot of a tree and names it, twice; then every tree around carries its code,
// and the one in the middle of the view its class and measurements. The phone's
// location only orders the list of trees and never leaves the phone.

const T = satelliteText.orchardAr;
type Phase = "intro" | "starting" | "touch" | "choose" | "aligned" | "error";

export interface OrchardArInput {
  id: string;
  code: string;
  position: Position;
  state: MarkerState;
}

export default function OrchardArOverlay({
  trees,
  crowns,
  treeLink,
  onClose,
}: {
  trees: OrchardArInput[];
  crowns: Record<string, CrownValues>;
  // Where the tree leads (the owner's card, the expert's review); null: none.
  treeLink: (treeId: string) => { href: string; label: string } | null;
  onClose: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const arRef = useRef<OrchardAr | null>(null);
  const [phase, setPhase] = useState<Phase>("intro");
  const [surface, setSurface] = useState(false);
  const [touches, setTouches] = useState<Touch[]>([]);
  const [problem, setProblem] = useState<AlignProblem | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [drifting, setDrifting] = useState(false);
  const [here, setHere] = useState<[number, number] | null>(null);
  const pending = useRef<{ x: number; y: number; z: number } | null>(null);
  const groundY = useRef<number[]>([]);
  const live = useRef({ phase, touches, onClose });
  useEffect(() => {
    live.current = { phase, touches, onClose };
  });

  const frame = useMemo(() => treeFrame(trees.map((x) => x.position)), [trees]);
  const list = useMemo<OrchardArTree[]>(
    () =>
      frame
        ? trees.map((x) => ({
            id: x.id,
            code: x.code,
            en: enOf(frame, x.position),
            color: MARKER_COLORS[x.state],
            heightM: crowns[x.id]?.heightM?.value ?? null,
            diameterM: crowns[x.id]?.diameterM?.value ?? null,
          }))
        : [],
    [trees, crowns, frame],
  );
  const choices = useMemo(() => {
    const touched = new Set(touches.map((x) => x.treeId));
    return treesNear(
      list.filter((x) => !touched.has(x.id)),
      here,
    );
  }, [list, touches, here]);
  const initial = useRef(list);

  // The session starts on a tap (browsers want one), after the location: no
  // permission prompt or drop-down list shows while the camera image is on.
  const started = phase !== "intro";
  useEffect(() => {
    const overlay = rootRef.current;
    if (!overlay || !started) return;
    // A tap on a control must not count as a touch of the ground.
    const controls = overlay.querySelector("[data-ar-controls]");
    const keep = (event: Event) => event.preventDefault();
    controls?.addEventListener("beforexrselect", keep);
    let alive = true;
    void (async () => {
      try {
        const ar = new OrchardAr({
          trees: initial.current,
          overlay,
          onTap: (point) => {
            if (!alive || live.current.phase !== "touch") return;
            pending.current = point;
            setPhase("choose");
          },
          onSurface: (found) => alive && setSurface(found),
          onFocus: (id) => alive && setFocusId(id),
          onMove: (eye: ArPoint) => {
            if (!alive || live.current.phase !== "aligned") return;
            setDrifting(distanceFromTouches(live.current.touches, eye) > DRIFT_WARN_M);
          },
          onEnd: () => alive && live.current.onClose(),
        });
        arRef.current = ar;
        await ar.start();
        if (alive) setPhase("touch");
      } catch {
        if (alive) setPhase("error");
      }
    })();
    return () => {
      alive = false;
      controls?.removeEventListener("beforexrselect", keep);
      arRef.current?.stop();
      arRef.current = null;
    };
  }, [started]);

  // The phone's rough position orders the list (asked for on a tap only).
  const locate = useCallback(() => {
    if (!frame) return;
    navigator.geolocation?.getCurrentPosition(
      (p) => setHere(enOf(frame, [p.coords.longitude, p.coords.latitude])),
      () => {},
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }, [frame]);

  const choose = (tree: OrchardArTree) => {
    const ar = arRef.current;
    const point = pending.current;
    if (!ar || !point) return;
    const next = [...touches, { treeId: tree.id, ar: [point.x, point.z] as ArPoint, en: tree.en }];
    const result = align(next);
    pending.current = null;
    if (result === "mismatch" || result === "too_close") {
      // The touch is dropped: a wrong tree, or one too near the first.
      setProblem(result);
      setPhase("touch");
      return;
    }
    ar.mark(point);
    groundY.current.push(point.y);
    setTouches(next);
    setProblem(null);
    if (result === "need_two") {
      setPhase("touch");
      return;
    }
    const ground = groundY.current.reduce((sum, y) => sum + y, 0) / groundY.current.length;
    ar.show(result, ground);
    setPhase("aligned");
  };

  const restart = useCallback(() => {
    arRef.current?.clear();
    pending.current = null;
    groundY.current = [];
    setTouches([]);
    setProblem(null);
    setDrifting(false);
    setPhase("touch");
  }, []);

  const tree = trees.find((x) => x.id === focusId) ?? null;
  const crown = tree ? (crowns[tree.id] ?? null) : null;
  const link = tree ? treeLink(tree.id) : null;
  const message =
    phase === "intro"
      ? `${T.intro} ${T.locateHint}.`
      : phase === "starting"
        ? satelliteText.ar.starting
        : phase === "error"
          ? satelliteText.ar.error
          : phase === "choose"
            ? T.choose
            : phase === "aligned"
              ? drifting
                ? T.drifting
                : T.aligned
              : !surface
                ? T.findGround
                : touches.length === 0
                  ? T.touchFirst
                  : T.touchSecond;

  return (
    <div
      ref={rootRef}
      className={styles.ar}
      role="region"
      aria-label={T.region}
      data-testid="orchard-ar-overlay"
      data-phase={phase}
      data-running={phase !== "intro" && phase !== "starting" && phase !== "error"}
    >
      <div className={styles.arTop}>
        <p className={styles.arNote} role={phase === "error" ? "alert" : "status"}>
          {message}
        </p>
        {problem && phase === "touch" && (
          <p className={styles.arNote} role="alert" data-testid="orchard-ar-problem">
            {T.problem[problem]}
          </p>
        )}
      </div>
      <div className={styles.arControls} data-ar-controls>
        {phase === "intro" && (
          <>
            <button type="button" className={styles.button} onClick={locate} title={T.locateHint}>
              {here ? T.located : T.locate}
            </button>
            <button
              type="button"
              className={styles.button}
              onClick={() => setPhase("starting")}
              data-testid="orchard-ar-start"
            >
              {T.start}
            </button>
          </>
        )}
        {phase === "choose" && (
          <div
            className={styles.arChoices}
            role="group"
            aria-label={T.tree}
            data-testid="orchard-ar-trees"
          >
            {choices.map((x) => (
              <button key={x.id} type="button" className={styles.button} onClick={() => choose(x)}>
                {x.code}
              </button>
            ))}
            <button type="button" className={styles.button} onClick={() => setPhase("touch")}>
              {T.again}
            </button>
          </div>
        )}
        {phase === "aligned" && tree && (
          <div className={styles.arTree} data-testid="orchard-ar-focus">
            <strong>{tree.code}</strong> <span>{t.portal.classes[tree.state]}</span>
            {crown?.heightM && <span>{T.height(formatMeasure(crown.heightM.value, "m"))}</span>}
            {crown?.diameterM && <span>{T.crown(formatMeasure(crown.diameterM.value, "m"))}</span>}
            {link && (
              <Link href={link.href} className={styles.link}>
                {link.label}
              </Link>
            )}
          </div>
        )}
        {touches.length > 0 && (
          <button type="button" className={styles.button} onClick={restart}>
            {T.restart}
          </button>
        )}
        <button
          type="button"
          className={styles.button}
          onClick={() => onClose()}
          data-testid="orchard-ar-exit"
        >
          {satelliteText.ar.exit}
        </button>
      </div>
    </div>
  );
}
