"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireSection } from "@/lib/auth/session";
import type { BoFormState } from "@/lib/back-office/form-state";
import { boHref } from "@/lib/back-office/urls";
import { formReader, parseIsoDate } from "@/lib/back-office/validation";
import {
  fleetErrorText,
  parseStationForm,
  planHref,
  type PlanNotice,
} from "@/lib/fleet-planner/view";
import { fleetPlannerText } from "@/lib/i18n/messages/fleet-planner";
import { isUuid } from "@/lib/supabase/query";
import { createClient } from "@/lib/supabase/server";

// Server actions of the fleet plan screens (design §5.5) and the planner
// switch of the settings page. They run as the signed-in ops user; the ops_*
// fleet functions decide what is allowed (ops of the org, the day range, the
// robot) and write the audit log.

const E = fleetPlannerText.errors;
const notFound: BoFormState = { error: E.not_found };

type RpcError = { code?: string; message?: string; details?: string | null } | null;

async function context() {
  await requireSection("operasyon");
  return createClient();
}

function done(path: string): never {
  revalidatePath("/operasyon", "layout");
  redirect(path);
}

// The org of the page a form came from: only for the redirect (the function
// checks the record's own org).
function orgOf(form: FormData): string | null {
  const org = formReader(form)("org_id");
  return isUuid(org) ? org : null;
}

function settle(error: RpcError, path: string): BoFormState {
  if (error) return { error: fleetErrorText(error) };
  done(path);
}

const back = (form: FormData, notice: PlanNotice) => planHref.plan(orgOf(form), notice);

export async function setFleetPlannerEnabledAction(
  _prev: BoFormState,
  form: FormData,
): Promise<BoFormState> {
  const supabase = await context();
  const orgId = orgOf(form);
  if (!orgId) return notFound;
  const { error } = await supabase.rpc("ops_set_fleet_planner_enabled", {
    p_org_id: orgId,
    p_enabled: formReader(form)("enabled") === "on",
  });
  return settle(error, boHref.settings({ notice: "fleet_planner_saved" }, orgId));
}

// Station network switch (spec 2026-12-05-istasyon-agi-design.md §5.1).
export async function setStationNetworkEnabledAction(
  _prev: BoFormState,
  form: FormData,
): Promise<BoFormState> {
  const supabase = await context();
  const orgId = orgOf(form);
  if (!orgId) return notFound;
  const { error } = await supabase.rpc("ops_set_station_network_enabled", {
    p_org_id: orgId,
    p_enabled: formReader(form)("enabled") === "on",
  });
  if (error?.message === "invalid_status" && error.details === "planner_disabled")
    return { error: E.planner_disabled_network };
  return settle(error, boHref.settings({ notice: "station_network_saved" }, orgId));
}

export async function runFleetPlannerAction(
  _prev: BoFormState,
  form: FormData,
): Promise<BoFormState> {
  const supabase = await context();
  const orgId = orgOf(form);
  if (!orgId) return notFound;
  const { data, error } = await supabase.rpc("ops_run_fleet_planner", { p_org_id: orgId });
  if (error) return { error: fleetErrorText(error) };
  done(planHref.plan(orgId, data ? "run_sent" : "run_unavailable"));
}

export async function lockAssignmentAction(
  _prev: BoFormState,
  form: FormData,
): Promise<BoFormState> {
  const supabase = await context();
  const read = formReader(form);
  const id = read("assignment_id");
  if (!isUuid(id)) return notFound;
  const locked = read("locked") === "true";
  const { error } = await supabase.rpc("ops_lock_plan_assignment", {
    p_id: id,
    p_locked: locked,
  });
  return settle(error, back(form, locked ? "locked" : "unlocked"));
}

export async function moveAssignmentAction(
  _prev: BoFormState,
  form: FormData,
): Promise<BoFormState> {
  const supabase = await context();
  const read = formReader(form);
  const id = read("assignment_id");
  if (!isUuid(id)) return notFound;
  const day = parseIsoDate(read("day"));
  if (!day) return { error: E.field.day };
  // Empty: the planner picks the robot on that day.
  const robot = read("robot_id");
  if (robot && !isUuid(robot)) return { error: E.field.robot };
  const { error } = await supabase.rpc("ops_move_plan_assignment", {
    p_id: id,
    p_day: day,
    ...(robot ? { p_robot_id: robot } : {}),
  });
  return settle(error, back(form, "moved"));
}

export async function saveStationAction(_prev: BoFormState, form: FormData): Promise<BoFormState> {
  const supabase = await context();
  const orgId = orgOf(form);
  if (!orgId) return notFound;
  const read = formReader(form);
  const stationId = read("station_id");
  if (stationId && !isUuid(stationId)) return notFound;
  const parsed = parseStationForm(read);
  if (!parsed.ok) return { error: E.field[parsed.field] ?? E.generic };
  const { error } = await supabase.rpc("ops_save_station", {
    // Null: a new station (the generated type has no null for it).
    p_station_id: (stationId || null) as string,
    p_org_id: orgId,
    p_name: parsed.value.name,
    p_lat: parsed.value.lat,
    p_lon: parsed.value.lon,
    p_charge_slots: parsed.value.chargeSlots,
    p_active: parsed.value.active,
    p_chemical_storage: parsed.value.chemicalStorage,
    p_kind: parsed.value.kind,
    // Both or none; none keeps the stored fill point unless cleared.
    ...(parsed.value.fill
      ? { p_fill_lat: parsed.value.fill.lat, p_fill_lon: parsed.value.fill.lon }
      : { p_clear_fill_point: parsed.value.clearFill }),
    // The form shows the stored heading: an empty field clears it.
    ...(parsed.value.dockHeading !== null
      ? { p_dock_heading_deg: parsed.value.dockHeading }
      : { p_clear_dock_heading: true }),
  });
  return settle(error, planHref.stations(orgId, "station_saved"));
}

// Station network (spec 2026-12-05-istasyon-agi-design.md §5.5, §9): approve
// or reject a relocation proposal; mark a robot carried to its new station.
export async function decideRelocationAction(
  _prev: BoFormState,
  form: FormData,
): Promise<BoFormState> {
  const supabase = await context();
  const read = formReader(form);
  const id = read("relocation_id");
  if (!isUuid(id)) return notFound;
  const approve = read("approve") === "true";
  const { error } = await supabase.rpc("ops_decide_relocation", { p_id: id, p_approve: approve });
  return settle(error, back(form, approve ? "relocation_approved" : "relocation_rejected"));
}

export async function completeVehicleRelocationAction(
  _prev: BoFormState,
  form: FormData,
): Promise<BoFormState> {
  const supabase = await context();
  const id = formReader(form)("relocation_id");
  if (!isUuid(id)) return notFound;
  const { error } = await supabase.rpc("ops_complete_vehicle_relocation", { p_id: id });
  return settle(error, back(form, "relocation_moved"));
}
