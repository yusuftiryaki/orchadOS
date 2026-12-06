import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { addDays, todayIn } from "@/lib/operations/visits";
import type { Client } from "@/lib/supabase/types";
import { planOrg } from "../../../../supabase/functions/_shared/planner/handler.ts";
import { FAIR, RAINY, recordDryPast, recordRun } from "../forecast-fixture";
import { purgeForecast } from "../local-db";
import { PASSWORD, serviceClient } from "./fixtures";

// The fake fleet, end to end (design §5.6): one station, four MARABA-I robots
// speaking the robot RPCs, 30 plannable parcels and three that cannot be
// planned, synthetic forecasts; the planner (the Edge Function's code, against
// the local stack) runs every ten minutes of a moving clock over three days:
// nightly plans and commits, dispatch, robots refusing orders (busy: off for
// the day; charging, with and without ready_at: off until ready), a rainy day,
// and a multi-day job paused in the evening and resumed in the morning with
// the planner's reasons (planner_evening, planner_morning).
// The org works 07:00-19:00 (fleet_planner_org.work_end_hour 19, set by
// testing.seed_fleet_sim): the planner takes the org's own hours.
// The numbers (unplanned, past their last day, robot use, replanning time)
// are logged for the record.

const ROBOTS = 4;
const PARCELS = 30;
const SIM_ORG = "fe000000-0000-4000-8000-000000000001";
const CELL = { lat: 38.0, lon: 38.0 };

const env = inject("supabase");
// The testing schema is not in the generated types (they cover public only).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const testing = createClient<any, "testing">(env.url, env.serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
  db: { schema: "testing" },
});

interface Sim {
  org_id: string;
  robots: { id: string; user_id: string }[];
  requests: { id: string; parcel_id: string; kind: string; area_m2: number }[];
}

interface FakeUnit {
  id: string;
  client: SupabaseClient;
  // The open order this robot drives, with the sim minute its day's work ends.
  order: { id: string; requestId: string; until: number } | null;
  paused: boolean;
  // The next order is refused with this reason (and ready_at this many minutes on).
  refuseNext: { reason: string; readyInMin?: number } | null;
  refused: string[];
  // Every order taken and every command, at sim time.
  orders: { requestId: string; at: number }[];
  commands: { action: string; reason: string | null; at: number }[];
}

let admin: Client;
let sim: Sim;
// The multi-day request (beforeAll).
let big = "";
let clock = 0; // sim time, ms
const units: FakeUnit[] = [];
const authUsers: string[] = [];
let seq = Date.now() * 1000;
const metrics = {
  runs: 0,
  runMs: [] as number[],
  replanMs: null as number | null,
};

const today = todayIn(new Date());
// Sim days: D0 is tomorrow (real), work starts on D1.
const D0 = addDays(today, 1);
const local = (day: string, hhmm: string) => Date.parse(`${day}T${hhmm}:00+03:00`);

function check<T extends { error: unknown }>(result: T, what: string): T {
  if (result.error) throw new Error(`${what}: ${JSON.stringify(result.error)}`);
  return result;
}

const message = (robotId: string, body: Record<string, unknown>) => ({
  schema: "orchados.robot/1",
  robot_id: robotId,
  ts: new Date().toISOString(),
  ...body,
});

async function robotRpc(unit: FakeUnit, fn: string, args: Record<string, unknown> = {}) {
  const { data, error } = await unit.client.rpc(fn, args);
  if (error) throw new Error(`${unit.id} ${fn}: ${error.message} ${error.details ?? ""}`);
  return data as Record<string, unknown>;
}

async function report(unit: FakeUnit, state: string) {
  seq += 1;
  await robotRpc(unit, "robot_report_state", {
    p_state: message(unit.id, {
      order_id: unit.order?.id ?? null,
      seq,
      mission_state: state,
      progress: null,
      work: state === "running",
      position: null,
      battery: { soc: 0.9, supervisor: "ok" },
      skipped: 0,
      errors: [],
    }),
  });
}

