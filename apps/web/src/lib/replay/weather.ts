// What one hour of weather does on the map (docs/gecmisi-canlandirma.md):
// rain class and the drops it drives, the frost tint, the wind arrow. Pure;
// no wording of risk, the tint is only a colour.

// Hourly precipitation (mm): none below 0.1, light 0.1–2, moderate 2–10,
// heavy above 10.
export const PRECIP_CLASSES = ["none", "light", "moderate", "heavy"] as const;
export type PrecipClass = (typeof PRECIP_CLASSES)[number];

export function precipClass(mm: number | null | undefined): PrecipClass {
  if (mm === null || mm === undefined || !(mm >= 0.1)) return "none";
  if (mm < 2) return "light";
  if (mm <= 10) return "moderate";
  return "heavy";
}

// Drops on the map: how many of the flow overlay's drops are drawn and how
// fast they move (components/portal/flow-particles.tsx startFlow).
export const RAIN_DROPS: Record<PrecipClass, { count: number; speed: number }> = {
  none: { count: 0, speed: 0 },
  light: { count: 400, speed: 0.7 },
  moderate: { count: 1200, speed: 1.2 },
  heavy: { count: 2500, speed: 1.8 },
};

// Frost: below 0 °C a light blue-white tint over the parcel, clearer at
// −2 °C and below. Air temperature only (the legend says so).
export type FrostLevel = "none" | "light" | "strong";
export const FROST_STRONG_C = -2;
export const FROST_COLOR = "rgb(225, 240, 255)";
export const FROST_OPACITY: Record<FrostLevel, number> = { none: 0, light: 0.22, strong: 0.38 };

export function frostLevel(tC: number | null | undefined): FrostLevel {
  if (tC === null || tC === undefined || !(tC < 0)) return "none";
  return tC <= FROST_STRONG_C ? "strong" : "light";
}

// Eight compass points, Turkish abbreviations (K kuzey, D doğu, G güney, B batı).
export const COMPASS_TR = ["K", "KD", "D", "GD", "G", "GB", "B", "KB"] as const;

export interface Wind {
  speedMs: number;
  // Where the wind comes FROM, degrees clockwise from north (meteorological).
  fromDeg: number;
  // Where it blows TO: the arrow's heading.
  toDeg: number;
  compass: (typeof COMPASS_TR)[number];
}

// u towards east, v towards north (ERA5-Land 10 m components); null when a
// component is missing.
export function wind(u: number | null | undefined, v: number | null | undefined): Wind | null {
  if (u === null || u === undefined || v === null || v === undefined) return null;
  if (!Number.isFinite(u) || !Number.isFinite(v)) return null;
  const speedMs = Math.hypot(u, v);
  const toDeg = ((((Math.atan2(u, v) * 180) / Math.PI) % 360) + 360) % 360;
  const fromDeg = (toDeg + 180) % 360;
  const compass = COMPASS_TR[Math.round(fromDeg / 45) % 8]!;
  return { speedMs, fromDeg, toDeg, compass };
}
