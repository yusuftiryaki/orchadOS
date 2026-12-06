import { workabilityText } from "@/lib/i18n/messages/workability";
import { MONTHS, trNumber } from "@/lib/weather/format";
import { PARAMS } from "./params";
import { HOUR_MS, localHour, monthOf, parseDay } from "./time";
import type { Activity, DayAssessment, HourSlot, Reason, Verdict } from "./types";

// Turkish texts of the engine's output.

const T = workabilityText;

const WEEKDAYS = ["Paz", "Pzt", "Sal", "Çar", "Per", "Cum", "Cmt"];

// "09.00".
export function hourLabel(hour: number): string {
  return `${String(hour).padStart(2, "0")}.00`;
}

// The ablative suffix of a whole hour read aloud ("10.00'dan", "13.00'ten").
const ABLATIVE = ["dan", "den", "den", "ten", "ten", "ten", "dan", "den", "den", "dan"];

export function hourAblative(hour: number): string {
  const suffix = hour === 20 ? "den" : ABLATIVE[hour % 10];
  return `${hourLabel(hour)}'${suffix}`;
}

export function reasonText({ code, values: v }: Reason): string {
  const num = (value: number | undefined, decimals = 0) =>
    value === undefined ? "" : trNumber(value, decimals);
  // Rain that is there never shows as 0,0.
  const mm = v.mm === undefined ? "" : trNumber(Math.max(v.mm, 0.1), 1);
  const hour = v.hour ?? null;
  return T.reason[code]({
    m: num(v.m, 1),
    threshold: num(v.threshold),
    mm,
    kmh: num(v.kmh),
    t: num(v.t),
    hour: hour === null ? null : hourLabel(hour),
    hourFrom: hour === null ? null : hourAblative(hour),
    ageHours: num(v.ageHours),
    dt: num(v.dt, 1),
    hours: num(v.hours),
  });
}

export function verdictText(verdict: Verdict | null): string {
  return verdict ? T.verdict[verdict] : T.noVerdict;
}

// "Pzt 30 Kas".
export function shortDay(day: string): string {
  const weekday = WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()];
  return `${weekday} ${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1].slice(0, 3)}`;
}

export function windowText(a: DayAssessment): string | null {
  return a.bestWindow ? `${hourLabel(a.bestWindow.from)}–${hourLabel(a.bestWindow.to)}` : null;
}

// Gün 6-9 is only a trend (9.7): shown faded.
export function isTrend(a: DayAssessment): boolean {
  return a.offset >= PARAMS.trendFromDay;
}

// 9.5: in June-October official bans on mowing are checked by hand.
export function needsBanCheck(activity: Activity, day: string): boolean {
  const months: readonly number[] = PARAMS.fire.curedMonths;
  return activity === "mowing" && months.includes(monthOf(parseDay(day)));
}

// workability-v3: an ISO whole hour as a local hour label; midnight at the
// end of a slot is "24.00".
export function isoHour(iso: string, end = false): string {
  const hour = localHour(Math.round(Date.parse(iso) / HOUR_MS));
  return hourLabel(end && hour === 0 ? 24 : hour);
}

// "16.47" from an ISO moment, local.
export function isoMinute(iso: string): string {
  const d = new Date(Date.parse(iso) + 3 * HOUR_MS);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getUTCHours())}.${pad(d.getUTCMinutes())}`;
}

// A slot reaches into the night when its last hour is a night hour (the
// hour's midpoint after sunset, as the engine counts it).
export function slotAtNight(slot: HourSlot, sunset: string | undefined): boolean {
  return sunset !== undefined && Date.parse(slot.end) - HOUR_MS / 2 > Date.parse(sunset);
}

// "07.00–12.00", "18.00–21.00 (riskli, gece)".
export function slotText(slot: HourSlot, sunset?: string): string {
  return T.slots.item(
    `${isoHour(slot.start)}–${isoHour(slot.end, true)}`,
    slot.cls === "risky",
    slotAtNight(slot, sunset),
  );
}

// All slots of a v3 day; null for v1 and v2 days and days without slots.
export function slotsText(a: DayAssessment): string | null {
  if (!a.slots || a.slots.length === 0) return null;
  return a.slots.map((s) => slotText(s, a.sunset)).join(", ");
}
