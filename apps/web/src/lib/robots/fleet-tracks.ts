import type { FleetSince, FleetSnapshot } from "./fleet";
import {
  addChunks,
  EMPTY_TRACK,
  heldAbove,
  type StoredTrack,
  type TrackPoint,
} from "./fleet-paint";

// The fleet map's stored tracks in the browser (spec
// 2026-12-04-filo-haritasi-design.md §4.3): what each read adds and what the
// next read asks for. Pure.

// The stored tracks after a read: closed missions dropped, new chunks added
// (late ones sorted in, ones already held ignored).
export function mergeTracks(
  prev: ReadonlyMap<string, StoredTrack>,
  snapshot: Pick<FleetSnapshot, "missions" | "tracks">,
): Map<string, StoredTrack> {
  const open = new Set(snapshot.missions.map((m) => m.id));
  const out = new Map<string, StoredTrack>();
  for (const [id, t] of prev) if (open.has(id)) out.set(id, t);
  for (const t of snapshot.tracks) {
    if (!open.has(t.missionId)) continue;
    out.set(t.missionId, addChunks(out.get(t.missionId) ?? EMPTY_TRACK, t.chunks));
  }
  return out;
}

// What the next read asks for: per mission its mark and the chunks above it.
export function sinceOf(tracks: ReadonlyMap<string, StoredTrack>): Map<string, FleetSince> {
  return new Map([...tracks].map(([id, t]) => [id, { after: t.since, have: heldAbove(t) }]));
}

// Live points (the robot's clock) not yet painted, per mission: what arrived
// since the last flush.
export type LivePaint = ReadonlyMap<string, readonly TrackPoint[]>;

const lastT = (track: StoredTrack | undefined) =>
  track?.points.length ? track.points[track.points.length - 1].t : -Infinity;

// The live points worth keeping: open missions only, newer than the
// mission's stored track (which already paints the rest). The same map back
// when nothing changes; a mission's list is copied only when it changes.
export function pruneLive(
  live: LivePaint,
  tracks: ReadonlyMap<string, StoredTrack>,
  open: ReadonlySet<string>,
): LivePaint {
  let out: Map<string, readonly TrackPoint[]> | null = null;
  for (const [id, points] of live) {
    const after = lastT(tracks.get(id));
    const keep = !open.has(id)
      ? []
      : points[0]?.t > after
        ? points
        : points.filter((p) => p.t > after);
    if (keep === points) continue;
    out ??= new Map(live);
    if (keep.length) out.set(id, keep);
    else out.delete(id);
  }
  return out ?? live;
}

// The live points with a batch of new ones added (in time order), then
// pruned. Called at most once a second, not per state.
export function appendLive(
  live: LivePaint,
  pending: ReadonlyMap<string, readonly TrackPoint[]>,
  tracks: ReadonlyMap<string, StoredTrack>,
  open: ReadonlySet<string>,
): LivePaint {
  if (pending.size === 0) return pruneLive(live, tracks, open);
  const out = new Map(live);
  for (const [id, batch] of pending) {
    if (!open.has(id) || batch.length === 0) continue;
    const had = out.get(id) ?? [];
    const next = [...had, ...batch];
    let sorted = true;
    for (let i = 1; i < next.length && sorted; i++) sorted = next[i - 1].t <= next[i].t;
    out.set(id, sorted ? next : next.sort((a, b) => a.t - b.t));
  }
  return pruneLive(out, tracks, open);
}

// What paints after the stored track: its last point (joining the two) and
// the live points after it.
export function liveTail(
  track: StoredTrack | undefined,
  live: readonly TrackPoint[] | undefined,
): TrackPoint[] {
  const after = lastT(track);
  const points = (live ?? []).filter((p) => p.t > after);
  if (!points.length) return [];
  return track?.points.length ? [track.points[track.points.length - 1], ...points] : points;
}
