"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type CSSProperties,
  type ReactNode,
} from "react";
import { formatMeasure, t } from "@/lib/i18n";
import type { Position } from "@/lib/map/geo";
import { prefersReducedMotion } from "@/lib/map/motion";
import { sliceText } from "@/lib/world/slice-text";
import type { MarkerState } from "@/lib/map/tree-style";
import { crownGuide, type CrownMeasure, type CrownValues } from "@/lib/portal/crown-guide";
import type { WorldCloud } from "@/lib/world/format";
import { changeSpan, localFrame, overviewStart, toEN, type LocalFrame } from "@/lib/world/geometry";
import { loadWorldCloud } from "@/lib/world/stream";
import { winterSummary, type TreeWinter, type WinterSummary } from "@/lib/world/skeleton";
import { growthOf, worldVisits, type Growth, type WorldVisit } from "@/lib/world/visits";
import { compassPoint, type CompassPoint } from "@/lib/portal/tour-view";
import { satelliteText } from "@/lib/i18n/messages/satellite";
import type { WeedLayer } from "@/lib/satellite/types";
import { worldWeedCells } from "@/lib/satellite/weed";
import { arSupported } from "@/lib/world/ar";
import { NO_INPUT, type WalkInput } from "@/lib/world/walk";
import { SLICE_STEP_M, treesWithPoints, type SliceKind } from "@/lib/world/tree-focus";
import {
  WorldScene,
  type ColorMode,
  type Navigation,
  type SceneTree,
  type SceneVisit,
  type SizeFlag,
  type TreeFocusInfo,
} from "./world-scene";
import { WeedLegend } from "./weed-legend";
import { WorldArOverlay } from "./world-ar-overlay";
import { weedShown, WorldReplay } from "./world-replay";
import { replayText, type ReplayAudience } from "@/lib/i18n/messages/replay";
import styles from "./world.module.css";

// The 3D world over the tour viewer (docs/3d-dunya.md): signs and downloads
// the visit's world cloud (a coarse quarter first, then the rest), hands it
// to WorldScene, which starts at the panorama's exact view and turns the
// photo into the cloud. The overlay holds the way back, the visit (another
// visit's cloud dissolves in), the colour modes (growth since the previous
// measurement included), the selected tree's measurements and the labels.
//
// Loaded on demand (tour.tsx imports it dynamically), so three.js's extra
// code reaches only those who open the world.
//
// The staff screens (Faz 3, components/staff/staff-world.tsx) open the same
// world without a panorama (`start` null: straight in the overview), with
// their own signing, tree link and panel rows, and the size class colour mode.
//
// Geçmişi canlandırma (İP24 Faz 2, world-replay.tsx): with `replay` (the
// parcel), a toolbar button docks the map's replay bar under the world and
// the scene plays the hours (setReplay); closing restores it.
//
// The single-tree mode (docs/3d-dunya.md §11): "Yalnız bu ağaç" in the tree
// panel isolates the tree; the panel then holds the turntable, the slice and
// the way back ("Bahçeye dön", or Escape first).

const tw = t.portal.tour.world;
const tm = tw.treeMode;
const tt = t.portal.tour;
const SLICES: SliceKind[] = ["none", "horizontal", "vertical"];
const COLOR_MODES: ColorMode[] = ["photo", "height", "diameter", "growth"];

export interface WorldTree {
  id: string;
  code: string;
  position: Position;
  // Health class of the tree, shown in the panel (the owner's tour).
  state?: MarkerState;
}

export type { WorldVisit };

// A panorama viewpoint of the tour, drawn as a ring in the world.
export interface WorldViewpoint {
  id: string;
  position: Position;
}

// Where the world was left for: a panorama of a visit, looking along azimuth.
export interface WorldExitTarget {
  visitId: string;
  panoramaId: string;
  azimuthDeg: number;
}

export interface SignedWorld {
  url: string | null;
  // A demo session reached its image cap.
  capped: boolean;
}

export interface WorldStartView {
  // Panorama the visitor stands in, and how they look (yaw from its centre
  // column, pitch, vertical field of view).
  position: Position;
  headingDeg: number;
  yawDeg: number;
  pitchDeg: number;
  fovDeg: number;
  // The image on screen, drawn as the first frame of the transition.
  photoUrl: string | null;
}

type Status = "loading" | "error" | "capped" | "entering" | "world" | "exiting";

