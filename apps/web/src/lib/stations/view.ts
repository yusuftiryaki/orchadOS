import { stationsText } from "@/lib/i18n/messages/stations";

// Pure helpers of the station staff page (multi-service fleet design §5.4):
// the day's tanks grouped by job, the stock balance, quantities, the label
// photo's path, the RPC errors in Turkish and the page's addresses. No reads.

const E = stationsText.errors;

// ---------------------------------------------------------------------------
// Tank preparations (ops_spray_prep_list rows)
// ---------------------------------------------------------------------------

// One row of ops_spray_prep_list: a tank of a job (the left joins leave the
// prescription, stock, tank and preparation columns null when missing).
export interface PrepRow {
  service_request_id: string;
  request_number: string;
  parcel_id: string;
  parcel_name: string;
  robot_id: string;
  robot_name: string;
  station_id: string | null;
  station_name: string | null;
  assignment_status: string;
  start_at: string | null;
  prescription_id: string | null;
  prescription_status: string | null;
  product_name: string | null;
  registration_no: string | null;
  dose_unit: string | null;
  stock_id: string | null;
  stock_balance: number | null;
  tank_no: number | null;
  tanks: number | null;
  product_qty: number | null;
  water_l: number | null;
  preparation_id: string | null;
  prepared_product_qty: number | null;
  prepared_water_l: number | null;
  prepared_at: string | null;
}

export interface PrepTank {
  tankNo: number;
  tanks: number;
  productQty: number;
  waterL: number;
  // Null: not prepared yet.
  prepared: { id: string; productQty: number; waterL: number; at: string } | null;
}

export interface PrepJob {
  requestId: string;
  requestNumber: string;
  parcelId: string;
  parcelName: string;
  robotId: string;
  robotName: string;
  stationName: string | null;
  assignmentStatus: string;
  startAt: string | null;
  prescriptionStatus: string | null;
  productName: string | null;
  registrationNo: string | null;
  doseUnit: string | null;
  stockId: string | null;
  stockBalance: number | null;
  tanks: PrepTank[];
}

// Rows → one job per (request, robot), in the rows' order (start time, robot,
// request); tanks by number, each once.
export function groupPrepRows(rows: PrepRow[]): PrepJob[] {
  const jobs = new Map<string, PrepJob>();
  for (const r of rows) {
    const key = `${r.service_request_id}/${r.robot_id}`;
    let job = jobs.get(key);
    if (!job) {
      job = {
        requestId: r.service_request_id,
        requestNumber: r.request_number,
        parcelId: r.parcel_id,
        parcelName: r.parcel_name,
        robotId: r.robot_id,
        robotName: r.robot_name,
        stationName: r.station_name,
        assignmentStatus: r.assignment_status,
        startAt: r.start_at,
        prescriptionStatus: r.prescription_status,
        productName: r.product_name,
        registrationNo: r.registration_no,
        doseUnit: r.dose_unit,
        stockId: r.stock_id,
        stockBalance: r.stock_balance === null ? null : Number(r.stock_balance),
        tanks: [],
      };
      jobs.set(key, job);
    }
    if (
      r.tank_no === null ||
      r.tanks === null ||
      r.product_qty === null ||
      r.water_l === null ||
      job.tanks.some((t) => t.tankNo === r.tank_no)
    )
      continue;
    job.tanks.push({
      tankNo: r.tank_no,
      tanks: r.tanks,
      productQty: Number(r.product_qty),
      waterL: Number(r.water_l),
      prepared:
        r.preparation_id && r.prepared_at
          ? {
              id: r.preparation_id,
              productQty: Number(r.prepared_product_qty ?? 0),
              waterL: Number(r.prepared_water_l ?? 0),
              at: r.prepared_at,
            }
          : null,
    });
  }
  for (const job of jobs.values()) job.tanks.sort((a, b) => a.tankNo - b.tankNo);
  return [...jobs.values()];
}

// Why a job's tanks cannot be prepared now (null: they can): no approved
// prescription, no tank plan (no sprayer mounted), no stock at the robot's
// station. ops_record_spray_preparation decides.
export function prepIssue(job: PrepJob): "prescription" | "no_tanks" | "no_stock" | null {
  if (job.prescriptionStatus !== "approved") return "prescription";
  if (job.tanks.length === 0) return "no_tanks";
  if (job.stockId === null) return "no_stock";
  return null;
}

// ---------------------------------------------------------------------------
// Stock
// ---------------------------------------------------------------------------

export type MovementKind = "receipt" | "prepared" | "returned" | "disposed" | "mix_disposed";

export interface StockTotals {
  received: number;
  prepared: number;
  returned: number;
  disposed: number;
  // The product in wasted mixes: already counted in prepared.
  mixDisposed: number;
  balance: number;
}

// Hundredths, so 0.1 + 0.2 stays 0.3.
const cents = (x: number) => Math.round(x * 100);

