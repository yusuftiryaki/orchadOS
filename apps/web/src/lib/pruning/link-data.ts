import "server-only";
import { isUuid } from "@/lib/supabase/query";
import type { Client } from "@/lib/supabase/types";

// The data of the worker pruning link card (İP22,
// docs/superpowers/specs/2026-12-02-budama-usta-baglantisi-design.md §4).
// A plain server function, outside the "use server" actions module so that it
// is not an action endpoint.

export type PruningLinkRow = {
  id: string;
  createdRole: "owner" | "ops";
  // Made by the viewer (co-owners each see their own as "Siz").
  mine: boolean;
  createdAt: string;
  expiresAt: string;
};

// Whether a link can be made now and the active links (never a token). Anyone
// but the owner or ops of the parcel (42501) gets an empty, hidden card.
export async function loadPruningLinks(
  supabase: Client,
  parcelId: string,
): Promise<{ available: boolean; links: PruningLinkRow[] }> {
  const empty = { available: false, links: [] };
  if (!isUuid(parcelId)) return empty;
  const [available, links] = await Promise.all([
    supabase.rpc("pruning_link_available", { p_parcel_id: parcelId }),
    supabase.rpc("pruning_links", { p_parcel_id: parcelId }),
  ]);
  if (available.error || links.error) return empty;
  return {
    available: available.data === true,
    links: (links.data ?? []).map((l) => ({
      id: l.id,
      createdRole: l.created_role === "owner" ? "owner" : "ops",
      mine: l.created_by_me === true,
      createdAt: l.created_at,
      expiresAt: l.expires_at,
    })),
  };
}
