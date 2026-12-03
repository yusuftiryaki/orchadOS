import { afterAll, beforeAll, describe, expect, inject, it, vi } from "vitest";
import type { RobotAccountState } from "@/lib/robots/account";
import type { Client } from "@/lib/supabase/types";
import { anonClient, SEED, serviceClient, signIn } from "./fixtures";

// The ops robots page (robot bridge): the list read, registering a robot
// (its account opened by the robot-account Edge Function), a new password
// and switching a robot on or off, as the seed ops user against the local
// stack.

const state = vi.hoisted(() => ({
  client: null as unknown,
  user: { id: "", email: null, roles: {}, demo: false },
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
  notFound: () => {
    throw new Error("not found");
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => state.client }));
vi.mock("@/lib/auth/session", () => ({ requireSection: async () => state.user }));

const actions = await import("@/app/operasyon/robotlar/actions");
const serviceActions = await import("@/app/operasyon/hizmet/actions");
const data = await import("@/lib/robots/data");
const { opsRobotsText: R } = await import("@/lib/i18n/messages/ops-robots");

const SEED_ROBOT = "92000000-0000-4000-8000-000000000001";
const MARABA = "91600000-0000-4000-8000-000000000001";
const SERIAL = `T-${Date.now().toString(36)}`;

let admin: Client;
let ops: { client: Client; userId: string };

async function run(
  action: (prev: { error: string | null }, form: FormData) => Promise<{ error: string | null }>,
  values: Record<string, string>,
): Promise<string> {
  state.client = ops.client;
  state.user = { ...state.user, id: ops.userId };
  const form = new FormData();
  for (const [k, v] of Object.entries(values)) form.set(k, v);
  try {
    const result = await action({ error: null }, form);
    return `error ${result.error}`;
  } catch (error) {
    return (error as Error).message;
  }
}

// The register and reset actions answer with state, never a redirect.
async function account(
  action: (prev: RobotAccountState, form: FormData) => Promise<RobotAccountState>,
  values: Record<string, string>,
): Promise<RobotAccountState> {
  state.client = ops.client;
  state.user = { ...state.user, id: ops.userId };
  const form = new FormData();
  for (const [k, v] of Object.entries(values)) form.set(k, v);
  return action({ error: null }, form);
}

// Accounts the robot-account function opened (app_metadata.robot).
async function cleanup() {
  const { data: users } = await admin.auth.admin.listUsers({ perPage: 1000 });
  for (const user of users?.users.filter((u) => u.app_metadata?.robot === true) ?? []) {
    const { data: robot } = await admin
      .from("robot")
      .select("id, device_id")
      .eq("auth_user_id", user.id);
    for (const r of robot ?? []) {
      await admin.from("robot").delete().eq("id", r.id);
      await admin.from("device").delete().eq("id", r.device_id);
    }
    await admin.auth.admin.deleteUser(user.id);
  }
}

beforeAll(async () => {
  admin = serviceClient();
  ops = await signIn("ops");
  // The robot's env values come from the web's public env.
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", inject("supabase").url);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", inject("supabase").anonKey);
  await cleanup();
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await admin.from("robot").update({ active: true }).eq("id", SEED_ROBOT);
  await cleanup();
});

