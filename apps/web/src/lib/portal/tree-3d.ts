import { pickCloud } from "@/lib/lidar/pick-cloud";
import type { HealthClass } from "@/lib/map/tree-style";
import { seasonOfMonth } from "@/lib/expert/season";
import { effectiveSpecies } from "@/lib/species";
import {
  CROWN_FALLBACK_MONTHS,
  monthsBefore,
  rootZone,
  validCrownDiameter,
  validTreeHeight,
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
  // The crown values the root zone draws from instead of the visit's own
  // (crownFallbackFor, 13.3): for the root zone only (the measurement lines
  // never use it).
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
  // The parcel's irrigation and the tree's and the parcel's own species
  // (the schematic root zone, 13.13.2; null: not set).
  irrigation: Irrigation;
  treeSpecies: string | null;
  parcelSpecies: string | null;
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

// Whether a visit falls in the leafless (winter) season: methodology §2,
// winter November–March (the v0.2 calendar; sessions carry no season field,
// the month decides, UTC). A leafless scan measures a narrower crown.
export function isLeaflessVisit(time: string): boolean {
  return seasonOfMonth(new Date(time).getUTCMonth() + 1, "methodology-v0.2") === "winter";
}

// Whether crown values can draw a root zone (13.3): a valid diameter or,
// failing that, a valid height.
function drawable(values: CrownValues | null): values is CrownValues {
  return (
    !!values &&
    (validCrownDiameter(values.diameterM?.value) || validTreeHeight(values.heightM?.value))
  );
}

// The crown fallback of a visit (13.3), for the root zone only (the
// measurement lines never use it). Candidates: the tree's crown values from
// earlier visits at most CROWN_FALLBACK_MONTHS before it (the boundary day
// included), seen with the same visibility (the owner: published visits
// only). Among them, leafy-season visits first, then: the newest with a
// valid diameter, else the newest with a valid height.
//
// - A visit with drawable values of its own outside winter uses them: null.
// - A winter (leafless) visit uses the newest leafy-season candidate when
//   one exists, even over its own values; without one, its own values (when
//   drawable), else a winter candidate.
// - A visit without drawable values of its own: the candidates above.
export function crownFallbackFor(
  visit: CrownVisit,
  visits: CrownVisit[],
  audience: "owner" | "staff",
): CrownFallback | null {
  const own = drawable(visit.crown);
  const winter = isLeaflessVisit(visit.time);
  if (own && !winter) return null;
  const at = Date.parse(visit.time);
  const since = monthsBefore(visit.time, CROWN_FALLBACK_MONTHS).getTime();
  const candidates = visits.filter((v) => {
    if (v.id === visit.id || !drawable(v.crown)) return false;
    if (audience === "owner" && v.inReview) return false;
    const t = Date.parse(v.time);
    return t < at && t >= since;
  });
  const newest = (list: CrownVisit[], valid: (c: CrownValues) => boolean) =>
    list
      .filter((v) => valid(v.crown!))
      .reduce<CrownVisit | null>(
        (best, v) => (!best || Date.parse(v.time) > Date.parse(best.time) ? v : best),
        null,
      );
  const pick = (list: CrownVisit[]) =>
    newest(list, (c) => validCrownDiameter(c.diameterM?.value)) ??
    newest(list, (c) => validTreeHeight(c.heightM?.value));
  const leafy = pick(candidates.filter((v) => !isLeaflessVisit(v.time)));
  const best = leafy ?? (own ? null : pick(candidates));
  return best ? { values: best.crown!, visitDate: best.time } : null;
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

// The crown diameter the visit's root zone is drawn from (its own crown or
// the 18-month fallback's), for the yellow crown-edge lines (13.12); null
// when there is none (root-zone-display.ts crownEdgeRadius also wants the
// zone drawn from it).
export function visitCrownDiameter(
  visit: Pick<Tree3dVisit, "crown" | "crownFallback">,
): number | null {
  const values = visit.crownFallback?.values ?? visit.crown;
  return values?.diameterM?.value ?? null;
}

// The visit's schematic root zone (root-zone.ts): from the crown fallback
// when the visit has one (crownFallbackFor: its own values were missing, or
// a winter scan with a leafy-season crown within 18 months), else from its
// own crown values. The label names the fallback scan's day only for a
// crown diameter taken from it. The species is the tree's effective one
// (its own, else the parcel's; 13.13.2).
export function visitRootZone(
  visit: Pick<Tree3dVisit, "crown" | "crownFallback" | "generalClass">,
  site: Pick<Tree3d, "irrigation" | "treeSpecies" | "parcelSpecies">,
): RootZone {
  const fallback = visit.crownFallback;
  const values = fallback?.values ?? visit.crown;
  return rootZone({
    species: effectiveSpecies({ species: site.treeSpecies }, { species: site.parcelSpecies }),
    crownDiameterM: values?.diameterM?.value ?? null,
    treeHeightM: values?.heightM?.value ?? null,
    irrigation: site.irrigation,
    generalClass: visit.generalClass,
    crownFromVisitDate: fallback?.visitDate ?? null,
  });
}
