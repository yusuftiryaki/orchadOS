import { pickCloud } from "@/lib/lidar/pick-cloud";
import type { HealthClass } from "@/lib/map/tree-style";
import {
  CROWN_FALLBACK_MONTHS,
  monthsBefore,
  rootZone,
  type Irrigation,
  type RootZone,
} from "@/lib/world/root-zone";
import { compareWithinSession, type AssessmentRow } from "./classes";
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
  // The tree's published overall class in this visit (root zone: dead and
  // absent draw none; docs/uzman-ajan-onerileri.md 13.3, 13.8/6).
  generalClass: HealthClass | null;
  // Without the visit's own crown values: the newest of the tree's earlier
  // ones within 18 months (13.3), for the root zone only (the measurement
  // lines never use it).
  crownFallback: CrownFallback | null;
}

export interface CrownFallback {
  values: CrownValues;
  // The day (ISO) of the visit the values come from.
  visitDate: string;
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
  // The parcel's irrigation (the schematic root zone, 13.2).
  irrigation: Irrigation;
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
  extra: {
    classes?: Map<string, HealthClass | null>;
    fallbacks?: Map<string, CrownFallback | null>;
  } = {},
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
        generalClass: extra.classes?.get(v.id) ?? null,
        crownFallback: extra.fallbacks?.get(v.id) ?? null,
      },
    ];
  });
}

// A visit with its day, whether it is published, and the tree's crown values
// in it (if any): the candidates of the crown fallback.
export interface CrownVisit {
  id: string;
  time: string;
  inReview: boolean;
  crown: CrownValues | null;
}

// The crown fallback of a visit without crown values of its own (13.3): the
// newest of the tree's crown values from an earlier visit at most
// CROWN_FALLBACK_MONTHS before it (the boundary day included), seen with
// the same visibility (the owner: published visits only). Null when the
// visit has its own values or no earlier visit qualifies.
export function crownFallbackFor(
  visit: CrownVisit,
  visits: CrownVisit[],
  audience: "owner" | "staff",
): CrownFallback | null {
  if (visit.crown) return null;
  const at = Date.parse(visit.time);
  const since = monthsBefore(visit.time, CROWN_FALLBACK_MONTHS).getTime();
  let best: CrownVisit | null = null;
  for (const v of visits) {
    if (v.id === visit.id || !v.crown) continue;
    if (audience === "owner" && v.inReview) continue;
    const t = Date.parse(v.time);
    if (!(t < at) || t < since) continue;
    if (!best || t > Date.parse(best.time)) best = v;
  }
  return best && best.crown ? { values: best.crown, visitDate: best.time } : null;
}

// The tree's published overall class per visit (root zone, 13.8/6): the
// assessment shown for it (compareWithinSession: expert > model > ai, then
// the newest), in published visits only and never from an AI row (owners
// do not see those; staff get the same answer). Visits in review have none.
export function publishedClasses(
  rows: Iterable<Pick<AssessmentRow, keyof AssessmentRow>>,
  publishedVisitIds: Set<string>,
): Map<string, HealthClass | null> {
  const best = new Map<string, AssessmentRow>();
  for (const row of rows) {
    if (row.source === "ai" || !publishedVisitIds.has(row.session_id)) continue;
    const seen = best.get(row.session_id);
    if (!seen || compareWithinSession(row, seen) < 0) best.set(row.session_id, row);
  }
  return new Map([...best].map(([visit, row]) => [visit, row.overall_class]));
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

// The visit's schematic root zone (root-zone.ts): from its own crown values,
// else the 18-month fallback (the label then names its scan's day).
export function visitRootZone(
  visit: Pick<Tree3dVisit, "crown" | "crownFallback" | "generalClass">,
  irrigation: Irrigation,
): RootZone {
  const fallback = visit.crown ? null : visit.crownFallback;
  const values = visit.crown ?? fallback?.values ?? null;
  return rootZone({
    crownDiameterM: values?.diameterM?.value ?? null,
    treeHeightM: values?.heightM?.value ?? null,
    irrigation,
    generalClass: visit.generalClass,
    crownFromVisitDate: fallback?.visitDate ?? null,
  });
}
