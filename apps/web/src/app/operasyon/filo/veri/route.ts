import { canSeeFleet } from "@/lib/auth/roles";
import { requireUser } from "@/lib/auth/session";
import { loadFleet, parseSince } from "@/lib/robots/fleet";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

// The fleet map's 30-second refresh: robots, last states, open missions and
// their recent commands, stations, and the track chunks after `since`
// ("<mission>:<last chunk_seq>,…"). Read as the user (row level security);
// anyone but ops and field staff gets 403.
export async function GET(request: Request) {
  const user = await requireUser();
  if (!canSeeFleet(user.roles)) return new Response(null, { status: 403 });
  const since = parseSince(new URL(request.url).searchParams.get("since"));
  const fleet = await loadFleet(await createClient(), since);
  return Response.json(fleet, { headers: { "cache-control": "private, no-store" } });
}
