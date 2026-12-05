// planner-v3: robot days on the station network
// (docs/superpowers/specs/2026-12-05-istasyon-agi-design.md §6.2–6.5). The
// engine (engine.ts) keeps its rules for choosing requests, days and robots;
// this lays a network robot's day out as legs (transit, work, charge,
// refill, night), keeps every station's docked robots within its charging
// places at every instant, and writes the relocation proposals. Pure.
//
// A day, in order (§6.3):
// - starts at the night station of the day before (today: the anchor, or
//   the station the robot reported docked at, or its home), battery full;
// - jobs nearest first by network time from that start; to each: transit
//   (charging at stations on the way when the battery needs it); a spraying
//   job first goes by its depot for the tank (not when the day starts there:
//   the tank was prepared in the morning);
// - at the parcel the robot works; when the battery (or the tank) runs out
//   it walks the job's order.dock route to the dock station, charges (and
//   fills), and walks back. The dock station is the nearest station reached
//   over bidirectional edges within MAX_ORDER_M without a charging stop that
//   has a free place over the whole job; for spraying it is the job's depot;
// - the day ends at home when it is reached by the end of working hours,
//   else at the nearest station with a free place for the night (no_berth
//   when none: the job does not fit that robot day).
// A job over days keeps one night station (its dock station) for every
// night but the last.

import {
  MAX_ORDER_M,
  type Path,
  type RobotMotion,
  type Route,
  StationNetwork,
  TRAVEL_DRAIN,
  chargeTo,
  reserveMin,
  splitPath,
  travelMin,
} from "./network.ts";
import { dayOfMin, dayStartMin, dayString, isoOf, toMin } from "./time.ts";
import type {
  LegKind,
  ModelSpec,
  PlannedLeg,
  RelocationRecord,
  Request,
  Robot,
  RobotRelocation,
  Station,
} from "./types.ts";

// A spraying refill at a depot (minutes besides the way): planner-v2's.
export const V3_SPRAY_FILL_MIN = 15;
// Relocation proposals (§6.5).
export const RELOCATION_U_MIN = 480;
export const RELOCATION_UTIL_MAX = 0.25;
export const RELOCATION_WINDOW_DAYS = 7;
export const RELOCATION_PROPOSAL_TTL_MIN = 2 * 1440;

export interface NetRobotCtx {
  robot: Robot;
  station: Station;
  spec: ModelSpec;
}

export interface Span {
  day: number;
  start: number;
  end: number;
}

// A robot docked at a station from start to end (charging, waiting,
// sleeping). Every presence counts for the other robots. `own`: at the
// robot's own home (its morning stay, its night, waiting): never refused, so
// a robot always has its home place; a charge there in the day is checked.
export interface Presence {
  robotId: string;
  stationId: string;
  start: number;
  end: number;
  own: boolean;
}

export interface Leg {
  kind: LegKind;
  requestId: string | null;
  relocationId: string | null;
  stationId: string | null;
  path: Path | null;
  fromNode: string | null;
  toNode: string | null;
  start: number;
  end: number;
  lengthM: number;
}

// What a placed job's reason says about its way (reason.path).
export interface JobWay {
  km: number;
  chargeStops: number;
  depotId: string | null;
  dockId: string | null;
}

export interface DayPlan {
  robotId: string;
  day: number;
  startNode: string;
  night: string | null;
  legs: Leg[];
  presence: Presence[];
  ways: Map<string, JobWay>;
  // Explicit: from a layout (else the default day: stay, or go home).
  explicit: boolean;
}

export interface DayJob {
  request: Request;
  workMin: number;
  tanks: number;
  // A kept span that is not laid out again.
  frozen: Span | null;
  dispatched: boolean;
}

export interface Window {
  request: Request;
  span: Span;
  travelMin: number;
}

export interface Host {
  readonly today: number;
  readonly nowMin: number;
  readonly lastDay: number;
  dayStart(day: number): number;
  dayEnd(day: number): number;
  notBefore(robotId: string, day: number, from: number): number;
  // The robot has work (or is held) that day.
  hasWork(robotId: string, day: number): boolean;
  // Robots planned home-centred: docked at home whenever not out on a job.
  homeCentredPresence(stationId: string, day: number): Presence[];
}

export interface RelocationPlan {
  relocation: RobotRelocation;
  day: number;
}

type Fail = { why: string };

const isFail = (x: unknown): x is Fail => typeof x === "object" && x !== null && "why" in x;

function motionOf(spec: ModelSpec): RobotMotion {
  return {
    travelKmh: spec.travelKmh,
    batteryWorkMin: spec.batteryWorkMin,
    chargeMin: spec.chargeMin,
  };
}

export class NetworkPlanning {
  readonly net: StationNetwork;
  readonly stations: Map<string, Station>;
  // Network robots (planned on the network).
  readonly robots = new Map<string, NetRobotCtx>();
  readonly relocations = new Map<string, RelocationPlan>();
  private readonly explicit = new Map<string, DayPlan>();
  private readonly defaults = new Map<string, DayPlan>();
  private readonly dockCache = new Map<
    string,
    { stationId: string; path: Path; minutes: number }[]
  >();

  constructor(
    readonly host: Host,
    net: StationNetwork,
    stations: Station[],
  ) {
    this.net = net;
    this.stations = new Map(stations.map((s) => [s.id, s]));
  }

  addRobot(ctx: NetRobotCtx) {
    this.robots.set(ctx.robot.id, ctx);
  }

