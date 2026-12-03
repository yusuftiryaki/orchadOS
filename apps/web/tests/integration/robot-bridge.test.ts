import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resolveSupabaseEnv } from "../local-supabase";
import { FakeRobot, joinRobotChannel, type RobotPhase } from "../support/fake-robot";
import { PASSWORD, anonClient, signIn } from "./fixtures";

// End to end over the robot bridge (spec 2026-12-02-robot-koprusu-design.md
// §5.3–5.4, §7): ops dispatches a mission of the robot sim fixture
// (supabase/testing/robot.sql), a fake robot speaking orchados.robot/1 mows it
// over the robot RPCs and its private Realtime channel, ops commands it, and
// the coverage reaches the owner only when ops chooses to show it.

const env = resolveSupabaseEnv();
// The testing schema is not in the generated types (they cover public only).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const testing = createClient<any, "testing">(env.url, env.serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
  db: { schema: "testing" },
});

const ROBOT_EMAIL = "robot@example.com";
// Latencies are logged (console.info) for the record but asserted only
// against this generous bound: wall-clock timing on a shared CI runner is not
// what these tests prove.
const LATENCY_BOUND_MS = 10_000;
type Signed = Awaited<ReturnType<typeof signIn>>;

let fx: { request_id: string; robot_id: string };
let ops: Signed;
let owner: Signed;
const robots: FakeRobot[] = [];

function check<T extends { error: unknown }>(result: T, what: string): T {
  if (result.error) throw new Error(`${what}: ${JSON.stringify(result.error)}`);
  return result;
}

