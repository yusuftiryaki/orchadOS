import { describe, expect, it } from "vitest";
import { documentPath, parsePrescriptionForm } from "./prescription";

const FORM: Record<string, string> = {
  product_name: " Örnek EC ",
  registration_no: "RX-1",
  dose_per_donum: "100",
  dose_unit: "ml",
  water_l_per_donum: "50,5",
  target_pest: "Psillid",
  phi_days: "14",
  rei_hours: "24",
  prescribed_on: "2027-05-01",
  valid_days: "30",
};
const read =
  (over: Record<string, string> = {}) =>
  (n: string) =>
    ({ ...FORM, ...over })[n] ?? "";

describe("prescription form", () => {
  it("reads the fields", () => {
    expect(parsePrescriptionForm(read(), "2027-05-10")).toEqual({
      ok: true,
      value: {
        product_name: "Örnek EC",
        registration_no: "RX-1",
        dose_per_donum: 100,
        dose_unit: "ml",
        water_l_per_donum: 50.5,
        target_pest: "Psillid",
        phi_days: 14,
        rei_hours: 24,
        prescribed_on: "2027-05-01",
        valid_days: 30,
      },
    });
  });
  it.each([
    [{ product_name: "" }, "product_name"],
    [{ dose_unit: "cup" }, "dose"],
    [{ water_l_per_donum: "0" }, "water"],
    [{ phi_days: "1.5" }, "phi_days"],
    [{ rei_hours: "800" }, "rei_hours"],
    [{ prescribed_on: "2027-06-01" }, "prescribed_on"],
    [{ valid_days: "0" }, "valid_days"],
  ])("refuses %o", (over, field) => {
    expect(parsePrescriptionForm(read(over), "2027-05-10")).toEqual({ ok: false, field });
  });
  it("addresses the document by its hash, PDF or photo up to 10 MB", () => {
    const sha = "a".repeat(64);
    expect(documentPath("o", "p", sha, "application/pdf", 1000)).toBe(`o/p/${sha}.pdf`);
    expect(documentPath("o", "p", sha, "image/gif", 1000)).toBeNull();
    expect(documentPath("o", "p", sha, "image/jpeg", 11 * 1024 * 1024)).toBeNull();
    expect(documentPath("o", "p", "x", "image/jpeg", 10)).toBeNull();
  });
});
