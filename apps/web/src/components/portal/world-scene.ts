import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { CrownGuide } from "@/lib/portal/crown-guide";
import { NO_TREE, SEGMENT_PRUNED, type WorldCloud, type WorldSkeleton } from "@/lib/world/format";
import {
  changeSpan,
  depthPanorama,
  divergingColor,
  easeInOut,
  enterState,
  ENTER_MS,
  exitState,
  EXIT_MS,
  farthest,
  groundAt,
  groundGrid,
  framedOverviewPose,
  lerpPose,
  OVERVIEW_FOV,
  parcelBox,
  type ParcelBox,
  panoramaPose,
  type LocalFrame,
  pickNearest,
  originOffset,
  rampColor,
  sceneOf,
  type GroundGrid,
  type Pose,
  type TransitionState,
  type Vec3,
} from "@/lib/world/geometry";
import {
  chooseLabels,
  labelScope,
  pickTree,
  type LabelScope,
  type Rect,
  type TreeOnScreen,
} from "@/lib/world/labels";
import { WEED_COLORS, type WorldWeedCell } from "@/lib/satellite/weed";
import {
  groundBilinear,
  MAX_RAIN,
  MAX_WATER,
  newBudget,
  newWater,
  REPLAY_POINT_GLSL,
  restartBudget,
  stepBudget,
  stepWater,
  type Budget,
  type ReplayLook,
  type WaterParticles,
} from "@/lib/world/replay-3d";
import {
  azimuthOfScene,
  look,
  nearestViewpoint,
  NO_INPUT,
  rayToGround,
  stepToward,
  turnBetween,
  WALK_EYE_M,
  WALK_FOV,
  walkArrows,
  walkStep,
  isMoving,
  zoomFov,
  type Bounds,
  type WalkArrow,
  type WalkInput,
  type WalkState,
} from "@/lib/world/walk";
import {
  CAMERA_MS,
  clampToBox,
  CONTEXT_SHARE,
  contextRadius,
  FADE_MS,
  fitDistance,
  focusCamera,
  focusOf,
  horizontalSlice,
  lowestCamera,
  sliceRange,
  SLICE_M,
  SLICE_OUTSIDE_SHARE,
  treeBox,
  treeFade,
  treeIndexOf,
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

// The 3D world of a visit (docs/3d-dunya.md): the coloured LiDAR cloud, the
// photo of the panorama the visitor stood in, and the measured crowns drawn
// on every tree. Imperative three.js; components/portal/world-view.tsx owns
// it and its React overlay.
//
// The transition: the camera starts exactly at the panorama's camera, with
// its yaw, pitch and vertical field of view, and the photo is drawn on a
// sphere around it, so the first frame is the panorama. A wave runs out from
// the camera: the points it has passed are drawn, and the photo disappears
// wherever the cloud seen in that direction (a depth panorama of the cloud
// itself) is nearer than the wave. Once the photo is gone the camera rises
// to an overview; leaving runs the same backwards.
//
// Visits (Faz 2): each visit's cloud is a layer placed by its origin in the
// first cloud's frame. Switching visits dissolves one into the other: the
// points are stored shuffled, so drawing the first k of them is an even
// sample, and the old layer's k shrinks while the new one's grows. A layer
// can arrive coarse (the first quarter of its points) and be completed later.
//
// Street View-like (docs/3d-dunya.md §10.4): while walking a disc follows the
// mouse on the ground and a click there glides to it, still looking the same
// way; arrows on the ground point to the nearest viewpoints around; the wheel
// or a pinch zooms; the ring under the mouse lights up; the compass turns
// north. A click on a ring walks to it (from the overview: down into the walk
// there); only a double click, or the "nearest panorama" button, flies down
// into its panorama, so a stray click never leaves the world.
//
// Moving around (docs/3d-dunya.md §10): the overview orbits (OrbitControls);
// the walk mode puts the camera at eye height on the ground, looks around by
// dragging and walks with the keys, the direction pad, the arrows or a click
// on the ground. The tour's panorama viewpoints stand on the ground as rings;
// a double click on one flies the camera down into it and the tour goes on in
// that panorama.

export type ColorMode = "photo" | "height" | "diameter" | "growth" | "sizeClass";

// Staff (Faz 3): how the tree's LiDAR size class suggestion compares with its
// recorded class (docs/3d-dunya.md §9.4); null: no suggestion.
export type SizeFlag = "match" | "differs";

export interface SceneTree {
  id: string;
  code: string;
  // East, north metres in the scene's frame (the first cloud's).
  en: [number, number];
  guide: CrownGuide | null;
  heightM: number | null;
  diameterM: number | null;
  // Change of the height since the previous visit that measured the tree.
  growthM: number | null;
  sizeFlag?: SizeFlag | null;
}

// A panorama viewpoint of the tour (east, north metres in the scene's frame).
export interface SceneViewpoint {
  id: string;
  en: [number, number];
}

export type Navigation = "orbit" | "walk";

// The single-tree mode (docs/3d-dunya.md §11): the slider ranges of the
// focused tree's slices (horizontal: metres above the ground; vertical:
// metres from the trunk), from its points in the visit on screen (the last
// visit that had them when this one has none).
export interface TreeFocusInfo {
  treeId: string;
  horizontal: { min: number; max: number; initial: number };
  vertical: { min: number; max: number; initial: number };
}

export interface SceneVisit {
  key: string;
  cloud: WorldCloud;
  trees: SceneTree[];
}

export interface WorldSceneOptions {
  container: HTMLElement;
  labels: HTMLElement;
  // The visit the panorama belongs to; its cloud's origin is the scene's frame.
  visit: SceneVisit;
  frame: LocalFrame;
  photoUrl: string | null;
  // The panorama's position in the cloud's frame, and how the visitor looked.
  eyeEN: [number, number];
  headingDeg: number;
  yawDeg: number;
  pitchDeg: number;
  fovDeg: number;
  cameraHeightM: number;
  reducedMotion: boolean;
  // Staff (Faz 3): no panorama to start from; the world opens straight in the
  // overview and closes at once.
  startOverview?: boolean;
  // The tour, after the descent from the map: opens straight in the overview,
  // and still flies back down into the panorama.
  enterAbove?: boolean;
  labelText: (tree: SceneTree) => string;
  onSelect: (treeId: string | null) => void;
  // A viewpoint ring was double clicked (the tour flies down into it).
  onViewpoint?: (viewpointId: string) => void;
  // The scene switched to the walk by itself (a double click in the overview).
  onNavigation?: (nav: Navigation) => void;
  // The compass needle (turned with the view every frame), and the azimuth
  // the view looks at, reported when its 8-point direction changes (not
  // every frame: the caller re-renders on it).
  compass?: () => HTMLElement | null;
  onHeading?: (azimuthDeg: number) => void;
  // The single-tree mode: the turntable stopped by itself (a drag, a zoom),
  // and the focused tree's slice ranges (on entering, on a visit switch).
  onTurntable?: (on: boolean) => void;
  onTreeFocus?: (info: TreeFocusInfo | null) => void;
  onEntered: () => void;
}

interface Layer {
  key: string;
  cloud: WorldCloud;
  points: THREE.Points;
  material: THREE.ShaderMaterial;
  treeIndex: Map<string, number>;
  trees: SceneTree[];
  // How many of its points are drawn (all once shown; animated while switching).
  drawn: number;
  // Winter scans: the branch skeleton, pruned wood and cuts (Faz 2b).
  skeleton: THREE.Group | null;
  // What the overview frames (docs/3d-dunya.md §3), from this cloud and its
  // trees; null for an empty cloud.
  box: ParcelBox | null;
  // The single-tree mode: the focused tree's part of the skeleton.
  focusSkeleton: { treeId: string; group: THREE.Group | null } | null;
}

// The single-tree mode (docs/3d-dunya.md §11). Points are isolated by the
// vertex shader's focus uniforms; no point buffer is rebuilt.
interface TreeMode {
  id: string;
  // Trunk (east, north, scene frame) and the ground under it (up).
  trunk: [number, number];
  groundU: number;
  // The tree's box in the scene frame's ENU (the last visit that had its
  // points), and the sphere the camera frames.
  box: TreeBox | null;
  focus: Focus | null;
  // Where panning may take the target: the box on entering, only ever
  // widened by a visit switch (the camera never moves on a switch, §2.6).
  panBox: TreeBox | null;
  // Crown middle above the ground (the horizontal slice starts there).
  middleM: number | null;
  // Where the camera was before (the way back).
  before: Pose;
  // Fading in (leaving false) or out, since when.
  fadeStart: number;
  leaving: boolean;
  spin: boolean;
  slice: { kind: SliceKind; value: number };
}

const SWITCH_MS = 1400;
// Between the overview and the walk; flying down into a panorama.
const NAV_MS = 900;
const DESCEND_MS = 1100;
// Largest point on screen (drawing-buffer pixels): from above, and walking,
// where the points next to the camera would otherwise blot out the view.
const POINT_PX_MAX = 28;
const WALK_POINT_PX_MAX = 12;
// The arrows on the ground while walking: how far ahead they lie, their
// colours (lit: under the mouse), and how far one moves before they are
// chosen again.
const ARROW_DISTANCE_M = 3.4;
const ARROW_COLOR = new THREE.Color(0xffffff);
const ARROW_LIT = new THREE.Color(0xffcf4d);
const ARROW_RECHOOSE_M = 0.4;
// Walking, a click on the ground farther than this picks nothing: a pixel
// there covers metres.
const WALK_PICK_MAX_M = 40;
// Viewpoint rings on the ground (radii, metres) and how near a click must be.
const RING_INNER_M = 0.32;
const RING_OUTER_M = 0.5;
const VIEWPOINT_PICK_PX = 28;
// A click on a ring acts once a double click (into its panorama) can no
// longer come.
const RING_CLICK_WAIT_MS = 300;
const DOUBLE_CLICK_MS = 800;
// Crown radius of a tree without a measured one (its pick silhouette).
const DEFAULT_CROWN_RADIUS_M = 1.5;
// Double click in the overview: one walks there.
const WALK_IN_MARGIN_M = 1;
// Walking from the overview starts within this margin of the trees, on the
// nearest viewpoint this close.
const WALK_START_MARGIN_M = 3;
const WALK_START_SNAP_M = 12;
// ...facing the trees: the view this far ahead stays among them.
const WALK_LOOK_AHEAD_M = 8;
// The disc under the mouse while walking (radius, metres) and the ring
// colours (lit: under the mouse).
const CURSOR_M = 0.45;
const RING_COLOR = new THREE.Color(0xffffff);
const RING_LIT = new THREE.Color(0xffcf4d);
// Turning the view north (the compass), milliseconds.
const SPIN_MS = 600;
// The single-tree mode: the orbit may look up from under the crown (the
// camera still stays above the ground, tree-focus.ts lowestCamera).
const TREE_MAX_POLAR = Math.PI * 0.85;
const ORBIT_MAX_POLAR = Math.PI * 0.495;
const ORBIT_MIN_DISTANCE = 2;
const ORBIT_MAX_DISTANCE = 400;
// A tree index no point has (the focused tree is not in this cloud).
const ABSENT_TREE = -10;

// Depth panorama resolution (a coarse grid is enough for the dissolve).
const DEPTH_W = 512;
const DEPTH_H = 256;
// Width of the bright front of the wave, metres.
const WAVE_M = 3;
// Point size in voxels: covers the gaps between neighbouring points.
const POINT_VOXELS = 1.8;
// Height the label stands at when the tree has no measured height.
const DEFAULT_TOP_M = 4;
const NO_DEPTH = 1e6;
const BACKGROUND = 0x0d1b24;
const GUIDE = 0xffffff;
// Size class mode (sRGB bytes): the suggestion differs / matches.
const FLAG_COLORS: Record<SizeFlag, readonly number[]> = {
  differs: [245, 140, 40],
  match: [90, 185, 120],
};
const GUIDE_SELECTED = 0xffcf4d;
// Weed cells lie this far above the ground.
const WEED_LIFT_M = 0.12;

// The replay (İP24 Faz 2, lib/world/replay-3d.ts mirrors it): off (uReplay 0)
// the points are drawn exactly as without it. On, each point gets the hour's
// brightness and tint, a gentle direct light (ground points: the normal of the
// walk's ground grid; crown points: straight up), the frost blend fading with
// height above the ground, and crown points sway with the wind (zero at the
// trunk foot; REPLAY_POINT_GLSL holds that part, from replay-3d.ts's
// constants). The ground grid comes as a float texture (heights, metres).
const POINT_VERTEX = /* glsl */ `
  attribute vec3 aColor;
  attribute float aTree;
  uniform vec3 uOrigin;
  uniform float uReveal;
  uniform float uSize;
  uniform float uScale;
  uniform float uSelected;
  uniform float uMaxSize;
  uniform float uReplay;
  uniform vec3 uSun;
  uniform float uBright;
  uniform vec3 uTint;
  uniform float uAmbient;
  uniform float uDirect;
  uniform float uFrost;
  uniform vec2 uWindDir;
  uniform float uWindSpeed;
  uniform float uSway;
  uniform float uTime;
  uniform sampler2D uGround;
  uniform vec3 uGroundGrid;
  uniform vec2 uGroundSize;
  uniform float uFocusOn;
  uniform float uFocus;
  uniform float uFocusFade;
  uniform vec2 uFocusTrunk;
  uniform float uFocusRadius;
  uniform vec4 uSlice;
  uniform float uSliceOn;
  varying vec3 vColor;
  varying float vWave;
  varying float vKeep;
  float groundZ(float c, float r) {
    vec2 cr = clamp(vec2(c, r), vec2(0.0), uGroundSize - 1.0);
    return texture2D(uGround, (cr + 0.5) / uGroundSize).r;
  }
  void main() {
    vec3 p = position;
    float d = distance(position, uOrigin);
    vKeep = step(d, uReveal);
    vWave = 1.0 - smoothstep(0.0, ${WAVE_M.toFixed(1)}, uReveal - d);
    vColor = aColor;
    // The single-tree mode (lib/world/tree-focus.ts focusBrightness): the
    // tree whole (in a slice, its points outside it dim), the ground round
    // the trunk as context, the rest fading out and then not drawn.
    float focusLight = 1.0;
    if (uFocusOn > 0.5) {
      if (aTree >= 0.0 && abs(aTree - uFocus) < 0.5) {
        if (uSliceOn > 0.5 && abs(dot(uSlice.xyz, position) - uSlice.w) > ${(SLICE_M / 2).toFixed(3)}) {
          focusLight = ${SLICE_OUTSIDE_SHARE.toFixed(3)};
        }
      } else if (aTree < 0.0 && distance(position.xz, uFocusTrunk) <= uFocusRadius) {
        focusLight = mix(1.0, ${CONTEXT_SHARE.toFixed(3)}, uFocusFade);
      } else {
        focusLight = 1.0 - uFocusFade;
        if (focusLight <= 0.0) {
          gl_PointSize = 0.0;
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
      }
    } else if (uSelected >= 0.0 && abs(aTree - uSelected) < 0.5) {
      vColor = mix(vColor, vec3(1.0, 0.81, 0.30), 0.5);
    }
    if (uReplay > 0.5) {
      vec4 w = modelMatrix * vec4(position, 1.0);
      float c = floor((w.x - uGroundGrid.x) / uGroundGrid.z);
      float r = floor((-w.z - uGroundGrid.y) / uGroundGrid.z);
      float h = max(0.0, w.y - groundZ(c, r));
      vec3 normal = vec3(0.0, 1.0, 0.0);
      if (aTree < 0.0) {
        float gx = (groundZ(c + 1.0, r) - groundZ(c - 1.0, r)) / (2.0 * uGroundGrid.z);
        float gy = (groundZ(c, r + 1.0) - groundZ(c, r - 1.0)) / (2.0 * uGroundGrid.z);
        normal = normalize(vec3(-gx, 1.0, gy));
      }
${REPLAY_POINT_GLSL}
    }
    vColor *= focusLight;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = clamp(uSize * uScale / max(-mv.z, 0.05), 1.0, uMaxSize);
    gl_Position = projectionMatrix * mv;
  }
`;

const POINT_FRAGMENT = /* glsl */ `
  uniform float uWaveOn;
  uniform float uDim;
  varying vec3 vColor;
  varying float vWave;
  varying float vKeep;
  void main() {
    if (vKeep < 0.5) discard;
    vec2 c = gl_PointCoord - 0.5;
    if (dot(c, c) > 0.25) discard;
    vec3 color = mix(vColor * uDim, vec3(0.55, 0.95, 1.0), vWave * uWaveOn * 0.85);
    gl_FragColor = vec4(color, 1.0);
  }
`;

const PHOTO_VERTEX = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// Direction (scene axes: x east, y up, z south) -> panorama image: the
// centre column looks along the heading, azimuth grows to the right, the top
// row is the zenith. Both textures are uploaded without flipping.
const PHOTO_FRAGMENT = /* glsl */ `
  #define PI 3.141592653589793
  uniform sampler2D uPhoto;
  uniform sampler2D uDepth;
  uniform float uHeading;
  uniform float uReveal;
  uniform float uOpacity;
  uniform float uHasPhoto;
  varying vec3 vDir;
  void main() {
    vec3 d = normalize(vDir);
    float az = atan(d.x, -d.z);
    float el = asin(clamp(d.y, -1.0, 1.0));
    vec2 uv = vec2(fract((az - uHeading) / (2.0 * PI) + 0.5), 0.5 - el / PI);
    float depth = texture2D(uDepth, uv).r;
    float ahead = smoothstep(uReveal - 1.0, uReveal, depth);
    vec3 photo = uHasPhoto > 0.5 ? texture2D(uPhoto, uv).rgb : vec3(0.05, 0.1, 0.14);
    gl_FragColor = vec4(photo, uOpacity * ahead);
  }
`;

// Rain streaks (the replay): each streak is a line of two vertices whose
// position attribute is a random seed in a unit cube; the shader lays them in
// a box around uCenter, anchored to the world (moving the camera does not drag
// the rain along), falling at uSpeed and slanted by the wind.
const RAIN_BOX = [36, 24, 36] as const;
const RAIN_VERTEX = /* glsl */ `
  attribute float aEnd;
  uniform vec3 uCenter;
  uniform float uTime;
  uniform float uSpeed;
  uniform float uLength;
  uniform vec2 uSlant;
  void main() {
    vec3 box = vec3(${RAIN_BOX.map((x) => x.toFixed(1)).join(", ")});
    vec3 s = position * box;
    vec3 p = uCenter + mod(s - uCenter - vec3(0.0, uTime * uSpeed, 0.0), box) - 0.5 * box;
    if (aEnd > 0.5) p -= normalize(vec3(uSlant.x, -1.0, uSlant.y)) * uLength;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }
`;
const RAIN_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  void main() {
    gl_FragColor = vec4(uColor, 0.55);
  }
`;
const RAIN_RGB = [0.78, 0.86, 0.95] as const;
// Surface water: small bright points this far above the ground, born within
// WATER_RADIUS_M of where one stands or looks.
const WATER_LIFT_M = 0.04;
const WATER_RADIUS_M = 25;
// Far below the ground: a particle put here is not seen.
const HIDDEN_Y = -1e5;
const WATER_RGB = 0xd8f2ff;
// Rain falls around a point this far in front of the camera at most (from
// above: among the trees, not only next to the lens).
const RAIN_AHEAD_M = 25;
// Redraws for the rain, water and sway alone (the camera still): at most
// this often, also on faster screens.
const ANIMATE_FRAME_MS = 1000 / 60 - 1;

export class WorldScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly photoMaterial: THREE.ShaderMaterial;
  private readonly photo: THREE.Mesh;
  private readonly guides = new THREE.Group();
  private readonly guideMaterial: THREE.LineBasicMaterial;
  private readonly dashedMaterial: THREE.LineDashedMaterial;
  private readonly selectedGroup = new THREE.Group();
  private readonly weed = new THREE.Group();
  private readonly ground: GroundGrid;
  private readonly start: Pose;
  // The overview the world rises to; framed for the screen's aspect, so
  // recomputed when the size is known (onResize) until the rise starts.
  private overview: Pose;
  private readonly azimuth: number;
  private readonly maxReveal: number;
  private readonly eye: Vec3;
  private readonly frameHeightM: number;
  private readonly layers = new Map<string, Layer>();
  private readonly labelEls = new Map<string, HTMLButtonElement>();
  private readonly tops = new Map<string, THREE.Vector3>();
  // Per tree, fixed while the visit is on screen: its top (label anchor),
  // ground point, middle and crown radius (the pick silhouette).
  private anchors: TreeAnchor[] = [];
  // treesOnScreen of the last camera pose (labels and hover share it).
  private screenCache: { key: string; list: TreeOnScreen[] } | null = null;
  // The chrome rectangles labels avoid, re-measured at most every 250 ms.
  private covered: { at: number; rects: Rect[] } | null = null;
  // What each label element shows now (written only when it changes).
  private readonly labelState = new Map<string, string>();
  private readonly resize: ResizeObserver;
  private readonly textures: THREE.Texture[] = [];
  private layer: Layer;
  private trees: SceneTree[];
  private mode: ColorMode = "photo";
  private skeletonOn = true;
  private switching: { from: Layer; to: Layer; start: number } | null = null;
  private nav: Navigation = "orbit";
  private walk: WalkState = { e: 0, n: 0, yawDeg: 0, pitchDeg: 0 };
  private walkInput: WalkInput = NO_INPUT;
  private walkTarget: [number, number] | null = null;
  private walkAfter: (() => void) | null = null;
  // Walking to a clicked ground point keeps the view's direction.
  private walkKeepHeading = false;
  // Zoom while walking (the wheel, a pinch).
  private walkFov = WALK_FOV;
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private pinch: { distance: number; fov: number } | null = null;
  // The arrows on the ground while walking, where they were chosen, and the
  // one under the mouse.
  private readonly arrows = new THREE.Group();
  private readonly arrowGeometry: THREE.ShapeGeometry;
  private arrowList: WalkArrow<SceneViewpoint>[] = [];
  private arrowsFrom: [number, number] | null = null;
  private litArrow = -1;
  // The disc under the mouse, where the mouse is, and the ring it is over.
  private readonly cursor = new THREE.Group();
  private hover: { x: number; y: number } | null = null;
  private hoverDirty = false;
  private litRing = -1;
  // Turning to an azimuth (the compass): from, by how much, since when.
  private spin: { from: number; delta: number; start: number } | null = null;
  private lastHeading = NaN;
  private readonly bounds: Bounds;
  // A camera flight inside the world (overview <-> walk, down into a panorama).
  private flight: { from: Pose; to: Pose; start: number; ms: number; done: () => void } | null =
    null;
  private lastTick = 0;
  private viewpoints: SceneViewpoint[] = [];
  private viewpointMesh: THREE.InstancedMesh | null = null;
  private readonly ringGeometry: THREE.RingGeometry;
  private readonly ringMaterial: THREE.MeshBasicMaterial;
  private frame = 0;
  private phase: "entering" | "world" | "exiting" | "descending" | "done" = "entering";
  private phaseStart = 0;
  private onExited: (() => void) | null = null;
  private dirty = true;
  private overlayOpacity = 0;
  private selected: string | null = null;
  private scale = 1;
  private disposed = false;
  // The container has had a size (the overview is framed for it).
  private sized = false;
  // The replay (İP24 Faz 2): uniforms every point layer shares, the hour on
  // screen, the rain and surface water layers, and the share of their counts
  // drawn (halved while frames are slow, replay-3d.ts stepBudget).
  private readonly replayUniforms = {
    uReplay: { value: 0 },
    uSun: { value: new THREE.Vector3(0, 1, 0) },
    uBright: { value: 1 },
    uTint: { value: new THREE.Vector3(1, 1, 1) },
    uAmbient: { value: 1 },
    uDirect: { value: 0 },
    uFrost: { value: 0 },
    // Where the wind blows to (scene x, z; unit) and its speed, m/s.
    uWindDir: { value: new THREE.Vector2(0, 0) },
    uWindSpeed: { value: 0 },
    uSway: { value: 0 },
    uTime: { value: 0 },
    uGround: { value: null as THREE.DataTexture | null },
    uGroundGrid: { value: new THREE.Vector3(0, 0, 1) },
    uGroundSize: { value: new THREE.Vector2(1, 1) },
  };
  private replay: ReplayLook | null = null;
  private rain: THREE.LineSegments | null = null;
  private waterPoints: THREE.Points | null = null;
  private water: WaterParticles | null = null;
  private budget: Budget = newBudget(0);
  // The counts drawn now (a change restarts the budget's window).
  private rainDrawn = 0;
  private waterDrawn = 0;
  // Only the replay's motion needs a redraw (the camera still): no labels,
  // compass or picking. When the last such redraw was.
  private replayDirty = false;
  private animatedAt = 0;
  // The single-tree mode: its state, and the focus uniforms every layer
  // shares (each layer has its own tree index, trunk and slice: indices and
  // origins differ between clouds).
  private tree: TreeMode | null = null;
  // The pose the flight out of the mode is heading for, until it lands: a
  // re-entry during that flight still comes back there, not to mid-air.
  private treeReturn: Pose | null = null;
  private readonly focusUniforms = {
    uFocusOn: { value: 0 },
    uFocusFade: { value: 0 },
    uFocusRadius: { value: 0 },
    uSliceOn: { value: 0 },
  };

  constructor(private readonly options: WorldSceneOptions) {
    const { container } = options;
    const cloud = options.visit.cloud;
    this.frameHeightM = cloud.header.origin_height_m;
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(BACKGROUND);
    this.renderer.domElement.dataset.testid = "world-canvas";
    // The world is described by its controls and panels, not the drawing.
    this.renderer.domElement.setAttribute("aria-hidden", "true");
    container.appendChild(this.renderer.domElement);

    this.ground = groundGrid(cloud.enu, cloud.tree, cloud.count);
    const groundTexture = new THREE.DataTexture(
      this.ground.z,
      this.ground.cols,
      this.ground.rows,
      THREE.RedFormat,
      THREE.FloatType,
    );
    groundTexture.needsUpdate = true;
    this.textures.push(groundTexture);
    this.replayUniforms.uGround.value = groundTexture;
    this.replayUniforms.uGroundGrid.value.set(this.ground.minE, this.ground.minN, this.ground.cell);
    this.replayUniforms.uGroundSize.value.set(this.ground.cols, this.ground.rows);
    this.bounds = {
      minE: this.ground.minE,
      minN: this.ground.minN,
      maxE: this.ground.minE + this.ground.cols * this.ground.cell,
      maxN: this.ground.minN + this.ground.rows * this.ground.cell,
    };
    this.ringGeometry = new THREE.RingGeometry(RING_INNER_M, RING_OUTER_M, 32);
    this.ringGeometry.rotateX(-Math.PI / 2);
    this.ringMaterial = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.buildCursor();
    this.arrowGeometry = arrowShape();
    this.arrows.name = "arrows";
    this.arrows.visible = false;
    this.scene.add(this.arrows);
    const [eE, eN] = options.eyeEN;
    const groundZ = groundAt(this.ground, eE, eN);
    const eyeEnu: Vec3 = [eE, eN, groundZ + options.cameraHeightM];
    this.eye = sceneOf(...eyeEnu);
    const azimuth = options.headingDeg + options.yawDeg;
    this.start = panoramaPose(this.eye, azimuth, options.pitchDeg, options.fovDeg);
    this.azimuth = azimuth;
    this.maxReveal = Math.max(10, farthest(cloud.enu, cloud.count, eyeEnu)) + WAVE_M;

    this.camera = new THREE.PerspectiveCamera(options.fovDeg, 1, 0.05, 2000);
    this.applyPose(this.start);
    // For the winter skeleton's tubes (the points are unlit).
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.2);
    sun.position.set(30, 60, 20);
    this.scene.add(sun);

    this.layer = this.makeLayer(options.visit);
    this.layers.set(this.layer.key, this.layer);
    this.trees = options.visit.trees;
    // Framed for a square screen until onResize knows the real one.
    this.overview = this.framedOverview(azimuth);

    // The photo sphere around the panorama's camera.
    const depth = depthPanorama(
      cloud.enu,
      cloud.count,
      eyeEnu,
      options.headingDeg,
      DEPTH_W,
      DEPTH_H,
    );
    for (let i = 0; i < depth.length; i++) if (!Number.isFinite(depth[i])) depth[i] = NO_DEPTH;
    const depthTexture = new THREE.DataTexture(
      depth,
      DEPTH_W,
      DEPTH_H,
      THREE.RedFormat,
      THREE.FloatType,
    );
    depthTexture.needsUpdate = true;
    this.textures.push(depthTexture);
    this.photoMaterial = new THREE.ShaderMaterial({
      vertexShader: PHOTO_VERTEX,
      fragmentShader: PHOTO_FRAGMENT,
      side: THREE.BackSide,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uPhoto: { value: null },
        uDepth: { value: depthTexture },
        uHeading: { value: (options.headingDeg * Math.PI) / 180 },
        uReveal: { value: 0 },
        uOpacity: { value: 1 },
        uHasPhoto: { value: 0 },
      },
    });
    this.photo = new THREE.Mesh(new THREE.SphereGeometry(500, 96, 48), this.photoMaterial);
    this.photo.position.set(...this.eye);
    // Drawn over the points: the photo covers them until the wave passes.
    this.photo.renderOrder = 1;
    this.photo.frustumCulled = false;
    this.scene.add(this.photo);
    if (options.photoUrl) this.loadPhoto(options.photoUrl);

    // Measurement drawings.
    this.guideMaterial = new THREE.LineBasicMaterial({
      color: GUIDE,
      transparent: true,
      opacity: 0,
    });
    this.dashedMaterial = new THREE.LineDashedMaterial({
      color: GUIDE,
      transparent: true,
      opacity: 0,
      dashSize: 0.25,
      gapSize: 0.2,
    });
    this.scene.add(this.guides);
    this.scene.add(this.selectedGroup);
    this.scene.add(this.weed);
    this.buildGuides();

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enabled = false;
    this.controls.enableDamping = !options.reducedMotion;
    this.controls.maxPolarAngle = ORBIT_MAX_POLAR;
    this.controls.minDistance = ORBIT_MIN_DISTANCE;
    this.controls.maxDistance = ORBIT_MAX_DISTANCE;
    // The wheel zooms towards what is under the mouse, a notch at a time.
    this.controls.zoomSpeed = 1.6;
    this.controls.zoomToCursor = true;
    this.controls.target.set(...this.overview.target);
    this.controls.addEventListener("change", () => {
      this.dirty = true;
    });
    // A drag or a zoom stops the single-tree mode's turntable for good.
    this.controls.addEventListener("start", () => {
      if (this.tree?.spin && !this.tree.leaving) {
        this.tree.spin = false;
        this.options.onTurntable?.(false);
      }
    });

    this.renderer.domElement.addEventListener("pointerdown", this.onPointerDown);
    this.renderer.domElement.addEventListener("pointermove", this.onPointerMove);
    this.renderer.domElement.addEventListener("pointerup", this.onPointerUp);
    this.renderer.domElement.addEventListener("click", this.onCanvasClick);
    this.renderer.domElement.addEventListener("dblclick", this.onDoubleClick);
    this.renderer.domElement.addEventListener("pointerleave", this.onPointerLeave);
    this.renderer.domElement.addEventListener("pointercancel", this.onPointerUp);
    this.renderer.domElement.addEventListener("wheel", this.onWheel, { passive: false });
    // The tree labels lie over the canvas (from above, over much of it): a
    // wheel turn on one zooms the world, not the page.
    options.labels.addEventListener("wheel", this.onLabelWheel, { passive: false });
    this.resize = new ResizeObserver(() => this.onResize());
    this.resize.observe(container);
    this.onResize();

    this.phaseStart = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  // ---------------------------------------------------------------------------
  // Public
  // ---------------------------------------------------------------------------

  get visitKey() {
    return this.layer.key;
  }

  hasVisit(key: string) {
    return this.layers.has(key);
  }

  // A visit's cloud: a new layer (hidden until shown), or the complete cloud of
  // a layer that arrived coarse.
  setVisit(visit: SceneVisit) {
    const old = this.layers.get(visit.key);
    if (!old) {
      const layer = this.makeLayer(visit);
      layer.drawn = 0;
      layer.points.geometry.setDrawRange(0, 0);
      layer.points.visible = false;
      this.layers.set(visit.key, layer);
      return;
    }
    const shown = old.drawn === old.cloud.count;
    this.fillLayer(old, visit.cloud);
    old.trees = visit.trees;
    old.box = this.boxOf(old);
    if (shown) old.drawn = old.cloud.count;
    old.points.geometry.setDrawRange(0, old.drawn);
    this.paint(old);
    if (old === this.layer) {
      this.trees = visit.trees;
      this.buildGuides();
    }
    this.dirty = true;
  }

  // Dissolves into another visit's cloud; its measurements replace the drawings.
  showVisit(key: string) {
    const to = this.layers.get(key);
    if (!to || to === this.layer) return;
    const from = this.switching ? this.switching.to : this.layer;
    if (this.switching) this.finishSwitch();
    this.layer = to;
    this.trees = to.trees;
    to.points.visible = true;
    this.paint(to);
    this.buildGuides();
    // The single-tree mode stays, its tree selected, even where this cloud
    // has none of its points (then only the context ground shows).
    const keep = this.tree && !this.tree.leaving ? this.tree.id : null;
    this.select(
      this.selected && (to.treeIndex.has(this.selected) || this.selected === keep)
        ? this.selected
        : null,
    );
    if (this.tree) this.focusLayer(to);
    if (this.options.reducedMotion || this.phase !== "world") {
      this.switching = { from, to, start: -Infinity };
      this.finishSwitch();
    } else {
      this.switching = { from, to, start: performance.now() };
    }
    this.dirty = true;
  }

  // Shows or hides the winter skeleton (the points are dimmed behind it).
  setSkeleton(on: boolean) {
    this.skeletonOn = on;
    this.showSkeletons();
  }

  // The replay's hour (İP24 Faz 2, lib/world/replay-3d.ts replayLook), or
  // null: the scene exactly as before (background, colours, positions; the
  // rain and water layers hidden, the budget back to whole). The weed layer
  // is world-view.tsx's to hide while the replay is open. The winter skeleton,
  // the selection, guides and labels keep their colours at night: drawn
  // marks, not the measured scene, they must stay readable.
  setReplay(look: ReplayLook | null) {
    const u = this.replayUniforms;
    this.replay = look;
    this.dirty = true;
    // Read by the browser tests: what the hour shows.
    const data = this.renderer.domElement.dataset;
    data.replayRain = String(look?.rain.count ?? 0);
    data.replayWater = String(look?.water.count ?? 0);
    data.replaySway = String(!!look?.sway);
    if (!look) {
      u.uReplay.value = 0;
      u.uSway.value = 0;
      this.renderer.setClearColor(BACKGROUND);
      if (this.rain) this.rain.visible = false;
      if (this.waterPoints) this.waterPoints.visible = false;
      this.water = null;
      this.rainDrawn = 0;
      this.waterDrawn = 0;
      this.budget = newBudget(performance.now());
      return;
    }
    // A fresh start: the first frames (shaders compiling) do not count.
    if (u.uReplay.value === 0) this.budget = newBudget(performance.now());
    u.uReplay.value = 1;
    u.uSun.value.set(...look.sun);
    u.uBright.value = look.brightness;
    u.uTint.value.set(...look.tint);
    u.uAmbient.value = look.ambient;
    u.uDirect.value = look.direct;
    u.uFrost.value = look.frost;
    u.uWindDir.value.set(look.wind.x, look.wind.z);
    u.uWindSpeed.value = look.wind.speedMs;
    u.uSway.value = look.sway ? 1 : 0;
    this.renderer.setClearColor(new THREE.Color().setRGB(...look.sky, THREE.SRGBColorSpace));
    this.applyRainCounts();
  }

  // The rain streaks and surface water of the hour, at the current budget.
  // A new layer or count restarts the budget's window (its first frames
  // compile shaders and fill buffers).
  private applyRainCounts() {
    const look = this.replay;
    if (!look) return;
    const share = this.budget.share;
    const rainCount = Math.floor(look.rain.count * share);
    const area = this.waterArea();
    const waterCount = Math.floor(look.water.count * share * area.share);
    if (
      rainCount !== this.rainDrawn ||
      waterCount !== this.waterDrawn ||
      (rainCount && !this.rain)
    ) {
      restartBudget(this.budget, performance.now());
    }
    this.rainDrawn = rainCount;
    this.waterDrawn = waterCount;
    if (rainCount > 0) {
      const rain = this.rain ?? this.buildRain();
      const m = rain.material as THREE.ShaderMaterial;
      m.uniforms.uSpeed.value = look.rain.speed;
      m.uniforms.uLength.value = look.rain.length;
      const slant = Math.min(1, look.wind.speedMs / Math.max(1, look.rain.speed));
      m.uniforms.uSlant.value.set(look.wind.x * slant, look.wind.z * slant);
      const b = look.brightness;
      m.uniforms.uColor.value.set(RAIN_RGB[0] * b, RAIN_RGB[1] * b, RAIN_RGB[2] * b);
      rain.geometry.setDrawRange(0, rainCount * 2);
      rain.visible = true;
    } else if (this.rain) {
      this.rain.visible = false;
    }
    if (waterCount > 0) {
      const points = this.waterPoints ?? this.buildWater();
      if (!this.water || this.water.e.length !== waterCount) {
        this.water = newWater(waterCount, area.centre, area.radius);
      }
      // Darker and fainter at night, as the points around them.
      const material = points.material as THREE.PointsMaterial;
      material.color.setHex(WATER_RGB).multiplyScalar(look.brightness);
      material.opacity = 0.5 + 0.4 * look.brightness;
      points.geometry.setDrawRange(0, waterCount);
      points.visible = true;
      this.placeWater();
    } else {
      this.water = null;
      if (this.waterPoints) this.waterPoints.visible = false;
    }
  }

  // Where the surface water runs: round where one stands or looks; in the
  // single-tree mode only on the context ground round the trunk (the rest of
  // the ground is not drawn), with as many particles as that area's share.
  private waterArea(): { centre: [number, number]; radius: number; share: number } {
    if (this.treeOn) {
      const radius = Math.min(WATER_RADIUS_M, this.focusUniforms.uFocusRadius.value);
      return { centre: this.tree!.trunk, radius, share: (radius / WATER_RADIUS_M) ** 2 };
    }
    return { centre: this.focusEN(), radius: WATER_RADIUS_M, share: 1 };
  }

  // The water is born again in its area (entering or leaving the mode).
  private resetWater() {
    this.water = null;
    if (this.replay) this.applyRainCounts();
  }

  private buildRain(): THREE.LineSegments {
    const seeds = new Float32Array(MAX_RAIN * 2 * 3);
    const ends = new Float32Array(MAX_RAIN * 2);
    for (let i = 0; i < MAX_RAIN; i++) {
      const x = Math.random();
      const y = Math.random();
      const z = Math.random();
      seeds.set([x, y, z, x, y, z], i * 6);
      ends[i * 2 + 1] = 1;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(seeds, 3));
    geometry.setAttribute("aEnd", new THREE.BufferAttribute(ends, 1));
    const material = new THREE.ShaderMaterial({
      vertexShader: RAIN_VERTEX,
      fragmentShader: RAIN_FRAGMENT,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uCenter: { value: new THREE.Vector3() },
        uTime: this.replayUniforms.uTime,
        uSpeed: { value: 0 },
        uLength: { value: 0 },
        uSlant: { value: new THREE.Vector2() },
        uColor: { value: new THREE.Vector3(...RAIN_RGB) },
      },
    });
    const rain = new THREE.LineSegments(geometry, material);
    rain.frustumCulled = false;
    rain.renderOrder = 2;
    this.scene.add(rain);
    this.rain = rain;
    return rain;
  }

  private buildWater(): THREE.Points {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array(MAX_WATER * 3), 3).setUsage(
        THREE.DynamicDrawUsage,
      ),
    );
    const material = new THREE.PointsMaterial({
      color: WATER_RGB,
      size: 0.22,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    this.scene.add(points);
    this.waterPoints = points;
    return points;
  }

  // The water particles' scene positions, just above the ground grid
  // (bilinear, as their slope); only the drawn part of the buffer is sent.
  private placeWater() {
    const w = this.water;
    const points = this.waterPoints;
    if (!w || !points) return;
    const attr = points.geometry.getAttribute("position") as THREE.BufferAttribute;
    const out = attr.array as Float32Array;
    // The single-tree mode: water that ran out of the context ground (which
    // alone is drawn) is not drawn either, until it is born again inside.
    const area = this.treeOn ? this.waterArea() : null;
    for (let i = 0; i < w.e.length; i++) {
      const e = w.e[i]!;
      const n = w.n[i]!;
      const gone = area && Math.hypot(e - area.centre[0], n - area.centre[1]) > area.radius;
      out[i * 3] = e;
      out[i * 3 + 1] = gone ? HIDDEN_Y : groundBilinear(this.ground, e, n).z + WATER_LIFT_M;
      out[i * 3 + 2] = -n;
    }
    attr.clearUpdateRanges();
    attr.addUpdateRange(0, w.e.length * 3);
    attr.needsUpdate = true;
  }

  // One frame of the replay: the budget from the frame time, and, at most
  // ANIMATE_FRAME_MS apart, the motion (time, rain centre, water) and a
  // redraw of the drawing alone (replayDirty).
  private stepReplay(now: number, dtS: number) {
    const look = this.replay;
    if (!look?.animate) return;
    if (stepBudget(this.budget, now, dtS * 1000)) this.applyRainCounts();
    // The camera moving redraws anyway.
    if (!this.dirty && now - this.animatedAt < ANIMATE_FRAME_MS) return;
    const stepS = this.animatedAt ? (now - this.animatedAt) / 1000 : 0;
    this.animatedAt = now;
    this.replayUniforms.uTime.value = now / 1000;
    if (this.rain?.visible) {
      const m = this.rain.material as THREE.ShaderMaterial;
      const ahead = Math.min(RAIN_AHEAD_M, this.camera.position.distanceTo(this.controls.target));
      const centre = m.uniforms.uCenter.value as THREE.Vector3;
      this.camera.getWorldDirection(centre);
      centre.multiplyScalar(this.nav === "walk" ? 0 : ahead).add(this.camera.position);
    }
    if (this.water) {
      const area = this.waterArea();
      stepWater(this.water, this.ground, stepS, look.water.speed, area.centre, area.radius);
      this.placeWater();
    }
    this.replayDirty = true;
  }

  // The satellite weed layer (İP21): squares on the ground, or none. An
  // estimate drawn over the measured cloud, never mixed into its colours.
  setWeed(cells: WorldWeedCell[]) {
    disposeGroup(this.weed);
    for (const level of [1, 2, 3] as const) {
      const list = cells.filter((c) => c.level === level);
      if (list.length === 0) continue;
      const geometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
      const material = new THREE.MeshBasicMaterial({
        color: WEED_COLORS[level],
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.InstancedMesh(geometry, material, list.length);
      const matrix = new THREE.Matrix4();
      list.forEach((c, i) => {
        const up = groundAt(this.ground, c.en[0], c.en[1]) + WEED_LIFT_M;
        matrix.makeScale(c.sizeM, 1, c.sizeM).setPosition(...sceneOf(c.en[0], c.en[1], up));
        mesh.setMatrixAt(i, matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.frustumCulled = false;
      this.weed.add(mesh);
    }
    this.weed.visible = this.overlayOpacity > 0 && !this.treeOn;
    this.renderer.domElement.dataset.weed = String(cells.length);
    this.dirty = true;
  }

  // Staff: the size class flags changed (a suggestion was accepted).
  setSizeFlags(flags: Record<string, SizeFlag>) {
    for (const layer of this.layers.values()) {
      layer.trees = layer.trees.map((t) => ({ ...t, sizeFlag: flags[t.id] ?? null }));
    }
    this.trees = this.layer.trees;
    if (this.mode === "sizeClass") {
      for (const layer of this.layers.values()) this.paint(layer);
    }
    this.dirty = true;
  }

  setColorMode(mode: ColorMode) {
    this.mode = mode;
    this.paint(this.layer);
    this.dirty = true;
  }

  select(treeId: string | null) {
    this.selected = treeId;
    for (const layer of this.layers.values()) {
      const index = treeId === null ? undefined : layer.treeIndex.get(treeId);
      layer.material.uniforms.uSelected.value = index ?? -1;
    }
    disposeGroup(this.selectedGroup);
    const tree = treeId ? this.trees.find((t) => t.id === treeId) : undefined;
    if (tree?.guide) {
      const material = new THREE.LineBasicMaterial({ color: GUIDE_SELECTED, depthTest: false });
      this.selectedGroup.add(this.guideLines(tree, material, material, false));
    }
    for (const [id, el] of this.labelEls) {
      el.dataset.selected = id === treeId ? "true" : "false";
    }
    this.dirty = true;
  }

  // Flies the camera over a tree and keeps orbiting around it; walking, walks
  // up to it.
  flyTo(treeId: string) {
    const top = this.tops.get(treeId);
    if (!top) return;
    if (this.nav === "walk") {
      const te = top.x;
      const tn = -top.z;
      const d = Math.hypot(te - this.walk.e, tn - this.walk.n);
      if (d < 0.1) return;
      // Stop a few metres short, facing the tree.
      const stop = Math.max(0, d - 4) / d;
      this.walkTo([
        this.walk.e + (te - this.walk.e) * stop,
        this.walk.n + (tn - this.walk.n) * stop,
      ]);
      return;
    }
    const target = top.clone();
    target.y -= 1.5;
    const offset = this.camera.position.clone().sub(this.controls.target);
    offset.setLength(Math.min(Math.max(offset.length(), 10), 18));
    this.controls.target.copy(target);
    this.camera.position.copy(target.clone().add(offset));
    this.controls.update();
    this.dirty = true;
  }

  exit(done: () => void) {
    if (this.phase === "exiting" || this.phase === "descending" || this.phase === "done") return;
    this.onExited = done;
    this.dropTreeMode();
    this.controls.enabled = false;
    this.flight = null;
    this.walkInput = NO_INPUT;
    this.walkTarget = null;
    if (this.switching) this.finishSwitch();
    // Fly back from wherever the visitor orbited to.
    this.current = this.poseNow();
    this.phase = "exiting";
    this.phaseStart = performance.now();
    if (this.instant) this.phaseStart -= EXIT_MS;
  }

  // ---------------------------------------------------------------------------
  // The single-tree mode (docs/3d-dunya.md §11)
  // ---------------------------------------------------------------------------

  // The mode is on (and not on its way out).
  private get treeOn(): boolean {
    return !!this.tree && !this.tree.leaving;
  }

  // Isolates a tree with points in the cloud on screen: everything else
  // fades out (its ground stays as context), the camera flies round it and
  // orbits it, the turntable starts if `spin`. False when the cloud has
  // none of its points (nothing changes).
  enterTreeMode(treeId: string, spin: boolean): boolean {
    // A flight under way (back from the mode, overview <-> walk) gives way.
    if (this.phase !== "world") return false;
    const sceneTree = this.trees.find((t) => t.id === treeId);
    if (!sceneTree) return false;
    const index = this.layer.treeIndex.get(treeId) ?? null;
    if (!treeBox(this.layer.cloud.enu, this.layer.cloud.tree, this.layer.cloud.count, index)) {
      return false;
    }
    // Where the camera is and looks, before walking ends. The way back: a
    // mode on its way out (or its flight back) still goes back to where it
    // began; from walking, to the overview the walk button would give
    // (docs/3d-dunya.md §11.1).
    const from = this.poseNow();
    const heading = this.headingNow();
    const before =
      this.tree?.before ??
      this.treeReturn ??
      (this.nav === "walk" ? this.overviewFromWalk() : from);
    this.treeReturn = null;
    this.flight = null;
    // Walking ends: the mode orbits the tree.
    if (this.nav === "walk") {
      this.nav = "orbit";
      this.walkInput = NO_INPUT;
      this.walkTarget = null;
      this.updateArrows();
    }
    this.spin = null;
    const fade = this.tree ? this.focusUniforms.uFocusFade.value : 0;
    this.tree = {
      id: treeId,
      trunk: sceneTree.en,
      groundU: groundAt(this.ground, sceneTree.en[0], sceneTree.en[1]),
      box: null,
      focus: null,
      panBox: null,
      middleM: sceneTree.guide?.bracketM ?? null,
      before,
      // A mode still fading out fades back in from where it is.
      fadeStart: performance.now() - fade * FADE_MS,
      leaving: false,
      spin,
      slice: { kind: "none", value: 0 },
    };
    this.focusUniforms.uFocusOn.value = 1;
    this.focusUniforms.uSliceOn.value = 0;
    for (const layer of this.layers.values()) this.focusLayer(layer);
    this.select(treeId);
    this.showGuides();
    this.showSkeletons();
    if (this.viewpointMesh) this.viewpointMesh.visible = false;
    this.weed.visible = false;
    this.cursor.visible = false;
    this.labelState.clear();
    this.resetWater();
    // The camera: round the tree, keeping the way it looks, with the orbit's
    // field of view (walking may have zoomed in), and the fit for it.
    const focus = this.tree.focus!;
    const position = focusCamera(focus, OVERVIEW_FOV, this.camera.aspect, heading);
    const to: Pose = {
      position: sceneOf(...position),
      target: sceneOf(...focus.target),
      fovDeg: OVERVIEW_FOV,
    };
    this.controls.enabled = false;
    this.fly(from, to, CAMERA_MS, () => {
      const tree = this.tree;
      if (!tree || tree.leaving) return;
      // Never closer than the fit (portrait screens), and the camera stays
      // where it landed even if a visit switch changed the box meanwhile.
      const limits = this.treeZoom(tree.focus?.radius ?? focus.radius);
      const reach = Math.hypot(
        to.position[0] - to.target[0],
        to.position[1] - to.target[1],
        to.position[2] - to.target[2],
      );
      this.controls.target.set(...to.target);
      this.controls.minDistance = Math.min(limits.min, reach);
      this.controls.maxDistance = Math.max(limits.max, reach);
      this.controls.maxPolarAngle = TREE_MAX_POLAR;
      // The target stays on the tree: the wheel zooms towards it.
      this.controls.zoomToCursor = false;
      this.controls.enabled = true;
      this.controls.update();
    });
    this.dirty = true;
    return true;
  }

  // Back to the orchard: everything fades back in, the camera flies back to
  // where it was before (0.8 s); the tree stays selected.
  exitTreeMode() {
    const tree = this.tree;
    if (!tree || tree.leaving || this.phase !== "world") return;
    tree.leaving = true;
    tree.spin = false;
    tree.fadeStart = performance.now() - (1 - this.focusUniforms.uFocusFade.value) * FADE_MS;
    // The slice ends at once (render() would otherwise keep turning the
    // vertical one while everything fades back in).
    tree.slice = { kind: "none", value: 0 };
    this.focusUniforms.uSliceOn.value = 0;
    this.restoreOrbit();
    this.showGuides();
    this.showSkeletons();
    if (this.viewpointMesh) this.viewpointMesh.visible = true;
    this.weed.visible = this.overlayOpacity > 0;
    this.labelState.clear();
    this.spin = null;
    this.controls.enabled = false;
    this.resetWater();
    const back = tree.before;
    this.fly(this.poseNow(), back, CAMERA_MS, () => {
      this.treeReturn = null;
      this.controls.target.set(...back.target);
      this.controls.enabled = true;
      this.controls.update();
    });
    // After fly(), which forgets any earlier way back.
    this.treeReturn = back;
    this.dirty = true;
  }

  get treeModeId(): string | null {
    return this.treeOn ? this.tree!.id : null;
  }

  // The turntable on or off (the button; a drag or zoom stops it too).
  setTurntable(on: boolean) {
    if (!this.treeOn) return;
    this.tree!.spin = on;
    this.dirty = true;
  }

  // A slice through the tree: none, horizontal at `value` metres above the
  // ground, vertical `value` metres from the trunk (facing the camera).
  setSlice(kind: SliceKind, value: number) {
    if (!this.treeOn) return;
    this.tree!.slice = { kind, value };
    this.focusUniforms.uSliceOn.value = kind === "none" ? 0 : 1;
    this.applySlice();
    this.dirty = true;
  }

  // The way out of the single-tree mode, finished now: the camera where its
  // flight back was going, the mode over.
  private landTreeExit() {
    if (!this.tree?.leaving) return;
    this.landFlight();
    this.dropTreeMode();
  }

  // The flight under way, finished now: the camera at its end, its `done`
  // run (it sets the orbit's target and controls).
  private landFlight() {
    const f = this.flight;
    if (!f || this.phase !== "world") return;
    this.flight = null;
    this.applyPose(f.to);
    f.done();
    this.dirty = true;
  }

  // At once, without the way back (the world closes, or flies down into a
  // panorama).
  private dropTreeMode() {
    this.treeReturn = null;
    if (!this.tree) return;
    this.tree = null;
    this.focusUniforms.uFocusOn.value = 0;
    this.focusUniforms.uFocusFade.value = 0;
    this.focusUniforms.uSliceOn.value = 0;
    for (const layer of this.layers.values()) this.dropFocusSkeleton(layer);
    this.restoreOrbit();
    this.showGuides();
    this.showSkeletons();
    if (this.viewpointMesh) this.viewpointMesh.visible = true;
    this.labelState.clear();
    this.dirty = true;
  }

  // Zoom limits round the tree: never closer than the fit for the orbit's
  // field of view on this screen.
  private treeZoom(radius: number): { min: number; max: number } {
    return zoomLimits(radius, fitDistance(radius, OVERVIEW_FOV, this.camera.aspect));
  }

  private restoreOrbit() {
    this.controls.minDistance = ORBIT_MIN_DISTANCE;
    this.controls.maxDistance = ORBIT_MAX_DISTANCE;
    this.controls.maxPolarAngle = ORBIT_MAX_POLAR;
    this.controls.zoomToCursor = true;
  }

  // The layer's origin in the scene frame (east, north, up).
  private offsetOf(layer: Layer): V3 {
    const p = layer.points.position;
    return [p.x, -p.z, p.y];
  }

  // A layer's focus uniforms: the tree's index in its cloud (none: only the
  // context shows), the trunk and slice in its own frame. On the layer on
  // screen, the tree's box and the slider ranges too.
  private focusLayer(layer: Layer) {
    const tree = this.tree;
    if (!tree) return;
    const u = layer.material.uniforms;
    const index = treeIndexOf(layer.cloud.treeIds, tree.id);
    u.uFocus.value = index ?? ABSENT_TREE;
    const [oe, on] = this.offsetOf(layer);
    (u.uFocusTrunk.value as THREE.Vector2).set(tree.trunk[0] - oe, -(tree.trunk[1] - on));
    if (layer !== this.layer) {
      this.applySlice(layer);
      return;
    }
    const sceneTree = layer.trees.find((t) => t.id === tree.id);
    this.focusUniforms.uFocusRadius.value = contextRadius(sceneTree?.diameterM ?? null);
    if (sceneTree?.guide) tree.middleM = sceneTree.guide.bracketM;
    const local = treeBox(layer.cloud.enu, layer.cloud.tree, layer.cloud.count, index);
    if (local) {
      const o = this.offsetOf(layer);
      tree.box = {
        min: [local.min[0] + o[0], local.min[1] + o[1], local.min[2] + o[2]],
        max: [local.max[0] + o[0], local.max[1] + o[1], local.max[2] + o[2]],
        count: local.count,
      };
      tree.focus = focusOf(tree.box, tree.trunk);
      // Entering: the flight's end sets the limits. A visit switch keeps the
      // camera (§2.6): the pan box and the zoom limits only widen, so a
      // smaller tree in the other visit pulls nothing in.
      const switched = !!tree.panBox;
      tree.panBox = tree.panBox ? unionBox(tree.panBox, tree.box) : tree.box;
      if (switched && !tree.leaving && !this.flight) {
        const limits = this.treeZoom(tree.focus.radius);
        this.controls.minDistance = Math.min(this.controls.minDistance, limits.min);
        this.controls.maxDistance = Math.max(this.controls.maxDistance, limits.max);
      }
    }
    // The skeleton of the tree in this cloud (rebuilt for its index).
    if (layer.focusSkeleton && layer.focusSkeleton.treeId !== tree.id)
      this.dropFocusSkeleton(layer);
    for (const l of this.layers.values()) this.applySlice(l);
    if (tree.box && tree.focus && !tree.leaving) {
      const info: TreeFocusInfo = {
        treeId: tree.id,
        horizontal: sliceRange(
          "horizontal",
          tree.box,
          tree.groundU,
          tree.focus.radius,
          tree.middleM,
        ),
        vertical: sliceRange("vertical", tree.box, tree.groundU, tree.focus.radius),
      };
      // Another visit's box can be smaller: the slice stays inside it.
      if (tree.slice.kind !== "none") {
        const r = info[tree.slice.kind];
        tree.slice.value = Math.min(r.max, Math.max(r.min, tree.slice.value));
      }
      this.options.onTreeFocus?.(info);
    }
    this.dirty = true;
  }

  // The slice of the mode, in scene axes and each layer's own frame.
  private applySlice(only?: Layer) {
    const tree = this.tree;
    if (!tree || tree.slice.kind === "none") return;
    let slice: Slice;
    if (tree.slice.kind === "horizontal") {
      slice = horizontalSlice(tree.groundU, tree.slice.value);
    } else {
      const d = this.camera.getWorldDirection(this.tmp);
      slice = verticalSlice(tree.trunk, azimuthOfScene([d.x, d.y, d.z]), tree.slice.value);
    }
    // ENU normal -> scene axes (x east, y up, z south); the offset moves
    // into the layer's frame.
    const [a, b, c] = slice.normal;
    for (const layer of only ? [only] : this.layers.values()) {
      const p = layer.points.position;
      const offset = slice.offset - (a * p.x + c * p.y - b * p.z);
      (layer.material.uniforms.uSlice.value as THREE.Vector4).set(a, c, -b, offset);
    }
  }

  // The turntable: the camera circles the target, one turn in 40 s.
  private stepTurntable(dtS: number): boolean {
    const tree = this.tree;
    if (!tree?.spin || tree.leaving || this.flight || dtS <= 0) return false;
    const a = (-turnDeg(dtS * 1000) * Math.PI) / 180;
    const t = this.controls.target;
    const c = this.camera.position;
    const x = c.x - t.x;
    const z = c.z - t.z;
    c.x = t.x + x * Math.cos(a) - z * Math.sin(a);
    c.z = t.z + x * Math.sin(a) + z * Math.cos(a);
    this.camera.lookAt(t);
    return true;
  }

  // The fade in or out; once out, the mode is over. True while it runs.
  private stepTreeFade(now: number): boolean {
    const tree = this.tree;
    if (!tree) return false;
    // The end first: entered and left before a frame, the value has not
    // moved, but the mode must still end (tree-focus.ts treeFade).
    const { fade, over } = treeFade(now - tree.fadeStart, tree.leaving);
    if (over) {
      this.tree = null;
      this.focusUniforms.uFocusOn.value = 0;
      this.focusUniforms.uFocusFade.value = 0;
      this.focusUniforms.uSliceOn.value = 0;
      for (const layer of this.layers.values()) this.dropFocusSkeleton(layer);
      return true;
    }
    if (this.focusUniforms.uFocusFade.value === fade) return false;
    this.focusUniforms.uFocusFade.value = fade;
    return true;
  }

  // Panning keeps the target in the tree's box; the camera stays above the
  // ground (tree-focus.ts). True when it moved anything.
  private constrainTreeCamera(): boolean {
    const tree = this.tree;
    if (!tree?.panBox || tree.leaving || this.flight) return false;
    const t = this.controls.target;
    const c = this.camera.position;
    const [e, n, u] = clampToBox([t.x, -t.z, t.y], tree.panBox);
    const dx = e - t.x;
    const dy = u - t.y;
    const dz = -n - t.z;
    let moved = false;
    if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) > 1e-6) {
      t.set(t.x + dx, t.y + dy, t.z + dz);
      c.set(c.x + dx, c.y + dy, c.z + dz);
      moved = true;
    }
    const lowest = lowestCamera(groundAt(this.ground, c.x, -c.z));
    if (c.y < lowest) {
      c.y = lowest;
      moved = true;
    }
    if (moved) this.camera.lookAt(t);
    return moved;
  }

  // The tree's own skeleton in a layer, built the first time it is shown.
  private focusSkeletonOf(layer: Layer, treeId: string): THREE.Group | null {
    const sk = layer.cloud.skeleton;
    if (!sk) return null;
    if (layer.focusSkeleton?.treeId !== treeId) {
      this.dropFocusSkeleton(layer);
      const index = treeIndexOf(layer.cloud.treeIds, treeId);
      const group = index === null ? null : buildSkeleton(sk, index);
      if (group) {
        group.position.copy(layer.points.position);
        this.scene.add(group);
      }
      layer.focusSkeleton = { treeId, group };
    }
    return layer.focusSkeleton!.group;
  }

  private dropFocusSkeleton(layer: Layer) {
    const group = layer.focusSkeleton?.group;
    if (group) {
      this.scene.remove(group);
      disposeGroup(group);
    }
    layer.focusSkeleton = null;
  }

  // Only the focused tree's measurement lines in the mode.
  private showGuides() {
    const focus = this.treeOn ? this.tree!.id : null;
    for (const child of this.guides.children) {
      child.visible = !focus || child.userData.treeId === focus;
    }
    this.dirty = true;
  }

  // ---------------------------------------------------------------------------
  // Moving around
  // ---------------------------------------------------------------------------

  get navigation(): Navigation {
    return this.nav;
  }

  // Overview <-> walk. Walking starts where the overview looks (the orbit's
  // target on the ground: the parcel's centre unless one moved it), facing
  // the same way, from the walk button on the nearest viewpoint there
  // (`snap`); the overview comes back framing the whole parcel, seen the way
  // one was walking. False when it cannot now (the world not open, a flight
  // under way, the single-tree mode): nothing changes.
  setNavigation(nav: Navigation, done?: () => void, snap = true): boolean {
    // A flight under way (overview <-> walk, the way back out of the
    // single-tree mode) lands at once: a quick second press is not lost.
    if (this.phase === "world" && nav !== this.nav) {
      this.landTreeExit();
      if (!this.tree) this.landFlight();
    }
    if (this.phase !== "world" || nav === this.nav || this.flight || this.tree) return false;
    const from = this.poseNow();
    if (nav === "walk") {
      const t = this.controls.target;
      const dir = this.camera.getWorldDirection(new THREE.Vector3());
      this.walk = {
        e: t.x,
        n: -t.z,
        yawDeg: azimuthOfScene([dir.x, dir.y, dir.z]),
        pitchDeg: 0,
      };
      [this.walk.e, this.walk.n] = this.walkStart(this.walk.e, this.walk.n, snap);
      this.walk.yawDeg = this.walkFacing(this.walk.e, this.walk.n, this.walk.yawDeg);
      this.controls.enabled = false;
      this.nav = "walk";
      this.walkFov = WALK_FOV;
      this.arrowsFrom = null;
      this.fly(from, this.walkPose(), NAV_MS, () => done?.());
    } else {
      const to = this.overviewFromWalk();
      this.walkInput = NO_INPUT;
      this.walkTarget = null;
      this.nav = "orbit";
      this.fly(from, to, NAV_MS, () => {
        this.controls.target.set(...to.target);
        this.controls.enabled = true;
        this.controls.update();
        done?.();
      });
    }
    return true;
  }

  // The overview leaving the walk: the whole parcel, seen the way one walked
  // (docs/3d-dunya.md §3, point 5), for the screen's aspect now.
  private overviewFromWalk(): Pose {
    return this.framedOverview(this.walk.yawDeg);
  }

  // Where walking starts from a point the overview looks at: inside the
  // trees (the overview can look past the parcel's edge), and on the nearest
  // viewpoint within reach, so the arrows lead on from there.
  private walkStart(e: number, n: number, snap: boolean): [number, number] {
    let [se, sn] = [e, n];
    const trees = this.treeBounds();
    if (trees) {
      se = Math.min(
        trees.maxE + WALK_START_MARGIN_M,
        Math.max(trees.minE - WALK_START_MARGIN_M, se),
      );
      sn = Math.min(
        trees.maxN + WALK_START_MARGIN_M,
        Math.max(trees.minN - WALK_START_MARGIN_M, sn),
      );
    }
    const vp = snap ? nearestViewpoint(this.viewpoints, se, sn) : null;
    if (vp && Math.hypot(vp.en[0] - se, vp.en[1] - sn) <= WALK_START_SNAP_M) [se, sn] = vp.en;
    return [
      Math.min(this.bounds.maxE, Math.max(this.bounds.minE, se)),
      Math.min(this.bounds.maxN, Math.max(this.bounds.minN, sn)),
    ];
  }

  // The way one faces when the walk starts: the overview's, unless the view
  // ahead leaves the trees (the edge of the parcel, looking out), then
  // towards the middle of the trees.
  private walkFacing(e: number, n: number, yawDeg: number): number {
    const trees = this.treeBounds();
    if (!trees) return yawDeg;
    const a = (yawDeg * Math.PI) / 180;
    const ae = e + Math.sin(a) * WALK_LOOK_AHEAD_M;
    const an = n + Math.cos(a) * WALK_LOOK_AHEAD_M;
    const inside = ae >= trees.minE && ae <= trees.maxE && an >= trees.minN && an <= trees.maxN;
    if (inside) return yawDeg;
    const ce = (trees.minE + trees.maxE) / 2;
    const cn = (trees.minN + trees.maxN) / 2;
    if (Math.hypot(ce - e, cn - n) < 1) return yawDeg;
    return azimuthOfScene([ce - e, 0, -(cn - n)]);
  }

  // The trees' extent on the ground (east, north), null without trees.
  private treeBounds(): Bounds | null {
    if (this.anchors.length === 0) return null;
    const b: Bounds = { minE: Infinity, minN: Infinity, maxE: -Infinity, maxN: -Infinity };
    for (const a of this.anchors) {
      b.minE = Math.min(b.minE, a.base.x);
      b.maxE = Math.max(b.maxE, a.base.x);
      b.minN = Math.min(b.minN, -a.base.z);
      b.maxN = Math.max(b.maxN, -a.base.z);
    }
    return b;
  }

  // Keys and the direction pad while walking.
  setWalkInput(input: WalkInput) {
    this.walkInput = input;
    if (isMoving(input)) this.walkTarget = null;
    this.dirty = true;
  }

  // The tour's panorama viewpoints of the visit on screen, drawn as rings.
  setViewpoints(viewpoints: SceneViewpoint[]) {
    this.viewpoints = viewpoints;
    this.litRing = -1;
    if (this.viewpointMesh) {
      this.scene.remove(this.viewpointMesh);
      this.viewpointMesh.dispose();
      this.viewpointMesh = null;
    }
    if (viewpoints.length > 0) {
      const mesh = new THREE.InstancedMesh(this.ringGeometry, this.ringMaterial, viewpoints.length);
      const m = new THREE.Matrix4();
      viewpoints.forEach((v, i) => {
        const [x, , z] = sceneOf(v.en[0], v.en[1], 0);
        m.makeTranslation(x, groundAt(this.ground, v.en[0], v.en[1]) + 0.06, z);
        mesh.setMatrixAt(i, m);
        mesh.setColorAt(i, RING_COLOR);
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.frustumCulled = false;
      mesh.renderOrder = 2;
      mesh.visible = !this.treeOn;
      this.viewpointMesh = mesh;
      this.scene.add(mesh);
    }
    this.dirty = true;
  }

  // The viewpoint nearest to where one looks (the overview) or stands (walk).
  nearestViewpointId(): string | null {
    const [e, n] =
      this.nav === "walk"
        ? [this.walk.e, this.walk.n]
        : [this.controls.target.x, -this.controls.target.z];
    return nearestViewpoint(this.viewpoints, e, n)?.id ?? null;
  }

  // Flies down into a viewpoint at the panorama camera's height, looking the
  // way the camera looks now; `done` gets that azimuth (the tour opens the
  // panorama there).
  descend(viewpointId: string, done: (azimuthDeg: number) => void) {
    if (this.phase !== "world") return;
    const v = this.viewpoints.find((x) => x.id === viewpointId);
    if (!v) return;
    this.dropTreeMode();
    const from = this.poseNow();
    const dir = this.camera.getWorldDirection(new THREE.Vector3());
    const azimuth = azimuthOfScene([dir.x, dir.y, dir.z]);
    const ground = groundAt(this.ground, v.en[0], v.en[1]);
    const eye = sceneOf(v.en[0], v.en[1], ground + this.options.cameraHeightM);
    const to = panoramaPose(eye, azimuth, 0, this.options.fovDeg);
    this.controls.enabled = false;
    this.walkInput = NO_INPUT;
    this.walkTarget = null;
    if (this.switching) this.finishSwitch();
    this.phase = "descending";
    this.flight = {
      from,
      to,
      start: performance.now() - (this.options.reducedMotion ? DESCEND_MS : 0),
      ms: DESCEND_MS,
      done: () => {
        this.phase = "done";
        done(azimuth);
      },
    };
    this.dirty = true;
  }

  // The overlay changed (a control appeared, moved or went away): measure
  // the areas labels avoid again and draw the next frame (also turns a
  // compass needle that has just appeared).
  refresh() {
    this.covered = null;
    this.dirty = true;
  }

  // Turns the view to look north (the compass): walking, on the spot;
  // orbiting, around the point looked at.
  faceNorth() {
    this.faceAzimuth(0);
  }

  faceAzimuth(azimuthDeg: number) {
    if (this.phase !== "world" || this.flight) return;
    const from = this.headingNow();
    const delta = turnBetween(from, azimuthDeg);
    if (Math.abs(delta) < 0.5) return;
    this.walkTarget = null;
    this.spin = {
      from,
      delta,
      start: performance.now() - (this.options.reducedMotion ? SPIN_MS : 0),
    };
    this.dirty = true;
  }

  // Azimuth the camera looks at (clockwise from north).
  private headingNow(): number {
    if (this.nav === "walk" && !this.flight) return this.walk.yawDeg;
    const d = this.camera.getWorldDirection(this.tmp);
    return azimuthOfScene([d.x, d.y, d.z]);
  }

  // One frame of turning to an azimuth; false once done.
  private stepSpin(now: number): boolean {
    const s = this.spin;
    if (!s) return false;
    const p = Math.min(1, (now - s.start) / SPIN_MS);
    const azimuth = s.from + s.delta * easeInOut(p);
    if (this.nav === "walk") {
      this.walk = { ...this.walk, yawDeg: ((azimuth % 360) + 360) % 360 };
    } else {
      // The camera swings round the target at the same distance and height.
      const t = this.controls.target;
      const c = this.camera.position;
      const reach = Math.hypot(c.x - t.x, c.z - t.z);
      const a = (azimuth * Math.PI) / 180;
      c.set(t.x - Math.sin(a) * reach, c.y, t.z + Math.cos(a) * reach);
      this.camera.lookAt(t);
    }
    if (p >= 1) this.spin = null;
    return true;
  }

  private fly(from: Pose, to: Pose, ms: number, done: () => void) {
    // A new flight replaces the one out of the single-tree mode.
    this.treeReturn = null;
    this.flight = {
      from,
      to,
      start: performance.now() - (this.options.reducedMotion ? ms : 0),
      ms,
      done,
    };
    this.dirty = true;
  }

  private walkEye(): Vec3 {
    const g = groundAt(this.ground, this.walk.e, this.walk.n);
    return sceneOf(this.walk.e, this.walk.n, g + WALK_EYE_M);
  }

  private walkPose(): Pose {
    return panoramaPose(this.walkEye(), this.walk.yawDeg, this.walk.pitchDeg, this.walkFov);
  }

  private walkTo(target: [number, number], after?: () => void, keepHeading = false) {
    this.walkKeepHeading = keepHeading;
    this.walkTarget = [
      Math.min(this.bounds.maxE, Math.max(this.bounds.minE, target[0])),
      Math.min(this.bounds.maxN, Math.max(this.bounds.minN, target[1])),
    ];
    this.walkAfter = after ?? null;
    this.dirty = true;
  }

  // One frame of walking (keys, pad or a walk to a point).
  private stepWalk(dtS: number): boolean {
    if (this.walkTarget) {
      const { state, arrived } = stepToward(this.walk, this.walkTarget, dtS, {
        keepHeading: this.walkKeepHeading,
      });
      this.walk = state;
      if (arrived) {
        this.walkTarget = null;
        const after = this.walkAfter;
        this.walkAfter = null;
        after?.();
      }
      return true;
    }
    if (!isMoving(this.walkInput)) return false;
    this.walk = walkStep(this.walk, this.walkInput, dtS, this.bounds);
    return true;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.cancelRingClick();
    this.resize.disconnect();
    this.renderer.domElement.removeEventListener("pointerdown", this.onPointerDown);
    this.renderer.domElement.removeEventListener("pointermove", this.onPointerMove);
    this.renderer.domElement.removeEventListener("pointerup", this.onPointerUp);
    this.renderer.domElement.removeEventListener("click", this.onCanvasClick);
    this.renderer.domElement.removeEventListener("dblclick", this.onDoubleClick);
    this.renderer.domElement.removeEventListener("pointerleave", this.onPointerLeave);
    this.renderer.domElement.removeEventListener("pointercancel", this.onPointerUp);
    this.renderer.domElement.removeEventListener("wheel", this.onWheel);
    this.options.labels.removeEventListener("wheel", this.onLabelWheel);
    this.controls.dispose();
    this.arrowGeometry.dispose();
    this.ringGeometry.dispose();
    this.ringMaterial.dispose();
    this.scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      mesh.geometry?.dispose();
      const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(material)) material.forEach((m) => m.dispose());
      else material?.dispose();
    });
    for (const texture of this.textures) texture.dispose();
    for (const el of this.labelEls.values()) el.remove();
    this.labelEls.clear();
    this.renderer.dispose();
    // As destroyViewer (lib/panorama/runtime.ts): free the context now, not
    // when the garbage collector gets to it.
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  // ---------------------------------------------------------------------------
  // Layers
  // ---------------------------------------------------------------------------

  private makeLayer(visit: SceneVisit): Layer {
    const { cloud } = visit;
    const material = new THREE.ShaderMaterial({
      vertexShader: POINT_VERTEX,
      fragmentShader: POINT_FRAGMENT,
      uniforms: {
        uOrigin: { value: new THREE.Vector3(...this.eye) },
        uReveal: { value: this.phase === "entering" ? 0 : 1e9 },
        uSize: { value: pointSize(cloud) },
        uScale: { value: this.scale },
        uSelected: { value: -1 },
        uMaxSize: { value: this.pointMax() },
        uWaveOn: { value: this.phase === "entering" ? 1 : 0 },
        uDim: { value: 1 },
        // Shared objects: setReplay changes every layer at once.
        ...this.replayUniforms,
        ...this.focusUniforms,
        uFocus: { value: ABSENT_TREE },
        uFocusTrunk: { value: new THREE.Vector2() },
        uSlice: { value: new THREE.Vector4(0, 1, 0, 0) },
      },
    });
    const points = new THREE.Points(new THREE.BufferGeometry(), material);
    points.frustumCulled = false;
    // Another visit's cloud sits at its own origin, seen from the first one's.
    const [dx, dy, dz] = sceneOf(
      ...originOffset(this.options.frame, this.frameHeightM, {
        lat: cloud.header.origin_lat,
        lon: cloud.header.origin_lon,
        heightM: cloud.header.origin_height_m,
      }),
    );
    points.position.set(dx, dy, dz);
    this.scene.add(points);
    const layer: Layer = {
      key: visit.key,
      cloud,
      points,
      material,
      treeIndex: new Map(),
      trees: visit.trees,
      drawn: cloud.count,
      skeleton: null,
      box: null,
      focusSkeleton: null,
    };
    this.fillLayer(layer, cloud);
    layer.box = this.boxOf(layer);
    this.paint(layer);
    return layer;
  }

  // (Re)fills a layer's geometry from a cloud (the coarse one, then the whole).
  private fillLayer(layer: Layer, cloud: WorldCloud) {
    const positions = new Float32Array(cloud.count * 3);
    for (let i = 0; i < cloud.count; i++) {
      positions[i * 3] = cloud.enu[i * 3];
      positions[i * 3 + 1] = cloud.enu[i * 3 + 2];
      positions[i * 3 + 2] = -cloud.enu[i * 3 + 1];
    }
    const treeAttr = new Float32Array(cloud.count);
    for (let i = 0; i < cloud.count; i++)
      treeAttr[i] = cloud.tree[i] === NO_TREE ? -1 : cloud.tree[i];
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("aColor", new THREE.BufferAttribute(cloud.color.slice(), 3, true));
    geometry.setAttribute("aTree", new THREE.BufferAttribute(treeAttr, 1));
    layer.points.geometry.dispose();
    layer.points.geometry = geometry;
    layer.cloud = cloud;
    if (cloud.skeleton && !layer.skeleton) {
      layer.skeleton = buildSkeleton(cloud.skeleton);
      layer.skeleton.position.copy(layer.points.position);
      this.scene.add(layer.skeleton);
      this.showSkeletons();
    }
    layer.treeIndex = new Map([...cloud.treeIds].map(([index, id]) => [id, index]));
    if (this.selected) {
      layer.material.uniforms.uSelected.value = layer.treeIndex.get(this.selected) ?? -1;
    }
    if (this.tree) this.focusLayer(layer);
  }

  // The layer's colours in the current mode.
  private paint(layer: Layer) {
    const attr = layer.points.geometry.getAttribute("aColor") as THREE.BufferAttribute;
    const out = attr.array as Uint8Array;
    const photo = layer.cloud.color;
    if (this.mode === "photo") {
      out.set(photo);
      attr.needsUpdate = true;
      return;
    }
    const byId = new Map(layer.trees.map((t) => [t.id, t]));
    const colorOf: (number[] | null)[] = [];
    const value = (t: SceneTree | undefined): number | null =>
      (this.mode === "height"
        ? t?.heightM
        : this.mode === "diameter"
          ? t?.diameterM
          : t?.growthM) ?? null;
    if (this.mode === "sizeClass") {
      this.paintFlags(layer);
      return;
    }
    const values = layer.trees.map(value).filter((v): v is number => v !== null);
    const min = values.length ? Math.min(...values) : 0;
    const max = values.length ? Math.max(...values) : 1;
    for (const [index, id] of layer.cloud.treeIds) {
      const v = value(byId.get(id));
      if (v === null) continue;
      const rgb =
        this.mode === "growth"
          ? divergingColor(v / changeSpan(values))
          : rampColor(max > min ? (v - min) / (max - min) : 0.5);
      colorOf[index] = rgb.map((c) => Math.round(c * 255));
    }
    const { tree } = layer.cloud;
    for (let i = 0; i < tree.length; i++) {
      const c = tree[i] === NO_TREE ? null : colorOf[tree[i]];
      if (c) {
        out[i * 3] = c[0];
        out[i * 3 + 1] = c[1];
        out[i * 3 + 2] = c[2];
      } else {
        // Ground and unmeasured trees: the photo colour, dimmed and greyed.
        const g = (photo[i * 3] + photo[i * 3 + 1] + photo[i * 3 + 2]) / 3;
        out[i * 3] = out[i * 3 + 1] = out[i * 3 + 2] = Math.round(g * 0.55);
      }
    }
    attr.needsUpdate = true;
  }

  // Size class mode: differing suggestions orange, matching ones green, the
  // rest (and the ground) greyed photo colours.
  private paintFlags(layer: Layer) {
    const attr = layer.points.geometry.getAttribute("aColor") as THREE.BufferAttribute;
    const out = attr.array as Uint8Array;
    const photo = layer.cloud.color;
    const flags = new Map(layer.trees.map((t) => [t.id, t.sizeFlag ?? null]));
    const colorOf: (readonly number[] | null)[] = [];
    for (const [index, id] of layer.cloud.treeIds) {
      const flag = flags.get(id);
      colorOf[index] = flag ? FLAG_COLORS[flag] : null;
    }
    const { tree } = layer.cloud;
    for (let i = 0; i < tree.length; i++) {
      const c = tree[i] === NO_TREE ? null : colorOf[tree[i]];
      if (c) {
        out[i * 3] = c[0];
        out[i * 3 + 1] = c[1];
        out[i * 3 + 2] = c[2];
      } else {
        const g = (photo[i * 3] + photo[i * 3 + 1] + photo[i * 3 + 2]) / 3;
        out[i * 3] = out[i * 3 + 1] = out[i * 3 + 2] = Math.round(g * 0.55);
      }
    }
    attr.needsUpdate = true;
  }

  private stepSwitch(now: number) {
    const s = this.switching!;
    const p = easeInOut(Math.min(1, (now - s.start) / SWITCH_MS));
    s.from.drawn = Math.round(s.from.cloud.count * (1 - p));
    s.to.drawn = Math.round(s.to.cloud.count * p);
    s.from.points.geometry.setDrawRange(0, s.from.drawn);
    s.to.points.geometry.setDrawRange(0, s.to.drawn);
    if (p >= 1) this.finishSwitch();
  }

  private finishSwitch() {
    const s = this.switching;
    if (!s) return;
    this.switching = null;
    if (s.from !== s.to) {
      s.from.drawn = 0;
      s.from.points.geometry.setDrawRange(0, 0);
      s.from.points.visible = false;
    }
    s.to.drawn = s.to.cloud.count;
    s.to.points.geometry.setDrawRange(0, s.to.drawn);
    this.showSkeletons();
  }

  // The skeleton of the visit on screen, once the world is open.
  private showSkeletons() {
    const focus = this.treeOn ? this.tree!.id : null;
    for (const layer of this.layers.values()) {
      const shown =
        this.skeletonOn && layer === this.layer && !!layer.skeleton && this.overlayOpacity > 0;
      // The single-tree mode: only the tree's own branches and cuts.
      const part = shown && focus ? this.focusSkeletonOf(layer, focus) : null;
      if (layer.skeleton) layer.skeleton.visible = shown && !focus;
      if (layer.focusSkeleton?.group) layer.focusSkeleton.group.visible = !!part;
      // Behind the skeleton the points step back: dimmer and smaller.
      layer.material.uniforms.uDim.value = shown ? 0.45 : 1;
      layer.material.uniforms.uSize.value = pointSize(layer.cloud) * (shown ? 0.35 : 1);
    }
    this.dirty = true;
  }

  // ---------------------------------------------------------------------------
  // Frame
  // ---------------------------------------------------------------------------

  // Pose the exit starts from.
  private current: Pose | null = null;

  // No transition: reduced motion, or a world opened without a panorama.
  // The overview of the visit on screen: its parcel box (docs/3d-dunya.md §3,
  // point 5) framed from `azimuthDeg` for the screen's aspect now.
  private framedOverview(azimuthDeg: number): Pose {
    const [e, n] = [this.eye[0], -this.eye[2]];
    const box = this.layer.box ?? {
      minE: e - 10,
      minN: n - 10,
      maxE: e + 10,
      maxN: n + 10,
      groundZ: groundAt(this.ground, e, n),
      topZ: groundAt(this.ground, e, n) + DEFAULT_TOP_M,
    };
    return framedOverviewPose({ box, azimuthDeg, aspect: this.camera.aspect });
  }

  // A layer's parcel box: its trees (scene frame) and points (at the layer's
  // offset), on the scene's ground.
  private boxOf(layer: Layer): ParcelBox | null {
    const p = layer.points.position;
    return parcelBox(
      layer.cloud,
      layer.trees.map((t) => ({
        id: t.id,
        en: t.en,
        crownRadiusM: t.guide ? t.guide.widthM / 2 : null,
      })),
      (e, n) => groundAt(this.ground, e, n),
      [p.x, -p.z, p.y],
    );
  }

  private get instant() {
    return this.options.reducedMotion || !!this.options.startOverview;
  }

  private readonly tick = () => {
    if (this.disposed) return;
    this.frame = requestAnimationFrame(this.tick);
    const now = performance.now();
    if (this.phase === "entering" && !this.sized) {
      // The screen's size is not known yet: the overview cannot be framed,
      // so the transition waits for it (onResize).
      this.phaseStart = now;
      return;
    }
    if (this.phase === "entering") {
      const ms = this.instant || this.options.enterAbove ? ENTER_MS : now - this.phaseStart;
      this.applyState(enterState(ms), this.start, this.overview, true);
      if (ms >= ENTER_MS) {
        this.phase = "world";
        for (const layer of this.layers.values()) {
          layer.material.uniforms.uWaveOn.value = 0;
          layer.material.uniforms.uReveal.value = 1e9;
        }
        this.controls.enabled = true;
        this.options.onEntered();
      }
    } else if (this.phase === "exiting") {
      const ms = now - this.phaseStart;
      this.applyState(exitState(ms), this.start, this.current ?? this.overview, false);
      if (ms >= EXIT_MS) {
        this.phase = "done";
        this.render();
        this.onExited?.();
        return;
      }
    } else if (this.phase === "world" || this.phase === "descending") {
      const dt = this.lastTick ? (now - this.lastTick) / 1000 : 0;
      if (this.switching) {
        this.stepSwitch(now);
        this.dirty = true;
      }
      if (this.flight) {
        const f = this.flight;
        const p = Math.min(1, (now - f.start) / f.ms);
        this.applyPose(lerpPose(f.from, f.to, easeInOut(p)));
        if (this.phase === "descending") this.setOverlay(1 - p);
        if (p >= 1) {
          // Flying down into a panorama ends the world.
          const landed = this.phase === "descending";
          this.flight = null;
          f.done();
          if (landed) {
            this.render();
            return;
          }
        }
        this.dirty = true;
      } else if (this.nav === "walk") {
        if (this.stepSpin(now)) this.dirty = true;
        if (this.stepWalk(dt)) this.dirty = true;
        if (this.dirty) this.applyPose(this.walkPose());
      } else {
        if (this.stepSpin(now)) this.dirty = true;
        if (this.stepTurntable(dt)) this.dirty = true;
        if (this.controls.update()) this.dirty = true;
        if (this.constrainTreeCamera()) this.dirty = true;
      }
      if (this.stepTreeFade(now)) this.dirty = true;
      this.stepReplay(now, dt);
      if (this.dirty) this.updateArrows();
      if (this.hoverDirty || (this.dirty && this.hover)) this.updateHover();
      this.lastTick = now;
      if (!this.dirty) {
        // The replay's motion alone: the drawing, not the labels or compass.
        if (this.replayDirty) {
          this.replayDirty = false;
          this.renderer.render(this.scene, this.camera);
        }
        return;
      }
    } else {
      return;
    }
    this.lastTick = now;
    this.render();
  };

  private render() {
    this.dirty = false;
    this.replayDirty = false;
    // The vertical slice faces the camera: it turns with it.
    if (this.tree?.slice.kind === "vertical") this.applySlice();
    const max = this.pointMax();
    for (const layer of this.layers.values()) {
      if (layer.material.uniforms.uMaxSize.value !== max) {
        layer.material.uniforms.uMaxSize.value = max;
      }
    }
    this.renderer.render(this.scene, this.camera);
    this.placeLabels();
    this.turnCompass();
  }

  private readonly tmp = new THREE.Vector3();

  // The compass needle follows the view; the heading is reported when its
  // 8-point direction changes.
  private turnCompass() {
    const { compass, onHeading } = this.options;
    if (!compass && !onHeading) return;
    const d = this.camera.getWorldDirection(this.tmp);
    const azimuth = azimuthOfScene([d.x, d.y, d.z]);
    const needle = compass?.();
    if (needle) needle.style.transform = `rotate(${-azimuth}deg)`;
    const sector = Math.round(azimuth / 45) % 8;
    if (sector !== this.lastHeading) {
      this.lastHeading = sector;
      onHeading?.(azimuth);
    }
  }

  // Entering, the photo gives way where the wave has passed; leaving, it
  // fades back in over the whole view.
  private applyState(state: TransitionState, from: Pose, to: Pose, dissolve: boolean) {
    const reveal = state.reveal * this.maxReveal;
    for (const layer of this.layers.values()) layer.material.uniforms.uReveal.value = reveal;
    this.photoMaterial.uniforms.uReveal.value = dissolve ? reveal : 0;
    this.photoMaterial.uniforms.uOpacity.value = state.photo;
    this.photo.visible = state.photo > 0;
    this.applyPose(lerpPose(from, to, state.rise));
    this.setOverlay(state.overlay);
  }

  private applyPose(pose: Pose) {
    this.camera.position.set(...pose.position);
    this.camera.lookAt(...pose.target);
    if (this.camera.fov !== pose.fovDeg) {
      this.camera.fov = pose.fovDeg;
      this.camera.updateProjectionMatrix();
      this.updateScale();
      // Read by the browser tests (the zoom while walking).
      this.renderer.domElement.dataset.fov = String(Math.round(pose.fovDeg));
    }
  }

  private poseNow(): Pose {
    const p = this.camera.position;
    if (this.nav === "walk" || this.flight) {
      const d = this.camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(10).add(p);
      return { position: [p.x, p.y, p.z], target: [d.x, d.y, d.z], fovDeg: this.camera.fov };
    }
    const t = this.controls.target;
    return { position: [p.x, p.y, p.z], target: [t.x, t.y, t.z], fovDeg: this.camera.fov };
  }

  private setOverlay(opacity: number) {
    this.overlayOpacity = opacity;
    this.guideMaterial.opacity = 0.85 * opacity;
    this.dashedMaterial.opacity = 0.7 * opacity;
    this.guides.visible = opacity > 0;
    this.ringMaterial.opacity = 0.8 * opacity;
    this.selectedGroup.visible = opacity > 0;
    this.weed.visible = opacity > 0 && !this.treeOn;
    this.options.labels.style.opacity = String(opacity);
    this.options.labels.style.visibility = opacity > 0 ? "visible" : "hidden";
    const wasShown = this.layer.skeleton?.visible ?? false;
    if (wasShown !== (this.skeletonOn && !!this.layer.skeleton && opacity > 0)) {
      this.showSkeletons();
    }
  }

  private onResize() {
    const { clientWidth: w, clientHeight: h } = this.options.container;
    if (w === 0 || h === 0) return;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.sized = true;
    // The overview frames the parcel for this screen, until the rise starts.
    if (
      this.phase === "entering" &&
      enterState(performance.now() - this.phaseStart).rise === 0 &&
      this.controls
    ) {
      this.overview = this.framedOverview(this.azimuth);
      this.controls.target.set(...this.overview.target);
    }
    this.updateScale();
    this.covered = null;
    this.dirty = true;
  }

  // Pixels per metre at unit distance, in drawing-buffer pixels.
  private updateScale() {
    if (!this.renderer) return;
    const height = this.renderer.getDrawingBufferSize(new THREE.Vector2()).y;
    this.scale = height / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
    for (const layer of this.layers.values()) layer.material.uniforms.uScale.value = this.scale;
  }

  private loadPhoto(url: string) {
    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin("anonymous");
    loader.load(
      url,
      (texture) => {
        if (this.disposed) {
          texture.dispose();
          return;
        }
        // The shader works in image rows (row 0 = zenith) and writes the
        // photo's sRGB values as they are, like the points' colours.
        texture.flipY = false;
        texture.colorSpace = THREE.NoColorSpace;
        texture.wrapS = THREE.RepeatWrapping;
        texture.generateMipmaps = false;
        texture.minFilter = THREE.LinearFilter;
        texture.needsUpdate = true;
        this.textures.push(texture);
        this.photoMaterial.uniforms.uPhoto.value = texture;
        this.photoMaterial.uniforms.uHasPhoto.value = 1;
        this.dirty = true;
      },
      undefined,
      // Without the photo the points still appear; the sphere stays dark.
      () => undefined,
    );
  }

  // ---------------------------------------------------------------------------
  // Measurements and labels
  // ---------------------------------------------------------------------------

  private groundOf(tree: SceneTree) {
    return groundAt(this.ground, tree.en[0], tree.en[1]);
  }

  // Height line with end ticks, crown-width ring at the bracket height and a
  // dashed ring at the crown base (as the crown guide on the photos).
  private guideLines(
    tree: SceneTree,
    solid: THREE.Material,
    dashed: THREE.Material,
    withDashes: boolean,
  ): THREE.Group {
    const group = new THREE.Group();
    const guide = tree.guide!;
    const g = this.groundOf(tree);
    const [x, , z] = sceneOf(tree.en[0], tree.en[1], 0);
    const r = guide.widthM / 2;
    const tick = 0.25;
    const line: number[] = [x, g, z, x, g + guide.topM, z];
    line.push(x - tick, g + guide.topM, z, x + tick, g + guide.topM, z);
    line.push(...ring(x, g + guide.bracketM, z, r));
    const solidGeometry = new THREE.BufferGeometry();
    solidGeometry.setAttribute("position", new THREE.Float32BufferAttribute(line, 3));
    group.add(new THREE.LineSegments(solidGeometry, solid));
    if (guide.baseM !== null) {
      const baseGeometry = new THREE.BufferGeometry();
      baseGeometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(ring(x, g + guide.baseM, z, r * 0.92), 3),
      );
      const base = new THREE.LineSegments(baseGeometry, withDashes ? dashed : solid);
      if (withDashes) base.computeLineDistances();
      group.add(base);
    }
    return group;
  }

  // The drawings, label places and label texts of the visit on screen.
  private buildGuides() {
    for (const child of [...this.guides.children]) {
      child.traverse((o) => (o as THREE.LineSegments).geometry?.dispose());
    }
    this.guides.clear();
    this.tops.clear();
    this.anchors = [];
    this.screenCache = null;
    for (const tree of this.trees) {
      const g = this.groundOf(tree);
      const [x, , z] = sceneOf(tree.en[0], tree.en[1], 0);
      const top = new THREE.Vector3(x, g + (tree.guide?.topM ?? DEFAULT_TOP_M) + 0.4, z);
      this.tops.set(tree.id, top);
      this.anchors.push({
        id: tree.id,
        top,
        base: new THREE.Vector3(x, g, z),
        mid: new THREE.Vector3(x, (top.y + g) / 2, z),
        crownM: tree.guide ? tree.guide.widthM / 2 : DEFAULT_CROWN_RADIUS_M,
      });
      if (tree.guide) {
        const lines = this.guideLines(tree, this.guideMaterial, this.dashedMaterial, true);
        lines.userData.treeId = tree.id;
        this.guides.add(lines);
      }
    }
    this.showGuides();
    const ids = new Set(this.trees.map((t) => t.id));
    for (const [id, el] of this.labelEls) {
      if (!ids.has(id)) {
        el.remove();
        this.labelEls.delete(id);
        this.labelState.delete(id);
      }
    }
    for (const tree of this.trees) {
      let el = this.labelEls.get(tree.id);
      if (!el) {
        el = document.createElement("button");
        el.type = "button";
        el.dataset.tree = tree.code;
        el.dataset.selected = "false";
        el.style.display = "none";
        el.addEventListener("click", () => this.options.onSelect(tree.id));
        this.options.labels.appendChild(el);
        this.labelEls.set(tree.id, el);
      }
      el.textContent = this.options.labelText(tree);
    }
  }

  // Where one stands (walking) or looks (the orbit's target), east/north.
  private focusEN(): [number, number] {
    if (this.nav === "walk") return [this.walk.e, this.walk.n];
    return [this.controls.target.x, -this.controls.target.z];
  }

  // Near (walking, or orbiting close to a tree) or far (from above): which
  // labels show and which trees a click can pick (lib/world/labels.ts).
  private scope(): LabelScope {
    return labelScope(this.nav, this.camera.position.distanceTo(this.controls.target));
  }

  // Every tree on screen: its label anchor (the top), its silhouette from
  // the ground to the top and as wide as its crown, its camera distance and
  // its distance from where one stands or looks.
  private treesOnScreen(w: number, h: number): TreeOnScreen[] {
    const camera = this.camera;
    camera.updateMatrixWorld();
    const p = camera.position;
    const q = camera.quaternion;
    const [fe, fn] = this.focusEN();
    const key = `${p.x},${p.y},${p.z},${q.x},${q.y},${q.z},${q.w},${camera.fov},${w},${h},${fe},${fn}`;
    if (this.screenCache?.key === key) return this.screenCache.list;
    const right = this.scratch[0].setFromMatrixColumn(camera.matrixWorld, 0);
    const v = this.scratch[1];
    const side = this.scratch[2];
    const project = (point: THREE.Vector3, out: ScreenPoint) => {
      v.copy(point).project(camera);
      out.x = ((v.x + 1) / 2) * w;
      out.y = ((1 - v.y) / 2) * h;
      out.nx = v.x;
      out.ny = v.y;
      out.z = v.z;
      return out;
    };
    const [a, b, m, sp] = this.screenPoints;
    const out: TreeOnScreen[] = [];
    for (const anchor of this.anchors) {
      project(anchor.top, a);
      project(anchor.base, b);
      project(anchor.mid, m);
      project(side.copy(anchor.mid).addScaledVector(right, anchor.crownM), sp);
      const half = Math.max(10, Math.abs(sp.x - m.x));
      const box = {
        left: m.x - half,
        right: m.x + half,
        top: Math.min(a.y, b.y),
        bottom: Math.max(a.y, b.y),
      };
      const inFront = m.z > -1 && m.z < 1;
      out.push({
        id: anchor.id,
        x: a.x,
        y: a.y,
        depth: p.distanceTo(anchor.mid),
        focusDistM: Math.hypot(anchor.top.x - fe, -anchor.top.z - fn),
        inView: a.z > -1 && a.z < 1 && Math.abs(a.nx) < 1.05 && Math.abs(a.ny) < 1.05,
        boxInView: inFront && box.right > 0 && box.left < w && box.bottom > 0 && box.top < h,
        box,
      });
    }
    this.screenCache = { key, list: out };
    return out;
  }

  private readonly scratch = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  private readonly screenPoints: ScreenPoint[] = [0, 1, 2, 3].map(() => ({
    x: 0,
    y: 0,
    nx: 0,
    ny: 0,
    z: 0,
  }));

  // Where the world's own controls (marked data-world-chrome in
  // world-view.tsx) cover the stage: no label goes there.
  private coveredAreas(): Rect[] {
    const now = performance.now();
    if (this.covered && now - this.covered.at < 250) return this.covered.rects;
    const rects = this.measureCovered();
    this.covered = { at: now, rects };
    return rects;
  }

  private measureCovered(): Rect[] {
    const root = this.options.container.parentElement;
    if (!root) return [];
    const base = this.options.container.getBoundingClientRect();
    return [...root.querySelectorAll<HTMLElement>("[data-world-chrome]")].map((el) => {
      const r = el.getBoundingClientRect();
      return {
        left: r.left - base.left,
        right: r.right - base.left,
        top: r.top - base.top,
        bottom: r.bottom - base.top,
      };
    });
  }

  private placeLabels() {
    if (this.overlayOpacity <= 0) return;
    const w = this.options.container.clientWidth;
    const h = this.options.container.clientHeight;
    const scope = this.scope();
    const all = this.treesOnScreen(w, h);
    // The single-tree mode: no other tree's label.
    const focus = this.treeOn ? this.tree!.id : null;
    const trees = focus ? all.filter((t) => t.id === focus) : all;
    const shown = chooseLabels(trees, scope, this.selected, this.coveredAreas());
    const rank = new Map(shown.map((id, i) => [id, i]));
    const byId = new Map(trees.map((t) => [t.id, t]));
    if (this.options.labels.dataset.scope !== scope.kind) {
      this.options.labels.dataset.scope = scope.kind;
    }
    for (const [id, el] of this.labelEls) {
      const i = rank.get(id);
      const t = byId.get(id);
      // One string per label: hidden, or where it stands and its order.
      const state =
        i === undefined || !t ? "" : `${Math.round(t.x * 2) / 2},${Math.round(t.y * 2) / 2},${i}`;
      if (this.labelState.get(id) === state) continue;
      this.labelState.set(id, state);
      if (!state) {
        el.style.display = "none";
        continue;
      }
      el.style.display = "";
      el.style.transform = `translate(-50%, -100%) translate(${t!.x}px, ${t!.y}px)`;
      el.style.zIndex = String(1000 - i!);
    }
  }

  private down: { x: number; y: number } | null = null;

  private readonly onPointerDown = (event: PointerEvent) => {
    this.down = { x: event.clientX, y: event.clientY };
    this.dragFrom = { x: event.clientX, y: event.clientY };
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (this.pointers.size === 2) {
      this.pinch = { distance: this.pointerSpread(), fov: this.walkFov };
    }
    if (this.nav === "walk" && this.phase === "world") {
      this.renderer.domElement.setPointerCapture?.(event.pointerId);
    }
  };

  private dragFrom: { x: number; y: number } | null = null;

  private pointerSpread(): number {
    const [a, b] = [...this.pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  // Walking: dragging looks around, two fingers zoom. Hovering (a mouse, no
  // button): the disc on the ground, the lit ring or arrow follow it.
  private readonly onPointerMove = (event: PointerEvent) => {
    if (event.pointerType === "mouse" && event.buttons === 0) {
      const rect = this.renderer.domElement.getBoundingClientRect();
      this.hover = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      this.hoverDirty = true;
    } else if (this.hover) {
      this.hover = null;
      this.hoverDirty = true;
    }
    if (this.pointers.has(event.pointerId)) {
      this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }
    if (this.nav !== "walk" || this.phase !== "world" || this.flight || !this.dragFrom) return;
    if (event.buttons === 0) {
      this.dragFrom = null;
      return;
    }
    if (this.pinch && this.pointers.size === 2) {
      const ratio = this.pointerSpread() / Math.max(1, this.pinch.distance);
      this.setWalkFov(zoomFov(this.pinch.fov, { ratio }));
      this.dragFrom = null;
      return;
    }
    if (this.pointers.size > 1) return;
    const dx = event.clientX - this.dragFrom.x;
    const dy = event.clientY - this.dragFrom.y;
    this.dragFrom = { x: event.clientX, y: event.clientY };
    const height = this.options.container.clientHeight;
    this.walk = look(this.walk, dx, dy, height, this.camera.fov);
    this.dirty = true;
  };

  private readonly onPointerUp = (event: PointerEvent) => {
    this.pointers.delete(event.pointerId);
    if (this.pointers.size < 2) this.pinch = null;
    this.dragFrom = null;
  };

  private readonly onPointerLeave = () => {
    this.hover = null;
    this.hoverDirty = true;
  };

  // Walking, the wheel zooms (the field of view, as in Street View); from
  // above, OrbitControls does (towards the mouse).
  private readonly onWheel = (event: WheelEvent) => {
    if (this.nav !== "walk" || this.phase !== "world") return;
    event.preventDefault();
    const deltaY = event.deltaMode === 1 ? event.deltaY * 40 : event.deltaY;
    this.setWalkFov(zoomFov(this.walkFov, { deltaY }));
  };

  private readonly onLabelWheel = (event: WheelEvent) => {
    if (this.phase !== "world") return;
    event.preventDefault();
    this.renderer.domElement.dispatchEvent(new WheelEvent("wheel", event));
  };

  private setWalkFov(fov: number) {
    if (Math.abs(fov - this.walkFov) < 1e-3) return;
    this.walkFov = fov;
    this.dirty = true;
  }

  // Largest point on screen: smaller at eye level.
  private pointMax(): number {
    return this.nav === "walk" ? WALK_POINT_PX_MAX : POINT_PX_MAX;
  }

  // A click (not the end of a drag): an arrow or a ring walks there (from
  // above, a ring takes one down into the walk there); a tree is selected;
  // walking, the ground under the mouse glides there, looking the same way.
  // Never into a panorama: that takes a double click (onDoubleClick).
  private readonly onCanvasClick = (event: MouseEvent) => {
    // The single-tree mode: a click picks nothing (the tree stays selected).
    if (this.phase !== "world" || this.flight || this.tree) return;
    // The second click of a double click: the first one already acted, and
    // the view may have moved since (onDoubleClick decides).
    if (event.detail >= 2) return;
    const down = this.down;
    if (down && Math.hypot(event.clientX - down.x, event.clientY - down.y) > 6) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const [x, y] = this.clickPoint(event, rect);
    const picked = this.pickAt(x, y, rect.width, rect.height);
    if (picked.arrow) {
      this.walkTo(picked.arrow.viewpoint.en, undefined, true);
      this.hoverDirty = true;
      return;
    }
    if (picked.ring) {
      // Waits out a double click (onDoubleClick: into its panorama) without
      // moving: walking would slide the view, and a label, under the mouse.
      const vp = this.ringFor(picked.ring);
      this.clickedRing = vp ? { id: vp.id, at: performance.now() } : null;
      this.cancelRingClick();
      this.ringClick = window.setTimeout(() => {
        this.ringClick = null;
        if (!vp || this.phase !== "world" || this.flight) return;
        if (this.nav === "walk") this.walkTo(vp.en, undefined, true);
        else this.walkInAt(vp.en, true);
        this.hoverDirty = true;
      }, RING_CLICK_WAIT_MS);
      return;
    }
    this.options.onSelect(picked.tree);
    if (picked.ground) {
      this.walkTo(picked.ground, undefined, true);
      this.hoverDirty = true;
    }
  };

  // What a click or the mouse at (x, y) is on. Walking: an arrow, else a
  // ring, else a crown nearer than the ground there, else the ground within
  // reach. From above: a ring nearer than the front-most tree under the
  // mouse, else that tree. Hover and click share it, so the disc shows
  // exactly where a click walks.
  private pickAt(x: number, y: number, w: number, h: number) {
    const none = { arrow: null, ring: null, tree: null, ground: null };
    const out: {
      arrow: WalkArrow<SceneViewpoint> | null;
      ring: string | null;
      tree: string | null;
      ground: [number, number] | null;
    } = { ...none };
    if (this.tree) return out;
    const scope = this.scope();
    const walking = this.nav === "walk";
    if (walking) {
      const arrow = this.arrowAt(x, y, w, h);
      if (arrow) return { ...out, arrow };
    }
    const tree = pickTree(this.treesOnScreen(w, h), x, y, scope, { crownOnly: walking });
    if (this.options.onViewpoint && this.viewpoints.length > 0) {
      const hit = pickNearest(this.ringsOnScreen(w, h, scope), x, y, VIEWPOINT_PICK_PX);
      if (hit && (!tree || hit.depth < tree.depth)) return { ...out, ring: hit.id };
    }
    if (!walking) return { ...out, tree: tree?.id ?? null };
    const ground = this.groundHit(x, y, w, h);
    const reach = ground ? Math.hypot(ground[0] - this.walk.e, ground[1] - this.walk.n) : Infinity;
    if (tree && tree.depth < reach + 1) return { ...out, tree: tree.id };
    if (ground && reach <= WALK_PICK_MAX_M) return { ...out, ground };
    return out;
  }

  // The viewpoint rings on screen (walking or close, only those around).
  private ringsOnScreen(w: number, h: number, scope: LabelScope) {
    const v = this.tmp;
    const [fe, fn] = this.focusEN();
    const rings: { id: string; index: number; x: number; y: number; depth: number }[] = [];
    this.viewpoints.forEach((vp, index) => {
      if (scope.kind === "near" && Math.hypot(vp.en[0] - fe, vp.en[1] - fn) > scope.radiusM) {
        return;
      }
      const [vx, , vz] = sceneOf(vp.en[0], vp.en[1], 0);
      v.set(vx, groundAt(this.ground, vp.en[0], vp.en[1]), vz);
      const depth = v.distanceTo(this.camera.position);
      v.project(this.camera);
      if (v.z < -1 || v.z > 1) return;
      rings.push({ id: vp.id, index, x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h, depth });
    });
    return rings;
  }

  // The arrow under (x, y), if any (they are drawn over everything).
  private arrowAt(x: number, y: number, w: number, h: number): WalkArrow<SceneViewpoint> | null {
    if (!this.arrows.visible || this.arrowList.length === 0) return null;
    this.ndc.set((x / w) * 2 - 1, -(y / h) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const hit = this.raycaster.intersectObjects(this.arrows.children, false)[0];
    const index = hit ? this.arrows.children.indexOf(hit.object) : -1;
    return index >= 0 ? (this.arrowList[index] ?? null) : null;
  }

  // Walking: the arrows lie on the ground ARROW_DISTANCE_M ahead towards the
  // nearest viewpoints around; chosen again once one has moved a little,
  // moved with the walker every frame; hidden in flight and from above.
  private updateArrows() {
    const show = this.nav === "walk" && this.phase === "world" && !this.flight;
    if (!show) {
      if (this.arrows.visible) this.arrows.visible = false;
      return;
    }
    const { e, n } = this.walk;
    const from = this.arrowsFrom;
    if (!from || Math.hypot(from[0] - e, from[1] - n) > ARROW_RECHOOSE_M) {
      this.arrowsFrom = [e, n];
      this.arrowList = walkArrows(this.viewpoints, e, n);
      while (this.arrows.children.length > this.arrowList.length) {
        const mesh = this.arrows.children.pop() as THREE.Mesh;
        (mesh.material as THREE.Material).dispose();
      }
      while (this.arrows.children.length < this.arrowList.length) {
        const mesh = new THREE.Mesh(
          this.arrowGeometry,
          new THREE.MeshBasicMaterial({
            color: ARROW_COLOR,
            transparent: true,
            opacity: 0.92,
            depthTest: false,
            depthWrite: false,
            side: THREE.DoubleSide,
          }),
        );
        mesh.renderOrder = 4;
        mesh.frustumCulled = false;
        this.arrows.add(mesh);
      }
      this.litArrow = -1;
      this.arrows.children.forEach((m) =>
        ((m as THREE.Mesh).material as THREE.MeshBasicMaterial).color.copy(ARROW_COLOR),
      );
    }
    this.arrowList.forEach((arrow, i) => {
      const a = (arrow.azimuthDeg * Math.PI) / 180;
      const ae = e + Math.sin(a) * ARROW_DISTANCE_M;
      const an = n + Math.cos(a) * ARROW_DISTANCE_M;
      const [x, , z] = sceneOf(ae, an, 0);
      const mesh = this.arrows.children[i];
      mesh.position.set(x, groundAt(this.ground, ae, an) + 0.04, z);
      mesh.rotation.set(0, -a, 0);
    });
    this.arrows.visible = this.arrowList.length > 0;
  }

  // Where the view ray through (x, y) meets the ground (east, north).
  private groundHit(x: number, y: number, w: number, h: number): [number, number] | null {
    this.ndc.set((x / w) * 2 - 1, -(y / h) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const o = this.raycaster.ray.origin;
    const d = this.raycaster.ray.direction;
    return rayToGround([o.x, -o.z, o.y], [d.x, -d.z, d.y], (e, n) => groundAt(this.ground, e, n));
  }

  private readonly ndc = new THREE.Vector2();
  private readonly raycaster = new THREE.Raycaster();

  // The disc, the lit ring or arrow under the mouse (once per frame at most).
  private updateHover() {
    this.hoverDirty = false;
    const canvas = this.renderer.domElement;
    const hover = this.phase === "world" && !this.flight ? this.hover : null;
    let ring = -1;
    let arrow = -1;
    let disc: [number, number] | null = null;
    let pointer = false;
    if (hover) {
      const picked = this.pickAt(hover.x, hover.y, canvas.clientWidth, canvas.clientHeight);
      if (picked.arrow) {
        arrow = this.arrowList.indexOf(picked.arrow);
        pointer = true;
      } else if (picked.ring) {
        ring = this.viewpoints.findIndex((v) => v.id === picked.ring);
        pointer = true;
      } else if (picked.tree) {
        pointer = true;
      } else if (picked.ground) {
        disc = picked.ground;
        pointer = true;
      }
    }
    if (ring !== this.litRing && this.viewpointMesh) {
      if (this.litRing >= 0) this.viewpointMesh.setColorAt(this.litRing, RING_COLOR);
      if (ring >= 0) this.viewpointMesh.setColorAt(ring, RING_LIT);
      if (this.viewpointMesh.instanceColor) this.viewpointMesh.instanceColor.needsUpdate = true;
      this.litRing = ring;
      this.dirty = true;
    }
    if (arrow !== this.litArrow) {
      const color = (i: number, c: THREE.Color) => {
        const mesh = this.arrows.children[i] as THREE.Mesh | undefined;
        if (mesh) (mesh.material as THREE.MeshBasicMaterial).color.copy(c);
      };
      if (this.litArrow >= 0) color(this.litArrow, ARROW_COLOR);
      if (arrow >= 0) color(arrow, ARROW_LIT);
      this.litArrow = arrow;
      this.dirty = true;
    }
    const wasShown = this.cursor.visible;
    this.cursor.visible = disc !== null;
    if (disc) {
      const [x, , z] = sceneOf(disc[0], disc[1], 0);
      this.cursor.position.set(x, groundAt(this.ground, disc[0], disc[1]) + 0.05, z);
      this.dirty = true;
    } else if (wasShown) {
      this.dirty = true;
    }
    canvas.dataset.cursor = disc
      ? "ground"
      : arrow >= 0
        ? "arrow"
        : ring >= 0
          ? "ring"
          : pointer
            ? "pick"
            : "";
    canvas.style.cursor = pointer ? "pointer" : "";
  }

  // The disc on the ground under the mouse: a soft fill and a ring, drawn
  // over the points (as Street View's).
  private buildCursor() {
    const fill = new THREE.Mesh(
      new THREE.CircleGeometry(CURSOR_M, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.28,
        depthTest: false,
        depthWrite: false,
      }),
    );
    const edge = new THREE.Mesh(
      new THREE.RingGeometry(CURSOR_M * 0.86, CURSOR_M, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.95,
        depthTest: false,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    fill.renderOrder = edge.renderOrder = 3;
    fill.frustumCulled = edge.frustumCulled = false;
    this.cursor.add(fill, edge);
    this.cursor.visible = false;
    this.cursor.name = "cursor";
    this.scene.add(this.cursor);
  }

  // A double click on a ring flies down into its panorama; on the ground it
  // walks there (from the overview: one walks in at that point).
  private readonly onDoubleClick = (event: MouseEvent) => {
    this.cancelRingClick();
    if (this.phase !== "world" || this.tree) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const [x, y] = this.clickPoint(event, rect);
    if (this.options.onViewpoint && this.viewpoints.length > 0) {
      const hit = pickNearest(
        this.ringsOnScreen(rect.width, rect.height, this.scope()),
        x,
        y,
        VIEWPOINT_PICK_PX,
      );
      // The ring the first click of the two was on (a double click's whole
      // pixels can fall just off it), else one walked to by its arrow.
      const clicked = this.clickedRing;
      const recent = clicked && performance.now() - clicked.at < DOUBLE_CLICK_MS ? clicked : null;
      const vp = this.ringFor(recent?.id ?? hit?.id ?? null) ?? this.arrivingRing();
      if (vp) {
        this.flight = null;
        this.walkTarget = null;
        this.options.onViewpoint(vp.id);
        return;
      }
    }
    if (this.flight) return;
    const hit = this.groundHit(x, y, rect.width, rect.height);
    if (!hit) return;
    if (this.nav === "walk") {
      this.walkTo(hit, undefined, true);
      return;
    }
    this.walkInAt(hit);
  };

  // Where a click is, in the canvas: the press's pointer position (a mouse
  // event's are whole pixels, the hover's are not: the disc and the lit ring
  // must be what a click gets).
  private clickPoint(event: MouseEvent, rect: DOMRect): [number, number] {
    const down = this.down;
    const p =
      down && Math.hypot(event.clientX - down.x, event.clientY - down.y) <= 1.5
        ? down
        : { x: event.clientX, y: event.clientY };
    return [p.x - rect.left, p.y - rect.top];
  }

  private ringClick: number | null = null;
  private clickedRing: { id: string; at: number } | null = null;

  private cancelRingClick() {
    if (this.ringClick !== null) window.clearTimeout(this.ringClick);
    this.ringClick = null;
  }

  private ringFor(id: string | null): SceneViewpoint | null {
    return id ? (this.viewpoints.find((v) => v.id === id) ?? null) : null;
  }

  // The viewpoint one is walking to (after a click on its ring or arrow).
  private arrivingRing(): SceneViewpoint | null {
    const t = this.walkTarget;
    if (!t) return null;
    return this.viewpoints.find((v) => v.en[0] === t[0] && v.en[1] === t[1]) ?? null;
  }

  // From the overview down into the walk at a ground point, facing away from
  // the camera (a ground point: a metre past it; a ring: on it).
  private walkInAt(point: [number, number], onSpot = false) {
    if (this.nav === "walk" || this.flight) return;
    const target = this.controls.target;
    target.set(point[0], groundAt(this.ground, point[0], point[1]), -point[1]);
    const back = this.camera.position.clone().sub(target);
    const len = Math.hypot(back.x, back.z) || 1;
    const margin = onSpot ? 0 : WALK_IN_MARGIN_M;
    target.x += (-back.x / len) * margin;
    target.z += (-back.z / len) * margin;
    this.setNavigation("walk", () => this.options.onNavigation?.("walk"), false);
  }
}

// A chevron lying on the ground, pointing north (scene -z) before it is
// turned (the tour's arrow, lib/portal/tour-nav.ts CHEVRON, a bit larger).
function arrowShape(): THREE.ShapeGeometry {
  const k = 1.15;
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.4 * k);
  shape.lineTo(0.44 * k, -0.2 * k);
  shape.lineTo(0, -0.04 * k);
  shape.lineTo(-0.44 * k, -0.2 * k);
  shape.closePath();
  return new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
}

const WOOD = 0xd8c7a6;
const PRUNED = 0xe2483a;
const CUT = 0xff2d1f;
// Thinnest tube drawn (the thinnest twigs would vanish at parcel scale).
const MIN_TUBE_M = 0.012;
// Smallest cut marker: a ball big enough to find from the overview.
const CUT_MIN_M = 0.09;

// The winter skeleton as instanced tubes (standing wood, pruned wood) and the
// cuts as small red balls, in scene axes.
// `onlyTree`: the segments and cuts of one tree index (the single-tree mode).
function buildSkeleton(sk: WorldSkeleton, onlyTree?: number): THREE.Group {
  const group = new THREE.Group();
  group.visible = false;
  const tube = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true);
  const up = new THREE.Vector3(0, 1, 0);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const m = new THREE.Matrix4();
  const scale = new THREE.Vector3();
  for (const kind of [0, SEGMENT_PRUNED]) {
    const ids: number[] = [];
    for (let i = 0; i < sk.segmentCount; i++)
      if (
        (sk.kind[i] === SEGMENT_PRUNED) === (kind === SEGMENT_PRUNED) &&
        (onlyTree === undefined || sk.tree[i] === onlyTree)
      )
        ids.push(i);
    if (ids.length === 0) continue;
    const material = new THREE.MeshLambertMaterial({
      color: kind === SEGMENT_PRUNED ? PRUNED : WOOD,
      emissive: kind === SEGMENT_PRUNED ? 0x5a0d08 : 0x1c160e,
    });
    const mesh = new THREE.InstancedMesh(tube, material, ids.length);
    ids.forEach((i, n) => {
      a.set(...sceneOf(sk.a[i * 3], sk.a[i * 3 + 1], sk.a[i * 3 + 2]));
      b.set(...sceneOf(sk.b[i * 3], sk.b[i * 3 + 1], sk.b[i * 3 + 2]));
      dir.subVectors(b, a);
      const length = dir.length();
      if (length > 0) q.setFromUnitVectors(up, dir.divideScalar(length));
      const r = Math.max(sk.radius[i], MIN_TUBE_M);
      scale.set(r, Math.max(length, 1e-4), r);
      m.compose(a.add(b).multiplyScalar(0.5), q, scale);
      mesh.setMatrixAt(n, m);
    });
    mesh.frustumCulled = false;
    mesh.userData.kind = kind;
    group.add(mesh);
  }
  const cuts: number[] = [];
  for (let i = 0; i < sk.cutCount; i++)
    if (onlyTree === undefined || sk.cutTree[i] === onlyTree) cuts.push(i);
  if (cuts.length > 0) {
    const ball = new THREE.SphereGeometry(1, 10, 8);
    const mesh = new THREE.InstancedMesh(
      ball,
      new THREE.MeshBasicMaterial({ color: CUT }),
      cuts.length,
    );
    cuts.forEach((i, n) => {
      a.set(
        ...sceneOf(sk.cutPosition[i * 3], sk.cutPosition[i * 3 + 1], sk.cutPosition[i * 3 + 2]),
      );
      const r = Math.max(sk.cutDiameter[i] * 0.8, CUT_MIN_M);
      m.compose(a, q.identity(), scale.set(r, r, r));
      mesh.setMatrixAt(n, m);
    });
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  return group;
}

// Point size in metres: covers the gaps between neighbouring points.
function pointSize(cloud: WorldCloud): number {
  return Math.max(0.02, cloud.header.voxel_m || 0.04) * POINT_VOXELS;
}

// A horizontal circle as line segments.
function ring(x: number, y: number, z: number, r: number, segments = 48): number[] {
  const out: number[] = [];
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;
    out.push(
      x + r * Math.cos(a0),
      y,
      z + r * Math.sin(a0),
      x + r * Math.cos(a1),
      y,
      z + r * Math.sin(a1),
    );
  }
  return out;
}

interface TreeAnchor {
  id: string;
  top: THREE.Vector3;
  base: THREE.Vector3;
  mid: THREE.Vector3;
  crownM: number;
}

interface ScreenPoint {
  x: number;
  y: number;
  nx: number;
  ny: number;
  z: number;
}

// Empties a group and frees what its children drew with.
function disposeGroup(group: THREE.Group) {
  group.traverse((object) => {
    if (object === group) return;
    const line = object as THREE.LineSegments;
    line.geometry?.dispose();
    const material = line.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(material)) material.forEach((m) => m.dispose());
    else material?.dispose();
  });
  group.clear();
}