  // --- homes, starts, stations ----------------------------------------------

  // The robot's home on `day` (a relocation moves it after its day).
  home(robotId: string, day: number): string {
    const ctx = this.robots.get(robotId) as NetRobotCtx;
    const r = this.relocations.get(robotId);
    if (r && day > r.day) return r.relocation.toStationId;
    return ctx.station.id;
  }

  isDepot(stationId: string): boolean {
    return this.stations.get(stationId)?.kind === "depot";
  }

  nodeOf(stationId: string): string | null {
    return this.net.stationNode.get(stationId) ?? null;
  }

  private key(robotId: string, day: number) {
    return `${robotId}|${day}`;
  }

  plan(robotId: string, day: number): DayPlan {
    const k = this.key(robotId, day);
    const e = this.explicit.get(k);
    if (e) return e;
    let d = this.defaults.get(k);
    if (!d) {
      d = this.defaultDay(robotId, day);
      this.defaults.set(k, d);
    }
    return d;
  }

  hasExplicit(robotId: string, day: number): boolean {
    return this.explicit.has(this.key(robotId, day));
  }

  setPlan(p: DayPlan) {
    this.explicit.set(this.key(p.robotId, p.day), p);
    // Default days of this robot start where its days end: computed again.
    for (const k of [...this.defaults.keys()])
      if (k.startsWith(`${p.robotId}|`)) this.defaults.delete(k);
  }

  // Where and how the robot starts `day`.
  start(robotId: string, day: number): { node: string; at: number; battery: number } {
    const ctx = this.robots.get(robotId) as NetRobotCtx;
    const full = ctx.spec.batteryWorkMin;
    const begin = this.host.dayStart(day);
    if (day <= this.host.today) {
      const at = this.host.notBefore(robotId, day, Math.max(begin, this.host.nowMin));
      const a = ctx.robot.anchor;
      if (a && this.net.nodes.has(a.nodeId)) {
        const atStation = this.net.nodeStation.has(a.nodeId);
        const battery = a.batteryMin ?? (atStation ? full : full / 2);
        return {
          node: a.nodeId,
          at: Math.max(at, toMin(a.at)),
          battery: Math.min(full, battery),
        };
      }
      const cur = ctx.robot.currentStationId ? this.nodeOf(ctx.robot.currentStationId) : null;
      return {
        node: cur ?? (this.nodeOf(ctx.station.id) as string),
        at,
        battery: full,
      };
    }
    const before = this.plan(robotId, day - 1);
    const node = before.night ? this.nodeOf(before.night) : null;
    return {
      node: node ?? (this.nodeOf(this.home(robotId, day)) as string),
      at: begin,
      battery: full,
    };
  }

  // --- charging places ------------------------------------------------------

  // All robots docked at a station on a day (this plan's robot left out).
  private presenceAt(stationId: string, day: number, robotId: string): Presence[] {
    const out: Presence[] = [];
    for (const id of [...this.robots.keys()].sort()) {
      if (id === robotId) continue;
      for (const p of this.plan(id, day).presence) if (p.stationId === stationId) out.push(p);
    }
    for (const p of this.host.homeCentredPresence(stationId, day))
      if (p.robotId !== robotId) out.push(p);
    return out;
  }

  // Is a charging place free at `stationId` over [start, end) for the robot
  // (the other robots docked there at the same instant stay below the
  // station's charge_slots)?
  free(stationId: string, start: number, end: number, robotId: string): boolean {
    const station = this.stations.get(stationId);
    if (!station) return false;
    if (end <= start) end = start + 1;
    const events: [number, number][] = [];
    for (let day = dayOfMin(start); day <= dayOfMin(end - 1); day++)
      for (const p of this.presenceAt(stationId, day, robotId)) {
        const s = Math.max(p.start, start);
        const e = Math.min(p.end, end);
        if (e > s) events.push([s, 1], [e, -1]);
      }
    events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let n = 0;
    let most = 0;
    for (const [, d] of events) {
      n += d;
      most = Math.max(most, n);
    }
    return most + 1 <= station.chargeSlots;
  }

  // --- docks and depots -----------------------------------------------------

  // Stations a robot at `entry` can walk to and back on one order: over
  // bidirectional edges, within MAX_ORDER_M, without a charging stop.
  docks(entry: string, spec: ModelSpec): { stationId: string; path: Path; minutes: number }[] {
    const k = `${entry}|${spec.travelKmh}|${spec.batteryWorkMin}`;
    const cached = this.dockCache.get(k);
    if (cached) return cached;
    const motion = motionOf(spec);
    const out: { stationId: string; path: Path; minutes: number }[] = [];
    for (const [sid, node] of this.net.stationNode) {
      const path = this.net.path(entry, node, true);
      if (!path || path.lengthM > MAX_ORDER_M) continue;
      const minutes = travelMin(path.lengthM, motion);
      if (minutes + reserveMin(motion) > spec.batteryWorkMin) continue;
      out.push({ stationId: sid, path, minutes });
    }
    out.sort((a, b) => a.path.lengthM - b.path.lengthM || a.stationId.localeCompare(b.stationId));
    this.dockCache.set(k, out);
    return out;
  }

