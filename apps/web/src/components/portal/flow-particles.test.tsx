import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { FlowField } from "@/lib/terrain/flow";
import { FlowLegend } from "./flow-legend";
import FlowParticles, { type FlowMap, startFlow } from "./flow-particles";

// The canvas overlay without a DOM: a fake map (project is a plain linear
// mapping), a recording 2D context and a fake requestAnimationFrame.

const FIELD: FlowField = {
  bbox: [37.0, 37.0, 37.01, 37.01],
  cols: 10,
  rows: 10,
  dir: Array(100).fill(45),
  speed: Array(100).fill(60),
  acc: Array(100).fill(30),
};

function fakeContext() {
  const calls: string[] = [];
  const ctx = new Proxy({ calls } as Record<string, unknown>, {
    get(target, key) {
      if (key in target) return target[key as string];
      return () => {
        calls.push(String(key));
      };
    },
    set(target, key, value) {
      target[key as string] = value;
      if (key === "globalCompositeOperation") calls.push(`gco:${value}`);
      return true;
    },
  });
  return { ctx, calls };
}

function fakeCanvas() {
  const { ctx, calls } = fakeContext();
  const canvas = {
    clientWidth: 400,
    clientHeight: 300,
    width: 0,
    height: 0,
    getContext: () => ctx,
  } as unknown as HTMLCanvasElement;
  return { canvas, calls };
}

type Bounds = [number, number, number, number];

function fakeMap(bounds: Bounds = [36.99, 36.99, 37.02, 37.02]) {
  const handlers = new Map<string, Set<() => void>>();
  const map: FlowMap & { emit: (type: string) => void; listeners: () => number } = {
    // 0.01° → 400 px across, north up.
    project: vi.fn(([lon, lat]: [number, number]) => ({
      x: (lon - 37) * 40_000,
      y: (37.01 - lat) * 30_000,
    })),
    getZoom: () => 15,
    getBounds: vi.fn(() => ({
      getWest: () => bounds[0],
      getSouth: () => bounds[1],
      getEast: () => bounds[2],
      getNorth: () => bounds[3],
    })),
    on: (type, fn) => {
      if (!handlers.has(type)) handlers.set(type, new Set());
      handlers.get(type)!.add(fn);
    },
    off: (type, fn) => {
      handlers.get(type)?.delete(fn);
    },
    emit: (type) => handlers.get(type)?.forEach((fn) => fn()),
    listeners: () => [...handlers.values()].reduce((n, s) => n + s.size, 0),
  };
  return map;
}

function fakeFrames() {
  let next = 1;
  const queue = new Map<number, FrameRequestCallback>();
  return {
    raf: vi.fn((cb: FrameRequestCallback) => {
      const id = next++;
      queue.set(id, cb);
      return id;
    }),
    caf: vi.fn((id: number) => {
      queue.delete(id);
    }),
    pending: () => queue.size,
    run(now: number) {
      const callbacks = [...queue.values()];
      queue.clear();
      callbacks.forEach((cb) => cb(now));
    },
  };
}

