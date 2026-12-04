import { pickCloud } from "@/lib/lidar/pick-cloud";
import type { CrownValues } from "./crown-guide";

// The 3D section of a tree's page (docs/3d-dunya.md §12, design
// docs/superpowers/specs/2026-12-04-tek-agac-design.md §3.4): which visits'
// tree clouds files hold the tree, which one opens first, and where "Bahçede
// gör" leads. Pure; the reads are tree-3d-data.ts.

// A tree_clouds asset row as read.
export interface TreeCloudRow {
  id: string;
  session_id: string;
  uri: string;
  content_hash: string;
  created_at: string;
  registration_id: string | null;
}

// The row to read per visit. The readers' rule (docs/arayuzler.md "Ağaç
// bulutları"): per (session, pose.registration_id) the newest by created_at,
// ties by the larger id. A visit with files of several runs (staff only: row
// level security shows parcel readers the accepted run's alone) shows the
// run the staff world shows (lib/lidar/pick-cloud.ts): the one on the visit's
// registration band (`bandRun`: visit id -> the band's run, the run under
// review or the newest), else the newest file.
export function newestTreeClouds(
  rows: Iterable<TreeCloudRow>,
  bandRun: Map<string, string | null> = new Map(),
): Map<string, TreeCloudRow> {
  const newer = (a: TreeCloudRow, b: TreeCloudRow) => {
    const ta = Date.parse(a.created_at);
    const tb = Date.parse(b.created_at);
    return ta !== tb ? ta > tb : a.id > b.id;
  };
  const perRun = new Map<string, TreeCloudRow>();
  for (const row of rows) {
    const key = `${row.session_id}\n${row.registration_id ?? ""}`;
    const seen = perRun.get(key);
    if (!seen || newer(row, seen)) perRun.set(key, row);
  }
  const perVisit = new Map<string, TreeCloudRow[]>();
  for (const row of perRun.values()) {
    const list = perVisit.get(row.session_id) ?? [];
    list.push(row);
    perVisit.set(row.session_id, list);
  }
  const out = new Map<string, TreeCloudRow>();
  for (const [visit, list] of perVisit) {
    list.sort((a, b) => (newer(a, b) ? -1 : newer(b, a) ? 1 : 0));
    const picked = pickCloud(
      list.map((row) => ({ row, registrationId: row.registration_id })),
      bandRun.get(visit) ?? null,
    );
    if (picked) out.set(visit, picked.row);
  }
  return out;
}

export interface Tree3dVisit {
  id: string;
  // The visit's day (ISO), for the selector.
  time: string;
  // Not published yet (staff only).
  inReview: boolean;
  // The visit's tree_clouds asset.
  assetId: string;
  // The visit's LiDAR crown values of the tree (measurement lines), if any.
  crown: CrownValues | null;
}

export interface Tree3d {
  parcelId: string;
  treeId: string;
  // Newest first; only visits whose file holds the tree.
  visits: Tree3dVisit[];
  // Opened first: the newest, or the expert's reviewed visit.
  initialVisitId: string;
  // Tour visits with a 3D world (newest first): "Bahçede gör" opens one.
  worldVisitIds: string[];
}

export interface SignedTreeClouds {
  url: string | null;
  // A demo session reached its cap.
  capped: boolean;
}

// The visits whose file holds the tree, in the order given (newest first).
// `holds` reads the file's header: false leaves the visit out; null (the
// header could not be read) keeps it, so the viewer says it could not open
// rather than hiding a scan that may hold the tree.
export function tree3dVisits(
  visits: { id: string; time: string; inReview: boolean }[],
  clouds: Map<string, TreeCloudRow>,
  holds: Map<string, boolean | null>,
  crowns: Map<string, CrownValues>,
): Tree3dVisit[] {
  return visits.flatMap((v) => {
    const row = clouds.get(v.id);
    if (!row || holds.get(row.id) === false) return [];
    return [
      {
        id: v.id,
        time: v.time,
        inReview: v.inReview,
        assetId: row.id,
        crown: crowns.get(v.id) ?? null,
      },
    ];
  });
}

// The visit the viewer opens with: the preferred one (the expert's reviewed
// visit) when listed, else the newest.
export function initialTree3dVisit(
  visits: Pick<Tree3dVisit, "id">[],
  preferred: string | null = null,
): string | null {
  return (preferred && visits.find((v) => v.id === preferred)?.id) || visits[0]?.id || null;
}

// The tour visit "Bahçede gör" opens the world of: the visit on screen when
// its tour has a 3D world, else the newest that has one (`worlds` newest
// first); null: no 3D world in the tour, no link.
export function worldVisitFor(shownVisitId: string | null, worlds: string[]): string | null {
  if (shownVisitId && worlds.includes(shownVisitId)) return shownVisitId;
  return worlds[0] ?? null;
}

// Most tree clouds files a page reads the header of (newest visits first).
export const TREE_3D_MAX_VISITS = 12;

// The tour's address parameter that opens its 3D world in the single-tree
// mode (with ?agac=<tree id>): the tour pages pass it as TourStart.world.
export const TOUR_WORLD_PARAM = "dunya";
export const TOUR_WORLD_TREE = "agac";

// "Bahçede gör": the tour (`base`: its gezi path) on the visit, near the
// tree, its 3D world open in the single-tree mode on the tree.
export function treeWorldHref(base: string, visitId: string, treeId: string): string {
  const query = new URLSearchParams({ ziyaret: visitId, agac: treeId });
  query.set(TOUR_WORLD_PARAM, TOUR_WORLD_TREE);
  return `${base}?${query.toString()}`;
}

// The tree the tour's 3D world opens on in the single-tree mode: the ?agac=
// tree when ?dunya=agac asks for it and the tree is the parcel's; else null.
export function tourWorldTree(
  world: string | undefined,
  treeId: string | undefined,
  trees: { id: string }[],
): string | null {
  if (world !== TOUR_WORLD_TREE || !treeId) return null;
  return trees.some((t) => t.id === treeId) ? treeId : null;
}
