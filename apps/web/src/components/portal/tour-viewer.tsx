"use client";

import "@photo-sphere-viewer/core/index.css";
import "@photo-sphere-viewer/markers-plugin/index.css";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode,
} from "react";
import type { Viewer } from "@photo-sphere-viewer/core";
import type { MarkersPlugin } from "@photo-sphere-viewer/markers-plugin";
import { usePanoramaViewer, type PanoramaMarker } from "@/components/panorama/use-panorama-viewer";
import { t } from "@/lib/i18n";
import { prefersReducedMotion } from "@/lib/map/motion";
import { animateView, snapshotView } from "@/lib/panorama/runtime";
import { doubleClickZoom, fovForZoom, TOUR_FOV, treeFocusZoom } from "@/lib/panorama/zoom";
import { normalize180, normalize360 } from "@/lib/portal/tour";
import {
  groundDisc,
  groundDistance,
  walkMotion,
  walkScale,
  type SpherePoint,
} from "@/lib/portal/tour-nav";
import { compassPoint, type ImageKind } from "@/lib/portal/tour-view";
import chrome from "@/components/panorama/panorama.module.css";
import styles from "./portal.module.css";

// Photo Sphere Viewer for the tour (one instance for the whole walk; see
// components/panorama/use-panorama-viewer.ts). Starts with the preview image
// and switches to the full resolution once the user zooms in.
//
// Zooming: the mouse wheel, two fingers, the toolbar and +/− as in PSV; a
// double click (double tap) zooms one step towards that point; a tree
// focus turns to the tree and zooms until its crown fills the view; the
// overview button returns to the opening zoom. Overlays (the caller's tree
// panel, the overview button) are rendered inside the viewer's element, so
// they stay on screen in fullscreen.
//
// Walking, as in Street View (lib/portal/tour-nav.ts): a disc follows the
// pointer on the ground and a click (tap) there walks to the panorama
// nearest that point; ↑ and ↓ (W, S) step forward and back, Shift with them
// tilts the view; the old view flies towards the walk's direction and fades
// into the new one; the compass shows where the view looks and turns north.

export type TourMarker = PanoramaMarker;
export type { ImageKind };

// Opening zoom and pitch, and the zoom a walk to the next panorama returns to.
export const TOUR_DEFAULT_ZOOM = 20;
export const TOUR_DEFAULT_PITCH = -5;
// Zoomed in this far past the overview: offer the way back.
const ZOOMED_IN_MARGIN = 8;
// Pitch kept when walking (looking at one's feet to click is not kept).
export const WALK_PITCH_RANGE: [number, number] = [-20, 15];
// Keyboard steps no faster than this (a held key repeats).
const STEP_INTERVAL_MS = 450;
// A double click right after a click on the ground walked: not a zoom.
const WALK_DBLCLICK_MS = 600;
// The disc under the pointer (a PSV polygon marker).
const GROUND_DISC_ID = "ground:disc";

const RAD = Math.PI / 180;

// The panorama a click on the ground would walk to (its id, and the walk);
// null when none.
export type GroundPicker = (
  yawDeg: number,
  groundM: number,
) => { id: string; walk: () => void } | null;

// The walk being made, for the transition: direction (yaw in the old
// panorama) and length.
export interface TourTravel {
  yawDeg: number;
  distanceM: number;
}

// How the next panorama replaces this one: along a walk, or a plain fade
// for a jump (map, time travel) when `travel` is null.
export interface TourTransition {
  travel: TourTravel | null;
}

// How the viewer looks now (the 3D world starts from it).
export interface TourView {
  yawDeg: number;
  pitchDeg: number;
  // Vertical field of view.
  fovDeg: number;
  // Kind of the image on screen ("full" after the zoom switch).
  kind: string | null;
}

export interface TourFocus {
  // The tree to turn to and zoom on; null: back to the overview.
  target: { yawDeg: number; pitchDeg: number; distanceM: number } | null;
  // Bumped by each request; walking clears the tree without a bump.
  version: number;
}

