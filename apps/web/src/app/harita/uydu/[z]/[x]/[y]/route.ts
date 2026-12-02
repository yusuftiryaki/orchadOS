import { SATELLITE_MAX_ZOOM, SATELLITE_TILE_UPSTREAM } from "@/lib/map/tile-proxy";
import { tileRoute } from "@/lib/map/tile-route";

// Satellite imagery tiles from our own server (docs/uydu-izleme.md §5,
// docs/hukuk/kararlar.md H03, T12): the basemap of the descent from the map
// to the orchard (lib/map/basemap.ts satelliteStyle). EOxCloudless 2017, CC BY
// 4.0; zoom 15 at most, above it the map enlarges. Limits and privacy:
// lib/map/tile-route.ts.
export const GET = tileRoute({
  ext: "jpg",
  maxZoom: SATELLITE_MAX_ZOOM,
  upstream: () => SATELLITE_TILE_UPSTREAM,
});