// The day's planned end of a request's open assignment, as a sim time.
async function slotEnd(requestId: string, day: string): Promise<number> {
  const { data } = check(
    await admin
      .from("plan_assignment")
      .select("slots")
      .eq("service_request_id", requestId)
      .in("status", ["committed", "dispatched"])
      .maybeSingle(),
    "slot",
  );
  const slot = ((data?.slots ?? []) as { day: string; start: string; end: string }[]).find(
    (s) => s.day === day,
  );
  return slot ? Date.parse(slot.end) : clock + 60 * 60_000;
}

// One step of every robot: commands, new orders, work done, a state.
async function robotsAct(day: string) {
  for (const unit of units) {
    const fetched = await robotRpc(unit, "robot_fetch_order");
    const order = fetched.order as { order_id: string; mission: { area: string } } | null;
    for (const c of (fetched.commands ?? []) as {
      action_id: string;
      action: string;
      reason?: string;
    }[]) {
      unit.commands.push({ action: c.action, reason: c.reason ?? null, at: clock });
      await robotRpc(unit, "robot_ack_action", {
        p_result: message(unit.id, { action_id: c.action_id, ok: true, message: "" }),
      });
      if (c.action === "pause") {
        unit.paused = true;
        await report(unit, "paused");
      } else if (c.action === "resume") {
        unit.paused = false;
        if (unit.order) unit.order.until = await slotEnd(unit.order.requestId, day);
        await report(unit, "running");
      }
    }
    if (order && unit.order?.id !== order.order_id) {
      const { data: m } = check(
        await admin
          .from("robot_mission")
          .select("service_request_id")
          .eq("id", order.order_id)
          .single(),
        "mission",
      );
      if (unit.refuseNext) {
        // ready_at against the message's own ts (the server reads the difference).
        const { reason, readyInMin } = unit.refuseNext;
        const ack = message(unit.id, { order_id: order.order_id, accepted: false, reason });
        if (readyInMin !== undefined)
          Object.assign(ack, {
            ready_at: new Date(Date.parse(ack.ts) + readyInMin * 60_000).toISOString(),
          });
        await robotRpc(unit, "robot_ack_order", { p_ack: ack });
        unit.refused.push(m!.service_request_id!);
        unit.refuseNext = null;
        await report(unit, "idle");
        continue;
      }
      await robotRpc(unit, "robot_ack_order", {
        p_ack: message(unit.id, {
          order_id: order.order_id,
          accepted: true,
          work_width_m: 0.5,
          agent_version: "fleet-sim",
        }),
      });
      unit.order = {
        id: order.order_id,
        requestId: m!.service_request_id!,
        until: await slotEnd(m!.service_request_id!, day),
      };
      unit.orders.push({ requestId: m!.service_request_id!, at: clock });
      unit.paused = false;
    }
    if (unit.order && !unit.paused && clock >= unit.order.until) {
      // Done when this was the job's last day, else it waits for the evening pause.
      const { data: a } = check(
        await admin
          .from("plan_assignment")
          .select("slots")
          .eq("service_request_id", unit.order.requestId)
          .eq("status", "dispatched")
          .maybeSingle(),
        "assignment",
      );
      const slots = (a?.slots ?? []) as { day: string }[];
      if (slots.length === 0 || slots[slots.length - 1].day === day) {
        await report(unit, "done");
        await robotRpc(unit, "robot_finish_order", {
          p_result: message(unit.id, {
            order_id: unit.order.id,
            outcome: "done",
            last_chunk_seq: -1,
            message: "",
          }),
        });
        unit.order = null;
      }
    }
    await report(unit, unit.order ? (unit.paused ? "paused" : "running") : "idle");
  }
}

async function runPlanner(trigger: "tick" | "event") {
  const started = performance.now();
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
    SIM_ORG,
    trigger,
  );
  const ms = performance.now() - started;
  metrics.runs += 1;
  metrics.runMs.push(ms);
  for (const r of results) if (r.error) throw new Error(`planner: ${r.error}`);
  return { results, ms };
}

async function forecast(at: number, rainy = false) {
  await recordRun(CELL, { now: new Date(at).toISOString(), values: rainy ? RAINY : FAIR });
}

