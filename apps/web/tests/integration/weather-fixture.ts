import { addDays } from "../../src/lib/weather/dates";
import { recordWeather } from "../local-db";

// Synthetic weather for the portal fixture's parcel A (tests/integration/
// portal-fixture.ts), shared by the integration and browser tests: one
// synthetic cell around the parcel, daily rows from 1 October 2025 to
// 1 October 2026 (15–30 °C and 1 mm a day, a hot day on 5 September, the
// coldest night on 20 September, the last two days preliminary) and a 1 mm
// normal for every calendar day. Remove it with purgeWeather().

export const WEATHER_CELL = { source: "synthetic", grid_lat: 37.1, grid_lon: 37.6 };
// Before the fixture's publication time (published_at is set on insert).
export const WEATHER_FETCHED = "2026-10-02T04:00:00Z";

export function weatherDailyRows() {
  const rows = [];
  for (let day = "2025-10-01"; day <= "2026-10-01"; day = addDays(day, 1)) {
    rows.push({
      ...WEATHER_CELL,
      day,
      t_min_c: day === "2026-09-20" ? 8.6 : 15,
      t_max_c: day === "2026-09-05" ? 39.4 : 30,
      t_mean_c: 22,
      precip_mm: 1,
      et0_mm: 4,
      chill_hours: 0,
      chill_portions: 0,
      hours_count: 24,
      status: day >= "2026-09-30" ? "preliminary" : "final",
    });
  }
  return rows;
}

export function weatherNormalRows() {
  const rows = [];
  for (let day = "2001-01-01"; day <= "2001-12-31"; day = addDays(day, 1)) {
    rows.push({ ...WEATHER_CELL, period: "1991-2020", month_day: day.slice(5), precip_mm: 1 });
  }
  return rows;
}

export function recordPortalWeather() {
  return recordWeather({
    fetched_at: WEATHER_FETCHED,
    dataset: "synthetic",
    method_version: "test",
    cells: [{ ...WEATHER_CELL, resolution_deg: 0.1, elevation_m: 850 }],
    daily: weatherDailyRows(),
    normals: weatherNormalRows(),
  });
}

// The box of the PUB visit (2026-10-01; previous OLD 2026-09-01; an October
// visit under methodology-v0 is a harvest visit: no chill line). The visit
// is on day 1 of a water year, so the line shows the ended one (8.10).
export const PORTAL_WEATHER = {
  period: "1 Eylül – 1 Ekim (30 gün)",
  lines: [
    "Yağış: 30 mm (metrekareye 30 kg). Geçen su yılı (1 Ekim 2025 – 30 Eylül 2026): 365 mm; uzun yıllar ortalamasına yakın (%100).",
    "En yüksek sıcaklık 39 °C (5 Eylül). 38 °C'yi geçen 1 gün oldu.",
  ],
  source:
    "Sentetik demo verisi; gerçek hava değildir. Değerler bahçenizin bulunduğu yaklaşık 9 km'lik bölgenin ortalamasıdır, bahçenizde ölçülmedi. Bahçenin çukur ya da yüksek yerlerinde sıcaklık birkaç derece farklı olabilir.",
  preliminary: "Son 2 günün verisi geçicidir.",
};
