// The fleet planner's rule engine planner-v2
// (docs/superpowers/specs/2026-12-03-filo-planlayici-design.md §5.3–5.4;
// multi-service: docs/superpowers/specs/2026-12-03-coklu-hizmet-design.md §5.7).
// A mowing job is planned exactly as under planner-v1.
// Pure: the same input gives the same plan on any machine and time zone. Every
// list is walked in a fixed order (deadline, creation, id; robot id; day).
//
// Rules, in the order of the design:
// 1. Locked, committed and dispatched assignments are fixed (an event run also
//    keeps the proposals it does not have to touch). A lock is never changed:
//    when its day or robot no longer works, ops gets a warning.
// 2. Waiting requests by last day, the older first.
// 3. Each takes the earliest day and robot that can do it: the robot's model
//    can do the service (and is the request's model, if it names one); the
//    parcel is within the station's range; the day's weather is not
//    unsuitable (risky only when no suitable or unknown day is left before
//    the last day); the job fits the robot's day (07:00–19:00, travel,
//    battery and charging) and the station's charging places.
// 4. A robot's day runs from the parcel nearest to its station.
// 5. A request that misses its last day still takes its earliest day
//    (deadline_missed); one that fits nowhere is capacity (or weather, when
//    only the weather stood in the way).
// 6. Every assignment carries its reason.
// A job longer than a robot's day runs on consecutive days with the same
// robot, which takes no other work on those days (owner decision 6).
//
// planner-v2 (multi-service):
// - A job's time by its work mode: area / the (service, model) rate, plus the
//   refill trips of a spraying tank; trees / trees per hour; a rental's
//   window with the way there and back.
// - Hourly rentals are fixed: placed first on their window (only the robot is
//   chosen; it is busy only for the window and the way), flexible jobs around
//   them. The weather never moves a rental (ops gets it).
// - Only robots with the service's attachment, and for spraying a station
//   with chemical storage (and the request's product, when some station has
//   it). Spraying commits only with an approved, valid prescription and the
//   product at the robot's station; it goes out only with its tanks prepared
//   and the hourly check passed.
// - A spraying is never placed where its pre-harvest interval would cover a
//   rental of the parcel, nor a rental inside one (phi_conflict).
//
// planner-v3 (station network; docs/superpowers/specs/2026-12-05-istasyon-agi-design.md
// §6) when the input carries `network`: the same rules choose requests, days
// and robots; a network robot's reach, ways, days, charging places and
// nights come from v3.ts (the parcel is reached over approved paths, not as
// the crow flies; range_km is not used). A robot without state.transit, or
// whose home is not on the network, is planned home-centred as above. Without
// `network` nothing here changes (planner-v2, byte for byte).
//
// A robot that refused today's job because it was charging takes no work
// until it is ready (ready_at + 10 minutes, or the model's charge time from
// the refusal); ready only after working hours, it is off for the day. Any
// other refusal or failure keeps it off for the day.

import { chargeMinutes, haversineKm, travelMinutes, workMinutes } from "./geo.ts";
import { StationNetwork, reserveMin } from "./network.ts";
import { type Interval, MIN_PIECE_MIN, allowedIntervals, nextPiece } from "./slots.ts";
import { dayOfMin, dayStartMin, dayString, isoOf, localMinute, parseDay, toMin } from "./time.ts";
import {
  type DayJob,
  type DayPlan,
  type Presence,
  NetworkPlanning,
  RELOCATION_U_MIN,
  RELOCATION_UTIL_MAX,
  RELOCATION_WINDOW_DAYS,
  type Window,
  expiredProposals,
  relocationAllowed,
} from "./v3.ts";
import {
  METHOD_VERSION,
  METHOD_VERSION_SLOTS,
  METHOD_VERSION_V3,
  METHOD_VERSION_V3_SLOTS,
  type RelocationDay,
  type RelocationProposal,
  type Assignment,
  type AssignmentStatus,
  type DayVerdict,
  type ModelSpec,
  type PlannedAssignment,
  type PlannerInput,
  type PlannerOutput,
  type Request,
  type Slot,
  type Station,
  type Robot,
  type RobotDownReason,
  type Warning,
} from "./types.ts";

// A relocation's new home must have a place this many days after its walk.
const RELOCATION_ROOM_DAYS = 3;

// The longest job the planner spreads over consecutive days.
export const MAX_JOB_DAYS = 14;
// How many eliminated candidates a reason keeps.
const MAX_REJECTED = 12;
// A spraying refill at the station (minutes, besides the way).
export const SPRAY_FILL_MIN = 15;
// A rental robot is at the parcel's entry this long before the window.
export const RENTAL_EARLY_MIN = 20;
// Margin on a charging robot's own ready time (design 2026-12-03-robot-aksam-donus §2).
export const READY_MARGIN_MIN = 10;
// The planner runs every ten minutes: a job over days is paused this much
// before its day's planned end (and a robot paused by the planner is not
// resumed then), so that the robot is docked by the end of working hours
// (design 2026-12-06-calisma-saatleri §5).
export const PAUSE_LEAD_MIN = 10;
// A network robot's planned day ends this much before the end of working
// hours (one planner run): a robot a few minutes behind its plan is still
// docked by the end (found by the fleet sim: a job planned to end at 23:51
// with a 6-minute walk to its night station ran 6 minutes over; the run at
// 23:50 found it on time, the next was at midnight and the robot docked
// after it). Home-centred robots (planner-v2) keep the end of working hours.
export const DAY_END_MARGIN_MIN = 10;
// A robot paused between two hour slots is resumed this much before the next
// slot begins (its way back to the parcel).
export const RESUME_LEAD_MIN = 10;

interface Span {
  day: number;
  start: number;
  end: number;
}

// A home-centred robot day being laid out: the clock at the station, the
// battery left; depart: when it first left for the job (hour slots).
interface SimState {
  cursor: number;
  battery: number;
  depart?: number;
}

interface Charge {
  robotId: string;
  start: number;
  end: number;
}

interface Job {
  request: Request;
  workMin: number;
  travelMin: number;
  distanceKm: number;
}

interface Placed {
  job: Job;
  robotId: string;
  // The open assignment this placement comes from.
  from: Assignment | null;
  locked: boolean;
  status: AssignmentStatus;
  spans: Span[];
  seq: number | null;
  // Kept hours that are not laid out again (today's, dispatched, multi-day).
  frozen: boolean;
  reason: Record<string, unknown>;
  // The pass it was placed in (hour slots: suitable takes ok slots only);
  // absent: kept from an earlier run (ok and risky slots).
  pass?: Pass;
  // planner-v3 repairDocks: laid out to start no earlier (minute).
  notBefore?: number;
}

interface RobotCtx {
  robot: Robot;
  station: Station;
  spec: ModelSpec;
}

// One robot's day: its single-day jobs, or the job spread over days.
interface RobotDay {
  placed: Placed[];
  // Fixed windows (rentals): the day's other jobs go around them.
  reserved: Placed[];
  exclusive: Placed | null;
  // Busy all day (an open mission the planner did not send).
  blocked: boolean;
}

interface Layout {
  spans: Map<Placed, Span>;
  charges: Charge[];
  // planner-v3: the robot day on the network.
  plan?: DayPlan;
}

type Pass = "suitable" | "risky" | "late" | "any";

const PASS_OK: Record<Pass, (v: DayVerdict) => boolean> = {
  suitable: (v) => v === "suitable" || v === null,
  risky: (v) => v !== "unsuitable",
  late: (v) => v !== "unsuitable",
  any: () => true,
};

function compareRequests(a: Request, b: Request): number {
  return (
    a.deadline.localeCompare(b.deadline) ||
    a.createdAt.localeCompare(b.createdAt) ||
    a.id.localeCompare(b.id)
  );
}

function slotsOf(spans: Span[]): Slot[] {
  return spans.map((s) => ({
    day: dayString(s.day),
    start: isoOf(s.start),
    end: isoOf(s.end),
  }));
}

function spansOf(slots: Slot[]): Span[] {
  return slots.map((s) => ({
    day: parseDay(s.day),
    start: toMin(s.start),
    end: toMin(s.end),
  }));
}

function sameSlots(a: Slot[] | null, b: Slot[] | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.length === b.length &&
    a.every(
      (s, i) =>
        s.day === b[i].day &&
        toMin(s.start) === toMin(b[i].start) &&
        toMin(s.end) === toMin(b[i].end),
    )
  );
}

export function plan(input: PlannerInput): PlannerOutput {
  return new Planner(input).run();
}

class Planner {
  private readonly nowMin: number;
  private readonly today: number;
  private readonly lastDay: number;
  private readonly firstFreeDay: number;
  private readonly robots = new Map<string, RobotCtx>();
  private readonly days = new Map<string, RobotDay>();
  // Charging intervals per station and day.
  private readonly charges = new Map<string, Charge[]>();
  private readonly warnings: Warning[] = [];
  private readonly placed = new Map<string, Placed>();
  // Locks kept as they are (not laid out by this run).
  private readonly heldLocks: Assignment[] = [];
  // Requests this run leaves alone (in progress, new in an event run).
  private readonly skipped = new Set<string>();
  // Charging robots: the minute they can work again today (only while ahead).
  private readonly readyAt = new Map<string, number>();
  // planner-v3 (null: planner-v2).
  private readonly v3: NetworkPlanning | null = null;
  private readonly relocationDays: RelocationDay[] = [];
  // Robots out on a job past its planned days (keepDispatched).
  private readonly overruns = new Map<string, Placed>();
  // A request a robot day refused for want of a night place (no_berth).
  private readonly berthMiss = new Map<string, { robotId: string; day: number }>();
  // Why the last network layout failed.
  private lastWhy: string | null = null;

  constructor(private readonly input: PlannerInput) {
    this.nowMin = toMin(input.now);
    this.today = dayOfMin(this.nowMin);
    this.lastDay = this.today + input.horizonDays;
    this.firstFreeDay = this.today + (input.nightlyDone ? 2 : 1);
    const stations = new Map(input.stations.map((s) => [s.id, s]));
    if (input.network) {
      const net = new StationNetwork(input.network, input.stations);
      this.v3 = new NetworkPlanning(this.v3Host(), net, input.stations);
      for (const id of [...net.noHeading].sort())
        this.warn("station_no_heading", null, null, { station_id: id });
    }
    for (const robot of [...input.robots].sort((a, b) => a.id.localeCompare(b.id))) {
      if (!robot.active) continue;
      if (this.v3 && robot.transitFailed) {
        // Off the plan until it docks again, or ops marks it at a station.
        this.warn("transit_failed", null, robot.id, {
          current_station_id: robot.currentStationId ?? null,
        });
        if (robot.relocation?.status === "in_progress")
          this.warn("relocation_failed", null, robot.id, { relocation_id: robot.relocation.id });
        continue;
      }
      const station = robot.stationId ? stations.get(robot.stationId) : undefined;
      if (!station || !robot.spec) {
        this.warn("robot_no_station", null, robot.id, {
          station: station !== undefined,
          model_figures: robot.spec !== null,
        });
        continue;
      }
      this.robots.set(robot.id, { robot, station, spec: robot.spec });
      const ready = this.readyMinute(robot, robot.spec);
      if (ready !== null && ready > this.nowMin) this.readyAt.set(robot.id, ready);
      if (this.v3) this.joinNetwork({ robot, station, spec: robot.spec });
    }
  }

  // --- planner-v3 -----------------------------------------------------------

  private v3Host() {
    const today = () => this.today;
    const nowMin = () => this.nowMin;
    const lastDay = () => this.lastDay;
    return {
      get today() {
        return today();
      },
      get nowMin() {
        return nowMin();
      },
      get lastDay() {
        return lastDay();
      },
      dayStart: (day: number) => this.dayStart(day),
      dayEnd: (day: number) => this.dayEnd(day) - DAY_END_MARGIN_MIN,
      notBefore: (robotId: string, day: number, from: number) => this.notBefore(robotId, day, from),
      hasWork: (robotId: string, day: number) => this.hasWork(robotId, day),
      keptWork: (robotId: string, day: number) => {
        const rd = this.days.get(`${robotId}|${day}`);
        return !!rd && (rd.exclusive !== null || rd.placed.some((p) => p.frozen));
      },
      homeCentredPresence: (stationId: string, day: number) =>
        this.homeCentredPresence(stationId, day),
    };
  }

  private hasWork(robotId: string, day: number): boolean {
    const rd = this.days.get(`${robotId}|${day}`);
    return (
      !!rd &&
      (rd.blocked || rd.exclusive !== null || rd.placed.length > 0 || rd.reserved.length > 0)
    );
  }

