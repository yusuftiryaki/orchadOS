import { Suspense, type ComponentProps } from "react";
import type { Tree3d } from "@/lib/portal/tree-3d";
import { Tree3dSection } from "./tree-3d-section";

// The tree's 3D section behind <Suspense> (docs/3d-dunya.md §12): its reads
// (the visits' tree clouds headers, up to a few seconds when storage is slow)
// do not hold the rest of the tree card or the expert's review; the section
// appears when they are done. A failed read shows no section.

type SectionProps = Omit<ComponentProps<typeof Tree3dSection>, "data">;
export type Tree3dAsyncProps = SectionProps & { data: Promise<Tree3d | null> };

async function Resolved({ data, ...props }: Tree3dAsyncProps) {
  const tree3d = await data.catch(() => null);
  // Keyed by tree: another tree's section starts afresh (its default visit).
  return tree3d ? <Tree3dSection key={tree3d.treeId} data={tree3d} {...props} /> : null;
}

export function Tree3dAsync(props: Tree3dAsyncProps) {
  return (
    <Suspense fallback={null}>
      <Resolved {...props} />
    </Suspense>
  );
}
