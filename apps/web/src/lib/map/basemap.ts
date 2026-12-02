import type { StyleSpecification } from "maplibre-gl";
import { SATELLITE_MAX_ZOOM, SATELLITE_TILE_UPSTREAM } from "@/lib/map/tile-proxy";

const ATTRIBUTION = "© OpenStreetMap contributors";

function rasterStyle(tiles: string): StyleSpecification {
  return {
    version: 8,
    sources: {
      osm: { type: "raster", tiles: [tiles], tileSize: 256, maxzoom: 19, attribution: ATTRIBUTION },
    },
    layers: [{ id: "osm", type: "raster", source: "osm" }],
  };
}

// Development basemap: OpenStreetMap raster tiles straight from the OSM tile
// servers, no API key. Never in a production build (below).
export const OSM_RASTER_STYLE: StyleSpecification = rasterStyle(
  "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
);

// Path of our tile proxy (app/harita/karo/[z]/[x]/[y]/route.ts).
export const TILE_PROXY_PATH = "/harita/karo/{z}/{x}/{y}.png";

// The same tiles through our own server, for a production build without a
// style of our own. MapLibre needs absolute tile URLs.
export function proxiedRasterStyle(origin: string): StyleSpecification {
  return rasterStyle(`${origin.replace(/\/+$/, "")}${TILE_PROXY_PATH}`);
}

function browserOrigin(): string {
  return typeof window === "undefined" ? "" : window.location.origin;
}

// The map style (docs/hukuk/kararlar.md H03, T12). A production browser never
// asks a third-party tile server directly: NEXT_PUBLIC_MAP_STYLE_URL (our own
// or proxied tiles, docs/deployment.md) when set, else the tile proxy.
// Development keeps the direct OSM tiles.
export function basemapStyle(
  styleUrl: string | undefined,
  production = process.env.NODE_ENV === "production",
  origin = browserOrigin(),
): string | StyleSpecification {
  if (styleUrl && styleUrl.trim() !== "") return styleUrl.trim();
  return production ? proxiedRasterStyle(origin) : OSM_RASTER_STYLE;
}

// Path of our satellite tile proxy (app/harita/uydu/[z]/[x]/[y]/route.ts).
export const SATELLITE_PROXY_PATH = "/harita/uydu/{z}/{x}/{y}.jpg";

// CC BY 4.0 asks for the source, the licence and that the data was changed;
// EOX asks for its links, visible in the map (docs/uydu-izleme.md §5).
const link = (href: string, text: string) =>
  `<a href="${href}" target="_blank" rel="noopener noreferrer">${text}</a>`;
export const SATELLITE_ATTRIBUTION =
  `${link("https://cloudless.eox.at", "EOxCloudless 2017")} by ` +
  `${link("https://eox.at", "EOX IT Services GmbH")} ` +
  "(Contains modified Copernicus Sentinel data 2017), " +
  link("https://creativecommons.org/licenses/by/4.0/", "CC BY 4.0");

// The satellite imagery under the descent from the map to the orchard
// (docs/uydu-izleme.md §5). Like the map: through our tile proxy in a
// production build (H03, T12), straight from EOX in development.
// NEXT_PUBLIC_MAP_STYLE_URL does not apply. Tiles stop at SATELLITE_MAX_ZOOM;
// closer in, MapLibre enlarges them.
export function satelliteStyle(
  production = process.env.NODE_ENV === "production",
  origin = browserOrigin(),
): StyleSpecification {
  const tiles = production
    ? `${origin.replace(/\/+$/, "")}${SATELLITE_PROXY_PATH}`
    : SATELLITE_TILE_UPSTREAM;
  return {
    version: 8,
    sources: {
      satellite: {
        type: "raster",
        tiles: [tiles],
        tileSize: 256,
        maxzoom: SATELLITE_MAX_ZOOM,
        attribution: SATELLITE_ATTRIBUTION,
      },
    },
    layers: [{ id: "satellite", type: "raster", source: "satellite" }],
  };
}