  // A robot on the network, or home-centred with the reason.
  private joinNetwork(ctx: RobotCtx) {
    const v3 = this.v3 as NetworkPlanning;
    const { robot, station } = ctx;
    if (robot.transit !== true) {
      this.warn("robot_no_transit", null, robot.id);
      return;
    }
    if (station.hasHeading === false) {
      this.warn("station_no_heading", null, robot.id, { station_id: station.id });
      return;
    }
    if (!v3.nodeOf(station.id)) {
      this.warn("no_path", null, robot.id, { why: "home_not_in_network", station_id: station.id });
      return;
    }
    // Docked where the network does not dock: today starts from home.
    const cur = robot.currentStationId;
    if (cur && cur !== station.id && !v3.nodeOf(cur)) {
      if (v3.stations.get(cur)?.hasHeading === false)
        this.warn("station_no_heading", null, robot.id, { station_id: cur, current: true });
      else
        this.warn("no_path", null, robot.id, {
          why: "current_station_not_in_network",
          station_id: cur,
        });
    }
    v3.addRobot(ctx);
  }

  private net(ctx: RobotCtx): NetworkPlanning | null {
    return this.v3 && this.v3.robots.has(ctx.robot.id) ? this.v3 : null;
  }

  // Robots living at each station: now, or after their planned relocation.
  private homeCounts(after: boolean): Map<string, number> {
    const count = new Map<string, number>();
    for (const ctx of this.robots.values()) {
      const moved = after ? this.v3?.relocations.get(ctx.robot.id) : undefined;
      const home = moved ? moved.relocation.toStationId : ctx.station.id;
      count.set(home, (count.get(home) ?? 0) + 1);
    }
    return count;
  }

  // The larger of the two counts per station.
  private homesMost(): Map<string, number> {
    const now = this.homeCounts(false);
    const later = this.homeCounts(true);
    const out = new Map<string, number>();
    for (const id of new Set([...now.keys(), ...later.keys()]))
      out.set(id, Math.max(now.get(id) ?? 0, later.get(id) ?? 0));
    return out;
  }

