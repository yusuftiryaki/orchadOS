import { MONTHS } from "@/lib/weather/format";

// Local time of the replay (docs/gecmisi-canlandirma.md): every hour is shown
// in Europe/Istanbul time, UTC+3 all year (no daylight saving since 2016), and
// labelled so. Instants are UTC milliseconds; local values are plain strings
// ("YYYY-MM-DD", "YYYY-MM-DDTHH:mm"), never Date objects in the browser's own
// time zone.

export const LOCAL_OFFSET_HOURS = 3;
export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;
const OFFSET_MS = LOCAL_OFFSET_HOURS * HOUR_MS;

const pad = (n: number) => String(n).padStart(2, "0");

export interface LocalParts {
  year: number;
  // 1–12.
  month: number;
  day: number;
  hour: number;
  minute: number;
  // "YYYY-MM-DD".
  date: string;
  // "YYYY-MM-DDTHH:mm" (an <input type="datetime-local"> value).
  input: string;
}

export function localParts(utcMs: number): LocalParts {
  const d = new Date(utcMs + OFFSET_MS);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  const hour = d.getUTCHours();
  const minute = d.getUTCMinutes();
  const date = `${year}-${pad(month)}-${pad(day)}`;
  return { year, month, day, hour, minute, date, input: `${date}T${pad(hour)}:${pad(minute)}` };
}

const LOCAL = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/;

// UTC milliseconds of a local "YYYY-MM-DD" (midnight) or "YYYY-MM-DDTHH:mm";
// null when the text is not one.
export function localToUtcMs(local: string): number | null {
  const m = LOCAL.exec(local.trim());
  if (!m) return null;
  const [, y, mo, d, h = "0", mi = "0"] = m;
  const ms = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi));
  const back = new Date(ms);
  if (back.getUTCMonth() !== Number(mo) - 1 || back.getUTCDate() !== Number(d)) return null;
  return ms - OFFSET_MS;
}

// The start of the local hour holding `utcMs`.
export function floorHour(utcMs: number): number {
  return Math.floor(utcMs / HOUR_MS) * HOUR_MS;
}

// "4 Nisan 2025".
export function formatLocalDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return `${d} ${MONTHS[m! - 1]} ${y}`;
}

// "4 Nisan 2025 05:00".
export function formatLocalHour(utcMs: number): string {
  const p = localParts(utcMs);
  return `${formatLocalDate(p.date)} ${pad(p.hour)}:${pad(p.minute)}`;
}

// "05:00".
export function formatClock(utcMs: number): string {
  const p = localParts(utcMs);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

// "YYYY-MM-DD" plus `days`.
export function addLocalDays(date: string, days: number): string {
  const ms = localToUtcMs(date);
  if (ms === null) throw new Error(`not a date: ${date}`);
  return localParts(ms + days * DAY_MS).date;
}
