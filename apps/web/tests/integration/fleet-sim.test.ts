import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { addDays, todayIn } from "@/lib/operations/visits";
import { formatReport, SIM_ORG_ID } from "@/lib/fleet-sim/config";
import type { Client } from "@/lib/supabase/types";
import { planOrg } from "../../../../supabase/functions/_shared/planner/handler.ts";
import { loadSim, psql, runSim, simReport } from "../../scripts/fleet-sim/sim.ts";
import { FAIR, recordDryPast, recordRun } from "../forecast-fixture";
import { serviceClient } from "./fixtures";

// The fleet sim CLI's loader and runner (scripts/fleet-sim, design
// 2026-12-03-robot-aksam-donus-design.md §3) against the local stack: load the
// "Filo sim" org twice, plan tonight and tomorrow morning with the planner's
// own code (the hosted project runs it from pg_cron; here the test is the
// clock), then the fake robots of `fleet-sim run --fast` take the dispatched
// orders and drive them to done over the public robot RPCs.

const env = inject("supabase");
const DB_URL =
  process.env.FLEET_SIM_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const CELL = { lat: 37.2, lon: 37.6 };
const SIM_USERS = [
  "f5000000-0000-4000-8000-000000000501",
  ...[11, 12, 13, 14].map((n) => `f5000000-0000-4000-8000-0000000005${n}`),
];
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const testing = createClient<any, "testing">(env.url, env.serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
  db: { schema: "testing" },
});

