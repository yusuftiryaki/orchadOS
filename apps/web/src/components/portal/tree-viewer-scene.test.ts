// @vitest-environment jsdom
import * as THREE from "three";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { rootZone, type RootZone } from "@/lib/world/root-zone";
import type { TreeCloudBlock } from "@/lib/world/tree-clouds";

// The scene's camera and zoom limits with the soil block (docs/3d-dunya.md
// §13) without WebGL: the renderer is a stub, the rest is three.js.
vi.mock("three", async (importOriginal) => {
  const actual = await importOriginal<typeof import("three")>();
  class FakeRenderer {
    domElement = document.createElement("canvas");
    setPixelRatio() {}
    setClearColor() {}
    setSize() {}
    getPixelRatio() {
      return 1;
    }
    render() {}
    dispose() {}
    forceContextLoss() {}
  }
  return { ...actual, WebGLRenderer: FakeRenderer };
});

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  globalThis.requestAnimationFrame = () => 0;
  globalThis.cancelAnimationFrame = () => undefined;
});

// A 3 m tree on flat ground: a column of points, then context points on the
// ground out to 3 m.
function block(): TreeCloudBlock {
  const tree: number[] = [];
  for (let z = 0; z <= 3; z += 0.1) tree.push(0.6 * Math.cos(z * 7), 0.6 * Math.sin(z * 7), z);
  const context: number[] = [];
  for (let x = -3; x <= 3; x += 0.25)
    for (let y = -3; y <= 3; y += 0.25) if (Math.hypot(x, y) <= 3) context.push(x, y, 0);
  const enu = new Float32Array([...tree, ...context]);
  const count = enu.length / 3;
  const pointCount = tree.length / 3;
  return {
    entry: {
      tree_id: "t",
      offset: 0,
      byte_length: 0,
      point_count: pointCount,
      context_count: count - pointCount,
      chunks: [
        { offset: 0, byte_length: 0, point_count: 0 },
        { offset: 0, byte_length: 0, point_count: 0 },
      ] as unknown as TreeCloudBlock["entry"]["chunks"],
      quantization: { min: [0, 0, 0], scale: [1, 1, 1] },
      trunk: [0, 0],
      ground_z: 0,
      context_radius_m: 3,
    },
    count,
    pointCount,
    contextCount: count - pointCount,
    enu,
    color: new Uint8Array(count * 3).fill(120),
  };
}

const zone: RootZone = rootZone({
  crownDiameterM: 4,
  treeHeightM: 3,
  irrigation: "rainfed",
  generalClass: null,
  crownFromVisitDate: null,
});

async function makeScene() {
  const { TreeViewerScene } = await import("./tree-viewer-scene");
  const container = document.createElement("div");
  Object.defineProperty(container, "clientWidth", { value: 600 });
  Object.defineProperty(container, "clientHeight", { value: 400 });
  const scene = new TreeViewerScene({
    container,
    onTurntable: () => undefined,
    onRanges: () => undefined,
  });
  const inner = scene as unknown as {
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
  };
  const distance = () => inner.camera.position.distanceTo(inner.controls.target);
  return { scene, controls: inner.controls, distance };
}

describe("TreeViewerScene with the soil block", () => {
  it("frames a visit loaded with the block on with the block, its limit holding it", async () => {
    const off = await makeScene();
    off.scene.setBlock(block(), null, 0.05, zone);
    const treeOnly = { distance: off.distance(), max: off.controls.maxDistance };

    const on = await makeScene();
    on.scene.setBlock(block(), null, 0.05, zone);
    on.scene.setSoil(true, false);
    const framed = { distance: on.distance(), max: on.controls.maxDistance };
    expect(framed.distance).toBeGreaterThan(treeOnly.distance);
    expect(framed.max).toBeGreaterThan(treeOnly.max);

    // A visit switch: reset, then the new visit's single block.
    on.scene.reset();
    on.scene.setBlock(block(), null, 0.05, zone);
    expect(on.distance()).toBeCloseTo(framed.distance, 3);
    expect(on.controls.maxDistance).toBeCloseTo(framed.max, 3);
    on.scene.dispose();
    off.scene.dispose();
  });

  it("turning the block off keeps the camera; the limit follows the zoom in", async () => {
    const { scene, controls, distance } = await makeScene();
    scene.setBlock(block(), null, 0.05, zone);
    const treeMax = controls.maxDistance;
    scene.setSoil(true, false);
    // Zoomed all the way out with the block on.
    scene.nudge(0, 100);
    const far = distance();
    expect(far).toBeGreaterThan(treeMax);

    scene.setSoil(false);
    expect(distance()).toBeCloseTo(far, 6);
    expect(controls.maxDistance).toBeGreaterThanOrEqual(far - 1e-6);
    // A zoom out does not move it; the next zoom in lowers the limit with it.
    scene.nudge(0, 2);
    expect(distance()).toBeCloseTo(far, 6);
    scene.nudge(0, 1 / 1.15);
    expect(controls.maxDistance).toBeCloseTo(distance(), 6);
    // Zoomed in past the tree's limit: the tree's limit again.
    scene.nudge(0, 0.2);
    expect(controls.maxDistance).toBeCloseTo(treeMax, 6);
    scene.dispose();
  });
});

describe("TreeViewerScene's words in the scene (13.12)", () => {
  const labels = () => ({
    upper: document.createElement("span"),
    deep: document.createElement("span"),
    crown: document.createElement("span"),
  });
  const shown = (el: HTMLElement) => el.style.visibility === "visible";

  it("shows the three words only with the soil block on", async () => {
    const { scene } = await makeScene();
    const els = labels();
    scene.setLabels(els);
    scene.setBlock(block(), null, 0.05, zone, 2);
    expect([els.upper, els.deep, els.crown].some(shown)).toBe(false);
    scene.setSoil(true, false);
    expect(shown(els.upper)).toBe(true);
    expect(shown(els.deep)).toBe(true);
    expect(shown(els.crown)).toBe(true);
    scene.setSoil(false);
    expect([els.upper, els.deep, els.crown].some(shown)).toBe(false);
    scene.dispose();
  });

  it("has no crown-edge word without a measured crown edge", async () => {
    const { scene } = await makeScene();
    const els = labels();
    scene.setLabels(els);
    scene.setBlock(block(), null, 0.05, zone, null);
    scene.setSoil(true, false);
    expect(shown(els.upper)).toBe(true);
    expect(shown(els.crown)).toBe(false);
    scene.dispose();
  });
});
