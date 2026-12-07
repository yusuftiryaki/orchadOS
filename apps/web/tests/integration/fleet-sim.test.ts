import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { addDays, todayIn } from "@/lib/operations/visits";
import { formatReport, SIM_ORG_ID } from "@/lib/fleet-sim/config";
import type { Client } from "@/lib/supabase/types";
import { planOrg } from "../../../../supabase/functions/_shared/planner/handler.ts";
import {
  commitToday,
  lastNight,
  loadSim,
  psql,
  refreshSim,
  runSim,
  simReport,
} from "../../scripts/fleet-sim/sim.ts";
import { FAIR, recordDryPast, recordRun } from "../forecast-fixture";
import { serviceClient } from "./fixtures";

// The fleet sim CLI's loader and runner (scripts/fleet-sim, design
// 2026-12-03-robot-aksam-donus-design.md §3) against the local stack: load the
// "Filo sim" org twice, plan tonight and tomorrow morning with the planner's
// own code (the hosted project runs it from pg_cron; here the test is the
// clock), then the fake robots of `fleet-sim run --fast` take the dispatched
// orders and drive them to done over the public robot RPCs. The second part
// does the same with every service of the org (multi-service: spraying with
// its tanks prepared by `run --prep-tanks auto`, tree-base tillage, the
// harvest helper's rental with its fake remote control).

const env = inject("supabase");
const DB_URL =
  process.env.FLEET_SIM_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const CELL = { lat: 37.2, lon: 37.6 };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const testing = createClient<any, "testing">(env.url, env.serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
  db: { schema: "testing" },
});

let admin: Client;
const today = todayIn(new Date());
const local = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+03:00`);

async function purge() {
  // The sim's Auth users: its approver and station staff, the MARABA-I robots
  // (fleet-sim-<n>) and the multi-service robots (sim-<kind>-f5000000).
  const users = (
    await psql(
      DB_URL,
      `select id from auth.users
       where email like 'fleet-sim-%.orchados.invalid' or email like 'sim-%-f5000000@robots.orchados.invalid';`,
    )
  )
    .split("\n")
    .filter(Boolean);
  await psql(
    DB_URL,
    // Robot and chemical rows purge_org leaves (as testing.purge_multi_service_sim).
    `begin; set local session_replication_role = replica;
     delete from public.robot_state where org_id = '${SIM_ORG_ID}';
     delete from public.robot_track_chunk
       where mission_id in (select id from public.robot_mission where org_id = '${SIM_ORG_ID}');
     delete from public.robot_mission_coverage
       where mission_id in (select id from public.robot_mission where org_id = '${SIM_ORG_ID}');
     delete from public.chemical_stock_movement where org_id = '${SIM_ORG_ID}';
     delete from public.robot_attachment where org_id = '${SIM_ORG_ID}';
     commit;`,
  );
  const { error } = await testing.rpc("purge_org", { p_org_id: SIM_ORG_ID });
  if (error) throw new Error(JSON.stringify(error));
  for (const id of users) await admin.auth.admin.deleteUser(id).catch(() => undefined);
  await psql(
    DB_URL,
    // Insert-only tables: deleted with triggers off, as testing.purge_fleet_sim does.
    `begin; set local session_replication_role = replica;
     delete from private.weather_forecast
       where source = 'synthetic' and grid_lat = ${CELL.lat} and grid_lon = ${CELL.lon};
     delete from private.weather_forecast_fetch
       where source = 'synthetic' and grid_lat = ${CELL.lat} and grid_lon = ${CELL.lon};
     delete from private.weather_forecast
       where source = 'met_norway' and method_version = 'fleet-sim-test'
         and grid_lat = ${CELL.lat} and grid_lon = ${CELL.lon};
     delete from private.forecast_synthetic_cell where org_id = '${SIM_ORG_ID}';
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
  // FLEET_SIM_KEEP=1 leaves the org to look at (then `pnpm fleet-sim status`).
  if (!process.env.FLEET_SIM_KEEP) await purge();
});

