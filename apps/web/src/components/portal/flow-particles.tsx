"use client";

import { useEffect, useRef, type RefObject } from "react";
import { prefersReducedMotion } from "@/lib/map/motion";
import {
  FLOW_PARTICLES,
  type FlowField,
  flowColor,
  type Particle,
  pxPerMetreAt,
  seedParticles,
  step,
  STREAMLINES,
  type Streamline,
  streamlines,
  visibleCells,
} from "@/lib/terrain/flow";
import styles from "./world.module.css";

// The raindrops over the descent's map (İP23, docs/arazi-katmani.md §9a): a
// canvas on top of the map, hidden from assistive technology (the legend says
// what it shows) and transparent to the pointer. Drops live in lon/lat and are
// projected with the map every frame; the trails are cleared whenever the
// camera moves, so nothing drawn for one camera survives into the next. Drops
// (re)spawn in the cells the camera looks at, so a phone's narrow view is as
// dense as a wide one.

// What the overlay needs of a MapLibre map (a fake one in tests).
export interface FlowMap {
  project(lngLat: [number, number]): { x: number; y: number };
  getZoom(): number;
  getBounds(): { getWest(): number; getSouth(): number; getEast(): number; getNorth(): number };
  on(type: "move" | "resize" | "remove", listener: () => void): unknown;
  off(type: "move" | "resize" | "remove", listener: () => void): unknown;
}

// One accumulation value (0–100) → one colour, set once per frame.
const COLORS = Array.from({ length: 101 }, (_, acc) => flowColor(acc));
const DOT_PX = 1.5;
const TRAIL_FADE = "rgba(0, 0, 0, 0.08)";
// A frame after a stall (background tab) moves the drops at most this far.
const MAX_DT_FRAMES = 3;
// Sharper than this costs fill rate on phones and is not seen in 1.5 px dots.
const MAX_DPR = 2;

// Starts the drops (or, with reduced motion, draws the static paths once) and
// returns the function that stops them and clears the canvas. `count` and
// `speed` scale the rain (the replay, İP24: lib/replay/weather.ts RAIN_DROPS);
// with reduced motion the static paths scale with `count`.
export function startFlow({
  canvas,
  map,
  field,
  reduced = false,
  count = FLOW_PARTICLES,
  speed = 1,
  raf = (cb) => window.requestAnimationFrame(cb),
  caf = (id) => window.cancelAnimationFrame(id),
  rng = Math.random,
  dpr: dprIn = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1,
}: {
  canvas: HTMLCanvasElement;
  map: FlowMap;
  field: FlowField;
  reduced?: boolean;
  count?: number;
  speed?: number;
  raf?: (cb: FrameRequestCallback) => number;
  caf?: (id: number) => void;
  rng?: () => number;
  dpr?: number;
}): () => void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => {};
  const dpr = Math.min(MAX_DPR, dprIn);
  const midLat = (field.bbox[1] + field.bbox[3]) / 2;
  // Where drops (re)spawn: recomputed at most once per frame after the camera moved.
  const inView = () => {
    const b = map.getBounds();
    return visibleCells(field, [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]);
  };
  let cells: number[] = [];
  let boundsDirty = false;
  let width = 0;
  let height = 0;
  let dirty = true;
  let frame: number | null = null;
  let stopped = false;

  const size = () => {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    // Setting the size resets the context: draw in CSS pixels again.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    dirty = true;
  };
  const onScreen = (x: number, y: number) =>
    x >= -DOT_PX && y >= -DOT_PX && x <= width + DOT_PX && y <= height + DOT_PX;

  // Reduced motion: paths traced once in lon/lat, re-projected on every redraw.
  let lines: Streamline[] = [];
  const drawLines = () => {
    ctx.clearRect(0, 0, width, height);
    ctx.lineWidth = DOT_PX;
    ctx.lineCap = "round";
    const byAcc = new Map<number, Streamline[]>();
    for (const line of lines) {
      if (line.points.length < 2) continue;
      let group = byAcc.get(line.acc);
      if (!group) byAcc.set(line.acc, (group = []));
      group.push(line);
    }
    for (const [acc, group] of byAcc) {
      ctx.strokeStyle = COLORS[acc]!;
      ctx.beginPath();
      for (const line of group) {
        line.points.forEach((point, i) => {
          const { x, y } = map.project(point as [number, number]);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
      }
      ctx.stroke();
    }
  };

  // Animation: 2000 drops, trails faded by erasing a little of the canvas.
  let particles: Particle[] = [];
  // Per accumulation value, the frame's dots as flat x, y pairs.
  const buckets: number[][] = Array.from({ length: 101 }, () => []);
  let last: number | null = null;
  const tick = (now: number) => {
    if (stopped) return;
    const dt =
      speed *
      (last === null ? 1 : Math.min(MAX_DT_FRAMES, Math.max(0, (now - last) / (1000 / 60))));
    last = now;
    if (dirty) {
      ctx.clearRect(0, 0, width, height);
      dirty = false;
    } else {
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = TRAIL_FADE;
      ctx.fillRect(0, 0, width, height);
      ctx.globalCompositeOperation = "source-over";
    }
    if (boundsDirty) {
      cells = inView();
      boundsDirty = false;
    }
    const pxPerMetre = pxPerMetreAt(map.getZoom(), midLat);
    for (const bucket of buckets) bucket.length = 0;
    for (const p of particles) {
      step(field, p, pxPerMetre, dt, rng, cells);
      const { x, y } = map.project([p.lon, p.lat]);
      if (onScreen(x, y)) buckets[field.acc[p.cell]!]!.push(x, y);
    }
    for (let acc = 0; acc < buckets.length; acc++) {
      const points = buckets[acc]!;
      if (points.length === 0) continue;
      ctx.fillStyle = COLORS[acc]!;
      ctx.beginPath();
      for (let i = 0; i < points.length; i += 2) {
        ctx.rect(points[i]! - DOT_PX / 2, points[i + 1]! - DOT_PX / 2, DOT_PX, DOT_PX);
      }
      ctx.fill();
    }
    frame = raf(tick);
  };

  const onMove = () => {
    if (reduced) drawLines();
    else {
      dirty = true;
      boundsDirty = true;
    }
  };
  const onResize = () => {
    size();
    boundsDirty = true;
    if (reduced) drawLines();
  };
  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (frame !== null) caf(frame);
    frame = null;
    map.off("move", onMove);
    map.off("resize", onResize);
    map.off("remove", stop);
    ctx.clearRect(0, 0, width, height);
  };

  size();
  map.on("move", onMove);
  map.on("resize", onResize);
  map.on("remove", stop);
  cells = inView();
  if (reduced) {
    const pxPerMetre = pxPerMetreAt(map.getZoom(), midLat);
    const n = Math.round((STREAMLINES * count) / FLOW_PARTICLES);
    lines = streamlines(field, rng, pxPerMetre, n, undefined, cells);
    drawLines();
  } else {
    particles = seedParticles(field, rng, count, cells);
    frame = raf(tick);
  }
  return stop;
}

export default function FlowParticles({
  mapRef,
  field,
}: {
  mapRef: RefObject<FlowMap | null>;
  field: FlowField;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const map = mapRef.current;
    if (!canvas || !map) return;
    return startFlow({ canvas, map, field, reduced: prefersReducedMotion() });
  }, [mapRef, field]);
  return (
    <canvas
      ref={canvasRef}
      className={styles.flowCanvas}
      aria-hidden="true"
      data-testid="flow-particles"
    />
  );
}
