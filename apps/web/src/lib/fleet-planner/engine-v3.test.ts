import { describe, expect, it } from "vitest";
import { plan } from "../../../../../supabase/functions/_shared/planner/engine.ts";
import {
  MAX_ORDER_M,
  StationNetwork,
  splitPath,
} from "../../../../../supabase/functions/_shared/planner/network.ts";
import type {
  Capability,
  DayVerdict,
  ModelSpec,
  NetworkEdge,
  NetworkNode,
  PlannedLeg,
  PlannerInput,
  PlannerOutput,
  RelocationRecord,
  Request,
  Robot,
  SprayFacts,
  Station,
} from "../../../../../supabase/functions/_shared/planner/types.ts";

// planner-v3 (docs/superpowers/specs/2026-12-05-istasyon-agi-design.md §6, §11
// "Planlayıcı (birim)") on small hand-built networks. Times: 3 km/h, so 1 km
// is 20 minutes; a battery of 120 minutes keeps a reserve of 18.

const MODEL = "model-maraba";
const OTHER = "model-other";
const SPRAYER = "att-sprayer";
const SPEC: ModelSpec = {
  mowRateM2H: 600,
  batteryWorkMin: 120,
  chargeMin: 90,
  travelKmh: 3,
  rangeKm: 5,
};
// 08:00 local, Monday 10 May 2027 (a nightly run is at night; see NIGHT).
const NOW = "2027-05-10T05:00:00Z";
// 22:00 local the same day.
const NIGHT = "2027-05-10T19:00:00Z";
const TODAY = "2027-05-10";

