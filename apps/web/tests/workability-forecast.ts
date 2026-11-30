import { dayOfHour, dayStart, dayString, HOUR_MS, localHour, toHour } from "@/lib/workability/time";
import type { CellForecast, ForecastStep, RainDay, RecentHour } from "@/lib/workability/types";

// Synthetic forecast cells shaped like work_forecast's (docs/calisma-takvimi.md
// §3) for the unit tests of lib/workability: dry and mild unless told
// otherwise. Steps start at the current hour: hourly for `hourlyHours`, then
// six-hourly on MET Norway's grid (03, 09, 15, 21 local).

// Gaziantep.
export const PLACE = { lat: 37.07, lon: 37.38 };

export type Values = Omit<ForecastStep, "at" | "h">;

// Where a step or hour is: its local day as days from today, its local hour.
export interface Slot {
  offset: number;
  hour: number;
  h: 1 | 6;
}

export interface CellOptions {
  now: string;
  base?: Partial<Values>;
  at?: (slot: Slot) => Partial<Values> | undefined;
  hourlyHours?: number;
  // Last local day covered (to 03:00 of the next).
  lastOffset?: number;
  issuedHoursAgo?: number;
  // Rain of a past day (offset −1…−30); null: the day is missing.
  rain?: (offset: number) => number | null;
  meanC?: (offset: number) => number | null;
  // Recent hours (the 48 before now); null: none at all.
  recent?: ((slot: Slot) => Partial<RecentHour>) | null;
}

export const iso = (hour: number) => new Date(hour * HOUR_MS).toISOString();

const MILD: Values = { t: 18, rh: 50, w: 2, p: 0 };

export function makeCell(o: CellOptions): CellForecast {
  const nowHour = Math.floor(toHour(o.now));
  const today = dayOfHour(nowHour);
  const slot = (hour: number, h: 1 | 6): Slot => ({
    offset: dayOfHour(hour) - today,
    hour: localHour(hour),
    h,
  });
  const values = (hour: number, h: 1 | 6) => ({ ...MILD, ...o.base, ...o.at?.(slot(hour, h)) });

  const steps: ForecastStep[] = [];
  let hour = nowHour;
  const hourlyEnd = nowHour + (o.hourlyHours ?? 60);
  const end = dayStart(today + (o.lastOffset ?? 9) + 1);
  while (hour < end && (hour < hourlyEnd || hour % 6 !== 0)) {
    steps.push({ at: iso(hour), h: 1, ...values(hour, 1) });
    hour += 1;
  }
  for (; hour < end; hour += 6) steps.push({ at: iso(hour), h: 6, ...values(hour, 6) });

  const recent: RecentHour[] = [];
  if (o.recent !== null)
    for (let h = nowHour - 48; h < nowHour; h++) {
      const { t, rh, p } = MILD;
      recent.push({ at: iso(h), t, rh, p, ...o.recent?.(slot(h, 1)) });
    }

  const rain: RainDay[] = [];
  for (let offset = -30; offset < 0; offset++) {
    const p = o.rain ? o.rain(offset) : 0;
    if (p === null) continue;
    const t_mean = o.meanC ? o.meanC(offset) : 15;
    rain.push({ day: dayString(today + offset), p, t_mean, source: "era5_land" });
  }

  return {
    source: "met_norway",
    issued_at: iso(toHour(o.now) - (o.issuedHoursAgo ?? 2)),
    fetched_at: o.now,
    elevation_m: 826,
    steps,
    recent,
    rain,
  };
}
