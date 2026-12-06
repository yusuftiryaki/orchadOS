import { PARAMS, PARAMS_V3 } from "./params.ts";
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

export function workWindow(key: WindowKey, start: number, end: number): WorkWindow {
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
  const summer = (W[activity].summerMonths as readonly number[]).includes(monthOf(day));
  const start = sunrise + W[activity].sunriseOffsetMin / 60;
  const end = sunset - W[activity].sunsetOffsetMin / 60;
  if (activity === "spraying") {
    return summer
      ? [
          workWindow("spraying_summer_am", start, at(W.spraying.summerMorningEnd)),
          workWindow("spraying_summer_pm", at(W.spraying.summerAfternoonStart), end),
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

// workability-v3 (14.1): one window per robot activity, no summer midday
// break. Starts at the later of 07:00 and sunrise + 30 min (tillage: 07:00);
// mowing's last hour ends by sunset, spraying's slots at 23:00 (the job is done by then;
// the robot may still drive home until 24:00), tillage at 24:00.
export function robotWindow(
  activity: "mowing" | "spraying" | "tillage",
  day: number,
  lat: number,
  lon: number,
): WorkWindow {
  const W = PARAMS_V3.windows;
  const { sunrise, sunset } = sunTimes(day, lat, lon);
  const at = (hour: number) => dayStart(day) + hour;
  const morning = Math.max(at(W.earliestHour), sunrise + W.sunriseOffsetMin / 60);
  // No mowing at night, not even part of an hour (14.3): the last hour ends
  // by sunset.
  if (activity === "mowing") {
    const w = workWindow("mowing_robot", morning, sunset);
    return { ...w, hours: w.hours.filter((h) => h + 1 <= sunset) };
  }
  if (activity === "spraying")
    return workWindow("spraying_robot", morning, at(W.sprayingJobEndHour));
  return workWindow("tillage_robot", at(W.earliestHour), at(W.tillageEndHour));
}
