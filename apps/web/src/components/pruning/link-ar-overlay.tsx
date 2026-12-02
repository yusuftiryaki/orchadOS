"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { formatNumber } from "@/lib/i18n";
import { pruningLinkText as T } from "@/lib/i18n/messages/pruning-link";
import {
  alignTwo,
  anchorTree,
  freePair,
  offersEmptyGround,
  phoneEn,
  pickList,
  reanchor,
  type LinkAdvice,
  type LinkTree,
} from "@/lib/pruning/link";
import type { Alignment, Touch } from "@/lib/world/orchard-ar";
import { LinkAr, type BareTree } from "./link-ar";
import { phonePosition, type PhonePosition } from "./phone-position";
import styles from "./pruning.module.css";

// The worker's AR controls (İP22,
// docs/superpowers/specs/2026-12-02-budama-usta-baglantisi-design.md §3): find
// the ground, touch two trees' feet and name them (once), then one touch at
// each tree's foot moves the trees there; the turn and nudge buttons fit the
// marks to the branches by eye. On the demo link the same walk can be tried on
// open ground: two marks stand for a chosen tree's foot and its neighbour's,
// and the parcel's trees stand around them.
//
// The camera is asked for inside a tap handler (browsers want a user
// activation): the start button on a real link, the choice of way on the demo
// link, and "Yeniden dene".

type Phase = "choose" | "intro" | "starting" | "first" | "second" | "aligned" | "error";
type Mode = "real" | "free";
type Point = { x: number; y: number; z: number };

const TURN_RAD = Math.PI / 180;
const NUDGE_M = 0.05;
const NUDGES = [
  ["←", T.ar.nudge.left, -NUDGE_M, 0],
  ["→", T.ar.nudge.right, NUDGE_M, 0],
  ["↑", T.ar.nudge.far, 0, NUDGE_M],
  ["↓", T.ar.nudge.near, 0, -NUDGE_M],
] as const;

