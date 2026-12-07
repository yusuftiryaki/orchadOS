import { spawn } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { psql } from "../../scripts/fleet-sim/sim.ts";
import { PASSWORD, serviceClient } from "./fixtures";

// Lock order of the station network's legs lock (migration
// 20261211100600_fleet_legs_lock_order.sql): the planner's apply and the
// minute job take the org's legs lock (private.fleet_legs_lock) and then lock
// order rows; a robot call that changes its order's status must take the legs
// lock before it locks the order's row, or the two deadlock (one fleet sim run
// in twenty did). Here a session holds the legs lock as an apply does, the
// robot's call goes in another session, and while the call waits the order's
// row must still be free (an apply could take it). A heartbeat that changes
// no status does not wait for the legs lock at all.

const env = inject("supabase");
const DB_URL =
  process.env.FLEET_SIM_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const testing = createClient<any, "testing">(env.url, env.serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
  db: { schema: "testing" },
});

const EMAIL = "legs-lock-1@robots.orchados.invalid";
// testing.seed_station_network_sim's org and robot (supabase/testing/network.sql).
const ORG = "fd000000-0000-4000-8000-000000000001";
const ROBOT = "fd000000-0000-4000-8000-000000000401";
const MISSION = "fd000000-0000-4000-8000-0000000009b1";

let authUser = "";
let seq = Date.now() * 1000;

/** An open psql session: SQL goes in as it is sent; close() ends it. */
function session() {
  const child = spawn("psql", [DB_URL, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1"], {
    stdio: ["pipe", "pipe", "pipe"],
  });
  let out = "";
  let err = "";
  child.stdout.on("data", (d: Buffer) => (out += d.toString()));
  child.stderr.on("data", (d: Buffer) => (err += d.toString()));
  const closed = new Promise<{ code: number | null; out: string; err: string }>((resolve) =>
    child.on("close", (code) => resolve({ code, out, err })),
  );
  return {
    send: (sql: string) => child.stdin.write(`${sql}\n`),
    out: () => out,
    closed,
    close: () => {
      child.stdin.end();
      return closed;
    },
  };
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function until(cond: () => Promise<boolean> | boolean, what: string, ms = 10_000) {
  const end = Date.now() + ms;
  while (!(await cond())) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await pause(50);
  }
}

const message = (body: Record<string, unknown>) =>
  JSON.stringify({
    schema: "orchados.robot/1",
    robot_id: ROBOT,
    ts: new Date().toISOString(),
    ...body,
  });

/** A robot RPC as the robot's Auth user (its JWT claims, role authenticated). */
const asRobot = (call: string) =>
  [
    "begin;",
    `select set_config('request.jwt.claims', '${JSON.stringify({ sub: authUser, role: "authenticated", aud: "authenticated" })}', true) is not null;`,
    "set local role authenticated;",
    `select ${call} is null;`,
    "commit;",
  ].join("\n");

const ack = () =>
  `public.robot_ack_order('${message({ order_id: MISSION, accepted: true, reason: null, work_width_m: 0.5, agent_version: "lock-test" })}'::jsonb)`;
const report = (state: string) =>
  `public.robot_report_state('${message({ order_id: MISSION, seq: ++seq, mission_state: state })}'::jsonb)`;
const finish = () =>
  `public.robot_finish_order('${message({ order_id: MISSION, outcome: "done", last_chunk_seq: -1, message: "" })}'::jsonb)`;

const status = async () =>
  (await psql(DB_URL, `select status from public.robot_mission where id = '${MISSION}';`)).trim();

const legsLockWaiters = async () =>
  Number(
    await psql(
      DB_URL,
      `select count(*) from pg_locks l join pg_stat_activity a on a.pid = l.pid
       where l.locktype = 'advisory' and not l.granted and a.query like '%robot\\_%';`,
    ),
  );

