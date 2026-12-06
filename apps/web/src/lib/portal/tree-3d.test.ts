import { describe, expect, it } from "vitest";
import type { AssessmentRow } from "./classes";
import type { CrownValues } from "./crown-guide";
import {
  crownFallbackFor,
  isLeaflessVisit,
  initialTree3dVisit,
  publishedClasses,
  visitCrownDiameter,
  visitRootZone,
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
      {
        id: "v3",
        time: "2026-09-01",
        inReview: true,
        assetId: "c3",
        crown: null,
        generalClass: null,
        crownFallback: null,
      },
      {
        id: "v1",
        time: "2024-09-01",
        inReview: false,
        assetId: "c1",
        crown,
        generalClass: null,
        crownFallback: null,
      },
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

// The root zone's data (docs/3d-dunya.md §13; docs/uzman-ajan-onerileri.md
// 13.3, 13.8/6): the 18-month crown fallback and the published class.
const values = (diameter: number | null, height: number | null = null): CrownValues => ({
  diameterM: diameter === null ? null : { value: diameter, uncertainty: null },
  heightM: height === null ? null : { value: height, uncertainty: null },
  volumeM3: null,
  baseM: null,
});

describe("crownFallbackFor", () => {
  const winter = { id: "w", time: "2026-01-15T09:00:00Z", inReview: false, crown: null };
  it("takes the newest earlier visit's crown within 18 months", () => {
    const visits = [
      winter,
      { id: "a", time: "2025-08-01T09:00:00Z", inReview: false, crown: values(3) },
      { id: "b", time: "2025-06-01T09:00:00Z", inReview: false, crown: values(2) },
      { id: "later", time: "2026-06-01T09:00:00Z", inReview: false, crown: values(9) },
    ];
    expect(crownFallbackFor(winter, visits, "owner")).toEqual({
      values: values(3),
      visitDate: "2025-08-01T09:00:00Z",
    });
  });

  it("includes the boundary day 18 months before, not a day earlier", () => {
    const at = { id: "edge", time: "2024-07-15T09:00:00Z", inReview: false, crown: values(4) };
    expect(crownFallbackFor(winter, [winter, at], "owner")?.visitDate).toBe(at.time);
    const before = { ...at, time: "2024-07-14T09:00:00Z" };
    expect(crownFallbackFor(winter, [winter, before], "owner")).toBeNull();
  });

  it("owners never get it from a visit in review; staff do", () => {
    const review = { id: "r", time: "2025-09-01T09:00:00Z", inReview: true, crown: values(5) };
    const pub = { id: "p", time: "2025-05-01T09:00:00Z", inReview: false, crown: values(2) };
    expect(crownFallbackFor(winter, [winter, review, pub], "owner")?.visitDate).toBe(pub.time);
    expect(crownFallbackFor(winter, [winter, review, pub], "staff")?.visitDate).toBe(review.time);
  });

  it("is not used when a visit outside winter has its own crown values", () => {
    const own = { id: "s", time: "2026-06-15T09:00:00Z", inReview: false, crown: values(1) };
    const old = { id: "o", time: "2025-08-01T09:00:00Z", inReview: false, crown: values(3) };
    expect(crownFallbackFor(own, [own, old], "owner")).toBeNull();
    // A height alone is drawable too (13.3).
    const height = { ...own, crown: values(null, 3) };
    expect(crownFallbackFor(height, [height, old], "owner")).toBeNull();
  });

  // Rule 13.3 "en yeni yapraklı dönem lidar_crown": a leafless winter scan
  // (methodology §2: November–March) measures a narrower crown.
  it("a winter visit takes a leafy-season crown within 18 months over its own", () => {
    for (const time of ["2025-11-10T09:00:00Z", "2026-03-20T09:00:00Z"]) {
      const own = { id: "w", time, inReview: false, crown: values(2) };
      const leafy = { id: "l", time: "2025-07-01T09:00:00Z", inReview: false, crown: values(4) };
      expect(crownFallbackFor(own, [own, leafy], "owner")).toEqual({
        values: values(4),
        visitDate: leafy.time,
      });
    }
  });

  it("a winter visit keeps its own crown without a leafy one within 18 months", () => {
    const own = { ...winter, crown: values(2) };
    const oldLeafy = { id: "l", time: "2024-06-01T09:00:00Z", inReview: false, crown: values(4) };
    const earlierWinter = {
      id: "w0",
      time: "2025-12-01T09:00:00Z",
      inReview: false,
      crown: values(3),
    };
    expect(crownFallbackFor(own, [own, oldLeafy, earlierWinter], "owner")).toBeNull();
    // Without its own values, an earlier winter crown still serves.
    expect(crownFallbackFor(winter, [winter, oldLeafy, earlierWinter], "owner")?.visitDate).toBe(
      earlierWinter.time,
    );
  });

  it("prefers leafy-season candidates over newer winter ones", () => {
    const summer = { id: "s", time: "2026-07-01T09:00:00Z", inReview: false, crown: null };
    const leafy = { id: "l", time: "2025-09-01T09:00:00Z", inReview: false, crown: values(3) };
    const newerWinter = {
      id: "w",
      time: "2026-02-01T09:00:00Z",
      inReview: false,
      crown: values(2),
    };
    expect(crownFallbackFor(summer, [summer, leafy, newerWinter], "owner")?.visitDate).toBe(
      leafy.time,
    );
  });

  it("takes the newest valid diameter, else the newest valid height", () => {
    const heightOnly = {
      id: "h",
      time: "2025-09-01T09:00:00Z",
      inReview: false,
      crown: values(null, 3),
    };
    const diameter = { id: "d", time: "2025-06-01T09:00:00Z", inReview: false, crown: values(4) };
    const outOfRange = {
      id: "x",
      time: "2025-10-01T09:00:00Z",
      inReview: false,
      crown: values(20),
    };
    expect(
      crownFallbackFor(winter, [winter, heightOnly, diameter, outOfRange], "owner")?.visitDate,
    ).toBe(diameter.time);
    expect(crownFallbackFor(winter, [winter, heightOnly, outOfRange], "owner")?.visitDate).toBe(
      heightOnly.time,
    );
  });
});

describe("isLeaflessVisit", () => {
  it("is November to March (methodology §2), by the UTC month", () => {
    const months = Array.from({ length: 12 }, (_, i) =>
      isLeaflessVisit(`2026-${String(i + 1).padStart(2, "0")}-15T12:00:00Z`),
    );
    expect(months).toEqual([
      true,
      true,
      true,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      true,
      true,
    ]);
    expect(isLeaflessVisit("2026-03-31T23:30:00Z")).toBe(true);
    expect(isLeaflessVisit("2026-04-01T00:30:00Z")).toBe(false);
  });
});

describe("publishedClasses", () => {
  const a = (
    id: string,
    session: string,
    source: AssessmentRow["source"],
    cls: AssessmentRow["overall_class"],
    assessed = "2026-06-01T00:00:00Z",
  ): AssessmentRow => ({
    id,
    tree_id: "t",
    session_id: session,
    source,
    overall_class: cls,
    auto_approved: false,
    approved_at: null,
    assessed_at: assessed,
    created_at: assessed,
  });
  it("takes the shown assessment of published visits, never an AI row", () => {
    const map = publishedClasses(
      [
        a("1", "s1", "model", "healthy"),
        a("2", "s1", "expert", "dead"),
        a("3", "s2", "ai", "absent"),
        a("4", "s3", "expert", "dead"),
      ],
      new Set(["s1", "s2"]),
    );
    expect(map.get("s1")).toBe("dead");
    expect(map.has("s2")).toBe(false);
    // s3 is in review: no class yet, the zone is drawn (13.8/6).
    expect(map.has("s3")).toBe(false);
  });
});

describe("visitRootZone", () => {
  const site = (
    irrigation: "irrigated" | "rainfed",
    treeSpecies: string | null = null,
    parcelSpecies: string | null = null,
  ) => ({ irrigation, treeSpecies, parcelSpecies });

  it("uses the visit's crown, else the fallback with its day", () => {
    const own = visitRootZone(
      { crown: values(5), crownFallback: null, generalClass: "healthy" },
      site("irrigated"),
    );
    expect(own).toMatchObject({ kind: "zone", R1: 2.5, crownFromVisitDate: null });
    const fb = visitRootZone(
      {
        crown: null,
        crownFallback: { values: values(5), visitDate: "2025-08-01" },
        generalClass: null,
      },
      site("rainfed"),
    );
    expect(fb).toMatchObject({ kind: "zone", R1: 3.75, crownFromVisitDate: "2025-08-01" });
    expect(
      visitRootZone(
        { crown: values(5), crownFallback: null, generalClass: "absent" },
        site("rainfed"),
      ),
    ).toEqual({ kind: "none", reason: "dead_or_missing" });
  });

  it("a winter visit's fallback wins over its own crown", () => {
    const zone = visitRootZone(
      {
        crown: values(2),
        crownFallback: { values: values(5), visitDate: "2025-08-01" },
        generalClass: null,
      },
      site("irrigated"),
    );
    expect(zone).toMatchObject({ kind: "zone", R1: 2.5, crownFromVisitDate: "2025-08-01" });
  });

  it("names the other scan's day only for a crown diameter from it", () => {
    const zone = visitRootZone(
      {
        crown: null,
        crownFallback: { values: values(null, 4), visitDate: "2025-08-01" },
        generalClass: null,
      },
      site("rainfed"),
    );
    expect(zone).toMatchObject({ kind: "zone", source: "height", crownFromVisitDate: null });
  });

  it("draws the tree's effective species: its own, else the parcel's", () => {
    const visit = { crown: values(5), crownFallback: null, generalClass: null };
    expect(visitRootZone(visit, site("irrigated", null, null))).toMatchObject({
      species: "antep_fistigi",
      R1: 2.5,
    });
    // A lemon tree in an olive parcel: the lemon row (irrigated: R1 2.5, D2 1.2).
    expect(visitRootZone(visit, site("irrigated", "limon", "zeytin"))).toMatchObject({
      species: "limon",
      D2: 1.2,
    });
    // The parcel's species when the tree has none; an unknown code is generic.
    expect(visitRootZone(visit, site("rainfed", null, "ceviz"))).toMatchObject({
      species: "ceviz",
    });
    expect(visitRootZone(visit, site("rainfed", "erik", "zeytin"))).toMatchObject({
      species: "diger",
    });
  });
});

describe("visitCrownDiameter", () => {
  it("is the crown the zone is drawn from: the fallback first", () => {
    expect(visitCrownDiameter({ crown: values(5), crownFallback: null })).toBe(5);
    expect(
      visitCrownDiameter({
        crown: values(2),
        crownFallback: { values: values(4), visitDate: "2025-08-01" },
      }),
    ).toBe(4);
    expect(visitCrownDiameter({ crown: values(null, 4), crownFallback: null })).toBeNull();
    expect(visitCrownDiameter({ crown: null, crownFallback: null })).toBeNull();
  });
});
