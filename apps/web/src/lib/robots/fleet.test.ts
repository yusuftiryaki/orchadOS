import { describe, expect, it } from "vitest";
import { chunkFilter, formatSince, mergeCommands, parseSince } from "./fleet";
import { addChunks, EMPTY_TRACK } from "./fleet-paint";
import { appendLive, liveTail, mergeTracks, pruneLive, sinceOf } from "./fleet-tracks";
import type { FleetSnapshot } from "./fleet";

const row = (id: string, mission: string, at: string) => ({
  id,
  mission_id: mission,
  requested_at: at,
});

describe("mergeCommands", () => {
  it("adds each mission's latest pause or resume of any age, once, oldest first", () => {
    const recent = [row("c3", "m1", "2026-12-04T10:00:00Z")];
    const pauses = [
      // Newest first, as read.
      row("c3", "m1", "2026-12-04T10:00:00Z"),
      row("c2", "m1", "2026-12-03T18:00:00Z"),
      row("c1", "m2", "2026-12-03T18:00:00Z"),
      row("c0", "m2", "2026-12-03T08:00:00Z"),
    ];
    expect(mergeCommands(recent, pauses).map((c) => c.id)).toEqual(["c1", "c3"]);
    expect(mergeCommands([], pauses.slice(1)).map((c) => c.id)).toEqual(["c2", "c1"]);
  });
});

const M1 = "11111111-1111-4111-8111-111111111111";
const M2 = "22222222-2222-4222-8222-222222222222";

describe("since: the contiguous high-water mark", () => {
  const mission = (id: string) => ({ id }) as FleetSnapshot["missions"][number];
  const pt = (t: number) => ({ t, lat: 37, lon: 37, work: true });

  it("asks from the mark and names the later chunks held", () => {
    // Chunk 1 is late: 0 and 2 arrived.
    const tracks = mergeTracks(new Map(), {
      missions: [mission(M1), mission(M2)],
      tracks: [
        {
          missionId: M1,
          chunks: [
            { seq: 0, points: [pt(0)] },
            { seq: 2, points: [pt(2)] },
          ],
        },
      ],
    });
    const since = sinceOf(tracks);
    expect(since.get(M1)).toEqual({ after: 0, have: [2] });
    expect(since.has(M2)).toBe(false);
    const text = formatSince(since);
    expect(text).toBe(`${M1}:0:2`);
    expect(parseSince(text)).toEqual(since);
    expect(chunkFilter([M1, M2], parseSince(text))).toBe(
      `and(mission_id.eq.${M1},chunk_seq.gt.0,chunk_seq.not.in.(2)),mission_id.eq.${M2}`,
    );

    // The late chunk arrives (and chunk 2 again): sorted in, mark moves on.
    const next = mergeTracks(tracks, {
      missions: [mission(M1)],
      tracks: [
        {
          missionId: M1,
          chunks: [
            { seq: 1, points: [pt(1)] },
            { seq: 2, points: [pt(2)] },
          ],
        },
      ],
    });
    expect(next.get(M1)!.points.map((p) => p.t)).toEqual([0, 1, 2]);
    expect(sinceOf(next).get(M1)).toEqual({ after: 2, have: [] });
    expect(chunkFilter([M1], sinceOf(next))).toBe(`and(mission_id.eq.${M1},chunk_seq.gt.2)`);
  });

  it("drops closed missions and malformed since parts", () => {
    const tracks = mergeTracks(new Map(), {
      missions: [mission(M1)],
      tracks: [{ missionId: M1, chunks: [{ seq: 0, points: [pt(0)] }] }],
    });
    expect(mergeTracks(tracks, { missions: [], tracks: [] }).size).toBe(0);
    expect(parseSince(`${M1}:x,nope:1,${M2}:-2,${M2}:-1:a.0.3`)).toEqual(
      new Map([[M2, { after: -1, have: [0, 3] }]]),
    );
  });
});

describe("live points: pruned after the stored track", () => {
  const pt = (t: number) => ({ t, lat: 37, lon: 37, work: true });
  const open = new Set([M1]);
  const stored = (ts: number[]) =>
    new Map([[M1, addChunks(EMPTY_TRACK, [{ seq: 0, points: ts.map(pt) }])]]);

  it("drops live points at or before the last stored t, and closed missions", () => {
    const live = new Map([
      [M1, [pt(5), pt(10), pt(11), pt(12)]],
      [M2, [pt(1)]],
    ]);
    const out = pruneLive(live, stored([0, 10]), open);
    expect(out.get(M1)!.map((p) => p.t)).toEqual([11, 12]);
    expect(out.has(M2)).toBe(false);
    // Nothing to drop: the same map.
    expect(pruneLive(out, stored([0, 10]), open)).toBe(out);
    // Everything stored: the mission's list goes.
    expect(pruneLive(out, stored([0, 12]), open).size).toBe(0);
  });

  it("appends a batch in time order, then prunes", () => {
    const live = new Map([[M1, [pt(11), pt(13)]]]);
    const pending = new Map([
      [M1, [pt(12), pt(14)]],
      [M2, [pt(1)]],
    ]);
    const out = appendLive(live, pending, stored([0, 10]), open);
    expect(out.get(M1)!.map((p) => p.t)).toEqual([11, 12, 13, 14]);
    expect(out.has(M2)).toBe(false);
    expect(live.get(M1)!.map((p) => p.t)).toEqual([11, 13]);
  });

  it("the live tail starts at the stored track's last point", () => {
    const tracks = stored([0, 10]);
    expect(liveTail(tracks.get(M1), [pt(9), pt(11)]).map((p) => p.t)).toEqual([10, 11]);
    expect(liveTail(tracks.get(M1), [pt(9)])).toEqual([]);
    expect(liveTail(undefined, [pt(1)]).map((p) => p.t)).toEqual([1]);
  });
});
