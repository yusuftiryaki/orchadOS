"use client";

import { useEffect, useRef, type RefObject } from "react";
import { prefersReducedMotion } from "@/lib/map/motion";
import {
  cellAt,
  type FlowField,
  flowColor,
  type Particle,
  pxPerMetreAt,
  seedParticles,
  step,
  type Streamline,
  streamlines,
} from "@/lib/terrain/flow";
import styles from "./world.module.css";

// The raindrops over the descent's map (İP23, docs/arazi-katmani.md §9a): a
// canvas on top of the map, hidden from assistive technology (the legend says
// what it shows) and transparent to the pointer. Drops live in lon/lat and are
// projected with the map every frame; the trails are cleared whenever the
// camera moves, so nothing drawn for one camera survives into the next.

// What the overlay needs of a MapLibre map (a fake one in tests).
export interface FlowMap {
  project(lngLat: [number, number]): { x: number; y: number };
  getZoom(): number;
  on(type: "move" | "resize" | "remove", listener: () => void): unknown;
  off(type: "move" | "resize" | "remove", listener: () => void): unknown;
}

// One accumulation value (0–100) → one colour, set once per frame.
const COLORS = Array.from({ length: 101 }, (_, acc) => flowColor(acc));
const DOT_PX = 1.5;
const TRAIL_FADE = "rgba(0, 0, 0, 0.08)";
// A frame after a stall (background tab) moves the drops at most this far.
const MAX_DT_FRAMES = 3;

// Starts the drops (or, with reduced motion, draws the static paths once) and
// returns the function that stops them and clears the canvas.
export function startFlow({
  canvas,
  map,
  field,
  reduced = false,
  raf = (cb) => window.requestAnimationFrame(cb),
  caf = (id) => window.cancelAnimationFrame(id),
  rng = Math.random,
  dpr = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1,
}: {
  canvas: HTMLCanvasElement;
  map: FlowMap;
  field: FlowField;
  reduced?: boolean;
  raf?: (cb: FrameRequestCallback) => number;
  caf?: (id: number) => void;
  rng?: () => number;
  dpr?: number;
}): () => void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => {};
  const midLat = (field.bbox[1] + field.bbox[3]) / 2;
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
      byAcc.set(line.acc, [...(byAcc.get(line.acc) ?? []), line]);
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
  const buckets: [number, number][][] = Array.from({ length: 101 }, () => []);
  let last: number | null = null;
  const tick = (now: number) => {
    if (stopped) return;
    const dt = last === null ? 1 : Math.min(MAX_DT_FRAMES, Math.max(0, (now - last) / (1000 / 60)));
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
    const pxPerMetre = pxPerMetreAt(map.getZoom(), midLat);
    for (const bucket of buckets) bucket.length = 0;
    for (let i = 0; i < particles.length; i++) {
      const p = step(field, particles[i]!, pxPerMetre, dt, rng);
      particles[i] = p;
      const { x, y } = map.project([p.lon, p.lat]);
      const cell = cellAt(field, p.lon, p.lat);
      if (cell !== null && onScreen(x, y)) buckets[field.acc[cell]!]!.push([x, y]);
    }
    buckets.forEach((points, acc) => {
      if (points.length === 0) return;
      ctx.fillStyle = COLORS[acc]!;
      ctx.beginPath();
      for (const [x, y] of points) ctx.rect(x - DOT_PX / 2, y - DOT_PX / 2, DOT_PX, DOT_PX);
      ctx.fill();
    });
    frame = raf(tick);
  };

  const onMove = () => {
    if (reduced) drawLines();
    else dirty = true;
  };
  const onResize = () => {
    size();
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
  if (reduced) {
    lines = streamlines(field, rng, pxPerMetreAt(map.getZoom(), midLat));
    drawLines();
  } else {
    particles = seedParticles(field, rng);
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
