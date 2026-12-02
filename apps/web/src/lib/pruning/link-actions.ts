"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { requireUser } from "@/lib/auth/session";
import { siteFlags } from "@/lib/flags";
import { returnOriginOf } from "@/lib/portal-billing/payments";
import { isUuid } from "@/lib/supabase/query";
import { createClient } from "@/lib/supabase/server";

// The worker pruning link cards of the parcel's owner (portal) and back
// office (operasyon) (İP22,
// docs/superpowers/specs/2026-12-02-budama-usta-baglantisi-design.md §4).
// The database decides who may: create_pruning_link and revoke_pruning_link
// take the parcel's owner or its org's ops, refuse demo sessions and
// read-only parcels.

export type CreatePruningLinkResult =
  | { ok: true; url: string; expiresAt: string }
  | { ok: false; error: "demo" | "read_only" | "no_advice" | "failed" };

const CREATE_ERRORS: Record<string, "demo" | "read_only" | "no_advice"> = {
  demo_read_only: "demo",
  parcel_read_only: "read_only",
  no_pruning_advice: "no_advice",
};

function revalidateParcel(parcelId: string) {
  revalidatePath(`/portal/parsel/${parcelId}`);
  revalidatePath(`/operasyon/parsel/${parcelId}`);
}

// A new link; its URL (token in the fragment) is shown once and never again.
export async function createPruningLinkAction(parcelId: string): Promise<CreatePruningLinkResult> {
  if (!isUuid(parcelId)) return { ok: false, error: "failed" };
  if ((await requireUser()).demo) return { ok: false, error: "demo" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_pruning_link", { p_parcel_id: parcelId });
  const row = data?.[0];
  if (error || !row) {
    return { ok: false, error: CREATE_ERRORS[error?.message ?? ""] ?? "failed" };
  }
  const origin = returnOriginOf(await headers()) ?? siteFlags().siteUrl;
  revalidateParcel(parcelId);
  return {
    ok: true,
    url: new URL(`/budama#${row.token}`, origin).toString(),
    expiresAt: row.expires_at,
  };
}

export async function revokePruningLinkAction(
  linkId: string,
  parcelId: string,
): Promise<{ ok: boolean }> {
  if (!isUuid(linkId) || !isUuid(parcelId)) return { ok: false };
  if ((await requireUser()).demo) return { ok: false };
  const supabase = await createClient();
  const { error } = await supabase.rpc("revoke_pruning_link", { p_id: linkId });
  if (error) return { ok: false };
  revalidateParcel(parcelId);
  return { ok: true };
}
