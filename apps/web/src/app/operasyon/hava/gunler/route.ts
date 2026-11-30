import { canAccessSection } from "@/lib/auth/roles";
import { requireUser } from "@/lib/auth/session";
import { isUuid } from "@/lib/supabase/query";
import { createClient } from "@/lib/supabase/server";
import { loadWorkDays } from "@/lib/workability/data";

export const runtime = "nodejs";

// The scan days of one parcel for the visit planning form, where the parcel is
// picked in the browser (IP20). work_forecast answers staff of the parcel's
// org; anyone else, and a failed read, gets no days.
export async function GET(request: Request) {
  const user = await requireUser();
  if (!canAccessSection(user.roles, "operasyon")) return new Response(null, { status: 403 });
  const parcelId = new URL(request.url).searchParams.get("parsel");
  if (!isUuid(parcelId)) return new Response(null, { status: 404 });
  const days = await loadWorkDays(await createClient(), parcelId, "scan");
  return Response.json({ days }, { headers: { "cache-control": "private, no-store" } });
}
