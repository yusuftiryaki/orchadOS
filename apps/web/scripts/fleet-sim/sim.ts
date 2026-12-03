import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SIM_ORG_ID, type Report, type RobotTally } from "../../src/lib/fleet-sim/config.ts";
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
  new_requests: number;
  open_requests: number;
  planner_enabled: boolean;
}

export async function loadSim(
  dbUrl: string,
  o: { parcels: number; robots: number },
): Promise<LoadResult> {
  const sql = [
    "begin;",
    `select set_config('fleet_sim.parcels', ${lit(String(o.parcels))}, true),`,
    `  set_config('fleet_sim.robots', ${lit(String(o.robots))}, true);`,
    readFileSync(join(here, "load.sql"), "utf8"),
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
}

interface Station {
  lat: number;
  lon: number;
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
  log?: (line: string) => void;
  /** After every robot is online (an idle state sent): the local test plans here. */
  onStarted?: () => Promise<void>;
}

export interface RunSimResult {
  report: Report;
  tally: RobotTally[];
  started: Date;
}

// MARABA-I: 0.5 m cut (lanes 0.4 m apart in the fake), ~0.45 m/s: one 0.5 m
// point every ~1.1 s is ~650 m²/h, near the model's 600 m²/h with turns.
const REAL_POINT_MS = 1110;
const WORK_WIDTH_M = 0.5;

/**
 * Runs the sim org's robots for `hours`: each takes its orders, drives them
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
           'email', u.email) order by rb.name), '[]'::json)
         from public.robot rb join auth.users u on u.id = rb.auth_user_id
         where rb.org_id = ${lit(SIM_ORG_ID)} and rb.active;`,
      ),
    ),
  ) as SimRobot[];
  if (robots.length === 0) throw new Error("no sim robots: run `fleet-sim load` first");
  const station = JSON.parse(
    lastLine(
      await psql(
        o.dbUrl,
        `select json_build_object('lat', extensions.st_y(location), 'lon', extensions.st_x(location))
         from public.station where org_id = ${lit(SIM_ORG_ID)} and active order by id limit 1;`,
      ),
    ) || "null",
  ) as Station | null;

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
      workWidthM: WORK_WIDTH_M,
      pointMs: o.fast ? 0 : (o.pointMs ?? REAL_POINT_MS),
      pollIntervalMs: o.fast ? 1_000 : 15_000,
      heartbeatMs: o.fast ? 5_000 : 60_000,
      home: station ?? undefined,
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
            const r = await u.fake.runNextOrder({ timeoutMs: stopAt - Date.now(), stopAt });
            if (r.outcome === "done") u.tally.done += 1;
            else u.tally.aborted += 1;
            log(`${u.robot.name}: order ${r.orderId.slice(0, 8)} ${r.outcome}`);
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
  return { report: await simReport(o.dbUrl, started), tally: units.map((u) => u.tally), started };
}
