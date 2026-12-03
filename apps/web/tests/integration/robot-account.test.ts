import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import type { Database } from "@/lib/database.types";
import type { Client } from "@/lib/supabase/types";
import { PASSWORD, SEED, serviceClient } from "./fixtures";

// The robot-account Edge Function (robot bridge, docs/superpowers/specs/
// 2026-12-03-robot-saha-hazirligi-design.md §1) against the local edge
// runtime: ops open a robot's account and register the robot in one step,
// and reset its password. The robot account holds no other right.

const MARABA = "91600000-0000-4000-8000-000000000001";
const SEED_ROBOT = "92000000-0000-4000-8000-000000000001";
const run = Date.now().toString(36);
const options = { auth: { persistSession: false, autoRefreshToken: false } };

let admin: Client;
let opsToken: string;
const demoEmail = `demo-robot-${run}@example.test`;

function anon() {
  return createClient<Database>(inject("supabase").url, inject("supabase").anonKey, options);
}

async function tokenOf(email: string, password = PASSWORD): Promise<string> {
  const { data, error } = await anon().auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data.session.access_token;
}

async function call(token: string | null, body: unknown) {
  const res = await fetch(`${inject("supabase").url}/functions/v1/robot-account`, {
    method: "POST",
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

const register = (serial: string, extra: Record<string, unknown> = {}) => ({
  action: "register",
  org_id: SEED.org,
  name: `Robot ${serial}`,
  robot_model_id: MARABA,
  manufacturer: "orchadOS",
  serial_number: serial,
  ...extra,
});

async function robotUsers() {
  const { data, error } = await admin.auth.admin.listUsers({ perPage: 1000 });
  if (error) throw error;
  return data.users.filter((u) => u.app_metadata?.robot === true);
}

async function cleanup() {
  for (const user of await robotUsers()) {
    const { data: robots } = await admin
      .from("robot")
      .select("id, device_id")
      .eq("auth_user_id", user.id);
    for (const r of robots ?? []) {
      await admin.from("robot").delete().eq("id", r.id);
      await admin.from("device").delete().eq("id", r.device_id);
    }
    await admin.auth.admin.deleteUser(user.id);
  }
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
  const demo = data.users.find((u) => u.email === demoEmail);
  if (demo) await admin.auth.admin.deleteUser(demo.id);
}

beforeAll(async () => {
  admin = serviceClient();
  await cleanup();
  opsToken = await tokenOf("ops@example.com");
});

afterAll(async () => {
  await cleanup();
});

describe("robot-account Edge Function", () => {
  let robot: { robot_id: string; email: string; password: string };

  it("rejects calls without a user token", async () => {
    const res = await call(null, register(`R-${run}-0`));
    expect(res.status).toBe(401);
  });

  it("ops register a robot: a new account that signs in and reaches the robot RPCs", async () => {
    const res = await call(opsToken, register(`R-${run}-1`));
    expect(res.status).toBe(200);
    robot = res.body as typeof robot;
    expect(Object.keys(res.body).sort()).toEqual(["email", "password", "robot_id"]);
    expect(robot.password).toHaveLength(32);
    // Lower case, upper case and a digit: a hosted password rule may ask.
    for (const re of [/[a-z]/, /[A-Z]/, /[0-9]/]) expect(robot.password).toMatch(re);
    expect(robot.email).toMatch(/^robot-[0-9a-f]+@robots\.orchados\.invalid$/);

    const users = await robotUsers();
    const user = users.find((u) => u.email === robot.email);
    expect(user?.app_metadata).toMatchObject({ robot: true });
    expect(typeof user?.app_metadata.invited_by).toBe("string");
    expect(typeof user?.app_metadata.invited_at).toBe("string");

    const { data: row } = await admin
      .from("robot")
      .select("org_id, name, auth_user_id, active")
      .eq("id", robot.robot_id)
      .single();
    expect(row).toEqual({
      org_id: SEED.org,
      name: `Robot R-${run}-1`,
      auth_user_id: user!.id,
      active: true,
    });

    const client = anon();
    const signedIn = await client.auth.signInWithPassword({
      email: robot.email,
      password: robot.password,
    });
    expect(signedIn.error).toBeNull();
    const fetched = await client.rpc("robot_fetch_order");
    expect(fetched.error).toBeNull();
  });

  it("a robot account holds no other right", async () => {
    const client = anon();
    await client.auth.signInWithPassword({ email: robot.email, password: robot.password });
    expect((await client.from("membership").select("org_id")).data).toEqual([]);
    expect((await client.from("parcel").select("id")).data).toEqual([]);

    // ops_find_user_id (and so invite-user) never matches a robot account:
    // the generated one, nor the seed's robot@example.com.
    const ops = anon();
    await ops.auth.signInWithPassword({ email: "ops@example.com", password: PASSWORD });
    for (const email of [robot.email, "robot@example.com"]) {
      const found = await ops.rpc("ops_find_user_id", { p_org_id: SEED.org, p_email: email });
      expect(found.error, email).toBeNull();
      expect(found.data, email).toBeNull();
    }
    const invite = await fetch(`${inject("supabase").url}/functions/v1/invite-user`, {
      method: "POST",
      headers: { authorization: `Bearer ${opsToken}`, "content-type": "application/json" },
      body: JSON.stringify({ org_id: SEED.org, email: robot.email }),
    });
    expect(invite.status).toBe(409);
  });

  it("a failed registration leaves no account behind and names the field", async () => {
    const before = (await robotUsers()).length;
    const duplicate = await call(opsToken, register(`R-${run}-1`));
    expect(duplicate).toEqual({
      status: 400,
      body: { error: "invalid_input", detail: "serial_number" },
    });
    const badModel = await call(
      opsToken,
      register(`R-${run}-2`, { robot_model_id: "91600000-0000-4000-8000-0000000000ff" }),
    );
    expect(badModel).toEqual({
      status: 400,
      body: { error: "invalid_input", detail: "robot_model" },
    });
    const noName = await call(opsToken, register(`R-${run}-3`, { name: "  " }));
    expect(noName).toEqual({ status: 400, body: { error: "invalid_input", detail: "name" } });
    expect((await robotUsers()).length).toBe(before);
  });

  it("refuses malformed input without echoing it", async () => {
    const res = await call(opsToken, { action: "register", org_id: "not-a-uuid" });
    expect(res).toEqual({ status: 400, body: { error: "invalid_input" } });
    const unknown = await call(opsToken, { action: "delete", robot_id: SEED_ROBOT });
    expect(unknown).toEqual({ status: 400, body: { error: "invalid_input" } });
  });

  it("refuses field staff and owners, opening no account", async () => {
    const before = (await robotUsers()).length;
    for (const email of ["field@example.com", "owner@example.com"]) {
      const token = await tokenOf(email);
      const reg = await call(token, register(`R-${run}-4`));
      expect(reg, email).toEqual({ status: 403, body: { error: "forbidden" } });
      const reset = await call(token, { action: "reset_password", robot_id: robot.robot_id });
      expect(reset, email).toEqual({ status: 403, body: { error: "forbidden" } });
    }
    expect((await robotUsers()).length).toBe(before);
  });

  it("refuses a demo visitor's token before anything else", async () => {
    const created = await admin.auth.admin.createUser({
      email: demoEmail,
      password: PASSWORD,
      email_confirm: true,
      app_metadata: { demo: true },
    });
    if (created.error) throw created.error;
    const token = await tokenOf(demoEmail);
    expect(await call(token, register(`R-${run}-5`))).toEqual({
      status: 403,
      body: { error: "demo_read_only" },
    });
    expect(await call(token, { action: "reset_password", robot_id: robot.robot_id })).toEqual({
      status: 403,
      body: { error: "demo_read_only" },
    });
  });

  it("ops reset the password: every session ends, the old one fails, the new one signs in", async () => {
    // The robot's open session (e.g. one an attacker holds with the old password).
    const before = anon();
    const opened = await before.auth.signInWithPassword({
      email: robot.email,
      password: robot.password,
    });
    expect(opened.error).toBeNull();

    const res = await call(opsToken, { action: "reset_password", robot_id: robot.robot_id });
    expect(res.status).toBe(200);
    const next = res.body as typeof robot;
    expect(next.robot_id).toBe(robot.robot_id);
    expect(next.email).toBe(robot.email);
    expect(next.password).toHaveLength(32);
    for (const re of [/[a-z]/, /[A-Z]/, /[0-9]/]) expect(next.password).toMatch(re);
    expect(next.password).not.toBe(robot.password);

    const old = await anon().auth.signInWithPassword({
      email: robot.email,
      password: robot.password,
    });
    expect(old.error).not.toBeNull();
    // The session opened before the reset can no longer be refreshed.
    const refreshed = await before.auth.refreshSession();
    expect(refreshed.error).not.toBeNull();
    expect(refreshed.data.session).toBeNull();
    const fresh = await anon().auth.signInWithPassword({
      email: robot.email,
      password: next.password,
    });
    expect(fresh.error).toBeNull();

    const { data: audit } = await admin
      .from("audit_event")
      .select("action, entity_id")
      .eq("action", "robot.password_reset")
      .eq("entity_id", robot.robot_id);
    expect(audit).toHaveLength(1);
  });

  it("answers an unknown robot with not_found", async () => {
    const res = await call(opsToken, {
      action: "reset_password",
      robot_id: "92000000-0000-4000-8000-0000000000ff",
    });
    expect(res).toEqual({ status: 404, body: { error: "not_found" } });
  });
});