/** Is the order's row free (FOR UPDATE NOWAIT, as an apply locks it)? */
const rowFree = () =>
  psql(
    DB_URL,
    `begin; select status from public.robot_mission where id = '${MISSION}' for update nowait; rollback;`,
  ).then(
    () => "free",
    (e: unknown) => String(e),
  );

/**
 * A session holds the org's legs lock (as an apply does) while the robot's
 * call runs in another; returns whether the order's row was free while the
 * call waited, and the call's end.
 */
async function callWhileLegsLocked(call: string) {
  const holder = session();
  holder.send(`begin; select private.fleet_legs_lock('${ORG}') is null; select 'held';`);
  await until(() => holder.out().includes("held"), "the legs lock");
  const robot = session();
  robot.send(asRobot(call));
  await until(async () => (await legsLockWaiters()) > 0, "the call to wait for the legs lock");
  const row = await rowFree();
  holder.send("commit;");
  await holder.close();
  const end = await robot.close();
  return { row, end };
}

beforeAll(async () => {
  const admin = serviceClient();
  const { data: list } = await admin.auth.admin.listUsers({ perPage: 1000 });
  const stale = list?.users.find((u) => u.email === EMAIL);
  await testing.rpc("purge_station_network_sim");
  if (stale) await admin.auth.admin.deleteUser(stale.id);
  const { data, error } = await admin.auth.admin.createUser({
    email: EMAIL,
    password: PASSWORD,
    email_confirm: true,
    app_metadata: { robot: true },
  });
  if (error) throw error;
  authUser = data.user.id;
  const seeded = await testing.rpc("seed_station_network_sim", {
    p_robot_user: authUser,
    p_created_at: new Date(Date.now() - 20 * 86_400_000).toISOString(),
  });
  if (seeded.error) throw new Error(JSON.stringify(seeded.error));
  // A transit order (no plan legs): only its status moves here.
  await psql(
    DB_URL,
    `insert into public.robot_mission (id, org_id, robot_id, kind, site, mission)
     values ('${MISSION}', '${ORG}', '${ROBOT}', 'transit',
       '{"type": "FeatureCollection", "features": []}', '{"type": "transit"}');`,
  );
}, 60_000);

afterAll(async () => {
  await testing.rpc("purge_station_network_sim");
  if (authUser) await serviceClient().auth.admin.deleteUser(authUser);
});

describe("station network: the legs lock before the order's row", () => {
  it("robot_ack_order waits for the legs lock with the order's row free", async () => {
    const { row, end } = await callWhileLegsLocked(ack());
    expect(end.err).toBe("");
    expect(row).toBe("free");
    expect(await status()).toBe("accepted");
  });

  it("robot_report_state moving the order to running waits with the row free", async () => {
    const { row, end } = await callWhileLegsLocked(report("running"));
    expect(end.err).toBe("");
    expect(row).toBe("free");
    expect(await status()).toBe("running");
  });

  it("a heartbeat that changes no status does not wait for the legs lock", async () => {
    const holder = session();
    holder.send(`begin; select private.fleet_legs_lock('${ORG}') is null; select 'held';`);
    await until(() => holder.out().includes("held"), "the legs lock");
    const robot = session();
    robot.send(asRobot(report("running")));
    const end = await Promise.race([robot.close(), pause(5_000).then(() => null)]);
    holder.send("commit;");
    await holder.close();
    expect(end, "the heartbeat waited for the legs lock").not.toBeNull();
    expect(end!.err).toBe("");
    expect(await status()).toBe("running");
  });

  it("robot_report_state pausing the order waits with the row free", async () => {
    const { row, end } = await callWhileLegsLocked(report("paused"));
    expect(end.err).toBe("");
    expect(row).toBe("free");
    expect(await status()).toBe("paused");
  });

  it("robot_finish_order waits for the legs lock with the order's row free", async () => {
    const { row, end } = await callWhileLegsLocked(finish());
    expect(end.err).toBe("");
    expect(row).toBe("free");
    expect(await status()).toBe("done");
  });
});
