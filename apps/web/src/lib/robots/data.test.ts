import { describe, expect, it } from "vitest";
import { isStale, trackPoints } from "./data";

const now = new Date("2026-12-02T10:00:00Z");
const ago = (s: number) => new Date(now.getTime() - s * 1000).toISOString();

describe("isStale", () => {
  it("is stale when the robot was never seen", () => {
    expect(isStale(null, now)).toBe(true);
  });
  it("is fresh within 60 seconds", () => {
    expect(isStale(ago(30), now)).toBe(false);
  });
  it("is stale after 60 seconds", () => {
    expect(isStale(ago(90), now)).toBe(true);
  });
});

describe("trackPoints", () => {
  it("joins the chunks' [t, lat, lon, work] points in order, skipping malformed ones", () => {
    expect(
      trackPoints([
        {
          points: [
            [1, 37.06, 37.38, true],
            [2, 37.0601, 37.3801, false],
          ],
        },
        { points: [[3, "x", 37.38, true], "nope", [4, 37.0602, 37.3802, true]] },
        { points: null },
      ]),
    ).toEqual([
      { lat: 37.06, lon: 37.38 },
      { lat: 37.0601, lon: 37.3801 },
      { lat: 37.0602, lon: 37.3802 },
    ]);
  });
});
