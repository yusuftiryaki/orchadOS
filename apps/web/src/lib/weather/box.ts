import type { Season } from "@/lib/expert/season";
import { weatherText } from "@/lib/i18n/messages/weather";
import { addDays, daysBetween, inWindow, overlapsWindow, windowSegments, yearOf } from "./dates";
import {
  dayMonth,
  dayMonthAblative,
  formatChillHours,
  formatMm,
  formatTemp,
  formatThreshold,
  longDate,
  monthName,
  possessive,
  possessiveGenitive,
  roundRatio,
  roundTo,
  trNumber,
} from "./format";
import type {
  WeatherBand,
  WeatherDay,
  WeatherNight,
  WeatherParams,
  WeatherPeriod,
  WeatherSummary,
  WeatherWindow,
} from "./types";

// "Ziyaretler arası hava" (docs/metodoloji.md 9.1, weather-v1): the box of
// the owner's report card and PDF, built from parcel_weather_summary and its
// params (no threshold is written here). A title with the period, at most four
// lines in a fixed order, and a note under them that is not a line:
//
//   1. precipitation, always;
//   2. temperature, at most two lines, late frost > summer > winter;
//   3. chill, on winter visits only (season of the visit's methodology).
//
// A line whose data covers less than coverage_min of its days says "veri
// eksik" instead of values.

const w = weatherText.box;

export interface WeatherBox {
  title: string;
  period: string;
  lines: string[];
  // The note under the lines: source, grid, and the conditional sentences.
  note: string;
}

export interface WeatherBoxContext {
  // Season of the visit (lib/expert/season.ts); the chill line is shown on
  // winter visits only.
  season: Season | null;
  // The coldest night of the period's part inside the late frost window, from
  // the daily rows (lateWindowMinimum). The summary lists only the nights at
  // or below the alert threshold, so without this a frost-free late window
  // shows no minimum when every night stayed above it.
  lateWindowMin?: WeatherNight | null;
  // The ended water year (1 October – 30 September) when the visit falls in
  // the first water_year_min_days days of a water year (endedWaterYear()),
  // from a second summary over that year; null or absent: no data.
  endedWaterYear?: EndedWaterYear | null;
}

// precip.water_year_* of a summary over the ended water year.
export interface EndedWaterYear {
  from: string;
  to: string;
  mm: number | null;
  ratioPct: number | null;
  coverage: number;
}

export function weatherBoxLines(
  summary: WeatherSummary,
  ctx: WeatherBoxContext,
): WeatherBox | null {
  // No data for the parcel at all: no box.
  if (!summary.source) return null;
  const p = summary.params;
  const period = summary.period;
  const coverageOk = summary.coverage.ratio >= p.coverage_min;

  const lines: string[] = [precipLine(summary, coverageOk, ctx.endedWaterYear ?? null)];

  const temp = temperatureLines(summary, ctx, coverageOk);
  lines.push(...temp.lines);

  if (ctx.season === "winter") lines.push(chillLine(summary));

  const note = [
    w.source[summary.source] ?? w.sourceOther(summary.source),
    w.grid,
    temp.hollowsSaid ? null : w.hollows,
    elevationSentence(summary),
    summary.coverage.preliminary_days > 0 ? w.preliminary(summary.coverage.preliminary_days) : null,
  ].filter((s): s is string => s !== null);

  // The title starts on the previous visit's day and the period on the day
  // after it, so that the day count is the difference of the two days
  // ("27 Mart – 29 Nisan (33 gün)"; period.ts).
  return {
    title: w.title,
    period: w.period(dayMonth(addDays(period.from, -1)), dayMonth(period.to), period.days),
    lines: lines.slice(0, 4),
    note: note.join(" "),
  };
}

function missingSuffix(withData: number): string {
  return possessiveGenitive(withData);
}

// "uzun yıllar ortalamasına yakın (%95)" or the phrase outside the band.
function bandPhrase(pct: number, band: WeatherBand): string {
  const r = roundRatio(pct);
  const text = trNumber(r);
  if (r < band.low_pct) return w.below(text, possessive(r));
  if (r > band.high_pct) return w.above(text, possessive(r));
  return w.near(text);
}

