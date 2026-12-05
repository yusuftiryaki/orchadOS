import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { CrownGuide } from "@/lib/portal/crown-guide";
import {
  edgeAlpha,
  groundSurface,
  heightAt,
  shadeAt,
  smoothShadeAt,
  surfaceRadius,
  type GroundSurface,
} from "@/lib/world/ground-surface";
import { ROOT_ZONE_COLOR, SOIL_BLOCK_DEPTH_M, type RootZone } from "@/lib/world/root-zone";
import {
  DEEP_MAX_OPACITY,
  EDGE_FADE_FRACTION,
  FIBRE_UNDERLAY,
  rootLabelAnchors,
  soilBlockRadius,
  UPPER_MAX_OPACITY,
} from "@/lib/world/root-zone-display";
import {
  cutQuarter,
  easeInOut,
  inCutQuarter,
  SOIL_CAMERA_MS,
  SOIL_COLOR,
  SOIL_DARKEN,
  soilPullBack,
  soilRadius,
  softMaxDistance,
  type CutQuarter,
} from "@/lib/world/soil-view";
import type { TreeCloudBlock } from "@/lib/world/tree-clouds";
import {
  clampToBox,
  contextRadius,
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
// The measured ground surface (ground-surface.ts, always on), and behind one
// toggle the soil block with its camera-facing quarter cut away and the
// schematic root zone (root-zone.ts `root-zone-v1`) painted on the two cut
// faces as hair-root strokes, the measured crown edge as yellow dashes and
// three words anchored in the scene (root-zone-display.ts):
// docs/3d-dunya.md §13, docs/uzman-ajan-onerileri.md section 13 (13.12).
//
// Frame: the tree's own (tree-viewer.ts toTreeFrame): metres east, north, up
// from the trunk at its ground. Scene axes: x east, y up, z south.

const FOV_DEG = 50;
// Looking from the south-west at first.
const START_AZIMUTH_DEG = 30;
const BACKGROUND = 0x141813;
const LINE_COLOR = 0xffd34d;

// The ground mesh sits this far under the surface (context points over it
// read as grass); its rings are this far apart, with this many segments.
const GROUND_DROP_M = 0.02;
const GROUND_RING_M = 0.25;
const GROUND_SEGMENTS = 96;
// The cut faces of the soil block step along the surface's profile this far.
const CUT_STEP_M = 0.25;
// Render order: points, ground, then the soil block with the root zone.
const ORDER_GROUND = 1;
const ORDER_SOIL = 2;
// The crown-edge dashes: length, gap and width (metres), lifted this far off
// the ground and the cut faces.
const DASH_M = 0.14;
const DASH_GAP_M = 0.09;
const DASH_WIDTH_M = 0.035;
const DASH_LIFT_M = 0.012;
// Words in the scene: hidden when the anchor is this far (NDC) past the edge,
// when their face is seen more edge-on than this (cosine between the face's
// normal and the way to the camera: about 72°, e.g. from above), and when
// one would cover another already placed.
const LABEL_MARGIN = 0.02;
const LABEL_MIN_FACING = 0.3;

const srgb = (hex: string) => {
  const c = new THREE.Color();
  c.setHex(parseInt(hex.slice(1), 16), THREE.NoColorSpace);
  return new THREE.Vector3(c.r, c.g, c.b);
};

// The camera-facing quarter (soil-view.ts cutQuarter, inCutQuarter).
const CUT_GLSL = /* glsl */ `
  uniform float uCutOn;
  uniform vec2 uCutA;
  uniform vec2 uCutB;
  bool inCut(vec2 p) {
    return uCutOn > 0.5 && dot(p, uCutA) > 0.0 && dot(p, uCutB) > 0.0;
  }
`;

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
  ${CUT_GLSL}
  void main() {
    // With the soil block on, the context's points go: the block's smooth
    // ground stands for them (no speckle) and nothing shows outside it.
    if (aOwn < 0.5 && uCutOn > 0.5) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 0.0;
      return;
    }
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

// The measured ground: unlit vertex colours (interpolated cells already
// dimmed), the round edge fading out unless the soil block is on, the whole
// surface at uDim in a slice like the tree's points outside it, and nothing
// in the cut-away quarter. With the block on: the smoothed colours
// (ground-surface.ts smoothShadeAt) and nothing past the block's rim.
const GROUND_VERTEX = /* glsl */ `
  attribute vec3 aLocal;
  attribute vec3 aColor;
  attribute vec3 aSmooth;
  attribute float aAlpha;
  uniform float uSmooth;
  varying vec3 vLocal;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vLocal = aLocal;
    vColor = mix(aColor, aSmooth, uSmooth);
    vAlpha = aAlpha;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(aLocal.x, aLocal.z, -aLocal.y, 1.0);
  }
`;

const GROUND_FRAGMENT = /* glsl */ `
  uniform float uDim;
  uniform float uEdgeOn;
  uniform float uBlockR;
  varying vec3 vLocal;
  varying vec3 vColor;
  varying float vAlpha;
  ${CUT_GLSL}
  void main() {
    if (inCut(vLocal.xy)) discard;
    if (uCutOn > 0.5 && length(vLocal.xy) > uBlockR) discard;
    float a = mix(1.0, vAlpha, uEdgeOn);
    if (a <= 0.0) discard;
    gl_FragColor = vec4(vColor * uDim, a);
  }
`;

// The soil block: one flat colour, slightly darker downwards, whole in the
// upper half and fading to nothing at the bottom (soil-view.ts soilAlpha);
// the walls are cut in the camera-facing quarter, the cut faces are not.
//
// On the two cut faces the schematic root zone is painted as a cross-section
// (root-zone-display.ts upperOpacity, deepOpacity, rootCoverage; 13.12):
// r the distance from the trunk along the face, d the depth below the local
// surface (aGround: the surface's height over the vertex), `below` the depth
// under the trunk's ground. Each layer's opacity (upper ≤ 85 %, deep ≤ 45 %,
// edges fading over the outer 15 %) is filled with cream hair-root strokes:
// wavy, branching, tapering lines from value noise (deterministic, no
// texture), mostly outwards in the upper band, sparser and downwards in the
// deep layer, over a faint underlay.
const SOIL_VERTEX = /* glsl */ `
  attribute vec3 aLocal;
  attribute float aShade;
  attribute float aCuttable;
  attribute float aGround;
  varying vec3 vLocal;
  varying float vShade;
  varying float vCuttable;
  varying float vGround;
  void main() {
    vLocal = aLocal;
    vShade = aShade;
    vCuttable = aCuttable;
    vGround = aGround;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(aLocal.x, aLocal.z, -aLocal.y, 1.0);
  }
`;

const SOIL_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uTop;
  uniform float uDepth;
  uniform float uDarken;
  uniform float uDim;
  uniform float uZoneOn;
  uniform float uR1;
  uniform float uD1;
  uniform float uR2;
  uniform float uD2;
  uniform float uUpperMax;
  uniform float uDeepMax;
  uniform float uFadeShare;
  uniform float uUnderlay;
  uniform vec3 uRootColor;
  varying vec3 vLocal;
  varying float vShade;
  varying float vCuttable;
  varying float vGround;
  ${CUT_GLSL}
  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }
  // One family of strokes (q: metres along the face, metres down) running
  // at angle (radians below the outward horizontal), lanes spacing metres
  // apart, bent by noise, broken into segments (about segments noise
  // cells per metre along the lane) where the noise is under keep, tapering
  // to a point at both ends (root tips).
  float strokes(vec2 q, float angle, float spacing, float seed, float keep, float halfWidth, float segments) {
    vec2 dir = vec2(cos(angle), sin(angle));
    vec2 nrm = vec2(-dir.y, dir.x);
    float along = dot(q, dir);
    float across = dot(q, nrm);
    across += spacing * 1.1 * (vnoise(q * 2.2 + seed) - 0.5);
    across += spacing * 0.35 * (vnoise(q * 7.0 + seed * 1.7) - 0.5);
    float px = max(fwidth(across), 1e-5);
    float k = across / spacing;
    float lane = floor(k + 0.5);
    float dist = abs(k - lane) * spacing;
    float seg = vnoise(vec2(along * segments + lane * 17.3, lane * 3.1 + seed));
    float taper = smoothstep(keep, keep + 0.12, seg);
    float w = max(halfWidth, 0.6 * px) * taper;
    return clamp((w - dist) / px + 0.5, 0.0, 1.0) * step(0.001, taper);
  }
  // root-zone-display.ts edgeFade.
  float fade(float u) {
    return clamp((1.0 - u) / uFadeShare, 0.0, 1.0);
  }
  void main() {
    if (vCuttable > 0.5 && inCut(vLocal.xy)) discard;
    float below = uTop - vLocal.z;
    float half_ = uDepth * 0.5;
    float a = below <= half_ ? 1.0 : clamp((uDepth - below) / half_, 0.0, 1.0);
    float dark = 1.0 - uDarken * clamp(below / uDepth, 0.0, 1.0);
    vec3 soil = uColor * dark;
    float cover = 0.0;
    if (vCuttable < 0.5 && uZoneOn > 0.5) {
      float r = length(vLocal.xy);
      float d = vGround - vLocal.z;
      // root-zone-display.ts upperOpacity.
      float upper = 0.0;
      float k = uD1 * 0.5;
      float cx = r - (uR1 - k);
      float cy = d - k;
      if (d >= 0.0 && !(cx > 0.0 && cy > 0.0 && cx * cx + cy * cy > k * k)) {
        upper = uUpperMax * fade(r / uR1) * fade(d / uD1);
      }
      // root-zone-display.ts deepOpacity.
      float deep = 0.0;
      if (below >= 0.0 && d > uD1) {
        deep = uDeepMax * fade(length(vec2(r / uR2, below / uD2)));
      }
      vec2 qu = vec2(r, d);
      float fu = max(
        max(strokes(qu, 0.10, 0.075, 1.3, 0.38, 0.004, 2.6), strokes(qu, 0.55, 0.11, 7.9, 0.55, 0.003, 2.6)),
        max(strokes(qu, -0.30, 0.13, 4.1, 0.62, 0.0025, 2.6), strokes(qu, 1.10, 0.16, 9.7, 0.68, 0.0025, 2.6))
      );
      vec2 qd = vec2(r, below);
      float fd = max(
        strokes(qd, 1.45, 0.14, 2.6, 0.42, 0.008, 1.1),
        strokes(qd, 1.85, 0.2, 5.3, 0.5, 0.006, 1.4)
      );
      // root-zone-display.ts rootCoverage.
      float vu = upper * (uUnderlay + (1.0 - uUnderlay) * fu);
      float vd = deep * (uUnderlay + (1.0 - uUnderlay) * fd);
      cover = 1.0 - (1.0 - vu) * (1.0 - vd);
    }
    float alpha = max(a, cover);
    if (alpha <= 0.0) discard;
    vec3 color = mix(soil, uRootColor, cover) * vShade * uDim;
    gl_FragColor = vec4(color, alpha);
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

const cutUniforms = () => ({
  uCutOn: { value: 0 },
  uCutA: { value: new THREE.Vector2(1, 0) },
  uCutB: { value: new THREE.Vector2(0, 1) },
});

// The words of the scene (13.12): overlay elements the scene places over
// their 3D anchors each frame, hidden while not drawn.
export interface RootLabelElements {
  upper: HTMLElement;
  deep: HTMLElement;
  crown: HTMLElement;
}

// The camera's pull-back when the soil block switches on (soil-view.ts).
interface PullBack {
  start: number;
  // The target moves from one point to the other (scene frame).
  fromTarget: THREE.Vector3;
  toTarget: THREE.Vector3;
  fromDistance: number;
  toDistance: number;
  fromElevation: number;
  toElevation: number;
}

export class TreeViewerScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly material: THREE.ShaderMaterial;
  private readonly lines = new THREE.Group();
  private readonly observer: ResizeObserver;
  private readonly groundMaterial: THREE.ShaderMaterial;
  private readonly soilMaterial: THREE.ShaderMaterial;
  private readonly crownMaterial: THREE.MeshBasicMaterial;
  private points: THREE.Points | null = null;
  private ground: THREE.Mesh | null = null;
  private soil: THREE.Mesh | null = null;
  private crownEdge: THREE.Mesh | null = null;
  private surface: GroundSurface | null = null;
  private zone: RootZone | null = null;
  // The measured crown radius of the yellow crown-edge dashes, or null.
  private crownRadius: number | null = null;
  // The soil block's horizontal radius (root-zone-display.ts soilBlockRadius).
  private blockRadius = 1;
  private labels: RootLabelElements | null = null;
  private soilOn = false;
  private cutAzimuth: number | null = null;
  private pull: PullBack | null = null;
  // The zoom-out limit while it is above the computed one (softMaxDistance):
  // the computed limit it comes down to as the user zooms in.
  private targetMax: number | null = null;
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
    this.groundMaterial = new THREE.ShaderMaterial({
      vertexShader: GROUND_VERTEX,
      fragmentShader: GROUND_FRAGMENT,
      transparent: true,
      // Pushed back in depth: the context points' round sprites lie on the
      // surface whole, not half sunk into it.
      polygonOffset: true,
      polygonOffsetFactor: 4,
      polygonOffsetUnits: 8,
      uniforms: {
        uDim: { value: 1 },
        uEdgeOn: { value: 1 },
        uSmooth: { value: 0 },
        uBlockR: { value: 1 },
        ...cutUniforms(),
      },
    });
    this.soilMaterial = new THREE.ShaderMaterial({
      vertexShader: SOIL_VERTEX,
      fragmentShader: SOIL_FRAGMENT,
      transparent: true,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: srgb(SOIL_COLOR) },
        uTop: { value: 0 },
        uDepth: { value: SOIL_BLOCK_DEPTH_M },
        uDarken: { value: SOIL_DARKEN },
        uDim: { value: 1 },
        uZoneOn: { value: 0 },
        uR1: { value: 1 },
        uD1: { value: 0.3 },
        uR2: { value: 0.5 },
        uD2: { value: 0.6 },
        uUpperMax: { value: UPPER_MAX_OPACITY },
        uDeepMax: { value: DEEP_MAX_OPACITY },
        uFadeShare: { value: EDGE_FADE_FRACTION },
        uUnderlay: { value: FIBRE_UNDERLAY },
        uRootColor: { value: srgb(ROOT_ZONE_COLOR) },
        ...cutUniforms(),
      },
    });
    this.crownMaterial = new THREE.MeshBasicMaterial({
      color: LINE_COLOR,
      side: THREE.DoubleSide,
      // Lifted off the ground and the faces, still in depth with the tree.
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
    Object.assign(this.material.uniforms, cutUniforms());
    this.scene.add(this.lines);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = false;
    this.controls.screenSpacePanning = true;
    // A drag or a zoom stops the turntable; it does not start again by itself.
    this.controls.addEventListener("start", () => {
      this.pull = null;
      if (!this.turning) return;
      this.turning = false;
      this.options.onTurntable(false);
    });
    this.controls.addEventListener("change", () => {
      this.constrain();
      this.easeMaxDistance();
      this.dirty = true;
    });

    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(container);
    this.resize();
    this.frame = requestAnimationFrame(this.tick);
  }

  // A block of the tree (chunk 0 first, then the whole). The first one frames
  // the camera; later ones keep it and only widen the zoom and pan limits.
  // `zone`: the visit's schematic root zone (root-zone.ts), drawn only with
  // the soil block on; it also widens the ground surface (13.8/4) and sets
  // the block's radius (13.12). `crownRadius`: the measured crown's radius
  // of the yellow crown-edge dashes (root-zone-display.ts crownEdgeRadius).
  setBlock(
    block: TreeCloudBlock,
    guide: CrownGuide | null,
    voxelM: number,
    zone: RootZone | null = null,
    crownRadius: number | null = null,
  ) {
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
    if (this.box) this.focus = focusOf(this.box, [0, 0]);
    this.setGuide(guide);
    // The ground first: the zoom limit and the framing with the soil block
    // on hold the block (its surface).
    this.setGround(local, block, guide, zone, crownRadius);
    if (this.box) {
      if (first) {
        this.frameTree();
        // The block on since an earlier visit: framed with it at once.
        if (this.soilOn) this.pullBack(false);
      }
      this.applyLimits();
    }
    this.reportRanges();
    this.applySlice();
    this.dirty = true;
  }

  // The soil block and the root zone on or off. On: the camera pulls back
  // once to hold the block, going to 12° (instant when `animate` is false:
  // reduced motion). Off: the camera stays.
  setSoil(on: boolean, animate = true) {
    if (on === this.soilOn) return;
    this.soilOn = on;
    this.cutAzimuth = null;
    this.applySoil();
    if (on) this.pullBack(animate);
    else this.pull = null;
    this.applyLimits();
    this.placeLabels();
    this.dirty = true;
  }

  // Back to an empty scene and the framing view (a new visit's tree): the
  // old visit's points and measurement lines go, so a switch that fails
  // (download error, demo cap) does not leave them on screen.
  reset() {
    this.box = null;
    this.focus = null;
    this.pull = null;
    this.targetMax = null;
    if (this.points) {
      this.scene.remove(this.points);
      this.points.geometry.dispose();
      this.points = null;
    }
    this.guide = null;
    this.clearLines();
    this.clearGround();
    this.options.onRanges(null);
    this.dirty = true;
  }

  // The overlay elements of the scene's words (or null: none).
  setLabels(labels: RootLabelElements | null) {
    this.labels = labels;
    this.dirty = true;
    this.placeLabels();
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
    this.pull = null;
    const target = this.controls.target;
    const offset = this.camera.position.clone().sub(target);
    offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), (-turnDegrees * Math.PI) / 180);
    const d = offset.length() * zoomFactor;
    offset.setLength(Math.min(this.controls.maxDistance, Math.max(this.controls.minDistance, d)));
    this.camera.position.copy(target).add(offset);
    this.camera.lookAt(target);
    this.constrain();
    this.easeMaxDistance();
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
    this.clearGround();
    this.groundMaterial.dispose();
    this.soilMaterial.dispose();
    this.crownMaterial.dispose();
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
    const radius = this.limitRadius();
    const fit = fitDistance(radius, FOV_DEG, this.aspect());
    const { min, max } = zoomLimits(this.focus.radius, fit);
    this.controls.minDistance = min;
    const soft = softMaxDistance(max, this.distance());
    this.controls.maxDistance = soft.max;
    this.targetMax = soft.target;
  }

  // A lowered zoom-out limit (the soil block off, a resize) does not pull the
  // camera in: the limit stays at the camera's distance and follows it in as
  // the user zooms in, until it reaches the computed one.
  private easeMaxDistance() {
    if (this.targetMax === null) return;
    const soft = softMaxDistance(this.targetMax, this.distance(), this.controls.maxDistance);
    this.controls.maxDistance = soft.max;
    this.targetMax = soft.target;
  }

  private distance(): number {
    return this.camera.position.distanceTo(this.controls.target);
  }

  // Panning keeps the target in the tree's box; the camera stays above the
  // ground's allowance.
  private constrain() {
    if (!this.box) return;
    const t = local3(this.controls.target);
    // With the soil block on the target may go down into the block.
    const box: TreeBox =
      this.soilOn && this.surface
        ? {
            ...this.box,
            min: [
              this.box.min[0],
              this.box.min[1],
              Math.min(this.box.min[2], this.surface.groundAtTrunk - SOIL_BLOCK_DEPTH_M),
            ],
          }
        : this.box;
    const clamped = clampToBox(t, box);
    if (clamped.some((v, k) => v !== t[k])) {
      const d = scene3(clamped).sub(this.controls.target);
      this.controls.target.add(d);
      this.camera.position.add(d);
    }
    const low = lowestCamera(0);
    if (this.camera.position.y < low) this.camera.position.y = low;
  }

  // The sphere the zoom-out limit holds: the tree's, or with the soil block
  // on, the tree and the block (soil-view.ts soilRadius).
  private limitRadius(): number {
    if (!this.focus) return 1;
    if (!this.soilOn || !this.surface) return this.focus.radius;
    return soilRadius({
      target: local3(this.controls.target),
      treeRadius: this.focus.radius,
      blockRadius: this.blockRadius,
      blockTop: this.surface.groundAtTrunk,
      blockBottom: this.surface.groundAtTrunk - SOIL_BLOCK_DEPTH_M,
    });
  }

  private pullBack(animate: boolean) {
    if (!this.focus || !this.surface || !this.box) return;
    const camera = local3(this.camera.position);
    const box = this.box;
    const { position, target } = soilPullBack({
      camera,
      target: local3(this.controls.target),
      treeTop: box.max[2],
      treeHalfWidth: Math.max(
        Math.abs(box.min[0]),
        Math.abs(box.max[0]),
        Math.abs(box.min[1]),
        Math.abs(box.max[1]),
      ),
      blockRadius: this.blockRadius,
      blockTop: this.surface.groundAtTrunk,
      blockBottom: this.surface.groundAtTrunk - SOIL_BLOCK_DEPTH_M,
      fovDeg: FOV_DEG,
      aspect: this.aspect(),
    });
    const polar = (p: V3, t: V3) => {
      const de = p[0] - t[0];
      const dn = p[1] - t[1];
      const du = p[2] - t[2];
      return { distance: Math.hypot(de, dn, du), elevation: Math.atan2(du, Math.hypot(de, dn)) };
    };
    const from = polar(camera, local3(this.controls.target));
    const to = polar(position, target);
    if (!animate) {
      this.controls.target.copy(scene3(target));
      this.camera.position.copy(scene3(position));
      this.camera.lookAt(this.controls.target);
      this.pull = null;
      return;
    }
    this.pull = {
      start: -1,
      fromTarget: this.controls.target.clone(),
      toTarget: scene3(target),
      fromDistance: from.distance,
      toDistance: to.distance,
      fromElevation: from.elevation,
      toElevation: to.elevation,
    };
  }

  // One frame of the pull-back: target, distance and elevation eased, the
  // azimuth left to whatever turns the camera meanwhile (the turntable).
  private stepPull(now: number) {
    const pull = this.pull;
    if (!pull) return;
    if (pull.start < 0) pull.start = now;
    const t = Math.min(1, (now - pull.start) / SOIL_CAMERA_MS);
    const e = easeInOut(t);
    const distance = pull.fromDistance + (pull.toDistance - pull.fromDistance) * e;
    const elevation = pull.fromElevation + (pull.toElevation - pull.fromElevation) * e;
    const offset = this.camera.position.clone().sub(this.controls.target);
    const horizontal = Math.hypot(offset.x, offset.z);
    const az = horizontal > 1e-9 ? Math.atan2(offset.x, offset.z) : 0;
    const target = this.controls.target.lerpVectors(pull.fromTarget, pull.toTarget, e);
    offset.set(
      Math.sin(az) * Math.cos(elevation) * distance,
      Math.sin(elevation) * distance,
      Math.cos(az) * Math.cos(elevation) * distance,
    );
    this.camera.position.copy(target).add(offset);
    this.camera.lookAt(target);
    if (t >= 1) this.pull = null;
    this.dirty = true;
  }

  // The ground surface of the block's context points, the soil block round
  // it with the root zone on its cut faces, and the crown-edge dashes (built
  // hidden; applySoil shows them).
  private setGround(
    local: Float32Array,
    block: TreeCloudBlock,
    guide: CrownGuide | null,
    zone: RootZone | null,
    crownRadius: number | null,
  ) {
    this.clearGround();
    this.zone = zone;
    const context = block.entry.context_radius_m ?? contextRadius(guide?.widthM ?? null);
    const radius = surfaceRadius(context, zone?.kind === "zone" ? zone.R1 : null);
    const surface = groundSurface({
      local,
      color: block.color,
      from: block.pointCount,
      to: block.count,
      radius,
    });
    this.surface = surface;
    this.blockRadius = soilBlockRadius(zone, surface.radius);
    this.groundMaterial.uniforms.uBlockR.value = this.blockRadius;
    this.ground = new THREE.Mesh(
      groundGeometry(surface, Math.max(surface.radius, this.blockRadius)),
      this.groundMaterial,
    );
    this.ground.renderOrder = ORDER_GROUND;
    this.ground.frustumCulled = false;
    this.scene.add(this.ground);

    this.soil = new THREE.Mesh(soilGeometry(surface, this.blockRadius), this.soilMaterial);
    this.soil.renderOrder = ORDER_SOIL;
    this.soil.frustumCulled = false;
    const u = this.soilMaterial.uniforms;
    u.uTop.value = surface.groundAtTrunk;
    u.uZoneOn.value = zone?.kind === "zone" ? 1 : 0;
    if (zone?.kind === "zone") {
      u.uR1.value = zone.R1;
      u.uD1.value = zone.D1;
      u.uR2.value = zone.R2;
      u.uD2.value = zone.D2;
    }
    this.scene.add(this.soil);

    this.crownRadius = zone?.kind === "zone" ? crownRadius : null;
    if (this.crownRadius !== null) {
      this.crownEdge = new THREE.Mesh(new THREE.BufferGeometry(), this.crownMaterial);
      this.crownEdge.frustumCulled = false;
      this.scene.add(this.crownEdge);
    }
    this.applySoil();
  }

  private clearGround() {
    for (const mesh of [this.ground, this.soil, this.crownEdge]) {
      if (!mesh) continue;
      this.scene.remove(mesh);
      mesh.geometry.dispose();
    }
    this.ground = null;
    this.soil = null;
    this.crownEdge = null;
    this.crownRadius = null;
    this.surface = null;
    this.zone = null;
    this.cutAzimuth = null;
    this.placeLabels();
  }

  // Shows or hides the soil block, the root zone and the crown edge, the cut
  // with them, and the context outside the block.
  private applySoil() {
    const on = this.soilOn && this.surface !== null;
    if (this.soil) this.soil.visible = on;
    if (this.crownEdge) this.crownEdge.visible = on;
    for (const m of [this.material, this.groundMaterial, this.soilMaterial]) {
      m.uniforms.uCutOn.value = on ? 1 : 0;
    }
    this.groundMaterial.uniforms.uEdgeOn.value = on ? 0 : 1;
    this.groundMaterial.uniforms.uSmooth.value = on ? 1 : 0;
    if (on) this.applyCut();
    this.placeLabels();
  }

  // The cut quarter faces the camera (seen from the trunk), turning with it.
  private applyCut() {
    if (!this.surface || !this.soil) return;
    const az = viewAzimuth(local3(this.camera.position), [0, 0, 0]);
    if (this.cutAzimuth !== null && Math.abs(az - this.cutAzimuth) < 0.05) return;
    this.cutAzimuth = az;
    const cut = cutQuarter(az);
    for (const m of [this.material, this.groundMaterial, this.soilMaterial]) {
      (m.uniforms.uCutA.value as THREE.Vector2).set(...cut.a);
      (m.uniforms.uCutB.value as THREE.Vector2).set(...cut.b);
    }
    updateCutFaces(this.soil.geometry, this.surface, this.blockRadius, cut);
    if (this.crownEdge && this.crownRadius !== null && this.zone?.kind === "zone") {
      this.crownEdge.geometry.dispose();
      this.crownEdge.geometry = crownEdgeGeometry(
        this.surface,
        this.crownRadius,
        this.zone.D1,
        cut,
      );
    }
  }

  // The scene's words over their anchors on the cut faces (13.12): "Emici
  // kökler" on the upper band on one face, "Taç kenarı" over the top of the
  // crown-edge line and "Seyrek derin kökler" under the deep layer on the
  // other (root-zone-display.ts rootLabelAnchors).
  // Hidden off screen, behind the camera, with the face turned away, or
  // while the zone is not drawn.
  private placeLabels() {
    const labels = this.labels;
    if (!labels) return;
    const hide = (el: HTMLElement) => {
      el.style.visibility = "hidden";
    };
    const zone = this.zone;
    const surface = this.surface;
    if (!this.soilOn || !surface || zone?.kind !== "zone") {
      hide(labels.upper);
      hide(labels.deep);
      hide(labels.crown);
      return;
    }
    const cut = cutQuarter(this.cutAzimuth ?? viewAzimuth(local3(this.camera.position), [0, 0, 0]));
    const anchors = rootLabelAnchors(zone, this.crownRadius);
    const { clientWidth: w, clientHeight: h } = this.options.container;
    const camera = local3(this.camera.position);
    this.camera.updateMatrixWorld();
    const placed: { x0: number; y0: number; x1: number; y1: number }[] = [];
    // face: the face's direction; inward: its normal into the cut (open air).
    const place = (
      el: HTMLElement,
      face: [number, number],
      inward: [number, number],
      r: number,
      up: (ground: number) => number,
      // Where the pill sits: centred on the anchor, over it or under it.
      align: "centre" | "above" | "below",
    ) => {
      const x = face[0] * r;
      const y = face[1] * r;
      const z = up(heightAt(surface, x, y));
      const view = [camera[0] - x, camera[1] - y, camera[2] - z];
      const facing =
        (view[0] * inward[0] + view[1] * inward[1]) / Math.max(1e-9, Math.hypot(...view));
      const p = scene3([x, y, z]).project(this.camera);
      const m = 1 + LABEL_MARGIN;
      if (
        facing < LABEL_MIN_FACING ||
        p.z < -1 ||
        p.z > 1 ||
        Math.abs(p.x) > m ||
        Math.abs(p.y) > m
      ) {
        hide(el);
        return;
      }
      const sx = ((p.x + 1) / 2) * w;
      const sy = ((1 - p.y) / 2) * h;
      const ew = el.offsetWidth;
      const eh = el.offsetHeight;
      const top = { centre: sy - eh / 2, above: sy - eh - 6, below: sy + 6 }[align];
      const rect = { x0: sx - ew / 2, y0: top, x1: sx + ew / 2, y1: top + eh };
      if (
        placed.some((o) => rect.x0 < o.x1 && o.x0 < rect.x1 && rect.y0 < o.y1 && o.y0 < rect.y1)
      ) {
        hide(el);
        return;
      }
      placed.push(rect);
      el.style.visibility = "visible";
      el.style.transform = `translate(${rect.x0.toFixed(1)}px, ${rect.y0.toFixed(1)}px)`;
    };
    place(labels.upper, cut.a, cut.b, anchors.upper.r, (g) => g - anchors.upper.d, "centre");
    if (anchors.crown) {
      place(labels.crown, cut.b, cut.a, anchors.crown.r, (g) => g, "above");
    } else {
      hide(labels.crown);
    }
    const trunk = surface.groundAtTrunk;
    place(labels.deep, cut.b, cut.a, anchors.deep.r, () => trunk - anchors.deep.below, "below");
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
    // The measured ground fades in a slice like the tree's points outside it.
    this.groundMaterial.uniforms.uDim.value = slice ? SLICE_OUTSIDE_SHARE : 1;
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
    this.stepPull(now);
    if (!this.dirty) return;
    this.dirty = false;
    // The vertical slice faces the camera, turning with it; so does the cut.
    if (this.sliceKind === "vertical") this.applySlice();
    if (this.soilOn) this.applyCut();
    this.renderer.render(this.scene, this.camera);
    this.placeLabels();
  };
}

