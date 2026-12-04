import { servicesText as S } from "@/lib/i18n/messages/services";
import { checkParams, type ParamField, type ParamSchema } from "./params";

// The request form's service fields (orchados.params/1, multi-service fleet):
// form values to parameters, the server's answer to a message, values to text.
// Pure; unit tested. The database checks again (private.service_params_check).

export type Read = (name: string) => string;

// Form field name of a parameter.
export const paramName = (key: string) => `p_${key}`;

// "1, 4, 7" or "1 4 7" -> [1, 4, 7]; anything else stays a string (the check
// then says type).
function rows(text: string): number[] | string {
  const parts = text
    .split(/[\s,;]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return [];
  if (!parts.every((p) => /^\d{1,4}$/.test(p))) return text;
  return parts.map(Number);
}

function value(field: ParamField, raw: string): unknown {
  const text = raw.trim();
  if (text === "") return undefined;
  if (field.type === "number") {
    const n = Number(text.replace(",", "."));
    return Number.isFinite(n) ? n : text;
  }
  if (field.type === "row_list") return rows(text);
  return text;
}

// The parameters a form carries, as the database expects them.
export function paramsFromForm(schema: ParamSchema, read: Read): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of schema.fields) {
    const v = value(f, read(paramName(f.key)));
    if (v !== undefined) out[f.key] = v;
  }
  return out;
}

export type ParamProblem = { field: string; code: string };

// The form's own check before the database's.
export function checkParamForm(
  schema: ParamSchema,
  read: Read,
): { ok: true; params: Record<string, unknown> } | ({ ok: false } & ParamProblem) {
  const r = checkParams(schema, paramsFromForm(schema, read));
  return r.ok ? { ok: true, params: r.params } : { ok: false, field: r.field, code: r.code };
}

// The database's answer (invalid_input, detail params.<field>, hint <code>).
export function paramProblemOf(
  error: { message?: string; details?: string | null; hint?: string | null } | null,
): ParamProblem | null {
  if (!error || error.message !== "invalid_input") return null;
  const m = /^params\.([a-z][a-z0-9_]{0,31})$/.exec(error.details ?? "");
  if (!m) return null;
  return {
    field: m[1],
    code: error.hint && /^[a-z_]{1,20}$/.test(error.hint) ? error.hint : "type",
  };
}

// "Gövdeden yarıçap: çok büyük".
export function paramProblemText(schema: ParamSchema | null, p: ParamProblem): string {
  const label = schema?.fields.find((f) => f.key === p.field)?.label ?? p.field;
  return S.params.error(label, S.params.why[p.code] ?? S.params.why.type);
}

// A stored parameter as text for the request pages ("0,8 m", "1, 4").
export function paramValueText(field: ParamField, v: unknown): string {
  if (Array.isArray(v)) return v.join(", ");
  if (typeof v === "number") {
    const n = v.toLocaleString("tr-TR", { maximumFractionDigits: 2 });
    return field.unit ? `${n} ${field.unit}` : n;
  }
  if (field.type === "choice")
    return field.options?.find((o) => o.value === v)?.label ?? String(v ?? "");
  return String(v ?? "");
}

// Minutes as "2 saat" / "30 dakika" / "1 saat 30 dakika".
export function minutesText(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return [h > 0 ? `${h} saat` : "", m > 0 ? `${m} dakika` : ""].filter(Boolean).join(" ");
}
