// workability-v3: hour slots of the robot activities for the fleet planner
// (docs/superpowers/specs/2026-12-06-calisma-saatleri-design.md §3,
// docs/uzman-ajan-onerileri.md 14.7). Pure: no Deno APIs.
//
// hourSlots(forecast, now, activity, parcels, opts?) returns
//
//   { [parcelId]: { [day: "YYYY-MM-DD", local]: { verdict, slots } } }
//
// - verdict: the workability-v3 day verdict ("suitable" | "risky" |
//   "unsuitable"), or null when the forecast does not cover the day's window
//   (the planner reads it as unknown). Today and the next nine days.
// - slots: [{ start, end, cls, codes }], ascending, not overlapping. start
//   and end are UTC ISO whole hours ("2026-12-06T04:00:00Z"; end exclusive);
//   cls "ok" or "risky"; codes: the reason codes (types.ts REASON_CODES) that
//   make the slot risky, empty for ok. An unsuitable or unknown day has none.
//   mowing and tillage are divisible (any slot of >= 1 h may take part of the
//   job). Spraying slots are given as the hours are, ok runs also when
//   shorter than ceil(D): a spraying job needs one ok run of >= ceil(D) hours
//   in a row (risky pass: ok and risky hours in a row), which the planner
//   checks per request. No spraying slot ends after 23:00 (aggregate.ts).
// - A parcel without a usable forecast or place is missing from the result.
//
// forecast: the work_forecast payload (private.work_forecast_payload; the
// planner claim carries the same). parcels: the parcels to assess, with the
// night flags (public.parcel_night_setting; also read from the payload's
// parcel entries when present) and the ids of the requests on them. D, the
// length of a spraying job in hours, is opts.sprayHours[requestId]; the day
// verdict of a parcel with several requests uses the longest D.

import { assessDays } from "./engine.ts";
import { WORKABILITY_VERSION_V3 } from "./params.ts";
import type { CellForecast, HourSlot, ParcelFlags, Verdict } from "./types.ts";

export type { HourSlot } from "./types.ts";
export type RobotActivity = "mowing" | "spraying" | "tillage";
export type DayVerdict = Verdict | null;

export interface DaySlots {
  verdict: DayVerdict;
  slots: HourSlot[];
}

export interface ForecastParcel {
  parcel_id: string;
  lat: number | null;
  lon: number | null;
  cell: string | null;
  night_spraying_blocked?: boolean | null;
  night_irrigated?: boolean | null;
}

export interface ForecastInput {
  parcels?: ForecastParcel[];
  cells?: Record<string, unknown>;
}

export interface ParcelFacts extends ParcelFlags {
  id: string;
  // The place, when not the forecast entry's.
  lat?: number | null;
  lon?: number | null;
  // Requests on the parcel (for opts.sprayHours).
  requestIds?: string[];
}

export function isCell(value: unknown): value is CellForecast {
  if (!value || typeof value !== "object") return false;
  const c = value as Partial<CellForecast>;
  return (
    Array.isArray(c.steps) &&
    (c.recent === undefined || c.recent === null || Array.isArray(c.recent)) &&
    (c.rain === undefined || c.rain === null || Array.isArray(c.rain))
  );
}

function sprayHoursOf(
  facts: ParcelFacts,
  sprayHours: Record<string, number> | undefined,
): number | undefined {
  const known = (facts.requestIds ?? [])
    .map((id) => sprayHours?.[id])
    .filter((d): d is number => typeof d === "number" && Number.isFinite(d) && d > 0);
  return known.length > 0 ? Math.max(...known) : undefined;
}

export function hourSlots(
  forecast: ForecastInput | undefined,
  now: string,
  activity: RobotActivity,
  parcels: ParcelFacts[],
  opts: { sprayHours?: Record<string, number> } = {},
): Record<string, Record<string, DaySlots>> {
  const out: Record<string, Record<string, DaySlots>> = {};
  for (const facts of parcels) {
    const entry = forecast?.parcels?.find((p) => p.parcel_id === facts.id);
    const raw = entry?.cell ? forecast?.cells?.[entry.cell] : undefined;
    const lat = facts.lat ?? entry?.lat ?? null;
    const lon = facts.lon ?? entry?.lon ?? null;
    if (!isCell(raw) || lat === null || lon === null) continue;
    const cell: CellForecast = { ...raw, recent: raw.recent ?? [], rain: raw.rain ?? [] };
    try {
      const days = assessDays({
        activity,
        mudClass: "wheeled",
        now,
        lat,
        lon,
        cell,
        version: WORKABILITY_VERSION_V3,
        flags: {
          nightSprayingBlocked: !!(facts.nightSprayingBlocked || entry?.night_spraying_blocked),
          nightIrrigated: !!(facts.nightIrrigated || entry?.night_irrigated),
        },
        sprayHours: activity === "spraying" ? sprayHoursOf(facts, opts.sprayHours) : undefined,
      });
      out[facts.id] = Object.fromEntries(
        days.map((d) => [d.day, { verdict: d.verdict, slots: d.slots ?? [] }]),
      );
    } catch {
      // A cell the engine cannot read: unknown for this parcel.
    }
  }
  return out;
}
