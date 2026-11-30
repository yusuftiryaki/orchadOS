import { istanbulDay } from "@/lib/services/format";
import { addDays } from "./dates";
import type { WeatherPeriod } from "./types";

// The period of a visit's weather box (docs/veri-modeli.md "Hava verisi
// (İP19)", "Gösterim"): from the previous published visit's day to this
// visit's day; without a previous visit the first_visit_days days ending on
// the visit day. The period starts on the day after the previous visit, so
// that its day count (both ends included) is the difference of the two visit
// days, as in docs/metodoloji.md 9.1 ("27 Mart – 29 Nisan (33 gün)"; the box
// title shows the previous visit's day).

// first_visit_days of weather-v1. The period is needed before the summary
// (which carries the params) is read; loadVisitWeather reads the summary
// again when the params say otherwise.
export const DEFAULT_FIRST_VISIT_DAYS = 90;

// A visit's day in Turkey: coalesce((started_at at time zone
// 'Europe/Istanbul')::date, planned_date). Takes the visit time as the
// portal and the expert panel hold it (sessionTime: started_at, else the
// planned day, as YYYY-MM-DD or its UTC midnight).
export function visitDay(time: string): string {
  return istanbulDay(time);
}

export function weatherPeriod(
  day: string,
  previousDay: string | null,
  firstVisitDays: number = DEFAULT_FIRST_VISIT_DAYS,
): WeatherPeriod {
  if (previousDay === null || previousDay >= day) {
    // A previous visit on the same day (never planned: visits are three weeks
    // apart) is treated like none.
    return { from: addDays(day, -(firstVisitDays - 1)), to: day };
  }
  return { from: addDays(previousDay, 1), to: day };
}
