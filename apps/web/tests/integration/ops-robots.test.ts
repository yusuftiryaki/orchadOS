import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Client } from "@/lib/supabase/types";
import { PASSWORD, SEED, serviceClient, signIn } from "./fixtures";

// The ops robots page (robot bridge): the list read, registering a robot
// for an existing Auth user and switching a robot on or off, as the seed ops
// user against the local stack.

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
const EMAIL = "robot-test-new@example.com";

let admin: Client;
let ops: { client: Client; userId: string };
let newUserId: string | null = null;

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

async function cleanup() {
  const { data: users } = await admin.auth.admin.listUsers({ perPage: 1000 });
  const user = users?.users.find((u) => u.email === EMAIL);
  if (!user) return;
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

beforeAll(async () => {
  admin = serviceClient();
  ops = await signIn("ops");
  await cleanup();
});

afterAll(async () => {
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

  it("answers an unknown e-mail with the e-mail error", async () => {
    const out = await run(actions.registerRobotAction, {
      email: "nobody-here@example.com",
      name: "Deneme",
      robot_model_id: MARABA,
      manufacturer: "orchadOS",
      serial_number: "T-1",
    });
    expect(out).toBe(`error ${R.errors.email}`);
  });

  it("answers an account that already is a robot with the in-use error", async () => {
    const out = await run(actions.registerRobotAction, {
      email: "robot@example.com",
      name: "Deneme",
      robot_model_id: MARABA,
      manufacturer: "orchadOS",
      serial_number: "T-2",
    });
    expect(out).toBe(`error ${R.errors.email_in_use}`);
  });

  it("registers a robot for a new user", async () => {
    const created = await admin.auth.admin.createUser({
      email: EMAIL,
      password: PASSWORD,
      email_confirm: true,
    });
    expect(created.error).toBeNull();
    newUserId = created.data.user!.id;
    const out = await run(actions.registerRobotAction, {
      email: EMAIL,
      name: "MARABA test",
      robot_model_id: MARABA,
      manufacturer: "orchadOS",
      serial_number: "T-3",
    });
    expect(out).toMatch(/^redirect \/operasyon\/robotlar/);
    const { data: robot } = await admin
      .from("robot")
      .select("name, org_id, active")
      .eq("auth_user_id", newUserId)
      .single();
    expect(robot).toMatchObject({ name: "MARABA test", org_id: SEED.org, active: true });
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
