import { describe, expect, it } from "vitest";
import {
  initialTree3dVisit,
  newestTreeClouds,
  tourWorldTree,
  tree3dVisits,
  treeWorldHref,
  worldVisitFor,
  type TreeCloudRow,
} from "./tree-3d";

// Which visits the tree's 3D lists, which opens first, and "Bahçede gör"
// (docs/3d-dunya.md §12).

const row = (
  id: string,
  session: string,
  created: string,
  registration: string | null = null,
): TreeCloudRow => ({
  id,
  session_id: session,
  uri: `storage://media/${id}`,
  content_hash: `h-${id}`,
  created_at: created,
  registration_id: registration,
});

describe("newestTreeClouds", () => {
  it("takes the newest row per visit and run, ties by the larger id", () => {
    const picked = newestTreeClouds([
      row("a1", "v1", "2026-11-01T10:00:00Z", "r1"),
      row("a2", "v1", "2026-11-02T10:00:00Z", "r1"),
      row("b1", "v2", "2026-11-01T10:00:00Z"),
      row("b2", "v2", "2026-11-01T10:00:00Z"),
    ]);
    expect(picked.get("v1")?.id).toBe("a2");
    expect(picked.get("v2")?.id).toBe("b2");
  });

  it("shows a visit's newest run when no band names a run", () => {
    const picked = newestTreeClouds([
      row("old-run", "v1", "2026-11-03T10:00:00Z", "r1"),
      row("new-run", "v1", "2026-11-04T10:00:00Z", "r2"),
      row("old-run-rerun", "v1", "2026-11-03T12:00:00Z", "r1"),
    ]);
    expect(picked.get("v1")?.id).toBe("new-run");
  });

  it("shows the band's run, as the staff world does (pickCloud)", () => {
    const rows = [
      row("accepted", "v1", "2026-11-03T10:00:00Z", "r1"),
      row("accepted-rerun", "v1", "2026-11-03T12:00:00Z", "r1"),
      row("rejected", "v1", "2026-11-04T10:00:00Z", "r2"),
      row("only", "v2", "2026-11-04T10:00:00Z", "r3"),
    ];
    const picked = newestTreeClouds(
      rows,
      new Map([
        ["v1", "r1"],
        ["v2", "r9"],
      ]),
    );
    expect(picked.get("v1")?.id).toBe("accepted-rerun");
    // A band run without a file: the visit's newest file.
    expect(picked.get("v2")?.id).toBe("only");
    expect(newestTreeClouds(rows, new Map([["v1", null]])).get("v1")?.id).toBe("rejected");
  });
});

describe("tree3dVisits", () => {
  const visits = [
    { id: "v3", time: "2026-09-01", inReview: true },
    { id: "v2", time: "2025-09-01", inReview: false },
    { id: "v1", time: "2024-09-01", inReview: false },
    { id: "v0", time: "2023-09-01", inReview: false },
  ];
  const clouds = newestTreeClouds([
    row("c3", "v3", "2026-09-02T00:00:00Z"),
    row("c2", "v2", "2025-09-02T00:00:00Z"),
    row("c1", "v1", "2024-09-02T00:00:00Z"),
  ]);
  const crown = {
    heightM: { value: 3, uncertainty: null },
    diameterM: { value: 2, uncertainty: null },
    volumeM3: null,
    baseM: null,
  };

  it("lists the visits whose file holds the tree, newest first, with their crowns", () => {
    const list = tree3dVisits(
      visits,
      clouds,
      new Map([
        ["c3", true],
        ["c2", false],
        ["c1", true],
      ]),
      new Map([["v1", crown]]),
    );
    expect(list).toEqual([
      { id: "v3", time: "2026-09-01", inReview: true, assetId: "c3", crown: null },
      { id: "v1", time: "2024-09-01", inReview: false, assetId: "c1", crown },
    ]);
  });

  it("keeps a visit whose header could not be read (the viewer says so)", () => {
    const list = tree3dVisits(visits, clouds, new Map([["c2", null]]), new Map());
    expect(list.map((v) => v.id)).toEqual(["v3", "v2", "v1"]);
  });

  it("opens with the newest, or the preferred visit when listed", () => {
    const list = [{ id: "v3" }, { id: "v1" }];
    expect(initialTree3dVisit(list)).toBe("v3");
    expect(initialTree3dVisit(list, "v1")).toBe("v1");
    expect(initialTree3dVisit(list, "v9")).toBe("v3");
    expect(initialTree3dVisit([], "v1")).toBeNull();
  });
});

describe("Bahçede gör", () => {
  it("opens the world of the visit on screen when it has one, else the newest", () => {
    expect(worldVisitFor("v2", ["v3", "v2"])).toBe("v2");
    expect(worldVisitFor("v1", ["v3", "v2"])).toBe("v3");
    expect(worldVisitFor("v1", [])).toBeNull();
  });

  it("links the tour on the visit and the tree, the world in the single-tree mode", () => {
    expect(treeWorldHref("/portal/parsel/p/gezi", "v2", "t1")).toBe(
      "/portal/parsel/p/gezi?ziyaret=v2&agac=t1&dunya=agac",
    );
  });

  it("opens the world on the tree only when asked and the tree is the parcel's", () => {
    const trees = [{ id: "t1" }, { id: "t2" }];
    expect(tourWorldTree("agac", "t1", trees)).toBe("t1");
    expect(tourWorldTree(undefined, "t1", trees)).toBeNull();
    expect(tourWorldTree("agac", undefined, trees)).toBeNull();
    expect(tourWorldTree("agac", "t9", trees)).toBeNull();
    expect(tourWorldTree("baska", "t1", trees)).toBeNull();
  });
});
