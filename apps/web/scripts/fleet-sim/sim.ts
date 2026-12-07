import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ForecastPayload } from "../../../../supabase/functions/_shared/planner/handler.ts";
import type { PlannerInput } from "../../../../supabase/functions/_shared/planner/types.ts";
import {
  type CommitTodaySummary,
  dockPeaks,
  NET_OPS_ID,
  NET_ORG_ID,
  SIM_ORG_ID,
  type NetworkReport,
  type NetworkTally,
  type PrepSummary,
  type PrepTanks,
  type Report,
  type RobotTally,
} from "../../src/lib/fleet-sim/config.ts";
import { simRuns, simWeek, type SimDayKind } from "../../src/lib/fleet-sim/weather.ts";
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

/**
 * A new random password for each of the org's robot accounts (kept in memory
 * only; nobody else knows it).
 */
async function newPasswords(
  dbUrl: string,
  org: string,
  robots: { user_id: string }[],
): Promise<Map<string, string>> {
  const passwords = new Map(robots.map((r) => [r.user_id, randomBytes(24).toString("base64url")]));
  const values = robots.map((r) => `(${lit(r.user_id)}::uuid, ${lit(passwords.get(r.user_id)!)})`);
  const changed = lastLine(
    await psql(
      dbUrl,
      `with v(id, pw) as (values ${values.join(", ")}),
       x as (
         update auth.users u
         set encrypted_password = extensions.crypt(v.pw, extensions.gen_salt('bf')), updated_at = now()
         from v join public.robot rb on rb.auth_user_id = v.id and rb.org_id = ${lit(org)}
         where u.id = v.id
         returning u.id)
       select count(*) from x;`,
    ),
  );
  if (Number(changed) !== robots.length) throw new Error("could not set the sim robots' passwords");
  return passwords;
}

export interface RefreshResult {
  org_id: string;
  /** Scheduled requests whose days passed without the robots, cancelled. */
  cancelled: number;
  visits_cancelled: number;
  visits_added: number;
  visits_open: number;
  /** Cells with the synthetic forecast; cells_shared: left alone (another org's parcel in them). */
  cells: { lat: number; lon: number }[];
  cells_shared: { lat: number; lon: number }[];
  /** Today and the next nine days of the sim's weather. */
  week: { day: string; kind: SimDayKind }[];
}

/**
 * The daily refresh of a sim org (refresh.sql: stale work, planned visits,
 * the synthetic cells), then the synthetic forecast of each cell
 * (lib/fleet-sim/weather.ts) through record_weather_forecast, the Edge
 * Function's way.
 */
export async function refreshSim(
  dbUrl: string,
  org: string,
  now = new Date(),
): Promise<RefreshResult> {
  const sql = [
    "begin;",
    `select set_config('fleet_sim.org', ${lit(org)}, true);`,
    readFileSync(join(here, "refresh.sql"), "utf8"),
    "commit;",
  ].join("\n");
  const r = JSON.parse(lastLine(await psql(dbUrl, sql))) as Omit<RefreshResult, "week">;
  const { past, current } = simRuns(now);
  if (r.cells.length) {
    const calls = r.cells.flatMap((c) =>
      [past, current].map(
        (run) =>
          `select public.record_weather_forecast(${lit(
            JSON.stringify({ ...run, grid_lat: c.lat, grid_lon: c.lon }),
          )}::jsonb);`,
      ),
    );
    await psql(dbUrl, ["begin;", ...calls, "commit;"].join("\n"));
  }
  return { ...r, week: simWeek(now) };
}

/** Yesterday 20:05 Istanbul (UTC+3): the nightly plan's moment for today. */
export function lastNight(now: Date): Date {
  const local = new Date(now.getTime() + 3 * 3_600_000);
  return new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - 1, 17, 5),
  );
}

interface Claim {
  skipped?: string;
  run_id?: string;
  input?: Omit<PlannerInput, "verdicts"> & { commit: boolean };
  forecast?: ForecastPayload;
}

/**
 * `fleet-sim commit-today`: today's work for a sim org now, instead of after
 * tonight's plan. The planner never commits the same day; here its own code
 * runs on a clock set to yesterday 20:05 (as the nightly plan that should have
 * committed today), on the sim's synthetic weather as it stood then:
 * fleet_planner_claim with that clock (the run is recorded with it), the
 * engine with the commit on (the real nightly of yesterday has run, which
 * would otherwise keep today closed), fleet_planner_apply with commit_day
 * today. Nothing is sent or paused by this run (its clock is in the past);
 * the planner of every ten minutes sends today's jobs as the robots come
 * online. A request made today still waits for tomorrow (its earliest day).
 * Sim orgs only.
 */
