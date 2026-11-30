import type { ReactNode } from "react";
import { Facts } from "@/components/ui/facts";
import { formatDateTime } from "@/lib/i18n";
import { weatherText } from "@/lib/i18n/messages/weather";
import { CHART, chartGeometry } from "@/lib/weather/chart";
import type { ExpertWeather } from "@/lib/weather/data";
import { addDays } from "@/lib/weather/dates";
import {
  dayMonth,
  formatMm,
  formatTemp,
  formatThreshold,
  monthName,
  trNumber,
} from "@/lib/weather/format";
import type { WeatherNight } from "@/lib/weather/types";
import styles from "./expert.module.css";
import w from "./weather-panel.module.css";

// The expert's weather panel on the visit summary (docs/metodoloji.md 9.1
// "Uzman panelinde ek olarak"): the owner's box as the report card will show
// it, the period's daily chart, and the values only the expert sees. Same
// summary as the owner (p_as_of: published_at once published, else now).

const e = weatherText.expert;

export function WeatherPanel({ weather }: { weather: ExpertWeather }) {
  const { summary, box, asOf } = weather.visit;
  const p = summary.params;
  return (
    <section className={styles.panel} aria-labelledby="hava-uzman" data-testid="expert-weather">
      <h3 id="hava-uzman">
        {e.title}
        {box && <span className={styles.muted}> · {box.period}</span>}
      </h3>
      <p className={`${styles.small} ${w.lead}`}>{e.lead(summary.version)}</p>
      {!summary.source ? (
        <p data-testid="expert-weather-none">{e.none}</p>
      ) : (
        <div className={w.layout}>
          <div className={w.chart}>
            <h4>{e.chart}</h4>
            <WeatherChart weather={weather} />
            {weather.chart.truncated && (
              <p className={styles.small}>{e.chartTruncated(p.max_daily_days)}</p>
            )}
          </div>
          <div className={w.values}>
            <div className={w.owner} data-testid="expert-weather-owner">
              <h4>{e.ownerBox}</h4>
              {box ? (
                <>
                  {box.lines.map((line) => (
                    <p key={line}>{line}</p>
                  ))}
                  <p className={styles.small}>{box.note}</p>
                </>
              ) : (
                <p className={styles.small}>{e.noOwnerBox}</p>
              )}
            </div>
            <h4>{e.facts}</h4>
            <Facts rows={factRows(weather, asOf)} testId="expert-weather-facts" />
          </div>
        </div>
      )}
    </section>
  );
}

const none = e.missing;
const num = (v: number | null, digits = 0) => (v === null ? none : trNumber(v, digits));
const pct = (v: number | null) => (v === null ? none : `%${trNumber(Math.round(v))}`);

function nightList(nights: WeatherNight[]): ReactNode {
  return (
    <ul className={w.nights}>
      {nights.map((n) => (
        <li key={n.day}>
          {dayMonth(n.day)}: {formatTemp(n.t_min_c)} °C
        </li>
      ))}
    </ul>
  );
}

function factRows(weather: ExpertWeather, asOf: string | null): [ReactNode, ReactNode][] {
  const s = weather.visit.summary;
  const p = s.params;
  const c = s.chill;
  const alert = formatThreshold(p.late_frost_alert_tmin_c);
  const severe = formatThreshold(p.severe_cold_tmin_c);
  return [
    [
      e.chill,
      <>
        {e.chillValue(num(c.hours), num(c.portions, 1))}
        <br />
        {e.chillRatio(pct(c.hours_ratio_pct), pct(c.portions_ratio_pct))}
        <br />
        {e.chillSeason(dayMonth(c.season_from), dayMonth(c.through))}
        <br />
        <span className={styles.small}>
          {e.kerman(p.chill_reference_kerman_cp.min, p.chill_reference_kerman_cp.max)}
        </span>
      </>,
    ],
    [
      e.water,
      e.waterValue(
        s.water.et0_mm === null ? none : formatMm(s.water.et0_mm),
        s.water.deficit_mm === null ? none : formatMm(s.water.deficit_mm),
      ),
    ],
    [
      e.gdd,
      s.gdd.value === null || s.gdd.from === null
        ? e.gddNone(dayMonth(`2001-${p.gdd_start}`))
        : e.gddValue(num(s.gdd.value), dayMonth(s.gdd.from), formatThreshold(p.gdd_base_c)),
    ],
    [
      e.lateAlert,
      s.frost.late_alert_nights.length === 0 ? (
        e.lateAlertNone(alert)
      ) : (
        <span data-testid="expert-weather-late-alert">
          {e.lateAlertList(alert)}
          {nightList(s.frost.late_alert_nights)}
        </span>
      ),
    ],
    [
      e.severe,
      s.frost.severe_cold_nights.length === 0 ? (
        e.severeNone(severe)
      ) : (
        <span className={w.flag}>
          {e.severeList(severe)}
          {nightList(s.frost.severe_cold_nights)}
        </span>
      ),
    ],
    [e.kernelHot, e.kernelHotValue(formatThreshold(p.hot_day_tmax_c), s.heat.kernel_fill_hot_days)],
    [e.bloomRain, e.bloomRainValue(trNumber(p.bloom_rainy_day_mm), s.bloom.rainy_days)],
    [
      e.cell,
      e.cellValue(
        e.sources[s.source ?? ""] ?? s.source ?? none,
        s.cell?.distance_m == null ? none : trNumber(Math.round(s.cell.distance_m)),
      ),
    ],
    [
      e.elevation,
      s.cell?.elevation_diff_m == null
        ? e.elevationNone
        : e.elevationValue(trNumber(Math.round(s.cell.elevation_diff_m))),
    ],
    [
      e.coverage,
      e.coverageValue(
        s.coverage.days_with_data,
        s.period.days,
        trNumber(Math.round(s.coverage.ratio * 100)),
      ),
    ],
    [e.preliminary, String(s.coverage.preliminary_days)],
    [e.asOf, asOf ? e.asOfPublished(formatDateTime(asOf)) : e.asOfNow],
  ];
}

