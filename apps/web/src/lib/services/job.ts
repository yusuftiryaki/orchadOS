import type { Client } from "@/lib/supabase/types";
import { EMPTY_SCHEMA, type ParamSchema } from "./params";

// What the multi-service fleet adds to a request page: the service's work
// mode and schema, the request's parameters and rental window, its
// prescriptions (spraying) and the record of the done robot job
// (service_job_record). Read as the signed-in user (owner or staff).

export interface PrescriptionRow {
  id: string;
  status: "pending" | "approved" | "rejected";
  product_name: string;
  registration_no: string;
  dose_per_donum: number;
  dose_unit: string;
  water_l_per_donum: number;
  target_pest: string;
  phi_days: number;
  rei_hours: number;
  prescribed_on: string;
  valid_days: number;
  reject_reason: string | null;
  submitted_at: string;
  document_path: string;
}

export interface JobRecord {
  mission_type?: string;
  finished_at?: string;
  application?: {
    product_name: string;
    registration_no: string;
    product_qty: number;
    product_unit: string;
    mix_l: number;
    area_m2: number;
    started_at: string;
    finished_at: string;
    phi_until: string;
    rei_until: string;
  };
  rental?: {
    window_start: string;
    window_end: string;
    remote_min?: number;
    distance_m?: number;
    stops?: number;
  };
  trees?: { total: number; done: number; skipped: { name: string; reason: string | null }[] };
}

export interface MultiServiceDetail {
  code: string;
  operationKind: string;
  workMode: string;
  schema: ParamSchema;
  params: Record<string, unknown>;
  rentalStart: string | null;
  rentalEnd: string | null;
  prescriptionId: string | null;
  prescriptions: PrescriptionRow[];
  record: JobRecord;
}

export async function getMultiServiceDetail(
  supabase: Client,
  id: string,
): Promise<MultiServiceDetail | null> {
  const { data: r } = await supabase
    .from("service_request")
    .select("params, rental_start, rental_end, prescription_id, service_type_id")
    .eq("id", id)
    .maybeSingle();
  if (!r) return null;
  // Read on its own: service_request's key to service_type is composite
  // (service_type_id, org_id), so PostgREST cannot embed it by the column.
  const { data: type } = await supabase
    .from("service_type")
    .select("code, operation_kind, work_mode, param_schema")
    .eq("id", r.service_type_id)
    .maybeSingle();
  const t = type as unknown as {
    code: string;
    operation_kind: string;
    work_mode: string;
    param_schema: ParamSchema | null;
  } | null;
  const spraying = t?.operation_kind === "spraying";
  const [{ data: prescriptions }, { data: record }] = await Promise.all([
    spraying
      ? supabase
          .from("prescription")
          .select(
            "id, status, product_name, registration_no, dose_per_donum, dose_unit, water_l_per_donum, target_pest, phi_days, rei_hours, prescribed_on, valid_days, reject_reason, submitted_at, document_path",
          )
          .eq("service_request_id", id)
          .order("submitted_at", { ascending: false })
      : Promise.resolve({ data: [] }),
    supabase.rpc("service_job_record", { p_request_id: id }),
  ]);
  return {
    code: t?.code ?? "",
    operationKind: t?.operation_kind ?? "",
    workMode: t?.work_mode ?? "area_coverage",
    schema: t?.param_schema ?? EMPTY_SCHEMA,
    params: (r.params as Record<string, unknown> | null) ?? {},
    rentalStart: r.rental_start,
    rentalEnd: r.rental_end,
    prescriptionId: r.prescription_id,
    prescriptions: (prescriptions ?? []) as PrescriptionRow[],
    record: (record as JobRecord | null) ?? {},
  };
}
