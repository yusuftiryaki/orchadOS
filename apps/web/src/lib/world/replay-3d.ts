import type { ReplayFrame } from "@/lib/replay/frame";
import type { SunPosition } from "@/lib/replay/sun";
import type { PrecipClass } from "@/lib/replay/weather";
import { directionOf, groundAt, type GroundGrid, type Vec3 } from "./geometry";

// Replaying past weather inside the 3D world (İP24 Faz 2,
// docs/gecmisi-canlandirma.md §9): what one hour of the replay
// (lib/replay/frame.ts) does to the scene. The sky and the points' light
// follow the sun's height, the frost blends the points towards blue-white
// near the ground, the crowns sway with the wind, rain streaks fall around
// the camera and surface water runs downhill on the cloud's own ground grid.
// Pure; world-scene.ts mirrors the per-point parts in its shader (keep them
// in step).

// Colours are 0–1 sRGB triples.
export type Rgb = [number, number, number];

// ---------------------------------------------------------------------------
// Sky and light
// ---------------------------------------------------------------------------

// Sky (the scene's background) at key sun heights, degrees; linear between.
const SKY_KEYS: readonly [number, Rgb][] = [
  [-12, [0.02, 0.04, 0.1]],
  [-4, [0.16, 0.14, 0.3]],
  [2, [0.86, 0.5, 0.32]],
  [12, [0.72, 0.78, 0.84]],
  [25, [0.6, 0.78, 0.95]],
];

// Brightness of the points and their tint at key sun heights.
const LIGHT_KEYS: readonly [number, number, Rgb][] = [
  [-12, 0.38, [0.7, 0.8, 1]],
  [-4, 0.5, [0.82, 0.82, 1]],
  [2, 0.72, [1, 0.8, 0.62]],
  [12, 0.92, [1, 0.93, 0.85]],
  [25, 1, [1, 1, 1]],
];

// The direct term: ambient + DIRECT × max(0, normal · sun) × day weight. The
// photo colours already hold the light of the scan, so it stays gentle.
export const AMBIENT = 0.72;
export const DIRECT = 0.38;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => {
  const c = clamp01(x);
  return c * c * (3 - 2 * c);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// Where `x` falls among the keys: index of the lower key and the fraction.
function keyAt(keys: readonly (readonly [number, ...unknown[]])[], x: number): [number, number] {
  if (x <= keys[0]![0]) return [0, 0];
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i]![0];
    const b = keys[i + 1]![0];
    if (x <= b) return [i, (x - a) / (b - a)];
  }
  return [keys.length - 2, 1];
}

const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t),
];

export function skyColor(elevationDeg: number): Rgb {
  const [i, t] = keyAt(SKY_KEYS, elevationDeg);
  return mixRgb(SKY_KEYS[i]![1], SKY_KEYS[i + 1]![1], t);
}

export interface PointLight {
  brightness: number;
  tint: Rgb;
  ambient: number;
  // DIRECT × the day weight: 0 once the sun is below the horizon.
  direct: number;
}

export function pointLight(elevationDeg: number): PointLight {
  const [i, t] = keyAt(LIGHT_KEYS, elevationDeg);
  const a = LIGHT_KEYS[i]!;
  const b = LIGHT_KEYS[i + 1]!;
  const day = smooth(elevationDeg / 6);
  return {
    brightness: lerp(a[1], b[1], t),
    tint: mixRgb(a[2], b[2], t),
    ambient: AMBIENT,
    direct: DIRECT * day,
  };
}

// Unit vector towards the sun in scene axes (x east, y up, z south).
export function sunVector(sun: SunPosition): Vec3 {
  return directionOf(sun.azimuthDeg, sun.elevationDeg);
}

// The light multiplier of a point with this normal (scene axes): the
// shader's `uBright * (uAmbient + uDirect * max(0, dot(n, uSun)))`, tint aside.
export function pointFactor(light: PointLight, normal: Vec3, sun: Vec3): number {
  const lambert = Math.max(0, normal[0] * sun[0] + normal[1] * sun[1] + normal[2] * sun[2]);
  return light.brightness * (light.ambient + light.direct * lambert);
}

// ---------------------------------------------------------------------------
// Ground (the walk's grid, lib/world/geometry.ts groundGrid)
// ---------------------------------------------------------------------------

function cellZ(g: GroundGrid, c: number, r: number): number {
  const cc = Math.min(g.cols - 1, Math.max(0, c));
  const rr = Math.min(g.rows - 1, Math.max(0, r));
  return g.z[rr * g.cols + cc]!;
}

