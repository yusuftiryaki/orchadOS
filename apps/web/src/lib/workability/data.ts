import type { Client } from "@/lib/supabase/types";
import { assessDays, mudClassOf } from "./engine";
import { parseWorkForecast, type ParcelForecast } from "./schema";
import type { Activity, DayAssessment, MudClass } from "./types";

// The work_forecast reader (docs/calisma-takvimi.md §3) as the signed-in staff
// user. Never throws and never waits long: without a forecast the screens say
// "Tahmin yok" and planning goes on.

export const FORECAST_TIMEOUT_MS = 4_000;
// work_forecast takes at most 500 parcels.
export const FORECAST_MAX_PARCELS = 500;

// The generated types get work_forecast with İP20-A's migration; then this
// wrapper becomes supabase.rpc("work_forecast", args).abortSignal(...).
interface WorkForecastRpc {
  rpc(
    fn: "work_forecast",
    args: { p_parcel_ids: string[]; p_as_of?: string },
  ): {
    abortSignal(signal: AbortSignal): PromiseLike<{
      data: unknown;
      error: { code?: string } | null;
    }>;
  };
}

async function readChunk(
  supabase: Client,
  ids: string[],
  asOf: string | undefined,
): Promise<Map<string, ParcelForecast> | null> {
  try {
    const { data, error } = await (supabase as unknown as WorkForecastRpc)
      .rpc("work_forecast", { p_parcel_ids: ids, ...(asOf ? { p_as_of: asOf } : {}) })
      .abortSignal(AbortSignal.timeout(FORECAST_TIMEOUT_MS));
    return error ? null : parseWorkForecast(data);
  } catch {
    return null;
  }
}

// Forecasts by parcel id. A parcel without one (or a failed read) is missing
// from the map.
export async function loadWorkForecast(
  supabase: Client,
  parcelIds: string[],
  asOf?: string,
): Promise<Map<string, ParcelForecast>> {
  const ids = [...new Set(parcelIds)];
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += FORECAST_MAX_PARCELS)
    chunks.push(ids.slice(i, i + FORECAST_MAX_PARCELS));
  const out = new Map<string, ParcelForecast>();
  for (const part of await Promise.all(chunks.map((c) => readChunk(supabase, c, asOf))))
    for (const [id, forecast] of part ?? []) out.set(id, forecast);
  return out;
}

// The days of one parcel and activity, ready for the screens (plain data).
export interface WorkDays {
  activity: Activity;
  mudClass: MudClass;
  days: DayAssessment[];
  // Scan without a chosen platform: the days on foot, beside the wheeled ones.
  walkDays: DayAssessment[] | null;
  source: string | null;
  issuedAt: string | null;
}

// `platform`: session.scan_platform of a scan; null when not chosen yet.
// Null: no forecast for the parcel at all.
export function workDays(
  forecast: ParcelForecast | undefined,
  activity: Activity,
  platform: string | null = null,
): WorkDays | null {
  if (!forecast?.cell || forecast.cell.steps.length === 0) return null;
  const { asOf, lat, lon, cell } = forecast;
  const mudClass = activity === "mowing" ? "wheeled" : mudClassOf(platform);
  const assess = (cls: MudClass) =>
    assessDays({ activity, mudClass: cls, now: asOf, lat, lon, cell });
  return {
    activity,
    mudClass,
    days: assess(mudClass),
    walkDays: activity === "scan" && platform === null ? assess("walk") : null,
    source: cell.source,
    issuedAt: cell.issued_at,
  };
}

export async function loadWorkDays(
  supabase: Client,
  parcelId: string,
  activity: Activity,
  platform: string | null = null,
): Promise<WorkDays | null> {
  const forecasts = await loadWorkForecast(supabase, [parcelId]);
  return workDays(forecasts.get(parcelId), activity, platform);
}
