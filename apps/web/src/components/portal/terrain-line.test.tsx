import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { OwnerTerrain } from "@/lib/terrain/types";
import { TerrainLineView } from "./terrain-line";

const TERRAIN: OwnerTerrain = {
  version: "terrain-v1",
  elevation_m: 810,
  slope_pct: 6.5,
  slope_class: "moderate",
  direction: "SE",
  relief_m: 4.5,
  runoff: { upslope_donum: 120, in: "NW", out: "SE" },
};

describe("owner terrain line", () => {
  it("renders the three lines and the note", () => {
    const html = renderToStaticMarkup(<TerrainLineView terrain={TERRAIN} />);
    expect(html).toContain('data-testid="terrain-line"');
    expect(html).toContain("Bahçenizin yüksekliği yaklaşık 810 m.");
    expect(html).toContain("Arazi güneydoğuya doğru eğimli (%6,5)");
    expect(html).toContain("su kuzeybatıdan girip güneydoğudan çıkıyor.");
    expect(html).toContain("Kaynak: Google GEM-15 ve Copernicus GLO-30");
    expect(html.match(/data-testid="terrain-line-text"/g)).toHaveLength(3);
    expect(html).not.toMatch(/risk|güvenilmez/i);
  });

  it("renders nothing for null", () => {
    expect(renderToStaticMarkup(<TerrainLineView terrain={null} />)).toBe("");
    expect(renderToStaticMarkup(<TerrainLineView terrain={undefined} />)).toBe("");
  });
});
