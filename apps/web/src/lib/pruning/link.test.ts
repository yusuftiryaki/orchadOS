import { describe, expect, it } from "vitest";
import { toAr, type Alignment } from "@/lib/world/orchard-ar";
import {
  LINK_SCHEMA,
  MAX_REANCHOR_M,
  alignTwo,
  anchorTree,
  behindTrunk,
  freePair,
  offersEmptyGround,
  linkTrees,
  parseLinkAdvice,
  phoneEn,
  pickList,
  reanchor,
  toAdviceTree,
  tokenFromLocation,
  type LinkTree,
  type LinkView,
} from "./link";

const T = "0123456789abcdef".repeat(4);

function body(over: Record<string, unknown> = {}) {
  return {
    schema: LINK_SCHEMA,
    synthetic: true,
    parcel_id: "p1",
    session_id: "s1",
    method: { method: "m", method_version: "1", model_sha256: "h" },
    origin: { lat: 40.1, lon: 29.2 },
    trees: [
      {
        tree_id: "t1",
        code: "S1-1",
        foot_en: [10, 5],
        segments: [
          [0, 0, 0, 0, 0, 800, 60, -1],
          [0, 0, 800, 300, 0, 1500, 12, 0],
          [300, 0, 1500, 500, 0, 1900, 8, 0],
        ],
        cuts: [{ id: "t1#4", cut_mm: [0, 0, 800] }],
      },
    ],
    ...over,
  };
}

describe("tokenFromLocation", () => {
  it("accepts the token with junk pasted around it", () => {
    expect(tokenFromLocation("#" + T)).toBe(T);
    expect(tokenFromLocation("#" + T.toUpperCase() + " ")).toBe(T);
    expect(tokenFromLocation("#" + T + ".")).toBe(T);
    expect(tokenFromLocation("#" + T + ")")).toBe(T);
    expect(tokenFromLocation("", "?t=" + T)).toBe(T);
    expect(tokenFromLocation("#" + T + "%20")).toBe(T);
    expect(tokenFromLocation("", "?" + T)).toBe(T);
  });

  it("rejects anything that is not 64 hex characters", () => {
    expect(tokenFromLocation("#abc")).toBeNull();
    expect(tokenFromLocation("#" + T + "x")).toBeNull();
    expect(tokenFromLocation("")).toBeNull();
    expect(tokenFromLocation("", "?t=abc")).toBeNull();
    expect(tokenFromLocation("#%E0%A4%A")).toBeNull();
  });
});

describe("parseLinkAdvice", () => {
  it("reads a minimal valid bundle", () => {
    const a = parseLinkAdvice(body());
    expect(a.parcelId).toBe("p1");
    expect(a.sessionId).toBe("s1");
    expect(a.origin).toEqual({ lat: 40.1, lon: 29.2 });
    expect(a.trees[0]).toMatchObject({ treeId: "t1", code: "S1-1", footEn: [10, 5] });
    expect(a.trees[0].cuts).toEqual([{ id: "t1#4", cutMm: [0, 0, 800] }]);
  });

  it("rejects a non-synthetic bundle and the old schema", () => {
    expect(() => parseLinkAdvice(body({ synthetic: false }))).toThrow();
    expect(() => parseLinkAdvice(body({ schema: "orchados.pruning_advice_web/1" }))).toThrow();
    expect(() => parseLinkAdvice(null)).toThrow();
  });

  it("rejects malformed segments", () => {
    const bad = body();
    bad.trees[0].segments[1] = [0, 0, 0, 0, 0, 1, 5, 3];
    expect(() => parseLinkAdvice(bad)).toThrow();
    const short = body();
    short.trees[0].segments[0] = [0, 0, 0, 0, 0, 1, 5];
    expect(() => parseLinkAdvice(short)).toThrow();
  });
});

describe("toAdviceTree", () => {
  it("turns cuts into neutral suggestions", () => {
    const t = toAdviceTree(parseLinkAdvice(body()).trees[0]);
    expect(t.id).toBe("t1");
    expect(t.en).toEqual([10, 5]);
    expect(t.segments).toHaveLength(3);
    expect(t.suggestions).toEqual([
      {
        id: "t1#4",
        node: 0,
        cutMm: [0, 0, 800],
        diameterMm: 24,
        lengthM: 0,
        volumeShare: 0,
        probability: 0,
        reasons: [],
      },
    ]);
  });
});

describe("reanchor", () => {
  it("puts the tree's foot where it was touched and keeps the yaw", () => {
    const a: Alignment = { yawRad: 0.3, tx: 1, tz: 2, residualM: 0.2 };
    const r = reanchor(a, [10, 5], [3, 4]);
    const at = toAr(r, [10, 5]);
    expect(at[0]).toBeCloseTo(3, 9);
    expect(at[1]).toBeCloseTo(4, 9);
    expect(r.yawRad).toBe(0.3);
    expect(r.residualM).toBe(0);
  });
});

