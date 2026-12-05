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
// A robot that refused today's job because it was charging takes no work
// until it is ready (ready_at + 10 minutes, or the model's charge time from
// the refusal); ready only after working hours, it is off for the day. Any
// other refusal or failure keeps it off for the day.

import {
  chargeMinutes,
  haversineKm,
  travelMinutes,
  workMinutes,
} from "./geo.ts";
import {
  dayOfMin,
  dayStartMin,
  dayString,
  isoOf,
  localMinute,
  parseDay,
  toMin,
} from "./time.ts";
import {
  METHOD_VERSION,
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

interface Span {
  day: number;
  start: number;
  end: number;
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

  constructor(private readonly input: PlannerInput) {
    this.nowMin = toMin(input.now);
    this.today = dayOfMin(this.nowMin);
    this.lastDay = this.today + input.horizonDays;
    this.firstFreeDay = this.today + (input.nightlyDone ? 2 : 1);
    const stations = new Map(input.stations.map((s) => [s.id, s]));
    for (const robot of [...input.robots].sort((a, b) =>
      a.id.localeCompare(b.id),
    )) {
      if (!robot.active) continue;
      const station = robot.stationId
        ? stations.get(robot.stationId)
        : undefined;
      if (!station || !robot.spec) {
        this.warn("robot_no_station", null, robot.id, {
          station: station !== undefined,
          model_figures: robot.spec !== null,
        });
        continue;
      }
      this.robots.set(robot.id, { robot, station, spec: robot.spec });
      const ready = this.readyMinute(robot, robot.spec);
      if (ready !== null && ready > this.nowMin)
        this.readyAt.set(robot.id, ready);
    }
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

  private dayEnd(day: number): number {
    return dayStartMin(day) + this.input.workEndHour * 60;
  }

  private verdict(request: Request, day: number): DayVerdict {
    const activity = request.activity ?? "mowing";
    const table =
      activity === "mowing"
        ? this.input.verdicts
        : this.input.verdictsBy?.[activity];
    return table?.[request.parcelId]?.[dayString(day)] ?? null;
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
      (ready !== undefined && ready >= this.dayEnd(day))
    );
  }

  private job(ctx: RobotCtx, request: Request): Job {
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
        (c.attachmentModelId === null ||
          c.attachmentModelId === ctx.robot.attachmentModelId),
    );
  }

  // Minutes of work at the parcel (§5.1 of the multi-service design).
  private workMin(ctx: RobotCtx, request: Request, travelMin: number): number {
    const cap = this.capability(ctx, request);
    if (request.workMode === "hourly_rental" && request.rental)
      return Math.max(
        1,
        Math.round(
          (toMin(request.rental.end) - toMin(request.rental.start)) as number,
        ),
      );
    if (request.workMode === "per_tree")
      return Math.max(
        1,
        Math.ceil(((request.trees ?? 0) / (cap?.treesPerH ?? 1)) * 60),
      );
    const rate = cap?.areaRateM2H ?? ctx.spec.mowRateM2H;
    let minutes = workMinutes(request.areaM2, {
      ...ctx.spec,
      mowRateM2H: rate,
    });
    const tanks = this.tanks(ctx, request);
    if (tanks > 1) minutes += (tanks - 1) * (2 * travelMin + SPRAY_FILL_MIN);
    return minutes;
  }

  // Tanks of a spraying job on this robot (0: not spraying).
  private tanks(ctx: RobotCtx, request: Request): number {
    const spray = request.spray;
    if (!spray || !ctx.robot.tankL || ctx.robot.tankL <= 0) return 0;
    return Math.max(
      1,
      Math.ceil(Math.round(spray.mixL * 10) / 10 / ctx.robot.tankL),
    );
  }

  // The robot's model can do the service (the attachment aside).
  private modelCapable(ctx: RobotCtx, request: Request): boolean {
    if (request.capabilities)
      return request.capabilities.some((c) => c.modelId === ctx.robot.modelId);
    return request.modelIds.includes(ctx.robot.modelId);
  }

  private capable(ctx: RobotCtx, request: Request): boolean {
    if (!request.capabilities)
      return request.modelIds.includes(ctx.robot.modelId);
    const cap = this.capability(ctx, request);
    if (!cap) return false;
    if (
      request.workMode === "per_tree" &&
      !(cap.treesPerH && cap.treesPerH > 0)
    )
      return false;
    // Area work needs a rate: the pair's, else the model's mowing figure.
    if (
      (request.workMode ?? "area_coverage") === "area_coverage" &&
      !((cap.areaRateM2H ?? ctx.spec.mowRateM2H) > 0)
    )
      return false;
    if (request.spray) {
      if (!ctx.station.chemicalStorage || !ctx.robot.tankL) return false;
      // Where some station holds the product, only its robots.
      const stocked = Object.entries(request.spray.stockByStation).filter(
        ([, qty]) => qty >= request.spray!.productNeeded,
      );
      if (stocked.length > 0 && !stocked.some(([id]) => id === ctx.station.id))
        return false;
    }
    return true;
  }

  // A spraying on `day` whose pre-harvest (or re-entry) interval would cover a
  // rental of the parcel (the job's end taken as the day's end).
  private phiBlocks(request: Request, day: number): boolean {
    if (!request.spray) return false;
    const from = this.dayStart(day);
    const until =
      this.dayEnd(day) +
      Math.max(request.spray.phiDays * 1440, request.spray.reiHours * 60);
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
    if (request.lat === null || request.lon === null) return false;
    const km = haversineKm(
      ctx.station.lat,
      ctx.station.lon,
      request.lat,
      request.lon,
    );
    return km <= ctx.spec.rangeKm;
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
  private chargeStart(
    ctx: RobotCtx,
    day: number,
    from: number,
    need: number,
    own: Charge[],
  ) {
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
    const rest = (this.charges.get(key) ?? []).filter(
      (c) => c.robotId !== ctx.robot.id,
    );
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
    state: { cursor: number; battery: number },
    remaining: number,
    limit: number,
    own: Charge[],
  ): number {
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

  // Lays a robot's single-day jobs out, nearest first, after the frozen ones
  // and around the day's fixed windows (rentals; `extra`: one being tried).
  // Null: they do not fit before `limit`.
  private layOut(
    ctx: RobotCtx,
    day: number,
    jobs: Placed[],
    limit = this.dayEnd(day),
    extra: Placed | null = null,
  ): Layout | null {
    const windows = [
      ...this.robotDay(ctx.robot.id, day).reserved,
      ...(extra ? [extra] : []),
    ]
      .map((p) => p.spans.find((s) => s.day === day))
      .filter((s): s is Span => s !== undefined)
      .sort((a, b) => a.start - b.start);
    const free = jobs
      .filter((p) => !p.frozen)
      .sort(
        (a, b) =>
          a.job.distanceKm - b.job.distanceKm ||
          a.job.request.id.localeCompare(b.job.request.id),
      );
    let cursor = this.dayStart(day);
    if (day === this.today)
      cursor = this.notBefore(ctx.robot.id, day, Math.max(cursor, this.nowMin));
    for (const p of jobs) {
      if (!p.frozen) continue;
      const span = p.spans.find((s) => s.day === day);
      if (span) cursor = Math.max(cursor, span.end);
    }
    const state = { cursor, battery: ctx.spec.batteryWorkMin };
    const own: Charge[] = [];
    const spans = new Map<Placed, Span>();
    for (const p of free) {
      for (;;) {
        const before = { ...state };
        const charges = own.length;
        const start = state.cursor;
        const mowed = this.mow(
          ctx,
          day,
          p.job,
          state,
          p.job.workMin,
          limit,
          own,
        );
        if (mowed < p.job.workMin || state.cursor > limit) return null;
        const clash = windows.find(
          (w) => w.start < state.cursor && w.end > start,
        );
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
  ): { spans: Span[]; charges: Charge[][] } | null {
    const spans: Span[] = [];
    const charges: Charge[][] = [];
    let remaining = job.workMin;
    for (let day = first; day < first + MAX_JOB_DAYS && remaining > 0; day++) {
      let start = this.dayStart(day);
      if (day === this.today)
        start = this.notBefore(ctx.robot.id, day, Math.max(start, this.nowMin));
      const state = { cursor: start, battery: ctx.spec.batteryWorkMin };
      const own: Charge[] = [];
      const mowed = this.mow(
        ctx,
        day,
        job,
        state,
        remaining,
        this.dayEnd(day),
        own,
      );
      if (mowed <= 0) return null;
      remaining -= mowed;
      spans.push({ day, start, end: state.cursor });
      charges.push(own);
    }
    return remaining > 0 ? null : { spans, charges };
  }

  // Takes a robot day's layout: spans, order within the day, charges.
  private settle(ctx: RobotCtx, day: number, layout: Layout) {
    const rd = this.robotDay(ctx.robot.id, day);
    for (const [p, span] of layout.spans) p.spans = [span];
    const startOf = (p: Placed) =>
      p.spans.find((s) => s.day === day)?.start ?? 0;
    [...rd.placed, ...rd.reserved]
      .sort(
        (a, b) =>
          startOf(a) - startOf(b) ||
          a.job.request.id.localeCompare(b.job.request.id),
      )
      .forEach((p, i) => {
        if (p.spans[0]?.day === day) p.seq = i + 1;
      });
    this.setCharges(ctx, day, layout.charges);
  }

  // --- placement -----------------------------------------------------------

  // Can the robot take `probe` on `day` (or from it, over days)? Reads only.
  private tryRobot(
    ctx: RobotCtx,
    day: number,
    probe: Placed,
    pass: Pass,
  ):
    | { spans: Span[]; layout: Layout | null; multiCharges: Charge[][] | null }
    | { why: string } {
    if (this.robotDown(ctx, day)) return { why: "robot_down" };
    const rd = this.robotDay(ctx.robot.id, day);
    if (rd.blocked || rd.exclusive) return { why: "robot_busy" };
    if (!PASS_OK[pass](this.verdict(probe.job.request, day)))
      return { why: "weather" };
    if (this.phiBlocks(probe.job.request, day)) return { why: "phi_conflict" };
    const layout = this.layOut(ctx, day, [...rd.placed, probe]);
    if (layout)
      return {
        spans: [layout.spans.get(probe) as Span],
        layout,
        multiCharges: null,
      };
    // Longer than what is left of the day: consecutive empty days (decision 6).
    // A day with a rental window takes no job spread over days.
    if (rd.placed.length > 0 || rd.reserved.length > 0)
      return { why: "capacity" };
    const multi = this.layOutMulti(ctx, day, probe.job);
    if (!multi) return { why: "capacity" };
    for (const s of multi.spans.slice(1)) {
      if (s.day > this.lastDay) return { why: "horizon" };
      const other = this.robotDay(ctx.robot.id, s.day);
      if (
        other.blocked ||
        other.exclusive ||
        other.placed.length > 0 ||
        other.reserved.length > 0
      )
        return { why: "robot_busy" };
      if (!PASS_OK[pass](this.verdict(probe.job.request, s.day)))
        return { why: "weather" };
      if (this.phiBlocks(probe.job.request, s.day))
        return { why: "phi_conflict" };
    }
    return { spans: multi.spans, layout: null, multiCharges: multi.charges };
  }

  private take(
    ctx: RobotCtx,
    p: Placed,
    r: {
      spans: Span[];
      layout: Layout | null;
      multiCharges: Charge[][] | null;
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
        this.setCharges(ctx, s.day, r.multiCharges?.[i] ?? []);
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
  ):
    | { placed: Placed; pass: Pass; day: number; rejected: unknown[] }
    | { rejected: unknown[] } {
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
          if (!best || end < best.r.spans[best.r.spans.length - 1].end)
            best = { ctx, p, r };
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
        if (
          !(
            "why" in
            this.tryRobot(ctx, day, this.newPlaced(ctx, request), "any")
          )
        )
          return true;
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
    for (const a of [...input.assignments].sort((x, y) =>
      x.id.localeCompare(y.id),
    ))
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
            this.warn(
              why === "weather" ? "weather" : "capacity",
              request.id,
              a.robotId,
              {
                locked: true,
                why,
                day: a.startDay,
              },
            );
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
    this.placeRentals(requests, open);

    // Rules 2-5: free requests by last day.
    for (const f of free) this.placeFree(f.request, f.from, f.keepDay);

    return this.output(byId);
  }

  private robotExceptions(open: Map<string, Assignment>) {
    for (const robot of [...this.input.robots].sort((a, b) =>
      a.id.localeCompare(b.id),
    )) {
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
  private keepDispatched(
    open: Map<string, Assignment>,
    byId: Map<string, Request>,
  ) {
    for (const a of open.values()) {
      if (a.status !== "dispatched") continue;
      const request = byId.get(a.requestId);
      const ctx = a.robotId ? this.robots.get(a.robotId) : undefined;
      this.skipped.add(a.requestId);
      if (
        !request ||
        !ctx ||
        !a.slots ||
        request.lat === null ||
        request.lon === null
      ) {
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
      if (a.dayCount > 1)
        for (const s of ahead) this.robotDay(ctx.robot.id, s.day).exclusive = p;
      else
        for (const s of ahead)
          this.robotDay(ctx.robot.id, s.day).placed.push(p);
      // A mission still open after its planned days keeps the robot today.
      if (!ahead.some((s) => s.day === this.today) && ahead.length === 0)
        this.robotDay(ctx.robot.id, this.today).blocked = true;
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
        for (const s of p.spans)
          this.robotDay(ctx.robot.id, s.day).exclusive = p;
      } else {
        this.robotDay(ctx.robot.id, day).placed.push(p);
        if (!p.frozen) touched.set(`${ctx.robot.id}|${day}`, { ctx, day });
      }
      this.placed.set(request.id, p);
    }
    for (const key of [...touched.keys()].sort()) {
      const { ctx, day } = touched.get(key) as { ctx: RobotCtx; day: number };
      const rd = this.robotDay(ctx.robot.id, day);
      // Over the day (figures changed, or a lock ops added): kept all the same.
      const layout =
        this.layOut(ctx, day, rd.placed) ??
        this.layOut(ctx, day, rd.placed, Number.MAX_SAFE_INTEGER);
      if (layout) this.settle(ctx, day, layout);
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

  // Why no robot can do a request at all (null: some can).
  private noRobot(request: Request): Warning["code"] | null {
    const robots = [...this.robots.values()];
    if (robots.some((c) => this.capable(c, request))) return null;
    const models = robots.filter((c) => this.modelCapable(c, request));
    if (models.length === 0) return "no_capable_robot";
    if (!models.some((c) => this.capability(c, request)))
      return "no_attachment";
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
    if (!kept && day === this.today && span.start < this.nowMin)
      return { why: "too_late" };
    // A charging robot cannot be on its way before it is ready.
    if (this.notBefore(ctx.robot.id, day, span.start) > span.start)
      return { why: "robot_charging" };
    for (const q of [...rd.reserved, ...rd.placed.filter((x) => x.frozen)]) {
      const other = q.spans.find((x) => x.day === day);
      if (other && other.start < span.end && other.end > span.start)
        return { why: "robot_busy" };
    }
    const layout = this.layOut(ctx, day, rd.placed, this.dayEnd(day), p);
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
      if (
        day < this.today ||
        (day === this.today && this.nowMin >= toMin(request.rental.end))
      ) {
        this.skipped.add(request.id);
        if (a)
          this.warn("capacity", request.id, a.robotId, {
            rental: true,
            past: true,
          });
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
            Number(y.robot.id === a?.robotId) -
              Number(x.robot.id === a?.robotId) ||
            x.robot.id.localeCompare(y.robot.id),
        );
      if (robots.length === 0) {
        this.warn("out_of_range", request.id, null, { rental: true });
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

  private placeFree(
    request: Request,
    from: Assignment | null,
    keepDay: number | null,
  ) {
    if (
      request.workMode === "per_tree" &&
      !(request.trees && request.trees > 0)
    ) {
      this.warn("no_trees", request.id, null);
      return;
    }
    const none = this.noRobot(request);
    if (none) {
      this.warn(none, request.id, null);
      return;
    }
    const capable = [...this.robots.values()].filter((c) =>
      this.capable(c, request),
    );
    if (!capable.some((c) => this.inRange(c, request))) {
      this.warn("out_of_range", request.id, null);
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
      this.warn(code, request.id, null, { rejected: r.rejected });
      return;
    }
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

  private reasonOf(
    request: Request,
    p: Placed,
    pass: Pass,
    rejected: unknown[],
  ) {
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
        if (s.day >= this.today && s.day <= this.lastDay)
          busyMin += s.end - s.start;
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

    const commitRequestIds = this.commits(assignments, byId);
    const today = this.todayActions(assignments, byId);

    const usable = this.robots.size;
    const capacity =
      usable *
      (input.horizonDays + 1) *
      (input.workEndHour - input.workStartHour) *
      60;
    const planned = new Set(assignments.map((a) => a.requestId));
    const unplaced = input.requests.filter(
      (r) => !planned.has(r.id) && !this.skipped.has(r.id),
    ).length;
    return {
      methodVersion: METHOD_VERSION,
      assignments,
      consideredRequestIds: input.requests
        .map((r) => r.id)
        .filter((id) => !this.skipped.has(id)),
      commitRequestIds,
      ...today,
      warnings: this.warnings,
      stats: {
        requests: input.requests.length,
        placed: assignments.length,
        unplaced,
        deadlineMissed: this.warnings.filter(
          (w) => w.code === "deadline_missed",
        ).length,
        commits: commitRequestIds.length,
        changed,
        utilization:
          capacity > 0 ? Math.round((busyMin / capacity) * 1000) / 1000 : 0,
      },
    };
  }

  // Tomorrow's assignments are committed at night (or a lock ops put on
  // tomorrow after the nightly run). Never without a price or tomorrow's
  // weather verdict.
  private commits(
    assignments: PlannedAssignment[],
    byId: Map<string, Request>,
  ): string[] {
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
    if (
      this.phiBlocks(request, parseDay(a.startDay)) ||
      this.phiBlocks(request, parseDay(last))
    ) {
      this.warn("phi_conflict", request.id, a.robotId, { day: a.startDay });
      return false;
    }
    const station = a.robotId
      ? this.robots.get(a.robotId)?.station.id
      : undefined;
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
  private todayActions(
    assignments: PlannedAssignment[],
    byId: Map<string, Request>,
  ) {
    const input = this.input;
    const dispatchRequestIds: string[] = [];
    const pauseMissionIds: string[] = [];
    const resumeMissionIds: string[] = [];
    const local = localMinute(this.nowMin);
    const working =
      local >= input.workStartHour * 60 && local < input.workEndHour * 60;
    const todayStr = dayString(this.today);
    for (const robot of [...input.robots].sort((a, b) =>
      a.id.localeCompare(b.id),
    )) {
      const mine = assignments
        .filter(
          (a) =>
            a.robotId === robot.id && a.slots?.some((s) => s.day === todayStr),
        )
        .sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
      const m = robot.openMission;
      if (m) {
        const a = mine.find(
          (x) => x.requestId === m.requestId && x.status === "dispatched",
        );
        const slot = a?.slots?.find((s) => s.day === todayStr);
        if (!a || !slot || a.dayCount === 1) continue;
        const lastDay = a.slots?.[a.slots.length - 1]?.day === todayStr;
        if (
          !lastDay &&
          (m.status === "running" || m.status === "accepted") &&
          this.nowMin >= toMin(slot.end)
        ) {
          pauseMissionIds.push(m.missionId);
        } else if (
          m.status === "paused" &&
          m.pausedBy === "planner" &&
          working &&
          this.nowMin >= toMin(slot.start) &&
          this.nowMin < toMin(slot.end)
        ) {
          const request = byId.get(a.requestId);
          const v = request ? this.verdict(request, this.today) : null;
          if (v === "suitable" || v === "risky")
            resumeMissionIds.push(m.missionId);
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
      if (this.notBefore(robot.id, this.today, this.nowMin) > this.nowMin)
        continue;
      const isRental = (x: PlannedAssignment) =>
        byId.get(x.requestId)?.workMode === "hourly_rental";
      const slotOf = (x: PlannedAssignment) =>
        x.slots?.find((s) => s.day === todayStr) as Slot;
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
          if (request.rental && this.nowMin >= toMin(request.rental.end))
            continue;
          if (v === "suitable" || v === "risky")
            dispatchRequestIds.push(next.requestId);
          else if (v === null)
            this.warn("weather_unknown", next.requestId, robot.id, {
              day: todayStr,
              dispatch: true,
            });
          break;
        }
        if (!working) break;
        const length = toMin(slot.end) - toMin(slot.start);
        // A single-day job that can no longer end today waits for a new day.
        if (
          next.dayCount === 1 &&
          this.nowMin + length > this.dayEnd(this.today)
        )
          break;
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
        if (v === "suitable" || v === "risky")
          dispatchRequestIds.push(next.requestId);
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
}