// East and north gradient of the ground at a point (central differences of
// the neighbouring cells, as the shader does).
function gradient(g: GroundGrid, e: number, n: number): [number, number] {
  const c = Math.floor((e - g.minE) / g.cell);
  const r = Math.floor((n - g.minN) / g.cell);
  const gx = (cellZ(g, c + 1, r) - cellZ(g, c - 1, r)) / (2 * g.cell);
  const gy = (cellZ(g, c, r + 1) - cellZ(g, c, r - 1)) / (2 * g.cell);
  return [gx, gy];
}

// The ground's height and gradient at a point, bilinear between the cell
// centres (smoother than the cell under the point, for the surface water).
export function groundBilinear(
  g: GroundGrid,
  e: number,
  n: number,
): { z: number; gx: number; gy: number } {
  const fx = (e - g.minE) / g.cell - 0.5;
  const fy = (n - g.minN) / g.cell - 0.5;
  const c = Math.floor(fx);
  const r = Math.floor(fy);
  const u = fx - c;
  const v = fy - r;
  const z00 = cellZ(g, c, r);
  const z10 = cellZ(g, c + 1, r);
  const z01 = cellZ(g, c, r + 1);
  const z11 = cellZ(g, c + 1, r + 1);
  const south = lerp(z00, z10, u);
  const north = lerp(z01, z11, u);
  return {
    z: lerp(south, north, v),
    gx: lerp(z10 - z00, z11 - z01, v) / g.cell,
    gy: (north - south) / g.cell,
  };
}

// Ground normal at a point, east-north-up.
export function groundNormal(g: GroundGrid, e: number, n: number): Vec3 {
  const [gx, gy] = gradient(g, e, n);
  const len = Math.hypot(gx, gy, 1);
  return [-gx / len + 0, -gy / len + 0, 1 / len];
}

export function heightAboveGround(g: GroundGrid, e: number, n: number, u: number): number {
  return Math.max(0, u - groundAt(g, e, n));
}

// The way down at a point (bilinear, groundBilinear): unit east/north
// direction and the slope (m/m); direction 0, 0 on flat ground.
export function downslope(
  g: GroundGrid,
  e: number,
  n: number,
): { e: number; n: number; slope: number } {
  const { gx, gy } = groundBilinear(g, e, n);
  const slope = Math.hypot(gx, gy);
  if (slope < 1e-6) return { e: 0, n: 0, slope: 0 };
  return { e: -gx / slope, n: -gy / slope, slope };
}

// ---------------------------------------------------------------------------
// Frost and wind
// ---------------------------------------------------------------------------

// Blend towards the frost colour (lib/replay/weather.ts FROST_COLOR): air
// temperature below 0 °C, stronger at −2 °C and below; none without data.
export const FROST_RGB: Rgb = [225 / 255, 240 / 255, 1];
export const FROST_LIGHT = 0.28;
export const FROST_STRONG = 0.5;
export const FROST_STRONG_C = -2;
// Height above the ground where the blend is half of that on the ground.
export const FROST_HALF_M = 2;

export function frostMix(tC: number | null | undefined): number {
  if (tC === null || tC === undefined || !(tC < 0)) return 0;
  return tC <= FROST_STRONG_C ? FROST_STRONG : FROST_LIGHT;
}

export function frostAt(mix: number, heightM: number): number {
  return mix / (1 + Math.max(0, heightM) / FROST_HALF_M);
}

// Crown sway: metres of swing per m/s of wind and metre above the ground,
// at most MAX_SWAY_M; zero at the trunk foot. Frequency in Hz.
export const SWAY_PER_MS_M = 0.006;
export const MAX_SWAY_M = 0.25;
export const SWAY_HZ = 0.6;

export function swayAmplitude(windMs: number, heightM: number): number {
  if (!(windMs > 0) || !(heightM > 0)) return 0;
  return Math.min(MAX_SWAY_M, SWAY_PER_MS_M * windMs * heightM);
}

// ---------------------------------------------------------------------------
// The shader's per-point part (world-scene.ts POINT_VERTEX)
// ---------------------------------------------------------------------------

const glslFloat = (x: number) => x.toFixed(4);

