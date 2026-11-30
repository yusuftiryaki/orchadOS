// Request handling of the weather-forecast Edge Function
// (docs/calisma-takvimi.md §1, §4). No Deno APIs: weather-forecast/index.ts
// passes the environment in, and the web app's Vitest suite drives it with a
// mocked fetch (apps/web/src/lib/forecast-edge).
//
// What leaves our systems: the centre of a 0.1° grid cell, the cell's
// elevation and the User-Agent. No parcel id or position is read here; logs
// carry reason codes only.

import { timingSafeEqual } from "../signup.ts";
import { METHOD_VERSION, parseLocationforecast } from "./parse.ts";

export const MET_URL = "https://api.met.no/weatherapi/locationforecast/2.0/complete";
export const CLAIM_LIMIT = 20;
export const REQUEST_TIMEOUT_MS = 10_000;
// No new request after this long; cells left over are claimed again an hour later.
export const RUN_BUDGET_MS = 90_000;

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const ENV_KEYS = [
  "SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
  "ORCHADOS_CRON_SECRET",
  // App name and contact address, required by MET Norway's terms. No default:
  // without it nothing is requested.
  "WEATHER_FORECAST_USER_AGENT",
] as const;
export type ForecastEnv = Partial<Record<(typeof ENV_KEYS)[number], string>>;

export function envFrom(get: (key: string) => string | undefined): ForecastEnv {
  return Object.fromEntries(ENV_KEYS.map((key) => [key, get(key)]));
}

export interface ForecastDeps {
  env: ForecastEnv;
  fetchImpl?: FetchLike;
  now?: () => Date;
  log?: (code: string) => void;
  timeoutMs?: number;
}

// A row of forecast_claim_targets.
export interface Target {
  grid_lat: number;
  grid_lon: number;
  elevation_m: number | null;
  last_modified: string | null;
}

