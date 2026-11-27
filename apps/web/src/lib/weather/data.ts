import type { Season } from "@/lib/expert/season";
import type { Client } from "@/lib/supabase/types";
import {
  endedWaterYear,
  lateWindowMinimum,
  lateWindowRange,
  weatherBoxLines,
  type EndedWaterYear,
  type WeatherBox,
} from "./box";
import { addDays } from "./dates";
import { DEFAULT_FIRST_VISIT_DAYS, visitDay, weatherPeriod } from "./period";
import type { WeatherDay, WeatherNight, WeatherPeriod, WeatherSummary } from "./types";

// Reads of the weather readers (parcel_weather_summary, parcel_weather_daily)
// as the signed-in user: owners, viewers, org staff and the demo visitor of a
// parcel may read; anyone else gets forbidden (thrown like any other error).
// p_as_of: the published visit's published_at, so that rows fetched after the
// report went out do not change it; null (now) for an unpublished visit.

// Visit kinds whose days bound the period: the visits with a report card
// (lib/expert/review.ts REVIEW_KINDS); inventory and service sessions are not
// "visits between" here.
export const WEATHER_VISIT_KINDS = ["periodic_scan", "verification"] as const;

export async function loadWeatherSummary(
  supabase: Client,
  parcelId: string,
  period: WeatherPeriod,
  asOf: string | null,
): Promise<WeatherSummary> {
  const { data, error } = await supabase.rpc("parcel_weather_summary", {
    p_parcel_id: parcelId,
    p_from: period.from,
    p_to: period.to,
    ...(asOf ? { p_as_of: asOf } : {}),
  });
  if (error) throw error;
  return data as unknown as WeatherSummary;
}

export async function loadWeatherDaily(
  supabase: Client,
  parcelId: string,
  period: WeatherPeriod,
  asOf: string | null,
): Promise<WeatherDay[]> {
  const { data, error } = await supabase.rpc("parcel_weather_daily", {
    p_parcel_id: parcelId,
    p_from: period.from,
    p_to: period.to,
    ...(asOf ? { p_as_of: asOf } : {}),
  });
  if (error) throw error;
  return (data ?? []) as WeatherDay[];
}

export interface VisitWeather {
  period: WeatherPeriod;
  asOf: string | null;
  summary: WeatherSummary;
  // The owner's box; null when the parcel has no weather data.
  box: WeatherBox | null;
}

export interface VisitWeatherRequest {
  parcelId: string;
  // Visit times as sessionTime gives them (started_at, else the planned day).
  visitTime: string;
  previousTime: string | null;
  // published_at of a published visit; null otherwise.
  asOf: string | null;
  season: Season | null;
}

// The summary and box of one visit's weather period.
export async function loadVisitWeather(
  supabase: Client,
  req: VisitWeatherRequest,
): Promise<VisitWeather> {
  const day = visitDay(req.visitTime);
  const previous = req.previousTime ? visitDay(req.previousTime) : null;
  let period = weatherPeriod(day, previous);
  let summary = await loadWeatherSummary(supabase, req.parcelId, period, req.asOf);
  // The first visit's period length comes from the params.
  const firstDays = summary.params.first_visit_days;
  const first = previous === null || previous >= day;
  if (first && firstDays !== DEFAULT_FIRST_VISIT_DAYS) {
    period = weatherPeriod(day, previous, firstDays);
    summary = await loadWeatherSummary(supabase, req.parcelId, period, req.asOf);
  }

  // A frost-free late window: its coldest night from the daily rows (the
  // summary lists only the nights at or below the alert threshold).
  let lateWindowMin: WeatherNight | null = null;
  if (
    summary.source &&
    summary.frost.period_overlaps_late_window &&
    summary.frost.late_nights.length === 0 &&
    summary.frost.late_alert_nights.length === 0
  ) {
    const range = lateWindowRange(summary.period, summary.params);
    if (range) {
      const days = await loadWeatherDaily(supabase, req.parcelId, range, req.asOf);
      lateWindowMin = lateWindowMinimum(days, summary.params);
    }
  }

  // A visit in the first days of a water year shows the ended one: a second
  // summary over it, as of the same moment (docs/uzman-ajan-onerileri.md 8.10).
  let ended: EndedWaterYear | null = null;
  const endedRange = summary.source ? endedWaterYear(summary) : null;
  if (endedRange) {
    const year = await loadWeatherSummary(supabase, req.parcelId, endedRange, req.asOf);
    ended = {
      ...endedRange,
      mm: year.precip.water_year_mm,
      ratioPct: year.precip.water_year_ratio_pct,
      coverage: year.precip.water_year_coverage,
    };
  }

  return {
    period,
    asOf: req.asOf,
    summary,
    box: weatherBoxLines(summary, { season: req.season, lateWindowMin, endedWaterYear: ended }),
  };
}

// The daily rows of the expert chart: the period, at most max_daily_days (the
// newest ones). `truncated` when the period is longer.
export async function loadWeatherChart(
  supabase: Client,
  parcelId: string,
  summary: WeatherSummary,
  asOf: string | null,
): Promise<{ days: WeatherDay[]; range: WeatherPeriod; truncated: boolean }> {
  const max = summary.params.max_daily_days;
  const earliest = addDays(summary.period.to, -(max - 1));
  const truncated = summary.period.from < earliest;
  const range = { from: truncated ? earliest : summary.period.from, to: summary.period.to };
  const days = summary.source ? await loadWeatherDaily(supabase, parcelId, range, asOf) : [];
  return { days, range, truncated };
}

export interface ExpertWeather {
  visit: VisitWeather;
  chart: { days: WeatherDay[]; range: WeatherPeriod; truncated: boolean };
  // There is a previous published visit (the day before the period).
  hasPrevious: boolean;
}

// The expert panel: the visit's summary and box, and the chart's daily rows.
export async function loadExpertWeather(
  supabase: Client,
  req: VisitWeatherRequest,
): Promise<ExpertWeather> {
  const visit = await loadVisitWeather(supabase, req);
  const chart = await loadWeatherChart(supabase, req.parcelId, visit.summary, req.asOf);
  const hasPrevious =
    req.previousTime !== null && visitDay(req.previousTime) < visitDay(req.visitTime);
  return { visit, chart, hasPrevious };
}
