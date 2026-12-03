import { describe, expect, it } from "vitest";
import {
  checkParamForm,
  minutesText,
  paramName,
  paramProblemOf,
  paramProblemText,
  paramsFromForm,
  paramValueText,
} from "./param-form";
import type { ParamSchema } from "./params";

const TILL: ParamSchema = {
  schema: "orchados.params/1",
  version: 1,
  fields: [
    {
      key: "radius_m",
      type: "number",
      label: "Gövdeden yarıçap",
      unit: "m",
      optional: true,
      min: 0.3,
      max: 1.5,
      step: 0.1,
    },
    { key: "excluded_rows", type: "row_list", label: "İşlenmeyecek sıralar", optional: true },
  ],
};
const RENT: ParamSchema = {
  schema: "orchados.params/1",
  version: 1,
  fields: [
    { key: "date", type: "date", label: "Tarih" },
    { key: "start", type: "time", label: "Başlangıç", step: 30 },
  ],
};
const reader = (values: Record<string, string>) => (name: string) => values[name] ?? "";

describe("service parameters on the form", () => {
  it("reads numbers (comma decimals), row lists and texts; blanks are left out", () => {
    expect(paramName("radius_m")).toBe("p_radius_m");
    expect(paramsFromForm(TILL, reader({ p_radius_m: "0,8", p_excluded_rows: "4, 1 7" }))).toEqual({
      radius_m: 0.8,
      excluded_rows: [4, 1, 7],
    });
    expect(paramsFromForm(TILL, reader({ p_radius_m: " " }))).toEqual({});
  });

  it("checks before the database", () => {
    expect(checkParamForm(TILL, reader({ p_excluded_rows: "1, 2" }))).toEqual({
      ok: true,
      params: { excluded_rows: [1, 2] },
    });
    expect(checkParamForm(TILL, reader({ p_excluded_rows: "bir" }))).toEqual({
      ok: false,
      field: "excluded_rows",
      code: "type",
    });
    expect(checkParamForm(RENT, reader({ p_date: "2027-05-10", p_start: "09:15" }))).toEqual({
      ok: false,
      field: "start",
      code: "step",
    });
  });

  it("reads the database's answer and names the field", () => {
    const p = paramProblemOf({ message: "invalid_input", details: "params.radius_m", hint: "max" });
    expect(p).toEqual({ field: "radius_m", code: "max" });
    expect(paramProblemText(TILL, p!)).toBe("Gövdeden yarıçap: çok büyük");
    expect(paramProblemOf({ message: "invalid_input", details: "note" })).toBeNull();
    expect(paramProblemText(null, { field: "x", code: "weird" })).toBe("x: biçimi hatalı");
  });

  it("shows values and durations", () => {
    expect(paramValueText(TILL.fields[0], 0.8)).toBe("0,8 m");
    expect(paramValueText(TILL.fields[1], [1, 4])).toBe("1, 4");
    expect(minutesText(150)).toBe("2 saat 30 dakika");
    expect(minutesText(120)).toBe("2 saat");
    expect(minutesText(30)).toBe("30 dakika");
  });
});
