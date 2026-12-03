// Minutes and local days as integers (no host time zone): Turkey is UTC+3 all
// year, as in ../workability/time.ts.
//
// - a minute is whole minutes since the epoch, UTC
// - a day is a local (Istanbul) calendar day since 1970-01-01

export const MINUTE_MS = 60_000;
export const UTC_OFFSET_MIN = 180;
export const DAY_MIN = 1440;

export function toMin(iso: string): number {
  return Math.floor(Date.parse(iso) / MINUTE_MS);
}

export function isoOf(min: number): string {
  return new Date(min * MINUTE_MS).toISOString();
}

export function dayOfMin(min: number): number {
  return Math.floor((min + UTC_OFFSET_MIN) / DAY_MIN);
}

// The minute at 00:00 local of a day.
export function dayStartMin(day: number): number {
  return day * DAY_MIN - UTC_OFFSET_MIN;
}

export function dayString(day: number): string {
  return new Date(day * DAY_MIN * MINUTE_MS).toISOString().slice(0, 10);
}

export function parseDay(day: string): number {
  return Math.round(Date.parse(`${day}T00:00:00Z`) / (DAY_MIN * MINUTE_MS));
}

// Local minute of the day, 0..1439.
export function localMinute(min: number): number {
  return min - dayStartMin(dayOfMin(min));
}