  // A spraying job's depot: the nearest depot among the docks, with the
  // request's product when some depot has it (§6.3.5). Null: no_depot.
  depot(
    request: Request,
    spec: ModelSpec,
  ): { stationId: string; path: Path; minutes: number } | null {
    const entry = request.entryNodeId;
    if (!entry || !this.net.nodes.has(entry)) return null;
    const depots = this.docks(entry, spec).filter((d) => this.isDepot(d.stationId));
    const spray = request.spray;
    if (spray) {
      const stocked = depots.filter(
        (d) => (spray.stockByStation[d.stationId] ?? 0) >= spray.productNeeded,
      );
      if (stocked.length > 0) return stocked[0];
      // Product at a depot this parcel cannot reach: none of the others.
      const anyStock = Object.entries(spray.stockByStation).some(
        ([sid, q]) => this.isDepot(sid) && q >= spray.productNeeded,
      );
      if (anyStock) return null;
    }
    return depots[0] ?? null;
  }

  // Can the robot reach the parcel from `fromStation` and get back to a
  // station after the work (§6.2)? Why not, otherwise.
  reach(ctx: NetRobotCtx, request: Request, fromStation: string): Fail | null {
    const entry = request.entryNodeId;
    if (!entry || !this.net.nodes.has(entry)) return { why: "no_entry_node" };
    const docks = request.spray
      ? [this.depot(request, ctx.spec)].filter((d) => d !== null)
      : this.docks(entry, ctx.spec);
    if (docks.length === 0) return { why: request.spray ? "no_depot" : "no_dock" };
    const from = this.nodeOf(fromStation);
    if (!from) return { why: "station_not_in_network" };
    const motion = motionOf(ctx.spec);
    const need = (docks[0] as { minutes: number }).minutes + reserveMin(motion);
    const r = this.net.route(from, entry, ctx.spec.batteryWorkMin, motion, need);
    return r ? null : { why: "unreachable" };
  }

  // Minutes from `from` to `to` by the shortest way (no battery), for order.
  minutesBetween(from: string, to: string, spec: ModelSpec): number {
    const m = this.net.lengthM(from, to);
    return m === null ? Infinity : travelMin(m, motionOf(spec));
  }

  // --- the day simulation ---------------------------------------------------

  // checked: places at stations are checked (a default day is not: it is
  // what the robot does anyway, and the others are checked against it).
  private sim(
    ctx: NetRobotCtx,
    day: number,
    start: { node: string; at: number; battery: number },
    checked = true,
  ) {
    return new Sim(this, ctx, day, start, checked);
  }

  // The day without work: stay, or walk home (or walk a relocation).
  private defaultDay(robotId: string, day: number): DayPlan {
    const ctx = this.robots.get(robotId) as NetRobotCtx;
    const st = this.start(robotId, day);
    const sim = this.sim(ctx, day, st, false);
    const reloc = this.relocations.get(robotId);
    const home = this.home(robotId, day);
    if (reloc && reloc.day === day) {
      const target = reloc.relocation.toStationId;
      if (sim.goStation(target, reloc.relocation.id) === null) sim.night(target);
      else sim.night(sim.stationHere() ?? home);
    } else {
      const here = sim.stationHere();
      if (here !== home) {
        if (sim.goStation(home, null) === null) sim.night(home);
        else if (here) sim.night(here);
        else sim.nightNearest(null);
      } else sim.night(home);
    }
    return sim.done(false);
  }

  // A robot day with `jobs` (frozen ones keep their spans) around `windows`.
  layDay(
    ctx: NetRobotCtx,
    day: number,
    jobs: DayJob[],
    windows: Window[],
    limit: number,
  ): { spans: Map<string, Span>; plan: DayPlan } | Fail {
    const st = this.start(ctx.robot.id, day);
    const sim = this.sim(ctx, day, st);
    const spans = new Map<string, Span>();
    const frozen = jobs
      .filter((j) => j.frozen !== null)
      .sort((a, b) => (a.frozen as Span).start - (b.frozen as Span).start);
    for (const j of frozen) {
      const span = j.frozen as Span;
      // The dispatched chain ends at the anchor: nothing to lay out.
      if (j.dispatched) continue;
      sim.frozenJob(j, span);
    }
    const free = jobs
      .filter((j) => j.frozen === null)
      .map((j) => ({
        j,
        m: this.minutesBetween(st.node, j.request.entryNodeId ?? "", ctx.spec),
      }))
      .sort((a, b) => a.m - b.m || a.j.request.id.localeCompare(b.j.request.id))
      .map((x) => x.j);
    const pending = windows
      .filter((w) => w.span.end > sim.t)
      .sort((a, b) => a.span.start - b.span.start);
    for (const j of free) {
      for (;;) {
        const next = pending[0];
        const snap = sim.save();
        const r = sim.job(j, limit);
        if (isFail(r)) {
          sim.restore(snap);
          if (next && next.span.start >= sim.t) {
            // After the window, maybe (planner-v2 ruling).
            sim.window(next);
            pending.shift();
            continue;
          }
          return r;
        }
        // Back home before the next window.
        if (next && r.end + sim.homeMinFrom(j.request.entryNodeId as string) > next.span.start) {
          sim.restore(snap);
          sim.window(next);
          pending.shift();
          continue;
        }
        spans.set(j.request.id, r);
        break;
      }
    }
    for (const w of pending) sim.window(w);
    const required = this.requiredNight(ctx.robot.id, day);
    const end = sim.endOfDay(limit, required);
    if (isFail(end)) return end;
    return { spans, plan: sim.done(true) };
  }

