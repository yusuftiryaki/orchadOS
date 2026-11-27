// Shapes of the weather readers (docs/veri-modeli.md "Hava verisi (İP19)").
// parcel_weather_summary returns jsonb; these types follow its keys. Sums are
// unrounded; rounding belongs to the display (box.ts).

// A yearly window, both ends inclusive, within one calendar year.
export interface WeatherWindow {
  from: string; // MM-DD
  to: string; // MM-DD
}

export interface WeatherBand {
  low_pct: number;
  high_pct: number;
}

// private.weather_params('weather-v1'), returned as summary.params.
export interface WeatherParams {
  version: string;
  chill_hours_min_c: number;
  chill_hours_max_c: number;
  chill_model_primary: string;
  chill_start: string; // MM-DD
  chill_end_before: string; // MM-DD; the season ends the day before
  chill_reference_kerman_cp: { min: number; max: number };
  hot_day_tmax_c: number;
  kernel_fill_window: WeatherWindow;
  summer_window: WeatherWindow;
  frost_day_tmin_c: number;
  late_frost_window: WeatherWindow;
  late_frost_alert_tmin_c: number;
  severe_cold_tmin_c: number;
  gdd_base_c: number;
  gdd_start: string; // MM-DD
  water_year_start: string; // MM-DD
  // Visits in the first this many days of a water year show the ended one.
  water_year_min_days: number;
  bloom_window: WeatherWindow;
  bloom_rainy_day_mm: number;
  normal_period: string;
  precip_normal_band: WeatherBand;
  chill_normal_band: WeatherBand;
  coverage_min: number; // 0-1
  first_visit_days: number;
  elevation_note_m: number;
  max_daily_days: number;
  source_priority: string[];
}

export interface WeatherNight {
  day: string; // YYYY-MM-DD
  t_min_c: number;
}

export type WeatherSource = "era5_land" | "synthetic";

export interface WeatherSummary {
  version: string;
  params: WeatherParams;
  // Null: the parcel has no weather data as of p_as_of.
  source: WeatherSource | string | null;
  cell: { id: string; distance_m: number | null; elevation_diff_m: number | null } | null;
  period: { from: string; to: string; days: number };
  coverage: { days_with_data: number; ratio: number; preliminary_days: number };
  precip: {
    total_mm: number | null;
    water_year_from: string;
    water_year_mm: number | null;
    water_year_normal_mm: number | null;
    water_year_ratio_pct: number | null;
    water_year_coverage: number;
  };
  temp: {
    min_c: number | null;
    min_day: string | null;
    max_c: number | null;
    max_day: string | null;
  };
  frost: {
    nights: number;
    winter_nights: number;
    late_nights: WeatherNight[];
    late_alert_nights: WeatherNight[];
    severe_cold_nights: WeatherNight[];
    period_overlaps_late_window: boolean;
  };
  heat: { hot_days: number; kernel_fill_hot_days: number; period_overlaps_summer: boolean };
  chill: {
    season_from: string;
    through: string;
    hours: number | null;
    portions: number | null;
    hours_normal: number | null;
    portions_normal: number | null;
    hours_ratio_pct: number | null;
    portions_ratio_pct: number | null;
    season_complete: boolean;
    coverage: number;
  };
  gdd: { from: string | null; value: number | null };
  water: { et0_mm: number | null; deficit_mm: number | null };
  bloom: { rainy_days: number };
}

// One row of parcel_weather_daily (the expert chart).
export interface WeatherDay {
  day: string;
  t_min_c: number;
  t_max_c: number;
  t_mean_c: number;
  precip_mm: number;
  et0_mm: number | null;
  chill_hours: number | null;
  chill_portions: number | null;
  status: string;
}

// The period of a visit's weather box, both ends inclusive (YYYY-MM-DD).
export interface WeatherPeriod {
  from: string;
  to: string;
}
