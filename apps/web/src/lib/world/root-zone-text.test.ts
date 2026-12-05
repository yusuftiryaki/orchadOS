import { describe, expect, it } from "vitest";
import { rootZone, type RootZone } from "./root-zone";
import { rootZoneDetail } from "./root-zone-text";

const drawn = (z: RootZone) => {
  if (z.kind !== "zone") throw new Error("no zone");
  return z;
};

describe("rootZoneDetail", () => {
  const base = { irrigation: "irrigated" as const, generalClass: null };
  it("names the other scan's day for a crown diameter from it", () => {
    const z = drawn(
      rootZone({ ...base, crownDiameterM: 4, treeHeightM: null, crownFromVisitDate: "2025-08-01" }),
    );
    expect(rootZoneDetail(z)).toMatch(/^root-zone-v1 · taç ölçüsü .+ taramasından$/);
  });

  it("a height from another visit says only that it was drawn from the height", () => {
    const z = drawn(
      rootZone({ ...base, crownDiameterM: null, treeHeightM: 4, crownFromVisitDate: "2025-08-01" }),
    );
    expect(rootZoneDetail(z)).toBe("root-zone-v1 · taç ölçüsü yok, ağacın boyundan çizildi");
  });

  it("adds the unknown irrigation", () => {
    const z = drawn(
      rootZone({
        crownDiameterM: 4,
        treeHeightM: null,
        irrigation: "unknown",
        generalClass: null,
        crownFromVisitDate: null,
      }),
    );
    expect(rootZoneDetail(z)).toBe("root-zone-v1 · sulama bilinmiyor");
  });
});
