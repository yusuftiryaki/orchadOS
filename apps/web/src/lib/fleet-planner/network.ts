// Pure helpers of the station network editor (/operasyon/plan/ag; spec
// 2026-12-05-istasyon-agi-design.md §5.3, §9): distances and lengths, snapping
// a drawn line's ends to nodes, the path rules the database checks (so the
// screen can say what is wrong before saving and for paths whose nodes moved
// later), reading a drawn path from a form and a taught route from maraba's
// site file. No reads, no map.

// [lon, lat], as GeoJSON.
export type LonLat = [number, number];

// The database's rules (ops_save_transit_edge, private.transit_edge_check).
export const ENDPOINT_TOLERANCE_M = 3;
export const MAX_EDGE_M = 2500;
export const MAX_PATH_POINTS = 5000;

// The ends of a line drawn on the map snap to a node this close (pixels).
export const SNAP_PX = 14;

const EARTH_M = 6_371_008.8;
const rad = (d: number) => (d * Math.PI) / 180;

// Great-circle distance in metres (a few mm of the database's geography for
// these lengths).
export function distanceM(a: LonLat, b: LonLat): number {
  const dLat = rad(b[1] - a[1]);
  const dLon = rad(b[0] - a[0]);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function lineLengthM(coords: readonly LonLat[]): number {
  let total = 0;
  for (let i = 1; i < coords.length; i++) total += distanceM(coords[i - 1], coords[i]);
  return total;
}

// Ground metres of one screen pixel of MapLibre (512 px tiles) at a latitude.
export function metersPerPixel(lat: number, zoom: number): number {
  return (40_075_016.686 * Math.cos(rad(lat))) / (512 * 2 ** zoom);
}

// Whether the line crosses itself (two segments that are not neighbours
// touch). On a local plane: paths are at most 2.5 km.
export function selfIntersects(coords: readonly LonLat[]): boolean {
  const pts = dedupe(coords);
  if (pts.length < 3) return false;
  const k = Math.cos(rad(pts[0][1]));
  const xy = pts.map(([lon, lat]) => [lon * k, lat] as const);
  const n = xy.length - 1;
  // Neighbouring segments overlap when the line doubles back on itself.
  for (let i = 0; i + 2 <= n; i++) {
    const [a, b, c] = [xy[i], xy[i + 1], xy[i + 2]];
    const dot = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]);
    if (orient(a, b, c) === 0 && dot < 0) return true;
  }
  const closed = distanceM(pts[0], pts[n]) < 0.01;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      // The first and last segment of a closed ring share a point.
      if (closed && i === 0 && j === n - 1) continue;
      if (segmentsTouch(xy[i], xy[i + 1], xy[j], xy[j + 1])) return true;
    }
  }
  return false;
}

type P = readonly [number, number];

function orient(a: P, b: P, c: P): number {
  const v = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  return Math.abs(v) < 1e-18 ? 0 : Math.sign(v);
}

function onSegment(a: P, b: P, c: P): boolean {
  return (
    Math.min(a[0], b[0]) <= c[0] &&
    c[0] <= Math.max(a[0], b[0]) &&
    Math.min(a[1], b[1]) <= c[1] &&
    c[1] <= Math.max(a[1], b[1])
  );
}

function segmentsTouch(p1: P, p2: P, p3: P, p4: P): boolean {
  const d1 = orient(p3, p4, p1);
  const d2 = orient(p3, p4, p2);
  const d3 = orient(p1, p2, p3);
  const d4 = orient(p1, p2, p4);
  if (d1 !== d2 && d3 !== d4 && d1 !== 0 && d2 !== 0 && d3 !== 0 && d4 !== 0) return true;
  if (d1 === 0 && onSegment(p3, p4, p1)) return true;
  if (d2 === 0 && onSegment(p3, p4, p2)) return true;
  if (d3 === 0 && onSegment(p1, p2, p3)) return true;
  if (d4 === 0 && onSegment(p1, p2, p4)) return true;
  return false;
}