async function assignments() {
  const { data } = check(
    await admin
      .from("plan_assignment")
      .select(
        "id, service_request_id, robot_id, start_day, day_count, status, locked, slots, postponed_from",
      )
      .eq("org_id", SIM_ORG),
    "assignments",
  );
  return data ?? [];
}

async function latestWarnings() {
  const { data: run } = check(
    await admin
      .from("plan_run")
      .select("id, mode, result_summary")
      .eq("org_id", SIM_ORG)
      .eq("status", "done")
      .order("started_at", { ascending: false })
      .limit(1)
      .single(),
    "run",
  );
  const { data } = check(
    await admin
      .from("plan_warning")
      .select("code, service_request_id, robot_id, detail")
      .eq("run_id", run!.id),
    "warnings",
  );
  return { run: run!, warnings: data ?? [] };
}

async function notifications() {
  const { data } = check(
    await admin
      .from("notification")
      .select("template, ref_id, vars")
      .eq("org_id", SIM_ORG)
      .in("template", ["service_scheduled", "service_postponed"]),
    "notifications",
  );
  return data ?? [];
}

beforeAll(async () => {
  admin = serviceClient();
  for (let i = 1; i <= ROBOTS; i++) {
    const email = `fleet-sim-${i}@robots.orchados.invalid`;
    const { data: list } = await admin.auth.admin.listUsers({ perPage: 1000 });
    const stale = list?.users.find((u) => u.email === email);
    if (stale) {
      await testing.rpc("purge_fleet_sim");
      await admin.auth.admin.deleteUser(stale.id);
    }
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password: PASSWORD,
      email_confirm: true,
      app_metadata: { robot: true },
    });
    if (error) throw error;
    authUsers.push(data.user.id);
  }
  // Requests made 20 days before D0: the withdrawal period is over.
  const created = new Date(local(D0, "12:00") - 20 * 86_400_000).toISOString();
  const { data, error } = await testing.rpc("seed_fleet_sim", {
    p_robot_users: authUsers,
    p_parcels: PARCELS,
    p_created_at: created,
  });
  if (error) throw new Error(JSON.stringify(error));
  sim = data as Sim;
  for (const [i, r] of sim.robots.entries()) {
    const client = createClient(env.url, env.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error: e } = await client.auth.signInWithPassword({
      email: `fleet-sim-${i + 1}@robots.orchados.invalid`,
      password: PASSWORD,
    });
    if (e) throw e;
    units.push({
      id: r.id,
      client,
      order: null,
      paused: false,
      refuseNext: null,
      refused: [],
      orders: [],
      commands: [],
    });
  }
  // One job longer than a robot's day, first in line (the oldest of the
  // shortest window): it starts on day 1 and is paused every evening.
  big = sim.requests.find((r) => r.kind === "ok")!.id;
  check(
    await admin
      .from("service_request")
      .update({
        area_m2: 12_000,
        preferred_window: "asap",
        created_at: new Date(Date.parse(created) - 86_400_000).toISOString(),
      })
      .eq("id", big),
    "big job",
  );
  await recordDryPast(CELL, new Date(local(D0, "19:00")).toISOString());
}, 60_000);

afterAll(async () => {
  for (const unit of units) await unit.client.auth.signOut({ scope: "local" });
  await testing.rpc("purge_fleet_sim");
  for (const id of authUsers) await admin.auth.admin.deleteUser(id);
});

