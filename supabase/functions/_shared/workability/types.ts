// Input (docs/calisma-takvimi.md §3) and output (§5) of the rule engine.

// spraying and tillage: workability-v2 (docs/uzman-ajan-onerileri.md §11,
// multi-service fleet); scan and mowing are unchanged (workability-v1).
export type Activity = "scan" | "mowing" | "spraying" | "tillage";
// Carrier class of the mud rule; mowing is always wheeled.
// tillage: the tiller's own, stricter thresholds (§11.3).
export type MudClass = "walk" | "wheeled" | "tillage";
export type Verdict = "suitable" | "risky" | "unsuitable";
export type Confidence = "high" | "medium" | "low";

export interface ForecastStep {
  at: string; // ISO, on the hour
  h: 1 | 6;
  t: number;
  rh: number;
  w: number; // 10 m mean, m/s
  p: number; // of the step, mm
  fog?: number | null;
  tn?: number | null;
  tx?: number | null;
  sym?: string | null;
  // workability-v3: MET cloud_area_fraction (%), an instant value like fog.
  // Missing counts as a clear sky (the cautious side for the night rules).
  cloud?: number | null;
}

export interface RecentHour {
  at: string;
  t: number;
  rh: number;
  p: number;
}

export interface RainDay {
  day: string; // YYYY-MM-DD, local
  p: number;
  t_mean?: number | null;
  source: string;
}

export interface CellForecast {
  source: string | null;
  issued_at: string | null;
  fetched_at: string | null;
  elevation_m: number | null;
  steps: ForecastStep[];
  recent: RecentHour[];
  rain: RainDay[];
}

// 9.8, in the order of the screen.
export const REASON_CODES = [
  "forecast_missing",
  "mud",
  "rain",
  "wet_vegetation",
  "snow_possible",
  "fog",
  "frost",
  "wind",
  "heat",
  "dry_grass_fire",
  "short_window",
  "mud_unknown",
  "forecast_stale",
  "trend_only",
  "coarse_steps",
  "fire_watch",
  // workability-v2, spraying (docs/uzman-ajan-onerileri.md 11.5); shown by
  // level first, so their place after the info codes is only a tie-break.
  "calm_inversion",
  "dry_air",
  "rain_after",
  "cold",
  // workability-v3, robot hours 07:00-24:00 (docs/uzman-ajan-onerileri.md §14).
  "dew_night",
  "night_inversion",
  "evening_frost",
  "frost_after",
  "night_spraying_blocked",
  "night_irrigated",
] as const;
export type ReasonCode = (typeof REASON_CODES)[number];
export type ReasonLevel = "blocking" | "risk" | "info";

export interface ReasonValues {
  // mud: wetness and the threshold reached, mm.
  m?: number;
  threshold?: number;
  // rain, mm.
  mm?: number;
  // wind, km/h.
  kmh?: number;
  // heat, °C.
  t?: number;
  // Local hour (0-23): frost (null: unknown), dry_grass_fire.
  hour?: number | null;
  // forecast_stale: whole hours since the run was issued.
  ageHours?: number;
  // dry_air: the largest wet-bulb depression ΔT, °C.
  dt?: number;
  // rain_after, frost_after: hours looked at after the job.
  hours?: number;
}

export interface Reason {
  code: ReasonCode;
  level: ReasonLevel;
  values: ReasonValues;
}

export type WindowKey =
  | "scan_summer_am"
  | "scan_summer_pm"
  | "scan_day"
  | "mowing_summer_am"
  | "mowing_day"
  | "spraying_summer_am"
  | "spraying_summer_pm"
  | "spraying_day"
  | "tillage_summer_am"
  | "tillage_day"
  // workability-v3: one window per robot activity (§14.1).
  | "mowing_robot"
  | "spraying_robot"
  | "tillage_robot";

// Local whole hours; `to` is the end of the last hour (1-24).
export interface HourRange {
  window: WindowKey;
  from: number;
  to: number;
}

export interface DayMud {
  m: number;
  verdict: Verdict;
}

export interface DayAssessment {
  // Days from today (0-9).
  offset: number;
  day: string;
  // Null: no forecast for the window ("veri yok").
  verdict: Verdict | null;
  confidence: Confidence | null;
  // The run of hours that gives the verdict; null when there is none.
  bestWindow: HourRange | null;
  reasons: Reason[];
  mud: DayMud | null;
  // workability-v3 only: the day's hour slots (slots.ts) and its sunset (UTC
  // ISO), after which the hours are night.
  slots?: HourSlot[];
  sunset?: string;
}

// workability-v3: a run of hours of one class (docs/superpowers/specs/
// 2026-12-06-calisma-saatleri-design.md §3). start and end: UTC ISO, whole
// hours; codes: the rules that make the hours risky, in REASON_CODES order.
export interface HourSlot {
  start: string;
  end: string;
  cls: "ok" | "risky";
  codes: string[];
}

// Parcel flags of the night rules (§4.2, public.parcel_night_setting).
export interface ParcelFlags {
  // A house, an apiary or a low settlement nearby: no spraying after sunset.
  nightSprayingBlocked?: boolean;
  // Irrigated at night (drip line at the trunk): no tillage or mowing after sunset.
  nightIrrigated?: boolean;
}

export interface EngineInput {
  activity: Activity;
  mudClass: MudClass;
  now: string;
  // The parcel's place, for sunrise and sunset; null: no forecast.
  lat: number | null;
  lon: number | null;
  cell: CellForecast | null;
  // workability-v3 for the robot activities (mowing, spraying, tillage); scan
  // and an omitted version keep v1 and v2.
  version?: "workability-v3";
  // v3: the parcel's night flags.
  flags?: ParcelFlags;
  // v3 spraying: the job's length in hours (D); unknown: 3.
  sprayHours?: number;
}