// The ended water year to show, when the period ends in the first
// water_year_min_days days of a water year (1 October is day 1): from the
// previous 1 October to the 30 September before the period's water year.
// Null otherwise.
export function endedWaterYear(s: WeatherSummary): WeatherPeriod | null {
  const day = daysBetween(s.precip.water_year_from, s.period.to) + 1;
  if (day > s.params.water_year_min_days) return null;
  const to = addDays(s.precip.water_year_from, -1);
  return { from: `${yearOf(to) - 1}-${s.params.water_year_start}`, to };
}

function endedWaterYearSentence(s: WeatherSummary, ended: EndedWaterYear | null): string {
  const p = s.params;
  const range = endedWaterYear(s)!;
  const label = w.endedWaterYear(longDate(range.from), longDate(range.to));
  if (!ended || ended.mm === null || ended.coverage < p.coverage_min) {
    const days = daysBetween(range.from, range.to) + 1;
    const n = Math.round((ended?.coverage ?? 0) * days);
    return w.endedWaterYearMissing(label, days, n, missingSuffix(n));
  }
  let sentence = `${label}: ${formatMm(ended.mm)} mm`;
  if (ended.ratioPct !== null) {
    sentence += `; ${bandPhrase(ended.ratioPct, p.precip_normal_band)}`;
  }
  return `${sentence}.`;
}

function precipLine(s: WeatherSummary, coverageOk: boolean, ended: EndedWaterYear | null): string {
  const p = s.params;
  if (!coverageOk || s.precip.total_mm === null) {
    const n = s.coverage.days_with_data;
    return w.missing.precip(s.period.days, n, missingSuffix(n));
  }
  let line = w.precip(formatMm(s.precip.total_mm));
  // In the first days of a water year its total says little: the ended
  // water year instead (docs/uzman-ajan-onerileri.md 8.10).
  if (endedWaterYear(s)) return `${line} ${endedWaterYearSentence(s, ended)}`;
  // The water year part needs its own coverage; the ratio needs the normal
  // (null when any normal day is missing).
  if (s.precip.water_year_mm !== null && s.precip.water_year_coverage >= p.coverage_min) {
    let part = w.waterYear(
      dayMonthAblative(s.precip.water_year_from),
      formatMm(s.precip.water_year_mm),
    );
    if (s.precip.water_year_ratio_pct !== null) {
      part += `; ${bandPhrase(s.precip.water_year_ratio_pct, p.precip_normal_band)}`;
    }
    line += ` ${part}.`;
  }
  return line;
}

// The winter of the temperature rule: from the chill season's start to the
// day before the late frost window (1 November – 14 March in weather-v1).
export function winterWindow(p: WeatherParams): WeatherWindow {
  const dayBefore = addDays(`2001-${p.late_frost_window.from}`, -1).slice(5);
  return { from: p.chill_start, to: dayBefore };
}

function coldest(nights: WeatherNight[]): WeatherNight | null {
  let best: WeatherNight | null = null;
  for (const n of nights) if (!best || n.t_min_c < best.t_min_c) best = n;
  return best;
}

