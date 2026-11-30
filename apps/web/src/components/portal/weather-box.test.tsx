import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { weatherBoxLines } from "@/lib/weather/box";
import { summary } from "../../../tests/weather-summaries";
import { WeatherBoxView } from "./weather-box";

// "Ziyaretler arası hava" on the report card: a titled block with the period,
// one paragraph per line and the note.
describe("WeatherBoxView", () => {
  it("renders the title with the period, the lines and the note", () => {
    const box = weatherBoxLines(
      summary("2025-10-15", "2026-01-16", {
        temp: { min_c: -7.2, min_day: "2026-01-09", max_c: 24, max_day: "2025-10-15" },
        frost: { nights: 23 },
      }),
      { season: "harvest" },
    )!;
    const html = renderToStaticMarkup(<WeatherBoxView box={box} />);
    expect(html).toContain('aria-labelledby="hava-baslik"');
    expect(html).toContain("Ziyaretler arası hava");
    expect(html).toContain("14 Ekim – 16 Ocak (94 gün)");
    expect(html.match(/data-testid="weather-line"/g)).toHaveLength(2);
    expect(html).toContain("En düşük sıcaklık −7 °C (9 Ocak). 23 gece don oldu.");
    expect(html).toContain("Kaynak: Copernicus ERA5-Land.");
  });
});
