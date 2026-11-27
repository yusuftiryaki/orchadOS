import { describe, expect, it } from "vitest";
import {
  endedWaterYear,
  lateWindowMinimum,
  lateWindowRange,
  weatherBoxLines,
  winterWindow,
  type EndedWaterYear,
} from "./box";
import { PARAMS, summary } from "../../../tests/weather-summaries";

// Texts of docs/metodoloji.md 9.1 and docs/uzman-ajan-onerileri.md 8.7, word
// for word, from summaries shaped like parcel_weather_summary.

const NOTE =
  "Kaynak: Copernicus ERA5-Land. Değerler bahçenizin bulunduğu yaklaşık 9 km'lik bölgenin ortalamasıdır, bahçenizde ölçülmedi.";
const HOLLOWS = "Bahçenin çukur ya da yüksek yerlerinde sıcaklık birkaç derece farklı olabilir.";

describe("weatherBoxLines: the examples of the methodology", () => {
  it("summer visit (July)", () => {
    const s = summary("2026-04-29", "2026-07-09", {
      precip: {
        total_mm: 41.3,
        water_year_mm: 298.4,
        water_year_normal_mm: 400,
        water_year_ratio_pct: 74.6,
      },
      temp: { min_c: 6.2, min_day: "2026-05-02", max_c: 40.3, max_day: "2026-07-02" },
      frost: { period_overlaps_late_window: true },
      heat: { hot_days: 6, period_overlaps_summer: true },
    });
    const box = weatherBoxLines(s, {
      season: "summer",
      lateWindowMin: { day: "2026-05-02", t_min_c: 6.2 },
    })!;
    expect(box.title).toBe("Ziyaretler arası hava");
    expect(box.period).toBe("28 Nisan – 9 Temmuz (72 gün)");
    expect(box.lines).toEqual([
      "Yağış: 41 mm (metrekareye 41 kg). 1 Ekim'den bu yana 298 mm; uzun yıllar ortalamasının %75'i, ortalamanın altında.",
      "Bu dönemde don olmadı; en düşük 6 °C (2 Mayıs).",
      "En yüksek sıcaklık 40 °C (2 Temmuz). 38 °C'yi geçen 6 gün oldu.",
    ]);
    expect(box.note).toBe(`${NOTE} ${HOLLOWS}`);
  });

  it("spring visit (end of April): frost in the late window, no hollows sentence in the note", () => {
    const s = summary("2026-03-28", "2026-04-29", {
      precip: { total_mm: 52.2, water_year_mm: 401.6, water_year_ratio_pct: 94.8 },
      temp: { min_c: -1.5, min_day: "2026-04-06", max_c: 24, max_day: "2026-04-28" },
      frost: {
        nights: 2,
        late_nights: [
          { day: "2026-04-06", t_min_c: -1.5 },
          { day: "2026-04-07", t_min_c: -0.4 },
        ],
        late_alert_nights: [
          { day: "2026-04-06", t_min_c: -1.5 },
          { day: "2026-04-07", t_min_c: -0.4 },
        ],
        period_overlaps_late_window: true,
      },
    });
    const box = weatherBoxLines(s, { season: "spring" })!;
    expect(box.period).toBe("27 Mart – 29 Nisan (33 gün)");
    expect(box.lines).toEqual([
      "Yağış: 52 mm (metrekareye 52 kg). 1 Ekim'den bu yana 402 mm; uzun yıllar ortalamasına yakın (%95).",
      "Bu dönemde 2 gece don oldu; en düşük −1,5 °C (6 Nisan). Bahçenin çukur yerlerinde daha soğuk olmuş olabilir.",
    ]);
    expect(box.note).toBe(NOTE);
  });

  it("winter visit (January) with the chill line, elevation and preliminary days", () => {
    const s = summary("2025-10-15", "2026-01-16", {
      cell: { id: "c", distance_m: 4100, elevation_diff_m: -248 },
      coverage: { days_with_data: 94, ratio: 1, preliminary_days: 4 },
      precip: { total_mm: 168.4, water_year_mm: 175.2, water_year_ratio_pct: 79.6 },
      temp: { min_c: -7.2, min_day: "2026-01-09", max_c: 24, max_day: "2025-10-15" },
      frost: { nights: 23, winter_nights: 23 },
      chill: {
        season_from: "2025-11-01",
        through: "2026-01-16",
        hours: 858,
        hours_normal: 820,
        hours_ratio_pct: 104.6,
        season_complete: false,
        coverage: 1,
      },
    });
    const box = weatherBoxLines(s, { season: "winter" })!;
    expect(box.period).toBe("14 Ekim – 16 Ocak (94 gün)");
    expect(box.lines).toEqual([
      "Yağış: 168 mm (metrekareye 168 kg). 1 Ekim'den bu yana 175 mm; uzun yıllar ortalamasının %80'i, ortalamanın altında.",
      "En düşük sıcaklık −7 °C (9 Ocak). 23 gece don oldu.",
      "Soğuklama: 1 Kasım'dan bu yana 0–7,2 °C arasında 860 saat geçti; uzun yıllar ortalamasına yakın (%105). Birikim Şubat sonuna kadar sürer.",
    ]);
    expect(box.note).toBe(
      `${NOTE} ${HOLLOWS} Bahçeniz bu bölgenin ortalama yüksekliğinden yaklaşık 250 m daha alçakta; sıcaklıklar burada yazılandan farklı olabilir. Son 4 günün verisi geçicidir.`,
    );
  });

  it("March visit (Kapsamlı #2): the closing chill sentence", () => {
    const s = summary("2026-01-17", "2026-03-25", {
      frost: { nights: 9, period_overlaps_late_window: true },
      chill: {
        season_from: "2025-11-01",
        through: "2026-02-28",
        hours: 1423,
        hours_ratio_pct: 99.2,
        season_complete: true,
        coverage: 1,
      },
    });
    const box = weatherBoxLines(s, { season: "winter" })!;
    expect(box.lines[2]).toBe(
      "Bu kışın soğuklaması (1 Kasım – 28 Şubat): 0–7,2 °C arasında 1.420 saat; uzun yıllar ortalamasına yakın (%100).",
    );
    // March: the late frost line takes the winter line's place.
    expect(box.lines[1]).toMatch(/^Bu dönemde don olmadı/);
    expect(box.lines).toHaveLength(3);
  });

  it("missing data on the precipitation line", () => {
    const s = summary("2026-02-28", "2026-04-29", {
      coverage: { days_with_data: 40, ratio: 40 / 61, preliminary_days: 0 },
    });
    expect(s.period.days).toBe(61);
    const box = weatherBoxLines(s, { season: "spring" })!;
    expect(box.lines[0]).toBe("Yağış: veri eksik (bu dönemin 61 gününden 40'ının verisi var).");
  });
});

