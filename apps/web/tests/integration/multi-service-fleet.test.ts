import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { addDays, todayIn } from "@/lib/operations/visits";
import type { Client } from "@/lib/supabase/types";
import { planOrg } from "../../../../supabase/functions/_shared/planner/handler.ts";
import { FAIR, recordDryPast, recordRun } from "../forecast-fixture";
import { FleetUnit, remoteAllowed } from "../support/fake-fleet";
import { PASSWORD, serviceClient } from "./fixtures";

// The multi-service fake fleet, end to end (multi-service design §5.9): one
// station with chemical storage, a mower, a sprayer, a tiller and a carrier
// (simulated models, attachments mounted), requests of every work mode; the
// planner (the Edge Function's code against the local stack) runs every ten
// minutes of a moving clock: the nightly plan, then a working day. Checked:
// a spraying without a prescription is never committed, the pre-harvest
// interval keeps a spraying off the rental's days, the sprayer waits for its
// tanks, every work mode ends done, the carrier's remote works only inside
// the window, the application and rental records.

const SIM_ORG = "fe100000-0000-4000-8000-000000000001";
const CELL = { lat: 37.5, lon: 37.5 };
const KINDS = ["mower", "sprayer", "tiller", "carrier"] as const;

const env = inject("supabase");
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const testing = createClient<any, "testing">(env.url, env.serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
  db: { schema: "testing" },
});

interface Sim {
  robots: { id: string; user_id: string; kind: (typeof KINDS)[number] }[];
  requests: Record<string, { id: string; parcel_id: string }>;
}

let admin: Client;
let sim: Sim;
let clock = 0;
const units = new Map<string, FleetUnit>();
const clients: SupabaseClient[] = [];
const authUsers: string[] = [];
const metrics = { runs: 0, runMs: [] as number[] };

const today = todayIn(new Date());
const D0 = addDays(today, 1);
const D1 = addDays(D0, 1);
const local = (day: string, hhmm: string) => Date.parse(`${day}T${hhmm}:00+03:00`);

function check<T extends { error: unknown }>(result: T, what: string): T {
  if (result.error) throw new Error(`${what}: ${JSON.stringify(result.error)}`);
  return result;
}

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
  const slot = ((data?.slots ?? []) as { day: string; end: string }[]).find((s) => s.day === day);
  return slot ? Date.parse(slot.end) : clock + 60 * 60_000;
}

async function requestOf(orderId: string): Promise<string> {
  const { data } = check(
    await admin.from("robot_mission").select("service_request_id").eq("id", orderId).single(),
    "mission",
  );
  return data!.service_request_id!;
}

