import { describe, expect, it } from "vitest";
import { ownerTerrainLines } from "./text";
import type { OwnerTerrain } from "./types";

const base: OwnerTerrain = {
  version: "terrain-v1",
  elevation_m: 480,
  slope_pct: 3,
  slope_class: "gentle",
  direction: "NW",
  relief_m: 3.5,
  runoff: { upslope_donum: 100, in: "N", out: "SE" },
};

describe("ownerTerrainLines", () => {
  it("gentle NW with runoff", () => {
    expect(ownerTerrainLines(base).lines).toEqual([
      "Bahçenizin yüksekliği yaklaşık 480 m.",
      "Arazi kuzeybatıya doğru hafif eğimli (%3); en yüksek ve en alçak yeri arasında yaklaşık 3,5 m fark var.",
      "Yukarıdaki yaklaşık 100 dönümün yağmur suyu bahçenizden geçiyor: su kuzeyden girip güneydoğudan çıkıyor.",
    ]);
  });

  it("flat without runoff", () => {
    const flat: OwnerTerrain = {
      ...base,
      slope_pct: 0.5,
      slope_class: "flat",
      direction: null,
      relief_m: 1,
      runoff: null,
    };
    expect(ownerTerrainLines(flat).lines).toEqual([
      "Bahçenizin yüksekliği yaklaşık 480 m.",
      "Arazi düz (eğim %0,5); en yüksek ve en alçak yeri arasında yaklaşık 1 m fark var.",
    ]);
  });

  it("uses the class word of the data", () => {
    expect(ownerTerrainLines({ ...base, slope_class: "steep", slope_pct: 12 }).lines[1]).toContain(
      "doğru dik (%12)",
    );
  });

  it("note is the fixed source sentence", () => {
    expect(ownerTerrainLines(base).note).toBe(
      "Kaynak: Google GEM-15 ve Copernicus GLO-30 uydu yükseklik verileri. Değerler yaklaşıktır, bahçenizde ölçülmedi. Set, duvar ve hendek gibi küçük yapılar bu verilerde görünmez.",
    );
  });
});
