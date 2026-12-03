// robot-account: opens a robot's Auth account and registers the robot in one
// step, or gives a robot a new password, for the ops robots screen
// (/operasyon/robotlar; docs/superpowers/specs/2026-12-03-robot-saha-
// hazirligi-design.md §1). The service role key never leaves Supabase
// (docs/deployment.md), as for invite-user.
//
// POST /functions/v1/robot-account
//   Authorization: Bearer <JWT of the calling user>
//   { "action": "register", "org_id", "name", "robot_model_id",
//     "manufacturer", "serial_number" }
//   { "action": "reset_password", "robot_id" }
//
// register:
// 1. The caller must hold the `ops` role in `org_id` (membership, read with
//    the caller's own JWT under RLS), before any account is made.
// 2. An Auth user is created with the service role: a generated e-mail
//    (robot-<32 hex>@robots.orchados.invalid, nobody's mailbox), confirmed,
//    a random 32 character password and app_metadata {robot: true,
//    invited_by, invited_at}.
// 3. ops_register_robot is called with the caller's JWT: the decision and
//    the checks stay there. When it fails, the new Auth user is deleted
//    before the answer; an account is never left without its robot. If that
//    delete fails too, only the user id is logged.
//
// reset_password:
// ops_robot_account (caller's JWT) checks that the caller is ops of the
// robot's org, writes the audit row and returns the robot's Auth user; the
// service role then sets a new random password. GoTrue's admin password
// update deletes every session of the user (pinned by the integration test
// robot-account.test.ts): no refresh works any more, an access token already
// issued lasts until it expires (jwt_expiry). The robot stays offline until
// the new robot.env is written on it. A compromised robot is switched off
// first (Pasifleştir: at once), then given a new password.
//
// 0. A demo visitor's token (app_metadata.demo, docs/demo-turu.md §6.3) is
//    refused right after the token check, before any other call.
//
// Responses: 200 { robot_id, email, password } (the password only here, once)
//            400 invalid_input (+ detail: robot_model | name | manufacturer |
//            serial_number) · 401 unauthorized · 403 forbidden |
//            demo_read_only · 404 not_found · 500 failed
// Passwords, e-mails and the request body are never logged or echoed in
// errors.
//
// No remote imports on purpose (see invite-user): plain fetch against the
// Auth and REST APIs; the claim helpers come from ../_shared/signup.ts.

import { isDemoClaims, jwtClaims } from "../_shared/signup.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The robot reads its password from robot.env; nobody types it. Letters and
// digits only, so the file needs no quoting.
const PASSWORD_ALPHABET = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const PASSWORD_LENGTH = 32;
const EMAIL_DOMAIN = "robots.orchados.invalid";

// ops_register_robot's invalid_input details that name a field of the form.
const FIELD_DETAILS = new Set(["robot_model", "name", "manufacturer", "serial_number"]);

type ErrorCode =
  | "invalid_input"
  | "unauthorized"
  | "forbidden"
  | "demo_read_only"
  | "not_found"
  | "method_not_allowed"
  | "failed";

const STATUS: Record<ErrorCode, number> = {
  invalid_input: 400,
  unauthorized: 401,
  forbidden: 403,
  demo_read_only: 403,
  not_found: 404,
  method_not_allowed: 405,
  failed: 500,
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

const fail = (code: ErrorCode, detail?: string) =>
  json(detail ? { error: code, detail } : { error: code }, STATUS[code]);

function randomPassword(): string {
  // Rejection sampling keeps every character equally likely.
  const limit = 256 - (256 % PASSWORD_ALPHABET.length);
  let out = "";
  while (out.length < PASSWORD_LENGTH) {
    for (const byte of crypto.getRandomValues(new Uint8Array(64))) {
      if (byte < limit && out.length < PASSWORD_LENGTH) {
        out += PASSWORD_ALPHABET[byte % PASSWORD_ALPHABET.length];
      }
    }
  }
  return out;
}

function robotEmail(): string {
  const hex = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  return `robot-${hex}@${EMAIL_DOMAIN}`;
}

type Input =
  | {
      action: "register";
      orgId: string;
      name: string;
      robotModelId: string;
      manufacturer: string;
      serialNumber: string;
    }
  | { action: "reset_password"; robotId: string };

function parseInput(body: unknown): Input | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" ? v : null);
  if (b.action === "register") {
    const orgId = text(b.org_id) ?? "";
    const robotModelId = text(b.robot_model_id) ?? "";
    const name = text(b.name);
    const manufacturer = text(b.manufacturer);
    const serialNumber = text(b.serial_number);
    if (!UUID_RE.test(orgId) || !UUID_RE.test(robotModelId)) return null;
    // Lengths and blanks are ops_register_robot's to judge (it names the field).
    if (name === null || manufacturer === null || serialNumber === null) return null;
    return { action: "register", orgId, robotModelId, name, manufacturer, serialNumber };
  }
  if (b.action === "reset_password") {
    const robotId = text(b.robot_id) ?? "";
    return UUID_RE.test(robotId) ? { action: "reset_password", robotId } : null;
  }
  return null;
}

// The caller as the Auth API sees the bearer token (signature and expiry).
async function callerId(authorization: string): Promise<string | null> {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: ANON_KEY, authorization },
  });
  if (!res.ok) return null;
  const user = await res.json();
  return typeof user?.id === "string" ? user.id : null;
}

