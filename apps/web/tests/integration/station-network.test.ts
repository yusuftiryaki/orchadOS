import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { addDays, todayIn } from "@/lib/operations/visits";
import {
  ORDER_SITE_MAX_SPREAD_M,
  ROUTE_MAX_STEP_M,
  distanceM,
  parseRobotOrder,
  type RobotOrder,
} from "@/lib/robots/protocol";
import type { Database } from "@/lib/database.types";
import type { Client } from "@/lib/supabase/types";
import { plan } from "../../../../supabase/functions/_shared/planner/engine.ts";
import {
  multiServiceInputs,
  planOrg,
  verdictsFrom,
} from "../../../../supabase/functions/_shared/planner/handler.ts";
import type { PlannerInput } from "../../../../supabase/functions/_shared/planner/types.ts";
import { FAIR, recordDryPast, recordRun } from "../forecast-fixture";
import { FakeRobot } from "../support/fake-robot";
import { PASSWORD, serviceClient } from "./fixtures";

// Station network, end to end on the local stack (spec
// 2026-12-05-istasyon-agi-design.md §11 "Entegrasyon"): an org with the
// switch on (supabase/testing/network.sql: home H, N, one parcel between,
// approved paths), the planner (the Edge Function's code) on a moving clock,
// and a fake robot that runs transit orders (tests/support/fake-robot.ts):
// plan -> legs -> the transit order (site station + route) -> the robot walks
// and reaches the entry -> the job goes out with order.dock -> done -> the
// trip back docks at a station (state.dock) -> the station is the robot's
// current station. Every order is checked with the protocol's parseRobotOrder.

const env = inject("supabase");
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const testing = createClient<any, "testing">(env.url, env.serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
  db: { schema: "testing" },
});

interface Sim {
  org_id: string;
  robot_id: string;
  request_id: string;
  home_station_id: string;
  north_station_id: string;
  entry_node_id: string;
  home: { lat: number; lon: number };
  cell: { lat: number; lon: number };
}

const EMAIL = "network-sim-1@robots.orchados.invalid";
const today = todayIn(new Date());
const D0 = addDays(today, 1);
const D1 = addDays(D0, 1);
const local = (day: string, hhmm: string) => Date.parse(`${day}T${hhmm}:00+03:00`);

let admin: Client;
let sim: Sim;
let robot: FakeRobot;
let authUser = "";
let clock = 0;

function check<T extends { error: unknown }>(result: T, what: string): T {
  if (result.error) throw new Error(`${what}: ${JSON.stringify(result.error)}`);
  return result;
}

async function runPlanner() {
  const results = await planOrg(
    {
      env: {
        SUPABASE_URL: env.url,
        SUPABASE_SERVICE_ROLE_KEY: env.serviceRoleKey,
        ORCHADOS_CRON_SECRET: "test",
      },
      now: () => new Date(clock),
      log: () => undefined,
      // The whole working day, without workability-v3's hour slots: this
      // suite pins its package's dispatch rules at fixed hours (07:00
      // dispatch, an evening job); the slotted path (planner-v2.1 /
      // planner-v3.1) runs in fleet-sim.test.ts and fleet-sim-network.test.ts.
      slots: null,
    },
    sim.org_id,
    "tick",
  );
  for (const r of results) if (r.error) throw new Error(`planner: ${r.error}`);
  return results;
}

async function openMission() {
  const { data } = check(
    await admin
      .from("robot_mission")
      .select("id, kind, plan_leg_id, status, site, mission, dock, service_request_id")
      .eq("robot_id", sim.robot_id)
      .in("status", ["dispatched", "accepted", "running", "paused"])
      .maybeSingle(),
    "open mission",
  );
  return data;
}

