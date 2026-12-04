"use client";

import dynamic from "next/dynamic";
import { useSyncExternalStore } from "react";
import { t } from "@/lib/i18n";
import { webglAvailable } from "@/lib/panorama/runtime";
import type { SignedTreeClouds, Tree3d } from "@/lib/portal/tree-3d";
import styles from "./tree-viewer.module.css";

// The "3D" section of a tree's page (docs/3d-dunya.md §12): the owner's tree
// card and the expert's selected tree. The page renders it only when a
// visit's tree clouds file holds the tree; without WebGL it renders nothing.
// The viewer (three.js) is loaded on the client only, when the section shows.

const TreeViewer = dynamic(() => import("./tree-viewer"), {
  ssr: false,
  loading: () => (
    <p className="muted" role="status">
      {t.tree3d.loading}
    </p>
  ),
});

// WebGL does not come and go: asked once per page. The viewer drives three.js
// directly, which needs WebGL 2 (the panorama viewers' probe accepts WebGL 1).
let webglKnown: boolean | null = null;
function hasWebgl(): boolean {
  webglKnown ??= webglAvailable({ webgl2: true });
  return webglKnown;
}
const noSubscription = () => () => undefined;

export function Tree3dSection({
  data,
  treeCode,
  sign,
  worldBase,
  headingLevel = 2,
  className,
}: {
  data: Tree3d;
  treeCode: string;
  sign: (parcelId: string, assetId: string) => Promise<SignedTreeClouds>;
  // The tour page ("…/gezi") for "Bahçede gör"; null: no link.
  worldBase: string | null;
  headingLevel?: 2 | 3;
  className?: string;
}) {
  // Known on the client only: nothing is rendered on the server or without WebGL.
  const webgl = useSyncExternalStore(noSubscription, hasWebgl, () => false);
  if (!webgl) return null;
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <section
      className={className ? `${styles.section} ${className}` : styles.section}
      aria-labelledby="agac-3d-baslik"
      data-testid="tree-3d"
    >
      <Heading id="agac-3d-baslik">{t.tree3d.title}</Heading>
      <p className="muted">{t.tree3d.intro}</p>
      {/* Keyed by tree: a soft navigation to another tree (the expert's list,
          save-and-next) starts on its default visit and turns again. */}
      <TreeViewer
        key={data.treeId}
        data={data}
        treeCode={treeCode}
        sign={sign}
        worldBase={data.worldVisitIds.length > 0 ? worldBase : null}
      />
    </section>
  );
}
