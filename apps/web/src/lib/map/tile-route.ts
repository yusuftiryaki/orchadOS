import {
  parseTile,
  RateLimiter,
  sameOriginRequest,
  TILE_CACHE_CONTROL,
  TILE_MAX_BYTES,
  TILE_TIMEOUT_MS,
  tileContact,
  tileInServiceArea,
  tileUrl,
  tileUserAgent,
} from "@/lib/map/tile-proxy";

// The route handler of a basemap tile proxy (docs/hukuk/kararlar.md H03, T12):
// app/harita/karo (map) and app/harita/uydu (satellite imagery). Their paths
// end in an image extension, so they skip the session proxy (src/proxy.ts
// matcher) and serve signed-out pages and the demo host too; tiles carry no
// personal data. The upstream request carries none of the visitor's headers,
// cookies or address.
//
// What reaches the upstream is bounded (no bulk downloading; a block would
// take out every map at once): only our own pages' requests, only the service
// area above the overview zooms, a limit per client and one per instance, and
// a User-Agent with a contact. Each route has its own limits.

type Params = { params: Promise<{ z: string; x: string; y: string }> };

function plain(status: number, body: string, extra: Record<string, string> = {}): Response {
  return new Response(body, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", ...extra },
  });
}

export function tileRoute(source: {
  ext: "png" | "jpg";
  maxZoom: number;
  // The upstream template, read per request (the environment may set it).
  upstream: () => string;
}): (request: Request, context: Params) => Promise<Response> {
  // 600 tiles a minute per client address and instance: several map pans.
  const limiter = new RateLimiter(600, 60_000);
  // 1200 upstream fetches a minute per instance, whoever asks.
  const upstreamBudget = new RateLimiter(1200, 60_000);
  const accept = source.ext === "png" ? "image/png" : "image/jpeg";

  return async function GET(request, { params }) {
    const { z, x, y } = await params;
    const tile = parseTile(z, x, y, { ext: source.ext, maxZoom: source.maxZoom });
    if (!tile || !tileInServiceArea(tile)) return plain(404, "not found");
    if (!sameOriginRequest(request)) return plain(403, "forbidden");

    const contact = tileContact({
      MAP_TILE_CONTACT: process.env.MAP_TILE_CONTACT,
      ORCHADOS_SITE_URL: process.env.ORCHADOS_SITE_URL,
      VERCEL_PROJECT_PRODUCTION_URL: process.env.VERCEL_PROJECT_PRODUCTION_URL,
    });
    if (!contact && process.env.NODE_ENV === "production") {
      return plain(503, "tile proxy not configured");
    }

    // The address only keys the in-memory limit; it is never logged or sent on.
    const key = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const now = Date.now();
    if (!limiter.allow(key, now)) return plain(429, "too many requests", { "retry-after": "60" });
    if (!upstreamBudget.allow("upstream", now)) {
      return plain(503, "busy", { "retry-after": "60" });
    }

    let upstream: Response;
    try {
      upstream = await fetch(tileUrl(source.upstream(), tile), {
        headers: { "user-agent": tileUserAgent(contact), accept },
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(TILE_TIMEOUT_MS),
      });
    } catch {
      return plain(502, "upstream unavailable");
    }
    if (upstream.status === 404) return plain(404, "not found");
    const type = upstream.headers.get("content-type") ?? "";
    if (!upstream.ok || !type.startsWith("image/")) return plain(502, "upstream error");
    const body = await upstream.arrayBuffer();
    if (body.byteLength > TILE_MAX_BYTES) return plain(502, "upstream error");

    return new Response(body, {
      status: 200,
      headers: {
        "content-type": type,
        "cache-control": TILE_CACHE_CONTROL,
        "x-content-type-options": "nosniff",
      },
    });
  };
}
