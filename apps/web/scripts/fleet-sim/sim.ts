import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  SIM_ORG_ID,
  type PrepSummary,
  type PrepTanks,
  type Report,
  type RobotTally,
} from "../../src/lib/fleet-sim/config.ts";
import { FakeRobot } from "../../tests/support/fake-robot.ts";

// The fleet sim's database and robot work (docs/superpowers/specs/
// 2026-12-03-robot-aksam-donus-design.md §3). load and report go through psql
// with the database URL (load.sql, report.sql); the robots of `run` speak only
// the public robot RPCs and Realtime with their own accounts, as a real robot
// does (tests/support/fake-robot.ts). Nothing here prints a password.

const here = dirname(fileURLToPath(import.meta.url));

/** Runs SQL on psql's stdin in one session; stdout, or an error with psql's message. */
export function psql(dbUrl: string, sql: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn("psql", [dbUrl, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1"], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    child.stdout.on("data", (d: Buffer) => (out += d.toString()));
    child.stderr.on("data", (d: Buffer) => (err += d.toString()));
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0 ? resolve(out) : reject(new Error(`psql: ${err.trim().slice(0, 500)}`)),
    );
    child.stdin.end(sql);
  });
}

const lastLine = (out: string) => out.trim().split("\n").at(-1) ?? "";
const lit = (s: string) => `'${s.replaceAll("'", "''")}'`;

export interface LoadResult {
  org_id: string;
  parcels: number;
  robots: number;
  /** Mowing requests (the original sim). */
  new_requests: number;
  open_requests: number;
  planner_enabled: boolean;
  /** The other services of the org by code (spraying, tree_tillage, harvest_helper). */
  services: Record<
    string,
    {
      robots: number;
      new: number;
      open: number;
      next_rental: string | null;
      /** An open rental whose window has passed: no new one until ops cancel it. */
      missed_rental: string | null;
    }
  >;
}

const MULTI_SERVICE_SQL = join(here, "../../../../supabase/sim/multi-service.sql");

/**
 * The sim org in one transaction: load.sql (mowing: station, MARABA-I robots,
 * parcels, requests), supabase/sim/multi-service.sql (simulated sprayer,
 * tiller and carrier, the chemical station, the three services) and
 * services.sql (their requests on Filo sim's parcels).
 */
export async function loadSim(
  dbUrl: string,
  o: { parcels: number; robots: number; target: "local" | "test"; rentalDay?: string },
): Promise<LoadResult> {
  const sql = [
    "begin;",
    `select set_config('fleet_sim.parcels', ${lit(String(o.parcels))}, true),`,
    `  set_config('fleet_sim.robots', ${lit(String(o.robots))}, true),`,
    `  set_config('fleet_sim.rental_day', ${lit(o.rentalDay ?? "")}, true);`,
    readFileSync(join(here, "load.sql"), "utf8"),
    `\\set org ${SIM_ORG_ID}`,
    `\\set target ${o.target}`,
    readFileSync(MULTI_SERVICE_SQL, "utf8"),
    readFileSync(join(here, "services.sql"), "utf8"),
    "commit;",
  ].join("\n");
  return JSON.parse(lastLine(await psql(dbUrl, sql))) as LoadResult;
}

export async function simReport(dbUrl: string, since: Date): Promise<Report> {
  const sql = [
    "begin read only;",
    `select set_config('fleet_sim.since', ${lit(since.toISOString())}, true);`,
    readFileSync(join(here, "report.sql"), "utf8"),
    "commit;",
  ].join("\n");
  return JSON.parse(lastLine(await psql(dbUrl, sql))) as Report;
}

interface SimRobot {
  id: string;
  name: string;
  user_id: string;
  email: string;
  /** robot_model.code: maraba_i, sim_sprayer_bot, sim_tiller_bot, sim_carrier_bot. */
  model: string;
  /** The robot's home station, if it has one. */
  home: { lat: number; lon: number } | null;
}

/** The sim's station staff (load.sql): field_staff of Filo sim only. */
export const STATION_STAFF_ID = "f5000000-0000-4000-8000-000000000502";

/** SQL run as the station staff identity (its JWT claims, role authenticated). */
const asStationStaff = (sql: string) =>
  [
    "begin;",
    `select set_config('request.jwt.claims', ${lit(
      JSON.stringify({ sub: STATION_STAFF_ID, role: "authenticated", aud: "authenticated" }),
    )}, true);`,
    "set local role authenticated;",
    sql,
    "commit;",
  ].join("\n");

interface PrepRow {
  request: string;
  number: string;
  tank_no: number | null;
  product_qty: number | null;
  water_l: number | null;
  prepared: boolean;
}

/**
 * Today's spraying tanks (ops_spray_prep_list, as /operasyon/istasyon shows
 * them). With record, each missing tank is recorded with the planned amounts
 * through ops_record_spray_preparation, the RPC of the station screen, as
 * the sim's station staff identity: one transaction per tank.
 */
