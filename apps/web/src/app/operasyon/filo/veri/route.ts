import { canSeeFleet } from "@/lib/auth/roles";
import { requireUser } from "@/lib/auth/session";
import { loadFleet, parseAlerts, parseSince } from "@/lib/robots/fleet";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

// The fleet map's 30-second refresh: robots, last states, open missions and
// their recent commands, stations, and the track chunks after `since`
// ("<mission>:<last chunk_seq>,…"), and the newest automatic photo of each
// robot in the browser's attention list (`alerts`, "<robot>:<alert start
// ms>,…"; spec §4.4, §5.6). Read as the user (row level security); anyone
// but ops and field staff gets 403.
export async function GET(request: Request) {
  const user = await requireUser();
  if (!canSeeFleet(user.roles)) return new Response(null, { status: 403 });
  const params = new URL(request.url).searchParams;
  const since = parseSince(params.get("since"));
  const alerts = parseAlerts(params.get("alerts"));
  const fleet = await loadFleet(await createClient(), since, new Date(), alerts);
  return Response.json(fleet, { headers: { "cache-control": "private, no-store" } });
}
