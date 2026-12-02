"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { formatNumber } from "@/lib/i18n";
import { pruningLinkText as T } from "@/lib/i18n/messages/pruning-link";
import { alignOnTree } from "@/lib/pruning/align";
import {
  anchorTree,
  freePair,
  phoneEn,
  pickList,
  reanchor,
  type LinkAdvice,
  type LinkTree,
} from "@/lib/pruning/link";
import type { Alignment, Touch } from "@/lib/world/orchard-ar";
import { LinkAr, type BareTree } from "./link-ar";
import styles from "./pruning.module.css";

// The worker's AR controls (İP22,
// docs/superpowers/specs/2026-12-02-budama-usta-baglantisi-design.md §3): find
// the ground, touch two trees' feet and name them (once), then one touch at
// each tree's foot moves the trees there; the turn and nudge buttons fit the
// marks to the branches by eye. On the demo link the same walk can be tried on
// open ground: two marks stand for a chosen tree's foot and its neighbour's,
// and the parcel's trees stand around them.

type Phase = "choose" | "starting" | "first" | "second" | "aligned" | "error";
type Mode = "real" | "free";
type Point = { x: number; y: number; z: number };

const TURN_RAD = Math.PI / 180;
const NUDGE_M = 0.05;
const GPS_TIMEOUT_MS = 5000;
const NUDGES = [
  ["←", T.ar.nudge.left, -NUDGE_M, 0],
  ["→", T.ar.nudge.right, NUDGE_M, 0],
  ["↑", T.ar.nudge.far, 0, NUDGE_M],
  ["↓", T.ar.nudge.near, 0, -NUDGE_M],
] as const;

// The phone's rough position for the order of the tree list; null when it is
// denied, missing or slow.
function phonePosition(): Promise<{ latitude: number; longitude: number } | null> {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return resolve(null);
    try {
      navigator.geolocation.getCurrentPosition(
        (p) => resolve({ latitude: p.coords.latitude, longitude: p.coords.longitude }),
        () => resolve(null),
        { enableHighAccuracy: true, timeout: GPS_TIMEOUT_MS, maximumAge: 30_000 },
      );
    } catch {
      resolve(null);
    }
  });
}

