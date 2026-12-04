import { workabilityText } from "@/lib/i18n/messages/workability";
import { MONTHS, trNumber } from "@/lib/weather/format";
import { PARAMS } from "./params";
import { monthOf, parseDay } from "./time";
import type { Activity, DayAssessment, Reason, Verdict } from "./types";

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
