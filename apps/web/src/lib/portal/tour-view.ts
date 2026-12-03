import { t } from "@/lib/i18n";
import type { Position } from "@/lib/map/geo";
import {
  nearestPanorama,
  neighbourPanoramas,
  normalize180,
  normalize360,
  yawInPanorama,
  type Neighbour,
  type TourPanorama,
} from "./tour";

// State logic of the 360° tour (components/portal/tour.tsx), kept pure for
// unit tests: where the tour opens, which images to sign and preload, which
// image to show, and the address of the current panorama.

// Signed media URLs live 15 minutes (lib/media/signer.ts SIGNED_URL_TTL_S);
// the tour asks again after 10, before a long visit runs into dead links.
export const SIGNED_URL_REFRESH_MS = 10 * 60 * 1000;

// Arrows: the nearest panorama in each of 8 directions within this distance.
export const NEIGHBOUR_RANGE_M = 20;
// Previews downloaded ahead: the neighbours closest to the view direction.
export const PRELOAD_LIMIT = 3;

export interface SignedImage {
  // null: missing or refused (the tour shows the placeholder, never asks again).
  url: string | null;
  // When the URL was received (ms since epoch).
  at: number;
}

// asset id -> signed image. Absent: not asked yet (or dropped to ask again).
export type SignedImages = Record<string, SignedImage>;

export type ImageKind = "placeholder" | "preview" | "full";

export interface TourStartPoint {
  visitIndex: number;
  panorama: TourPanorama;
  // Yaw to turn to (degrees from the panorama's centre column).
  lookYawDeg: number;
}

// Where the tour opens: ?panorama= (of any visit, which then opens), else the
// panorama nearest to ?agac= turned towards the tree, else the first panorama
// of the newest visit. ?ziyaret= (the staff tour) picks the visit when
// ?panorama= does not name one. Null when there is no panorama at all.
export function tourStart(
  visits: { visit?: { id: string }; panoramas: TourPanorama[] }[],
  start: { panoramaId: string | null; lookAt: Position | null; visitId?: string | null },
): TourStartPoint | null {
  const byId = start.panoramaId
    ? visits.findIndex((v) => v.panoramas.some((p) => p.id === start.panoramaId))
    : -1;
  const byVisit = start.visitId ? visits.findIndex((v) => v.visit?.id === start.visitId) : -1;
  const visitIndex = Math.max(0, byId >= 0 ? byId : byVisit);
  const panoramas = visits[visitIndex]?.panoramas ?? [];
  const panorama =
    panoramas.find((p) => p.id === start.panoramaId) ??
    (start.lookAt ? nearestPanorama(panoramas, start.lookAt) : null) ??
    panoramas[0];
  if (!panorama) return null;
  return {
    visitIndex,
    panorama,
    lookYawDeg: start.lookAt ? yawInPanorama(panorama, start.lookAt) : 0,
  };
}

export function tourNeighbours<T extends TourPanorama>(panoramas: T[], current: T) {
  return neighbourPanoramas(panoramas, current, { maxDistanceM: NEIGHBOUR_RANGE_M });
}

function imageIds(p: TourPanorama): string[] {
  return [p.previewAssetId, p.fullAssetId].filter((id): id is string => Boolean(id));
}

// The image a neighbour is opened with (and preloaded as): its preview, else
// the full resolution.
function openingId(p: TourPanorama): string | null {
  return p.previewAssetId ?? p.fullAssetId;
}

// Asset ids to sign: the current panorama's preview and full image, and the
// opening image of each neighbour, so that a step along an arrow needs no
// round trip. Ids already signed (or known missing) are skipped.
export function idsToSign(
  current: TourPanorama,
  neighbours: TourPanorama[],
  signed: SignedImages,
): string[] {
  const ids = [
    ...imageIds(current),
    ...neighbours.map(openingId).filter((id): id is string => Boolean(id)),
  ];
  return [...new Set(ids)].filter((id) => !(id in signed));
}

// Drops URLs older than SIGNED_URL_REFRESH_MS among `ids`, so that they are
// signed again. Returns the same object when nothing is stale.
export function dropStale(signed: SignedImages, ids: string[], now: number): SignedImages {
  const stale = ids.filter((id) => {
    const entry = signed[id];
    return entry?.url && now - entry.at >= SIGNED_URL_REFRESH_MS;
  });
  if (stale.length === 0) return signed;
  const next = { ...signed };
  for (const id of stale) delete next[id];
  return next;
}

export function addSigned(
  signed: SignedImages,
  urls: Record<string, string | null>,
  now: number,
): SignedImages {
  const next = { ...signed };
  for (const [id, url] of Object.entries(urls)) next[id] = { url, at: now };
  return next;
}

export type ImageChoice =
  // Signing still under way: keep what is shown and wait.
  | { status: "pending" }
  // No image (missing, refused, failed to load): the generated stand-in.
  | { status: "missing" }
  | { status: "ready"; url: string; kind: "preview" | "full"; fullUrl: string | null };

// The image to show for a panorama: the preview when there is one (the full
// resolution follows on zoom), else the full image. URLs in `bad` failed to
// load and are skipped (a broken preview falls back to the full image).
export function chooseImage(
  p: TourPanorama,
  signed: SignedImages,
  bad: ReadonlySet<string> = new Set(),
): ImageChoice {
  const preview = p.previewAssetId ? signed[p.previewAssetId] : undefined;
  const full = p.fullAssetId ? signed[p.fullAssetId] : undefined;
  const usable = (entry: SignedImage | undefined) =>
    entry?.url && !bad.has(entry.url) ? entry.url : null;
  const previewUrl = usable(preview);
  const fullUrl = usable(full);
  if (previewUrl) return { status: "ready", url: previewUrl, kind: "preview", fullUrl };
  if (p.previewAssetId && !preview) return { status: "pending" };
  if (fullUrl) return { status: "ready", url: fullUrl, kind: "full", fullUrl: null };
  if (p.fullAssetId && !full) return { status: "pending" };
  return { status: "missing" };
}

