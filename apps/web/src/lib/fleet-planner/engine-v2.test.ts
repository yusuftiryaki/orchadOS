import { describe, expect, it } from "vitest";
import { plan } from "../../../../../supabase/functions/_shared/planner/engine.ts";
import type {
  Assignment,
  Capability,
  DayVerdict,
  ModelSpec,
  PlannerInput,
  Request,
  Robot,
  SprayFacts,
} from "../../../../../supabase/functions/_shared/planner/types.ts";

// planner-v2 (docs/superpowers/specs/2026-12-03-coklu-hizmet-design.md §5.7):
// work modes, fixed rentals, attachments, spraying's prescription, product,
// tanks and dispatch check, the pre-harvest interval. Mowing is planner-v1's
// (engine.test.ts, unchanged).

const MODEL = "model-maraba";
const SPRAYER = "att-sprayer";
const TILLER = "att-tiller";
const CARRIER = "att-carrier";
const SPEC: ModelSpec = {
  mowRateM2H: 600,
  batteryWorkMin: 120,
  chargeMin: 90,
  travelKmh: 3,
  rangeKm: 5,
};
const STATION = { id: "st-1", lat: 37.06, lon: 37.38, chargeSlots: 2, chemicalStorage: true };
const BARE = { id: "st-2", lat: 37.06, lon: 37.38, chargeSlots: 2, chemicalStorage: false };
// 08:00 local, Monday 10 May 2027.
const NOW = "2027-05-10T05:00:00Z";
const TODAY = "2027-05-10";

