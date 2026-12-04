import "server-only";
import type { SessionUser } from "@/lib/auth/session";
import { demoMediaOptions } from "@/lib/demo/media";
import { createMediaSigner, type PublicMirror } from "@/lib/media/signer";
import type { CrownValues } from "@/lib/portal/crown-guide";
import {
  crownsOfVisits,
  toVisit,
  tourVisitRows,
  worldCloudsOfVisits,
  type TourAudience,
} from "@/lib/portal/data";
import { staffSignScope } from "@/lib/portal/tour-sign";
import type { Client } from "@/lib/supabase/types";
import { UUID_RE } from "@/lib/supabase/query";
import { parseTreeCloudsHeader, treeCloudsHeaderBytes } from "@/lib/world/tree-clouds";
import {
  initialTree3dVisit,
  newestTreeClouds,
  TREE_3D_MAX_VISITS,
  tree3dVisits,
  type SignedTreeClouds,
  type Tree3d,
  type TreeCloudRow,
} from "./tree-3d";

export type { SignedTreeClouds, Tree3d };

// The 3D section of a tree's page (docs/3d-dunya.md §12): the visits whose
// tree clouds file holds the tree, read and signed as the signed-in user, so
// row level security and the storage policy (authz.parcel_reader_media_object,
// the same rule as the 3D world cloud) decide: parcel readers see published
// visits whose LiDAR run, if any, is accepted; staff see all of their org.

// Tree ids per file (content hash): files never change, so a header is read
// once per server. Bounded, oldest out.
const HEADER_CACHE_MAX = 500;
const headerCache = new Map<string, Set<string>>();
// A header read waits this long at most; then the visit stays listed and the
// viewer says if the file does not open.
const HEADER_TIMEOUT_MS = 5000;

function remember(hash: string, ids: Set<string>) {
  while (headerCache.size >= HEADER_CACHE_MAX) {
    const oldest = headerCache.keys().next().value;
    if (oldest === undefined) break;
    headerCache.delete(oldest);
  }
  headerCache.set(hash, ids);
}

