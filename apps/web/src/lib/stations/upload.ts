import "server-only";

import { createHash } from "node:crypto";
import { labelExtension, labelPath } from "@/lib/stations/view";
import type { Client } from "@/lib/supabase/types";

// A product label photo, content-addressed in the private bucket
// service-documents (<org>/<parcel>/<sha256>.<ext>), uploaded as the signed-in
// user (storage policy: the org's ops and field staff under an org parcel).
// An existing object is the same file. As the visit-evidence upload of
// app/operasyon/visit-record-actions.ts.
export async function uploadLabelPhoto(
  supabase: Client,
  orgId: string,
  parcelId: string,
  file: File,
): Promise<{ ok: true; path: string } | { ok: false; reason: "file" | "upload" }> {
  const ext = labelExtension(file);
  if (!ext) return { ok: false, reason: "file" };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const sha = createHash("sha256").update(bytes).digest("hex");
  const path = labelPath(orgId, parcelId, sha, ext);
  const { error } = await supabase.storage
    .from("service-documents")
    .upload(path, bytes, { contentType: file.type, upsert: false });
  if (error && !/exists|duplicate/i.test(error.message)) return { ok: false, reason: "upload" };
  return { ok: true, path };
}
