import { replayText as T } from "@/lib/i18n/messages/replay";
import { trNumber } from "@/lib/weather/format";
import type { ReplayFrame } from "./frame";
import { formatLocalDate, formatLocalHour } from "./time";
import type { WeatherEvent } from "./timeline";

// Turkish text of the replay (minus sign U+2212, decimal comma).

// "−1,8": temperatures with one decimal.
export const formatTempC = (v: number) => trNumber(Math.round(v * 10) / 10, 1);

// "0,4", "12": rain with one decimal below 10 mm.
export const formatMm = (v: number) =>
  v < 10 ? trNumber(Math.round(v * 10) / 10, 1) : trNumber(Math.round(v));

// "4 Nisan 2025 05:00 · −1,8 °C · yağış yok · rüzgâr KB 2 m/sn".
export function readout(frame: ReplayFrame): string {
  const when = formatLocalHour(frame.hourUtc);
  const h = frame.hour;
  if (!h) return `${when} · ${T.noHour}`;
  const rain = h.precipMm !== null && h.precipMm >= 0.1 ? T.rain(formatMm(h.precipMm)) : T.noRain;
  const parts = [when, `${formatTempC(h.tC)} °C`, rain];
  const w = frame.wind;
  if (w) {
    const ms = Math.round(w.speedMs);
    parts.push(ms === 0 ? T.calm : T.wind(w.compass, trNumber(ms)));
  }
  return parts.join(" · ");
}

// "4–5 Nisan 2025", "30 Nisan – 1 Mayıs 2025", "31 Aralık 2024 – 1 Ocak 2025".
export function formatDays(first: string, last: string): string {
  if (first === last) return formatLocalDate(first);
  const [y1, m1, d1] = first.split("-");
  const [y2, m2] = last.split("-");
  const end = formatLocalDate(last);
  if (y1 === y2 && m1 === m2) return `${Number(d1)}–${end}`;
  const start = formatLocalDate(first);
  return y1 === y2 ? `${start.slice(0, start.lastIndexOf(" "))} – ${end}` : `${start} – ${end}`;
}

// "Geç don · 4–5 Nisan 2025 · en düşük −1,8 °C".
export function eventLabel(e: WeatherEvent): string {
  const peak =
    e.kind === "downpour"
      ? T.eventPeak.downpour(formatMm(e.peakValue))
      : T.eventPeak[e.kind](formatTempC(e.peakValue));
  return `${T.eventKinds[e.kind]} · ${formatDays(e.firstDay, e.lastDay)} · ${peak}`;
}