// Requests made as the caller: row level security and the ops_* functions
// decide, exactly as for the web app.
function asCaller(authorization: string) {
  return { apikey: ANON_KEY, authorization, "content-type": "application/json" };
}

const asService = {
  apikey: SERVICE_ROLE_KEY,
  authorization: `Bearer ${SERVICE_ROLE_KEY}`,
  "content-type": "application/json",
};

async function isOps(authorization: string, userId: string, orgId: string): Promise<boolean> {
  const query = new URLSearchParams({
    select: "role",
    user_id: `eq.${userId}`,
    org_id: `eq.${orgId}`,
    role: "eq.ops",
  });
  const res = await fetch(`${SUPABASE_URL}/rest/v1/membership?${query}`, {
    headers: asCaller(authorization),
  });
  if (!res.ok) return false;
  const rows = await res.json();
  return Array.isArray(rows) && rows.length > 0;
}

type RpcResult = { ok: true; data: unknown } | { ok: false; code: string; detail: string };

// A PostgREST RPC as the caller; on failure the SQLSTATE and the exception's
// detail (a field name in this schema's convention), never its message.
async function rpc(authorization: string, name: string, args: unknown): Promise<RpcResult> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: asCaller(authorization),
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

function rpcFailure(result: { code: string; detail: string }, name: string): Response {
  if (result.code === "22023") {
    return fail("invalid_input", FIELD_DETAILS.has(result.detail) ? result.detail : undefined);
  }
  if (result.code === "42501") return fail("forbidden");
  if (result.code === "P0002") return fail("not_found");
  console.error(`robot-account: ${name} failed with ${result.code}`);
  return fail("failed");
}

async function createUser(invitedBy: string) {
  const email = robotEmail();
  const password = randomPassword();
  const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
    method: "POST",
    headers: asService,
    body: JSON.stringify({
      email,
      email_confirm: true,
      password,
      app_metadata: { robot: true, invited_by: invitedBy, invited_at: new Date().toISOString() },
    }),
  });
  if (!res.ok) throw new Error(`create user failed with ${res.status}`);
  const user = await res.json();
  return { id: String(user.id), email, password };
}

async function deleteUser(id: string) {
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${id}`, {
      method: "DELETE",
      headers: asService,
    });
    if (res.ok) return;
    console.error(`robot-account: could not delete user ${id} (${res.status})`);
  } catch {
    console.error(`robot-account: could not delete user ${id}`);
  }
}

async function register(
  authorization: string,
  caller: string,
  input: Extract<Input, { action: "register" }>,
): Promise<Response> {
  if (!(await isOps(authorization, caller, input.orgId))) return fail("forbidden");
  const user = await createUser(caller);
  let result: RpcResult;
  try {
    result = await rpc(authorization, "ops_register_robot", {
      p_org_id: input.orgId,
      p_email: user.email,
      p_name: input.name,
      p_robot_model_id: input.robotModelId,
      p_manufacturer: input.manufacturer,
      p_serial_number: input.serialNumber,
    });
  } catch (error) {
    await deleteUser(user.id);
    throw error;
  }
  if (!result.ok) {
    await deleteUser(user.id);
    return rpcFailure(result, "ops_register_robot");
  }
  if (typeof result.data !== "string") {
    // Registered, but the answer is unreadable: the robot row stays and ops
    // reset its password from the list.
    console.error("robot-account: ops_register_robot answered without a robot id");
    return fail("failed");
  }
  return json({ robot_id: result.data, email: user.email, password: user.password });
}

async function resetPassword(authorization: string, robotId: string): Promise<Response> {
  const result = await rpc(authorization, "ops_robot_account", { p_robot_id: robotId });
  if (!result.ok) return rpcFailure(result, "ops_robot_account");
  if (typeof result.data !== "string" || !UUID_RE.test(result.data)) return fail("failed");
  const password = randomPassword();
  const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${result.data}`, {
    method: "PUT",
    headers: asService,
    body: JSON.stringify({ password }),
  });
  if (!res.ok) throw new Error(`update user failed with ${res.status}`);
  const user = await res.json();
  if (typeof user?.email !== "string") throw new Error("updated user has no e-mail");
  return json({ robot_id: robotId, email: user.email, password });
}

async function handle(req: Request): Promise<Response> {
  if (req.method !== "POST") return fail("method_not_allowed");

  const authorization = req.headers.get("authorization") ?? "";
  if (!/^Bearer\s+\S+$/i.test(authorization)) return fail("unauthorized");

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return fail("invalid_input");
  }
  const input = parseInput(body);

  try {
    const caller = await callerId(authorization);
    if (!caller) return fail("unauthorized");
    // A demo visitor never opens accounts (docs/demo-turu.md §6.3).
    if (isDemoClaims(jwtClaims(authorization.replace(/^Bearer\s+/i, "")))) {
      return fail("demo_read_only");
    }
    if (!input) return fail("invalid_input");
    return input.action === "register"
      ? await register(authorization, caller, input)
      : await resetPassword(authorization, input.robotId);
  } catch (error) {
    // Status codes only; never the request body, an e-mail or a password.
    console.error("robot-account:", error instanceof Error ? error.message : "unknown error");
    return fail("failed");
  }
}

Deno.serve(handle);
