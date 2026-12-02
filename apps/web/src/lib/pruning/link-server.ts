import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { LINK_SCHEMA, parseLinkAdvice, type LinkAdvice, type LinkView } from "./link";

// Server side of the worker's pruning link (İP22,
// docs/superpowers/specs/2026-12-02-budama-usta-baglantisi-design.md). The
// Next server has no service key: like the contract sweep
// (lib/contracts/sweep.ts) it calls Supabase with the anon key and the token
// in a request header. public.pruning_link_view() answers for that link only,
// and the storage policy media_pruning_link_select lets the same header read
// that link's advice object only. The token is never logged.

export const PRUNING_LINK_HEADER = "x-orchados-pruning-link";

export const LINK_TOKEN = /^[0-9a-f]{64}$/;

export type ReadLinkResult =
  | { ok: true; view: LinkView; advice: unknown | null }
  | { ok: false; reason: "invalid" | "unavailable" };

interface LinkEnv {
  url: string;
  anonKey: string;
}

const linkEnv = (): LinkEnv => ({
  url: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
});

const isPair = (v: unknown): v is [number, number] =>
  Array.isArray(v) && v.length === 2 && v.every((x) => Number.isFinite(x));

// The RPC's answer in the client's shape. The advice object's storage path
// stays on the server: the client gets the bundle itself.
export function parseLinkView(body: unknown): LinkView {
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b !== "object" || !Array.isArray(b.trees)) throw new Error("bad view");
  const trees = (b.trees as Record<string, unknown>[]).map((t) => {
    if (!t || typeof t.tree_id !== "string" || typeof t.code !== "string") {
      throw new Error("bad tree");
    }
    if (t.position != null && !isPair(t.position)) throw new Error("bad position");
    return {
      treeId: t.tree_id,
      code: t.code,
      position: t.position == null ? null : (t.position as [number, number]),
    };
  });
  const a = b.advice as Record<string, unknown> | null;
  if (a != null && (typeof a.asset_id !== "string" || typeof a.scanned_on !== "string")) {
    throw new Error("bad advice");
  }
  return {
    parcelName: String(b.parcel_name ?? ""),
    expiresAt: String(b.expires_at ?? ""),
    demo: b.demo === true,
    trees,
    advice: a ? { assetId: a.asset_id as string, scannedOn: a.scanned_on as string } : null,
  };
}

// The bundle the page reads, in the stored schema, with only the worker's fields.
export function linkAdviceBody(a: LinkAdvice) {
  return {
    schema: LINK_SCHEMA,
    synthetic: true,
    parcel_id: a.parcelId,
    session_id: a.sessionId,
    origin: { lat: a.origin.lat, lon: a.origin.lon },
    trees: a.trees.map((t) => ({
      tree_id: t.treeId,
      code: t.code,
      foot_en: t.footEn,
      segments: t.segments,
      cuts: t.cuts.map((c) => ({ id: c.id, cut_mm: c.cutMm })),
    })),
  };
}

export async function readLink(
  token: string,
  opts: { fetch?: typeof fetch; env?: LinkEnv } = {},
): Promise<ReadLinkResult> {
  const env = opts.env ?? linkEnv();
  const unavailable = { ok: false, reason: "unavailable" } as const;
  try {
    // Inside the try: a missing URL or key throws here, and is unavailable.
    const supabase = createSupabaseClient<Database>(env.url, env.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { [PRUNING_LINK_HEADER]: token }, fetch: opts.fetch },
    });
    const { data, error } = await supabase.rpc("pruning_link_view");
    if (error) {
      return error.message === "pruning_link_invalid"
        ? { ok: false, reason: "invalid" }
        : unavailable;
    }
    const parsed = parseLinkView(data);
    // Demo data only until real gardens are validated (docs/budama-onerisi.md
    // §7): the database serves no advice on a real org's link
    // (private.pruning_advice_asset); should it ever, the page still gets none
    // and the object is not downloaded.
    if (!parsed.demo) return { ok: true, view: { ...parsed, advice: null }, advice: null };
    const view = parsed;
    // The object path comes only from this link's view, never from the client.
    const ref = (data as { advice?: { object_path?: unknown } | null }).advice;
    if (!view.advice || !ref) return { ok: true, view, advice: null };
    if (typeof ref.object_path !== "string" || !ref.object_path) return unavailable;
    const file = await supabase.storage.from("media").download(ref.object_path);
    if (file.error || !file.data) return unavailable;
    const advice: unknown = JSON.parse(await file.data.text());
    // The synthetic guard on the server too: a bundle the page would reject
    // is never sent.
    // Only the fields the worker sees go back, rebuilt from the parsed bundle:
    // whatever else a stored bundle might carry stays on the server.
    return { ok: true, view, advice: linkAdviceBody(parseLinkAdvice(advice)) };
  } catch {
    return unavailable;
  }
}