export default function WorldView({
  visits,
  visitId,
  start,
  cameraHeightM,
  trees,
  sign,
  treeLink,
  treeExtra,
  sizeFlags,
  focusTreeId = null,
  focusTreeMode = false,
  backLabel = tw.back,
  hint = tw.hint,
  viewpoints,
  weed = null,
  weedInitially = false,
  enterAbove = false,
  covered = false,
  replay = null,
  onReady,
  onVisitChange,
  onExit,
}: {
  // Every visit with crown values or a cloud, newest first.
  visits: WorldVisit[];
  // The visit of the panorama on screen (it has a cloud).
  visitId: string;
  // Null: no panorama, the world opens in the overview (staff).
  start: WorldStartView | null;
  cameraHeightM: number;
  trees: WorldTree[];
  // Signed URL of a visit's cloud.
  sign: (assetId: string) => Promise<SignedWorld>;
  // The selected tree's link (tree card, expert review) in the visit the
  // world shows (the picker switches it), if any.
  treeLink?: (treeId: string, visitId: string) => { href: string; label: string } | null;
  // Extra rows and actions of the selected tree's panel (staff).
  treeExtra?: (treeId: string) => ReactNode;
  // Staff: tree id -> how its size class suggestion compares with the
  // recorded class; offers the size class colour mode.
  sizeFlags?: Record<string, SizeFlag>;
  // Selected and flown to once the world is open.
  focusTreeId?: string | null;
  // The focus tree opens in the single-tree mode instead (a tree's 3D,
  // "Bahçede gör"; docs/3d-dunya.md §12), when the cloud has its points.
  focusTreeMode?: boolean;
  backLabel?: string;
  hint?: string;
  // The tour: visit id -> its panorama viewpoints; a ring flies down into one.
  viewpoints?: Record<string, WorldViewpoint[]>;
  // The satellite weed layer (İP21; demo parcels), and whether it starts on.
  weed?: WeedLayer | null;
  weedInitially?: boolean;
  // Opens in the overview (the descent from the map ended above the orchard).
  enterAbove?: boolean;
  // Something lies over it (the descent): no focus, no keys until it goes.
  covered?: boolean;
  // The parcel whose past weather can play in the world, and whose copy.
  replay?: { parcelId: string; audience: ReplayAudience } | null;
  // The world is open, or cannot be opened (the note says why).
  onReady?: () => void;
  // The visit on screen changed (staff: the LiDAR registration band).
  onVisitChange?: (visitId: string) => void;
  // With a target when a viewpoint was picked (the tour opens that panorama).
  onExit: (target?: WorldExitTarget) => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<WorldScene | null>(null);
  const frameRef = useRef<LocalFrame | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const [mode, setMode] = useState<ColorMode>("photo");
  const [selected, setSelected] = useState<string | null>(null);
  // Fullscreen of the tour viewer's element (the world lies in it, over the
  // panorama and its toolbar): the world's own button, as the panorama's.
  // Client only (the tour loads this component without SSR); a fullscreen
  // already on is the tour viewer's (the panorama's button).
  const [fullscreen, setFullscreen] = useState(
    () => typeof document !== "undefined" && !!document.fullscreenElement,
  );
  // The how-to caption covers a corner of the world: it can be closed (a
  // "?" brings it back), remembered for the browser session.
  const [helpOpen, setHelpOpen] = useState(() => readHelpOpen());
  const showHelp = useCallback((open: boolean) => {
    setHelpOpen(open);
    // The close button goes away with the caption: the keys must still walk.
    if (!open) rootRef.current?.focus({ preventScroll: true });
    try {
      sessionStorage.setItem(HELP_KEY, open ? "open" : "closed");
    } catch {
      // Storage blocked: the choice lasts while the world is open.
    }
  }, []);
  const [canFullscreen] = useState(
    () => typeof document !== "undefined" && !!document.fullscreenEnabled,
  );
  // The visit on screen and the one whose cloud is on its way.
  const [shown, setShown] = useState(visitId);
  const [pending, setPending] = useState<string | null>(null);
  // Winter scans: their skeleton and cuts (known once the whole cloud is in).
  const [winter, setWinter] = useState<Record<string, WinterSummary>>({});
  const [skeletonOn, setSkeletonOn] = useState(true);
  const [weedOn, setWeedOn] = useState(weedInitially);
  // Table-top AR (İP21): offered where the browser has it, with the cloud on screen.
  const [arReady, setArReady] = useState(false);
  const [arCloud, setArCloud] = useState<WorldCloud | null>(null);
  // The replay bar is open, and its height (the bottom corners move above it).
  const [replayOpen, setReplayOpen] = useState(false);
  const [replayH, setReplayH] = useState(0);
  // Where the replay's sun stands: the cloud's origin.
  const [origin, setOrigin] = useState<{ lat: number; lon: number } | null>(null);
  const replayButtonRef = useRef<HTMLButtonElement>(null);
  const replayTarget = useCallback(() => sceneRef.current, []);
  const closeReplay = useCallback(() => {
    setReplayOpen(false);
    // Back to the button that opened it (after it renders again).
    window.setTimeout(() => replayButtonRef.current?.focus({ preventScroll: true }), 0);
  }, []);
  const cloudsRef = useRef(new Map<string, WorldCloud>());
  // The single-tree mode: the tree, the turntable, the slice, the slider
  // ranges, and per visit the trees its cloud has points of.
  const [treeMode, setTreeMode] = useState<string | null>(null);
  const [turning, setTurning] = useState(false);
  const [slice, setSlice] = useState<{ kind: SliceKind; value: number }>({
    kind: "none",
    value: 0,
  });
  const [focusInfo, setFocusInfo] = useState<TreeFocusInfo | null>(null);
  const [pointTrees, setPointTrees] = useState<Record<string, Set<string>>>({});
  const turntableRef = useRef<HTMLButtonElement>(null);
  const treeModeButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    let live = true;
    void arSupported().then((ok) => live && setArReady(ok));
    return () => {
      live = false;
    };
  }, []);
  // The opening view, data and callbacks are read once, when the scene is built.
  const startRef = useRef({
    start,
    cameraHeightM,
    trees,
    visits,
    onExit,
    sign,
    sizeFlags,
    enterAbove,
    onVisitChange,
  });
  useEffect(() => {
    startRef.current.onExit = onExit;
    startRef.current.sign = sign;
    startRef.current.onVisitChange = onVisitChange;
  });
  useEffect(() => {
    startRef.current.onVisitChange?.(shown);
  }, [shown]);
  const readyRef = useRef(onReady);
  useEffect(() => {
    readyRef.current = onReady;
  });
  useEffect(() => {
    if (status === "world" || status === "error" || status === "capped") readyRef.current?.();
  }, [status]);
  const focusRef = useRef(focusTreeId);
  const focusModeRef = useRef(focusTreeMode);
  // enterTreeMode, for the scene's onEntered (built before it).
  const enterTreeModeRef = useRef<(treeId: string) => boolean>(() => false);
  // Overview or walk, and what the keys and the direction pad ask for.
  const [nav, setNav] = useState<Navigation>("orbit");
  // Where the view looks (8 points, for the compass's name); the needle
  // itself is turned by the scene every frame.
  const [facing, setFacing] = useState<CompassPoint>("N");
  const needleRef = useRef<HTMLSpanElement>(null);
  const keysRef = useRef(new Set<string>());
  const padRef = useRef<Partial<WalkInput>>({});
  const shownRef = useRef(visitId);

  useEffect(() => {
    if (!covered) rootRef.current?.focus({ preventScroll: true });
  }, [covered]);

  // A visit's cloud: signed, downloaded coarse then whole, given to the scene.
  const loadVisit = useCallback(
    async (id: string, signal: AbortSignal, onCloud: (cloud: WorldCloud) => void) => {
      const visit = startRef.current.visits.find((v) => v.id === id);
      if (!visit?.assetId) throw new Error("no cloud");
      const signed = await startRef.current.sign(visit.assetId);
      if (signal.aborted) return;
      if (!signed.url) {
        throw new SignError(signed.capped);
      }
      const whole = await loadWorldCloud(signed.url, {
        signal,
        onCoarse: (c) => !signal.aborted && onCloud(c),
      });
      if (signal.aborted) return;
      onCloud(whole);
      const summary = winterSummary(whole);
      if (summary) setWinter((w) => ({ ...w, [id]: summary }));
    },
    [],
  );

  const sceneVisit = useCallback((id: string, cloud: WorldCloud): SceneVisit => {
    cloudsRef.current.set(id, cloud);
    const withPoints = treesWithPoints(cloud.tree, cloud.count, cloud.treeIds);
    setPointTrees((p) => ({ ...p, [id]: withPoints }));
    const { trees: list, visits: all, sizeFlags: flags } = startRef.current;
    return { key: id, cloud, trees: sceneTrees(frameRef.current!, list, all, id, flags) };
  }, []);

  // The panorama's visit: the scene is built on its first (coarse) cloud.
  useEffect(() => {
    const abort = new AbortController();
    abortRef.current = abort;
    loadVisit(visitId, abort.signal, (cloud) => {
      const scene = sceneRef.current;
      if (scene) {
        scene.setVisit(sceneVisit(visitId, cloud));
        return;
      }
      if (!stageRef.current || !labelsRef.current) return;
      const { start: view, cameraHeightM: height } = startRef.current;
      const frame = localFrame(cloud.header.origin_lat, cloud.header.origin_lon);
      frameRef.current = frame;
      setOrigin({ lat: frame.lat0, lon: frame.lon0 });
      // Without a panorama: the middle of the cloud's southern edge.
      const overview = view ? null : overviewStart(cloud.enu, cloud.count);
      if (!view && !overview) throw new Error("empty cloud");
      sceneRef.current = new WorldScene({
        container: stageRef.current,
        labels: labelsRef.current,
        visit: sceneVisit(visitId, cloud),
        frame,
        photoUrl: view?.photoUrl ?? null,
        eyeEN: view ? toEN(frame, view.position) : overview!.eyeEN,
        headingDeg: view?.headingDeg ?? overview!.headingDeg,
        yawDeg: view?.yawDeg ?? 0,
        pitchDeg: view?.pitchDeg ?? 0,
        fovDeg: view?.fovDeg ?? 60,
        cameraHeightM: height,
        reducedMotion: prefersReducedMotion(),
        startOverview: !view,
        enterAbove: startRef.current.enterAbove,
        labelText,
        onSelect: setSelected,
        onViewpoint: (id) => descendRef.current(id),
        onNavigation: setNav,
        compass: () => needleRef.current,
        onHeading: (azimuth) => setFacing(compassPoint(azimuth)),
        onTurntable: setTurning,
        onTreeFocus: setFocusInfo,
        onEntered: () => {
          setStatus("world");
          const focus = focusRef.current;
          if (focus && sceneRef.current) {
            setSelected(focus);
            if (!(focusModeRef.current && enterTreeModeRef.current(focus))) {
              sceneRef.current.flyTo(focus);
            }
          }
        },
      });
      setStatus("entering");
    }).catch((error) => {
      if (abort.signal.aborted) return;
      setStatus(error instanceof SignError && error.capped ? "capped" : "error");
    });
    return () => {
      abort.abort();
      sceneRef.current?.dispose();
      sceneRef.current = null;
      // A new scene starts without the replay (it must not reopen by itself
      // and take the focus), and outside the single-tree mode.
      setReplayOpen(false);
      setTreeMode(null);
    };
  }, [visitId, loadVisit, sceneVisit]);

  // Another visit: its cloud dissolves in (downloaded the first time).
  const changeVisit = useCallback(
    (id: string) => {
      const scene = sceneRef.current;
      if (!scene || id === shown) return;
      setShown(id);
      if (scene.hasVisit(id)) {
        scene.showVisit(id);
        return;
      }
      setPending(id);
      const signal = abortRef.current!.signal;
      let first = true;
      loadVisit(id, signal, (cloud) => {
        scene.setVisit(sceneVisit(id, cloud));
        if (first) {
          first = false;
          scene.showVisit(id);
        }
      })
        .then(() => setPending((p) => (p === id ? null : p)))
        .catch(() => {
          if (signal.aborted) return;
          setPending(null);
          setShown(scene.visitKey);
        });
    },
    [shown, loadVisit, sceneVisit],
  );

  useEffect(() => {
    sceneRef.current?.select(selected);
  }, [selected, status]);

  // After every render of the overlay (bar, panel, pad, compass): the scene
  // measures the areas its labels avoid again and turns the compass needle.
  useEffect(() => {
    sceneRef.current?.refresh();
  });

  // Flies down into a panorama viewpoint; the tour goes on there.
  const descend = useCallback((viewpointId: string) => {
    const scene = sceneRef.current;
    if (!scene) return;
    const visit = shownRef.current;
    setSelected(null);
    setTreeMode(null);
    setStatus("exiting");
    scene.descend(viewpointId, (azimuthDeg) =>
      startRef.current.onExit({ visitId: visit, panoramaId: viewpointId, azimuthDeg }),
    );
  }, []);
  const descendRef = useRef(descend);

  // The rings of the visit on screen.
  useEffect(() => {
    shownRef.current = shown;
    const scene = sceneRef.current;
    const frame = frameRef.current;
    if (!scene || !frame || !viewpoints) return;
    scene.setViewpoints(
      (viewpoints[shown] ?? []).map((v) => ({ id: v.id, en: toEN(frame, v.position) })),
    );
  }, [shown, status, viewpoints]);
  const hasViewpoints = (viewpoints?.[shown]?.length ?? 0) > 0;

  // Keys and the direction pad drive the walk.
  const pushWalkInput = useCallback(() => {
    const k = keysRef.current;
    const pad = padRef.current;
    const axis = (plus: boolean, minus: boolean) => (plus ? 1 : 0) - (minus ? 1 : 0);
    const input: WalkInput = {
      forward:
        axis(k.has("w") || k.has("arrowup"), k.has("s") || k.has("arrowdown")) + (pad.forward ?? 0),
      strafe: axis(k.has("d"), k.has("a")),
      turn: axis(k.has("arrowright"), k.has("arrowleft")) + (pad.turn ?? 0),
      run: k.has("shift"),
    };
    sceneRef.current?.setWalkInput(input);
  }, []);

  const toggleNav = useCallback(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    const next: Navigation = nav === "walk" ? "orbit" : "walk";
    keysRef.current.clear();
    padRef.current = {};
    scene.setWalkInput(NO_INPUT);
    // The scene may refuse (a flight, the single-tree mode): React follows it.
    if (scene.setNavigation(next)) setNav(next);
  }, [nav]);

  // Letting go of the keys elsewhere (the window losing focus) stops walking.
  useEffect(() => {
    const stop = () => {
      keysRef.current.clear();
      padRef.current = {};
      sceneRef.current?.setWalkInput(NO_INPUT);
    };
    window.addEventListener("blur", stop);
    return () => window.removeEventListener("blur", stop);
  }, []);

  const setPadInput = useCallback(
    (input: Partial<WalkInput>) => {
      padRef.current = input;
      pushWalkInput();
    },
    [pushWalkInput],
  );

  const fullscreenTarget = useCallback(
    () =>
      (rootRef.current?.closest('[data-testid="tour-viewer"]') as HTMLElement | null) ??
      rootRef.current?.parentElement ??
      null,
    [],
  );
  useEffect(() => {
    const sync = () => {
      const el = document.fullscreenElement;
      setFullscreen(!!el && !!rootRef.current && el.contains(rootRef.current));
    };
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
      return;
    }
    void fullscreenTarget()
      ?.requestFullscreen()
      .catch(() => {});
    rootRef.current?.focus({ preventScroll: true });
  }, [fullscreenTarget]);

  const exit = useCallback(() => {
    const scene = sceneRef.current;
    if (!scene || status === "loading" || status === "error" || status === "capped") {
      startRef.current.onExit();
      return;
    }
    setSelected(null);
    setTreeMode(null);
    setStatus("exiting");
    scene.exit(() => startRef.current.onExit());
  }, [status]);

  // The single-tree mode: in (the turntable starts unless motion is to be
  // reduced; walking ends) and out (the tree stays selected).
  const enterTreeMode = useCallback((treeId: string): boolean => {
    const scene = sceneRef.current;
    if (!scene) return false;
    const spin = !prefersReducedMotion();
    keysRef.current.clear();
    padRef.current = {};
    scene.setWalkInput(NO_INPUT);
    if (!scene.enterTreeMode(treeId, spin)) return false;
    setNav("orbit");
    setTreeMode(treeId);
    setTurning(spin);
    setSlice({ kind: "none", value: 0 });
    // The button pressed goes away with the panel's other half: the focus
    // moves to the mode's first control (as closeReplay does).
    window.setTimeout(() => turntableRef.current?.focus({ preventScroll: true }), 0);
    return true;
  }, []);
  useEffect(() => {
    enterTreeModeRef.current = enterTreeMode;
  }, [enterTreeMode]);
  const exitTreeMode = useCallback(() => {
    sceneRef.current?.exitTreeMode();
    setTreeMode(null);
    setTurning(false);
    setSlice({ kind: "none", value: 0 });
    setFocusInfo(null);
    // Back to "Yalnız bu ağaç" (Escape leaves the tree selected).
    window.setTimeout(() => treeModeButtonRef.current?.focus({ preventScroll: true }), 0);
  }, []);
  const toggleTurntable = useCallback(() => {
    const next = !turning;
    sceneRef.current?.setTurntable(next);
    setTurning(next);
  }, [turning]);
  const chooseSlice = useCallback(
    (kind: SliceKind, value?: number) => {
      const scene = sceneRef.current;
      if (!scene) return;
      const range = kind === "none" ? null : focusInfo?.[kind];
      const v = range ? Math.min(range.max, Math.max(range.min, value ?? range.initial)) : 0;
      scene.setSlice(kind, v);
      setSlice({ kind, value: v });
      // A slice stops the turntable.
      if (kind !== "none" && turning) {
        scene.setTurntable(false);
        setTurning(false);
      }
    },
    [focusInfo, turning],
  );

  // Escape: the single-tree mode first, then the selected tree, then the
  // replay, then the world.
  const escape = useCallback(() => {
    if (treeMode) exitTreeMode();
    else if (selected) setSelected(null);
    else if (replayOpen) closeReplay();
    else exit();
  }, [treeMode, exitTreeMode, selected, replayOpen, closeReplay, exit]);

  // A control that disappears (the skeleton box when leaving a winter visit)
  // drops the focus to the page; Escape must still reach the world.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && event.target === document.body && !covered) escape();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [escape, covered]);

  const shownVisit = visits.find((v) => v.id === shown) ?? null;
  const shownWinter = winter[shown] ?? null;
  const choices = useMemo(() => worldVisits(visits), [visits]);
  const growth = useMemo(
    () =>
      new Map(
        trees.flatMap((x) => {
          const g = growthOf(visits, shown, x.id);
          return g ? [[x.id, g] as [string, Growth]] : [];
        }),
      ),
    [trees, visits, shown],
  );
  const modes = [...COLOR_MODES, ...(sizeFlags ? (["sizeClass"] as ColorMode[]) : [])].filter(
    (m) => m !== "growth" || growth.size > 0,
  );
  // Growth mode on a visit without growth shows the photo colours.
  const shownMode: ColorMode = mode === "growth" && growth.size === 0 ? "photo" : mode;

  useEffect(() => {
    sceneRef.current?.setColorMode(shownMode);
  }, [shownMode, status]);

  useEffect(() => {
    sceneRef.current?.setSkeleton(skeletonOn);
  }, [skeletonOn, status, winter]);

  useEffect(() => {
    const frame = frameRef.current;
    // The replay hides the weed estimate; closing it brings it back.
    const shown = weedShown(weedOn, replayOpen);
    if (frame) sceneRef.current?.setWeed(shown ? worldWeedCells(weed, frame) : []);
  }, [weed, weedOn, replayOpen, status]);

  // Staff: a suggestion accepted in the panel recolours its tree.
  useEffect(() => {
    startRef.current.sizeFlags = sizeFlags;
    if (sizeFlags) sceneRef.current?.setSizeFlags(sizeFlags);
  }, [sizeFlags, status]);

  const tree = useMemo(() => trees.find((x) => x.id === selected) ?? null, [trees, selected]);
  const legend = useMemo(() => {
    if (shownMode === "photo" || !shownVisit) return null;
    if (shownMode === "sizeClass") return { text: t.staffWorld.sizeLegend, diverging: null };
    if (shownMode === "growth") {
      const span = changeSpan([...growth.values()].map((g) => g.deltaM));
      return { text: tw.growthLegend(formatMeasure(span, "m", null, 2)), diverging: true };
    }
    const values = Object.values(shownVisit.crowns)
      .map((c) => (shownMode === "height" ? c.heightM : c.diameterM)?.value)
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    if (values.length === 0) return null;
    return {
      text: tw.legend(
        formatMeasure(Math.min(...values), "m"),
        formatMeasure(Math.max(...values), "m"),
      ),
      diverging: false,
    };
  }, [shownMode, shownVisit, growth]);

  // A visit switch can narrow the slider's range: the scene keeps the slice
  // in it (world-scene.ts focusLayer), and so does the slider.
  const sliceRange = slice.kind === "none" ? null : (focusInfo?.[slice.kind] ?? null);
  const sliceValue = sliceRange
    ? Math.min(sliceRange.max, Math.max(sliceRange.min, slice.value))
    : slice.value;

  const busy = status === "loading" || status === "entering" || status === "exiting";
  const link = tree ? (treeLink?.(tree.id, shown) ?? null) : null;

  return (
    <div
      ref={rootRef}
      className={styles.world}
      role="region"
      aria-label={tw.region}
      aria-busy={busy || pending !== null}
      tabIndex={-1}
      inert={covered}
      data-testid="world"
      data-status={status}
      data-visit={shown}
      data-pending={pending ?? ""}
      data-winter={shownWinter ? "true" : "false"}
      data-nav={nav}
      data-replay={replayOpen ? "open" : "closed"}
      data-tree-mode={treeMode ?? undefined}
      style={replayOpen ? ({ "--replay-h": `${replayH}px` } as CSSProperties) : undefined}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          // The tour's own Escape (tree focus) must not see it.
          event.stopPropagation();
          escape();
          return;
        }
        if (nav !== "walk" || status !== "world" || isFormField(event.target)) return;
        const key = event.key.toLowerCase();
        if (!WALK_KEYS.has(key)) return;
        event.preventDefault();
        event.stopPropagation();
        keysRef.current.add(key);
        pushWalkInput();
      }}
      onKeyUp={(event) => {
        const key = event.key.toLowerCase();
        if (!keysRef.current.delete(key)) return;
        pushWalkInput();
      }}
    >
      <div ref={stageRef} className={styles.stage} />
      <div ref={labelsRef} className={styles.labels} data-testid="world-labels" />
      <div className={styles.bar} data-world-chrome>
        <button
          type="button"
          className={styles.button}
          onClick={exit}
          disabled={status === "exiting"}
          data-testid="world-back"
        >
          <span aria-hidden="true">←</span> {backLabel}
        </button>
        {status === "world" && !treeMode && (
          <button
            type="button"
            className={styles.button}
            onClick={toggleNav}
            aria-pressed={nav === "walk"}
            title={nav === "walk" ? tw.overviewHint : tw.walkHint}
            data-testid="world-walk"
          >
            {nav === "walk" ? tw.overview : tw.walk}
          </button>
        )}
        {status === "world" && (
          <button
            type="button"
            className={styles.compass}
            onClick={() => sceneRef.current?.faceNorth()}
            aria-label={t.portal.tour.compassLabel(t.portal.tour.facing[facing])}
            title={t.portal.tour.compassLabel(t.portal.tour.facing[facing])}
            data-testid="world-compass"
            data-facing={facing}
          >
            <span ref={needleRef} aria-hidden="true" className={styles.needle}>
              <svg viewBox="0 0 24 24" width="30" height="30">
                <path d="M12 2 16 12H8z" className={styles.needleNorth} />
                <path d="M12 22 16 12H8z" className={styles.needleSouth} />
              </svg>
            </span>
          </button>
        )}
        {status === "world" && hasViewpoints && !treeMode && (
          <button
            type="button"
            className={styles.button}
            onClick={() => {
              const id = sceneRef.current?.nearestViewpointId();
              if (id) descend(id);
            }}
            data-testid="world-nearest-panorama"
          >
            {tw.nearestPanorama}
          </button>
        )}
        {canFullscreen && (
          <button
            type="button"
            className={styles.button}
            onClick={toggleFullscreen}
            aria-pressed={fullscreen}
            title={fullscreen ? tw.exitFullscreen : tw.fullscreen}
            aria-label={fullscreen ? tw.exitFullscreen : tw.fullscreen}
            data-testid="world-fullscreen"
          >
            <span aria-hidden="true">{fullscreen ? "⤡" : "⤢"}</span>
          </button>
        )}
        {status === "world" && choices.length > 1 && (
          <label className={styles.mode}>
            {tw.visit}
            <select
              value={shown}
              onChange={(e) => changeVisit(e.target.value)}
              data-testid="world-visit"
            >
              {choices.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {status === "world" && choices.length === 1 && !start && (
          // Staff: no panorama tells which visit the cloud is from.
          <span className={styles.mode} data-testid="world-visit-label">
            {tw.visit}: {choices[0].label}
          </span>
        )}
        {status === "world" && (
          <label className={styles.mode}>
            {tw.colorMode}
            <select
              value={shownMode}
              onChange={(e) => setMode(e.target.value as ColorMode)}
              data-testid="world-mode"
            >
              {modes.map((m) => (
                <option key={m} value={m}>
                  {m === "sizeClass" ? t.staffWorld.sizeMode : tw.modes[m]}
                </option>
              ))}
            </select>
          </label>
        )}
        {status === "world" && shownWinter && (
          <label className={styles.mode}>
            <input
              type="checkbox"
              checked={skeletonOn}
              onChange={(e) => setSkeletonOn(e.target.checked)}
              data-testid="world-skeleton"
            />
            {tw.skeleton}
          </label>
        )}
        {status === "world" && shownWinter && skeletonOn && (
          <div className={styles.legend} data-testid="world-skeleton-legend">
            <span>
              <span className={styles.swatchWood} aria-hidden="true" /> {tw.skeletonWood}
            </span>
            {shownWinter.pruning && (
              <span>
                <span className={styles.swatchPruned} aria-hidden="true" />{" "}
                {tw.skeletonPruned(shownWinter.cuts)}
              </span>
            )}
          </div>
        )}
        {status === "world" && weed && (
          <label className={styles.mode}>
            <input
              type="checkbox"
              checked={weedOn}
              onChange={(e) => setWeedOn(e.target.checked)}
              // Hidden while the replay is open (above).
              disabled={replayOpen}
              data-testid="world-weed"
            />
            {satelliteText.layer.toggle}
          </label>
        )}
        {status === "world" && replay && (
          <button
            ref={replayButtonRef}
            type="button"
            className={styles.button}
            onClick={() => (replayOpen ? closeReplay() : setReplayOpen(true))}
            aria-pressed={replayOpen}
            data-testid="world-replay-open"
          >
            {replayText.open}
          </button>
        )}
        {status === "world" && arReady && (
          <button
            type="button"
            className={styles.button}
            onClick={() => setArCloud(cloudsRef.current.get(shown) ?? null)}
            title={satelliteText.ar.enterHint}
            data-testid="world-ar"
          >
            {satelliteText.ar.enter}
          </button>
        )}
        {status === "world" && legend && (
          <div className={styles.legend} data-testid="world-legend">
            {legend.diverging === null ? (
              <span>{legend.text}</span>
            ) : (
              <>
                <span
                  className={legend.diverging ? styles.diverging : styles.ramp}
                  aria-hidden="true"
                />
                <span>{legend.text}</span>
                <span>{legend.diverging ? tw.growthNote : tw.unmeasured}</span>
              </>
            )}
          </div>
        )}
      </div>
      {status === "world" && replay && replayOpen && origin && (
        <WorldReplay
          parcelId={replay.parcelId}
          audience={replay.audience}
          place={origin}
          target={replayTarget}
          onClose={closeReplay}
          onHeight={setReplayH}
        />
      )}
      {arCloud && (
        <WorldArOverlay
          cloud={arCloud}
          weed={weedOn ? weed : null}
          onClose={() => setArCloud(null)}
        />
      )}
      {status === "loading" && (
        <p className={styles.status} role="status" data-testid="world-loading">
          {tw.loading}
        </p>
      )}
      {status === "world" && pending && (
        <p className={styles.note} role="status" data-testid="world-loading-visit">
          {tw.loadingVisit}
        </p>
      )}
      {(status === "error" || status === "capped") && (
        <p className={styles.error} role="alert" data-testid="world-error">
          {status === "capped" ? tw.capped : tw.error}
        </p>
      )}
      {status === "world" && tree && (
        <section
          data-world-chrome
          className={styles.panel}
          aria-label={tw.treePanel(tree.code)}
          data-testid="world-tree"
          data-tree-id={tree.id}
        >
          <p className={styles.title} aria-live="polite">
            <strong>{tree.code}</strong> {tree.state && <span>{t.portal.classes[tree.state]}</span>}
          </p>
          {treeMode === tree.id && shownVisit && (
            <p className={styles.treeModeNote} data-testid="world-tree-visit">
              {tm.visitDate(shownVisit.label)}
              {shownWinter && (
                <>
                  {" · "}
                  <span data-testid="world-tree-winter">{tm.winter}</span>
                </>
              )}
            </p>
          )}
          {treeMode === tree.id && pointTrees[shown] && !pointTrees[shown].has(tree.id) && (
            <p className={styles.treeModeNote} role="status" data-testid="world-tree-absent">
              {tm.absent}
            </p>
          )}
          <CrownFacts
            crown={shownVisit?.crowns[tree.id] ?? null}
            growth={growth.get(tree.id) ?? null}
            winter={shownWinter ? (shownWinter.byTree.get(tree.id) ?? null) : undefined}
            pruning={shownWinter?.pruning ?? false}
          />
          {treeExtra?.(tree.id)}
          {treeMode === tree.id ? (
            <>
              <div className={styles.actions}>
                <button
                  ref={turntableRef}
                  type="button"
                  className={styles.button}
                  onClick={toggleTurntable}
                  aria-pressed={turning}
                  data-testid="world-turntable"
                >
                  {tm.turn}
                </button>
                <label className={styles.mode}>
                  {tm.slice}
                  <select
                    value={slice.kind}
                    onChange={(e) => chooseSlice(e.target.value as SliceKind)}
                    data-testid="world-slice"
                  >
                    {SLICES.map((k) => (
                      <option key={k} value={k}>
                        {tm.slices[k]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {sliceRange && (
                <label className={styles.slider}>
                  <span className="sr-only">{tm.sliceValue}</span>
                  <input
                    type="range"
                    min={sliceRange.min}
                    max={sliceRange.max}
                    step={SLICE_STEP_M}
                    value={sliceValue}
                    onChange={(e) => chooseSlice(slice.kind, Number(e.target.value))}
                    aria-valuetext={sliceText(slice.kind, sliceValue)}
                    data-testid="world-slice-value"
                  />
                  <output data-testid="world-slice-text">
                    {sliceText(slice.kind, sliceValue)}
                  </output>
                </label>
              )}
              <div className={styles.actions}>
                <button
                  type="button"
                  className={styles.button}
                  onClick={exitTreeMode}
                  data-testid="world-tree-mode-exit"
                >
                  {tm.exit}
                </button>
                {link && (
                  <Link href={link.href} className={styles.link} data-testid="world-card">
                    {link.label}
                  </Link>
                )}
              </div>
            </>
          ) : (
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.button}
                onClick={() => sceneRef.current?.flyTo(tree.id)}
                data-testid="world-fly"
              >
                {tw.flyTo}
              </button>
              {pointTrees[shown]?.has(tree.id) && !treeMode && (
                <button
                  ref={treeModeButtonRef}
                  type="button"
                  className={styles.button}
                  onClick={() => enterTreeMode(tree.id)}
                  data-testid="world-tree-mode"
                >
                  {tm.enter}
                </button>
              )}
              {link && (
                <Link href={link.href} className={styles.link} data-testid="world-card">
                  {link.label}
                </Link>
              )}
              <button
                type="button"
                className={styles.button}
                onClick={() => setSelected(null)}
                aria-label={tw.close}
                title={tw.close}
              >
                <span aria-hidden="true">×</span>
              </button>
            </div>
          )}
        </section>
      )}
      {status === "world" && weed && weedOn && !tree && !replayOpen && (
        // Bottom left, on its own: in the bar it made the bar tall, and tree
        // labels keep out of the chrome (walking, every label was hidden).
        // Not under the tree panel, which takes the same corner.
        <div className={styles.weedCorner} data-world-chrome>
          <WeedLegend layer={weed} />
        </div>
      )}
      {status === "world" && (nav === "walk" || !tree) && (
        // Bottom right, stacked: the pad above the caption (they never overlap).
        <div className={styles.corner} data-world-chrome>
          {nav === "walk" && (
            <div
              className={styles.pad}
              role="group"
              aria-label={tw.pad.label}
              data-testid="world-pad"
            >
              <PadButton
                className={styles.padUp}
                label={tw.pad.forward}
                symbol="▲"
                input={{ forward: 1 }}
                onInput={setPadInput}
              />
              <PadButton
                className={styles.padLeft}
                label={tw.pad.left}
                symbol="⟲"
                input={{ turn: -1 }}
                onInput={setPadInput}
              />
              <PadButton
                className={styles.padRight}
                label={tw.pad.right}
                symbol="⟳"
                input={{ turn: 1 }}
                onInput={setPadInput}
              />
              <PadButton
                className={styles.padDown}
                label={tw.pad.back}
                symbol="▼"
                input={{ forward: -1 }}
                onInput={setPadInput}
              />
            </div>
          )}
          {/* The replay bar takes the bottom: the caption and its "?" wait. */}
          {!tree && helpOpen && !replayOpen && (
            <div className={styles.caption} data-testid="world-caption">
              <button
                type="button"
                className={styles.captionClose}
                onClick={() => showHelp(false)}
                aria-label={tw.helpClose}
                title={tw.helpClose}
                data-testid="world-help-close"
              >
                <span aria-hidden="true">×</span>
              </button>
              <p>
                {nav === "walk" ? tw.walkCaption : hint} {hasViewpoints && tw.viewpointHint}{" "}
                {tw.caption}
              </p>
            </div>
          )}
          {!tree && !helpOpen && !replayOpen && (
            <button
              type="button"
              className={styles.help}
              onClick={() => showHelp(true)}
              aria-label={tw.help}
              title={tw.help}
              data-testid="world-help"
            >
              <span aria-hidden="true">?</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

const HELP_KEY = "orchados.world.help";

function readHelpOpen(): boolean {
  try {
    return typeof sessionStorage === "undefined" || sessionStorage.getItem(HELP_KEY) !== "closed";
  } catch {
    return true;
  }
}

class SignError extends Error {
  constructor(readonly capped: boolean) {
    super(capped ? "capped" : "not signed");
  }
}

function CrownFacts({
  crown,
  growth,
  winter,
  pruning,
}: {
  crown: CrownValues | null;
  growth: Growth | null;
  // A winter scan's skeleton facts of the tree (undefined: not a winter scan).
  winter?: TreeWinter | null;
  pruning: boolean;
}) {
  const rows = (
    [
      [tt.crownHeight, crown?.heightM ?? null, "m"],
      [tt.crownDiameter, crown?.diameterM ?? null, "m"],
      [tt.crownVolume, crown?.volumeM3 ?? null, "m3"],
      [tw.crownBase, crown?.baseM ?? null, "m"],
    ] as [string, CrownMeasure | null, string][]
  ).filter((r): r is [string, CrownMeasure, string] => r[1] !== null);
  const winterRow =
    winter !== undefined && pruning ? (
      <div data-testid="world-tree-cuts">
        <dt>{tw.cuts}</dt>
        <dd>
          {winter && winter.cuts > 0
            ? tw.cutsValue(winter.cuts, formatMeasure(winter.prunedLengthM, "m"))
            : tw.noCuts}
        </dd>
      </div>
    ) : null;
  if (rows.length === 0 && !winterRow) return <p>{tw.noMeasurements}</p>;
  return (
    <dl className={styles.facts} aria-label={tt.crown} data-testid="world-tree-crown">
      {rows.map(([label, m, unit]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{formatMeasure(m.value, unit, m.uncertainty)}</dd>
        </div>
      ))}
      {winterRow}
      {growth && (
        <div data-testid="world-tree-growth">
          <dt>{tw.growth}</dt>
          <dd>{tw.growthSince(signedMeasure(growth.deltaM), growth.since.label)}</dd>
        </div>
      )}
    </dl>
  );
}

// "+0,32 m", "−0,10 m"; under a centimetre: no change.
function signedMeasure(m: number): string {
  if (Math.abs(m) < 0.005) return tw.noChange;
  const text = formatMeasure(Math.abs(m), "m", null, 2);
  return m > 0 ? `+${text}` : `−${text}`;
}

function sceneTrees(
  frame: LocalFrame,
  trees: WorldTree[],
  visits: WorldVisit[],
  visitId: string,
  sizeFlags: Record<string, SizeFlag> | undefined,
): SceneTree[] {
  const crowns = visits.find((v) => v.id === visitId)?.crowns ?? {};
  return trees.map((tree) => {
    const crown = crowns[tree.id] ?? null;
    return {
      id: tree.id,
      code: tree.code,
      en: toEN(frame, tree.position),
      guide: crownGuide(crown),
      heightM: crown?.heightM?.value ?? null,
      diameterM: crown?.diameterM?.value ?? null,
      growthM: growthOf(visits, visitId, tree.id)?.deltaM ?? null,
      sizeFlag: sizeFlags?.[tree.id] ?? null,
    };
  });
}

function labelText(tree: SceneTree): string {
  return tree.heightM === null ? tree.code : `${tree.code} · ${formatMeasure(tree.heightM, "m")}`;
}

// A direction pad button: walks or turns while held; a keyboard press takes
// one short step.
function PadButton({
  className,
  label,
  symbol,
  input,
  onInput,
}: {
  className: string;
  label: string;
  symbol: string;
  input: Partial<WalkInput>;
  onInput: (input: Partial<WalkInput>) => void;
}) {
  const stop = () => onInput({});
  return (
    <button
      type="button"
      className={className}
      aria-label={label}
      title={label}
      onPointerDown={(event: ReactPointerEvent<HTMLButtonElement>) => {
        event.currentTarget.setPointerCapture?.(event.pointerId);
        onInput(input);
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onClick={(event: ReactMouseEvent<HTMLButtonElement>) => {
        if (event.detail !== 0) return;
        onInput(input);
        window.setTimeout(stop, 300);
      }}
    >
      <span aria-hidden="true">{symbol}</span>
    </button>
  );
}

// Keys the walk listens to (lower case).
const WALK_KEYS = new Set([
  "w",
  "a",
  "s",
  "d",
  "arrowup",
  "arrowdown",
  "arrowleft",
  "arrowright",
  "shift",
]);

function isFormField(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && ["SELECT", "INPUT", "TEXTAREA"].includes(el.tagName);
}