  // A job over consecutive days from `first` with one night station.
  layMulti(
    ctx: NetRobotCtx,
    first: number,
    job: DayJob,
    maxDays: number,
  ): { spans: Span[]; plans: DayPlan[] } | Fail {
    const entry = job.request.entryNodeId;
    if (!entry) return { why: "no_path" };
    const candidates = job.request.spray
      ? [this.depot(job.request, ctx.spec)].filter((d) => d !== null)
      : this.docks(entry, ctx.spec);
    let last: Fail = { why: "capacity" };
    for (const dock of candidates as { stationId: string }[]) {
      const r = this.tryMulti(ctx, first, job, dock.stationId, maxDays);
      if (!isFail(r)) return r;
      last = r;
    }
    return last;
  }

  private tryMulti(
    ctx: NetRobotCtx,
    first: number,
    job: DayJob,
    dock: string,
    maxDays: number,
  ): { spans: Span[]; plans: DayPlan[] } | Fail {
    const spans: Span[] = [];
    const plans: DayPlan[] = [];
    let remaining = job.workMin;
    // Trial plans so that later days start where the earlier ended.
    const saved = new Map<number, DayPlan | undefined>();
    const restore = () => {
      for (const [d, p] of saved) {
        const k = this.key(ctx.robot.id, d);
        if (p) this.explicit.set(k, p);
        else this.explicit.delete(k);
      }
      for (const k of [...this.defaults.keys()])
        if (k.startsWith(`${ctx.robot.id}|`)) this.defaults.delete(k);
    };
    try {
      for (let day = first; day < first + maxDays && remaining > 0; day++) {
        const st = this.start(ctx.robot.id, day);
        const sim = this.sim(ctx, day, st);
        const limit = this.host.dayEnd(day);
        const r = sim.work(job, remaining, limit, dock, true);
        if (isFail(r) || r.mowed <= 0) return isFail(r) ? r : { why: "capacity" };
        remaining -= r.mowed;
        spans.push({ day, start: r.start, end: r.end });
        if (remaining > 0) {
          const back = sim.goStation(dock, null);
          if (back) return back;
          const n = sim.berth(dock);
          if (n) return n;
          sim.night(dock);
        } else {
          const end = sim.endOfDay(limit, this.requiredNight(ctx.robot.id, day));
          if (isFail(end)) return end;
        }
        const plan = sim.done(true);
        saved.set(day, this.explicit.get(this.key(ctx.robot.id, day)));
        this.setPlan(plan);
        plans.push(plan);
      }
      return remaining > 0 ? { why: "capacity" } : { spans, plans };
    } finally {
      restore();
    }
  }

  // A kept job over days (its spans are not laid out again): its legs.
  frozenMulti(ctx: NetRobotCtx, job: DayJob, spans: Span[]) {
    const entry = job.request.entryNodeId;
    const dock = entry
      ? job.request.spray
        ? this.depot(job.request, ctx.spec)
        : this.docks(entry, ctx.spec)[0]
      : null;
    spans.forEach((span, i) => {
      if (span.day < this.host.today || span.day > this.host.lastDay) return;
      const sim = this.sim(ctx, span.day, this.start(ctx.robot.id, span.day));
      if (!job.dispatched) sim.frozenJob(job, span);
      if (i < spans.length - 1 && dock) {
        if (sim.goStation(dock.stationId, null) === null) sim.night(dock.stationId);
        else sim.nightNearest(null);
      } else if (isFail(sim.endOfDay(Number.MAX_SAFE_INTEGER, null))) sim.nightNearest(null);
      this.setPlan(sim.done(true));
    });
  }

  // The night station a day must keep: the next day of the robot is planned
  // from it already.
  requiredNight(robotId: string, day: number): string | null {
    if (!this.host.hasWork(robotId, day + 1)) return null;
    return this.plan(robotId, day).night;
  }

  // --- relocation -----------------------------------------------------------

  routeBetween(ctx: NetRobotCtx, from: string, to: string): Route | null {
    const a = this.nodeOf(from);
    const b = this.nodeOf(to);
    if (!a || !b) return null;
    const motion = motionOf(ctx.spec);
    return this.net.route(a, b, ctx.spec.batteryWorkMin, motion, reserveMin(motion));
  }

  // --- output ---------------------------------------------------------------

  legsOut(): PlannedLeg[] {
    const out: PlannedLeg[] = [];
    for (const id of [...this.robots.keys()].sort()) {
      for (let day = this.host.today; day <= this.host.lastDay; day++) {
        const p = this.plan(id, day);
        const legs = [...p.legs].sort((a, b) => a.start - b.start || a.end - b.end);
        legs.forEach((l, i) =>
          out.push({
            robotId: id,
            day: dayString(day),
            seq: i + 1,
            kind: l.kind,
            requestId: l.requestId,
            relocationId: l.relocationId,
            stationId: l.stationId,
            fromNode: l.fromNode,
            toNode: l.toNode,
            edgeIds: l.path ? l.path.arcs.map((a) => a.edgeId) : [],
            edgeDirs: l.path ? l.path.arcs.map((a) => a.forward) : [],
            start: isoOf(l.start),
            end: isoOf(l.end),
            lengthM: Math.round(l.lengthM),
          }),
        );
      }
    }
    return out;
  }

  // The way of a placed job (reason.path), from the plans of its days.
  wayOf(robotId: string, requestId: string, days: number[]): Record<string, unknown> | null {
    let way: JobWay | undefined;
    for (const d of days) {
      way = this.plan(robotId, d).ways.get(requestId);
      if (way) break;
    }
    if (!way) return null;
    const lastDay = days[days.length - 1];
    const path: Record<string, unknown> = {
      km: Math.round(way.km * 1000) / 1000,
      charge_stops: way.chargeStops,
      dock_station_id: way.dockId,
      night_station_id: this.plan(robotId, lastDay).night,
    };
    if (way.depotId) path.depot_id = way.depotId;
    return path;
  }
}

