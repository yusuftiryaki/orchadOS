import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import type { Database } from "@/lib/database.types";
import type { Client } from "@/lib/supabase/types";
import { FakeRobot } from "../support/fake-robot";
import { FAKE_FRONT_JPEG } from "../support/fake-robot-images";
import { PASSWORD } from "./fixtures";

// Robot camera end to end on the local stack (spec 2026-12-04-filo-haritasi-
// design.md §5, §6): a fake robot reporting state.camera answers an ops photo
// request (live broadcast, and through robot_fetch_order when the broadcast
// is missed) by uploading a synthetic JPEG into its own folder of
// robot-snapshots and reporting it; ops read the photo with a signed URL, the
// owner sees nothing. The robot-video Edge Function opens a live view session
// for ops (STUN only: the local stack has no TURN secrets) and gives the
// robot its session; robot-snapshot-purge takes the cron secret only.

const ROBOT_EMAIL = "robot@example.com";
const options = { auth: { persistSession: false, autoRefreshToken: false } };

let ops: Client;
let owner: Client;
let robot: FakeRobot;
let robotId: string;

function anon() {
  return createClient<Database>(inject("supabase").url, inject("supabase").anonKey, options);
}

async function signedIn(email: string): Promise<{ client: Client; token: string }> {
  const client = anon();
  const { data, error } = await client.auth.signInWithPassword({ email, password: PASSWORD });
  if (error) throw error;
  return { client, token: data.session.access_token };
}

async function until<T>(read: () => Promise<T | null | undefined>, ms = 15_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (value) return value;
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 250));
  }
}

