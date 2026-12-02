import { localFrame, toEN } from "@/lib/world/geometry";
import { toAr, treesNear, type Alignment, type ArPoint, type Touch } from "@/lib/world/orchard-ar";
import { alignOnTree } from "./align";
import type { AdviceTree, Segment, Suggestion } from "./advice";

// The worker's pruning link (İP22, docs/superpowers/specs/2026-12-02-budama-usta-baglantisi-design.md):
// the bundle the link opens (`orchados.pruning_advice_link/1`, docs/arayuzler.md
// "Budama önerisi"), the token in the address, and the AR helpers of the walk:
// two touches align once, then one touch at each tree's foot re-anchors it.
// Pure functions; the page is app/budama.

export const LINK_SCHEMA = "orchados.pruning_advice_link/1";

// A touch at a tree's foot re-anchors the tree predicted nearest to it, if it
// is at most this far: farther, the touch was between trees.
export const MAX_REANCHOR_M = 1.5;

const TOKEN = /^[0-9a-f]{64}$/;

export interface LinkTree {
  treeId: string;
  code: string;
  // The trunk's foot found in the LiDAR scan, metres east and north of origin.
  footEn: [number, number];
  segments: Segment[];
  cuts: { id: string; cutMm: [number, number, number] }[];
}

export interface LinkAdvice {
  parcelId: string;
  sessionId: string;
  origin: { lat: number; lon: number };
  trees: LinkTree[];
}

export interface LinkView {
  parcelName: string;
  expiresAt: string;
  demo: boolean;
  // Inventory trees; a slot without a position has none.
  trees: { treeId: string; code: string; position: [number, number] | null }[];
  advice: { assetId: string; scannedOn: string } | null;
}

const isNumbers = (v: unknown, n: number): v is number[] =>
  Array.isArray(v) && v.length === n && v.every((x) => Number.isFinite(x));

export function parseLinkAdvice(body: unknown): LinkAdvice {
  const b = body as Record<string, unknown> | null;
  // Only synthetic advice is ever shown to a worker.
  if (b?.schema !== LINK_SCHEMA || b.synthetic !== true) throw new Error("not a link bundle");
  const origin = b.origin as Record<string, unknown> | null;
  if (!origin || !Number.isFinite(origin.lat) || !Number.isFinite(origin.lon)) {
    throw new Error("bad origin");
  }
  if (!Array.isArray(b.trees)) throw new Error("bad trees");
  const trees = (b.trees as Record<string, unknown>[]).map((t): LinkTree => {
    if (!isNumbers(t?.foot_en, 2)) throw new Error("bad position");
    if (!Array.isArray(t.cuts) || !Array.isArray(t.segments)) throw new Error("bad tree");
    const cuts = (t.cuts as Record<string, unknown>[]).map((c) => {
      if (!isNumbers(c?.cut_mm, 3)) throw new Error("bad cut point");
      if (typeof c.id !== "string") throw new Error("bad cut id");
      return { id: c.id, cutMm: c.cut_mm as [number, number, number] };
    });
    const segments = t.segments as Segment[];
    for (const s of segments) {
      if (!isNumbers(s, 8) || !Number.isInteger(s[7]) || s[7] < -1 || s[7] >= cuts.length) {
        throw new Error("bad segment");
      }
    }
    if (typeof t.tree_id !== "string" || typeof t.code !== "string") throw new Error("bad tree id");
    return {
      treeId: t.tree_id,
      code: t.code,
      footEn: t.foot_en as [number, number],
      segments,
      cuts,
    };
  });
  return {
    parcelId: String(b.parcel_id),
    sessionId: String(b.session_id),
    origin: { lat: origin.lat as number, lon: origin.lon as number },
    trees,
  };
}

