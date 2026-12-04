import { describe, expect, it } from "vitest";
import {
  CF_TURN_API,
  STUN_SERVER,
  TURN_TTL_S,
  handleRobotVideo,
  normaliseIceServers,
  type FetchLike,
} from "../../../../../supabase/functions/_shared/robot-video.ts";
import { handleSnapshotPurge } from "../../../../../supabase/functions/_shared/robot-snapshot-purge.ts";

// The robot-video and robot-snapshot-purge Edge Functions with a mocked
// fetch: who may call them, the RPC answers mapped to HTTP, STUN always and
// Cloudflare TURN only with both secrets (and STUN alone when TURN fails),
// and the purge's objects-then-rows order.

const ENV = { SUPABASE_URL: "http://db.test", SUPABASE_ANON_KEY: "anon" };
const TURN_ENV = { ...ENV, CF_TURN_KEY_ID: "key-1", CF_TURN_KEY_API_TOKEN: "token-1" };
const ROBOT = "92000000-0000-4000-8000-000000000001";
const SESSION = "66666666-6666-4666-8666-666666666666";
const SESSION_ANSWER = { session_id: SESSION, expires_at: "2026-12-04T08:07:00Z" };

function token(claims: Record<string, unknown>): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b64({ alg: "HS256" })}.${b64(claims)}.sig`;
}
const STAFF = token({ sub: "a0000000-0000-4000-8000-000000000005", role: "authenticated" });
const DEMO = token({ sub: "x", role: "authenticated", app_metadata: { demo: true } });

type Call = { url: string; init?: RequestInit };

function fakeFetch(routes: Record<string, () => Response | Promise<Response>>) {
  const calls: Call[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push({ url, init });
    const key = Object.keys(routes).find((k) => url.includes(k));
    if (!key) throw new Error(`unexpected ${url}`);
    return routes[key]();
  };
  return { calls, fetchImpl };
}

const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function post(body: unknown, bearer: string | null = STAFF) {
  return new Request("http://edge.test/robot-video", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
    },
    body: JSON.stringify(body),
  });
}

const user = () => ok({ id: "a0000000-0000-4000-8000-000000000005" });

describe("robot-video", () => {
  it("opens a session with STUN only when the TURN secrets are missing", async () => {
    const { calls, fetchImpl } = fakeFetch({
      "/auth/v1/user": user,
      "/rpc/ops_robot_video_open": () => ok(SESSION_ANSWER),
    });
    const res = await handleRobotVideo(post({ action: "open", robot_id: ROBOT }), {
      env: ENV,
      fetchImpl,
      log: () => undefined,
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ...SESSION_ANSWER, ice_servers: [STUN_SERVER] });
    // The decision is the database's, with the caller's own token.
    const open = calls.find((c) => c.url.endsWith("/rpc/ops_robot_video_open"))!;
    expect((open.init!.headers as Record<string, string>).authorization).toBe(`Bearer ${STAFF}`);
    expect(JSON.parse(String(open.init!.body))).toEqual({ p_robot_id: ROBOT });
    expect(calls.some((c) => c.url.startsWith(CF_TURN_API))).toBe(false);
  });

  it("adds short-lived Cloudflare TURN credentials when both secrets are set", async () => {
    const { calls, fetchImpl } = fakeFetch({
      "/auth/v1/user": user,
      "/rpc/robot_video_session": () => ok(SESSION_ANSWER),
      [CF_TURN_API]: () =>
        ok({
          iceServers: [
            {
              urls: [
                "stun:stun.cloudflare.com:3478",
                "turn:turn.cloudflare.com:3478?transport=udp",
                "turn:turn.cloudflare.com:53?transport=udp",
                "turns:turn.cloudflare.com:443?transport=tcp",
              ],
              username: "u-1",
              credential: "c-1",
            },
          ],
        }),
    });
    const res = await handleRobotVideo(post({ action: "ice", session_id: SESSION }), {
      env: TURN_ENV,
      fetchImpl,
      log: () => undefined,
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ice_servers: unknown[] };
    expect(body.ice_servers).toEqual([
      STUN_SERVER,
      {
        urls: [
          "stun:stun.cloudflare.com:3478",
          "turn:turn.cloudflare.com:3478?transport=udp",
          "turns:turn.cloudflare.com:443?transport=tcp",
        ],
        username: "u-1",
        credential: "c-1",
      },
    ]);
    const turn = calls.find((c) => c.url.startsWith(CF_TURN_API))!;
    expect(turn.url).toBe(`${CF_TURN_API}/key-1/credentials/generate-ice-servers`);
    expect((turn.init!.headers as Record<string, string>).authorization).toBe("Bearer token-1");
    expect(JSON.parse(String(turn.init!.body))).toEqual({ ttl: TURN_TTL_S });
  });

  it("falls back to STUN when the TURN call fails, and logs no secret", async () => {
    const logs: string[] = [];
    const { fetchImpl } = fakeFetch({
      "/auth/v1/user": user,
      "/rpc/ops_robot_video_open": () => ok(SESSION_ANSWER),
      [CF_TURN_API]: () => ok({ errors: ["nope"] }, 401),
    });
    const res = await handleRobotVideo(post({ action: "open", robot_id: ROBOT }), {
      env: TURN_ENV,
      fetchImpl,
      log: (c) => logs.push(c),
    });
    expect(((await res.json()) as { ice_servers: unknown }).ice_servers).toEqual([STUN_SERVER]);
    expect(logs).toEqual(["turn_http_401"]);
    expect(logs.join(" ")).not.toMatch(/token-1|key-1/);
  });

  it("refuses a demo visitor before any RPC", async () => {
    const { calls, fetchImpl } = fakeFetch({ "/auth/v1/user": user });
    const res = await handleRobotVideo(post({ action: "open", robot_id: ROBOT }, DEMO), {
      env: ENV,
      fetchImpl,
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "demo_read_only" });
    expect(calls.map((c) => c.url)).toEqual(["http://db.test/auth/v1/user"]);
  });

  it("answers 401 without a valid token and 400 for a bad body", async () => {
    expect(
      (await handleRobotVideo(post({ action: "open", robot_id: ROBOT }, null), { env: ENV }))
        .status,
    ).toBe(401);
    const refused = fakeFetch({ "/auth/v1/user": () => ok({}, 401) });
    expect(
      (
        await handleRobotVideo(post({ action: "open", robot_id: ROBOT }), {
          env: ENV,
          fetchImpl: refused.fetchImpl,
        })
      ).status,
    ).toBe(401);
    const { fetchImpl } = fakeFetch({ "/auth/v1/user": user });
    for (const body of [{ action: "open", robot_id: "x" }, { action: "watch" }, null]) {
      expect((await handleRobotVideo(post(body), { env: ENV, fetchImpl })).status).toBe(400);
    }
  });

  it.each([
    [{ code: "22023", details: "live" }, 400, { error: "invalid_input", detail: "live" }],
    [{ code: "22023", details: "other" }, 400, { error: "invalid_input" }],
    [{ code: "P0002" }, 404, { error: "not_found" }],
    [{ code: "42501" }, 403, { error: "forbidden" }],
    [{ code: "P0001" }, 409, { error: "invalid_status" }],
    [{ code: "XX000" }, 500, { error: "failed" }],
  ])("maps the RPC's %o to %i", async (error, status, body) => {
    const { fetchImpl } = fakeFetch({
      "/auth/v1/user": user,
      "/rpc/robot_video_session": () => ok(error, 400),
    });
    const res = await handleRobotVideo(post({ action: "ice", session_id: SESSION }), {
      env: ENV,
      fetchImpl,
      log: () => undefined,
    });
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual(body);
  });

  it("normalises Cloudflare's single-object answer", () => {
    expect(
      normaliseIceServers({
        iceServers: { urls: "turn:turn.cloudflare.com:3478", username: "u", credential: "c" },
      }),
    ).toEqual([{ urls: ["turn:turn.cloudflare.com:3478"], username: "u", credential: "c" }]);
    expect(normaliseIceServers(null)).toEqual([]);
  });
});

describe("robot-snapshot-purge", () => {
  const PURGE_ENV = {
    SUPABASE_URL: "http://db.test",
    SUPABASE_SERVICE_ROLE_KEY: "service",
    ORCHADOS_CRON_SECRET: "cron",
  };
  const purge = (headers: Record<string, string> = { "x-orchados-cron-secret": "cron" }) =>
    new Request("http://edge.test/robot-snapshot-purge", { method: "POST", headers, body: "{}" });

  it("deletes the objects through the Storage API, then the rows", async () => {
    const due = [
      { id: "s1", storage_path: "o/r/a.jpg", remove_object: true },
      { id: "s2", storage_path: "o/r/b.jpg", remove_object: false },
    ];
    let page = 0;
    const { calls, fetchImpl } = fakeFetch({
      "/rpc/robot_snapshot_purge_due": () => ok(page++ === 0 ? due : []),
      "/storage/v1/object/robot-snapshots": () => ok([{ name: "o/r/a.jpg" }]),
      "/rpc/robot_snapshot_purge_done": () => ok(2),
    });
    const res = await handleSnapshotPurge(purge(), {
      env: PURGE_ENV,
      fetchImpl,
      log: () => undefined,
    });
    expect(await res.json()).toEqual({ rows: 2, objects: 1 });
    expect(calls.map((c) => c.url.replace("http://db.test", ""))).toEqual([
      "/rest/v1/rpc/robot_snapshot_purge_due",
      "/storage/v1/object/robot-snapshots",
      "/rest/v1/rpc/robot_snapshot_purge_done",
    ]);
    const del = calls[1];
    expect(del.init!.method).toBe("DELETE");
    expect(JSON.parse(String(del.init!.body))).toEqual({ prefixes: ["o/r/a.jpg"] });
    expect(JSON.parse(String(calls[2].init!.body))).toEqual({ p_ids: ["s1", "s2"] });
  });

  it("deletes orphan objects (no row) through the Storage API, with no row call for them", async () => {
    const due = [
      { id: null, storage_path: "o/r/orphan.jpg", remove_object: true },
      { id: "s1", storage_path: "o/r/a.jpg", remove_object: true },
    ];
    let page = 0;
    const { calls, fetchImpl } = fakeFetch({
      "/rpc/robot_snapshot_purge_due": () => ok(page++ === 0 ? due : []),
      "/storage/v1/object/robot-snapshots": () => ok([]),
      "/rpc/robot_snapshot_purge_done": () => ok(1),
    });
    const res = await handleSnapshotPurge(purge(), {
      env: PURGE_ENV,
      fetchImpl,
      log: () => undefined,
    });
    expect(await res.json()).toEqual({ rows: 1, objects: 2 });
    expect(JSON.parse(String(calls[1].init!.body))).toEqual({
      prefixes: ["o/r/orphan.jpg", "o/r/a.jpg"],
    });
    expect(JSON.parse(String(calls[2].init!.body))).toEqual({ p_ids: ["s1"] });

    // Only orphans: no purge_done call at all.
    const only = fakeFetch({
      "/rpc/robot_snapshot_purge_due": () => ok([due[0]]),
      "/storage/v1/object/robot-snapshots": () => ok([]),
    });
    const res2 = await handleSnapshotPurge(purge(), {
      env: PURGE_ENV,
      fetchImpl: only.fetchImpl,
      log: () => undefined,
    });
    expect(await res2.json()).toEqual({ rows: 0, objects: 1 });
    expect(only.calls.some((c) => c.url.includes("purge_done"))).toBe(false);
  });

  it("keeps the rows when the objects could not be deleted", async () => {
    const { calls, fetchImpl } = fakeFetch({
      "/rpc/robot_snapshot_purge_due": () =>
        ok([{ id: "s1", storage_path: "o/r/a.jpg", remove_object: true }]),
      "/storage/v1/object/robot-snapshots": () => ok({ error: "x" }, 500),
    });
    const res = await handleSnapshotPurge(purge(), {
      env: PURGE_ENV,
      fetchImpl,
      log: () => undefined,
    });
    expect(res.status).toBe(500);
    expect(calls.some((c) => c.url.includes("purge_done"))).toBe(false);
  });

  it("takes the cron secret only, and refuses a demo token", async () => {
    expect((await handleSnapshotPurge(purge({}), { env: PURGE_ENV })).status).toBe(401);
    expect(
      (await handleSnapshotPurge(purge({ "x-orchados-cron-secret": "wrong" }), { env: PURGE_ENV }))
        .status,
    ).toBe(401);
    expect(
      (
        await handleSnapshotPurge(
          purge({ "x-orchados-cron-secret": "cron", authorization: `Bearer ${DEMO}` }),
          { env: PURGE_ENV },
        )
      ).status,
    ).toBe(403);
  });
});