function day(offset: number): string {
  const d = new Date(`${TODAY}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}
const at = (d: string, hhmm: string) => new Date(Date.parse(`${d}T${hhmm}:00+03:00`)).toISOString();
const local = (iso: string) =>
  new Date(Date.parse(iso) + 3 * 3_600_000).toISOString().slice(11, 16);

function station(id: string, over: Partial<Station> = {}): Station {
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
const depot = (id: string, over: Partial<Station> = {}) =>
  station(id, { kind: "depot", chemicalStorage: true, ...over });

// Nodes: a station node is `n-<station id>`, an entry `e-<parcel id>`.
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
const jNode = (id: string): NetworkNode => ({ id, kind: "junction", lat: 37, lon: 37 });
let edgeSeq = 0;
const edge = (from: string, to: string, km: number, bidirectional = true): NetworkEdge => ({
  id: `ed-${String(++edgeSeq).padStart(3, "0")}-${from}-${to}`,
  from,
  to,
  lengthM: km * 1000,
  bidirectional,
});

function robot(id: string, home: string, over: Partial<Robot> = {}): Robot {
  return {
    id,
    name: id,
    modelId: MODEL,
    stationId: home,
    active: true,
    spec: SPEC,
    downToday: null,
    openMission: null,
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

function request(id: string, over: Partial<Request> = {}): Request {
  return {
    id,
    number: "H-2027-000001",
    parcelId: `p-${id}`,
    createdAt: "2027-04-01T00:00:00Z",
    status: "requested",
    scheduledDate: null,
    // 600 m² at 600 m²/h: 60 minutes.
    areaM2: 600,
    lat: 37,
    lon: 37,
    siteReady: true,
    hasPrice: true,
    modelIds: [MODEL],
    earliest: day(1),
    deadline: day(14),
    pinned: false,
    // Event runs plan only requests planned before (new ones wait for the night).
    plannedBefore: true,
    inProgress: false,
    entryNodeId: `e-p-${id}`,
    ...over,
  };
}

const cap = (over: Partial<Capability> = {}): Capability => ({
  modelId: MODEL,
  attachmentModelId: null,
  areaRateM2H: null,
  treesPerH: null,
  ...over,
});
const spray = (over: Partial<SprayFacts> = {}): SprayFacts => ({
  prescription: "approved",
  validUntil: day(30),
  phiDays: 14,
  reiHours: 24,
  mixL: 60,
  productNeeded: 10,
  stockByStation: {},
  preparedByRobot: {},
  ...over,
});

const sunnyAll = (requests: Request[]) =>
  Object.fromEntries(
    requests.map((r) => [
      r.parcelId,
      Object.fromEntries(Array.from({ length: 15 }, (_, i) => [day(i), "suitable" as const])),
    ]),
  );

function input(over: Partial<PlannerInput> & { nodes?: NetworkNode[]; edges?: NetworkEdge[] }) {
  const { nodes = [], edges = [], ...rest } = over;
  const requests = rest.requests ?? [];
  const base: PlannerInput = {
    now: NOW,
    mode: "event",
    horizonDays: 14,
    workStartHour: 7,
    workEndHour: 19,
    nightlyDone: false,
    stations: [],
    robots: [],
    requests,
    assignments: [],
    verdicts: sunnyAll(requests),
    verdictsBy: { spraying: sunnyAll(requests) },
    network: { nodes, edges },
    openRelocations: [],
    relocationHistory: [],
  };
  return { ...base, ...rest, network: rest.network ?? { nodes, edges } };
}

const legsOf = (out: PlannerOutput, robotId: string, d: string) =>
  (out.legs ?? []).filter((l) => l.robotId === robotId && l.day === d);
const brief = (legs: PlannedLeg[]) =>
  legs.map(
    (l) => `${l.kind}${l.stationId ? `@${l.stationId}` : ""} ${local(l.start)}-${local(l.end)}`,
  );
const codes = (out: PlannerOutput) => out.warnings.map((w) => w.code);
// A robot's legs within a day never overlap in time.
function expectNoOverlap(out: PlannerOutput) {
  const by = new Map<string, PlannedLeg[]>();
  for (const l of out.legs ?? []) {
    const k = `${l.robotId}|${l.day}`;
    by.set(k, [...(by.get(k) ?? []), l]);
  }
  for (const legs of by.values())
    for (let i = 1; i < legs.length; i++)
      expect(Date.parse(legs[i].start)).toBeGreaterThanOrEqual(Date.parse(legs[i - 1].end));
}
const assignment = (out: PlannerOutput, id: string) =>
  out.assignments.find((a) => a.requestId === id);

// The most robots docked at once at a station on a day, from the legs
// (charge, refill and night legs; a refill or charge inside a work order is
// at the station between its ways there and back).
function peakDocked(out: PlannerOutput, stationId: string, d: string): number {
  const ev: [number, number][] = [];
  for (const l of out.legs ?? []) {
    if (l.day !== d || l.stationId !== stationId) continue;
    if (l.kind !== "charge" && l.kind !== "refill" && l.kind !== "night") continue;
    const half = l.lengthM > 0 ? Math.round((l.lengthM / 2 / 1000 / SPEC.travelKmh) * 60) : 0;
    ev.push([Date.parse(l.start) / 60000 + half, 1], [Date.parse(l.end) / 60000 - half, -1]);
  }
  ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let n = 0;
  let most = 0;
  for (const [, x] of ev) {
    n += x;
    most = Math.max(most, n);
  }
  return most;
}

describe("planner-v3: switch", () => {
  it("runs planner-v3 only when the input carries a network", () => {
    const out = plan(
      input({
        stations: [station("A")],
        robots: [robot("r1", "A")],
        requests: [request("a")],
        nodes: [sNode("A"), eNode("p-a")],
        edges: [edge("n-A", "e-p-a", 1)],
      }),
    );
    expect(out.methodVersion).toBe("planner-v3");
    expect(out.legs).toBeDefined();
    expect(out.relocationProposals).toEqual([]);
    expect(out.relocationDays).toEqual([]);
    expect(out.expireRelocationIds).toEqual([]);
  });
});

describe("planner-v3: purity", () => {
  it("gives the same output for the same input and leaves the input as it was", () => {
    const make = () =>
      input({
        stations: [station("A"), station("B", { chargeSlots: 1 })],
        robots: [robot("r1", "A"), robot("r2", "A")],
        requests: [request("a"), request("b"), request("c", { areaM2: 3000 })],
        nodes: [sNode("A"), sNode("B"), eNode("p-a"), eNode("p-b"), eNode("p-c")],
        edges: [
          edge("n-A", "n-B", 2),
          edge("n-B", "e-p-a", 2),
          edge("n-A", "e-p-b", 1),
          edge("e-p-b", "e-p-c", 0.5),
        ],
      });
    const x = make();
    const copy = structuredClone(x);
    const before = JSON.stringify(x);
    const first = JSON.stringify(plan(x));
    expect(JSON.stringify(x)).toBe(before);
    expect(JSON.stringify(plan(copy))).toBe(first);
  });

  it("plans robots without state.transit exactly as planner-v2 does", () => {
    const v3 = input({
      stations: [station("A")],
      robots: [robot("r1", "A", { transit: false }), robot("r2", "A", { transit: false })],
      requests: [request("a"), request("b", { areaM2: 9000 }), request("c")],
      nodes: [sNode("A")],
    });
    const v2: PlannerInput = { ...v3 };
    delete v2.network;
    delete v2.openRelocations;
    delete v2.relocationHistory;
    const a = plan(v3);
    const b = plan(v2);
    expect(b.methodVersion).toBe("planner-v2");
    expect(a.assignments).toEqual(b.assignments);
    expect(a.warnings.filter((w) => w.code !== "robot_no_transit")).toEqual(b.warnings);
  });
});

describe("planner-v3: ways and battery (§6.2)", () => {
  it("takes travel time from the path's length without a detour factor", () => {
    const out = plan(
      input({
        stations: [station("A")],
        robots: [robot("r1", "A")],
        requests: [request("a")],
        nodes: [sNode("A"), eNode("p-a")],
        edges: [edge("n-A", "e-p-a", 1)],
      }),
    );
    expect(codes(out)).toEqual([]);
    const a = assignment(out, "a")!;
    expect(a).toMatchObject({ robotId: "r1", startDay: day(1) });
    // 1 km at 3 km/h: 20 minutes; 60 minutes of work.
    expect(local(a.slots![0].start)).toBe("07:00");
    expect(local(a.slots![0].end)).toBe("08:20");
    expect(a.reason.path).toEqual({
      km: 1,
      charge_stops: 0,
      dock_station_id: "A",
      night_station_id: "A",
      // The order.dock route for the dispatcher (entry -> A, bidirectional).
      dock_edge_ids: ["ed-006-n-A-e-p-a"],
      dock_edge_dirs: [false],
    });
    expect(brief(legsOf(out, "r1", day(1)))).toEqual([
      "transit 07:00-07:20",
      "work 07:20-08:20",
      "transit@A 08:20-08:40",
      "night@A 08:40-07:00",
    ]);
  });

  it("orders a robot's day nearest first by network time, not as the crow flies", () => {
    // b is nearer as the crow flies (same coordinates) but 3 km away on the network.
    const big = { ...SPEC, batteryWorkMin: 600 };
    const out = plan(
      input({
        stations: [station("A")],
        robots: [robot("r1", "A", { spec: big })],
        requests: [request("a"), request("b")],
        nodes: [sNode("A"), eNode("p-a"), eNode("p-b")],
        edges: [edge("n-A", "e-p-a", 1), edge("e-p-a", "e-p-b", 0.5), edge("n-A", "e-p-b", 3)],
      }),
    );
    expect(assignment(out, "a")!.seq).toBe(1);
    expect(assignment(out, "b")!.seq).toBe(2);
    // From a's entry straight to b's (0.5 km), not back to the station.
    expect(brief(legsOf(out, "r1", day(1)))).toEqual([
      "transit 07:00-07:20",
      "work 07:20-08:20",
      "transit 08:20-08:30",
      "work 08:30-09:30",
      "transit@A 09:30-10:00",
      "night@A 10:00-07:00",
    ]);
  });

  it("stops to charge at a station on the way when the battery needs it", () => {
    // A -2 km- B -2 km- entry: 80 minutes there; the dock station (B, 40
    // minutes back) needs 58 left on arrival. Then 22 minutes of work, to B
    // and back (charge), the rest.
    const out = plan(
      input({
        stations: [station("A"), station("B")],
        robots: [robot("r1", "A")],
        requests: [request("a")],
        nodes: [sNode("A"), sNode("B"), eNode("p-a")],
        edges: [edge("n-A", "n-B", 2), edge("n-B", "e-p-a", 2)],
      }),
    );
    expect(codes(out)).toEqual([]);
    const legs = legsOf(out, "r1", day(1));
    expect(brief(legs).slice(0, 4)).toEqual([
      "transit@B 07:00-07:40",
      // 80 minutes left: 30 minutes to full.
      "charge@B 07:40-08:10",
      "transit 08:10-08:50",
      "work 08:50-09:12",
    ]);
    // Inside the work order: to the dock station B and back (40 + 77 + 40).
    expect(legs[4]).toMatchObject({
      kind: "charge",
      requestId: "a",
      stationId: "B",
      lengthM: 4000,
    });
    // 18 left at B: 77 minutes to full.
    expect(local(legs[4].end)).toBe("11:49");
    const worked = legs
      .filter((l) => l.kind === "work")
      .reduce((m, l) => m + (Date.parse(l.end) - Date.parse(l.start)) / 60000, 0);
    expect(worked).toBe(60);
    expect(assignment(out, "a")!.reason.path).toMatchObject({
      km: 4,
      charge_stops: 1,
      dock_station_id: "B",
    });
  });

  it("is no_path when the battery cannot cover the way (no station between)", () => {
    const out = plan(
      input({
        stations: [station("A")],
        robots: [robot("r1", "A")],
        requests: [request("a")],
        nodes: [sNode("A"), eNode("p-a")],
        edges: [edge("n-A", "e-p-a", 4)],
      }),
    );
    expect(out.assignments).toEqual([]);
    expect(out.warnings).toContainEqual(
      expect.objectContaining({ code: "no_path", requestId: "a" }),
    );
  });

  it("is no_path with no_entry_node for a parcel without an entry node", () => {
    const out = plan(
      input({
        stations: [station("A")],
        robots: [robot("r1", "A")],
        requests: [request("a", { entryNodeId: null })],
        nodes: [sNode("A")],
      }),
    );
    expect(out.warnings).toEqual([
      { code: "no_path", requestId: "a", robotId: null, detail: { why: "no_entry_node" } },
    ]);
  });

  it("is no_path for a parcel the network does not connect, whatever range_km says", () => {
    const out = plan(
      input({
        stations: [station("A")],
        robots: [robot("r1", "A", { spec: { ...SPEC, rangeKm: 100 } })],
        requests: [request("a")],
        nodes: [sNode("A"), eNode("p-a")],
      }),
    );
    expect(out.warnings).toContainEqual(
      expect.objectContaining({ code: "no_path", requestId: "a" }),
    );
  });

  it("uses one-way edges for transit but never for the order.dock route", () => {
    // C is 0.3 km from the entry, but only C -> entry is drawn: the robot
    // cannot walk back to C on the same way. A is the dock station.
    const nodes = [sNode("A"), sNode("C"), eNode("p-a")];
    const oneWay = plan(
      input({
        stations: [station("A"), station("C")],
        robots: [robot("r1", "A")],
        requests: [request("a")],
        nodes,
        edges: [edge("n-A", "e-p-a", 1), edge("n-C", "e-p-a", 0.3, false)],
      }),
    );
    expect(assignment(oneWay, "a")!.reason.path).toMatchObject({ dock_station_id: "A" });
    const both = plan(
      input({
        stations: [station("A"), station("C")],
        robots: [robot("r1", "A")],
        requests: [request("a")],
        nodes,
        edges: [edge("n-A", "e-p-a", 1), edge("n-C", "e-p-a", 0.3, true)],
      }),
    );
    expect(assignment(both, "a")!.reason.path).toMatchObject({ dock_station_id: "C" });
  });

  it("splits a long transit into orders within 4.5 km of their first point", () => {
    const fast = { ...SPEC, travelKmh: 12 };
    const out = plan(
      input({
        stations: [station("A"), station("Z")],
        robots: [robot("r1", "A", { spec: fast })],
        requests: [request("a")],
        nodes: [sNode("A"), jNode("j1"), jNode("j2"), eNode("p-a"), sNode("Z")],
        edges: [
          edge("n-A", "j1", 2),
          edge("j1", "j2", 2),
          edge("j2", "e-p-a", 2),
          edge("e-p-a", "n-Z", 0.5),
        ],
      }),
    );
    const transits = legsOf(out, "r1", day(1)).filter((l) => l.kind === "transit");
    // 6 km out: 4 km and 2 km; back to Z: 0.5 km... the night is at home.
    expect(transits.slice(0, 2).map((l) => l.lengthM)).toEqual([4000, 2000]);
    expect(transits[0].edgeIds).toHaveLength(2);
    expect(transits[0].end).toBe(transits[1].start);
    for (const l of transits) expect(l.lengthM).toBeLessThanOrEqual(MAX_ORDER_M);
  });
});

describe("planner-v3: network helpers", () => {
  it("splitPath never cuts an edge and keeps each piece within the limit", () => {
    const net = new StationNetwork(
      {
        nodes: [jNode("a"), jNode("b"), jNode("c"), jNode("d")],
        edges: [edge("a", "b", 2.5), edge("b", "c", 2.5), edge("c", "d", 1)],
      },
      [],
    );
    const p = net.path("a", "d")!;
    expect(p.lengthM).toBe(6000);
    expect(splitPath(p).map((x) => x.lengthM)).toEqual([2500, 3500]);
  });

  it("finds no path against a one-way edge, and only bidirectional ones for docks", () => {
    const net = new StationNetwork(
      { nodes: [jNode("a"), jNode("b")], edges: [edge("a", "b", 1, false)] },
      [],
    );
    expect(net.path("a", "b")?.lengthM).toBe(1000);
    expect(net.path("b", "a")).toBeNull();
    expect(net.path("a", "b", true)).toBeNull();
  });
});

describe("planner-v3: charging places at every instant (§6.4)", () => {
  // A -2 km- B -2 km- entries: each robot must charge at B on the way.
  const chain = (bSlots: number, robots: Robot[], requests: Request[], extra: Station[] = []) =>
    input({
      stations: [station("A", { chargeSlots: 4 }), station("B", { chargeSlots: bSlots }), ...extra],
      robots,
      requests,
      nodes: [sNode("A"), sNode("B"), ...requests.map((r) => eNode(r.parcelId))],
      edges: [edge("n-A", "n-B", 2), ...requests.map((r) => edge("n-B", r.entryNodeId!, 2))],
    });

  it("never docks two robots at once at a one-place station", () => {
    const out = plan(chain(1, [robot("r1", "A"), robot("r2", "A")], [request("a"), request("b")]));
    expect(out.assignments).toHaveLength(2);
    for (let i = 1; i <= 3; i++) expect(peakDocked(out, "B", day(i))).toBeLessThanOrEqual(1);
    // Both charge at B on the first day, one after the other's charge.
    const charges = (out.legs ?? []).filter((l) => l.kind === "charge" && l.stationId === "B");
    expect(charges.length).toBeGreaterThanOrEqual(2);
  });

  it("counts a robot that lives (and sleeps) at the station", () => {
    // r2 lives at B (one place) and cannot mow: B is never free for r1.
    const robots = [robot("r1", "A"), robot("r2", "B", { modelId: OTHER })];
    const full = plan(chain(1, robots, [request("a")]));
    expect(full.assignments).toEqual([]);
    expect(codes(full)).toContain("capacity");
    // With a second place r1 charges there.
    const room = plan(chain(2, robots, [request("a")]));
    expect(assignment(room, "a")).toMatchObject({ robotId: "r1" });
  });

  it("warns home_overbooked when more robots live at a station than it has places", () => {
    const out = plan(
      input({
        stations: [station("A", { chargeSlots: 1 })],
        robots: [robot("r1", "A"), robot("r2", "A")],
        nodes: [sNode("A")],
      }),
    );
    expect(out.warnings).toContainEqual({
      code: "capacity",
      requestId: null,
      robotId: null,
      detail: { why: "home_overbooked", station_id: "A", robots: 2, charge_slots: 1 },
    });
  });

  it("chooses the nearest dock station with a free place over the whole job", () => {
    // C (0.3 km, one place) is where r2 lives: taken all day. A is the dock.
    const robots = [robot("r1", "A"), robot("r2", "C", { modelId: OTHER })];
    const out = plan(
      input({
        stations: [station("A"), station("C", { chargeSlots: 1 })],
        robots,
        requests: [request("a")],
        nodes: [sNode("A"), sNode("C"), eNode("p-a")],
        edges: [edge("n-A", "e-p-a", 1), edge("n-C", "e-p-a", 0.3)],
      }),
    );
    expect(assignment(out, "a")!.reason.path).toMatchObject({ dock_station_id: "A" });
  });
});

describe("planner-v3: the end of the day (§6.3.6, §6.4)", () => {
  // A -2.4 km- entry (48 minutes); B is 0.2 km from the entry. A long job
  // ends late: home is not reached by 19:00, B is.
  // A battery for the whole day (the job needs no charge).
  const big = { ...SPEC, batteryWorkMin: 900 };
  const late = (bSlots: number, bRobots: Robot[] = []) =>
    input({
      stations: [station("A"), station("B", { chargeSlots: bSlots })],
      robots: [robot("r1", "A", { spec: big }), ...bRobots],
      // 640 minutes of work.
      requests: [request("a", { areaM2: 6400 })],
      nodes: [sNode("A"), sNode("B"), eNode("p-a")],
      edges: [edge("n-A", "e-p-a", 2.4), edge("e-p-a", "n-B", 0.2)],
    });

  it("sleeps at the nearest free station when home is out of reach by the end of the day", () => {
    const out = plan(late(2));
    const a = assignment(out, "a")!;
    expect(a.dayCount).toBe(1);
    expect(a.reason.path).toMatchObject({ night_station_id: "B", dock_station_id: "B" });
    const legs = legsOf(out, "r1", a.startDay);
    expect(legs[legs.length - 1]).toMatchObject({ kind: "night", stationId: "B" });
    // The next day starts at B and walks home (one order: 2.6 km).
    const next = legsOf(out, "r1", day(2));
    expect(next[0]).toMatchObject({ kind: "transit", fromNode: "n-B", toNode: "n-A" });
    expect(next[next.length - 1]).toMatchObject({ kind: "night", stationId: "A" });
  });

  it("leaves another robot's home place to it all day: docks and sleeps at the next station", () => {
    // B has one place, r2's home. r2 is out all day on a kept job, but its
    // place at home stays its own (it may come back at any time; found by the
    // fleet sim, package D): r1 neither docks nor sleeps at B.
    const base = late(1, [robot("r2", "B", { spec: big })]);
    const q = request("q", { areaM2: 6600, status: "scheduled", scheduledDate: day(1) });
    const out = plan({
      ...base,
      requests: [...base.requests, q],
      verdicts: sunnyAll([...base.requests, q]),
      // q's dock station is C (0.5 km): r2 holds C over its job, not B; C
      // is too far for r1's night (19:02).
      stations: [...base.stations, station("C")],
      network: {
        nodes: [...base.network!.nodes, eNode("p-q"), sNode("C")],
        edges: [...base.network!.edges, edge("n-B", "e-p-q", 1), edge("e-p-q", "n-C", 0.5)],
      },
      assignments: [
        {
          id: "as-q",
          requestId: "q",
          robotId: "r2",
          startDay: day(1),
          dayCount: 1,
          slots: null,
          seq: null,
          status: "committed",
          locked: true,
          missionId: null,
        },
      ],
    });
    // Over two days, docking and sleeping at the next dock station (C).
    const a = assignment(out, "a")!;
    expect(a).toMatchObject({ robotId: "r1", startDay: day(1), dayCount: 2 });
    expect(a.reason.path).toMatchObject({ dock_station_id: "C" });
    const first = legsOf(out, "r1", day(1));
    expect(first[first.length - 1]).toMatchObject({ kind: "night", stationId: "C" });
    for (const d of [day(1), day(2)]) expect(peakDocked(out, "B", d)).toBeLessThanOrEqual(1);
  });
});

describe("planner-v3: a day without work ends within working hours (§6.3.6)", () => {
  it("stays at the station it charged at when home is beyond the day's end (fleet sim)", () => {
    // r1 docked at S at 18:00 (an anchor at S, its battery low): home A is
    // 4.4 km away (with a charge first, past 19:00). It sleeps at S.
    const out = plan(
      input({
        now: at(TODAY, "18:00"),
        stations: [station("A"), station("S")],
        robots: [
          robot("r1", "A", {
            currentStationId: "S",
            anchor: { nodeId: "n-S", at: at(TODAY, "18:00"), batteryMin: 20 },
          }),
        ],
        nodes: [sNode("A"), sNode("S"), jNode("mid")],
        edges: [edge("n-A", "mid", 2.2), edge("mid", "n-S", 2.2)],
      }),
    );
    // No walk today (it stays at S for the night); tomorrow starts there.
    expect(legsOf(out, "r1", TODAY)).toEqual([]);
    expect(legsOf(out, "r1", day(1))[0]).toMatchObject({ kind: "transit", fromNode: "n-S" });
  });
});

describe("planner-v3: jobs over days (§6.3.7)", () => {
  it("keeps the same night station for every night of the job, then goes home", () => {
    // 1,500 minutes of work, 0.2 km from B; home A 1 km away.
    const out = plan(
      input({
        stations: [station("A"), station("B")],
        robots: [robot("r1", "A")],
        requests: [request("a", { areaM2: 15000 })],
        nodes: [sNode("A"), sNode("B"), eNode("p-a")],
        edges: [edge("n-A", "e-p-a", 1), edge("e-p-a", "n-B", 0.2)],
      }),
    );
    const a = assignment(out, "a")!;
    expect(a.dayCount).toBeGreaterThan(1);
    const nights = a.slots!.map((s) => {
      const legs = legsOf(out, "r1", s.day);
      return legs[legs.length - 1].stationId;
    });
    expect(nights.slice(0, -1).every((n) => n === "B")).toBe(true);
    expect(nights[nights.length - 1]).toBe("A");
    expect(a.reason.path).toMatchObject({ dock_station_id: "B", night_station_id: "A" });
  });
});

describe("planner-v3: spraying (§6.3.5)", () => {
  const sprayer = (id: string, home: string, over: Partial<Robot> = {}) =>
    robot(id, home, { attachmentModelId: SPRAYER, tankL: 25, ...over });
  const spraying = (id: string, over: Partial<Request> = {}) =>
    request(id, {
      activity: "spraying",
      capabilities: [cap({ attachmentModelId: SPRAYER, areaRateM2H: 600 })],
      spray: spray(),
      ...over,
    });

  it("fills at the nearest depot with the product, not a nearer one without it", () => {
    const out = plan(
      input({
        stations: [station("A"), depot("D1"), depot("D2")],
        robots: [sprayer("r1", "A")],
        requests: [spraying("a", { spray: spray({ stockByStation: { D2: 100 } }) })],
        nodes: [sNode("A"), sNode("D1"), sNode("D2"), eNode("p-a")],
        edges: [edge("n-A", "e-p-a", 1), edge("e-p-a", "n-D1", 0.3), edge("e-p-a", "n-D2", 0.6)],
      }),
    );
    expect(assignment(out, "a")!.reason.path).toMatchObject({
      depot_id: "D2",
      dock_station_id: "D2",
    });
  });

  it("starts the day at the depot when home is not one, and refills there between tanks", () => {
    // 60 L of mix in a 25 L tank: three tanks, two refills.
    const out = plan(
      input({
        stations: [station("A"), depot("D")],
        robots: [sprayer("r1", "A")],
        requests: [spraying("a", { spray: spray({ stockByStation: { D: 100 } }) })],
        nodes: [sNode("A"), sNode("D"), eNode("p-a")],
        edges: [edge("n-A", "n-D", 1), edge("n-D", "e-p-a", 0.5)],
      }),
    );
    const legs = legsOf(out, "r1", day(1));
    expect(brief(legs).slice(0, 2)).toEqual(["transit@D 07:00-07:20", "refill@D 07:20-07:35"]);
    const refills = legs.filter((l) => l.kind === "refill" && l.requestId === "a");
    expect(refills).toHaveLength(3);
    expect(refills.every((l) => l.stationId === "D")).toBe(true);
  });

  it("is no_depot when no depot can be reached from the parcel on one order", () => {
    const out = plan(
      input({
        stations: [depot("A"), station("B")],
        robots: [sprayer("r1", "B")],
        requests: [spraying("a", { spray: spray({ stockByStation: { A: 100 } }) })],
        nodes: [sNode("A"), sNode("B"), eNode("p-a"), jNode("j")],
        // The depot is 5 km away (beyond one order); B is near.
        edges: [edge("n-B", "e-p-a", 0.5), edge("e-p-a", "j", 2.5), edge("j", "n-A", 2.5)],
      }),
    );
    expect(out.assignments).toEqual([]);
    expect(codes(out)).toEqual(["no_depot"]);
  });

  it("takes the nearest depot when no depot has the product yet, and does not commit", () => {
    const out = plan(
      input({
        mode: "nightly",
        stations: [station("A"), depot("D1"), depot("D2")],
        robots: [sprayer("r1", "A")],
        requests: [spraying("a")],
        nodes: [sNode("A"), sNode("D1"), sNode("D2"), eNode("p-a")],
        edges: [edge("n-A", "e-p-a", 1), edge("e-p-a", "n-D1", 0.3), edge("e-p-a", "n-D2", 0.6)],
      }),
    );
    expect(assignment(out, "a")!.reason.path).toMatchObject({ depot_id: "D1" });
    expect(out.commitRequestIds).toEqual([]);
    expect(out.warnings).toContainEqual(
      expect.objectContaining({
        code: "no_product",
        detail: expect.objectContaining({ station_id: "D1" }),
      }),
    );
  });

  it("commits only with the product at the job's depot", () => {
    const out = plan(
      input({
        mode: "nightly",
        stations: [station("A"), depot("D")],
        robots: [sprayer("r1", "A")],
        requests: [spraying("a", { spray: spray({ stockByStation: { D: 100 } }) })],
        nodes: [sNode("A"), sNode("D"), eNode("p-a")],
        edges: [edge("n-A", "n-D", 1), edge("n-D", "e-p-a", 0.5)],
      }),
    );
    expect(out.commitRequestIds).toEqual(["a"]);
  });
});

describe("planner-v3: fixed rental windows", () => {
  it("keeps the owner's window and lays the day's other job around it, from home", () => {
    const CARRIER = "att-carrier";
    const big = { ...SPEC, batteryWorkMin: 600 };
    const rent = request("r", {
      workMode: "hourly_rental",
      capabilities: [cap({ attachmentModelId: CARRIER })],
      rental: { start: at(day(1), "08:00"), end: at(day(1), "10:00") },
      earliest: day(1),
      deadline: day(1),
    });
    const job = request("m", {
      capabilities: [cap({ attachmentModelId: CARRIER })],
      deadline: day(1),
    });
    const out = plan(
      input({
        stations: [station("A")],
        robots: [robot("r1", "A", { spec: big, attachmentModelId: CARRIER })],
        requests: [rent, job],
        nodes: [sNode("A"), eNode("p-r"), eNode("p-m")],
        edges: [edge("n-A", "e-p-r", 1), edge("n-A", "e-p-m", 0.5)],
      }),
    );
    expect(codes(out)).toEqual([]);
    // The rental: out 20 minutes before its way (RENTAL_EARLY), back after.
    const r = assignment(out, "r")!;
    expect(local(r.slots![0].start)).toBe("07:20");
    expect(local(r.slots![0].end)).toBe("10:20");
    // The 60-minute job does not fit before 07:20: after the window.
    const m = assignment(out, "m")!;
    expect(m).toMatchObject({ startDay: day(1), robotId: "r1" });
    expect(Date.parse(m.slots![0].start)).toBeGreaterThanOrEqual(Date.parse(r.slots![0].end));
    const legs = brief(legsOf(out, "r1", day(1)));
    expect(legs.slice(0, 3)).toEqual([
      "transit 07:20-07:40",
      "work 07:40-10:00",
      "transit@A 10:00-10:20",
    ]);
  });
});

describe("planner-v3: intraday replan (§6.3.1)", () => {
  it("starts today from the anchor: the dispatched chain's end node and time", () => {
    const out = plan(
      input({
        now: NOW,
        nightlyDone: true,
        stations: [station("A")],
        robots: [
          robot("r1", "A", {
            anchor: { nodeId: "e-p-x", at: at(TODAY, "10:00"), batteryMin: 120 },
          }),
        ],
        requests: [request("a", { earliest: TODAY, status: "scheduled", scheduledDate: TODAY })],
        nodes: [sNode("A"), eNode("p-a"), eNode("p-x")],
        edges: [edge("n-A", "e-p-a", 1), edge("e-p-x", "e-p-a", 0.5)],
        assignments: [
          {
            id: "as-a",
            requestId: "a",
            robotId: "r1",
            startDay: TODAY,
            dayCount: 1,
            slots: null,
            seq: null,
            status: "committed",
            locked: true,
            missionId: null,
          },
        ],
      }),
    );
    const legs = legsOf(out, "r1", TODAY);
    expect(legs[0]).toMatchObject({ kind: "transit", fromNode: "e-p-x", toNode: "e-p-a" });
    expect(local(legs[0].start)).toBe("10:00");
    expect(local(assignment(out, "a")!.slots![0].start)).toBe("10:00");
  });
});

describe("planner-v3: late into a committed slot", () => {
  // Found by the fleet sim with night mowing (07:00-24:00): the robot reached
  // the parcel half an hour into its committed slot, whose length (from an
  // older plan, with charging) no longer fit before midnight from now; the
  // job was never sent, its frozen hours kept the robot at the parcel's
  // entry, and its walk home ran past midnight.
  it("lays a late job out again from now and sends it when it still fits", () => {
    const out = plan(
      input({
        now: at(TODAY, "21:20"),
        workEndHour: 24,
        nightlyDone: true,
        stations: [station("A")],
        robots: [
          robot("r1", "A", {
            anchor: { nodeId: "e-p-a", at: at(TODAY, "21:07"), batteryMin: 110 },
          }),
        ],
        requests: [request("a", { earliest: TODAY, status: "scheduled", scheduledDate: TODAY })],
        nodes: [sNode("A"), eNode("p-a")],
        edges: [edge("n-A", "e-p-a", 0.3)],
        assignments: [
          {
            id: "as-a",
            requestId: "a",
            robotId: "r1",
            startDay: TODAY,
            dayCount: 1,
            slots: [{ day: TODAY, start: at(TODAY, "20:49"), end: at(TODAY, "23:43") }],
            seq: 1,
            status: "committed",
            locked: false,
            missionId: null,
          },
        ],
      }),
    );
    expect(local(assignment(out, "a")!.slots![0].start)).toBe("21:20");
    expect(brief(legsOf(out, "r1", TODAY))).toEqual([
      "work 21:20-22:20",
      "transit@A 22:20-22:26",
      "night@A 22:26-07:00",
    ]);
    expect(out.dispatchRequestIds).toEqual(["a"]);
  });

  it("a late job that no longer fits today is laid out again over two days", () => {
    const out = plan(
      input({
        now: at(TODAY, "23:30"),
        workEndHour: 24,
        nightlyDone: true,
        stations: [station("A")],
        robots: [
          robot("r1", "A", {
            anchor: { nodeId: "e-p-a", at: at(TODAY, "23:30"), batteryMin: 110 },
          }),
        ],
        requests: [request("a", { earliest: TODAY, status: "scheduled", scheduledDate: TODAY })],
        nodes: [sNode("A"), eNode("p-a")],
        edges: [edge("n-A", "e-p-a", 0.3)],
        assignments: [
          {
            id: "as-a",
            requestId: "a",
            robotId: "r1",
            startDay: TODAY,
            dayCount: 1,
            slots: [{ day: TODAY, start: at(TODAY, "20:49"), end: at(TODAY, "23:43") }],
            seq: 1,
            status: "committed",
            locked: false,
            missionId: null,
          },
        ],
      }),
    );
    // Not the frozen 20:49-23:43 hours (they would hold the robot at the
    // parcel): from now, the rest tomorrow, docked at A by the planned
    // day's end (23:50, one planner run before midnight).
    const a = assignment(out, "a")!;
    expect(a.dayCount).toBe(2);
    expect(local(a.slots![0].start)).toBe("23:30");
    expect(brief(legsOf(out, "r1", TODAY))).toEqual(["work 23:30-23:44", "night@A 23:44-07:00"]);
  });
});

describe("planner-v3: the walk to a kept job on a low battery", () => {
  // Found by the fleet sim with night mowing: the robot walked straight to
  // its committed job on 79 minutes, arrived with 23, the nearest station 41
  // minutes away; the job was then laid out elsewhere and the robot stayed
  // at the parcel for three days. It charges on the way, as for a new job.
  it("charges on the way so that it can reach its dock station from the entry", () => {
    const out = plan(
      input({
        now: at(TODAY, "09:00"),
        nightlyDone: true,
        stations: [station("A")],
        robots: [
          robot("r1", "A", {
            anchor: { nodeId: "e-p-x", at: at(TODAY, "09:00"), batteryMin: 30 },
          }),
        ],
        requests: [request("a", { earliest: TODAY, status: "scheduled", scheduledDate: TODAY })],
        nodes: [sNode("A"), eNode("p-a"), eNode("p-x")],
        edges: [edge("e-p-x", "n-A", 0.3), edge("n-A", "e-p-a", 1.5), edge("e-p-x", "e-p-a", 1.2)],
        assignments: [
          {
            id: "as-a",
            requestId: "a",
            robotId: "r1",
            startDay: TODAY,
            dayCount: 1,
            slots: [{ day: TODAY, start: at(TODAY, "09:30"), end: at(TODAY, "14:00") }],
            seq: 1,
            status: "committed",
            locked: false,
            missionId: null,
          },
        ],
      }),
    );
    const legs = brief(legsOf(out, "r1", TODAY));
    expect(legs[0]).toMatch(/^transit@A 09:30/);
    expect(legs[1]).toMatch(/^charge@A /);
  });
});

describe("planner-v3: robots off the network", () => {
  it("plans a robot without state.transit home-centred (robot_no_transit)", () => {
    const out = plan(
      input({
        stations: [station("A")],
        robots: [robot("r1", "A", { transit: false })],
        requests: [request("a")],
        nodes: [sNode("A")],
      }),
    );
    expect(codes(out)).toEqual(["robot_no_transit"]);
    // As the crow flies within range_km (planner-v2), legs none.
    expect(assignment(out, "a")).toMatchObject({ robotId: "r1", startDay: day(1) });
    expect(out.legs).toEqual([]);
  });

  it("leaves a robot whose transit failed off the plan until it docks", () => {
    const out = plan(
      input({
        stations: [station("A"), station("B")],
        robots: [
          robot("r1", "A", {
            transitFailed: true,
            relocation: {
              id: "rel-1",
              fromStationId: "A",
              toStationId: "B",
              mode: "self",
              status: "in_progress",
              plannedDay: TODAY,
              proposedAt: "2027-05-08T19:00:00Z",
            },
          }),
        ],
        requests: [request("a")],
        nodes: [sNode("A"), sNode("B"), eNode("p-a")],
        edges: [edge("n-A", "e-p-a", 1)],
      }),
    );
    expect(out.assignments).toEqual([]);
    expect(codes(out)).toEqual(["transit_failed", "relocation_failed", "no_capable_robot"]);
  });

  it("does not dock at a station without a heading (station_no_heading)", () => {
    const out = plan(
      input({
        stations: [station("A"), station("B", { hasHeading: false })],
        robots: [robot("r1", "A")],
        requests: [request("a")],
        nodes: [sNode("A"), sNode("B"), eNode("p-a")],
        edges: [edge("n-A", "n-B", 2), edge("n-B", "e-p-a", 2)],
      }),
    );
    // B is passed through, not charged at: the way is too long.
    expect(codes(out)).toEqual(["station_no_heading", "no_path"]);
  });
});

const record = (over: Partial<RelocationRecord>): RelocationRecord => ({
  id: "rel-x",
  robotId: "a1",
  fromStationId: "A",
  toStationId: "S",
  status: "rejected",
  mode: "self",
  proposedAt: "2027-05-01T19:00:00Z",
  decidedAt: "2027-05-02T08:00:00Z",
  completedAt: null,
  ...over,
});

// Group A (two robots) and group S (one robot, s1), in a short working day
// (07:00-09:00). S's parcels hang off a junction J 0.5 km from S and
// 4.5 km from A: A's robots reach them only by charging at S (100 + 75 +
// 12 minutes), after the day is over, while the walk A -> S (100 minutes)
// fits a relocation day. s1 cannot keep up: twelve 60-minute jobs due in
// two days.
function relocationScene(over: {
  jobs?: number;
  deadline?: number;
  busyA?: boolean;
  open?: RelocationRecord[];
  history?: RelocationRecord[];
  noPath?: boolean;
  now?: string;
  earliest?: number;
  weather?: DayVerdict;
  robots?: Robot[];
  stations?: Station[];
  // S's parcels on a spur K 0.5 km from J, with a station X where no robot
  // lives 0.05 km from K (nearer to them than S).
  nearX?: boolean;
}) {
  const n = over.jobs ?? 12;
  const reqs = Array.from({ length: n }, (_, i) =>
    request(`s${String(i).padStart(2, "0")}`, {
      deadline: day(over.deadline ?? 2),
      ...(over.earliest !== undefined ? { earliest: day(over.earliest) } : {}),
    }),
  );
  const aJobs = over.busyA
    ? Array.from({ length: 12 }, (_, i) => request(`a${String(i).padStart(2, "0")}`))
    : [];
  const all = [...reqs, ...aJobs];
  const verdicts = over.weather
    ? Object.fromEntries(
        all.map((r) => [
          r.parcelId,
          Object.fromEntries(Array.from({ length: 15 }, (_, i) => [day(i), over.weather!])),
        ]),
      )
    : undefined;
  return input({
    mode: "nightly",
    now: over.now ?? NIGHT,
    workEndHour: 9,
    stations: over.stations ?? [
      station("A", { chargeSlots: 3 }),
      station("S", { chargeSlots: 3 }),
      ...(over.nearX ? [station("X")] : []),
    ],
    robots: over.robots ?? [robot("a1", "A"), robot("a2", "A"), robot("s1", "S")],
    requests: all,
    ...(verdicts ? { verdicts } : {}),
    nodes: [
      sNode("A"),
      sNode("S"),
      jNode("J"),
      ...(over.nearX ? [jNode("K"), sNode("X")] : []),
      ...all.map((r) => eNode(r.parcelId)),
    ],
    edges: [
      ...(over.noPath ? [] : [edge("n-A", "J", 4.5)]),
      ...(over.nearX ? [edge("J", "K", 0.5), edge("K", "n-X", 0.05)] : []),
      edge("J", "n-S", 0.5),
      ...reqs.map((r) =>
        over.nearX ? edge("K", r.entryNodeId!, 0.05) : edge("J", r.entryNodeId!, 0.1),
      ),
      ...aJobs.map((r) => edge("n-A", r.entryNodeId!, 0.2)),
    ],
    openRelocations: over.open ?? [],
    relocationHistory: over.history ?? [],
  });
}

describe("planner-v3: relocation (§6.5)", () => {
  it("proposes the emptiest robot of another group when unmet work reaches 480 minutes", () => {
    const out = plan(relocationScene({}));
    // A's robots cannot reach S's parcels and work in a day: idle.
    expect(out.assignments.every((a) => a.robotId === "s1")).toBe(true);
    expect(out.relocationProposals).toHaveLength(1);
    const [p] = out.relocationProposals!;
    expect(p).toMatchObject({ robotId: "a1", fromStationId: "A", toStationId: "S" });
    expect(p.reason).toMatchObject({
      utilization_source: 0,
      robot_utilization: 0,
      services: ["mowing"],
      path_km: 5,
      charge_stops: 0,
    });
    expect(p.reason.u_min_target as number).toBeGreaterThanOrEqual(480);
    expect(codes(out)).toContain("relocation_proposed");
  });

  it("proposes nothing below 480 minutes of unmet work, from 480 on", () => {
    const missed = (out: PlannerOutput) =>
      out.warnings.filter((w) => w.code === "deadline_missed" || w.code === "capacity").length;
    const below = plan(relocationScene({ jobs: 9 }));
    expect(missed(below) * 60).toBeLessThan(480);
    expect(below.relocationProposals).toEqual([]);
    const at480 = plan(relocationScene({ jobs: 10 }));
    expect(missed(at480) * 60).toBe(480);
    expect(at480.relocationProposals![0].reason.u_min_target).toBe(480);
  });

  it("proposes nothing when the other group's robots are 25% busy or more", () => {
    const out = plan(relocationScene({ busyA: true }));
    expect(out.relocationProposals).toEqual([]);
  });

  it("proposes nothing without a way between the homes", () => {
    const out = plan(relocationScene({ noPath: true }));
    expect(out.relocationProposals).toEqual([]);
  });

  it("only in the nightly run", () => {
    const out = plan({ ...relocationScene({}), mode: "event" });
    expect(out.relocationProposals).toEqual([]);
  });

  it("skips robots with an open relocation, that moved in the last 7 days, or rejected for 7 days", () => {
    const open = plan(relocationScene({ open: [record({ status: "approved", robotId: "a1" })] }));
    expect(open.relocationProposals!.map((p) => p.robotId)).toEqual(["a2"]);
    const moved = plan(
      relocationScene({
        history: [record({ status: "done", completedAt: "2027-05-06T10:00:00Z" })],
      }),
    );
    expect(moved.relocationProposals!.map((p) => p.robotId)).toEqual(["a2"]);
    const rejected = plan(
      relocationScene({ history: [record({ decidedAt: "2027-05-05T08:00:00Z" })] }),
    );
    expect(rejected.relocationProposals!.map((p) => p.robotId)).toEqual(["a2"]);
    // Rejected eight days ago: proposed again.
    const old = plan(relocationScene({ history: [record({ decidedAt: "2027-05-02T08:00:00Z" })] }));
    expect(old.relocationProposals!.map((p) => p.robotId)).toEqual(["a1"]);
  });

  it("writes at most one proposal per group a night", () => {
    const out = plan(relocationScene({ jobs: 30, deadline: 3 }));
    expect(out.relocationProposals).toHaveLength(1);
  });

  it("expires proposals older than two days (they no longer hold the robot)", () => {
    const stale = record({ id: "rel-old", status: "proposed", proposedAt: "2027-05-08T18:00:00Z" });
    const fresh = record({ id: "rel-new", status: "proposed", proposedAt: "2027-05-09T20:00:00Z" });
    const a = plan(relocationScene({ open: [stale] }));
    expect(a.expireRelocationIds).toEqual(["rel-old"]);
    expect(a.relocationProposals!.map((p) => p.robotId)).toEqual(["a1"]);
    const b = plan(relocationScene({ open: [fresh] }));
    expect(b.expireRelocationIds).toEqual([]);
    expect(b.relocationProposals!.map((p) => p.robotId)).toEqual(["a2"]);
  });

  it("an event run leaves a new relocation day to the nightly run (fleet sim)", () => {
    // An event run keeps a1's proposals (s on day 1): they would push the
    // walk past them, and that day would hold. No day until the nightly
    // run, which places the proposals again (s on day 2).
    const rel = {
      id: "rel-3",
      fromStationId: "A",
      toStationId: "S",
      mode: "self" as const,
      status: "approved" as const,
      plannedDay: null,
      proposedAt: "2027-05-09T20:00:00Z",
    };
    const scene = input({
      stations: [station("A"), station("S")],
      robots: [robot("a1", "A", { relocation: rel })],
      requests: [request("s", { areaM2: 600 })],
      nodes: [sNode("A"), sNode("S"), jNode("mid"), eNode("p-s")],
      edges: [edge("n-A", "mid", 1.5), edge("mid", "n-S", 1.5), edge("n-S", "e-p-s", 0.2)],
      assignments: [
        {
          id: "as-s",
          requestId: "s",
          robotId: "a1",
          startDay: day(1),
          dayCount: 1,
          slots: [{ day: day(1), start: at(day(1), "08:00"), end: at(day(1), "09:30") }],
          seq: 1,
          status: "proposed",
          locked: false,
          missionId: null,
        },
      ],
    });
    const out = plan(scene);
    expect(out.relocationDays).toEqual([]);
    expect(codes(out)).not.toContain("capacity");
    const night = plan({ ...scene, now: NIGHT, mode: "nightly" });
    expect(night.relocationDays).toEqual([
      { relocationId: "rel-3", robotId: "a1", day: day(1), fromStationId: "A", toStationId: "S" },
    ]);
    expect(assignment(night, "s")!.startDay).toBe(day(2));
    // The next event run keeps that day as it is (its proposals would move it).
    const kept = { ...rel, plannedDay: day(1) };
    const next = plan({
      ...scene,
      robots: [robot("a1", "A", { relocation: kept })],
      openRelocations: [{ ...kept, robotId: "a1", decidedAt: null, completedAt: null }],
      assignments: scene.assignments.map((a) => ({
        ...a,
        startDay: day(2),
        slots: [{ day: day(2), start: at(day(2), "08:00"), end: at(day(2), "09:30") }],
      })),
    });
    expect(next.relocationDays).toEqual([
      { relocationId: "rel-3", robotId: "a1", day: day(1), fromStationId: "A", toStationId: "S" },
    ]);
    // Work on that day after all (ops locked s there): no walk, told; the
    // next nightly run chooses a new day.
    const locked = plan({
      ...scene,
      robots: [robot("a1", "A", { relocation: kept })],
      openRelocations: [{ ...kept, robotId: "a1", decidedAt: null, completedAt: null }],
      assignments: scene.assignments.map((a) => ({ ...a, locked: true })),
    });
    expect(locked.relocationDays).toEqual([]);
    expect(locked.warnings).toContainEqual({
      code: "capacity",
      requestId: null,
      robotId: "a1",
      detail: { why: "no_relocation_day", relocation_id: "rel-3", day: day(1) },
    });
  });

  it("moves a robot only when its new home has a place for it on the days after (fleet sim)", () => {
    // S has two places: s1 lives there, and r2's kept job over days 2 and 3
    // charges there all day. a1 could walk on day 1 (the night there is
    // free), but then S would be over its places on days 2 and 3; on day 3 it
    // would arrive while r2 still charges there: it walks on day 4 (the
    // nightly run checks it; an event run keeps proposals, placed again then).
    const rel = {
      id: "rel-2",
      fromStationId: "A",
      toStationId: "S",
      mode: "self" as const,
      status: "approved" as const,
      plannedDay: null,
      proposedAt: "2027-05-09T20:00:00Z",
    };
    const k = request("k", {
      areaM2: 9000,
      status: "scheduled",
      scheduledDate: day(2),
      earliest: day(2),
    });
    const out = plan(
      input({
        now: NIGHT,
        mode: "nightly",
        stations: [station("A", { chargeSlots: 4 }), station("S")],
        robots: [
          robot("a1", "A", { relocation: rel }),
          robot("s1", "S", { modelId: OTHER }),
          robot("r2", "A"),
        ],
        requests: [k],
        nodes: [sNode("A"), sNode("S"), eNode("p-k")],
        edges: [edge("n-A", "n-S", 1), edge("n-S", "e-p-k", 0.2)],
        assignments: [
          {
            id: "as-k",
            requestId: "k",
            robotId: "r2",
            startDay: day(2),
            dayCount: 2,
            slots: [
              { day: day(2), start: at(day(2), "07:00"), end: at(day(2), "18:30") },
              { day: day(3), start: at(day(3), "07:00"), end: at(day(3), "18:00") },
            ],
            seq: 1,
            status: "committed",
            locked: false,
            missionId: null,
          },
        ],
      }),
    );
    expect(assignment(out, "k")!.reason.path).toMatchObject({ dock_station_id: "S" });
    expect(out.relocationDays).toEqual([
      { relocationId: "rel-2", robotId: "a1", day: day(4), fromStationId: "A", toStationId: "S" },
    ]);
  });

  it("walks an approved relocation on the robot's first free day, then plans from the new home", () => {
    const rel = {
      id: "rel-1",
      fromStationId: "A",
      toStationId: "S",
      mode: "self" as const,
      status: "approved" as const,
      plannedDay: null,
      proposedAt: "2027-05-09T20:00:00Z",
    };
    const out = plan(
      input({
        now: NIGHT,
        mode: "nightly",
        stations: [station("A"), station("S")],
        robots: [robot("a1", "A", { relocation: rel })],
        // Near S only: 3 km from A (too far there and back with a dock).
        requests: [request("s", { areaM2: 600 })],
        nodes: [sNode("A"), sNode("S"), jNode("mid"), eNode("p-s")],
        edges: [edge("n-A", "mid", 1.5), edge("mid", "n-S", 1.5), edge("n-S", "e-p-s", 0.2)],
      }),
    );
    expect(out.relocationDays).toEqual([
      { relocationId: "rel-1", robotId: "a1", day: day(1), fromStationId: "A", toStationId: "S" },
    ]);
    const walk = legsOf(out, "a1", day(1));
    expect(walk.every((l) => l.kind !== "work")).toBe(true);
    expect(walk.filter((l) => l.kind === "transit").every((l) => l.relocationId === "rel-1")).toBe(
      true,
    );
    expect(walk[walk.length - 1]).toMatchObject({
      kind: "night",
      stationId: "S",
      relocationId: "rel-1",
    });
    // The job goes to the day after, from S.
    const a = assignment(out, "s")!;
    expect(a.startDay).toBe(day(2));
    expect(legsOf(out, "a1", day(2))[0]).toMatchObject({ fromNode: "n-S" });
    expect(a.reason.path).toMatchObject({ night_station_id: "S" });
  });

  it("warns no_path for an approved relocation the network cannot walk", () => {
    const out = plan(
      input({
        stations: [station("A"), station("S")],
        robots: [
          robot("a1", "A", {
            relocation: {
              id: "rel-1",
              fromStationId: "A",
              toStationId: "S",
              mode: "self",
              status: "approved",
              plannedDay: null,
              proposedAt: "2027-05-09T20:00:00Z",
            },
          }),
        ],
        nodes: [sNode("A"), sNode("S")],
      }),
    );
    expect(out.relocationDays).toEqual([]);
    expect(out.warnings).toEqual([
      {
        code: "no_path",
        requestId: null,
        robotId: "a1",
        detail: { why: "relocation_unreachable", relocation_id: "rel-1" },
      },
    ]);
  });

  it("keeps an approved relocation on its day when that day has come (B2: it starts then)", () => {
    const out = plan(
      input({
        stations: [station("A"), station("S")],
        robots: [
          robot("a1", "A", {
            relocation: {
              id: "rel-1",
              fromStationId: null,
              toStationId: "S",
              mode: "self",
              status: "approved",
              plannedDay: TODAY,
              proposedAt: "2027-05-08T20:00:00Z",
            },
          }),
        ],
        nodes: [sNode("A"), sNode("S")],
        edges: [edge("n-A", "n-S", 1.5)],
      }),
    );
    expect(out.relocationDays).toMatchObject([
      { relocationId: "rel-1", day: TODAY, fromStationId: null },
    ]);
    const today = legsOf(out, "a1", TODAY);
    expect(today[0]).toMatchObject({ kind: "transit", relocationId: "rel-1" });
    expect(today[today.length - 1]).toMatchObject({ kind: "night", stationId: "S" });
  });

  it("walks a relocation in progress today from where the robot is, and lives at the target after", () => {
    const out = plan(
      input({
        stations: [station("A"), station("S")],
        robots: [
          robot("a1", "A", {
            currentStationId: "A",
            anchor: { nodeId: "mid", at: at(TODAY, "09:00"), batteryMin: 100 },
            relocation: {
              id: "rel-1",
              fromStationId: "A",
              toStationId: "S",
              mode: "self",
              status: "in_progress",
              plannedDay: TODAY,
              proposedAt: "2027-05-08T20:00:00Z",
            },
          }),
        ],
        requests: [request("s")],
        nodes: [sNode("A"), sNode("S"), jNode("mid"), eNode("p-s")],
        edges: [edge("n-A", "mid", 1.5), edge("mid", "n-S", 1.5), edge("n-S", "e-p-s", 0.2)],
      }),
    );
    const today = legsOf(out, "a1", TODAY);
    expect(today[0]).toMatchObject({ kind: "transit", fromNode: "mid", relocationId: "rel-1" });
    expect(local(today[0].start)).toBe("09:00");
    expect(today[today.length - 1]).toMatchObject({ kind: "night", stationId: "S" });
    expect(out.relocationDays).toEqual([]);
    expect(assignment(out, "s")!.reason.path).toMatchObject({ night_station_id: "S", km: 0.2 });
  });

  it("does not put a relocation on a day with kept work", () => {
    const rel = {
      id: "rel-1",
      fromStationId: "A",
      toStationId: "S",
      mode: "self" as const,
      status: "approved" as const,
      plannedDay: null,
      proposedAt: "2027-05-09T20:00:00Z",
    };
    const out = plan(
      input({
        now: NIGHT,
        mode: "nightly",
        stations: [station("A"), station("S")],
        robots: [robot("a1", "A", { relocation: rel })],
        requests: [request("k", { status: "scheduled", scheduledDate: day(1) })],
        nodes: [sNode("A"), sNode("S"), eNode("p-k")],
        edges: [edge("n-A", "n-S", 2), edge("n-A", "e-p-k", 0.5)],
        assignments: [
          {
            id: "as-k",
            requestId: "k",
            robotId: "a1",
            startDay: day(1),
            dayCount: 1,
            slots: null,
            seq: null,
            status: "committed",
            locked: false,
            missionId: null,
          },
        ],
      }),
    );
    expect(out.relocationDays!.map((d) => d.day)).toEqual([day(2)]);
  });
});

// Scenarios from the independent review of package B1 (PR #244).
describe("planner-v3: review scenarios", () => {
  const span = (d: string, from: string, to: string) => ({
    day: d,
    start: at(d, from),
    end: at(d, to),
  });
  const kept = (
    requestId: string,
    robotId: string,
    slots: { day: string; start: string; end: string }[],
    status: "committed" | "dispatched",
  ) => ({
    id: `as-${requestId}`,
    requestId,
    robotId,
    startDay: slots[0].day,
    dayCount: slots.length,
    slots,
    seq: 1,
    status,
    locked: false,
    missionId: status === "dispatched" ? `m-${requestId}` : null,
  });
  const running = (requestId: string) => ({
    missionId: `m-${requestId}`,
    requestId,
    status: "running" as const,
    pausedBy: null,
  });

  it("1. a dispatched job over days follows its slots: works to the end, sleeps at its dock, resumes there", () => {
    const out = plan(
      input({
        stations: [station("H1"), station("S")],
        robots: [
          robot("r1", "H1", {
            openMission: running("a"),
            anchor: { nodeId: "e-p-a", at: at(TODAY, "08:00") },
          }),
        ],
        requests: [request("a", { status: "scheduled", scheduledDate: TODAY, earliest: TODAY })],
        nodes: [sNode("H1"), sNode("S"), eNode("p-a")],
        edges: [edge("n-H1", "e-p-a", 2.2), edge("e-p-a", "n-S", 0.2)],
        assignments: [
          kept(
            "a",
            "r1",
            [span(TODAY, "07:00", "18:30"), span(day(1), "07:00", "12:00")],
            "dispatched",
          ),
        ],
      }),
    );
    expectNoOverlap(out);
    const today = legsOf(out, "r1", TODAY);
    expect(brief(today)).toEqual(["work 08:00-18:30", "night@S 18:30-07:00"]);
    // The evening return is the order's own (order.dock): request and route.
    expect(today[1]).toMatchObject({ requestId: "a", fromNode: "e-p-a", toNode: "n-S" });
    const next = legsOf(out, "r1", day(1));
    expect(next[0]).toMatchObject({ kind: "work", requestId: "a", fromNode: "n-S" });
    expect(local(next[0].start)).toBe("07:00");
    const work = next.filter((l) => l.kind === "work");
    expect(local(work[work.length - 1].end)).toBe("12:00");
    expect(next[next.length - 1]).toMatchObject({ kind: "night", stationId: "H1" });
    expect(assignment(out, "a")!.reason.path).toMatchObject({
      dock_station_id: "S",
      night_station_id: "H1",
    });
  });

  it("2a. a kept job over days does not sleep at a full station", () => {
    // r2 lives at S (one place); the job's nearest dock station is S.
    const out = plan(
      input({
        stations: [station("H"), station("S", { chargeSlots: 1 })],
        robots: [robot("r1", "H"), robot("r2", "S", { modelId: OTHER })],
        requests: [request("a", { status: "scheduled", scheduledDate: day(1) })],
        nodes: [sNode("H"), sNode("S"), eNode("p-a")],
        edges: [edge("n-H", "e-p-a", 1), edge("e-p-a", "n-S", 0.2)],
        assignments: [
          kept(
            "a",
            "r1",
            [span(day(1), "07:00", "18:00"), span(day(2), "07:00", "10:00")],
            "committed",
          ),
        ],
      }),
    );
    const first = legsOf(out, "r1", day(1));
    expect(first[first.length - 1]).toMatchObject({ kind: "night", stationId: "H" });
    expect(codes(out)).not.toContain("capacity");
  });

  it("2a. with no station free for its nights it warns no_berth and sleeps at home", () => {
    const out = plan(
      input({
        stations: [station("H"), station("S", { chargeSlots: 1 })],
        robots: [robot("r1", "H"), robot("r2", "S", { modelId: OTHER })],
        requests: [request("a", { status: "scheduled", scheduledDate: day(1) })],
        nodes: [sNode("H"), sNode("S"), eNode("p-a"), jNode("j")],
        // Home is beyond one order (5 km): S is the only dock station.
        edges: [edge("n-H", "j", 2.5), edge("j", "e-p-a", 2.5), edge("e-p-a", "n-S", 0.2)],
        assignments: [
          kept(
            "a",
            "r1",
            [span(day(1), "07:00", "18:00"), span(day(2), "07:00", "10:00")],
            "committed",
          ),
        ],
      }),
    );
    expect(out.warnings).toContainEqual(
      expect.objectContaining({ code: "no_berth", requestId: "a", robotId: "r1" }),
    );
    const first = legsOf(out, "r1", day(1));
    expect(first[first.length - 1]).toMatchObject({ kind: "night", stationId: "H" });
    expect(peakDocked(out, "S", day(1))).toBeLessThanOrEqual(1);
    // S is also the only station its dock trips can reach, and r2 lives
    // there: the kept job holds S over its work all the same (fleet sim,
    // package D), and ops is told the station is over its places.
    expect(out.warnings).toContainEqual({
      code: "capacity",
      requestId: null,
      robotId: null,
      detail: { why: "charge_slots_exceeded", station_id: "S", day: day(1), docked: 2 },
    });
  });

  it("2b. a relocation day does not charge at a full station: no day, warned", () => {
    const small = { ...SPEC, batteryWorkMin: 60 };
    const rel = {
      id: "rel-1",
      fromStationId: "A",
      toStationId: "T",
      mode: "self" as const,
      status: "approved" as const,
      plannedDay: null,
      proposedAt: "2027-05-09T20:00:00Z",
    };
    const scene = (mSlots: number) =>
      input({
        now: NIGHT,
        mode: "nightly",
        stations: [station("A"), station("M", { chargeSlots: mSlots }), station("T")],
        robots: [
          robot("a1", "A", { spec: small, relocation: rel }),
          robot("m1", "M", { modelId: OTHER }),
        ],
        nodes: [sNode("A"), sNode("M"), sNode("T")],
        edges: [edge("n-A", "n-M", 1.8), edge("n-M", "n-T", 1.8)],
      });
    const full = plan(scene(1));
    expect(full.relocationDays).toEqual([]);
    expect(full.warnings).toContainEqual(
      expect.objectContaining({
        code: "capacity",
        robotId: "a1",
        detail: { why: "no_relocation_day", relocation_id: "rel-1" },
      }),
    );
    expect(full.legs!.filter((l) => l.stationId === "M" && l.robotId === "a1")).toEqual([]);
    const room = plan(scene(2));
    expect(room.relocationDays!.map((d) => d.day)).toEqual([day(1)]);
    expect(brief(legsOf(room, "a1", day(1)))).toContain("charge@M 07:36-08:30");
  });

  it("2b. a relocation day that does not fit the working hours gets no day", () => {
    const small = { ...SPEC, batteryWorkMin: 60 };
    const out = plan(
      input({
        now: NIGHT,
        mode: "nightly",
        workEndHour: 9,
        stations: [station("A"), station("M"), station("T")],
        robots: [
          robot("a1", "A", {
            spec: small,
            relocation: {
              id: "rel-1",
              fromStationId: "A",
              toStationId: "T",
              mode: "self",
              status: "approved",
              plannedDay: null,
              proposedAt: "2027-05-09T20:00:00Z",
            },
          }),
        ],
        nodes: [sNode("A"), sNode("M"), sNode("T")],
        // 36 + 54 (charge) + 36 minutes: past 09:00.
        edges: [edge("n-A", "n-M", 1.8), edge("n-M", "n-T", 1.8)],
      }),
    );
    expect(out.relocationDays).toEqual([]);
    expect(codes(out)).toContain("capacity");
  });

  it("2c. a default day walking home does not charge at a full station", () => {
    // r1 starts today at B (it slept there) and must charge at M (one
    // place, m1 lives there) to get home: it stays at B, warned none.
    const small = { ...SPEC, batteryWorkMin: 60 };
    const out = plan(
      input({
        stations: [station("H"), station("M", { chargeSlots: 1 }), station("B")],
        robots: [
          robot("r1", "H", { spec: small, currentStationId: "B" }),
          robot("m1", "M", { modelId: OTHER }),
        ],
        nodes: [sNode("H"), sNode("M"), sNode("B")],
        edges: [edge("n-B", "n-M", 1.8), edge("n-M", "n-H", 1.8)],
      }),
    );
    expect(out.legs!.filter((l) => l.stationId === "M")).toEqual([]);
    expect(codes(out)).not.toContain("capacity");
  });

  it("3. a job does not make a fixed rental late: the window rule uses the battery-aware way home", () => {
    const CARRIER = "att-carrier";
    const rent = request("r", {
      workMode: "hourly_rental",
      capabilities: [cap({ attachmentModelId: CARRIER })],
      rental: { start: at(day(1), "10:00"), end: at(day(1), "11:00") },
      earliest: day(1),
      deadline: day(1),
    });
    const job = request("m", {
      capabilities: [cap({ attachmentModelId: CARRIER })],
      deadline: day(1),
    });
    const out = plan(
      input({
        stations: [station("A"), station("D")],
        robots: [robot("r1", "A", { attachmentModelId: CARRIER })],
        requests: [rent, job],
        nodes: [sNode("A"), sNode("D"), eNode("p-r"), eNode("p-m")],
        edges: [edge("n-A", "e-p-r", 1), edge("n-A", "e-p-m", 1.5), edge("e-p-m", "n-D", 0.2)],
      }),
    );
    expectNoOverlap(out);
    const r = assignment(out, "r")!;
    const legs = legsOf(out, "r1", day(1));
    const way = legs.find((l) => l.kind === "transit" && l.toNode === "e-p-r")!;
    // The slot is the legs: out at 09:20, at the parcel 09:40.
    expect(local(r.slots![0].start)).toBe("09:20");
    expect(way.start).toBe(r.slots![0].start);
    const work = legs.find((l) => l.kind === "work" && l.requestId === "r")!;
    expect(local(work.start)).toBe("09:40");
    // The job (it would need a charge at D to get home) goes after it.
    expect(Date.parse(assignment(out, "m")!.slots![0].start)).toBeGreaterThanOrEqual(
      Date.parse(r.slots![0].end),
    );
  });

  it("4. unmet work counts only what more robots would do: not past the horizon, not the weather", () => {
    const past = plan(relocationScene({ jobs: 10, earliest: 20 }));
    expect(past.relocationProposals).toEqual([]);
    const rain = plan(relocationScene({ jobs: 10, weather: "unsuitable" }));
    expect(rain.relocationProposals).toEqual([]);
    // The same jobs without either: proposed.
    expect(plan(relocationScene({ jobs: 10 })).relocationProposals).toHaveLength(1);
  });

  it("4. a parcel nearer to a station where no robot lives does not count for S", () => {
    const o = plan(relocationScene({ jobs: 12, nearX: true }));
    // A's robots still cannot work there; S's parcels are nearer to X.
    expect(o.assignments.every((a) => a.robotId === "s1")).toBe(true);
    expect(o.relocationProposals).toEqual([]);
  });

  it("5. a proposal being expired this run no longer holds the robot", () => {
    const stale = {
      id: "rel-old",
      fromStationId: "A",
      toStationId: "S",
      mode: "self" as const,
      status: "proposed" as const,
      plannedDay: null,
      proposedAt: "2027-05-08T18:00:00Z",
    };
    const out = plan(
      relocationScene({
        robots: [robot("a1", "A", { relocation: stale }), robot("a2", "A"), robot("s1", "S")],
        open: [
          {
            ...stale,
            robotId: "a1",
            decidedAt: null,
            completedAt: null,
          },
        ],
      }),
    );
    expect(out.expireRelocationIds).toEqual(["rel-old"]);
    expect(out.relocationProposals!.map((p) => p.robotId)).toEqual(["a1"]);
  });

  it("6. the dock station keeps its place over the whole job", () => {
    // ra's job at a has S (one place) as its dock; rb's way to b must charge
    // at S: never inside a's work.
    const out = plan(
      input({
        stations: [station("A", { chargeSlots: 3 }), station("S", { chargeSlots: 1 })],
        robots: [robot("ra", "A"), robot("rb", "A")],
        requests: [request("a"), request("b")],
        nodes: [sNode("A"), sNode("S"), eNode("p-a"), eNode("p-b")],
        edges: [edge("n-A", "e-p-a", 1), edge("e-p-a", "n-S", 0.2), edge("n-S", "e-p-b", 2)],
      }),
    );
    const a = assignment(out, "a")!;
    expect(a.reason.path).toMatchObject({ dock_station_id: "S" });
    const work = (out.legs ?? []).filter((l) => l.requestId === "a" && l.kind === "work");
    const from = Math.min(...work.map((l) => Date.parse(l.start)));
    const to = Math.max(...work.map((l) => Date.parse(l.end)));
    const others = (out.legs ?? []).filter(
      (l) =>
        l.robotId !== a.robotId &&
        l.stationId === "S" &&
        (l.kind === "charge" || l.kind === "night") &&
        l.day === a.startDay,
    );
    for (const l of others)
      expect(Date.parse(l.end) <= from || Date.parse(l.start) >= to).toBe(true);
  });

  it("7. a job dispatched by hand today without an anchor: the robot is at the parcel", () => {
    const out = plan(
      input({
        stations: [station("A")],
        robots: [robot("r1", "A", { openMission: running("a") })],
        requests: [request("a", { status: "scheduled", scheduledDate: TODAY, earliest: TODAY })],
        nodes: [sNode("A"), eNode("p-a")],
        edges: [edge("n-A", "e-p-a", 1)],
        assignments: [kept("a", "r1", [span(TODAY, "07:00", "10:00")], "dispatched")],
      }),
    );
    expect(brief(legsOf(out, "r1", TODAY))).toEqual([
      "work 08:00-10:00",
      "transit@A 10:00-10:20",
      "night@A 10:20-07:00",
    ]);
  });

  it("8. a current station the network does not dock at is warned", () => {
    const out = plan(
      input({
        stations: [station("A"), station("B", { hasHeading: false })],
        robots: [robot("r1", "A", { currentStationId: "B" })],
        nodes: [sNode("A"), sNode("B")],
        edges: [edge("n-A", "n-B", 1)],
      }),
    );
    expect(out.warnings).toContainEqual({
      code: "station_no_heading",
      requestId: null,
      robotId: "r1",
      detail: { station_id: "B", current: true },
    });
  });

  it("8. the target's places count every robot living there, home-centred ones too", () => {
    const out = plan(
      relocationScene({
        stations: [station("A", { chargeSlots: 3 }), station("S", { chargeSlots: 2 })],
        robots: [
          robot("a1", "A"),
          robot("a2", "A"),
          robot("s1", "S"),
          robot("s2", "S", { transit: false, modelId: OTHER }),
        ],
      }),
    );
    expect(out.relocationProposals).toEqual([]);
  });

  it("8. home_overbooked counts a robot at the station it is relocating to", () => {
    const out = plan(
      input({
        stations: [station("A"), station("T", { chargeSlots: 1 })],
        robots: [
          robot("a1", "A", {
            relocation: {
              id: "rel-1",
              fromStationId: "A",
              toStationId: "T",
              mode: "self",
              status: "in_progress",
              plannedDay: TODAY,
              proposedAt: "2027-05-08T20:00:00Z",
            },
          }),
          robot("t1", "T", { modelId: OTHER }),
        ],
        nodes: [sNode("A"), sNode("T")],
        edges: [edge("n-A", "n-T", 1)],
      }),
    );
    expect(out.warnings).toContainEqual(
      expect.objectContaining({
        code: "capacity",
        detail: { why: "home_overbooked", station_id: "T", robots: 2, charge_slots: 1 },
      }),
    );
  });

  // Found by the fleet sim (package D): a kept day of a job over days (the
  // robot resumes it from its night station, or is out on it) did not hold
  // its dock station, as a new job does over its work (§6.3.4), so another
  // robot's job charged there at the same time: more robots than places.
  describe("a kept job over days holds its dock station on every day", () => {
    // B (one place) is 0.2 km from both parcels and k's night station; C (two
    // places) is 0.6 km from n. r2 is out on k; n is a new job for r1.
    const network = (k: ReturnType<typeof kept>, nDay: string, r2: Partial<Robot> = {}) => {
      const n = request("n", { areaM2: 1200, earliest: nDay, deadline: nDay });
      const kReq = request("k", {
        areaM2: 9000,
        status: "scheduled",
        scheduledDate: k.startDay,
        earliest: k.startDay,
      });
      return input({
        stations: [
          station("A", { chargeSlots: 4 }),
          station("B", { chargeSlots: 1 }),
          station("C"),
        ],
        robots: [robot("r1", "A"), robot("r2", "A", r2)],
        requests: [kReq, n],
        nodes: [sNode("A"), sNode("B"), sNode("C"), eNode("p-k"), eNode("p-n")],
        edges: [
          edge("n-A", "n-B", 1),
          edge("n-B", "e-p-k", 0.2),
          edge("n-B", "e-p-n", 0.2),
          edge("e-p-n", "n-C", 0.6),
        ],
        assignments: [k],
      });
    };

    it("committed: its second day", () => {
      const k = kept(
        "k",
        "r2",
        [span(day(1), "07:00", "18:30"), span(day(2), "07:00", "18:00")],
        "committed",
      );
      const out = plan(network(k, day(2)));
      expect(assignment(out, "k")!.reason.path).toMatchObject({ dock_station_id: "B" });
      expect(assignment(out, "n")).toMatchObject({ robotId: "r1", startDay: day(2) });
      expect(assignment(out, "n")!.reason.path).toMatchObject({ dock_station_id: "C" });
    });

    it("dispatched: out on it today, resumed tomorrow", () => {
      const k = kept(
        "k",
        "r2",
        [span(TODAY, "07:00", "18:30"), span(day(1), "07:00", "18:00")],
        "dispatched",
      );
      const out = plan(
        network(k, day(1), {
          openMission: running("k"),
          anchor: { nodeId: "e-p-k", at: at(TODAY, "07:15") },
        }),
      );
      expect(assignment(out, "n")).toMatchObject({ robotId: "r1", startDay: day(1) });
      expect(assignment(out, "n")!.reason.path).toMatchObject({ dock_station_id: "C" });
    });

    it("past its planned days, still out on it: holds it today and sleeps there", () => {
      const k = kept("k", "r2", [span(day(-1), "07:00", "18:30")], "dispatched");
      const out = plan(
        network(k, TODAY, {
          openMission: running("k"),
          anchor: null,
        }),
      );
      // Today r2 works on (at the parcel) and sleeps at its dock station B in
      // the order: B (one place) is not free for anyone else today; to the
      // planned day's end (one planner run before the end of working hours).
      const r2 = legsOf(out, "r2", TODAY);
      expect(brief(r2)).toEqual(["work 08:00-18:50", "night@B 18:50-07:00"]);
      expect(r2[r2.length - 1]).toMatchObject({ requestId: "k", fromNode: "e-p-k", toNode: "n-B" });
      expect(peakDocked(out, "B", TODAY)).toBeLessThanOrEqual(1);
    });

    it("dispatched for a day, the chain anchored at the robot: holds it to its end", () => {
      // n is kept on r1 today too (committed), docking at B, one place: B
      // stays k's, and n is laid out again at its hours with C (repairDocks).
      const k = kept("k", "r2", [span(TODAY, "07:00", "18:30")], "dispatched");
      const scene = network(k, TODAY, {
        openMission: running("k"),
        anchor: { nodeId: "e-p-k", at: at(TODAY, "18:30") },
      });
      const out = plan({
        ...scene,
        requests: scene.requests.map((r) =>
          r.id === "n"
            ? { ...r, status: "scheduled" as const, scheduledDate: TODAY, earliest: TODAY }
            : r,
        ),
        assignments: [
          ...scene.assignments,
          kept("n", "r1", [span(TODAY, "09:00", "11:00")], "committed"),
        ],
      });
      expect(assignment(out, "k")!.reason.path).toMatchObject({ dock_station_id: "B" });
      expect(assignment(out, "n")).toMatchObject({ robotId: "r1", status: "committed" });
      expect(assignment(out, "n")!.reason).toMatchObject({
        why: "dock_full",
        path: { dock_station_id: "C" },
      });
      expect(brief(legsOf(out, "r1", TODAY))).toContain("work 09:00-10:06");
      expect(peakDocked(out, "B", TODAY)).toBeLessThanOrEqual(1);
      expect(out.warnings.filter((w) => w.detail?.why === "charge_slots_exceeded")).toEqual([]);
    });

    it("out on it past its planned end today: holds its dock station on from now (fleet sim)", () => {
      // k was planned 07:00-12:00 and is still running at 13:00: its order
      // docks only at B (order.dock), so B's one place stays k's past its
      // planned end (V3_LATE_HOLD_MIN on from now). n, kept on r1 today from
      // 13:15 and docking at B too, finds it taken: laid out again with C.
      const k = kept("k", "r2", [span(TODAY, "07:00", "12:00")], "dispatched");
      const late = (r2: Partial<Robot>) => {
        const scene = network(k, TODAY, {
          anchor: { nodeId: "e-p-k", at: at(TODAY, "12:00") },
          ...r2,
        });
        return plan({
          ...scene,
          now: at(TODAY, "13:00"),
          nightlyDone: true,
          requests: scene.requests.map((r) =>
            r.id === "n"
              ? { ...r, status: "scheduled" as const, scheduledDate: TODAY, earliest: TODAY }
              : r,
          ),
          assignments: [
            ...scene.assignments,
            {
              ...kept("n", "r1", [span(TODAY, "13:15", "14:15")], "committed"),
              dockStationId: "B",
            },
          ],
        });
      };
      const out = late({ openMission: running("k") });
      expect(assignment(out, "n")!.reason).toMatchObject({
        why: "dock_full",
        path: { dock_station_id: "C" },
      });
      expect(out.warnings.filter((w) => w.detail?.why === "charge_slots_exceeded")).toEqual([]);
      // Its order done (no open mission): B is free after 12:00.
      expect(assignment(late({ openMission: null }), "n")!.reason).toMatchObject({
        why: "committed",
        path: { dock_station_id: "B" },
      });
    });

    it("a robot on its way to kept work holds no place before its day is laid out (fleet sim)", () => {
      // r1's kept job k docks at X (one place); Z is as near. r2 walked out
      // to its own kept job m and is at m's parcel from 08:30 with a low
      // battery: its default day (a walk home to H, charging at X on the
      // way) took X's place before its day was laid out from m, and k moved
      // to Z (its order.dock changed; three robots at a two-place station in
      // the sim).
      const k = {
        ...kept(
          "k",
          "r1",
          [span(TODAY, "09:00", "18:30"), span(day(1), "07:00", "12:00")],
          "committed",
        ),
        dockStationId: "X",
      };
      const m = {
        ...kept("m", "r2", [span(TODAY, "08:30", "12:00")], "committed"),
        dockStationId: "W",
      };
      const kReq = request("k", {
        areaM2: 9000,
        status: "scheduled",
        scheduledDate: TODAY,
        earliest: TODAY,
      });
      const mReq = request("m", {
        areaM2: 1500,
        status: "scheduled",
        scheduledDate: TODAY,
        earliest: TODAY,
      });
      const out = plan(
        input({
          now: at(TODAY, "08:00"),
          nightlyDone: true,
          stations: [
            station("A", { chargeSlots: 4 }),
            station("H", { chargeSlots: 4 }),
            station("X", { chargeSlots: 1 }),
            station("Z", { chargeSlots: 1 }),
            station("W", { chargeSlots: 2 }),
          ],
          robots: [
            robot("r1", "A"),
            robot("r2", "H", {
              anchor: { nodeId: "e-p-m", at: at(TODAY, "08:30"), batteryMin: 30 },
            }),
          ],
          requests: [kReq, mReq],
          nodes: [
            sNode("A"),
            sNode("H"),
            sNode("X"),
            sNode("Z"),
            sNode("W"),
            eNode("p-k"),
            eNode("p-m"),
          ],
          edges: [
            edge("n-A", "e-p-k", 0.3),
            edge("e-p-k", "n-X", 0.2),
            edge("e-p-k", "n-Z", 0.4),
            edge("e-p-m", "n-W", 0.3),
            edge("e-p-m", "n-X", 0.35),
            edge("n-X", "n-H", 3),
          ],
          assignments: [k, m],
        }),
      );
      expect(assignment(out, "k")!.reason.path).toMatchObject({ dock_station_id: "X" });
    });

    it("a kept job keeps the dock station it had, not the nearest again", () => {
      // Today's kept job: the plan chose C for k (B had no place then); a
      // replan keeps C.
      const k = {
        ...kept("k", "r2", [span(TODAY, "09:00", "18:30")], "committed"),
        dockStationId: "C",
      };
      const out = plan(network(k, day(1)));
      expect(assignment(out, "k")!.reason.path).toMatchObject({ dock_station_id: "C" });
      // Without one (an older plan), the nearest.
      const old = plan(
        network(kept("k", "r2", [span(TODAY, "09:00", "18:30")], "committed"), day(1)),
      );
      expect(assignment(old, "k")!.reason.path).toMatchObject({ dock_station_id: "B" });
    });

    it("a kept job takes another free dock station only when it is not further (fleet sim)", () => {
      // Today's kept job docked at B (0.2 km), where r3 now lives (its one
      // place): C is free but 0.8 km further. The job's hours were laid out
      // with B's dock trips, and order.dock is its way back on a low
      // battery: it is not moved to C at its hours; its day is laid out
      // again with C's dock trips (repairDocks), within the day.
      const k = {
        ...kept("k", "r2", [span(TODAY, "09:00", "18:30")], "committed"),
        dockStationId: "B",
      };
      const scene = network(k, day(1));
      const withResident = {
        ...scene,
        robots: [...scene.robots, robot("r3", "B", { modelId: OTHER })],
        requests: scene.requests.map((r) => (r.id === "k" ? { ...r, areaM2: 1800 } : r)),
      };
      const out = plan(withResident);
      expect(assignment(out, "k")).toMatchObject({ robotId: "r2", startDay: TODAY, dayCount: 1 });
      expect(assignment(out, "k")!.reason).toMatchObject({
        why: "dock_full",
        path: { dock_station_id: "C" },
      });
      expect(out.warnings.filter((w) => w.detail?.why === "charge_slots_exceeded")).toEqual([]);
      // A free station as near (D, 0.3 km: 0.1 km further) takes it at its hours.
      const near = plan({
        ...withResident,
        stations: [...withResident.stations, station("D")],
        network: {
          nodes: [...withResident.network!.nodes, sNode("D")],
          edges: [...withResident.network!.edges, edge("e-p-k", "n-D", 0.3)],
        },
      });
      expect(assignment(near, "k")!.reason).toMatchObject({
        why: "committed",
        path: { dock_station_id: "D" },
      });
      // D as near but full too (its resident): not the last one tried at its
      // hours; laid out again with C.
      const bothFull = plan({
        ...withResident,
        stations: [...withResident.stations, station("D", { chargeSlots: 1 })],
        robots: [...withResident.robots, robot("r4", "D", { modelId: OTHER })],
        network: {
          nodes: [...withResident.network!.nodes, sNode("D")],
          edges: [...withResident.network!.edges, edge("e-p-k", "n-D", 0.3)],
        },
      });
      expect(assignment(bothFull, "k")!.reason).toMatchObject({
        why: "dock_full",
        path: { dock_station_id: "C" },
      });
    });

    it("a lock ops put on a robot out on it that day does not take its place (fleet sim)", () => {
      // Ops moved a small job x to r2 tomorrow, while r2 is out on k over
      // today and tomorrow: x's lock stays as it is (warned), and k still
      // holds B tomorrow, so n docks at C.
      const k = kept(
        "k",
        "r2",
        [span(TODAY, "07:00", "18:30"), span(day(1), "07:00", "18:00")],
        "dispatched",
      );
      const scene = network(k, day(1), {
        openMission: running("k"),
        anchor: { nodeId: "e-p-k", at: at(TODAY, "07:15") },
      });
      const x = request("x", { status: "scheduled", scheduledDate: day(1) });
      const withLock: PlannerInput = {
        ...scene,
        requests: [...scene.requests, x],
        network: {
          nodes: [...scene.network!.nodes, eNode("p-x")],
          edges: [...scene.network!.edges, edge("n-A", "e-p-x", 0.3)],
        },
        verdicts: sunnyAll([...scene.requests, x]),
        assignments: [
          ...scene.assignments,
          {
            id: "as-x",
            requestId: "x",
            robotId: "r2",
            startDay: day(1),
            dayCount: 1,
            slots: null,
            seq: null,
            status: "proposed",
            locked: true,
            missionId: null,
          },
        ],
      };
      const out = plan(withLock);
      expect(assignment(out, "x")).toMatchObject({ keepId: "as-x", robotId: "r2", slots: null });
      expect(out.warnings).toContainEqual({
        code: "capacity",
        requestId: "x",
        robotId: "r2",
        detail: { locked: true, day: day(1), why: "robot_busy" },
      });
      expect(assignment(out, "n")).toMatchObject({ robotId: "r1", startDay: day(1) });
      expect(assignment(out, "n")!.reason.path).toMatchObject({ dock_station_id: "C" });
      expect(peakDocked(out, "B", day(1))).toBeLessThanOrEqual(1);
      // Without a network (planner-v2) the output stays as it was: the lock
      // is laid out on its day.
      const { network: _network, ...v2 } = withLock;
      void _network;
      const old = plan(v2);
      expect(old.methodVersion).not.toBe("planner-v3");
      expect(assignment(old, "x")).toMatchObject({ robotId: "r2", startDay: day(1), locked: true });
      expect(assignment(old, "x")!.slots).not.toBeNull();
      expect(codes(old)).not.toContain("capacity");
    });

    it("a kept job over days keeps its dock station rather than one much further (fleet sim)", () => {
      // k (committed over days 1 and 2) docked at B (0.2 km); r3 now lives
      // at B (its one place). C is free but 0.8 km further: k's days were
      // laid out with B's dock trips, so it keeps B (over its places, warned).
      const k = {
        ...kept(
          "k",
          "r2",
          [span(day(1), "07:00", "18:30"), span(day(2), "07:00", "18:00")],
          "committed",
        ),
        dockStationId: "B",
      };
      const scene = network(k, day(3));
      const out = plan({
        ...scene,
        robots: [...scene.robots, robot("r3", "B", { modelId: OTHER })],
      });
      expect(assignment(out, "k")!.reason.path).toMatchObject({ dock_station_id: "B" });
      expect(out.warnings).toContainEqual(
        expect.objectContaining({
          code: "capacity",
          detail: expect.objectContaining({ why: "charge_slots_exceeded", station_id: "B" }),
        }),
      );
    });

    it("a kept job over days with no place anywhere near keeps its own (fleet sim)", () => {
      // As above, and D (0.3 km, within the slack) is full too (its
      // resident): k keeps its own B, warned, not the last station tried.
      const k = {
        ...kept(
          "k",
          "r2",
          [span(day(1), "07:00", "18:30"), span(day(2), "07:00", "18:00")],
          "committed",
        ),
        dockStationId: "B",
      };
      const scene = network(k, day(3));
      const out = plan({
        ...scene,
        stations: [...scene.stations, station("D", { chargeSlots: 1 })],
        robots: [
          ...scene.robots,
          robot("r3", "B", { modelId: OTHER }),
          robot("r4", "D", { modelId: OTHER }),
        ],
        network: {
          nodes: [...scene.network!.nodes, sNode("D")],
          edges: [...scene.network!.edges, edge("e-p-k", "n-D", 0.3)],
        },
      });
      expect(assignment(out, "k")!.reason.path).toMatchObject({ dock_station_id: "B" });
    });

    it("a kept single day (committed) holds it too", () => {
      const k = kept("k", "r2", [span(day(1), "07:00", "18:30")], "committed");
      const out = plan(network(k, day(1)));
      expect(assignment(out, "n")).toMatchObject({ robotId: "r1", startDay: day(1) });
      expect(assignment(out, "n")!.reason.path).toMatchObject({ dock_station_id: "C" });
    });
  });

  it("a committed job choosing another dock station counts the dispatched jobs of robots laid out after it", () => {
    // Found by the fleet sim (station network): k's own dock station B was
    // full (r3 lives there); C, as near, held r2's dispatched job (its order
    // docks there), but r2's day was laid out after r1's, so C looked free:
    // k moved to C, three robots on two places. B and C have one place each.
    const k = {
      ...kept("k", "r1", [span(TODAY, "12:00", "15:00")], "committed"),
      dockStationId: "B",
    };
    const d = {
      ...kept("d", "r2", [span(TODAY, "07:00", "18:00")], "dispatched"),
      dockStationId: "C",
    };
    const out = plan(
      input({
        stations: [
          station("A", { chargeSlots: 4 }),
          station("B", { chargeSlots: 1 }),
          station("C", { chargeSlots: 1 }),
        ],
        robots: [
          robot("r1", "A"),
          robot("r2", "A", {
            openMission: running("d"),
            anchor: { nodeId: "e-p-d", at: at(TODAY, "08:00"), batteryMin: 100 },
          }),
          robot("r3", "B"),
        ],
        requests: [
          request("k", {
            areaM2: 1200,
            status: "scheduled",
            scheduledDate: TODAY,
            earliest: TODAY,
          }),
          request("d", {
            areaM2: 9000,
            status: "scheduled",
            scheduledDate: TODAY,
            earliest: TODAY,
          }),
        ],
        nodes: [sNode("A"), sNode("B"), sNode("C"), eNode("p-k"), eNode("p-d")],
        edges: [
          edge("n-A", "n-B", 1),
          edge("n-B", "e-p-k", 0.2),
          edge("e-p-k", "n-C", 0.2),
          edge("n-C", "e-p-d", 0.2),
        ],
        assignments: [k, d],
      }),
    );
    // Neither has a place at k's hours: C stays r2's; k is laid out again
    // with A's dock trips (repairDocks).
    expect(assignment(out, "k")!.reason).toMatchObject({
      why: "dock_full",
      path: { dock_station_id: "A" },
    });
    expect(out.warnings.filter((w) => w.detail?.why === "charge_slots_exceeded")).toEqual([]);
  });

  it("a committed job whose dock station has no place left starts when a place frees there", () => {
    // Found by the fleet sim (station network): r5's dispatched job docks at
    // S (its order's) until 13:00; r7 lives there; k, committed for 12:00 on
    // r3 with S its only dock station, held a third place at a two-place
    // station (charge_slots_exceeded). k now starts once r5 leaves S.
    const k = {
      ...kept("k", "r3", [span(TODAY, "12:00", "14:00")], "committed"),
      dockStationId: "S",
    };
    const d = {
      ...kept("d", "r5", [span(TODAY, "07:00", "13:00")], "dispatched"),
      dockStationId: "S",
    };
    const out = plan(
      input({
        stations: [station("A", { chargeSlots: 4 }), station("S", { chargeSlots: 2 })],
        robots: [
          robot("r3", "A"),
          robot("r5", "A", {
            openMission: running("d"),
            anchor: { nodeId: "e-p-d", at: at(TODAY, "08:00"), batteryMin: 100 },
          }),
          robot("r7", "S"),
        ],
        requests: [
          request("k", { status: "scheduled", scheduledDate: TODAY, earliest: TODAY }),
          request("d", {
            areaM2: 9000,
            status: "scheduled",
            scheduledDate: TODAY,
            earliest: TODAY,
          }),
        ],
        nodes: [sNode("A"), sNode("S"), eNode("p-k"), eNode("p-d")],
        // A is no dock station of k's (one way there and one way back).
        edges: [
          edge("n-A", "n-S", 1, false),
          edge("n-S", "n-A", 1, false),
          edge("n-S", "e-p-k", 0.2),
          edge("n-S", "e-p-d", 0.2),
        ],
        assignments: [k, d],
      }),
    );
    const a = assignment(out, "k")!;
    expect(a.robotId).toBe("r3");
    expect(a.status).toBe("committed");
    expect(a.slots![0].day).toBe(TODAY);
    // Out at 12:36, at work when r5 has left S.
    expect(brief(legsOf(out, "r3", TODAY))).toContain("work 13:00-14:00");
    expect(a.reason).toMatchObject({ why: "dock_full", path: { dock_station_id: "S" } });
    expect(out.warnings.filter((w) => w.detail?.why === "charge_slots_exceeded")).toEqual([]);
  });
});

// Found by the fleet sim (package D): a job ops moved to a robot and day
// (locked, no hours yet) that the day cannot take at all threw in the
// output ("Cannot read properties of undefined"): every run of the org
// failed from then on. The lock stays as it is, warned.
describe("planner-v3: a locked job its day cannot take", () => {
  it("keeps the lock without hours and warns capacity; the run goes on", () => {
    const a = request("a", { status: "scheduled", scheduledDate: day(1) });
    const b = request("b");
    const out = plan(
      input({
        stations: [station("H")],
        robots: [robot("r1", "H")],
        requests: [a, b],
        nodes: [sNode("H"), eNode("p-a"), eNode("p-b")],
        // a's parcel only by one-way edges: no order.dock route back.
        edges: [
          edge("n-H", "e-p-a", 0.5, false),
          edge("e-p-a", "n-H", 0.5, false),
          edge("n-H", "e-p-b", 0.5),
        ],
        assignments: [
          {
            id: "as-a",
            requestId: "a",
            robotId: "r1",
            startDay: day(1),
            dayCount: 1,
            slots: null,
            seq: null,
            status: "proposed",
            locked: true,
            missionId: null,
          },
        ],
      }),
    );
    expect(assignment(out, "a")).toMatchObject({
      keepId: "as-a",
      robotId: "r1",
      startDay: day(1),
      locked: true,
      slots: null,
    });
    expect(out.warnings).toContainEqual({
      code: "capacity",
      requestId: "a",
      robotId: "r1",
      detail: { locked: true, day: day(1), why: "no_path" },
    });
    expect(assignment(out, "b")).toMatchObject({ robotId: "r1" });
  });
});