  // More robots live (or will live, after a relocation) at a station than it
  // has places (design §6.4).
  private homeOverbooked() {
    const v3 = this.v3 as NetworkPlanning;
    const count = this.homesMost();
    for (const [id, n] of [...count.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      const st = v3.stations.get(id);
      if (st && n > st.chargeSlots)
        this.warn("capacity", null, null, {
          why: "home_overbooked",
          station_id: id,
          robots: n,
          charge_slots: st.chargeSlots,
        });
    }
  }

  // A home-centred robot of a network org is docked at home whenever it is
  // not out on a job (and charges at home inside its jobs).
  private homeCentredPresence(stationId: string, day: number): Presence[] {
    const out: Presence[] = [];
    for (const ctx of [...this.robots.values()].sort((a, b) =>
      a.robot.id.localeCompare(b.robot.id),
    )) {
      if (this.net(ctx) || ctx.station.id !== stationId) continue;
      const rd = this.days.get(`${ctx.robot.id}|${day}`);
      const busy = rd
        ? [...rd.placed, ...rd.reserved, ...(rd.exclusive ? [rd.exclusive] : [])]
            .map((p) => p.spans.find((s) => s.day === day))
            .filter((s): s is Span => s !== undefined)
            .sort((a, b) => a.start - b.start)
        : [];
      let t = dayStartMin(day);
      const add = (start: number, stop: number) => {
        if (stop > start)
          out.push({ robotId: ctx.robot.id, stationId, start, end: stop, own: true });
      };
      for (const s of busy) {
        add(t, s.start);
        t = Math.max(t, s.end);
      }
      add(t, dayStartMin(day + 1));
      for (const c of this.charges.get(this.chargeKey(stationId, day)) ?? [])
        if (c.robotId === ctx.robot.id) add(c.start, c.end);
    }
    return out;
  }

  private dayJob(ctx: RobotCtx, p: Placed, day: number | null): DayJob {
    return {
      request: p.job.request,
      workMin: p.job.workMin,
      tanks: this.tanks(ctx, p.job.request),
      frozen: p.frozen
        ? (p.spans.find((s) => (day === null ? s.day >= this.today : s.day === day)) ?? null)
        : null,
      dispatched: p.status === "dispatched",
      dock: p.from?.dockStationId ?? null,
      ...(this.input.hourSlotsBy || p.notBefore !== undefined
        ? {
            win: (d: number) => this.slotsFrom(p, d),
            contiguous: this.contiguous(p.job.request),
          }
        : {}),
    };
  }

  // A job's hour slots on `day`, from its notBefore on (repairDocks).
  private slotsFrom(p: Placed, day: number): Interval[] | null {
    const win = this.win(p.job.request, day, p.pass);
    const t = p.notBefore;
    if (t === undefined) return win;
    return (win ?? [{ start: this.dayStart(day), end: this.dayEnd(day) }])
      .filter((w) => w.end > t)
      .map((w) => ({ start: Math.max(w.start, t), end: w.end }));
  }

  // planner-v3 layOut: the robot day on the network.
  private layOutNet(
    v3: NetworkPlanning,
    ctx: RobotCtx,
    day: number,
    jobs: Placed[],
    limit: number,
    extra: Placed | null,
  ): Layout | null {
    // A frozen job without a span this day is not this day's.
    const dayJobs = jobs
      .map((p) => ({ p, j: this.dayJob(ctx, p, day) }))
      .filter((x) => !x.p.frozen || x.j.frozen !== null);
    const windows: Window[] = [
      ...this.robotDay(ctx.robot.id, day).reserved,
      ...(extra ? [extra] : []),
    ]
      .map((p) => ({ p, span: p.spans.find((s) => s.day === day) }))
      .filter((x): x is { p: Placed; span: Span } => x.span !== undefined)
      .map((x) => ({ request: x.p.job.request, span: x.span, travelMin: x.p.job.travelMin }));
    const r = v3.layDay(
      ctx,
      day,
      dayJobs.map((x) => x.j),
      windows,
      limit,
    );
    if ("why" in r) {
      this.lastWhy = r.why;
      return null;
    }
    const spans = new Map<Placed, Span>();
    for (const p of jobs) {
      if (p.frozen) continue;
      const s = r.spans.get(p.job.request.id);
      if (s) spans.set(p, s);
    }
    return { spans, charges: [], plan: r.plan };
  }

  // Approved self relocations get their day: the robot's earliest day
  // without kept work; it takes no work then and sleeps at the target
  // (design §6.5). One walking now holds today. A new day is chosen by the
  // nightly run only (found by the fleet sim, package D): an event run keeps
  // the proposals, which held the robot's days and its target's places, so
  // the first run after an approval chose a day past all of them, and that
  // day held. A new day is never today, and the nightly run lays tomorrow
  // out anyway.
  private planRelocations() {
    const v3 = this.v3 as NetworkPlanning;
    for (const id of [...v3.robots.keys()].sort()) {
      const ctx = v3.robots.get(id) as RobotCtx;
      const rel = ctx.robot.relocation;
      if (!rel || rel.mode !== "self" || rel.status === "proposed") continue;
      if (rel.status === "in_progress") {
        v3.relocations.set(id, { relocation: rel, day: this.today });
        this.robotDay(id, this.today).blocked = true;
        continue;
      }
      if (!v3.routeBetween(ctx, ctx.station.id, rel.toStationId)) {
        this.warn("no_path", null, id, { why: "relocation_unreachable", relocation_id: rel.id });
        continue;
      }
      const days: number[] = [];
      const kept = rel.plannedDay ? parseDay(rel.plannedDay) : null;
      if (this.input.mode !== "nightly") {
        // An event run keeps the nightly run's day as it is.
        if (kept === null || kept < this.today || kept > this.lastDay) continue;
        if (kept !== this.today && (this.hasWork(id, kept) || this.robotDown(ctx, kept))) {
          // Work came on that day (a lock ops added, a kept job): told, and
          // the next nightly run chooses a new day.
          this.warn("capacity", null, id, {
            why: "no_relocation_day",
            relocation_id: rel.id,
            day: dayString(kept),
          });
          continue;
        }
        v3.relocations.set(id, { relocation: rel, day: kept });
        v3.forget(id);
        this.robotDay(id, kept).blocked = true;
        this.relocationDays.push({
          relocationId: rel.id,
          robotId: id,
          day: dayString(kept),
          fromStationId: rel.fromStationId,
          toStationId: rel.toStationId,
        });
        continue;
      }
      // The day an earlier run chose holds when it has come (B2: the walk
      // starts on it); a new day is never today.
      if (kept !== null && kept >= this.today && kept <= this.lastDay) days.push(kept);
      for (let d = this.today + 1; d <= this.lastDay; d++) if (d !== kept) days.push(d);
      // The first free day it can walk: charging stops with a place, there
      // within working hours, a place for the night at the target.
      let day: number | undefined;
      for (const d of days) {
        if (this.hasWork(id, d) || this.robotDown(ctx, d)) continue;
        v3.relocations.set(id, { relocation: rel, day: d });
        v3.forget(id);
        // Its new home has a place for it on the days after (found by the
        // fleet sim, package D: a kept job docking there all day); the kept
        // jobs reach at most a few days ahead, later days are planned around
        // it.
        const room = () => {
          const last = Math.min(this.lastDay, d + RELOCATION_ROOM_DAYS);
          for (let after = d + 1; after <= last; after++) {
            const free = v3.free(rel.toStationId, dayStartMin(after), dayStartMin(after + 1), id);
            if (!free) return false;
          }
          return true;
        };
        if (!v3.plan(id, d).issues.some((x) => x.code === "relocation_failed") && room()) {
          day = d;
          break;
        }
        v3.relocations.delete(id);
        v3.forget(id);
      }
      if (day === undefined) {
        this.warn("capacity", null, id, { why: "no_relocation_day", relocation_id: rel.id });
        continue;
      }
      this.robotDay(id, day).blocked = true;
      this.relocationDays.push({
        relocationId: rel.id,
        robotId: id,
        day: dayString(day),
        fromStationId: rel.fromStationId,
        toStationId: rel.toStationId,
      });
    }
  }

  // Kept days a run does not lay out again: their legs on the network.
  // exclusiveOnly: the kept jobs over days only, before the free requests are
  // placed, so their dock and night stations' places are taken first (found
  // by the fleet sim: laid out after, a new job docked where a kept job
  // charges all day).
  // Days with a dispatched job come first: their dock stations are the
  // orders' (order.dock), not chosen, and a kept job that chooses another
  // dock station counts their places (found by the fleet sim: a committed
  // job's own dock station was full, a dispatched job of a robot laid out
  // after it held the other, which looked free; three robots on two places).
  private frozenNetDays(exclusiveOnly = false) {
    const v3 = this.v3 as NetworkPlanning;
    const seen = new Set<Placed>();
    const dispatched = (key: string, rd: RobotDay) =>
      rd.exclusive?.status === "dispatched" ||
      rd.placed.some((p) => p.frozen && p.status === "dispatched") ||
      (Number(key.split("|")[1]) === this.today && this.overruns.has(key.split("|")[0]));
    const order = [...this.days.entries()]
      .map(([key, rd]) => ({ key, rd, first: dispatched(key, rd) }))
      .sort((a, b) => Number(b.first) - Number(a.first) || a.key.localeCompare(b.key))
      .map((x) => [x.key, x.rd] as const);
    for (const [key, rd] of order) {
      const [robotId, dayStr] = key.split("|");
      const day = Number(dayStr);
      const ctx = this.robots.get(robotId);
      if (!ctx || !this.net(ctx) || day < this.today || day > this.lastDay) continue;
      if (rd.exclusive) {
        const p = rd.exclusive;
        if (!seen.has(p) && !v3.hasExplicit(robotId, day)) {
          seen.add(p);
          // Its issues (no_berth) are reported with the final plan.
          v3.frozenMulti(ctx, this.dayJob(ctx, p, null), p.spans);
        }
        continue;
      }
      // A job run past its planned days (found by the fleet sim, package D):
      // today the robot is still at it, docking at its dock station and
      // sleeping there (the order goes on tomorrow), as a kept day of a job
      // over days; its places held before the free requests are placed.
      const over = day === this.today ? this.overruns.get(robotId) : undefined;
      if (over && !v3.hasExplicit(robotId, day)) {
        const span = {
          day,
          start: Math.max(this.nowMin, this.dayStart(day)),
          end: this.dayEnd(day, robotId),
        };
        if (span.end > span.start)
          v3.frozenMulti(ctx, { ...this.dayJob(ctx, over, null), frozen: span }, [span], true);
        continue;
      }
      if (exclusiveOnly || v3.hasExplicit(robotId, day)) continue;
      if (!rd.placed.some((p) => p.frozen) && rd.reserved.length === 0) continue;
      const layout =
        this.layOut(ctx, day, rd.placed) ??
        this.layOut(ctx, day, rd.placed, Number.MAX_SAFE_INTEGER);
      if (layout?.plan) v3.setPlan(layout.plan);
    }
  }

  // A committed job of today keeps its hours and holds its dock station's
  // place even when the station has none left (setFrozenWay): since it was
  // laid out, a dispatched job's order docks there, or a robot must charge
  // there (found by the fleet sim: a committed job held a third place at a
  // two-place station where a robot sent out before charged and another
  // lived). Such a job (not sent, not locked, one day) is laid out again on
  // its robot's day, at its hours or from when a place frees at that
  // station, else placed as a free request (another robot, or another day).
  // The last laid out first (frozenNetDays' order), one at a time.
  private repairDocks() {
    const v3 = this.v3 as NetworkPlanning;
    const done = new Set<string>();
    for (;;) {
      const over = new Set(
        v3
          .overbooked(this.homesMost())
          .filter(([, day]) => day === this.today)
          .map(([stationId]) => stationId),
      );
      if (over.size === 0) return;
      let pick: { p: Placed; dock: string } | null = null;
      for (const p of this.placed.values()) {
        const id = p.job.request.id;
        if (p.status !== "committed" || p.locked || !p.frozen || done.has(id)) continue;
        const span = p.spans[0];
        if (p.spans.length !== 1 || span.day !== this.today) continue;
        const ctx = this.robots.get(p.robotId);
        if (!ctx || !this.net(ctx)) continue;
        const dock = v3.plan(p.robotId, this.today).ways.get(id)?.dockId ?? null;
        if (!dock || !over.has(dock)) continue;
        const start = Math.max(this.nowMin, span.start);
        if (span.end <= start || v3.free(dock, start, span.end, p.robotId)) continue;
        const later =
          pick === null ||
          p.robotId > pick.p.robotId ||
          (p.robotId === pick.p.robotId && span.start > pick.p.spans[0].start);
        if (later) pick = { p, dock };
      }
      if (!pick) return;
      done.add(pick.p.job.request.id);
      this.layOutAgain(v3, pick.p, pick.dock);
    }
  }

  private layOutAgain(v3: NetworkPlanning, p: Placed, dock: string) {
    const ctx = this.robots.get(p.robotId) as RobotCtx;
    const day = this.today;
    const rd = this.robotDay(p.robotId, day);
    const rest = rd.placed.filter((x) => x !== p);
    const from = Math.max(this.nowMin, p.spans[0].start);
    p.frozen = false;
    for (const t of [from, ...v3.leavesAt(dock, day, from, p.robotId)]) {
      p.notBefore = t;
      const layout = this.layOut(ctx, day, [...rest, p]);
      if (!layout?.spans.has(p)) continue;
      this.settle(ctx, day, layout);
      // Its new hours are kept as they are from here on.
      delete p.notBefore;
      p.frozen = true;
      p.reason = { rule: "kept", why: "dock_full", station_id: dock };
      return;
    }
    delete p.notBefore;
    rd.placed = rest;
    this.placed.delete(p.job.request.id);
    const layout =
      this.layOut(ctx, day, rest) ?? this.layOut(ctx, day, rest, Number.MAX_SAFE_INTEGER);
    if (layout) this.settle(ctx, day, layout);
    else v3.dropPlan(p.robotId, day);
    this.placeFree(p.job.request, p.from, day);
  }

  // Robot utilization over the next RELOCATION_WINDOW_DAYS days.
  private utilization(robotId: string): number {
    let busy = 0;
    for (const p of this.placed.values()) {
      if (p.robotId !== robotId) continue;
      for (const s of p.spans)
        if (s.day > this.today && s.day <= this.today + RELOCATION_WINDOW_DAYS)
          busy += s.end - s.start;
    }
    const avail = RELOCATION_WINDOW_DAYS * (this.input.workEndHour - this.input.workStartHour) * 60;
    return avail > 0 ? busy / avail : 1;
  }

  // Relocation proposals of the nightly run (design §6.5).
  private proposals(expired: Set<string>): RelocationProposal[] {
    const v3 = this.v3 as NetworkPlanning;
    const input = this.input;
    if (input.mode !== "nightly") return [];
    const robots = [...v3.robots.values()].sort((a, b) => a.robot.id.localeCompare(b.robot.id));
    const groups = new Map<string, RobotCtx[]>();
    for (const r of robots) {
      const list = groups.get(r.station.id) ?? [];
      list.push(r);
      groups.set(r.station.id, list);
    }
    const homes = [...groups.keys()].sort();
    const unmet = new Map<string, { request: Request; minutes: number }[]>();
    for (const request of [...input.requests].sort(compareRequests)) {
      const entry = request.entryNodeId;
      if (!entry || !v3.net.nodes.has(entry)) continue;
      // The station nearest over the network; only a group's home counts.
      let best: { station: string; m: number } | null = null;
      for (const [sid, node] of [...v3.net.stationNode.entries()].sort((a, b) =>
        a[0].localeCompare(b[0]),
      )) {
        const m = v3.net.lengthM(entry, node);
        if (m !== null && (best === null || m < best.m)) best = { station: sid, m };
      }
      if (!best || !groups.has(best.station)) continue;
      const able = robots.filter((c) => this.ableAnywhere(c, request));
      if (able.length === 0) continue;
      if (!this.unmetForRobots(request, best.station, able)) continue;
      const minutes = Math.min(...able.map((c) => this.job(c, request).workMin));
      const list = unmet.get(best.station) ?? [];
      list.push({ request, minutes });
      unmet.set(best.station, list);
    }
    const u = (home: string) => (unmet.get(home) ?? []).reduce((s, x) => s + x.minutes, 0);
    const util = new Map(robots.map((c) => [c.robot.id, this.utilization(c.robot.id)]));
    const out: RelocationProposal[] = [];
    const used = new Set<string>();
    const workday = (input.workEndHour - input.workStartHour) * 60;
    const targets = homes
      .filter((h) => u(h) >= RELOCATION_U_MIN)
      .sort((a, b) => u(b) - u(a) || a.localeCompare(b));
    const limits = {
      nowMin: this.nowMin,
      open: input.openRelocations ?? [],
      history: input.relocationHistory ?? [],
    };
    for (const target of targets) {
      const items = unmet.get(target) ?? [];
      const station = v3.stations.get(target);
      // The target keeps a place for the newcomer's nights (every robot that
      // lives there, after the relocations already planned).
      const living = this.homeCounts(true).get(target) ?? 0;
      if (!station || living + 1 > station.chargeSlots) continue;
      const donors = robots
        .filter(
          (c) =>
            c.station.id !== target &&
            !used.has(c.robot.id) &&
            u(c.station.id) < RELOCATION_U_MIN &&
            (util.get(c.robot.id) ?? 1) < RELOCATION_UTIL_MAX &&
            (!c.robot.relocation || expired.has(c.robot.relocation.id)) &&
            relocationAllowed(c.robot.id, target, limits, expired) &&
            items.some((x) => this.ableAnywhere(c, x.request)),
        )
        .sort(
          (a, b) =>
            (util.get(a.robot.id) ?? 1) - (util.get(b.robot.id) ?? 1) ||
            a.robot.id.localeCompare(b.robot.id),
        );
      for (const c of donors) {
        const route = v3.routeBetween(c, c.station.id, target);
        if (!route) continue;
        const source = groups.get(c.station.id) ?? [];
        const srcUtil =
          source.reduce((s, r) => s + (util.get(r.robot.id) ?? 0), 0) / Math.max(1, source.length);
        const reason = {
          u_min_target: u(target),
          utilization_source: Math.round(srcUtil * 1000) / 1000,
          robot_utilization: Math.round((util.get(c.robot.id) ?? 0) * 1000) / 1000,
          services: [...new Set(items.map((x) => x.request.activity ?? "mowing"))].sort(),
          path_km: Math.round(route.lengthM) / 1000,
          charge_stops: route.stops.length,
          est_days: Math.ceil(u(target) / workday),
        };
        out.push({
          robotId: c.robot.id,
          fromStationId: c.station.id,
          toStationId: target,
          reason,
        });
        this.warn("relocation_proposed", null, c.robot.id, {
          from_station_id: c.station.id,
          to_station_id: target,
          u_min_target: u(target),
        });
        used.add(c.robot.id);
        break;
      }
    }
    return out;
  }

  // A request more robots living at `station` would meet (design §6.5, U):
  // unplaced for capacity, or placed after its last day, with a day in the
  // horizon the weather allows; no way to it counts only when the station
  // reaches it. Not: weather, the horizon, product, depot, price, phi.
  private unmetForRobots(request: Request, station: string, able: RobotCtx[]): boolean {
    if (this.skipped.has(request.id)) return false;
    const v3 = this.v3 as NetworkPlanning;
    const mine = this.warnings.filter((w) => w.requestId === request.id);
    const has = (code: Warning["code"]) =>
      mine.some((w) => w.code === code && w.detail.locked !== true);
    const placed = this.placed.has(request.id);
    let to = this.lastDay;
    if (placed) {
      if (!has("deadline_missed")) return false;
      to = Math.min(to, parseDay(request.deadline));
    } else if (has("no_path")) {
      if (!able.some((c) => v3.reach(c, request, station) === null)) return false;
    } else if (!has("capacity")) return false;
    const from = Math.max(parseDay(request.earliest), this.firstFreeDay);
    for (let d = from; d <= to; d++) if (this.verdict(request, d) !== "unsuitable") return true;
    return false;
  }

  // The robot could do the request from some station (model, attachment,
  // tank; the way aside).
  private ableAnywhere(ctx: RobotCtx, request: Request): boolean {
    if (!request.capabilities) return request.modelIds.includes(ctx.robot.modelId);
    if (!this.capability(ctx, request)) return false;
    return !request.spray || !!ctx.robot.tankL;
  }

  // When a robot that refused `charging` can work: its estimate plus the
  // margin, or the refusal plus the model's charge time. Null: no refusal,
  // or another reason keeps it off for the day anyway.
  private readyMinute(robot: Robot, spec: ModelSpec): number | null {
    const c = robot.charging;
    if (!c || this.downToday(robot) !== null) return null;
    if (c.readyAt) return toMin(c.readyAt) + READY_MARGIN_MIN;
    return toMin(c.rejectedAt) + spec.chargeMin;
  }

  // The first minute today the robot may start work (after `from`).
  private notBefore(robotId: string, day: number, from: number): number {
    const ready = day === this.today ? this.readyAt.get(robotId) : undefined;
    return ready === undefined ? from : Math.max(from, ready);
  }

  // --- small helpers -------------------------------------------------------

  private warn(
    code: Warning["code"],
    requestId: string | null,
    robotId: string | null,
    detail: Record<string, unknown> = {},
  ) {
    this.warnings.push({ code, requestId, robotId, detail });
  }

  private dayStart(day: number): number {
    return dayStartMin(day) + this.input.workStartHour * 60;
  }

  // The end of the planned day: the end of working hours; for a robot on the
  // station network (robotId given) one planner run before it
  // (DAY_END_MARGIN_MIN): its work, walks and charging stops are laid out by
  // it, and its evening pause is reckoned from it.
  private dayEnd(day: number, robotId?: string): number {
    const end = dayStartMin(day) + this.input.workEndHour * 60;
    return robotId !== undefined && this.v3?.robots.has(robotId) ? end - DAY_END_MARGIN_MIN : end;
  }

  private verdict(request: Request, day: number): DayVerdict {
    const activity = request.activity ?? "mowing";
    // workability-v3's day verdicts with the hour slots (not for a rental:
    // the owner's window keeps the older rules, design §2).
    if (request.workMode !== "hourly_rental") {
      const v3 = this.input.slotVerdictsBy?.[activity]?.[request.parcelId];
      const key = dayString(day);
      if (v3 && key in v3) return day === this.today ? this.todayVerdict(request, v3[key]) : v3[key];
    }
    const table = activity === "mowing" ? this.input.verdicts : this.input.verdictsBy?.[activity];
    return table?.[request.parcelId]?.[dayString(day)] ?? null;
  }

  // Today's verdict from the hours left (workability-v3 assesses today from
  // the next whole hour; near the end of the window too few hours make the
  // day unsuitable while its slots still hold the rest of today's work): ok
  // hours left keep it (risky when the day itself is not), risky hours make
  // it risky, none: the day's verdict.
  private todayVerdict(request: Request, day: DayVerdict): DayVerdict {
    const slots =
      this.input.hourSlotsBy?.[request.activity ?? "mowing"]?.[request.parcelId]?.[
        dayString(this.today)
      ];
    if (!slots) return day;
    const left = slots.filter((s) => toMin(s.end) > this.nowMin);
    if (left.some((s) => s.cls === "ok")) return day === "unsuitable" || day === null ? "risky" : day;
    if (left.length > 0) return "risky";
    return day;
  }

  // --- hour slots ------------------------------------------------------------

  // The run places jobs by hour slots (planner-v2.1 / planner-v3.1).
  private slotted(): boolean {
    return this.input.hourSlotsBy !== undefined || this.input.lightHolds !== undefined;
  }

  // The minutes of `day` a job may be worked in under `pass`: ok slots in the
  // first pass, ok and risky ones after it. Null: the whole working day (no
  // slots in the input, none for this parcel's day, the `any` pass, a
  // rental's fixed window).
  private win(request: Request, day: number, pass: Pass | undefined): Interval[] | null {
    const by = this.input.hourSlotsBy;
    if (!by || pass === "any" || request.workMode === "hourly_rental") return null;
    const slots = by[request.activity ?? "mowing"]?.[request.parcelId]?.[dayString(day)];
    if (!slots) return null;
    const out = allowedIntervals(slots, pass !== "suitable", this.dayStart(day), this.dayEnd(day));
    // workability-v3 assesses today from the next whole hour: a slot that
    // begins then also holds the hour under way (found by the fleet sim: a
    // robot at work was paused at every :10 and resumed at :50). The light
    // and spraying dispatch checks look at the hours from now.
    if (day === this.today && out.length > 0) {
      const next = Math.ceil(this.nowMin / 60) * 60;
      if (out[0].start === next && next > this.nowMin)
        out[0].start = Math.max(this.dayStart(day), next - 60);
    }
    return out;
  }

  // Spraying is worked in one run of consecutive slots; mowing and tillage
  // in pieces across them.
  private contiguous(request: Request): boolean {
    return (request.activity ?? "mowing") === "spraying" || !!request.spray;
  }

  private robotDay(robotId: string, day: number): RobotDay {
    const key = `${robotId}|${day}`;
    let rd = this.days.get(key);
    if (!rd) {
      rd = { placed: [], reserved: [], exclusive: null, blocked: false };
      this.days.set(key, rd);
    }
    return rd;
  }

  // Why the robot takes no work today. Silence counts only from the start of
  // the working day: a robot asleep at its dock overnight keeps today's
  // committed work, and at 07:00 a robot still silent loses it.
  private downToday(robot: Robot): RobotDownReason | null {
    if (
      robot.downToday === "offline" &&
      localMinute(this.nowMin) < this.input.workStartHour * 60
    )
      return null;
    return robot.downToday;
  }

  // The robot takes no new work that day.
  private robotDown(ctx: RobotCtx, day: number): boolean {
    if (day !== this.today) return false;
    const ready = this.readyAt.get(ctx.robot.id);
    return (
      this.downToday(ctx.robot) !== null ||
      ctx.robot.openMission?.pausedBy === "robot" ||
      (ready !== undefined && ready >= this.dayEnd(day, ctx.robot.id))
    );
  }

  private job(ctx: RobotCtx, request: Request): Job {
    const v3 = this.net(ctx);
    if (v3) {
      const route = this.homeRoute(v3, ctx, request);
      return {
        request,
        workMin: this.workMin(ctx, request, 0, false),
        travelMin: route ? route.travelMin + route.chargeMin : 0,
        distanceKm: route ? Math.round(route.lengthM) / 1000 : 0,
      };
    }
    const distanceKm = haversineKm(
      ctx.station.lat,
      ctx.station.lon,
      request.lat as number,
      request.lon as number,
    );
    const travelMin = travelMinutes(distanceKm, ctx.spec);
    return {
      request,
      workMin: this.workMin(ctx, request, travelMin),
      travelMin,
      distanceKm: Math.round(distanceKm * 1000) / 1000,
    };
  }

  // The (service, model, attachment) the robot would work with.
  private capability(ctx: RobotCtx, request: Request) {
    return request.capabilities?.find(
      (c) =>
        c.modelId === ctx.robot.modelId &&
        (c.attachmentModelId === null || c.attachmentModelId === ctx.robot.attachmentModelId),
    );
  }

  // The way from the robot's home to a parcel's entry (planner-v3).
  private homeRoute(v3: NetworkPlanning, ctx: RobotCtx, request: Request) {
    const from = v3.nodeOf(ctx.station.id);
    const entry = request.entryNodeId;
    if (!from || !entry) return null;
    const motion = {
      travelKmh: ctx.spec.travelKmh,
      batteryWorkMin: ctx.spec.batteryWorkMin,
      chargeMin: ctx.spec.chargeMin,
    };
    return v3.net.route(from, entry, ctx.spec.batteryWorkMin, motion, reserveMin(motion));
  }

  // Minutes of work at the parcel (§5.1 of the multi-service design).
  // planner-v3 lays a spraying's refill trips out as legs (fold false).
  private workMin(ctx: RobotCtx, request: Request, travelMin: number, fold = true): number {
    const cap = this.capability(ctx, request);
    if (request.workMode === "hourly_rental" && request.rental)
      return Math.max(
        1,
        Math.round((toMin(request.rental.end) - toMin(request.rental.start)) as number),
      );
    if (request.workMode === "per_tree")
      return Math.max(1, Math.ceil(((request.trees ?? 0) / (cap?.treesPerH ?? 1)) * 60));
    const rate = cap?.areaRateM2H ?? ctx.spec.mowRateM2H;
    let minutes = workMinutes(request.areaM2, {
      ...ctx.spec,
      mowRateM2H: rate,
    });
    const tanks = this.tanks(ctx, request);
    if (fold && tanks > 1) minutes += (tanks - 1) * (2 * travelMin + SPRAY_FILL_MIN);
    return minutes;
  }

  // Tanks of a spraying job on this robot (0: not spraying).
  private tanks(ctx: RobotCtx, request: Request): number {
    const spray = request.spray;
    if (!spray || !ctx.robot.tankL || ctx.robot.tankL <= 0) return 0;
    return Math.max(1, Math.ceil(Math.round(spray.mixL * 10) / 10 / ctx.robot.tankL));
  }

  // The robot's model can do the service (the attachment aside).
  private modelCapable(ctx: RobotCtx, request: Request): boolean {
    if (request.capabilities)
      return request.capabilities.some((c) => c.modelId === ctx.robot.modelId);
    return request.modelIds.includes(ctx.robot.modelId);
  }

  private capable(ctx: RobotCtx, request: Request): boolean {
    if (!request.capabilities) return request.modelIds.includes(ctx.robot.modelId);
    const cap = this.capability(ctx, request);
    if (!cap) return false;
    if (request.workMode === "per_tree" && !(cap.treesPerH && cap.treesPerH > 0)) return false;
    // Area work needs a rate: the pair's, else the model's mowing figure.
    if (
      (request.workMode ?? "area_coverage") === "area_coverage" &&
      !((cap.areaRateM2H ?? ctx.spec.mowRateM2H) > 0)
    )
      return false;
    const v3 = this.net(ctx);
    if (request.spray && v3) {
      // A depot the parcel reaches, with the product when a depot has it.
      if (!ctx.robot.tankL) return false;
      return !request.entryNodeId || v3.depot(request, ctx.spec) !== null;
    }
    if (request.spray) {
      if (!ctx.station.chemicalStorage || !ctx.robot.tankL) return false;
      // Where some station holds the product, only its robots.
      const stocked = Object.entries(request.spray.stockByStation).filter(
        ([, qty]) => qty >= request.spray!.productNeeded,
      );
      if (stocked.length > 0 && !stocked.some(([id]) => id === ctx.station.id)) return false;
    }
    return true;
  }

  // A spraying on `day` whose pre-harvest (or re-entry) interval would cover a
  // rental of the parcel (the job's end taken as the day's end).
  private phiBlocks(request: Request, day: number): boolean {
    if (!request.spray) return false;
    const from = this.dayStart(day);
    const until =
      this.dayEnd(day) + Math.max(request.spray.phiDays * 1440, request.spray.reiHours * 60);
    return this.input.requests.some(
      (r) =>
        r.parcelId === request.parcelId &&
        r.id !== request.id &&
        r.workMode === "hourly_rental" &&
        r.rental &&
        toMin(r.rental.end) > from &&
        toMin(r.rental.start) < until,
    );
  }

  // A rental inside a spraying's interval on its parcel.
  private rentalBlocked(request: Request): boolean {
    if (!request.rental) return false;
    const start = toMin(request.rental.start);
    const end = toMin(request.rental.end);
    return (this.input.sprayWindows?.[request.parcelId] ?? []).some((w) => {
      const sprayEnd = toMin(w.end);
      const until = sprayEnd + Math.max(w.phiDays * 1440, w.reiHours * 60);
      return end > sprayEnd - 24 * 60 && start < until;
    });
  }

  private inRange(ctx: RobotCtx, request: Request): boolean {
    const v3 = this.net(ctx);
    if (v3) return this.netReach(v3, ctx, request) === null;
    if (request.lat === null || request.lon === null) return false;
    const km = haversineKm(ctx.station.lat, ctx.station.lon, request.lat, request.lon);
    return km <= ctx.spec.rangeKm;
  }

  // Why a network robot cannot reach a parcel (null: it can), from its home
  // or from where an approved relocation takes it.
  private netReach(v3: NetworkPlanning, ctx: RobotCtx, request: Request): { why: string } | null {
    const home = v3.reach(ctx, request, ctx.station.id);
    if (!home) return null;
    const to = v3.relocations.get(ctx.robot.id)?.relocation.toStationId;
    if (to && home.why !== "no_entry_node" && !v3.reach(ctx, request, to)) return null;
    return home;
  }

  private newPlaced(ctx: RobotCtx, request: Request): Placed {
    return {
      job: this.job(ctx, request),
      robotId: ctx.robot.id,
      from: null,
      locked: false,
      status: "proposed",
      spans: [],
      seq: null,
      frozen: false,
      reason: {},
    };
  }

  // --- charging places -----------------------------------------------------

  private chargeKey(stationId: string, day: number) {
    return `${stationId}|${day}`;
  }

  // The earliest start at or after `from` when a charging place is free for
  // `need` minutes, counting the other robots' charges at the station.
  private chargeStart(ctx: RobotCtx, day: number, from: number, need: number, own: Charge[]) {
    const others = (this.charges.get(this.chargeKey(ctx.station.id, day)) ?? [])
      .filter((c) => c.robotId !== ctx.robot.id)
      .concat(own);
    let t = from;
    for (;;) {
      const overlapping = others.filter((c) => c.start < t + need && c.end > t);
      if (overlapping.length < ctx.station.chargeSlots) return t;
      t = Math.min(...overlapping.map((c) => c.end));
    }
  }

  private setCharges(ctx: RobotCtx, day: number, own: Charge[]) {
    const key = this.chargeKey(ctx.station.id, day);
    const rest = (this.charges.get(key) ?? []).filter((c) => c.robotId !== ctx.robot.id);
    this.charges.set(key, rest.concat(own));
  }

  // --- simulation ----------------------------------------------------------

  // From the station at `state.cursor` with `state.battery` minutes left:
  // goes out, mows up to `remaining` minutes (home to charge when the battery
  // runs out) and is back at the station by `limit`. Returns the minutes mowed.
  private mow(
    ctx: RobotCtx,
    day: number,
    job: Job,
    state: SimState,
    remaining: number,
    limit: number,
    own: Charge[],
    win: Interval[] | null = null,
    contiguous = false,
  ): number {
    if (win) return this.mowSlots(ctx, day, job, state, remaining, limit, own, win, contiguous);
    const { spec } = ctx;
    const travel = job.travelMin;
    // Charge first when the battery cannot do the job (or a full battery's worth).
    if (state.battery < Math.min(remaining, spec.batteryWorkMin)) {
      const need = chargeMinutes(state.battery, spec);
      const at = this.chargeStart(ctx, day, state.cursor, need, own);
      own.push({ robotId: ctx.robot.id, start: at, end: at + need });
      state.cursor = at + need;
      state.battery = spec.batteryWorkMin;
    }
    let mowed = 0;
    state.cursor += travel;
    for (;;) {
      const room = Math.max(0, limit - travel - state.cursor);
      const m = Math.min(remaining - mowed, state.battery, room);
      state.cursor += m;
      state.battery -= m;
      mowed += m;
      if (mowed >= remaining || m === 0 || state.battery > 0) break;
      // Out of battery: home, charge, back, if the day still has room.
      const need = chargeMinutes(0, spec);
      const at = this.chargeStart(ctx, day, state.cursor + travel, need, own);
      if (at + need + 2 * travel >= limit) break;
      own.push({ robotId: ctx.robot.id, start: at, end: at + need });
      state.cursor = at + need + travel;
      state.battery = spec.batteryWorkMin;
    }
    state.cursor += travel;
    return mowed;
  }

  // mow() inside hour slots: out only for a piece of at least MIN_PIECE_MIN
  // (or the rest of the job) inside a slot, home after each piece (charging
  // there when the battery is low) and waiting there for the next one.
  // Contiguous (spraying): the whole job inside one interval of consecutive
  // slots. state.depart: when the robot first leaves the station.
  private mowSlots(
    ctx: RobotCtx,
    day: number,
    job: Job,
    state: SimState,
    remaining: number,
    limit: number,
    own: Charge[],
    win: Interval[],
    contiguous: boolean,
  ): number {
    if (!contiguous) return this.mowPieces(ctx, day, job, state, remaining, limit, own, win, MIN_PIECE_MIN);
    for (const w of win) {
      if (w.end <= state.cursor) continue;
      const snap = { ...state };
      const charges = own.length;
      const mowed = this.mowPieces(ctx, day, job, state, remaining, limit, own, [w], remaining);
      if (mowed >= remaining) return mowed;
      Object.assign(state, snap);
      if (snap.depart === undefined) delete state.depart;
      own.length = charges;
    }
    return 0;
  }

  private mowPieces(
    ctx: RobotCtx,
    day: number,
    job: Job,
    state: SimState,
    remaining: number,
    limit: number,
    own: Charge[],
    win: Interval[],
    minPiece: number,
  ): number {
    const { spec } = ctx;
    const travel = job.travelMin;
    let mowed = 0;
    for (;;) {
      const left = remaining - mowed;
      if (left <= 0) break;
      let cursor = state.cursor;
      let battery = state.battery;
      let charge: Charge | null = null;
      // Charge first when the battery cannot do the rest (or a full battery's worth).
      if (battery < Math.min(left, spec.batteryWorkMin)) {
        const need = chargeMinutes(battery, spec);
        const at = this.chargeStart(ctx, day, cursor, need, [...own]);
        charge = { robotId: ctx.robot.id, start: at, end: at + need };
        cursor = at + need;
        battery = spec.batteryWorkMin;
      }
      const piece = nextPiece(win, cursor + travel, Math.min(minPiece, left), limit - travel);
      if (!piece) break;
      const m = Math.min(left, battery, piece.end - piece.start);
      if (m <= 0) break;
      if (charge) own.push(charge);
      if (state.depart === undefined) state.depart = piece.start - travel;
      state.cursor = piece.start + m + travel;
      state.battery = battery - m;
      mowed += m;
    }
    return mowed;
  }

  // Lays a robot's single-day jobs out, nearest first, after the frozen ones
  // and around the day's fixed windows (rentals; `extra`: one being tried).
  // Null: they do not fit before `limit`.
  private layOut(
    ctx: RobotCtx,
    day: number,
    jobs: Placed[],
    limit = this.dayEnd(day, ctx.robot.id),
    extra: Placed | null = null,
  ): Layout | null {
    const v3 = this.net(ctx);
    if (v3) return this.layOutNet(v3, ctx, day, jobs, limit, extra);
    const windows = [...this.robotDay(ctx.robot.id, day).reserved, ...(extra ? [extra] : [])]
      .map((p) => p.spans.find((s) => s.day === day))
      .filter((s): s is Span => s !== undefined)
      .sort((a, b) => a.start - b.start);
    const free = jobs
      .filter((p) => !p.frozen)
      .sort(
        (a, b) =>
          a.job.distanceKm - b.job.distanceKm || a.job.request.id.localeCompare(b.job.request.id),
      );
    let cursor = this.dayStart(day);
    if (day === this.today) cursor = this.notBefore(ctx.robot.id, day, Math.max(cursor, this.nowMin));
    for (const p of jobs) {
      if (!p.frozen) continue;
      const span = p.spans.find((s) => s.day === day);
      if (span) cursor = Math.max(cursor, span.end);
    }
    const state: SimState = { cursor, battery: ctx.spec.batteryWorkMin };
    const own: Charge[] = [];
    const spans = new Map<Placed, Span>();
    for (const p of free) {
      for (;;) {
        const before = { ...state };
        const charges = own.length;
        delete state.depart;
        const mowed = this.mow(
          ctx,
          day,
          p.job,
          state,
          p.job.workMin,
          limit,
          own,
          this.win(p.job.request, day, p.pass),
          this.contiguous(p.job.request),
        );
        const start = state.depart ?? before.cursor;
        if (mowed < p.job.workMin || state.cursor > limit) return null;
        const clash = windows.find((w) => w.start < state.cursor && w.end > start);
        if (!clash) {
          spans.set(p, { day, start, end: state.cursor });
          break;
        }
        // After the window, with a battery to charge (planner-v2 ruling).
        own.length = charges;
        state.cursor = Math.max(before.cursor, clash.end);
        state.battery = 0;
      }
    }
    return { spans, charges: own };
  }

  // A job over consecutive whole days from `first`. Null: it does not end
  // within MAX_JOB_DAYS.
  private layOutMulti(
    ctx: RobotCtx,
    first: number,
    job: Job,
    pass?: Pass,
  ): { spans: Span[]; charges: Charge[][]; plans?: DayPlan[] } | null {
    const v3 = this.net(ctx);
    if (v3) {
      const probe: Placed = { ...this.newPlaced(ctx, job.request), job, pass };
      const r = v3.layMulti(ctx, first, this.dayJob(ctx, probe, null), MAX_JOB_DAYS);
      if ("why" in r) {
        this.lastWhy = r.why;
        return null;
      }
      return { spans: r.spans, charges: r.spans.map(() => []), plans: r.plans };
    }
    const spans: Span[] = [];
    const charges: Charge[][] = [];
    let remaining = job.workMin;
    for (let day = first; day < first + MAX_JOB_DAYS && remaining > 0; day++) {
      let start = this.dayStart(day);
      if (day === this.today) start = this.notBefore(ctx.robot.id, day, Math.max(start, this.nowMin));
      const state: SimState = { cursor: start, battery: ctx.spec.batteryWorkMin };
      const own: Charge[] = [];
      const win = this.win(job.request, day, pass);
      // Spraying is not spread over days inside hour slots (one run of slots).
      if (win && this.contiguous(job.request)) return null;
      const mowed = this.mow(
        ctx,
        day,
        job,
        state,
        remaining,
        this.dayEnd(day, ctx.robot.id),
        own,
        win,
      );
      if (mowed <= 0) return null;
      remaining -= mowed;
      spans.push({ day, start: state.depart ?? start, end: state.cursor });
      charges.push(own);
    }
    return remaining > 0 ? null : { spans, charges };
  }

  // Takes a robot day's layout: spans, order within the day, charges.
  private settle(ctx: RobotCtx, day: number, layout: Layout) {
    const rd = this.robotDay(ctx.robot.id, day);
    for (const [p, span] of layout.spans) p.spans = [span];
    const startOf = (p: Placed) => p.spans.find((s) => s.day === day)?.start ?? 0;
    [...rd.placed, ...rd.reserved]
      .sort((a, b) => startOf(a) - startOf(b) || a.job.request.id.localeCompare(b.job.request.id))
      .forEach((p, i) => {
        if (p.spans[0]?.day === day) p.seq = i + 1;
      });
    if (layout.plan) this.v3?.setPlan(layout.plan);
    else this.setCharges(ctx, day, layout.charges);
  }

  // --- placement -----------------------------------------------------------

  // Can the robot take `probe` on `day` (or from it, over days)? Reads only.
  private tryRobot(
    ctx: RobotCtx,
    day: number,
    probe: Placed,
    pass: Pass,
  ):
    | {
        spans: Span[];
        layout: Layout | null;
        multiCharges: Charge[][] | null;
        multiPlans?: DayPlan[];
      }
    | { why: string } {
    if (this.robotDown(ctx, day)) return { why: "robot_down" };
    const rd = this.robotDay(ctx.robot.id, day);
    if (rd.blocked || rd.exclusive) return { why: "robot_busy" };
    if (!PASS_OK[pass](this.verdict(probe.job.request, day))) return { why: "weather" };
    if (this.phiBlocks(probe.job.request, day)) return { why: "phi_conflict" };
    this.lastWhy = null;
    if (this.input.hourSlotsBy) probe.pass = pass;
    const layout = this.layOut(ctx, day, [...rd.placed, probe]);
    const v3 = this.net(ctx);
    // No night place after the job: it does not stay on that robot day as
    // it is (design §6.4); reported, and tried over days ending at home.
    if (v3 && !layout && this.lastWhy === "no_berth") {
      const id = probe.job.request.id;
      if (!this.berthMiss.has(id)) this.berthMiss.set(id, { robotId: ctx.robot.id, day });
      if (rd.placed.length > 0) return { why: "no_berth" };
    }
    if (layout)
      return {
        spans: [layout.spans.get(probe) as Span],
        layout,
        multiCharges: null,
      };
    // Longer than what is left of the day: consecutive empty days (decision 6).
    // A day with a rental window takes no job spread over days.
    if (rd.placed.length > 0 || rd.reserved.length > 0) return { why: "capacity" };
    const multi = this.layOutMulti(ctx, day, probe.job, probe.pass);
    if (!multi) return { why: v3 && this.lastWhy === "no_berth" ? "no_berth" : "capacity" };
    for (const s of multi.spans.slice(1)) {
      if (s.day > this.lastDay) return { why: "horizon" };
      const other = this.robotDay(ctx.robot.id, s.day);
      if (other.blocked || other.exclusive || other.placed.length > 0 || other.reserved.length > 0)
        return { why: "robot_busy" };
      if (!PASS_OK[pass](this.verdict(probe.job.request, s.day))) return { why: "weather" };
      if (this.phiBlocks(probe.job.request, s.day)) return { why: "phi_conflict" };
    }
    return {
      spans: multi.spans,
      layout: null,
      multiCharges: multi.charges,
      ...(multi.plans ? { multiPlans: multi.plans } : {}),
    };
  }

  private take(
    ctx: RobotCtx,
    p: Placed,
    r: {
      spans: Span[];
      layout: Layout | null;
      multiCharges: Charge[][] | null;
      multiPlans?: DayPlan[];
    },
  ) {
    p.spans = r.spans;
    if (r.layout) {
      const day = r.spans[0].day;
      this.robotDay(ctx.robot.id, day).placed.push(p);
      this.settle(ctx, day, r.layout);
    } else {
      r.spans.forEach((s, i) => {
        this.robotDay(ctx.robot.id, s.day).exclusive = p;
        if (r.multiPlans) this.v3?.setPlan(r.multiPlans[i]);
        else this.setCharges(ctx, s.day, r.multiCharges?.[i] ?? []);
      });
      p.seq = 1;
    }
    this.placed.set(p.job.request.id, p);
  }

  private candidateRobots(request: Request): RobotCtx[] {
    return [...this.robots.values()].filter(
      (c) => this.capable(c, request) && this.inRange(c, request),
    );
  }

  // Finds the earliest day, and on it the robot that finishes the job first.
  private place(
    request: Request,
    days: number[],
    passes: Pass[],
  ): { placed: Placed; pass: Pass; day: number; rejected: unknown[] } | { rejected: unknown[] } {
    const deadline = parseDay(request.deadline);
    const robots = this.candidateRobots(request);
    const rejected: unknown[] = [];
    for (const pass of passes) {
      for (const day of days) {
        if ((pass === "suitable" || pass === "risky") && day > deadline) break;
        if (pass === "late" && day <= deadline) continue;
        let best: {
          ctx: RobotCtx;
          p: Placed;
          r: Exclude<ReturnType<Planner["tryRobot"]>, { why: string }>;
        } | null = null;
        for (const ctx of robots) {
          const p = this.newPlaced(ctx, request);
          const r = this.tryRobot(ctx, day, p, pass);
          if ("why" in r) {
            if (rejected.length < MAX_REJECTED)
              rejected.push({
                robot_id: ctx.robot.id,
                day: dayString(day),
                why: r.why,
                pass,
              });
            continue;
          }
          const end = r.spans[r.spans.length - 1].end;
          if (!best || end < best.r.spans[best.r.spans.length - 1].end) best = { ctx, p, r };
        }
        if (best) {
          this.take(best.ctx, best.p, best.r);
          return { placed: best.p, pass, day, rejected };
        }
      }
    }
    return { rejected };
  }

  // Only the weather stood in the way: some day and robot would do it.
  private weatherOnly(request: Request, days: number[]): boolean {
    for (const day of days)
      for (const ctx of this.candidateRobots(request))
        if (!("why" in this.tryRobot(ctx, day, this.newPlaced(ctx, request), "any"))) return true;
    return false;
  }

  // Free days of a request, earliest first; `keepDay` (a committed day it
  // may keep) comes first.
  private candidateDays(request: Request, keepDay: number | null): number[] {
    const days: number[] = [];
    if (keepDay !== null && keepDay >= this.today) days.push(keepDay);
    const from = Math.max(parseDay(request.earliest), this.firstFreeDay);
    for (let d = from; d <= this.lastDay; d++) if (d !== keepDay) days.push(d);
    return days;
  }

  // --- the run -------------------------------------------------------------

  // Why an open assignment cannot stay as it is (null: it can).
  private affected(a: Assignment, request: Request): string | null {
    const day = parseDay(a.startDay);
    if (day < this.today) return "day_passed";
    if (a.slots && day === this.today) {
      const span = spansOf(a.slots).find((s) => s.day === this.today);
      if (span && this.nowMin >= span.end) return "day_passed";
      // Not sent by its start (the robot late to the parcel) and its hours
      // from now no longer end today: the dispatch would hold it until the
      // day is over (todayActions), so it is laid out again from now, today
      // if it still fits, else on another day, and the robot's day ends at a
      // station (found by the fleet sim with night mowing: the robot stood at
      // the parcel's entry until its walk home ran past midnight).
      if (
        span &&
        a.dayCount === 1 &&
        this.nowMin > span.start &&
        this.nowMin + (span.end - span.start) > this.dayEnd(this.today, a.robotId ?? undefined)
      )
        return "late_start";
    }
    if (!a.robotId) return null;
    const ctx = this.robots.get(a.robotId);
    if (!ctx || !this.capable(ctx, request)) return "robot_unusable";
    if (this.robotDown(ctx, day)) return "robot_down";
    // Today's hours start before a charging robot is ready: laid out again.
    const ready = this.readyAt.get(ctx.robot.id);
    if (ready !== undefined && day === this.today && a.slots) {
      const span = spansOf(a.slots).find((s) => s.day === this.today);
      if (span && span.start < ready) return "robot_charging";
    }
    for (let d = day; d < day + a.dayCount; d++)
      if (this.verdict(request, d) === "unsuitable") return "weather";
    return null;
  }

  run(): PlannerOutput {
    const input = this.input;
    const open = new Map<string, Assignment>();
    for (const a of [...input.assignments].sort((x, y) => x.id.localeCompare(y.id)))
      open.set(a.requestId, a);
    const requests = [...input.requests].sort(compareRequests);
    const byId = new Map(requests.map((r) => [r.id, r]));

    this.robotExceptions(open);
    this.keepDispatched(open, byId);

    // Rule 1: what stays; the rest is free.
    const kept: { request: Request; a: Assignment }[] = [];
    const free: {
      request: Request;
      from: Assignment | null;
      keepDay: number | null;
    }[] = [];
    for (const request of requests) {
      if (this.placed.has(request.id) || this.skipped.has(request.id)) continue;
      // Rentals are fixed windows: placeRentals.
      if (request.workMode === "hourly_rental") continue;
      if (request.inProgress) {
        this.skipped.add(request.id);
        continue;
      }
      let a = open.get(request.id) ?? null;
      if (
        !a &&
        request.pinned &&
        request.scheduledDate &&
        parseDay(request.scheduledDate) >= this.today
      )
        a = {
          id: "",
          requestId: request.id,
          robotId: null,
          startDay: request.scheduledDate,
          dayCount: 1,
          slots: null,
          seq: null,
          status: "committed",
          locked: true,
          missionId: null,
        };
      if (!request.siteReady || request.lat === null || request.lon === null) {
        this.warn("no_boundary", request.id, null);
        if (a?.locked && a.id) this.heldLocks.push(a);
        continue;
      }
      if (a) {
        const why = this.affected(a, request);
        if (a.locked && why !== "day_passed") {
          if (why !== null)
            this.warn(why === "weather" ? "weather" : "capacity", request.id, a.robotId, {
              locked: true,
              why,
              day: a.startDay,
            });
          kept.push({ request, a });
          continue;
        }
        const keepProposal = input.mode === "event" && a.status === "proposed";
        if (why === null && (a.status === "committed" || keepProposal)) {
          kept.push({ request, a });
          continue;
        }
        free.push({
          request,
          from: a.id ? a : null,
          keepDay: a.status === "committed" ? parseDay(a.startDay) : null,
        });
        continue;
      }
      // A new request waits for the nightly plan (design §5.4).
      if (input.mode === "event" && !request.plannedBefore) {
        this.skipped.add(request.id);
        continue;
      }
      // A scheduled request whose job failed may keep its day on another robot.
      const told =
        request.status === "scheduled" && request.scheduledDate
          ? parseDay(request.scheduledDate)
          : null;
      free.push({ request, from: null, keepDay: told });
    }

    this.layKept(kept);
    if (this.v3) {
      this.planRelocations();
      this.homeOverbooked();
    }
    this.placeRentals(requests, open);

    // Rules 2-5: free requests by last day.
    for (const f of free) this.placeFree(f.request, f.from, f.keepDay);
    if (this.v3) {
      this.frozenNetDays();
      this.repairDocks();
    }

    return this.output(byId);
  }

  private robotExceptions(open: Map<string, Assignment>) {
    for (const robot of [...this.input.robots].sort((a, b) => a.id.localeCompare(b.id))) {
      if (!robot.active) continue;
      const m = robot.openMission;
      if (m?.pausedBy === "robot")
        this.warn("robot_paused", m.requestId, robot.id, {
          mission_id: m.missionId,
        });
      const down = this.downToday(robot);
      if (down === "offline") this.warn("robot_offline", null, robot.id);
      else if (down) this.warn("robot_rejected", null, robot.id, { why: down });
      else if (this.readyAt.has(robot.id))
        this.warn("robot_rejected", null, robot.id, {
          why: "charging",
          ready_at: isoOf(this.readyAt.get(robot.id) as number),
        });
      // An open mission the planner did not send keeps the robot today.
      if (m && open.get(m.requestId)?.status !== "dispatched")
        this.robotDay(robot.id, this.today).blocked = true;
    }
  }

  // Dispatched assignments hold their robot on their days.
  private keepDispatched(open: Map<string, Assignment>, byId: Map<string, Request>) {
    for (const a of open.values()) {
      if (a.status !== "dispatched") continue;
      const request = byId.get(a.requestId);
      const ctx = a.robotId ? this.robots.get(a.robotId) : undefined;
      this.skipped.add(a.requestId);
      if (!request || !ctx || !a.slots || request.lat === null || request.lon === null) {
        if (a.robotId) this.robotDay(a.robotId, this.today).blocked = true;
        continue;
      }
      const p = this.newPlaced(ctx, request);
      Object.assign(p, {
        from: a,
        locked: a.locked,
        status: "dispatched",
        spans: spansOf(a.slots),
        seq: a.seq,
        frozen: true,
        reason: { rule: "kept", why: "dispatched" },
      });
      const ahead = p.spans.filter((s) => s.day >= this.today);
      if (a.dayCount > 1) for (const s of ahead) this.robotDay(ctx.robot.id, s.day).exclusive = p;
      else for (const s of ahead) this.robotDay(ctx.robot.id, s.day).placed.push(p);
      // A mission still open after its planned days keeps the robot today.
      if (!ahead.some((s) => s.day === this.today) && ahead.length === 0) {
        this.robotDay(ctx.robot.id, this.today).blocked = true;
        if (ctx.robot.openMission?.requestId === a.requestId) this.overruns.set(ctx.robot.id, p);
      } else if (
        this.v3 &&
        ctx.robot.openMission?.requestId === a.requestId &&
        ctx.robot.openMission.status === "paused" &&
        ctx.robot.openMission.pausedBy === "planner"
      ) {
        // planner-v3: out past today's (last) span and paused by the planner
        // (after its slots, at the end of the day): the order goes on tomorrow and
        // the robot sleeps at its dock station, as a job past its days does
        // (found by the fleet sim at 07:00-24:00: paused at sunset, it waited
        // at the dock station while the plan gave that place away).
        const last = p.spans[p.spans.length - 1];
        if (last && last.day === this.today && this.nowMin >= last.end) {
          this.robotDay(ctx.robot.id, this.today).blocked = true;
          this.overruns.set(ctx.robot.id, p);
        }
      }
      this.placed.set(a.requestId, p);
    }
  }

  // Kept assignments keep robot and day; their hours are laid out again
  // (today's and multi-day ones keep their hours too).
  private layKept(kept: { request: Request; a: Assignment }[]) {
    const touched = new Map<string, { ctx: RobotCtx; day: number }>();
    const withoutRobot: { request: Request; a: Assignment }[] = [];
    for (const { request, a } of kept) {
      const ctx = a.robotId ? this.robots.get(a.robotId) : undefined;
      if (!ctx) {
        if (a.robotId) {
          // A locked robot that cannot be used: the lock stays as it is.
          if (a.id) this.heldLocks.push(a);
        } else withoutRobot.push({ request, a });
        continue;
      }
      const day = parseDay(a.startDay);
      const p = this.newPlaced(ctx, request);
      Object.assign(p, {
        from: a.id ? a : null,
        locked: a.locked,
        status: a.status,
        spans: a.slots ? spansOf(a.slots) : [],
        seq: a.seq,
        frozen: a.slots !== null && (day === this.today || a.dayCount > 1),
        reason: { rule: "kept", why: a.locked ? "locked" : a.status },
      });
      if (a.dayCount > 1 && a.slots) {
        for (const s of p.spans) this.robotDay(ctx.robot.id, s.day).exclusive = p;
      } else {
        this.robotDay(ctx.robot.id, day).placed.push(p);
        if (!p.frozen) touched.set(`${ctx.robot.id}|${day}`, { ctx, day });
      }
      this.placed.set(request.id, p);
    }
    // Kept jobs over days (and jobs past their days) first: their dock and
    // night places are taken before a kept day's, a relocation's or a free
    // request's (found by the fleet sim, package D).
    if (this.v3) this.frozenNetDays(true);
    for (const key of [...touched.keys()].sort()) {
      const { ctx, day } = touched.get(key) as { ctx: RobotCtx; day: number };
      const rd = this.robotDay(ctx.robot.id, day);
      // A job over days holds the robot that day (a lock ops put on a robot
      // out on one): the lock stays as it is (laid out, the day's plan lost
      // the job over days' dock place, found by the fleet sim, package D).
      // planner-v3 only: planner-v2's output stays as it was.
      if (this.v3 && rd.exclusive) {
        for (const p of rd.placed.filter((x) => !x.frozen))
          this.holdLock(rd, p, ctx, day, "robot_busy");
        continue;
      }
      // Over the day (figures changed, or a lock ops added): kept all the same.
      const layout =
        this.layOut(ctx, day, rd.placed) ??
        this.layOut(ctx, day, rd.placed, Number.MAX_SAFE_INTEGER);
      if (layout) this.settle(ctx, day, layout);
      // A kept job without hours (a lock ops added, no slots yet) that its
      // day cannot take even over the day, e.g. its route finds no free
      // charge slot: the lock stays as it is and the run goes on (it threw
      // in the output before; found by the fleet sim, package D). planner-v3
      // only: planner-v2's output stays as it was.
      if (this.v3)
        for (const p of [...rd.placed])
          if (!p.frozen && p.spans.length === 0) this.holdLock(rd, p, ctx, day, this.lastWhy);
    }
    // A lock without a robot (ops gave the day): the best robot on that day.
    for (const { request, a } of withoutRobot) {
      const r = this.place(request, [parseDay(a.startDay)], ["any"]);
      if ("placed" in r) {
        Object.assign(r.placed, {
          from: a.id ? a : null,
          locked: true,
          status: a.status,
          reason: {
            ...this.reasonOf(request, r.placed, "any", r.rejected),
            rule: "locked_day",
          },
        });
        if (this.verdict(request, parseDay(a.startDay)) === "unsuitable")
          this.warn("weather", request.id, null, {
            locked: true,
            day: a.startDay,
          });
      } else {
        this.warn("capacity", request.id, null, {
          locked: true,
          day: a.startDay,
          rejected: r.rejected,
        });
        if (a.id) this.heldLocks.push(a);
      }
    }
  }

  // A kept job its day does not take: out of the day, its assignment held as
  // it is (a lock stays), warned.
  private holdLock(rd: RobotDay, p: Placed, ctx: RobotCtx, day: number, why: string | null) {
    rd.placed.splice(rd.placed.indexOf(p), 1);
    this.placed.delete(p.job.request.id);
    if (p.from) this.heldLocks.push(p.from);
    this.warn("capacity", p.job.request.id, ctx.robot.id, {
      locked: p.locked,
      day: dayString(day),
      ...(why ? { why } : {}),
    });
  }

  // Why no robot can do a request at all (null: some can).
  private noRobot(request: Request): Warning["code"] | null {
    const robots = [...this.robots.values()];
    if (robots.some((c) => this.capable(c, request))) return null;
    const models = robots.filter((c) => this.modelCapable(c, request));
    if (models.length === 0) return "no_capable_robot";
    if (!models.some((c) => this.capability(c, request))) return "no_attachment";
    if (
      request.spray &&
      models.some((c) => this.net(c) && this.capability(c, request) && c.robot.tankL)
    )
      return "no_depot";
    return request.spray ? "no_product" : "no_capable_robot";
  }

  // A rental's span on a robot: to the parcel's entry RENTAL_EARLY_MIN before
  // the window, back after it.
  private rentalSpan(ctx: RobotCtx, request: Request, day: number): Span {
    const travel = this.job(ctx, request).travelMin;
    const rental = request.rental as { start: string; end: string };
    return {
      day,
      start: toMin(rental.start) - travel - RENTAL_EARLY_MIN,
      end: toMin(rental.end) + travel,
    };
  }

  // `kept`: the robot already holds this window (it may have left already).
  private tryRental(
    ctx: RobotCtx,
    day: number,
    p: Placed,
    kept: boolean,
  ): { layout: Layout } | { why: string } {
    if (this.robotDown(ctx, day)) return { why: "robot_down" };
    const rd = this.robotDay(ctx.robot.id, day);
    if (rd.blocked || rd.exclusive) return { why: "robot_busy" };
    const span = p.spans[0];
    if (!kept && day === this.today && span.start < this.nowMin) return { why: "too_late" };
    // A charging robot cannot be on its way before it is ready.
    if (this.notBefore(ctx.robot.id, day, span.start) > span.start) return { why: "robot_charging" };
    for (const q of [...rd.reserved, ...rd.placed.filter((x) => x.frozen)]) {
      const other = q.spans.find((x) => x.day === day);
      if (other && other.start < span.end && other.end > span.start) return { why: "robot_busy" };
    }
    const layout = this.layOut(ctx, day, rd.placed, this.dayEnd(day, ctx.robot.id), p);
    return layout ? { layout } : { why: "capacity" };
  }

  // Hourly rentals: the owner's window never moves; only the robot is chosen
  // (the one it had first, when it still can). Placed after the kept jobs,
  // which are laid around it, and before the free ones.
  private placeRentals(requests: Request[], open: Map<string, Assignment>) {
    for (const request of requests) {
      if (request.workMode !== "hourly_rental" || !request.rental) continue;
      if (this.placed.has(request.id) || this.skipped.has(request.id)) continue;
      const a = open.get(request.id) ?? null;
      const day = dayOfMin(toMin(request.rental.start));
      if (request.inProgress) {
        this.skipped.add(request.id);
        continue;
      }
      // A window that is over and never went out: ops closes it.
      if (day < this.today || (day === this.today && this.nowMin >= toMin(request.rental.end))) {
        this.skipped.add(request.id);
        if (a) this.warn("capacity", request.id, a.robotId, { rental: true, past: true });
        continue;
      }
      if (!request.siteReady || request.lat === null || request.lon === null) {
        this.warn("no_boundary", request.id, null);
        continue;
      }
      if (this.rentalBlocked(request)) {
        this.warn("phi_conflict", request.id, null, {
          rental: true,
          day: dayString(day),
        });
        continue;
      }
      // A rental is placed in event runs too (unlike a new flexible job): one
      // made after the nightly run for tomorrow must still be committed.
      const none = this.noRobot(request);
      if (none) {
        this.warn(none, request.id, null, { rental: true });
        continue;
      }
      const robots = [...this.robots.values()]
        .filter((c) => this.capable(c, request) && this.inRange(c, request))
        .sort(
          (x, y) =>
            Number(y.robot.id === a?.robotId) - Number(x.robot.id === a?.robotId) ||
            x.robot.id.localeCompare(y.robot.id),
        );
      if (robots.length === 0) {
        const why = this.noPath(request);
        if (why) this.warn("no_path", request.id, null, { rental: true, why });
        else this.warn("out_of_range", request.id, null, { rental: true });
        continue;
      }
      const verdict = this.verdict(request, day);
      // The weather never moves the owner's window: ops talks to the owner.
      if (verdict === "unsuitable")
        this.warn("weather", request.id, a?.robotId ?? null, {
          rental: true,
          day: dayString(day),
        });
      const rejected: unknown[] = [];
      let placed = false;
      for (const ctx of robots) {
        const p = this.newPlaced(ctx, request);
        p.spans = [this.rentalSpan(ctx, request, day)];
        const kept = a?.robotId === ctx.robot.id && a.status === "committed";
        const r = this.tryRental(ctx, day, p, kept);
        if ("why" in r) {
          if (rejected.length < MAX_REJECTED)
            rejected.push({
              robot_id: ctx.robot.id,
              day: dayString(day),
              why: r.why,
            });
          continue;
        }
        Object.assign(p, {
          from: a && a.id ? a : null,
          locked: a?.locked ?? false,
          status: request.status === "scheduled" ? "committed" : "proposed",
          reason: {
            rule: "fixed_rental",
            robot_id: ctx.robot.id,
            day: dayString(day),
            window: request.rental,
            travel_min: p.job.travelMin,
            verdicts: [verdict],
            rejected,
          },
        });
        this.robotDay(ctx.robot.id, day).reserved.push(p);
        this.settle(ctx, day, r.layout);
        this.placed.set(request.id, p);
        placed = true;
        break;
      }
      if (!placed)
        this.warn("capacity", request.id, null, {
          rental: true,
          day: dayString(day),
          rejected,
        });
    }
  }

  private placeFree(request: Request, from: Assignment | null, keepDay: number | null) {
    if (request.workMode === "per_tree" && !(request.trees && request.trees > 0)) {
      this.warn("no_trees", request.id, null);
      return;
    }
    const none = this.noRobot(request);
    if (none) {
      this.warn(none, request.id, null);
      return;
    }
    const capable = [...this.robots.values()].filter((c) => this.capable(c, request));
    if (!capable.some((c) => this.inRange(c, request))) {
      const why = this.noPath(request);
      if (why) this.warn("no_path", request.id, null, { why });
      else this.warn("out_of_range", request.id, null);
      return;
    }
    const days = this.candidateDays(request, keepDay);
    const r = this.place(request, days, ["suitable", "risky", "late"]);
    if (!("placed" in r)) {
      const code = this.weatherOnly(request, days)
        ? "weather"
        : days.some((d) => this.phiBlocks(request, d))
          ? "phi_conflict"
          : "capacity";
      this.berthWarning(request);
      this.warn(code, request.id, null, { rejected: r.rejected });
      return;
    }
    this.berthWarning(request);
    r.placed.from = from;
    if (keepDay !== null && r.day === keepDay && request.status === "scheduled")
      r.placed.status = "committed";
    r.placed.reason = this.reasonOf(request, r.placed, r.pass, r.rejected);
    if (r.day > parseDay(request.deadline))
      this.warn("deadline_missed", request.id, null, {
        deadline: request.deadline,
        day: dayString(r.day),
      });
  }

  // A robot day refused the request for want of a night place: the job went
  // to another day or robot, or nowhere (design §6.4).
  private berthWarning(request: Request) {
    const miss = this.berthMiss.get(request.id);
    if (!miss) return;
    this.warn("no_berth", request.id, miss.robotId, { day: dayString(miss.day) });
  }

  // planner-v3: why no capable network robot reaches the request (null: no
  // capable robot is on the network; out_of_range then).
  private noPath(request: Request): string | null {
    const v3 = this.v3;
    if (!v3) return null;
    const net = [...this.robots.values()].filter((c) => this.net(c) && this.capable(c, request));
    if (net.length === 0) return null;
    const whys = net.map((c) => this.netReach(v3, c, request)?.why ?? "unreachable");
    return whys.includes("no_entry_node") ? "no_entry_node" : whys.sort()[0];
  }

  private reasonOf(request: Request, p: Placed, pass: Pass, rejected: unknown[]) {
    return {
      rule: "earliest_feasible",
      pass,
      robot_id: p.robotId,
      day: dayString(p.spans[0].day),
      days: p.spans.length,
      earliest: request.earliest,
      deadline: request.deadline,
      verdicts: p.spans.map((s) => this.verdict(request, s.day)),
      work_min: p.job.workMin,
      travel_min: p.job.travelMin,
      distance_km: p.job.distanceKm,
      rejected,
    };
  }

  // --- output --------------------------------------------------------------

  private output(byId: Map<string, Request>): PlannerOutput {
    const input = this.input;
    const assignments: PlannedAssignment[] = [];
    let changed = 0;
    let busyMin = 0;
    for (const p of [...this.placed.values()].sort((a, b) =>
      a.job.request.id.localeCompare(b.job.request.id),
    )) {
      const slots = slotsOf(p.spans);
      const from = p.from;
      const same =
        from !== null &&
        from.robotId === p.robotId &&
        from.startDay === slots[0]?.day &&
        from.dayCount === slots.length &&
        from.seq === p.seq &&
        from.locked === p.locked &&
        from.status === p.status &&
        sameSlots(from.slots, slots);
      if (!same) changed++;
      for (const s of p.spans)
        if (s.day >= this.today && s.day <= this.lastDay) busyMin += s.end - s.start;
      assignments.push({
        requestId: p.job.request.id,
        keepId: same ? (from as Assignment).id : null,
        replacesId: same ? null : (from?.id ?? null),
        robotId: p.robotId,
        startDay: slots[0].day,
        dayCount: slots.length,
        slots,
        seq: p.seq,
        locked: p.locked,
        status: p.status,
        reason: p.reason,
      });
    }
    for (const a of this.heldLocks) {
      if (assignments.some((x) => x.requestId === a.requestId)) continue;
      assignments.push({
        requestId: a.requestId,
        keepId: a.id,
        replacesId: null,
        robotId: a.robotId,
        startDay: a.startDay,
        dayCount: a.dayCount,
        slots: a.slots,
        seq: a.seq,
        locked: true,
        status: a.status,
        reason: { rule: "kept", why: "locked_held" },
      });
    }

    if (this.v3) {
      this.v3Final();
      this.addPaths(assignments);
    }
    const commitRequestIds = this.commits(assignments, byId);
    const today = this.todayActions(assignments, byId);

    const usable = this.robots.size;
    const capacity =
      usable * (input.horizonDays + 1) * (input.workEndHour - input.workStartHour) * 60;
    const planned = new Set(assignments.map((a) => a.requestId));
    const unplaced = input.requests.filter(
      (r) => !planned.has(r.id) && !this.skipped.has(r.id),
    ).length;
    const v3Out = this.v3 ? this.v3Output() : null;
    const slotted = this.slotted();
    return {
      methodVersion: this.v3
        ? slotted
          ? METHOD_VERSION_V3_SLOTS
          : METHOD_VERSION_V3
        : slotted
          ? METHOD_VERSION_SLOTS
          : METHOD_VERSION,
      assignments,
      consideredRequestIds: input.requests.map((r) => r.id).filter((id) => !this.skipped.has(id)),
      commitRequestIds,
      ...today,
      warnings: this.warnings,
      stats: {
        requests: input.requests.length,
        placed: assignments.length,
        unplaced,
        deadlineMissed: this.warnings.filter((w) => w.code === "deadline_missed").length,
        commits: commitRequestIds.length,
        changed,
        utilization: capacity > 0 ? Math.round((busyMin / capacity) * 1000) / 1000 : 0,
        ...(slotted && input.workabilityVersion
          ? { workabilityVersion: input.workabilityVersion }
          : {}),
      },
      ...(v3Out ?? {}),
    };
  }

  // The final plan: default days again against the final explicit days,
  // their issues as warnings, and a last check that no station is ever over
  // its places.
  private v3Final() {
    const v3 = this.v3 as NetworkPlanning;
    v3.resetDefaults();
    for (const id of [...v3.robots.keys()].sort())
      for (let day = this.today; day <= this.lastDay; day++)
        for (const issue of v3.plan(id, day).issues)
          this.warn(issue.code, issue.requestId, id, issue.detail);
    for (const [stationId, day, peak] of v3.overbooked(this.homesMost()))
      this.warn("capacity", null, null, {
        why: "charge_slots_exceeded",
        station_id: stationId,
        day: dayString(day),
        docked: peak,
      });
  }

  // reason.path of network robots' assignments (from the final plans).
  private addPaths(assignments: PlannedAssignment[]) {
    const v3 = this.v3 as NetworkPlanning;
    for (const a of assignments) {
      if (!a.robotId || !v3.robots.has(a.robotId) || !a.slots) continue;
      const days = a.slots.map((s) => parseDay(s.day));
      a.reason = { ...a.reason, path: v3.wayOf(a.robotId, a.requestId, days) };
    }
  }

  private v3Output() {
    const v3 = this.v3 as NetworkPlanning;
    const expire = expiredProposals(this.input.openRelocations ?? [], this.nowMin);
    const relocationProposals = this.proposals(new Set(expire));
    return {
      legs: v3.legsOut(),
      relocationProposals,
      relocationDays: this.relocationDays,
      expireRelocationIds: expire,
    };
  }

  // Tomorrow's assignments are committed at night (or a lock ops put on
  // tomorrow after the nightly run). Never without a price or tomorrow's
  // weather verdict.
  private commits(assignments: PlannedAssignment[], byId: Map<string, Request>): string[] {
    const tomorrow = dayString(this.today + 1);
    const out: string[] = [];
    for (const a of assignments) {
      const request = byId.get(a.requestId);
      if (!request || a.status !== "proposed") continue;
      if (!request.hasPrice) {
        this.warn("no_price", a.requestId, null, { day: a.startDay });
        continue;
      }
      if (request.spray && !this.sprayCommittable(request, a)) continue;
      if (a.startDay !== tomorrow || a.robotId === null) continue;
      const committing = this.input.commit ?? this.input.mode === "nightly";
      // A rental, like a lock, may be committed after the nightly run.
      const fixed = a.locked || request.workMode === "hourly_rental";
      if (!committing && !(this.input.nightlyDone && fixed)) continue;
      if (this.verdict(request, this.today + 1) === null) {
        this.warn("weather_unknown", a.requestId, null, { day: tomorrow });
        continue;
      }
      out.push(a.requestId);
    }
    return out;
  }

  // Spraying commits only with an approved prescription valid on the job's
  // last day and the product at the robot's station (warnings otherwise).
  private sprayCommittable(request: Request, a: PlannedAssignment): boolean {
    const spray = request.spray as NonNullable<Request["spray"]>;
    if (spray.prescription !== "approved") {
      this.warn("no_prescription", request.id, null, {
        state: spray.prescription,
        day: a.startDay,
      });
      return false;
    }
    const last = a.slots?.[a.slots.length - 1]?.day ?? a.startDay;
    if (spray.validUntil !== null && last > spray.validUntil) {
      this.warn("no_prescription", request.id, null, {
        expired: spray.validUntil,
        day: a.startDay,
      });
      return false;
    }
    // A locked or moved spraying is checked against the parcel's rentals too.
    if (this.phiBlocks(request, parseDay(a.startDay)) || this.phiBlocks(request, parseDay(last))) {
      this.warn("phi_conflict", request.id, a.robotId, { day: a.startDay });
      return false;
    }
    const ctx = a.robotId ? this.robots.get(a.robotId) : undefined;
    const v3 = ctx ? this.net(ctx) : null;
    // planner-v3: the job's depot holds the product (not the robot's home).
    const station = v3
      ? ((a.reason.path as { depot_id?: string } | null | undefined)?.depot_id ??
        v3.depot(request, (ctx as RobotCtx).spec)?.stationId)
      : ctx?.station.id;
    const stock = station ? (spray.stockByStation[station] ?? 0) : 0;
    if (stock < spray.productNeeded) {
      this.warn("no_product", request.id, a.robotId, {
        station_id: station ?? null,
        needed: spray.productNeeded,
        in_stock: stock,
        day: a.startDay,
      });
      return false;
    }
    return true;
  }

  // Today: the next committed job of a free robot goes out in working hours
  // and only on a suitable or risky day; a multi-day job is paused at the end
  // of its day and resumed in the morning (only the planner's own pause).
  private todayActions(assignments: PlannedAssignment[], byId: Map<string, Request>) {
    const input = this.input;
    const dispatchRequestIds: string[] = [];
    const pauseMissionIds: string[] = [];
    const resumeMissionIds: string[] = [];
    const local = localMinute(this.nowMin);
    const working = local >= input.workStartHour * 60 && local < input.workEndHour * 60;
    const todayStr = dayString(this.today);
    for (const robot of [...input.robots].sort((a, b) => a.id.localeCompare(b.id))) {
      const mine = assignments
        .filter((a) => a.robotId === robot.id && a.slots?.some((s) => s.day === todayStr))
        .sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
      const m = robot.openMission;
      if (m) {
        // A job on (or past) its last day still out at the end of working
        // hours (the robot slower than planned): paused so that the robot is
        // docked by the end, resumed at the start of the next day (found by
        // the fleet sim, package D: a job ran past midnight).
        const own = assignments.find(
          (x) => x.requestId === m.requestId && x.robotId === robot.id && x.status === "dispatched",
        );
        const last = own?.slots?.[own.slots.length - 1];
        if (own && last && last.day <= todayStr) {
          const request = byId.get(own.requestId);
          const active = m.status === "running" || m.status === "accepted";
          // At the end of working hours: a job behind its plan (its planned
          // end passed) or past its days; a job on time ends by its planned
          // end, within the day (its last minutes are not cut). Before the
          // start: one past its days left out overnight.
          const endOfDay =
            this.nowMin >= this.dayEnd(this.today, robot.id) - this.pauseLead(robot.id, request, true);
          const late =
            last.day === todayStr
              ? endOfDay && this.nowMin >= toMin(last.end)
              : endOfDay || local < input.workStartHour * 60;
          if (active && late && request?.workMode !== "hourly_rental") {
            pauseMissionIds.push(m.missionId);
            continue;
          }
          const slotsToday = request ? this.win(request, this.today, "risky") : null;
          if (
            last.day < todayStr &&
            active &&
            slotsToday !== null &&
            !this.inSlot(slotsToday, this.nowMin)
          ) {
            if (
              slotsToday.some((g) => g.start > this.nowMin) ||
              this.dockNightFree(robot.id, own.requestId)
            )
              pauseMissionIds.push(m.missionId);
            else
              this.warn("capacity", own.requestId, robot.id, {
                why: "overrun_no_berth",
                day: todayStr,
              });
            continue;
          }
          if (
            last.day < todayStr &&
            m.status === "paused" &&
            m.pausedBy === "planner" &&
            working &&
            this.nowMin < this.dayEnd(this.today, robot.id) - this.pauseLead(robot.id, request, true) &&
            (slotsToday === null || this.inSlot(slotsToday, this.nowMin + RESUME_LEAD_MIN))
          ) {
            const v = request ? this.verdict(request, this.today) : null;
            const holds = this.input.lightHolds?.[own.requestId] ?? [];
            if (holds.length > 0 && !request?.spray)
              this.warn("weather", own.requestId, robot.id, { day: todayStr, resume_hold: holds });
            else if (v === "suitable" || v === "risky") resumeMissionIds.push(m.missionId);
            else if (v === null)
              this.warn("weather_unknown", own.requestId, robot.id, { day: todayStr, resume: true });
            continue;
          }
        }
        const a = mine.find((x) => x.requestId === m.requestId && x.status === "dispatched");
        const slot = a?.slots?.find((s) => s.day === todayStr);
        if (!a || !slot) continue;
        const request = byId.get(a.requestId);
        // Today's hour slots of the job (ok and risky): it is paused between
        // them and resumed for the next one (null: no slots).
        const gaps = request ? this.win(request, this.today, "risky") : null;
        if (a.dayCount === 1 && !gaps) continue;
        const lastDay = a.slots?.[a.slots.length - 1]?.day === todayStr;
        // Docked by the day's planned end: paused that much before it.
        const end = toMin(slot.end) - this.pauseLead(robot.id, request);
        // On its last day the job is finished, not docked by the slot's end:
        // resumed in or after its slot until the day's own pause lead (found
        // by the fleet sim with night mowing: a ten-minute last day, 07:53-
        // 08:03, had no run between its start and its end minus the lead,
        // and the paused robot sat at its dock station all day).
        const lastResumeEnd =
          this.dayEnd(this.today, robot.id) - this.pauseLead(robot.id, request, true);
        // Out over the night (the evening pause did not come before
        // midnight): paused before the morning.
        const overnight =
          a.dayCount > 1 &&
          (a.slots?.some((s) => s.day < todayStr) ?? false) &&
          this.nowMin < toMin(slot.start);
        // Out of its hour slots (between two, after the last: no mowing
        // after sunset): paused, resumed in a slot (today, or the next day).
        // In the day's last hour workability-v3 has no whole hour left to
        // assess (today comes empty): the hour under way is not the weather's
        // gap, the job works to its planned end (found by the fleet sim: a job
        // over days paused at 23:10, 43 minutes before its planned end; its
        // next morning was not lengthened and its dock station's place went
        // to another job at the planned end, three robots on two places). A
        // job paused before stays paused (resumed only in a slot).
        const lastHourUnassessed =
          gaps !== null &&
          gaps.length === 0 &&
          Math.ceil(this.nowMin / 60) * 60 >= this.dayEnd(this.today);
        const between =
          gaps !== null &&
          !lastHourUnassessed &&
          this.nowMin >= toMin(slot.start) &&
          !this.inSlot(gaps, this.nowMin);
        const active = m.status === "running" || m.status === "accepted";
        if (active && a.dayCount > 1 && ((!lastDay && this.nowMin >= end) || overnight)) {
          pauseMissionIds.push(m.missionId);
        } else if (active && between) {
          // After the last slot of its last day a network robot is paused
          // only when its dock station has a place for the night (paused,
          // it sleeps there); else it finishes and goes home, ops told.
          const later = gaps?.some((g) => g.start > this.nowMin) ?? false;
          if (lastDay && !later && !this.dockNightFree(robot.id, a.requestId))
            this.warn("capacity", a.requestId, robot.id, {
              why: "overrun_no_berth",
              day: todayStr,
            });
          else pauseMissionIds.push(m.missionId);
        } else if (
          m.status === "paused" &&
          m.pausedBy === "planner" &&
          working &&
          this.nowMin >= toMin(slot.start) &&
          this.nowMin < (lastDay ? lastResumeEnd : end) &&
          (gaps === null || this.inSlot(gaps, this.nowMin + RESUME_LEAD_MIN))
        ) {
          const v = request ? this.verdict(request, this.today) : null;
          const holds = this.input.lightHolds?.[a.requestId] ?? [];
          if (holds.length > 0 && !request?.spray)
            this.warn("weather", a.requestId, robot.id, { day: todayStr, resume_hold: holds });
          else if (v === "suitable" || v === "risky") resumeMissionIds.push(m.missionId);
          else if (v === null)
            this.warn("weather_unknown", a.requestId, robot.id, {
              day: todayStr,
              resume: true,
            });
        }
        continue;
      }
      const ctx = this.robots.get(robot.id);
      if (!ctx || this.robotDown(ctx, this.today)) continue;
      // Charging: nothing goes out before it is ready.
      if (this.notBefore(robot.id, this.today, this.nowMin) > this.nowMin) continue;
      const isRental = (x: PlannedAssignment) =>
        byId.get(x.requestId)?.workMode === "hourly_rental";
      const slotOf = (x: PlannedAssignment) => x.slots?.find((s) => s.day === todayStr) as Slot;
      // The start of the robot's next rental today (it must be free by then).
      const rentalAt = mine
        .filter((x) => x.status === "committed" && isRental(x))
        .map((x) => toMin(slotOf(x).start))
        .filter((t) => t >= this.nowMin)
        .sort((x, y) => x - y)[0];
      for (const next of mine.filter((x) => x.status === "committed")) {
        const request = byId.get(next.requestId) as Request;
        const slot = slotOf(next);
        const v = this.verdict(request, this.today);
        if (isRental(next)) {
          // Leaves when its way to the window begins (before 07:00 too).
          if (this.nowMin < toMin(slot.start)) break;
          // Never after the window is over.
          if (request.rental && this.nowMin >= toMin(request.rental.end)) continue;
          if (v === "suitable" || v === "risky") dispatchRequestIds.push(next.requestId);
          else if (v === null)
            this.warn("weather_unknown", next.requestId, robot.id, {
              day: todayStr,
              dispatch: true,
            });
          break;
        }
        if (!working) break;
        // Hour slots: not before its planned start, and only in a slot.
        const gaps = this.win(request, this.today, "risky");
        if (
          gaps &&
          (this.nowMin < toMin(slot.start) || !this.inSlot(gaps, this.nowMin + RESUME_LEAD_MIN))
        )
          break;
        const length = toMin(slot.end) - toMin(slot.start);
        // A single-day job that can no longer end today waits for a new day.
        if (next.dayCount === 1 && this.nowMin + length > this.dayEnd(this.today, robot.id)) break;
        // Nor one that would run into a rental.
        if (rentalAt !== undefined && this.nowMin + length > rentalAt) break;
        if (request.spray) {
          const holds = this.input.sprayHolds?.[request.id] ?? [];
          if (holds.length > 0) {
            this.warn("weather", request.id, robot.id, {
              day: todayStr,
              dispatch_hold: holds,
            });
            continue;
          }
          const tanks = this.tanks(ctx, request);
          const prepared = request.spray.preparedByRobot[robot.id] ?? 0;
          if (tanks > 0 && prepared < tanks) {
            this.warn("prep_missing", request.id, robot.id, {
              day: todayStr,
              tanks,
              prepared,
            });
            continue;
          }
        }
        if (!request.spray) {
          // The light dispatch check (mowing, tillage): held, looked at again
          // in the next run.
          const holds = this.input.lightHolds?.[request.id] ?? [];
          if (holds.length > 0) {
            this.warn("weather", request.id, robot.id, { day: todayStr, dispatch_hold: holds });
            continue;
          }
        }
        if (v === "suitable" || v === "risky") dispatchRequestIds.push(next.requestId);
        else if (v === null)
          this.warn("weather_unknown", next.requestId, robot.id, {
            day: todayStr,
            dispatch: true,
          });
        break;
      }
    }
    return { dispatchRequestIds, pauseMissionIds, resumeMissionIds };
  }

  // How long before a job's planned end of day its robot is paused: one
  // planner run, and for a home-centred robot its way home (its day's span
  // ends at the station; a network robot's ends at the parcel, the walk to
  // its night station after it). toDock (the end of working hours): a
  // network robot's walk to its dock station too (the farthest of the
  // parcel's docks: the order's may be any of them).
  private pauseLead(robotId: string, request: Request | undefined, toDock = false): number {
    const ctx = this.robots.get(robotId);
    if (!ctx || !request) return PAUSE_LEAD_MIN;
    const v3 = this.net(ctx);
    if (v3) {
      if (!toDock || !request.entryNodeId || !v3.net.nodes.has(request.entryNodeId))
        return PAUSE_LEAD_MIN;
      const docks = request.spray
        ? [v3.depot(request, ctx.spec)].filter((d) => d !== null)
        : v3.docks(request.entryNodeId, ctx.spec);
      return PAUSE_LEAD_MIN + Math.max(0, ...docks.map((d) => Math.ceil(d.minutes)));
    }
    if (request.lat === null || request.lon === null) return PAUSE_LEAD_MIN;
    return PAUSE_LEAD_MIN + this.job(ctx, request).travelMin;
  }

  // A network robot paused on its job sleeps at the job's dock station: is
  // there a place for it from now to the next morning? (True when not on
  // the network or the dock is not known.)
  private dockNightFree(robotId: string, requestId: string): boolean {
    const ctx = this.robots.get(robotId);
    const v3 = ctx ? this.net(ctx) : null;
    const dock = this.input.assignments.find((x) => x.requestId === requestId)?.dockStationId;
    if (!v3 || !dock) return true;
    return v3.free(dock, this.nowMin, this.dayStart(this.today + 1), robotId);
  }

  // A minute inside a slot, with a run's margin before its end.
  private inSlot(win: Interval[], at: number): boolean {
    return win.some((w) => w.start <= at && at < w.end - PAUSE_LEAD_MIN);
  }
}
