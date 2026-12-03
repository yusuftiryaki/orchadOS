import type { TerrainField } from "@/lib/terrain/layers";
import { daylight, type SunPosition } from "./sun";

// The light of an hour over the terrain (docs/gecmisi-canlandirma.md): a hill
// shade of the flow-v2 elevation field lit by that hour's sun, plus the night.
// One RGBA pixel per field cell (row 0 north), a dark blue-grey whose alpha is
// the shade: transparent where the sun falls full on the ground, darker on the
// slopes turned away from a low sun, evenly dark at night. Fields without
// elevation (the owner without the terrain line) get no light layer.

export const SHADE_RGB = [18, 26, 46] as const;
// Alpha at full night, and at most on a slope in full shadow by day.
export const NIGHT_ALPHA = 0.42;
export const SHADOW_ALPHA = 0.45;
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
  const el = (Math.max(0, sun.elevationDeg) * Math.PI) / 180;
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

// Alpha (0–1) of a cell from its illumination and the sun's height.
export function shadeAlpha(illum: number, elevationDeg: number): number {
  const day = daylight(elevationDeg);
  const a = (1 - day) * NIGHT_ALPHA + day * (1 - illum) * SHADOW_ALPHA;
  return Math.min(NIGHT_ALPHA + SHADOW_ALPHA, Math.max(0, a));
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
