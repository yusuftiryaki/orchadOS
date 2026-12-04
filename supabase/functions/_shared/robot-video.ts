// Request handling of the robot-video Edge Function (robot camera,
// docs/superpowers/specs/2026-12-04-filo-haritasi-design.md §5.4). No Deno
// APIs: robot-video/index.ts passes the environment in; the web app's Vitest
// suite drives it with a mocked fetch (with and without the TURN secrets) and
// the integration test against the local stack.
//
// POST /functions/v1/robot-video   Authorization: Bearer <JWT>
//   {"action": "open", "robot_id"}    ops or field staff of the robot's org
//     -> 200 {session_id, expires_at, ice_servers}
//   {"action": "ice", "session_id"}   the robot itself, its open session
//     -> 200 {session_id, expires_at, ice_servers}
//   400 invalid_input (+ detail robot | live) · 401 unauthorized ·
//   403 forbidden | demo_read_only · 404 not_found · 405 · 409 invalid_status
//   (the session is closed or past its time) · 500 failed
//
// The decisions stay in the database: ops_robot_video_open and
// robot_video_session run with the caller's own token. ICE servers: always
// Cloudflare's STUN; with the secrets CF_TURN_KEY_ID and
// CF_TURN_KEY_API_TOKEN also short-lived Cloudflare TURN credentials (a
// failed TURN call only leaves STUN). Logs carry codes only: never a token, an
// SDP, a credential or a request body.

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const ENV_KEYS = [
  "SUPABASE_URL",
  "SUPABASE_ANON_KEY",
  "CF_TURN_KEY_ID",
  "CF_TURN_KEY_API_TOKEN",
] as const;
export type RobotVideoEnv = Partial<Record<(typeof ENV_KEYS)[number], string>>;

export function envFrom(get: (key: string) => string | undefined): RobotVideoEnv {
  return Object.fromEntries(ENV_KEYS.map((key) => [key, get(key)]));
}

export interface RobotVideoDeps {
  env: RobotVideoEnv;
  fetchImpl?: FetchLike;
  log?: (code: string) => void;
}

export interface IceServer {
  urls: string[];
  username?: string;
  credential?: string;
}

export const STUN_SERVER: IceServer = { urls: ["stun:stun.cloudflare.com:3478"] };
// TURN credentials outlive the longest session (30 minutes) by a minute.
export const TURN_TTL_S = 31 * 60;
export const CF_TURN_API = "https://rtc.live.cloudflare.com/v1/turn/keys";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// ops_robot_video_open's invalid_input details the screen can explain.
const DETAILS = new Set(["robot", "live"]);

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

// Inline: signup.ts pulls in more than this function needs.
function claimsOf(token: string): Record<string, unknown> | null {
  const part = token.split(".")[1];
  if (!part) return null;
  try {
    const base64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const text = new TextDecoder().decode(Uint8Array.from(atob(padded), (ch) => ch.charCodeAt(0)));
    const claims = JSON.parse(text);
    return claims && typeof claims === "object" ? claims : null;
  } catch {
    return null;
  }
}

function isDemo(token: string): boolean {
  const meta = claimsOf(token)?.app_metadata;
  return !!meta && typeof meta === "object" && (meta as { demo?: unknown }).demo === true;
}

type Input = { action: "open"; robotId: string } | { action: "ice"; sessionId: string };

function parseInput(body: unknown): Input | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  if (b.action === "open" && typeof b.robot_id === "string" && UUID.test(b.robot_id)) {
    return { action: "open", robotId: b.robot_id };
  }
  if (b.action === "ice" && typeof b.session_id === "string" && UUID.test(b.session_id)) {
    return { action: "ice", sessionId: b.session_id };
  }
  return null;
}

// Cloudflare answers {iceServers: [...]} (or one object); urls a string or a
// list. Port 53 is dropped: browsers block it and the attempt only times out.
export function normaliseIceServers(body: unknown): IceServer[] {
  const raw = (body as { iceServers?: unknown } | null)?.iceServers;
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const out: IceServer[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const s = item as Record<string, unknown>;
    const urls = (Array.isArray(s.urls) ? s.urls : [s.urls]).filter(
      (u): u is string => typeof u === "string" && /^(stun|turns?):/.test(u) && !/:53(\?|$)/.test(u),
    );
    if (urls.length === 0) continue;
    const server: IceServer = { urls };
    if (typeof s.username === "string") server.username = s.username;
    if (typeof s.credential === "string") server.credential = s.credential;
    out.push(server);
  }
  return out;
}