describe("fleet-sim", () => {
  it("loads the sim org, again without duplicates, and touches no other org", async () => {
    const before = await otherOrgCounts();
    const first = await loadSim(DB_URL, { parcels: 24, robots: 4, target: "local" });
    expect(first).toMatchObject({
      org_id: SIM_ORG_ID,
      parcels: 24,
      robots: 7,
      new_requests: 24,
      open_requests: 24,
      planner_enabled: true,
      services: {
        spraying: { robots: 1, new: 2, open: 2 },
        tree_tillage: { robots: 1, new: 2, open: 2 },
        harvest_helper: { robots: 1, new: 1, open: 1 },
      },
    });
    // The rental: tomorrow 10:00 Istanbul.
    expect(Date.parse(first.services.harvest_helper.next_rental!)).toBe(
      local(addDays(today, 1), "10:00").getTime(),
    );
    expect(first.services.harvest_helper.missed_rental).toBeNull();
    const again = await loadSim(DB_URL, { parcels: 24, robots: 4, target: "local" });
    expect(again).toMatchObject({ parcels: 24, robots: 7, new_requests: 0, open_requests: 24 });
    for (const s of Object.values(again.services)) expect(s.new).toBe(0);
    expect(await otherOrgCounts()).toBe(before);

    const { data: requests } = await admin
      .from("service_request")
      .select("status, early_performance_requested, quote_total_kurus")
      .eq("org_id", SIM_ORG_ID)
      .eq("service_type_id", "f5000000-0000-4000-8000-000000000101");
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
      // --camera: a front camera, one self-pause per order with an automatic photo.
      camera: true,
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

    // --camera: every finished order paused itself once; the robots sent
    // automatic photos (at most one per robot in two minutes), no others.
    const pauses = result.tally.reduce((n, t) => n + (t.selfPauses ?? 0), 0);
    expect(pauses).toBeGreaterThanOrEqual(done);
    const photos = result.tally.reduce((n, t) => n + (t.photos ?? 0), 0);
    expect(photos).toBeGreaterThan(0);
    const { data: shots } = await admin
      .from("robot_snapshot")
      .select("reason, kind, mission_id")
      .eq("org_id", SIM_ORG_ID)
      .gte("received_at", result.started.toISOString());
    expect(shots!.length).toBe(photos);
    expect(shots!.every((x) => x.reason === "self_paused" && x.kind === "front")).toBe(true);
    expect(shots!.every((x) => x.mission_id !== null)).toBe(true);

    const text = formatReport("fleet-sim run", result.report, result.tally);
    expect(text).toContain(`missions: done ${done}`);
    expect(text).toContain("paused itself");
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

describe("fleet-sim, every service", () => {
  // Today is the working day here: the requests are made "yesterday" (the
  // planner keeps the same-day rule) and the rental is today, so the tank
  // preparation of `run --prep-tanks auto` (the station screen's RPC, which
  // works on today only) is tried for real.
  const yesterday = addDays(today, -1);

  beforeAll(async () => {
    await purge();
  });

  it("keeps a missed open rental and opens no second one on the parcel", async () => {
    // Yesterday's window has passed at any hour: the next load must not open
    // another request on the parcel (service_request_open_uq) and says so.
    const opts = { parcels: 24, robots: 4, target: "local" as const, rentalDay: yesterday };
    const first = await loadSim(DB_URL, opts);
    expect(first.services.harvest_helper).toMatchObject({ new: 1, open: 1, next_rental: null });
    const again = await loadSim(DB_URL, opts);
    expect(again.services.harvest_helper).toMatchObject({ new: 0, open: 1, next_rental: null });
    expect(Date.parse(again.services.harvest_helper.missed_rental!)).toBe(
      local(yesterday, "10:00").getTime(),
    );
    await purge();
  }, 60_000);

  it("loads every service twice without duplicates and the nightly plan commits them all", async () => {
    const first = await loadSim(DB_URL, {
      parcels: 24,
      robots: 4,
      target: "local",
      rentalDay: today,
    });
    expect(first.services.harvest_helper).toMatchObject({ new: 1, open: 1 });
    const again = await loadSim(DB_URL, {
      parcels: 24,
      robots: 4,
      target: "local",
      rentalDay: today,
    });
    expect(again).toMatchObject({ new_requests: 0, robots: 7 });
    expect(Object.values(again.services).map((s) => s.new)).toEqual([0, 0, 0]);
    // Today's rental, before, in or after its window by the wall clock: one.
    expect(again.services.harvest_helper.open).toBe(1);
    await psql(
      DB_URL,
      `begin; set local session_replication_role = replica;
       update public.service_request set created_at = '${local(yesterday, "12:00").toISOString()}'
       where org_id = '${SIM_ORG_ID}';
       commit;`,
    );

    await recordDryPast(CELL, local(yesterday, "19:00").toISOString());
    await recordRun(CELL, { now: local(yesterday, "20:00").toISOString(), values: FAIR });
    const nightly = await plan(local(yesterday, "20:00"));
    expect(nightly.every((r) => !r.error)).toBe(true);
    const committed = await psql(
      DB_URL,
      `select string_agg(distinct t.code, ',' order by t.code)
       from public.plan_assignment a
       join public.service_request r on r.id = a.service_request_id
       join public.service_type t on t.id = r.service_type_id
       where a.org_id = '${SIM_ORG_ID}' and a.status = 'committed' and a.start_day = '${today}';`,
    );
    expect(committed.trim()).toBe("harvest_helper,spraying,tree_tillage,weed_mowing");
  }, 60_000);

  it("run --fast prepares the tanks and completes a job of every service", async () => {
    await recordRun(CELL, { now: local(today, "07:00").toISOString(), values: FAIR });
    const lines: string[] = [];
    let ticking = true;
    let ticks: Promise<void> = Promise.resolve();
    const result = await runSim({
      dbUrl: DB_URL,
      url: env.url,
      anonKey: env.anonKey,
      hours: 0.035, // ~126 s
      fast: true,
      prepTanks: "auto",
      log: (line) => lines.push(line),
      // The planner every ten minutes of the day, while the robots work.
      onStarted: async () => {
        ticks = (async () => {
          // To the end of working hours (07:00-24:00); the run ends first.
          for (let m = 7 * 60; ticking && m < 24 * 60; m += 10) {
            const hhmm = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
            const r = await plan(local(today, hhmm));
            if (r.some((x) => x.error)) lines.push(`plan ${hhmm}: ${JSON.stringify(r)}`);
            // Room for the robots between plans (the hosted cron: ten minutes).
            await new Promise((done) => setTimeout(done, 1_000));
          }
        })();
      },
    });
    ticking = false;
    await ticks;
    const log = lines.join("\n");

    expect(result.prep, log).toMatchObject({ mode: "auto", errors: [] });
    expect(result.prep.recorded, log).toBeGreaterThan(0);
    expect(
      result.tally.every((t) => t.errors === 0),
      log,
    ).toBe(true);
    const by = Object.fromEntries(result.report.services.map((s) => [s.code, s]));
    expect(by.spraying.missions.done ?? 0, log).toBeGreaterThan(0);
    expect(by.spraying.applications, log).toBeGreaterThan(0);
    expect(by.spraying.refills, log).toBeGreaterThan(0);
    expect(by.tree_tillage.missions.done ?? 0, log).toBeGreaterThan(0);
    expect(by.tree_tillage.trees_done, log).toBeGreaterThanOrEqual(6);
    expect(by.harvest_helper.missions.done ?? 0, log).toBe(1);
    expect(by.harvest_helper.remote_min, log).toBe(120);
    const mowing = await psql(
      DB_URL,
      `select count(*) from public.robot_mission m
       where m.org_id = '${SIM_ORG_ID}' and m.status = 'done' and m.mission ->> 'type' = 'coverage'
         and not (m.mission -> 'params' ? 'spray');`,
    );
    expect(Number(mowing), log).toBeGreaterThan(0);
    // workability-v3's hour slots: every run is planner-v2.1 with its version.
    const methods = await psql(
      DB_URL,
      `select string_agg(distinct method_version || '/' || coalesce(workability_version, '-'), ',')
       from public.plan_run where org_id = '${SIM_ORG_ID}' and status = 'done';`,
    );
    expect(methods.trim(), log).toBe("planner-v2.1/workability-v3");

    const text = formatReport("fleet-sim run", result.report, result.tally, result.prep);
    expect(text).toContain("tree_tillage: open");
    expect(text).toContain("recorded by the sim's station identity");
  }, 180_000);
});

// The daily refresh (scripts/fleet-sim/refresh.sql, lib/fleet-sim/weather.ts;
// migration 20261211100500_sim_synthetic_weather.sql): last of all, as it
// turns the sim's cell to its own synthetic weather.
describe("fleet-sim refresh", () => {
  it("cancels work whose day passed, plans visits and gives the cell the sim's weather", async () => {
    await loadSim(DB_URL, { parcels: 24, robots: 4, target: "local" });
    // A request ops dated yesterday that nobody did.
    const stale = (
      await psql(
        DB_URL,
        `with r as (
           select r.id, r.parcel_id from public.service_request r
           join public.service_type t on t.id = r.service_type_id
           where r.org_id = '${SIM_ORG_ID}' and r.status = 'requested' and t.operation_kind = 'mowing'
           order by r.number limit 1),
         s as (
           insert into public.session (org_id, parcel_id, kind, status, planned_date)
           select '${SIM_ORG_ID}', r.parcel_id, 'mowing', 'planned', '${addDays(today, -1)}' from r
           returning id)
         update public.service_request x
         set status = 'scheduled', scheduled_date = '${addDays(today, -1)}', session_id = s.id
         from r, s where x.id = r.id returning x.id;`,
      )
    ).trim();
    // A real forecast run in the cell, newer than the sim's: never read there.
    const now = new Date();
    const hour = Math.floor(now.getTime() / 3_600_000) * 3_600_000;
    await psql(
      DB_URL,
      `select public.record_weather_forecast('${JSON.stringify({
        source: "met_norway",
        grid_lat: CELL.lat,
        grid_lon: CELL.lon,
        status: "ok",
        http_status: 200,
        issued_at: new Date(hour).toISOString(),
        fetched_at: new Date(hour).toISOString(),
        elevation_m: 900,
        method_version: "fleet-sim-test",
        steps: [{ at: new Date(hour).toISOString(), h: 1, t: 30, rh: 20, w: 15, p: 9 }],
      })}'::jsonb);`,
    );

    const r = await refreshSim(DB_URL, SIM_ORG_ID, now);
    expect(r.cancelled).toBeGreaterThanOrEqual(1);
    expect(r.cells).toEqual([CELL]);
    expect(r.cells_shared).toEqual([]);
    expect(r.visits_open).toBe(4);
    expect(r.week).toHaveLength(10);
    const status = await psql(
      DB_URL,
      `select status || '/' || coalesce(cancel_reason, '') from public.service_request where id = '${stale}';`,
    );
    expect(status.trim()).toMatch(/^cancelled\/Filo sim: günü geçti/);
    const visits = await psql(
      DB_URL,
      `select string_agg(planned_date::text, ',' order by planned_date) from public.session
       where org_id = '${SIM_ORG_ID}' and status = 'planned' and kind = 'periodic_scan' and notes like 'fleet-sim%';`,
    );
    expect(visits.trim()).toBe([1, 3, 5, 8].map((d) => addDays(today, d)).join(","));

    // The cell reads the sim's run, not the newer real one.
    const cell = JSON.parse(
      (await psql(DB_URL, `select private.forecast_cell(${CELL.lat}, ${CELL.lon}, now());`)).trim(),
    ) as { source: string; steps: unknown[]; recent: unknown[]; rain: unknown[] };
    expect(cell.source).toBe("synthetic");
    expect(cell.steps.length).toBeGreaterThan(60);
    expect(cell.recent.length).toBeGreaterThanOrEqual(47);
    expect(cell.rain).toHaveLength(30);

    // Again the same day: nothing new, the forecast written again.
    const again = await refreshSim(DB_URL, SIM_ORG_ID, now);
    expect(again).toMatchObject({ cancelled: 0, visits_added: 0, visits_open: 4, cells: [CELL] });
  }, 60_000);
});

// commit-today (scripts/fleet-sim/sim.ts): as on the test project, last
// night's plan has run and committed nothing for today; commit-today commits
// today's work with the planner's own code on last night's clock, and the
// planner of the day sends it to the robots.
describe("fleet-sim commit-today", () => {
  const yesterday = addDays(today, -1);

  beforeAll(async () => {
    await purge();
  });

  it("commits today's work after last night's plan and the day's planner sends it", async () => {
    await loadSim(DB_URL, { parcels: 24, robots: 4, target: "local" });
    await recordDryPast(CELL, local(yesterday, "19:00").toISOString());
    await recordRun(CELL, { now: local(yesterday, "20:00").toISOString(), values: FAIR });
    const nightly = await plan(local(yesterday, "20:00"));
    expect(nightly.every((r) => !r.error)).toBe(true);
    const committedBy = () =>
      psql(
        DB_URL,
        `select count(*) from public.plan_assignment
         where org_id = '${SIM_ORG_ID}' and status = 'committed' and start_day = '${today}';`,
      );
    // The requests were made today: last night's plan had nothing for today.
    expect(Number(await committedBy())).toBe(0);
    // Made yesterday instead (early performance: from today).
    await psql(
      DB_URL,
      `begin; set local session_replication_role = replica;
       update public.service_request set created_at = '${local(yesterday, "12:00").toISOString()}'
       where org_id = '${SIM_ORG_ID}';
       commit;`,
    );

    const r = await commitToday(DB_URL, SIM_ORG_ID);
    expect(r.today).toBe(today);
    expect(r.as_of).toBe(local(yesterday, "20:05").toISOString());
    expect(lastNight(new Date()).toISOString()).toBe(r.as_of);
    expect(r.committed.weed_mowing ?? 0, JSON.stringify(r)).toBeGreaterThan(0);
    expect(r.not_today.created_today).toBe(0);
    expect(Number(await committedBy())).toBeGreaterThan(0);
    const run = (
      await psql(
        DB_URL,
        `select status || '/' || commit_day || '/' || reason || '/' || (now_at = '${r.as_of}')
         from public.plan_run where id = '${r.run_id}';`,
      )
    ).trim();
    expect(run).toBe(`done/${today}/fleet_sim_commit_today/true`);
    // Nothing went out with it.
    expect(
      Number(
        await psql(
          DB_URL,
          `select count(*) from public.robot_mission where org_id = '${SIM_ORG_ID}';`,
        ),
      ),
    ).toBe(0);
    // Again: the same work stays committed.
    const again = await commitToday(DB_URL, SIM_ORG_ID);
    expect(JSON.stringify(again.committed)).toBe(JSON.stringify(r.committed));

    // The morning's forecast (the jobs go out on one of the last 12 hours).
    await recordRun(CELL, { now: local(today, "09:00").toISOString(), values: FAIR });
    const lines: string[] = [];
    const result = await runSim({
      dbUrl: DB_URL,
      url: env.url,
      anonKey: env.anonKey,
      hours: 0.012, // ~43 s
      fast: true,
      log: (line) => lines.push(line),
      onStarted: async () => {
        const morning = await plan(local(today, "10:00"));
        expect(morning.every((x) => !x.error)).toBe(true);
      },
    });
    const done = result.tally.reduce((n, t) => n + t.done, 0);
    expect(done, lines.join("\n")).toBeGreaterThan(0);
  }, 120_000);
});