function temperatureLines(
  s: WeatherSummary,
  ctx: WeatherBoxContext,
  coverageOk: boolean,
): { lines: string[]; hollowsSaid: boolean } {
  const p = s.params;
  const late = s.frost.period_overlaps_late_window;
  const summer = s.heat.period_overlaps_summer;
  const winter = !late && overlapsWindow(s.period, winterWindow(p));
  if (!late && !summer && !winter) return { lines: [], hollowsSaid: false };
  if (!coverageOk || s.temp.min_c === null || s.temp.max_c === null) {
    const n = s.coverage.days_with_data;
    return { lines: [w.missing.temp(s.period.days, n, missingSuffix(n))], hollowsSaid: false };
  }

  const lines: string[] = [];
  let hollowsSaid = false;
  if (late) {
    const frost = coldest(s.frost.late_nights);
    if (frost) {
      lines.push(
        w.lateFrost(s.frost.late_nights.length, formatTemp(frost.t_min_c), dayMonth(frost.day)),
      );
      hollowsSaid = true;
    } else {
      const min =
        coldest(s.frost.late_alert_nights) ??
        ctx.lateWindowMin ??
        (s.temp.min_day && inWindow(s.temp.min_day, p.late_frost_window)
          ? { day: s.temp.min_day, t_min_c: s.temp.min_c }
          : null);
      lines.push(min ? w.noLateFrost(formatTemp(min.t_min_c), dayMonth(min.day)) : w.noFrost);
    }
  }
  if (summer && s.temp.max_day) {
    const threshold = formatThreshold(p.hot_day_tmax_c);
    lines.push(
      `${w.summer(formatTemp(s.temp.max_c), dayMonth(s.temp.max_day))} ${
        s.heat.hot_days > 0 ? w.hotDays(threshold, s.heat.hot_days) : w.noHotDays(threshold)
      }`,
    );
  }
  if (winter && s.temp.min_day) {
    lines.push(
      `${w.winter(formatTemp(s.temp.min_c), dayMonth(s.temp.min_day))} ${
        s.frost.nights > 0 ? w.frostNights(s.frost.nights) : w.noFrost
      }`,
    );
  }
  return { lines: lines.slice(0, 2), hollowsSaid };
}

function chillLine(s: WeatherSummary): string {
  const p = s.params;
  const c = s.chill;
  const since = dayMonthAblative(c.season_from);
  if (c.coverage < p.coverage_min || c.hours === null) {
    const days = daysBetween(c.season_from, c.through) + 1;
    const n = Math.round(c.coverage * days);
    return w.missing.chill(since, days, n, missingSuffix(n));
  }
  const range = `${formatThreshold(p.chill_hours_min_c)}–${formatThreshold(p.chill_hours_max_c)}`;
  const hours = formatChillHours(c.hours);
  const ratio =
    c.hours_ratio_pct === null ? "" : `; ${bandPhrase(c.hours_ratio_pct, p.chill_normal_band)}`;
  if (c.season_complete) {
    return `${w.chillSeason(dayMonth(c.season_from), dayMonth(c.through), range, hours)}${ratio}.`;
  }
  // The season ends on the day before chill_end_before (end of February).
  const endMonth = Number(addDays(`2001-${p.chill_end_before}`, -1).slice(5, 7));
  return `${w.chill(since, range, hours)}${ratio}. ${w.chillGoesOn(monthName(endMonth))}`;
}

function elevationSentence(s: WeatherSummary): string | null {
  const diff = s.cell?.elevation_diff_m;
  if (diff === null || diff === undefined || Math.abs(diff) <= s.params.elevation_note_m)
    return null;
  return w.elevation(trNumber(roundTo(Math.abs(diff), 10)), diff < 0);
}

// The coldest night of the daily rows inside the late frost window (first day
// on ties); null without such rows.
export function lateWindowMinimum(days: WeatherDay[], params: WeatherParams): WeatherNight | null {
  let best: WeatherNight | null = null;
  for (const d of days) {
    if (!inWindow(d.day, params.late_frost_window)) continue;
    if (!best || d.t_min_c < best.t_min_c) best = { day: d.day, t_min_c: d.t_min_c };
  }
  return best;
}

// The days to read for lateWindowMinimum: from the first to the last part of
// the period inside the late frost window, at most max_daily_days (the newest
// ones). Null when the period does not meet the window.
export function lateWindowRange(
  period: WeatherPeriod,
  params: WeatherParams,
): WeatherPeriod | null {
  const parts = windowSegments(period, params.late_frost_window);
  if (parts.length === 0) return null;
  const to = parts[parts.length - 1].to;
  let from = parts[0].from;
  const earliest = addDays(to, -(params.max_daily_days - 1));
  if (from < earliest) from = earliest;
  return { from, to };
}
