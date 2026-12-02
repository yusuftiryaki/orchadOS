import { describe, expect, it } from "vitest";
import { isStale } from "./data";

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