async function edge(name: string, token: string | null, body: unknown, headers = {}) {
  const res = await fetch(`${inject("supabase").url}/functions/v1/${name}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      apikey: inject("supabase").anonKey,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

// Requests to the same robot are 10 s apart (too_soon): age the earlier ones.
async function ageRequests() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const testing = createClient<any, "testing">(
    inject("supabase").url,
    inject("supabase").serviceRoleKey,
    { ...options, db: { schema: "testing" } },
  );
  const { error } = await testing.rpc("age_robot_camera_requests", {
    p_robot_id: robotId,
    p_seconds: 30,
  });
  if (error) throw error;
}

beforeAll(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const testing = createClient<any, "testing">(
    inject("supabase").url,
    inject("supabase").serviceRoleKey,
    {
      ...options,
      db: { schema: "testing" },
    },
  );
  const { data, error } = await testing.rpc("seed_robot_sim");
  if (error) throw error;
  robotId = (data as { robot_id: string }).robot_id;
  ops = (await signedIn("ops@example.com")).client;
  owner = (await signedIn("owner@example.com")).client;
  robot = new FakeRobot({
    email: ROBOT_EMAIL,
    password: PASSWORD,
    robotId,
    camera: { front: true },
  });
  await robot.start();
  await robot.reportIdle();
});

afterAll(async () => {
  await robot?.stop();
});

describe("robot camera", () => {
  it("a photo request reaches the robot, which uploads and reports it; ops see it, the owner does not", async () => {
    await ageRequests();
    const { data: requestId, error } = await ops.rpc("ops_robot_camera_request", {
      p_robot_id: robotId,
      p_kind: "front",
    });
    expect(error).toBeNull();
    const snap = await until(async () => {
      const { data } = await ops
        .from("robot_snapshot")
        .select("id, storage_path, bytes, kind, reason, request_id")
        .eq("request_id", requestId!)
        .maybeSingle();
      return data;
    });
    const bytes = Buffer.from(FAKE_FRONT_JPEG.base64, "base64");
    const sha = createHash("sha256").update(bytes).digest("hex");
    expect(snap).toMatchObject({ kind: "front", reason: "requested", bytes: bytes.length });
    expect(snap.storage_path).toMatch(new RegExp(`/${robotId}/${sha}\\.jpg$`));
    const { data: request } = await ops
      .from("robot_camera_request")
      .select("status, snapshot_id")
      .eq("id", requestId!)
      .single();
    expect(request).toEqual({ status: "done", snapshot_id: snap.id });

    // Ops read the image through a signed URL; the owner can neither read
    // the row nor sign the object.
    const signed = await ops.storage.from("robot-snapshots").createSignedUrl(snap.storage_path, 60);
    expect(signed.error).toBeNull();
    const image = Buffer.from(await (await fetch(signed.data!.signedUrl)).arrayBuffer());
    expect(createHash("sha256").update(image).digest("hex")).toBe(sha);
    const ownerRows = await owner.from("robot_snapshot").select("id");
    expect(ownerRows.data).toEqual([]);
    const ownerSign = await owner.storage
      .from("robot-snapshots")
      .createSignedUrl(snap.storage_path, 60);
    expect(ownerSign.data).toBeNull();
  });

  it("a robot that missed the broadcast gets the request from robot_fetch_order", async () => {
    await ageRequests();
    // A request written without a broadcast reaching the robot: the fake
    // robot's poll is the path.
    await robot.stop();
    const { data: requestId, error } = await ops.rpc("ops_robot_camera_request", {
      p_robot_id: robotId,
      p_kind: "front",
    });
    expect(error).toBeNull();
    const late = new FakeRobot({
      email: ROBOT_EMAIL,
      password: PASSWORD,
      robotId,
      camera: { front: true },
      live: false,
    });
    await late.start();
    await late.reportIdle();
    // Any fetch (the agent's poll) answers it.
    await expect(late.runNextOrder({ timeoutMs: 500 })).rejects.toThrow();
    const row = await until(async () => {
      const { data } = await ops
        .from("robot_camera_request")
        .select("status")
        .eq("id", requestId!)
        .eq("status", "done")
        .maybeSingle();
      return data;
    });
    expect(row.status).toBe("done");
    await late.stop();
    robot = new FakeRobot({
      email: ROBOT_EMAIL,
      password: PASSWORD,
      robotId,
      camera: { front: true },
    });
    await robot.start();
    await robot.reportIdle();
  });

  it("a robot without that camera is refused before it is asked", async () => {
    await ageRequests();
    const { error } = await ops.rpc("ops_robot_camera_request", {
      p_robot_id: robotId,
      p_kind: "pano360",
    });
    expect(error?.code).toBe("22023");
    expect(error?.details).toBe("camera");
  });
});

describe("robot-video Edge Function", () => {
  it("refuses while the robot reports no live view, then opens with STUN only", async () => {
    const { token } = await signedIn("ops@example.com");
    const refused = await edge("robot-video", token, { action: "open", robot_id: robotId });
    expect(refused).toEqual({ status: 400, body: { error: "invalid_input", detail: "live" } });

    // The robot now reports a live view (as an agent with aiortc does; the
    // fake robot only says so, it streams nothing).
    await robot.stop();
    robot = new FakeRobot({
      email: ROBOT_EMAIL,
      password: PASSWORD,
      robotId,
      camera: { front: true, live: true },
    });
    await robot.start();
    await robot.reportIdle();

    const opened = await edge("robot-video", token, { action: "open", robot_id: robotId });
    expect(opened.status).toBe(200);
    expect(opened.body.ice_servers).toEqual([{ urls: ["stun:stun.cloudflare.com:3478"] }]);
    const sessionId = opened.body.session_id as string;

    // The robot asks for its own session; the owner finds no robot.
    const { token: robotToken } = await signedIn(ROBOT_EMAIL);
    const ice = await edge("robot-video", robotToken, { action: "ice", session_id: sessionId });
    expect(ice.status).toBe(200);
    expect(ice.body.session_id).toBe(sessionId);
    const { token: ownerToken } = await signedIn("owner@example.com");
    expect(
      (await edge("robot-video", ownerToken, { action: "open", robot_id: robotId })).status,
    ).toBe(404);

    // Closed: the robot is told its session is over.
    const { client: opsClient } = await signedIn("ops@example.com");
    const closed = await opsClient.rpc("ops_robot_video_close", { p_session_id: sessionId });
    expect(closed.error).toBeNull();
    const after = await edge("robot-video", robotToken, { action: "ice", session_id: sessionId });
    expect(after).toEqual({ status: 409, body: { error: "invalid_status" } });
  });

  it("robot-snapshot-purge takes the cron secret only", async () => {
    expect((await edge("robot-snapshot-purge", null, {})).status).toBe(401);
    const ran = await edge(
      "robot-snapshot-purge",
      null,
      {},
      { "x-orchados-cron-secret": "cron-local" },
    );
    expect(ran.status).toBe(200);
    expect(ran.body).toEqual({ rows: 0, objects: 0 });
  });
});
