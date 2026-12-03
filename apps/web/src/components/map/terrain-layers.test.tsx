import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { terrainText } from "@/lib/i18n/messages/terrain";
import type { FlowField } from "@/lib/terrain/flow";
import { availableLayers, TerrainLegend, TerrainToggles } from "./terrain-layers";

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

describe("TerrainLegend", () => {
  it("nothing while every layer is off", () => {
    expect(renderToStaticMarkup(<TerrainLegend field={V2} active={[]} />)).toBe("");
  });

  it("Kot: range in metres and the contour step; always the source note", () => {
    const html = renderToStaticMarkup(<TerrainLegend field={V2} active={["elevation"]} />);
    expect(html).toContain("481");
    expect(html).toContain("494");
    expect(html).toContain(T.contourStep("1"));
    expect(html).toContain(T.note);
    expect(T.note).toContain("ölçüm değil");
    expect(T.note).toContain("GEM-15");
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