// The order the robot fetches, through the robot's own RPC message builder.
async function orderOf(missionId: string): Promise<RobotOrder> {
  const { data } = check(
    await admin
      .from("robot_mission")
      .select("id, robot_id, order_update, site, mission, dock, dispatched_at")
      .eq("id", missionId)
      .single(),
    "mission",
  );
  const message = {
    schema: "orchados.robot/1",
    robot_id: data!.robot_id,
    ts: new Date().toISOString(),
    order_id: data!.id,
    order_update: data!.order_update,
    issued_at: data!.dispatched_at,
    site: data!.site,
    mission: data!.mission,
    ...(data!.dock ? { dock: data!.dock } : {}),
  };
  const order = parseRobotOrder(message);
  expect(order, JSON.stringify(message).slice(0, 400)).not.toBeNull();
  return order!;
}

function checkRoutes(order: RobotOrder) {
  for (const r of order.site.routes)
    for (let i = 1; i < r.points.length; i++)
      expect(distanceM(r.points[i - 1], r.points[i])).toBeLessThanOrEqual(ROUTE_MAX_STEP_M + 0.01);
  const first = order.site.routes[0]?.points[0];
  if (first)
    for (const r of order.site.routes)
      for (const p of r.points) expect(distanceM(first, p)).toBeLessThan(ORDER_SITE_MAX_SPREAD_M);
}

async function legs() {
  const { data } = check(
    await admin
      .from("plan_leg")
      .select("seq, kind, status, station_id, mission_id")
      .eq("robot_id", sim.robot_id)
      .eq("day", D1)
      .order("seq"),
    "legs",
  );
  return data ?? [];
}

const dockName = (stationId: string) => `ST-${stationId.slice(0, 8)}`;

beforeAll(async () => {
  admin = serviceClient();
  const { data: list } = await admin.auth.admin.listUsers({ perPage: 1000 });
  const stale = list?.users.find((u) => u.email === EMAIL);
  if (stale) {
    await testing.rpc("purge_station_network_sim");
    await admin.auth.admin.deleteUser(stale.id);
  }
  const { data, error } = await admin.auth.admin.createUser({
    email: EMAIL,
    password: PASSWORD,
    email_confirm: true,
    app_metadata: { robot: true },
  });
  if (error) throw error;
  authUser = data.user.id;
  const created = new Date(local(D0, "12:00") - 20 * 86_400_000).toISOString();
  const seeded = await testing.rpc("seed_station_network_sim", {
    p_robot_user: authUser,
    p_created_at: created,
  });
  if (seeded.error) throw new Error(JSON.stringify(seeded.error));
  sim = seeded.data as Sim;
  robot = new FakeRobot({
    email: EMAIL,
    password: PASSWORD,
    robotId: sim.robot_id,
    live: false,
    pollIntervalMs: 200,
    transit: { dock: dockName(sim.home_station_id), at: sim.home },
  });
  await robot.start();
  await robot.reportIdle();
  await recordDryPast(sim.cell, new Date(local(D0, "19:00")).toISOString());
}, 60_000);

afterAll(async () => {
  await robot?.stop();
  await testing.rpc("purge_station_network_sim");
  if (authUser) await admin.auth.admin.deleteUser(authUser);
});

