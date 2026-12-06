import { describe, expect, it } from "vitest";
import { fleetPlannerText as T } from "@/lib/i18n/messages/fleet-planner";
import { stationNetworkText as N } from "@/lib/i18n/messages/station-network";
import {
  buildGrid,
  fleetErrorText,
  localTime,
  networkErrorText,
  parseHeading,
  readNetworkNotice,
  moveDays,
  parseDegree,
  parseSlots,
  parseStationForm,
  planDays,
  planHref,
  readPlanNotice,
  runReasonText,
  reasonLines,
  runCounts,
  slotRange,
  waitingRequests,
  warningDetail,
  warningExplanation,
  warningLabel,
  type PlanAssignment,
} from "./view";

const TODAY = "2027-05-10";

function assignment(over: Partial<PlanAssignment> = {}): PlanAssignment {
  return {
    id: "a-1",
    serviceRequestId: "r-1",
    requestNumber: "H-0001",
    parcelId: "p-1",
    parcelName: "Kuzey",
    robotId: "rb-1",
    startDay: "2027-05-11",
    dayCount: 1,
    slots: [{ day: "2027-05-11", start: "2027-05-11T05:00:00Z", end: "2027-05-11T07:30:00Z" }],
    seq: 1,
    status: "proposed",
    locked: false,
    reason: {},
    ...over,
  };
}

const reader = (values: Record<string, string>) => (name: string) => values[name] ?? "";

describe("days and times", () => {
  it("the plan covers today and the next 14 days", () => {
    const days = planDays(TODAY);
    expect(days).toHaveLength(15);
    expect(days[0]).toBe(TODAY);
    expect(days[14]).toBe("2027-05-24");
  });

  it("slots read as Turkish local time", () => {
    expect(localTime("2027-05-11T05:00:00Z")).toBe("08:00");
    expect(
      slotRange({ day: "2027-05-11", start: "2027-05-11T05:00:00Z", end: "2027-05-11T07:30:00Z" }),
    ).toBe("08:00–10:30");
    // Ends at local midnight, the end of working hours.
    expect(
      slotRange({ day: "2027-05-11", start: "2027-05-11T17:00:00Z", end: "2027-05-11T21:00:00Z" }),
    ).toBe("20:00–24:00");
  });

  it("malformed slots are dropped", () => {
    expect(parseSlots(null)).toBeNull();
    expect(parseSlots([{ day: "x", start: "a", end: "b" }])).toBeNull();
    expect(
      parseSlots([
        { day: "2027-05-11", start: "2027-05-11T05:00:00Z", end: "2027-05-11T06:00:00Z" },
        { day: "2027-05-12" },
      ]),
    ).toHaveLength(1);
  });

  it("a job moves to tomorrow..today+14; today only for today's job", () => {
    const later = moveDays(TODAY, "2027-05-12");
    expect(later[0]).toBe("2027-05-11");
    expect(later.at(-1)).toBe("2027-05-24");
    expect(later).toHaveLength(14);
    const todays = moveDays(TODAY, TODAY);
    expect(todays[0]).toBe(TODAY);
    expect(todays).toHaveLength(15);
  });
});

describe("rental assignments", () => {
  it("keep their flag through the grid", () => {
    const rows = buildGrid(
      [assignment({ rental: true, robotId: "rb-1" })],
      [{ id: "rb-1", name: "Taşıyıcı" }],
      planDays(TODAY),
    );
    expect(rows[0].cells.flat()[0].assignment.rental).toBe(true);
    expect(T.grid.rental).toBe("Kiralama");
  });
});

