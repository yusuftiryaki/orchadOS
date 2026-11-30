import { addDays, daysBetween, windowSegments } from "./dates";
import type { WeatherDay, WeatherPeriod, WeatherWindow } from "./types";

// Geometry of the expert's daily weather chart (pure; drawn as inline SVG by
// components/expert/weather-chart.tsx): minimum and maximum temperature as
// lines broken at missing days, precipitation as bars under them, yearly
// windows as shaded bands and the two visits as vertical marks.

// Temperature on the left axis (°C); precipitation in its own strip under it
// with its own axis on the right (mm), so the two scales never share a side.
export const CHART = {
  width: 720,
  height: 266,
  left: 36,
  right: 40,
  // Room for the "°C" caption above the temperature area.
  top: 18,
  // Temperature area, then a gap (room for the "mm" caption), then the
  // precipitation strip, then the month names.
  tempHeight: 150,
  gap: 24,
  precipHeight: 56,
};

export interface ChartGeometry {
  tMax: string; // SVG path data
  tMin: string;
  bars: { x: number; y: number; width: number; height: number; day: string; mm: number }[];
  bands: { kind: "lateFrost" | "kernelFill"; x: number; width: number }[];
  marks: { kind: "previous" | "current"; x: number }[];
  tempTicks: { y: number; label: number }[];
  months: { x: number; month: number }[];
  precipMax: number;
  // Axis box of the temperature and the precipitation areas.
  tempArea: { y: number; height: number };
  precipArea: { y: number; height: number };
}

export function chartGeometry(
  days: WeatherDay[],
  range: WeatherPeriod,
  windows: { lateFrost: WeatherWindow; kernelFill: WeatherWindow },
  previousVisit: boolean,
): ChartGeometry {
  const n = daysBetween(range.from, range.to) + 1;
  const plotW = CHART.width - CHART.left - CHART.right;
  const step = plotW / n;
  // Day i spans [x(i), x(i + 1)]; its point sits in the middle.
  const x = (i: number) => CHART.left + i * step;
  const mid = (day: string) => x(daysBetween(range.from, day) + 0.5);

  const temps = days.flatMap((d) => [d.t_min_c, d.t_max_c]);
  const lo = temps.length ? Math.floor((Math.min(...temps) - 1) / 5) * 5 : 0;
  const hi = temps.length ? Math.ceil((Math.max(...temps) + 1) / 5) * 5 : 10;
  const tempY0 = CHART.top;
  const tempY = (t: number) => tempY0 + ((hi - t) / (hi - lo || 1)) * CHART.tempHeight;

  const line = (value: (d: WeatherDay) => number) => {
    let path = "";
    let prev: string | null = null;
    for (const d of days) {
      const joined = prev !== null && addDays(prev, 1) === d.day;
      path += `${joined ? "L" : "M"}${mid(d.day).toFixed(1)} ${tempY(value(d)).toFixed(1)}`;
      prev = d.day;
    }
    return path;
  };

  const precipY0 = tempY0 + CHART.tempHeight + CHART.gap;
  const precipMax = Math.max(1, ...days.map((d) => d.precip_mm));
  const bars = days
    .filter((d) => d.precip_mm > 0)
    .map((d) => {
      const h = (d.precip_mm / precipMax) * CHART.precipHeight;
      const i = daysBetween(range.from, d.day);
      return {
        x: x(i) + step * 0.15,
        y: precipY0 + CHART.precipHeight - h,
        width: Math.max(step * 0.7, 0.5),
        height: h,
        day: d.day,
        mm: d.precip_mm,
      };
    });

  const band = (kind: "lateFrost" | "kernelFill", w: WeatherWindow) =>
    windowSegments(range, w).map((s) => ({
      kind,
      x: x(daysBetween(range.from, s.from)),
      width: (daysBetween(s.from, s.to) + 1) * step,
    }));

  const tempTicks: { y: number; label: number }[] = [];
  const tickStep = hi - lo > 30 ? 10 : 5;
  for (let t = Math.ceil(lo / tickStep) * tickStep; t <= hi; t += tickStep) {
    tempTicks.push({ y: tempY(t), label: t });
  }

  const months: { x: number; month: number }[] = [];
  // The first month is named at the left edge when its rest is long enough
  // for the label (the period starts by the 20th).
  if (!range.from.endsWith("-01") && Number(range.from.slice(8, 10)) <= 20) {
    months.push({ x: x(0), month: Number(range.from.slice(5, 7)) });
  }
  for (let i = 0; i < n; i++) {
    const day = addDays(range.from, i);
    if (day.endsWith("-01")) months.push({ x: x(i), month: Number(day.slice(5, 7)) });
  }

  return {
    tMax: line((d) => d.t_max_c),
    tMin: line((d) => d.t_min_c),
    bars,
    bands: [...band("lateFrost", windows.lateFrost), ...band("kernelFill", windows.kernelFill)],
    // The previous visit is the day before the period, at its left edge.
    marks: [
      ...(previousVisit ? [{ kind: "previous" as const, x: x(0) }] : []),
      { kind: "current" as const, x: x(n - 0.5) },
    ],
    tempTicks,
    months,
    precipMax,
    tempArea: { y: tempY0, height: CHART.tempHeight },
    precipArea: { y: precipY0, height: CHART.precipHeight },
  };
}
