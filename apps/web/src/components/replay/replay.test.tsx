import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { replayText as T } from "@/lib/i18n/messages/replay";
import { replayFrame } from "@/lib/replay/frame";
import { buildTimeline, type HourlyRow } from "@/lib/replay/timeline";
import type { PolygonGeometry } from "@/lib/map/geo";
import type { FlowField } from "@/lib/terrain/flow";
import { ReplayBar, ReplayPanel } from "./replay-bar";
import {
  frostArea,
  paintReplay,
  type ReplayMap,
  setupReplay,
  startReplayRain,
  WindBadge,
} from "./replay-layers";
import { terrainDropsOn } from "@/components/map/terrain-layers";
import { NIGHT_ALPHA } from "@/lib/replay/light";
import type { TerrainField } from "@/lib/terrain/layers";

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
      hasRain
      audience="owner"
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
      <ReplayBar
        parcelId="p"
        place={PLACE}
        onFrame={noop}
        hasLight={false}
        hasRain={false}
        audience="owner"
      />,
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
    // The help text is tied to the scrubber by a generated id.
    const help = html.match(/aria-describedby="([^"]+)"/)![1]!;
    expect(html).toContain(`id="${help}"`);
    expect(html).toMatch(/aria-live="polite"[^>]*>duyuru</);
    expect(html).toContain(T.play);
    expect(html).not.toContain(T.pause);
    expect(panel({ playing: true })).toContain(T.pause);
  });

  it("keeps the old chart and says it is loading while a new range loads", () => {
    const html = panel({ status: "loading" });
    expect(html).toContain('data-testid="replay-loading"');
    expect(html).toContain(T.loadingShort);
    expect(html).toContain('data-testid="replay-chart"');
    expect(panel()).not.toContain("replay-loading");
    expect(panel({ status: "loading", timeline: null })).toContain(T.loading);
  });

  it("speaks to the owner and neutrally to staff", () => {
    expect(panel()).toContain(escape(T.source.owner));
    const staff = panel({ audience: "staff" });
    expect(staff).toContain(escape(T.source.staff));
    expect(staff).toContain("bahçede ölçülmedi");
    expect(staff).not.toContain("bahçeniz");
    expect(T.intro.staff).toContain("bahçenin");
    expect(T.intro.staff).not.toContain("bahçeniz");
  });

  it("shows the rain legend only when there is a water field", () => {
    expect(panel()).toContain(T.legend.rain);
    expect(panel({ hasRain: false })).not.toContain(T.legend.rain);
    expect(panel({ hasRain: false, hasLight: false })).toContain(T.legend.night);
  });

  it("speeds of 1 and 3 hours a second", () => {
    const html = panel();
    expect(html).toContain(T.speeds[1]);
    expect(html).toContain(T.speeds[3]);
  });

  it("notes the source, the frost and, with reduced motion, the manual scrubber", () => {
    const html = panel();
    expect(html).toContain(escape(T.source.owner));
    expect(html).toContain(T.frostNote);
    expect(html).toContain(T.legend.light);
    expect(html).not.toContain(T.reducedMotion);
    expect(panel({ reduced: true })).toContain(T.reducedMotion);
    expect(panel({ hasLight: false })).not.toContain(T.legend.light);
    const synthetic = panel({ timeline: buildTimeline(rows("synthetic", "preliminary"), RANGE) });
    expect(synthetic).toContain(T.sourceSynthetic);
    expect(synthetic).toContain(T.preliminary);
    expect(synthetic).not.toContain(escape(T.source.owner));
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

  it("the wind badge says calm, like the readout, when the speed rounds to 0", () => {
    const still = rows().map((r) => ({ ...r, wind_u_ms: 0.2, wind_v_ms: -0.2 }));
    const frame = replayFrame(buildTimeline(still, RANGE), 0, PLACE);
    const html = renderToStaticMarkup(<WindBadge frame={frame} />);
    expect(html).toContain(`aria-label="${T.windCalmLabel}"`);
    expect(html).toContain(T.windCalm);
    expect(html).not.toContain("<svg");
    expect(html).not.toContain("m/sn");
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

// A recording stand-in for MapLibre's map: sources, layers and paint values.
function fakeMap() {
  const layers = new Map<string, { paint: Record<string, unknown> }>();
  const sources = new Map<string, { data?: unknown; images: string[]; coordinates?: unknown }>();
  const map = {
    layers,
    sources,
    addSource(id: string, spec: { data?: unknown; url?: string; coordinates?: unknown }) {
      sources.set(id, {
        data: spec.data,
        images: spec.url ? [spec.url] : [],
        coordinates: spec.coordinates,
      });
    },
    addLayer(spec: { id: string; paint?: Record<string, unknown> }) {
      layers.set(spec.id, { paint: { ...spec.paint } });
    },
    getLayer: (id: string) => layers.get(id),
    getSource(id: string) {
      const src = sources.get(id);
      if (!src) return undefined;
      return {
        coordinates: src.coordinates,
        updateImage: ({ url }: { url: string }) => src.images.push(url),
        setData: (data: unknown) => (src.data = data),
      };
    },
    removeLayer: (id: string) => layers.delete(id),
    removeSource: (id: string) => sources.delete(id),
    setPaintProperty(id: string, name: string, value: unknown) {
      layers.get(id)!.paint[name] = value;
    },
  };
  return map;
}

describe("replay layers on the map", () => {
  const terrain: TerrainField = {
    bbox: [37.37, 37.05, 37.373, 37.0527],
    cols: 3,
    rows: 3,
    dir: Array(9).fill(0),
    speed: Array(9).fill(0),
    acc: Array(9).fill(0),
    elev: [0, 200, 0, 0, 200, 0, 0, 200, 0],
    elev_min_m: 850,
    slope: Array(9).fill(0),
  };
  const png = (cols: number, rows: number, px: Uint8ClampedArray) =>
    `png:${cols}x${rows}:${Array.from(px).join(",")}`;
  // 4 April 2025, 05:00 local: before dawn (the sun about 12° down), −1.6 °C.
  const night = replayFrame(buildTimeline(rows(), RANGE), 2, PLACE);

  it("tints the whole viewport at night, also without elevation", () => {
    const map = fakeMap();
    setupReplay(map as unknown as ReplayMap, { terrain: null, area: null, png });
    paintReplay(map as unknown as ReplayMap, null, night, png);
    const tint = map.layers.get("replay-night")!;
    expect(tint.paint["fill-opacity"]).toBeCloseTo(NIGHT_ALPHA);
    // The world, not the parcel's box.
    const world = map.sources.get("replay-night")!.data as GeoJSON.Feature<GeoJSON.Polygon>;
    expect(world.geometry.coordinates[0]).toContainEqual([-180, -85.06]);
    expect(world.geometry.coordinates[0]).toContainEqual([180, 85.06]);
    expect(map.layers.has("replay-light")).toBe(false);
    expect(map.layers.get("replay-frost")).toBeUndefined();
  });

  it("keeps the light and the tints when the boundary changes identity", () => {
    const map = fakeMap();
    const area = frostArea(null, terrain);
    setupReplay(map as unknown as ReplayMap, { terrain, area, png });
    paintReplay(map as unknown as ReplayMap, terrain, night, png);
    const before = {
      night: map.layers.get("replay-night")!.paint["fill-opacity"],
      frost: map.layers.get("replay-frost")!.paint["fill-opacity"],
      images: map.sources.get("replay-light")!.images.length,
    };
    expect(before.frost).toBeGreaterThan(0);
    // The hook only updates the frost source for a new boundary (no rebuild).
    const same = structuredClone(area);
    (map.getSource("replay-frost") as { setData: (d: unknown) => void }).setData(same);
    expect(map.layers.get("replay-night")!.paint["fill-opacity"]).toBe(before.night);
    expect(map.layers.get("replay-frost")!.paint["fill-opacity"]).toBe(before.frost);
    expect(map.sources.get("replay-light")!.images.length).toBe(before.images);
    // A rebuild (new terrain field) paints the current hour again at once.
    const again = fakeMap();
    setupReplay(again as unknown as ReplayMap, { terrain, area: same, png });
    paintReplay(again as unknown as ReplayMap, terrain, night, png);
    expect(again.layers.get("replay-night")!.paint["fill-opacity"]).toBe(before.night);
    expect(again.layers.get("replay-frost")!.paint["fill-opacity"]).toBe(before.frost);
    expect(again.sources.get("replay-light")!.images.at(-1)).toMatch(/^png:3x3:/);
  });

  it("rains only in a wet hour, and the Su yolu drops pause during the replay", () => {
    const appended: unknown[] = [];
    const map = {
      getContainer: () => ({ appendChild: (c: unknown) => appended.push(c) }),
    } as unknown as Parameters<typeof startReplayRain>[0]["map"];
    const canvas = () =>
      ({
        dataset: {} as Record<string, string>,
        setAttribute: noop,
        remove: () => appended.pop(),
      }) as unknown as HTMLCanvasElement;
    const starts: { count?: number; speed?: number }[] = [];
    const start = ((opts: { count?: number; speed?: number }) => {
      starts.push(opts);
      return noop;
    }) as unknown as Parameters<typeof startReplayRain>[0]["start"];

    expect(
      startReplayRain({ map, field: terrain, precip: "none", createCanvas: canvas, start }),
    ).toBeNull();
    expect(appended).toHaveLength(0);
    expect(starts).toHaveLength(0);

    const stop = startReplayRain({
      map,
      field: terrain,
      precip: "moderate",
      createCanvas: canvas,
      start,
    });
    expect(appended).toHaveLength(1);
    expect(starts[0]!.count).toBeGreaterThan(0);
    stop!();
    expect(appended).toHaveLength(0);

    expect(terrainDropsOn(["water"], false)).toBe(true);
    expect(terrainDropsOn(["water"], true)).toBe(false);
    expect(terrainDropsOn(["elevation"], false)).toBe(false);
  });
});
