"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Button, buttonClass } from "@/components/ui/button";
import { formatDate, t } from "@/lib/i18n";
import { prefersReducedMotion } from "@/lib/map/motion";
import { crownGuide } from "@/lib/portal/crown-guide";
import {
  treeWorldHref,
  visitCrownDiameter,
  visitRootZone,
  worldVisitFor,
  type SignedTreeClouds,
  type Tree3d,
} from "@/lib/portal/tree-3d";
import { sameShape, type RootZone } from "@/lib/world/root-zone";
import { crownEdgeRadius } from "@/lib/world/root-zone-display";
import {
  practicalNote,
  rootZoneDetail,
  rootZoneExplanation,
  rootZoneSiteRule,
  type RootZoneSite,
} from "@/lib/world/root-zone-text";
import { sliceText } from "@/lib/world/slice-text";
import { SLICE_STEP_M, type SliceKind } from "@/lib/world/tree-focus";
import { loadTreeCloud } from "@/lib/world/tree-viewer";
import { TreeViewerScene, type SliceRanges } from "./tree-viewer-scene";
import styles from "./tree-viewer.module.css";

// The tree's 3D on its card and in the expert's review (docs/3d-dunya.md
// §12): one visit's points of the tree from its tree clouds file, loaded in
// steps (tree-viewer.ts loadTreeCloud), with the single-tree mode's controls:
// Döndür (turntable), Kesit, the visit's crown measurement lines, fullscreen,
// "Bahçede gör" into the tour's 3D world, and the toggle of the soil block and
// the schematic root zone (docs/3d-dunya.md §13: default off, a fixed
// "şematik, ölçülmedi" label while on). Loaded by tree-3d-section.tsx
// on the client only (three.js stays out of the page's first bundle).

const c = t.tree3d;
const rz = t.tree3d.rootZone;
const tm = t.portal.tour.world.treeMode;
const SLICES: SliceKind[] = ["none", "horizontal", "vertical"];
// Keyboard on the canvas: a turn step (degrees) and a zoom step.
const KEY_TURN_DEG = 15;
const KEY_ZOOM = 1.15;

type Status = "loading" | "partial" | "ready" | "failed" | "capped" | "absent";

export interface TreeViewerProps {
  data: Tree3d;
  treeCode: string;
  // Signs a visit's tree clouds file (the page's server action).
  sign: (parcelId: string, assetId: string) => Promise<SignedTreeClouds>;
  // The tour page ("…/gezi") when the parcel's tour has a 3D world.
  worldBase: string | null;
}