describe("ops robots", () => {
  it("lists the seed robot with its model", async () => {
    const rows = await data.listRobots(ops.client);
    const seed = rows.find((r) => r.id === SEED_ROBOT);
    expect(seed).toBeDefined();
    expect(seed!.name).toBe("MARABA-I sim");
    expect(seed!.modelName).toBeTruthy();
    expect(seed!.active).toBe(true);
  });

  let registered: NonNullable<RobotAccountState["account"]>;

  it("registers a robot with a new account and returns its robot.env values", async () => {
    const out = await account(actions.registerRobotAction, {
      name: "MARABA test",
      robot_model_id: MARABA,
      manufacturer: "orchadOS",
      serial_number: SERIAL,
    });
    expect(out.error).toBeNull();
    registered = out.account!;
    expect(registered).toMatchObject({
      supabaseUrl: inject("supabase").url,
      anonKey: inject("supabase").anonKey,
    });
    expect(registered.password).toHaveLength(32);
    const { data: robot } = await admin
      .from("robot")
      .select("name, org_id, active")
      .eq("id", registered.robotId)
      .single();
    expect(robot).toEqual({ name: "MARABA test", org_id: SEED.org, active: true });
    const client = anonClient();
    const signedIn = await client.auth.signInWithPassword({
      email: registered.email,
      password: registered.password,
    });
    expect(signedIn.error).toBeNull();
  });

  it("names the field of a failed registration", async () => {
    const duplicate = await account(actions.registerRobotAction, {
      name: "MARABA test 2",
      robot_model_id: MARABA,
      manufacturer: "orchadOS",
      serial_number: SERIAL,
    });
    expect(duplicate).toEqual({ error: R.errors.serial_number });
    const badModel = await account(actions.registerRobotAction, {
      name: "MARABA test 3",
      robot_model_id: "not-a-model",
      manufacturer: "orchadOS",
      serial_number: `${SERIAL}-b`,
    });
    expect(badModel).toEqual({ error: R.errors.robot_model });
  });

  it("gives a robot a new password", async () => {
    const out = await account(actions.resetRobotPasswordAction, { robot_id: registered.robotId });
    expect(out.error).toBeNull();
    expect(out.account).toMatchObject({ robotId: registered.robotId, email: registered.email });
    expect(out.account!.password).not.toBe(registered.password);
    const old = await anonClient().auth.signInWithPassword({
      email: registered.email,
      password: registered.password,
    });
    expect(old.error).not.toBeNull();

    const unknown = await account(actions.resetRobotPasswordAction, {
      robot_id: "92000000-0000-4000-8000-0000000000ff",
    });
    expect(unknown).toEqual({ error: R.errors.not_found });
  });

  it("switches a robot off and on", async () => {
    const off = await run(actions.setRobotActiveAction, { robot_id: SEED_ROBOT, active: "false" });
    expect(off).toMatch(/^redirect \/operasyon\/robotlar/);
    const rows = await data.listRobots(ops.client);
    expect(rows.find((r) => r.id === SEED_ROBOT)!.active).toBe(false);
    await run(actions.setRobotActiveAction, { robot_id: SEED_ROBOT, active: "true" });
    const again = await data.listRobots(ops.client);
    expect(again.find((r) => r.id === SEED_ROBOT)!.active).toBe(true);
  });

  it("refuses to switch off a robot with an open mission", async () => {
    // Inactive, the robot could call no RPC and its mission could never close.
    // The testing schema is not in the generated types (public only).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const testing = (admin as any).schema("testing");
    const seeded = await testing.rpc("seed_robot_sim");
    expect(seeded.error).toBeNull();
    const fx = seeded.data as { request_id: string; robot_id: string };
    try {
      const sent = await ops.client.rpc("ops_dispatch_robot_mission", {
        p_request_id: fx.request_id,
        p_robot_id: fx.robot_id,
      });
      expect(sent.error).toBeNull();
      const out = await run(actions.setRobotActiveAction, {
        robot_id: fx.robot_id,
        active: "false",
      });
      expect(out).toBe(`error ${R.errors.robot_busy}`);
      const rows = await data.listRobots(ops.client);
      expect(rows.find((r) => r.id === fx.robot_id)!.active).toBe(true);
    } finally {
      await testing.rpc("purge_robot_sim");
    }
  });

  it("closes a mission the robot never answered, then switches the robot off", async () => {
    // The robot never fetched the order: only ops' last resort closes it.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const testing = (admin as any).schema("testing");
    const seeded = await testing.rpc("seed_robot_sim");
    expect(seeded.error).toBeNull();
    const fx = seeded.data as { request_id: string; robot_id: string };
    try {
      const sent = await ops.client.rpc("ops_dispatch_robot_mission", {
        p_request_id: fx.request_id,
        p_robot_id: fx.robot_id,
      });
      expect(sent.error).toBeNull();
      const missionId = sent.data as string;
      const pause = await ops.client.rpc("ops_robot_command", {
        p_mission_id: missionId,
        p_action: "pause",
      });
      expect(pause.error).toBeNull();

      const closed = await run(serviceActions.robotCloseMissionAction, {
        mission_id: missionId,
        note: "Robot yanıt vermiyor",
      });
      expect(closed).toBe(`redirect /operasyon/hizmet/${fx.request_id}?bilgi=robot_mission_closed`);
      const { data: mission } = await ops.client
        .from("robot_mission")
        .select("status, reason")
        .eq("id", missionId)
        .single();
      expect(mission).toEqual({ status: "aborted", reason: "ops_closed" });
      const { data: commands } = await ops.client
        .from("robot_mission_command")
        .select("status, message")
        .eq("mission_id", missionId);
      expect(commands).toEqual([{ status: "failed", message: "order_closed" }]);
      // Again: the mission is closed already.
      const again = await run(serviceActions.robotCloseMissionAction, { mission_id: missionId });
      expect(again).toBe(`error ${R.closeErrors.invalid_status}`);

      const off = await run(actions.setRobotActiveAction, {
        robot_id: fx.robot_id,
        active: "false",
      });
      expect(off).toMatch(/^redirect \/operasyon\/robotlar/);
      const rows = await data.listRobots(ops.client);
      expect(rows.find((r) => r.id === fx.robot_id)!.active).toBe(false);
    } finally {
      // Back on through ops (the robot table takes no direct writes).
      await run(actions.setRobotActiveAction, { robot_id: fx.robot_id, active: "true" });
      await testing.rpc("purge_robot_sim");
    }
  });
});