// The first `n` bytes of a file: a range request, or (a server ignoring
// ranges) the start of the whole body, the rest left unread.
export async function readPrefix(
  url: string,
  n: number,
  fetchImpl: typeof fetch = fetch,
): Promise<ArrayBuffer> {
  const res = await fetchImpl(url, {
    headers: { Range: `bytes=0-${n - 1}` },
    signal: AbortSignal.timeout(HEADER_TIMEOUT_MS),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  if (res.status === 206 || !res.body) return res.arrayBuffer();
  const reader = res.body.getReader();
  const out = new Uint8Array(n);
  let got = 0;
  while (got < n) {
    const { done, value } = await reader.read();
    if (done) break;
    const take = Math.min(value.byteLength, n - got);
    out.set(value.subarray(0, take), got);
    got += take;
  }
  await reader.cancel().catch(() => undefined);
  return out.buffer.slice(0, got);
}

// The tree ids of a tree clouds file (its header); null when it cannot be read.
async function headerTreeIds(url: string): Promise<Set<string> | null> {
  try {
    const end = treeCloudsHeaderBytes(await readPrefix(url, 8));
    const header = parseTreeCloudsHeader(await readPrefix(url, end));
    return new Set(header.trees.map((t) => t.tree_id));
  } catch {
    return null;
  }
}

// The visible tree_clouds rows of the given visits, newest per visit.
async function treeCloudRows(supabase: Client, parcelId: string, visitIds: string[]) {
  if (visitIds.length === 0) return new Map<string, TreeCloudRow>();
  const { data, error } = await supabase
    .from("asset")
    .select("id, session_id, uri, content_hash, created_at, registration_id:pose->>registration_id")
    .eq("kind", "tree_clouds")
    .eq("parcel_id", parcelId)
    .in("session_id", visitIds);
  if (error) throw error;
  return newestTreeClouds(
    (data ?? []).map((r) => ({ ...r, registration_id: r.registration_id ?? null })),
  );
}

export interface Tree3dOptions {
  audience: TourAudience;
  // Whose permissions the header reads carry (signer cache scope).
  scope: string;
  publicMirror?: PublicMirror;
  // The visit to open with when listed (the expert's reviewed visit).
  preferredVisitId?: string | null;
}

// The tree's 3D section; null when no visit's file holds the tree (the page
// then shows no section).
export async function loadTree3d(
  supabase: Client,
  parcelId: string,
  treeId: string,
  options: Tree3dOptions,
): Promise<Tree3d | null> {
  if (!UUID_RE.test(parcelId) || !UUID_RE.test(treeId)) return null;
  const visitRows = await tourVisitRows(supabase, [parcelId], options.audience);
  const clouds = await treeCloudRows(
    supabase,
    parcelId,
    visitRows.map((v) => v.id),
  );
  // Newest visits first; a page reads a bounded number of headers.
  const candidates = visitRows.filter((v) => clouds.has(v.id)).slice(0, TREE_3D_MAX_VISITS);
  if (candidates.length === 0) return null;

  const holds = new Map<string, boolean | null>();
  const unknown = candidates
    .map((v) => clouds.get(v.id)!)
    .filter((row) => {
      const ids = headerCache.get(row.content_hash);
      if (ids) holds.set(row.id, ids.has(treeId));
      return !ids;
    });
  if (unknown.length > 0) {
    const urls = await createMediaSigner(supabase, {
      scope: options.scope,
      publicMirror: options.publicMirror,
    }).signUrls(unknown.map((r) => r.uri));
    await Promise.all(
      unknown.map(async (row) => {
        const url = urls.get(row.uri);
        const ids = url ? await headerTreeIds(url) : null;
        if (ids) remember(row.content_hash, ids);
        holds.set(row.id, ids ? ids.has(treeId) : null);
      }),
    );
  }

  const ids = candidates.map((v) => v.id);
  const [crownsByVisit, worlds] = await Promise.all([
    crownsOfVisits(supabase, ids),
    worldCloudsOfVisits(
      supabase,
      visitRows.map((v) => v.id),
    ),
  ]);
  const crowns = new Map<string, CrownValues>();
  for (const [visitId, byTree] of crownsByVisit) {
    const values = byTree.get(treeId);
    if (values) crowns.set(visitId, values);
  }
  const visits = tree3dVisits(
    candidates.map((v) => ({
      id: v.id,
      time: toVisit(v).time,
      inReview: v.status !== "published",
    })),
    clouds,
    holds,
    crowns,
  );
  const initialVisitId = initialTree3dVisit(visits, options.preferredVisitId ?? null);
  if (!initialVisitId) return null;
  return {
    parcelId,
    treeId,
    visits,
    initialVisitId,
    worldVisitIds: visitRows.filter((v) => worlds.has(v.id)).map((v) => v.id),
  };
}

// Signed URL of a visit's tree clouds file of the parcel, for the audience
// (the owner's path: published visits; staff: theirs in review too); null
// when the id is not such a file (or not visible).
export async function signTreeClouds(
  supabase: Client,
  parcelId: string,
  assetId: string,
  scope: string,
  media: { publicMirror?: PublicMirror; audience?: TourAudience } = {},
): Promise<string | null> {
  if (!UUID_RE.test(parcelId) || !UUID_RE.test(assetId)) return null;
  const visitIds = (await tourVisitRows(supabase, [parcelId], media.audience ?? "owner")).map(
    (v) => v.id,
  );
  const row = [...(await treeCloudRows(supabase, parcelId, visitIds)).values()].find(
    (r) => r.id === assetId,
  );
  if (!row) return null;
  return createMediaSigner(supabase, { scope, publicMirror: media.publicMirror }).signUrl(row.uri);
}

// The owner's (shareholder's, demo visitor's) signing: the rules of the 3D
// world cloud (tour-sign.ts signTourWorld): a demo visitor gets the public
// demo-media address within the session's cap (demo_hit('sign')).
export async function signTreeCloudsAsOwner(
  supabase: Client,
  user: SessionUser,
  parcelId: string,
  assetId: string,
  // The demo mirror; by default from the request (demoMediaOptions).
  media?: { publicMirror?: PublicMirror },
): Promise<SignedTreeClouds> {
  if (user.demo) {
    const { data: allowed } = await supabase.rpc("demo_hit", { p_kind: "sign" });
    if (allowed !== true) return { url: null, capped: true };
  }
  const url = await signTreeClouds(
    supabase,
    parcelId,
    assetId,
    user.id,
    media ?? (await demoMediaOptions(user)),
  );
  return { url, capped: false };
}

// Staff (the expert's review): published and in-review visits, with the
// staff member's permissions; no demo counter, no public mirror.
export async function signTreeCloudsAsStaff(
  supabase: Client,
  user: SessionUser,
  parcelId: string,
  assetId: string,
): Promise<SignedTreeClouds> {
  const url = await signTreeClouds(supabase, parcelId, assetId, staffSignScope(user.id), {
    audience: "staff",
  });
  return { url, capped: false };
}
