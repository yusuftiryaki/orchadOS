// The Edge Functions use supabase/functions/_shared/workability/time.ts; this
// copy stays a real module because the Playwright fixtures cannot load
// files under supabase/ (no ESM package there). time.test.ts keeps the two
// identical.
// Hours and local days as integers, so that nothing depends on the host's time
// zone or its time zone data. Turkey is UTC+3 all year (since 2016).
//
// - an hour is whole hours since the epoch, UTC
// - a day is local (Istanbul) calendar days since 1970-01-01

export const HOUR_MS = 3_600_000;
export const UTC_OFFSET_HOURS = 3;

export function toHour(iso: string): number {
  return Date.parse(iso) / HOUR_MS;
}

export function dayOfHour(hour: number): number {
  return Math.floor((hour + UTC_OFFSET_HOURS) / 24);
}

// The hour at the start (00:00 local) of a day.
export function dayStart(day: number): number {
  return day * 24 - UTC_OFFSET_HOURS;
}

// 0-23 for a whole hour.
export function localHour(hour: number): number {
  return (((hour + UTC_OFFSET_HOURS) % 24) + 24) % 24;
}

export function dayString(day: number): string {
  return new Date(day * 24 * HOUR_MS).toISOString().slice(0, 10);
}

export function parseDay(day: string): number {
  return Date.parse(`${day}T00:00:00Z`) / (24 * HOUR_MS);
}

// 1-12.
export function monthOf(day: number): number {
  return new Date(day * 24 * HOUR_MS).getUTCMonth() + 1;
}

// Sums of decimal inputs (0.1 + 0.2) and pro rata shares (p/6) must not miss a
// threshold by a float's last digit.
export function exact(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}
