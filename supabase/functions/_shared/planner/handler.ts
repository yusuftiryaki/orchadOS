// Request handling of the fleet-planner Edge Function
// (docs/superpowers/specs/2026-12-03-filo-planlayici-design.md §5.4). No Deno
// APIs: fleet-planner/index.ts passes the environment in; the web app's Vitest
// suite drives it with a mocked fetch and, in the fake fleet test, against the
// local stack with a moving clock.
//
// Per org with the planner on: fleet_planner_claim -> workability-v1 verdicts
// for mowing -> planner-v1 -> fleet_planner_apply; again when the apply asks
// for a rerun (an event came while it ran), at most MAX_ROUNDS times. Logs
// carry codes only; no parcel, person or position.

import { jwtClaims, isDemoClaims, timingSafeEqual } from "../signup.ts";
import { sprayDispatchCheck } from "../workability/dispatch.ts";
import { assessDays } from "../workability/engine.ts";
import type { CellForecast } from "../workability/types.ts";
import { plan } from "./engine.ts";
import type { DayVerdict, JobActivity, PlannerInput, PlannerOutput } from "./types.ts";

export const MAX_ROUNDS = 3;

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const ENV_KEYS = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "ORCHADOS_CRON_SECRET"] as const;
export type PlannerEnv = Partial<Record<(typeof ENV_KEYS)[number], string>>;

export function envFrom(get: (key: string) => string | undefined): PlannerEnv {
  return Object.fromEntries(ENV_KEYS.map((key) => [key, get(key)]));
}

export interface PlannerDeps {
  env: PlannerEnv;
  fetchImpl?: FetchLike;
  // The planning clock: passed to the claim only when set (tests).
  now?: () => Date;
  log?: (code: string) => void;
}

// work_forecast's payload (docs/calisma-takvimi.md §3).
export interface ForecastPayload {
  parcels?: {
    parcel_id: string;
    lat: number | null;
    lon: number | null;
    cell: string | null;
  }[];
  cells?: Record<string, unknown>;
}