describe("fake fleet over three days", () => {
  it("plans the night before, commits tomorrow once and tells each owner once", async () => {
    clock = local(D0, "20:00");
    await forecast(clock);
    for (const u of units) await report(u, "idle");
    await runPlanner("tick");

    const rows = await assignments();
    const { run, warnings } = await latestWarnings();
    expect(run.mode).toBe("nightly");
    const plannable = sim.requests.filter((r) => r.kind === "ok").map((r) => r.id);
    const byRequest = new Map(rows.map((a) => [a.service_request_id, a]));
    // Every request is planned or on the list with its reason.
    for (const r of sim.requests) {
      const warned = warnings.some((w) => w.service_request_id === r.id);
      expect(byRequest.has(r.id) || warned, `${r.kind} ${r.id}`).toBe(true);
    }
    const codeOf = (kind: string) =>
      warnings.find((w) => w.service_request_id === sim.requests.find((r) => r.kind === kind)!.id)
        ?.code;
    expect(codeOf("far")).toBe("out_of_range");
    expect(codeOf("unapproved")).toBe("no_boundary");
    expect(codeOf("unpriced")).toBe("no_price");

    // Tomorrow's work is committed, the rest proposed; nothing is committed
    // beyond tomorrow and nothing on today.
    const d1 = addDays(D0, 1);
    const committed = rows.filter((a) => a.status === "committed");
    expect(committed.length).toBeGreaterThan(0);
    expect(committed.every((a) => a.start_day === d1)).toBe(true);
    expect(rows.every((a) => a.start_day >= d1)).toBe(true);
    expect(plannable.every((id) => byRequest.has(id))).toBe(true);

    const sent = await notifications();
    expect(sent.filter((n) => n.template === "service_scheduled")).toHaveLength(committed.length);
    const { data: scheduled } = check(
      await admin
        .from("service_request")
        .select("id, scheduled_date")
        .eq("org_id", SIM_ORG)
        .eq("status", "scheduled"),
      "scheduled",
    );
    expect(scheduled!.map((r) => r.id).sort()).toEqual(
      committed.map((a) => a.service_request_id).sort(),
    );

    // A second run the same evening changes nothing and tells nobody again.
    clock = local(D0, "20:10");
    await runPlanner("tick");
    expect((await latestWarnings()).run.mode).toBe("event");
    expect(await notifications()).toHaveLength(sent.length);
  }, 60_000);

  it("works through day 1: dispatch at 07:00, refusals replanned within one run", async () => {
    const d1 = addDays(D0, 1);
    clock = local(d1, "06:00");
    await forecast(clock);
    // The robot with the multi-day job works; the other three refuse their
    // first order: busy (off for the day), charging with ready_at in 60
    // minutes (off until 08:10) and charging without it, as an old agent
    // (off for the model's 90 minutes: until 08:30).
    const bigAssignment = (await assignments()).find(
      (a) => a.service_request_id === big && a.status === "committed",
    );
    expect(bigAssignment?.start_day, "the multi-day job starts on day 1").toBe(d1);
    expect(bigAssignment!.day_count).toBeGreaterThanOrEqual(3);
    const bigUnit = units.find((u) => u.id === bigAssignment!.robot_id)!;
    const [busyUnit, readyUnit, oldUnit] = units.filter((u) => u !== bigUnit);
    busyUnit.refuseNext = { reason: "busy" };
    readyUnit.refuseNext = { reason: "charging", readyInMin: 60 };
    oldUnit.refuseNext = { reason: "charging" };
    const refusedAt = local(d1, "07:00");
    const readyOf = new Map([
      [readyUnit, refusedAt + 70 * 60_000],
      [oldUnit, refusedAt + 90 * 60_000],
    ]);
    // A minute either way: the robots' messages and the run take real time.
    const near = (iso: unknown, at: number) =>
      typeof iso === "string" && Math.abs(Date.parse(iso) - at) <= 60_000;
    for (clock = local(d1, "07:00"); clock <= local(d1, "19:10"); clock += 10 * 60_000) {
      await runPlanner("tick");
      await robotsAct(d1);
      if (busyUnit.refused.length === 1 && metrics.replanMs === null) {
        expect(readyUnit.refused).toHaveLength(1);
        expect(oldUnit.refused).toHaveLength(1);
        // The refusals poke the planner; here the test is the trigger.
        const { ms } = await runPlanner("event");
        metrics.replanMs = ms;
        const refused = busyUnit.refused[0];
        const again = (await assignments()).find(
          (a) =>
            a.service_request_id === refused &&
            ["proposed", "committed", "dispatched"].includes(a.status),
        );
        expect(again, "the refused job is planned again").toBeTruthy();
        // Today on another robot (committed, nobody told), or a later day
        // (the owner hears "ertelendi" once).
        if (again!.start_day === d1) {
          expect(again!.robot_id).not.toBe(busyUnit.id);
          expect(again!.status).not.toBe("proposed");
        } else {
          expect(again!.postponed_from).toBe(d1);
        }
        // The robots' other jobs of the day move too; every postponed job is
        // told once and is off today.
        const notices = (await notifications()).filter((n) => n.template === "service_postponed");
        const open = (await assignments()).filter((a) =>
          ["proposed", "committed", "dispatched"].includes(a.status),
        );
        const numbers = new Map(
          (
            check(
              await admin.from("service_request").select("id, number").eq("org_id", SIM_ORG),
              "numbers",
            ).data ?? []
          ).map((r) => [r.number, r.id]),
        );
        const told = notices.map((n) => numbers.get((n.vars as { ref: string }).ref));
        expect(new Set(told).size).toBe(told.length);
        for (const id of told)
          expect(open.find((a) => a.service_request_id === id)?.start_day).not.toBe(d1);

        // The charging robots: why and until when, and nothing of theirs
        // today starts before that.
        const { warnings } = await latestWarnings();
        const rejected = (unit: FakeUnit) =>
          warnings.find((w) => w.code === "robot_rejected" && w.robot_id === unit.id)?.detail as
            Record<string, unknown> | undefined;
        expect(rejected(busyUnit)).toEqual({ why: "rejected" });
        for (const [unit, ready] of readyOf) {
          expect(rejected(unit)?.why).toBe("charging");
          expect(near(rejected(unit)?.ready_at, ready), `${String(rejected(unit)?.ready_at)}`).toBe(
            true,
          );
          for (const a of open.filter((x) => x.robot_id === unit.id)) {
            const slot = ((a.slots ?? []) as { day: string; start: string }[]).find(
              (x) => x.day === d1,
            );
            if (slot) expect(Date.parse(slot.start)).toBeGreaterThanOrEqual(ready - 60_000);
          }
        }
      }
    }
    const { data: missions } = check(
      await admin.from("robot_mission").select("status, robot_id").eq("org_id", SIM_ORG),
      "missions",
    );
    expect(missions!.length).toBeGreaterThan(0);
    expect(missions!.filter((m) => m.status === "done").length).toBeGreaterThan(0);
    // The robot that refused `busy` took no other work that day.
    expect(
      missions!.filter((m) => m.robot_id === busyUnit.id && m.status !== "rejected"),
    ).toHaveLength(0);
    // The charging ones took none before they were ready, and work again after.
    for (const [unit, ready] of readyOf)
      expect(unit.orders.filter((o) => o.at < ready - 60_000)).toEqual([]);
    expect([...readyOf.keys()].some((u) => u.orders.length > 0)).toBe(true);
    // The multi-day job was paused at the end of its day, with the planner's reason.
    expect(bigUnit.commands.filter((c) => c.action === "pause")).toEqual([
      { action: "pause", reason: "planner_evening", at: expect.any(Number) },
    ]);
    expect(bigUnit.paused).toBe(true);

    clock = local(d1, "20:00");
    await forecast(clock);
    await runPlanner("tick");
    expect((await latestWarnings()).run.mode).toBe("nightly");
  }, 240_000);

  it("never sends a robot out on an unsuitable day; the day's work is postponed and told", async () => {
    const d2 = addDays(D0, 2);
    const before = await notifications();
    const committedD2 = (await assignments()).filter(
      (a) => a.status === "committed" && a.start_day === d2,
    );
    expect(committedD2.length).toBeGreaterThan(0);
    // Rain all day from the morning run on.
    clock = local(d2, "06:00");
    await forecast(clock, true);
    const { count: missionsBefore } = await admin
      .from("robot_mission")
      .select("id", { count: "exact", head: true })
      .eq("org_id", SIM_ORG);
    for (clock = local(d2, "07:00"); clock <= local(d2, "08:00"); clock += 10 * 60_000) {
      await runPlanner("tick");
      await robotsAct(d2);
    }
    const { count: missionsAfter } = await admin
      .from("robot_mission")
      .select("id", { count: "exact", head: true })
      .eq("org_id", SIM_ORG);
    expect(missionsAfter).toBe(missionsBefore);
    const rows = await assignments();
    for (const a of committedD2) {
      const open = rows.find(
        (x) =>
          x.service_request_id === a.service_request_id &&
          ["proposed", "committed", "dispatched"].includes(x.status),
      );
      expect(open?.start_day ?? "unplanned").not.toBe(d2);
    }
    const postponed = (await notifications()).filter(
      (n) => n.template === "service_postponed" && (n.vars as { date?: string }).date === d2,
    );
    expect(postponed.length).toBe(committedD2.length);
    // One notice per told day, whatever runs follow.
    clock = local(d2, "08:10");
    await runPlanner("tick");
    expect((await notifications()).length).toBe(before.length + committedD2.length);
  }, 120_000);

  it("resumes the multi-day job on its next fair morning, with the planner's reason", async () => {
    const d3 = addDays(D0, 3);
    const bigUnit = units.find((u) => u.order?.requestId === big)!;
    expect(bigUnit, "the multi-day job is still open").toBeTruthy();
    // Day 2 rained: no resume then.
    expect(bigUnit.commands.filter((c) => c.action === "resume")).toEqual([]);
    // A fair day 3 on dry ground: day 2's rain (5 mm an hour) leaves it
    // muddy for a week, and the mud rule is not what this test is about.
    clock = local(d3, "06:00");
    await purgeForecast();
    await recordDryPast(CELL, new Date(clock).toISOString());
    await forecast(clock);
    for (clock = local(d3, "07:00"); clock <= local(d3, "07:30"); clock += 10 * 60_000) {
      await runPlanner("tick");
      await robotsAct(d3);
    }
    expect(bigUnit.commands.filter((c) => c.action === "resume")).toEqual([
      { action: "resume", reason: "planner_morning", at: expect.any(Number) },
    ]);
    expect(bigUnit.paused).toBe(false);
  }, 60_000);

  it("reports the fleet's numbers", async () => {
    const rows = await assignments();
    const { warnings } = await latestWarnings();
    const plannable = sim.requests.filter((r) => r.kind === "ok");
    const done = rows.filter((a) => a.status === "done");
    const unplanned = plannable.filter(
      (r) =>
        !rows.some(
          (a) =>
            a.service_request_id === r.id &&
            ["proposed", "committed", "dispatched", "done"].includes(a.status),
        ),
    );
    const missed = warnings.filter((w) => w.code === "deadline_missed").length;
    const busyMin = done.reduce(
      (sum, a) =>
        sum +
        ((a.slots ?? []) as { start: string; end: string }[]).reduce(
          (s, x) => s + (Date.parse(x.end) - Date.parse(x.start)) / 60_000,
          0,
        ),
      0,
    );
    const utilization = busyMin / (ROBOTS * 12 * 60);
    const avg = metrics.runMs.reduce((a, b) => a + b, 0) / metrics.runMs.length;
    console.info(
      JSON.stringify({
        fleet_sim: {
          robots: ROBOTS,
          parcels: PARCELS,
          runs: metrics.runs,
          unplanned: unplanned.length,
          deadline_missed: missed,
          done_day1: done.length,
          utilization_day1: Math.round(utilization * 100) / 100,
          replan_ms: Math.round(metrics.replanMs ?? -1),
          run_ms_avg: Math.round(avg),
          run_ms_max: Math.round(Math.max(...metrics.runMs)),
        },
      }),
    );
    expect(unplanned).toHaveLength(0);
    expect(metrics.replanMs).not.toBeNull();
    // Each request: one service_scheduled per told day at most.
    const sent = await notifications();
    const perRef = new Map<string, number>();
    for (const n of sent) {
      const key = `${n.template}|${(n.vars as { ref: string }).ref}|${(n.vars as { date?: string }).date ?? ""}`;
      perRef.set(key, (perRef.get(key) ?? 0) + 1);
    }
    expect([...perRef.values()].every((n) => n === 1)).toBe(true);
  });
});