function day(offset: number): string {
  const d = new Date(`${TODAY}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}
const east = (km: number) => ({
  lat: STATION.lat,
  lon: STATION.lon + km / (111.32 * Math.cos((STATION.lat * Math.PI) / 180)),
});
const at = (d: string, hhmm: string) => new Date(Date.parse(`${d}T${hhmm}:00+03:00`)).toISOString();
const local = (iso: string) =>
  new Date(Date.parse(iso) + 3 * 3_600_000).toISOString().slice(11, 16);

function robot(id: string, over: Partial<Robot> = {}): Robot {
  return {
    id,
    name: id,
    modelId: MODEL,
    stationId: STATION.id,
    active: true,
    spec: SPEC,
    downToday: null,
    openMission: null,
    attachmentModelId: null,
    tankL: null,
    ...over,
  };
}
const sprayer = (id: string, over: Partial<Robot> = {}) =>
  robot(id, { attachmentModelId: SPRAYER, tankL: 100, ...over });

const cap = (over: Partial<Capability> = {}): Capability => ({
  modelId: MODEL,
  attachmentModelId: null,
  areaRateM2H: null,
  treesPerH: null,
  ...over,
});

function request(id: string, over: Partial<Request> = {}): Request {
  return {
    id,
    number: "H-2027-000001",
    parcelId: `p-${id}`,
    createdAt: "2027-04-01T00:00:00Z",
    status: "requested",
    scheduledDate: null,
    areaM2: 1200,
    ...east(1),
    siteReady: true,
    hasPrice: true,
    modelIds: [MODEL],
    earliest: day(1),
    deadline: day(14),
    pinned: false,
    plannedBefore: false,
    inProgress: false,
    ...over,
  };
}

const spray = (over: Partial<SprayFacts> = {}): SprayFacts => ({
  prescription: "approved",
  validUntil: day(30),
  phiDays: 14,
  reiHours: 24,
  mixL: 60,
  productNeeded: 120,
  stockByStation: { [STATION.id]: 500 },
  preparedByRobot: {},
  ...over,
});
const spraying = (id: string, over: Partial<Request> = {}) =>
  request(id, {
    activity: "spraying",
    capabilities: [cap({ attachmentModelId: SPRAYER, areaRateM2H: 1200 })],
    spray: spray(),
    ...over,
  });
const tillage = (id: string, over: Partial<Request> = {}) =>
  request(id, {
    workMode: "per_tree",
    activity: "tillage",
    capabilities: [cap({ attachmentModelId: TILLER, treesPerH: 30 })],
    trees: 60,
    ...over,
  });
const rental = (id: string, d: string, from: string, to: string, over: Partial<Request> = {}) =>
  request(id, {
    workMode: "hourly_rental",
    capabilities: [cap({ attachmentModelId: CARRIER })],
    rental: { start: at(d, from), end: at(d, to) },
    earliest: d,
    deadline: d,
    ...over,
  });

const all = (v: DayVerdict) =>
  Object.fromEntries(Array.from({ length: 10 }, (_, i) => [day(i), v])) as Record<
    string,
    DayVerdict
  >;
const sunny = (ids: string[]) => Object.fromEntries(ids.map((p) => [p, all("suitable")]));

function input(over: Partial<PlannerInput> = {}): PlannerInput {
  const requests = over.requests ?? [];
  const parcels = requests.map((r) => r.parcelId);
  return {
    now: NOW,
    mode: "nightly",
    horizonDays: 14,
    workStartHour: 7,
    workEndHour: 19,
    nightlyDone: false,
    stations: [STATION],
    robots: [robot("r-1")],
    assignments: [],
    verdicts: sunny(parcels),
    verdictsBy: { spraying: sunny(parcels), tillage: sunny(parcels) },
    ...over,
    requests,
  };
}

const codes = (out: ReturnType<typeof plan>) => out.warnings.map((w) => [w.code, w.requestId]);
const byId = (out: ReturnType<typeof plan>) =>
  Object.fromEntries(out.assignments.map((a) => [a.requestId, a]));

describe("planner-v2: mowing as before", () => {
  it("names its version; a mowing pair's own rate replaces the model's figure", () => {
    const base = plan(input({ requests: [request("a")] }));
    expect(base.methodVersion).toBe("planner-v2");
    expect(base.assignments[0].reason).toMatchObject({ work_min: 120 });
    const fast = plan(
      input({ requests: [request("a", { capabilities: [cap({ areaRateM2H: 1200 })] })] }),
    );
    expect(fast.assignments[0].reason).toMatchObject({ work_min: 60 });
  });
});

describe("planner-v2: per tree", () => {
  it("takes trees / trees per hour with the tiller mounted", () => {
    const out = plan(
      input({ robots: [robot("r-1", { attachmentModelId: TILLER })], requests: [tillage("t")] }),
    );
    expect(out.warnings).toEqual([]);
    expect(out.assignments[0].reason).toMatchObject({ work_min: 120 });
  });

  it("warns no_trees without placed trees, no_attachment without a tiller mounted", () => {
    const out = plan(
      input({
        robots: [robot("r-1", { attachmentModelId: SPRAYER })],
        requests: [tillage("none", { trees: 0 }), tillage("t")],
      }),
    );
    expect(out.assignments).toEqual([]);
    expect(codes(out)).toEqual([
      ["no_trees", "none"],
      ["no_attachment", "t"],
    ]);
  });

  it("decides its days by the tillage rules", () => {
    const out = plan(
      input({
        robots: [robot("r-1", { attachmentModelId: TILLER })],
        requests: [tillage("t")],
        verdictsBy: { tillage: { "p-t": { ...all("suitable"), [day(1)]: "unsuitable" } } },
      }),
    );
    expect(out.assignments[0].startDay).toBe(day(2));
  });
});

describe("planner-v2: spraying", () => {
  it("only robots with a sprayer at a station that stores chemicals, and with the product", () => {
    const out = plan(
      input({
        stations: [STATION, BARE],
        robots: [sprayer("r-bare", { stationId: BARE.id }), sprayer("r-ok"), robot("r-none")],
        requests: [spraying("s")],
      }),
    );
    expect(out.assignments.map((a) => a.robotId)).toEqual(["r-ok"]);
    const none = plan(
      input({
        robots: [sprayer("r-bare", { stationId: BARE.id })],
        stations: [BARE],
        requests: [spraying("s")],
      }),
    );
    expect(codes(none)).toEqual([["no_product", "s"]]);
  });

  it("adds a refill trip per extra tank", () => {
    // 1200 m² at 1200 m²/h = 60 min; 250 L in 100 L tanks: 2 refills of
    // 2 × 28 min way + 15 min fill.
    const one = plan(input({ robots: [sprayer("r-1")], requests: [spraying("s")] }));
    const three = plan(
      input({
        robots: [sprayer("r-1")],
        requests: [spraying("s", { spray: spray({ mixL: 250 }) })],
      }),
    );
    expect(one.assignments[0].reason).toMatchObject({ work_min: 60 });
    expect(three.assignments[0].reason).toMatchObject({ work_min: 60 + 2 * (56 + 15) });
  });

  it("proposes without an approved prescription but never commits (no_prescription)", () => {
    for (const prescription of ["none", "pending", "rejected"] as const) {
      const out = plan(
        input({
          robots: [sprayer("r-1")],
          requests: [spraying("s", { spray: spray({ prescription }) })],
        }),
      );
      expect(out.assignments[0].startDay).toBe(day(1));
      expect(out.commitRequestIds).toEqual([]);
      expect(codes(out)).toEqual([["no_prescription", "s"]]);
    }
    const expired = plan(
      input({
        robots: [sprayer("r-1")],
        requests: [spraying("s", { spray: spray({ validUntil: day(0) }) })],
      }),
    );
    expect(expired.commitRequestIds).toEqual([]);
    expect(expired.warnings[0]).toMatchObject({
      code: "no_prescription",
      detail: { expired: day(0) },
    });
  });

  it("never commits without the product at the robot's station (no_product)", () => {
    const out = plan(
      input({
        robots: [sprayer("r-1")],
        requests: [spraying("s", { spray: spray({ stockByStation: { [STATION.id]: 50 } }) })],
      }),
    );
    expect(out.commitRequestIds).toEqual([]);
    expect(out.warnings[0]).toMatchObject({
      code: "no_product",
      detail: { needed: 120, in_stock: 50 },
    });
    const ok = plan(input({ robots: [sprayer("r-1")], requests: [spraying("s")] }));
    expect(ok.commitRequestIds).toEqual(["s"]);
  });

  it("uses the spraying rules for its days", () => {
    const out = plan(
      input({
        robots: [sprayer("r-1")],
        requests: [spraying("s")],
        verdictsBy: { spraying: { "p-s": { ...all("suitable"), [day(1)]: "unsuitable" } } },
      }),
    );
    expect(out.assignments[0].startDay).toBe(day(2));
  });

  const committedToday = (over: Partial<Assignment> = {}): Assignment => ({
    id: "as-1",
    requestId: "s",
    robotId: "r-1",
    startDay: TODAY,
    dayCount: 1,
    slots: [{ day: TODAY, start: at(TODAY, "08:10"), end: at(TODAY, "10:00") }],
    seq: 1,
    status: "committed",
    locked: false,
    missionId: null,
    ...over,
  });

  it("goes out only with its tanks prepared (prep_missing) and the hourly check passed", () => {
    const base = {
      mode: "event" as const,
      robots: [sprayer("r-1")],
      assignments: [committedToday()],
    };
    const none = plan(
      input({ ...base, requests: [spraying("s", { status: "scheduled", scheduledDate: TODAY })] }),
    );
    expect(none.dispatchRequestIds).toEqual([]);
    expect(codes(none)).toContainEqual(["prep_missing", "s"]);

    const ready = spraying("s", {
      status: "scheduled",
      scheduledDate: TODAY,
      spray: spray({ preparedByRobot: { "r-1": 1 } }),
    });
    expect(plan(input({ ...base, requests: [ready] })).dispatchRequestIds).toEqual(["s"]);

    const held = plan(input({ ...base, requests: [ready], sprayHolds: { s: ["wind"] } }));
    expect(held.dispatchRequestIds).toEqual([]);
    expect(held.warnings).toContainEqual(
      expect.objectContaining({
        code: "weather",
        requestId: "s",
        detail: { day: TODAY, dispatch_hold: ["wind"] },
      }),
    );
  });
});

describe("planner-v2: hourly rental", () => {
  const carrier = (id: string, over: Partial<Robot> = {}) =>
    robot(id, { attachmentModelId: CARRIER, ...over });

  it("is placed on its own window; the robot leaves early enough for the entry", () => {
    const out = plan(
      input({ robots: [carrier("r-1")], requests: [rental("h", day(2), "10:00", "13:00")] }),
    );
    expect(out.warnings).toEqual([]);
    const [a] = out.assignments;
    expect(a).toMatchObject({ startDay: day(2), robotId: "r-1", dayCount: 1 });
    // 28 min way and 20 min early; back 28 min after the window.
    expect(local(a.slots![0].start)).toBe("09:12");
    expect(local(a.slots![0].end)).toBe("13:28");
    expect(a.reason).toMatchObject({ rule: "fixed_rental" });
  });

  it("keeps the robot busy only for the window: other work goes around it", () => {
    const out = plan(
      input({
        robots: [carrier("r-1")],
        requests: [
          rental("h", day(1), "10:00", "12:00"),
          request("m1", { areaM2: 600, capabilities: [cap()] }),
          request("m2", { areaM2: 600, capabilities: [cap()] }),
        ],
      }),
    );
    const a = byId(out);
    expect([a.m1.startDay, a.m2.startDay, a.h.startDay]).toEqual([day(1), day(1), day(1)]);
    const h = a.h.slots![0];
    for (const m of [a.m1, a.m2]) {
      const s = m.slots![0];
      expect(s.end <= h.start || s.start >= h.end).toBe(true);
    }
  });

  it("is never moved by the weather: ops is told", () => {
    const out = plan(
      input({
        robots: [carrier("r-1")],
        requests: [rental("h", day(2), "10:00", "13:00")],
        verdicts: { "p-h": all("unsuitable") },
      }),
    );
    expect(out.assignments[0].startDay).toBe(day(2));
    expect(out.warnings).toContainEqual(
      expect.objectContaining({ code: "weather", requestId: "h" }),
    );
  });

  it("takes another robot for the same window when its robot is down; none: capacity", () => {
    const open: Assignment = {
      id: "as-h",
      requestId: "h",
      robotId: "r-1",
      startDay: TODAY,
      dayCount: 1,
      slots: [{ day: TODAY, start: at(TODAY, "09:12"), end: at(TODAY, "13:28") }],
      seq: 1,
      status: "committed",
      locked: false,
      missionId: null,
    };
    const h = rental("h", TODAY, "10:00", "13:00", {
      status: "scheduled",
      scheduledDate: TODAY,
      plannedBefore: true,
    });
    const out = plan(
      input({
        mode: "event",
        robots: [carrier("r-1", { downToday: "rejected" }), carrier("r-2")],
        requests: [h],
        assignments: [open],
      }),
    );
    expect(out.assignments[0]).toMatchObject({
      robotId: "r-2",
      startDay: TODAY,
      status: "committed",
    });
    const none = plan(
      input({
        mode: "event",
        robots: [carrier("r-1", { downToday: "rejected" })],
        requests: [h],
        assignments: [open],
      }),
    );
    expect(none.assignments).toEqual([]);
    expect(none.warnings).toContainEqual(
      expect.objectContaining({
        code: "capacity",
        requestId: "h",
        detail: expect.objectContaining({ rental: true }),
      }),
    );
  });

  it("commits tomorrow's rental even after the nightly run", () => {
    const out = plan(
      input({
        mode: "event",
        nightlyDone: true,
        robots: [carrier("r-1")],
        requests: [rental("h", day(1), "10:00", "13:00", { plannedBefore: true })],
      }),
    );
    expect(out.commitRequestIds).toEqual(["h"]);
  });

  it("leaves at its time, not before; a job that would run into it waits", () => {
    const h: Assignment = {
      id: "as-h",
      requestId: "h",
      robotId: "r-1",
      startDay: TODAY,
      dayCount: 1,
      slots: [{ day: TODAY, start: at(TODAY, "09:12"), end: at(TODAY, "13:28") }],
      seq: 2,
      status: "committed",
      locked: false,
      missionId: null,
    };
    const m: Assignment = {
      ...h,
      id: "as-m",
      requestId: "m",
      slots: [{ day: TODAY, start: at(TODAY, "07:00"), end: at(TODAY, "08:30") }],
      seq: 1,
    };
    const requests = [
      rental("h", TODAY, "10:00", "13:00", { status: "scheduled", scheduledDate: TODAY }),
      request("m", { status: "scheduled", scheduledDate: TODAY, capabilities: [cap()] }),
    ];
    const early = plan(
      input({ mode: "event", robots: [carrier("r-1")], requests, assignments: [m, h] }),
    );
    expect(early.dispatchRequestIds).toEqual([]);
    const later = plan(
      input({
        mode: "event",
        now: at(TODAY, "09:20"),
        robots: [carrier("r-1")],
        requests,
        assignments: [m, h],
      }),
    );
    expect(later.dispatchRequestIds).toEqual(["h"]);
    // The job that missed its turn goes after the window.
    const m2 = later.assignments.find((x) => x.requestId === "m")!;
    expect(local(m2.slots![0].start)).toBe("13:28");
  });
});

describe("planner-v2: pre-harvest interval", () => {
  const both = (id: string) => robot(id, { attachmentModelId: SPRAYER, tankL: 100 });

  it("places a spraying where its interval does not cover a rental of the parcel", () => {
    const parcel = { parcelId: "p-x" };
    const out = plan(
      input({
        robots: [both("r-1"), robot("r-2", { attachmentModelId: CARRIER })],
        requests: [
          rental("h", day(5), "10:00", "13:00", parcel),
          spraying("s", { ...parcel, spray: spray({ phiDays: 14 }) }),
        ],
        verdictsBy: { spraying: sunny(["p-x"]) },
        verdicts: sunny(["p-x"]),
      }),
    );
    const a = byId(out);
    expect(a.h.startDay).toBe(day(5));
    expect(a.s.startDay > day(5)).toBe(true);
  });

  it("warns phi_conflict when no day is left", () => {
    const out = plan(
      input({
        horizonDays: 6,
        robots: [both("r-1"), robot("r-2", { attachmentModelId: CARRIER })],
        requests: [
          rental("h", day(6), "10:00", "13:00", { parcelId: "p-x" }),
          spraying("s", { parcelId: "p-x", spray: spray({ phiDays: 14 }) }),
        ],
        verdicts: sunny(["p-x"]),
        verdictsBy: { spraying: sunny(["p-x"]) },
      }),
    );
    expect(codes(out)).toContainEqual(["phi_conflict", "s"]);
  });

  it("never places a rental inside a spraying's interval", () => {
    const out = plan(
      input({
        robots: [robot("r-2", { attachmentModelId: CARRIER })],
        requests: [rental("h", day(3), "10:00", "13:00")],
        sprayWindows: {
          "p-h": [{ requestId: "s", end: at(day(1), "12:00"), phiDays: 7, reiHours: 24 }],
        },
      }),
    );
    expect(out.assignments).toEqual([]);
    expect(codes(out)).toEqual([["phi_conflict", "h"]]);
  });
});

describe("planner-v2: review fixes", () => {
  const carrier = (id: string, over: Partial<Robot> = {}) =>
    robot(id, { attachmentModelId: CARRIER, ...over });

  it("a job spread over days never takes a day with the robot's rental", () => {
    const out = plan(
      input({
        robots: [carrier("r-1")],
        requests: [
          rental("h", day(1), "10:00", "12:00"),
          request("big", { areaM2: 9000, ...east(0.1), capabilities: [cap({ areaRateM2H: 600 })] }),
        ],
      }),
    );
    const big = out.assignments.find((x) => x.requestId === "big")!;
    expect(big.dayCount).toBeGreaterThan(1);
    expect(big.slots!.map((s) => s.day)).not.toContain(day(1));
  });

  it("places a new rental in an event run (made after the nightly plan for tomorrow)", () => {
    const out = plan(
      input({
        mode: "event",
        nightlyDone: true,
        robots: [carrier("r-1")],
        requests: [rental("h", day(1), "10:00", "13:00")],
      }),
    );
    expect(out.commitRequestIds).toEqual(["h"]);
  });

  it("never sends a rental after its window; a window that passed is told to ops", () => {
    const open: Assignment = {
      id: "as-h",
      requestId: "h",
      robotId: "r-1",
      startDay: TODAY,
      dayCount: 1,
      slots: [{ day: TODAY, start: at(TODAY, "05:12"), end: at(TODAY, "07:28") }],
      seq: 1,
      status: "committed",
      locked: false,
      missionId: null,
    };
    const out = plan(
      input({
        mode: "event",
        robots: [carrier("r-1")],
        requests: [
          rental("h", TODAY, "06:00", "07:00", { status: "scheduled", scheduledDate: TODAY }),
        ],
        assignments: [open],
      }),
    );
    expect(out.dispatchRequestIds).toEqual([]);
    expect(out.warnings).toContainEqual(
      expect.objectContaining({
        code: "capacity",
        requestId: "h",
        detail: { rental: true, past: true },
      }),
    );
  });

  it("does not commit a locked spraying whose interval would cover a rental", () => {
    const parcel = { parcelId: "p-x" };
    const locked: Assignment = {
      id: "as-s",
      requestId: "s",
      robotId: "r-1",
      startDay: day(1),
      dayCount: 1,
      slots: [{ day: day(1), start: at(day(1), "07:00"), end: at(day(1), "09:00") }],
      seq: 1,
      status: "proposed",
      locked: true,
      missionId: null,
    };
    const out = plan(
      input({
        robots: [robot("r-1", { attachmentModelId: SPRAYER, tankL: 100 }), carrier("r-2")],
        requests: [rental("h", day(3), "10:00", "13:00", parcel), spraying("s", parcel)],
        assignments: [locked],
        verdicts: sunny(["p-x"]),
        verdictsBy: { spraying: sunny(["p-x"]) },
      }),
    );
    expect(out.commitRequestIds).not.toContain("s");
    expect(out.warnings).toContainEqual(
      expect.objectContaining({ code: "phi_conflict", requestId: "s" }),
    );
  });
});
