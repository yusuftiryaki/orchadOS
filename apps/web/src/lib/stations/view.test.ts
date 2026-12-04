import { describe, expect, it } from "vitest";
import { stationsText as T } from "@/lib/i18n/messages/stations";
import {
  groupPrepRows,
  labelExtension,
  labelPath,
  parseQuantity,
  prepIssue,
  readStationNotice,
  receivable,
  stationErrorText,
  stationHref,
  stockBalance,
  stockTotals,
  type PrepRow,
} from "./view";

// Synthetic rows only: no real product names or registration numbers.
function row(over: Partial<PrepRow> = {}): PrepRow {
  return {
    service_request_id: "r-1",
    request_number: "H-0001",
    parcel_id: "p-1",
    parcel_name: "Kuzey",
    robot_id: "rb-1",
    robot_name: "SIM İlaççı",
    station_id: "st-1",
    station_name: "SIM istasyonu",
    assignment_status: "committed",
    start_at: "2027-05-10T05:00:00Z",
    prescription_id: "x-1",
    prescription_status: "approved",
    product_name: "Örnek ürün A",
    registration_no: "SIM-0001",
    dose_unit: "ml",
    stock_id: "k-1",
    stock_balance: 5000,
    tank_no: 1,
    tanks: 2,
    product_qty: 300,
    water_l: 200,
    preparation_id: null,
    prepared_product_qty: null,
    prepared_water_l: null,
    prepared_at: null,
    ...over,
  };
}

describe("groupPrepRows", () => {
  it("one job per request and robot, tanks in order, each once", () => {
    const jobs = groupPrepRows([
      row({ tank_no: 2, product_qty: 75, water_l: 50 }),
      row({
        tank_no: 1,
        preparation_id: "sp-1",
        prepared_product_qty: 301,
        prepared_water_l: 199.5,
        prepared_at: "2027-05-10T04:30:00Z",
      }),
      row({ tank_no: 2, product_qty: 75, water_l: 50 }),
      row({ service_request_id: "r-2", request_number: "H-0002", robot_id: "rb-2" }),
    ]);
    expect(jobs).toHaveLength(2);
    const [first, second] = jobs;
    expect(first.requestNumber).toBe("H-0001");
    expect(first.tanks.map((t) => t.tankNo)).toEqual([1, 2]);
    expect(first.tanks[0].prepared).toEqual({
      id: "sp-1",
      productQty: 301,
      waterL: 199.5,
      at: "2027-05-10T04:30:00Z",
    });
    expect(first.tanks[1]).toMatchObject({ productQty: 75, waterL: 50, prepared: null });
    expect(second.requestId).toBe("r-2");
  });

  it("a job without a tank plan keeps no tank rows", () => {
    const [job] = groupPrepRows([
      row({ tank_no: null, tanks: null, product_qty: null, water_l: null }),
    ]);
    expect(job.tanks).toEqual([]);
    expect(prepIssue(job)).toBe("no_tanks");
  });

  it("says why tanks cannot be prepared", () => {
    expect(prepIssue(groupPrepRows([row()])[0])).toBeNull();
    expect(prepIssue(groupPrepRows([row({ prescription_status: "pending" })])[0])).toBe(
      "prescription",
    );
    expect(prepIssue(groupPrepRows([row({ prescription_status: null })])[0])).toBe("prescription");
    expect(prepIssue(groupPrepRows([row({ stock_id: null, stock_balance: null })])[0])).toBe(
      "no_stock",
    );
    for (const key of ["prescription", "no_tanks", "no_stock"])
      expect(T.prep.issues[key], key).toBeTruthy();
  });
});

describe("stock", () => {
  it("balance = receipts − prepared − returned − disposed; a wasted mix does not count", () => {
    const movements = [
      { kind: "receipt", quantity: 1000 },
      { kind: "receipt", quantity: 0.3 },
      { kind: "prepared", quantity: 300.1 },
      { kind: "prepared", quantity: 0.2 },
      { kind: "mix_disposed", quantity: 300.1 },
      { kind: "returned", quantity: 100 },
      { kind: "disposed", quantity: 50 },
      { kind: "brand_new", quantity: 999 },
    ];
    expect(stockTotals(movements)).toEqual({
      received: 1000.3,
      prepared: 300.3,
      returned: 100,
      disposed: 50,
      mixDisposed: 300.1,
      balance: 550,
    });
    expect(stockBalance(movements)).toBe(550);
    expect(stockBalance([])).toBe(0);
  });
});

