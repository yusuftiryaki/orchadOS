import type { WeatherParams, WeatherSummary } from "@/lib/weather/types";

// Weather summaries shaped like parcel_weather_summary (docs/veri-modeli.md
// "Hava verisi (İP19)") for the unit tests of lib/weather and the PDF.

// private.weather_params('weather-v1').
export const PARAMS: WeatherParams = {
  version: "weather-v1",
  chill_hours_min_c: 0,
  chill_hours_max_c: 7.2,
  chill_model_primary: "dynamic",
  chill_start: "11-01",
  chill_end_before: "03-01",
  chill_reference_kerman_cp: { min: 54, max: 60 },
  hot_day_tmax_c: 38,
  kernel_fill_window: { from: "07-01", to: "08-20" },
  summer_window: { from: "05-01", to: "09-30" },
  frost_day_tmin_c: 0,
  late_frost_window: { from: "03-15", to: "05-15" },
  late_frost_alert_tmin_c: 2,
  severe_cold_tmin_c: -15,
  gdd_base_c: 7,
  gdd_start: "04-15",
  water_year_start: "10-01",
  water_year_min_days: 60,
  bloom_window: { from: "04-10", to: "05-05" },
  bloom_rainy_day_mm: 1,
  normal_period: "1991-2020",
  precip_normal_band: { low_pct: 85, high_pct: 115 },
  chill_normal_band: { low_pct: 90, high_pct: 110 },
  coverage_min: 0.8,
  first_visit_days: 90,
  elevation_note_m: 200,
  max_daily_days: 400,
  source_priority: ["era5_land", "synthetic"],
};

type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? Partial<T[K]> : T[K] };

function days(from: string, to: string): number {
  return (
    Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1
  );
}

export function summary(
  from: string,
  to: string,
  over: DeepPartial<WeatherSummary> = {},
): WeatherSummary {
  const n = days(from, to);
  const base: WeatherSummary = {
    version: "weather-v1",
    params: PARAMS,
    source: "era5_land",
    cell: { id: "c", distance_m: 3200, elevation_diff_m: null },
    period: { from, to, days: n },
    coverage: { days_with_data: n, ratio: 1, preliminary_days: 0 },
    precip: {
      total_mm: 10,
      water_year_from: "2025-10-01",
      water_year_mm: 100,
      water_year_normal_mm: 100,
      water_year_ratio_pct: 100,
      water_year_coverage: 1,
    },
    temp: { min_c: 5, min_day: from, max_c: 20, max_day: to },
    frost: {
      nights: 0,
      winter_nights: 0,
      late_nights: [],
      late_alert_nights: [],
      severe_cold_nights: [],
      period_overlaps_late_window: false,
    },
    heat: { hot_days: 0, kernel_fill_hot_days: 0, period_overlaps_summer: false },
    chill: {
      season_from: "2025-11-01",
      through: "2026-02-28",
      hours: null,
      portions: null,
      hours_normal: null,
      portions_normal: null,
      hours_ratio_pct: null,
      portions_ratio_pct: null,
      season_complete: false,
      coverage: 0,
    },
    gdd: { from: null, value: null },
    water: { et0_mm: null, deficit_mm: null },
    bloom: { rainy_days: 0 },
  };
  const out = { ...base } as Record<string, unknown>;
  for (const [k, v] of Object.entries(over)) {
    const b = (base as unknown as Record<string, unknown>)[k];
    out[k] =
      v && typeof v === "object" && !Array.isArray(v) && b && typeof b === "object"
        ? { ...(b as object), ...(v as object) }
        : v;
  }
  return out as unknown as WeatherSummary;
}
