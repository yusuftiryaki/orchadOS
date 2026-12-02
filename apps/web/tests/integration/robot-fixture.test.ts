import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { afterAll, describe, expect, it } from "vitest";
import { resolveSupabaseEnv } from "../local-supabase";
import { signIn } from "./fixtures";

// The robot sim fixture (supabase/testing/robot.sql) and the site that
// ops_dispatch_robot_mission makes from it, which is the site of the protocol
// vector docs/robot-protocol/v1/vectors/valid/order.json.

// The testing schema is not in the generated types (they cover public only).
const env = resolveSupabaseEnv();
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const testing = createClient<any, "testing">(env.url, env.serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
  db: { schema: "testing" },
});
const state: { request_id?: string; robot_id?: string } = {};

afterAll(async () => {
  await testing.rpc("purge_robot_sim");
});

describe("robot sim fixture", () => {
  it("seeds the robot sim parcel", async () => {
    const { data, error } = await testing.rpc("seed_robot_sim");
    expect(error).toBeNull();
    const fx = data as unknown as { request_id: string; robot_id: string };
    expect(fx.request_id).toBeTruthy();
    state.request_id = fx.request_id;
    state.robot_id = fx.robot_id;
    const { client } = await signIn("ops");
    const { data: req } = await client
      .from("service_request")
      .select("status")
      .eq("id", fx.request_id)
      .single();
    expect(req?.status).toBe("scheduled");
  });

  it("dispatch produces the order vector's site", async () => {
    const { client } = await signIn("ops");
    const { data: id, error } = await client.rpc("ops_dispatch_robot_mission", {
      p_request_id: state.request_id!,
      p_robot_id: state.robot_id!,
    });
    expect(error).toBeNull();
    const { data: m } = await client.from("robot_mission").select("site").eq("id", id!).single();
    const vector = JSON.parse(
      readFileSync(
        resolve(__dirname, "../../../../docs/robot-protocol/v1/vectors/valid/order.json"),
        "utf8",
      ),
    );
    expect(m?.site).toEqual(vector.site);
  });
});
