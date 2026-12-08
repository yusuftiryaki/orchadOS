import { describe, expect, it } from "vitest";
import { PAUSE_LEAD_MIN, plan } from "../../../../../supabase/functions/_shared/planner/engine.ts";
import type {
  Assignment,
  DayVerdict,
  HourSlot,
  ModelSpec,
  NetworkEdge,
  NetworkNode,
  PlannedLeg,
  PlannerInput,
  PlannerOutput,
  Request,
  Robot,
  Station,
} from "../../../../../supabase/functions/_shared/planner/types.ts";

// Robot working hours 07:00-24:00 and hour slots in the planner
// (docs/superpowers/specs/2026-12-06-calisma-saatleri-design.md §3-§5):
// planner-v2 (home-centred) and planner-v3 (station network).

const MODEL = "model-maraba";
const SPEC: ModelSpec = {
  mowRateM2H: 600,
  batteryWorkMin: 120,
  chargeMin: 90,
  travelKmh: 3,
  rangeKm: 5,
};
const STATION: Station = { id: "st-1", lat: 37.06, lon: 37.38, chargeSlots: 2 };
// 08:00 local, Monday 10 May 2027.
const NOW = "2027-05-10T05:00:00Z";
const TODAY = "2027-05-10";

function day(offset: number): string {
  const d = new Date(`${TODAY}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}
const at = (d: string, hhmm: string) => new Date(Date.parse(`${d}T${hhmm}:00+03:00`)).toISOString();
const ms = (iso: string) => Date.parse(iso);
const local = (iso: string) =>
  new Date(Date.parse(iso) + 3 * 3_600_000).toISOString().slice(11, 16);
// Local midnight at the end of a day.
const midnight = (d: string) => ms(at(d, "00:00")) + 24 * 3_600_000;

function east(km: number): { lat: number; lon: number } {
  return {
    lat: STATION.lat,
    lon: STATION.lon + km / (111.32 * Math.cos((STATION.lat * Math.PI) / 180)),
  };
}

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
    ...over,
  };
}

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
    plannedBefore: true,
    inProgress: false,
    ...over,
  };
}

const sunny = (requests: Request[]) =>
  Object.fromEntries(
    requests.map((r) => [
      r.parcelId,
      Object.fromEntries(Array.from({ length: 15 }, (_, i) => [day(i), "suitable" as DayVerdict])),
    ]),
  );

function input(over: Partial<PlannerInput> = {}): PlannerInput {
  const requests = over.requests ?? [];
  return {
    now: NOW,
    mode: "nightly",
    horizonDays: 14,
    workStartHour: 7,
    workEndHour: 24,
    nightlyDone: false,
    stations: [STATION],
    robots: [robot("r-1")],
    requests,
    assignments: [],
    verdicts: sunny(requests),
    verdictsBy: { spraying: sunny(requests), tillage: sunny(requests) },
    ...over,
  };
}

// An hour slot of a day: "HH:MM"-"HH:MM" local ("24:00": midnight).
function slot(d: string, from: string, to: string, cls: HourSlot["cls"] = "ok"): HourSlot {
  const end = to === "24:00" ? new Date(midnight(d)).toISOString() : at(d, to);
  return { start: at(d, from), end, cls, codes: cls === "ok" ? [] : ["rain"] };
}

const assignment = (over: Partial<Assignment> & Pick<Assignment, "requestId">): Assignment => ({
  id: `as-${over.requestId}`,
  robotId: "r-1",
  startDay: TODAY,
  dayCount: 1,
  slots: null,
  seq: 1,
  status: "committed",
  locked: false,
  missionId: null,
  ...over,
});

const only = (out: PlannerOutput, requestId: string) => {
  const a = out.assignments.find((x) => x.requestId === requestId);
  expect(a, JSON.stringify(out.warnings)).toBeDefined();
  return a as NonNullable<typeof a>;
};

describe("working hours 07:00-24:00 (planner-v2)", () => {
  it("a day's work runs into the evening and ends by midnight", () => {
    // 7.5 hours of mowing (28 minutes each way, 120/90 battery): two days
    // in 07:00-19:00, one to 24:00.
    const r = request("a", { areaM2: 4500 });
    const short = plan(input({ requests: [r], workEndHour: 19 }));
    expect(only(short, "a").dayCount).toBeGreaterThan(1);
    const out = plan(input({ requests: [r] }));
    const a = only(out, "a");
    expect(a.dayCount).toBe(1);
    const s = a.slots![0];
    expect(local(s.end) > "19:00").toBe(true);
    expect(ms(s.end)).toBeLessThanOrEqual(midnight(s.day));
    expect(out.methodVersion).toBe("planner-v2");
  });

  it("a job over days ends each day by midnight, never on the next day's clock", () => {
    const r = request("a", { areaM2: 15000 });
    const out = plan(input({ requests: [r] }));
    const a = only(out, "a");
    expect(a.dayCount).toBeGreaterThan(1);
    for (const s of a.slots!) {
      expect(ms(s.start)).toBeGreaterThanOrEqual(ms(at(s.day, "07:00")));
      expect(ms(s.end)).toBeLessThanOrEqual(midnight(s.day));
    }
    // Consecutive local days.
    a.slots!.forEach((s, i) => expect(s.day).toBe(day(1 + i)));
  });

  it("utilization counts 17 working hours a day", () => {
    const r = request("a", { areaM2: 1200 });
    const a = plan(input({ requests: [r], workEndHour: 19 })).stats.utilization;
    const b = plan(input({ requests: [r] })).stats.utilization;
    expect(b).toBeCloseTo((a * 12) / 17, 2);
  });
});

describe("evening pause and morning resume at the end hour (planner-v2)", () => {
  // Out on a two-day job: today's slot to 23:40 (home), tomorrow's from 07:00.
  const r = request("big", { areaM2: 9000, earliest: TODAY });
  const slots = [
    { day: TODAY, start: at(TODAY, "07:00"), end: at(TODAY, "23:40") },
    { day: day(1), start: at(day(1), "07:00"), end: at(day(1), "12:00") },
  ];
  const a = assignment({
    requestId: "big",
    status: "dispatched",
    dayCount: 2,
    slots,
    missionId: "m-1",
  });
  const running = robot("r-1", {
    openMission: { missionId: "m-1", requestId: "big", status: "running", pausedBy: null },
  });
  const paused = robot("r-1", {
    openMission: { missionId: "m-1", requestId: "big", status: "paused", pausedBy: "planner" },
  });
  const run = (now: string, rb: Robot) =>
    plan(input({ now, mode: "event", robots: [rb], requests: [r], assignments: [a] }));

  it("pauses one run and the way home before the day's end", () => {
    // The way home is 28 minutes: paused from 23:02.
    expect(run(at(TODAY, "23:00"), running).pauseMissionIds).toEqual([]);
    expect(run(at(TODAY, "23:02"), running).pauseMissionIds).toEqual(["m-1"]);
    expect(PAUSE_LEAD_MIN).toBe(10);
  });

  it("is not resumed in the minutes before the day's end", () => {
    expect(run(at(TODAY, "23:20"), paused).resumeMissionIds).toEqual([]);
  });

  it("pauses after midnight when the evening's pause did not come", () => {
    expect(run(at(day(1), "00:00"), running).pauseMissionIds).toEqual(["m-1"]);
    expect(run(at(day(1), "03:00"), running).pauseMissionIds).toEqual(["m-1"]);
  });

  it("resumes at the start hour, not before", () => {
    expect(run(at(day(1), "06:50"), paused).resumeMissionIds).toEqual([]);
    expect(run(at(day(1), "07:00"), paused).resumeMissionIds).toEqual(["m-1"]);
  });

  it("the last day is not paused at night (the robot finishes it)", () => {
    const last = run(at(day(1), "13:00"), running);
    expect(last.pauseMissionIds).toEqual([]);
  });
});

describe("a job over days with a short last day (fleet sim, night mowing)", () => {
  // Day two is ten minutes (07:53-08:03): planned end minus the pause lead
  // is its start, so the paused job was never resumed and sat at its dock
  // station all day (its place given to another robot).
  const r = request("big", { areaM2: 9000, earliest: TODAY });
  const a = assignment({
    requestId: "big",
    status: "dispatched",
    dayCount: 2,
    slots: [
      { day: TODAY, start: at(TODAY, "07:00"), end: at(TODAY, "23:40") },
      { day: day(1), start: at(day(1), "07:53"), end: at(day(1), "08:03") },
    ],
    missionId: "m-1",
  });
  const paused = robot("r-1", {
    openMission: { missionId: "m-1", requestId: "big", status: "paused", pausedBy: "planner" },
  });
  const run = (now: string) =>
    plan(input({ now, mode: "event", robots: [paused], requests: [r], assignments: [a] }))
      .resumeMissionIds;

  it("is resumed in its slot, and after it on its last day", () => {
    expect(run(at(day(1), "07:50"))).toEqual([]);
    expect(run(at(day(1), "08:00"))).toEqual(["m-1"]);
    // A run missed the slot: the last day still finishes it.
    expect(run(at(day(1), "09:00"))).toEqual(["m-1"]);
    // Not in the minutes before the day's end.
    expect(run(at(day(1), "23:55"))).toEqual([]);
  });
});

describe("the nightly plan at 20:00 while robots work (planner-v2)", () => {
  // 20:30: one robot out on a job, another with a committed job tonight,
  // a third paused on its job over days; a new request comes.
  const now = at(TODAY, "20:30");
  const out1 = request("out", { earliest: TODAY, status: "scheduled", scheduledDate: TODAY });
  const tonight = request("tonight", {
    earliest: TODAY,
    status: "scheduled",
    scheduledDate: TODAY,
  });
  const multi = request("multi", {
    areaM2: 9000,
    earliest: TODAY,
    status: "scheduled",
    scheduledDate: TODAY,
  });
  const fresh = request("fresh", { earliest: TODAY, plannedBefore: false });
  const assignments: Assignment[] = [
    assignment({
      requestId: "out",
      robotId: "r-1",
      status: "dispatched",
      missionId: "m-out",
      slots: [{ day: TODAY, start: at(TODAY, "20:00"), end: at(TODAY, "22:30") }],
    }),
    assignment({
      requestId: "tonight",
      robotId: "r-2",
      slots: [{ day: TODAY, start: at(TODAY, "21:00"), end: at(TODAY, "23:30") }],
    }),
    assignment({
      requestId: "multi",
      robotId: "r-3",
      status: "dispatched",
      dayCount: 2,
      missionId: "m-multi",
      slots: [
        { day: TODAY, start: at(TODAY, "07:00"), end: at(TODAY, "23:40") },
        { day: day(1), start: at(day(1), "07:00"), end: at(day(1), "12:00") },
      ],
    }),
  ];
  const robots = [
    robot("r-1", {
      openMission: { missionId: "m-out", requestId: "out", status: "running", pausedBy: null },
    }),
    robot("r-2"),
    robot("r-3", {
      openMission: { missionId: "m-multi", requestId: "multi", status: "running", pausedBy: null },
    }),
  ];
  const base = { now, robots, requests: [out1, tonight, multi, fresh], assignments };
  const nightly = plan(input({ ...base, mode: "nightly" }));
  const event = plan(input({ ...base, mode: "event", requests: [out1, tonight, multi] }));
  const todays = (o: PlannerOutput) =>
    o.assignments
      .filter((x) => x.slots?.some((s) => s.day === TODAY))
      .map((x) => ({ id: x.requestId, keep: x.keepId, robot: x.robotId, slots: x.slots }));

  it("keeps today's dispatched and committed work as it is", () => {
    expect(todays(nightly)).toEqual([
      { id: "multi", keep: "as-multi", robot: "r-3", slots: assignments[2].slots },
      { id: "out", keep: "as-out", robot: "r-1", slots: assignments[0].slots },
      { id: "tonight", keep: "as-tonight", robot: "r-2", slots: assignments[1].slots },
    ]);
    expect(todays(nightly)).toEqual(todays(event));
  });

  it("sends tonight's committed job, as an event run does", () => {
    expect(nightly.dispatchRequestIds).toEqual(["tonight"]);
    expect(event.dispatchRequestIds).toEqual(["tonight"]);
    expect(nightly.pauseMissionIds).toEqual(event.pauseMissionIds);
  });

  it("puts a request that came after 20:00 on tomorrow at the earliest", () => {
    const f = only(nightly, "fresh");
    expect(f.startDay).toBe(day(1));
    expect(nightly.commitRequestIds).toContain("fresh");
  });
});

describe("hour slots (planner-v2.1)", () => {
  // 3 hours of mowing, 1 km from the station (28 minutes each way).
  const r = request("a", { areaM2: 1800 });
  const d1 = day(1);
  const slotsFor = (list: HourSlot[], activity: "mowing" | "spraying" | "tillage" = "mowing") => ({
    [activity]: { "p-a": { [d1]: list } },
  });

  it("without slots the output is planner-v2's, with the method version", () => {
    const plain = plan(input({ requests: [r] }));
    const empty = plan(input({ requests: [r], hourSlotsBy: {} }));
    expect(empty.methodVersion).toBe("planner-v2.1");
    expect(plain.methodVersion).toBe("planner-v2");
    expect(empty.assignments).toEqual(plain.assignments);
  });

  it("records the workability version on a run with slots", () => {
    const out = plan(
      input({ requests: [r], hourSlotsBy: {}, workabilityVersion: "workability-v3" }),
    );
    expect(out.stats.workabilityVersion).toBe("workability-v3");
    const plain = plan(input({ requests: [r], workabilityVersion: "workability-v3" }));
    expect(plain.stats.workabilityVersion).toBeUndefined();
  });

  it("a day without an entry is the whole working day", () => {
    const plain = plan(input({ requests: [r] }));
    const other = plan(
      input({ requests: [r], hourSlotsBy: { mowing: { "p-other": { [d1]: [] } } } }),
    );
    expect(other.assignments.map((a) => a.slots)).toEqual(plain.assignments.map((a) => a.slots));
  });

  it("starts when the first slot begins: the robot leaves to be there on time", () => {
    // Rain until 15:00.
    const out = plan(input({ requests: [r], hourSlotsBy: slotsFor([slot(d1, "15:00", "24:00")]) }));
    const s = only(out, "a").slots![0];
    expect(s.day).toBe(d1);
    expect(local(s.start)).toBe("14:32");
    // 180 minutes with a charge after 120: home, charge, out again.
    expect(ms(s.end)).toBeGreaterThan(ms(at(d1, "18:56")));
  });

  it("mowing is worked in pieces across slots, never in the gap", () => {
    // 07:00-09:00 and 15:00-18:00 ok: 92 minutes in the morning (from
    // 07:28, the robot left at 07:00), home to charge, out at 14:32 for the
    // 88 minutes left, home by 16:56.
    const out = plan(
      input({
        requests: [r],
        hourSlotsBy: slotsFor([slot(d1, "07:00", "09:00"), slot(d1, "15:00", "18:00")]),
      }),
    );
    const s = only(out, "a").slots![0];
    expect(local(s.start)).toBe("07:00");
    expect(local(s.end)).toBe("16:56");
  });

  it("a piece shorter than an hour is not started", () => {
    // 07:00-07:50 is too short (22 minutes of work after the way out).
    const out = plan(
      input({
        requests: [r],
        hourSlotsBy: slotsFor([slot(d1, "07:00", "07:50"), slot(d1, "12:00", "24:00")]),
      }),
    );
    expect(local(only(out, "a").slots![0].start)).toBe("11:32");
  });

  it("spraying takes one run of consecutive slots, never two pieces", () => {
    const sp = request("a", {
      areaM2: 1200,
      activity: "spraying",
      workMode: "area_coverage",
      capabilities: [
        { modelId: MODEL, attachmentModelId: null, areaRateM2H: 600, treesPerH: null },
      ],
      spray: {
        prescription: "approved",
        validUntil: day(30),
        phiDays: 0,
        reiHours: 0,
        mixL: 10,
        productNeeded: 1,
        stockByStation: {},
        preparedByRobot: {},
      },
    });
    const robots = [robot("r-1", { tankL: 100 })];
    const stations = [{ ...STATION, chemicalStorage: true }];
    // Two hours fit in 07:00-09:00 only with the way out: the 2 hours of
    // 10:00-11:00 + 11:00-14:00 are one run.
    const out = plan(
      input({
        requests: [sp],
        robots,
        stations,
        hourSlotsBy: slotsFor(
          [slot(d1, "07:00", "08:30"), slot(d1, "10:00", "11:00"), slot(d1, "11:00", "14:00")],
          "spraying",
        ),
      }),
    );
    const s = only(out, "a").slots![0];
    expect(local(s.start)).toBe("09:32");
    expect(local(s.end)).toBe("12:28");
  });

  it("risky slots only when no day with ok slots is left before the last day", () => {
    const tight = request("a", { areaM2: 1800, deadline: d1 });
    const loose = request("a", { areaM2: 1800, deadline: day(5) });
    const risky = slotsFor([slot(d1, "07:00", "24:00", "risky")]);
    // Tomorrow only risky slots: the first pass takes the day after.
    const a = only(plan(input({ requests: [loose], hourSlotsBy: risky })), "a");
    expect(a.startDay).toBe(day(2));
    expect(a.reason.pass).toBe("suitable");
    // Tomorrow is the last day: the second pass takes its risky slots.
    const b = only(plan(input({ requests: [tight], hourSlotsBy: risky })), "a");
    expect(b.startDay).toBe(d1);
    expect(b.reason.pass).toBe("risky");
  });

  it("a day with no slot is not worked", () => {
    const out = plan(input({ requests: [r], hourSlotsBy: slotsFor([]) }));
    expect(only(out, "a").startDay).toBe(day(2));
  });

  it("tillage is divisible like mowing", () => {
    const t = request("a", {
      areaM2: 1800,
      activity: "tillage",
      workMode: "area_coverage",
      capabilities: [
        { modelId: MODEL, attachmentModelId: null, areaRateM2H: 600, treesPerH: null },
      ],
    });
    const out = plan(
      input({
        requests: [t],
        hourSlotsBy: slotsFor([slot(d1, "07:00", "09:00"), slot(d1, "15:00", "18:00")], "tillage"),
      }),
    );
    const s = only(out, "a").slots![0];
    expect([local(s.start), local(s.end)]).toEqual(["07:00", "16:56"]);
  });
});

describe("dispatch with hour slots and light holds (planner-v2.1)", () => {
  const r = request("a", { earliest: TODAY, status: "scheduled", scheduledDate: TODAY });
  const committed = assignment({
    requestId: "a",
    slots: [{ day: TODAY, start: at(TODAY, "14:40"), end: at(TODAY, "17:00") }],
  });
  const slotsToday = { mowing: { "p-a": { [TODAY]: [slot(TODAY, "15:00", "24:00")] } } };
  const run = (now: string, over: Partial<PlannerInput> = {}) =>
    plan(
      input({
        now,
        mode: "event",
        requests: [r],
        assignments: [committed],
        hourSlotsBy: slotsToday,
        ...over,
      }),
    );

  it("does not send a job before its planned start", () => {
    expect(run(at(TODAY, "10:00")).dispatchRequestIds).toEqual([]);
    expect(run(at(TODAY, "14:50")).dispatchRequestIds).toEqual(["a"]);
  });

  it("holds a mowing job the light check holds, and tells ops", () => {
    const out = run(at(TODAY, "14:50"), { lightHolds: { a: ["rain"] } });
    expect(out.dispatchRequestIds).toEqual([]);
    expect(out.warnings).toContainEqual({
      code: "weather",
      requestId: "a",
      robotId: "r-1",
      detail: { day: TODAY, dispatch_hold: ["rain"] },
    });
    expect(out.methodVersion).toBe("planner-v2.1");
  });

  it("a light hold alone makes the run planner-v2.1, without slots", () => {
    const out = plan(
      input({
        now: at(TODAY, "08:00"),
        mode: "event",
        requests: [r],
        assignments: [committed],
        lightHolds: {},
      }),
    );
    expect(out.methodVersion).toBe("planner-v2.1");
    expect(out.dispatchRequestIds).toEqual(["a"]);
  });

  describe("between two slots", () => {
    const gap = {
      mowing: {
        "p-a": { [TODAY]: [slot(TODAY, "08:00", "10:00"), slot(TODAY, "13:00", "16:00")] },
      },
    };
    const out1 = assignment({
      requestId: "a",
      status: "dispatched",
      missionId: "m-1",
      slots: [{ day: TODAY, start: at(TODAY, "07:40"), end: at(TODAY, "14:20") }],
    });
    const mission = (status: "running" | "paused", pausedBy: "planner" | null = null) =>
      robot("r-1", { openMission: { missionId: "m-1", requestId: "a", status, pausedBy } });
    const go = (now: string, rb: Robot, over: Partial<PlannerInput> = {}) =>
      plan(
        input({
          now,
          mode: "event",
          robots: [rb],
          requests: [r],
          assignments: [out1],
          hourSlotsBy: gap,
          ...over,
        }),
      );

    it("pauses the robot when its slot ends and resumes it for the next", () => {
      expect(go(at(TODAY, "09:00"), mission("running")).pauseMissionIds).toEqual([]);
      expect(go(at(TODAY, "09:50"), mission("running")).pauseMissionIds).toEqual(["m-1"]);
      expect(go(at(TODAY, "11:00"), mission("paused", "planner")).resumeMissionIds).toEqual([]);
      expect(go(at(TODAY, "12:50"), mission("paused", "planner")).resumeMissionIds).toEqual([
        "m-1",
      ]);
    });

    it("a light hold keeps it paused", () => {
      const out = go(at(TODAY, "12:50"), mission("paused", "planner"), {
        lightHolds: { a: ["rain"] },
      });
      expect(out.resumeMissionIds).toEqual([]);
      expect(out.warnings.map((w) => w.detail.resume_hold)).toContainEqual(["rain"]);
    });

    it("after its last slot (no mowing after sunset) it is paused, and resumed only in a slot the next day", () => {
      expect(go(at(TODAY, "16:30"), mission("running")).pauseMissionIds).toEqual(["m-1"]);
      // The next day (the job past its day): slots 09:00-12:00 only.
      const next = {
        mowing: { "p-a": { [day(1)]: [slot(day(1), "09:00", "12:00")] } },
      };
      const tomorrow = (now: string, rb: Robot) =>
        plan(
          input({
            now,
            mode: "event",
            robots: [rb],
            requests: [r],
            assignments: [out1],
            hourSlotsBy: next,
          }),
        );
      expect(tomorrow(at(day(1), "07:30"), mission("paused", "planner")).resumeMissionIds).toEqual(
        [],
      );
      expect(tomorrow(at(day(1), "08:50"), mission("paused", "planner")).resumeMissionIds).toEqual([
        "m-1",
      ]);
      expect(tomorrow(at(day(1), "12:00"), mission("running")).pauseMissionIds).toEqual(["m-1"]);
    });

    it("a robot ops paused is never resumed by the planner", () => {
      expect(go(at(TODAY, "13:00"), mission("paused", null)).resumeMissionIds).toEqual([]);
    });
  });
});

// --- planner-v3 ---------------------------------------------------------------

function nstation(id: string, over: Partial<Station> = {}): Station {
  return {
    id,
    lat: 37,
    lon: 37,
    chargeSlots: 2,
    kind: "charge",
    fillLat: null,
    fillLon: null,
    hasHeading: true,
    ...over,
  };
}
const sNode = (stationId: string): NetworkNode => ({
  id: `n-${stationId}`,
  kind: "station",
  stationId,
  lat: 37,
  lon: 37,
});
const eNode = (parcelId: string): NetworkNode => ({
  id: `e-${parcelId}`,
  kind: "parcel_entry",
  parcelId,
  lat: 37,
  lon: 37,
});
let edgeSeq = 0;
const edge = (from: string, to: string, km: number): NetworkEdge => ({
  id: `ed-${String(++edgeSeq).padStart(3, "0")}`,
  from,
  to,
  lengthM: km * 1000,
  bidirectional: true,
});
function nrobot(id: string, home: string, over: Partial<Robot> = {}): Robot {
  return {
    ...robot(id),
    stationId: home,
    attachmentModelId: null,
    tankL: null,
    currentStationId: home,
    transit: true,
    transitFailed: false,
    anchor: null,
    relocation: null,
    ...over,
  };
}
function nrequest(id: string, over: Partial<Request> = {}): Request {
  return { ...request(id), lat: 37, lon: 37, entryNodeId: `e-p-${id}`, ...over };
}
// One station "a", one parcel 1 km away (20 minutes).
function net(requests: Request[], over: Partial<PlannerInput> = {}): PlannerInput {
  return input({
    mode: "event",
    stations: [nstation("a")],
    robots: [nrobot("r-1", "a")],
    requests,
    network: {
      nodes: [sNode("a"), ...requests.map((r) => eNode(r.parcelId))],
      edges: requests.map((r) => edge("n-a", `e-${r.parcelId}`, 1)),
    },
    openRelocations: [],
    relocationHistory: [],
    ...over,
  });
}
const legsOf = (out: PlannerOutput, d: string) => (out.legs ?? []).filter((l) => l.day === d);
const brief = (legs: PlannedLeg[]) =>
  legs.map(
    (l) => `${l.kind}${l.stationId ? `@${l.stationId}` : ""} ${local(l.start)}-${local(l.end)}`,
  );

describe("a network robot's planned day ends one planner run before midnight", () => {
  it("a kept day too: its walk for the night ends by 23:50", () => {
    // Found by the fleet sim: a kept job's day was laid out to midnight (the
    // margin held only for new work), its walk home planned to 23:56; sent a
    // few minutes late, the robot docked after midnight. Home a is 1 km (20
    // minutes) from the parcel, b 0.3 km (6 minutes).
    const r = nrequest("a", { earliest: TODAY, status: "scheduled", scheduledDate: TODAY });
    const out = plan(
      input({
        mode: "event",
        now: at(TODAY, "18:00"),
        stations: [nstation("a"), nstation("b")],
        robots: [
          nrobot("r-1", "a", {
            anchor: { nodeId: "e-p-a", at: at(TODAY, "18:00"), batteryMin: 120 },
          }),
        ],
        requests: [r],
        assignments: [
          assignment({
            requestId: "a",
            status: "committed",
            slots: [{ day: TODAY, start: at(TODAY, "18:00"), end: at(TODAY, "23:35") }],
          }),
        ],
        network: {
          nodes: [sNode("a"), sNode("b"), eNode("p-a")],
          edges: [edge("n-a", "e-p-a", 1), edge("n-b", "e-p-a", 0.3)],
        },
        openRelocations: [],
        relocationHistory: [],
      }),
    );
    const legs = legsOf(out, TODAY);
    const night = legs.find((l) => l.kind === "night");
    expect(night?.stationId, JSON.stringify(brief(legs))).toBe("b");
    for (const l of legs.filter((x) => x.kind !== "night"))
      expect(local(l.end) <= "23:50", JSON.stringify(brief(legs))).toBe(true);
  });
});

describe("working hours 07:00-24:00 (planner-v3)", () => {
  it("a day works into the evening and is docked at home by midnight", () => {
    // 6 hours of work on a 120/90 battery: one day to 24:00.
    const r = nrequest("a", { areaM2: 3600 });
    expect(only(plan(net([r], { workEndHour: 19 })), "a").dayCount).toBe(2);
    const out = plan(net([r]));
    expect(out.methodVersion).toBe("planner-v3");
    const a = only(out, "a");
    expect(a.dayCount).toBe(1);
    const legs = legsOf(out, a.startDay);
    const night = legs.find((l) => l.kind === "night")!;
    expect(night.stationId).toBe("a");
    expect(ms(night.start)).toBeLessThanOrEqual(midnight(a.startDay));
    for (const l of legs.filter((x) => x.kind !== "night"))
      expect(ms(l.end)).toBeLessThanOrEqual(midnight(a.startDay));
    expect(legs.some((l) => l.kind === "work" && local(l.end) > "19:00")).toBe(true);
  });

  it("a job over days: each evening's walk to the night station ends by midnight", () => {
    const r = nrequest("a", { areaM2: 15000 });
    const out = plan(net([r]));
    const a = only(out, "a");
    expect(a.dayCount).toBeGreaterThan(1);
    for (const s of a.slots!) {
      const night = legsOf(out, s.day).find((l) => l.kind === "night")!;
      expect(night, s.day).toBeDefined();
      // The night leg walks the order.dock route from the entry: it starts
      // when the work ends and the robot is docked by midnight.
      expect(ms(night.start)).toBeLessThanOrEqual(midnight(s.day) - 20 * 60_000);
    }
  });

  it("pauses a network robot's job over days one run before its work ends", () => {
    const r = nrequest("big", { areaM2: 9000, earliest: TODAY });
    const a = assignment({
      requestId: "big",
      status: "dispatched",
      dayCount: 2,
      missionId: "m-1",
      slots: [
        { day: TODAY, start: at(TODAY, "07:00"), end: at(TODAY, "23:40") },
        { day: day(1), start: at(day(1), "07:00"), end: at(day(1), "12:00") },
      ],
    });
    const rb = nrobot("r-1", "a", {
      openMission: { missionId: "m-1", requestId: "big", status: "running", pausedBy: null },
    });
    const run = (now: string) => plan(net([r], { now, robots: [rb], assignments: [a] }));
    expect(run(at(TODAY, "23:20")).pauseMissionIds).toEqual([]);
    expect(run(at(TODAY, "23:30")).pauseMissionIds).toEqual(["m-1"]);
  });
});

describe("hour slots (planner-v3.1)", () => {
  const d1 = day(1);

  it("works only inside the slots; between them the robot charges at its dock station", () => {
    // 3 hours of mowing; ok 07:00-09:00 and 15:00-19:00.
    const r = nrequest("a", { areaM2: 1800 });
    const out = plan(
      net([r], {
        hourSlotsBy: {
          mowing: { "p-a": { [d1]: [slot(d1, "07:00", "09:00"), slot(d1, "15:00", "19:00")] } },
        },
      }),
    );
    expect(out.methodVersion).toBe("planner-v3.1");
    const legs = legsOf(out, d1);
    const work = legs.filter((l) => l.kind === "work");
    for (const w of work) {
      const inMorning = local(w.start) >= "07:00" && local(w.end) <= "09:00";
      const inEvening = local(w.start) >= "15:00" && local(w.end) <= "19:00";
      expect(inMorning || inEvening, brief(legs).join(", ")).toBe(true);
    }
    // The gap at the dock station (a charge leg in the order).
    expect(brief(legs).some((b) => b.startsWith("charge@a") && b.endsWith("15:00"))).toBe(true);
    const total = work.reduce((s, w) => s + (ms(w.end) - ms(w.start)) / 60_000, 0);
    expect(total).toBe(180);
  });

  it("leaves so that it reaches the parcel when the slot begins", () => {
    const r = nrequest("a", { areaM2: 600 });
    const out = plan(
      net([r], { hourSlotsBy: { mowing: { "p-a": { [d1]: [slot(d1, "16:00", "24:00")] } } } }),
    );
    const legs = legsOf(out, d1);
    const transit = legs.find((l) => l.kind === "transit")!;
    expect([local(transit.start), local(transit.end)]).toEqual(["15:40", "16:00"]);
    expect(local(only(out, "a").slots![0].start)).toBe("15:40");
  });

  it("a spraying in one run of slots (the depot fills its tank)", () => {
    const r = nrequest("a", {
      areaM2: 1200,
      activity: "spraying",
      workMode: "area_coverage",
      capabilities: [
        { modelId: MODEL, attachmentModelId: null, areaRateM2H: 600, treesPerH: null },
      ],
      spray: {
        prescription: "approved",
        validUntil: day(30),
        phiDays: 0,
        reiHours: 0,
        mixL: 10,
        productNeeded: 1,
        stockByStation: {},
        preparedByRobot: {},
      },
    });
    const out = plan(
      net([r], {
        stations: [nstation("a", { kind: "depot", chemicalStorage: true })],
        robots: [nrobot("r-1", "a", { tankL: 100 })],
        hourSlotsBy: {
          // The 2 hours take a charge between (about 4 hours in all): not
          // the morning's 90 minutes, the afternoon's run.
          spraying: { "p-a": { [d1]: [slot(d1, "07:00", "08:30"), slot(d1, "12:00", "17:00")] } },
        },
      }),
    );
    const work = legsOf(out, d1).filter((l) => l.kind === "work");
    expect(work.reduce((n, w) => n + (ms(w.end) - ms(w.start)) / 60_000, 0)).toBe(120);
    for (const w of work) expect(local(w.start) >= "12:00" && local(w.end) <= "17:00").toBe(true);
    // Too short a run: not that day.
    const short = plan(
      net([r], {
        stations: [nstation("a", { kind: "depot", chemicalStorage: true })],
        robots: [nrobot("r-1", "a", { tankL: 100 })],
        hourSlotsBy: { spraying: { "p-a": { [d1]: [slot(d1, "12:00", "15:00")] } } },
      }),
    );
    expect(only(short, "a").startDay).toBe(day(2));
  });
});

describe("the nightly plan at 20:00 while robots work (planner-v3)", () => {
  // 20:30: r-1 out on a job until 22:30, r-2 with a job committed for 21:00.
  const now = at(TODAY, "20:30");
  const out1 = nrequest("out", { earliest: TODAY, status: "scheduled", scheduledDate: TODAY });
  const tonight = nrequest("tonight", {
    earliest: TODAY,
    status: "scheduled",
    scheduledDate: TODAY,
  });
  const fresh = nrequest("fresh", { earliest: TODAY, plannedBefore: false });
  const assignments: Assignment[] = [
    assignment({
      requestId: "out",
      robotId: "r-1",
      status: "dispatched",
      missionId: "m-out",
      slots: [{ day: TODAY, start: at(TODAY, "20:00"), end: at(TODAY, "22:30") }],
    }),
    assignment({
      requestId: "tonight",
      robotId: "r-2",
      slots: [{ day: TODAY, start: at(TODAY, "21:00"), end: at(TODAY, "22:30") }],
    }),
  ];
  const robots = [
    nrobot("r-1", "a", {
      openMission: { missionId: "m-out", requestId: "out", status: "running", pausedBy: null },
    }),
    nrobot("r-2", "a"),
  ];
  const all = [out1, tonight, fresh];
  const base = {
    now,
    robots,
    assignments,
    stations: [nstation("a", { chargeSlots: 3 })],
    network: {
      nodes: [sNode("a"), ...all.map((r) => eNode(r.parcelId))],
      edges: all.map((r) => edge("n-a", `e-${r.parcelId}`, 1)),
    },
  };
  const nightly = plan(net(all, { ...base, mode: "nightly" }));
  const event = plan(net([out1, tonight], { ...base, mode: "event" }));
  const todayLegs = (o: PlannerOutput) =>
    brief(legsOf(o, TODAY).filter((l) => l.requestId !== "fresh"));

  it("today's legs, assignments and dispatches are the event run's", () => {
    expect(nightly.methodVersion).toBe("planner-v3");
    expect(todayLegs(nightly)).toEqual(todayLegs(event));
    const kept = (o: PlannerOutput) =>
      o.assignments.filter((a) => a.startDay === TODAY).map((a) => [a.requestId, a.keepId]);
    expect(kept(nightly)).toEqual([
      ["out", "as-out"],
      ["tonight", "as-tonight"],
    ]);
    expect(kept(nightly)).toEqual(kept(event));
    expect(nightly.dispatchRequestIds).toEqual(event.dispatchRequestIds);
    expect(nightly.pauseMissionIds).toEqual([]);
  });

  it("the new request goes on tomorrow, never into tonight", () => {
    expect(only(nightly, "fresh").startDay).toBe(day(1));
    expect(legsOf(nightly, TODAY).some((l) => l.requestId === "fresh")).toBe(false);
  });
});

describe("a job still out at the end of working hours (found by the fleet sim, package D)", () => {
  // A single-day job planned to 21:00; the robot is slower than planned.
  const r = request("a", { earliest: TODAY, status: "scheduled", scheduledDate: TODAY });
  const a = assignment({
    requestId: "a",
    status: "dispatched",
    missionId: "m-1",
    slots: [{ day: TODAY, start: at(TODAY, "15:00"), end: at(TODAY, "21:00") }],
  });
  const mission = (status: "running" | "paused", pausedBy: "planner" | null = null) =>
    robot("r-1", { openMission: { missionId: "m-1", requestId: "a", status, pausedBy } });
  const run = (now: string, rb: Robot) =>
    plan(input({ now, mode: "event", robots: [rb], requests: [r], assignments: [a] }));

  it("runs on in the evening, and is paused before midnight (one run and the way home)", () => {
    expect(run(at(TODAY, "23:00"), mission("running")).pauseMissionIds).toEqual([]);
    expect(run(at(TODAY, "23:22"), mission("running")).pauseMissionIds).toEqual(["m-1"]);
  });

  it("is paused after midnight when the pause did not come, and resumed at 07:00", () => {
    expect(run(at(day(1), "01:00"), mission("running")).pauseMissionIds).toEqual(["m-1"]);
    expect(run(at(day(1), "06:50"), mission("paused", "planner")).resumeMissionIds).toEqual([]);
    expect(run(at(day(1), "07:00"), mission("paused", "planner")).resumeMissionIds).toEqual([
      "m-1",
    ]);
    // ops' pause stays.
    expect(run(at(day(1), "07:00"), mission("paused")).resumeMissionIds).toEqual([]);
  });

  it("with workEndHour 19 the same at 19:00 (the old day's end), when behind its plan", () => {
    const out = plan(
      input({
        now: at(TODAY, "18:30"),
        mode: "event",
        workEndHour: 19,
        robots: [mission("running")],
        requests: [r],
        assignments: [
          { ...a, slots: [{ day: TODAY, start: at(TODAY, "12:00"), end: at(TODAY, "18:00") }] },
        ],
      }),
    );
    expect(out.pauseMissionIds).toEqual(["m-1"]);
  });
});

describe("spraying runs per request (W's slots: ok runs as they are)", () => {
  // One parcel, two sprayings: 1 hour and 5 hours. ok 07:00-09:00 (2 hours)
  // and 12:00-24:00. Each must fit its own duration in one run.
  const capability = [
    { modelId: MODEL, attachmentModelId: null, areaRateM2H: 600, treesPerH: null },
  ];
  const sprayFacts = {
    prescription: "approved" as const,
    validUntil: day(30),
    phiDays: 0,
    reiHours: 0,
    mixL: 10,
    productNeeded: 1,
    stockByStation: {},
    preparedByRobot: {},
  };
  const d1 = day(1);
  const short = request("s1", {
    parcelId: "p-x",
    areaM2: 600,
    activity: "spraying",
    workMode: "area_coverage",
    capabilities: capability,
    spray: sprayFacts,
  });
  const long = request("s5", {
    parcelId: "p-x",
    areaM2: 3000,
    activity: "spraying",
    workMode: "area_coverage",
    capabilities: capability,
    spray: sprayFacts,
  });
  const slots = {
    spraying: { "p-x": { [d1]: [slot(d1, "07:00", "09:00"), slot(d1, "12:00", "24:00")] } },
  };

  it("the short one in the morning run, the long one in the afternoon, both on the day in the first pass", () => {
    const out = plan(
      input({
        requests: [short, long],
        robots: [robot("r-1", { tankL: 100 }), robot("r-2", { tankL: 100 })],
        stations: [{ ...STATION, chemicalStorage: true }],
        hourSlotsBy: slots,
      }),
    );
    const s = only(out, "s1");
    const l = only(out, "s5");
    expect([s.startDay, s.reason.pass]).toEqual([d1, "suitable"]);
    expect([l.startDay, l.reason.pass]).toEqual([d1, "suitable"]);
    // The 1 hour job: 07:28-08:28 at the parcel (left at 07:00).
    expect(local(s.slots![0].start)).toBe("07:00");
    expect(ms(s.slots![0].end)).toBeLessThanOrEqual(ms(at(d1, "09:28")));
    // The 5 hours never start in the 2 hour run.
    expect(ms(l.slots![0].start)).toBeGreaterThanOrEqual(ms(at(d1, "11:32")));
  });

  it("a run shorter than the long job never takes it, even alone", () => {
    const morningOnly = { spraying: { "p-x": { [d1]: [slot(d1, "07:00", "11:00")] } } };
    const out = plan(
      input({
        requests: [long],
        robots: [robot("r-1", { tankL: 100 })],
        stations: [{ ...STATION, chemicalStorage: true }],
        hourSlotsBy: morningOnly,
      }),
    );
    expect(only(out, "s5").startDay).toBe(day(2));
  });
});

describe("a network robot's job still out at the end of working hours", () => {
  it("is paused one run and its walk to the dock station before midnight", () => {
    const r = nrequest("a", { earliest: TODAY, status: "scheduled", scheduledDate: TODAY });
    const a = assignment({
      requestId: "a",
      status: "dispatched",
      missionId: "m-1",
      slots: [{ day: TODAY, start: at(TODAY, "15:00"), end: at(TODAY, "21:00") }],
    });
    const rb = nrobot("r-1", "a", {
      openMission: { missionId: "m-1", requestId: "a", status: "running", pausedBy: null },
    });
    const run = (now: string) => plan(net([r], { now, robots: [rb], assignments: [a] }));
    // The dock station is 1 km away (20 minutes) and a network robot's
    // planned day ends at 23:50 (DAY_END_MARGIN_MIN): paused from 23:20.
    expect(run(at(TODAY, "23:15")).pauseMissionIds).toEqual([]);
    expect(run(at(TODAY, "23:20")).pauseMissionIds).toEqual(["m-1"]);
  });
});

describe("a network robot paused after its last slot", () => {
  it("sleeps at its job's dock station: the night is held there, in the order", () => {
    const r = nrequest("a", { earliest: TODAY, status: "scheduled", scheduledDate: TODAY });
    const a = assignment({
      requestId: "a",
      status: "dispatched",
      missionId: "m-1",
      slots: [{ day: TODAY, start: at(TODAY, "08:00"), end: at(TODAY, "16:00") }],
      dockStationId: "a",
    });
    // Home "h" 2 km behind the job's dock station "a".
    const rb = nrobot("r-1", "h", {
      currentStationId: "h",
      openMission: { missionId: "m-1", requestId: "a", status: "paused", pausedBy: "planner" },
    });
    const out = plan(
      net([r], {
        now: at(TODAY, "18:00"),
        robots: [rb],
        assignments: [a],
        stations: [nstation("a"), nstation("h")],
        network: {
          nodes: [sNode("a"), sNode("h"), eNode("p-a")],
          edges: [edge("n-a", "e-p-a", 1), edge("n-h", "n-a", 2)],
        },
      }),
    );
    const night = legsOf(out, TODAY).find((l) => l.kind === "night");
    expect(night?.stationId).toBe("a");
    expect(night?.requestId).toBe("a");
  });
});

describe("today's slots from the next whole hour (workability-v3)", () => {
  it("the hour under way belongs to the slot that begins at its end: no pause at :10", () => {
    const r = request("a", { earliest: TODAY, status: "scheduled", scheduledDate: TODAY });
    const a = assignment({
      requestId: "a",
      status: "dispatched",
      missionId: "m-1",
      slots: [{ day: TODAY, start: at(TODAY, "08:00"), end: at(TODAY, "15:00") }],
    });
    const rb = robot("r-1", {
      openMission: { missionId: "m-1", requestId: "a", status: "running", pausedBy: null },
    });
    // At 10:10 W gives today from 11:00.
    const out = plan(
      input({
        now: at(TODAY, "10:10"),
        mode: "event",
        robots: [rb],
        requests: [r],
        assignments: [a],
        hourSlotsBy: { mowing: { "p-a": { [TODAY]: [slot(TODAY, "11:00", "17:00")] } } },
      }),
    );
    expect(out.pauseMissionIds).toEqual([]);
    // A real gap still pauses: today from 13:00 (rain until then).
    const gap = plan(
      input({
        now: at(TODAY, "10:10"),
        mode: "event",
        robots: [rb],
        requests: [r],
        assignments: [a],
        hourSlotsBy: { mowing: { "p-a": { [TODAY]: [slot(TODAY, "13:00", "17:00")] } } },
      }),
    );
    expect(gap.pauseMissionIds).toEqual(["m-1"]);
  });

  it("in the day's last hour no whole hour is left to assess: a job over days works to its planned end", () => {
    // Found by the fleet sim (station network): at 23:10 W gives today no
    // slot (from 24:00 nothing is left of it); the job was paused 43 minutes
    // before its planned end, its next morning was not lengthened, and its
    // dock station's place went to another job at the planned end.
    const r = request("a", { earliest: TODAY, status: "scheduled", scheduledDate: TODAY });
    const a = assignment({
      requestId: "a",
      status: "dispatched",
      missionId: "m-1",
      dayCount: 2,
      slots: [
        { day: TODAY, start: at(TODAY, "07:30"), end: at(TODAY, "23:53") },
        { day: day(1), start: at(day(1), "07:53"), end: at(day(1), "09:02") },
      ],
    });
    const rb = robot("r-1", {
      openMission: { missionId: "m-1", requestId: "a", status: "running", pausedBy: null },
    });
    const run = (hhmm: string, today: HourSlot[]) =>
      plan(
        input({
          now: at(TODAY, hhmm),
          mode: "event",
          robots: [rb],
          requests: [r],
          assignments: [a],
          hourSlotsBy: {
            mowing: { "p-a": { [TODAY]: today, [day(1)]: [slot(day(1), "08:00", "24:00")] } },
          },
        }),
      );
    expect(run("23:10", []).pauseMissionIds).toEqual([]);
    // Its planned end less the lead: paused, docked by the end.
    expect(run("23:50", []).pauseMissionIds).toEqual(["m-1"]);
    // Earlier in the evening an empty day is the weather's: paused.
    expect(run("22:10", []).pauseMissionIds).toEqual(["m-1"]);
  });
});

describe("review fixes (package P)", () => {
  const r = request("a", { earliest: TODAY, status: "scheduled", scheduledDate: TODAY });
  const dispatched = (slots: Assignment["slots"], over: Partial<Assignment> = {}) =>
    assignment({ requestId: "a", status: "dispatched", missionId: "m-1", slots, ...over });
  const mission = (status: "running" | "paused", pausedBy: "planner" | null = null) =>
    robot("r-1", { openMission: { missionId: "m-1", requestId: "a", status, pausedBy } });

  it("1. near the end of the window: today unsuitable for too few hours, its hour left keeps the work", () => {
    // workability-v3 at 18:10: only 19:00-20:00 left, the day unsuitable.
    const base = {
      now: at(TODAY, "18:10"),
      mode: "event" as const,
      requests: [r],
      hourSlotsBy: { mowing: { "p-a": { [TODAY]: [slot(TODAY, "19:00", "20:00")] } } },
      slotVerdictsBy: { mowing: { "p-a": { [TODAY]: "unsuitable" as DayVerdict } } },
    };
    const out = plan(
      input({
        ...base,
        robots: [mission("running")],
        assignments: [
          dispatched([{ day: TODAY, start: at(TODAY, "12:00"), end: at(TODAY, "19:40") }]),
        ],
      }),
    );
    expect(out.pauseMissionIds).toEqual([]);
    // A committed job of today is not released for the weather.
    const committed = plan(
      input({
        ...base,
        assignments: [
          assignment({
            requestId: "a",
            slots: [{ day: TODAY, start: at(TODAY, "18:32"), end: at(TODAY, "19:50") }],
          }),
        ],
      }),
    );
    expect(committed.assignments.find((x) => x.requestId === "a")?.keepId).toBe("as-a");
    expect(committed.warnings.filter((w) => w.code === "weather")).toEqual([]);
    // Rain for the rest of today (no slot left): released, as before.
    const rain = plan(
      input({
        ...base,
        hourSlotsBy: { mowing: { "p-a": { [TODAY]: [] } } },
        assignments: [
          assignment({
            requestId: "a",
            slots: [{ day: TODAY, start: at(TODAY, "18:32"), end: at(TODAY, "19:50") }],
          }),
        ],
      }),
    );
    expect(rain.assignments.find((x) => x.requestId === "a")?.keepId ?? null).toBeNull();
  });

  it("2. a rental keeps the older verdicts (workability-v3's mowing verdict is not its own)", () => {
    const rental = request("h", {
      parcelId: "p-a",
      workMode: "hourly_rental",
      earliest: day(1),
      rental: { start: at(day(1), "20:00"), end: new Date(midnight(day(1))).toISOString() },
      capabilities: [
        { modelId: MODEL, attachmentModelId: null, areaRateM2H: null, treesPerH: null },
      ],
    });
    const out = plan(
      input({
        requests: [rental],
        hourSlotsBy: { mowing: { "p-a": { [day(1)]: [slot(day(1), "08:00", "17:00")] } } },
        slotVerdictsBy: { mowing: { "p-a": { [day(1)]: "unsuitable" } } },
      }),
    );
    expect(out.warnings.filter((w) => w.code === "weather")).toEqual([]);
    expect(only(out, "h").reason.verdicts).toEqual(["suitable"]);
  });

  it("3. a job past its days still out at the end of the day is paused before midnight", () => {
    const past = dispatched([
      { day: day(-1), start: at(day(-1), "08:00"), end: at(day(-1), "18:00") },
    ]);
    const run = (now: string) =>
      plan(
        input({
          now,
          mode: "event",
          robots: [mission("running")],
          requests: [r],
          assignments: [past],
        }),
      );
    expect(run(at(TODAY, "23:00")).pauseMissionIds).toEqual([]);
    expect(run(at(TODAY, "23:22")).pauseMissionIds).toEqual(["m-1"]);
  });

  it("6. a job on time is not cut in its last minutes: paused only when behind its plan", () => {
    const late = dispatched([{ day: TODAY, start: at(TODAY, "15:00"), end: at(TODAY, "23:58") }]);
    const run = (now: string) =>
      plan(
        input({
          now,
          mode: "event",
          robots: [mission("running")],
          requests: [r],
          assignments: [late],
        }),
      );
    expect(run(at(TODAY, "23:30")).pauseMissionIds).toEqual([]);
    expect(run(at(TODAY, "23:58")).pauseMissionIds).toEqual(["m-1"]);
  });

  it("7. a network robot a few minutes behind keeps its day (only a planner's pause holds the night at the dock)", () => {
    const rq = nrequest("a", { earliest: TODAY, status: "scheduled", scheduledDate: TODAY });
    const a = assignment({
      requestId: "a",
      status: "dispatched",
      missionId: "m-1",
      slots: [{ day: TODAY, start: at(TODAY, "08:00"), end: at(TODAY, "11:00") }],
      dockStationId: "a",
    });
    const rb = nrobot("r-1", "h", {
      currentStationId: "h",
      openMission: { missionId: "m-1", requestId: "a", status: "running", pausedBy: null },
    });
    const out = plan(
      net([rq], {
        now: at(TODAY, "11:10"),
        robots: [rb],
        assignments: [a],
        stations: [nstation("a"), nstation("h")],
        network: {
          nodes: [sNode("a"), sNode("h"), eNode("p-a")],
          edges: [edge("n-a", "e-p-a", 1), edge("n-h", "n-a", 2)],
        },
      }),
    );
    expect(legsOf(out, TODAY).find((l) => l.kind === "night")?.stationId).toBe("h");
  });
});

describe("a network robot after its last slot, its dock station full for the night", () => {
  it("is not paused there (it would sleep over the places): ops told, it finishes and goes home", () => {
    const rq = nrequest("a", { earliest: TODAY, status: "scheduled", scheduledDate: TODAY });
    const a = assignment({
      requestId: "a",
      status: "dispatched",
      missionId: "m-1",
      slots: [{ day: TODAY, start: at(TODAY, "08:00"), end: at(TODAY, "16:00") }],
      dockStationId: "a",
    });
    const rb = nrobot("r-1", "h", {
      currentStationId: "h",
      openMission: { missionId: "m-1", requestId: "a", status: "running", pausedBy: null },
    });
    const run = (slotsAtA: number) =>
      plan(
        net([rq], {
          now: at(TODAY, "17:10"),
          robots: [rb, nrobot("r-2", "a")],
          assignments: [a],
          stations: [nstation("a", { chargeSlots: slotsAtA }), nstation("h")],
          network: {
            nodes: [sNode("a"), sNode("h"), eNode("p-a")],
            edges: [edge("n-a", "e-p-a", 1), edge("n-h", "n-a", 2)],
          },
          hourSlotsBy: { mowing: { "p-a": { [TODAY]: [slot(TODAY, "08:00", "17:00")] } } },
        }),
      );
    // A place for it at "a": paused there.
    expect(run(2).pauseMissionIds).toEqual(["m-1"]);
    // "a" holds only its resident r-2: not paused, ops told.
    const full = run(1);
    expect(full.pauseMissionIds).toEqual([]);
    expect(full.warnings).toContainEqual({
      code: "capacity",
      requestId: "a",
      robotId: "r-1",
      detail: { why: "overrun_no_berth", day: TODAY },
    });
  });
});