describe("buildGrid", () => {
  const days = planDays(TODAY);
  const robots = [
    { id: "rb-1", name: "MARABA-1" },
    { id: "rb-2", name: "MARABA-2" },
  ];

  it("puts a job in its robot's row on its day", () => {
    const grid = buildGrid([assignment()], robots, days);
    expect(grid.map((r) => r.name)).toEqual(["MARABA-1", "MARABA-2"]);
    expect(grid[0].cells[1]).toHaveLength(1);
    expect(grid[0].cells[1][0].slot?.day).toBe("2027-05-11");
    expect(grid[1].cells.every((c) => c.length === 0)).toBe(true);
  });

  it("a multi-day job appears on each day of its slots", () => {
    const a = assignment({
      dayCount: 2,
      slots: [
        { day: "2027-05-11", start: "2027-05-11T04:00:00Z", end: "2027-05-11T16:00:00Z" },
        { day: "2027-05-12", start: "2027-05-12T04:00:00Z", end: "2027-05-12T08:00:00Z" },
      ],
    });
    const row = buildGrid([a], robots, days)[0];
    expect(row.cells[1][0]).toMatchObject({ dayIndex: 1, dayTotal: 2 });
    expect(row.cells[2][0]).toMatchObject({ dayIndex: 2, dayTotal: 2 });
  });

  it("without slots a job takes day_count days from its start", () => {
    const a = assignment({ slots: null, dayCount: 2, startDay: TODAY });
    const row = buildGrid([a], robots, days)[0];
    expect(row.cells[0][0].slot).toBeNull();
    expect(row.cells[1]).toHaveLength(1);
  });

  it("a job without robot goes to the last row 'Robot seçilmedi'", () => {
    const grid = buildGrid([assignment({ robotId: null, locked: true })], robots, days);
    expect(grid.at(-1)?.robotId).toBeNull();
    expect(grid.at(-1)?.name).toBe(T.grid.noRobot);
  });

  it("a job of a robot not in the list gets its own named row", () => {
    const grid = buildGrid(
      [assignment({ robotId: "rb-9" })],
      robots,
      days,
      new Map([["rb-9", "Eski"]]),
    );
    expect(grid.map((r) => r.name)).toEqual(["MARABA-1", "MARABA-2", "Eski"]);
  });

  it("orders a cell by start time; days outside the horizon are left out", () => {
    const early = assignment({
      id: "a-2",
      requestNumber: "H-0002",
      seq: 2,
      slots: [{ day: "2027-05-11", start: "2027-05-11T04:00:00Z", end: "2027-05-11T05:00:00Z" }],
    });
    const outside = assignment({
      id: "a-3",
      slots: [{ day: "2027-06-30", start: "2027-06-30T04:00:00Z", end: "2027-06-30T05:00:00Z" }],
    });
    const cell = buildGrid([assignment(), early, outside], robots, days)[0].cells[1];
    expect(cell.map((i) => i.assignment.id)).toEqual(["a-2", "a-1"]);
  });
});

describe("reasonLines", () => {
  const names = new Map([
    ["rb-1", "MARABA-1"],
    ["rb-2", "MARABA-2"],
  ]);

  it("earliest_feasible in Turkish with robots by name", () => {
    const lines = reasonLines(
      {
        rule: "earliest_feasible",
        pass: "risky",
        robot_id: "rb-1",
        day: "2027-05-11",
        days: 1,
        earliest: "2027-05-11",
        deadline: "2027-05-20",
        verdicts: ["risky"],
        work_min: 150,
        travel_min: 40,
        distance_km: 1.234,
        rejected: [{ robot_id: "rb-2", day: "2027-05-11", why: "robot_busy", pass: "suitable" }],
      },
      names,
    );
    const text = lines.map((l) => `${l.label ?? ""}|${l.text}`);
    expect(text[0]).toBe(`|${T.reason.rule.earliest_feasible}`);
    expect(text).toContain(`${T.reason.passLabel}|${T.reason.pass.risky}`);
    expect(text).toContain(`${T.reason.robot}|MARABA-1`);
    expect(text).toContain(`${T.reason.work}|150 dk iş, 40 dk yol (gidiş-dönüş)`);
    expect(text).toContain(`${T.reason.distance}|1,23 km (kuş uçuşu)`);
    expect(text).toContain(`${T.reason.verdicts}|riskli`);
    const rejected = lines.find((l) => l.label === T.reason.rejected);
    expect(rejected?.text).toContain("MARABA-2");
    expect(rejected?.text).toContain(T.reason.why.robot_busy);
    expect(rejected?.text).toContain(T.reason.pass.suitable);
    // No code leaks through.
    for (const l of lines) expect(l.text).not.toMatch(/[a-z]+_[a-z]+/);
  });

  it("the late pass reads as after the last day", () => {
    const lines = reasonLines({ rule: "earliest_feasible", pass: "late" }, names);
    expect(lines[1].text).toBe("son günden sonra");
  });

  it("kept and ops_moved", () => {
    expect(reasonLines({ rule: "kept", why: "locked" }, names).map((l) => l.text)).toEqual([
      T.reason.rule.kept,
      T.reason.kept.locked,
    ]);
    const moved = reasonLines(
      { rule: "ops_moved", from_day: "2027-05-11", from_robot_id: "rb-2" },
      names,
    );
    expect(moved[0].text).toBe(T.reason.rule.ops_moved);
    expect(moved[1].text).toContain("MARABA-2");
  });

  it("no reason", () => {
    expect(reasonLines({}, names)).toEqual([{ label: null, text: T.reason.none }]);
  });
});

