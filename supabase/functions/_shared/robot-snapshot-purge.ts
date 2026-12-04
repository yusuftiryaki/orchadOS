// Request handling of the robot-snapshot-purge Edge Function: the 30-day
// retention of robot camera photos (docs/superpowers/specs/2026-12-04-
// filo-haritasi-design.md §5.3; docs/hukuk/saklama-imha-politikasi.md). No
// Deno APIs; the web app's Vitest suite drives it with a mocked fetch.
//
// POST /functions/v1/robot-snapshot-purge   x-orchados-cron-secret (pg_cron
//   robot-snapshot-purge via pg_net)  -> 200 {rows, objects} | 401 |
//   403 demo_read_only | 405 | 500 {error, rows, objects}
//
// Rounds of at most PAGE entries: robot_snapshot_purge_due (rows past 30
// days, and orphan objects past 30 days that no row references, id null) ->
// the objects that no younger row shares are deleted through the Storage API
// (never with SQL on storage.objects) -> robot_snapshot_purge_done deletes
// the rows. Objects first: a failure leaves rows that the next run retries,
// never a row without its object. Logs carry codes and counts only.

import { isDemoClaims, jwtClaims, timingSafeEqual } from "./signup.ts";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const ENV_KEYS = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "ORCHADOS_CRON_SECRET"] as const;
export type PurgeEnv = Partial<Record<(typeof ENV_KEYS)[number], string>>;

export function envFrom(get: (key: string) => string | undefined): PurgeEnv {
  return Object.fromEntries(ENV_KEYS.map((key) => [key, get(key)]));
}

export interface PurgeDeps {
  env: PurgeEnv;
  fetchImpl?: FetchLike;
  log?: (code: string) => void;
}

export const BUCKET = "robot-snapshots";
export const PAGE = 500;
export const MAX_ROUNDS = 20;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

interface DueRow {
  // null: an orphan object (an upload whose report never landed).
  id: string | null;
  storage_path: string;
  remove_object: boolean;
}

export async function handleSnapshotPurge(req: Request, deps: PurgeDeps): Promise<Response> {
  const log = deps.log ?? ((code: string) => console.error(`robot-snapshot-purge: ${code}`));
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const bearer = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (bearer && isDemoClaims(jwtClaims(bearer))) return json({ error: "demo_read_only" }, 403);
  const secret = deps.env.ORCHADOS_CRON_SECRET;
  const sent = req.headers.get("x-orchados-cron-secret");
  if (!secret || !sent || !timingSafeEqual(sent, secret)) {
    return json({ error: "unauthorized" }, 401);
  }

  const fetchImpl = deps.fetchImpl ?? fetch;
  const key = deps.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  const headers = { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" };
  const rpc = async (name: string, args: unknown) => {
    const res = await fetchImpl(`${deps.env.SUPABASE_URL}/rest/v1/rpc/${name}`, {
      method: "POST",
      headers,
      body: JSON.stringify(args),
    });
    if (!res.ok) throw new Error(`${name}_${res.status}`);
    return res.json();
  };

  let rows = 0;
  let objects = 0;
  try {
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const due = (await rpc("robot_snapshot_purge_due", { p_limit: PAGE })) as DueRow[];
      if (!Array.isArray(due) || due.length === 0) break;
      const paths = [...new Set(due.filter((r) => r.remove_object).map((r) => r.storage_path))];
      if (paths.length > 0) {
        const res = await fetchImpl(`${deps.env.SUPABASE_URL}/storage/v1/object/${BUCKET}`, {
          method: "DELETE",
          headers,
          body: JSON.stringify({ prefixes: paths }),
        });
        if (!res.ok) throw new Error(`storage_${res.status}`);
        objects += paths.length;
      }
      const ids = due.map((r) => r.id).filter((id): id is string => id !== null);
      if (ids.length > 0) {
        const done = await rpc("robot_snapshot_purge_done", { p_ids: ids });
        rows += typeof done === "number" ? done : 0;
      }
      if (due.length < PAGE) break;
    }
  } catch (error) {
    log(error instanceof Error ? error.message : "unknown");
    return json({ error: "failed", rows, objects }, 500);
  }
  if (rows > 0) log(`purged rows=${rows} objects=${objects}`);
  return json({ rows, objects });
}
