import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { CrownGuide } from "@/lib/portal/crown-guide";
import type { TreeCloudBlock } from "@/lib/world/tree-clouds";
import {
  clampToBox,
  CONTEXT_SHARE,
  fitDistance,
  focusCamera,
  focusOf,
  horizontalSlice,
  lowestCamera,
  SLICE_OUTSIDE_SHARE,
  sliceRange,
  turnDeg,
  unionBox,
  verticalSlice,
  zoomLimits,
  type Focus,
  type Slice,
  type SliceKind,
  type TreeBox,
  type V3,
} from "@/lib/world/tree-focus";
import { measureLines, ownBox, ownFlags, toTreeFrame, viewAzimuth } from "@/lib/world/tree-viewer";

// three.js scene of the tree card's 3D (docs/3d-dunya.md §12): one tree's
// block of a tree clouds file as points, its context ground at CONTEXT_SHARE,
// the visit's crown measurements as lines, an orbit round the tree with the
// single-tree mode's camera, zoom limits, turntable and slices (tree-focus.ts).
// Loaded only with the viewer (tree-viewer.tsx, dynamically imported).
//
// Frame: the tree's own (tree-viewer.ts toTreeFrame): metres east, north, up
// from the trunk at its ground. Scene axes: x east, y up, z south.

const FOV_DEG = 50;
// Looking from the south-west at first.
const START_AZIMUTH_DEG = 30;
const BACKGROUND = 0x141813;
const LINE_COLOR = 0xffd34d;

const POINT_VERTEX = /* glsl */ `
  attribute vec3 aLocal;
  attribute vec3 aColor;
  attribute float aOwn;
  uniform float uSize;
  uniform float uScale;
  uniform float uContext;
  uniform float uOutside;
  uniform float uSliceOn;
  uniform vec3 uSliceN;
  uniform float uSliceO;
  uniform float uSliceHalf;
  varying vec3 vColor;
  void main() {
    // tree-focus.ts focusBrightness with the fade done: the tree whole (in a
    // slice, outside it uOutside), the context at uContext.
    float b = 1.0;
    if (aOwn < 0.5) {
      b = uContext;
    } else if (uSliceOn > 0.5 && abs(dot(uSliceN, aLocal) - uSliceO) > uSliceHalf) {
      b = uOutside;
    }
    vColor = aColor * b;
    vec4 mv = modelViewMatrix * vec4(aLocal.x, aLocal.z, -aLocal.y, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(uSize * uScale / -mv.z, 1.0, 14.0);
  }
`;

const POINT_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    if (dot(c, c) > 0.25) discard;
    gl_FragColor = vec4(vColor, 1.0);
  }
