import { describe, expect, it } from "vitest";
import { canopySuspect } from "./data";

const row = (values: Record<string, unknown>) => ({
  values,
  computedAt: "2026-12-03T10:00:00Z",
  methodVersion: "terrain-v1",
});

describe("canopySuspect", () => {
  it("true only when the staff row flags the canopy", () => {
    expect(canopySuspect(row({ canopy: { data_suspect: true } }))).toBe(true);
    expect(canopySuspect(row({ canopy: { data_suspect: false } }))).toBe(false);
    expect(canopySuspect(row({}))).toBe(false);
    expect(canopySuspect(row({ canopy: null }))).toBe(false);
    expect(canopySuspect(null)).toBe(false);
  });
});
