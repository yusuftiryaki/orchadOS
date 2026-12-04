import { collection, EMPTY_COLLECTION, feature } from "@/lib/map/features";
import type { LatLon } from "@/lib/office/local-frame";

// The fleet map's live painting (docs/superpowers/specs/2026-12-04-filo-haritasi-design.md
// §4.3): the mowed area drawn from the robots' track points (consecutive
// points with work on, as lines as wide as the mission's work width on the
// ground) and the fading trail of the last two minutes. A picture only: it
// does not replace the mission's coverage (coverage-v1).

export interface TrackPoint {
  // Epoch ms (the robot's clock, as in the track and the state's ts).
  t: number;
  lat: number;
  lon: number;
  work: boolean;
}

const M_PER_DEG = 111_320;

// MapLibre's zoom is in 512 px tiles: at zoom 0 the equator is 512 px.
const EQUATOR_M = 40_075_016.686;
const TILE_PX = 512;

// Ground metres per screen pixel at a zoom and latitude.
export function metresPerPixel(zoom: number, lat: number): number {
  return (EQUATOR_M * Math.cos((lat * Math.PI) / 180)) / (TILE_PX * 2 ** zoom);
}

export function metresToPixels(metres: number, zoom: number, lat: number): number {
  return metres / metresPerPixel(zoom, lat);
}

// Line width (px) of `metres` at zoom 0 and 24: a width doubles with every
// zoom level, so an exponential (base 2) interpolation between the two is
// exact at every zoom.
export const WIDTH_ZOOMS = [0, 24] as const;
export function widthStops(metres: number, lat: number): [number, number] {
  return [metresToPixels(metres, WIDTH_ZOOMS[0], lat), metresToPixels(metres, WIDTH_ZOOMS[1], lat)];
}

// The MapLibre line-width of a painted line: its own w0 and w24 properties.
export const PAINTED_WIDTH = [
  "interpolate",
  ["exponential", 2],
  ["zoom"],
  WIDTH_ZOOMS[0],
  ["get", "w0"],
  WIDTH_ZOOMS[1],
  ["get", "w24"],
] as const;

// Track chunk points [t (epoch s), lat, lon, work]; malformed ones skipped.
export function chunkPoints(points: unknown): TrackPoint[] {
  if (!Array.isArray(points)) return [];
  const out: TrackPoint[] = [];
  for (const p of points) {
    if (!Array.isArray(p)) continue;
    const [t, lat, lon, work] = p as unknown[];
    if (
      typeof t === "number" &&
      Number.isFinite(t) &&
      typeof lat === "number" &&
      typeof lon === "number" &&
      Number.isFinite(lat) &&
      Number.isFinite(lon)
    ) {
      out.push({ t: t * 1000, lat, lon, work: work === true });
    }
  }
  return out;
}

export function distanceM(a: LatLon, b: LatLon): number {
  const kx = M_PER_DEG * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
  return Math.hypot((b.lon - a.lon) * kx, (b.lat - a.lat) * M_PER_DEG);
}

// Between two consecutive points further apart than this (m or ms) nothing
// is painted: a lost stretch of track, not a mowed one.
export const MAX_GAP_M = 15;
export const MAX_GAP_MS = 60_000;

// A break between consecutive points: too long or too far apart, or time
// going backwards (points out of order are not one stretch).
export function isGap(a: TrackPoint, b: TrackPoint): boolean {
  return b.t < a.t || b.t - a.t > MAX_GAP_MS || distanceM(a, b) > MAX_GAP_M;
}

// Runs of consecutive working points (at least two), broken where work stops
// or the track has a gap.
export function workSegments(points: readonly TrackPoint[]): LatLon[][] {
  const out: LatLon[][] = [];
  let run: LatLon[] = [];
  let prev: TrackPoint | null = null;
  const flush = () => {
    if (run.length >= 2) out.push(run);
    run = [];
  };
  for (const p of points) {
    const gap = prev !== null && isGap(prev, p);
    if (!p.work || gap) flush();
    if (p.work) {
      if (run.length === 0 && prev?.work && !gap) run.push({ lat: prev.lat, lon: prev.lon });
      run.push({ lat: p.lat, lon: p.lon });
    }
    prev = p;
  }
  flush();
  return out;
}

// A mission's stored track as the browser keeps it: the chunks received (by
// chunk_seq), their points in time order, and the contiguous high-water mark
// (the highest seq with every lower one received; -1 none), which the next
// read asks from.
export interface StoredTrack {
  seqs: ReadonlySet<number>;
  since: number;
  points: TrackPoint[];
}

export const EMPTY_TRACK: StoredTrack = { seqs: new Set(), since: -1, points: [] };

// The highest n >= from with every seq up to n in `seqs` (from: a mark known
// to hold).
export function contiguousSince(seqs: ReadonlySet<number>, from = -1): number {
  let n = from;
  while (seqs.has(n + 1)) n++;
  return n;
}

const byTime = (a: TrackPoint, b: TrackPoint) => a.t - b.t;

