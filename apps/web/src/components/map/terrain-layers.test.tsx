import type { Map as MapLibreMap } from "maplibre-gl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { terrainText } from "@/lib/i18n/messages/terrain";
import type { FlowField } from "@/lib/terrain/flow";
import { ownerTerrainField } from "@/lib/terrain/layers";
import {
  availableLayers,
  TERRAIN_SOURCES,
  TerrainLegend,
  TerrainToggles,
  tryAddTerrain,
} from "./terrain-layers";

// Synthetic fields only; no DOM, no map.
const V1: FlowField = {
  bbox: [37.0, 37.0, 37.01, 37.01],
  cols: 3,
  rows: 1,
  dir: [90, 90, 90],
  speed: [10, 10, 10],
  acc: [0, 60, 0],
};
const V2: FlowField = { ...V1, elev: [0, 50, 125], elev_min_m: 481.3, slope: [0, 30, 120] };

const T = terrainText.layers;
const noop = () => {};

describe("availableLayers", () => {
  it("Kot and Eğim need flow-v2, Su yolu any field", () => {
    expect(availableLayers(null)).toEqual([]);
    expect(availableLayers(V1)).toEqual(["water"]);
    expect(availableLayers(V2)).toEqual(["elevation", "slope", "water"]);
  });
});

describe("TerrainToggles", () => {
  it("three unchecked boxes named Kot, Eğim, Su yolu", () => {
    const html = renderToStaticMarkup(<TerrainToggles field={V2} active={[]} onToggle={noop} />);
    for (const name of ["Kot", "Eğim", "Su yolu"]) expect(html).toContain(name);
    expect(html.match(/type="checkbox"/g)).toHaveLength(3);
    expect(html).not.toContain("checked");
  });

  it("only Su yolu for a flow-v1 field, nothing without a field", () => {
    const html = renderToStaticMarkup(
      <TerrainToggles field={V1} active={["water"]} onToggle={noop} />,
    );
    expect(html).toContain("layer-terrain-water");
    expect(html).not.toContain("layer-terrain-elevation");
    expect(html).toContain('checked=""');
    expect(renderToStaticMarkup(<TerrainToggles field={null} active={[]} onToggle={noop} />)).toBe(
      "",
    );
  });
});

describe("owner field", () => {
  it("without the owner's terrain line only Su yolu: no Kot, no Eğim, no Kot legend", () => {
    const owner = ownerTerrainField(V2, false);
    const toggles = renderToStaticMarkup(
      <TerrainToggles field={owner} active={[]} onToggle={noop} />,
    );
    expect(toggles).toContain("layer-terrain-water");
    expect(toggles).not.toContain("layer-terrain-elevation");
    expect(toggles).not.toContain("layer-terrain-slope");
    // ?katman=kot,egim on the URL draws nothing either.
    const legend = renderToStaticMarkup(
      <TerrainLegend field={owner} active={["elevation", "slope"]} />,
    );
    expect(legend).toBe("");
  });

  it("with the owner's terrain line all three", () => {
    expect(availableLayers(ownerTerrainField(V2, true))).toEqual(["elevation", "slope", "water"]);
  });
});

// A map double: records sources and layers; addLayer throws when told to.
function fakeMap(failOn?: string) {
  const sources = new Set<string>();
  const layers = new Set<string>();
  const map = {
    getLayer: (id: string) => (layers.has(id) ? {} : undefined),
    getSource: (id: string) => (sources.has(id) ? {} : undefined),
    addSource: (id: string) => void sources.add(id),
    addLayer: (layer: { id: string }) => {
      if (layer.id === failOn) throw new Error("boom");
      layers.add(layer.id);
    },
    removeLayer: (id: string) => void layers.delete(id),
    removeSource: (id: string) => void sources.delete(id),
  };
  return { map: map as unknown as MapLibreMap, sources, layers };
}

describe("tryAddTerrain", () => {
  it("adds the water layer of a field", () => {
    const { map, sources, layers } = fakeMap();
    expect(tryAddTerrain(map, V1)).toBe(true);
    expect([...sources]).toEqual(["terrain-water"]);
    expect([...layers]).toEqual(["terrain-water"]);
  });

  it("a failure halfway removes what was added", () => {
    const { map, sources, layers } = fakeMap("terrain-water");
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(tryAddTerrain(map, V1)).toBe(false);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
    expect(sources.size).toBe(0);
    expect(layers.size).toBe(0);
  });

  it("every terrain source is an overlay of the host maps", () => {
    expect([...TERRAIN_SOURCES].sort()).toEqual(
      ["terrain-contours", "terrain-elevation", "terrain-slope", "terrain-water"].sort(),
    );
  });
});

describe("TerrainLegend", () => {
  it("nothing while every layer is off", () => {
    expect(renderToStaticMarkup(<TerrainLegend field={V2} active={[]} />)).toBe("");
  });

  it("Kot: the 2 km square's range in whole metres and the contour step; always the source note", () => {
    const html = renderToStaticMarkup(<TerrainLegend field={V2} active={["elevation"]} />);
    // 481.3 .. 493.8 m.
    expect(html).toContain("Çevredeki 2 km&#x27;lik alanda yaklaşık 481 m (açık) – 494 m (koyu)");
    expect(html).not.toContain("481,3");
    expect(html).not.toContain("493,8");
    expect(html).toContain(T.contourStep("1"));
    expect(html).toContain(T.note);
    expect(T.note).toContain("ölçüm değil");
    expect(T.note).toContain("GEM-15");
  });

  it("staff: the canopy note only when the row flags it and Kot or Eğim is on", () => {
    const note = "terrain-canopy-note";
    const on = (active: Parameters<typeof TerrainLegend>[0]["active"], suspect: boolean) =>
      renderToStaticMarkup(<TerrainLegend field={V2} active={active} canopySuspect={suspect} />);
    expect(on(["elevation"], true)).toContain(note);
    expect(on(["slope"], true)).toContain(T.canopySuspect);
    expect(on(["elevation"], false)).not.toContain(note);
    expect(on(["water"], true)).not.toContain(note);
    expect(T.canopySuspect).toBe(
      "Bu parselde ağaç tacı yükseklik verisine karışmış olabilir; parsel içindeki kot ve eğim güvenilir değil.",
    );
  });

  it("Eğim: the four class words with their percent ranges", () => {
    const html = renderToStaticMarkup(<TerrainLegend field={V2} active={["slope"]} />);
    for (const word of Object.values(T.slopeClasses)) expect(html).toContain(word);
  });

  it("never a pit, a lower-than-around or a risk word", () => {
    const html = renderToStaticMarkup(
      <TerrainLegend field={V2} active={["elevation", "slope", "water"]} />,
    ).toLocaleLowerCase("tr");
    for (const word of ["çukur", "alçak", "risk", "tehlike", "don"]) {
      expect(html).not.toContain(word);
    }
  });
});