// The ground surface as a polar mesh (rings GROUND_RING_M apart up to
// `radius`, the last exactly on it), heights and colours sampled from the
// grid (ground-surface.ts heightAt, shadeAt, and smoothShadeAt for the soil
// block's top), GROUND_DROP_M under it; the edge fades at the surface's own
// radius.
function groundGeometry(surface: GroundSurface, radius: number): THREE.BufferGeometry {
  const R = radius;
  const rings = Math.max(1, Math.ceil(R / GROUND_RING_M));
  const S = GROUND_SEGMENTS;
  const local: number[] = [];
  const color: number[] = [];
  const smooth: number[] = [];
  const alpha: number[] = [];
  const push = (x: number, y: number) => {
    local.push(x, y, heightAt(surface, x, y) - GROUND_DROP_M);
    color.push(...shadeAt(surface, x, y));
    smooth.push(...smoothShadeAt(surface, x, y));
    alpha.push(edgeAlpha(surface.radius, Math.hypot(x, y)));
  };
  push(0, 0);
  for (let k = 1; k <= rings; k++) {
    const r = Math.min(R, k * GROUND_RING_M);
    for (let a = 0; a < S; a++) {
      const th = (a / S) * Math.PI * 2;
      push(r * Math.cos(th), r * Math.sin(th));
    }
  }
  const index: number[] = [];
  const at = (k: number, a: number) => 1 + (k - 1) * S + (a % S);
  for (let a = 0; a < S; a++) index.push(0, at(1, a), at(1, a + 1));
  for (let k = 1; k < rings; k++) {
    for (let a = 0; a < S; a++) {
      index.push(
        at(k, a),
        at(k + 1, a),
        at(k + 1, a + 1),
        at(k, a),
        at(k + 1, a + 1),
        at(k, a + 1),
      );
    }
  }
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array(local);
  g.setAttribute("aLocal", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("aColor", new THREE.Float32BufferAttribute(color, 3));
  g.setAttribute("aSmooth", new THREE.Float32BufferAttribute(smooth, 3));
  g.setAttribute("aAlpha", new THREE.Float32BufferAttribute(alpha, 1));
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setIndex(index);
  return g;
}

const CUT_POINTS = (radius: number) => Math.max(2, Math.ceil(radius / CUT_STEP_M) + 1);

// The soil block of `radius`: its wall (top following the surface, bottom
// SOIL_BLOCK_DEPTH_M under the trunk's ground; no bottom face), then the two
// cut faces (filled by updateCutFaces). aGround: the top's height over each
// vertex (the cut faces' root zone hangs from it).
function soilGeometry(surface: GroundSurface, radius: number): THREE.BufferGeometry {
  const R = radius;
  const S = GROUND_SEGMENTS;
  const bottom = surface.groundAtTrunk - SOIL_BLOCK_DEPTH_M;
  const local: number[] = [];
  const shade: number[] = [];
  const cuttable: number[] = [];
  const ground: number[] = [];
  const index: number[] = [];
  for (let a = 0; a <= S; a++) {
    const th = (a / S) * Math.PI * 2;
    const x = R * Math.cos(th);
    const y = R * Math.sin(th);
    const top = heightAt(surface, x, y) - GROUND_DROP_M;
    local.push(x, y, top, x, y, bottom);
    shade.push(0.85, 0.85);
    cuttable.push(1, 1);
    ground.push(top, top);
  }
  for (let a = 0; a < S; a++) {
    const v = 2 * a;
    index.push(v, v + 1, v + 3, v, v + 3, v + 2);
  }
  const n = CUT_POINTS(R);
  for (let face = 0; face < 2; face++) {
    const base = local.length / 3;
    for (let q = 0; q < n; q++) {
      local.push(0, 0, 0, 0, 0, 0);
      shade.push(face === 0 ? 1 : 0.92, face === 0 ? 1 : 0.92);
      cuttable.push(0, 0);
      ground.push(0, 0);
    }
    for (let q = 0; q < n - 1; q++) {
      const v = base + 2 * q;
      index.push(v, v + 1, v + 3, v, v + 3, v + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array(local);
  g.setAttribute("aLocal", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("aShade", new THREE.Float32BufferAttribute(shade, 1));
  g.setAttribute("aCuttable", new THREE.Float32BufferAttribute(cuttable, 1));
  g.setAttribute("aGround", new THREE.Float32BufferAttribute(ground, 1));
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setIndex(index);
  return g;
}

// The two cut faces along the cut's edges, from the trunk's axis to the
// block's rim, their tops following the surface's profile there.
function updateCutFaces(
  g: THREE.BufferGeometry,
  surface: GroundSurface,
  radius: number,
  cut: CutQuarter,
) {
  const attr = g.getAttribute("aLocal") as THREE.BufferAttribute;
  const arr = attr.array as Float32Array;
  const groundAttr = g.getAttribute("aGround") as THREE.BufferAttribute;
  const ground = groundAttr.array as Float32Array;
  const n = CUT_POINTS(radius);
  const start = 2 * (GROUND_SEGMENTS + 1);
  const bottom = surface.groundAtTrunk - SOIL_BLOCK_DEPTH_M;
  [cut.a, cut.b].forEach((dir, face) => {
    for (let q = 0; q < n; q++) {
      const r = Math.min(radius, q * CUT_STEP_M);
      const x = dir[0] * r;
      const y = dir[1] * r;
      const top = heightAt(surface, x, y) - GROUND_DROP_M;
      const v = start + face * 2 * n + 2 * q;
      arr.set([x, y, top, x, y, bottom], 3 * v);
      ground.set([top, top], v);
    }
  });
  attr.needsUpdate = true;
  groundAttr.needsUpdate = true;
  (g.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
}

// The measured crown edge as yellow dashes (13.12): a dashed circle of the
// crown's radius on the ground, left out in the cut quarter, and on each cut
// face a dashed vertical line at that radius from the surface down to D1.
// Dashes are flat strips (a GL line is one pixel wide): on the ground lying
// flat, on the faces in the face's plane, lifted towards the open cut.
function crownEdgeGeometry(
  surface: GroundSurface,
  radius: number,
  depth: number,
  cut: CutQuarter,
): THREE.BufferGeometry {
  const pos: number[] = [];
  const quad = (p: V3[]) => {
    const [a, b, c, d] = p.map((v) => [v[0], v[2], -v[1]]);
    pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  };
  const half = DASH_WIDTH_M / 2;
  // The ground circle.
  const period = DASH_M + DASH_GAP_M;
  const count = Math.max(8, Math.round((2 * Math.PI * radius) / period));
  const step = (2 * Math.PI) / count;
  const dashAngle = step * (DASH_M / period);
  for (let i = 0; i < count; i++) {
    const t0 = i * step;
    const t1 = t0 + dashAngle;
    const mid: [number, number] = [
      radius * Math.sin((t0 + t1) / 2),
      radius * Math.cos((t0 + t1) / 2),
    ];
    if (inCutQuarter(mid, cut)) continue;
    const at = (t: number, r: number): V3 => {
      const x = r * Math.sin(t);
      const y = r * Math.cos(t);
      return [x, y, heightAt(surface, x, y) + DASH_LIFT_M];
    };
    quad([
      at(t0, radius - half),
      at(t1, radius - half),
      at(t1, radius + half),
      at(t0, radius + half),
    ]);
  }
  // The lines on the cut faces (face a lifted towards b and the other way).
  const faces: [[number, number], [number, number]][] = [
    [cut.a, cut.b],
    [cut.b, cut.a],
  ];
  for (const [dir, inward] of faces) {
    const lift = (r: number): [number, number] => [
      dir[0] * r + inward[0] * DASH_LIFT_M,
      dir[1] * r + inward[1] * DASH_LIFT_M,
    ];
    const [x0, y0] = lift(radius - half);
    const [x1, y1] = lift(radius + half);
    const top = heightAt(surface, dir[0] * radius, dir[1] * radius) - GROUND_DROP_M;
    for (let d = 0; d < depth; d += period) {
      const a = top - d;
      const b = top - Math.min(depth, d + DASH_M);
      quad([
        [x0, y0, a],
        [x1, y1, a],
        [x1, y1, b],
        [x0, y0, b],
      ]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  return g;
}