describe("warnings", () => {
  it("every code has a Turkish label and an explanation", () => {
    for (const code of [
      "no_capable_robot",
      "out_of_range",
      "no_boundary",
      "no_price",
      "deadline_missed",
      "weather",
      "weather_unknown",
      "capacity",
      "robot_paused",
      "robot_offline",
      "robot_rejected",
      "robot_no_station",
      "dispatch_failed",
      "no_prescription",
      "no_product",
      "no_trees",
      "phi_conflict",
      "no_attachment",
      "prep_missing",
    ]) {
      expect(warningLabel(code), code).not.toBe(code);
      expect(warningExplanation(code), code).toBeTruthy();
    }
    expect(warningLabel("brand_new")).toBe("brand_new");
    expect(warningExplanation("toString")).toBeNull();
  });

  it("an expired prescription has its own label and explanation", () => {
    expect(warningLabel("no_prescription")).toBe("Onaylı reçete yok");
    expect(warningLabel("no_prescription", { expired: "2027-05-12", day: "2027-05-14" })).toBe(
      "Reçetenin süresi dolmuş",
    );
    expect(warningExplanation("no_prescription", { expired: "2027-05-12" })).toBe(
      T.warnings.expiredExplain,
    );
    expect(warningExplanation("no_prescription", { state: "pending" })).toBe(
      T.warnings.explain.no_prescription,
    );
    // expired only matters for no_prescription.
    expect(warningLabel("no_product", { expired: "2027-05-12" })).toBe("İstasyonda ürün yok");
  });

  it("multi-service details", () => {
    expect(warningDetail({ state: "pending", day: "2027-05-14" })).toBe(
      "gün: Cum 14 May · reçete onay bekliyor",
    );
    expect(warningDetail({ state: "none" })).toBe("reçete yok");
    expect(warningDetail({ state: "approved" })).toBe("");
    expect(warningDetail({ expired: "2027-05-12" })).toBe(
      "reçetenin süresi doldu (son geçerli gün: Çar 12 May)",
    );
    expect(warningDetail({ station_id: "s-1", needed: 1250.5, in_stock: 300 })).toBe(
      "gerekli: 1.250,5, istasyonda: 300",
    );
    expect(warningDetail({ station_id: null, needed: 20, in_stock: 0 })).toBe(
      "robotun istasyonu yok · gerekli: 20, istasyonda: 0",
    );
    expect(warningDetail({ tanks: 3, prepared: 1 })).toBe("hazırlanan tank: 1/3");
    expect(warningDetail({ rental: true, day: "2027-05-14" })).toBe(
      "gün: Cum 14 May · hasat yardımcısı rezervasyonu",
    );
    expect(warningDetail({ dispatch_hold: ["wind", "rain", "brand_new"] })).toBe(
      "robota gönderilmedi: rüzgâr, yağış, brand_new",
    );
    expect(warningDetail({ why: "phi_conflict" })).toBe(
      "neden: hasat öncesi bekleme süresi çakışıyor",
    );
  });

  it("the detail as one line", () => {
    expect(warningDetail({})).toBe("");
    expect(warningDetail({ deadline: "2027-05-20", day: "2027-05-22" })).toBe(
      "gün: Cmt 22 May · son gün: Per 20 May",
    );
    expect(warningDetail({ locked: true, why: "weather" })).toBe(
      "kilitli iş · neden: hava uygun değil",
    );
    expect(warningDetail({ station: false, model_figures: true })).toBe("ana istasyon yok");
    expect(warningDetail({ rejected: [{ why: "capacity" }, { why: "weather" }] })).toBe(
      "2 aday elendi",
    );
    expect(warningDetail({ error: "robot_busy", detail: null })).toBe("hata: robot_busy");
    // A charging robot: why, and when it works again (Turkey's time).
    expect(warningDetail({ why: "charging", ready_at: "2027-05-10T06:10:00.000Z" })).toBe(
      "neden: robot şarjda · hazır: 09:10",
    );
    expect(warningDetail({ why: "rejected" })).toBe("neden: robot bugün bir işi reddetti");
    expect(warningDetail({ why: "charging", ready_at: "not a time" })).toBe("neden: robot şarjda");
  });

  it("requests without assignment and warning wait for the nightly plan", () => {
    const requests = [{ id: "r-1" }, { id: "r-2" }, { id: "r-3" }];
    expect(waitingRequests(requests, new Set(["r-1"]), new Set(["r-2"]))).toEqual([{ id: "r-3" }]);
  });

  it("run counts default to zero", () => {
    expect(runCounts(null)).toEqual({
      changed: 0,
      inserted: 0,
      committed: 0,
      dispatched: 0,
      warnings: 0,
    });
    expect(
      runCounts({ changed: 3, inserted: 2, committed: 1, dispatched: 1, warnings: 4 }),
    ).toEqual({
      changed: 3,
      inserted: 2,
      committed: 1,
      dispatched: 1,
      warnings: 4,
    });
  });
});

