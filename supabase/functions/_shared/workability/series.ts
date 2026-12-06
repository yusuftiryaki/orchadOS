import { dayStart, exact, parseDay, toHour } from "./time.ts";
import type { CellForecast } from "./types.ts";

// The hourly series of one forecast cell: the newest run's steps and the
// recent past (docs/calisma-takvimi.md §3). An hour's number is its start.

interface Step {
  start: number;
  h: 1 | 6;
  t: number;
  rh: number;
  w: number;
  p: number;
  fog: number | null;
  tn: number | null;
  cloud: number | null;
}

// A coming hour: every value of the hour rules (9.4, 9.5).
export interface ForecastHour {
  res: 1 | 6;
  t: number;
  rh: number;
  w: number;
  // The hour's rain (hourly), or the whole step's (six-hourly).
  p: number;
  fog: number | null;
  // Cloud cover (%), the step's value like fog; null: not in the run.
  cloud: number | null;
  // Start of the step, to count a six-hour step's rain once.
  stepStart: number;
}

// Temperature at an hour and the one the frost rule takes for it (a six-hour
// step's minimum, known even where a gap after the step leaves no temperature
// to interpolate to).
export interface HourTemp {
  t: number | null;
  frostT: number;
}

export interface DayRain {
  mm: number;
  complete: boolean;
  // Mean temperature of the day; null when nothing is known.
  mean: number | null;
}

export class Series {
  private readonly today: number;
  private readonly steps: Step[];
  private readonly byHour = new Map<number, Step>();
  private readonly next = new Map<Step, Step>();
  private readonly recent = new Map<number, { t: number; rh: number; p: number }>();
  private readonly past = new Map<number, { p: number; mean: number | null }>();
  private readonly days = new Map<number, DayRain>();

  constructor(cell: CellForecast, today: number) {
    this.today = today;
    this.steps = cell.steps
      .map((s) => ({
        start: toHour(s.at),
        h: s.h,
        t: s.t,
        rh: s.rh,
        w: s.w,
        p: s.p,
        fog: s.fog ?? null,
        tn: s.tn ?? null,
        cloud: s.cloud ?? null,
      }))
      .sort((a, b) => a.start - b.start);
    this.steps.forEach((s, i) => {
      for (let h = 0; h < s.h; h++) this.byHour.set(s.start + h, s);
      const next = this.steps[i + 1];
      if (next && next.start === s.start + s.h) this.next.set(s, next);
    });
    for (const r of cell.recent) this.recent.set(toHour(r.at), r);
    for (const r of cell.rain) {
      const day = parseDay(r.day);
      if (day < today) this.past.set(day, { p: r.p, mean: r.t_mean ?? null });
    }
  }

  private interpolate(step: Step, hour: number, key: "t" | "rh" | "w"): number | null {
    if (hour === step.start) return step[key];
    const next = this.next.get(step);
    if (!next) return null;
    return exact(step[key] + ((next[key] - step[key]) * (hour - step.start)) / step.h);
  }

  // The temperature of a six-hour step for the frost rule; without a minimum,
  // the colder end of the step.
  private frostT(step: Step): number {
    return step.tn ?? Math.min(step.t, this.next.get(step)?.t ?? step.t);
  }

  // A coming hour from the newest run; null when the run does not cover it.
  hour(hour: number): ForecastHour | null {
    const step = this.byHour.get(hour);
    if (!step) return null;
    const t = this.interpolate(step, hour, "t");
    const rh = this.interpolate(step, hour, "rh");
    const w = this.interpolate(step, hour, "w");
    if (t === null || rh === null || w === null) return null;
    return {
      res: step.h,
      t,
      rh,
      w,
      p: step.p,
      fog: step.fog,
      cloud: step.cloud,
      stepStart: step.start,
    };
  }

  // Temperature and humidity of a past hour from the recent series (no wind,
  // no cloud); null when not there.
  recentHour(hour: number): { t: number; rh: number } | null {
    const r = this.recent.get(hour);
    return r ? { t: r.t, rh: r.rh } : null;
  }

  // Rain of an hour known hourly (a one-hour step, else the recent series).
  hourlyRain(hour: number): number | null {
    const step = this.byHour.get(hour);
    if (step?.h === 1) return step.p;
    return this.recent.get(hour)?.p ?? null;
  }

  // Rain of an hour; a six-hour step's is shared out evenly.
  private rain(hour: number): number | null {
    const hourly = this.hourlyRain(hour);
    if (hourly !== null) return hourly;
    const step = this.byHour.get(hour);
    return step ? step.p / step.h : null;
  }

  temp(hour: number): HourTemp | null {
    const step = this.byHour.get(hour);
    if (step?.h !== 1) {
      const recent = this.recent.get(hour);
      if (recent) return { t: recent.t, frostT: recent.t };
    }
    if (!step) return null;
    const t = this.interpolate(step, hour, "t");
    if (step.h === 6) return { t, frostT: Math.min(this.frostT(step), t ?? Infinity) };
    return { t, frostT: step.t };
  }

  // The largest six-hour step that ended within [hour − back, hour], mm.
  stepEndedWithin(hour: number, back: number): number {
    let max = 0;
    for (const s of this.steps) {
      const end = s.start + s.h;
      if (s.h === 6 && end <= hour && end >= hour - back) max = Math.max(max, s.p);
    }
    return max;
  }

  // Known rain of the hours [from, to); `complete` when none is missing.
  rainBetween(from: number, to: number): { mm: number; complete: boolean } {
    let mm = 0;
    let complete = true;
    for (let h = from; h < to; h++) {
      const p = this.rain(h);
      if (p === null) complete = false;
      else mm += p;
    }
    return { mm: exact(mm), complete };
  }

  // A local day: the daily list before today, the hours from today on.
  day(day: number): DayRain {
    let out = this.days.get(day);
    if (!out) {
      out = day < this.today ? this.pastDay(day) : this.comingDay(day);
      this.days.set(day, out);
    }
    return out;
  }

  private pastDay(day: number): DayRain {
    const row = this.past.get(day);
    return row
      ? { mm: row.p, complete: true, mean: row.mean }
      : { mm: 0, complete: false, mean: null };
  }

  private comingDay(day: number): DayRain {
    const from = dayStart(day);
    const temps: number[] = [];
    for (let h = from; h < from + 24; h++) {
      const temp = this.temp(h);
      if (temp && temp.t !== null) temps.push(temp.t);
    }
    const mean = temps.length ? exact(temps.reduce((a, b) => a + b, 0) / temps.length) : null;
    return { ...this.rainBetween(from, from + 24), mean };
  }

  // How many of the `count` days before today have rain data.
  knownPastDays(count: number): number {
    let n = 0;
    for (let d = this.today - count; d < this.today; d++) if (this.past.has(d)) n++;
    return n;
  }
}
