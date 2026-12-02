"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireSection } from "@/lib/auth/session";
import type { BoFormState } from "@/lib/back-office/form-state";
import { formReader } from "@/lib/back-office/validation";
import { opsRobotsText } from "@/lib/i18n/messages/ops-robots";
import { opsOrgs } from "@/lib/operations/data";
import { opsHref } from "@/lib/operations/urls";
import { isUuid } from "@/lib/supabase/query";
import { createClient } from "@/lib/supabase/server";

// Server actions of the ops robots page. They run as the signed-in ops user;
// ops_register_robot and ops_set_robot_active decide what is allowed.

const E = opsRobotsText.errors;

function done(notice: string): never {
  revalidatePath("/operasyon", "layout");
  redirect(`${opsHref.robots()}?bilgi=${notice}`);
}

function failure(error: { message?: string; details?: string | null } | null): BoFormState {
  const detail = error?.details ?? "";
  if (
    detail === "email" ||
    detail === "email_in_use" ||
    detail === "robot_model" ||
    detail === "robot_busy"
  ) {
    return { error: E[detail] };
  }
  return { error: E.generic };
}

export async function registerRobotAction(
  _prev: BoFormState,
  form: FormData,
): Promise<BoFormState> {
  const user = await requireSection("operasyon");
  const supabase = await createClient();
  const read = formReader(form);
  const modelId = read("robot_model_id");
  if (!isUuid(modelId)) return { error: E.robot_model };
  const orgs = await opsOrgs(supabase, user.id);
  const requested = read("org_id");
  const org = orgs.find((o) => o.id === requested) ?? orgs[0];
  if (!org) return { error: E.generic };
  const { error } = await supabase.rpc("ops_register_robot", {
    p_org_id: org.id,
    p_email: read("email"),
    p_name: read("name"),
    p_robot_model_id: modelId,
    p_manufacturer: read("manufacturer"),
    p_serial_number: read("serial_number"),
  });
  if (error) return failure(error);
  done("registered");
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
