"use client";

import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  signTourImagesAction,
  signTourWorldAction,
} from "@/app/portal/parsel/[parcelId]/gezi/actions";
import {
  signStaffTourImagesAction,
  signStaffTourWorldAction,
} from "@/lib/portal/staff-tour-actions";
import { DemoNotice } from "@/components/demo/demo-notice";
import { formatDate, formatMeasure, t } from "@/lib/i18n";
import { demoText } from "@/lib/i18n/messages/demo";
import type { Position } from "@/lib/map/geo";
import { MARKER_COLORS } from "@/lib/map/tree-style";
import { adjacentTree } from "@/lib/panorama/zoom";
import {
  crownGuide,
  crownGuideMarkers,
  DEFAULT_CAMERA_HEIGHT_M,
  panoramaGuide,
} from "@/lib/portal/crown-guide";
import type { TourData } from "@/lib/portal/data";
import {
  distanceM,
  nearestPanorama,
  normalize180,
  normalize360,
  sameSpot,
  treeMarkers,
  yawInPanorama,
  type Neighbour,
  type TourPanorama,
} from "@/lib/portal/tour";
import { chevronPolygon, groundTarget, keepHeading, stepTarget } from "@/lib/portal/tour-nav";
import type { SignedTourImages } from "@/lib/portal/tour-sign";
import {
  addSigned,
  assetOfKind,
  chooseImage,
  compassPoint,
  dropStale,
  escapeHtml,
  idsToSign,
  preloadUrls,
  tourNeighbours,
  tourSearch,
  tourMode,
  worldTreeLinkOf,
  markerAction,
  tourStart,
  type ImageKind,
  type SignedImages,
  type TourSection,
} from "@/lib/portal/tour-view";
import { arSupported } from "@/lib/world/ar";
import { PortalMap } from "./portal-map";
import { placeholderPanorama } from "./tour-placeholder";
import { TourTreePanel } from "./tour-tree-panel";
import { TourVisitPicker } from "./tour-visit-picker";
import {
  TOUR_DEFAULT_PITCH,
  TOUR_DEFAULT_ZOOM,
  TourViewer,
  WALK_PITCH_RANGE,
  type TourFocus,
  type TourMarker,
  type TourTransition,
  type TourView,
} from "./tour-viewer";
import type {
  WorldExitTarget,
  WorldStartView,
  WorldTree,
  WorldViewpoint,
  WorldVisit,
} from "./world-view";
import styles from "./portal.module.css";
import { satelliteText } from "@/lib/i18n/messages/satellite";
import worldStyles from "./world.module.css";

// The 3D world (three.js scene, cloud reader) loads only when opened.
const WorldView = dynamic(() => import("./world-view"), { ssr: false });
// The descent from the map (İP21), loaded when it is asked for.
const Descent = dynamic(() => import("./descent"), { ssr: false });
// AR standing in the orchard (İP21), on phones that have it.
const OrchardArOverlay = dynamic(() => import("./orchard-ar-overlay"), { ssr: false });

// 360° tour of the latest published visit: viewer with chevrons on the
// ground towards the neighbouring panoramas and tree markers, and a map to
// jump anywhere. Walking is as in Street View (lib/portal/tour-nav.ts): a
// click on the ground or a chevron, ↑ and ↓, or a step button walks there
// and keeps the compass direction the visitor looks in. The
// panorama on screen is kept in the address (?panorama=), so a reload, a
// shared link or the browser's Back from a tree card comes back to it.
//
// A tree marker focuses the tree: the viewer turns to it and zooms in, and a
// panel over the photo shows its class, the trees beside it and its tree
// card. Walking to another panorama returns to the overview zoom; time
// travel keeps the zoom and the focused tree, to compare the same tree.
// When the visit on screen measured the focused tree's crown (LiDAR), the
// panel lists the values and the panorama shows them drawn on the tree.
// When it has a 3D world cloud, a button turns the panorama into the 3D
// world (world-view.tsx) and back.
//
// The staff tour (audience "staff": the expert's and ops' gezi pages) is the
// same viewer over the visits in review too: they are labelled in the picker,
// the visit on screen says when it is not published, images are signed with
// the staff member's permissions (tour-sign.ts signStaffTourImages), and a
// tree leads to the expert's review instead of the owner's tree card
// (lib/portal/tour-view.ts tourMode).