export async function prepareTanks(dbUrl: string, mode: PrepTanks): Promise<PrepSummary> {
  const rows = JSON.parse(
    lastLine(
      await psql(
        dbUrl,
        asStationStaff(
          `select coalesce(json_agg(json_build_object('request', l.service_request_id, 'number', l.request_number,
             'tank_no', l.tank_no, 'product_qty', l.product_qty, 'water_l', l.water_l,
             'prepared', l.preparation_id is not null)), '[]'::json)
           from public.ops_spray_prep_list(${lit(SIM_ORG_ID)}::uuid) l;`,
        ),
      ),
    ) || "[]",
  ) as PrepRow[];
  const missing = rows.filter((r) => !r.prepared && r.tank_no !== null);
  const summary: PrepSummary = { mode, missing: missing.length, recorded: 0, errors: [] };
  if (mode === "off") return summary;
  for (const r of missing) {
    try {
      await psql(
        dbUrl,
        asStationStaff(
          `select public.ops_record_spray_preparation(${lit(r.request)}::uuid, ${r.tank_no},
             ${Number(r.product_qty)}, ${Number(r.water_l)});`,
        ),
      );
      summary.recorded += 1;
    } catch (e) {
      summary.errors.push(`${r.number} tank ${r.tank_no}: ${String(e).slice(0, 120)}`);
    }
  }
  return summary;
}

export interface RunSimOptions {
  dbUrl: string;
  url: string;
  anonKey: string;
  hours: number;
  /** No real-time pace and quick polls (local tests). */
  fast: boolean;
  /** Tests: ms per 0.5 m point instead of the real pace (not with fast). */
  pointMs?: number;
  /** Today's spraying tanks at the start (default auto). */
  prepTanks?: PrepTanks;
  /**
   * The robots have a front camera (no live view, no 360°): photo requests
   * are answered with a synthetic JPEG, and each order pauses itself once
   * (an obstacle, CAMERA_SELF_PAUSE) with an automatic photo. Default off.
   */
  camera?: boolean;
  log?: (line: string) => void;
  /** After every robot is online (an idle state sent): the local test plans here. */
  onStarted?: () => Promise<void>;
}

export interface RunSimResult {
  report: Report;
  tally: RobotTally[];
  prep: PrepSummary;
  started: Date;
}

// MARABA-I: 0.5 m cut (lanes 0.4 m apart in the fake), ~0.45 m/s: one 0.5 m
// point every ~1.1 s is ~650 m²/h, near the model's 600 m²/h with turns.
const REAL_POINT_MS = 1110;
// The simulated sprayer's boom: 1.2 m (lanes 0.96 m apart) is ~1500 m²/h,
// its model's work rate (supabase/sim/multi-service.sql).
const WORK_WIDTH_M: Record<string, number> = { maraba_i: 0.5, sim_sprayer_bot: 1.2 };
// --camera: each order stops at 40 % of its path for a minute (a few seconds
// with --fast), with no command, and goes on by itself; the fleet map lists
// it as "paused itself" with the automatic photo meanwhile.
const CAMERA_SELF_PAUSE = { atFraction: 0.4, ms: 60_000 };

/**
 * Runs the sim org's robots for `hours` (every service: mowing, spraying with
 * refills, per-tree tillage, the rental with a fake remote control; first
 * today's spraying tanks by prepTanks): each takes its orders, drives them
 * in real time (or at once with fast), sends states, track and result,
 * answers pause/resume/abort and, paused for the evening, waits at the
 * station. An order still open at the end is closed as aborted (sim_end).
 * Each robot gets a new random password for this run (kept in memory only).
 */
