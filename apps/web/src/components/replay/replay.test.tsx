import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { replayText as T } from "@/lib/i18n/messages/replay";
import { replayFrame } from "@/lib/replay/frame";
import { buildTimeline, type HourlyRow } from "@/lib/replay/timeline";
import type { PolygonGeometry } from "@/lib/map/geo";
import type { FlowField } from "@/lib/terrain/flow";
import { ReplayBar, ReplayPanel } from "./replay-bar";
import { frostArea, WindBadge } from "./replay-layers";

// Synthetic hours only; no DOM, no map, no database.

const utc = (iso: string) => Date.parse(iso);
const RANGE = { from: utc("2025-04-04T00:00:00Z"), to: utc("2025-04-04T03:00:00Z") };
const PLACE = { lat: 37.06, lon: 37.38 };

function rows(source = "era5_land", status = "final"): HourlyRow[] {
  return [0, 1, 2, 3].map((h) => ({
    hour_utc: new Date(RANGE.from + h * 3_600_000).toISOString(),
    t_c: -1 - h * 0.3,
    dewpoint_c: -3,
    precip_mm: h === 2 ? 4 : 0,
    wind_u_ms: 1.414,
    wind_v_ms: -1.414,
    status,
    source,
    dataset: "x",
  }));
}

const noop = () => {};
// renderToStaticMarkup escapes the apostrophe.
const escape = (text: string) => text.replaceAll("'", "&#x27;");
function panel(over: Partial<Parameters<typeof ReplayPanel>[0]> = {}) {
  const timeline = buildTimeline(rows(), RANGE);
  return renderToStaticMarkup(
    <ReplayPanel
      status="ready"
      timeline={timeline}
      index={2}
      playing={false}
      speed={1}
      reduced={false}
      text="metin"
      announced="duyuru"
      hasLight
      onIndex={noop}
      onPlay={noop}
      onPause={noop}
      onSpeed={noop}
      {...over}
    />,
  );
}

describe("ReplayBar", () => {
  it("is a single button until opened", () => {
    const html = renderToStaticMarkup(
      <ReplayBar parcelId="p" place={PLACE} onFrame={noop} hasLight={false} />,
    );
    expect(html).toContain(T.open);
    expect(html).toContain('data-testid="replay-open"');
    expect(html).not.toContain("replay-bar");
  });
});

describe("ReplayPanel", () => {
  it("says so when the range has no hourly data", () => {
    const html = panel({ timeline: buildTimeline([], RANGE) });
    expect(html).toContain(T.noData);
    expect(html).toContain('role="status"');
    expect(html).not.toContain("replay-scrubber");
  });

  it("says so when the read fails", () => {
    expect(panel({ status: "error", timeline: null })).toContain(T.error);
  });

  it("draws the chart with the 0 °C line, the rain bar and the playhead", () => {
    const html = panel();
    expect(html).toContain('data-testid="replay-chart"');
    expect(html).toContain('data-testid="replay-zero"');
    expect(html).toContain('data-testid="replay-playhead"');
    expect(html.match(/<rect /g)).toHaveLength(1);
    expect(html).toContain("Türkiye saati");
  });

  it("has a labelled keyboard scrubber and a polite live region", () => {
    const html = panel();
    expect(html).toMatch(/type="range"[^>]*min="0"[^>]*max="3"/);
    expect(html).toContain(`aria-label="${T.scrubber}"`);
    expect(html).toContain('aria-valuetext="metin"');
    expect(html).toContain(T.scrubberHelp);
    expect(html).toMatch(/aria-live="polite"[^>]*>duyuru</);
    expect(html).toContain(T.play);
    expect(html).not.toContain(T.pause);
    expect(panel({ playing: true })).toContain(T.pause);
  });

  it("speeds of 1 and 3 hours a second", () => {
    const html = panel();
    expect(html).toContain(T.speeds[1]);
    expect(html).toContain(T.speeds[3]);
  });

  it("notes the source, the frost and, with reduced motion, the manual scrubber", () => {
    const html = panel();
    expect(html).toContain(escape(T.source));
    expect(html).toContain(T.frostNote);
    expect(html).toContain(T.legend.light);
    expect(html).not.toContain(T.reducedMotion);
    expect(panel({ reduced: true })).toContain(T.reducedMotion);
    expect(panel({ hasLight: false })).not.toContain(T.legend.light);
    const synthetic = panel({ timeline: buildTimeline(rows("synthetic", "preliminary"), RANGE) });
    expect(synthetic).toContain(T.sourceSynthetic);
    expect(synthetic).toContain(T.preliminary);
    expect(synthetic).not.toContain(escape(T.source));
  });

  it("uses no risk wording in the owner copy", () => {
    const all = JSON.stringify(T).toLocaleLowerCase("tr");
    for (const word of ["risk", "tehlike", "hasar", "zarar", "uyarı"]) {
      expect(all).not.toContain(word);
    }
  });
});

describe("map overlays", () => {
  it("the wind badge points where the wind blows and names where it comes from", () => {
    const frame = replayFrame(buildTimeline(rows(), RANGE), 0, PLACE);
    const html = renderToStaticMarkup(<WindBadge frame={frame} />);
    expect(html).toContain('aria-label="Rüzgâr KB yönünden, 2 m/sn"');
    expect(html).toContain("rotate(135)");
    expect(renderToStaticMarkup(<WindBadge frame={null} />)).toBe("");
  });

  it("the frost covers the boundary, else the terrain field's square", () => {
    const boundary: PolygonGeometry = {
      type: "Polygon",
      coordinates: [
        [
          [37, 37],
          [37.001, 37],
          [37.001, 37.001],
          [37, 37],
        ],
      ],
    };
    expect(frostArea(boundary, null)?.geometry).toBe(boundary);
    const field: FlowField = {
      bbox: [37, 37, 37.01, 37.01],
      cols: 1,
      rows: 1,
      dir: [0],
      speed: [0],
      acc: [0],
    };
    expect(frostArea(null, field)?.geometry.coordinates[0]).toHaveLength(5);
    expect(frostArea(null, null)).toBeNull();
  });
});