export async function commitToday(
  dbUrl: string,
  org: string,
  now = new Date(),
): Promise<CommitTodaySummary> {
  if (org !== SIM_ORG_ID && org !== NET_ORG_ID) throw new Error(`${org} is not a sim org`);
  const asOf = lastNight(now);
  const today = new Date(now.getTime() + 3 * 3_600_000).toISOString().slice(0, 10);

  // The synthetic forecast as it stood last night (the cells refresh gave the
  // sim), and as it stands now: the jobs go out only on a forecast of the
  // last 12 hours.
  const cells = JSON.parse(
    lastLine(
      await psql(
        dbUrl,
        `select coalesce(json_agg(json_build_object('lat', c.grid_lat, 'lon', c.grid_lon)), '[]')
         from private.forecast_synthetic_cell c where c.org_id = ${lit(org)};`,
      ),
    ),
  ) as { lat: number; lon: number }[];
  if (cells.length) {
    const runs = [simRuns(asOf).current, simRuns(now).current];
    await psql(
      dbUrl,
      [
        "begin;",
        ...cells.flatMap((c) =>
          runs.map(
            (run) =>
              `select public.record_weather_forecast(${lit(
                JSON.stringify({ ...run, grid_lat: c.lat, grid_lon: c.lon }),
              )}::jsonb);`,
          ),
        ),
        "commit;",
      ].join("\n"),
    );
  }

  // The planner of every ten minutes may be running: a few seconds' wait.
  let claim: Claim = {};
  for (let attempt = 0; attempt < 12; attempt++) {
    claim = JSON.parse(
      lastLine(
        await psql(
          dbUrl,
          `select public.fleet_planner_claim(${lit(org)}::uuid, 'manual', ${lit(asOf.toISOString())}::timestamptz);`,
        ),
      ),
    ) as Claim;
    if (claim.skipped !== "busy") break;
    await new Promise((done) => setTimeout(done, 5_000));
  }
  if (claim.skipped || !claim.run_id || !claim.input)
    throw new Error(`planner: ${claim.skipped ?? "empty claim"}`);
  const runId = claim.run_id;
  try {
    // Loaded here: under tsx the planner's files (outside this package) are
    // CommonJS, whose named exports a static import does not always see.
    const { plan } = await import("../../../../supabase/functions/_shared/planner/engine.ts");
    const { DEFAULT_SLOT_FNS, multiServiceInputs, slotInputs, verdictsFrom } =
      await import("../../../../supabase/functions/_shared/planner/handler.ts");
    const claimed = { ...claim.input, commit: true, nightlyDone: false };
    const base: PlannerInput = {
      ...claimed,
      verdicts: verdictsFrom(claim.forecast, claimed.now),
      ...multiServiceInputs(claimed, claim.forecast, true),
    };
    const output = plan({ ...base, ...slotInputs(claimed, claim.forecast, DEFAULT_SLOT_FNS) });
    // Its clock is last night: nothing goes out, nothing is paused or resumed.
    const result = { ...output, dispatchRequestIds: [], pauseMissionIds: [], resumeMissionIds: [] };
    await psql(
      dbUrl,
      [
        "begin;",
        `update public.plan_run set commit_day = ${lit(today)}::date, reason = 'fleet_sim_commit_today'
         where id = ${lit(runId)}::uuid and status = 'running';`,
        `select public.fleet_planner_apply(${lit(runId)}::uuid, ${lit(JSON.stringify(result))}::jsonb);`,
        "commit;",
      ].join("\n"),
    );
    const warnings: Record<string, number> = {};
    for (const w of output.warnings) warnings[w.code] = (warnings[w.code] ?? 0) + 1;
    const counts = JSON.parse(
      lastLine(
        await psql(
          dbUrl,
          `with mine as (
             select r.id, t.code, (r.created_at at time zone 'Europe/Istanbul')::date as made,
                    exists (select 1 from public.plan_assignment a
                            where a.service_request_id = r.id and a.start_day = ${lit(today)}::date
                              and a.status in ('committed', 'dispatched')) as today
             from public.service_request r
             join public.service_type t on t.id = r.service_type_id
             where r.org_id = ${lit(org)}::uuid and r.status in ('requested', 'scheduled'))
           select json_build_object(
             'committed', coalesce((select json_object_agg(code, n) from (
                 select code, count(*) n from mine where today group by code) x), '{}'),
             'created_today', (select count(*) from mine where not today and made = ${lit(today)}::date),
             'other', (select count(*) from mine where not today and made <> ${lit(today)}::date));`,
        ),
      ),
    ) as { committed: Record<string, number>; created_today: number; other: number };
    // Today's work goes out with the next planner run, not in ten minutes.
    await psql(
      dbUrl,
      `select private.fleet_planner_poke(${lit(org)}::uuid, 'fleet_sim_commit_today');`,
    );
    return {
      org_id: org,
      run_id: runId,
      as_of: asOf.toISOString(),
      today,
      committed: counts.committed,
      not_today: { created_today: counts.created_today, other: counts.other },
      warnings,
    };
  } catch (err) {
    const why = err instanceof Error ? err.message.slice(0, 60) : "error";
    await psql(
      dbUrl,
      `select public.fleet_planner_fail(${lit(runId)}::uuid, ${lit(why.replace(/[^a-z0-9_ :]/gi, "_"))});`,
    ).catch(() => undefined);
    throw err;
  }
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

  const passwords = await newPasswords(o.dbUrl, SIM_ORG_ID, robots);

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

// --- the station network org (spec 2026-12-05-istasyon-agi-design.md §10) ---

export interface NetworkLoadResult {
  org_id: string;
  stations: number;
  depots: number;
  charge_slots: number;
  junctions: number;
  entries: number;
  paths: number;
  one_way: number;
  taught: number;
  network_km: number;
  new_paths: number;
  parcels: number;
  robots: number;
  homes: Record<string, number>;
  new_requests: number;
  open_requests: number;
  planner_enabled: boolean;
  network_enabled: boolean;
}

/** The network org "Filo sim ağ" in one transaction (network.sql); re-runnable. */
export async function loadNetwork(dbUrl: string): Promise<NetworkLoadResult> {
  const sql = ["begin;", readFileSync(join(here, "network.sql"), "utf8"), "commit;"].join("\n");
  return JSON.parse(lastLine(await psql(dbUrl, sql))) as NetworkLoadResult;
}

export async function networkReport(dbUrl: string, since: Date): Promise<NetworkReport> {
  const sql = [
    "begin read only;",
    `select set_config('fleet_sim.since', ${lit(since.toISOString())}, true);`,
    readFileSync(join(here, "network-report.sql"), "utf8"),
    "commit;",
  ].join("\n");
  return JSON.parse(lastLine(await psql(dbUrl, sql))) as NetworkReport;
}

/** SQL run as the network org's sim ops identity (its JWT claims, role authenticated). */
const asNetworkOps = (sql: string) =>
  [
    "begin;",
    `select set_config('request.jwt.claims', ${lit(
      JSON.stringify({ sub: NET_OPS_ID, role: "authenticated", aud: "authenticated" }),
    )}, true);`,
    "set local role authenticated;",
    sql,
    "commit;",
  ].join("\n");

/**
 * `run --approve-relocations`: the planner's open relocation proposals of the
 * network org, approved through the ops function (ops_decide_relocation), as
 * a person does on the plan screen. Returns the robots' names.
 */
export async function approveRelocations(dbUrl: string): Promise<string[]> {
  const out = await psql(
    dbUrl,
    asNetworkOps(
      `select rb.name, public.ops_decide_relocation(r.id, true, 'fleet-sim --approve-relocations') is null
       from public.robot_relocation r join public.robot rb on rb.id = r.robot_id
       where r.org_id = ${lit(NET_ORG_ID)} and r.origin = 'planner' and r.status = 'proposed'
       order by r.proposed_at, rb.name;`,
    ),
  );
  return out
    .split("\n")
    .filter((l) => l.includes("|"))
    .map((l) => l.split("|")[0]);
}

interface NetRobot {
  id: string;
  name: string;
  user_id: string;
  email: string;
  /** The station it is at (current, else home): its dock name and point. */
  dock: string | null;
  at: { lat: number; lon: number } | null;
  travel_kmh: number;
  battery_work_min: number;
  charge_min: number;
  mow_rate_m2_h: number;
}

export interface RunNetworkOptions {
  dbUrl: string;
  url: string;
  anonKey: string;
  hours: number;
  /** Quick polls; with no clock the robots also drive at once. */
  fast: boolean;
  /** Tests: ms per 0.5 m of work instead of the real pace (not with fast or clock). */
  pointMs?: number;
  /** Approve the planner's relocation proposals (at the start, then every minute; fast: every second). */
  approveRelocations: boolean;
  /**
   * A simulated day: the robots' clock (ms). They drive, charge and wait by
   * it (the work and walk minutes of the planner) while `day` moves it and
   * plans; the run ends when `day` ends (or after `hours`).
   */
  clock?: () => number;
  day?: () => Promise<void>;
  log?: (line: string) => void;
}

export interface RunNetworkResult {
  report: NetworkReport;
  tally: NetworkTally[];
  /** Most robots docked at once per station by the robots' own dockings. */
  docked: { station: string; name: string; slots: number; peak: number }[];
  approved: string[];
  /** Every docking of the run (robot, station dock name, from, to by the robots' clock). */
  dockings: { robot: string; station: string; from: number; to: number | null }[];
  started: Date;
}

/**
 * Runs the network org's robots: each one transit-capable with the model's
 * battery and speeds, starting docked at its station; it takes its orders
 * (transit legs and jobs with order.dock), walks the routes, docks, charges,
 * refuses orders while charging, and on a low battery walks its job's dock
 * route. With approveRelocations, proposals are approved as they appear.
 */
export async function runNetworkSim(o: RunNetworkOptions): Promise<RunNetworkResult> {
  const log = o.log ?? ((line: string) => console.log(line));
  const started = new Date();
  let stopAt = started.getTime() + o.hours * 3_600_000;

  const robots = JSON.parse(
    lastLine(
      await psql(
        o.dbUrl,
        `select coalesce(json_agg(json_build_object('id', rb.id, 'name', rb.name, 'user_id', rb.auth_user_id,
           'email', u.email, 'dock', case when st.id is not null then private.station_dock_name(st.id) end,
           'at', case when st.id is not null then json_build_object(
             'lat', extensions.st_y(st.location), 'lon', extensions.st_x(st.location)) end,
           'travel_kmh', md.travel_kmh, 'battery_work_min', md.battery_work_min, 'charge_min', md.charge_min,
           'mow_rate_m2_h', coalesce(sm.area_rate_m2_h, md.mow_rate_m2_h, 600)) order by rb.name), '[]'::json)
         from public.robot rb join auth.users u on u.id = rb.auth_user_id
         join public.robot_model md on md.id = rb.robot_model_id
         left join public.station st on st.id = coalesce(rb.current_station_id, rb.home_station_id) and st.active
         left join lateral (select x.area_rate_m2_h from public.service_type_robot_model x
                            where x.robot_model_id = rb.robot_model_id and x.org_id = rb.org_id
                            order by x.sort_order limit 1) sm on true
         where rb.org_id = ${lit(NET_ORG_ID)} and rb.active;`,
      ),
    ),
  ) as NetRobot[];
  if (robots.length === 0)
    throw new Error("no network sim robots: run `fleet-sim load --network` first");
  const stations = JSON.parse(
    lastLine(
      await psql(
        o.dbUrl,
        `select coalesce(json_agg(json_build_object('dock', private.station_dock_name(s.id), 'name', s.name,
           'slots', s.charge_slots) order by s.name), '[]'::json)
         from public.station s where s.org_id = ${lit(NET_ORG_ID)} and s.active;`,
      ),
    ),
  ) as { dock: string; name: string; slots: number }[];

  const passwords = await newPasswords(o.dbUrl, NET_ORG_ID, robots);
  const units = robots.map((r) => ({
    robot: r,
    tally: {
      name: r.name,
      done: 0,
      aborted: 0,
      refused: 0,
      errors: 0,
      routeKm: 0,
      dockTrips: 0,
    } as NetworkTally,
    fake: new FakeRobot({
      email: r.email,
      password: passwords.get(r.user_id)!,
      robotId: r.id,
      url: o.url,
      anonKey: o.anonKey,
      live: true,
      workWidthM: WORK_WIDTH_M.maraba_i,
      // Paced: the model's minutes (transit.mowRateM2H, travelKmh); the
      // point pace only says "paced" on the wall clock.
      pointMs: o.clock ? 0 : o.fast ? 0 : (o.pointMs ?? REAL_POINT_MS),
      pollIntervalMs: o.fast ? 1_000 : 15_000,
      // A simulated day's clock runs some hundred times the wall clock: a
      // state every half second keeps the battery the planner reads current.
      heartbeatMs: o.clock ? 500 : o.fast ? 5_000 : 60_000,
      ...(o.clock ? { clock: o.clock } : {}),
      transit: {
        dock: r.dock,
        ...(r.at ? { at: r.at } : {}),
        travelKmh: Number(r.travel_kmh),
        battery: { workMin: Number(r.battery_work_min), chargeMin: Number(r.charge_min) },
        mowRateM2H: Number(r.mow_rate_m2_h),
      },
    }),
  }));
  passwords.clear();

  const approved: string[] = [];
  let approving = o.approveRelocations;
  const approve = async () => {
    try {
      for (const name of await approveRelocations(o.dbUrl)) {
        approved.push(name);
        log(`relocation of ${name} approved (fleet-sim --approve-relocations)`);
      }
    } catch (e) {
      log(`approving relocations: ${String(e).slice(0, 200)}`);
    }
  };
  let approvals: Promise<void> = Promise.resolve();

  try {
    for (const u of units) {
      await u.fake.start();
      await u.fake.reportIdle();
    }
    log(
      `${units.length} network robots online until ${new Date(stopAt).toISOString()}` +
        (o.clock ? " (simulated day)" : o.fast ? " (fast)" : ""),
    );
    if (approving) {
      await approve();
      approvals = (async () => {
        while (approving) {
          await new Promise((r) => setTimeout(r, o.fast || o.clock ? 1_000 : 60_000));
          if (approving) await approve();
        }
      })();
    }
    // The simulated day: its end ends the run (a short grace for the last orders).
    const dayDone = o.day
      ? o.day().then(
          () => {
            stopAt = Math.min(stopAt, Date.now() + 2_000);
            for (const u of units) u.fake.endAt(stopAt);
          },
          (e: unknown) => {
            stopAt = Date.now();
            for (const u of units) u.fake.endAt(stopAt);
            throw e;
          },
        )
      : Promise.resolve();

    await Promise.all([
      dayDone,
      ...units.map(async (u) => {
        while (Date.now() < stopAt - 1_000) {
          try {
            const r = await u.fake.runNextOrder({ timeoutMs: stopAt - Date.now(), stopAt });
            if (r.outcome === "done") u.tally.done += 1;
            else if (r.outcome === "rejected") u.tally.refused += 1;
            else u.tally.aborted += 1;
            log(
              `${u.robot.name}: order ${r.orderId.slice(0, 8)} ${u.fake.lastType ?? ""} ${r.outcome}` +
                (u.fake.dockedAt ? ` (docked ${u.fake.dockedAt})` : ""),
            );
          } catch (e) {
            const message = e instanceof Error ? e.message : String(e);
            if (Date.now() >= stopAt - 1_000 || message === "fake robot: no order") break;
            u.tally.errors += 1;
            log(`${u.robot.name}: ${message.slice(0, 200)}`);
            await new Promise((r) => setTimeout(r, o.fast || o.clock ? 1_000 : 30_000));
          }
        }
      }),
    ]);
  } finally {
    approving = false;
    await approvals;
    for (const u of units) await u.fake.stop().catch(() => undefined);
  }
  for (const u of units) {
    for (const e of u.fake.errors) log(`${u.robot.name}: ${e.slice(0, 200)}`);
    u.tally.errors += u.fake.errors.length;
    u.tally.routeKm = Math.round(u.fake.routeM) / 1000;
    u.tally.dockTrips = u.fake.dockTrips;
  }
  const end = o.clock ? o.clock() : Date.now();
  const peaks = dockPeaks(
    units.flatMap((u) => u.fake.dockLog),
    end,
  );
  return {
    report: await networkReport(o.dbUrl, started),
    tally: units.map((u) => u.tally),
    docked: stations.map((s) => ({
      station: s.dock,
      name: s.name,
      slots: s.slots,
      peak: peaks.get(s.dock) ?? 0,
    })),
    approved,
    dockings: units.flatMap((u) => u.fake.dockLog.map((d) => ({ robot: u.robot.name, ...d }))),
    started,
  };
}
