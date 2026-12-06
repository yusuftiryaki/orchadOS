// MET Norway Locationforecast 2.0 "complete" (GeoJSON) -> the steps of a
// forecast run (docs/calisma-takvimi.md §2). Pure: no Deno APIs, also driven
// by the web app's Vitest suite (apps/web/src/lib/forecast-edge).

// Version of this parsing and of the product it reads (weather_forecast.method_version).
export const METHOD_VERSION = "met-locationforecast-2.0-complete/2";

// record_weather_forecast refuses longer runs.
export const MAX_STEPS = 200;

export interface ForecastStep {
  // Start of the step, UTC ISO; h: its length in hours.
  at: string;
  h: 1 | 6;
  // Values at the start: temperature (°C), relative humidity (%), 10 m wind (m/s).
  t: number;
  rh: number;
  w: number;
  // Precipitation of the whole step (mm).
  p: number;
  fog?: number;
  // Cloud cover (%), MET cloud_area_fraction (workability-v3).
  cloud?: number;
  // Lowest and highest temperature of a 6 hour step.
  tn?: number;
  tx?: number;
  sym?: string;
}

export interface ParsedForecast {
  issuedAt: string;
  elevationM: number | null;
  steps: ForecastStep[];
}

type Obj = Record<string, unknown>;

const UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

const obj = (v: unknown): Obj =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {};
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
// Model humidity can exceed 100 slightly.
const percent = (v: number) => Math.min(100, Math.max(0, v));

function utcMs(v: unknown): number | null {
  if (typeof v !== "string" || !UTC_RE.test(v)) return null;
  const ms = Date.parse(v);
  return Number.isNaN(ms) ? null : ms;
}

// A row becomes a 1 hour step when it has next_1_hours, else a 6 hour step
// when it has next_6_hours; the final row has neither and is dropped. Rows
// without a required value, or starting before the previous step ends, are
// dropped too: the reader then sees a gap, never an invented value.
export function parseLocationforecast(body: unknown): ParsedForecast | null {
  const properties = obj(obj(body).properties);
  const issuedAt = obj(properties.meta).updated_at;
  const rows = properties.timeseries;
  if (utcMs(issuedAt) === null || !Array.isArray(rows)) return null;

  const steps: ForecastStep[] = [];
  let end = -Infinity;
  for (const row of rows) {
    const time = obj(row).time;
    const start = utcMs(time);
    const data = obj(obj(row).data);
    const h = data.next_1_hours !== undefined ? 1 : data.next_6_hours !== undefined ? 6 : null;
    if (start === null || h === null || start < end) continue;

    const instant = obj(obj(data.instant).details);
    const block = obj(h === 1 ? data.next_1_hours : data.next_6_hours);
    const details = obj(block.details);
    const t = num(instant.air_temperature);
    const rh = num(instant.relative_humidity);
    const w = num(instant.wind_speed);
    const p = num(details.precipitation_amount);
    if (t === null || rh === null || w === null || p === null) continue;

    const step: ForecastStep = { at: time as string, h, t, rh: percent(rh), w, p };
    const fog = num(instant.fog_area_fraction);
    if (fog !== null) step.fog = percent(fog);
    const cloud = num(instant.cloud_area_fraction);
    if (cloud !== null) step.cloud = percent(cloud);
    if (h === 6) {
      const tn = num(details.air_temperature_min);
      const tx = num(details.air_temperature_max);
      if (tn !== null) step.tn = tn;
      if (tx !== null) step.tx = tx;
    }
    const sym = obj(block.summary).symbol_code;
    if (typeof sym === "string" && sym !== "" && sym.length <= 60) step.sym = sym;

    steps.push(step);
    end = start + h * 3_600_000;
    if (steps.length === MAX_STEPS) break;
  }
  if (steps.length === 0) return null;

  const coordinates = obj(obj(body).geometry).coordinates;
  const elevation = Array.isArray(coordinates) ? num(coordinates[2]) : null;
  return {
    issuedAt: issuedAt as string,
    elevationM: elevation !== null && elevation >= -500 && elevation <= 9000 ? elevation : null,
    steps,
  };
}
