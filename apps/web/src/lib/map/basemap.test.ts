import { describe, expect, it } from "vitest";
import { basemapStyle, OSM_RASTER_STYLE, SATELLITE_ATTRIBUTION, satelliteStyle } from "./basemap";

const tilesOf = (style: ReturnType<typeof basemapStyle>) =>
  typeof style === "string"
    ? []
    : Object.values(style.sources).flatMap((s) => ("tiles" in s ? (s.tiles ?? []) : []));

describe("basemap", () => {
  it("development falls back to the keyless OSM raster style", () => {
    expect(basemapStyle(undefined, false)).toBe(OSM_RASTER_STYLE);
    expect(basemapStyle("  ", false)).toBe(OSM_RASTER_STYLE);
  });

  it("production goes through our tile proxy, never a third-party host", () => {
    const style = basemapStyle(undefined, true, "https://orchados.example");
    expect(tilesOf(style)).toEqual(["https://orchados.example/harita/karo/{z}/{x}/{y}.png"]);
    expect(JSON.stringify(style)).not.toContain("openstreetmap.org/");
    expect(tilesOf(basemapStyle(" ", true, "https://demo.example/"))).toEqual([
      "https://demo.example/harita/karo/{z}/{x}/{y}.png",
    ]);
  });

  it("uses a configured style URL in both builds", () => {
    for (const production of [false, true]) {
      expect(basemapStyle(" https://tiles.example.com/style.json ", production)).toBe(
        "https://tiles.example.com/style.json",
      );
    }
  });

  it("satellite imagery: EOX in development, our proxy in production", () => {
    expect(tilesOf(satelliteStyle(false))).toEqual([
      "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2017_3857/default/g/{z}/{y}/{x}.jpg",
    ]);
    const production = satelliteStyle(true, "https://demo.example/");
    expect(tilesOf(production)).toEqual(["https://demo.example/harita/uydu/{z}/{x}/{y}.jpg"]);
    expect(JSON.stringify(production.sources)).not.toContain("tiles.maps.eox.at");
    expect(production.sources.satellite).toMatchObject({ maxzoom: 15 });
  });

  // CC BY 4.0: source, licence, changes; EOX: its links in the map.
  it("satellite imagery carries its attribution", () => {
    expect(satelliteStyle(true, "https://x.example").sources.satellite).toMatchObject({
      attribution: SATELLITE_ATTRIBUTION,
    });
    for (const part of [
      'href="https://cloudless.eox.at"',
      'href="https://eox.at"',
      "Contains modified Copernicus Sentinel data 2017",
      'href="https://creativecommons.org/licenses/by/4.0/"',
    ]) {
      expect(SATELLITE_ATTRIBUTION).toContain(part);
    }
  });
});
