import { dayOfHour, dayStart, toHour } from "@/lib/workability/time";
import type { ForecastStep } from "@/lib/workability/types";
import { recordForecast } from "./local-db";
import { iso, makeCell, type Values } from "./workability-forecast";

// Synthetic forecast runs of one cell in the local database, written the way
// the Edge Function does (record_weather_forecast, service role), for the
// integration and browser tests. Remove them with purgeForecast().

// Far from the seed garden and from each other's cell.
export const DRY_CELL = { lat: 37.3, lon: 37.1 };
export const WET_CELL = { lat: 37.4, lon: 37.2 };

// Mild and dry enough for both activities in every month; rain that makes any
// day unsuitable.
export const FAIR: Values = { t: 18, rh: 60, w: 2, p: 0 };
export const RAINY: Values = { t: 15, rh: 95, w: 3, p: 5 };

export interface RunOptions {
  now: string;
  values: Values;
  issuedHoursAgo?: number;
  fetchedHoursAgo?: number;
}

async function record(
  cell: { lat: number; lon: number },
  issued: number,
  fetched: number,
  steps: ForecastStep[],
) {
  await recordForecast({
    source: "synthetic",
    grid_lat: cell.lat,
    grid_lon: cell.lon,
    status: "ok",
    http_status: 200,
    issued_at: iso(issued),
    fetched_at: iso(fetched),
    elevation_m: 820,
    method_version: "test",
    steps,
  });
}

// A dry run of 31 days ago, all six-hourly: the last 30 days' rain (0 mm) and
// the recent hours come from it.
export async function recordDryPast(cell: { lat: number; lon: number }, now: string) {
  const today = dayOfHour(toHour(now));
  const first = dayStart(today - 30) - 3; // on the 00/06/12/18 UTC grid
  const steps = Array.from({ length: 130 }, (_, i) => ({
    at: iso(first + i * 6),
    h: 6 as const,
    ...FAIR,
  }));
  await record(cell, first - 1, first, steps);
}

// The run of now: 60 hours hourly, then six-hourly to day 9.
export async function recordRun(cell: { lat: number; lon: number }, o: RunOptions) {
  const now = toHour(o.now);
  await record(
    cell,
    now - (o.issuedHoursAgo ?? 2),
    now - (o.fetchedHoursAgo ?? 1),
    makeCell({ now: o.now, base: o.values }).steps,
  );
}
