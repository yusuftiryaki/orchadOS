import { PARAMS } from "./params.ts";
import { sunTimes } from "./sun.ts";
import { dayStart, monthOf } from "./time.ts";
import type { Activity, WindowKey } from "./types.ts";

// 9.2: the work windows of a day.

export interface WorkWindow {
  key: WindowKey;
  // Fractional hours since the epoch.
  start: number;
  end: number;
  // The hour slots [h, h + 1) whose midpoint is inside.
  hours: number[];
}

function workWindow(key: WindowKey, start: number, end: number): WorkWindow {
  const hours: number[] = [];
  for (let h = Math.floor(start); h < end; h++) {
    if (h + 0.5 >= start && h + 0.5 <= end) hours.push(h);
  }
  return { key, start, end, hours };
}

export function workWindows(
  activity: Activity,
  day: number,
  lat: number,
  lon: number,
): WorkWindow[] {
  const W = PARAMS.windows;
  const { sunrise, sunset } = sunTimes(day, lat, lon);
  const at = (hour: number) => dayStart(day) + hour;
  const summer = (W[activity].summerMonths as readonly number[]).includes(
    monthOf(day),
  );
  const start = sunrise + W[activity].sunriseOffsetMin / 60;
  const end = sunset - W[activity].sunsetOffsetMin / 60;
  if (activity === "spraying") {
    return summer
      ? [
          workWindow(
            "spraying_summer_am",
            start,
            at(W.spraying.summerMorningEnd),
          ),
          workWindow(
            "spraying_summer_pm",
            at(W.spraying.summerAfternoonStart),
            end,
          ),
        ]
      : [workWindow("spraying_day", start, end)];
  }
  if (activity === "tillage") {
    return summer
      ? [workWindow("tillage_summer_am", start, at(W.tillage.summerMorningEnd))]
      : [workWindow("tillage_day", start, end)];
  }
  if (activity === "mowing") {
    return summer
      ? [workWindow("mowing_summer_am", start, at(W.mowing.summerMorningEnd))]
      : [workWindow("mowing_day", start, end)];
  }
  return summer
    ? [
        workWindow("scan_summer_am", start, at(W.scan.summerMorningEnd)),
        workWindow("scan_summer_pm", at(W.scan.summerAfternoonStart), end),
      ]
    : [workWindow("scan_day", start, end)];
}