`;

// Tree frame (east, north, up) → scene.
const scene3 = ([e, n, u]: V3) => new THREE.Vector3(e, u, -n);
const local3 = (v: THREE.Vector3): V3 => [v.x, -v.z, v.y];

export interface SliceRanges {
  horizontal: { min: number; max: number; initial: number };
  vertical: { min: number; max: number; initial: number };
}

export interface TreeViewerSceneOptions {
  container: HTMLElement;
  // The turntable stopped by a drag or a zoom (the button follows).
  onTurntable: (on: boolean) => void;
  // The slider ranges of the tree on screen (on each new block).
  onRanges: (ranges: SliceRanges | null) => void;
}

export class TreeViewerScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly material: THREE.ShaderMaterial;
  private readonly lines = new THREE.Group();
  private readonly observer: ResizeObserver;
  private points: THREE.Points | null = null;
  private box: TreeBox | null = null;
  private focus: Focus | null = null;
  private guide: CrownGuide | null = null;
  private sliceKind: SliceKind = "none";
  private sliceValue = 0;
  private turning = false;
  private dirty = true;
  private frame = 0;
  private last = 0;
  private disposed = false;

  constructor(private readonly options: TreeViewerSceneOptions) {
    const { container } = options;
    this.renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setClearColor(BACKGROUND);
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = "block";
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";

    this.camera = new THREE.PerspectiveCamera(FOV_DEG, 1, 0.05, 500);
    this.camera.position.set(4, 3, 4);
    this.material = new THREE.ShaderMaterial({
      vertexShader: POINT_VERTEX,
      fragmentShader: POINT_FRAGMENT,
      uniforms: {
        uSize: { value: 0.025 },
        uScale: { value: 400 },
        uContext: { value: CONTEXT_SHARE },
        uOutside: { value: SLICE_OUTSIDE_SHARE },
        uSliceOn: { value: 0 },
        uSliceN: { value: new THREE.Vector3(0, 0, 1) },
        uSliceO: { value: 0 },
        uSliceHalf: { value: 0.15 },
      },
    });
    this.scene.add(this.lines);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = false;
    this.controls.screenSpacePanning = true;
    // A drag or a zoom stops the turntable; it does not start again by itself.
    this.controls.addEventListener("start", () => {
      if (!this.turning) return;
      this.turning = false;
      this.options.onTurntable(false);
    });
    this.controls.addEventListener("change", () => {
      this.constrain();
      this.dirty = true;
    });

    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(container);
    this.resize();
    this.frame = requestAnimationFrame(this.tick);
  }

  // A block of the tree (chunk 0 first, then the whole). The first one frames
  // the camera; later ones keep it and only widen the zoom and pan limits.
  setBlock(block: TreeCloudBlock, guide: CrownGuide | null, voxelM: number) {
    const local = toTreeFrame(block);
    const own = ownFlags(block);
    const colors = new Float32Array(block.color.length);
    for (let i = 0; i < colors.length; i++) colors[i] = block.color[i] / 255;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("aLocal", new THREE.BufferAttribute(local, 3));
    geometry.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute("aOwn", new THREE.BufferAttribute(own, 1));
    // The vertex shader places the points; position only sizes the draw.
    geometry.setAttribute("position", new THREE.BufferAttribute(local, 3));
    geometry.setDrawRange(0, block.count);
    if (this.points) {
      this.points.geometry.dispose();
      this.points.geometry = geometry;
    } else {
      this.points = new THREE.Points(geometry, this.material);
      this.points.frustumCulled = false;
      this.scene.add(this.points);
    }
    this.material.uniforms.uSize.value = Math.max(0.02, voxelM * 1.6);

    const fresh = ownBox(local, block);
    const first = this.box === null;
    this.box = fresh ? (this.box ? unionBox(this.box, fresh) : fresh) : this.box;
    if (this.box) {
      this.focus = focusOf(this.box, [0, 0]);
      if (first) this.frameTree();
      this.applyLimits();
    }
    this.setGuide(guide);
    this.reportRanges();
    this.applySlice();
    this.dirty = true;
  }

  // Back to an empty scene and the framing view (a new visit's tree): the
  // old visit's points and measurement lines go, so a switch that fails
  // (download error, demo cap) does not leave them on screen.
  reset() {
    this.box = null;
    this.focus = null;
    if (this.points) {
      this.scene.remove(this.points);
      this.points.geometry.dispose();
      this.points = null;
    }
    this.guide = null;
    this.clearLines();
    this.options.onRanges(null);
    this.dirty = true;
  }

  setTurntable(on: boolean) {
    this.turning = on;
    this.last = 0;
    this.dirty = true;
  }

  setSlice(kind: SliceKind, value: number) {
    this.sliceKind = kind;
    this.sliceValue = value;
    this.applySlice();
    this.dirty = true;
  }

  // Keyboard: turn round the tree (degrees, clockwise seen from above) or
  // zoom (a factor of the distance, within the limits). Stops the turntable.
  nudge(turnDegrees: number, zoomFactor = 1) {
    if (this.turning) {
      this.turning = false;
      this.options.onTurntable(false);
    }
    const target = this.controls.target;
    const offset = this.camera.position.clone().sub(target);
    offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), (-turnDegrees * Math.PI) / 180);
    const d = offset.length() * zoomFactor;
    offset.setLength(Math.min(this.controls.maxDistance, Math.max(this.controls.minDistance, d)));
    this.camera.position.copy(target).add(offset);
    this.camera.lookAt(target);
    this.constrain();
    this.dirty = true;
  }

  // The canvas (fullscreen, aria-label).
  get canvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.controls.dispose();
    this.points?.geometry.dispose();
    this.material.dispose();
    this.clearLines();
    this.renderer.dispose();
    // Free the WebGL context now (Chromium keeps at most 16).
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  private frameTree() {
    if (!this.focus) return;
    const aspect = this.aspect();
    const eye = focusCamera(this.focus, FOV_DEG, aspect, START_AZIMUTH_DEG);
    this.camera.position.copy(scene3(eye));
    this.controls.target.copy(scene3(this.focus.target));
    this.controls.update();
  }

  private applyLimits() {
    if (!this.focus) return;
    const fit = fitDistance(this.focus.radius, FOV_DEG, this.aspect());
    const { min, max } = zoomLimits(this.focus.radius, fit);
    this.controls.minDistance = min;
    this.controls.maxDistance = max;
  }

  // Panning keeps the target in the tree's box; the camera stays above the
  // ground's allowance.
  private constrain() {
    if (!this.box) return;
    const t = local3(this.controls.target);
    const clamped = clampToBox(t, this.box);
    if (clamped.some((v, k) => v !== t[k])) {
      const d = scene3(clamped).sub(this.controls.target);
      this.controls.target.add(d);
      this.camera.position.add(d);
    }
    const low = lowestCamera(0);
    if (this.camera.position.y < low) this.camera.position.y = low;
  }

  private setGuide(guide: CrownGuide | null) {
    this.guide = guide;
    this.clearLines();
    const drawn = measureLines(guide);
    if (!drawn) return;
    const toScene = (flat: number[]) => {
      const out: number[] = [];
      for (let i = 0; i < flat.length; i += 3) out.push(flat[i], flat[i + 2], -flat[i + 1]);
      return out;
    };
    const solid = new THREE.BufferGeometry();
    solid.setAttribute("position", new THREE.Float32BufferAttribute(toScene(drawn.solid), 3));
    this.lines.add(
      new THREE.LineSegments(solid, new THREE.LineBasicMaterial({ color: LINE_COLOR })),
    );
    if (drawn.base) {
      const base = new THREE.BufferGeometry();
      base.setAttribute("position", new THREE.Float32BufferAttribute(toScene(drawn.base), 3));
      const dashed = new THREE.LineSegments(
        base,
        new THREE.LineDashedMaterial({ color: LINE_COLOR, dashSize: 0.15, gapSize: 0.1 }),
      );
      dashed.computeLineDistances();
      this.lines.add(dashed);
    }
  }

  private clearLines() {
    for (const child of [...this.lines.children]) {
      const line = child as THREE.LineSegments;
      line.geometry.dispose();
      (line.material as THREE.Material).dispose();
    }
    this.lines.clear();
  }

  private reportRanges() {
    if (!this.box || !this.focus) {
      this.options.onRanges(null);
      return;
    }
    const middle = this.guide ? this.guide.bracketM : null;
    this.options.onRanges({
      horizontal: sliceRange("horizontal", this.box, 0, this.focus.radius, middle),
      vertical: sliceRange("vertical", this.box, 0, this.focus.radius),
    });
  }

  private currentSlice(): Slice | null {
    if (this.sliceKind === "horizontal") return horizontalSlice(0, this.sliceValue);
    if (this.sliceKind === "vertical") {
      const az = viewAzimuth(local3(this.camera.position), local3(this.controls.target));
      return verticalSlice([0, 0], az, this.sliceValue);
    }
    return null;
  }

  private applySlice() {
    const u = this.material.uniforms;
    const slice = this.currentSlice();
    u.uSliceOn.value = slice ? 1 : 0;
    if (!slice) return;
    (u.uSliceN.value as THREE.Vector3).set(...slice.normal);
    u.uSliceO.value = slice.offset;
    u.uSliceHalf.value = slice.half;
  }

  private aspect() {
    const { clientWidth: w, clientHeight: h } = this.options.container;
    return w > 0 && h > 0 ? w / h : 1;
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.options.container;
    if (w === 0 || h === 0) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    // Pixels per metre at 1 m (gl_PointSize = size × scale / depth).
    const px = h * this.renderer.getPixelRatio();
    this.material.uniforms.uScale.value = px / (2 * Math.tan((FOV_DEG * Math.PI) / 360));
    this.applyLimits();
    this.dirty = true;
  }

  private readonly tick = (now: number) => {
    if (this.disposed) return;
    this.frame = requestAnimationFrame(this.tick);
    if (this.turning) {
      const dt = this.last ? Math.min(100, now - this.last) : 0;
      this.last = now;
      if (dt > 0) {
        const target = this.controls.target;
        const offset = this.camera.position.clone().sub(target);
        // Clockwise seen from above, like the world's turntable.
        offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), (-turnDeg(dt) * Math.PI) / 180);
        this.camera.position.copy(target).add(offset);
        this.camera.lookAt(target);
        this.dirty = true;
      }
    }
    if (!this.dirty) return;
    this.dirty = false;
    // The vertical slice faces the camera, turning with it.
    if (this.sliceKind === "vertical") this.applySlice();
    this.renderer.render(this.scene, this.camera);
  };
}
