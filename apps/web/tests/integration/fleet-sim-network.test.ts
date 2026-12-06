import { appendFileSync, writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { addDays, todayIn } from "@/lib/operations/visits";
import { formatNetworkReport, NET_ORG_ID } from "@/lib/fleet-sim/config";
import { planOrg } from "../../../../supabase/functions/_shared/planner/handler.ts";
import { loadNetwork, networkReport, psql, runNetworkSim } from "../../scripts/fleet-sim/sim.ts";
import { FAIR, recordDryPast, recordRun } from "../forecast-fixture";

// The fleet sim's station network scenario (scripts/fleet-sim/network.sql;
// spec 2026-12-05-istasyon-agi-design.md §10, §11) on the local stack:
// `load --network` twice, the nightly plan (relocation proposals), then
// `run --network --fast --approve-relocations` over four simulated working
// days: the robots' clock moves with the planner's (the planner's own code,
// every ten minutes over the org's working hours 07:00-24:00, the nightly
// plan at 20:00 while the robots work; the hosted project runs it from
// pg_cron), the fake robots walk their routes at the model's speed,
// charge, refuse orders while charging and take the dock route of their jobs
// on a low battery. Then: no station over its charge slots at any instant,
// nothing off the route, a robot day with a charging stop between two
// walks, a relocation proposed, approved and walked, jobs done in more than
// one region, work after 19:00, every robot docked by midnight.
// FLEET_SIM_REPORT=<file> writes the day's summary there;
// FLEET_SIM_KEEP=1 leaves the org for `fleet-sim status --network`.

const env = inject("supabase");
const DB_URL =
  process.env.FLEET_SIM_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const CELL = { lat: 37.3, lon: 37.6 };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const testing = createClient<any, "testing">(env.url, env.serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
  db: { schema: "testing" },
});

const today = todayIn(new Date());
const D1 = addDays(today, 1);
const D2 = addDays(today, 2);
const D3 = addDays(today, 3);
const D4 = addDays(today, 4);
const local = (day: string, hhmm: string) => Date.parse(`${day}T${hhmm}:00+03:00`);
const hhmm = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

async function purge() {
  const { error } = await testing.rpc("purge_fleet_sim_network");
  if (error) throw new Error(JSON.stringify(error));
}

let clock = local(today, "20:00");

// A planner run, then again while it was poked meanwhile (an order done, a
// robot docked): the hosted project's Edge Function runs on a poke within
// seconds, so a job goes when its robot reaches the parcel, not at the next
// ten minutes.
async function plan(lines: string[]) {
  await planOnce(lines);
  for (let i = 0; i < 3; i++) {
    const poked = await psql(
      DB_URL,
      `select rerun_requested from public.fleet_planner_org where org_id = '${NET_ORG_ID}';`,
    );
    if (poked.trim() !== "t") return;
    await planOnce(lines);
  }
}