let admin: Client;
const today = todayIn(new Date());
const local = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+03:00`);

async function purge() {
  const { error } = await testing.rpc("purge_org", { p_org_id: SIM_ORG_ID });
  if (error) throw new Error(JSON.stringify(error));
  for (const id of SIM_USERS) await admin.auth.admin.deleteUser(id).catch(() => undefined);
  await psql(
    DB_URL,
    // Insert-only tables: deleted with triggers off, as testing.purge_fleet_sim does.
    `begin; set local session_replication_role = replica;
     delete from private.weather_forecast
       where source = 'synthetic' and grid_lat = ${CELL.lat} and grid_lon = ${CELL.lon};
     delete from private.weather_forecast_fetch
       where source = 'synthetic' and grid_lat = ${CELL.lat} and grid_lon = ${CELL.lon};
     commit;`,
  );
}

async function otherOrgCounts() {
  return psql(
    DB_URL,
    `select (select count(*) from public.service_request where org_id <> '${SIM_ORG_ID}') || ',' ||
       (select count(*) from public.robot where org_id <> '${SIM_ORG_ID}') || ',' ||
       (select count(*) from public.parcel where org_id <> '${SIM_ORG_ID}') || ',' ||
       (select count(*) from public.fleet_planner_org
         where org_id <> '${SIM_ORG_ID}' and fleet_planner_enabled);`,
  );
}

function plan(now: Date) {
  return planOrg(
    {
      env: {
        SUPABASE_URL: env.url,
        SUPABASE_SERVICE_ROLE_KEY: env.serviceRoleKey,
        ORCHADOS_CRON_SECRET: "test",
      },
      now: () => now,
      log: () => undefined,
    },
    SIM_ORG_ID,
    "tick",
  );
}

beforeAll(async () => {
  admin = serviceClient();
  await purge();
});

afterAll(async () => {
  await purge();
});

describe("fleet-sim", () => {
  it("loads the sim org, again without duplicates, and touches no other org", async () => {
    const before = await otherOrgCounts();
    const first = await loadSim(DB_URL, { parcels: 24, robots: 4 });
    expect(first).toMatchObject({
      org_id: SIM_ORG_ID,
      parcels: 24,
      robots: 4,
      new_requests: 24,
      open_requests: 24,
      planner_enabled: true,
    });
    const again = await loadSim(DB_URL, { parcels: 24, robots: 4 });
    expect(again).toMatchObject({ parcels: 24, robots: 4, new_requests: 0, open_requests: 24 });
    expect(await otherOrgCounts()).toBe(before);

    const { data: requests } = await admin
      .from("service_request")
      .select("status, early_performance_requested, quote_total_kurus")
      .eq("org_id", SIM_ORG_ID);
    expect(requests).toHaveLength(24);
    expect(
      requests!.every(
        (r) => r.status === "requested" && r.early_performance_requested && r.quote_total_kurus,
      ),
    ).toBe(true);
    // The planner is on for this org; no other org's switch changed (above).
    const { data: on } = await admin
      .from("fleet_planner_org")
      .select("fleet_planner_enabled")
      .eq("org_id", SIM_ORG_ID)
      .single();
    expect(on!.fleet_planner_enabled).toBe(true);
  });

  it("plans tonight, dispatches in the morning and the fake robots finish orders", async () => {
    const tomorrow = addDays(today, 1);
    await recordDryPast(CELL, local(today, "19:00").toISOString());
    await recordRun(CELL, { now: local(today, "20:00").toISOString(), values: FAIR });
    const nightly = await plan(local(today, "20:00"));
    expect(nightly.every((r) => !r.error)).toBe(true);
    const { data: committed } = await admin
      .from("plan_assignment")
      .select("id")
      .eq("org_id", SIM_ORG_ID)
      .eq("status", "committed")
      .eq("start_day", tomorrow);
    expect(committed!.length).toBeGreaterThan(0);

    await recordRun(CELL, { now: local(tomorrow, "07:00").toISOString(), values: FAIR });
    const lines: string[] = [];
    const result = await runSim({
      dbUrl: DB_URL,
      url: env.url,
      anonKey: env.anonKey,
      hours: 0.012, // ~43 s
      fast: true,
      log: (line) => lines.push(line),
      // The robots are online: the morning run sends each one its first job.
      onStarted: async () => {
        const morning = await plan(local(tomorrow, "07:00"));
        expect(morning.every((r) => !r.error)).toBe(true);
      },
    });

    const done = result.tally.reduce((n, t) => n + t.done, 0);
    expect(done, lines.join("\n")).toBeGreaterThan(0);
    expect(
      result.tally.every((t) => t.errors === 0),
      lines.join("\n"),
    ).toBe(true);
    expect(result.report.missions.done).toBe(done);
    const { data: missions } = await admin
      .from("robot_mission")
      .select("status, last_chunk_seq")
      .eq("org_id", SIM_ORG_ID)
      .eq("status", "done");
    expect(missions!.length).toBe(done);
    // Each drove its area: a track was sent.
    expect(missions!.every((m) => (m.last_chunk_seq ?? -1) >= 0)).toBe(true);

    const text = formatReport("fleet-sim run", result.report, result.tally);
    expect(text).toContain(`missions: done ${done}`);
    const status = await simReport(DB_URL, result.started);
    expect(status.robots.every((r) => r.received_at !== null)).toBe(true);
  }, 120_000);

  it("drives at a pace with clock timestamps and closes what is open at the end", async () => {
    const tomorrow = addDays(today, 1);
    const result = await runSim({
      dbUrl: DB_URL,
      url: env.url,
      anonKey: env.anonKey,
      hours: 0.006, // ~22 s
      fast: false,
      pointMs: 3,
      log: () => undefined,
      onStarted: async () => {
        const later = await plan(local(tomorrow, "09:00"));
        expect(later.every((r) => !r.error)).toBe(true);
      },
    });
    const ended = result.tally.reduce((n, t) => n + t.done + t.aborted, 0);
    expect(ended).toBeGreaterThan(0);
    expect(result.tally.every((t) => t.errors === 0)).toBe(true);
    const { data: missions } = await admin
      .from("robot_mission")
      .select("id, status, reason, accepted_at")
      .eq("org_id", SIM_ORG_ID)
      .gte("accepted_at", result.started.toISOString());
    expect(missions!.length).toBe(ended);
    for (const m of missions!) {
      expect(["done", "aborted"]).toContain(m.status);
      if (m.status === "aborted") expect(m.reason).toBe("sim_end");
    }
    // The track's times are the clock's, not synthetic seconds.
    const { data: chunk } = await admin
      .from("robot_track_chunk")
      .select("points")
      .eq("mission_id", missions![0].id)
      .eq("chunk_seq", 0)
      .single();
    const first = (chunk!.points as number[][])[0][0];
    expect(Math.abs(first * 1000 - Date.parse(missions![0].accepted_at!))).toBeLessThan(10_000);
  }, 120_000);
});
