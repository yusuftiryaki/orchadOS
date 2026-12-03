import { addLocalDays, DAY_MS, floorHour, HOUR_MS, localToUtcMs } from "./time";

// The replay's time line (docs/gecmisi-canlandirma.md): a range of at most
// seven days, one slot per hour from `from` to `to` (inclusive, UTC ms on the
// hour), each holding the valid hourly row of public.parcel_weather_hourly or
// null where the cell has none. Independent of the map, so the 3D world can
// replay the same frames later.

export const MAX_RANGE_HOURS = 168;
// Playback speeds: hours per second.
export const SPEEDS = [1, 3] as const;
export type Speed = (typeof SPEEDS)[number];

export interface ReplayHour {
  hourUtc: number;
  tC: number;
  dewpointC: number | null;
  // Rain of the hour ending at hourUtc.
  precipMm: number | null;
  windU: number | null;
  windV: number | null;
  status: "preliminary" | "final";
}

export interface Timeline {
  from: number;
  to: number;
  hours: (ReplayHour | null)[];
  // "era5_land" | "synthetic"; null without data.
  source: string | null;
  preliminary: boolean;
}

// A row of parcel_weather_hourly.
export interface HourlyRow {
  hour_utc: string;
  t_c: number;
  dewpoint_c: number | null;
  precip_mm: number | null;
  wind_u_ms: number | null;
  wind_v_ms: number | null;
  status: string;
  source: string;
  dataset: string;
}

export interface ReplayRange {
  from: number;
  to: number;
}

// Hours from `from` to `to`, both on the hour: the slots minus one.
export function rangeHours(r: ReplayRange): number {
  return Math.round((r.to - r.from) / HOUR_MS);
}

// Both ends on the hour, `from` first, at most MAX_RANGE_HOURS apart (the end
// moves); null when an end is not a number.
export function clampRange(from: number, to: number): ReplayRange | null {
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
  const a = floorHour(Math.min(from, to));
  let b = floorHour(Math.max(from, to));
  if (b - a > MAX_RANGE_HOURS * HOUR_MS) b = a + MAX_RANGE_HOURS * HOUR_MS;
  if (b === a) b = a + HOUR_MS;
  return { from: a, to: b };
}

export function buildTimeline(rows: readonly HourlyRow[], range: ReplayRange): Timeline {
  const n = rangeHours(range) + 1;
  const hours: (ReplayHour | null)[] = Array.from({ length: n }, () => null);
  let source: string | null = null;
  let preliminary = false;
  for (const r of rows) {
    const ms = Date.parse(r.hour_utc);
    const i = Math.round((ms - range.from) / HOUR_MS);
    if (!(i >= 0 && i < n) || typeof r.t_c !== "number") continue;
    source ??= r.source;
    const status = r.status === "preliminary" ? "preliminary" : "final";
    if (status === "preliminary") preliminary = true;
    hours[i] = {
      hourUtc: range.from + i * HOUR_MS,
      tC: r.t_c,
      dewpointC: r.dewpoint_c ?? null,
      precipMm: r.precip_mm ?? null,
      windU: r.wind_u_ms ?? null,
      windV: r.wind_v_ms ?? null,
      status,
    };
  }
  return { from: range.from, to: range.to, hours, source, preliminary };
}

export function hasData(t: Timeline | null): boolean {
  return Boolean(t && t.hours.some((h) => h !== null));
}

export function hourAt(t: Timeline, index: number): number {
  return t.from + index * HOUR_MS;
}

// The scrubber's keys: ← → one hour, with Shift one day, Home and End the
// ends. Null for any other key.
export function keyStep(index: number, count: number, key: string, shift: boolean): number | null {
  const step = shift ? 24 : 1;
  let next: number;
  switch (key) {
    case "ArrowLeft":
    case "ArrowDown":
      next = index - step;
      break;
    case "ArrowRight":
    case "ArrowUp":
      next = index + step;
      break;
    case "Home":
      next = 0;
      break;
    case "End":
      next = count - 1;
      break;
    default:
      return null;
  }
  return Math.min(count - 1, Math.max(0, next));
}

// A row of public.parcel_weather_events.
export type EventKind = "late_frost" | "downpour" | "hot";
export interface WeatherEvent {
  kind: EventKind;
  firstDay: string;
  lastDay: string;
  peakValue: number;
  peakHourUtc: number;
}

// The range a suggestion opens: the frost nights from 18:00 the evening
// before to noon after, the rain days whole (with the rain of the hour ending
// at midnight), the hot days from 06:00 to 22:00. Longer runs keep the peak
// within the seven days.
export function eventRange(e: WeatherEvent): ReplayRange {
  const at = (day: string, hour: number) => localToUtcMs(day)! + hour * HOUR_MS;
  let from: number;
  let to: number;
  switch (e.kind) {
    case "late_frost":
      from = at(addLocalDays(e.firstDay, -1), 18);
      to = at(e.lastDay, 12);
      break;
    case "downpour":
      from = at(e.firstDay, 0);
      to = at(e.lastDay, 0) + DAY_MS;
      break;
    case "hot":
      from = at(e.firstDay, 6);
      to = at(e.lastDay, 22);
      break;
  }
  const max = MAX_RANGE_HOURS * HOUR_MS;
  if (to - from > max) {
    from = Math.max(from, Math.min(e.peakHourUtc - max / 2, to - max));
    to = from + max;
  }
  return { from, to };
}

// The slot nearest an instant (the peak of a suggestion).
export function indexOf(t: ReplayRange, utcMs: number): number {
  const n = rangeHours(t) + 1;
  return Math.min(n - 1, Math.max(0, Math.round((utcMs - t.from) / HOUR_MS)));
}