async function planOnce(lines: string[]) {
  const results = await planOrg(
    {
      env: {
        SUPABASE_URL: env.url,
        SUPABASE_SERVICE_ROLE_KEY: env.serviceRoleKey,
        ORCHADOS_CRON_SECRET: "test",
      },
      now: () => new Date(clock),
      log: () => undefined,
      trace: process.env.FLEET_SIM_TRACE
        ? (input, output) => {
            if (output.pauseMissionIds.length + output.resumeMissionIds.length > 0)
              appendFileSync(
                process.env.FLEET_SIM_TRACE as string,
                `${JSON.stringify({ input, pause: output.pauseMissionIds, resume: output.resumeMissionIds })}\n`,
              );
          }
        : undefined,
    },
    NET_ORG_ID,
    "tick",
  );
  for (const r of results)
    if (r.error) lines.push(`plan ${new Date(clock).toISOString()}: ${r.error}`);
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

// The hosted project's pg_cron fleet-legs (every minute, today's legs by the
// wall clock): here on the planning clock, for the day it is.
async function tick(day: string) {
  await psql(
    DB_URL,
    `select count(private.fleet_next_leg(rb.id, '${day}', '${new Date(clock).toISOString()}'::timestamptz, null))
     from public.robot rb
     where rb.org_id = '${NET_ORG_ID}' and rb.active and rb.transit_failed_at is null
       and exists (select 1 from public.plan_leg l where l.robot_id = rb.id and l.day = '${day}'
                   and l.status = 'committed' and l.kind = 'transit');`,
  );
}

async function otherOrgs() {
  return psql(
    DB_URL,
    `select (select count(*) from public.station where org_id <> '${NET_ORG_ID}') || ',' ||
       (select count(*) from public.robot where org_id <> '${NET_ORG_ID}') || ',' ||
       (select count(*) from public.transit_edge where org_id <> '${NET_ORG_ID}') || ',' ||
       (select count(*) from public.fleet_planner_org
         where org_id <> '${NET_ORG_ID}' and (fleet_planner_enabled or station_network_enabled));`,
  );
}

beforeAll(async () => {
  await purge();
});

afterAll(async () => {
  if (!process.env.FLEET_SIM_KEEP) await purge();
});

describe("fleet-sim --network", () => {
  it("loads the network org twice without duplicates and touches no other org", async () => {
    const before = await otherOrgs();
    const first = await loadNetwork(DB_URL);
    expect(first).toMatchObject({
      org_id: NET_ORG_ID,
      stations: 5,
      depots: 1,
      charge_slots: 13,
      junctions: 20,
      entries: 40,
      paths: 65,
      one_way: 2,
      taught: 1,
      new_paths: 65,
      parcels: 40,
      robots: 8,
      homes: { Batı: 2, "Orta batı": 2, Depo: 2, "Orta doğu": 1, Doğu: 1 },
      new_requests: 40,
      open_requests: 40,
      planner_enabled: true,
      network_enabled: true,
    });
    // About 6 km of trunk plus the spurs and the one-way pair.
    expect(first.network_km).toBeGreaterThan(6);
    const again = await loadNetwork(DB_URL);
    expect(again).toMatchObject({
      paths: 65,
      new_paths: 0,
      new_requests: 0,
      open_requests: 40,
      robots: 8,
    });
    expect(await otherOrgs()).toBe(before);
    // The network went through the ops functions as the sim's ops identity.
    const audited = await psql(
      DB_URL,
      `select count(*) from public.audit_event
       where org_id = '${NET_ORG_ID}' and action = 'transit_edge.approve'
         and actor_user_id = 'f6000000-0000-4000-8000-000000000502';`,
    );
    expect(Number(audited)).toBe(65);
  }, 60_000);

  it("the nightly plan proposes a relocation; four simulated days walk, charge and work", async () => {
    await recordDryPast(CELL, new Date(local(today, "19:00")).toISOString());
    await recordRun(CELL, { now: new Date(local(today, "20:00")).toISOString(), values: FAIR });
    const lines: string[] = [];
    clock = local(today, "20:00");
    let proposed = 0;
    const result = await runNetworkSim({
      dbUrl: DB_URL,
      url: env.url,
      anonKey: env.anonKey,
      hours: 0.5,
      fast: true,
      approveRelocations: true,
      clock: () => clock,
      log: (line) => lines.push(line),
      day: async () => {
        // --approve-relocations approves a proposal within a second: wait
        // for it after each nightly plan (a proposal left two days expires).
        const approvals = async () => {
          for (let i = 0; i < 20; i++) {
            const open = await psql(
              DB_URL,
              `select count(*) from public.robot_relocation
               where org_id = '${NET_ORG_ID}' and status = 'proposed';`,
            );
            if (Number(open) === 0) return;
            await pause(500);
          }
        };
        // The robots are online (state.transit): tonight's plan.
        await plan(lines);
        proposed = Number(
          await psql(
            DB_URL,
            `select count(*) from public.robot_relocation
             where org_id = '${NET_ORG_ID}' and origin = 'planner';`,
          ),
        );
        await approvals();
        for (const day of [D1, D2, D3, D4]) {
          await recordRun(CELL, { now: new Date(local(day, "07:00")).toISOString(), values: FAIR });
          // Every ten minutes to midnight; at 20:00 the nightly plan while
          // the robots still work. A fresh forecast every hour, as the
          // hosted weather-forecast job (minute 23) keeps it: work after
          // 17:00 (night mowing) is not held as forecast_stale.
          for (let m = 7 * 60; m < 24 * 60; m += 10) {
            clock = local(day, hhmm(m));
            // The robots catch up with the clock, then the planner runs.
            await pause(250);
            if (m % 60 === 0 && m > 7 * 60)
              await recordRun(CELL, { now: new Date(clock).toISOString(), values: FAIR });
            await tick(day);
            await plan(lines);
            if (m === 20 * 60) await approvals();
          }
          // Midnight: the next day's first run (nothing goes out before 07:00).
          clock = local(day, "00:00") + 24 * 3_600_000;
          await pause(250);
          await plan(lines);
        }
      },
    });
    const log = lines.join("\n");
    const report = result.report;
    // Legs left waiting 30 minutes past their start (a full station, or a
    // battery the robot could not charge where it was) are warned to ops;
    // reported here (a job that runs hours past its plan still causes them,
    // see the PR).
    const waiting = await psql(
      DB_URL,
      `select count(*) from public.plan_warning
       where org_id = '${NET_ORG_ID}' and code = 'dispatch_failed' and detail ->> 'detail' = 'leg_waiting';`,
    );
    const text = formatNetworkReport(
      "fleet-sim run --network (four simulated days)",
      report,
      result.tally,
      [
        "stations by the robots' own dockings (most at once / slots): " +
          result.docked.map((d) => `${d.name} ${d.peak}/${d.slots}`).join(", "),
        `legs left waiting 30 minutes past their start (leg_waiting): ${waiting.trim()}`,
      ],
    );
    if (process.env.FLEET_SIM_REPORT) {
      const dockings = result.dockings.map(
        (d) =>
          `${d.robot} ${d.station} ${new Date(d.from).toISOString().slice(5, 16)} - ${d.to === null ? "end" : new Date(d.to).toISOString().slice(5, 16)}`,
      );
      writeFileSync(process.env.FLEET_SIM_REPORT, `${text}\n\n${log}\n\n${dockings.join("\n")}\n`);
    }

    expect(report.relocations.length, log).toBeGreaterThan(0);
    // The planner never failed a run.
    expect(
      lines.filter((l) => l.startsWith("plan ")),
      log,
    ).toEqual([]);
    expect(proposed, log).toBeGreaterThan(0);
    expect(result.approved.length, log).toBeGreaterThan(0);
    expect(
      result.tally.every((t) => t.errors === 0),
      `${text}\n${log}`,
    ).toBe(true);
    // workability-v3's hour slots (planner-v3.1): mowing from 07:00 or
    // sunrise + 30 minutes to midnight (night mowing on, the product
    // owner's decision); walks and charging go on to midnight.
    expect(report.runs.methods).toEqual(["planner-v3.1"]);
    const versions = await psql(
      DB_URL,
      `select string_agg(distinct coalesce(workability_version, '-'), ',') from public.plan_run
       where org_id = '${NET_ORG_ID}' and started_at >= '${result.started.toISOString()}';`,
    );
    expect(versions.trim()).toBe("workability-v3");
    // Working hours 07:00-24:00 (work after 19:00 only where its slots
    // reach it: report.evening_work), every robot docked a minute before
    // midnight on every day.
    expect(report.work_hours).toEqual({ start: 7, end: 24 });
    // A robot day not docked at its end only when the planner told ops it
    // had no place for the night that day (no_berth: every station within
    // its battery full with its residents' places, a known limit of the
    // station network's rules; see the PR), or that a job out past its
    // last slot had no place at its dock station for the night and goes
    // home after it (capacity / overrun_no_berth; a far home is reached
    // after midnight). Any other (a job past midnight, a walk refused after
    // a job ended at the parcel) fails.
    for (const u of report.day_end_undocked ?? []) {
      const warned = await psql(
        DB_URL,
        `select count(*) from public.plan_warning w join public.robot rb on rb.id = w.robot_id
         where w.org_id = '${NET_ORG_ID}' and rb.name = '${u.robot}'
           and (w.code = 'no_berth' or (w.code = 'capacity' and w.detail ->> 'why' = 'overrun_no_berth'))
           and w.detail ->> 'day' = '${u.day}';`,
      );
      expect(Number(warned), `${u.robot} ${u.day} not docked\n${text}`).toBeGreaterThan(0);
    }
    // No job runs past midnight (a robot slower than planned is paused at
    // the end of the day and resumed in the morning).
    expect(report.off_hours_work?.points, text).toBe(0);
    // No station over its charge slots at any instant: by the robots' own
    // dockings and by their tracks.
    for (const d of result.docked)
      expect(d.peak, `${d.name}\n${text}`).toBeLessThanOrEqual(d.slots);
    for (const s of report.stations)
      expect(s.peak_docked, `${s.name}\n${text}`).toBeLessThanOrEqual(s.charge_slots);
    // Nothing off the route.
    expect(report.off_route.checked_missions, text).toBeGreaterThan(0);
    expect(report.off_route, text).toMatchObject({
      transit_missions: 0,
      transit_points: 0,
      dock_trip_points: 0,
      failed_off_route: 0,
    });
    // A robot day with a transit, a charging stop and a transit.
    expect(report.transit_with_charge, text).toBeGreaterThan(0);
    // A relocation proposed by the planner, approved and walked: the robot
    // docked at its new home.
    const walked = report.relocations.filter((r) => r.origin === "planner" && r.status === "done");
    expect(walked.length, `${text}\n${log}`).toBeGreaterThan(0);
    for (const r of walked) {
      const robot = report.robots.find((x) => x.name === r.robot)!;
      expect(robot.home).toBe(r.to_station);
    }
    // Work in more than one region.
    expect(report.regions.filter((r) => r.jobs_done > 0).length, text).toBeGreaterThan(1);
    expect(report.missions["transit:done"] ?? 0, text).toBeGreaterThan(0);
    expect(report.missions["service:done"] ?? 0, text).toBeGreaterThan(0);

    // `status --network` reads the same from the database alone.
    const status = await networkReport(DB_URL, result.started);
    expect(status.stations).toEqual(report.stations);
  }, 600_000);
});
