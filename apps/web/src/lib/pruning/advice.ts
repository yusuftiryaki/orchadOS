// The trial bundle of pruning advice (İP22, docs/budama-onerisi.md; written by
// `orchados-pipeline lidar advice web`, docs/arayuzler.md "Budama önerisi").
// Synthetic trees and a model trained on them: shows that the chain works.

export const ADVICE_SCHEMA = "orchados.pruning_advice_web/1";
export const ADVICE_URL = "/deneme/budama-onerisi.json";

export const REASONS = ["crowded", "inward", "upright", "low", "similar"] as const;
export type Reason = (typeof REASONS)[number];

// x0 y0 z0 x1 y1 z1 radius (millimetres; east, north, up around the trunk's
// foot) and the suggestion the wood belongs to, -1 for none.
export type Segment = [number, number, number, number, number, number, number, number];

export interface Suggestion {
  id: string;
  node: number;
  cutMm: [number, number, number];
  diameterMm: number;
  lengthM: number;
  volumeShare: number;
  probability: number;
  reasons: Reason[];
}

export interface AdviceTree {
  id: string;
  code: string;
  // The trunk's foot in the parcel, metres.
  en: [number, number];
  segments: Segment[];
  suggestions: Suggestion[];
}

export interface Advice {
  sessionId: string;
  modelHash: string;
  trees: AdviceTree[];
}

const isNumbers = (v: unknown, n: number): v is number[] =>
  Array.isArray(v) && v.length === n && v.every((x) => Number.isFinite(x));

export function parseAdvice(body: unknown): Advice {
  const b = body as Record<string, unknown> | null;
  // Only synthetic trials are ever drawn by this reader.
  if (b?.schema !== ADVICE_SCHEMA || b.synthetic !== true) throw new Error("not a trial bundle");
  const model = b.model as Record<string, unknown>;
  const trees = (b.trees as Record<string, unknown>[]).map((t): AdviceTree => {
    const suggestions = (t.suggestions as Record<string, unknown>[]).map((s): Suggestion => {
      if (!isNumbers(s.cut_mm, 3)) throw new Error("bad cut point");
      return {
        id: String(s.id),
        node: Number(s.node),
        cutMm: s.cut_mm as [number, number, number],
        diameterMm: Number(s.diameter_mm),
        lengthM: Number(s.length_m),
        volumeShare: Number(s.volume_share),
        probability: Number(s.probability),
        reasons: (s.reasons as Reason[]).filter((r) => REASONS.includes(r)),
      };
    });
    const segments = t.segments as Segment[];
    for (const s of segments) {
      if (!isNumbers(s, 8) || s[7] < -1 || s[7] >= suggestions.length) {
        throw new Error("bad segment");
      }
    }
    if (!isNumbers(t.en, 2)) throw new Error("bad position");
    return {
      id: String(t.tree_id),
      code: String(t.code),
      en: t.en as [number, number],
      segments,
      suggestions,
    };
  });
  return { sessionId: String(b.session_id), modelHash: String(model.model_hash), trees };
}

// East, north, up (mm) -> scene metres (x east, y up, z south).
export function sceneOf(e: number, n: number, u: number): [number, number, number] {
  return [e / 1000, u / 1000, -n / 1000];
}

// Scene bounds of a tree: its height and how far it reaches from the trunk.
export function treeSize(tree: AdviceTree): { heightM: number; radiusM: number } {
  let h = 0;
  let r = 0;
  for (const s of tree.segments) {
    h = Math.max(h, s[2], s[5]);
    r = Math.max(r, Math.hypot(s[0], s[1]), Math.hypot(s[3], s[4]));
  }
  return { heightM: h / 1000, radiusM: r / 1000 };
}

// Points along a suggestion's wood (scene metres around the trunk), for
// finding the one that is looked at.
export function suggestionPoints(tree: AdviceTree, index: number): [number, number, number][] {
  const out: [number, number, number][] = [sceneOf(...tree.suggestions[index].cutMm)];
  for (const s of tree.segments) {
    if (s[7] === index) out.push(sceneOf((s[0] + s[3]) / 2, (s[1] + s[4]) / 2, (s[2] + s[5]) / 2));
  }
  return out;
}

export interface Ray {
  eye: [number, number, number];
  dir: [number, number, number];
}

// The suggestion nearest to the middle of the view, at most maxDeg off it.
export function suggestionInView(
  groups: { id: string; points: [number, number, number][] }[],
  ray: Ray,
  maxDeg = 5,
): string | null {
  const len = Math.hypot(...ray.dir);
  if (len < 1e-6) return null;
  let best: string | null = null;
  let bestCos = Math.cos((maxDeg * Math.PI) / 180);
  for (const g of groups) {
    for (const p of g.points) {
      const d = [p[0] - ray.eye[0], p[1] - ray.eye[1], p[2] - ray.eye[2]];
      const dist = Math.hypot(d[0], d[1], d[2]);
      if (dist < 0.05) continue;
      const cos = (d[0] * ray.dir[0] + d[1] * ray.dir[1] + d[2] * ray.dir[2]) / (dist * len);
      if (cos > bestCos) {
        bestCos = cos;
        best = g.id;
      }
    }
  }
  return best;
}

// The tree nearest to another: the second point of the alignment.
export function nearestTree(trees: AdviceTree[], to: AdviceTree): AdviceTree | null {
  let best: AdviceTree | null = null;
  for (const t of trees) {
    if (t.id !== to.id && (!best || distance(t, to) < distance(best, to))) best = t;
  }
  return best;
}

export function distance(a: AdviceTree, b: AdviceTree): number {
  return Math.hypot(a.en[0] - b.en[0], a.en[1] - b.en[1]);
}

export type Confidence = "high" | "medium" | "low";

export function confidence(probability: number): Confidence {
  return probability >= 0.5 ? "high" : probability >= 0.25 ? "medium" : "low";
}