// The token from the address: `#<token>`, or `?t=<token>` (or a bare
// `?<token>`) when a messenger moved it. Pasted junk (spaces, also as `%20`,
// case, one trailing `.`, `,` or `)`) is dropped; anything else that is not
// 64 hex characters is no token.
export function tokenFromLocation(hash: string, search?: string): string | null {
  const clean = (raw: string) => {
    let decoded = raw;
    try {
      decoded = decodeURIComponent(raw);
    } catch {
      return null;
    }
    const t = decoded
      .trim()
      .toLowerCase()
      .replace(/[.,)]$/, "");
    return TOKEN.test(t) ? t : null;
  };
  const fromHash = clean(hash.replace(/^#/, ""));
  if (fromHash) return fromHash;
  if (!search) return null;
  const query = search.replace(/^\?/, "");
  const t = new URLSearchParams(query).get("t");
  return (t ? clean(t) : null) ?? clean(query);
}

// Adapter for TreeWood and TreeScene: a cut is a suggestion without the
// reasons the worker does not see.
export function toAdviceTree(t: LinkTree): AdviceTree {
  const suggestions = t.cuts.map((c, i): Suggestion => {
    const first = t.segments.find((s) => s[7] === i);
    return {
      id: c.id,
      node: 0,
      cutMm: c.cutMm,
      diameterMm: first ? 2 * first[6] : 0,
      lengthM: 0,
      volumeShare: 0,
      probability: 0,
      reasons: [],
    };
  });
  return { id: t.treeId, code: t.code, en: t.footEn, segments: t.segments, suggestions };
}

// The inventory's trees in its order; those missing from the bundle were not
// measured (e.g. a sapling) and have no advice.
export function linkTrees(
  view: LinkView,
  advice: LinkAdvice | null,
): { treeId: string; code: string; measured: boolean; cuts: number }[] {
  const byId = new Map((advice?.trees ?? []).map((t) => [t.treeId, t]));
  return view.trees.map((t) => {
    const a = byId.get(t.treeId);
    return { treeId: t.treeId, code: t.code, measured: !!a, cuts: a?.cuts.length ?? 0 };
  });
}

// The same alignment shifted so the tree's foot lies exactly at the touch;
// the yaw is kept (lib/pruning/align.ts alignOnTree).
export function reanchor(a: Alignment, footEn: [number, number], touch: ArPoint): Alignment {
  const at = toAr(a, footEn);
  return { ...a, tx: a.tx + touch[0] - at[0], tz: a.tz + touch[1] - at[1], residualM: 0 };
}

export function anchorTree<T extends { footEn: [number, number] }>(
  trees: T[],
  a: Alignment,
  touch: ArPoint,
): T | null {
  let best: T | null = null;
  let bestD = MAX_REANCHOR_M;
  for (const t of trees) {
    const at = toAr(a, t.footEn);
    const d = Math.hypot(at[0] - touch[0], at[1] - touch[1]);
    if (d <= bestD) {
      best = t;
      bestD = d;
    }
  }
  return best;
}

// A point is behind the trunk when, seen from the eye, it lies more than
// 0.1 m past the trunk's foot (drawn faint).
export function behindTrunk(eye: ArPoint, foot: ArPoint, point: ArPoint): boolean {
  const dx = foot[0] - eye[0];
  const dz = foot[1] - eye[1];
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return false;
  return ((point[0] - foot[0]) * dx + (point[1] - foot[1]) * dz) / len > 0.1;
}

// The trees to choose from when touching: nearest to the phone first, by
// code without a position.
export function pickList<T extends { treeId: string; code: string; footEn: [number, number] }>(
  trees: T[],
  phone: [number, number] | null,
): T[] {
  const wrapped = trees.map((t) => ({ id: t.treeId, code: t.code, en: t.footEn, t }));
  return treesNear(wrapped, phone).map((w) => w.t);
}

// The empty-ground trial of the demo link: the work tree and its nearest
// neighbour, whose feet the two marks on open ground stand for, and how far
// apart the marks go. Null without such a pair.
export function freePair(
  trees: LinkTree[],
  workTreeId: string,
): { own: LinkTree; other: LinkTree; spacingM: number } | null {
  const own = trees.find((t) => t.treeId === workTreeId);
  if (!own) return null;
  let other: LinkTree | null = null;
  let spacingM = Infinity;
  for (const t of trees) {
    if (t === own) continue;
    const d = Math.hypot(t.footEn[0] - own.footEn[0], t.footEn[1] - own.footEn[1]);
    if (d < spacingM) {
      other = t;
      spacingM = d;
    }
  }
  return other ? { own, other, spacingM } : null;
}

// The phone's GPS position in the bundle's frame (east, north metres).
export function phoneEn(
  origin: { lat: number; lon: number },
  coords: { latitude: number; longitude: number },
): [number, number] {
  return toEN(localFrame(origin.lat, origin.lon), [coords.longitude, coords.latitude]);
}

// The empty-ground trial is offered on the demo org's link only, and needs a
// tree and a neighbour.
export function offersEmptyGround(demo: boolean, advice: LinkAdvice): boolean {
  return demo && advice.trees.length >= 2;
}

// Two touches align the parcel (the first tree fits exactly); the worker
// stands at the second, so the parcel is then pinned at the second touch, and
// that tree is the anchored one.
export function alignTwo(
  first: Touch,
  second: Touch,
): { atFirst: Alignment; atSecond: Alignment } | "mismatch" | "too_close" {
  const a = alignOnTree(first, second);
  if (typeof a === "string") return a;
  return { atFirst: a, atSecond: reanchor(a, second.en, second.ar) };
}
