"use server";

import { requireSection } from "@/lib/auth/session";
import { signTreeCloudsAsOwner, type SignedTreeClouds } from "@/lib/portal/tree-3d-data";
import { createClient } from "@/lib/supabase/server";

// Signed URL of a visit's tree clouds file (components/portal/tree-viewer.tsx):
// the parcel's published visits only; a demo visitor within the session's cap.
export async function signTreeCloudsAction(
  parcelId: unknown,
  assetId: unknown,
): Promise<SignedTreeClouds> {
  const user = await requireSection("portal");
  if (typeof parcelId !== "string" || typeof assetId !== "string") {
    return { url: null, capped: false };
  }
  return signTreeCloudsAsOwner(await createClient(), user, parcelId, assetId);
}
