import { writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { addDays, todayIn } from "@/lib/operations/visits";
import { formatNetworkReport, NET_OPS_ID, NET_ORG_ID } from "@/lib/fleet-sim/config";
import { planOrg } from "../../../../supabase/functions/_shared/planner/handler.ts";
import { loadNetwork, networkReport, psql, runNetworkSim } from "../../scripts/fleet-sim/sim.ts";
import { FAIR, recordDryPast, recordRun } from "../forecast-fixture";

// The fleet sim's station network scenario (scripts/fleet-sim/network.sql;
// spec 2026-12-05-istasyon-agi-design.md §10, §11) on the local stack:
// `load --network` twice, the nightly plan (relocation proposals), then
// `run --network --fast --approve-relocations` over three simulated working
// days: the robots' clock moves with the planner's (the planner's own code,
// every ten minutes from 07:00 to 19:00 and at 20:00; the hosted project runs
// it from pg_cron), the fake robots walk their routes at the model's speed,
// charge, refuse orders while charging and take the dock route of their jobs
// on a low battery. Then: no station over its charge slots at any instant,
// nothing off the route, a robot day with a charging stop between two
// walks, a relocation proposed, approved and walked, jobs done in more than
// one region. FLEET_SIM_REPORT=<file> writes the day's summary there;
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
    },
    NET_ORG_ID,
    "tick",
  );
  for (const r of results)
    if (r.error) lines.push(`plan ${new Date(clock).toISOString()}: ${r.error}`);
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

  it("the nightly plan proposes a relocation; three simulated days walk, charge and work", async () => {
    await recordDryPast(CELL, new Date(local(today, "19:00")).toISOString());
    await recordRun(CELL, { now: new Date(local(today, "20:00")).toISOString(), values: FAIR });
    const lines: string[] = [];
    clock = local(today, "20:00");
    let proposed = 0;
    let moved = "";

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
        // A transit with a charging stop, for certain: ops moves a small
        // job at the west end (the parcels by Kavşak 0250) to an eastern
        // robot on D2, as on the plan screen. Its route from the east end
        // (~5.8 km at 3 km/h) is longer than one battery: the D1 nightly
        // lays it out with a charging stop, walked on D2.
        moved = await psql(
          DB_URL,
          `begin;
           select set_config('request.jwt.claims', '${JSON.stringify({
             sub: NET_OPS_ID,
             role: "authenticated",
             aud: "authenticated",
           })}', true);
           set local role authenticated;
           select public.ops_move_plan_assignment(a.id, '${D2}',
             (select rb.id from public.robot rb join public.station s on s.id = rb.home_station_id
              where rb.org_id = '${NET_ORG_ID}' and rb.active
                and not exists (select 1 from public.robot_relocation x
                                where x.robot_id = rb.id and x.status in ('proposed', 'approved', 'in_progress'))
              order by s.name = 'Doğu' desc, s.name = 'Orta doğu' desc, rb.name limit 1)) is not null
           from public.plan_assignment a join public.parcel p on p.id = a.parcel_id
           where a.org_id = '${NET_ORG_ID}' and a.status in ('proposed', 'committed')
             and a.start_day >= '${D2}' and p.name in ('Ağ batı 01', 'Ağ batı 15')
           order by p.name limit 1;
           commit;`,
        );
        for (const day of [D1, D2, D3]) {
          await recordRun(CELL, { now: new Date(local(day, "07:00")).toISOString(), values: FAIR });
          for (let m = 7 * 60; m <= 19 * 60; m += 10) {
            clock = local(day, hhmm(m));
            // The robots catch up with the clock, then the planner runs.
            await pause(250);
            await plan(lines);
          }
          clock = local(day, "20:00");
          await pause(250);
          await recordRun(CELL, { now: new Date(clock).toISOString(), values: FAIR });
          await plan(lines);
          await approvals();
        }
      },
    });
    const log = lines.join("\n");
    const report = result.report;
    const text = formatNetworkReport(
      "fleet-sim run --network (three simulated days)",
      report,
      result.tally,
      [
        "stations by the robots' own dockings (most at once / slots): " +
          result.docked.map((d) => `${d.name} ${d.peak}/${d.slots}`).join(", "),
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
    void proposed;
    expect(moved, log).toContain("t");
    expect(result.approved.length, log).toBeGreaterThan(0);
    expect(
      result.tally.every((t) => t.errors === 0),
      `${text}\n${log}`,
    ).toBe(true);
    expect(report.runs.methods).toEqual(["planner-v3"]);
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