describe("weatherBoxLines: edge cases", () => {
  it("shows no box without any data", () => {
    const s = summary("2026-03-28", "2026-04-29", {
      source: null,
      cell: null,
      coverage: { days_with_data: 0, ratio: 0, preliminary_days: 0 },
      precip: { total_mm: null, water_year_mm: null },
    });
    expect(weatherBoxLines(s, { season: "spring" })).toBeNull();
  });

  it("low coverage: every line says veri eksik, temperature in one line", () => {
    const s = summary("2026-04-29", "2026-07-09", {
      coverage: { days_with_data: 30, ratio: 30 / 72, preliminary_days: 0 },
      frost: { period_overlaps_late_window: true },
      heat: { period_overlaps_summer: true },
    });
    const box = weatherBoxLines(s, { season: "summer" })!;
    expect(box.lines).toEqual([
      "Yağış: veri eksik (bu dönemin 72 gününden 30'unun verisi var).",
      "Sıcaklık: veri eksik (bu dönemin 72 gününden 30'unun verisi var).",
    ]);
    expect(box.note).toBe(`${NOTE} ${HOLLOWS}`);
  });

  it("low chill coverage", () => {
    const s = summary("2025-10-15", "2026-01-16", {
      chill: { season_from: "2025-11-01", through: "2026-01-16", hours: 300, coverage: 0.5 },
    });
    const box = weatherBoxLines(s, { season: "winter" })!;
    expect(box.lines[2]).toBe(
      "Soğuklama: veri eksik (1 Kasım'dan bu yana geçen 77 günden 39'unun verisi var).",
    );
  });

  it("leaves out the ratio without a normal and the water year without its coverage", () => {
    const noNormal = summary("2026-03-28", "2026-04-29", {
      precip: {
        total_mm: 52,
        water_year_mm: 402,
        water_year_normal_mm: null,
        water_year_ratio_pct: null,
      },
    });
    expect(weatherBoxLines(noNormal, { season: "spring" })!.lines[0]).toBe(
      "Yağış: 52 mm (metrekareye 52 kg). 1 Ekim'den bu yana 402 mm.",
    );
    const thin = summary("2026-03-28", "2026-04-29", {
      precip: { total_mm: 52, water_year_mm: 120, water_year_coverage: 0.5 },
    });
    expect(weatherBoxLines(thin, { season: "spring" })!.lines[0]).toBe(
      "Yağış: 52 mm (metrekareye 52 kg).",
    );
  });

  it("above the band", () => {
    const s = summary("2026-03-28", "2026-04-29", {
      precip: { total_mm: 80, water_year_mm: 520, water_year_ratio_pct: 131 },
    });
    expect(weatherBoxLines(s, { season: "spring" })!.lines[0]).toBe(
      "Yağış: 80 mm (metrekareye 80 kg). 1 Ekim'den bu yana 520 mm; uzun yıllar ortalamasının %130'u, ortalamanın üstünde.",
    );
  });

  it("chill without a normal; no chill line outside winter", () => {
    const s = summary("2025-10-15", "2026-01-16", {
      chill: { season_from: "2025-11-01", through: "2026-01-16", hours: 655, coverage: 1 },
    });
    expect(weatherBoxLines(s, { season: "winter" })!.lines[2]).toBe(
      "Soğuklama: 1 Kasım'dan bu yana 0–7,2 °C arasında 660 saat geçti. Birikim Şubat sonuna kadar sürer.",
    );
    expect(weatherBoxLines(s, { season: "harvest" })!.lines).toHaveLength(2);
  });

  it("29 February: the leap-year season ends on 29 Şubat", () => {
    const s = summary("2028-01-20", "2028-03-20", {
      frost: { period_overlaps_late_window: true },
      chill: {
        season_from: "2027-11-01",
        through: "2028-02-29",
        hours: 1180,
        hours_ratio_pct: 84,
        season_complete: true,
        coverage: 1,
      },
    });
    expect(weatherBoxLines(s, { season: "winter" })!.lines[2]).toBe(
      "Bu kışın soğuklaması (1 Kasım – 29 Şubat): 0–7,2 °C arasında 1.180 saat; uzun yıllar ortalamasının %85'i, ortalamanın altında.",
    );
  });

  it("a period meeting two windows: late frost and summer, at most four lines", () => {
    const s = summary("2026-04-20", "2026-07-10", {
      temp: { min_c: 3.4, min_day: "2026-04-22", max_c: 37.6, max_day: "2026-07-08" },
      frost: {
        late_alert_nights: [{ day: "2026-04-25", t_min_c: 1.6 }],
        period_overlaps_late_window: true,
      },
      heat: { hot_days: 0, period_overlaps_summer: true },
    });
    const box = weatherBoxLines(s, { season: "summer" })!;
    expect(box.lines).toEqual([
      "Yağış: 10 mm (metrekareye 10 kg). 1 Ekim'den bu yana 100 mm; uzun yıllar ortalamasına yakın (%100).",
      "Bu dönemde don olmadı; en düşük 1,6 °C (25 Nisan).",
      "En yüksek sıcaklık 38 °C (8 Temmuz). 38 °C'yi geçen gün olmadı.",
    ]);
  });

  it("frost-free late window without daily rows or alert nights falls back to the period minimum", () => {
    const inWindow = summary("2026-04-20", "2026-06-10", {
      temp: { min_c: 4.4, min_day: "2026-05-03", max_c: 30, max_day: "2026-06-01" },
      frost: { period_overlaps_late_window: true },
      heat: { period_overlaps_summer: true },
    });
    expect(weatherBoxLines(inWindow, { season: "spring" })!.lines[1]).toBe(
      "Bu dönemde don olmadı; en düşük 4 °C (3 Mayıs).",
    );
    const outside = summary("2026-05-10", "2026-07-10", {
      temp: { min_c: 9, min_day: "2026-06-01", max_c: 30, max_day: "2026-07-01" },
      frost: { period_overlaps_late_window: true },
      heat: { period_overlaps_summer: true },
    });
    expect(weatherBoxLines(outside, { season: "summer" })!.lines[1]).toBe("Bu dönemde don olmadı.");
  });

  it("summer and winter together (autumn period), and no temperature line in a plain October period", () => {
    const autumn = summary("2026-09-10", "2026-11-20", {
      temp: { min_c: -0.4, min_day: "2026-11-18", max_c: 33, max_day: "2026-09-12" },
      frost: { nights: 1 },
      heat: { period_overlaps_summer: true },
    });
    expect(weatherBoxLines(autumn, { season: "winter" })!.lines.slice(1, 3)).toEqual([
      "En yüksek sıcaklık 33 °C (12 Eylül). 38 °C'yi geçen gün olmadı.",
      "En düşük sıcaklık −0,4 °C (18 Kasım). 1 gece don oldu.",
    ]);
    const october = summary("2026-10-02", "2026-10-30");
    expect(weatherBoxLines(october, { season: "harvest" })!.lines).toHaveLength(1);
  });

  it("winter without frost", () => {
    const s = summary("2026-11-05", "2026-12-20", {
      temp: { min_c: 2.04, min_day: "2026-12-11", max_c: 18, max_day: "2026-11-05" },
    });
    expect(weatherBoxLines(s, { season: "harvest" })!.lines[1]).toBe(
      "En düşük sıcaklık 2,0 °C (11 Aralık). Bu dönemde don olmadı.",
    );
  });

  it("synthetic source and a higher garden", () => {
    const s = summary("2026-03-28", "2026-04-29", {
      source: "synthetic",
      cell: { id: "c", distance_m: 10, elevation_diff_m: 312 },
    });
    expect(weatherBoxLines(s, { season: "spring" })!.note).toBe(
      "Sentetik demo verisi; gerçek hava değildir. Değerler bahçenizin bulunduğu yaklaşık 9 km'lik bölgenin ortalamasıdır, bahçenizde ölçülmedi. Bahçenin çukur ya da yüksek yerlerinde sıcaklık birkaç derece farklı olabilir. Bahçeniz bu bölgenin ortalama yüksekliğinden yaklaşık 310 m daha yüksekte; sıcaklıklar burada yazılandan farklı olabilir.",
    );
  });

  it("no elevation sentence at or under the threshold or without a difference", () => {
    const at = summary("2026-03-28", "2026-04-29", {
      cell: { id: "c", distance_m: 10, elevation_diff_m: -200 },
    });
    expect(weatherBoxLines(at, { season: "spring" })!.note).toBe(`${NOTE} ${HOLLOWS}`);
  });

  it("reads thresholds from the params", () => {
    const s = summary("2026-06-01", "2026-07-10", {
      params: { ...PARAMS, hot_day_tmax_c: 35, coverage_min: 0.95 },
      coverage: { days_with_data: 39, ratio: 39 / 40, preliminary_days: 0 },
      temp: { min_c: 14, min_day: "2026-06-02", max_c: 37, max_day: "2026-07-02" },
      heat: { hot_days: 3, period_overlaps_summer: true },
    });
    expect(weatherBoxLines(s, { season: "summer" })!.lines[1]).toBe(
      "En yüksek sıcaklık 37 °C (2 Temmuz). 35 °C'yi geçen 3 gün oldu.",
    );
    const strict = { ...s, coverage: { ...s.coverage, ratio: 0.9, days_with_data: 36 } };
    expect(weatherBoxLines(strict, { season: "summer" })!.lines[0]).toMatch(/^Yağış: veri eksik/);
  });
});