async function runPlanner(trigger: "tick" | "event" = "tick") {
  const started = performance.now();
  const results = await planOrg(
    {
      env: {
        SUPABASE_URL: env.url,
        SUPABASE_SERVICE_ROLE_KEY: env.serviceRoleKey,
        ORCHADOS_CRON_SECRET: "t",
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
  metrics.runs += 1;
  metrics.runMs.push(performance.now() - started);
  for (const r of results) if (r.error) throw new Error(`planner: ${r.error}`);
}

async function open() {
  const { data } = check(
    await admin
      .from("plan_assignment")
      .select("service_request_id, robot_id, start_day, status, slots")
      .eq("org_id", SIM_ORG)
      .in("status", ["proposed", "committed", "dispatched", "done"]),
    "assignments",
  );
  return new Map((data ?? []).map((a) => [a.service_request_id, a]));
}

async function warnings() {
  const { data: run } = check(
    await admin
      .from("plan_run")
      .select("id")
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
      .select("code, service_request_id, robot_id")
      .eq("run_id", run!.id),
    "warnings",
  );
  return data ?? [];
}

const robotOf = (kind: (typeof KINDS)[number]) => sim.robots.find((r) => r.kind === kind)!.id;

beforeAll(async () => {
  admin = serviceClient();
  const { data: list } = await admin.auth.admin.listUsers({ perPage: 1000 });
  for (const kind of KINDS) {
    const email = `multi-sim-${kind}@robots.orchados.invalid`;
    const stale = list?.users.find((u) => u.email === email);
    if (stale) {
      await testing.rpc("purge_multi_service_sim");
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
  const created = new Date(local(D0, "12:00") - 20 * 86_400_000).toISOString();
  const { data, error } = await testing.rpc("seed_multi_service_sim", {
    p_robot_users: authUsers,
    p_created_at: created,
    p_rental_day: D1,
  });
  if (error) throw new Error(JSON.stringify(error));
  sim = data as Sim;
  for (const r of sim.robots) {
    const client = createClient(env.url, env.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    check(
      await client.auth.signInWithPassword({
        email: `multi-sim-${r.kind}@robots.orchados.invalid`,
        password: PASSWORD,
      }),
      "sign in",
    );
    clients.push(client);
    units.set(r.kind, new FleetUnit(r.id, client, slotEnd, requestOf));
  }
  await recordDryPast(CELL, new Date(local(D0, "19:00")).toISOString());
}, 60_000);

afterAll(async () => {
  for (const c of clients) await c.auth.signOut({ scope: "local" });
  await testing.rpc("purge_multi_service_sim");
  for (const id of authUsers) await admin.auth.admin.deleteUser(id);
});

describe("multi-service fake fleet", () => {
  it("the nightly plan: every work mode, the prescription rule, the pre-harvest interval", async () => {
    clock = local(D0, "20:00");
    await recordRun(CELL, { now: new Date(clock).toISOString(), values: FAIR });
    for (const u of units.values()) await u.report("idle");
    await runPlanner();

    const rows = await open();
    const req = sim.requests;
    const committedOn = (k: string) => {
      const a = rows.get(req[k].id);
      return a?.status === "committed" ? a.start_day : null;
    };
    // Mowing, spraying, tillage and the rental are committed for D1, each on
    // the robot that can do it.
    expect(committedOn("mow")).toBe(D1);
    expect(committedOn("spray")).toBe(D1);
    expect(committedOn("till")).toBe(D1);
    expect(committedOn("rent")).toBe(D1);
    expect(rows.get(req.spray.id)!.robot_id).toBe(robotOf("sprayer"));
    expect(rows.get(req.till.id)!.robot_id).toBe(robotOf("tiller"));
    expect(rows.get(req.rent.id)!.robot_id).toBe(robotOf("carrier"));
    // The rental's robot leaves before the window to be at the entry.
    const rentSlot = (rows.get(req.rent.id)!.slots as { start: string; end: string }[])[0];
    expect(Date.parse(rentSlot.start)).toBeLessThan(local(D1, "10:00"));
    expect(Date.parse(rentSlot.end)).toBeGreaterThan(local(D1, "13:00"));

    // A spraying without a prescription is proposed, never committed.
    const norx = rows.get(req.spray_norx.id);
    expect(norx?.status).toBe("proposed");
    const w = await warnings();
    expect(w).toContainEqual(
      expect.objectContaining({ code: "no_prescription", service_request_id: req.spray_norx.id }),
    );
    // The spraying on the rental's parcel stays off it (14-day interval).
    const phi = rows.get(req.spray_phi.id);
    expect(phi?.start_day && phi.start_day > D1).toBe(true);

    // The owner hears each committed job once, by the service's name.
    const { data: notes } = check(
      await admin
        .from("notification")
        .select("template, vars")
        .eq("org_id", SIM_ORG)
        .eq("template", "service_scheduled"),
      "notices",
    );
    expect((notes ?? []).map((n) => (n.vars as { service?: string }).service).sort()).toEqual(
      ["ağaç dibi toprak işleme", "hasat yardımcısı", "ilaçlama", "ot biçme"].sort(),
    );
  }, 60_000);

  it("works through D1: the sprayer waits for its tanks, every job ends done, the remote obeys the window", async () => {
    clock = local(D1, "06:00");
    await recordRun(CELL, { now: new Date(clock).toISOString(), values: FAIR });
    // 07:00: no tanks prepared yet, so the sprayer stays home.
    clock = local(D1, "07:00");
    await runPlanner();
    for (const u of units.values()) await u.act(clock, D1);
    expect(await warnings()).toContainEqual(
      expect.objectContaining({ code: "prep_missing", service_request_id: sim.requests.spray.id }),
    );
    const { count: sprayMissions } = await admin
      .from("robot_mission")
      .select("id", { count: "exact", head: true })
      .eq("service_request_id", sim.requests.spray.id);
    expect(sprayMissions).toBe(0);

    // The station staff prepare the day's tanks (the plan's two tanks).
    const { data: tanks } = await testing.rpc("prepare_spray_tanks", {
      p_request_id: sim.requests.spray.id,
      p_robot_id: robotOf("sprayer"),
      p_day: D1,
    });
    expect(tanks).toBe(2);

    // Before the rental has an order, the remote does nothing.
    expect(units.get("carrier")!.tryRemote(local(D1, "09:00"))).toBe(false);

    for (clock = local(D1, "07:10"); clock <= local(D1, "19:10"); clock += 10 * 60_000) {
      await runPlanner();
      for (const u of units.values()) await u.act(clock, D1);
    }

    const { data: missions } = check(
      await admin
        .from("robot_mission")
        .select("status, mission, service_request_id")
        .eq("org_id", SIM_ORG),
      "missions",
    );
    const doneTypes = new Set(
      (missions ?? [])
        .filter((m) => m.status === "done")
        .map((m) => (m.mission as { type: string }).type),
    );
    expect([...doneTypes].sort()).toEqual(["coverage", "per_tree", "rental"]);
    // Nothing went out for the spraying without a prescription.
    expect((missions ?? []).some((m) => m.service_request_id === sim.requests.spray_norx.id)).toBe(
      false,
    );

    // The remote: refused before and after the window, accepted inside it.
    const carrier = units.get("carrier")!;
    const log = carrier.remoteLog;
    expect(log.length).toBeGreaterThan(0);
    for (const a of log)
      expect(a.accepted).toBe(
        a.at >= local(D1, "10:00") && a.at < local(D1, "13:00") && a.accepted,
      );
    expect(log.some((a) => a.accepted)).toBe(true);
    expect(log.some((a) => !a.accepted && a.at >= local(D1, "13:00"))).toBe(true);
    expect(carrier.tryRemote(local(D1, "13:30"))).toBe(false);
    expect(remoteAllowed(null, local(D1, "11:00"))).toBe(false);

    // The sprayer refilled once (two tanks); the application record.
    expect(units.get("sprayer")!.refills).toBe(1);
    const { data: app } = check(
      await admin
        .from("spray_application")
        .select("product_qty, product_unit, phi_days, robot_id")
        .eq("service_request_id", sim.requests.spray.id)
        .single(),
      "application",
    );
    expect(app).toMatchObject({ product_unit: "ml", phi_days: 14, robot_id: robotOf("sprayer") });
    expect(Number(app!.product_qty)).toBeCloseTo(120, 2);
    const { data: prep } = check(
      await admin
        .from("spray_preparation")
        .select("status")
        .eq("service_request_id", sim.requests.spray.id),
      "prep",
    );
    expect((prep ?? []).every((p) => p.status === "used")).toBe(true);

    // Records the owner sees.
    const owner = createClient(env.url, env.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    check(
      await owner.auth.signInWithPassword({ email: "owner@example.com", password: "orchados-dev" }),
      "owner",
    );
    const record = async (k: string) => {
      const { data, error } = await owner.rpc("service_job_record", {
        p_request_id: sim.requests[k].id,
      });
      if (error) throw new Error(error.message);
      return data as Record<string, Record<string, unknown>>;
    };
    expect((await record("till")).trees).toMatchObject({ total: 8, done: 7 });
    expect((await record("rent")).rental).toMatchObject({ distance_m: 1800, stops: 3 });
    expect((await record("spray")).application).toMatchObject({
      registration_no: expect.stringMatching(/^SIM-/),
    });
    await owner.auth.signOut({ scope: "local" });

    const avg = metrics.runMs.reduce((a, b) => a + b, 0) / metrics.runMs.length;
    console.info(
      JSON.stringify({
        multi_service_sim: {
          robots: 4,
          requests: Object.keys(sim.requests).length,
          runs: metrics.runs,
          done_missions: (missions ?? []).filter((m) => m.status === "done").length,
          remote_minutes:
            (carrier.finished[0]?.result as { remote_min?: number })?.remote_min ?? null,
          refills: units.get("sprayer")!.refills,
          run_ms_avg: Math.round(avg),
          run_ms_max: Math.round(Math.max(...metrics.runMs)),
        },
      }),
    );
  }, 240_000);
});
