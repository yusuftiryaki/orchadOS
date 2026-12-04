import { describe, expect, it } from "vitest";
import { localFrame } from "@/lib/world/geometry";
import type { ParcelSignal } from "./data";
import { raisedCount, sortSignals } from "./signals";
import { weedSignalSchema, type WeedSignal } from "./types";
import {
  cellSquare,
  parseWeedLayer,
  WEED_COLORS,
  weedFeatures,
  weedShare,
  worldWeedCells,
} from "./weed";

const answer = {
  version: "weed-signal-v1",
  calibrated: false,
  source: "synthetic",
  day: "2026-05-13",
  cell_size_m: 10,
  cells: [
    [37.5, 37.1, 0],
    [37.5001, 37.1, 1],
    [37.5002, 37.1, 3],
  ],
};

describe("weed layer", () => {
  it("draws the levels in green tones, light (low) to dark (high)", () => {
    const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const lum = (hex: string) => {
      const [r, g, b] = rgb(hex);
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    for (const level of [1, 2, 3] as const) {
      const [r, g, b] = rgb(WEED_COLORS[level]);
      // Green leads.
      expect(g).toBeGreaterThan(r!);
      expect(g).toBeGreaterThan(b!);
    }
    expect(lum(WEED_COLORS[1])).toBeGreaterThan(lum(WEED_COLORS[2]));
    expect(lum(WEED_COLORS[2])).toBeGreaterThan(lum(WEED_COLORS[3]));
  });

  it("parses the answer and refuses anything else", () => {
    const layer = parseWeedLayer(answer)!;
    expect(layer.day).toBe("2026-05-13");
    expect(layer.cells.map((c) => c.level)).toEqual([0, 1, 3]);
    expect(parseWeedLayer(null)).toBeNull();
    expect(parseWeedLayer({ ...answer, cells: [] })).toBeNull();
    expect(parseWeedLayer({ ...answer, cells: [[37.5, 37.1, 4]] })).toBeNull();
    expect(parseWeedLayer({ ...answer, source: "other" })).toBeNull();
  });

  it("draws only cells with weeds, as closed squares of the cell size", () => {
    const layer = parseWeedLayer(answer)!;
    const features = weedFeatures(layer);
    expect(features.features.map((f) => f.properties.level)).toEqual([1, 3]);
    expect(weedFeatures(null).features).toEqual([]);
    const ring = cellSquare([37.5, 37.1], 10);
    expect(ring[0]).toEqual(ring[4]);
    expect((ring[2][1] - ring[0][1]) * 111_320).toBeCloseTo(10, 6);
    const east = (ring[1][0] - ring[0][0]) * 111_320 * Math.cos((37.1 * Math.PI) / 180);
    expect(east).toBeCloseTo(10, 6);
  });

  it("places the cells in the world's frame", () => {
    const layer = parseWeedLayer(answer)!;
    const cells = worldWeedCells(layer, localFrame(37.1, 37.5));
    expect(cells).toHaveLength(2);
    expect(cells[0].en[0]).toBeGreaterThan(8);
    expect(cells[0].en[1]).toBeCloseTo(0, 6);
    expect(worldWeedCells(null, localFrame(37.1, 37.5))).toEqual([]);
    expect(weedShare(layer)).toBeCloseTo(2 / 3);
  });
});

const signal = (s: Partial<WeedSignal>): WeedSignal => ({
  version: "weed-signal-v1",
  status: "ok",
  level: "none",
  rise: 0,
  base: 0.2,
  base_year: 2026,
  ndvi: 0.2,
  day: "2026-11-09",
  observations: 30,
  ...s,
});
const row = (name: string, s: WeedSignal | null): ParcelSignal => ({
  parcelId: name,
  parcelName: name,
  signal: s,
  weedHeight: null,
  weedHeightAt: null,
});

describe("weed signals", () => {
  it("reads every status of the database", () => {
    expect(
      weedSignalSchema.parse({
        version: "weed-signal-v1",
        calibrated: false,
        status: "no_data",
        level: null,
        observations: 0,
      }).status,
    ).toBe("no_data");
    expect(
      weedSignalSchema.parse({ ...signal({}), status: "no_base", level: null, rise: null }).rise,
    ).toBeNull();
    expect(weedSignalSchema.safeParse({ ...signal({}), level: "huge" }).success).toBe(false);
  });

  it("lists confirmed weeds first", () => {
    const rows = [
      row("a", null),
      row("b", signal({ level: "none" })),
      row("c", signal({ status: "unconfirmed", level: null })),
      row("d", signal({ level: "low" })),
      row("e", signal({ level: "high" })),
      row("f", signal({ status: "stale", level: null })),
    ];
    expect(sortSignals(rows).map((r) => r.parcelId)).toEqual(["e", "d", "c", "b", "f", "a"]);
    expect(raisedCount(rows)).toBe(2);
  });
});