describe("weatherBoxLines: the ended water year in the first 60 days (8.10)", () => {
  // A harvest visit: the new water year began on 1 October 2026.
  const at = (to: string) =>
    summary("2026-09-20", to, {
      precip: {
        total_mm: 18.2,
        water_year_from: "2026-10-01",
        water_year_mm: 9,
        water_year_normal_mm: 30,
        water_year_ratio_pct: 30,
      },
    });
  const ended: EndedWaterYear = {
    from: "2025-10-01",
    to: "2026-09-30",
    mm: 412.3,
    ratioPct: 80.4,
    coverage: 1,
  };
  const EXAMPLE =
    "Yağış: 18 mm (metrekareye 18 kg). Geçen su yılı (1 Ekim 2025 – 30 Eylül 2026): 412 mm; uzun yıllar ortalamasının %80'i, ortalamanın altında.";
  const line = (to: string, e: EndedWaterYear | null) =>
    weatherBoxLines(at(to), { season: "harvest", endedWaterYear: e })!.lines[0];

  it("the example of the methodology, on 1 October and on days 59 and 60", () => {
    for (const to of ["2026-10-01", "2026-11-28", "2026-11-29"]) {
      expect(endedWaterYear(at(to))).toEqual({ from: "2025-10-01", to: "2026-09-30" });
      expect(line(to, ended)).toBe(EXAMPLE);
    }
  });

  it("day 61: the new water year again", () => {
    expect(endedWaterYear(at("2026-11-30"))).toBeNull();
    expect(line("2026-11-30", ended)).toBe(
      "Yağış: 18 mm (metrekareye 18 kg). 1 Ekim'den bu yana 9 mm; uzun yıllar ortalamasının %30'u, ortalamanın altında.",
    );
  });

  it("veri eksik under coverage_min or without data, no ratio without a normal", () => {
    expect(line("2026-10-20", { ...ended, coverage: 0.5 })).toBe(
      "Yağış: 18 mm (metrekareye 18 kg). Geçen su yılı (1 Ekim 2025 – 30 Eylül 2026): veri eksik (365 günden 183'ünün verisi var).",
    );
    expect(line("2026-10-20", null)).toBe(
      "Yağış: 18 mm (metrekareye 18 kg). Geçen su yılı (1 Ekim 2025 – 30 Eylül 2026): veri eksik (365 günden 0'ının verisi var).",
    );
    expect(line("2026-10-20", { ...ended, ratioPct: null })).toBe(
      "Yağış: 18 mm (metrekareye 18 kg). Geçen su yılı (1 Ekim 2025 – 30 Eylül 2026): 412 mm.",
    );
  });

  it("the period's own sentence is unchanged when its coverage is low", () => {
    const thin = at("2026-10-20");
    const s = { ...thin, coverage: { ...thin.coverage, days_with_data: 3, ratio: 0.1 } };
    expect(weatherBoxLines(s, { season: "harvest", endedWaterYear: ended })!.lines[0]).toBe(
      "Yağış: veri eksik (bu dönemin 31 gününden 3'ünün verisi var).",
    );
  });

  it("reads the threshold from the params; a leap year's ended water year", () => {
    const s = at("2026-11-30");
    expect(endedWaterYear({ ...s, params: { ...s.params, water_year_min_days: 61 } })).toEqual({
      from: "2025-10-01",
      to: "2026-09-30",
    });
    const leap = summary("2028-10-01", "2028-10-10", {
      precip: { water_year_from: "2028-10-01" },
    });
    expect(endedWaterYear(leap)).toEqual({ from: "2027-10-01", to: "2028-09-30" });
  });
});