describe("FlowParticles", () => {
  it("renders a hidden canvas the pointer goes through", () => {
    const html = renderToStaticMarkup(<FlowParticles mapRef={{ current: null }} field={FIELD} />);
    expect(html).toMatch(/^<canvas /);
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('data-testid="flow-particles"');
  });

  it("animates with requestAnimationFrame and cancels the loop when stopped", () => {
    const { canvas, calls } = fakeCanvas();
    const map = fakeMap();
    const frames = fakeFrames();
    const stop = startFlow({ canvas, map, field: FIELD, raf: frames.raf, caf: frames.caf, dpr: 2 });

    expect(canvas.width).toBe(800);
    expect(canvas.height).toBe(600);
    expect(frames.raf).toHaveBeenCalledTimes(1);
    frames.run(16);
    frames.run(33);
    expect(frames.raf).toHaveBeenCalledTimes(3);
    // Every particle is projected each frame: nothing cached in screen space.
    expect(map.project).toHaveBeenCalledTimes(2 * 2000);
    // Trails fade with destination-out, then the dots are drawn on top.
    expect(calls).toContain("gco:destination-out");
    expect(calls).toContain("fill");

    stop();
    expect(frames.caf).toHaveBeenCalledWith(3);
    expect(frames.pending()).toBe(0);
    expect(map.listeners()).toBe(0);
    frames.run(50);
    expect(frames.raf).toHaveBeenCalledTimes(3);
  });

  it("keeps the canvas at most twice the CSS size on dense screens", () => {
    const { canvas } = fakeCanvas();
    const frames = fakeFrames();
    const stop = startFlow({
      canvas,
      map: fakeMap(),
      field: FIELD,
      raf: frames.raf,
      caf: frames.caf,
      dpr: 3,
    });
    expect(canvas.width).toBe(800);
    expect(canvas.height).toBe(600);
    stop();
  });

  it("spawns drops where the camera looks, re-reading the view once per frame", () => {
    const { canvas } = fakeCanvas();
    // The north-west quadrant of the field.
    const map = fakeMap([36.99, 37.005, 37.005, 37.02]);
    const frames = fakeFrames();
    const stop = startFlow({ canvas, map, field: FIELD, raf: frames.raf, caf: frames.caf });
    expect(map.getBounds).toHaveBeenCalledTimes(1);
    frames.run(16);
    // Dir 45 moves them north-east by a few metres at most in a frame.
    for (const [[lon, lat]] of vi.mocked(map.project).mock.calls) {
      expect(lon).toBeLessThan(37.00505);
      expect(lat).toBeGreaterThan(37.005);
    }
    map.emit("move");
    map.emit("move");
    map.emit("resize");
    expect(map.getBounds).toHaveBeenCalledTimes(1);
    frames.run(33);
    expect(map.getBounds).toHaveBeenCalledTimes(2);
    frames.run(50);
    expect(map.getBounds).toHaveBeenCalledTimes(2);
    stop();
  });

  it("scales the rain: fewer drops, faster (the replay, İP24)", () => {
    // The first frame's latitude of the first drop at a speed (rng fixed: the
    // same drop in the same place every time).
    const latAfterOneFrame = (speed: number) => {
      const map = fakeMap();
      const frames = fakeFrames();
      const stop = startFlow({
        canvas: fakeCanvas().canvas,
        map,
        field: FIELD,
        raf: frames.raf,
        caf: frames.caf,
        count: 400,
        speed,
        rng: () => 0.5,
      });
      frames.run(16);
      expect(map.project).toHaveBeenCalledTimes(400);
      stop();
      return vi.mocked(map.project).mock.calls[0]![0][1];
    };
    const still = latAfterOneFrame(0);
    const one = latAfterOneFrame(1);
    const two = latAfterOneFrame(2);
    expect(one).toBeGreaterThan(still);
    expect(two - still).toBeCloseTo(2 * (one - still), 10);
  });

  it("scales the static paths with the count under reduced motion", () => {
    const { canvas, calls } = fakeCanvas();
    const map = fakeMap();
    const stop = startFlow({ canvas, map, field: FIELD, reduced: true, count: 0 });
    expect(calls.filter((c) => c === "stroke")).toHaveLength(0);
    stop();
  });

  it("stops by itself when the map is removed", () => {
    const { canvas } = fakeCanvas();
    const map = fakeMap();
    const frames = fakeFrames();
    startFlow({ canvas, map, field: FIELD, raf: frames.raf, caf: frames.caf, dpr: 1 });
    map.emit("remove");
    expect(frames.pending()).toBe(0);
    expect(map.listeners()).toBe(0);
  });

  it("clears the trails when the camera moves", () => {
    const { canvas, calls } = fakeCanvas();
    const map = fakeMap();
    const frames = fakeFrames();
    const stop = startFlow({ canvas, map, field: FIELD, raf: frames.raf, caf: frames.caf });
    frames.run(16);
    calls.length = 0;
    map.emit("move");
    frames.run(33);
    expect(calls).toContain("clearRect");
    expect(calls).not.toContain("gco:destination-out");
    stop();
  });

  it("under reduced motion draws static lines once and never requests a frame", () => {
    const { canvas, calls } = fakeCanvas();
    const map = fakeMap();
    const frames = fakeFrames();
    const stop = startFlow({
      canvas,
      map,
      field: FIELD,
      reduced: true,
      raf: frames.raf,
      caf: frames.caf,
    });
    expect(frames.raf).not.toHaveBeenCalled();
    expect(calls).toContain("stroke");
    expect(calls.filter((c) => c === "moveTo").length).toBeGreaterThan(0);
    expect(calls.filter((c) => c === "moveTo").length).toBeLessThanOrEqual(400);
    // Redrawn (re-projected) when the camera moves, still without a frame loop.
    calls.length = 0;
    map.emit("move");
    expect(calls).toContain("stroke");
    expect(frames.raf).not.toHaveBeenCalled();
    stop();
    expect(map.listeners()).toBe(0);
  });
});

describe("FlowLegend", () => {
  it("names the layer and says it is not a measurement", () => {
    const html = renderToStaticMarkup(<FlowLegend />);
    expect(html).toContain('data-testid="flow-legend"');
    expect(html).toContain("Yağmur suyunun yolu");
    expect(html).toContain(
      "Yükseklik verisinden çizildi, ölçüm değil. Kaynak: Google GEM-15, Copernicus GLO-30.",
    );
  });
});
