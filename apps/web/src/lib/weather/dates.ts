import type { WeatherPeriod, WeatherWindow } from "./types";

// Calendar-day arithmetic on YYYY-MM-DD strings (UTC midnight; no time zone
// involved) and yearly windows {from: "MM-DD", to: "MM-DD"}. A window whose
// `from` comes after its `to` wraps the new year (e.g. 11-01 to 03-14).

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

function toUtc(day: string): number {
  const m = DAY_RE.exec(day);
  if (!m) throw new Error(`not a YYYY-MM-DD day: ${day}`);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function fromUtc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(day: string, n: number): string {
  return fromUtc(toUtc(day) + n * MS_PER_DAY);
}

// Days from a to b (b − a); 0 for the same day.
export function daysBetween(a: string, b: string): number {
  return Math.round((toUtc(b) - toUtc(a)) / MS_PER_DAY);
}

// Number of days of a period, both ends included.
export function periodDays(period: WeatherPeriod): number {
  return daysBetween(period.from, period.to) + 1;
}

export function monthDay(day: string): string {
  return day.slice(5, 10);
}

export function yearOf(day: string): number {
  return Number(day.slice(0, 4));
}

export function inWindow(day: string, window: WeatherWindow): boolean {
  const md = monthDay(day);
  return window.from <= window.to
    ? md >= window.from && md <= window.to
    : md >= window.from || md <= window.to;
}

// The date with month-day `md` in `year`; 02-29 falls back to 02-28 in a
// common year.
function dateIn(year: number, md: string): string {
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return `${year}-${md === "02-29" && !leap ? "02-28" : md}`;
}

// The parts of a period inside a yearly window, oldest first.
export function windowSegments(period: WeatherPeriod, window: WeatherWindow): WeatherPeriod[] {
  const out: WeatherPeriod[] = [];
  const wraps = window.from > window.to;
  for (let y = yearOf(period.from) - 1; y <= yearOf(period.to); y++) {
    const from = dateIn(y, window.from);
    const to = dateIn(wraps ? y + 1 : y, window.to);
    const a = from > period.from ? from : period.from;
    const b = to < period.to ? to : period.to;
    if (a <= b) out.push({ from: a, to: b });
  }
  return out;
}

export function overlapsWindow(period: WeatherPeriod, window: WeatherWindow): boolean {
  return windowSegments(period, window).length > 0;
}