describe("late window helpers", () => {
  it("winter window ends the day before the late frost window", () => {
    expect(winterWindow(PARAMS)).toEqual({ from: "11-01", to: "03-14" });
  });

  it("coldest night inside the window, first day on ties", () => {
    const row = (day: string, t: number) => ({
      day,
      t_min_c: t,
      t_max_c: t + 10,
      t_mean_c: t + 5,
      precip_mm: 0,
      et0_mm: null,
      chill_hours: null,
      chill_portions: null,
      status: "final",
    });
    expect(
      lateWindowMinimum(
        [
          row("2026-03-10", -4),
          row("2026-04-02", 3.1),
          row("2026-04-09", 3.1),
          row("2026-05-20", 1),
        ],
        PARAMS,
      ),
    ).toEqual({ day: "2026-04-02", t_min_c: 3.1 });
    expect(lateWindowMinimum([row("2026-06-01", 9)], PARAMS)).toBeNull();
  });

  it("the range to read spans the window parts, at most max_daily_days", () => {
    expect(lateWindowRange({ from: "2026-04-29", to: "2026-07-09" }, PARAMS)).toEqual({
      from: "2026-04-29",
      to: "2026-05-15",
    });
    expect(lateWindowRange({ from: "2026-05-01", to: "2027-04-01" }, PARAMS)).toEqual({
      from: "2026-05-01",
      to: "2027-04-01",
    });
    expect(lateWindowRange({ from: "2025-03-20", to: "2027-04-01" }, PARAMS)).toEqual({
      from: "2026-02-26",
      to: "2027-04-01",
    });
    expect(lateWindowRange({ from: "2026-06-01", to: "2026-09-01" }, PARAMS)).toBeNull();
  });
});
