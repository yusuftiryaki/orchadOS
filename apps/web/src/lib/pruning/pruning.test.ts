import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { toAr, type Touch } from "@/lib/world/orchard-ar";
import {
  ADVICE_URL,
  confidence,
  nearestTree,
  parseAdvice,
  sceneOf,
  suggestionInView,
  suggestionPoints,
  treeSize,
} from "./advice";
import { alignOnTree } from "./align";
import { decide, feedbackFile, loadDecisions, saveDecisions } from "./feedback";

const raw = () =>
  JSON.parse(readFileSync(path.join(process.cwd(), "public", ADVICE_URL), "utf8")) as Record<
    string,
    unknown
  >;

describe("the trial bundle", () => {
  const advice = parseAdvice(raw());

  it("has trees with suggested branches that can be drawn", () => {
    expect(advice.trees.length).toBeGreaterThan(5);
    const shown = advice.trees.flatMap((t) => t.suggestions.map((s, i) => ({ t, s, i })));
    expect(shown.length).toBeGreaterThan(5);
    expect(new Set(shown.map((x) => x.s.id)).size).toBe(shown.length);
    for (const { t, s, i } of shown) {
      const points = suggestionPoints(t, i);
      expect(points.length).toBeGreaterThan(1);
      // The cut is where the suggested wood starts.
      const near = Math.min(
        ...points.slice(1).map((p) => Math.hypot(...p.map((v, k) => v - points[0][k]))),
      );
      expect(near).toBeLessThan(0.3);
      expect(s.reasons.length).toBeGreaterThan(0);
    }
    for (const t of advice.trees) {
      const { heightM, radiusM } = treeSize(t);
      expect(heightM).toBeGreaterThan(1);
      expect(heightM).toBeLessThan(8);
      expect(radiusM).toBeLessThan(6);
    }
  });

  it("is the only thing accepted: synthetic, this schema, whole segments", () => {
    expect(() => parseAdvice({ ...raw(), synthetic: false })).toThrow();
    expect(() => parseAdvice({ ...raw(), schema: "orchados.pruning_advice/1" })).toThrow();
    expect(() => parseAdvice(null)).toThrow();
    const bad = raw();
    (bad.trees as { segments: unknown[] }[])[0].segments.push([0, 0, 0, 1, 1, 1, 5, 99]);
    expect(() => parseAdvice(bad)).toThrow("bad segment");
  });

  it("finds the neighbour", () => {
    const near = nearestTree(advice.trees, advice.trees[0]);
    expect(near?.id).not.toBe(advice.trees[0].id);
    expect(nearestTree([advice.trees[0]], advice.trees[0])).toBeNull();
  });

  it("keeps the answers and writes them for the pipeline", () => {
    const store = new Map<string, string>();
    const s = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    };
    const ids = advice.trees.flatMap((t) => t.suggestions.map((x) => x.id));
    let d = decide({}, ids[0], "cut");
    d = decide(d, ids[1], "kept");
    expect(decide(d, ids[1], "kept")).toEqual({ [ids[0]]: "cut" });
    expect(saveDecisions(advice, { ...d, gone: "cut" }, s)).toBe(true);
    expect(loadDecisions(advice, s)).toEqual(d);
    const file = feedbackFile(advice, d);
    expect(file).toMatchObject({
      schema: "orchados.pruning_feedback/1",
      session_id: advice.sessionId,
      model_hash: advice.modelHash,
      synthetic: true,
    });
    expect(file.items.map((x) => [x.suggestion_id, x.decision])).toEqual([
      [ids[0], "cut"],
      [ids[1], "kept"],
    ]);
    expect(loadDecisions(advice, { ...s, getItem: () => "{" })).toEqual({});
    const full = {
      ...s,
      setItem: () => {
        throw new Error("full");
      },
    };
    expect(saveDecisions(advice, d, full)).toBe(false);
  });
});

it("looks for the branch in the middle of the view", () => {
  const groups = [
    { id: "a", points: [[0, 2, -3]] as [number, number, number][] },
    { id: "b", points: [[1, 2, -3]] as [number, number, number][] },
  ];
  const look = (dir: [number, number, number]) => suggestionInView(groups, { eye: [0, 2, 0], dir });
  expect(look([0, 0, -1])).toBe("a");
  expect(look([0.3, 0, -1])).toBe("b");
  expect(look([0, 0, 1])).toBeNull();
  expect(look([0, 0, 0])).toBeNull();
});

it("scene axes: east is x, up is y, north is -z", () => {
  expect(sceneOf(1000, 2000, 3000)).toEqual([1, 3, -2]);
  expect([0.6, 0.3, 0.1].map(confidence)).toEqual(["high", "medium", "low"]);
});

describe("alignment on the work tree", () => {
  const truth = { yawRad: 0.7, tx: 2, tz: -1 };
  const touch = (treeId: string, en: [number, number], off: [number, number] = [0, 0]): Touch => {
    const [x, z] = toAr(truth, en);
    return { treeId, en, ar: [x + off[0], z + off[1]] };
  };

  it("puts the tree exactly where it was touched", () => {
    const own = touch("a", [0, 0]);
    const fit = alignOnTree(own, touch("b", [8, 0], [0.1, 0.1]));
    if (typeof fit === "string") throw new Error(fit);
    const at = toAr(fit, own.en);
    expect(Math.hypot(at[0] - own.ar[0], at[1] - own.ar[1])).toBeLessThan(1e-9);
    // 14 cm beside the second point turns a branch 2 m out by less than 5 cm.
    const tip = toAr(fit, [2, 0]);
    const is = toAr(truth, [2, 0]);
    expect(Math.hypot(tip[0] - is[0], tip[1] - is[1])).toBeLessThan(0.05);
  });

  it("refuses points that are not as far apart as the trees", () => {
    expect(alignOnTree(touch("a", [0, 0]), touch("b", [8, 0], [0.8, -0.8]))).toBe("mismatch");
    expect(alignOnTree(touch("a", [0, 0]), touch("b", [2, 0]))).toBe("too_close");
  });
});