// The asset behind a failed image of a panorama (to sign it once more).
export function assetOfKind(p: TourPanorama, kind: ImageKind): string | null {
  if (kind === "preview") return p.previewAssetId;
  if (kind === "full") return p.fullAssetId;
  return null;
}

// Images worth downloading ahead: the opening images of the neighbours
// nearest to the view direction, at most `limit`, only those already signed.
export function preloadUrls(
  neighbours: Neighbour<TourPanorama>[],
  viewYawDeg: number,
  signed: SignedImages,
  limit = PRELOAD_LIMIT,
): string[] {
  return [...neighbours]
    .sort(
      (a, b) =>
        Math.abs(normalize180(a.yawDeg - viewYawDeg)) -
        Math.abs(normalize180(b.yawDeg - viewYawDeg)),
    )
    .map((n) => {
      const id = openingId(n.panorama);
      return id ? (signed[id]?.url ?? null) : null;
    })
    .filter((url): url is string => Boolean(url))
    .slice(0, limit);
}

export type CompassPoint = "N" | "NE" | "E" | "SE" | "S" | "SW" | "W" | "NW";
const COMPASS: CompassPoint[] = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

// The 8-point compass direction of an azimuth (clockwise from north).
export function compassPoint(azimuthDeg: number): CompassPoint {
  return COMPASS[Math.floor(normalize360(azimuthDeg + 22.5) / 45) % 8];
}

// Query string of the tour at `panoramaId`: keeps the other parameters (the
// guided demo tour's ?tur=) and drops ?agac= and ?ziyaret=, which only pick
// the start (time travel would otherwise reopen the first visit on reload).
export function tourSearch(search: string, panoramaId: string): string {
  const params = new URLSearchParams(search);
  params.delete("agac");
  params.delete("ziyaret");
  params.set("panorama", panoramaId);
  return `?${params.toString()}`;
}

// What a tap on a tree marker does: zoom on the tree, or (focused) follow its
// link, named as the link is (tree card, review, inventory).
export function markerAction(code: string, link: { label: string } | null): string {
  return link ? t.portal.tour.treeMarkerCard(code, link.label) : t.portal.tour.treeMarker(code);
}

// Marker HTML takes text from the data (tree codes): escape it.
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
}

// ---------------------------------------------------------------------------
// Owner and staff tours
// ---------------------------------------------------------------------------

export type TourSection = "uzman" | "operasyon";

// The visit a tree link is about: its id and kind (the expert's screen
// depends on the kind).
export interface TourLinkVisit {
  id: string;
  kind: string;
}

// Session kinds the expert reviews at /uzman/ziyaret (lib/expert/review.ts
// REVIEW_KINDS; repeated here to keep this module free of server code).
const STAFF_REVIEW_KINDS: readonly string[] = ["periodic_scan", "verification"];

export interface TourMode {
  audience: "owner" | "staff";
  // Where a focused tree leads: the owner's tree card; for the expert the
  // review of the tree in the given visit, or the inventory approval of an
  // inventory visit; null: no link (ops has no tree page, other kinds have
  // no expert screen).
  treeLink: (treeId: string, visit: TourLinkVisit | null) => { href: string; label: string } | null;
  // Visits in review are listed (and labelled) in the tour.
  showsReview: boolean;
}

// What differs between the owner's tour and the staff tour
// (docs/superpowers/specs/2026-12-03-uzman-gezi-design.md). Owner-only
// actions (questions, service requests, viewer invitations) live on the
// owner's tree card and parcel page, so the staff tour reaches none of them:
// its tree link goes to the staff's own screen.
export function tourMode(
  audience: "owner" | "staff",
  parcelId: string,
  section: TourSection | null,
  labels: { card: string; review: string; inventory: string },
): TourMode {
  if (audience === "owner") {
    return {
      audience,
      treeLink: (treeId) => ({
        href: `/portal/parsel/${parcelId}/agac/${treeId}`,
        label: labels.card,
      }),
      showsReview: false,
    };
  }
  return {
    audience,
    treeLink: (treeId, visit) => {
      if (section !== "uzman" || !visit) return null;
      if (STAFF_REVIEW_KINDS.includes(visit.kind)) {
        return {
          href: `/uzman/ziyaret/${visit.id}?agac=${encodeURIComponent(treeId)}`,
          label: labels.review,
        };
      }
      // The inventory approval screen selects no tree from the address.
      if (visit.kind === "inventory") {
        return { href: `/uzman/envanter/${visit.id}`, label: labels.inventory };
      }
      return null;
    },
    showsReview: true,
  };
}

// The tree link of the 3D world: the world switches visits by itself, so the
// link is about the visit it shows (by id), not the panorama's.
export function worldTreeLinkOf(
  mode: TourMode,
  visits: { visit: TourLinkVisit }[],
): (treeId: string, visitId: string) => { href: string; label: string } | null {
  return (treeId, visitId) =>
    mode.treeLink(treeId, visits.find((v) => v.visit.id === visitId)?.visit ?? null);
}

// Address of the staff tour of a parcel; opens a visit or a tree when given.
export function staffTourHref(
  section: TourSection,
  parcelId: string,
  open: { visitId?: string | null; treeId?: string | null } = {},
): string {
  const query = new URLSearchParams();
  if (open.visitId) query.set("ziyaret", open.visitId);
  if (open.treeId) query.set("agac", open.treeId);
  const q = query.toString();
  return `/${section}/parsel/${parcelId}/gezi${q ? `?${q}` : ""}`;
}
