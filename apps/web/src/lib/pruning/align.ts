import { align, toAr, type Alignment, type ArPoint, type Touch } from "@/lib/world/orchard-ar";

// Branches need a closer fit than labels on trees (lib/world/orchard-ar.ts): the
// two touched points have to be as far apart as the trees are, and the tree that
// is worked on stands exactly where it was touched; the second point only turns.

export const MAX_SPACING_ERROR_M = 0.5;

export function alignOnTree(own: Touch, other: Touch): Alignment | "mismatch" | "too_close" {
  const onMap = Math.hypot(own.en[0] - other.en[0], own.en[1] - other.en[1]);
  const inAr = Math.hypot(own.ar[0] - other.ar[0], own.ar[1] - other.ar[1]);
  if (Math.abs(onMap - inAr) > MAX_SPACING_ERROR_M) return "mismatch";
  const fit = align([own, other]);
  if (typeof fit === "string") return fit === "too_close" ? "too_close" : "mismatch";
  const at: ArPoint = toAr(fit, own.en);
  return { ...fit, tx: fit.tx + own.ar[0] - at[0], tz: fit.tz + own.ar[1] - at[1] };
}