export default function LinkArOverlay({
  advice,
  bare,
  demo,
  position = null,
  onClose,
}: {
  advice: LinkAdvice;
  // Inventory trees without advice, in the bundle's frame: labels only.
  bare: BareTree[];
  // The demo org's link: the empty-ground trial is offered. Never on a real
  // garden's link.
  demo: boolean;
  // The phone's position, asked for on the "Kamerada aç" tap of a real link.
  position?: Promise<PhonePosition | null> | null;
  onClose: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const arRef = useRef<LinkAr | null>(null);
  // Bumped per camera start; a callback of an older start is ignored.
  const run = useRef(0);
  const offerFree = offersEmptyGround(demo, advice);
  const [mode, setMode] = useState<Mode | null>(offerFree ? null : "real");
  const [phase, setPhase] = useState<Phase>(offerFree ? "choose" : "intro");
  // Empty ground: the tree the first mark stands for.
  const [freeTreeId, setFreeTreeId] = useState<string | null>(null);
  const [surface, setSurface] = useState(false);
  const [phone, setPhone] = useState<[number, number] | null>(null);
  // A touch waiting for its tree to be named.
  const [pending, setPending] = useState<Point | null>(null);
  // The list's order while it is open: a late position must not move a
  // button under the worker's finger.
  const [pickOrder, setPickOrder] = useState<LinkTree[] | null>(null);
  const [first, setFirst] = useState<{ touch: Touch; y: number } | null>(null);
  const [mismatch, setMismatch] = useState(false);
  const [miss, setMiss] = useState(false);
  const [anchored, setAnchored] = useState<string | null>(null);
  const [focus, setFocus] = useState<string | null>(null);

  const trees = advice.trees;
  const byId = useMemo(() => new Map(trees.map((t) => [t.treeId, t])), [trees]);
  const choices = () => pickList(trees, phone).filter((t) => t.treeId !== first?.touch.treeId);
  const pair = useMemo(
    () => (mode === "free" && freeTreeId ? freePair(trees, freeTreeId) : null),
    [mode, freeTreeId, trees],
  );
  // On open ground the phone's position says nothing: code order.
  const freeChoices = useMemo(() => pickList(trees, null), [trees]);

  const mounted = useRef(true);
  const locate = (asked: Promise<PhonePosition | null>) =>
    void asked.then((c) => mounted.current && c && setPhone(phoneEn(advice.origin, c)));

  // A real link's position was asked for on the parent's tap.
  useEffect(() => {
    mounted.current = true;
    if (position) locate(position);
    return () => {
      mounted.current = false;
    };
    // Once per overlay: the promise is made on the tap that opened it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
      setPickOrder((order) => order ?? choices());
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
    setPickOrder(null);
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
    const result = alignTwo(first.touch, touch);
    if (typeof result === "string") {
      restart(true);
      return;
    }
    ar.mark(point);
    place(ar, result, first, { touch, y: point.y });
  };

  // The worker stands at the second tree: the parcel is pinned there (the
  // alignment fits the first exactly), and it is the anchored tree.
  const place = (
    ar: LinkAr,
    aligned: { atFirst: Alignment; atSecond: Alignment },
    own: { touch: Touch; y: number },
    other: { touch: Touch; y: number },
  ) => {
    // Each touched tree on the ground touched at its foot; the latest touch's
    // height is where the others stand until touched.
    ar.show(trees, aligned.atFirst, own.y, bare);
    ar.move(aligned.atFirst, own.y, own.touch.treeId);
    ar.move(aligned.atSecond, other.y, other.touch.treeId);
    setAnchored(other.touch.treeId);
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
    setPickOrder(null);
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

  // A tap on a control must not count as a touch of the ground; the camera
  // stops with the overlay.
  useEffect(() => {
    const controls = rootRef.current?.querySelector("[data-ar-controls]");
    const keep = (event: Event) => event.preventDefault();
    controls?.addEventListener("beforexrselect", keep);
    return () => {
      controls?.removeEventListener("beforexrselect", keep);
      run.current += 1;
      arRef.current?.stop();
      arRef.current = null;
    };
  }, []);

  // Called from a tap handler only: requestSession runs synchronously in it,
  // while the tap's user activation holds.
  const startCamera = () => {
    const overlay = rootRef.current;
    if (!overlay) return;
    arRef.current?.stop();
    arRef.current = null;
    const id = ++run.current;
    const alive = () => run.current === id;
    setFirst(null);
    setPending(null);
    setPickOrder(null);
    setPhase("starting");
    try {
      const ar = new LinkAr({
        overlay,
        onTap: (p) => alive() && live.current.onTap(p),
        onSurface: (found) => alive() && setSurface(found),
        onFocusTree: (treeId) => alive() && setFocus(treeId),
        onEnd: () => alive() && live.current.onClose(),
      });
      arRef.current = ar;
      ar.start().then(
        () => alive() && setPhase("first"),
        () => {
          if (!alive()) return;
          arRef.current = null;
          setPhase("error");
        },
      );
    } catch {
      arRef.current = null;
      setPhase("error");
    }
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
    startCamera();
    // The position orders the tree list at real trees; asked on this tap.
    if (m === "real") locate(phonePosition());
  };

  const message =
    phase === "choose"
      ? T.ar.choose
      : phase === "intro"
        ? T.ar.intro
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
      data-running={
        phase !== "choose" && phase !== "intro" && phase !== "starting" && phase !== "error"
      }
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
            {(pickOrder ?? []).map((t) => (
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
            <button
              type="button"
              className={styles.small}
              onClick={() => {
                setPending(null);
                setPickOrder(null);
              }}
            >
              {T.ar.cancel}
            </button>
          )}
          {(phase === "aligned" || first || (touching && pair)) && (
            <button type="button" className={styles.small} onClick={() => restart()}>
              {T.realign}
            </button>
          )}
          {phase === "intro" && (
            <button
              type="button"
              className={styles.small}
              onClick={startCamera}
              data-testid="pruning-link-ar-start"
            >
              {T.ar.start}
            </button>
          )}
          {phase === "error" && (
            <button type="button" className={styles.small} onClick={startCamera}>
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
