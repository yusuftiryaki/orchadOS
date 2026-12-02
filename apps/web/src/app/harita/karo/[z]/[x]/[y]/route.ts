import { TILE_MAX_ZOOM, tileUpstream } from "@/lib/map/tile-proxy";
import { tileRoute } from "@/lib/map/tile-route";

// Basemap tiles from our own server (docs/hukuk/kararlar.md H03, T12): the
// production basemap (lib/map/basemap.ts) points here unless
// NEXT_PUBLIC_MAP_STYLE_URL names our own style. The upstream is
// MAP_TILE_UPSTREAM, else OSM (tile usage policy: no bulk downloading, a
// User-Agent with a contact). Limits and privacy: lib/map/tile-route.ts.
export const GET = tileRoute({
  ext: "png",
  maxZoom: TILE_MAX_ZOOM,
  upstream: () => tileUpstream(process.env.MAP_TILE_UPSTREAM),
});
