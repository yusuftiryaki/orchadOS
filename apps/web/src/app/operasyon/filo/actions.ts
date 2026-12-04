"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireFleet, requireSection } from "@/lib/auth/session";
import type { BoFormState } from "@/lib/back-office/form-state";
import { formatDate } from "@/lib/i18n";
import { opsHref } from "@/lib/operations/urls";
import { robotErrorText, serviceFailureOf } from "@/lib/operations/services";
import { ROBOT_ACTIONS, type RobotAction } from "@/lib/robots/protocol";
import { isUuid } from "@/lib/supabase/query";
import { createClient } from "@/lib/supabase/server";
import { loadFlowField } from "@/lib/terrain/data";
import type { FlowField } from "@/lib/terrain/flow";

// A mission command from the fleet map's robot panel: the same
// ops_robot_command as the live card on the request page (ops only; the
// function checks), back to the map with the robot still selected.
export async function fleetCommandAction(_prev: BoFormState, form: FormData): Promise<BoFormState> {
  await requireSection("operasyon");
  const supabase = await createClient();
  const missionId = form.get("mission_id");
  const action = form.get("action");
  const robotId = form.get("robot_id");
  if (!isUuid(missionId) || !isUuid(robotId)) {
    return { error: robotErrorText({ error: "not_found" }, "command", formatDate) };
  }
  if (typeof action !== "string" || !(ROBOT_ACTIONS as readonly string[]).includes(action)) {
    return {
      error: robotErrorText({ error: "invalid_input", field: "action" }, "command", formatDate),
    };
  }
  const { error } = await supabase.rpc("ops_robot_command", {
    p_mission_id: missionId,
    p_action: action as RobotAction,
  });
  if (error) return { error: robotErrorText(serviceFailureOf(error), "command", formatDate) };
  revalidatePath("/operasyon/filo");
  redirect(opsHref.fleet(robotId, "command_sent"));
}

// The terrain field of a mission's parcel for the "Arazi" button; null when it
// has none or it cannot be read (an extra: never an error on the map).
export async function fleetTerrainAction(parcelId: string): Promise<FlowField | null> {
  await requireFleet();
  if (!isUuid(parcelId)) return null;
  return loadFlowField(await createClient(), parcelId);
}