interface Claim {
  skipped?: string;
  run_id?: string;
  input?: Omit<PlannerInput, "verdicts"> & { commit: boolean };
  forecast?: ForecastPayload;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

class RpcError extends Error {}

async function rpc<T>(deps: PlannerDeps, name: string, args: unknown): Promise<T> {
  const key = deps.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  const doFetch = deps.fetchImpl ?? fetch;
  const res = await doFetch(`${deps.env.SUPABASE_URL ?? ""}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: {
      apikey: key,
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(args),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as {
      message?: unknown;
    } | null;
    const message = body?.message;
    throw new RpcError(
      typeof message === "string" && /^[a-z][a-z0-9_]{1,40}$/.test(message)
        ? message
        : `http_${res.status}`,
    );
  }
  return (await res.json()) as T;
}

const reason = (err: unknown) => (err instanceof RpcError ? err.message : "error");

function isCell(value: unknown): value is CellForecast {
  if (!value || typeof value !== "object") return false;
  const c = value as Partial<CellForecast>;
  return (
    Array.isArray(c.steps) &&
    (c.recent === undefined || c.recent === null || Array.isArray(c.recent)) &&
    (c.rain === undefined || c.rain === null || Array.isArray(c.rain))
  );
}

// The usable forecast cell of a parcel, or null.
function cellOf(forecast: ForecastPayload | undefined, parcelId: string) {
  const p = forecast?.parcels?.find((x) => x.parcel_id === parcelId);
  const raw = p?.cell ? forecast?.cells?.[p.cell] : undefined;
  if (!p || !isCell(raw) || p.lat === null || p.lon === null) return null;
  return {
    lat: p.lat,
    lon: p.lon,
    cell: { ...raw, recent: raw.recent ?? [], rain: raw.rain ?? [] },
  };
}

// Day verdicts of workability (mowing, wheeled, by default; spraying and
// tillage: workability-v2) per parcel: today and the next nine days; a
// parcel or cell without a usable forecast has none (the planner reads that
// as unknown). `only`: these parcels only.
export function verdictsFrom(
  forecast: ForecastPayload | undefined,
  now: string,
  activity: JobActivity = "mowing",
  only: Set<string> | null = null,
): Record<string, Record<string, DayVerdict>> {
  const out: Record<string, Record<string, DayVerdict>> = {};
  for (const p of forecast?.parcels ?? []) {
    if (only && !only.has(p.parcel_id)) continue;
    const raw = p.cell ? forecast?.cells?.[p.cell] : undefined;
    if (!isCell(raw) || p.lat === null || p.lon === null) continue;
    const cell: CellForecast = {
      ...raw,
      recent: raw.recent ?? [],
      rain: raw.rain ?? [],
    };
    try {
      const days = assessDays({
        activity,
        mudClass: "wheeled",
        now,
        lat: p.lat,
        lon: p.lon,
        cell,
      });
      out[p.parcel_id] = Object.fromEntries(days.map((d) => [d.day, d.verdict]));
    } catch {
      // A cell the engine cannot read: unknown for this parcel.
    }
  }
  return out;
}

// Verdicts of the other activities and the spraying jobs held at dispatch
// (workability-v2 11.4: the hours of today's slot and after it).
export function multiServiceInputs(
  input: Omit<PlannerInput, "verdicts">,
  forecast: ForecastPayload | undefined,
): Pick<PlannerInput, "verdictsBy" | "sprayHolds"> {
  const by: Partial<Record<JobActivity, Set<string>>> = {};
  for (const r of input.requests) {
    const a = r.activity ?? "mowing";
    if (a === "mowing") continue;
    (by[a] ??= new Set()).add(r.parcelId);
  }
  const verdictsBy: PlannerInput["verdictsBy"] = {};
  for (const [activity, parcels] of Object.entries(by) as [JobActivity, Set<string>][])
    verdictsBy[activity] = verdictsFrom(forecast, input.now, activity, parcels);
  const sprayHolds: Record<string, string[]> = {};
  const todayLocal = new Date(Date.parse(input.now) + 3 * 3_600_000).toISOString().slice(0, 10);
  for (const a of input.assignments) {
    if (a.status !== "committed" || !a.slots) continue;
    const r = input.requests.find((x) => x.id === a.requestId);
    if (!r?.spray) continue;
    const slot = a.slots.find((s) => s.day === todayLocal);
    if (!slot) continue;
    const c = cellOf(forecast, r.parcelId);
    const start = Date.parse(slot.start) > Date.parse(input.now) ? slot.start : input.now;
    const end = new Date(
      Date.parse(start) + (Date.parse(slot.end) - Date.parse(slot.start)),
    ).toISOString();
    const check = sprayDispatchCheck(c?.cell ?? null, input.now, start, end);
    if (!check.ok) sprayHolds[r.id] = check.holds;
  }
  return { verdictsBy, sprayHolds };
}

export interface RunResult {
  org_id: string;
  run_id: string | null;
  skipped?: string;
  error?: string;
  stats?: PlannerOutput["stats"];
  applied?: Record<string, unknown>;
}

// One org: claim, plan, apply; again on a rerun.
export async function planOrg(
  deps: PlannerDeps,
  orgId: string,
  trigger: "tick" | "event" | "manual",
): Promise<RunResult[]> {
  const log = deps.log ?? ((code: string) => console.error(`fleet-planner: ${code}`));
  const results: RunResult[] = [];
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const args: Record<string, unknown> = {
      p_org_id: orgId,
      p_trigger: trigger,
    };
    if (deps.now) args.p_now = deps.now().toISOString();
    let claim: Claim;
    try {
      claim = await rpc<Claim>(deps, "fleet_planner_claim", args);
    } catch (err) {
      log(`claim_${reason(err)}`);
      results.push({ org_id: orgId, run_id: null, error: reason(err) });
      break;
    }
    if (claim.skipped || !claim.run_id || !claim.input) {
      results.push({
        org_id: orgId,
        run_id: null,
        skipped: claim.skipped ?? "empty",
      });
      break;
    }
    const runId = claim.run_id;
    try {
      const input: PlannerInput = {
        ...claim.input,
        verdicts: verdictsFrom(claim.forecast, claim.input.now),
        ...multiServiceInputs(claim.input, claim.forecast),
      };
      const output = plan(input);
      const applied = await rpc<Record<string, unknown>>(deps, "fleet_planner_apply", {
        p_run_id: runId,
        p_result: output,
      });
      results.push({
        org_id: orgId,
        run_id: runId,
        stats: output.stats,
        applied,
      });
      if (applied?.rerun !== true) break;
      // An event during the run: the next round takes it (no new trigger).
      trigger = "event";
    } catch (err) {
      log(`run_${reason(err)}`);
      await rpc(deps, "fleet_planner_fail", {
        p_run_id: runId,
        p_error: reason(err),
      }).catch(() => undefined);
      results.push({ org_id: orgId, run_id: runId, error: reason(err) });
      break;
    }
  }
  return results;
}

const TRIGGERS = new Set(["tick", "event", "manual"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function handleFleetPlanner(req: Request, deps: PlannerDeps): Promise<Response> {
  const log = deps.log ?? ((code: string) => console.error(`fleet-planner: ${code}`));
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  // A demo visitor's token never reaches the service-role writes below.
  const bearer = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (bearer && isDemoClaims(jwtClaims(bearer))) return json({ error: "demo_read_only" }, 403);

  // The cron secret is the only credential.
  const secret = deps.env.ORCHADOS_CRON_SECRET;
  const sent = req.headers.get("x-orchados-cron-secret");
  if (!secret || !sent || !timingSafeEqual(sent, secret)) {
    return json({ error: "unauthorized" }, 401);
  }

  let body: Record<string, unknown> = {};
  try {
    const text = await req.text();
    body = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    return json({ error: "invalid_input" }, 400);
  }
  const trigger = typeof body.trigger === "string" ? body.trigger : "tick";
  const orgId = typeof body.org_id === "string" ? body.org_id : null;
  if (!TRIGGERS.has(trigger) || (orgId !== null && !UUID.test(orgId))) {
    return json({ error: "invalid_input" }, 400);
  }

  let orgs: string[];
  try {
    orgs = orgId ? [orgId] : await rpc<string[]>(deps, "fleet_planner_orgs", {});
  } catch (err) {
    log(`orgs_${reason(err)}`);
    return json({ error: "failed" }, 500);
  }
  const runs: RunResult[] = [];
  for (const org of orgs) {
    runs.push(...(await planOrg(deps, org, trigger as "tick" | "event" | "manual")));
  }
  const failed = runs.some((r) => r.error);
  return json({ runs }, failed ? 500 : 200);
}