// The track with new chunks added: chunks already held are dropped, the
// points kept in time order (a late chunk is sorted in), the mark moved on.
// The same object back when nothing is new.
export function addChunks(
  prev: StoredTrack,
  chunks: readonly { seq: number; points: readonly TrackPoint[] }[],
): StoredTrack {
  let seqs: Set<number> | null = null;
  let points: TrackPoint[] | null = null;
  let sorted = true;
  for (const c of chunks) {
    if (!Number.isInteger(c.seq) || prev.seqs.has(c.seq) || seqs?.has(c.seq)) continue;
    seqs ??= new Set(prev.seqs);
    points ??= [...prev.points];
    seqs.add(c.seq);
    for (const p of c.points) {
      if (points.length && p.t < points[points.length - 1].t) sorted = false;
      points.push(p);
    }
  }
  if (!seqs || !points) return prev;
  if (!sorted) points.sort(byTime);
  return { seqs, since: contiguousSince(seqs, prev.since), points };
}

// The chunks above the mark that are held, for the next read's `since`.
export function heldAbove(track: StoredTrack): number[] {
  return [...track.seqs].filter((n) => n > track.since).sort((a, b) => a - b);
}

// The stored track with the live points after it: live points the track
// already holds (not newer than its last point) are dropped, so a stretch is
// not painted twice.
export function joinTrack(
  stored: readonly TrackPoint[],
  live: readonly TrackPoint[],
): TrackPoint[] {
  const last = stored.length ? stored[stored.length - 1].t : -Infinity;
  return [...stored, ...live.filter((p) => p.t > last)];
}

// When a mission reported no work width yet (order_ack), this is painted.
export const DEFAULT_WORK_WIDTH_M = 1;

export interface PaintMission {
  missionId: string;
  workWidthM: number | null;
  points: readonly TrackPoint[];
}

const pos = (p: LatLon): [number, number] => [p.lon, p.lat];

// The painted area of the missions: one line per working run, with its width
// stops (w0, w24) for PAINTED_WIDTH.
export function paintedCoverage(missions: readonly PaintMission[]): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  for (const m of missions) {
    const width = m.workWidthM && m.workWidthM > 0 ? m.workWidthM : DEFAULT_WORK_WIDTH_M;
    for (const run of workSegments(m.points)) {
      const [w0, w24] = widthStops(width, run[0].lat);
      features.push(
        feature(
          { type: "LineString", coordinates: run.map(pos) },
          { mission: m.missionId, w0, w24 },
        ),
      );
    }
  }
  return features.length ? collection(features) : EMPTY_COLLECTION;
}

export const TRAIL_MS = 2 * 60_000;

// The trail of the last TRAIL_MS before `now`: one segment per pair of
// consecutive points, `fade` 1 at now to 0 at the window's start (by the
// newer end), for line-opacity. Broken at gaps like the painting.
export function recentTrail(
  trails: readonly { robotId: string; points: readonly TrackPoint[] }[],
  now: number,
): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  for (const { robotId, points } of trails) {
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      const age = now - b.t;
      if (age > TRAIL_MS || age < -TRAIL_MS) continue;
      if (isGap(a, b)) continue;
      const fade = Math.max(0, Math.min(1, 1 - Math.max(0, age) / TRAIL_MS));
      features.push(
        feature({ type: "LineString", coordinates: [pos(a), pos(b)] }, { robot: robotId, fade }),
      );
    }
  }
  return features.length ? collection(features) : EMPTY_COLLECTION;
}

// Only the points a trail can still show.
export function trimTrail(points: readonly TrackPoint[], now: number): TrackPoint[] {
  const keep = points.filter((p) => now - p.t <= TRAIL_MS);
  // One older point keeps the first segment of the window.
  const first = points.length - keep.length - 1;
  return first >= 0 ? [points[first], ...keep] : keep;
}

// A step of a smooth move: from `a` to `b` at fraction f (0..1, eased).
export function lerpPosition(a: LatLon, b: LatLon, f: number): LatLon {
  const k = Math.max(0, Math.min(1, f));
  const e = k * k * (3 - 2 * k);
  return { lat: a.lat + (b.lat - a.lat) * e, lon: a.lon + (b.lon - a.lon) * e };
}

// A marker's glide: from `from` to `to`, started at `start` (ms, the
// animation clock).
export interface Glide {
  from: LatLon;
  to: LatLon;
  start: number;
}

const samePlace = (a: LatLon, b: LatLon) => a.lat === b.lat && a.lon === b.lon;

// Where a glide's marker is drawn at `now`.
export function glidePosition(g: Glide, now: number, duration: number): LatLon {
  if (duration <= 0 || samePlace(g.from, g.to)) return g.to;
  return lerpPosition(g.from, g.to, (now - g.start) / duration);
}

export function isGliding(g: Glide, now: number, duration: number): boolean {
  return duration > 0 && !samePlace(g.from, g.to) && now - g.start < duration;
}

// The glides after new targets arrive: a robot whose target did not change
// keeps its glide (a re-render does not restart it); a new target starts a
// glide from where the marker is drawn now; a new robot appears in place.
// Robots that left are dropped.
export function retarget(
  glides: ReadonlyMap<string, Glide>,
  targets: ReadonlyMap<string, LatLon>,
  now: number,
  duration: number,
): Map<string, Glide> {
  const out = new Map<string, Glide>();
  for (const [id, to] of targets) {
    const g = glides.get(id);
    if (!g) out.set(id, { from: to, to, start: now });
    else if (samePlace(g.to, to)) out.set(id, g);
    else out.set(id, { from: glidePosition(g, now, duration), to, start: now });
  }
  return out;
}