export async function runSim(o: RunSimOptions): Promise<RunSimResult> {
  const log = o.log ?? ((line: string) => console.log(line));
  const started = new Date();
  const stopAt = started.getTime() + o.hours * 3_600_000;

  const robots = JSON.parse(
    lastLine(
      await psql(
        o.dbUrl,
        `select coalesce(json_agg(json_build_object('id', rb.id, 'name', rb.name, 'user_id', rb.auth_user_id,
           'email', u.email, 'model', md.code,
           'home', case when st.id is not null then json_build_object(
             'lat', extensions.st_y(st.location), 'lon', extensions.st_x(st.location)) end) order by rb.name),
           '[]'::json)
         from public.robot rb join auth.users u on u.id = rb.auth_user_id
         join public.robot_model md on md.id = rb.robot_model_id
         left join public.station st on st.id = rb.home_station_id and st.active
         where rb.org_id = ${lit(SIM_ORG_ID)} and rb.active;`,
      ),
    ),
  ) as SimRobot[];
  if (robots.length === 0) throw new Error("no sim robots: run `fleet-sim load` first");

  // Today's spraying tanks, before any robot asks for its order.
  const prep = await prepareTanks(o.dbUrl, o.prepTanks ?? "auto");
  if (prep.missing > 0) {
    log(
      prep.mode === "auto"
        ? `spraying tanks: ${prep.recorded} of ${prep.missing} recorded as the sim's station staff`
        : `spraying tanks: ${prep.missing} not prepared; record them on /operasyon/istasyon`,
    );
  }

  const passwords = new Map(robots.map((r) => [r.user_id, randomBytes(24).toString("base64url")]));
  const values = robots.map((r) => `(${lit(r.user_id)}::uuid, ${lit(passwords.get(r.user_id)!)})`);
  const changed = lastLine(
    await psql(
      o.dbUrl,
      `with v(id, pw) as (values ${values.join(", ")}),
       x as (
         update auth.users u
         set encrypted_password = extensions.crypt(v.pw, extensions.gen_salt('bf')), updated_at = now()
         from v join public.robot rb on rb.auth_user_id = v.id and rb.org_id = ${lit(SIM_ORG_ID)}
         where u.id = v.id
         returning u.id)
       select count(*) from x;`,
    ),
  );
  if (Number(changed) !== robots.length) throw new Error("could not set the sim robots' passwords");

  const units = robots.map((r) => ({
    robot: r,
    tally: { name: r.name, done: 0, aborted: 0, errors: 0 } as RobotTally,
    fake: new FakeRobot({
      email: r.email,
      password: passwords.get(r.user_id)!,
      robotId: r.id,
      url: o.url,
      anonKey: o.anonKey,
      live: true,
      workWidthM: WORK_WIDTH_M[r.model] ?? WORK_WIDTH_M.maraba_i,
      pointMs: o.fast ? 0 : (o.pointMs ?? REAL_POINT_MS),
      pollIntervalMs: o.fast ? 1_000 : 15_000,
      heartbeatMs: o.fast ? 5_000 : 60_000,
      home: r.home ?? undefined,
      ...(o.camera ? { camera: { front: true, live: false, pano360: false } } : {}),
    }),
  }));
  passwords.clear();

  try {
    for (const u of units) {
      await u.fake.start();
      await u.fake.reportIdle();
    }
    log(
      `${units.length} robots online until ${new Date(stopAt).toISOString()}${o.fast ? " (fast)" : ""}`,
    );
    if (o.onStarted) await o.onStarted();

    await Promise.all(
      units.map(async (u) => {
        while (Date.now() < stopAt - 1_000) {
          try {
            const r = await u.fake.runNextOrder({
              timeoutMs: stopAt - Date.now(),
              stopAt,
              ...(o.camera
                ? { selfPause: { ...CAMERA_SELF_PAUSE, ms: o.fast ? 2_000 : CAMERA_SELF_PAUSE.ms } }
                : {}),
            });
            if (r.outcome === "done") u.tally.done += 1;
            else u.tally.aborted += 1;
            const type = u.fake.lastType;
            const res = u.fake.lastResult ?? {};
            const num = (k: string) => (typeof res[k] === "number" ? (res[k] as number) : 0);
            const t = u.tally;
            if (type === "per_tree" && Array.isArray(res.trees))
              t.trees = (t.trees ?? 0) + res.trees.filter((x: { done?: boolean }) => x.done).length;
            if (type === "rental") {
              t.remoteMin = (t.remoteMin ?? 0) + num("remote_min");
              t.remoteLegs = (t.remoteLegs ?? 0) + num("stops");
            }
            if (num("refills")) t.refills = (t.refills ?? 0) + num("refills");
            log(
              `${u.robot.name}: order ${r.orderId.slice(0, 8)} ${type ?? ""} ${r.outcome}` +
                (u.fake.lastResult ? ` ${JSON.stringify(u.fake.lastResult).slice(0, 160)}` : ""),
            );
          } catch (e) {
            const message = e instanceof Error ? e.message : String(e);
            if (Date.now() >= stopAt - 1_000 || message === "fake robot: no order") break;
            u.tally.errors += 1;
            log(`${u.robot.name}: ${message.slice(0, 200)}`);
            await new Promise((r) => setTimeout(r, o.fast ? 1_000 : 30_000));
          }
        }
      }),
    );
  } finally {
    for (const u of units) await u.fake.stop().catch(() => undefined);
  }
  for (const u of units) {
    for (const e of u.fake.errors) log(`${u.robot.name}: ${e.slice(0, 200)}`);
  }
  if (o.camera) {
    for (const u of units) {
      u.tally.photos = u.fake.snapshotsSent.length;
      u.tally.selfPauses = u.fake.selfPauses;
    }
  }
  return {
    report: await simReport(o.dbUrl, started),
    tally: units.map((u) => u.tally),
    prep,
    started,
  };
}
