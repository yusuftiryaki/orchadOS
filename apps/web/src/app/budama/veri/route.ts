import { NextResponse, type NextRequest } from "next/server";
import { LINK_TOKEN, readLink } from "@/lib/pruning/link-server";

// POST /budama/veri: the data of the worker's pruning link (İP22,
// docs/superpowers/specs/2026-12-02-budama-usta-baglantisi-design.md). The page
// /budama reads the token from the address fragment and posts it here; the
// server reads the link with the anon key and the token header. A public path
// (src/lib/site/public-paths.ts). The token is never logged; one answer for
// every invalid link, the reason is not revealed.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (body: Record<string, unknown>, status = 200) =>
  NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });

export async function POST(request: NextRequest) {
  const body: unknown = await request.json().catch(() => null);
  const token =
    body && typeof body === "object" ? (body as Record<string, unknown>).token : undefined;
  if (typeof token !== "string" || !LINK_TOKEN.test(token)) {
    return json({ error: "invalid_input" }, 400);
  }
  const r = await readLink(token);
  if (!r.ok) return json({ error: r.reason }, r.reason === "invalid" ? 404 : 503);
  return json({ view: r.view, advice: r.advice });
}
