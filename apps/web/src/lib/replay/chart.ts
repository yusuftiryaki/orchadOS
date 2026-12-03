import { localParts } from "./time";
import type { Timeline } from "./timeline";

// The replay's small chart (pure; drawn as inline SVG by
// components/replay/replay-bar.tsx): hourly temperature as a line broken at
// missing hours, the hour's rain as bars in a strip under it, the 0 °C line
// when the range reaches it, local midnights as day ticks and the playhead.
// A separate geometry from lib/weather/chart.ts: that one draws days over
// months, this one hours over a week.

export const REPLAY_CHART = {
  width: 720,
  height: 128,
  left: 34,
  right: 34,
  top: 10,
  tempHeight: 64,
  gap: 10,
  precipHeight: 26,
};

export interface ReplayChartGeometry {
  line: string;
  bars: { x: number; y: number; width: number; height: number }[];
  // y of 0 °C; null when the range stays above or below it.
  zeroY: number | null;
  tempTicks: { y: number; label: number }[];
  days: { x: number; date: string }[];
  precipMax: number;
  // x of hour i (its centre).
  x: (i: number) => number;
  tempArea: { y: number; height: number };
  precipArea: { y: number; height: number };
}

export function replayChart(t: Timeline): ReplayChartGeometry {
  const C = REPLAY_CHART;
  const n = t.hours.length;
  const plotW = C.width - C.left - C.right;
  const step = plotW / Math.max(1, n);
  const x = (i: number) => C.left + (i + 0.5) * step;

  const temps = t.hours.flatMap((h) => (h ? [h.tC] : []));
  const lo = temps.length ? Math.floor((Math.min(...temps) - 1) / 5) * 5 : 0;
  const hi = temps.length ? Math.ceil((Math.max(...temps) + 1) / 5) * 5 : 10;
  const tempY = (v: number) => C.top + ((hi - v) / (hi - lo || 1)) * C.tempHeight;

  let line = "";
  let joined = false;
  t.hours.forEach((h, i) => {
    if (!h) {
      joined = false;
      return;
    }
    line += `${joined ? "L" : "M"}${x(i).toFixed(1)} ${tempY(h.tC).toFixed(1)}`;
    joined = true;
  });

  const precipY0 = C.top + C.tempHeight + C.gap;
  const precipMax = Math.max(1, ...t.hours.map((h) => h?.precipMm ?? 0));
  const bars = t.hours.flatMap((h, i) => {
    const mm = h?.precipMm ?? 0;
    if (!(mm > 0)) return [];
    const height = Math.max(1, (mm / precipMax) * C.precipHeight);
    return [
      {
        x: x(i) - Math.max(step * 0.4, 0.4),
        y: precipY0 + C.precipHeight - height,
        width: Math.max(step * 0.8, 0.8),
        height,
      },
    ];
  });

  const tempTicks: { y: number; label: number }[] = [];
  const tickStep = hi - lo > 20 ? 10 : 5;
  for (let v = Math.ceil(lo / tickStep) * tickStep; v <= hi; v += tickStep) {
    tempTicks.push({ y: tempY(v), label: v });
  }

  const days: { x: number; date: string }[] = [];
  for (let i = 0; i < n; i++) {
    const p = localParts(t.from + i * 3_600_000);
    // At the slot's centre, like the points and the playhead.
    if (p.hour === 0) days.push({ x: x(i), date: p.date });
  }

  return {
    line,
    bars,
    zeroY: lo <= 0 && hi >= 0 && temps.length ? tempY(0) : null,
    tempTicks,
    days,
    precipMax,
    x,
    tempArea: { y: C.top, height: C.tempHeight },
    precipArea: { y: precipY0, height: C.precipHeight },
  };
}