export function TourViewer({
  panoramaId,
  image,
  imageKind,
  fullUrl,
  lookYawDeg,
  lookPitchDeg = TOUR_DEFAULT_PITCH,
  lookZoom,
  lookVersion,
  headingDeg,
  cameraHeightM,
  transition = null,
  pickGround,
  onStep,
  onAim,
  focus,
  markers,
  preload,
  onMarker,
  onLoadError,
  onViewChange,
  onEscape,
  label,
  interactive = true,
  viewRef,
  children,
}: {
  panoramaId: string;
  // null: the image is being signed; the viewer keeps the previous one.
  image: string | null;
  imageKind: ImageKind;
  // Full-resolution image to switch to on zoom, when `image` is the preview.
  fullUrl: string | null;
  lookYawDeg: number;
  lookPitchDeg?: number;
  // Zoom the next panorama opens at; null keeps the current one.
  lookZoom: number | null;
  lookVersion: number;
  // Compass direction of the panorama's centre column (for the compass).
  headingDeg: number;
  // Camera height above the ground (the disc under the pointer).
  cameraHeightM: number;
  // How this panorama replaces the previous one (null: at once).
  transition?: TourTransition | null;
  pickGround?: GroundPicker;
  // ↑ (1) or ↓ (-1) pressed, with the current view yaw.
  onStep?: (dir: 1 | -1, viewYawDeg: number) => void;
  // The panorama under the mouse's disc changed (null: none), so that the
  // tour can sign and download it before the click.
  onAim?: (panoramaId: string | null) => void;
  focus: TourFocus;
  markers: TourMarker[];
  preload: string[];
  onMarker: (id: string) => void;
  onLoadError: (panoramaId: string, kind: ImageKind, url: string) => void;
  // Current yaw (degrees from the centre column, whole), at most every 150 ms.
  onViewChange?: (yawDeg: number) => void;
  // Escape pressed while the viewer (or a control in it) has the focus.
  onEscape?: () => void;
  label: string;
  // False while an overlay (the 3D world) covers the photo: dragging and the
  // wheel then belong to the overlay, not to the panorama under it.
  interactive?: boolean;
  // Filled with a reader of the current view.
  viewRef?: MutableRefObject<(() => TourView | null) | null>;
  // Overlays over the photo (e.g. the focused tree's panel).
  children?: ReactNode;
}) {
  const hintId = useId();
  const callbacks = useRef({
    onMarker,
    onViewChange,
    interactive,
    pickGround,
    onStep,
    onAim,
    transition,
    headingDeg,
    cameraHeightM,
  });
  useEffect(() => {
    callbacks.current = {
      onMarker,
      onViewChange,
      interactive,
      pickGround,
      onStep,
      onAim,
      transition,
      headingDeg,
      cameraHeightM,
    };
  }, [
    onMarker,
    onViewChange,
    interactive,
    pickGround,
    onStep,
    onAim,
    transition,
    headingDeg,
    cameraHeightM,
  ]);
  const [zoomedIn, setZoomedIn] = useState(false);
  const needleRef = useRef<HTMLSpanElement>(null);
  const [facing, setFacing] = useState(() => compassPoint(headingDeg + lookYawDeg));
  // The transition over the viewer while walking (one at a time).
  const swapRef = useRef<HTMLCanvasElement | null>(null);
  const lastWalk = useRef(0);
  const { containerRef, viewer, shown, loaded, broken, onFocus, onBlur } = usePanoramaViewer({
    panoramaId,
    image,
    kind: imageKind,
    fullUrl,
    lookYawDeg,
    lookPitchDeg,
    lookZoom,
    lookVersion,
    defaultZoom: TOUR_DEFAULT_ZOOM,
    fov: TOUR_FOV,
    markers,
    preload,
    onLoadError: (id, kind, url) => onLoadError(id, kind as ImageKind, url),
    onSwapStart: (viewer) => {
      const how = callbacks.current.transition;
      return how ? startSwap(viewer, how.travel, swapRef) : undefined;
    },
    onCreate: (viewer, plugin) => {
      plugin.addEventListener("select-marker", ({ marker }) => {
        if (marker.id === GROUND_DISC_ID) return;
        callbacks.current.onMarker(marker.id);
      });
      let lastView = 0;
      let lastYaw = NaN;
      viewer.addEventListener("position-updated", ({ position }) => {
        const yawDeg = position.yaw / RAD;
        const azimuth = callbacks.current.headingDeg + yawDeg;
        if (needleRef.current) {
          needleRef.current.style.transform = `rotate(${-normalize360(azimuth)}deg)`;
        }
        const now = Date.now();
        if (now - lastView < 150) return;
        lastView = now;
        setFacing(compassPoint(azimuth));
        // Whole degrees: the tour (map wedge, preloads) re-renders on it.
        const rounded = Math.round(yawDeg);
        if (rounded === lastYaw) return;
        lastYaw = rounded;
        callbacks.current.onViewChange?.(rounded);
      });
      // A click (tap) on the ground walks to the panorama found there.
      viewer.addEventListener("click", ({ data }) => {
        const { interactive: on, pickGround: pick, cameraHeightM: h } = callbacks.current;
        if (!on || !pick || data.rightclick) return;
        // On the photo only: not a marker, the toolbar or a panel over it.
        if (!(data.target as Element | null)?.closest?.(".psv-canvas-container")) return;
        const ground = groundDistance(data.pitch / RAD, h);
        if (ground === null) return;
        const target = pick(normalize180(data.yaw / RAD), ground);
        if (!target) return;
        lastWalk.current = Date.now();
        hideDisc(plugin, viewer.container);
        target.walk();
      });
      // ↑ and ↓ (W, S) walk; Shift with the arrows tilts the view.
      const keys = viewer.config.keyboardActions ?? {};
      const step = (dir: 1 | -1) => () => {
        const now = Date.now();
        if (now - lastWalk.current < STEP_INTERVAL_MS) return;
        if (!callbacks.current.interactive || !callbacks.current.onStep) return;
        lastWalk.current = now;
        callbacks.current.onStep(dir, normalize180(viewer.getPosition().yaw / RAD));
      };
      viewer.setOptions({
        keyboardActions: {
          ...keys,
          ArrowUp: step(1),
          ArrowDown: step(-1),
          w: step(1),
          s: step(-1),
          ...(keys.ArrowUp ? { "Shift+ArrowUp": keys.ArrowUp } : {}),
          ...(keys.ArrowDown ? { "Shift+ArrowDown": keys.ArrowDown } : {}),
        },
      });
      viewer.addEventListener("zoom-updated", ({ zoomLevel }) => {
        setZoomedIn(zoomLevel > TOUR_DEFAULT_ZOOM + ZOOMED_IN_MARGIN);
      });
      // Double click or double tap on the photo (not on a marker): one step
      // closer, centred on that point. Not when its first click walked.
      viewer.addEventListener("dblclick", ({ data }) => {
        if (!callbacks.current.interactive) return;
        if (Date.now() - lastWalk.current < WALK_DBLCLICK_MS) return;
        if ((data.target as Element | null)?.closest?.(".psv-marker")) return;
        animateView(
          viewer,
          {
            yawDeg: data.yaw / (Math.PI / 180),
            pitchDeg: data.pitch / (Math.PI / 180),
            zoom: doubleClickZoom(viewer.getZoomLevel(), TOUR_DEFAULT_ZOOM),
          },
          prefersReducedMotion(),
        );
      });
    },
  });

  useEffect(() => {
    if (!viewer) return;
    viewer.setOptions({ mousemove: interactive, mousewheel: interactive });
    // Arrow keys belong to the overlay too.
    if (!interactive) viewer.stopKeyboardControl();
  }, [viewer, interactive]);

  // The disc on the ground under the mouse (not for touch: a tap walks).
  useEffect(() => {
    const container = containerRef.current;
    if (!viewer || !container) return;
    const plugin = viewer.getPlugin("markers") as MarkersPlugin | null;
    if (!plugin) return;
    let frame = 0;
    let last: PointerEvent | null = null;
    let aimed: string | null = null;
    const aim = (id: string | null) => {
      if (id === aimed) return;
      aimed = id;
      callbacks.current.onAim?.(id);
    };
    const update = () => {
      frame = 0;
      const event = last;
      const { interactive: on, pickGround: pick, cameraHeightM: h } = callbacks.current;
      const target = event?.target as Element | null;
      if (
        !event ||
        !on ||
        !pick ||
        event.buttons !== 0 ||
        !target?.closest?.(".psv-canvas-container")
      ) {
        hideDisc(plugin, container);
        aim(null);
        return;
      }
      const box = container.getBoundingClientRect();
      const point = viewer.dataHelper.viewerCoordsToSphericalCoords({
        x: event.clientX - box.left,
        y: event.clientY - box.top,
      });
      const ground = groundDistance(point.pitch / RAD, h);
      if (ground === null) {
        hideDisc(plugin, container);
        aim(null);
        return;
      }
      const yawDeg = normalize180(point.yaw / RAD);
      const found = pick(yawDeg, ground);
      aim(found?.id ?? null);
      showDisc(plugin, container, groundDisc(yawDeg, ground, h), found !== null);
    };
    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      last = event;
      if (!frame) frame = requestAnimationFrame(update);
    };
    const onLeave = () => {
      last = null;
      if (!frame) frame = requestAnimationFrame(update);
    };
    container.addEventListener("pointermove", onMove);
    container.addEventListener("pointerdown", onMove);
    container.addEventListener("pointerleave", onLeave);
    return () => {
      container.removeEventListener("pointermove", onMove);
      container.removeEventListener("pointerdown", onMove);
      container.removeEventListener("pointerleave", onLeave);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [viewer, containerRef]);

  // A transition still running when the viewer goes away.
  useEffect(
    () => () => {
      swapRef.current?.remove();
      swapRef.current = null;
    },
    [],
  );

  // Turns the view north (the compass button).
  const faceNorth = useCallback(() => {
    if (!viewer) return;
    animateView(
      viewer,
      { yawDeg: normalize180(-callbacks.current.headingDeg) },
      prefersReducedMotion(),
    );
  }, [viewer]);

  useEffect(() => {
    if (!viewRef) return;
    viewRef.current = () => {
      if (!viewer) return null;
      const { yaw, pitch } = viewer.getPosition();
      return {
        yawDeg: yaw / (Math.PI / 180),
        pitchDeg: pitch / (Math.PI / 180),
        fovDeg: fovForZoom(viewer.getZoomLevel(), TOUR_FOV),
        kind: shown?.kind ?? null,
      };
    };
    return () => {
      viewRef.current = null;
    };
  }, [viewRef, viewer, shown]);

  const overview = useCallback(() => {
    if (!viewer) return;
    animateView(
      viewer,
      { pitchDeg: TOUR_DEFAULT_PITCH, zoom: TOUR_DEFAULT_ZOOM },
      prefersReducedMotion(),
    );
  }, [viewer]);

  // A focus request: turn to the tree and zoom on it, or back to the overview.
  const handled = useRef(focus.version);
  const focusTarget = useRef(focus.target);
  useEffect(() => {
    focusTarget.current = focus.target;
  });
  useEffect(() => {
    if (!viewer || !loaded || handled.current === focus.version) return;
    handled.current = focus.version;
    const target = focusTarget.current;
    if (!target) {
      overview();
      return;
    }
    animateView(
      viewer,
      {
        yawDeg: target.yawDeg,
        pitchDeg: target.pitchDeg,
        zoom: treeFocusZoom(target.distanceM, TOUR_FOV, TOUR_DEFAULT_ZOOM),
      },
      prefersReducedMotion(),
    );
  }, [viewer, loaded, focus.version, overview]);

  return (
    <>
      <div
        ref={containerRef}
        className={`${styles.viewer} ${chrome.frame}`}
        data-testid="tour-viewer"
        data-panorama={panoramaId}
        data-loaded={loaded ? "true" : "false"}
        data-image={loaded ? shown!.kind : ""}
        aria-label={label}
        aria-describedby={hintId}
        aria-busy={!loaded && !broken}
        role="region"
        tabIndex={broken ? undefined : 0}
        onFocus={interactive ? onFocus : undefined}
        onBlur={onBlur}
        onKeyDown={(event) => {
          if (event.key === "Escape" && onEscape) onEscape();
        }}
      >
        {loaded && interactive && (
          <button
            type="button"
            className={styles.compass}
            data-testid="tour-compass"
            data-facing={facing}
            onClick={faceNorth}
            aria-label={t.portal.tour.compassLabel(t.portal.tour.facing[facing])}
            title={t.portal.tour.compassLabel(t.portal.tour.facing[facing])}
          >
            <span
              ref={needleRef}
              aria-hidden="true"
              className={styles.compassNeedle}
              style={{ transform: `rotate(${-normalize360(headingDeg + lookYawDeg)}deg)` }}
            >
              <svg viewBox="0 0 24 24" width="30" height="30">
                <path d="M12 2 16 12H8z" className={styles.needleNorth} />
                <path d="M12 22 16 12H8z" className={styles.needleSouth} />
              </svg>
            </span>
          </button>
        )}
        {loaded && children}
        {loaded && interactive && zoomedIn && !focus.target && (
          <button
            type="button"
            className={styles.overviewButton}
            data-testid="tour-overview"
            onClick={overview}
          >
            <span aria-hidden="true">⤢</span> {t.portal.tour.overview}
          </button>
        )}
      </div>
      <p id={hintId} className={chrome.visuallyHidden}>
        {t.portal.tour.keyboardHint} {t.portal.tour.zoomHint}
      </p>
      {broken ? (
        <p className={chrome.error} role="alert" data-testid="tour-unsupported">
          {t.panorama.unsupported}
        </p>
      ) : (
        !loaded && (
          <p className={chrome.status} role="status" data-testid="tour-loading">
            {t.panorama.loading}
          </p>
        )
      )}
    </>
  );
}

function showDisc(
  plugin: MarkersPlugin,
  container: HTMLElement,
  points: SpherePoint[],
  go: boolean,
) {
  const polygon = points.map((p) => [p.yawDeg * RAD, p.pitchDeg * RAD] as [number, number]);
  const config = {
    id: GROUND_DISC_ID,
    polygon,
    className: styles.groundDisc,
    zIndex: 0,
    svgStyle: { fill: "currentColor", stroke: "currentColor" },
  };
  let exists = true;
  try {
    plugin.getMarker(GROUND_DISC_ID);
  } catch {
    exists = false;
  }
  if (exists) plugin.updateMarker(config);
  else plugin.addMarker(config);
  plugin.getMarker(GROUND_DISC_ID).domElement.setAttribute("data-go", go ? "true" : "false");
  container.dataset.ground = go ? "go" : "none";
}

function hideDisc(plugin: MarkersPlugin, container: HTMLElement) {
  // Shown and hidden together with the marker.
  if (container.dataset.ground === undefined) return;
  delete container.dataset.ground;
  try {
    plugin.getMarker(GROUND_DISC_ID);
  } catch {
    return;
  }
  plugin.removeMarker(GROUND_DISC_ID);
}

// Starts the walk's transition: a still of the old view over the viewer
// moves along the walk (towards its direction, away, or aside) while the new
// panorama loads under it, then fades out. Nothing when the visitor asked
// for less motion. Returns the function the viewer calls once the new
// panorama is shown (or the walk was dropped).
function startSwap(
  viewer: Viewer,
  travel: TourTravel | null,
  active: MutableRefObject<HTMLCanvasElement | null>,
): ((shown: boolean) => void) | void {
  if (prefersReducedMotion()) return;
  active.current?.remove();
  active.current = null;
  const still = snapshotView(viewer);
  const canvas = viewer.container.querySelector(".psv-canvas-container");
  if (!still || !canvas || typeof still.animate !== "function") return;
  still.className = styles.walkStill;
  still.setAttribute("aria-hidden", "true");
  still.dataset.testid = "tour-walk";
  canvas.after(still);
  active.current = still;

  const viewYawDeg = viewer.getPosition().yaw / RAD;
  const motion = travel ? walkMotion(viewYawDeg, travel.yawDeg) : "side";
  if (travel && motion === "forward") {
    // Fly into the walk's vanishing point (on the horizon).
    const at = viewer.dataHelper.sphericalCoordsToViewerCoords({
      yaw: travel.yawDeg * RAD,
      pitch: 0,
    });
    const { width, height } = viewer.state.size;
    const x = Math.min(Math.max(at.x, 0), width);
    const y = Math.min(Math.max(at.y, 0), height);
    still.style.transformOrigin = `${x}px ${y}px`;
  }
  const scale = travel ? walkScale(travel.distanceM) : 1;
  const side = travel && normalize180(travel.yawDeg - viewYawDeg) > 0 ? -1 : 1;
  const [begin, end] =
    motion === "forward"
      ? [`scale(${1 + (scale - 1) * 0.35})`, `scale(${scale})`]
      : motion === "back"
        ? ["scale(0.96)", "scale(0.85)"]
        : travel
          ? [`translateX(${side * 2}%)`, `translateX(${side * 8}%)`]
          : ["none", "none"];
  const leaving = still.animate([{ transform: "none" }, { transform: begin }], {
    duration: 500,
    easing: "ease-in",
    fill: "forwards",
  });
  return (shown) => {
    if (active.current !== still) {
      still.remove();
      return;
    }
    if (!shown) {
      still.remove();
      active.current = null;
      return;
    }
    const from = getComputedStyle(still).transform;
    leaving.cancel();
    still
      .animate(
        [
          { transform: from === "none" ? "none" : from, opacity: 1 },
          { transform: end, opacity: 0 },
        ],
        { duration: 420, easing: "ease-out", fill: "forwards" },
      )
      .finished.catch(() => undefined)
      .then(() => {
        still.remove();
        if (active.current === still) active.current = null;
      });
  };
}