interface SimState {
  node: string;
  t: number;
  battery: number;
  legs: number;
  presence: number;
  sprayed: boolean;
  stayEnd: number | null;
  ways: [string, JobWay][];
}

// One robot day being laid out: where the robot is, the clock, its battery,
// the legs and the station presence so far.
class Sim {
  node: string;
  t: number;
  battery: number;
  legs: Leg[] = [];
  presence: Presence[] = [];
  ways = new Map<string, JobWay>();
  nightStation: string | null = null;
  // Sprayed already today (a later spraying fills its tank at the depot).
  sprayed = false;
  // The morning stay at the start station ends when the robot first leaves.
  private stayStart: number | null;
  private stayStation: string | null;
  private stayEnd: number | null = null;
  private readonly motion: RobotMotion;
  private readonly full: number;
  private readonly reserve: number;
  private readonly robotId: string;
  private readonly startNode: string;

  constructor(
    private readonly np: NetworkPlanning,
    private readonly ctx: NetRobotCtx,
    private readonly day: number,
    start: { node: string; at: number; battery: number },
    private readonly checked: boolean,
  ) {
    this.node = start.node;
    this.startNode = start.node;
    this.t = start.at;
    this.battery = start.battery;
    this.motion = motionOf(ctx.spec);
    this.full = ctx.spec.batteryWorkMin;
    this.reserve = reserveMin(this.motion);
    this.robotId = ctx.robot.id;
    this.stayStation = np.net.nodeStation.get(start.node) ?? null;
    this.stayStart = this.stayStation ? dayStartMin(day) : null;
  }

  save(): SimState {
    return {
      node: this.node,
      t: this.t,
      battery: this.battery,
      legs: this.legs.length,
      presence: this.presence.length,
      sprayed: this.sprayed,
      stayEnd: this.stayEnd,
      ways: [...this.ways.entries()],
    };
  }

  restore(s: SimState) {
    this.node = s.node;
    this.t = s.t;
    this.battery = s.battery;
    this.legs.length = s.legs;
    this.presence.length = s.presence;
    this.sprayed = s.sprayed;
    this.stayEnd = s.stayEnd;
    this.ways = new Map(s.ways);
  }

  stationHere(): string | null {
    return this.np.net.nodeStation.get(this.node) ?? null;
  }

  private ownHome(stationId: string): boolean {
    return this.np.home(this.robotId, this.day) === stationId;
  }

  // Leaves the current node: the morning stay ends now.
  private leave() {
    if (this.stayEnd === null) this.stayEnd = this.t;
  }

  private isFree(stationId: string, start: number, end: number): boolean {
    return !this.checked || this.np.free(stationId, start, end, this.robotId);
  }

  // Docked at a station over [start, end): checked unless `own`.
  private dock(stationId: string, start: number, end: number, own: boolean): boolean {
    if (!own && !this.isFree(stationId, start, end)) return false;
    this.presence.push({
      robotId: this.robotId,
      stationId,
      start,
      end: Math.max(end, start + 1),
      own,
    });
    return true;
  }

  // Walks `path` from now: transit legs split into orders.
  private walk(path: Path, minutes: number, relocationId: string | null, dockAt: string | null) {
    if (path.arcs.length === 0) return;
    this.leave();
    const pieces = splitPath(path);
    const t0 = this.t;
    let done = 0;
    pieces.forEach((piece, i) => {
      const startLen = done;
      done += piece.lengthM;
      const start = t0 + Math.round((minutes * startLen) / Math.max(1, path.lengthM));
      const end =
        i === pieces.length - 1
          ? t0 + minutes
          : t0 + Math.round((minutes * done) / Math.max(1, path.lengthM));
      this.legs.push({
        kind: "transit",
        requestId: null,
        relocationId,
        stationId: i === pieces.length - 1 ? dockAt : null,
        path: piece,
        fromNode: piece.nodes[0],
        toNode: piece.nodes[piece.nodes.length - 1],
        start,
        end,
        lengthM: piece.lengthM,
      });
    });
    this.t = t0 + minutes;
    this.battery -= minutes * TRAVEL_DRAIN;
    this.node = path.nodes[path.nodes.length - 1];
  }

