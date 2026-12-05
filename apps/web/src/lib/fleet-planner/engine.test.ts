import { describe, expect, it } from "vitest";
import { plan } from "../../../../../supabase/functions/_shared/planner/engine.ts";
import type {
  Assignment,
  DayVerdict,
  ModelSpec,
  PlannerInput,
  Request,
  Robot,
} from "../../../../../supabase/functions/_shared/planner/types.ts";

// planner-v1 with fixed inputs (design §5.3–5.4, §5.6): one test per rule and
// per "kabul edilemez" at least.

const MODEL = "model-maraba";
const OTHER_MODEL = "model-other";
const SPEC: ModelSpec = {
  mowRateM2H: 600,
  batteryWorkMin: 120,
  chargeMin: 90,
  travelKmh: 3,
  rangeKm: 5,
};
const STATION = { id: "st-1", lat: 37.06, lon: 37.38, chargeSlots: 2 };
// 08:00 local, Monday 10 May 2027.
const NOW = "2027-05-10T05:00:00Z";
const TODAY = "2027-05-10";

function day(offset: number, from = TODAY): string {
  const d = new Date(`${from}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}

// About `km` east of the station.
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
    plannedBefore: false,
    inProgress: false,
    ...over,
  };
}

function input(over: Partial<PlannerInput> = {}): PlannerInput {
  return {
    now: NOW,
    mode: "nightly",
    horizonDays: 14,
    workStartHour: 7,
    workEndHour: 19,
    nightlyDone: false,
    stations: [STATION],
    robots: [robot("r-1")],
    requests: [],
    assignments: [],
    verdicts: {},
    ...over,
  };
}

// Verdicts for one parcel: offset -> verdict.
function weather(parcelId: string, days: Record<number, DayVerdict>) {
  return {
    [parcelId]: Object.fromEntries(Object.entries(days).map(([o, v]) => [day(Number(o)), v])),
  };
}

const sunny = (parcelIds: string[], days = 9) =>
  Object.assign(
    {},
    ...parcelIds.map((p) =>
      weather(p, Object.fromEntries(Array.from({ length: days + 1 }, (_, i) => [i, "suitable"]))),
    ),
  ) as Record<string, Record<string, DayVerdict>>;

function local(iso: string): string {
  return new Date(Date.parse(iso) + 3 * 3_600_000).toISOString().slice(11, 16);
}

describe("planner-v1: placement", () => {
  it("puts a request on its earliest day with a capable robot, within working hours", () => {
    const out = plan(input({ requests: [request("a")], verdicts: sunny(["p-a"]) }));
    expect(out.warnings).toEqual([]);
    expect(out.assignments).toHaveLength(1);
    const [a] = out.assignments;
    expect(a).toMatchObject({
      requestId: "a",
      robotId: "r-1",
      startDay: day(1),
      dayCount: 1,
      seq: 1,
    });
    expect(local(a.slots![0].start)).toBe("07:00");
    // 1200 m² at 600 m²/h = 120 min, plus 2 × 28 min travel (1 km × 1.4 at 3 km/h).
    expect(local(a.slots![0].end)).toBe("09:56");
    expect(a.reason).toMatchObject({
      rule: "earliest_feasible",
      pass: "suitable",
      work_min: 120,
      travel_min: 28,
    });
  });

  it("never plans today, and not before the legal earliest day (withdrawal period)", () => {
    const out = plan(
      input({
        requests: [request("a", { earliest: day(-5) }), request("b", { earliest: day(6) })],
      }),
    );
    const byId = Object.fromEntries(out.assignments.map((a) => [a.requestId, a.startDay]));
    expect(byId).toEqual({ a: day(1), b: day(6) });
  });

  it("orders requests by last day, the older first on a tie", () => {
    // Each job takes most of a day: one per robot day.
    const big = { areaM2: 3000 };
    const out = plan(
      input({
        requests: [
          request("late", { ...big, deadline: day(10), createdAt: "2027-04-01T00:00:00Z" }),
          request("soon", { ...big, deadline: day(3), createdAt: "2027-04-02T00:00:00Z" }),
          request("soon-older", { ...big, deadline: day(3), createdAt: "2027-04-01T00:00:00Z" }),
        ],
      }),
    );
    const byId = Object.fromEntries(out.assignments.map((a) => [a.requestId, a.startDay]));
    expect(byId).toEqual({ "soon-older": day(1), soon: day(2), late: day(3) });
  });

  it("runs a robot's day from the parcel nearest to its station", () => {
    const out = plan(
      input({
        requests: [
          request("far", { ...east(3), areaM2: 600 }),
          request("near", { ...east(0.5), areaM2: 600 }),
        ],
      }),
    );
    const byId = Object.fromEntries(out.assignments.map((a) => [a.requestId, a]));
    expect(byId.near.seq).toBe(1);
    expect(byId.far.seq).toBe(2);
    expect(byId.near.startDay).toBe(byId.far.startDay);
    expect(byId.near.slots![0].end <= byId.far.slots![0].start).toBe(true);
  });

  it("uses only robots whose model can do the request, in range of their station", () => {
    const out = plan(
      input({
        robots: [robot("r-1"), robot("r-2", { modelId: OTHER_MODEL })],
        requests: [
          request("model", { modelIds: [OTHER_MODEL] }),
          request("none", { modelIds: ["model-x"] }),
          request("far", { ...east(8) }),
          request("site", { siteReady: false }),
        ],
      }),
    );
    expect(out.assignments.map((a) => [a.requestId, a.robotId])).toEqual([["model", "r-2"]]);
    expect(out.warnings.map((w) => [w.code, w.requestId])).toEqual(
      expect.arrayContaining([
        ["no_capable_robot", "none"],
        ["out_of_range", "far"],
        ["no_boundary", "site"],
      ]),
    );
  });

  it("charges at the station when the battery runs out, and spreads a long job over consecutive days", () => {
    // 3000 m² = 300 min: two charges within a day.
    const mid = plan(input({ requests: [request("a", { areaM2: 3000, ...east(0.1) })] }));
    expect(mid.assignments[0].dayCount).toBe(1);
    // 120 + 2 + 90 + 2 + 120 + ... ends after 07:00 + 300 + 2×90 + travel.
    expect(local(mid.assignments[0].slots![0].end) > "15:00").toBe(true);

    const big = plan(
      input({
        requests: [
          request("big", { areaM2: 9000, ...east(0.1) }),
          request("small", { areaM2: 600 }),
        ],
      }),
    );
    const byId = Object.fromEntries(big.assignments.map((a) => [a.requestId, a]));
    expect(byId.big.dayCount).toBeGreaterThan(1);
    const bigDays = byId.big.slots!.map((s) => s.day);
    expect(bigDays).toEqual(bigDays.map((_, i) => day(1 + i)));
    // The robot takes no other job on those days (owner decision 6).
    expect(bigDays).not.toContain(byId.small.startDay);
  });

  it("does not exceed the station's charging places", () => {
    const one = { ...STATION, chargeSlots: 1 };
    const jobs = [
      request("a", { areaM2: 2400, ...east(0.1) }),
      request("b", { areaM2: 2400, ...east(0.1) }),
    ];
    const shared = plan(
      input({ stations: [one], robots: [robot("r-1"), robot("r-2")], requests: jobs }),
    );
    const two = plan(input({ robots: [robot("r-1"), robot("r-2")], requests: jobs }));
    const ends = (o: typeof shared) => o.assignments.map((a) => a.slots![0].end).sort();
    // Same day, two robots; with one charging place the second one waits.
    expect(shared.assignments.map((a) => a.startDay)).toEqual([day(1), day(1)]);
    expect(ends(shared)[1] > ends(two)[1]).toBe(true);
  });
});

describe("planner-v1: weather", () => {
  it("skips unsuitable days and prefers suitable or unknown days to risky ones", () => {
    const out = plan(
      input({
        requests: [request("a", { deadline: day(5) }), request("b", { deadline: day(5) })],
        verdicts: {
          ...weather("p-a", { 1: "unsuitable", 2: "risky", 3: "suitable" }),
          ...weather("p-b", { 1: "risky" }),
        },
      }),
    );
    const byId = Object.fromEntries(out.assignments.map((a) => [a.requestId, a]));
    expect(byId.a.startDay).toBe(day(3));
    // Day 2 of b is unknown (no verdict): not an obstacle for a proposal.
    expect(byId.b.startDay).toBe(day(2));
  });

  it("takes a risky day only when no better day is left before the last day", () => {
    const out = plan(
      input({
        requests: [request("a", { deadline: day(3) })],
        verdicts: weather("p-a", { 1: "risky", 2: "unsuitable", 3: "unsuitable" }),
      }),
    );
    expect(out.assignments[0]).toMatchObject({ startDay: day(1) });
    expect(out.assignments[0].reason).toMatchObject({ pass: "risky" });
  });

  it("warns weather when only the weather stands in the way, capacity otherwise", () => {
    const allBad = Object.fromEntries(
      Array.from({ length: 15 }, (_, i) => [i, "unsuitable" as const]),
    );
    const out = plan(
      input({
        requests: [request("wet"), request("huge", { areaM2: 500_000 })],
        verdicts: weather("p-wet", allBad),
      }),
    );
    expect(out.assignments).toEqual([]);
    expect(out.warnings.map((w) => [w.code, w.requestId])).toEqual([
      ["capacity", "huge"],
      ["weather", "wet"],
    ]);
    expect(out.stats.unplaced).toBe(2);
  });

  it("still plans a request past its last day, with deadline_missed", () => {
    const out = plan(
      input({
        requests: [request("a", { deadline: day(2) })],
        verdicts: weather("p-a", { 1: "unsuitable", 2: "unsuitable", 3: "suitable" }),
      }),
    );
    expect(out.assignments[0].startDay).toBe(day(3));
    expect(out.warnings).toEqual([
      {
        code: "deadline_missed",
        requestId: "a",
        robotId: null,
        detail: { deadline: day(2), day: day(3) },
      },
    ]);
  });
});

describe("planner-v1: committing tomorrow", () => {
  it("commits tomorrow's assignments at night only with a price and tomorrow's verdict", () => {
    const out = plan(
      input({
        robots: [robot("r-1"), robot("r-2"), robot("r-3")],
        requests: [request("ok"), request("unpriced", { hasPrice: false }), request("unknown")],
        verdicts: { ...sunny(["p-ok", "p-unpriced"]) },
      }),
    );
    expect(out.assignments.map((a) => a.startDay)).toEqual([day(1), day(1), day(1)]);
    expect(out.commitRequestIds).toEqual(["ok"]);
    expect(out.warnings.map((w) => [w.code, w.requestId])).toEqual(
      expect.arrayContaining([
        ["no_price", "unpriced"],
        ["weather_unknown", "unknown"],
      ]),
    );
  });

  it("commits nothing in an event run, and puts free work after a committed tomorrow", () => {
    const base = { requests: [request("a", { plannedBefore: true })], verdicts: sunny(["p-a"]) };
    const event = plan(input({ ...base, mode: "event", nightlyDone: true }));
    expect(event.commitRequestIds).toEqual([]);
    expect(event.assignments[0].startDay).toBe(day(2));
  });

  it("a manual run replans in full but commits nothing", () => {
    const out = plan(input({ commit: false, requests: [request("a")], verdicts: sunny(["p-a"]) }));
    expect(out.assignments[0].startDay).toBe(day(1));
    expect(out.commitRequestIds).toEqual([]);
    expect(out.warnings).toEqual([]);
  });

  it("lets new requests wait for the nightly plan in an event run", () => {
    const out = plan(input({ mode: "event", requests: [request("new")] }));
    expect(out.assignments).toEqual([]);
    expect(out.warnings).toEqual([]);
    expect(out.stats.unplaced).toBe(0);
  });
});

function assignment(over: Partial<Assignment> & { requestId: string }): Assignment {
  return {
    id: `as-${over.requestId}`,
    robotId: "r-1",
    startDay: day(1),
    dayCount: 1,
    slots: null,
    seq: null,
    status: "proposed",
    locked: false,
    missionId: null,
    ...over,
  };
}

describe("planner-v1: fixed assignments", () => {
  it("keeps a plan unchanged when nothing changed (no churn)", () => {
    const first = plan(
      input({ requests: [request("a"), request("b")], verdicts: sunny(["p-a", "p-b"]) }),
    );
    const again = plan(
      input({
        requests: [request("a"), request("b")].map((r, i) => ({
          ...r,
          createdAt: first.assignments[i] ? r.createdAt : r.createdAt,
        })),
        verdicts: sunny(["p-a", "p-b"]),
        assignments: first.assignments.map((a) => ({
          id: `as-${a.requestId}`,
          requestId: a.requestId,
          robotId: a.robotId,
          startDay: a.startDay,
          dayCount: a.dayCount,
          slots: a.slots,
          seq: a.seq,
          status: a.requestId === first.commitRequestIds[0] ? "committed" : "proposed",
          locked: false,
          missionId: null,
        })),
      }),
    );
    expect(again.assignments.every((a) => a.keepId !== null)).toBe(true);
    expect(again.stats.changed).toBe(0);
  });

  it("never changes a locked assignment, even on an unsuitable day", () => {
    const locked = assignment({
      requestId: "a",
      robotId: "r-1",
      startDay: day(4),
      status: "proposed",
      locked: true,
      slots: [{ day: day(4), start: "2027-05-14T04:00:00Z", end: "2027-05-14T06:00:00Z" }],
      seq: 1,
    });
    const out = plan(
      input({
        robots: [robot("r-1"), robot("r-2")],
        requests: [request("a")],
        assignments: [locked],
        verdicts: weather("p-a", { 1: "suitable", 4: "unsuitable" }),
      }),
    );
    expect(out.assignments[0]).toMatchObject({
      requestId: "a",
      robotId: "r-1",
      startDay: day(4),
      locked: true,
    });
    expect(out.warnings).toContainEqual(
      expect.objectContaining({
        code: "weather",
        requestId: "a",
        detail: expect.objectContaining({ locked: true }),
      }),
    );
  });

  it("places a day ops gave by hand (pinned) on that day with the best robot", () => {
    const out = plan(
      input({
        requests: [request("a", { status: "scheduled", scheduledDate: day(5), pinned: true })],
        verdicts: sunny(["p-a"]),
      }),
    );
    expect(out.assignments[0]).toMatchObject({
      startDay: day(5),
      robotId: "r-1",
      locked: true,
      status: "committed",
      replacesId: null,
    });
    expect(out.commitRequestIds).toEqual([]);
  });

  it("keeps committed work in the nightly run and replans proposals", () => {
    const committed = assignment({ requestId: "c", startDay: day(1), status: "committed", seq: 1 });
    const out = plan(
      input({
        requests: [request("c", { status: "scheduled", scheduledDate: day(1) }), request("p")],
        assignments: [committed, assignment({ requestId: "p", startDay: day(9) })],
        verdicts: sunny(["p-c", "p-p"]),
      }),
    );
    const byId = Object.fromEntries(out.assignments.map((a) => [a.requestId, a]));
    expect(byId.c).toMatchObject({ startDay: day(1), status: "committed" });
    // The proposal moves to its earliest day.
    expect(byId.p).toMatchObject({ startDay: day(1), replacesId: "as-p", keepId: null });
  });

  it("moves today's committed work of a robot that went down to another robot the same day", () => {
    const slots = [{ day: TODAY, start: "2027-05-10T07:00:00Z", end: "2027-05-10T08:00:00Z" }];
    const out = plan(
      input({
        mode: "event",
        nightlyDone: false,
        robots: [robot("r-1", { downToday: "rejected" }), robot("r-2")],
        requests: [request("a", { status: "scheduled", scheduledDate: TODAY, earliest: day(-10) })],
        assignments: [
          assignment({ requestId: "a", startDay: TODAY, status: "committed", slots, seq: 1 }),
        ],
        verdicts: sunny(["p-a"]),
      }),
    );
    expect(out.assignments[0]).toMatchObject({
      robotId: "r-2",
      startDay: TODAY,
      status: "committed",
      replacesId: "as-a",
    });
    expect(out.warnings).toContainEqual(
      expect.objectContaining({ code: "robot_rejected", robotId: "r-1" }),
    );
    // 08:00, working hours, free robot, suitable: it goes out now.
    expect(out.dispatchRequestIds).toEqual(["a"]);
  });

  it("keeps today's committed work of a robot silent overnight until the working day", () => {
    const slots = [{ day: TODAY, start: "2027-05-10T07:00:00Z", end: "2027-05-10T08:00:00Z" }];
    const at = (now: string) =>
      plan(
        input({
          now,
          mode: "event",
          nightlyDone: false,
          robots: [robot("r-1", { downToday: "offline" })],
          requests: [
            request("a", { status: "scheduled", scheduledDate: TODAY, earliest: day(-10) }),
          ],
          assignments: [
            assignment({ requestId: "a", startDay: TODAY, status: "committed", slots, seq: 1 }),
          ],
          verdicts: sunny(["p-a"]),
        }),
      );
    // 00:10 Istanbul: asleep at the dock, nothing moves and nobody is warned.
    const night = at("2027-05-09T21:10:00Z");
    expect(night.assignments[0]).toMatchObject({
      robotId: "r-1",
      startDay: TODAY,
      status: "committed",
    });
    expect(night.warnings.filter((w) => w.code === "robot_offline")).toEqual([]);
    expect(night.dispatchRequestIds).toEqual([]);
    // 07:05 Istanbul: still silent, so it loses today.
    const morning = at("2027-05-10T04:05:00Z");
    expect(morning.assignments[0].startDay).not.toBe(TODAY);
    expect(morning.warnings).toContainEqual(
      expect.objectContaining({ code: "robot_offline", robotId: "r-1" }),
    );
  });

  it("postpones today's committed work when today turns unsuitable", () => {
    const slots = [{ day: TODAY, start: "2027-05-10T07:00:00Z", end: "2027-05-10T08:00:00Z" }];
    const out = plan(
      input({
        mode: "event",
        requests: [request("a", { status: "scheduled", scheduledDate: TODAY, earliest: day(-10) })],
        assignments: [
          assignment({ requestId: "a", startDay: TODAY, status: "committed", slots, seq: 1 }),
        ],
        verdicts: weather("p-a", { 0: "unsuitable", 1: "suitable", 2: "suitable" }),
      }),
    );
    expect(out.assignments[0]).toMatchObject({
      startDay: day(1),
      status: "proposed",
      replacesId: "as-a",
    });
    expect(out.dispatchRequestIds).toEqual([]);
  });
});

describe("planner-v1: today", () => {
  const todaySlots = [{ day: TODAY, start: "2027-05-10T05:00:00Z", end: "2027-05-10T07:00:00Z" }];
  const committedToday = () =>
    assignment({ requestId: "a", startDay: TODAY, status: "committed", slots: todaySlots, seq: 1 });
  const scheduled = () =>
    request("a", { status: "scheduled", scheduledDate: TODAY, earliest: day(-10) });

  it("never dispatches on an unsuitable day, nor without a verdict", () => {
    const unknown = plan(
      input({ mode: "event", requests: [scheduled()], assignments: [committedToday()] }),
    );
    expect(unknown.dispatchRequestIds).toEqual([]);
    expect(unknown.warnings).toContainEqual(
      expect.objectContaining({ code: "weather_unknown", requestId: "a" }),
    );
    const risky = plan(
      input({
        mode: "event",
        requests: [scheduled()],
        assignments: [committedToday()],
        verdicts: weather("p-a", { 0: "risky" }),
      }),
    );
    expect(risky.dispatchRequestIds).toEqual(["a"]);
  });

  it("dispatches only in working hours, to a free robot, the robot's next job", () => {
    const evening = plan(
      input({
        now: "2027-05-10T16:30:00Z",
        mode: "event",
        requests: [scheduled()],
        assignments: [committedToday()],
        verdicts: weather("p-a", { 0: "suitable", 1: "suitable" }),
      }),
    );
    expect(evening.dispatchRequestIds).toEqual([]);
    const busy = plan(
      input({
        mode: "event",
        robots: [
          robot("r-1", {
            openMission: {
              missionId: "m-x",
              requestId: "other",
              status: "running",
              pausedBy: null,
            },
          }),
        ],
        requests: [scheduled()],
        assignments: [committedToday()],
        verdicts: weather("p-a", { 0: "suitable" }),
      }),
    );
    expect(busy.dispatchRequestIds).toEqual([]);
  });

  it("pauses a multi-day job at the end of its day and resumes it in the morning", () => {
    const slots = [
      { day: day(-1), start: "2027-05-09T04:00:00Z", end: "2027-05-09T16:00:00Z" },
      { day: TODAY, start: "2027-05-10T04:00:00Z", end: "2027-05-10T16:00:00Z" },
      { day: day(1), start: "2027-05-11T04:00:00Z", end: "2027-05-11T10:00:00Z" },
    ];
    const base = {
      mode: "event" as const,
      requests: [
        request("big", {
          status: "scheduled",
          scheduledDate: day(-1),
          earliest: day(-10),
          inProgress: false,
        }),
      ],
      assignments: [
        assignment({
          requestId: "big",
          startDay: day(-1),
          dayCount: 3,
          slots,
          status: "dispatched",
          seq: 1,
          missionId: "m-1",
        }),
      ],
      verdicts: weather("p-big", { 0: "suitable", 1: "suitable" }),
    };
    const evening = plan(
      input({
        ...base,
        now: "2027-05-10T16:05:00Z",
        robots: [
          robot("r-1", {
            openMission: { missionId: "m-1", requestId: "big", status: "running", pausedBy: null },
          }),
        ],
      }),
    );
    expect(evening.pauseMissionIds).toEqual(["m-1"]);
    const morning = plan(
      input({
        ...base,
        now: "2027-05-10T04:10:00Z",
        robots: [
          robot("r-1", {
            openMission: {
              missionId: "m-1",
              requestId: "big",
              status: "paused",
              pausedBy: "planner",
            },
          }),
        ],
      }),
    );
    expect(morning.resumeMissionIds).toEqual(["m-1"]);
    // The robot's own pause is never resumed: it is an exception for ops.
    const stuck = plan(
      input({
        ...base,
        now: "2027-05-10T04:10:00Z",
        robots: [
          robot("r-1", {
            openMission: {
              missionId: "m-1",
              requestId: "big",
              status: "paused",
              pausedBy: "robot",
            },
          }),
        ],
      }),
    );
    expect(stuck.resumeMissionIds).toEqual([]);
    expect(stuck.warnings).toContainEqual(
      expect.objectContaining({ code: "robot_paused", robotId: "r-1" }),
    );
  });

  it("does not touch a request in progress (ops' own dispatch), and keeps its robot busy today", () => {
    const out = plan(
      input({
        mode: "nightly",
        robots: [
          robot("r-1", {
            openMission: { missionId: "m-9", requestId: "x", status: "running", pausedBy: null },
          }),
        ],
        requests: [request("x", { inProgress: true, status: "scheduled", scheduledDate: TODAY })],
      }),
    );
    expect(out.assignments).toEqual([]);
    expect(out.warnings).toEqual([]);
  });
});

describe("planner-v1: a charging robot", () => {
  // Today's job of r-1 at 08:00–09:00 local, told to the owner for today.
  const slots = [{ day: TODAY, start: "2027-05-10T05:00:00Z", end: "2027-05-10T06:00:00Z" }];
  const base = (robots: Robot[], now = NOW) =>
    input({
      now,
      mode: "event",
      robots,
      requests: [request("a", { status: "scheduled", scheduledDate: TODAY, earliest: day(-10) })],
      assignments: [
        assignment({ requestId: "a", startDay: TODAY, status: "committed", slots, seq: 1 }),
      ],
      verdicts: sunny(["p-a"]),
    });

  it("keeps a robot that refused `charging` off work until ready_at + 10 minutes, then dispatches", () => {
    // It refused at 07:50 and said it is ready at 09:00: work from 09:10.
    const charging = { rejectedAt: "2027-05-10T04:50:00Z", readyAt: "2027-05-10T06:00:00Z" };
    const out = plan(base([robot("r-1", { charging })]));
    expect(out.assignments[0]).toMatchObject({
      robotId: "r-1",
      startDay: TODAY,
      status: "committed",
    });
    expect(local(out.assignments[0].slots![0].start)).toBe("09:10");
    expect(out.dispatchRequestIds).toEqual([]);
    expect(out.warnings).toContainEqual({
      code: "robot_rejected",
      requestId: null,
      robotId: "r-1",
      detail: { why: "charging", ready_at: "2027-05-10T06:10:00.000Z" },
    });
    // At 09:10 it is ready: the job goes out, and the robot is no exception any more.
    const later = plan({
      ...base([robot("r-1", { charging })], "2027-05-10T06:10:00Z"),
      assignments: out.assignments.map((a) => ({
        id: "as-a2",
        requestId: a.requestId,
        robotId: a.robotId,
        startDay: a.startDay,
        dayCount: a.dayCount,
        slots: a.slots,
        seq: a.seq,
        status: a.status,
        locked: a.locked,
        missionId: null,
      })),
    });
    expect(later.dispatchRequestIds).toEqual(["a"]);
    expect(later.warnings.filter((w) => w.code === "robot_rejected")).toEqual([]);
  });

  it("without ready_at (an old agent) keeps it off for the model's charge_min from the refusal", () => {
    const charging = { rejectedAt: "2027-05-10T04:50:00Z", readyAt: null };
    const out = plan(base([robot("r-1", { charging })]));
    // 07:50 + 90 min.
    expect(local(out.assignments[0].slots![0].start)).toBe("09:20");
    expect(out.dispatchRequestIds).toEqual([]);
    expect(out.warnings).toContainEqual(
      expect.objectContaining({
        code: "robot_rejected",
        robotId: "r-1",
        detail: { why: "charging", ready_at: "2027-05-10T06:20:00.000Z" },
      }),
    );
  });

  it("gives today's job to a robot that is free now rather than wait for the charge", () => {
    const charging = { rejectedAt: "2027-05-10T04:50:00Z", readyAt: "2027-05-10T06:00:00Z" };
    const out = plan(base([robot("r-1", { charging }), robot("r-2")]));
    expect(out.assignments[0]).toMatchObject({ robotId: "r-2", startDay: TODAY });
    expect(out.dispatchRequestIds).toEqual(["a"]);
  });

  it("is off for the day when it is ready only after working hours", () => {
    // Ready at 18:55 local: + 10 minutes is past 19:00.
    const charging = { rejectedAt: "2027-05-10T04:50:00Z", readyAt: "2027-05-10T15:55:00Z" };
    const out = plan(base([robot("r-1", { charging }), robot("r-2")]));
    expect(out.assignments[0]).toMatchObject({ robotId: "r-2", startDay: TODAY });
    const alone = plan(base([robot("r-1", { charging })]));
    expect(alone.assignments[0].startDay).not.toBe(TODAY);
    expect(alone.dispatchRequestIds).toEqual([]);
  });

  it("is no exception once it is ready (an old refusal)", () => {
    const charging = { rejectedAt: "2027-05-10T02:00:00Z", readyAt: "2027-05-10T03:00:00Z" };
    const out = plan(base([robot("r-1", { charging })]));
    expect(out.warnings.filter((w) => w.code === "robot_rejected")).toEqual([]);
    expect(out.dispatchRequestIds).toEqual(["a"]);
  });

  it("keeps the whole-day rule for every other refusal", () => {
    const out = plan(base([robot("r-1", { downToday: "rejected" })]));
    expect(out.assignments[0].startDay).not.toBe(TODAY);
    expect(out.warnings).toContainEqual(
      expect.objectContaining({
        code: "robot_rejected",
        robotId: "r-1",
        detail: { why: "rejected" },
      }),
    );
  });
});

describe("planner-v1: determinism and coverage", () => {
  it("gives the same plan for the same input", () => {
    const make = () =>
      input({
        robots: [robot("r-2"), robot("r-1"), robot("r-3")],
        requests: Array.from({ length: 25 }, (_, i) =>
          request(`q${String(i).padStart(2, "0")}`, {
            ...east(0.2 * (i % 9)),
            areaM2: 800 + 200 * (i % 7),
          }),
        ),
      });
    expect(plan(make())).toEqual(plan(make()));
  });

  it("leaves no request silently unplanned: each is assigned or warned", () => {
    const requests = [
      request("ok"),
      request("site", { siteReady: false }),
      request("far", { ...east(9) }),
      request("model", { modelIds: [] }),
      request("huge", { areaM2: 1_000_000 }),
    ];
    const out = plan(input({ requests }));
    for (const r of requests) {
      const planned = out.assignments.some((a) => a.requestId === r.id);
      const warned = out.warnings.some((w) => w.requestId === r.id);
      expect(planned || warned, r.id).toBe(true);
    }
  });

  it("reports robots it cannot plan with", () => {
    const out = plan(
      input({ robots: [robot("r-1", { stationId: null }), robot("r-2", { spec: null })] }),
    );
    expect(out.warnings.map((w) => [w.code, w.robotId])).toEqual([
      ["robot_no_station", "r-1"],
      ["robot_no_station", "r-2"],
    ]);
  });
});
