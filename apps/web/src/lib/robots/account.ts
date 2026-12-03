import { FunctionsHttpError } from "@supabase/supabase-js";
import type { Client } from "@/lib/supabase/types";

// The robot's account (robot-account Edge Function): ops open it while
// registering the robot, or give the robot a new password. The answer holds
// the password once; it goes to the robot's ~/robot.env (maraba
// docs/deployment.md, Adım 11) and is never stored, logged or put in a URL.

export interface RobotAccount {
  robotId: string;
  email: string;
  password: string;
  supabaseUrl: string;
  anonKey: string;
}

// What the register and reset actions return: the error text, or the
// account to show once (client state only; the actions never redirect).
export interface RobotAccountState {
  error: string | null;
  account?: RobotAccount | null;
}

export const EMPTY_ROBOT_ACCOUNT: RobotAccountState = { error: null };

// The robot's environment file, in the key order of maraba's deployment
// guide. The values are letters, digits and URL characters: no quoting.
export function robotEnvFile(a: RobotAccount): string {
  return [
    `ORCHADOS_SUPABASE_URL=${a.supabaseUrl}`,
    `ORCHADOS_SUPABASE_ANON_KEY=${a.anonKey}`,
    `ORCHADOS_ROBOT_EMAIL=${a.email}`,
    `ORCHADOS_ROBOT_PASSWORD=${a.password}`,
    `ORCHADOS_ROBOT_ID=${a.robotId}`,
    "",
  ].join("\n");
}

export type RobotAccountRequest =
  | {
      action: "register";
      org_id: string;
      name: string;
      robot_model_id: string;
      manufacturer: string;
      serial_number: string;
    }
  | { action: "reset_password"; robot_id: string };

// invalid_input details the function passes on from ops_register_robot.
export type RobotAccountField = "robot_model" | "name" | "manufacturer" | "serial_number";
const FIELDS = new Set<string>(["robot_model", "name", "manufacturer", "serial_number"]);

export type RobotAccountError =
  | { reason: "invalid_input"; field: RobotAccountField | null }
  | { reason: "forbidden" | "not_found" | "unavailable" };

export type RobotAccountResult =
  | { ok: true; value: { robotId: string; email: string; password: string } }
  | { ok: false; error: RobotAccountError };

const failed = (error: RobotAccountError): RobotAccountResult => ({ ok: false, error });

export async function callRobotAccount(
  supabase: Client,
  request: RobotAccountRequest,
): Promise<RobotAccountResult> {
  const { data, error } = await supabase.functions.invoke("robot-account", { body: request });
  if (!error) {
    const body = data as { robot_id?: unknown; email?: unknown; password?: unknown } | null;
    if (
      typeof body?.robot_id !== "string" ||
      typeof body.email !== "string" ||
      typeof body.password !== "string"
    ) {
      return failed({ reason: "unavailable" });
    }
    return {
      ok: true,
      value: { robotId: body.robot_id, email: body.email, password: body.password },
    };
  }
  if (!(error instanceof FunctionsHttpError)) return failed({ reason: "unavailable" });
  const response = error.context as Response;
  // The function's own errors are JSON; a gateway's (function not deployed)
  // are not.
  const body = (await response.json().catch(() => null)) as {
    error?: unknown;
    detail?: unknown;
  } | null;
  switch (body?.error) {
    case "invalid_input":
      return failed({
        reason: "invalid_input",
        field:
          typeof body.detail === "string" && FIELDS.has(body.detail)
            ? (body.detail as RobotAccountField)
            : null,
      });
    case "unauthorized":
    case "forbidden":
    case "demo_read_only":
      return failed({ reason: "forbidden" });
    case "not_found":
      return failed({ reason: "not_found" });
    default:
      return failed({ reason: "unavailable" });
  }
}