describe("runReasonText", () => {
  it("what woke a run in Turkish", () => {
    expect(runReasonText(null)).toBeNull();
    expect(runReasonText("manual")).toBeNull();
    expect(runReasonText("unlock")).toBe(T.run.reason.unlock);
    expect(runReasonText("mission_rejected")).toBe("robot görevi: reddedildi");
    expect(runReasonText("request_cancelled")).toBe("talep: iptal edildi");
    expect(runReasonText("brand_new")).toBe("brand_new");
  });
});

describe("station form", () => {
  it("degrees with comma or dot", () => {
    expect(parseDegree("38,4237")).toBe(38.4237);
    expect(parseDegree("-27.1")).toBe(-27.1);
    expect(parseDegree("abc")).toBeNull();
    expect(parseDegree("")).toBeNull();
  });

  it("parses and names the wrong field", () => {
    expect(
      parseStationForm(
        reader({ name: "Merkez", lat: "38,42", lon: "27,14", charge_slots: "2", active: "on" }),
      ),
    ).toEqual({
      ok: true,
      value: {
        kind: "charge",
        name: "Merkez",
        lat: 38.42,
        lon: 27.14,
        chargeSlots: 2,
        active: true,
        chemicalStorage: false,
        fill: null,
        // A charge station never keeps a fill point.
        clearFill: true,
        dockHeading: null,
      },
    });
    expect(parseStationForm(reader({ lat: "1", lon: "1", charge_slots: "1" }))).toEqual({
      ok: false,
      field: "name",
    });
    expect(parseStationForm(reader({ name: "A", lat: "95", lon: "1", charge_slots: "1" }))).toEqual(
      { ok: false, field: "position" },
    );
    expect(parseStationForm(reader({ name: "A", lat: "1", lon: "1", charge_slots: "51" }))).toEqual(
      { ok: false, field: "charge_slots" },
    );
    expect(
      parseStationForm(reader({ name: "A", lat: "1", lon: "1", charge_slots: "3" })),
    ).toMatchObject({ ok: true, value: { active: false } });
  });

  it("chemical storage and the fill point (both or none)", () => {
    const base = { kind: "depot", name: "A", lat: "38,4", lon: "27,1", charge_slots: "1" };
    expect(
      parseStationForm(
        reader({ ...base, chemical_storage: "on", fill_lat: "38,41", fill_lon: "27.12" }),
      ),
    ).toMatchObject({
      ok: true,
      value: { chemicalStorage: true, fill: { lat: 38.41, lon: 27.12 } },
    });
    expect(parseStationForm(reader({ ...base, fill_lat: "38,41" }))).toEqual({
      ok: false,
      field: "fill_point",
    });
    expect(parseStationForm(reader({ ...base, fill_lat: "38", fill_lon: "200" }))).toEqual({
      ok: false,
      field: "fill_point",
    });
    expect(T.errors.field.fill_point).toBeTruthy();
    // Clearing the stored fill point at a depot.
    expect(
      parseStationForm(reader({ ...base, fill_clear: "on", fill_lat: "38", fill_lon: "27" })),
    ).toMatchObject({ ok: true, value: { fill: null, clearFill: true } });
  });

  it("kind and docking heading (station network)", () => {
    const base = { name: "A", lat: "38,4", lon: "27,1", charge_slots: "1" };
    // A charge station drops storage and the fill point.
    expect(
      parseStationForm(
        reader({ ...base, kind: "charge", chemical_storage: "on", fill_lat: "38", fill_lon: "27" }),
      ),
    ).toMatchObject({ ok: true, value: { kind: "charge", chemicalStorage: false, fill: null } });
    expect(
      parseStationForm(reader({ ...base, kind: "depot", dock_heading: "90,5" })),
    ).toMatchObject({ ok: true, value: { kind: "depot", dockHeading: 90.5, clearFill: false } });
    expect(parseStationForm(reader({ ...base, kind: "silo" }))).toEqual({
      ok: false,
      field: "kind",
    });
    expect(parseStationForm(reader({ ...base, dock_heading: "360" }))).toEqual({
      ok: false,
      field: "dock_heading",
    });
    expect(T.errors.field.kind && T.errors.field.dock_heading).toBeTruthy();
  });

  it("reads a heading", () => {
    expect(parseHeading("")).toBeNull();
    expect(parseHeading(" 0 ")).toBe(0);
    expect(parseHeading("359,9")).toBe(359.9);
    // Any decimals, as the database stores them (a value saved through the RPC).
    expect(parseHeading("12,3456")).toBe(12.3456);
    expect(parseHeading("360")).toBeUndefined();
    expect(parseHeading("-5")).toBeUndefined();
    expect(parseHeading("kuzey")).toBeUndefined();
  });
});

