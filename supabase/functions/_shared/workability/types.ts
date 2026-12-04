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
  // rain_after: hours looked at after the job.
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
  | "tillage_day";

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
}

export interface EngineInput {
  activity: Activity;
  mudClass: MudClass;
  now: string;
  // The parcel's place, for sunrise and sunset; null: no forecast.
  lat: number | null;
  lon: number | null;
  cell: CellForecast | null;
}