export default function LinkArOverlay({
  advice,
  bare,
  demo,
  onClose,
}: {
  advice: LinkAdvice;
  // Inventory trees without advice, in the bundle's frame: labels only.
  bare: BareTree[];
  // The demo org's link: the empty-ground trial is offered. Never on a real
  // garden's link.
  demo: boolean;
  onClose: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const arRef = useRef<LinkAr | null>(null);
  const [attempt, setAttempt] = useState(0);
  const offerFree = demo && advice.trees.length >= 2;
  const [mode, setMode] = useState<Mode | null>(offerFree ? null : "real");
  const [phase, setPhase] = useState<Phase>(offerFree ? "choose" : "starting");
  // Empty ground: the tree the first mark stands for.
  const [freeTreeId, setFreeTreeId] = useState<string | null>(null);
  const [surface, setSurface] = useState(false);
  const [phone, setPhone] = useState<[number, number] | null>(null);
  // A touch waiting for its tree to be named.
  const [pending, setPending] = useState<Point | null>(null);
  const [first, setFirst] = useState<{ touch: Touch; y: number } | null>(null);
  const [mismatch, setMismatch] = useState(false);
  const [miss, setMiss] = useState(false);
  const [anchored, setAnchored] = useState<string | null>(null);
  const [focus, setFocus] = useState<string | null>(null);

  const trees = advice.trees;
  const byId = useMemo(() => new Map(trees.map((t) => [t.treeId, t])), [trees]);
  const choices = useMemo(
    () => pickList(trees, phone).filter((t) => t.treeId !== first?.touch.treeId),
    [trees, phone, first],
  );
  const pair = useMemo(
    () => (mode === "free" && freeTreeId ? freePair(trees, freeTreeId) : null),
    [mode, freeTreeId, trees],
  );
  // On open ground the phone's position says nothing: code order.
  const freeChoices = useMemo(() => pickList(trees, null), [trees]);

  useEffect(() => {
    if (mode !== "real") return;
    let live = true;
    void phonePosition().then((c) => live && c && setPhone(phoneEn(advice.origin, c)));
    return () => {
      live = false;
    };
  }, [advice.origin, mode]);

  const onTap = (point: Point) => {
    const ar = arRef.current;
    if (!ar) return;
    if ((phase === "first" || phase === "second") && mode === "free") {
      // Each mark stands for a known tree: the chosen one, then its neighbour.
      if (pair) touchTree(phase === "first" ? pair.own : pair.other, point);
      return;
    }
    if (phase === "first" || phase === "second") {
      // Named first; a touch while the list is open moves the touch.
      setPending(point);
      setMismatch(false);
      return;
    }
    if (phase !== "aligned") return;
    const a = ar.alignment();
    const hit = anchorTree(trees, a, [point.x, point.z]);
    if (!hit) {
      setMiss(true);
      return;
    }
    ar.move(reanchor(a, hit.footEn, [point.x, point.z]), point.y, hit.treeId);
    setAnchored(hit.treeId);
    setMiss(false);
  };

  const name = (tree: LinkTree) => {
    const point = pending;
    if (!point) return;
    setPending(null);
    touchTree(tree, point);
  };

  // A touch at a tree's foot (real) or a mark standing for it (open ground);
  // the second one aligns the parcel.
  const touchTree = (tree: LinkTree, point: Point) => {
    const ar = arRef.current;
    if (!ar) return;
    const touch: Touch = { treeId: tree.treeId, ar: [point.x, point.z], en: tree.footEn };
    if (phase === "first") {
      ar.mark(point);
      setFirst({ touch, y: point.y });
      setMismatch(false);
      setPhase("second");
      return;
    }
    if (!first) return;
    const result = alignOnTree(first.touch, touch);
    if (typeof result === "string") {
      restart(true);
      return;
    }
    ar.mark(point);
    place(ar, result, first, { treeId: tree.treeId, y: point.y });
  };

  const place = (
    ar: LinkAr,
    a: Alignment,
    own: { touch: Touch; y: number },
    other: { treeId: string; y: number },
  ) => {
    ar.show(trees, a, own.y, bare);
    // Each touched tree on the ground touched at its foot; the work tree's
    // height is also where the others stand until touched.
    ar.move(a, other.y, other.treeId);
    ar.move(a, own.y, own.touch.treeId);
    setAnchored(own.touch.treeId);
    setMismatch(false);
    setMiss(false);
    setPhase("aligned");
  };

  // After a wrong pair the open-ground trial keeps its tree; "Yeniden hizala"
  // lets the worker choose again.
  const restart = (wrongPair = false) => {
    if (!wrongPair) setFreeTreeId(null);
    arRef.current?.clear();
    arRef.current?.clearMarks();
    setFirst(null);
    setPending(null);
    setAnchored(null);
    setFocus(null);
    setMiss(false);
    setMismatch(wrongPair);
    setPhase("first");
  };

  const live = useRef({ onTap, onClose });
  useEffect(() => {
    live.current = { onTap, onClose };
  });

  // The camera starts once the way is chosen (at once on a real link).
  const started = phase !== "choose";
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
        const ar = new LinkAr({
          overlay,
          onTap: (p) => alive && live.current.onTap(p),
          onSurface: (found) => alive && setSurface(found),
          onFocusTree: (id) => alive && setFocus(id),
          onEnd: () => alive && live.current.onClose(),
        });
        arRef.current = ar;
        await ar.start();
        if (alive) setPhase("first");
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
  }, [attempt, started]);

  const retry = () => {
    setFirst(null);
    setPending(null);
    setPhase("starting");
    setAttempt((n) => n + 1);
  };

  const turn = (sign: number) => {
    const ar = arRef.current;
    if (!ar) return;
    ar.turn(sign * TURN_RAD, (anchored && ar.footOf(anchored)) || undefined);
  };

  const nudge = (right: number, away: number) => arRef.current?.nudge(right, away);

  // A new tree in the middle of the view that has not been touched yet.
  const remind = phase === "aligned" && !!focus && focus !== anchored && byId.has(focus);
  const touching = phase === "first" || phase === "second";
  const picking = touching && mode === "free" && !pair;

  const choose = (m: Mode) => {
    setMode(m);
    setPhase("starting");
  };

  const message =
    phase === "choose"
      ? T.ar.choose
      : phase === "starting"
        ? T.ar.starting
        : phase === "error"
          ? T.ar.error
          : picking
            ? T.ar.freePick
            : !surface && phase !== "aligned"
              ? T.ar.findGround
              : pending
                ? T.ar.whichTree
                : phase === "first"
                  ? pair
                    ? T.freeFirst(pair.own.code)
                    : T.touchFirst
                  : phase === "second"
                    ? pair
                      ? T.freeSecond(pair.other.code, formatNumber(pair.spacingM, 1))
                      : T.touchSecond
                    : T.ar.look;

  return (
    <div
      ref={rootRef}
      className={styles.overlay}
      role="region"
      aria-label={T.ar.region}
      data-testid="pruning-link-ar"
      data-phase={phase}
      data-mode={mode ?? undefined}
      data-running={phase !== "choose" && phase !== "starting" && phase !== "error"}
    >
      <div className={styles.top}>
        <p className={styles.note} role={phase === "error" ? "alert" : "status"}>
          {message}
        </p>
        {mismatch && phase === "first" && (
          <p className={styles.note} role="alert">
            {T.mismatch}
          </p>
        )}
        {remind && !miss && (
          <p className={styles.note} role="status" data-testid="pruning-link-remind">
            {T.touchThis}
          </p>
        )}
      </div>
      {phase === "aligned" && <span className={styles.cross} aria-hidden="true" />}
      <div className={styles.panel} data-ar-controls>
        {phase === "choose" && (
          <>
            <p>{T.ar.emptyGroundHint}</p>
            <div className={styles.row}>
              <button type="button" className={styles.small} onClick={() => choose("real")}>
                {T.ar.realTrees}
              </button>
              <button
                type="button"
                className={styles.small}
                onClick={() => choose("free")}
                data-testid="pruning-link-free"
              >
                {T.ar.emptyGround}
              </button>
            </div>
          </>
        )}
        {picking && (
          <div className={styles.pick} role="group" aria-label={T.ar.freePick}>
            {freeChoices.map((t) => (
              <button
                key={t.treeId}
                type="button"
                className={styles.small}
                onClick={() => setFreeTreeId(t.treeId)}
              >
                {t.code}
              </button>
            ))}
          </div>
        )}
        {pending && touching && (
          <div className={styles.pick} role="group" aria-label={T.ar.whichTree}>
            {choices.map((t) => (
              <button key={t.treeId} type="button" className={styles.small} onClick={() => name(t)}>
                {t.code}
              </button>
            ))}
          </div>
        )}
        {miss && phase === "aligned" && (
          <div className={styles.row}>
            <p role="alert">{T.noTreeNear}</p>
          </div>
        )}
        {phase === "aligned" && (
          <div className={styles.row}>
            <button
              type="button"
              className={styles.small}
              aria-label={T.ar.turnLeft}
              onClick={() => turn(1)}
            >
              ↺
            </button>
            <button
              type="button"
              className={styles.small}
              aria-label={T.ar.turnRight}
              onClick={() => turn(-1)}
            >
              ↻
            </button>
            {NUDGES.map(([sign, label, right, away]) => (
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
          {pending && (
            <button type="button" className={styles.small} onClick={() => setPending(null)}>
              {T.ar.cancel}
            </button>
          )}
          {(phase === "aligned" || first || (touching && pair)) && (
            <button type="button" className={styles.small} onClick={() => restart()}>
              {T.realign}
            </button>
          )}
          {phase === "error" && (
            <button type="button" className={styles.small} onClick={retry}>
              {T.ar.retry}
            </button>
          )}
          <button
            type="button"
            className={styles.small}
            onClick={onClose}
            data-testid="pruning-link-ar-exit"
          >
            {T.ar.exit}
          </button>
        </div>
      </div>
    </div>
  );
}
