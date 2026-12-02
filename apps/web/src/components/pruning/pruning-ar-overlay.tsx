"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { formatNumber } from "@/lib/i18n";
import { pruningText } from "@/lib/i18n/messages/pruning";
import { distance, type AdviceTree } from "@/lib/pruning/advice";
import { alignOnTree } from "@/lib/pruning/align";
import type { Decision, Decisions } from "@/lib/pruning/feedback";
import type { Touch } from "@/lib/world/orchard-ar";
import { branchFacts, branchWhy } from "./branch-facts";
import { PruningAr } from "./pruning-ar";
import styles from "./pruning.module.css";

// The overlay of the pruning AR view (İP22): where to tap, the branch in the
// middle of the view, the answers and small corrections of the placement.

export type ArMode = "free" | "pair";
type Phase = "intro" | "starting" | "touch" | "placed" | "error";

const T = pruningText.ar;
const SCALES = [1, 0.5, 0.25];
const TURN_FREE = (15 * Math.PI) / 180;
const TURN_PAIR = Math.PI / 180;
const NUDGE_M = 0.05;
const NUDGES = [
  ["←", T.nudge.left, -NUDGE_M, 0],
  ["→", T.nudge.right, NUDGE_M, 0],
  ["↑", T.nudge.far, 0, NUDGE_M],
  ["↓", T.nudge.near, 0, -NUDGE_M],
] as const;