  // Goes to `dst` with `need` battery left there, charging on the way at
  // stations with a free place (a busy one is left out and the way found
  // again). Returns the route, or null when there is none.
  private go(
    dst: string,
    need: number,
    relocationId: string | null,
    dstStation: string | null,
  ): Route | null {
    // Already there (docked, or at the entry: the work loop charges).
    if (this.node === dst) return emptyRoute(this.battery);
    const excluded = new Set<string>();
    for (let tries = 0; tries <= this.np.net.stationNode.size; tries++) {
      let route = this.np.net.route(this.node, dst, this.battery, this.motion, need, excluded);
      // At a station with a part battery: charge here first.
      const here = this.stationHere();
      if (!route && here && this.battery < this.full) {
        const c = chargeTo(this.battery, this.motion);
        if (this.ownHomeStay(here) || this.isFree(here, this.t, this.t + c)) {
          const viaFull = this.np.net.route(this.node, dst, this.full, this.motion, need, excluded);
          if (viaFull) {
            this.chargeHere(here, c, relocationId);
            route = viaFull;
          }
        }
      }
      if (!route) return null;
      // Check the stops' places at their times.
      let t = this.t;
      let busy: string | null = null;
      route.hops.forEach((h, i) => {
        t += h.minutes;
        const stop = route!.stops[i];
        if (!stop || busy) return;
        if (!this.isFree(stop.stationId, t, t + stop.chargeMin)) busy = stop.stationId;
        t += stop.chargeMin;
      });
      if (busy) {
        excluded.add(busy);
        continue;
      }
      route.hops.forEach((h, i) => {
        const stop = route!.stops[i];
        const last = i === route!.hops.length - 1;
        this.walk(
          h.path,
          h.minutes,
          relocationId,
          stop ? stop.stationId : last ? dstStation : null,
        );
        if (stop) {
          this.legs.push({
            kind: "charge",
            requestId: null,
            relocationId,
            stationId: stop.stationId,
            path: null,
            fromNode: stop.nodeId,
            toNode: stop.nodeId,
            start: this.t,
            end: this.t + stop.chargeMin,
            lengthM: 0,
          });
          this.dock(stop.stationId, this.t, this.t + stop.chargeMin, true);
          this.t += stop.chargeMin;
          this.battery = this.full;
        }
      });
      return route;
    }
    return null;
  }

  private ownHomeStay(stationId: string) {
    return this.ownHome(stationId) && this.stayEnd === null;
  }

  private chargeHere(stationId: string, minutes: number, relocationId: string | null) {
    if (minutes <= 0) return;
    this.leave();
    this.legs.push({
      kind: "charge",
      requestId: null,
      relocationId,
      stationId,
      path: null,
      fromNode: this.node,
      toNode: this.node,
      start: this.t,
      end: this.t + minutes,
      lengthM: 0,
    });
    this.dock(stationId, this.t, this.t + minutes, true);
    this.t += minutes;
    this.battery = this.full;
  }

  // Walks to a station (docks at the end). Fail, or null when there.
  goStation(stationId: string, relocationId: string | null): Fail | null {
    const node = this.np.nodeOf(stationId);
    if (!node) return { why: "no_path" };
    const r = this.go(node, this.reserve, relocationId, stationId);
    return r ? null : { why: "no_path" };
  }

  // A free place for the night at `stationId` from now to the next morning.
  berth(stationId: string): Fail | null {
    if (this.ownHome(stationId)) return null;
    const morning = this.np.host.dayStart(this.day + 1);
    return this.isFree(stationId, this.t, morning) ? null : { why: "no_berth" };
  }

  night(stationId: string) {
    const own = this.ownHome(stationId);
    const midnight = dayStartMin(this.day + 1);
    this.nightStation = stationId;
    const at = Math.max(this.t, dayStartMin(this.day));
    if (this.node !== this.startNode || this.legs.length > 0) {
      this.legs.push({
        kind: "night",
        requestId: null,
        relocationId: null,
        stationId,
        path: null,
        fromNode: this.node,
        toNode: this.node,
        start: at,
        end: Math.max(at + 1, this.np.host.dayStart(this.day + 1)),
        lengthM: 0,
      });
    }
    if (this.stayEnd === null) {
      // Never left: one stay over the whole day.
      this.presence.push({
        robotId: this.robotId,
        stationId,
        start: dayStartMin(this.day),
        end: midnight,
        own: true,
      });
      this.stayStart = null;
      return;
    }
    this.presence.push({
      robotId: this.robotId,
      stationId,
      start: at,
      end: Math.max(at + 1, midnight),
      own,
    });
  }

  // The nearest station with a free place for the night reached from here.
  nightNearest(limit: number | null): Fail | null {
    const cands = [...this.np.net.stationNode.entries()]
      .map(([sid, node]) => ({ sid, m: this.np.net.lengthM(this.node, node) }))
      .filter((c) => c.m !== null)
      .sort((a, b) => (a.m as number) - (b.m as number) || a.sid.localeCompare(b.sid));
    for (const c of cands) {
      const snap = this.save();
      const go = this.goStation(c.sid, null);
      if (!go && (limit === null || this.t <= limit) && !this.berth(c.sid)) {
        this.night(c.sid);
        return null;
      }
      this.restore(snap);
    }
    return { why: "no_berth" };
  }

  // Ends the day: home by `limit`, else the nearest free station; `required`
  // when the next day starts from it.
  endOfDay(limit: number, required: string | null): Fail | null {
    const home = this.np.home(this.robotId, this.day);
    const order = required ? [required] : [home];
    for (const sid of order) {
      const snap = this.save();
      const go = this.goStation(sid, null);
      if (!go && this.t <= limit && !this.berth(sid)) {
        this.night(sid);
        return null;
      }
      this.restore(snap);
    }
    if (required) return { why: "no_berth" };
    return this.nightNearest(limit);
  }

  // Minutes from a parcel entry home (for the window rule).
  homeMinFrom(entry: string): number {
    const node = this.np.nodeOf(this.np.home(this.robotId, this.day));
    return node ? this.np.minutesBetween(entry, node, this.ctx.spec) : Infinity;
  }