async function waitFor(what: string, pred: () => boolean | Promise<boolean>, timeoutMs: number) {
  const until = Date.now() + timeoutMs;
  while (!(await pred())) {
    if (Date.now() > until) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

const atPhase = (robot: FakeRobot, phase: RobotPhase) =>
  waitFor(`robot ${phase}`, () => robot.phase === phase, 10_000);

async function newRobot(opts: { live?: boolean; pollIntervalMs?: number } = {}) {
  const robot = new FakeRobot({
    email: ROBOT_EMAIL,
    password: PASSWORD,
    robotId: fx.robot_id,
    ...opts,
  });
  robots.push(robot);
  await robot.start();
  return robot;
}

async function dispatch(): Promise<string> {
  const { data } = check(
    await ops.client.rpc("ops_dispatch_robot_mission", {
      p_request_id: fx.request_id,
      p_robot_id: fx.robot_id,
    }),
    "dispatch",
  );
  return data as string;
}

async function command(missionId: string, action: "pause" | "resume" | "abort"): Promise<string> {
  const { data } = check(
    await ops.client.rpc("ops_robot_command", { p_mission_id: missionId, p_action: action }),
    action,
  );
  return data as string;
}

async function robotState() {
  const { data } = check(
    await ops.client
      .from("robot_state")
      .select("mission_state, mission_id")
      .eq("robot_id", fx.robot_id)
      .maybeSingle(),
    "robot_state",
  );
  return data;
}

async function missionRow(id: string) {
  const { data } = check(
    await ops.client
      .from("robot_mission")
      .select("status, reason, last_chunk_seq")
      .eq("id", id)
      .single(),
    "mission",
  );
  return data;
}

async function commandStatuses(missionId: string) {
  const { data } = check(
    await ops.client
      .from("robot_mission_command")
      .select("action, status, message")
      .eq("mission_id", missionId)
      .order("requested_at"),
    "commands",
  );
  return data ?? [];
}

// Sends the command, then measures when the robot had it (commandLog) and
// when it was applied: the command ok and the robot's last state as expected.
async function commandAndMeasure(
  robot: FakeRobot,
  missionId: string,
  action: "pause" | "resume",
  // After resume the fake robot may finish before the test looks: running or done.
  expectStates: string[],
  timeoutMs: number,
) {
  const before = robot.commandLog.length;
  const t0 = Date.now();
  await command(missionId, action);
  await waitFor(`${action} received`, () => robot.commandLog.length > before, timeoutMs);
  const received = robot.commandLog[before];
  await waitFor(
    `${action} applied`,
    async () => {
      const cmds = await commandStatuses(missionId);
      const last = cmds[cmds.length - 1];
      return (
        last?.action === action &&
        last.status === "ok" &&
        expectStates.includes((await robotState())?.mission_state ?? "")
      );
    },
    timeoutMs,
  );
  return { received, receivedMs: received.at - t0, appliedMs: Date.now() - t0 };
}

beforeAll(async () => {
  const { data, error } = await testing.rpc("seed_robot_sim");
  if (error) throw error;
  fx = data as typeof fx;
  ops = await signIn("ops");
  owner = await signIn("owner");
});

afterAll(async () => {
  for (const robot of robots) await robot.stop();
  await ops?.client.removeAllChannels();
  await owner?.client.removeAllChannels();
  await testing.rpc("purge_robot_sim");
});

describe("robot bridge end to end", () => {
  it("robot receives order via realtime nudge and completes", async () => {
    const robot = await newRobot();
    const run = robot.runNextOrder();
    await atPhase(robot, "waiting_order");
    const t0 = Date.now();
    const missionId = await dispatch();
    const result = await run;
    expect(result).toEqual({ orderId: missionId, outcome: "done" });
    // The nudge, not the 15 s poll, brought the order: this test proves the
    // live path, so via stays "live"; the time bound is only generous.
    expect(robot.orderLog).toEqual([{ orderId: missionId, via: "live", at: expect.any(Number) }]);
    console.info(`[robot-bridge] order via realtime nudge after ${robot.orderLog[0].at - t0} ms`);
    expect(robot.orderLog[0].at - t0).toBeLessThan(LATENCY_BOUND_MS);

    expect(await missionRow(missionId)).toMatchObject({ status: "done" });
    const { data: cov } = check(
      await ops.client.rpc("ops_service_coverage", { p_request_id: fx.request_id }),
      "coverage",
    );
    expect(cov).toHaveLength(1);
    expect(cov![0]).toMatchObject({
      mission_id: missionId,
      can_show_owner: true,
      coverage_failed: false,
      coverage_retry_pending: false,
      shown_to_owner: false,
    });
    console.info(`[robot-bridge] coverage-v1 ratio ${cov![0].ratio}`);
    expect(cov![0].ratio).toBeGreaterThanOrEqual(0.9);
    await robot.stop();
  });

  it("ops sees live state on the robot channel", async () => {
    const opsStates: unknown[] = [];
    const ownerStates: unknown[] = [];
    const opsChannel = await joinRobotChannel(ops.client, fx.robot_id, {
      state: (payload) => opsStates.push(payload),
    });
    expect(opsChannel.status).toBe("SUBSCRIBED");
    const ownerJoinedAt = Date.now();
    const ownerChannel = await joinRobotChannel(owner.client, fx.robot_id, {
      state: (payload) => ownerStates.push(payload),
    });
    expect(ownerChannel.status).not.toBe("SUBSCRIBED");

    const robot = await newRobot();
    const run = robot.runNextOrder();
    await atPhase(robot, "waiting_order");
    const missionId = await dispatch();
    expect(await run).toEqual({ orderId: missionId, outcome: "done" });
    await waitFor("3 live states", () => opsStates.length >= 3, LATENCY_BOUND_MS);
    expect(robot.liveStatesSent).toBeGreaterThanOrEqual(3);
    expect(opsStates[0]).toMatchObject({
      schema: "orchados.robot/1",
      robot_id: fx.robot_id,
      order_id: missionId,
      mission_state: "running",
    });

    // The owner: refused at join, and nothing reaches it within 5 s.
    await new Promise((r) => setTimeout(r, Math.max(0, ownerJoinedAt + 5000 - Date.now())));
    expect(["CHANNEL_ERROR", "TIMED_OUT", "CLOSED"]).toContain(ownerChannel.status);
    expect(ownerStates).toEqual([]);
    await ops.client.removeChannel(opsChannel.channel);
    await owner.client.removeChannel(ownerChannel.channel);
    await robot.stop();
  });

  it("pause and resume reach the robot over realtime", async () => {
    const robot = await newRobot();
    const run = robot.runNextOrder({ pauseAfterPoints: 100 });
    await atPhase(robot, "waiting_order");
    const missionId = await dispatch();
    await atPhase(robot, "holding");

    // This test proves the live path: via stays "live" (the agent's poll is
    // 15 s, the bound below 10 s).
    const pause = await commandAndMeasure(robot, missionId, "pause", ["paused"], LATENCY_BOUND_MS);
    expect(pause.received).toMatchObject({ action: "pause", via: "live", orderId: missionId });
    expect(robot.commandsReceived).toEqual(["pause"]);
    expect(await missionRow(missionId)).toMatchObject({ status: "paused" });
    console.info(
      `[robot-bridge] realtime pause: received ${pause.receivedMs} ms, applied ${pause.appliedMs} ms`,
    );
    expect(pause.appliedMs).toBeLessThan(LATENCY_BOUND_MS);

    const resume = await commandAndMeasure(
      robot,
      missionId,
      "resume",
      ["running", "done"],
      LATENCY_BOUND_MS,
    );
    expect(resume.received).toMatchObject({ action: "resume", via: "live" });
    console.info(
      `[robot-bridge] realtime resume: received ${resume.receivedMs} ms, applied ${resume.appliedMs} ms`,
    );
    expect(resume.appliedMs).toBeLessThan(LATENCY_BOUND_MS);

    expect(await run).toEqual({ orderId: missionId, outcome: "done" });
    expect(robot.commandsReceived).toEqual(["pause", "resume"]);
    expect(await commandStatuses(missionId)).toEqual([
      { action: "pause", status: "ok", message: null },
      { action: "resume", status: "ok", message: null },
    ]);
    await robot.stop();
  });

  it("commands reach the robot without realtime", async () => {
    // No channel: commands arrive with robot_fetch_order only, after each
    // track chunk and, while the robot holds or is paused, every poll (the
    // agent's quiet-channel poll is 15 s; 1 s here keeps the test short).
    const robot = await newRobot({ live: false, pollIntervalMs: 1000 });
    expect(robot.channelStatus).toBeNull();
    const run = robot.runNextOrder({ pauseAfterPoints: 100 });
    await atPhase(robot, "waiting_order");
    const missionId = await dispatch();
    await atPhase(robot, "holding");

    const pause = await commandAndMeasure(robot, missionId, "pause", ["paused"], 15_000);
    expect(pause.received).toMatchObject({ action: "pause", via: "poll", orderId: missionId });
    console.info(
      `[robot-bridge] polled pause: received ${pause.receivedMs} ms, applied ${pause.appliedMs} ms`,
    );
    expect(pause.appliedMs).toBeLessThan(LATENCY_BOUND_MS);

    const resume = await commandAndMeasure(robot, missionId, "resume", ["running", "done"], 15_000);
    expect(resume.received).toMatchObject({ action: "resume", via: "poll" });
    console.info(
      `[robot-bridge] polled resume: received ${resume.receivedMs} ms, applied ${resume.appliedMs} ms`,
    );
    expect(resume.appliedMs).toBeLessThan(LATENCY_BOUND_MS);

    expect(await run).toEqual({ orderId: missionId, outcome: "done" });
    // No nudge: the order came with the next poll.
    expect(robot.orderLog).toEqual([{ orderId: missionId, via: "poll", at: expect.any(Number) }]);
    expect(robot.liveStatesSent).toBe(0);
    await robot.stop();
  });

  it("abort closes the order as aborted with its track", async () => {
    const robot = await newRobot();
    const run = robot.runNextOrder({ pauseAfterPoints: 100 });
    await atPhase(robot, "waiting_order");
    const missionId = await dispatch();
    await atPhase(robot, "holding");
    await command(missionId, "abort");
    expect(await run).toEqual({ orderId: missionId, outcome: "aborted" });
    // 100 points: chunk 0 (60) and chunk 1 (40).
    expect(await missionRow(missionId)).toEqual({
      status: "aborted",
      reason: null,
      last_chunk_seq: 1,
    });
    expect(await commandStatuses(missionId)).toEqual([
      { action: "abort", status: "ok", message: null },
    ]);
    await robot.stop();
  });

  it("a live command for a just-dispatched order is checked with the server and applied", async () => {
    // The robot has not fetched the order yet when the pause arrives live: it
    // asks robot_fetch_order before deciding, finds the order and keeps the
    // command (not rejected as not_current_order).
    const robot = await newRobot();
    const missionId = await dispatch();
    const actionId = await command(missionId, "pause");
    await waitFor("pause accepted", () => robot.commandLog.length > 0, LATENCY_BOUND_MS);
    // What is proven is the check with the server, not the path the command took.
    expect(robot.commandLog).toEqual([
      {
        actionId,
        orderId: missionId,
        action: "pause",
        via: expect.stringMatching(/^(live|poll)$/),
        at: expect.any(Number),
      },
    ]);
    // Not answered: still pending on the server a moment later.
    await new Promise((r) => setTimeout(r, 300));
    expect(await commandStatuses(missionId)).toEqual([
      { action: "pause", status: "pending", message: null },
    ]);
    expect(robot.answers).toEqual([]);

    const run = robot.runNextOrder();
    await atPhase(robot, "paused");
    expect(robot.progress.index).toBe(1);
    // The robot is paused before its state report reaches the server.
    await waitFor(
      "paused state on the server",
      async () => (await robotState())?.mission_state === "paused",
      LATENCY_BOUND_MS,
    );
    expect(await robotState()).toMatchObject({ mission_state: "paused", mission_id: missionId });
    await command(missionId, "resume");
    expect(await run).toEqual({ orderId: missionId, outcome: "done" });
    expect(await commandStatuses(missionId)).toEqual([
      { action: "pause", status: "ok", message: null },
      { action: "resume", status: "ok", message: null },
    ]);
    expect(robot.errors).toEqual([]);
    await robot.stop();
  });

  it("a command of another order is answered not_current_order and never applied", async () => {
    // A real stale command: a pause of an order the robot closed before
    // answering it (the server made it failed / order_closed). Replayed on
    // the channel during order A, it must not touch A.
    const staleOrder = await dispatch();
    const staleAction = await command(staleOrder, "pause");
    const raw = anonClient();
    check(
      await raw.auth.signInWithPassword({ email: ROBOT_EMAIL, password: PASSWORD }),
      "robot sign-in",
    );
    check(
      await raw.rpc("robot_finish_order", {
        p_result: {
          schema: "orchados.robot/1",
          robot_id: fx.robot_id,
          ts: new Date().toISOString(),
          order_id: staleOrder,
          outcome: "aborted",
          last_chunk_seq: -1,
          message: "",
        },
      }),
      "close stale order",
    );
    await raw.auth.signOut({ scope: "local" });
    const closed = [{ action: "pause", status: "failed", message: "order_closed" }];
    expect(await commandStatuses(staleOrder)).toEqual(closed);

    const robot = await newRobot();
    const run = robot.runNextOrder({ pauseAfterPoints: 100 });
    await atPhase(robot, "waiting_order");
    const missionId = await dispatch();
    await atPhase(robot, "holding");
    const progress = { ...robot.progress };
    const fetches = robot.fetches;

    // Replayed by the server's own path (realtime.send): only the server and
    // the robot itself may send on the channel.
    const replay = {
      schema: "orchados.robot/1",
      robot_id: fx.robot_id,
      ts: new Date().toISOString(),
      action_id: staleAction,
      order_id: staleOrder,
      action: "pause",
    };
    check(
      await testing.rpc("robot_broadcast", {
        p_robot_id: fx.robot_id,
        p_event: "instant_action",
        p_payload: replay,
      }),
      "replay",
    );
    await waitFor("the robot's answer", () => robot.answers.length > 0, LATENCY_BOUND_MS);
    expect(robot.answers).toEqual([
      { actionId: staleAction, orderId: staleOrder, ok: false, message: "not_current_order" },
    ]);
    // It asked the server first (the hold's own poll is 15 s away).
    expect(robot.fetches).toBeGreaterThan(fetches);
    expect(robot.errors).toEqual([]);
    // Order A untouched: still holding at the same point, no command taken.
    expect(robot.phase).toBe("holding");
    expect(robot.progress).toEqual(progress);
    expect(robot.commandsReceived).toEqual([]);
    expect(await robotState()).toMatchObject({ mission_state: "running", mission_id: missionId });
    // The server's record of the stale command is unchanged (a resolved
    // command takes no second answer).
    expect(await commandStatuses(staleOrder)).toEqual(closed);

    await command(missionId, "abort");
    expect(await run).toEqual({ orderId: missionId, outcome: "aborted" });
    await robot.stop();
  });

  it("staff listen on the robot channel but cannot broadcast a command to the robot", async () => {
    // A broadcast instant_action would bypass ops_robot_command, its command
    // row and the audit. Realtime authorizes sends at join (realtime.authorize
    // with the channel's insert policy): the robot only.
    const robot = await newRobot();
    const run = robot.runNextOrder({ pauseAfterPoints: 100 });
    await atPhase(robot, "waiting_order");
    const missionId = await dispatch();
    await atPhase(robot, "holding");
    const progress = { ...robot.progress };
    const field = await signIn("field");
    try {
      for (const staff of [ops, field]) {
        const joined = await joinRobotChannel(staff.client, fx.robot_id, {});
        // Listening is allowed.
        expect(joined.status).toBe("SUBSCRIBED");
        const actionId = crypto.randomUUID();
        await joined.channel.send({
          type: "broadcast",
          event: "instant_action",
          payload: {
            schema: "orchados.robot/1",
            robot_id: fx.robot_id,
            ts: new Date().toISOString(),
            action_id: actionId,
            order_id: missionId,
            action: "abort",
          },
        });
        await staff.client.removeChannel(joined.channel);
      }
      // Nothing reached the robot: no command taken, none answered, order A
      // still holding at the same point.
      await new Promise((r) => setTimeout(r, 2000));
      expect(robot.commandLog).toEqual([]);
      expect(robot.answers).toEqual([]);
      expect(robot.phase).toBe("holding");
      expect(robot.progress).toEqual(progress);
      expect(await commandStatuses(missionId)).toEqual([]);
    } finally {
      await field.client.removeAllChannels();
    }
    await command(missionId, "abort");
    expect(await run).toEqual({ orderId: missionId, outcome: "aborted" });
    await robot.stop();
  });

  it("owner sees coverage only after ops chooses to show it", async () => {
    // The newest coverage of the request's last done mission (the just-dispatched run).
    const { data: cov } = check(
      await ops.client.rpc("ops_service_coverage", { p_request_id: fx.request_id }),
      "coverage",
    );
    expect(cov).toHaveLength(1);
    const coverageId = cov![0].coverage_id!;
    expect(coverageId).toBeTruthy();

    const shown = () => owner.client.rpc("owner_service_coverage", { p_request_id: fx.request_id });
    expect(check(await shown(), "owner before").data).toEqual([]);

    // Proof photos are required to complete.
    for (const [phase, hash] of [
      ["before", "a1".repeat(32)],
      ["after", "b2".repeat(32)],
    ] as const) {
      check(
        await ops.client.rpc("ops_add_service_photo", {
          p_id: fx.request_id,
          p_phase: phase,
          p_content_hash: hash,
          p_byte_size: 1000,
          p_mime_type: "image/jpeg",
        }),
        `photo ${phase}`,
      );
    }
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });
    check(
      await ops.client.rpc("ops_complete_service_request", {
        p_id: fx.request_id,
        p_done_on: today,
        p_note: null as unknown as string,
        p_performer: "robot",
        p_owner_coverage_id: coverageId,
      }),
      "complete",
    );

    const { data: after } = check(
      await ops.client.rpc("ops_service_coverage", { p_request_id: fx.request_id }),
      "coverage after",
    );
    expect(after![0]).toMatchObject({ coverage_id: coverageId, shown_to_owner: true });

    const { data: rows } = check(await shown(), "owner after");
    expect(rows).toHaveLength(1);
    expect(rows![0].ratio).toBe(cov![0].ratio);
    expect(rows![0].covered_geojson).toMatchObject({ type: "MultiPolygon" });
    expect(rows![0].boundary_geojson).toMatchObject({ type: "Polygon" });
    // Never the robot, its track or its events.
    expect(Object.keys(rows![0]).sort()).toEqual(["boundary_geojson", "covered_geojson", "ratio"]);
  });
});
