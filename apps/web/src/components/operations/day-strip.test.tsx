import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { workDays } from "@/lib/workability/data";
import type { Activity } from "@/lib/workability/types";
import { makeCell, PLACE, type CellOptions } from "../../../tests/workability-forecast";
import { DayStrip } from "./day-strip";
import { ServiceDateField } from "./service-date-field";
import { VerdictBadge } from "./verdict";

const NOW = "2026-03-10T03:00:00Z";

function data(activity: Activity, o: Partial<CellOptions> = {}, platform: string | null = null) {
  const now = o.now ?? NOW;
  return workDays({ asOf: now, ...PLACE, cell: makeCell({ ...o, now }) }, activity, platform);
}

const wet = { rain: (o: number) => (o === -1 ? 25 : 0) };

const tabs = (html: string) => html.split("<button").slice(1);
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

describe("day strip", () => {
  it("a tab per day with its verdict in words; day 6-9 marked as a trend", () => {
    const html = renderToStaticMarkup(<DayStrip data={data("mowing", wet)} />);
    const days = tabs(html);
    expect(days).toHaveLength(10);
    expect(text(days[1])).toContain("Çar 11 Mar Uygun değil");
    expect(days[1]).toContain('data-verdict="unsuitable"');
    expect(text(days[0])).toContain("Bugün");
    expect(days.filter((d) => d.includes('data-trend="true"'))).toHaveLength(4);
    expect(text(days[6])).toContain("eğilim");
  });

  it("opens the day in the form, else the planned one, else today", () => {
    const strip = data("scan");
    const selected = (html: string) =>
      tabs(html).find((d) => d.includes('aria-selected="true"')) as string;
    const of = (props: { chosen?: string; planned?: string }) =>
      selected(renderToStaticMarkup(<DayStrip data={strip} {...props} />));
    expect(of({ chosen: "2026-03-12", planned: "2026-03-11" })).toContain("2026-03-12");
    expect(text(of({ chosen: "2026-03-12", planned: "2026-03-11" }))).toContain("Seçili");
    expect(text(of({ planned: "2026-03-11" }))).toContain("Planlı");
    expect(of({})).toContain("2026-03-10");
    expect(of({ planned: "2026-05-01" })).toContain("2026-03-10");
  });

  it("only the open day is a tab stop, and it labels the panel", () => {
    const html = renderToStaticMarkup(<DayStrip data={data("scan")} chosen="2026-03-12" />);
    const stops = html.match(/role="tab"[^>]*tabindex="0"/g);
    expect(stops).toHaveLength(1);
    expect(html.match(/role="tab"[^>]*tabindex="-1"/g)).toHaveLength(9);
    const id = /id="([^"]+-tab-2)"/.exec(html)?.[1];
    expect(html).toContain(`aria-labelledby="${id}"`);
  });

  it("shows hours, reasons with their level, and both carriers when they differ", () => {
    const html = renderToStaticMarkup(<DayStrip data={data("scan", wet)} chosen="2026-03-11" />);
    const panel = text(html.slice(html.indexOf('role="tabpanel"')));
    expect(panel).toContain("ATV/robot: uygun değil · yürüyerek: riskli");
    expect(panel).toContain("Engel: Zemin çamurlu olabilir (ıslaklık 20,0 mm, eşik 10 mm).");
    expect(panel).toContain("Yürüyerek: riskli · En uygun saatler: 08.00–18.00");
    expect(panel).toContain("Risk: Zemin çamurlu olabilir");
    const atv = renderToStaticMarkup(<DayStrip data={data("scan", wet, "atv")} />);
    expect(atv).not.toContain("ürüyerek");
  });

  it("the note, what the engine does not know, and the attribution with its links", () => {
    const html = renderToStaticMarkup(<DayStrip data={data("scan")} />);
    expect(text(html)).toContain(
      "Tahmin yaklaşık 9 km'lik bir alan içindir. Son karar sahada verilir.".replace("'", "&#x27;"),
    );
    expect(text(html)).toContain("en az 3 hafta");
    expect(html).toContain("https://creativecommons.org/licenses/by/4.0/");
    expect(html).toContain("https://api.met.no/");
    expect(text(html)).toContain("workability-v1");
    const synthetic = renderToStaticMarkup(
      <DayStrip data={{ ...data("scan")!, source: "synthetic" }} />,
    );
    expect(synthetic).toContain("Sentetik tahmin");
    expect(synthetic).not.toContain("MET Norway");
  });

  it("mowing in June-October asks for the official bans", () => {
    const june = renderToStaticMarkup(
      <DayStrip data={data("mowing", { now: "2026-06-10T03:00:00Z" })} />,
    );
    expect(june).toContain("valilik ve orman idaresinin");
    expect(renderToStaticMarkup(<DayStrip data={data("mowing")} />)).not.toContain("valilik");
  });

  it("a planned day past the forecast is named", () => {
    const html = renderToStaticMarkup(<DayStrip data={data("scan")} planned="2026-05-01" />);
    expect(text(html)).toContain("tahminin dışında");
  });

  it("without a forecast says so", () => {
    const html = renderToStaticMarkup(<DayStrip data={null} />);
    expect(text(html)).toContain("Tahmin yok");
    expect(html).not.toContain("tablist");
  });
});

describe("the service's day", () => {
  const field = (d: Parameters<typeof ServiceDateField>[0]["data"]) =>
    renderToStaticMarkup(
      <ServiceDateField
        data={d}
        planned={null}
        initial="2026-03-12"
        min="2026-03-10"
        max="2027-03-10"
      />,
    );
  it("keeps the date field with a forecast, without one and for other services", () => {
    for (const d of [data("mowing"), null, undefined]) {
      expect(field(d)).toContain('id="service-scheduled-date"');
      expect(field(d)).toContain('value="2026-03-12"');
    }
    expect(field(data("mowing"))).toContain("tablist");
    expect(field(null)).toContain("Tahmin yok");
    expect(field(undefined)).not.toContain("Tahmin yok");
  });
});

it("a verdict is an icon and a word", () => {
  for (const [verdict, word] of [
    ["suitable", "Uygun"],
    ["risky", "Riskli"],
    ["unsuitable", "Uygun değil"],
    [null, "Veri yok"],
  ] as const) {
    const html = renderToStaticMarkup(<VerdictBadge verdict={verdict} />);
    expect(html).toContain("<svg");
    expect(text(html)).toBe(word);
  }
});

describe("day strip, workability-v3", () => {
  it("shows the robot's hour slots, the night and the sunset", () => {
    const now = "2026-06-15T00:00:00Z";
    const strip = data("spraying", {
      now,
      at: (s) => (s.offset === 1 && s.hour >= 20 ? { cloud: 90, w: 3.5 } : undefined),
    });
    const html = renderToStaticMarkup(<DayStrip data={strip} chosen="2026-06-16" />);
    const panel = text(html.slice(html.indexOf('data-testid="day-strip-panel"')));
    expect(panel).toContain("Çalışılabilir saatler:");
    expect(panel).toContain("07.00–20.00");
    expect(panel).toContain("20.00–23.00 (riskli, gece)");
    expect(panel).toMatch(/Gün batımı 19\.\d\d; sonrası gece\./);
    expect(html).toContain('data-testid="forecast-robot-hours"');
    expect(text(html)).toContain("Kurallar workability-v3");
  });
});