describe("networkErrorText", () => {
  it("maps the path rules and fields", () => {
    expect(networkErrorText({ message: "edge_endpoint_far", details: "to" })).toBe(
      N.errors.edge_endpoint_far.to,
    );
    expect(networkErrorText({ message: "edge_endpoint_far", details: "from" }, true)).toBe(
      N.errors.edge_endpoint_far.import_from,
    );
    expect(networkErrorText({ message: "edge_too_long", details: "2613" })).toBe(
      N.errors.edgeTooLong("2.613"),
    );
    expect(networkErrorText({ message: "invalid_input", details: "self_intersecting" })).toBe(
      N.errors.field.self_intersecting,
    );
    expect(networkErrorText({ message: "invalid_input", details: "???" })).toBe(N.errors.generic);
    expect(networkErrorText({ message: "node_in_use", details: "moved" })).toBe(
      N.errors.node_in_use,
    );
    expect(networkErrorText({ message: "x", code: "42501" })).toBe(N.errors.forbidden);
    expect(fleetErrorText({ message: "node_in_use" })).toBe(T.errors.node_in_use);
  });
});

describe("fleetErrorText", () => {
  it("maps codes, fields and sub-reasons", () => {
    expect(fleetErrorText({ message: "invalid_input", details: "day" })).toBe(T.errors.field.day);
    expect(fleetErrorText({ message: "invalid_input", details: "robot" })).toBe(
      T.errors.field.robot,
    );
    expect(fleetErrorText({ message: "invalid_input", details: "other" })).toBe(T.errors.generic);
    expect(fleetErrorText({ message: "invalid_status", details: "no_robot" })).toBe(
      T.errors.no_robot,
    );
    expect(fleetErrorText({ message: "invalid_status" })).toBe(T.errors.invalid_status);
    expect(fleetErrorText({ message: "withdrawal_period", details: "2027-05-20" })).toBe(
      T.errors.withdrawalUntil("Per 20 May"),
    );
    expect(fleetErrorText({ message: "demo_read_only", code: "42501" })).toBe(
      T.errors.demo_read_only,
    );
    expect(fleetErrorText({ message: "permission denied", code: "42501" })).toBe(
      T.errors.forbidden,
    );
    expect(fleetErrorText(null)).toBe(T.errors.generic);
  });
});

describe("addresses", () => {
  it("plan and station links carry the org and a known notice only", () => {
    expect(planHref.plan("o1", "moved")).toBe("/operasyon/plan?org=o1&bilgi=moved");
    expect(planHref.stations(null, undefined, "s1")).toBe("/operasyon/plan/istasyonlar?duzenle=s1");
    expect(readPlanNotice({ bilgi: "moved" })).toBe(T.notices.moved);
    expect(readPlanNotice({ bilgi: "<script>" })).toBeNull();
    expect(planHref.network("o1", "edge_saved")).toBe("/operasyon/plan/ag?org=o1&bilgi=edge_saved");
    expect(readNetworkNotice({ bilgi: "edge_approved" })).toBe(N.notices.edge_approved);
    expect(readNetworkNotice({ bilgi: "moved" })).toBeNull();
  });
});
