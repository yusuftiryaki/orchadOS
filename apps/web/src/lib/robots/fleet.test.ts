import { describe, expect, it } from "vitest";
import { chunkFilter, formatSince, mergeCommands, parseSince } from "./fleet";
import { mergeTracks, sinceOf } from "./fleet-tracks";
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
