import { listStations, type Station } from "@/lib/fleet-planner/data";
import {
  groupPrepRows,
  receivable,
  RECEIVABLE_STATUSES,
  stockTotals,
  type PrepJob,
  type PrepRow,
  type StockTotals,
} from "@/lib/stations/view";
import type { Client } from "@/lib/supabase/types";

// Reads of the station staff page (multi-service fleet design §5.4), as the
// signed-in user (row level security: the org's ops and field staff). Nobody
// writes these tables directly; the ops_* station functions do.

// The day's tanks per planned spraying job (ops_spray_prep_list).
export async function listPrepJobs(
  supabase: Client,
  orgId: string,
  day: string,
): Promise<PrepJob[]> {
  const { data, error } = await supabase.rpc("ops_spray_prep_list", {
    p_org_id: orgId,
    p_day: day,
  });
  if (error) throw error;
  // The generated type has no nulls for the function's left-joined columns.
  return groupPrepRows((data ?? []) as unknown as PrepRow[]);
}

// Active stations of the org that keep plant protection products.
export async function listStorageStations(supabase: Client, orgId: string): Promise<Station[]> {
  return (await listStations(supabase, orgId)).filter((s) => s.active && s.chemicalStorage);
}

export interface ReceivableRequest {
  id: string;
  number: string;
  orgId: string;
  parcelId: string;
  parcelName: string;
  prescription: {
    id: string;
    status: string;
    productName: string;
    registrationNo: string;
    doseUnit: string;
  };
}

// Spraying requests of the org a product may be received for: open, with a
// current prescription that is not rejected (ops_receive_chemical decides).
export async function listReceivableRequests(
  supabase: Client,
  orgId: string,
): Promise<ReceivableRequest[]> {
  const { data, error } = await supabase
    .from("service_request")
    .select(
      "id, number, status, org_id, parcel_id, prescription_id, parcel(name), service_type!inner(operation_kind)",
    )
    .eq("org_id", orgId)
    .in("status", [...RECEIVABLE_STATUSES])
    .eq("service_type.operation_kind", "spraying")
    .not("prescription_id", "is", null)
    .order("created_at");
  if (error) throw error;
  const ids = data.flatMap((r) => (r.prescription_id ? [r.prescription_id] : []));
  if (ids.length === 0) return [];
  const prescriptions = await supabase
    .from("prescription")
    .select("id, status, product_name, registration_no, dose_unit")
    .in("id", ids);
  if (prescriptions.error) throw prescriptions.error;
  const byId = new Map(prescriptions.data.map((p) => [p.id, p]));
  return data.flatMap((r) => {
    const p = r.prescription_id ? byId.get(r.prescription_id) : undefined;
    if (!p || !receivable({ status: r.status, prescriptionStatus: p.status })) return [];
    return [
      {
        id: r.id,
        number: r.number,
        orgId: r.org_id,
        parcelId: r.parcel_id,
        parcelName: r.parcel?.name ?? "",
        prescription: {
          id: p.id,
          status: p.status,
          productName: p.product_name,
          registrationNo: p.registration_no,
          doseUnit: p.dose_unit,
        },
      },
    ];
  });
}

// One spraying request of the org for the receive action: its parcel (the
// label photo's folder). Null when the user may not read it.
export async function getSprayRequest(
  supabase: Client,
  requestId: string,
): Promise<{ id: string; orgId: string; parcelId: string } | null> {
  const { data, error } = await supabase
    .from("service_request")
    .select("id, org_id, parcel_id")
    .eq("id", requestId)
    .maybeSingle();
  if (error) throw error;
  return data ? { id: data.id, orgId: data.org_id, parcelId: data.parcel_id } : null;
}

export interface StockRow {
  id: string;
  requestId: string;
  requestNumber: string;
  parcelName: string;
  stationName: string;
  productName: string;
  registrationNo: string;
  unit: string;
  receivedAt: string;
  totals: StockTotals;
}

// The org's stock with its movements' totals, newest first.
export async function listStock(supabase: Client, orgId: string): Promise<StockRow[]> {
  const [stock, movements] = await Promise.all([
    supabase
      .from("chemical_stock")
      .select(
        "id, service_request_id, product_name, registration_no, unit, received_at, station(name), service_request(number, parcel(name))",
      )
      .eq("org_id", orgId)
      .order("received_at", { ascending: false }),
    supabase.from("chemical_stock_movement").select("stock_id, kind, quantity").eq("org_id", orgId),
  ]);
  if (stock.error) throw stock.error;
  if (movements.error) throw movements.error;
  const byStock = new Map<string, { kind: string; quantity: number }[]>();
  for (const m of movements.data) {
    const list = byStock.get(m.stock_id) ?? [];
    list.push({ kind: m.kind, quantity: Number(m.quantity) });
    byStock.set(m.stock_id, list);
  }
  return stock.data.map((s) => ({
    id: s.id,
    requestId: s.service_request_id,
    requestNumber: s.service_request?.number ?? "",
    parcelName: s.service_request?.parcel?.name ?? "",
    stationName: s.station?.name ?? "",
    productName: s.product_name,
    registrationNo: s.registration_no,
    unit: s.unit,
    receivedAt: s.received_at,
    totals: stockTotals(byStock.get(s.id) ?? []),
  }));
}

export interface OpenMix {
  requestId: string;
  requestNumber: string;
  parcelName: string;
  tanks: number;
  // The earliest day of its prepared tanks.
  day: string;
}

// Requests with prepared, unused tanks (ops_dispose_spray_mix disposes of
// them all).
export async function listOpenMixes(supabase: Client, orgId: string): Promise<OpenMix[]> {
  const { data, error } = await supabase
    .from("spray_preparation")
    .select("service_request_id, day, service_request(number, parcel(name))")
    .eq("org_id", orgId)
    .eq("status", "prepared")
    .order("day");
  if (error) throw error;
  const out = new Map<string, OpenMix>();
  for (const p of data) {
    const mix = out.get(p.service_request_id);
    if (mix) {
      mix.tanks += 1;
      continue;
    }
    out.set(p.service_request_id, {
      requestId: p.service_request_id,
      requestNumber: p.service_request?.number ?? "",
      parcelName: p.service_request?.parcel?.name ?? "",
      tanks: 1,
      day: p.day,
    });
  }
  return [...out.values()];
}