  // A fixed rental window: home before it, out and back on it (from and to
  // home, the planner-v2 rental span), home after it with an empty battery.
  window(w: Window) {
    const home = this.np.home(this.robotId, this.day);
    const homeNode = this.np.nodeOf(home) as string;
    if (this.node !== homeNode) this.goStation(home, null);
    const entry = w.request.entryNodeId;
    const there = entry ? this.np.net.path(homeNode, entry) : null;
    const back = entry ? this.np.net.path(entry, homeNode) : null;
    const start = Math.max(this.t, w.span.start);
    // Waiting at home (the morning stay covers it while it never left).
    if (this.t < w.span.start && this.stayEnd !== null) this.dock(home, this.t, w.span.start, true);
    this.t = start;
    if (there && back) {
      this.walk(there, w.travelMin, null, null);
      this.legs.push(
        workLeg(w.request.id, entry as string, this.t, Math.max(this.t, w.span.end - w.travelMin)),
      );
      this.t = Math.max(this.t, w.span.end - w.travelMin);
      this.walk(back, w.travelMin, null, home);
    } else {
      this.leave();
      this.legs.push(workLeg(w.request.id, entry ?? homeNode, start, w.span.end));
    }
    this.t = Math.max(this.t, w.span.end);
    this.node = homeNode;
    this.battery = 0;
  }

  // A kept span (not laid out again): out to the parcel, work to its end.
  frozenJob(job: DayJob, span: Span) {
    const entry = job.request.entryNodeId;
    if (!entry || !this.np.net.nodes.has(entry)) return;
    this.t = Math.max(this.t, span.start);
    const path = this.np.net.path(this.node, entry);
    if (path) this.walk(path, travelMin(path.lengthM, this.motion), null, null);
    this.node = entry;
    const dock = job.request.spray
      ? this.np.depot(job.request, this.ctx.spec)
      : (this.np.docks(entry, this.ctx.spec)[0] ?? null);
    this.ways.set(job.request.id, {
      km: (path?.lengthM ?? 0) / 1000,
      chargeStops: 0,
      depotId: job.request.spray ? (dock?.stationId ?? null) : null,
      dockId: dock?.stationId ?? null,
    });
    this.legs.push(workLeg(job.request.id, entry, Math.min(this.t, span.end), span.end));
    this.t = Math.max(this.t, span.end);
    this.battery = this.full / 2;
  }

  // One single-day job from here: tries the dock stations nearest first.
  job(j: DayJob, limit: number): Span | Fail {
    const entry = j.request.entryNodeId;
    if (!entry || !this.np.net.nodes.has(entry)) return { why: "no_path" };
    const docks = j.request.spray
      ? [this.np.depot(j.request, this.ctx.spec)].filter((d) => d !== null)
      : this.np.docks(entry, this.ctx.spec);
    if (docks.length === 0) return { why: j.request.spray ? "no_depot" : "no_path" };
    let last: Fail = { why: "capacity" };
    for (const d of docks as { stationId: string }[]) {
      const snap = this.save();
      const r = this.work(j, j.workMin, limit, d.stationId, false);
      if (!isFail(r) && r.mowed >= j.workMin) {
        // The dock station holds a place over the whole job.
        if (j.request.spray || this.isFree(d.stationId, r.start, r.end))
          return { day: this.day, start: r.start, end: r.end };
        last = { why: "no_dock_place" };
      } else if (isFail(r)) last = r;
      this.restore(snap);
    }
    return last;
  }