interface Outcome {
  status: "ok" | "not_modified" | "error";
  http_status?: number;
  error?: string;
  expires_at?: string | null;
  last_modified?: string | null;
  fetched_at: string;
  issued_at?: string;
  elevation_m?: number | null;
  method_version?: string;
  steps?: unknown[];
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

// At most 4 decimals (MET Norway's terms); cell centres need one.
const coordinate = (v: number) => String(Number(Number(v).toFixed(4)));

export function requestUrl(target: Pick<Target, "grid_lat" | "grid_lon" | "elevation_m">): string {
  const params = new URLSearchParams({
    lat: coordinate(target.grid_lat),
    lon: coordinate(target.grid_lon),
  });
  if (target.elevation_m !== null) params.set("altitude", String(Math.round(target.elevation_m)));
  return `${MET_URL}?${params}`;
}

// An HTTP date header as ISO, null when missing or unreadable.
function headerTime(headers: Headers, name: string): string | null {
  const ms = Date.parse(headers.get(name) ?? "");
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

class RpcError extends Error {}

async function rpc<T>(deps: ForecastDeps, name: string, args: unknown): Promise<T> {
  const key = deps.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  const doFetch = deps.fetchImpl ?? fetch;
  const res = await doFetch(`${deps.env.SUPABASE_URL ?? ""}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify(args),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { message?: unknown } | null;
    const message = body?.message;
    // Our functions' messages are short codes; anything else stays out of the log.
    throw new RpcError(
      typeof message === "string" && /^[a-z][a-z0-9_]{1,40}$/.test(message)
        ? message
        : `http_${res.status}`,
    );
  }
  return (await res.json()) as T;
}

const reason = (err: unknown) => (err instanceof RpcError ? err.message : "unreachable");

// One conditional GET; the timeout covers the body as well. The runtime asks
// for gzip and decodes it itself (setting accept-encoding by hand can switch
// the decoding off).
async function request(
  deps: ForecastDeps,
  target: Target,
  userAgent: string,
  now: () => Date,
  log: (code: string) => void,
): Promise<Outcome> {
  const doFetch = deps.fetchImpl ?? fetch;
  const headers: Record<string, string> = { "user-agent": userAgent, accept: "application/json" };
  if (target.last_modified) headers["if-modified-since"] = target.last_modified;

  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), deps.timeoutMs ?? REQUEST_TIMEOUT_MS);
  let httpStatus: number | undefined;
  try {
    const res = await doFetch(requestUrl(target), { headers, signal: abort.signal });
    httpStatus = res.status;
    const validity = {
      expires_at: headerTime(res.headers, "expires"),
      last_modified: res.headers.get("last-modified"),
    };
    if (res.status === 304) {
      return {
        status: "not_modified",
        http_status: res.status,
        fetched_at: now().toISOString(),
        ...validity,
      };
    }
    if (res.status === 200 || res.status === 203) {
      // 203: the product version is deprecated and will be removed.
      if (res.status === 203) log("deprecated_version");
      const text = await res.text();
      let body: unknown = null;
      try {
        body = JSON.parse(text);
      } catch {
        // parse_error below
      }
      const base = { http_status: res.status, fetched_at: now().toISOString() };
      const parsed = parseLocationforecast(body);
      if (parsed === null) return { ...base, status: "error", error: "parse_error" };
      return {
        ...base,
        ...validity,
        status: "ok",
        issued_at: parsed.issuedAt,
        elevation_m: parsed.elevationM,
        method_version: METHOD_VERSION,
        steps: parsed.steps,
      };
    }
    await res.body?.cancel();
    return {
      status: "error",
      http_status: res.status,
      error:
        res.status === 403
          ? "forbidden"
          : res.status === 429
            ? "rate_limited"
            : `http_${res.status}`,
      fetched_at: now().toISOString(),
    };
  } catch {
    return {
      status: "error",
      http_status: httpStatus,
      error: abort.signal.aborted ? "timeout" : "network_error",
      fetched_at: now().toISOString(),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function handleWeatherForecast(req: Request, deps: ForecastDeps): Promise<Response> {
  const log = deps.log ?? ((code: string) => console.error(`weather-forecast: ${code}`));
  const now = deps.now ?? (() => new Date());
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  // The cron secret is the only credential; a user's token (demo or not) opens nothing.
  const secret = deps.env.ORCHADOS_CRON_SECRET;
  const sent = req.headers.get("x-orchados-cron-secret");
  if (!secret || !sent || !timingSafeEqual(sent, secret)) {
    return json({ error: "unauthorized" }, 401);
  }

  const userAgent = deps.env.WEATHER_FORECAST_USER_AGENT?.trim();
  if (!userAgent) return json({ error: "not_configured" }, 503);

  const started = now().getTime();
  let targets: Target[];
  try {
    targets = await rpc<Target[]>(deps, "forecast_claim_targets", { p_limit: CLAIM_LIMIT });
  } catch (err) {
    log(`claim_${reason(err)}`);
    return json({ error: "failed" }, 500);
  }

  const counts = { claimed: targets.length, recorded: 0, not_modified: 0, failed: 0 };
  // One at a time, on purpose (MET Norway's traffic rules).
  for (const target of targets) {
    if (now().getTime() - started > RUN_BUDGET_MS) {
      log("run_budget");
      break;
    }
    const cell = { source: "met_norway", grid_lat: target.grid_lat, grid_lon: target.grid_lon };
    const outcome = await request(deps, target, userAgent, now, log);
    let recorded = true;
    try {
      await rpc(deps, "record_weather_forecast", { p_payload: { ...cell, ...outcome } });
    } catch (err) {
      recorded = false;
      log(`record_${reason(err)}`);
      if (outcome.status !== "error") {
        // The answer could not be kept: the cell's state says so.
        const failure = {
          status: "error",
          http_status: outcome.http_status,
          error: "record_failed",
          fetched_at: outcome.fetched_at,
        };
        await rpc(deps, "record_weather_forecast", { p_payload: { ...cell, ...failure } }).catch(
          () => undefined,
        );
      }
    }

    if (outcome.status === "error") {
      counts.failed++;
      log(outcome.error ?? "error");
      // Refused or throttled: the rest of the cells would be too.
      if (outcome.http_status === 403 || outcome.http_status === 429) break;
    } else if (!recorded) counts.failed++;
    else if (outcome.status === "ok") counts.recorded++;
    else counts.not_modified++;
  }
  return json(counts);
}
