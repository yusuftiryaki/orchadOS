import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { CrownGuide } from "@/lib/portal/crown-guide";
import {
  edgeAlpha,
  groundSurface,
  heightAt,
  shadeAt,
  surfaceRadius,
  type GroundSurface,
} from "@/lib/world/ground-surface";
import {
  DEEP_MAX_OPACITY,
  EDGE_FADE_FRACTION,
  ROOT_ZONE_COLOR,
  SOIL_BLOCK_DEPTH_M,
  UPPER_MAX_OPACITY,
  type RootZone,
} from "@/lib/world/root-zone";
import {
  cutQuarter,
  easeInOut,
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
// schematic root zone (root-zone.ts `root-zone-v1`, a ray-marched volume in
// the cut): docs/3d-dunya.md §13, docs/uzman-ajan-onerileri.md section 13.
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
// Render order: points, ground, soil, then the translucent root zone.
const ORDER_GROUND = 1;
const ORDER_SOIL = 2;
const ORDER_ROOTS = 3;
// Rays through the root zone take one sample per ROOT_STEP_M of the segment
// inside the prism, at least ROOT_MIN_STEPS and at most ROOT_MAX_STEPS (a
// short segment, most of the screen on a phone, costs few samples).
const ROOT_STEP_M = 0.025;
const ROOT_MIN_STEPS = 16;
const ROOT_MAX_STEPS = 96;
// The camera counts as inside the root zone's prism within this margin (the
// near plane would clip the faces in front before it crosses them).
const ROOT_INSIDE_MARGIN_M = 0.15;
// Back faces of the prism (drawn with the camera inside it) lie on the soil
// block's cut faces: their depth is pulled this far (NDC depth) towards the
// camera, like a small negative polygon offset.
const ROOT_BACK_DEPTH_BIAS = 1e-5;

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
    // The context's points in the cut-away quarter go with the soil there.
    if (aOwn < 0.5 && inCut(aLocal.xy)) {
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
// in the cut-away quarter.
const GROUND_VERTEX = /* glsl */ `
  attribute vec3 aLocal;
  attribute vec3 aColor;
  attribute float aAlpha;
  varying vec3 vLocal;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vLocal = aLocal;
    vColor = aColor;
    vAlpha = aAlpha;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(aLocal.x, aLocal.z, -aLocal.y, 1.0);
  }
`;

const GROUND_FRAGMENT = /* glsl */ `
  uniform float uDim;
  uniform float uEdgeOn;
  varying vec3 vLocal;
  varying vec3 vColor;
  varying float vAlpha;
  ${CUT_GLSL}
  void main() {
    if (inCut(vLocal.xy)) discard;
    float a = mix(1.0, vAlpha, uEdgeOn);
    if (a <= 0.0) discard;
    gl_FragColor = vec4(vColor * uDim, a);
  }
`;

// The soil block: one flat colour, slightly darker downwards, whole in the
// upper half and fading to nothing at the bottom (soil-view.ts soilAlpha);
// the walls are cut in the camera-facing quarter, the cut faces are not.
const SOIL_VERTEX = /* glsl */ `
  attribute vec3 aLocal;
  attribute float aShade;
  attribute float aCuttable;
  varying vec3 vLocal;
  varying float vShade;
  varying float vCuttable;
  void main() {
    vLocal = aLocal;
    vShade = aShade;
    vCuttable = aCuttable;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(aLocal.x, aLocal.z, -aLocal.y, 1.0);
  }
`;

const SOIL_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uTop;
  uniform float uDepth;
  uniform float uDarken;
  uniform float uDim;
  varying vec3 vLocal;
  varying float vShade;
  varying float vCuttable;
  ${CUT_GLSL}
  void main() {
    if (vCuttable > 0.5 && inCut(vLocal.xy)) discard;
    float below = uTop - vLocal.z;
    float half_ = uDepth * 0.5;
    float a = below <= half_ ? 1.0 : clamp((uDepth - below) / half_, 0.0, 1.0);
    if (a <= 0.0) discard;
    float dark = 1.0 - uDarken * clamp(below / uDepth, 0.0, 1.0);
    gl_FragColor = vec4(uColor * dark * vShade * uDim, a);
  }
`;

// The schematic root zone (root-zone.ts upperOpacity, deepOpacity): each
// fragment of the cut quarter's prism marches its ray through the zone and
// keeps the strongest share of each layer, so neither ever passes its cap
// (upper 30 %, deep 15 %) however thick it is seen. One off-white colour,
// edges fading over the outer 30 %, no contour.
//
// Both sides are drawn: the front faces with the camera outside the prism,
// the back faces with it inside (uInside), so the zone does not vanish when
// the camera dips into the cut. The fragment's depth is that of the first
// sample with any opacity (not the prism's flat top), so the tree's own
// points in front of the zone on a slope are not veiled.
const ROOT_VERTEX = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

const ROOT_FRAGMENT = /* glsl */ `
  precision highp float;
  uniform sampler2D uGround;
  uniform int uSize;
  uniform float uCell;
  uniform float uR1;
  uniform float uD1;
  uniform float uR2;
  uniform float uD2;
  uniform float uTrunkGround;
  uniform float uRp;
  uniform float uBottom;
  uniform float uTop;
  uniform float uUpperMax;
  uniform float uDeepMax;
  uniform float uFadeShare;
  uniform float uDim;
  uniform float uInside;
  uniform vec3 uColor;
  uniform mat4 projectionMatrix;
  varying vec3 vWorld;
  ${CUT_GLSL}
  float cell(int i, int j) {
    return texelFetch(uGround, ivec2(clamp(i, 0, uSize - 1), clamp(j, 0, uSize - 1)), 0).r;
  }
  // ground-surface.ts heightAt: bilinear between cell centres.
  float groundAt(vec2 p) {
    float origin = -float(uSize) * uCell * 0.5;
    float last = float(uSize - 1);
    vec2 f = clamp((p - origin) / uCell - 0.5, 0.0, last);
    ivec2 i0 = ivec2(floor(f));
    vec2 t = f - vec2(i0);
    float h00 = cell(i0.x, i0.y);
    float h10 = cell(i0.x + 1, i0.y);
    float h01 = cell(i0.x, i0.y + 1);
    float h11 = cell(i0.x + 1, i0.y + 1);
    return mix(mix(h00, h10, t.x), mix(h01, h11, t.x), t.y);
  }
  // root-zone.ts edgeFade.
  float fade(float u) {
    return clamp((1.0 - u) / uFadeShare, 0.0, 1.0);
  }
  void main() {
    // Outside the prism its front faces start the rays, inside its back faces.
    if (gl_FrontFacing == (uInside > 0.5)) discard;
    vec3 ro = vec3(cameraPosition.x, -cameraPosition.z, cameraPosition.y);
    vec3 wp = vec3(vWorld.x, -vWorld.z, vWorld.y);
    vec3 rd = normalize(wp - ro);
    float t0 = 0.0;
    float t1 = 1e5;
    if (abs(rd.z) < 1e-6) {
      if (ro.z < uBottom || ro.z > uTop) discard;
    } else {
      float ta = (uBottom - ro.z) / rd.z;
      float tb = (uTop - ro.z) / rd.z;
      t0 = max(t0, min(ta, tb));
      t1 = min(t1, max(ta, tb));
    }
    float a = dot(rd.xy, rd.xy);
    float c = dot(ro.xy, ro.xy) - uRp * uRp;
    if (a > 1e-9) {
      float b = dot(ro.xy, rd.xy);
      float disc = b * b - a * c;
      if (disc < 0.0) discard;
      float s = sqrt(disc);
      t0 = max(t0, (-b - s) / a);
      t1 = min(t1, (-b + s) / a);
    } else if (c > 0.0) {
      discard;
    }
    if (t1 <= t0) discard;
    int steps = int(clamp(
      ceil((t1 - t0) / ${ROOT_STEP_M.toFixed(4)}),
      ${ROOT_MIN_STEPS.toFixed(1)},
      ${ROOT_MAX_STEPS.toFixed(1)}
    ));
    float dt = (t1 - t0) / float(steps);
    float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
    float upper = 0.0;
    float deep = 0.0;
    float hit = -1.0;
    float k = uD1 * 0.5;
    for (int i = 0; i < ${ROOT_MAX_STEPS}; i++) {
      if (i >= steps) break;
      float t = t0 + (float(i) + jitter) * dt;
      vec3 p = ro + rd * t;
      if (!inCut(p.xy)) continue;
      float d = groundAt(p.xy) - p.z;
      if (d < 0.0) continue;
      float r = length(p.xy);
      float cx = r - (uR1 - k);
      float cy = d - k;
      float u = 0.0;
      if (!(cx > 0.0 && cy > 0.0 && cx * cx + cy * cy > k * k)) {
        u = fade(r / uR1) * fade(d / uD1);
        upper = max(upper, u);
      }
      float below = uTrunkGround - p.z;
      float e = 0.0;
      if (d > uD1 && below >= 0.0) {
        e = fade(length(vec2(r / uR2, below / uD2)));
        deep = max(deep, e);
      }
      if (hit < 0.0 && (u > 0.0 || e > 0.0)) hit = t;
    }
    float alpha = (1.0 - (1.0 - uUpperMax * upper) * (1.0 - uDeepMax * deep)) * uDim;
    if (alpha < 0.002 || hit < 0.0) discard;
    // Depth of the first sample with opacity (scene frame: x, up, -north).
    vec3 q = ro + rd * hit;
    vec4 clip = projectionMatrix * viewMatrix * vec4(q.x, q.z, -q.y, 1.0);
    float depth = 0.5 * (clip.z / clip.w) + 0.5;
    if (!gl_FrontFacing) depth -= ${ROOT_BACK_DEPTH_BIAS.toExponential()};
    gl_FragDepth = clamp(depth, 0.0, 1.0);
    gl_FragColor = vec4(uColor, alpha);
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

// The camera's pull-back when the soil block switches on (soil-view.ts).
interface PullBack {
  start: number;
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
  private readonly rootMaterial: THREE.ShaderMaterial;
  private points: THREE.Points | null = null;
  private ground: THREE.Mesh | null = null;
  private soil: THREE.Mesh | null = null;
  private roots: THREE.Mesh | null = null;
  private groundTexture: THREE.DataTexture | null = null;
  private surface: GroundSurface | null = null;
  private zone: RootZone | null = null;
  private soilOn = false;
  private cutAzimuth: number | null = null;
  private pull: PullBack | null = null;
  // The zoom-out limit while it is above the computed one (softMaxDistance):
  // the computed limit it comes down to as the user zooms in.
  private targetMax: number | null = null;
  // The root zone's prism in the tree frame (radius, bottom, top): whether
  // the camera is inside it.
  private rootPrism: { radius: number; bottom: number; top: number } | null = null;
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
      uniforms: { uDim: { value: 1 }, uEdgeOn: { value: 1 }, ...cutUniforms() },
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
        ...cutUniforms(),
      },
    });
    this.rootMaterial = new THREE.ShaderMaterial({
      vertexShader: ROOT_VERTEX,
      fragmentShader: ROOT_FRAGMENT,
      transparent: true,
      depthWrite: false,
      // Front faces from outside the prism, back faces from inside (uInside).
      side: THREE.DoubleSide,
      uniforms: {
        uInside: { value: 0 },
        uGround: { value: null },
        uSize: { value: 1 },
        uCell: { value: 0.25 },
        uR1: { value: 1 },
        uD1: { value: 0.3 },
        uR2: { value: 0.5 },
        uD2: { value: 0.6 },
        uTrunkGround: { value: 0 },
        uRp: { value: 1 },
        uBottom: { value: -1 },
        uTop: { value: 0 },
        uUpperMax: { value: UPPER_MAX_OPACITY },
        uDeepMax: { value: DEEP_MAX_OPACITY },
        uFadeShare: { value: EDGE_FADE_FRACTION },
        uDim: { value: 1 },
        uColor: { value: srgb(ROOT_ZONE_COLOR) },
        ...cutUniforms(),
      },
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
  // the soil block on; it also widens the ground surface (13.8/4).
  setBlock(
    block: TreeCloudBlock,
    guide: CrownGuide | null,
    voxelM: number,
    zone: RootZone | null = null,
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
    this.setGround(local, block, guide, zone);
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
  // once to hold the block, rising to at least 25° (instant when `animate`
  // is false: reduced motion). Off: the camera stays.
  setSoil(on: boolean, animate = true) {
    if (on === this.soilOn) return;
    this.soilOn = on;
    this.cutAzimuth = null;
    this.applySoil();
    if (on) this.pullBack(animate);
    else this.pull = null;
    this.applyLimits();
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
    this.rootMaterial.dispose();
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
    const clamped = clampToBox(t, this.box);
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
      blockRadius: this.surface.radius,
      blockTop: this.surface.groundAtTrunk,
      blockBottom: this.surface.groundAtTrunk - SOIL_BLOCK_DEPTH_M,
    });
  }

  private pullBack(animate: boolean) {
    if (!this.focus || !this.surface) return;
    const camera = local3(this.camera.position);
    const target = local3(this.controls.target);
    const { position } = soilPullBack({
      camera,
      target,
      treeRadius: this.focus.radius,
      blockRadius: this.surface.radius,
      blockTop: this.surface.groundAtTrunk,
      blockBottom: this.surface.groundAtTrunk - SOIL_BLOCK_DEPTH_M,
      fovDeg: FOV_DEG,
      aspect: this.aspect(),
    });
    const polar = (p: V3) => {
      const de = p[0] - target[0];
      const dn = p[1] - target[1];
      const du = p[2] - target[2];
      return { distance: Math.hypot(de, dn, du), elevation: Math.atan2(du, Math.hypot(de, dn)) };
    };
    const from = polar(camera);
    const to = polar(position);
    if (!animate) {
      this.camera.position.copy(scene3(position));
      this.camera.lookAt(this.controls.target);
      this.pull = null;
      return;
    }
    this.pull = {
      start: -1,
      fromDistance: from.distance,
      toDistance: to.distance,
      fromElevation: from.elevation,
      toElevation: to.elevation,
    };
  }

  // One frame of the pull-back: distance and elevation eased, the azimuth
  // left to whatever turns the camera meanwhile (the turntable).
  private stepPull(now: number) {
    const pull = this.pull;
    if (!pull) return;
    if (pull.start < 0) pull.start = now;
    const t = Math.min(1, (now - pull.start) / SOIL_CAMERA_MS);
    const e = easeInOut(t);
    const distance = pull.fromDistance + (pull.toDistance - pull.fromDistance) * e;
    const elevation = pull.fromElevation + (pull.toElevation - pull.fromElevation) * e;
    const target = this.controls.target;
    const offset = this.camera.position.clone().sub(target);
    const horizontal = Math.hypot(offset.x, offset.z);
    const az = horizontal > 1e-9 ? Math.atan2(offset.x, offset.z) : 0;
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
  // it and the root zone in it (built hidden; applySoil shows them).
  private setGround(
    local: Float32Array,
    block: TreeCloudBlock,
    guide: CrownGuide | null,
    zone: RootZone | null,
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
    this.ground = new THREE.Mesh(groundGeometry(surface), this.groundMaterial);
    this.ground.renderOrder = ORDER_GROUND;
    this.ground.frustumCulled = false;
    this.scene.add(this.ground);

    this.soil = new THREE.Mesh(soilGeometry(surface), this.soilMaterial);
    this.soil.renderOrder = ORDER_SOIL;
    this.soil.frustumCulled = false;
    this.soilMaterial.uniforms.uTop.value = surface.groundAtTrunk;
    this.scene.add(this.soil);

    if (zone?.kind === "zone") {
      const texture = new THREE.DataTexture(
        surface.heights,
        surface.size,
        surface.size,
        THREE.RedFormat,
        THREE.FloatType,
      );
      texture.minFilter = THREE.NearestFilter;
      texture.magFilter = THREE.NearestFilter;
      texture.needsUpdate = true;
      this.groundTexture = texture;
      const u = this.rootMaterial.uniforms;
      u.uGround.value = texture;
      u.uSize.value = surface.size;
      u.uCell.value = surface.cellM;
      u.uR1.value = zone.R1;
      u.uD1.value = zone.D1;
      u.uR2.value = zone.R2;
      u.uD2.value = zone.D2;
      u.uTrunkGround.value = surface.groundAtTrunk;
      const { top, bottom } = rootBounds(surface, zone);
      u.uRp.value = zone.R1 * 1.02;
      u.uTop.value = top;
      u.uBottom.value = bottom;
      this.rootPrism = { radius: zone.R1 * 1.05, bottom, top };
      this.roots = new THREE.Mesh(wedgePrism(zone.R1 * 1.05, top, bottom), this.rootMaterial);
      this.roots.renderOrder = ORDER_ROOTS;
      this.roots.frustumCulled = false;
      this.scene.add(this.roots);
    }
    this.applySoil();
  }

  private clearGround() {
    for (const mesh of [this.ground, this.soil, this.roots]) {
      if (!mesh) continue;
      this.scene.remove(mesh);
      mesh.geometry.dispose();
    }
    this.ground = null;
    this.soil = null;
    this.roots = null;
    this.groundTexture?.dispose();
    this.groundTexture = null;
    this.rootMaterial.uniforms.uGround.value = null;
    this.surface = null;
    this.zone = null;
    this.rootPrism = null;
    this.cutAzimuth = null;
  }

  // Shows or hides the soil block and the root zone, and the cut with them.
  private applySoil() {
    const on = this.soilOn && this.surface !== null;
    if (this.soil) this.soil.visible = on;
    if (this.roots) this.roots.visible = on;
    for (const m of [this.material, this.groundMaterial, this.soilMaterial, this.rootMaterial]) {
      m.uniforms.uCutOn.value = on ? 1 : 0;
    }
    this.groundMaterial.uniforms.uEdgeOn.value = on ? 0 : 1;
    if (on) this.applyCut();
  }

  // The cut quarter faces the camera (seen from the trunk), turning with it.
  private applyCut() {
    if (!this.surface || !this.soil) return;
    const az = viewAzimuth(local3(this.camera.position), [0, 0, 0]);
    if (this.cutAzimuth !== null && Math.abs(az - this.cutAzimuth) < 0.05) return;
    this.cutAzimuth = az;
    const cut = cutQuarter(az);
    for (const m of [this.material, this.groundMaterial, this.soilMaterial, this.rootMaterial]) {
      (m.uniforms.uCutA.value as THREE.Vector2).set(...cut.a);
      (m.uniforms.uCutB.value as THREE.Vector2).set(...cut.b);
    }
    updateCutFaces(this.soil.geometry, this.surface, cut);
    // The prism is built round +x (east): turn it to the cut's centre.
    // A positive turn round the scene's y moves east towards north
    // (azimuth down): east (90°) to the cut's centre (az + 180°).
    if (this.roots) this.roots.rotation.y = (-(az + 90) * Math.PI) / 180;
  }

  // The camera in the root zone's prism (within a margin). The cut faces the
  // camera, so it is always at the cut's middle azimuth: radius and height
  // decide.
  private cameraInPrism(): boolean {
    const prism = this.rootPrism;
    if (!prism) return false;
    const [e, n, u] = local3(this.camera.position);
    const m = ROOT_INSIDE_MARGIN_M;
    return Math.hypot(e, n) <= prism.radius + m && u >= prism.bottom - m && u <= prism.top + m;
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
    this.rootMaterial.uniforms.uInside.value = this.cameraInPrism() ? 1 : 0;
    this.renderer.render(this.scene, this.camera);
  };
}

// The ground surface as a polar mesh (rings GROUND_RING_M apart up to the
// radius, the last exactly on it), heights and colours sampled from the
// grid (ground-surface.ts heightAt, shadeAt), GROUND_DROP_M under it.
function groundGeometry(surface: GroundSurface): THREE.BufferGeometry {
  const R = surface.radius;
  const rings = Math.max(1, Math.ceil(R / GROUND_RING_M));
  const S = GROUND_SEGMENTS;
  const local: number[] = [];
  const color: number[] = [];
  const alpha: number[] = [];
  const push = (x: number, y: number) => {
    local.push(x, y, heightAt(surface, x, y) - GROUND_DROP_M);
    color.push(...shadeAt(surface, x, y));
    alpha.push(edgeAlpha(R, Math.hypot(x, y)));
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
  g.setAttribute("aAlpha", new THREE.Float32BufferAttribute(alpha, 1));
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setIndex(index);
  return g;
}

const CUT_POINTS = (surface: GroundSurface) =>
  Math.max(2, Math.ceil(surface.radius / CUT_STEP_M) + 1);

// The soil block: its wall round the surface's edge (top following the
// surface, bottom SOIL_BLOCK_DEPTH_M under the trunk's ground; no bottom
// face), then the two cut faces (filled by updateCutFaces).
function soilGeometry(surface: GroundSurface): THREE.BufferGeometry {
  const R = surface.radius;
  const S = GROUND_SEGMENTS;
  const bottom = surface.groundAtTrunk - SOIL_BLOCK_DEPTH_M;
  const local: number[] = [];
  const shade: number[] = [];
  const cuttable: number[] = [];
  const index: number[] = [];
  for (let a = 0; a <= S; a++) {
    const th = (a / S) * Math.PI * 2;
    const x = R * Math.cos(th);
    const y = R * Math.sin(th);
    local.push(x, y, heightAt(surface, x, y) - GROUND_DROP_M, x, y, bottom);
    shade.push(0.85, 0.85);
    cuttable.push(1, 1);
  }
  for (let a = 0; a < S; a++) {
    const v = 2 * a;
    index.push(v, v + 1, v + 3, v, v + 3, v + 2);
  }
  const n = CUT_POINTS(surface);
  for (let face = 0; face < 2; face++) {
    const base = local.length / 3;
    for (let q = 0; q < n; q++) {
      local.push(0, 0, 0, 0, 0, 0);
      shade.push(face === 0 ? 1 : 0.92, face === 0 ? 1 : 0.92);
      cuttable.push(0, 0);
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
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setIndex(index);
  return g;
}

// The two cut faces along the cut's edges, from the trunk's axis to the
// surface's edge, their tops following the surface's profile there.
function updateCutFaces(g: THREE.BufferGeometry, surface: GroundSurface, cut: CutQuarter) {
  const attr = g.getAttribute("aLocal") as THREE.BufferAttribute;
  const arr = attr.array as Float32Array;
  const n = CUT_POINTS(surface);
  const start = 2 * (GROUND_SEGMENTS + 1);
  const bottom = surface.groundAtTrunk - SOIL_BLOCK_DEPTH_M;
  [cut.a, cut.b].forEach((dir, face) => {
    for (let q = 0; q < n; q++) {
      const r = Math.min(surface.radius, q * CUT_STEP_M);
      const x = dir[0] * r;
      const y = dir[1] * r;
      const v = 3 * (start + face * 2 * n + 2 * q);
      arr.set([x, y, heightAt(surface, x, y) - GROUND_DROP_M, x, y, bottom], v);
    }
  });
  attr.needsUpdate = true;
  (g.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
}

// The vertical extent the root zone's rays march through: from above the
// highest surface within R1 down to the lower of the deep layer's bottom
// and the upper layer's lowest bottom.
function rootBounds(surface: GroundSurface, zone: Extract<RootZone, { kind: "zone" }>) {
  let hi = -Infinity;
  let lo = Infinity;
  const step = surface.cellM;
  for (let x = -zone.R1; x <= zone.R1 + 1e-9; x += step) {
    for (let y = -zone.R1; y <= zone.R1 + 1e-9; y += step) {
      if (Math.hypot(x, y) > zone.R1 + step) continue;
      const h = heightAt(surface, x, y);
      hi = Math.max(hi, h);
      lo = Math.min(lo, h);
    }
  }
  return {
    top: hi + 0.05,
    bottom: Math.min(surface.groundAtTrunk - zone.D2, lo - zone.D1) - 0.05,
  };
}

// A 90° prism round the +x axis (scene frame: x east, y up): the cut quarter
// the root zone's fragments come from; the mesh turns with the cut.
function wedgePrism(radius: number, top: number, bottom: number): THREE.BufferGeometry {
  const segments = 24;
  const pos: number[] = [];
  const index: number[] = [];
  // Scene: x east, y up, z south; the wedge spans azimuth ±45° round +x.
  const ring = (y: number) => {
    const base = pos.length / 3;
    pos.push(0, y, 0);
    for (let s = 0; s <= segments; s++) {
      const th = (-45 + (90 * s) / segments) * (Math.PI / 180);
      pos.push(radius * Math.cos(th), y, radius * Math.sin(th));
    }
    return base;
  };
  const t = ring(top);
  const b = ring(bottom);
  for (let s = 0; s < segments; s++) {
    // Top and bottom fans (outward normals: up, down).
    index.push(t, t + 2 + s, t + 1 + s);
    index.push(b, b + 1 + s, b + 2 + s);
    // The outer arc.
    index.push(t + 1 + s, t + 2 + s, b + 2 + s, t + 1 + s, b + 2 + s, b + 1 + s);
  }
  // The two flat sides (from the axis out along each edge).
  index.push(t, t + 1, b + 1, t, b + 1, b);
  index.push(t, b, b + 1 + segments, t, b + 1 + segments, t + 1 + segments);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  return g;
}