const tt = t.portal.tour;
// PortalMap rebuilds the whole map when `findings` changes identity, and its
// default ([]) is a new array on every render: the tour passes a stable one.
const NO_FINDINGS: [] = [];
const NO_CROWNS = {};
// Field of view of the world opened from a tree's 3D before the panorama
// viewer reports its own (the tour's overview zoom).
const WORLD_START_FOV_DEG = 60;

export interface TourStart {
  panoramaId: string | null;
  // Turn towards this point when the tour opens (e.g. the tree to look at).
  lookAt: Position | null;
  // The visit to open (?ziyaret=).
  visitId?: string | null;
  // Open the visit's 3D world at once in the single-tree mode on this tree
  // (?agac=…&dunya=agac: the tree's 3D, "Bahçede gör"; docs/3d-dunya.md §12).
  worldTreeId?: string | null;
}

export function Tour({
  data,
  start,
  images,
  audience = "owner",
  section = null,
}: {
  data: TourData;
  start: TourStart;
  // The first panorama's images, signed by the page.
  images: SignedTourImages | null;
  // Owner (portal) or staff (expert, ops) tour.
  audience?: "owner" | "staff";
  // The staff section the tour opened in (its tree links).
  section?: TourSection | null;
}) {
  const router = useRouter();
  const mode = useMemo(
    () =>
      tourMode(audience, data.parcel.id, section, {
        card: tt.openCard,
        review: t.staffTour.reviewTree,
        inventory: t.staffTour.openInventory,
      }),
    [audience, data.parcel.id, section],
  );
  const signImages = audience === "staff" ? signStaffTourImagesAction : signTourImagesAction;
  const signWorldOf = audience === "staff" ? signStaffTourWorldAction : signTourWorldAction;
  const search = useSearchParams();
  const visits = data.visits;
  // The address wins over the page's props: Back restores the page as first
  // rendered, but with the address the tour last wrote.
  const [startPoint] = useState(
    () =>
      tourStart(visits, { ...start, panoramaId: search.get("panorama") ?? start.panoramaId }) ??
      tourStart([{ panoramas: data.panoramas }], start)!,
  );
  const [visitIndex, setVisitIndex] = useState(startPoint.visitIndex);
  const panoramas = visits[visitIndex]?.panoramas ?? data.panoramas;
  const [current, setCurrent] = useState<TourPanorama>(startPoint.panorama);
  const [look, setLook] = useState<{
    yaw: number;
    pitch: number;
    zoom: number | null;
    version: number;
    // How the viewer goes there (null: no transition, e.g. back from 3D).
    transition: TourTransition | null;
  }>({
    yaw: startPoint.lookYawDeg,
    pitch: TOUR_DEFAULT_PITCH,
    zoom: null,
    version: 0,
    transition: null,
  });
  // The focused tree (its id), and the request counter for the viewer.
  const [focus, setFocus] = useState<{ treeId: string | null; version: number }>({
    treeId: null,
    version: 0,
  });
  // Where the viewer looks now (yaw from the centre column), for the map
  // wedge, time travel and preloading.
  const [viewYaw, setViewYaw] = useState(look.yaw);
  const [farNote, setFarNote] = useState<string | null>(null);
  // Set once the visitor moves: from then on the address follows the tour.
  const [moved, setMoved] = useState(false);
  const [signed, setSigned] = useState<SignedImages>(() =>
    images ? addSigned({}, images.urls, performance.timeOrigin + performance.now()) : {},
  );
  // URLs that failed to load twice (each asset is signed once more first).
  const [bad, setBad] = useState<ReadonlySet<string>>(new Set());
  const retried = useRef(new Set<string>());
  const requested = useRef(new Set<string>());
  // A demo session reached its image cap (docs/demo-turu.md §5.3).
  const [capped, setCapped] = useState(images?.capped ?? false);
  // The open 3D world: the visit's cloud and the view it starts from.
  const [world, setWorld] = useState<{
    visitId: string;
    start: WorldStartView;
    // Opened after the descent from the map: above the orchard.
    fromAbove: boolean;
    ready: boolean;
    // Opened from a tree's 3D: this tree, in the single-tree mode.
    treeId?: string;
  } | null>(null);
  // The descent from the map (İP21), and the world it leads to.
  const [descending, setDescending] = useState<{
    visitId: string;
    start: WorldStartView;
  } | null>(null);
  const [arReady, setArReady] = useState(false);
  const [orchardAr, setOrchardAr] = useState(false);
  useEffect(() => {
    let live = true;
    void arSupported().then((ok) => live && setArReady(ok));
    return () => {
      live = false;
    };
  }, []);
  const viewRef = useRef<(() => TourView | null) | null>(null);

  const neighbours = useMemo(() => tourNeighbours(panoramas, current), [panoramas, current]);
  // The panorama under the mouse's disc on the ground: signed and downloaded
  // ahead like a neighbour, so a click there opens without waiting.
  const [aimId, setAimId] = useState<string | null>(null);
  const aimed = useMemo(
    () => (aimId ? (panoramas.find((p) => p.id === aimId && p.id !== current.id) ?? null) : null),
    [aimId, panoramas, current.id],
  );
  const ahead = useMemo(
    () =>
      aimed && !neighbours.some((n) => n.panorama.id === aimed.id)
        ? [...neighbours.map((n) => n.panorama), aimed]
        : neighbours.map((n) => n.panorama),
    [neighbours, aimed],
  );

  // Sign what the current panorama and its neighbours need (URLs about to
  // expire included), one request at a time per id.
  useEffect(() => {
    const around = [current, ...ahead];
    const ids = around.flatMap((p) => [p.previewAssetId, p.fullAssetId]).filter(Boolean);
    const fresh = dropStale(signed, ids as string[], Date.now());
    const missing = idsToSign(current, ahead, fresh).filter((id) => !requested.current.has(id));
    if (missing.length === 0) return;
    for (const id of missing) requested.current.add(id);
    signImages(data.parcel.id, missing)
      .catch(() => ({ urls: Object.fromEntries(missing.map((id) => [id, null])), capped: false }))
      .then((result) => {
        for (const id of missing) requested.current.delete(id);
        setSigned((s) => addSigned(s, result.urls, Date.now()));
        if (result.capped) setCapped(true);
      });
  }, [current, ahead, signed, data.parcel.id, signImages]);

  const choice = chooseImage(current, signed, bad);
  let image: string | null;
  let kind: ImageKind;
  let fullUrl: string | null = null;
  if (choice.status === "ready") {
    image = choice.url;
    kind = choice.kind;
    fullUrl = choice.fullUrl;
  } else if (choice.status === "missing") {
    image = placeholderPanorama(current.headingDeg);
    kind = "placeholder";
  } else {
    image = null;
    kind = "preview";
  }

  const tourVisit = visits[visitIndex] ?? null;
  // Where a tree leads: the owner's tree card, the expert's screen of the
  // tree in the visit on screen, or nowhere (ops).
  const screenVisit = tourVisit?.visit ?? null;
  const treeLink = useCallback(
    (treeId: string) => mode.treeLink(treeId, screenVisit),
    [mode, screenVisit],
  );
  // The 3D world switches visits by itself: its link follows the visit it
  // shows, not the panorama's.
  const worldTreeLink = useMemo(() => worldTreeLinkOf(mode, visits), [mode, visits]);
  const cameraHeightM = tourVisit?.cameraHeightM ?? DEFAULT_CAMERA_HEIGHT_M;
  // Trees around the current panorama, nearest first.
  const trees = useMemo(
    () => treeMarkers(data.trees, current, { maxDistanceM: 14, limit: 24, cameraHeightM }),
    [data.trees, current, cameraHeightM],
  );
  const focused = trees.find((m) => m.tree.id === focus.treeId) ?? null;
  // The focused tree's crown values in the visit on screen (time travel
  // switches to that visit's values, or none).
  const crown = (focused && tourVisit?.crowns[focused.tree.id]) || null;
  const worldAssetId = tourVisit?.worldAssetId ?? null;
  const worldTrees = useMemo<WorldTree[]>(
    () =>
      data.trees.map((tr) => ({
        id: tr.id,
        code: tr.code,
        position: tr.position,
        state: tr.state,
      })),
    [data.trees],
  );
  const worldVisitList = useMemo<WorldVisit[]>(
    () =>
      visits.map((v) => ({
        id: v.visit.id,
        label:
          mode.showsReview && v.inReview
            ? t.staffTour.visitOption(formatDate(v.visit.time), true)
            : formatDate(v.visit.time),
        assetId: v.worldAssetId,
        crowns: v.crowns,
      })),
    [visits, mode.showsReview],
  );
  // Every visit's panorama viewpoints: rings in the 3D world to fly down into.
  const worldViewpoints = useMemo<Record<string, WorldViewpoint[]>>(
    () =>
      Object.fromEntries(
        visits.map((v) => [
          v.visit.id,
          v.panoramas.map((p) => ({ id: p.id, position: p.position })),
        ]),
      ),
    [visits],
  );
  const crownMarkers = useMemo<TourMarker[]>(() => {
    const guide = crownGuide(crown);
    if (!guide || !focused) return [];
    const drawn = panoramaGuide(guide, current, focused.tree.position, cameraHeightM);
    if (!drawn) return [];
    return crownGuideMarkers(drawn, {
      heightText: t.portal.tree.guide.height(formatMeasure(guide.topM, "m")),
      widthText: t.portal.tree.guide.width(formatMeasure(guide.widthM, "m")),
      inertClass: styles.crownInert,
      labelClass: styles.crownLabel,
    });
  }, [crown, focused, current, cameraHeightM]);

  const markers = useMemo<TourMarker[]>(() => {
    // Chevrons lying on the ground at the visitor's feet, as in Street View.
    const arrows = neighbours.map((n): TourMarker => ({
      kind: "polygon",
      id: `pano:${n.panorama.id}`,
      points: chevronPolygon(n.yawDeg, cameraHeightM),
      fill: "#fff",
      stroke: "#000",
      strokeWidth: 2,
      className: styles.chevron,
      tooltip: `${tt.arrow} (${Math.round(n.distanceM)} m)`,
      attributes: { "data-arrow": n.panorama.id },
    }));
    const treeIcons = trees.map((m) => {
      const isFocused = m.tree.id === focus.treeId;
      return {
        id: `tree:${m.tree.id}`,
        yawDeg: m.yawDeg,
        pitchDeg: m.pitchDeg,
        html: `<div class="${styles.treeMarker}" data-tree="${escapeHtml(m.tree.code)}"${isFocused ? ' data-focused="true"' : ""}><span class="${styles.treeDot}" data-class="${m.tree.state}" style="background:${MARKER_COLORS[m.tree.state]}"></span>${escapeHtml(m.tree.code)}</div>`,
        tooltip: escapeHtml(
          `${markerAction(m.tree.code, isFocused ? treeLink(m.tree.id) : null)} (${t.portal.classes[m.tree.state]})`,
        ),
        size: 28,
      };
    });
    // The crown drawing under the markers, so they stay clickable.
    return [...crownMarkers, ...arrows, ...treeIcons];
  }, [neighbours, trees, focus.treeId, crownMarkers, cameraHeightM, treeLink]);

  // Preload towards where the visitor looks (in 45° steps, not every frame).
  const viewSector = Math.round(viewYaw / 45) * 45;
  const preload = useMemo(() => {
    const urls = preloadUrls(neighbours, viewSector, signed);
    // The aimed panorama first: a click is likely.
    const aimAsset = aimed ? (aimed.previewAssetId ?? aimed.fullAssetId) : null;
    const aimUrl = aimAsset ? signed[aimAsset]?.url : null;
    return aimUrl && !urls.includes(aimUrl) ? [aimUrl, ...urls] : urls;
  }, [neighbours, viewSector, signed, aimed]);

  // Opens `next` looking at `yaw`. Walking returns to the overview zoom and
  // drops the tree focus; time travel keeps both (the same tree, another year).
  const goTo = useCallback(
    (
      next: TourPanorama,
      yaw: number,
      {
        keepView = false,
        pitch = TOUR_DEFAULT_PITCH,
        transition = { travel: null },
      }: { keepView?: boolean; pitch?: number; transition?: TourTransition | null } = {},
    ) => {
      setCurrent(next);
      setLook((l) => ({
        yaw,
        pitch,
        zoom: keepView ? null : TOUR_DEFAULT_ZOOM,
        version: l.version + 1,
        transition,
      }));
      setViewYaw(yaw);
      setFarNote(null);
      setMoved(true);
      // No version bump: the viewer is already turning to the new look.
      if (!keepView) setFocus((f) => ({ treeId: null, version: f.version }));
    },
    [],
  );

  // The 3D world signs clouds as the tour's audience and links trees as above.
  const parcelId = data.parcel.id;
  // Geçmişi canlandırma in the world (İP24 Faz 2): owner copy in the owner's
  // and the demo's tour, neutral copy in the staff tour.
  const worldReplay = useMemo(() => ({ parcelId, audience }), [parcelId, audience]);
  const signWorld = useCallback(
    (assetId: string) => signWorldOf(parcelId, assetId),
    [parcelId, signWorldOf],
  );

  const focusTree = useCallback((treeId: string | null) => {
    setFocus((f) => ({ treeId, version: f.version + 1 }));
  }, []);

  // The address follows the tour once the visitor moves (not on opening, so
  // the guided demo tour keeps its own address).
  useEffect(() => {
    if (!moved) return;
    const next = tourSearch(window.location.search, current.id);
    if (next === window.location.search) return;
    window.history.replaceState(null, "", `${window.location.pathname}${next}`);
  }, [moved, current.id]);

  // Time travel: the same spot in another visit, looking the same way.
  const changeVisit = useCallback(
    (index: number) => {
      const target = visits[index];
      if (!target) return;
      setVisitIndex(index);
      const same = sameSpot(target.panoramas, current, viewYaw);
      if (same) {
        goTo(same.panorama, same.yawDeg, { keepView: true });
        return;
      }
      const near = nearestPanorama(target.panoramas, current.position) ?? target.panoramas[0];
      goTo(near, normalize180(current.headingDeg + viewYaw - near.headingDeg), { keepView: true });
      setFarNote(tt.noSameSpot(formatDate(target.visit.time)));
    },
    [visits, current, viewYaw, goTo],
  );

  // Leaving the 3D world: back to the panorama it was opened from, or down
  // into the viewpoint picked there (that visit, looking the same way).
  const leaveWorld = useCallback(
    (target?: WorldExitTarget) => {
      setWorld(null);
      setDescending(null);
      if (!target) return;
      const index = visits.findIndex((v) => v.visit.id === target.visitId);
      const next = visits[index]?.panoramas.find((p) => p.id === target.panoramaId);
      if (!next) return;
      if (index !== visitIndex) setVisitIndex(index);
      // The world has flown down there already: no transition.
      goTo(next, normalize180(target.azimuthDeg - next.headingDeg), { transition: null });
    },
    [visits, visitIndex, goTo],
  );

  // Walks to `next`, `travel` away along yaw `travelYaw`, still looking the
  // same compass direction (and up or down, within limits), as in Street
  // View.
  const walkTo = useCallback(
    (next: TourPanorama, travelYawDeg: number, travelM: number) => {
      const v = viewRef.current?.();
      const yaw = v?.yawDeg ?? viewYaw;
      const [low, high] = WALK_PITCH_RANGE;
      const pitch = Math.min(high, Math.max(low, v?.pitchDeg ?? TOUR_DEFAULT_PITCH));
      goTo(next, keepHeading(current, yaw, next), {
        pitch,
        transition: { travel: { yawDeg: travelYawDeg, distanceM: travelM } },
      });
    },
    [current, viewYaw, goTo],
  );

  const walk = useCallback(
    (n: Neighbour<TourPanorama>) => walkTo(n.panorama, n.yawDeg, n.distanceM),
    [walkTo],
  );

  // A click on the ground: the panorama nearest that point, if any.
  const pickGround = useCallback(
    (yawDeg: number, groundM: number) => {
      const target = groundTarget(panoramas, current, yawDeg, groundM);
      if (!target) return null;
      return {
        id: target.panorama.id,
        walk: () => walkTo(target.panorama, target.yawDeg, target.distanceM),
      };
    },
    [panoramas, current, walkTo],
  );

  // ↑ / ↓: the neighbour ahead of (or behind) the view.
  const onStep = useCallback(
    (dir: 1 | -1, viewYawDeg: number) => {
      const n = stepTarget(neighbours, viewYawDeg, dir);
      if (n) walk(n);
    },
    [neighbours, walk],
  );

  const onMarker = useCallback(
    (id: string) => {
      const [type, key] = id.split(":");
      if (type === "pano") {
        const n = neighbours.find((x) => x.panorama.id === key);
        if (n) walk(n);
      } else if (type === "tree") {
        // First tap zooms on the tree; a tap on the focused tree opens its card.
        if (key === focus.treeId) {
          const link = treeLink(key);
          if (link) router.push(link.href);
        } else focusTree(key);
      }
    },
    [neighbours, walk, router, treeLink, focus.treeId, focusTree],
  );

  const stepTree = useCallback(
    (dir: 1 | -1) => {
      const next = adjacentTree(
        trees.map((m) => ({ id: m.tree.id, yawDeg: m.yawDeg })),
        focus.treeId,
        dir,
      );
      if (next) focusTree(next.id);
    },
    [trees, focus.treeId, focusTree],
  );

  // Opens the 3D world: down from the map (İP21), then the cloud from above;
  // leaving it flies back into this view of the panorama. A parcel without
  // bounds has no descent: the photo on screen turns into the cloud.
  const hasBounds = data.bounds !== null;
  const openWorld = useCallback(() => {
    if (!worldAssetId || !tourVisit) return;
    const v = viewRef.current?.();
    if (!v) return;
    const next = {
      visitId: tourVisit.visit.id,
      start: {
        position: current.position,
        headingDeg: current.headingDeg,
        yawDeg: v.yawDeg,
        pitchDeg: v.pitchDeg,
        fovDeg: v.fovDeg,
        photoUrl: v.kind === "full" && fullUrl ? fullUrl : image,
      },
    };
    if (hasBounds) setDescending(next);
    else setWorld({ ...next, fromAbove: false, ready: false });
  }, [worldAssetId, tourVisit, current, fullUrl, image, hasBounds]);

  // ?dunya=agac: the world opens at once (no descent from the map) in the
  // single-tree mode on the tree, from the panorama the tour opened with
  // (the one nearest the tree, turned towards it), once the viewer reports
  // its view; it waits at most a moment for it.
  // The ref is cleared only once the world is opened: under StrictMode the
  // effect's first run is cleaned up (its retry timer cleared) and runs again.
  const worldTreeStart = useRef(start.worldTreeId ?? null);
  useEffect(() => {
    const treeId = worldTreeStart.current;
    if (!treeId || !worldAssetId || !tourVisit) return;
    let tries = 0;
    let timer = 0;
    const open = () => {
      const v = viewRef.current?.();
      if (!v && tries++ < 50) {
        timer = window.setTimeout(open, 100);
        return;
      }
      worldTreeStart.current = null;
      setWorld({
        visitId: tourVisit.visit.id,
        start: {
          position: current.position,
          headingDeg: current.headingDeg,
          yawDeg: v?.yawDeg ?? startPoint.lookYawDeg,
          pitchDeg: v?.pitchDeg ?? TOUR_DEFAULT_PITCH,
          fovDeg: v?.fovDeg ?? WORLD_START_FOV_DEG,
          photoUrl: v?.kind === "full" && fullUrl ? fullUrl : image,
        },
        fromAbove: false,
        ready: false,
        treeId,
      });
    };
    open();
    return () => window.clearTimeout(timer);
    // Once, on opening: the address asked for it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The map has reached the orchard: its 3D world opens under the map (once).
  const openBelow = useCallback(() => {
    if (!descending) return;
    setWorld((w) => w ?? { ...descending, fromAbove: true, ready: false });
  }, [descending]);

  // The viewer acts on a new version only (see TourViewer).
  const viewerFocus: TourFocus = {
    target: focused
      ? { yawDeg: focused.yawDeg, pitchDeg: focused.pitchDeg, distanceM: focused.distanceM }
      : null,
    version: focus.version,
  };

  const onMapClick = useCallback(
    (point: Position) => {
      const next = nearestPanorama(panoramas, point);
      if (!next) return;
      goTo(next, distanceM(next.position, point) > 1 ? yawInPanorama(next, point) : 0);
    },
    [panoramas, goTo],
  );

  // A failed image: sign its asset once more and load it again (an expired
  // link, a dropped connection); a second failure falls back (preview → full
  // image → placeholder).
  const onLoadError = useCallback(
    (panoramaId: string, failedKind: ImageKind, url: string) => {
      const panorama = visits.flatMap((v) => v.panoramas).find((p) => p.id === panoramaId);
      const assetId = panorama ? assetOfKind(panorama, failedKind) : null;
      if (!assetId || retried.current.has(assetId)) {
        setBad((b) => new Set(b).add(url));
        return;
      }
      retried.current.add(assetId);
      setSigned((s) => {
        const next = { ...s };
        delete next[assetId];
        return next;
      });
    },
    [visits],
  );

  const mapSlots = useMemo(
    () =>
      data.trees.map((tr) => ({
        slotId: tr.id,
        code: tr.code,
        state: tr.state,
        position: tr.position,
      })),
    [data.trees],
  );
  const mapPanoramas = useMemo(
    () => panoramas.map((p) => ({ id: p.id, position: p.position })),
    [panoramas],
  );
  const view = useMemo(
    () => ({ position: current.position, azimuthDeg: normalize360(current.headingDeg + viewYaw) }),
    [current, viewYaw],
  );
  const visit = visits[visitIndex]?.visit ?? data.visit;

  return (
    <>
      {capped && <DemoNotice text={demoText.closed.images} />}
      <div className={styles.tour}>
        <div className={styles.viewerColumn}>
          <div className={styles.viewerWrap}>
            <TourViewer
              panoramaId={current.id}
              image={image}
              imageKind={kind}
              fullUrl={fullUrl}
              lookYawDeg={look.yaw}
              lookPitchDeg={look.pitch}
              lookZoom={look.zoom}
              lookVersion={look.version}
              headingDeg={current.headingDeg}
              cameraHeightM={cameraHeightM}
              transition={look.transition}
              pickGround={pickGround}
              onStep={onStep}
              onAim={setAimId}
              focus={viewerFocus}
              markers={markers}
              preload={preload}
              onMarker={onMarker}
              onLoadError={onLoadError}
              onViewChange={setViewYaw}
              onEscape={focused ? () => focusTree(null) : undefined}
              label={tt.viewer}
              interactive={!world && !descending && !orchardAr}
              viewRef={viewRef}
            >
              {world || descending ? (
                <>
                  {world && (
                    <WorldView
                      key={world.visitId}
                      sign={signWorld}
                      treeLink={worldTreeLink}
                      visits={worldVisitList}
                      visitId={world.visitId}
                      start={world.start}
                      focusTreeId={world.treeId ?? null}
                      focusTreeMode={!!world.treeId}
                      enterAbove={world.fromAbove}
                      covered={!!descending}
                      onReady={() => setWorld((w) => w && { ...w, ready: true })}
                      cameraHeightM={cameraHeightM}
                      trees={worldTrees}
                      viewpoints={worldViewpoints}
                      weed={data.weed}
                      weedInitially={world.fromAbove}
                      replay={worldReplay}
                      onExit={leaveWorld}
                    />
                  )}
                  {descending && data.bounds && (
                    <Descent
                      name={data.parcel.name}
                      boundary={data.boundary}
                      bounds={data.bounds}
                      weed={data.weed}
                      flow={data.flow}
                      ready={world?.ready ?? false}
                      onArrive={openBelow}
                      onDone={() => {
                        openBelow();
                        setDescending(null);
                      }}
                      onCancel={() => leaveWorld()}
                    />
                  )}
                </>
              ) : orchardAr ? (
                <OrchardArOverlay
                  trees={data.trees}
                  crowns={tourVisit?.crowns ?? NO_CROWNS}
                  treeLink={treeLink}
                  onClose={() => setOrchardAr(false)}
                />
              ) : (
                <>
                  {focused && (
                    <TourTreePanel
                      tree={focused.tree}
                      distanceM={focused.distanceM}
                      crown={crown}
                      link={treeLink(focused.tree.id)}
                      canStep={trees.length > 1}
                      onStep={stepTree}
                      onClose={() => focusTree(null)}
                    />
                  )}
                  <div className={worldStyles.enterBar}>
                    {arReady && data.trees.length > 1 && (
                      <button
                        type="button"
                        className={worldStyles.enter}
                        onClick={() => setOrchardAr(true)}
                        title={satelliteText.orchardAr.enterHint}
                        data-testid="orchard-ar-enter"
                      >
                        {satelliteText.orchardAr.enter}
                      </button>
                    )}
                    {worldAssetId && (
                      <button
                        type="button"
                        className={worldStyles.enter}
                        onClick={openWorld}
                        title={tt.world.enterHint}
                        data-testid="world-enter"
                      >
                        <span aria-hidden="true">◈</span> {tt.world.enter}
                      </button>
                    )}
                  </div>
                </>
              )}
            </TourViewer>
            {kind === "placeholder" && (
              <p className={styles.viewerNote} data-testid="tour-placeholder">
                {tt.placeholderNote}
              </p>
            )}
          </div>
          <p className={`muted ${styles.small}`} data-testid="tour-zoom-hint">
            {tt.walkHint} {tt.zoomHint}
          </p>
          {neighbours.length > 0 && (
            <nav className={styles.tourSteps} aria-label={tt.steps} data-testid="tour-steps">
              {neighbours.map((n) => (
                <button
                  key={n.panorama.id}
                  type="button"
                  className={styles.stepButton}
                  data-target={n.panorama.id}
                  onClick={() => walk(n)}
                >
                  <span
                    aria-hidden="true"
                    className={styles.stepArrow}
                    style={{ transform: `rotate(${Math.round(n.azimuthDeg)}deg)` }}
                  >
                    ↑
                  </span>
                  {tt.step(tt.compass[compassPoint(n.azimuthDeg)], Math.round(n.distanceM))}
                </button>
              ))}
            </nav>
          )}
        </div>
        <div className={styles.mapColumn}>
          <PortalMap
            className={styles.tourMap}
            boundary={data.boundary}
            slots={mapSlots}
            findings={NO_FINDINGS}
            panoramas={mapPanoramas}
            bounds={data.bounds}
            currentPanoramaId={current.id}
            focus={current.position}
            onPointClick={onMapClick}
            label={tt.mapHint}
            view={view}
          />
          <TourVisitPicker
            visits={visits}
            index={visitIndex}
            onChange={changeVisit}
            showsReview={mode.showsReview}
          />
          {farNote && (
            <p className={`muted ${styles.small}`} data-testid="tour-far">
              {farNote}
            </p>
          )}
          <p className={`muted ${styles.small}`}>
            {tt.mapHint} {tt.viewDirection}{" "}
            {visit && `${tt.visit(formatDate(visit.time))}, ${tt.count(panoramas.length)}.`}
          </p>
        </div>
      </div>
    </>
  );
}