export default function TreeViewer({ data, treeCode, sign, worldBase }: TreeViewerProps) {
  // Fullscreen takes the whole viewer: the canvas and its controls.
  const viewerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  // The scene's words (13.12), placed by the scene over their 3D anchors.
  const upperLabelRef = useRef<HTMLSpanElement>(null);
  const deepLabelRef = useRef<HTMLSpanElement>(null);
  const crownLabelRef = useRef<HTMLSpanElement>(null);
  const deepLeaderRef = useRef<HTMLSpanElement>(null);
  const sceneRef = useRef<TreeViewerScene | null>(null);
  const [visitId, setVisitId] = useState(data.initialVisitId);
  const [status, setStatus] = useState<Status>("loading");
  const [turning, setTurning] = useState(false);
  const [slice, setSlice] = useState<{ kind: SliceKind; value: number }>({
    kind: "none",
    value: 0,
  });
  const [ranges, setRanges] = useState<SliceRanges | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  // Soil block and root zone: off by default, kept across visit switches
  // (the viewer is keyed by tree, so another tree starts off again).
  const [soil, setSoil] = useState(false);
  // The last visit switch changed the drawn shape while the drawing was on;
  // cleared by the next switch or by turning the drawing off.
  const [shapeChanged, setShapeChanged] = useState(false);
  const keysId = useId();
  const [canFullscreen] = useState(
    () => typeof document !== "undefined" && !!document.fullscreenEnabled,
  );
  // The turntable starts by itself once, with the first points.
  const spunRef = useRef(false);
  const signRef = useRef(sign);
  useEffect(() => {
    signRef.current = sign;
  });

  const visit = data.visits.find((v) => v.id === visitId) ?? data.visits[0];
  const guide = crownGuide(visit?.crown ?? null);
  const zone = useMemo<RootZone | null>(
    () =>
      visit
        ? visitRootZone(visit, {
            irrigation: data.irrigation,
            treeSpecies: data.treeSpecies,
            parcelSpecies: data.parcelSpecies,
          })
        : null,
    [visit, data.irrigation, data.treeSpecies, data.parcelSpecies],
  );
  const crownEdge = visit ? crownEdgeRadius(zone, visitCrownDiameter(visit)) !== null : false;

  // The scene lives as long as the viewer. A WebGL context that cannot be
  // made (blocked, lost, too many) leaves the viewer saying so, not a crash.
  useEffect(() => {
    if (!canvasRef.current) return;
    let scene: TreeViewerScene;
    try {
      scene = new TreeViewerScene({
        container: canvasRef.current,
        onTurntable: setTurning,
        onRanges: setRanges,
      });
    } catch {
      // The external system (the WebGL context) reporting it failed, once.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setStatus("failed");
      return;
    }
    sceneRef.current = scene;
    if (upperLabelRef.current && deepLabelRef.current && crownLabelRef.current) {
      scene.setLabels({
        upper: upperLabelRef.current,
        deep: deepLabelRef.current,
        crown: crownLabelRef.current,
        deepLeader: deepLeaderRef.current ?? undefined,
      });
    }
    return () => {
      scene.dispose();
      sceneRef.current = null;
    };
  }, []);

  // A visit's tree: signed, then the header, then the block (chunk 0 first
  // when it is large).
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene || !visit) return;
    const abort = new AbortController();
    setStatus("loading");
    scene.reset();
    const zoneNow = visitRootZone(visit, {
      irrigation: data.irrigation,
      treeSpecies: data.treeSpecies,
      parcelSpecies: data.parcelSpecies,
    });
    const crownNow = crownEdgeRadius(zoneNow, visitCrownDiameter(visit));
    const show = (block: Parameters<TreeViewerScene["setBlock"]>[0], voxel: number) => {
      if (abort.signal.aborted) return;
      scene.setBlock(block, crownGuide(visit.crown), voxel, zoneNow, crownNow);
      if (!spunRef.current) {
        spunRef.current = true;
        const spin = !prefersReducedMotion();
        scene.setTurntable(spin);
        setTurning(spin);
      }
    };
    (async () => {
      const signed = await signRef.current(data.parcelId, visit.assetId);
      if (abort.signal.aborted) return;
      if (!signed.url) {
        setStatus(signed.capped ? "capped" : "failed");
        return;
      }
      const loaded = await loadTreeCloud(signed.url, data.treeId, {
        signal: abort.signal,
        onPartial: (block, header) => {
          show(block, header.voxel_m);
          setStatus("partial");
        },
      });
      if (abort.signal.aborted) return;
      if (!loaded.block) {
        setStatus("absent");
        return;
      }
      show(loaded.block, loaded.header.voxel_m);
      setStatus("ready");
    })().catch(() => {
      if (!abort.signal.aborted) setStatus("failed");
    });
    return () => abort.abort();
  }, [visit, data.parcelId, data.treeId, data.irrigation, data.treeSpecies, data.parcelSpecies]);

  // A switch keeps the slice kind and moves its value into the new range.
  useEffect(() => {
    if (!ranges || slice.kind === "none") return;
    const r = ranges[slice.kind];
    const v = Math.min(r.max, Math.max(r.min, slice.value));
    sceneRef.current?.setSlice(slice.kind, v);
  }, [ranges, slice]);

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === viewerRef.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const toggleTurntable = useCallback(() => {
    const next = !turning;
    sceneRef.current?.setTurntable(next);
    setTurning(next);
  }, [turning]);

  const toggleSoil = useCallback(() => {
    const next = !soil;
    sceneRef.current?.setSoil(next, !prefersReducedMotion());
    setSoil(next);
    if (!next) setShapeChanged(false);
  }, [soil]);

  // "Şekil taç ölçüsüyle birlikte değişir": on the visit switch that changed
  // the drawn shape while the drawing was on; any other switch clears it.
  const chooseVisit = useCallback(
    (id: string) => {
      const next = data.visits.find((v) => v.id === id);
      const nextZone = next
        ? visitRootZone(next, {
            irrigation: data.irrigation,
            treeSpecies: data.treeSpecies,
            parcelSpecies: data.parcelSpecies,
          })
        : null;
      setShapeChanged(
        soil && zone?.kind === "zone" && nextZone?.kind === "zone" && !sameShape(zone, nextZone),
      );
      setVisitId(id);
    },
    [data.visits, data.irrigation, data.treeSpecies, data.parcelSpecies, soil, zone],
  );

  const chooseSlice = useCallback(
    (kind: SliceKind, value?: number) => {
      const range = kind === "none" ? null : ranges?.[kind];
      const v = range ? Math.min(range.max, Math.max(range.min, value ?? range.initial)) : 0;
      sceneRef.current?.setSlice(kind, v);
      setSlice({ kind, value: v });
      // A slice stops the turntable.
      if (kind !== "none" && turning) {
        sceneRef.current?.setTurntable(false);
        setTurning(false);
      }
    },
    [ranges, turning],
  );

  const toggleFullscreen = useCallback(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void viewer.requestFullscreen().catch(() => undefined);
  }, []);

  const onKey = useCallback((event: React.KeyboardEvent) => {
    const scene = sceneRef.current;
    if (!scene) return;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-KEY_TURN_DEG, 1],
      ArrowRight: [KEY_TURN_DEG, 1],
      ArrowUp: [0, 1 / KEY_ZOOM],
      ArrowDown: [0, KEY_ZOOM],
      "+": [0, 1 / KEY_ZOOM],
      "-": [0, KEY_ZOOM],
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    scene.nudge(move[0], move[1]);
  }, []);

  const sliceRange = slice.kind === "none" ? null : (ranges?.[slice.kind] ?? null);
  const sliceValue = sliceRange
    ? Math.min(sliceRange.max, Math.max(sliceRange.min, slice.value))
    : slice.value;
  const worldVisit = worldBase ? worldVisitFor(visitId, data.worldVisitIds) : null;
  const shown = status === "ready" || status === "partial";
  const note =
    status === "loading"
      ? c.loading
      : status === "partial"
        ? c.partial
        : status === "failed"
          ? c.failed
          : status === "capped"
            ? c.capped
            : status === "absent"
              ? tm.absent
              : null;
  const date = visit ? formatDate(visit.time) : "";

  return (
    <div
      ref={viewerRef}
      className={styles.viewer}
      data-testid="tree-3d-viewer"
      data-status={status}
      data-visit={visitId}
      data-slice={slice.kind}
    >
      <div className={styles.stage}>
        {/* An interactive canvas: arrow keys turn and zoom (described). */}
        <div
          ref={canvasRef}
          className={styles.canvas}
          role="application"
          aria-roledescription={c.canvasRole}
          aria-label={c.canvas(treeCode, date)}
          aria-describedby={keysId}
          tabIndex={0}
          onKeyDown={onKey}
          data-testid="tree-3d-canvas"
        />
        {/* The scene's words over the cut faces (13.12): placed and shown by
            the scene; the fixed label and the text under the viewer carry
            them for screen readers. */}
        <div className={styles.sceneLabels} aria-hidden="true">
          <span ref={upperLabelRef} className={styles.sceneLabel} data-testid="tree-3d-roots-upper">
            {rz.scene_label_upper}
          </span>
          <span ref={deepLabelRef} className={styles.sceneLabel} data-testid="tree-3d-roots-deep">
            {rz.scene_label_deep}
          </span>
          <span ref={crownLabelRef} className={styles.sceneLabel} data-testid="tree-3d-roots-crown">
            {rz.scene_label_crown_edge}
          </span>
          <span ref={deepLeaderRef} className={styles.sceneLeader} />
        </div>
        <p id={keysId} className="sr-only">
          {c.keys}
        </p>
        {note && (
          <p
            className={styles.status}
            role={status === "failed" || status === "capped" ? "alert" : "status"}
            data-testid="tree-3d-note"
          >
            {note}
          </p>
        )}
        {/* Read when it appears or its text changes (polite); fixed over the
            canvas. The live region and the label stay mounted while a visit
            switch loads (only hidden), so an unchanged label is not read
            again. */}
        <div aria-live="polite">
          {soil && zone && (
            <p
              className={styles.rootLabel}
              data-hidden={shown ? undefined : "true"}
              data-testid="tree-3d-roots-label"
            >
              {zone.kind === "zone" ? (
                <>
                  <strong>{rz.label_title}</strong>
                  <span>{rootZoneDetail(zone)}</span>
                </>
              ) : zone.reason === "no_crown" ? (
                rz.no_crown_note
              ) : (
                rz.dead_or_missing_note
              )}
            </p>
          )}
        </div>
        {soil && shown && (
          <p className={styles.soilNote} data-testid="tree-3d-soil-note">
            {rz.soil_note}
          </p>
        )}
        {canFullscreen && (
          <Button
            variant="secondary"
            size="sm"
            className={styles.fullscreen}
            onClick={toggleFullscreen}
            aria-pressed={fullscreen}
            aria-label={fullscreen ? c.exitFullscreen : c.fullscreen}
            title={fullscreen ? c.exitFullscreen : c.fullscreen}
            data-testid="tree-3d-fullscreen"
          >
            <span aria-hidden="true">⛶</span>
          </Button>
        )}
      </div>

      <div className={styles.controls} role="group" aria-label={c.controls}>
        {data.visits.length > 1 && (
          <label className={styles.field}>
            {c.visit}
            <select
              value={visitId}
              onChange={(e) => chooseVisit(e.target.value)}
              data-testid="tree-3d-visit"
            >
              {data.visits.map((v) => (
                <option key={v.id} value={v.id}>
                  {c.visitOption(formatDate(v.time), v.inReview)}
                </option>
              ))}
            </select>
          </label>
        )}
        <Button
          variant="secondary"
          onClick={toggleTurntable}
          aria-pressed={turning}
          disabled={!shown}
          data-testid="tree-3d-turntable"
        >
          {tm.turn}
        </Button>
        <label className={styles.field}>
          {tm.slice}
          <select
            value={slice.kind}
            onChange={(e) => chooseSlice(e.target.value as SliceKind)}
            disabled={!shown}
            data-testid="tree-3d-slice"
          >
            {SLICES.map((k) => (
              <option key={k} value={k}>
                {tm.slices[k]}
              </option>
            ))}
          </select>
        </label>
        <Button
          variant="secondary"
          onClick={toggleSoil}
          aria-pressed={soil}
          disabled={!shown}
          data-testid="tree-3d-soil"
        >
          {rz.toggle_label}
        </Button>
        {worldVisit && (
          <Link
            href={treeWorldHref(worldBase!, worldVisit, data.treeId)}
            className={buttonClass({ variant: "secondary" })}
            title={c.inGardenHint}
            data-testid="tree-3d-world"
          >
            {c.inGarden}
          </Link>
        )}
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
            data-testid="tree-3d-slice-value"
          />
          <output data-testid="tree-3d-slice-text">{sliceText(slice.kind, sliceValue)}</output>
        </label>
      )}
      {/* The measurement lines hide while the soil block is on (13.12); the
          legend explains the yellow dashes then. */}
      {!soil && (
        <p className={`muted ${styles.note}`} data-testid="tree-3d-measures">
          {guide ? c.measures : c.noMeasures}
        </p>
      )}
      {soil && zone?.kind === "zone" && (
        <div className={styles.takeaway} data-testid="tree-3d-roots-takeaway">
          <p>{rz.caption_message}</p>
          <ul className={styles.legend}>
            <li>
              <span className={styles.swatchRoots} aria-hidden="true" />
              {rz.legend_root_zone}
            </li>
            {crownEdge && (
              <li data-testid="tree-3d-roots-legend-crown">
                <span className={styles.swatchCrown} aria-hidden="true" />
                {zone.crownFromVisitDate
                  ? rz.legend_crown_edge_dated(formatDate(zone.crownFromVisitDate))
                  : rz.legend_crown_edge}
              </li>
            )}
          </ul>
        </div>
      )}
      {soil && shapeChanged && (
        <p className={`muted ${styles.note}`} data-testid="tree-3d-roots-changed">
          {rz.shape_changes_note}
        </p>
      )}
      {soil && (
        <details className={styles.rootInfo} data-testid="tree-3d-roots-info">
          <summary>{rz.what}</summary>
          <RootZoneInfo
            treeSpecies={data.treeSpecies}
            parcelSpecies={data.parcelSpecies}
            irrigation={data.irrigation}
          />
        </details>
      )}
    </div>
  );
}

// "Bu nedir?" and the practical note: they follow the tree's species and the
// parcel's irrigation whether the zone is drawn or not (13.13.8).
function RootZoneInfo(site: RootZoneSite) {
  const [first, soil] = rootZoneExplanation(rootZoneSiteRule(site).species);
  const note = practicalNote(site);
  return (
    <>
      <p>{first}</p>
      <p>{soil}</p>
      <p data-testid="tree-3d-roots-practical">
        <em>{note.lead}</em> {note.base}
        {note.extra && ` ${note.extra}`} {note.closing}
      </p>
    </>
  );
}