function WeatherChart({ weather }: { weather: ExpertWeather }) {
  const { days, range, truncated } = weather.chart;
  const p = weather.visit.summary.params;
  const g = chartGeometry(
    days,
    range,
    { lateFrost: p.late_frost_window, kernelFill: p.kernel_fill_window },
    weather.hasPrevious && !truncated,
  );
  const right = CHART.width - CHART.right;
  const bottom = g.precipArea.y + g.precipArea.height;
  return (
    <>
      <svg
        className={w.svg}
        viewBox={`0 0 ${CHART.width} ${CHART.height}`}
        role="img"
        aria-label={e.chartLabel(dayMonth(range.from), dayMonth(range.to))}
        data-testid="expert-weather-chart"
      >
        {g.bands.map((b) =>
          [g.tempArea, g.precipArea].map((area) => (
            <rect
              key={`${b.kind}-${b.x}-${area.y}`}
              className={b.kind === "lateFrost" ? w.lateFrost : w.kernelFill}
              x={b.x}
              y={area.y}
              width={b.width}
              height={area.height}
            />
          )),
        )}
        {/* Temperature: left axis, °C only. */}
        <text className={w.axis} x={CHART.left - 4} y={g.tempArea.y - 8} textAnchor="end">
          {e.axisTemp}
        </text>
        {g.tempTicks.map((t) => (
          <g key={t.label}>
            <line
              className={t.label === 0 ? w.zero : w.grid}
              x1={CHART.left}
              x2={right}
              y1={t.y}
              y2={t.y}
            />
            <text className={w.axis} x={CHART.left - 4} y={t.y + 3} textAnchor="end">
              {trNumber(t.label)}
            </text>
          </g>
        ))}
        {/* Precipitation: its own strip with the axis on the right, mm. */}
        <rect
          className={w.strip}
          x={CHART.left}
          y={g.precipArea.y}
          width={right - CHART.left}
          height={g.precipArea.height}
        />
        <text className={w.axis} x={right + 4} y={g.precipArea.y - 6} textAnchor="start">
          {e.axisPrecip}
        </text>
        <text className={w.axis} x={right + 4} y={g.precipArea.y + 8} textAnchor="start">
          {formatMm(g.precipMax)}
        </text>
        <text className={w.axis} x={right + 4} y={bottom} textAnchor="start">
          0
        </text>
        {g.bars.map((b) => (
          <rect key={b.day} className={w.bar} x={b.x} y={b.y} width={b.width} height={b.height}>
            <title>{`${dayMonth(b.day)}: ${formatMm(b.mm)} mm`}</title>
          </rect>
        ))}
        <path className={w.tMax} d={g.tMax} />
        <path className={w.tMin} d={g.tMin} />
        {g.marks.map((m) => (
          <line
            key={m.kind}
            className={m.kind === "previous" ? w.previous : w.current}
            x1={m.x}
            x2={m.x}
            y1={g.tempArea.y}
            y2={bottom}
          >
            <title>{m.kind === "previous" ? e.legend.previous : e.legend.current}</title>
          </line>
        ))}
        {g.months.map((m) => (
          <text key={m.x} className={w.axis} x={m.x + 2} y={CHART.height - 2}>
            {monthName(m.month)}
          </text>
        ))}
      </svg>
      <ul className={w.legend}>
        <li>
          <span className={`${w.swatchLine} ${w.lineMax}`} aria-hidden="true" />
          {e.legend.tMax}
        </li>
        <li>
          <span className={`${w.swatchLine} ${w.lineMin}`} aria-hidden="true" />
          {e.legend.tMin}
        </li>
        <li>
          <span className={`${w.swatch} ${w.swatchBar}`} aria-hidden="true" />
          {e.legend.precip}
        </li>
        <li>
          <span className={`${w.swatch} ${w.swatchLate}`} aria-hidden="true" />
          {e.legend.lateFrost}
        </li>
        <li>
          <span className={`${w.swatch} ${w.swatchKernel}`} aria-hidden="true" />
          {e.legend.kernelFill}
        </li>
        {weather.hasPrevious && !truncated && (
          <li>
            <span className={w.swatchDash} aria-hidden="true" />
            {`${e.legend.previous} (${dayMonth(addDays(range.from, -1))})`}
          </li>
        )}
        <li>
          <span className={`${w.swatchLine}`} aria-hidden="true" />
          {`${e.legend.current} (${dayMonth(range.to)})`}
        </li>
      </ul>
    </>
  );
}
