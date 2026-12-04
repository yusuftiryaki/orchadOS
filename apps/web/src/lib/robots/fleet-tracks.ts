import type { FleetSince, FleetSnapshot } from "./fleet";
import { addChunks, EMPTY_TRACK, heldAbove, type StoredTrack } from "./fleet-paint";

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
