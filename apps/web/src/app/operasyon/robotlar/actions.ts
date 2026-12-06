"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireSection } from "@/lib/auth/session";
import type { BoFormState } from "@/lib/back-office/form-state";
import { formReader } from "@/lib/back-office/validation";
import { fleetErrorText } from "@/lib/fleet-planner/view";
import { supabaseEnv } from "@/lib/env";
import { opsRobotsText } from "@/lib/i18n/messages/ops-robots";
import { opsOrgs } from "@/lib/operations/data";
import { opsHref } from "@/lib/operations/urls";
import {
  callRobotAccount,
  type RobotAccountError,
  type RobotAccountResult,
  type RobotAccountState,
} from "@/lib/robots/account";
import { isUuid } from "@/lib/supabase/query";
import { createClient } from "@/lib/supabase/server";

// Server actions of the ops robots page. They run as the signed-in ops user;
// the robot-account Edge Function (with ops_register_robot and
// ops_robot_account), ops_set_robot_active decide what is allowed.
//
// Registering and a new password answer with the robot's account in the
// returned state, shown once by the client: no redirect, so the password is
// never in a URL, a cookie or a rendered page.

const E = opsRobotsText.errors;

function done(notice: string): never {
  revalidatePath("/operasyon", "layout");
  redirect(`${opsHref.robots()}?bilgi=${notice}`);
}

function failure(error: { message?: string; details?: string | null } | null): BoFormState {
  const detail = error?.details ?? "";
  if (detail === "robot_model" || detail === "robot_busy") {
    return { error: E[detail] };
  }
  return { error: E.generic };
}

function accountFailure(error: RobotAccountError): RobotAccountState {
  switch (error.reason) {
    case "invalid_input":
      return { error: error.field ? E[error.field] : E.generic };
    case "forbidden":
      return { error: E.forbidden };
    case "not_found":
      return { error: E.not_found };
    case "unavailable":
      return { error: E.account_unavailable };
  }
}

function accountState(result: RobotAccountResult): RobotAccountState {
  if (!result.ok) return accountFailure(result.error);
  // The values the robot connects with: the same project as this web app.
  const { url, anonKey } = supabaseEnv();
  return { error: null, account: { ...result.value, supabaseUrl: url, anonKey } };
}

export async function registerRobotAction(
  _prev: RobotAccountState,
  form: FormData,
): Promise<RobotAccountState> {
  const user = await requireSection("operasyon");
  const supabase = await createClient();
  const read = formReader(form);
  const modelId = read("robot_model_id");
  if (!isUuid(modelId)) return { error: E.robot_model };
  const orgs = await opsOrgs(supabase, user.id);
  const requested = read("org_id");
  const org = orgs.find((o) => o.id === requested) ?? orgs[0];
  if (!org) return { error: E.forbidden };
  const result = await callRobotAccount(supabase, {
    action: "register",
    org_id: org.id,
    name: read("name"),
    robot_model_id: modelId,
    manufacturer: read("manufacturer"),
    serial_number: read("serial_number"),
  });
  // The list gets the new robot; the account stays in the returned state only.
  if (result.ok) revalidatePath("/operasyon", "layout");
  return accountState(result);
}

export async function resetRobotPasswordAction(
  _prev: RobotAccountState,
  form: FormData,
): Promise<RobotAccountState> {
  await requireSection("operasyon");
  const supabase = await createClient();
  const id = formReader(form)("robot_id");
  if (!isUuid(id)) return { error: E.generic };
  return accountState(await callRobotAccount(supabase, { action: "reset_password", robot_id: id }));
}

export async function setRobotActiveAction(
  _prev: BoFormState,
  form: FormData,
): Promise<BoFormState> {
  await requireSection("operasyon");
  const supabase = await createClient();
  const read = formReader(form);
  const id = read("robot_id");
  if (!isUuid(id)) return { error: E.generic };
  const { error } = await supabase.rpc("ops_set_robot_active", {
    p_robot_id: id,
    p_active: read("active") === "true",
  });
  if (error) return failure(error);
  done("active_changed");
}

// Fleet planner: the station the robot lives at (empty: none, not planned).
export async function setRobotHomeStationAction(
  _prev: BoFormState,
  form: FormData,
): Promise<BoFormState> {
  await requireSection("operasyon");
  const supabase = await createClient();
  const read = formReader(form);
  const id = read("robot_id");
  const station = read("station_id");
  if (!isUuid(id) || (station && !isUuid(station))) return { error: E.generic };
  const { error } = await supabase.rpc("ops_set_robot_home_station", {
    p_robot_id: id,
    // Null: no home station (the generated type has no null for it).
    p_station_id: (station || null) as string,
  });
  if (error) return { error: fleetErrorText(error) };
  // Station network on: a vehicle relocation was opened instead of a move.
  if (station) {
    const { data } = await supabase
      .from("robot")
      .select("home_station_id")
      .eq("id", id)
      .maybeSingle();
    if (data && data.home_station_id !== station) done("home_station_relocation");
  }
  done("home_station_saved");
}

// Multi-service fleet: mounts an attachment model on a robot, or removes it
// (empty); not while the robot has an open mission.
export async function setRobotAttachmentAction(
  _prev: BoFormState,
  form: FormData,
): Promise<BoFormState> {
  await requireSection("operasyon");
  const supabase = await createClient();
  const read = formReader(form);
  const id = read("robot_id");
  const model = read("attachment_model_id");
  if (!isUuid(id)) return { error: E.generic };
  if (model && !isUuid(model)) return { error: E.attachment };
  const { error } = await supabase.rpc("ops_set_robot_attachment", {
    p_robot_id: id,
    // Null: remove (the generated type has no null for it).
    p_attachment_model_id: (model || null) as string,
  });
  if (error) {
    const detail = error.details ?? "";
    if (detail === "robot_busy") return { error: E.attachment_busy };
    if (detail === "attachment") return { error: E.attachment };
    return { error: fleetErrorText(error) };
  }
  done("attachment_saved");
}

// Station network: the robot that stalled on its way was brought to a
// station; it is planned again (ops_set_robot_current_station).
export async function setRobotCurrentStationAction(
  _prev: BoFormState,
  form: FormData,
): Promise<BoFormState> {
  await requireSection("operasyon");
  const supabase = await createClient();
  const read = formReader(form);
  const id = read("robot_id");
  const station = read("station_id");
  if (!isUuid(id) || !isUuid(station)) return { error: E.generic };
  const { error } = await supabase.rpc("ops_set_robot_current_station", {
    p_robot_id: id,
    p_station_id: station,
  });
  if (error) return { error: fleetErrorText(error) };
  done("current_station_saved");
}
