import type { Client } from "@/lib/supabase/types";
import { assessDays, mudClassOf } from "./engine";
import { WORKABILITY_VERSION, WORKABILITY_VERSION_V2, WORKABILITY_VERSION_V3 } from "./params";
import { parseWorkForecast, type ParcelForecast } from "./schema";
import type { Activity, DayAssessment, MudClass } from "./types";

// The work_forecast reader (docs/calisma-takvimi.md §3) as the signed-in staff
// user. Never throws and never waits long: without a forecast the screens say
// "Tahmin yok" and planning goes on.

export const FORECAST_TIMEOUT_MS = 4_000;
// work_forecast takes at most 500 parcels.
export const FORECAST_MAX_PARCELS = 500;

async function readChunk(
  supabase: Client,
  ids: string[],
  asOf: string | undefined,
): Promise<Map<string, ParcelForecast> | null> {
  try {
    const { data, error } = await supabase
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
  // The rule set of the days.
  version: string;
}

// The robot activities are assessed with workability-v3 (robots 07:00-24:00,
// docs/uzman-ajan-onerileri.md §14); scan stays workability-v1.
export function versionOf(activity: Activity, v3 = true): string {
  if (activity === "scan") return WORKABILITY_VERSION;
  if (v3) return WORKABILITY_VERSION_V3;
  return activity === "mowing" ? WORKABILITY_VERSION : WORKABILITY_VERSION_V2;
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
  const robot = activity !== "scan";
  const assess = (cls: MudClass) =>
    assessDays({
      activity,
      mudClass: cls,
      now: asOf,
      lat,
      lon,
      cell,
      ...(robot ? { version: WORKABILITY_VERSION_V3, flags: forecast.flags } : {}),
    });
  return {
    activity,
    mudClass,
    days: assess(mudClass),
    walkDays: activity === "scan" && platform === null ? assess("walk") : null,
    source: cell.source,
    issuedAt: cell.issued_at,
    version: versionOf(activity),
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