// GLSL for one point, from the constants above (replay-3d.test.ts checks it
// against pointFactor, frostAt and swayAmplitude). It expects `vColor` (the
// point's colour), `normal`, `h` (metres above the ground), `p` (position,
// moved by the sway), `w` (world position), `aTree` and the replay uniforms.
// The crowns lean downwind and swing around that lean (0.1–1 of the
// amplitude), never upwind: a steady wind bends a crown one way.
export const REPLAY_POINT_GLSL = /* glsl */ `
      if (aTree >= 0.0 && uSway > 0.5) {
        float amp = min(${glslFloat(MAX_SWAY_M)}, ${glslFloat(SWAY_PER_MS_M)} * uWindSpeed * h);
        float phase = (w.x - w.z) * 0.35;
        float swing = 0.55 + 0.45 * sin(uTime * ${glslFloat(2 * Math.PI * SWAY_HZ)} + phase);
        p += vec3(uWindDir.x, 0.0, uWindDir.y) * amp * swing;
      }
      float lambert = max(0.0, dot(normal, uSun));
      vec3 lit = vColor * uTint * uBright * (uAmbient + uDirect * lambert);
      float frost = uFrost / (1.0 + h / ${glslFloat(FROST_HALF_M)});
      vColor = mix(lit, vec3(${FROST_RGB.map(glslFloat).join(", ")}), frost);
`;

// ---------------------------------------------------------------------------
// Rain streaks and surface water
// ---------------------------------------------------------------------------

// Phone limits (docs/gecmisi-canlandirma.md §9): at most this many streaks
// and water particles, halved while frames are slow.
export const MAX_RAIN = 3000;
export const MAX_WATER = 2000;

export interface Rain {
  count: number;
  // Falling speed, m/s, and streak length, m.
  speed: number;
  length: number;
}

const RAIN: Record<PrecipClass, Rain> = {
  none: { count: 0, speed: 0, length: 0 },
  light: { count: 600, speed: 6, length: 0.35 },
  moderate: { count: 1500, speed: 8, length: 0.5 },
  heavy: { count: MAX_RAIN, speed: 10, length: 0.7 },
};

export interface Water {
  count: number;
  // Speed down a gentle slope, m/s (stepWater scales it by the slope).
  speed: number;
}

const WATER: Record<PrecipClass, Water> = {
  none: { count: 0, speed: 0 },
  light: { count: 500, speed: 0.25 },
  moderate: { count: 1200, speed: 0.4 },
  heavy: { count: MAX_WATER, speed: 0.6 },
};

// Reduced motion: no streaks at all. The scene draws a share of the counts
// (the budget, below).
export function rainFor(precip: PrecipClass, reduced: boolean): Rain {
  return reduced ? RAIN.none : RAIN[precip];
}

export function waterFor(precip: PrecipClass, reduced: boolean): Water {
  return reduced ? WATER.none : WATER[precip];
}

// The share of the rain and water counts drawn (1, 1/2, 1/4), from the
// average frame time. Slow: the average over a BUDGET_WINDOW_MS window above
// SLOW_FRAME_MS (a phone held at 30 frames a second, 33 ms, stays whole);
// then the share halves, down to MIN_BUDGET. Fast again (the average under
// FAST_FRAME_MS) for BUDGET_RECOVER_MS: one step back up. A gap longer than
// MAX_FRAME_GAP_MS (a hidden tab coming back) is not a frame: the average
// starts again, as after a count change (restartBudget; its first frames
// compile shaders and fill buffers).
export const SLOW_FRAME_MS = 40;
export const FAST_FRAME_MS = 30;
export const MIN_BUDGET = 0.25;
export const BUDGET_WINDOW_MS = 2000;
export const BUDGET_RECOVER_MS = 5000;
export const MAX_FRAME_GAP_MS = 250;

export interface Budget {
  share: number;
  // Exponential average of the frame time, ms; 0: none yet.
  ema: number;
  // When the window ends and the average is judged.
  judgeAt: number;
  // Since when the average has been fast; null: not fast.
  fastSince: number | null;
}

export function newBudget(now: number): Budget {
  return { share: 1, ema: 0, judgeAt: now + BUDGET_WINDOW_MS, fastSince: null };
}

export function restartBudget(b: Budget, now: number) {
  b.ema = 0;
  b.judgeAt = now + BUDGET_WINDOW_MS;
  b.fastSince = null;
}

// One frame of `frameMs` at `now`: true when the share changed (the caller
// redraws the counts and calls restartBudget).
export function stepBudget(b: Budget, now: number, frameMs: number): boolean {
  if (!(frameMs > 0)) return false;
  if (frameMs > MAX_FRAME_GAP_MS) {
    restartBudget(b, now);
    return false;
  }
  b.ema = b.ema ? b.ema * 0.9 + frameMs * 0.1 : frameMs;
  if (b.ema < FAST_FRAME_MS) b.fastSince ??= now;
  else b.fastSince = null;
  if (b.share < 1 && b.fastSince !== null && now - b.fastSince >= BUDGET_RECOVER_MS) {
    b.share = Math.min(1, b.share * 2);
    return true;
  }
  if (now < b.judgeAt) return false;
  b.judgeAt = now + BUDGET_WINDOW_MS;
  if (b.ema > SLOW_FRAME_MS && b.share > MIN_BUDGET) {
    b.share = Math.max(MIN_BUDGET, b.share / 2);
    return true;
  }
  return false;
}

