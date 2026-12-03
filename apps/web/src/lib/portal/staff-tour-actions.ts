"use server";

import { requireAnySection } from "@/lib/auth/session";
import {
  signStaffTourImages,
  signStaffTourWorld,
  type SignedTourImages,
  type SignedWorldCloud,
} from "@/lib/portal/tour-sign";
import { createClient } from "@/lib/supabase/server";

// The staff tour's signing (expert and ops; components/portal/tour.tsx with
// audience "staff"). Row level security limits it to the staff member's org.

export async function signStaffTourImagesAction(
  parcelId: unknown,
  assetIds: unknown,
): Promise<SignedTourImages> {
  const user = await requireAnySection(["uzman", "operasyon"]);
  if (typeof parcelId !== "string" || !Array.isArray(assetIds)) {
    return { urls: {}, capped: false };
  }
  const ids = assetIds.filter((id): id is string => typeof id === "string");
  return signStaffTourImages(await createClient(), user, parcelId, ids);
}

export async function signStaffTourWorldAction(
  parcelId: unknown,
  assetId: unknown,
): Promise<SignedWorldCloud> {
  const user = await requireAnySection(["uzman", "operasyon"]);
  if (typeof parcelId !== "string" || typeof assetId !== "string") {
    return { url: null, capped: false };
  }
  return signStaffTourWorld(await createClient(), user, parcelId, assetId);
}