// Receipts minus prepared, returned and disposed (private.chemical_balance);
// mix_disposed does not change the balance; unknown kinds are ignored.
export function stockTotals(movements: { kind: string; quantity: number }[]): StockTotals {
  const sum: Record<MovementKind, number> = {
    receipt: 0,
    prepared: 0,
    returned: 0,
    disposed: 0,
    mix_disposed: 0,
  };
  for (const m of movements)
    if (Object.hasOwn(sum, m.kind)) sum[m.kind as MovementKind] += cents(Number(m.quantity));
  return {
    received: sum.receipt / 100,
    prepared: sum.prepared / 100,
    returned: sum.returned / 100,
    disposed: sum.disposed / 100,
    mixDisposed: sum.mix_disposed / 100,
    balance: (sum.receipt - sum.prepared - sum.returned - sum.disposed) / 100,
  };
}

export function stockBalance(movements: { kind: string; quantity: number }[]): number {
  return stockTotals(movements).balance;
}

// ---------------------------------------------------------------------------
// Forms
// ---------------------------------------------------------------------------

// A positive quantity with at most two decimals, comma or dot ("1,5", "250");
// at most 1 000 000 (the functions' limit).
export function parseQuantity(input: string): number | null {
  const text = input.replace(/\s+/g, "").replace(",", ".");
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(text)) return null;
  const value = Number(text);
  return value > 0 && value <= 1_000_000 ? value : null;
}

export const DOSE_UNITS = ["ml", "l", "g", "kg"] as const;
export type DoseUnit = (typeof DOSE_UNITS)[number];
export const isDoseUnit = (v: string): v is DoseUnit =>
  (DOSE_UNITS as readonly string[]).includes(v);

// Label photos: the bucket service-documents takes these image types (and
// PDF, for prescriptions). Below the server action body limit (next.config.ts)
// and Vercel's 4.5 MB, as visit-evidence.
export const LABEL_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
export const LABEL_MAX_BYTES = 4 * 1024 * 1024;

// The stored extension of an upload, or null when not allowed. The type the
// browser sent decides; a .jpeg name keeps its own spelling.
export function labelExtension(file: { type: string; name: string; size: number }): string | null {
  const ext = LABEL_TYPES[file.type];
  if (!ext || file.size <= 0 || file.size > LABEL_MAX_BYTES) return null;
  return ext === "jpg" && /\.jpeg$/i.test(file.name) ? "jpeg" : ext;
}

// <org>/<parcel>/<sha256 hex>.<ext> (private.service_document_ok).
export function labelPath(orgId: string, parcelId: string, sha256: string, ext: string): string {
  return `${orgId}/${parcelId}/${sha256}.${ext}`;
}

// A spraying request a product may be received for (ops_receive_chemical):
// open, with a current prescription that is not rejected.
export const RECEIVABLE_STATUSES = ["pre_request", "requested", "scheduled"] as const;

export function receivable(request: {
  status: string;
  prescriptionStatus: string | null;
}): boolean {
  return (
    (RECEIVABLE_STATUSES as readonly string[]).includes(request.status) &&
    request.prescriptionStatus !== null &&
    request.prescriptionStatus !== "rejected"
  );
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

// A station RPC's error in Turkish: invalid_input names the field in detail,
// invalid_status tank_prepared a tank already prepared.
export function stationErrorText(
  error: { code?: string; message?: string; details?: string | null } | null,
): string {
  const message = error?.message ?? "";
  const detail = error?.details ?? "";
  switch (message) {
    case "invalid_input":
      return Object.hasOwn(E.field, detail) ? E.field[detail] : E.generic;
    case "invalid_status":
      return detail === "tank_prepared" ? E.tank_prepared : E.invalid_status;
    case "forbidden":
    case "not_found":
    case "demo_read_only":
      return E[message];
  }
  if (error?.code === "42501") return E.forbidden;
  if (error?.code === "P0002") return E.not_found;
  return E.generic;
}

// ---------------------------------------------------------------------------
// Addresses and notices (?org=, ?bilgi=; only known notices are read back)
// ---------------------------------------------------------------------------

export const STATION_NOTICES = [
  "prepared",
  "received",
  "returned",
  "disposed",
  "mix_disposed",
  "mix_none",
] as const;
export type StationNotice = (typeof STATION_NOTICES)[number];

export function stationHref(org?: string | null, notice?: StationNotice): string {
  const q = new URLSearchParams();
  if (org) q.set("org", org);
  if (notice) q.set("bilgi", notice);
  const s = q.toString();
  return s ? `/operasyon/istasyon?${s}` : "/operasyon/istasyon";
}

export function readStationNotice(
  params: Record<string, string | string[] | undefined>,
): string | null {
  const v = params.bilgi;
  const notice = Array.isArray(v) ? v[0] : v;
  return notice && (STATION_NOTICES as readonly string[]).includes(notice)
    ? stationsText.notices[notice]
    : null;
}
