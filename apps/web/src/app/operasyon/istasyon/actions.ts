"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireSection } from "@/lib/auth/session";
import type { BoFormState } from "@/lib/back-office/form-state";
import { formReader, parseIntInRange } from "@/lib/back-office/validation";
import { stationsText } from "@/lib/i18n/messages/stations";
import { getSprayRequest } from "@/lib/stations/data";
import { uploadLabelPhoto } from "@/lib/stations/upload";
import {
  isDoseUnit,
  parseQuantity,
  stationErrorText,
  stationHref,
  type StationNotice,
} from "@/lib/stations/view";
import { isUuid } from "@/lib/supabase/query";
import { createClient } from "@/lib/supabase/server";

// Server actions of the station staff page (multi-service fleet design §5.4).
// They run as the signed-in user; the ops_* station functions decide (the
// org's ops and field staff, the request's prescription and stock, today's
// job) and write the audit log. Nothing here logs form values.

const E = stationsText.errors;

type RpcError = { code?: string; message?: string; details?: string | null } | null;

async function context(form: FormData) {
  await requireSection("operasyon");
  const read = formReader(form);
  const org = read("org_id");
  return { read, org: isUuid(org) ? org : null, supabase: await createClient() };
}

function settle(error: RpcError, org: string | null, notice: StationNotice): BoFormState {
  if (error) return { error: stationErrorText(error) };
  revalidatePath("/operasyon/istasyon");
  redirect(stationHref(org, notice));
}

export async function recordPreparationAction(
  _prev: BoFormState,
  form: FormData,
): Promise<BoFormState> {
  const { read, org, supabase } = await context(form);
  const requestId = read("request_id");
  if (!isUuid(requestId)) return { error: E.not_found };
  const tank = parseIntInRange(read("tank_no"), 1, 50);
  if (tank === null) return { error: E.field.tank };
  const product = parseQuantity(read("product_qty"));
  const water = parseQuantity(read("water_l"));
  if (product === null || water === null) return { error: E.field.quantity };
  const { error } = await supabase.rpc("ops_record_spray_preparation", {
    p_request_id: requestId,
    p_tank_no: tank,
    p_product_qty: product,
    p_water_l: water,
  });
  return settle(error, org, "prepared");
}

export async function receiveChemicalAction(
  _prev: BoFormState,
  form: FormData,
): Promise<BoFormState> {
  const { read, org, supabase } = await context(form);
  const requestId = read("request_id");
  if (!isUuid(requestId)) return { error: E.field.request };
  const stationId = read("station_id");
  if (!isUuid(stationId)) return { error: E.field.station };
  const registration = read("registration_no");
  if (registration.length < 1 || registration.length > 60)
    return { error: E.field.registration_mismatch };
  const quantity = parseQuantity(read("quantity"));
  if (quantity === null) return { error: E.field.quantity };
  const unit = read("unit");
  if (!isDoseUnit(unit)) return { error: E.field.unit };
  const note = read("note");
  if (note.length > 500) return { error: E.field.note };
  const file = form.get("label");
  if (!(file instanceof File) || file.size === 0) return { error: E.label_file };
  const request = await getSprayRequest(supabase, requestId);
  if (!request) return { error: E.not_found };
  const upload = await uploadLabelPhoto(supabase, request.orgId, request.parcelId, file);
  if (!upload.ok) return { error: upload.reason === "file" ? E.label_file : E.upload };
  const { error } = await supabase.rpc("ops_receive_chemical", {
    p_request_id: requestId,
    p_station_id: stationId,
    p_registration_no: registration,
    p_quantity: quantity,
    p_unit: unit,
    p_label_path: upload.path,
    ...(note ? { p_note: note } : {}),
  });
  return settle(error, org, "received");
}

export async function returnChemicalAction(
  _prev: BoFormState,
  form: FormData,
): Promise<BoFormState> {
  const { read, org, supabase } = await context(form);
  const stockId = read("stock_id");
  if (!isUuid(stockId)) return { error: E.not_found };
  const quantity = parseQuantity(read("quantity"));
  if (quantity === null) return { error: E.field.quantity };
  const note = read("note");
  if (note.length > 200) return { error: E.field.note };
  const { error } = await supabase.rpc("ops_return_chemical", {
    p_stock_id: stockId,
    p_quantity: quantity,
    ...(note ? { p_note: note } : {}),
  });
  return settle(error, org, "returned");
}

export async function disposeChemicalAction(
  _prev: BoFormState,
  form: FormData,
): Promise<BoFormState> {
  const { read, org, supabase } = await context(form);
  const stockId = read("stock_id");
  if (!isUuid(stockId)) return { error: E.not_found };
  const quantity = parseQuantity(read("quantity"));
  if (quantity === null) return { error: E.field.quantity };
  const reason = read("reason");
  if (reason.length < 1 || reason.length > 200) return { error: E.field.reason };
  const { error } = await supabase.rpc("ops_dispose_chemical", {
    p_stock_id: stockId,
    p_quantity: quantity,
    p_reason: reason,
    p_at_our_cost: read("at_our_cost") === "on",
  });
  return settle(error, org, "disposed");
}

export async function disposeMixAction(_prev: BoFormState, form: FormData): Promise<BoFormState> {
  const { read, org, supabase } = await context(form);
  const requestId = read("request_id");
  if (!isUuid(requestId)) return { error: E.not_found };
  const reason = read("reason");
  if (reason.length < 1 || reason.length > 120) return { error: E.field.reason };
  const { data, error } = await supabase.rpc("ops_dispose_spray_mix", {
    p_request_id: requestId,
    p_reason: reason,
    p_at_our_cost: read("at_our_cost") === "on",
  });
  return settle(error, org, data === 0 ? "mix_none" : "mix_disposed");
}