// Surface water particles, east/north metres; age and life in seconds.
export interface WaterParticles {
  e: Float32Array;
  n: Float32Array;
  age: Float32Array;
  life: Float32Array;
}

const WATER_LIFE_S: [number, number] = [3, 6];
// The speed grows with the slope (slope / REF_SLOPE), within these factors;
// flatter than MIN_SLOPE the water stands.
const REF_SLOPE = 0.03;
const SPEED_FACTOR: [number, number] = [0.3, 1.5];
const MIN_SLOPE = 0.002;
// Longer gaps between frames (a hidden tab) count as this long.
const MAX_WATER_DT_S = 0.5;

function spawn(
  w: WaterParticles,
  i: number,
  centre: [number, number],
  radius: number,
  rand: () => number,
) {
  const a = rand() * Math.PI * 2;
  const d = Math.sqrt(rand()) * radius;
  w.e[i] = centre[0] + Math.cos(a) * d;
  w.n[i] = centre[1] + Math.sin(a) * d;
  w.life[i] = lerp(WATER_LIFE_S[0], WATER_LIFE_S[1], rand());
  w.age[i] = 0;
}

export function newWater(
  count: number,
  centre: [number, number],
  radius: number,
  rand: () => number = Math.random,
): WaterParticles {
  const w: WaterParticles = {
    e: new Float32Array(count),
    n: new Float32Array(count),
    age: new Float32Array(count),
    life: new Float32Array(count),
  };
  for (let i = 0; i < count; i++) {
    spawn(w, i, centre, radius, rand);
    // Staggered, so they do not all respawn together.
    w.age[i] = rand() * w.life[i]!;
  }
  return w;
}

// One step: each particle runs downhill; at the end of its life it is born
// again somewhere around the centre.
export function stepWater(
  w: WaterParticles,
  g: GroundGrid,
  dtS: number,
  speed: number,
  centre: [number, number],
  radius: number,
  rand: () => number = Math.random,
) {
  const dt = Math.max(0, Math.min(dtS, MAX_WATER_DT_S));
  for (let i = 0; i < w.e.length; i++) {
    w.age[i] = w.age[i]! + dt;
    if (w.age[i]! >= w.life[i]!) {
      spawn(w, i, centre, radius, rand);
      continue;
    }
    const d = downslope(g, w.e[i]!, w.n[i]!);
    if (d.slope < MIN_SLOPE) continue;
    const f = Math.min(SPEED_FACTOR[1], Math.max(SPEED_FACTOR[0], d.slope / REF_SLOPE));
    w.e[i] = w.e[i]! + d.e * speed * f * dt;
    w.n[i] = w.n[i]! + d.n * speed * f * dt;
  }
}

// ---------------------------------------------------------------------------
// One hour
// ---------------------------------------------------------------------------

export interface ReplayLook {
  sky: Rgb;
  brightness: number;
  tint: Rgb;
  ambient: number;
  direct: number;
  // Towards the sun, scene axes.
  sun: Vec3;
  // Frost blend on the ground (frostAt fades it with height).
  frost: number;
  // Where the wind blows to (unit, scene x east and z south; 0, 0 without
  // wind data) and how fast, m/s.
  wind: { x: number; z: number; speedMs: number };
  // The crowns sway (wind, and motion allowed).
  sway: boolean;
  rain: Rain;
  water: Water;
  // Something moves by itself: the scene redraws every frame.
  animate: boolean;
}

export function replayLook(frame: ReplayFrame, reduced: boolean): ReplayLook {
  const elevation = frame.sun.elevationDeg;
  const light = pointLight(elevation);
  const w = frame.wind;
  const speedMs = w ? w.speedMs : 0;
  const to = w ? (w.toDeg * Math.PI) / 180 : 0;
  const rain = rainFor(frame.precip, reduced);
  const water = waterFor(frame.precip, reduced);
  const sway = !reduced && speedMs >= 0.5;
  return {
    sky: skyColor(elevation),
    brightness: light.brightness,
    tint: light.tint,
    ambient: light.ambient,
    direct: light.direct,
    sun: sunVector(frame.sun),
    frost: frostMix(frame.hour?.tC),
    wind: { x: w ? Math.sin(to) : 0, z: w ? -Math.cos(to) : 0, speedMs },
    sway,
    rain,
    water,
    animate: sway || rain.count > 0 || water.count > 0,
  };
}
