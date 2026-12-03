import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { checkParams, schemaProblem, type ParamSchema } from "./params";

const VECTORS = JSON.parse(
  readFileSync(
    path.resolve(
      __dirname,
      "../../../../../supabase/functions/_shared/service-params.vectors.json",
    ),
    "utf8",
  ),
) as {
  schemas: Record<string, ParamSchema>;
  cases: {
    name: string;
    schema: string;
    params: unknown;
    ok: boolean;
    out?: Record<string, unknown>;
    field?: string;
    code?: string;
  }[];
};

describe("orchados.params/1", () => {
  it("has well formed vector schemas", () => {
    for (const [name, s] of Object.entries(VECTORS.schemas))
      expect(schemaProblem(s), name).toBeNull();
  });

  for (const c of VECTORS.cases) {
    it(c.name, () => {
      const r = checkParams(VECTORS.schemas[c.schema], c.params);
      if (c.ok) expect(r).toEqual({ ok: true, params: c.out });
      else expect(r).toEqual({ ok: false, field: c.field, code: c.code });
    });
  }

  it("refuses malformed schemas", () => {
    const base = VECTORS.schemas.tillage;
    expect(schemaProblem(null)).toBe("schema");
    expect(schemaProblem({ ...base, schema: "x" })).toBe("schema");
    expect(schemaProblem({ ...base, version: 0 })).toBe("version");
    expect(schemaProblem({ ...base, fields: [base.fields[0], { ...base.fields[0] }] })).toBe("key");
    expect(schemaProblem({ ...base, fields: [{ ...base.fields[0], type: "color" }] })).toBe(
      "radius_m.type",
    );
    expect(
      schemaProblem({ ...base, fields: [{ key: "c", type: "choice", label: "C", options: [] }] }),
    ).toBe("c.options");
    expect(schemaProblem({ ...base, fields: [{ ...base.fields[0], min: 2, max: 1 }] })).toBe(
      "radius_m.max",
    );
    expect(checkParams({ ...base, version: 0 } as ParamSchema, {})).toEqual({
      ok: false,
      field: "schema",
      code: "schema",
    });
  });
});
