"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireSection } from "@/lib/auth/session";
import { SERVICE_TERMS_VERSION } from "@/lib/legal/versions";
import { formReader } from "@/lib/operations/validation";
import { findServiceOffer, fleetPlannerEnabled } from "@/lib/services/data";
import { istanbulToday } from "@/lib/portal-billing/gardens";
import { checkParamForm, paramProblemOf } from "@/lib/services/param-form";
import { documentPath, parsePrescriptionForm } from "@/lib/services/prescription";
import { EMPTY_SCHEMA, type ParamSchema } from "@/lib/services/params";
import { REASON_MAX, parseRequestForm, serviceErrorOf } from "@/lib/services/requests";
import { serviceHref } from "@/lib/services/urls";
import { isUuid } from "@/lib/supabase/query";
import { createClient } from "@/lib/supabase/server";

// Service requests of the owner (IP15, docs/MVP.md Module 6, "Akış";
// docs/hukuk/kararlar.md H37). They run as the signed-in user; the database
// functions check the owner role, the switch, the terms version and the
// cancellation rule. A demo visitor writes nothing (docs/demo-turu.md §6.3):
// both actions answer like the database would (demo_read_only).

// The form of /portal/hizmetler/yeni. Whether the two consents are required
// follows the offer as it is now (in season: a request; out of season: a
// non-binding pre-request), read again here rather than trusted from the form.
export async function requestServiceAction(form: FormData) {
  const user = await requireSection("portal");
  const read = formReader(form);
  const parcelId = read("parcel_id");
  const serviceTypeId = read("service_type_id");
  if (!isUuid(parcelId) || !isUuid(serviceTypeId)) {
    redirect(serviceHref.list({ hata: "not_found" }));
  }
  const back = (hata: string, extra: Record<string, string> = {}) =>
    serviceHref.newRequest(parcelId, serviceTypeId, { hata, ...extra });
  if (user.demo) redirect(back("demo_read_only"));

  const supabase = await createClient();
  const offer = await findServiceOffer(supabase, parcelId, serviceTypeId);
  if (!offer) redirect(back("not_found"));
  if (offer.state === "open" && offer.open_request_id) {
    redirect(serviceHref.request(offer.open_request_id, { hata: "request_open" }));
  }
  const parsed = parseRequestForm(read, offer.in_season);
  if (!parsed.ok) redirect(back(parsed.error));
  // The service's own fields (multi-service fleet); the database checks again.
  const schema = (offer.param_schema as unknown as ParamSchema | null) ?? EMPTY_SCHEMA;
  const params = checkParamForm(schema, read);
  if (!params.ok) redirect(back("params", { alan: params.field, neden: params.code }));
  // Fleet planner on: the planner picks the robot; the request names no model.
  const robotModelId = (await fleetPlannerEnabled(supabase, parcelId))
    ? null
    : parsed.value.robotModelId;

  const { data, error } = await supabase.rpc("customer_request_service", {
    p_parcel_id: parcelId,
    p_service_type_id: serviceTypeId,
    p_window: parsed.value.window,
    p_note: parsed.value.note,
    p_terms_version: SERVICE_TERMS_VERSION,
    p_early_performance: parsed.value.earlyPerformance,
    // Null: the service's default model (the form always sends one when the
    // service has robot models), or none with the fleet planner on.
    ...(robotModelId ? { p_robot_model_id: robotModelId } : {}),
    p_params: params.params as never,
  });
  const problem = paramProblemOf(error);
  if (problem) redirect(back("params", { alan: problem.field, neden: problem.code }));
  if (error?.message === "withdrawal_period") redirect(back("withdrawal_period"));
  if (error || !data) redirect(back(serviceErrorOf(error)));
  revalidatePath("/portal", "layout");
  redirect(
    serviceHref.request(data, { bilgi: offer.in_season ? "talep_alindi" : "on_talep_alindi" }),
  );
}

// Cancel from the request page: free until the end of the day before the job
// (customer_cancel_service_request decides; the page offers it only then).
export async function cancelServiceRequestAction(form: FormData) {
  const user = await requireSection("portal");
  const read = formReader(form);
  const id = read("request_id");
  if (!isUuid(id)) redirect(serviceHref.list({ hata: "not_found" }));
  if (user.demo) redirect(serviceHref.request(id, { hata: "demo_read_only" }));
  if (read("confirm") !== "on")
    redirect(serviceHref.request(id, { hata: "cancel_confirm_missing" }));
  const reason = read("reason").trim();
  if (reason.length > REASON_MAX) redirect(serviceHref.request(id, { hata: "reason_too_long" }));
  const supabase = await createClient();
  const { error } = await supabase.rpc("customer_cancel_service_request", {
    p_id: id,
    p_reason: reason,
  });
  if (error) redirect(serviceHref.request(id, { hata: serviceErrorOf(error) }));
  revalidatePath("/portal", "layout");
  redirect(serviceHref.request(id, { bilgi: "iptal_edildi" }));
}

// The owner's spraying prescription (multi-service fleet): the document goes
// to the private bucket service-documents under the parcel, addressed by its
// hash (an existing object is the same file); the fields and the path to
// customer_submit_prescription, which checks them again.
export async function submitPrescriptionAction(form: FormData) {
  const user = await requireSection("portal");
  const read = formReader(form);
  const id = read("request_id");
  if (!isUuid(id)) redirect(serviceHref.list({ hata: "not_found" }));
  if (user.demo) redirect(serviceHref.request(id, { hata: "demo_read_only" }));
  const fields = parsePrescriptionForm(read, istanbulToday());
  if (!fields.ok) redirect(serviceHref.request(id, { hata: "prescription_fields" }));
  const supabase = await createClient();
  const { data: r } = await supabase
    .from("service_request")
    .select("org_id, parcel_id")
    .eq("id", id)
    .maybeSingle();
  if (!r) redirect(serviceHref.request(id, { hata: "not_found" }));
  const file = form.get("document");
  if (!(file instanceof File) || file.size === 0)
    redirect(serviceHref.request(id, { hata: "prescription_document" }));
  const bytes = new Uint8Array(await (file as File).arrayBuffer());
  const sha = createHash("sha256").update(bytes).digest("hex");
  const path = documentPath(r!.org_id, r!.parcel_id, sha, (file as File).type, bytes.length);
  if (!path) redirect(serviceHref.request(id, { hata: "prescription_document" }));
  const { error: upload } = await supabase.storage
    .from("service-documents")
    .upload(path!, bytes, { contentType: (file as File).type, upsert: false });
  if (upload && !/exists|duplicate/i.test(upload.message))
    redirect(serviceHref.request(id, { hata: "prescription_document" }));
  const { error } = await supabase.rpc("customer_submit_prescription", {
    p_request_id: id,
    p_document_path: path!,
    p_fields: (fields.ok ? fields.value : {}) as never,
  });
  if (error) {
    const code =
      error.message === "invalid_input"
        ? error.details === "document"
          ? "prescription_document"
          : "prescription_fields"
        : serviceErrorOf(error);
    redirect(serviceHref.request(id, { hata: code }));
  }
  revalidatePath("/portal", "layout");
  redirect(serviceHref.request(id, { bilgi: "recete_gonderildi" }));
}