describe("station network: plan, legs, transit order, docking, next leg", () => {
  it("docked at home: the robot's current station", async () => {
    const { data } = check(
      await admin.from("robot").select("current_station_id").eq("id", sim.robot_id).single(),
      "robot",
    );
    expect(data!.current_station_id).toBe(sim.home_station_id);
  });

  it("plans the night before with legs and records planner-v3", async () => {
    clock = local(D0, "20:00");
    await recordRun(sim.cell, { now: new Date(clock).toISOString(), values: FAIR });
    await runPlanner();
    const { data: run } = check(
      await admin
        .from("plan_run")
        .select("method_version, result_summary")
        .eq("org_id", sim.org_id)
        .eq("status", "done")
        .order("started_at", { ascending: false })
        .limit(1)
        .single(),
      "run",
    );
    expect(run!.method_version).toBe("planner-v3");
    const { data: a } = check(
      await admin
        .from("plan_assignment")
        .select("status, start_day, reason")
        .eq("service_request_id", sim.request_id)
        .in("status", ["proposed", "committed", "dispatched"])
        .single(),
      "assignment",
    );
    expect(a!.status).toBe("committed");
    expect(a!.start_day).toBe(D1);
    const path = (a!.reason as { path?: Record<string, unknown> }).path!;
    expect(path.dock_station_id).toBeTruthy();
    expect(Array.isArray(path.dock_edge_ids)).toBe(true);
    const kinds = (await legs()).map((l) => `${l.kind}:${l.status}`);
    expect(kinds[0]).toBe("transit:committed");
    expect(kinds).toContain("work:committed");
    expect(kinds.at(-1)).toBe("night:committed");
  }, 60_000);

  it("morning: the job's transit leg goes first, with its station and route", async () => {
    clock = local(D1, "07:00");
    await recordRun(sim.cell, { now: new Date(clock).toISOString(), values: FAIR });
    await robot.reportIdle();
    await runPlanner();
    const m = await openMission();
    expect(m?.kind).toBe("transit");
    expect(m?.plan_leg_id).toBeTruthy();
    const order = await orderOf(m!.id);
    expect(order.mission.type).toBe("transit");
    expect(order.site.stations.map((s) => s.name)).toContain(dockName(sim.home_station_id));
    expect(order.site.routes).toHaveLength(1);
    checkRoutes(order);
    // To the parcel's entry: no docking.
    expect(order.mission.type === "transit" && order.mission.dock).toBe(false);
    const { data: a } = check(
      await admin
        .from("plan_assignment")
        .select("status")
        .eq("service_request_id", sim.request_id)
        .in("status", ["proposed", "committed", "dispatched"])
        .single(),
      "assignment",
    );
    expect(a!.status).toBe("committed");
  }, 60_000);

  it("the robot walks to the entry; the planner sends the job with order.dock", async () => {
    const { outcome } = await robot.runNextOrder({ timeoutMs: 10_000 });
    expect(outcome).toBe("done");
    expect((await legs())[0].status).toBe("done");
    expect(await openMission()).toBeNull();

    clock = local(D1, "07:15");
    await runPlanner();
    const m = await openMission();
    expect(m?.kind).toBe("service");
    expect(m?.service_request_id).toBe(sim.request_id);
    const order = await orderOf(m!.id);
    expect(order.mission.type).toBe("coverage");
    expect(order.dock).not.toBeNull();
    expect(order.site.stations.map((s) => s.name)).toContain(order.dock!.station);
    checkRoutes(order);
    const work = (await legs()).filter((l) => l.kind === "work");
    expect(work.every((l) => l.status === "dispatched" && l.mission_id === m!.id)).toBe(true);
  }, 60_000);

  it("the job is done: the trip to the night station goes at once and docks", async () => {
    const { outcome } = await robot.runNextOrder({ timeoutMs: 10_000 });
    expect(outcome).toBe("done");
    const m = await openMission();
    expect(m?.kind).toBe("transit");
    const order = await orderOf(m!.id);
    expect(order.mission.type === "transit" && order.mission.dock).toBe(true);
    expect(order.dock).not.toBeNull();
    // From the parcel's entry: the robot finds the route's start in the area.
    expect(order.mission.type === "transit" && order.mission.area).toBeTruthy();
    checkRoutes(order);

    // A run claimed before the robot docks (review item 3): its legs come
    // from an old anchor; the apply leaves them and asks for a rerun.
    clock = local(D1, "08:30");
    const claimed = await admin.rpc("fleet_planner_claim", {
      p_org_id: sim.org_id,
      p_trigger: "tick",
      p_now: new Date(clock).toISOString(),
    });
    if (claimed.error) throw claimed.error;
    const claim = claimed.data as unknown as {
      run_id: string;
      input: Omit<PlannerInput, "verdicts">;
      forecast: Parameters<typeof verdictsFrom>[0];
    };

    const { outcome: back } = await robot.runNextOrder({ timeoutMs: 10_000 });
    expect(back).toBe("done");

    const output = plan({
      ...claim.input,
      verdicts: verdictsFrom(claim.forecast, claim.input.now),
      ...multiServiceInputs(claim.input, claim.forecast),
    });
    const applied = await admin.rpc("fleet_planner_apply", {
      p_run_id: claim.run_id,
      p_result:
        output as unknown as Database["public"]["Functions"]["fleet_planner_apply"]["Args"]["p_result"],
    });
    if (applied.error) throw applied.error;
    expect((applied.data as { rerun: boolean }).rerun).toBe(true);
    const { count } = await admin
      .from("plan_leg")
      .select("id", { count: "exact", head: true })
      .eq("run_id", claim.run_id)
      .eq("robot_id", sim.robot_id);
    expect(count).toBe(0);
    expect(robot.dockedAt).toBe(order.dock!.station);
    const all = await legs();
    expect(all.at(-1)).toMatchObject({ kind: "night", status: "done" });
    const { data: rb } = check(
      await admin.from("robot").select("current_station_id").eq("id", sim.robot_id).single(),
      "robot",
    );
    expect(dockName(rb!.current_station_id!)).toBe(order.dock!.station);
  }, 60_000);

  it("a transit refused for charging waits: no failure, no resend loop", async () => {
    // An approved relocation to the other station walks the next day.
    const { data: rb } = check(
      await admin.from("robot").select("home_station_id").eq("id", sim.robot_id).single(),
      "robot",
    );
    const to =
      rb!.home_station_id === sim.home_station_id ? sim.north_station_id : sim.home_station_id;
    const { data: rel } = check(
      await admin
        .from("robot_relocation")
        .insert({
          org_id: sim.org_id,
          robot_id: sim.robot_id,
          from_station_id: rb!.home_station_id,
          to_station_id: to,
          origin: "ops",
          mode: "self",
          status: "approved",
          decided_at: new Date().toISOString(),
        })
        .select("id")
        .single(),
      "relocation",
    );
    clock = local(D1, "20:00");
    await recordRun(sim.cell, { now: new Date(clock).toISOString(), values: FAIR });
    await robot.reportIdle();
    await runPlanner();
    const D2 = addDays(D1, 1);
    const { data: r1 } = check(
      await admin.from("robot_relocation").select("planned_day").eq("id", rel!.id).single(),
      "relocation day",
    );
    expect(r1!.planned_day).toBe(D2);

    clock = local(D2, "07:00");
    await recordRun(sim.cell, { now: new Date(clock).toISOString(), values: FAIR });
    await robot.reportIdle();
    await runPlanner();
    const m = await openMission();
    expect(m?.kind).toBe("transit");
    const { outcome } = await robot.runNextOrder({ timeoutMs: 10_000, refuse: "charging" });
    expect(outcome).toBe("rejected");

    const { data: leg } = check(
      await admin.from("plan_leg").select("status, mission_id").eq("id", m!.plan_leg_id!).single(),
      "leg",
    );
    expect(leg).toEqual({ status: "committed", mission_id: null });
    const { data: after } = check(
      await admin.from("robot").select("transit_failed_at").eq("id", sim.robot_id).single(),
      "robot",
    );
    expect(after!.transit_failed_at).toBeNull();
    const { data: r2 } = check(
      await admin.from("robot_relocation").select("status").eq("id", rel!.id).single(),
      "relocation",
    );
    expect(r2!.status).toBe("approved");
    // The planner runs again at once: the robot is backed off, nothing goes.
    clock = local(D2, "07:02");
    await robot.reportIdle();
    await runPlanner();
    await runPlanner();
    expect(await openMission()).toBeNull();
  }, 60_000);
});