export default function PruningArOverlay({
  mode,
  tree,
  partner,
  trees,
  decisions,
  onAnswer,
  onClose,
}: {
  mode: ArMode;
  tree: AdviceTree;
  partner: AdviceTree | null;
  trees: AdviceTree[];
  decisions: Decisions;
  onAnswer: (id: string, decision: Decision) => void;
  onClose: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const arRef = useRef<PruningAr | null>(null);
  const [phase, setPhase] = useState<Phase>("intro");
  const [surface, setSurface] = useState(false);
  const [first, setFirst] = useState<{ touch: Touch; y: number } | null>(null);
  const [mismatch, setMismatch] = useState(false);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [scale, setScale] = useState(SCALES[0]);

  const all = useMemo(
    () => (mode === "free" ? [tree] : trees).flatMap((x) => x.suggestions),
    [mode, tree, trees],
  );
  const own = tree.suggestions;
  const open = own.filter((s) => !decisions[s.id]);
  const focus = all.find((s) => s.id === focusId) ?? null;

  const onTap = (point: { x: number; y: number; z: number }) => {
    const ar = arRef.current;
    if (!ar || phase !== "touch") return;
    if (mode === "free") {
      ar.place(tree, point, scale);
      ar.update(focusId, decisions);
      setPhase("placed");
      return;
    }
    if (!partner) return;
    const of = (t: AdviceTree): Touch => ({ treeId: t.id, ar: [point.x, point.z], en: t.en });
    if (!first) {
      ar.mark(point);
      setFirst({ touch: of(tree), y: point.y });
      return;
    }
    const result = alignOnTree(first.touch, of(partner));
    if (typeof result === "string") {
      setMismatch(true);
      return;
    }
    ar.mark(point);
    // Each tree on its own ground would need more touches: the work tree's counts.
    ar.align(trees, result, first.y);
    ar.update(focusId, decisions);
    setMismatch(false);
    setPhase("placed");
  };

  const live = useRef({ onTap, onClose });
  useEffect(() => {
    live.current = { onTap, onClose };
  });

  // The camera is asked for on a tap (browsers want one).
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
        const ar = new PruningAr({
          overlay,
          onTap: (p) => alive && live.current.onTap(p),
          onSurface: (found) => alive && setSurface(found),
          onFocus: (id) => alive && setFocusId(id),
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

  useEffect(() => {
    arRef.current?.update(focusId, decisions);
  }, [focusId, decisions]);

  const restart = () => {
    arRef.current?.clear();
    arRef.current?.clearMarks();
    setFirst(null);
    setMismatch(false);
    setFocusId(null);
    setPhase("touch");
  };

  const next = () => {
    const list = open.length ? open : own;
    if (!list.length) return;
    const at = list.findIndex((s) => s.id === focusId);
    const id = list[(at + 1) % list.length].id;
    setFocusId(id);
    arRef.current?.update(id, decisions, true);
  };

  const turn = (sign: number) => {
    const ar = arRef.current;
    if (!ar) return;
    if (mode === "free") ar.turn(sign * TURN_FREE);
    else ar.turn(sign * TURN_PAIR, ar.footOf(tree.id) ?? undefined);
  };

  const nudge = (right: number, away: number) => arRef.current?.nudge(right, away);

  const resize = (value: number) => {
    setScale(value);
    arRef.current?.scale(value);
  };

  const message =
    phase === "intro"
      ? T.intro
      : phase === "starting"
        ? T.starting
        : phase === "error"
          ? T.error
          : phase === "placed"
            ? own.length > 0 && open.length === 0
              ? T.allDone
              : T.look
            : !surface
              ? T.findGround
              : mode === "free"
                ? T.tapTree
                : T.tapFoot(first && partner ? partner.code : tree.code);

  return (
    <div
      ref={rootRef}
      className={styles.overlay}
      role="region"
      aria-label={T.region}
      data-testid="pruning-ar-overlay"
      data-phase={phase}
      data-running={phase === "touch" || phase === "placed"}
    >
      <div className={styles.top}>
        <span className={styles.badge}>{pruningText.synthetic}</span>
        <p className={styles.note} role={phase === "error" ? "alert" : "status"}>
          {message}
        </p>
        {mismatch && partner && phase === "touch" && (
          <p className={styles.note} role="alert">
            {T.mismatch(formatNumber(distance(tree, partner), 1))}
          </p>
        )}
      </div>
      {phase === "placed" && <span className={styles.cross} aria-hidden="true" />}
      <div className={styles.panel} data-ar-controls>
        {phase === "placed" && focus && (
          <div data-testid="pruning-ar-focus">
            <p>
              <strong>{branchFacts(focus)}</strong>
            </p>
            <p>{branchWhy(focus)}</p>
            <div className={styles.row}>
              {(["cut", "kept"] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  className={styles.small}
                  aria-pressed={decisions[focus.id] === d}
                  onClick={() => onAnswer(focus.id, d)}
                >
                  {pruningText[d]}
                </button>
              ))}
            </div>
          </div>
        )}
        {phase === "placed" && (
          <div className={styles.row}>
            <button type="button" className={styles.small} onClick={next}>
              {T.next}
            </button>
            <button
              type="button"
              className={styles.small}
              aria-label={T.turnLeft}
              onClick={() => turn(1)}
            >
              ↺
            </button>
            <button
              type="button"
              className={styles.small}
              aria-label={T.turnRight}
              onClick={() => turn(-1)}
            >
              ↻
            </button>
            {mode === "free"
              ? SCALES.map((s) => (
                  <button
                    key={s}
                    type="button"
                    className={styles.small}
                    aria-pressed={s === scale}
                    onClick={() => resize(s)}
                  >
                    {T.size(`1:${1 / s}`)}
                  </button>
                ))
              : NUDGES.map(([sign, label, right, away]) => (
                  <button
                    key={sign}
                    type="button"
                    className={styles.small}
                    aria-label={label}
                    onClick={() => nudge(right, away)}
                  >
                    {sign}
                  </button>
                ))}
          </div>
        )}
        <div className={styles.row}>
          {phase === "intro" && (
            <button
              type="button"
              className={styles.small}
              onClick={() => setPhase("starting")}
              data-testid="pruning-ar-start"
            >
              {T.start}
            </button>
          )}
          {(phase === "placed" || first) && (
            <button type="button" className={styles.small} onClick={restart}>
              {T.again}
            </button>
          )}
          <button
            type="button"
            className={styles.small}
            onClick={onClose}
            data-testid="pruning-ar-exit"
          >
            {T.exit}
          </button>
        </div>
      </div>
    </div>
  );
}
