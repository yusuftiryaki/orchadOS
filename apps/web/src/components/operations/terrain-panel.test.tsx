import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { OpsTerrain } from "@/lib/terrain/types";
import { TerrainPanel } from "./terrain-panel";

const ROW: OpsTerrain = {
  methodVersion: "terrain-v1",
  computedAt: "2026-12-03T08:00:00Z",
  values: {
    elevation_m: { gem: 812.3, glo: 810.1 },
    slope_deg: { gem: 3.7, glo: 3.2, p90: 5.1, status: "ok" },
    aspect_deg: { gem: 140, glo: 150, status: "ok" },
    slope_class: "moderate",
    direction: "SE",
    relief_p5_p95_m: { gem: 4.4, glo: 4.6, status: "ok" },
    tpi_150_m: { gem: -0.4, glo: -0.2, status: "ok" },
    tpi_500_m: { gem: 1.2, glo: 0.9, status: "ok" },
    upslope_area_ha: { gem: 12, glo: 11, status: "ok" },
    upslope_ratio: 8.9,
    pit: { depth_m: null, area_m2: null, status: "ok" },
    canopy: { dsm_minus_dtm_m: 0.1, texture_m: 0.3, data_suspect: false },
    runoff_path: true,
  },
};

describe("ops terrain panel", () => {
  it("shows empty state without a row", () => {
    const html = renderToStaticMarkup(<TerrainPanel terrain={null} />);
    expect(html).toContain('data-testid="parcel-terrain"');
    expect(html).toContain("Arazi hesaplanmadı");
  });

  it("shows both sources and the method line", () => {
    const html = renderToStaticMarkup(<TerrainPanel terrain={ROW} />);
    expect(html).toContain("GEM-15 812,3 m");
    expect(html).toContain("GLO-30 810,1 m");
    expect(html).toContain("terrain-v1 · ");
    expect(html).not.toContain('data-testid="terrain-status"');
  });

  it("labels the aspect, the flow direction and the upslope ratio", () => {
    const html = renderToStaticMarkup(<TerrainPanel terrain={ROW} />);
    expect(html).toContain("Eğimin yönü (°)");
    expect(html).toContain("Akış yönü");
    expect(html).toContain("Yukarı alan / parsel alanı");
    expect(html).toContain("8,9");
    expect(html).not.toContain("GEM/GLO");
  });

  it("marks an unreliable slope with a warning badge", () => {
    const row = {
      ...ROW,
      values: { ...ROW.values, slope_deg: { gem: 3.7, glo: 1.0, p90: 5, status: "unreliable" } },
    };
    const html = renderToStaticMarkup(<TerrainPanel terrain={row} />);
    expect(html).toContain('data-testid="terrain-status"');
    expect(html).toContain("güvenilmez");
  });

  it("marks a small parcel", () => {
    const row = {
      ...ROW,
      values: { ...ROW.values, slope_deg: { gem: null, glo: 3, p90: null, status: "too_small" } },
    };
    expect(renderToStaticMarkup(<TerrainPanel terrain={row} />)).toContain("parsel küçük");
  });
});
