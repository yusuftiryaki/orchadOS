import { FunctionsFetchError, FunctionsHttpError } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { Client } from "@/lib/supabase/types";
import { callRobotAccount, robotEnvFile } from "./account";

const reset = {
  action: "reset_password",
  robot_id: "92000000-0000-4000-8000-000000000001",
} as const;

function client(result: { data?: unknown; error?: unknown }): Client {
  return {
    functions: { invoke: async () => ({ data: result.data ?? null, error: result.error ?? null }) },
  } as unknown as Client;
}

const httpError = (status: number, body: string) =>
  new FunctionsHttpError(new Response(body, { status }));

describe("robotEnvFile", () => {
  it("writes the robot.env keys of maraba's deployment guide, in order", () => {
    const text = robotEnvFile({
      robotId: "92000000-0000-4000-8000-000000000001",
      email: "robot-ab@robots.orchados.invalid",
      password: "P4ssw0rd",
      supabaseUrl: "https://example.supabase.co",
      anonKey: "anon.key",
    });
    expect(text).toBe(
      [
        "ORCHADOS_SUPABASE_URL=https://example.supabase.co",
        "ORCHADOS_SUPABASE_ANON_KEY=anon.key",
        "ORCHADOS_ROBOT_EMAIL=robot-ab@robots.orchados.invalid",
        "ORCHADOS_ROBOT_PASSWORD=P4ssw0rd",
        "ORCHADOS_ROBOT_ID=92000000-0000-4000-8000-000000000001",
        "",
      ].join("\n"),
    );
  });
});

describe("callRobotAccount", () => {
  it("returns the account", async () => {
    const data = { robot_id: reset.robot_id, email: "robot-a@x.invalid", password: "p" };
    expect(await callRobotAccount(client({ data }), reset)).toEqual({
      ok: true,
      value: { robotId: reset.robot_id, email: "robot-a@x.invalid", password: "p" },
    });
  });

  it("names the field of an invalid input, and only a known one", async () => {
    const detail = (d: string) =>
      httpError(400, JSON.stringify({ error: "invalid_input", detail: d }));
    expect(await callRobotAccount(client({ error: detail("serial_number") }), reset)).toEqual({
      ok: false,
      error: { reason: "invalid_input", field: "serial_number" },
    });
    expect(await callRobotAccount(client({ error: detail("email") }), reset)).toEqual({
      ok: false,
      error: { reason: "invalid_input", field: null },
    });
  });

  it("tells the function's not_found from a function that is not deployed", async () => {
    const notFound = httpError(404, JSON.stringify({ error: "not_found" }));
    expect(await callRobotAccount(client({ error: notFound }), reset)).toEqual({
      ok: false,
      error: { reason: "not_found" },
    });
    const gateway = httpError(404, "Function not found");
    expect(await callRobotAccount(client({ error: gateway }), reset)).toEqual({
      ok: false,
      error: { reason: "unavailable" },
    });
  });

  it("maps refusals to forbidden and transport errors to unavailable", async () => {
    for (const code of ["forbidden", "demo_read_only", "unauthorized"]) {
      const error = httpError(code === "unauthorized" ? 401 : 403, JSON.stringify({ error: code }));
      expect(await callRobotAccount(client({ error }), reset)).toEqual({
        ok: false,
        error: { reason: "forbidden" },
      });
    }
    const offline = new FunctionsFetchError(new Error("offline"));
    expect(await callRobotAccount(client({ error: offline }), reset)).toEqual({
      ok: false,
      error: { reason: "unavailable" },
    });
  });
});
