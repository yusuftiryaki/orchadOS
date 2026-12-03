// Parameter schemas of services, orchados.params/1
// (docs/superpowers/specs/2026-12-03-coklu-hizmet-design.md §5.2;
// docs/veri-modeli.md "Çok hizmetli filo"). A service_type carries one; a
// request stores the parameters it checked and the schema's version. The
// database checks a request with private.service_params_check, the same rules
// as checkParams here (shared vectors: service-params.vectors.json); the web
// form is generated from the schema and checked with this module first.
//
// No Deno or Node APIs: the web app imports it too.

export const PARAMS_SCHEMA = "orchados.params/1";

export const FIELD_TYPES = [
  "number",
  "text",
  "choice",
  "row_list",
  "date",
  "time",
] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

export interface ParamOption {
  value: string;
  label: string;
}

export interface ParamField {
  key: string;
  type: FieldType;
  // Shown to the owner (Turkish, catalogue content).
  label: string;
  help?: string;
  unit?: string;
  // Missing is fine; the model's default applies (number) or nothing.
  optional?: boolean;
  // number: inclusive bounds and step (from min, or 0).
  min?: number;
  max?: number;
  step?: number;
  // text: longest length after trimming (default 200).
  max_length?: number;
  // choice.
  options?: ParamOption[];
}

export interface ParamSchema {
  schema: typeof PARAMS_SCHEMA;
  version: number;
  fields: ParamField[];
}

export type ParamErrorCode =
  | "schema"
  | "unknown"
  | "required"
  | "type"
  | "min"
  | "max"
  | "step"
  | "length"
  | "option";

export type ParamValue = number | string | number[];
export type Params = Record<string, ParamValue>;

export type CheckResult =
  | { ok: true; params: Params }
  | { ok: false; field: string; code: ParamErrorCode };

export const TEXT_MAX_DEFAULT = 200;
export const ROW_LIST_MAX = 200;
const KEY = /^[a-z][a-z0-9_]{0,31}$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
// Step checks tolerate binary fractions (0.1 steps).
const EPS = 1e-9;

const fail = (field: string, code: ParamErrorCode): CheckResult => ({
  ok: false,
  field,
  code,
});

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

// A schema is well formed: the database checks the same before storing one.
export function schemaProblem(schema: unknown): string | null {
  if (!isObject(schema)) return "schema";
  if (schema.schema !== PARAMS_SCHEMA) return "schema";
  if (!Number.isInteger(schema.version) || (schema.version as number) < 1)
    return "version";
  if (!Array.isArray(schema.fields) || schema.fields.length > 20)
    return "fields";
  const keys = new Set<string>();
  for (const f of schema.fields as unknown[]) {
    if (
      !isObject(f) ||
      typeof f.key !== "string" ||
      !KEY.test(f.key) ||
      keys.has(f.key)
    )
      return "key";
    keys.add(f.key);
    if (!FIELD_TYPES.includes(f.type as FieldType)) return `${f.key}.type`;
    if (
      typeof f.label !== "string" ||
      f.label.trim().length === 0 ||
      f.label.length > 80
    )
      return `${f.key}.label`;
    for (const n of ["min", "max", "step"] as const)
      if (
        f[n] !== undefined &&
        (typeof f[n] !== "number" || !Number.isFinite(f[n]))
      )
        return `${f.key}.${n}`;
    if (f.step !== undefined && (f.step as number) <= 0) return `${f.key}.step`;
    if (
      f.min !== undefined &&
      f.max !== undefined &&
      (f.min as number) > (f.max as number)
    )
      return `${f.key}.max`;
    if (f.type === "choice") {
      if (!Array.isArray(f.options) || f.options.length === 0)
        return `${f.key}.options`;
      for (const o of f.options as unknown[])
        if (
          !isObject(o) ||
          typeof o.value !== "string" ||
          typeof o.label !== "string"
        )
          return `${f.key}.options`;
    }
    if (
      f.max_length !== undefined &&
      (!Number.isInteger(f.max_length) ||
        (f.max_length as number) < 1 ||
        (f.max_length as number) > 1000)
    )
      return `${f.key}.max_length`;
  }
  return null;
}

