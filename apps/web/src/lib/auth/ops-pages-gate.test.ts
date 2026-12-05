import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { canSeeFleet, type UserRoles } from "./roles";

// The operations layout lets field staff in for the fleet map
// (/operasyon/filo) and the station network (/operasyon/plan/ag, read only);
// every other operations page must keep its own requireSection("operasyon"),
// or field staff would reach it.

const OPS_DIR = fileURLToPath(new URL("../../app/operasyon", import.meta.url));

function pages(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return pages(path);
    return e.name === "page.tsx" ? [path] : [];
  });
}

describe("operations pages gate", () => {
  const all = pages(OPS_DIR);

  it("finds the pages", () => {
    expect(all.length).toBeGreaterThan(30);
  });

  it.each(all.map((p) => [relative(OPS_DIR, p), p]))("%s checks its own access", (rel, path) => {
    const source = readFileSync(path, "utf8");
    const fleetPage =
      rel.startsWith("filo/") ||
      rel.startsWith("filo\\") ||
      rel === "plan/ag/page.tsx" ||
      rel === "plan\\ag\\page.tsx";
    if (fleetPage) {
      expect(source).toContain("requireFleet()");
    } else {
      expect(source).toContain('requireSection("operasyon")');
    }
  });
});

describe("canSeeFleet", () => {
  const roles = (orgRoles: UserRoles["orgRoles"], parcelRoles: UserRoles["parcelRoles"] = []) => ({
    orgRoles,
    parcelRoles,
    customer: false,
  });
  it("lets ops and field staff in, never owners, viewers or experts", () => {
    expect(canSeeFleet(roles(["ops"]))).toBe(true);
    expect(canSeeFleet(roles(["field_staff"]))).toBe(true);
    expect(canSeeFleet(roles(["expert"]))).toBe(false);
    expect(canSeeFleet(roles([], ["owner", "viewer"]))).toBe(false);
    expect(canSeeFleet({ ...roles([]), customer: true })).toBe(false);
  });
});