describe("alignTwo", () => {
  it("pins the parcel at the second touch, where the worker stands", () => {
    // The second touch is 0.2 m off the map's spacing: the first tree fits
    // exactly, then the second one does.
    const first = { treeId: "a", en: [0, 0] as [number, number], ar: [1, 1] as [number, number] };
    const second = {
      treeId: "b",
      en: [4, 0] as [number, number],
      ar: [5.2, 1] as [number, number],
    };
    const r = alignTwo(first, second);
    if (typeof r === "string") throw new Error(r);
    expect(toAr(r.atFirst, first.en)[0]).toBeCloseTo(1, 9);
    expect(toAr(r.atFirst, first.en)[1]).toBeCloseTo(1, 9);
    expect(toAr(r.atSecond, second.en)[0]).toBeCloseTo(5.2, 9);
    expect(toAr(r.atSecond, second.en)[1]).toBeCloseTo(1, 9);
    expect(r.atSecond.yawRad).toBe(r.atFirst.yawRad);
  });

  it("passes on a wrong pair", () => {
    const first = { treeId: "a", en: [0, 0] as [number, number], ar: [0, 0] as [number, number] };
    const second = { treeId: "b", en: [4, 0] as [number, number], ar: [9, 0] as [number, number] };
    expect(alignTwo(first, second)).toBe("mismatch");
  });
});

describe("offersEmptyGround", () => {
  it("is for the demo link with a tree and a neighbour only", () => {
    const advice = parseLinkAdvice(body());
    expect(offersEmptyGround(false, advice)).toBe(false);
    expect(offersEmptyGround(true, { ...advice, trees: advice.trees.slice(0, 1) })).toBe(false);
    expect(offersEmptyGround(true, { ...advice, trees: [advice.trees[0], advice.trees[0]] })).toBe(
      true,
    );
  });
});

describe("anchorTree", () => {
  const a: Alignment = { yawRad: 0.3, tx: 1, tz: 2, residualM: 0 };
  const trees = [
    { id: "a", footEn: [0, 0] as [number, number] },
    { id: "b", footEn: [6, 0] as [number, number] },
  ];

  it("finds the tree whose predicted foot is near the touch", () => {
    const foot = toAr(a, [6, 0]);
    expect(anchorTree(trees, a, [foot[0] + 1.2, foot[1]])?.id).toBe("b");
  });

  it("rejects a touch between rows", () => {
    const foot = toAr(a, [0, 0]);
    expect(MAX_REANCHOR_M).toBe(1.5);
    expect(anchorTree(trees, a, [foot[0], foot[1] + 2])).toBeNull();
  });
});

describe("behindTrunk", () => {
  it("is true only past the trunk as seen from the eye", () => {
    expect(behindTrunk([0, 0], [0, 5], [0, 6])).toBe(true);
    expect(behindTrunk([0, 0], [0, 5], [0, 4])).toBe(false);
    expect(behindTrunk([0, 0], [0, 5], [1, 5.05])).toBe(false);
  });
});

describe("linkTrees", () => {
  it("lists the inventory and marks trees missing from the bundle", () => {
    const view: LinkView = {
      parcelName: "A",
      expiresAt: "2027-03-31T21:00:00Z",
      demo: true,
      trees: [
        { treeId: "t1", code: "S1-1", position: [29.2, 40.1] },
        { treeId: "t2", code: "S3-11", position: null },
      ],
      advice: { assetId: "x", scannedOn: "2026-12-01" },
    };
    const advice = parseLinkAdvice(body());
    expect(linkTrees(view, advice)).toEqual([
      { treeId: "t1", code: "S1-1", measured: true, cuts: 1 },
      { treeId: "t2", code: "S3-11", measured: false, cuts: 0 },
    ]);
    expect(linkTrees(view, null).every((t) => !t.measured && t.cuts === 0)).toBe(true);
  });
});

describe("pickList", () => {
  const trees = [
    { treeId: "c", code: "S1-10", footEn: [0, 0] as [number, number] },
    { treeId: "b", code: "S1-2", footEn: [20, 0] as [number, number] },
    { treeId: "a", code: "S1-1", footEn: [10, 0] as [number, number] },
  ];

  it("sorts by code with numeric order without a position", () => {
    expect(pickList(trees, null).map((t) => t.code)).toEqual(["S1-1", "S1-2", "S1-10"]);
  });

  it("sorts by distance from the phone", () => {
    expect(pickList(trees, [19, 0]).map((t) => t.treeId)).toEqual(["b", "a", "c"]);
    expect(pickList(trees, [19, 0])[0]).toBe(trees[1]);
  });
});

describe("phoneEn", () => {
  it("is the origin at the origin and grows east and north", () => {
    const o = { lat: 40.1, lon: 29.2 };
    const at = phoneEn(o, { latitude: 40.1, longitude: 29.2 });
    expect(at[0]).toBeCloseTo(0, 9);
    expect(at[1]).toBeCloseTo(0, 9);
    const ne = phoneEn(o, { latitude: 40.1001, longitude: 29.2001 });
    expect(ne[0]).toBeGreaterThan(8);
    expect(ne[1]).toBeCloseTo(11.1, 0);
  });
});

describe("freePair", () => {
  const tree = (treeId: string, footEn: [number, number]): LinkTree => ({
    treeId,
    code: treeId,
    footEn,
    segments: [],
    cuts: [],
  });
  const trees = [tree("a", [0, 0]), tree("b", [4.2, 0.3]), tree("c", [-3, 3]), tree("d", [0, 9])];

  it("pairs the work tree with its nearest neighbour and their spacing", () => {
    const p = freePair(trees, "a");
    expect(p?.own.treeId).toBe("a");
    expect(p?.other.treeId).toBe("b");
    expect(Math.abs((p?.spacingM ?? 0) - Math.hypot(4.2, 0.3))).toBeLessThan(0.01);
    expect(freePair(trees, "d")?.other.treeId).toBe("c");
  });

  it("is null for an unknown tree or one without a neighbour", () => {
    expect(freePair(trees, "x")).toBeNull();
    expect(freePair([tree("a", [0, 0])], "a")).toBeNull();
  });
});
