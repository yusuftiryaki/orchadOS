// The owner's spraying prescription (multi-service fleet, design §5.4): the
// form's fields and the private document. Pure helpers are unit tested; the
// database checks again (customer_submit_prescription). The document is
// never sent anywhere but the private bucket service-documents.

export const DOCUMENT_TYPES: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
// Server action bodies are limited to 5 MB (next.config.ts; Vercel 4.5 MB): 4 MB.
export const DOCUMENT_MAX_BYTES = 4 * 1024 * 1024;
export const DOSE_UNITS = ["ml", "l", "g", "kg"] as const;

export interface PrescriptionFields {
  product_name: string;
  registration_no: string;
  dose_per_donum: number;
  dose_unit: (typeof DOSE_UNITS)[number];
  water_l_per_donum: number;
  target_pest: string;
  phi_days: number;
  rei_hours: number;
  prescribed_on: string;
  valid_days: number;
}

const num = (s: string) => {
  const n = Number(s.trim().replace(",", "."));
  return s.trim() !== "" && Number.isFinite(n) ? n : null;
};
const int = (s: string, min: number, max: number) => {
  const n = num(s);
  return n !== null && Number.isInteger(n) && n >= min && n <= max ? n : null;
};

export function parsePrescriptionForm(
  read: (name: string) => string,
  today: string,
): { ok: true; value: PrescriptionFields } | { ok: false; field: string } {
  const text = (name: string, max: number) => {
    const v = read(name).trim();
    return v.length >= 1 && v.length <= max ? v : null;
  };
  const product = text("product_name", 120);
  if (!product) return { ok: false, field: "product_name" };
  const registration = text("registration_no", 60);
  if (!registration) return { ok: false, field: "registration_no" };
  const dose = num(read("dose_per_donum"));
  const unit = read("dose_unit");
  if (dose === null || dose <= 0 || !(DOSE_UNITS as readonly string[]).includes(unit))
    return { ok: false, field: "dose" };
  const water = num(read("water_l_per_donum"));
  if (water === null || water < 1 || water > 2000) return { ok: false, field: "water" };
  const target = text("target_pest", 120);
  if (!target) return { ok: false, field: "target" };
  const phi = int(read("phi_days"), 0, 365);
  if (phi === null) return { ok: false, field: "phi_days" };
  const rei = int(read("rei_hours"), 0, 720);
  if (rei === null) return { ok: false, field: "rei_hours" };
  const on = read("prescribed_on");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(on) || on > today) return { ok: false, field: "prescribed_on" };
  const valid = int(read("valid_days"), 1, 365);
  if (valid === null) return { ok: false, field: "valid_days" };
  return {
    ok: true,
    value: {
      product_name: product,
      registration_no: registration,
      dose_per_donum: dose,
      dose_unit: unit as PrescriptionFields["dose_unit"],
      water_l_per_donum: water,
      target_pest: target,
      phi_days: phi,
      rei_hours: rei,
      prescribed_on: on,
      valid_days: valid,
    },
  };
}

// <org>/<parcel>/<sha256>.<ext> of a document, or null when its type or size
// is not allowed.
export function documentPath(
  orgId: string,
  parcelId: string,
  sha256: string,
  type: string,
  size: number,
): string | null {
  const ext = DOCUMENT_TYPES[type];
  if (!ext || size <= 0 || size > DOCUMENT_MAX_BYTES || !/^[0-9a-f]{64}$/.test(sha256)) return null;
  return `${orgId}/${parcelId}/${sha256}.${ext}`;
}
