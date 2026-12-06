import type { LatLon } from "@/lib/office/local-frame";
import { distanceM } from "./protocol";

// The fleet map's station network bits (spec 2026-12-05-istasyon-agi-design.md
// §9): how far a robot on a transit order still has to go along its route,
// and where to. Pure.

// Metres from `pos` to the route's end along the route: from the route point
// nearest to the robot (the route is densified to ≤ 5 m, so the nearest
// point is within a few metres of the nearest place on the line).
export function routeLeftM(route: readonly LatLon[], pos: LatLon): number | null {
  if (route.length < 2) return null;
  let best = 0;
  let bestD = Infinity;
  route.forEach((p, i) => {
    const d = distanceM(p, pos);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  let left = 0;
  for (let i = best; i < route.length - 1; i++) left += distanceM(route[i], route[i + 1]);
  return left;
}

// The site's route feature named `name` (a transit order's mission.route),
// as [lat, lon] points; null when the site has none.
export function siteRoute(site: unknown, name: string | null): LatLon[] | null {
  if (!name) return null;
  const features = (site as { features?: unknown } | null)?.features;
  if (!Array.isArray(features)) return null;
  for (const f of features) {
    const g = f as {
      geometry?: { type?: unknown; coordinates?: unknown };
      properties?: { kind?: unknown; name?: unknown };
    } | null;
    if (g?.properties?.kind !== "route" || g.properties.name !== name) continue;
    if (g.geometry?.type !== "LineString" || !Array.isArray(g.geometry.coordinates)) return null;
    const pts = (g.geometry.coordinates as unknown[]).flatMap((c) =>
      Array.isArray(c) && typeof c[0] === "number" && typeof c[1] === "number"
        ? [{ lat: c[1] as number, lon: c[0] as number }]
        : [],
    );
    return pts.length >= 2 ? pts : null;
  }
  return null;
}