describe("forms", () => {
  it("quantities: positive, comma or dot, two decimals", () => {
    expect(parseQuantity("1,5")).toBe(1.5);
    expect(parseQuantity("250")).toBe(250);
    expect(parseQuantity(" 12.25 ")).toBe(12.25);
    expect(parseQuantity("0")).toBeNull();
    expect(parseQuantity("1,555")).toBeNull();
    expect(parseQuantity("-3")).toBeNull();
    expect(parseQuantity("1.000,5")).toBeNull();
    expect(parseQuantity("2000000")).toBeNull();
    expect(parseQuantity("")).toBeNull();
  });

  it("label photos: image types, size and the content-addressed path", () => {
    const mb = 1024 * 1024;
    expect(labelExtension({ type: "image/jpeg", name: "etiket.jpg", size: mb })).toBe("jpg");
    expect(labelExtension({ type: "image/jpeg", name: "ETIKET.JPEG", size: mb })).toBe("jpeg");
    expect(labelExtension({ type: "image/png", name: "a.png", size: mb })).toBe("png");
    expect(labelExtension({ type: "image/webp", name: "a.webp", size: mb })).toBe("webp");
    expect(labelExtension({ type: "application/pdf", name: "a.pdf", size: mb })).toBeNull();
    expect(labelExtension({ type: "image/png", name: "a.png", size: 5 * mb })).toBeNull();
    expect(labelExtension({ type: "image/png", name: "a.png", size: 0 })).toBeNull();
    const sha = "a".repeat(64);
    expect(labelPath("o-1", "p-1", sha, "png")).toBe(`o-1/p-1/${sha}.png`);
  });

  it("receivable: open request, prescription not rejected", () => {
    expect(receivable({ status: "requested", prescriptionStatus: "approved" })).toBe(true);
    expect(receivable({ status: "pre_request", prescriptionStatus: "pending" })).toBe(true);
    expect(receivable({ status: "scheduled", prescriptionStatus: "approved" })).toBe(true);
    expect(receivable({ status: "requested", prescriptionStatus: "rejected" })).toBe(false);
    expect(receivable({ status: "requested", prescriptionStatus: null })).toBe(false);
    expect(receivable({ status: "done", prescriptionStatus: "approved" })).toBe(false);
  });
});

describe("stationErrorText", () => {
  it("maps fields, tank_prepared and codes", () => {
    for (const detail of [
      "tank",
      "quantity",
      "stock",
      "insufficient_stock",
      "prescription",
      "not_today",
      "no_storage",
      "registration_mismatch",
      "unit",
      "label",
      "reason",
    ])
      expect(stationErrorText({ message: "invalid_input", details: detail }), detail).toBe(
        T.errors.field[detail],
      );
    expect(stationErrorText({ message: "invalid_input", details: "other" })).toBe(T.errors.generic);
    expect(
      stationErrorText({ message: "invalid_status", code: "P0001", details: "tank_prepared" }),
    ).toBe(T.errors.tank_prepared);
    expect(stationErrorText({ message: "invalid_status" })).toBe(T.errors.invalid_status);
    expect(stationErrorText({ message: "forbidden", code: "42501" })).toBe(T.errors.forbidden);
    expect(stationErrorText({ message: "permission denied", code: "42501" })).toBe(
      T.errors.forbidden,
    );
    expect(stationErrorText({ message: "x", code: "P0002" })).toBe(T.errors.not_found);
    expect(stationErrorText(null)).toBe(T.errors.generic);
  });
});

describe("addresses", () => {
  it("org and known notices only", () => {
    expect(stationHref()).toBe("/operasyon/istasyon");
    expect(stationHref("o-1", "prepared")).toBe("/operasyon/istasyon?org=o-1&bilgi=prepared");
    expect(readStationNotice({ bilgi: "received" })).toBe(T.notices.received);
    expect(readStationNotice({ bilgi: "toString" })).toBeNull();
    expect(readStationNotice({})).toBeNull();
  });
});
