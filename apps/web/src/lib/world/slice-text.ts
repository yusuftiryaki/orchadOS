import { formatMeasure, t } from "@/lib/i18n";
import type { SliceKind } from "./tree-focus";

const tm = t.portal.tour.world.treeMode;

// "Yükseklik 2,4 m", "Gövdeden 0,6 m": the slice's place (the 3D world's
// single-tree mode and the tree card's 3D).
export function sliceText(kind: SliceKind, value: number): string {
  if (kind === "horizontal") return tm.height(formatMeasure(value, "m"));
  const text = formatMeasure(Math.abs(value), "m");
  return tm.fromTrunk(value < -0.005 ? `−${text}` : text);
}
