// workability-v2, 11.4: the hourly check when a spraying job goes out (the
// day's verdict was given at planning; the hours of the job and after it are
// looked at again at dispatch). Pure; hours are whole hours since the epoch.

import { PARAMS } from "./params.ts";
import { Series } from "./series.ts";
import { dayOfHour, toHour } from "./time.ts";
import type { CellForecast } from "./types.ts";

// Why a job is held: no usable forecast (G1), wind (G2), rain during the job
// (G3), rain after it (G4), wet leaves (G6).
export type DispatchHold =
  "forecast_missing" | "wind" | "rain" | "rain_after" | "wet_vegetation";

export interface DispatchCheck {
  ok: boolean;
  holds: DispatchHold[];
  // Rain after the job between the risky and the blocked amount (sent, noted).
  notes: "rain_after"[];
}

export function sprayDispatchCheck(
  cell: CellForecast | null,
  now: string,
  start: string,
  end: string,
): DispatchCheck {
  const D = PARAMS.dispatch;
  const holds = new Set<DispatchHold>();
  const notes: "rain_after"[] = [];
  const nowH = toHour(now);
  const from = Math.floor(toHour(start));
  const to = Math.max(from + 1, Math.ceil(toHour(end)));
  if (
    !cell ||
    cell.steps.length === 0 ||
    !cell.issued_at ||
    nowH - toHour(cell.issued_at) > D.maxAgeHours
  )
    return { ok: false, holds: ["forecast_missing"], notes };
  const series = new Series(
    { ...cell, recent: cell.recent ?? [], rain: cell.rain ?? [] },
    dayOfHour(nowH),
  );
  const winds: number[] = [];
  for (let h = from; h < to; h++) {
    const data = series.hour(h);
    if (!data) {
      holds.add("forecast_missing");
      continue;
    }
    winds.push(data.w);
    const p = series.rainBetween(h, h + 1);
    if (p.mm >= D.rainMm) holds.add("rain");
  }
  if (winds.length > 0) {
    const strong = winds.filter((w) => w >= D.firstHourWindMs).length;
    if (
      winds.some((w) => w >= D.windMs) ||
      winds[0] >= D.firstHourWindMs ||
      strong * 2 > winds.length
    )
      holds.add("wind");
  }
  const after = series.rainBetween(to, to + D.afterHours);
  if (!after.complete) holds.add("forecast_missing");
  else if (after.mm >= PARAMS.rainfast.blockedMm) holds.add("rain_after");
  else if (after.mm >= PARAMS.rainfast.riskyMm) notes.push("rain_after");
  const nowHour = Math.floor(nowH);
  const before = series.rainBetween(nowHour - D.wetHours, nowHour);
  const current = series.hour(nowHour) ?? series.hour(from);
  if (before.mm >= D.wetMm || (current !== null && current.rh >= D.wetRh))
    holds.add("wet_vegetation");
  const order: DispatchHold[] = [
    "forecast_missing",
    "wind",
    "rain",
    "rain_after",
    "wet_vegetation",
  ];
  const list = order.filter((h) => holds.has(h));
  return { ok: list.length === 0, holds: list, notes };
}
