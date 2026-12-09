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
import { type Interval, MIN_PIECE_MIN, nextPiece } from "./slots.ts";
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
// A dispatched job still out past its planned end: how far past now its work
// and its dock station's place are held (each run looks again).
export const V3_LATE_HOLD_MIN = 60;
// Relocation proposals (§6.5).
export const RELOCATION_U_MIN = 480;
export const RELOCATION_UTIL_MAX = 0.25;
export const RELOCATION_WINDOW_DAYS = 7;
export const RELOCATION_PROPOSAL_TTL_MIN = 2 * 1440;
// A kept job's other dock station: at most this much further than its own.
export const FROZEN_DOCK_SLACK_M = 250;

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
  // The order.dock route from the parcel's entry to the dock station
  // (bidirectional edges; B2's dispatcher sends it as the site route).
  dockPath?: Path | null;
}

// Something a robot day could not do as planned (reported as a warning).
export interface Issue {
  code: "no_berth" | "relocation_failed";
  requestId: string | null;
  detail: Record<string, unknown>;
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
  issues: Issue[];
}

export interface DayJob {
  request: Request;
  workMin: number;
  tanks: number;
  // A kept span that is not laid out again.
  frozen: Span | null;
  dispatched: boolean;
  // A kept job's dock station (Assignment.dockStationId).
  dock?: string | null;
  // Hour slots (design 2026-12-06-calisma-saatleri §3): the minutes of a day
  // the job may be worked in (null: the whole working day); contiguous: in
  // one interval (spraying), else in pieces of at least MIN_PIECE_MIN.
  win?: (day: number) => Interval[] | null;
  contiguous?: boolean;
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
  // The robot has kept work that day (a job over days, or a kept span):
  // its day is laid out from that work, not as a default day.
  keptWork(robotId: string, day: number): boolean;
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
  // Default days being computed: left out of the place count meanwhile (a
  // default day checks the others' places, and theirs may check its).
  private readonly computing = new Set<string>();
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
      this.computing.add(k);
      try {
        d = this.defaultDay(robotId, day);
      } finally {
        this.computing.delete(k);
      }
      this.defaults.set(k, d);
    }
    return d;
  }

  // A robot's default days are computed again (its relocation changed).
  forget(robotId: string) {
    for (const k of [...this.defaults.keys()])
      if (k.startsWith(`${robotId}|`)) this.defaults.delete(k);
  }

  // Default days are computed again (against the final explicit days).
  resetDefaults() {
    this.settled = true;
    this.defaults.clear();
  }
  // The explicit days are final (v3Final): default days are real days.
  private settled = false;

  hasExplicit(robotId: string, day: number): boolean {
    return this.explicit.has(this.key(robotId, day));
  }

  // The robot's day is a default day again (its laid-out day lost its job).
  dropPlan(robotId: string, day: number) {
    this.explicit.delete(this.key(robotId, day));
    this.forget(robotId);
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
      // A robot's place at its home is its own all day, away or not (found by
      // the fleet sim, package D): it may come back at any time (a job done
      // early, a failed walk, a day laid out again), and its home is always
      // free to it (berth, nightAnyway). Other robots dock at its home only
      // in the places its residents leave.
      if (this.home(id, day) === stationId)
        out.push({
          robotId: id,
          stationId,
          start: dayStartMin(day),
          end: dayStartMin(day + 1),
          own: true,
        });
      if (this.computing.has(this.key(id, day))) continue;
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
    const found: Presence[] = [];
    for (let day = dayOfMin(start); day <= dayOfMin(end - 1); day++)
      found.push(...this.presenceAt(stationId, day, robotId));
    return peakOf(found, start, end) + 1 <= station.chargeSlots;
  }

  // When the other robots docked at `stationId` on `day` leave it after
  // `from` (sorted, once each): the times a place may free there.
  leavesAt(stationId: string, day: number, from: number, robotId: string): number[] {
    const ends = this.presenceAt(stationId, day, robotId)
      .map((p) => p.end)
      .filter((t) => t > from && t < dayStartMin(day + 1));
    return [...new Set(ends)].sort((a, b) => a - b);
  }

  // Stations whose docked robots exceed their places at some instant of a
  // day (a check of the final plan): [station, day, peak].
  overbooked(homes: Map<string, number>): [string, number, number][] {
    const out: [string, number, number][] = [];
    for (const [sid, st] of [...this.stations.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      // More robots live there than it has places: warned as home_overbooked.
      if ((homes.get(sid) ?? 0) > st.chargeSlots) continue;
      for (let day = this.host.today; day <= this.host.lastDay; day++) {
        const peak = peakOf(this.presenceAt(sid, day, ""), dayStartMin(day), dayStartMin(day + 1));
        if (peak > st.chargeSlots) out.push([sid, day, peak]);
      }
    }
    return out;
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
  // Its charging stops and a night away from home are checked like any
  // other; what cannot be done is an issue (warned).
  private defaultDay(robotId: string, day: number): DayPlan {
    const ctx = this.robots.get(robotId) as NetRobotCtx;
    const st = this.start(robotId, day);
    const sim = this.sim(ctx, day, st);
    const reloc = this.relocations.get(robotId);
    const home = this.home(robotId, day);
    const here = sim.stationHere();
    // On its way to kept work today (its dispatched chain ends away from a
    // station, at the work's parcel): its day is laid out from that work,
    // later in this run. Until then it holds no place: a default walk home
    // from there charged at a station on the way and took the place of
    // another robot's kept job, which moved to another dock station (found
    // by the fleet sim with night mowing: three robots at a two-place
    // station). The final default days are computed as before.
    if (
      !this.settled &&
      day === this.host.today &&
      here === null &&
      ctx.robot.anchor &&
      this.host.keptWork(robotId, day)
    )
      return sim.done(false);
    const snap = sim.save();
    if (reloc && reloc.day === day) {
      // Within working hours, with a place for the night at the target.
      const target = reloc.relocation.toStationId;
      const id = reloc.relocation.id;
      const go = sim.goStation(target, id);
      if (!go && sim.t <= this.host.dayEnd(day) && !sim.berth(target)) sim.night(target, id);
      else {
        sim.restore(snap);
        sim.issue("relocation_failed", null, {
          relocation_id: id,
          why: go ? go.why : sim.t > this.host.dayEnd(day) ? "too_long" : "no_berth",
        });
        sim.stayOrNearest(here);
      }
    } else if (here !== home) {
      // Home within working hours (design §6.3.6; found by the fleet sim,
      // package D: a robot that stopped to charge late was sent home after
      // the day's end), else it stays where it is (or the nearest place).
      const go = sim.goStation(home, null);
      if (go || sim.t > this.host.dayEnd(day)) {
        sim.restore(snap);
        sim.stayOrNearest(here);
      } else sim.night(home);
    } else sim.night(home);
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
      if (j.dispatched) {
        // The dispatched chain ends at the anchor: nothing to lay out, but
        // the job still holds its dock station until its end (found by the
        // fleet sim, package D). Without one (dispatched by hand), the robot
        // is at the parcel.
        if (day === this.host.today && !ctx.robot.anchor) sim.atJob(j, span);
        else if (day === this.host.today) sim.holdDispatched(j, span);
        continue;
      }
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
        // Back home (with the battery, charging on the way) before the next
        // window, or the job goes after it.
        const ok = !isFail(r) && (!next || sim.homeBy(next.span.start));
        if (ok) {
          spans.set(j.request.id, r as Span);
          break;
        }
        sim.restore(snap);
        if (next && next.span.start >= sim.t) {
          // After the window, maybe (planner-v2 ruling).
          const w = sim.window(next);
          if (w) return w;
          pending.shift();
          continue;
        }
        return isFail(r) ? r : { why: "capacity" };
      }
    }
    for (const w of pending) {
      const f = sim.window(w);
      if (f) return f;
    }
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
        // After the first night the robot resumes from the dock station on
        // the same order (its order.dock route back to the entry).
        const r = sim.work(job, remaining, limit, dock, true, day > first);
        if (isFail(r) || r.mowed <= 0) return isFail(r) ? r : { why: "capacity" };
        remaining -= r.mowed;
        spans.push({ day, start: r.start, end: r.end });
        // The dock station keeps a place over the day's work (design §6.3.4).
        const held = sim.hold(dock, r.workStart, r.end);
        if (held) return held;
        if (remaining > 0) {
          const n = sim.nightInOrder(job, dock);
          if (n) return n;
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

  // A kept job over days (its spans are not laid out again): its legs, from
  // its slots. One night station for every night but the last: the nearest
  // dock station with a place on all of them; none: the nearest, with
  // no_berth. Dispatched: today the robot is at the parcel (or at the
  // station of its anchor); the evening return and the morning walk are in
  // its order (order.dock).
  // `continues`: the order goes on after the last span (a job past its
  // planned days): that day ends at the dock station too.
  frozenMulti(ctx: NetRobotCtx, job: DayJob, spans: Span[], continues = false): Issue[] {
    const entry = job.request.entryNodeId;
    if (!entry || !this.net.nodes.has(entry)) return [];
    const docks = job.request.spray
      ? [this.depot(job.request, ctx.spec)].filter((d) => d !== null)
      : this.docks(entry, ctx.spec);
    const ahead = spans.filter((s) => s.day <= this.host.lastDay);
    let candidates = (docks as { stationId: string; path: { lengthM: number } }[]).map((d) => d.stationId);
    // Its own dock station first (the plan's choice); out on its order, only
    // the order's (order.dock). Another only as near as its own (its days
    // were laid out with its own dock trips: a station 1 km further took a
    // robot many hours past its days, found by the fleet sim, package D).
    const own = job.dock
      ? (docks as { stationId: string; path: { lengthM: number } }[]).find((d) => d.stationId === job.dock)
      : undefined;
    if (own) {
      if (job.dispatched) candidates = [own.stationId];
      else
        candidates = [
          own.stationId,
          ...(docks as { stationId: string; path: { lengthM: number } }[])
            .filter(
              (d) =>
                d.stationId !== own.stationId &&
                d.path.lengthM <= own.path.lengthM + FROZEN_DOCK_SLACK_M,
            )
            .map((d) => d.stationId),
        ];
    }
    for (const dock of candidates) {
      const plans = this.frozenDays(ctx, job, ahead, dock, true, continues);
      if (plans) {
        for (const p of plans) this.setPlan(p);
        return plans.flatMap((p) => p.issues);
      }
    }
    // None has a place on all of its days: it keeps its own (the first),
    // over its places and warned, not the last one tried (found by the fleet
    // sim with night mowing: a one-minute overlap on its second day moved a
    // job to a station another robot's job and its resident held all day,
    // and the choice flipped between the two on every run).
    if (candidates.length > 0) {
      const plans = this.frozenDays(ctx, job, ahead, candidates[0], false, continues);
      if (plans) {
        for (const p of plans) this.setPlan(p);
        return plans.flatMap((p) => p.issues);
      }
    }
    // No dock station at all: the job's days as work only.
    const plans = this.frozenDays(ctx, job, ahead, null, false, continues) ?? [];
    for (const p of plans) this.setPlan(p);
    return plans.flatMap((p) => p.issues);
  }

  // The days of a kept multi-day job with `dock` as its night station.
  // strict: null when a night has no place (else the issue is kept).
  private frozenDays(
    ctx: NetRobotCtx,
    job: DayJob,
    spans: Span[],
    dock: string | null,
    strict: boolean,
    continues = false,
  ): DayPlan[] | null {
    const entry = job.request.entryNodeId as string;
    const plans: DayPlan[] = [];
    const saved = new Map<number, DayPlan | undefined>();
    try {
      for (const [i, span] of spans.entries()) {
        const lastDay = i === spans.length - 1 && !continues;
        if (span.day < this.host.today) continue;
        const sim = this.sim(ctx, span.day, this.start(ctx.robot.id, span.day));
        const first = i === 0;
        if (job.dispatched && span.day === this.host.today) {
          // Out on the order now: at the parcel, or at the night station
          // its anchor (or the hour) says it slept at.
          const a = ctx.robot.anchor;
          const docked = a
            ? this.net.nodeStation.has(a.nodeId)
            : !first && this.host.nowMin < span.start;
          if (docked) sim.resumeJob(job, span, dock);
          else sim.atJob(job, span, dock);
        } else if (first) sim.frozenJob(job, span, dock);
        else sim.resumeJob(job, span, dock);
        // Its dock station has no place over the day's work: the next one.
        if (strict && sim.keptHoldFull) return null;
        const home = this.home(ctx.robot.id, span.day);
        if (!lastDay && dock) {
          const n = sim.nightInOrder(job, dock);
          if (n) {
            if (strict) return null;
            // Kept: any station with a place, else home (its place is held).
            sim.issue("no_berth", job.request.id, { station_id: dock, kept: true });
            if (sim.nightNearest(null)) sim.nightAnyway(home, job);
          }
        } else if (sim.endOfDay(Number.MAX_SAFE_INTEGER, null)) {
          sim.issue("no_berth", job.request.id, { kept: true });
          sim.nightAnyway(home, null);
        }
        const plan = sim.done(true);
        saved.set(span.day, this.explicit.get(this.key(ctx.robot.id, span.day)));
        this.setPlan(plan);
        plans.push(plan);
      }
      return plans;
    } finally {
      for (const [d, p] of saved) {
        const k = this.key(ctx.robot.id, d);
        if (p) this.explicit.set(k, p);
        else this.explicit.delete(k);
      }
      for (const k of [...this.defaults.keys()])
        if (k.startsWith(`${ctx.robot.id}|`)) this.defaults.delete(k);
    }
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
    // B2: the order.dock route (entry -> dock station) for the dispatcher.
    if (way.dockPath) {
      path.dock_edge_ids = way.dockPath.arcs.map((a) => a.edgeId);
      path.dock_edge_dirs = way.dockPath.arcs.map((a) => a.forward);
    }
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
  issues: number;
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
  issues: Issue[] = [];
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
      issues: this.issues.length,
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
    this.issues.length = s.issues;
  }

  issue(code: Issue["code"], requestId: string | null, detail: Record<string, unknown>) {
    this.issues.push({ code, requestId, detail: { day: dayString(this.day), ...detail } });
  }

  // Keeps a place at the station over [start, end): the job's dock station
  // over its work (design §6.3.4). Fail when it is taken.
  hold(stationId: string, start: number, end: number): Fail | null {
    if (end <= start) return null;
    if (!this.isFree(stationId, start, end)) return { why: "no_dock_place" };
    this.presence.push({ robotId: this.robotId, stationId, start, end, own: true });
    return null;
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

  night(stationId: string, relocationId: string | null = null) {
    const own = this.ownHome(stationId);
    const midnight = dayStartMin(this.day + 1);
    this.nightStation = stationId;
    const at = Math.max(this.t, dayStartMin(this.day));
    if (this.node !== this.startNode || this.legs.length > 0) {
      this.legs.push({
        kind: "night",
        requestId: null,
        relocationId,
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

  // A day that cannot walk where it should: it stays at the station it is
  // at (it slept there: its place is held), else the nearest with a place.
  stayOrNearest(here: string | null) {
    if (here) {
      this.night(here);
      return;
    }
    if (this.nightNearest(null)) {
      this.issue("no_berth", null, {});
      this.nightAnyway(this.np.home(this.robotId, this.day), null);
    }
  }

  // A night at home when no place was found elsewhere (warned as no_berth):
  // the robot's own place is always held.
  nightAnyway(stationId: string, job: DayJob | null) {
    const node = this.np.nodeOf(stationId);
    const path = node ? this.np.net.path(this.node, node) : null;
    if (path) this.walk(path, travelMin(path.lengthM, this.motion), null, stationId);
    if (node) this.node = node;
    this.night(stationId);
    if (job) {
      const last = this.legs[this.legs.length - 1];
      if (last.kind === "night") last.requestId = job.request.id;
    }
  }

  // The evening of a job over days: the robot walks its order.dock route to
  // the job's night station and sleeps there, inside the same order (the
  // night leg carries the request and the route). Fail without a place.
  nightInOrder(job: DayJob, dock: string): Fail | null {
    const entry = job.request.entryNodeId as string;
    const dockNode = this.np.nodeOf(dock);
    const path = dockNode ? this.np.net.path(entry, dockNode, true) : null;
    if (!dockNode || !path) return { why: "no_path" };
    const minutes = travelMin(path.lengthM, this.motion);
    const leaveAt = this.t;
    this.t += minutes;
    if (this.berth(dock)) {
      this.t = leaveAt;
      return { why: "no_berth" };
    }
    this.leave();
    this.battery -= minutes * TRAVEL_DRAIN;
    this.node = dockNode;
    this.night(dock);
    const night = this.legs[this.legs.length - 1];
    Object.assign(night, {
      requestId: job.request.id,
      path,
      fromNode: entry,
      toNode: dockNode,
      start: leaveAt,
      lengthM: path.lengthM,
    });
    return null;
  }

  // A job over days resumed in the morning from its night station: the
  // order.dock route back to the entry (inside the order), then work to the
  // end of its kept slot.
  resumeJob(job: DayJob, span: Span, dock: string | null = null) {
    const entry = job.request.entryNodeId as string;
    this.t = Math.max(this.t, span.start);
    const path = this.np.net.path(this.node, entry, true) ?? this.np.net.path(this.node, entry);
    const from = this.node;
    if (path && path.arcs.length > 0) {
      const minutes = travelMin(path.lengthM, this.motion);
      this.leave();
      this.legs.push({
        ...workLeg(job.request.id, entry, this.t, this.t + minutes),
        path,
        fromNode: from,
        lengthM: path.lengthM,
      });
      this.t += minutes;
    }
    this.node = entry;
    const end = this.outEnd(job, span);
    this.setFrozenWay(job, path?.lengthM ?? 0, dock, [Math.min(this.t, end), end]);
    this.leave();
    this.legs.push(workLeg(job.request.id, entry, Math.min(this.t, end), end));
    this.holdKept(job, Math.min(this.t, end), end);
    this.t = Math.max(this.t, end);
    this.battery = this.full / 2;
  }

  // A dispatched job whose chain ends at the robot's anchor: only its dock
  // station's place from now to its end (the robot is out on it).
  holdDispatched(job: DayJob, span: Span) {
    const entry = job.request.entryNodeId;
    if (!entry || !this.np.net.nodes.has(entry)) return;
    this.setFrozenWay(job, 0);
    this.holdKept(job, Math.max(this.np.host.nowMin, span.start), this.outEnd(job, span));
  }

  // A kept job's day holds its dock station's place over its work, as a new
  // job does (design §6.3.4): the robot's dock trips charge there at times
  // the plan does not lay out. Held even when full (the job is kept);
  // keptHoldFull tells a caller that may choose another dock station.
  keptHoldFull = false;
  private holdKept(job: DayJob, start: number, end: number) {
    const station = this.ways.get(job.request.id)?.dockId ?? null;
    if (!station || end <= start) return;
    if (!this.isFree(station, start, end)) this.keptHoldFull = true;
    this.presence.push({ robotId: this.robotId, stationId: station, start, end, own: true });
  }

  // A dispatched job without an anchor (or with the anchor at its parcel):
  // the robot is at the parcel, working to the end of today's slot.
  atJob(job: DayJob, span: Span, dock: string | null = null) {
    const entry = job.request.entryNodeId;
    if (!entry || !this.np.net.nodes.has(entry)) return;
    if (this.stayEnd === null)
      this.stayEnd = Math.max(this.stayStart ?? span.start, Math.min(this.t, span.start));
    const from = this.node;
    this.node = entry;
    const path = this.np.net.path(from, entry);
    const end = this.outEnd(job, span);
    this.setFrozenWay(job, path?.lengthM ?? 0, dock, [Math.min(this.t, end), end]);
    this.legs.push(workLeg(job.request.id, entry, Math.min(this.t, end), end));
    this.holdKept(job, Math.min(this.t, end), end);
    this.t = Math.max(this.t, end);
    this.battery = this.full / 2;
  }

  // A dispatched job still out past its planned end today (the robot slower
  // than planned, or paused and not yet resumed) goes on from now: its work and its dock station's place
  // run to V3_LATE_HOLD_MIN past now, within the day; each run looks again.
  // Its order docks only at that station (order.dock), so no other robot may
  // be planned into the place while its dock trips still charge there (found
  // by the fleet sim with night mowing: the plan gave the place to a
  // relocation, three robots at a two-place station).
  private outEnd(job: DayJob, span: Span): number {
    const host = this.np.host;
    const m = this.ctx.robot.openMission;
    if (!job.dispatched || span.day !== host.today || host.nowMin < span.end) return span.end;
    if (!m || m.requestId !== job.request.id) return span.end;
    return Math.max(span.end, Math.min(host.nowMin + V3_LATE_HOLD_MIN, host.dayEnd(span.day)));
  }

  // A kept job's way and dock station. A job over days docks at its night
  // station (`chosen`; order.dock is its way's); a dispatched one keeps its
  // order's; else (found by the fleet sim, package D: chosen again as the
  // nearest, it may have no place) its own dock station when it still has a
  // place over [span), else the nearest that has one and is not further
  // (FROZEN_DOCK_SLACK_M), else its own or the nearest.
  private setFrozenWay(
    job: DayJob,
    lengthM: number,
    chosen: string | null = null,
    span: [number, number] | null = null,
  ) {
    if (this.ways.has(job.request.id)) return;
    const entry = job.request.entryNodeId as string;
    const docks = job.request.spray ? [] : this.np.docks(entry, this.ctx.spec);
    let pick = chosen ?? (job.dispatched ? (job.dock ?? null) : null);
    if (!pick && span && docks.length > 0) {
      const ownDock = (job.dock ? docks.find((d) => d.stationId === job.dock) : undefined) ?? docks[0];
      // Only as near as its own: the job's hours were laid out with its
      // dock trips, and order.dock is the way back on a low battery (a
      // station 2 km further took the robot hours past its slot and its
      // battery out, found by the fleet sim, package D).
      const near = docks.filter((d) => d.path.lengthM <= ownDock.path.lengthM + FROZEN_DOCK_SLACK_M);
      const order = [ownDock, ...near.filter((d) => d !== ownDock)];
      pick = order.find((d) => this.isFree(d.stationId, span[0], span[1]))?.stationId ?? null;
    }
    pick = pick ?? job.dock ?? null;
    const dock = job.request.spray
      ? this.np.depot(job.request, this.ctx.spec)
      : ((pick ? docks.find((d) => d.stationId === pick) : undefined) ?? docks[0] ?? null);
    this.ways.set(job.request.id, {
      km: lengthM / 1000,
      chargeStops: 0,
      depotId: job.request.spray ? (dock?.stationId ?? null) : null,
      dockId: dock?.stationId ?? null,
      dockPath: dock?.path ?? null,
    });
  }

  // Can the robot be home (with its battery, charging on the way) by `at`?
  homeBy(at: number): boolean {
    const snap = this.save();
    const go = this.goStation(this.np.home(this.robotId, this.day), null);
    const ok = !go && this.t <= at;
    this.restore(snap);
    return ok;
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

  // Fail when the robot cannot be home by the start of the rental's way (the
  // owner's window never moves).
  window(w: Window): Fail | null {
    const home = this.np.home(this.robotId, this.day);
    const homeNode = this.np.nodeOf(home) as string;
    if (this.node !== homeNode && this.goStation(home, null)) return { why: "capacity" };
    if (this.t > w.span.start) return { why: "capacity" };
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
    return null;
  }

  // A kept span (not laid out again): out to the parcel, work to its end.
  frozenJob(job: DayJob, span: Span, dock: string | null = null) {
    const entry = job.request.entryNodeId;
    if (!entry || !this.np.net.nodes.has(entry)) return;
    this.t = Math.max(this.t, span.start);
    // It reaches the entry with the battery to walk on to a dock station
    // (charging on the way when it must), as a new job does: a walk on a
    // low battery left a robot at a parcel it could not leave once the job
    // was laid out elsewhere (found by the fleet sim with night mowing: 23
    // minutes left, the nearest station 41 minutes away, three days there).
    let lengthM = 0;
    const need = this.keptNeed(job, entry, dock);
    const snap = this.save();
    const route = need !== null && this.node !== entry ? this.go(entry, need, null, null) : null;
    if (route) lengthM = route.lengthM;
    else {
      this.restore(snap);
      const path = this.np.net.path(this.node, entry);
      if (path) this.walk(path, travelMin(path.lengthM, this.motion), null, null);
      lengthM = path?.lengthM ?? 0;
    }
    this.node = entry;
    this.setFrozenWay(job, lengthM, dock, [Math.min(this.t, span.end), span.end]);
    this.legs.push(workLeg(job.request.id, entry, Math.min(this.t, span.end), span.end));
    this.holdKept(job, Math.min(this.t, span.end), span.end);
    this.t = Math.max(this.t, span.end);
    this.battery = this.full / 2;
  }

  // The battery a kept job needs at its entry: the walk on to its dock
  // station (its own, else the nearest) and the reserve; null: none known.
  private keptNeed(job: DayJob, entry: string, dock: string | null): number | null {
    if (job.request.spray) return null;
    const docks = this.np.docks(entry, this.ctx.spec);
    const d = docks.find((x) => x.stationId === (dock ?? job.dock)) ?? docks[0];
    return d ? d.minutes + this.reserve : null;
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
      const r = this.work(j, j.workMin, limit, d.stationId, false, false);
      if (!isFail(r) && r.mowed >= j.workMin) {
        // The dock station keeps a place over the whole job (design §6.3.4).
        const held = this.hold(d.stationId, r.workStart, r.end);
        if (!held) return { day: this.day, start: r.start, end: r.end };
        last = held;
      } else if (isFail(r)) last = r;
      this.restore(snap);
    }
    return last;
  }

  // Goes to the parcel and works up to `remaining` minutes before `limit`
  // (multi: as much as the day allows), returning to `dock` to charge (and
  // fill) when needed. Leaves the robot at the parcel's entry. With hour
  // slots only inside them: a spraying in one interval (never over days),
  // else in pieces, the robot waiting at the dock station between them.
  work(
    j: DayJob,
    remaining: number,
    limit: number,
    dock: string,
    multi: boolean,
    fromDock: boolean,
  ): { start: number; end: number; mowed: number; workStart: number } | Fail {
    const win = j.win?.(this.day) ?? null;
    if (!win) return this.workRun(j, remaining, limit, dock, multi, fromDock, null);
    if (!j.contiguous) return this.workRun(j, remaining, limit, dock, multi, fromDock, win);
    if (multi) return { why: "slots" };
    for (const w of win) {
      if (w.end <= this.t) continue;
      const snap = this.save();
      const r = this.workRun(j, remaining, limit, dock, multi, fromDock, [w]);
      if (!isFail(r) && r.mowed >= remaining) return r;
      this.restore(snap);
    }
    return { why: "slots" };
  }

  // Waits where it is until `at`: in the morning stay at its start station
  // (the stay goes on), docked at another station while it has a place
  // (else it goes on and waits at the parcel), or at a parcel's entry.
  private waitUntil(at: number) {
    if (at <= this.t) return;
    const here = this.stationHere();
    if (here && this.stayEnd !== null && !this.dock(here, this.t, at, this.ownHome(here))) return;
    this.t = at;
  }

  private workRun(
    j: DayJob,
    remaining: number,
    limit: number,
    dock: string,
    multi: boolean,
    fromDock: boolean,
    win: Interval[] | null,
  ): { start: number; end: number; mowed: number; workStart: number } | Fail {
    const req = j.request;
    const entry = req.entryNodeId as string;
    const dockNode = this.np.nodeOf(dock);
    const dockPath = dockNode ? this.np.net.path(entry, dockNode, true) : null;
    const backPath = dockNode ? this.np.net.path(dockNode, entry, true) : null;
    if (!dockNode || !dockPath || !backPath) return { why: "no_path" };
    const dockMin = travelMin(dockPath.lengthM, this.motion);
    // A robot that cannot work a minute between two dock visits.
    if (this.full - 2 * dockMin - this.reserve < 1) return { why: "no_path" };
    // Hour slots: leaves so that it reaches the parcel when its first piece
    // begins (waiting where it is meanwhile).
    if (win) {
      const snap = this.save();
      const trial = this.approach(j, remaining, dock, dockNode, dockMin, backPath, fromDock);
      const arrive = this.t;
      this.restore(snap);
      if (isFail(trial)) return trial;
      const first = nextPiece(win, arrive, this.minPiece(j, remaining), limit - dockMin);
      if (!first) return { why: "slots" };
      this.waitUntil(this.t + first.start - arrive);
    }
    const start = this.t;
    const way = this.approach(j, remaining, dock, dockNode, dockMin, backPath, fromDock);
    if (isFail(way)) return way;
    let stops = way.stops;
    let lengthM = way.lengthM;
    const tankMin = j.tanks > 0 ? j.workMin / j.tanks : null;
    let tankLeft = tankMin;
    let mowed = 0;
    let workStart: number | null = null;
    for (;;) {
      let room = limit - this.t - dockMin;
      if (win) {
        // Only inside a slot, and a piece no shorter than the shortest.
        const w = win.find((x) => x.start <= this.t && this.t < x.end);
        room = w ? Math.min(room, w.end - this.t) : 0;
        if (room < this.minPiece(j, remaining - mowed)) room = 0;
      }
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
      if (win) {
        // The slot is over (or the battery, or the tank): to the dock
        // station, charging (and filling) there, waiting for the next piece.
        const arrive = this.t + dockMin;
        const left = this.battery - dockMin;
        const fill = Math.max(tankEmpty ? V3_SPRAY_FILL_MIN : 0, chargeTo(left, this.motion));
        const next = nextPiece(
          win,
          arrive + fill + dockMin,
          this.minPiece(j, remaining - mowed),
          limit - dockMin,
        );
        if (!next) break; // no slot left today
        const away = Math.max(arrive + fill, next.start - dockMin);
        if (!this.isFree(dock, arrive, away)) return { why: "no_dock_place" };
        this.presence.push({ robotId: this.robotId, stationId: dock, start: arrive, end: away, own: true });
        this.legs.push({
          kind: tankEmpty ? "refill" : "charge",
          requestId: req.id,
          relocationId: null,
          stationId: dock,
          path: dockPath,
          fromNode: entry,
          toNode: dockNode,
          start: this.t,
          end: away + dockMin,
          lengthM: 2 * dockPath.lengthM,
        });
        this.t = away + dockMin;
        this.battery = this.full - dockMin;
        if (tankEmpty && tankMin !== null) tankLeft = tankMin;
        continue;
      }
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
      dockPath,
    });
    return { start, end: this.t, mowed, workStart: workStart ?? this.t };
  }

  // The robot's way to the parcel's entry before it works: from its night
  // station on the job's order (fromDock), a spraying's tank at the depot,
  // a charge where it is docked, the way there.
  private approach(
    j: DayJob,
    remaining: number,
    dock: string,
    dockNode: string,
    dockMin: number,
    backPath: Path,
    fromDock: boolean,
  ): { stops: number; lengthM: number } | Fail {
    const req = j.request;
    const entry = req.entryNodeId as string;
    const way = { stops: 0, lengthM: 0 };
    // Resumed from its night station: the order.dock route back, in the order.
    if (fromDock && this.node === dockNode) {
      const minutes = travelMin(backPath.lengthM, this.motion);
      this.leave();
      this.legs.push({
        ...workLeg(req.id, entry, this.t, this.t + minutes),
        path: backPath,
        fromNode: dockNode,
        lengthM: backPath.lengthM,
      });
      this.t += minutes;
      this.battery -= minutes * TRAVEL_DRAIN;
      this.node = entry;
    }
    // A spraying fills its tank at the depot unless the day starts there.
    if (req.spray && !fromDock) {
      const fresh =
        this.node === dockNode &&
        !this.sprayed &&
        this.node === this.startNode &&
        this.legs.length === 0;
      if (!fresh) {
        const r = this.go(dockNode, this.reserve, null, dock);
        if (!r) return { why: "no_path" };
        way.stops += r.stops.length;
        way.lengthM += r.lengthM;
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
    const go = this.go(entry, dockMin + this.reserve, null, null);
    if (!go) return { why: "no_path" };
    way.stops += go.stops.length;
    way.lengthM += go.lengthM;
    return way;
  }

  // The shortest piece of a job in a slot: all of it for a spraying.
  private minPiece(j: DayJob, left: number): number {
    return j.contiguous ? left : Math.min(MIN_PIECE_MIN, left);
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
      issues: this.issues,
    };
  }
}

// The most robots docked at once within [from, to), each robot counted once
// at an instant (a hold and a charge inside it are one place).
function peakOf(found: Presence[], from: number, to: number): number {
  const byRobot = new Map<string, [number, number][]>();
  for (const p of found) {
    const s = Math.max(p.start, from);
    const e = Math.min(p.end, to);
    if (e <= s) continue;
    const list = byRobot.get(p.robotId) ?? [];
    list.push([s, e]);
    byRobot.set(p.robotId, list);
  }
  const events: [number, number][] = [];
  for (const list of byRobot.values()) {
    list.sort((a, b) => a[0] - b[0]);
    let [cs, ce] = list[0];
    for (const [s, e] of list.slice(1)) {
      if (s <= ce) ce = Math.max(ce, e);
      else {
        events.push([cs, 1], [ce, -1]);
        [cs, ce] = [s, e];
      }
    }
    events.push([cs, 1], [ce, -1]);
  }
  events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let n = 0;
  let most = 0;
  for (const [, d] of events) {
    n += d;
    most = Math.max(most, n);
  }
  return most;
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