// Consecutive repeated points dropped.
function dedupe(coords: readonly LonLat[]): LonLat[] {
  const out: LonLat[] = [];
  for (const c of coords) {
    const last = out[out.length - 1];
    if (!last || last[0] !== c[0] || last[1] !== c[1]) out.push(c);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Nodes, snapping and the path rules
// ---------------------------------------------------------------------------

export type NodeKind = "station" | "parcel_entry" | "junction";

export interface NetNode {
  id: string;
  kind: NodeKind;
  name: string;
  // Null: the node has no place (an entry zone that is not a point).
  lon: number | null;
  lat: number | null;
  active: boolean;
  stationKind: "depot" | "charge" | null;
  parcelId: string | null;
}

export type EdgeStatus = "draft" | "approved" | "retired";

export interface NetEdge {
  id: string;
  from: string;
  to: string;
  coords: LonLat[];
  lengthM: number;
  bidirectional: boolean;
  status: EdgeStatus;
  source: "drawn" | "taught";
  name: string | null;
  note: string | null;
  replacesId: string | null;
}

const placeOf = (n: NetNode): LonLat | null =>
  n.lon === null || n.lat === null ? null : [n.lon, n.lat];

// The nearest node with a place within maxM of p (inactive ones too: ops may
// draw to a node before turning it on).
export function nearestNode(nodes: readonly NetNode[], p: LonLat, maxM: number): NetNode | null {
  let best: NetNode | null = null;
  let bestD = Infinity;
  for (const n of nodes) {
    const at = placeOf(n);
    if (!at) continue;
    const d = distanceM(at, p);
    if (d <= maxM && d < bestD) {
      best = n;
      bestD = d;
    }
  }
  return best;
}

// A point placed on the map: the node's own place when one is within maxM.
export function snapPoint(
  nodes: readonly NetNode[],
  p: LonLat,
  maxM: number,
): { point: LonLat; node: NetNode | null } {
  const node = nearestNode(nodes, p, maxM);
  const at = node && placeOf(node);
  return at ? { point: at, node } : { point: p, node: null };
}

export type EdgeProblem =
  | "too_few_points"
  | "same_node"
  | "node_missing"
  | "from_far"
  | "to_far"
  | "too_long"
  | "self_intersecting"
  | "node_inactive";

// What keeps a path from being saved (or, for node_inactive, from being
// planned with), against the nodes' current places.
export function edgeProblems(
  edge: { from: string | null; to: string | null; coords: readonly LonLat[] },
  nodes: readonly NetNode[],
): EdgeProblem[] {
  const out: EdgeProblem[] = [];
  const coords = dedupe(edge.coords);
  if (coords.length < 2) return ["too_few_points"];
  const from = nodes.find((n) => n.id === edge.from);
  const to = nodes.find((n) => n.id === edge.to);
  if (!from || !to || !placeOf(from) || !placeOf(to)) out.push("node_missing");
  else if (from.id === to.id) out.push("same_node");
  else {
    if (distanceM(placeOf(from)!, coords[0]) >= ENDPOINT_TOLERANCE_M) out.push("from_far");
    if (distanceM(placeOf(to)!, coords[coords.length - 1]) >= ENDPOINT_TOLERANCE_M)
      out.push("to_far");
  }
  if (lineLengthM(coords) > MAX_EDGE_M) out.push("too_long");
  if (selfIntersects(coords)) out.push("self_intersecting");
  if ((from && !from.active) || (to && !to.active)) out.push("node_inactive");
  return out;
}

// ---------------------------------------------------------------------------
// Form input
// ---------------------------------------------------------------------------

function isPosition(v: unknown): v is [number, number, ...number[]] {
  return (
    Array.isArray(v) &&
    v.length >= 2 &&
    v.length <= 3 &&
    v.every((x) => typeof x === "number" && Number.isFinite(x)) &&
    Math.abs(v[0] as number) <= 180 &&
    Math.abs(v[1] as number) <= 90
  );
}

function positionsOf(v: unknown): LonLat[] | null {
  if (!Array.isArray(v) || v.length < 2 || v.length > MAX_PATH_POINTS) return null;
  if (!v.every(isPosition)) return null;
  return v.map((p) => [p[0], p[1]] as LonLat);
}

// A drawn path from a hidden form field: a JSON array of [lon, lat] or a
// GeoJSON LineString; null when malformed.
export function parsePathInput(text: string): LonLat[] | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  const o = value as { type?: unknown; coordinates?: unknown } | null;
  if (o && !Array.isArray(o) && o.type === "LineString") return positionsOf(o.coordinates);
  return positionsOf(value);
}

export function lineString(coords: readonly LonLat[]): GeoJSON.LineString {
  return { type: "LineString", coordinates: coords.map(([lon, lat]) => [lon, lat]) };
}

export type RouteImport =
  | { ok: true; coords: LonLat[]; name: string | null }
  | { ok: false; error: "json" | "no_route" | "pick_route" | "route_not_found"; names?: string[] };

interface Candidate {
  coords: LonLat[];
  name: string | null;
  route: boolean;
}

// A taught route (öğret-kaydet): maraba's site file (a FeatureCollection whose
// route features have properties.kind = "route"), one Feature or a bare
// LineString. Several routes: the one named `wanted`; without a name the
// choice is asked (names listed).
export function parseRouteImport(text: string, wanted?: string | null): RouteImport {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, error: "json" };
  }
  const candidates: Candidate[] = [];
  const visit = (v: unknown) => {
    const o = v as Record<string, unknown> | null;
    if (!o || typeof o !== "object") return;
    if (o.type === "FeatureCollection" && Array.isArray(o.features)) o.features.forEach(visit);
    else if (o.type === "Feature") {
      const g = o.geometry as { type?: unknown; coordinates?: unknown } | null;
      const props = (o.properties ?? {}) as Record<string, unknown>;
      const coords = g?.type === "LineString" ? positionsOf(g.coordinates) : null;
      if (coords)
        candidates.push({
          coords,
          name: typeof props.name === "string" && props.name.trim() ? props.name.trim() : null,
          route: props.kind === "route",
        });
    } else if (o.type === "LineString") {
      const coords = positionsOf(o.coordinates);
      if (coords) candidates.push({ coords, name: null, route: true });
    }
  };
  visit(value);
  // Route features win over other lines of a site file.
  const routes = candidates.some((c) => c.route) ? candidates.filter((c) => c.route) : candidates;
  if (routes.length === 0) return { ok: false, error: "no_route" };
  const name = wanted?.trim();
  if (name) {
    const hit = routes.find((r) => r.name === name);
    return hit
      ? { ok: true, coords: hit.coords, name: hit.name }
      : { ok: false, error: "route_not_found", names: namesOf(routes) };
  }
  if (routes.length > 1) return { ok: false, error: "pick_route", names: namesOf(routes) };
  return { ok: true, coords: routes[0].coords, name: routes[0].name };
}

const namesOf = (routes: Candidate[]) =>
  routes.map((r) => r.name).filter((n): n is string => n !== null);

// PostgREST returns a LineString column as GeoJSON.
export function coordsOf(value: unknown): LonLat[] {
  const g = value as { type?: unknown; coordinates?: unknown } | null;
  if (g?.type !== "LineString") return [];
  return positionsOf(g.coordinates) ?? [];
}
