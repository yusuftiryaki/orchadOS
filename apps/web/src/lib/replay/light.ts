import type { TerrainField } from "@/lib/terrain/layers";
import type { SunPosition } from "./sun";

// The light of an hour over the terrain (docs/gecmisi-canlandirma.md §3): a
// hill shade of the flow-v2 elevation field lit by that hour's sun, relative to
// flat ground, plus a separate night tint.
//
// - The shade (lightRgba): one RGBA pixel per field cell (row 0 north), a dark
//   blue-grey whose alpha says how much less sun a cell gets than flat ground
//   at that hour: 0 on flat ground and on slopes facing the sun, darker on the
//   slopes turned away. Relative, so a low sun does not read as night and the
//   relief shows best in the morning and evening. Fields without elevation
//   (the owner without the terrain line) get no shade layer.
// - The night (nightAlpha): one uniform tint over the whole map, zero in
//   daylight, ramping in through civil twilight (centred on the sun 6° below
//   the horizon). It needs no elevation and leaks none, so every map gets it.

export const SHADE_RGB = [18, 26, 46] as const;
// Alpha at full night, and at most on a slope in full shadow by day.
export const NIGHT_ALPHA = 0.42;
export const SHADOW_ALPHA = 0.45;
// The shade is drawn for a sun at least this high: just above the horizon the
// relative shade would divide by almost nothing; below it the night takes over.
export const MIN_SUN_DEG = 2;
// The night ramps in between these sun heights (degrees): none at −2°, half at
// −6° (the end of civil twilight), full from −10°.
export const NIGHT_START_DEG = -2;
export const NIGHT_FULL_DEG = -10;
// Hill shades exaggerate the relief a little; a 2 km field of gentle slopes
// would otherwise look flat.
export const Z_EXAGGERATION = 2;
const METRES_PER_DEG = 111_320;

// Cosine of the angle between each cell's surface normal and the sun
// (0 = the sun grazes or is behind the slope, 1 = straight on).
export function illumination(f: TerrainField, sun: SunPosition): Float32Array {
  const [w, s, e, n] = f.bbox;
  const latC = (s + n) / 2;
  const dx = ((e - w) / f.cols) * METRES_PER_DEG * Math.cos((latC * Math.PI) / 180);
  const dy = ((n - s) / f.rows) * METRES_PER_DEG;
  const az = (sun.azimuthDeg * Math.PI) / 180;
  const el = (Math.max(MIN_SUN_DEG, sun.elevationDeg) * Math.PI) / 180;
  const sx = Math.sin(az) * Math.cos(el);
  const sy = Math.cos(az) * Math.cos(el);
  const sz = Math.sin(el);
  // Metres of a cell (elev is in dm above the field's lowest cell).
  const z = (r: number, c: number) => {
    const rr = Math.min(f.rows - 1, Math.max(0, r));
    const cc = Math.min(f.cols - 1, Math.max(0, c));
    return (f.elev[rr * f.cols + cc]! / 10) * Z_EXAGGERATION;
  };
  const out = new Float32Array(f.cols * f.rows);
  for (let r = 0; r < f.rows; r++) {
    for (let c = 0; c < f.cols; c++) {
      const spanX = (Math.min(f.cols - 1, c + 1) - Math.max(0, c - 1)) * dx || 1;
      const spanY = (Math.min(f.rows - 1, r + 1) - Math.max(0, r - 1)) * dy || 1;
      // East and north gradients (row 0 is north).
      const gx = (z(r, c + 1) - z(r, c - 1)) / spanX;
      const gy = (z(r - 1, c) - z(r + 1, c)) / spanY;
      const len = Math.hypot(gx, gy, 1);
      out[r * f.cols + c] = Math.max(0, (-gx * sx - gy * sy + sz) / len);
    }
  }
  return out;
}

const smooth = (t: number) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

// How much of the shade is drawn: none once the sun is below the horizon, all
// from a few degrees above it.
export function dayWeight(elevationDeg: number): number {
  return smooth((elevationDeg - NIGHT_START_DEG) / (MIN_SUN_DEG + 2 - NIGHT_START_DEG));
}

// Alpha (0–1) of the uniform night tint for the sun's height: 0 in daylight.
export function nightAlpha(elevationDeg: number): number {
  return (
    NIGHT_ALPHA * smooth((NIGHT_START_DEG - elevationDeg) / (NIGHT_START_DEG - NIGHT_FULL_DEG))
  );
}

// Alpha (0–1) of a cell's shade from its illumination (illumination()) and the
// sun's height: how much less light than flat ground, 0 on flat ground.
export function shadeAlpha(illum: number, elevationDeg: number): number {
  const flat = Math.sin((Math.max(MIN_SUN_DEG, elevationDeg) * Math.PI) / 180);
  const deficit = Math.min(1, Math.max(0, 1 - illum / flat));
  return dayWeight(elevationDeg) * SHADOW_ALPHA * deficit;
}

export function lightRgba(f: TerrainField, sun: SunPosition): Uint8ClampedArray {
  const illum = illumination(f, sun);
  const px = new Uint8ClampedArray(illum.length * 4);
  for (let i = 0; i < illum.length; i++) {
    px[i * 4] = SHADE_RGB[0];
    px[i * 4 + 1] = SHADE_RGB[1];
    px[i * 4 + 2] = SHADE_RGB[2];
    px[i * 4 + 3] = Math.round(shadeAlpha(illum[i]!, sun.elevationDeg) * 255);
  }
  return px;
}