  // Goes to the parcel and works up to `remaining` minutes before `limit`
  // (multi: as much as the day allows), returning to `dock` to charge (and
  // fill) when needed. Leaves the robot at the parcel's entry.
  work(
    j: DayJob,
    remaining: number,
    limit: number,
    dock: string,
    multi: boolean,
  ): { start: number; end: number; mowed: number } | Fail {
    const req = j.request;
    const entry = req.entryNodeId as string;
    const dockNode = this.np.nodeOf(dock);
    const dockPath = dockNode ? this.np.net.path(entry, dockNode, true) : null;
    const backPath = dockNode ? this.np.net.path(dockNode, entry, true) : null;
    if (!dockNode || !dockPath || !backPath) return { why: "no_path" };
    const dockMin = travelMin(dockPath.lengthM, this.motion);
    const start = this.t;
    let stops = 0;
    let lengthM = 0;
    const tankMin = j.tanks > 0 ? j.workMin / j.tanks : null;
    let tankLeft = tankMin;
    // A robot that cannot work a minute between two dock visits.
    if (this.full - 2 * dockMin - this.reserve < 1) return { why: "no_path" };
    // A spraying fills its tank at the depot unless the day starts there.
    if (req.spray) {
      const fresh =
        this.node === dockNode &&
        !this.sprayed &&
        this.node === this.startNode &&
        this.legs.length === 0;
      if (!fresh) {
        const r = this.go(dockNode, this.reserve, null, dock);
        if (!r) return { why: "no_path" };
        stops += r.stops.length;
        lengthM += r.lengthM;
        const fill = Math.max(V3_SPRAY_FILL_MIN, chargeTo(this.battery, this.motion));
        if (!this.dock(dock, this.t, this.t + fill, false)) return { why: "no_dock_place" };
        this.legs.push({
          kind: "refill",
          requestId: req.id,
          relocationId: null,
          stationId: dock,
          path: null,
          fromNode: dockNode,
          toNode: dockNode,
          start: this.t,
          end: this.t + fill,
          lengthM: 0,
        });
        this.t += fill;
        this.battery = this.full;
      }
      tankLeft = tankMin;
    }
    // Charge first at a station when the battery cannot do it.
    const here = this.stationHere();
    if (here && this.battery < this.full) {
      const direct = this.np.net.lengthM(this.node, entry);
      const want =
        (direct === null ? 0 : travelMin(direct, this.motion)) +
        Math.min(remaining, this.full) +
        dockMin +
        this.reserve;
      if (this.battery < Math.min(want, this.full)) {
        const c = chargeTo(this.battery, this.motion);
        if (this.ownHomeStay(here) || this.isFree(here, this.t, this.t + c))
          this.chargeHere(here, c, null);
      }
    }
    const way = this.go(entry, dockMin + this.reserve, null, null);
    if (!way) return { why: "no_path" };
    stops += way.stops.length;
    lengthM += way.lengthM;
    let mowed = 0;
    let workStart: number | null = null;
    for (;;) {
      const room = limit - this.t - dockMin;
      const usable = this.battery - dockMin - this.reserve;
      let m = Math.min(remaining - mowed, Math.max(0, usable), Math.max(0, room));
      if (tankLeft !== null) m = Math.min(m, Math.max(0, tankLeft));
      m = Math.max(0, Math.floor(m + 1e-9));
      if (m > 0) {
        if (workStart === null) workStart = this.t;
        this.leave();
        this.legs.push(workLeg(req.id, entry, this.t, this.t + m));
        this.t += m;
        this.battery -= m;
        mowed += m;
        if (tankLeft !== null) tankLeft -= m;
      }
      if (mowed >= remaining) break;
      const tankEmpty = tankLeft !== null && tankLeft <= 1e-9;
      const lowBattery = this.battery - dockMin - this.reserve < 1;
      if (!tankEmpty && !lowBattery) break; // the day is over
      // To the dock station and back: charge (and fill at a depot).
      const arrive = this.t + dockMin;
      const left = this.battery - dockMin;
      const fill = Math.max(tankEmpty ? V3_SPRAY_FILL_MIN : 0, chargeTo(left, this.motion));
      if (arrive + fill + dockMin >= limit) break;
      if (!this.isFree(dock, arrive, arrive + fill)) return { why: "no_dock_place" };
      this.presence.push({
        robotId: this.robotId,
        stationId: dock,
        start: arrive,
        end: arrive + fill,
        own: true,
      });
      this.legs.push({
        kind: tankEmpty ? "refill" : "charge",
        requestId: req.id,
        relocationId: null,
        stationId: dock,
        path: dockPath,
        fromNode: entry,
        toNode: dockNode,
        start: this.t,
        end: arrive + fill + dockMin,
        lengthM: 2 * dockPath.lengthM,
      });
      this.t = arrive + fill + dockMin;
      this.battery = this.full - dockMin;
      if (tankEmpty && tankMin !== null) tankLeft = tankMin;
    }
    if (!multi && mowed < remaining) return { why: "capacity" };
    if (req.spray) this.sprayed = true;
    this.node = entry;
    this.ways.set(req.id, {
      km: lengthM / 1000,
      chargeStops: stops,
      depotId: req.spray ? dock : null,
      dockId: dock,
    });
    return { start, end: this.t, mowed };
  }

  done(explicit: boolean): DayPlan {
    // The morning stay at the start station, until the robot first left.
    if (this.stayStation && this.stayStart !== null && this.stayEnd !== null)
      this.presence.unshift({
        robotId: this.robotId,
        stationId: this.stayStation,
        start: this.stayStart,
        end: Math.max(this.stayStart + 1, this.stayEnd),
        own: true,
      });
    return {
      robotId: this.robotId,
      day: this.day,
      startNode: this.startNode,
      night: this.nightStation,
      legs: this.legs,
      presence: this.presence,
      ways: this.ways,
      explicit,
    };
  }
}

function workLeg(requestId: string, entry: string, start: number, end: number): Leg {
  return {
    kind: "work",
    requestId,
    relocationId: null,
    stationId: null,
    path: null,
    fromNode: entry,
    toNode: entry,
    start,
    end: Math.max(start, end),
    lengthM: 0,
  };
}

function emptyRoute(battery: number): Route {
  return {
    hops: [],
    stops: [],
    travelMin: 0,
    chargeMin: 0,
    arrival: battery,
    lengthM: 0,
  };
}

// --- relocation proposals (§6.5) ----------------------------------------------

export interface ProposalInputs {
  nowMin: number;
  open: RelocationRecord[];
  history: RelocationRecord[];
}

export function expiredProposals(open: RelocationRecord[], nowMin: number): string[] {
  return open
    .filter(
      (r) => r.status === "proposed" && nowMin - toMin(r.proposedAt) >= RELOCATION_PROPOSAL_TTL_MIN,
    )
    .map((r) => r.id)
    .sort();
}

// The relocation limits for robot -> station: none open, none done in the
// last 7 days, the same one not rejected in the last 7 days.
export function relocationAllowed(
  robotId: string,
  toStationId: string,
  inputs: ProposalInputs,
  expired: Set<string>,
): boolean {
  const window = RELOCATION_WINDOW_DAYS * 1440;
  if (inputs.open.some((r) => r.robotId === robotId && !expired.has(r.id))) return false;
  for (const r of inputs.history) {
    if (r.robotId !== robotId) continue;
    const decided = r.decidedAt ? toMin(r.decidedAt) : null;
    const completed = r.completedAt ? toMin(r.completedAt) : null;
    if (r.status === "done" && completed !== null && inputs.nowMin - completed < window)
      return false;
    if (
      r.status === "rejected" &&
      r.toStationId === toStationId &&
      decided !== null &&
      inputs.nowMin - decided < window
    )
      return false;
  }
  return true;
}
