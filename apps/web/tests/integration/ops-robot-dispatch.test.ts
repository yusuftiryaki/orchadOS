import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { resolveSupabaseEnv } from "../local-supabase";
import { PASSWORD, signIn } from "./fixtures";

// "Robota gönder" on a service request (robot bridge, spec §5.8): the server
// actions of /operasyon/hizmet/[id] as the seed ops user against the robot
// sim fixture (supabase/testing/robot.sql): dispatch, a second dispatch of the
// busy robot, a command, and the request's mission as the page reads it.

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

const actions = await import("@/app/operasyon/hizmet/actions");
const data = await import("@/lib/robots/data");
const { opsRobotsText: R } = await import("@/lib/i18n/messages/ops-robots");

const env = resolveSupabaseEnv();
// The testing schema is not in the generated types (they cover public only).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const testing = createClient<any, "testing">(env.url, env.serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
  db: { schema: "testing" },
});

let fx: { request_id: string; robot_id: string };
let ops: Awaited<ReturnType<typeof signIn>>;
let missionId: string;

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

beforeAll(async () => {
  const { data: seeded, error } = await testing.rpc("seed_robot_sim");
  if (error) throw new Error(`seed_robot_sim: ${JSON.stringify(error)}`);
  fx = seeded as typeof fx;
  ops = await signIn("ops");
});

afterAll(async () => {
  await testing.rpc("purge_robot_sim");
});

describe("ops: dispatch to robot", () => {
  it("offers the seed robot for the request's service", async () => {
    const robots = await data.listDispatchRobots(ops.client, {
      serviceTypeId: "91500000-0000-4000-8000-000000000001",
      robotModelId: "91600000-0000-4000-8000-000000000001",
    });
    expect(robots.map((r) => r.id)).toContain(fx.robot_id);
  });

  it("refuses a radius out of range before the database", async () => {
    const out = await run(actions.dispatchRobotAction, {
      request_id: fx.request_id,
      robot_id: fx.robot_id,
      tree_radius: "5",
    });
    expect(out).toBe(`error ${R.dispatchErrors.tree_radius}`);
  });

  it("dispatches a mission and returns to the request", async () => {
    const out = await run(actions.dispatchRobotAction, {
      request_id: fx.request_id,
      robot_id: fx.robot_id,
      tree_radius: "0,6",
      angle_deg: "",
    });
    expect(out).toBe(`redirect /operasyon/hizmet/${fx.request_id}?bilgi=robot_dispatched`);
    const { data: missions } = await ops.client
      .from("robot_mission")
      .select("id, status, robot_id, mission")
      .eq("service_request_id", fx.request_id);
    expect(missions).toHaveLength(1);
    expect(missions![0].status).toBe("dispatched");
    expect(missions![0].robot_id).toBe(fx.robot_id);
    missionId = missions![0].id;
  });

  it("a second dispatch names the busy robot", async () => {
    const out = await run(actions.dispatchRobotAction, {
      request_id: fx.request_id,
      robot_id: fx.robot_id,
    });
    expect(out).toBe(`error ${R.dispatchErrors.robot_busy}`);
  });

  it("pause writes a pending command and returns to the request", async () => {
    const out = await run(actions.robotCommandAction, { mission_id: missionId, action: "pause" });
    expect(out).toBe(`redirect /operasyon/hizmet/${fx.request_id}?bilgi=robot_command_sent`);
    const { data: commands } = await ops.client
      .from("robot_mission_command")
      .select("action, status")
      .eq("mission_id", missionId);
    expect(commands).toEqual([{ action: "pause", status: "pending" }]);
  });

  it("refuses an unknown action", async () => {
    const out = await run(actions.robotCommandAction, { mission_id: missionId, action: "jump" });
    expect(out).toMatch(/^error /);
  });

  it("reads the request's mission with its site and commands", async () => {
    const view = await data.getRequestMission(ops.client, fx.request_id);
    expect(view.mission?.id).toBe(missionId);
    expect(view.mission?.status).toBe("dispatched");
    expect(view.mission?.robotName).toBeTruthy();
    expect(view.mission?.site.type).toBe("FeatureCollection");
    expect(view.lastState).toBeNull();
    expect(view.track).toEqual([]);
    expect(view.commands.map((c) => [c.action, c.status])).toEqual([["pause", "pending"]]);
  });

  it("a command on a closed mission is refused", async () => {
    // The robot rejects the order, which closes the mission.
    const robot = createClient(env.url, env.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const signedIn = await robot.auth.signInWithPassword({
      email: "robot@example.com",
      password: PASSWORD,
    });
    expect(signedIn.error).toBeNull();
    const { error } = await robot.rpc("robot_ack_order", {
      p_ack: {
        schema: "orchados.robot/1",
        robot_id: fx.robot_id,
        ts: new Date().toISOString(),
        order_id: missionId,
        accepted: false,
        reason: "site_invalid",
        agent_version: "test",
      },
    });
    expect(error).toBeNull();
    const view = await data.getRequestMission(ops.client, fx.request_id);
    expect(view.mission?.status).toBe("rejected");
    expect(view.mission?.reason).toBe("site_invalid");
    const out = await run(actions.robotCommandAction, { mission_id: missionId, action: "resume" });
    expect(out).toBe(`error ${R.commandErrors.invalid_status}`);
  });
});
