import { describe, expect, it } from "vitest";
import { mergeCommands } from "./fleet";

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