export async function iceServers(deps: RobotVideoDeps): Promise<IceServer[]> {
  const { CF_TURN_KEY_ID: keyId, CF_TURN_KEY_API_TOKEN: token } = deps.env;
  if (!keyId || !token) return [STUN_SERVER];
  const fetchImpl = deps.fetchImpl ?? fetch;
  const log = deps.log ?? (() => undefined);
  try {
    const res = await fetchImpl(
      `${CF_TURN_API}/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`,
      {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ ttl: TURN_TTL_S }),
      },
    );
    if (!res.ok) {
      log(`turn_http_${res.status}`);
      return [STUN_SERVER];
    }
    const turn = normaliseIceServers(await res.json());
    if (turn.length === 0) log("turn_empty");
    return [STUN_SERVER, ...turn.filter((s) => s.urls.some((u) => u.startsWith("turn")))];
  } catch {
    log("turn_unreachable");
    return [STUN_SERVER];
  }
}

type RpcResult = { ok: true; data: unknown } | { ok: false; code: string; detail: string };

async function rpc(
  deps: RobotVideoDeps,
  authorization: string,
  name: string,
  args: unknown,
): Promise<RpcResult> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const res = await fetchImpl(`${deps.env.SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: {
      apikey: deps.env.SUPABASE_ANON_KEY ?? "",
      authorization,
      "content-type": "application/json",
    },
    body: JSON.stringify(args),
  });
  const body = await res.json().catch(() => null);
  if (res.ok) return { ok: true, data: body };
  return {
    ok: false,
    code: typeof body?.code === "string" ? body.code : String(res.status),
    detail: typeof body?.details === "string" ? body.details : "",
  };
}

function rpcFailure(
  result: { code: string; detail: string },
  name: string,
  log: (c: string) => void,
) {
  if (result.code === "22023") {
    return json(
      DETAILS.has(result.detail)
        ? { error: "invalid_input", detail: result.detail }
        : { error: "invalid_input" },
      400,
    );
  }
  if (result.code === "42501") return json({ error: "forbidden" }, 403);
  if (result.code === "P0002") return json({ error: "not_found" }, 404);
  if (result.code === "P0001") return json({ error: "invalid_status" }, 409);
  log(`${name}_${result.code}`);
  return json({ error: "failed" }, 500);
}

export async function handleRobotVideo(req: Request, deps: RobotVideoDeps): Promise<Response> {
  const log = deps.log ?? ((code: string) => console.error(`robot-video: ${code}`));
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const authorization = req.headers.get("authorization") ?? "";
  if (!/^Bearer\s+\S+$/i.test(authorization)) return json({ error: "unauthorized" }, 401);
  const token = authorization.replace(/^Bearer\s+/i, "");

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    body = null;
  }

  try {
    const fetchImpl = deps.fetchImpl ?? fetch;
    // The token as the Auth API sees it (signature and expiry).
    const user = await fetchImpl(`${deps.env.SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: deps.env.SUPABASE_ANON_KEY ?? "", authorization },
    });
    if (!user.ok) return json({ error: "unauthorized" }, 401);
    // A demo visitor: refused before any other call (docs/demo-turu.md §6.3).
    if (isDemo(token)) return json({ error: "demo_read_only" }, 403);
    const input = parseInput(body);
    if (!input) return json({ error: "invalid_input" }, 400);

    const result =
      input.action === "open"
        ? await rpc(deps, authorization, "ops_robot_video_open", { p_robot_id: input.robotId })
        : await rpc(deps, authorization, "robot_video_session", { p_session_id: input.sessionId });
    if (!result.ok) {
      return rpcFailure(
        result,
        input.action === "open" ? "ops_robot_video_open" : "robot_video_session",
        log,
      );
    }
    const session = result.data as { session_id?: unknown; expires_at?: unknown } | null;
    if (typeof session?.session_id !== "string" || typeof session.expires_at !== "string") {
      log(`${input.action}_unreadable`);
      return json({ error: "failed" }, 500);
    }
    return json({
      session_id: session.session_id,
      expires_at: session.expires_at,
      ice_servers: await iceServers({ ...deps, log }),
    });
  } catch (error) {
    log(error instanceof Error ? error.name : "unknown");
    return json({ error: "failed" }, 500);
  }
}