function validDate(s: string): boolean {
  const m = DATE.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return (
    t.getUTCFullYear() === y &&
    t.getUTCMonth() === mo - 1 &&
    t.getUTCDate() === d
  );
}

function onStep(value: number, base: number, step: number): boolean {
  const n = (value - base) / step;
  return Math.abs(n - Math.round(n)) < EPS * Math.max(1, Math.abs(n));
}

// Rounds a number to the step's decimals (0.30000000000000004 -> 0.3).
function tidy(value: number, step: number | undefined): number {
  const decimals =
    step === undefined
      ? 6
      : Math.min(6, (String(step).split(".")[1] ?? "").length);
  return Number(value.toFixed(decimals));
}

function checkField(
  f: ParamField,
  raw: unknown,
): { value: ParamValue } | { code: ParamErrorCode } {
  switch (f.type) {
    case "number": {
      if (typeof raw !== "number" || !Number.isFinite(raw))
        return { code: "type" };
      if (f.min !== undefined && raw < f.min - EPS) return { code: "min" };
      if (f.max !== undefined && raw > f.max + EPS) return { code: "max" };
      if (f.step !== undefined && !onStep(raw, f.min ?? 0, f.step))
        return { code: "step" };
      return { value: tidy(raw, f.step) };
    }
    case "text": {
      if (typeof raw !== "string") return { code: "type" };
      const s = raw.trim();
      if (s.length > (f.max_length ?? TEXT_MAX_DEFAULT))
        return { code: "length" };
      return { value: s };
    }
    case "choice": {
      if (typeof raw !== "string") return { code: "type" };
      if (!(f.options ?? []).some((o) => o.value === raw))
        return { code: "option" };
      return { value: raw };
    }
    case "row_list": {
      if (!Array.isArray(raw)) return { code: "type" };
      if (raw.length > ROW_LIST_MAX) return { code: "length" };
      for (const n of raw)
        if (!Number.isInteger(n) || (n as number) < 1 || (n as number) > 9999)
          return { code: "type" };
      return { value: [...new Set(raw as number[])].sort((a, b) => a - b) };
    }
    case "date": {
      if (typeof raw !== "string" || !validDate(raw)) return { code: "type" };
      return { value: raw };
    }
    case "time": {
      if (typeof raw !== "string") return { code: "type" };
      const m = TIME.exec(raw);
      if (!m) return { code: "type" };
      const minutes = Number(m[1]) * 60 + Number(m[2]);
      if (f.step !== undefined && !onStep(minutes, 0, f.step))
        return { code: "step" };
      return { value: raw };
    }
  }
}

// Missing values: undefined, null, "" and [] (an empty row list is none).
function missing(raw: unknown): boolean {
  return (
    raw === undefined ||
    raw === null ||
    (typeof raw === "string" && raw.trim() === "") ||
    (Array.isArray(raw) && raw.length === 0)
  );
}

// Checks a request's parameters against the service's schema and returns them
// normalized (trimmed text, sorted rows, numbers on their step); missing
// optional ones are left out. Fields are checked in the schema's order and the
// first problem is the answer.
export function checkParams(schema: ParamSchema, params: unknown): CheckResult {
  if (schemaProblem(schema) !== null) return fail("schema", "schema");
  if (params === null || params === undefined) params = {};
  if (!isObject(params)) return fail("params", "type");
  const known = new Set(schema.fields.map((f) => f.key));
  for (const key of Object.keys(params).sort())
    if (!known.has(key)) return fail(key, "unknown");
  const out: Params = {};
  for (const f of schema.fields) {
    const raw = params[f.key];
    if (missing(raw)) {
      if (f.optional) continue;
      return fail(f.key, "required");
    }
    const r = checkField(f, raw);
    if ("code" in r) return fail(f.key, r.code);
    out[f.key] = r.value;
  }
  return { ok: true, params: out };
}

// The empty schema of a service without parameters (mowing).
export const EMPTY_SCHEMA: ParamSchema = {
  schema: PARAMS_SCHEMA,
  version: 1,
  fields: [],
};
