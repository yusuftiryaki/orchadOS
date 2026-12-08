import { createHash, randomUUID } from "node:crypto";
import { createClient, type RealtimeChannel, type SupabaseClient } from "@supabase/supabase-js";
import {
  parseCameraRequest,
  parseInstantAction,
  parseMission,
  type Mission,
  type MissionState,
  type MissionType,
  type RobotAction,
} from "../../src/lib/robots/protocol";
import { resolveSupabaseEnv } from "../local-supabase";
import { FAKE_FRONT_JPEG, FAKE_PANO_JPEG } from "./fake-robot-images";

// A fake robot agent speaking orchados.robot/1 (docs/arayuzler.md "Robot görev
// protokolü"; spec 2026-12-02-robot-koprusu-design.md §5.3–5.4, §5.7) over the
// robot RPCs and its private Realtime channel robot:<robot_id>. It mows the
// order's area in a serpentine of lanes along y; by default its track has
// synthetic timestamps (t + 1 s per point) and it does not sleep while
// driving, so a mission takes a second or two. With pointMs it drives in real
// time (the fleet sim against the hosted test project, scripts/fleet-sim). By
// the order's mission (multi-service, docs/arayuzler.md "Görev türleri"): a
// spraying coverage drives back to its refill point between tanks and reports
// the mix applied; per_tree visits the trees and reports each; a rental goes
// to the entry, waits for the window, is driven by a fake remote control (a
// few legs) inside it and ends at the window's end. With `transit` (station
// network, docs/arayuzler.md "İstasyon ağı"): states carry state.transit and
// state.dock; a transit order walks its site route point by point at
// travelKmh (from inside the order's area to the route's start first; far
// from both: refused transit_far), sends its track and, when it docks, ends
// at order.dock's station and reports state.dock there. With a battery
// (fleet sim, package D) the robot drains it by the minute as the planner
// does (work and travel alike), charges at a station at the model's rate,
// refuses an order with `charging` (and ready_at) while it charges, and in a
// work order that carries order.dock walks the dock route to that station
// when the battery runs low (and for the planner's evening pause), charges,
// and walks the route back reversed. A virtual clock (`clock`) paces it by a
// simulated day's clock instead of the wall clock. Used
// by the web integration tests, the Playwright e2e and the fleet sim. Relative
// imports only: Playwright and the fleet sim CLI load it too.

const SCHEMA = "orchados.robot/1";
const AGENT_VERSION = "fake-robot/0.1.0";
/** The seed's simulated MARABA-I (supabase/seed.sql), robot@example.com. */
export const SEED_ROBOT_ID = "92000000-0000-4000-8000-000000000001";

const STATE_EVERY = 20; // points between live states
const CLOCK_POLL_MS = 100; // a virtual clock is checked this often (wall clock)
const CHUNK_POINTS = 60; // points per track chunk
const POINT_STEP_M = 0.5;
const M_PER_DEG = 111_320;

export type RobotPhase = "stopped" | "idle" | "waiting_order" | "running" | "holding" | "paused";
export type Via = "live" | "poll";

export interface CommandLogEntry {
  actionId: string;
  orderId: string;
  action: RobotAction;
  via: Via;
  /** Date.now() when the robot had it. */
  at: number;
}

export interface FakeRobotOptions {
  email: string;
  password: string;
  /** Reported in order_ack; the lanes are 0.8 × this apart. */
  workWidthM?: number;
  /** Join robot:<id> (instant_action, order_available; state out). */
  live?: boolean;
  /** The robot's id, from its configuration as the agent's robot.env. */
  robotId?: string;
  /**
   * robot_fetch_order while waiting for an order, holding or paused (the
   * agent's quiet-channel poll, 15 s). The robot also fetches after each chunk.
   */
  pollIntervalMs?: number;
  /**
   * Real time: this many ms per 0.5 m point while driving, and track
   * timestamps from the clock. Default 0: no waiting, synthetic timestamps.
   */
  pointMs?: number;
  /**
   * While waiting for an order, holding or paused: robot_report_state every
   * this many ms, as the agent's state keeps a robot online for the planner
   * (silent for 15 minutes = offline). On a virtual clock also as soon as
   * the clock moved (waiting for an order, the clock is checked every
   * CLOCK_POLL_MS): the planner and the minute job read the robot's state at
   * the clock they run at, as the agent's state every few seconds keeps it
   * current against the minute job (a state from the clock's previous step
   * kept a charged robot CHARGING and its last walk of the day went a step
   * late, past midnight). Default 0: off.
   */
  heartbeatMs?: number;
  /**
   * The robot's station: after a pause (the planner's evening pause) it
   * reports itself there, as the agent returns home and charges.
   */
  home?: { lat: number; lon: number };
  /**
   * Robot camera (docs/arayuzler.md "Kamera"): states carry
   * camera {front, pano360, live} (live is only reported, default false: the
   * fake robot streams no video; a test sets it to open a session),
   * and a camera_request (live, or in robot_fetch_order) is answered with a
   * synthetic JPEG uploaded to robot-snapshots and robot_report_snapshot, or
   * camera_result camera_unavailable for a kind it lacks. Default: none, as
   * before (the fleet sim does not set it).
   */
  camera?: { front?: boolean; pano360?: boolean; live?: boolean };
  /**
   * Station network: report state.transit true and state.dock (`dock`: the
   * station it starts docked at, "ST-…", or null; `at`: where it is); walk
   * transit orders at travelKmh (default 3) when paced. `battery`: minutes of
   * work on a full battery and minutes to charge from empty (the robot
   * model's battery_work_min and charge_min); without it the battery is not
   * modelled (soc fixed). `mowRateM2H`: a coverage takes area / rate in all
   * (the planner's work minutes). Default: none, as before.
   */
  transit?: {
    dock?: string | null;
    travelKmh?: number;
    at?: { lat: number; lon: number };
    battery?: { workMin: number; chargeMin: number };
    mowRateM2H?: number;
  };
  /**
   * The robot's clock (ms): paces driving, stops and charging by it instead
   * of the wall clock (a simulated day whose clock jumps between planner
   * runs). Messages keep wall-clock timestamps; the track takes this clock's.
   */
  clock?: () => number;
  /** Defaults: the local stack (tests/local-supabase.ts). */
  url?: string;
  anonKey?: string;
}

export interface RunOptions {
  /** Share of the path driven, 0..1 (default 1). */
  coverFraction?: number;
  /**
   * After this many points the robot stops driving and holds until a command
   * arrives (phase "holding"), so a test can command it mid-mission.
   */
  pauseAfterPoints?: number;
  /** Longest wait for an order, a command while holding, or resume while paused. */
  timeoutMs?: number;
  /**
   * Date.now() at which an order still open ends as aborted with the message
   * sim_end (the fleet sim's last minute), driving or paused.
   */
  stopAt?: number;
  /**
   * The robot pauses itself once (an obstacle) after this many points, or at
   * this share of the path, sends mission_state paused with no command and,
   * with a front camera, an automatic photo (reason self_paused); it resumes
   * by itself after `ms` (a resume or abort command ends the pause sooner; a
   * pause command makes it an ops pause, waiting for resume). Default: never.
   */
  selfPause?: { afterPoints?: number; atFraction?: number; ms: number };
  /** Refuse the order with this order_ack reason (e.g. "charging") instead of running it. */
  refuse?: string;
}

type Point = [t: number, lat: number, lon: number, work: boolean];
type XY = [number, number];
type Ring = XY[];
type Poly = Ring[]; // outer ring, then holes

interface Order {
  order_id: string;
  mission?: unknown;
  site: {
    features: {
      geometry: { type: string; coordinates: unknown };
      properties: Record<string, unknown>;
    }[];
  };
}

interface Instant {
  action_id: string;
  order_id: string;
  action: RobotAction;
  reason?: string;
}

// seq is strictly increasing per robot, across restarts and across fake
// robot instances (the seed robot is shared): microseconds of the clock.
let lastSeq = 0;
function nextSeq(): number {
  lastSeq = Math.max(lastSeq + 1, Date.now() * 1000);
  return lastSeq;
}

const now = () => new Date().toISOString();

// Automatic photos: at most one per reason in this long (spec §5.6).
const AUTO_SNAPSHOT_EVERY_MS = 120_000;

export interface AnswerEntry {
  actionId: string;
  orderId: string;
  ok: boolean;
  message: string;
}

export class FakeRobot {
  liveStatesSent = 0;
  /** Commands of the current order (first arrival), in order. */
  commandsReceived: RobotAction[] = [];
  commandLog: CommandLogEntry[] = [];
  /** Every action_result the server took, applied or not_current_order. */
  answers: AnswerEntry[] = [];
  /** Failures off the main path (answers sent from a Realtime callback). */
  errors: string[] = [];
  /** robot_fetch_order calls so far. */
  fetches = 0;
  /** Points driven of the current order, and the order's total. */
  progress = { index: 0, total: 0 };
  /** How each order arrived: the first fetch, a poll, or after the live nudge. */
  orderLog: { orderId: string; via: Via | "fetch"; at: number }[] = [];
  phase: RobotPhase = "stopped";
  /** The mission type of the last order taken (multi-service). */
  lastType: MissionType | null = null;
  /** The result sent for the last order finished (none for a plain mowing). */
  lastResult: Record<string, unknown> | null = null;
  /** Camera: snapshot ids reported, and failures answered (request id, code). */
  snapshotsSent: string[] = [];
  /** Automatic photos reported (self_paused, error), also in snapshotsSent. */
  autoSnapshotsSent: string[] = [];
  /** Times the robot paused itself (RunOptions.selfPause). */
  selfPauses = 0;
  cameraFailures: { requestId: string; message: string }[] = [];

  private readonly opts: Required<
    Omit<FakeRobotOptions, "url" | "anonKey" | "home" | "camera" | "transit" | "clock">
  >;
  /** Station network: transit support, the station it is docked at now. */
  private readonly transit: Transit | null;
  dockedAt: string | null = null;
  /** Station network: where the robot is (its last point, or its station). */
  private dockedPos: { lat: number; lon: number } | null = null;
  private readonly clock: (() => number) | null;
  // A virtual clock's pace: the clock time the robot has driven up to.
  private due = 0;
  // Battery minutes left (with a battery), and since when it charges.
  private batteryMin = 0;
  private chargeSince: number | null = null;
  private returning = false;
  /** Dockings (station, from, to by the robot's clock; to null while docked). */
  dockLog: { station: string; from: number; to: number | null }[] = [];
  /** Network: orders refused for charging; dock trips in work orders. */
  chargingRefusals = 0;
  dockTrips = 0;
  /** Network: metres walked on routes (transit orders and dock trips). */
  routeM = 0;
  private readonly home: { lat: number; lon: number } | null;
  private readonly camera: { front: boolean; live: boolean; pano360: boolean } | null;
  private snapshotPrefix: string | null = null;
  private readonly cameraSeen = new Set<string>();
  // Last automatic photo per reason: at most one in two minutes (spec §5.6).
  private readonly lastAuto = new Map<string, number>();
  private lastBeat = 0;
  // The virtual clock at the last beat (null: none yet, or no virtual clock).
  private lastBeatClock: number | null = null;
  private readonly client: SupabaseClient;
  private channel: RealtimeChannel | null = null;
  // Applied or answered action ids; queued ones wait to be applied; checking:
  // live ones of an unknown order while the robot asks the server.
  private seen = new Set<string>();
  private queued = new Set<string>();
  private checking = new Set<string>();
  private queue: Instant[] = [];
  private nudged = false;
  private wake: (() => void) | null = null;
  private currentOrder: string | null = null;
  private stopAt: number | null = null;

  constructor(opts: FakeRobotOptions) {
    this.opts = {
      email: opts.email,
      password: opts.password,
      workWidthM: opts.workWidthM ?? 1.0,
      live: opts.live ?? true,
      robotId: opts.robotId ?? SEED_ROBOT_ID,
      pollIntervalMs: opts.pollIntervalMs ?? 15_000,
      pointMs: opts.pointMs ?? 0,
      heartbeatMs: opts.heartbeatMs ?? 0,
    };
    this.home = opts.home ?? null;
    this.transit = opts.transit
      ? {
          travelKmh: opts.transit.travelKmh ?? 3,
          battery: opts.transit.battery ?? null,
          mowRateM2H: opts.transit.mowRateM2H ?? null,
        }
      : null;
    this.clock = opts.clock ?? null;
    this.dockedPos = opts.transit?.at ?? null;
    if (this.transit?.battery) this.batteryMin = this.transit.battery.workMin;
    if (opts.transit?.dock) this.dockAt(opts.transit.dock, this.dockedPos);
    this.camera = opts.camera
      ? {
          front: opts.camera.front ?? false,
          live: opts.camera.live ?? false,
          pano360: opts.camera.pano360 ?? false,
        }
      : null;
    const env =
      opts.url && opts.anonKey ? { url: opts.url, anonKey: opts.anonKey } : resolveSupabaseEnv();
    this.client = createClient(env.url, env.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  private get stopped(): boolean {
    return this.phase === "stopped";
  }

  get robotId(): string {
    return this.opts.robotId;
  }

  /** The live channel's state, or null without one. */
  get channelStatus(): string | null {
    return this.channel?.state ?? null;
  }

  async start(): Promise<void> {
    const { data, error } = await this.client.auth.signInWithPassword({
      email: this.opts.email,
      password: this.opts.password,
    });
    if (error) throw error;
    if (this.opts.live) {
      await this.client.realtime.setAuth(data.session.access_token);
      const joined = await joinRobotChannel(this.client, this.opts.robotId, {
        instant_action: (payload) => this.onLiveAction(payload),
        order_available: () => {
          this.nudged = true;
          this.signal();
        },
        ...(this.camera
          ? {
              camera_request: (payload: unknown) =>
                void this.onCameraRequest(payload).catch((e: unknown) =>
                  this.fail(`camera_request: ${String(e)}`),
                ),
            }
          : {}),
      });
      if (joined.status !== "SUBSCRIBED") {
        await this.client.removeChannel(joined.channel);
        throw new Error(`robot channel: ${joined.status} ${joined.error ?? ""}`);
      }
      this.channel = joined.channel;
    }
    this.phase = "idle";
  }

  /** An idle state to the server (the agent's state at start). */
  async reportIdle(): Promise<void> {
    this.lastBeat = Date.now();
    await this.rpc("robot_report_state", { p_state: this.idleState() });
  }

  async stop(): Promise<void> {
    if (this.stopped) return;
    if (this.channel) await this.client.removeChannel(this.channel);
    this.channel = null;
    // Local only: a global sign-out would revoke the other instances' sessions.
    await this.client.auth.signOut({ scope: "local" });
    this.phase = "stopped";
    this.signal();
  }

  async runNextOrder(
    opts: RunOptions = {},
  ): Promise<{ orderId: string; outcome: "done" | "aborted" | "rejected" }> {
    const coverFraction = opts.coverFraction ?? 1;
    const timeoutMs = opts.timeoutMs ?? 30_000;
    this.stopAt = opts.stopAt ?? null;
    const order = await this.awaitOrder(timeoutMs);
    const orderId = order.order_id;
    // Network, with a battery: charging on the dock (CHARGING, not yet full)
    // refuses every order, with when it will be full (docs/arayuzler.md
    // "Uygun olmayan robot"); full on the dock (DOCKED_IDLE) it takes it.
    const charging = this.chargingLeftMin();
    const refuse = opts.refuse ?? (charging > 0 ? "charging" : undefined);
    if (refuse) {
      await this.rpc("robot_ack_order", {
        p_ack: this.msg({
          order_id: orderId,
          accepted: false,
          reason: refuse,
          agent_version: AGENT_VERSION,
          ...(refuse === "charging" && charging > 0
            ? { ready_at: new Date(Date.now() + charging * 60_000).toISOString() }
            : {}),
        }),
      });
      if (refuse === "charging") this.chargingRefusals += 1;
      this.currentOrder = null;
      if (!this.stopped) this.phase = "idle";
      return { orderId, outcome: "rejected" };
    }
    try {
      const plan = planMission(order, this.opts.workWidthM, this.opts.pointMs, this.transit, {
        from: this.transit ? this.dockedPos : null,
        clocked: this.clock !== null,
      });
      if (plan === "transit_far") {
        await this.rpc("robot_ack_order", {
          p_ack: this.msg({
            order_id: orderId,
            accepted: false,
            reason: "transit_far",
            agent_version: AGENT_VERSION,
          }),
        });
        return { orderId, outcome: "rejected" };
      }
      if (!plan) {
        await this.rpc("robot_ack_order", {
          p_ack: this.msg({
            order_id: orderId,
            accepted: false,
            reason: "site_invalid",
            agent_version: AGENT_VERSION,
          }),
        });
        throw new Error("fake robot: the order's site has no area");
      }
      await this.rpc("robot_ack_order", {
        p_ack: this.msg({
          order_id: orderId,
          accepted: true,
          reason: null,
          work_width_m: this.opts.workWidthM,
          agent_version: AGENT_VERSION,
        }),
      });
      const outcome = await this.drive(
        orderId,
        plan,
        coverFraction,
        opts.pauseAfterPoints,
        timeoutMs,
        opts.selfPause,
      );
      return { orderId, outcome };
    } finally {
      this.stopAt = null;
      this.inOrder = false;
      this.currentOrder = null;
      this.progress = { index: 0, total: 0 };
      if (!this.stopped) this.phase = "idle";
    }
  }

  // --- driving ------------------------------------------------------------

  private async drive(
    orderId: string,
    plan: Plan,
    coverFraction: number,
    holdAfter: number | undefined,
    timeoutMs: number,
    selfPauseOpt?: RunOptions["selfPause"],
  ): Promise<"done" | "aborted"> {
    const total = Math.max(
      1,
      Math.round(plan.points.length * Math.min(1, Math.max(0, coverFraction))),
    );
    const paced = this.opts.pointMs > 0 || this.clock !== null;
    let t = Math.floor(this.now() / 1000);
    this.due = this.now();
    const net = this.transit !== null;
    this.inOrder = true;
    let chunkSeq = 0;
    let pending: Point[] = [];
    let last: Point | null = null;
    let heading: number | null = null;
    this.progress = { index: 0, total };
    const selfPauseAt = !selfPauseOpt
      ? null
      : (selfPauseOpt.afterPoints ??
        Math.max(1, Math.round(total * Math.min(1, Math.max(0, selfPauseOpt.atFraction ?? 0.5)))));
    let atHome = false;
    // Away from the path at a stop (a spraying's refill point).
    let stopPos: { lat: number; lon: number } | null = null;
    const state = (mission_state: MissionState, index: number) =>
      this.msg({
        order_id: orderId,
        seq: nextSeq(),
        mission_state,
        progress: { index, total, lap: 1 },
        work: atHome || stopPos || this.dockedAt ? false : (last?.[3] ?? false),
        position: net
          ? this.positionNow()
          : atHome && this.home
            ? { lat: this.home.lat, lon: this.home.lon, fix: "rtk_fixed", sigma_m: 0.02 }
            : stopPos
              ? { lat: stopPos.lat, lon: stopPos.lon, fix: "rtk_fixed", sigma_m: 0.02 }
              : last
                ? { lat: last[1], lon: last[2], fix: "rtk_fixed", sigma_m: 0.02 }
                : null,
        heading_deg: atHome || stopPos || this.dockedAt ? null : heading,
        battery: this.batteryState(0.8),
        skipped: 0,
        errors: [],
        ...this.cameraState(),
        ...(this.transit ? { transit: true, dock: this.dockedAt } : {}),
      });
    const flush = async () => {
      if (pending.length === 0) return;
      await this.rpc("robot_append_track", {
        p_chunk: this.msg({ order_id: orderId, chunk_seq: chunkSeq, points: pending }),
      });
      chunkSeq += 1;
      pending = [];
    };
    // A change of state goes to the server and, like the agent's 1 Hz state,
    // on the channel too (the starting state only to the server).
    const report = async (s: Record<string, unknown>) => {
      await this.rpc("robot_report_state", { p_state: s });
      await this.sendLive(s);
    };
    const finish = async (outcome: "done" | "aborted", index: number, message = "") => {
      await flush();
      await report(state(outcome, index));
      this.lastResult = plan.result ? plan.result(index, outcome === "done") : null;
      const result = this.msg({
        order_id: orderId,
        outcome,
        last_chunk_seq: chunkSeq - 1,
        message,
        ...(this.lastResult ? { result: this.lastResult } : {}),
      });
      // The agent sends its result again after a transient failure (a lock
      // wait past the statement timeout while the planner applies a plan).
      for (let attempt = 1; ; attempt++) {
        try {
          await this.rpc("robot_finish_order", { p_result: result });
          break;
        } catch (e) {
          if (attempt >= 3 || !/statement timeout|deadlock/.test(String(e))) throw e;
          await new Promise((r) => setTimeout(r, 2_000 * attempt));
        }
      }
      // Docked at the end of a transit: where it is now (state.dock). A work
      // order ended while the robot charged on its dock trip leaves it there.
      if (plan.type === "transit" && outcome === "done" && plan.dockAt) {
        this.dockAt(plan.dockAt.name, { lat: plan.dockAt.lat, lon: plan.dockAt.lon });
        await this.rpc("robot_report_state", { p_state: this.idleState() });
      }
      return outcome;
    };
    const over = () => this.stopAt !== null && Date.now() >= this.stopAt;

    this.lastResult = null;
    this.lastType = plan.type;
    this.phase = "running";
    // Out of the station.
    if (this.transit) this.undock();
    await this.rpc("robot_report_state", { p_state: state("starting", 0) });
    await this.rpc("robot_report_state", { p_state: state("running", 0) });

    // Commands, live or polled, apply between points and during stops:
    // "aborted" or "sim_end" ends the order, null goes on.
    const commands = async (index: number): Promise<"aborted" | "sim_end" | null> => {
      while (this.queue.length > 0) {
        const c = this.queue.shift()!;
        if (c.action === "abort") {
          await this.ackAction(c, true);
          return "aborted";
        }
        if (c.action === "resume") {
          await this.ackAction(c, false, "not_paused");
          continue;
        }
        // pause: until resume (or abort). With a station the robot goes home
        // and waits there (the planner's evening pause).
        await this.ackAction(c, true);
        this.phase = "paused";
        await flush();
        // Network: the planner's evening pause walks the order.dock route to
        // its station, charges there and, resumed, walks back (spec §7.2).
        if (net && plan.dockRoute && c.reason === "planner_evening") {
          const why = await away("evening", index);
          if (why) return why;
          continue;
        }
        atHome = this.home !== null;
        await report(state("paused", index));
        for (;;) {
          const pausedLimit =
            this.stopAt === null ? timeoutMs : Math.min(timeoutMs, this.stopAt - Date.now());
          try {
            await this.waitUntil(
              () => this.queue.length > 0,
              pausedLimit,
              "resume while paused",
              () => state("paused", index),
            );
          } catch (e) {
            if (over()) return "sim_end";
            throw e;
          }
          const next = this.queue.shift()!;
          if (next.action === "pause") {
            await this.ackAction(next, true);
            continue;
          }
          await this.ackAction(next, true);
          if (next.action === "abort") return "aborted";
          this.phase = "running";
          atHome = false;
          await report(state("running", index));
          break;
        }
      }
      return null;
    };
    // The robot pauses itself (an obstacle): paused with no command, an
    // automatic photo with a front camera, and on by itself after the pause
    // (or a resume). A pause command meanwhile is put back for commands():
    // the robot stays paused, now for ops, until resume.
    const selfPause = async (index: number): Promise<"aborted" | "sim_end" | null> => {
      await flush();
      this.phase = "paused";
      this.selfPauses += 1;
      await report(state("paused", index));
      if (this.camera?.front) {
        await this.autoSnapshot("self_paused", last, heading).catch((e: unknown) =>
          this.fail(`auto snapshot: ${String(e)}`),
        );
      }
      const until = Date.now() + (selfPauseOpt?.ms ?? 0);
      for (;;) {
        if (over()) return "sim_end";
        const next = this.queue.shift();
        if (next?.action === "abort") {
          await this.ackAction(next, true);
          return "aborted";
        }
        if (next?.action === "pause") {
          this.queue.unshift(next);
          return null;
        }
        if (next) {
          await this.ackAction(next, true);
          break;
        }
        if (Date.now() >= until) break;
        const woke = await this.sleep(
          Math.min(until - Date.now(), this.opts.pollIntervalMs),
          () => this.queue.length > 0 || over(),
        );
        if (this.stopped) throw new Error("fake robot: stopped");
        await this.beat(() => state("paused", index));
        if (!woke && Date.now() < until) await this.poll();
      }
      this.phase = "running";
      await report(state("running", index));
      return null;
    };
    const ended = (why: "aborted" | "sim_end", index: number) =>
      finish("aborted", index, why === "sim_end" ? "sim_end" : "");
    // A stop of the plan (refill, a tree's work, a rental's wait): until its
    // time is up (at once without a pace), answering commands meanwhile.
    const hold = async (stop: Stop, index: number): Promise<"aborted" | "sim_end" | null> => {
      if (stop.position) {
        await flush();
        stopPos = stop.position;
        await report(state("running", index));
      }
      const until = this.now() + (paced ? (stop.ms ?? 0) : 0);
      const at = paced && stop.until !== undefined ? Math.max(until, stop.until) : until;
      for (;;) {
        const why = await commands(index);
        if (why) return why;
        if (over()) return "sim_end";
        if (this.now() >= at) break;
        const woke = await this.sleep(
          this.clock ? CLOCK_POLL_MS : Math.min(at - Date.now(), this.opts.pollIntervalMs),
          () => this.queue.length > 0 || over(),
        );
        await this.beat(() => state("running", index));
        if (!woke && this.now() < at) await this.pollEvery();
      }
      stopPos = null;
      this.due = Math.max(this.due, this.now());
      return null;
    };

    // Network: walks the points ([lat, lon]) at the travel pace with the
    // tool off (track points too); `route`: on a route (counted as route
    // metres), else inside the parcel, which takes no time or battery, as
    // the planner counts it (it works and leaves at the entry). True when
    // the sim ended on the way.
    const walk = async (
      pts: [number, number][],
      ms: MissionState,
      index: number,
      route: boolean,
    ): Promise<boolean> => {
      for (let k = 1; k < pts.length; k++) {
        const d = distM(pts[k - 1], pts[k]);
        const minutes = route ? this.travelMin(d) : 0;
        if (paced && route) {
          await this.pace(minutes * 60_000, over);
          if (over()) return true;
          t = Math.max(t + 0.01, Math.round(this.trackNow() / 10) / 100);
        } else t += 1;
        this.drain(minutes);
        if (route) this.routeM += d;
        const [lat, lon] = pts[k];
        if (last) heading = headingDeg(last, lat, lon);
        last = [t, lat, lon, false];
        this.dockedPos = { lat, lon };
        pending.push(last);
        if (pending.length >= CHUNK_POINTS) await flush();
        await this.beat(() => state(ms, index));
      }
      return false;
    };

    // Network, a work order with order.dock: to the dock station (inside the
    // area to the route's start, then the route), docked and charging until
    // full (battery) or until resumed (the evening pause; a pause on the way
    // makes a battery trip wait too), then the route back reversed and on to
    // where it stopped. Commands apply while docked.
    const away = async (
      why: "battery" | "evening",
      index: number,
    ): Promise<"aborted" | "sim_end" | null> => {
      const d = plan.dockRoute as DockRoute;
      const back: [number, number] = this.dockedPos
        ? [this.dockedPos.lat, this.dockedPos.lon]
        : d.route[0];
      // Walking there the order runs (battery trip; supervisor RETURNING) or
      // stays paused (evening); docked, a battery trip reports charging
      // (the report reads the dock intervals from the tracks either way).
      const ms: MissionState = why === "battery" ? "running" : "paused";
      let paused = why === "evening";
      let waited = false;
      if (why === "battery") this.dockTrips += 1;
      await flush();
      this.returning = true;
      await report(state(ms, index));
      const out =
        (await walk(densify(back, d.route[0]), ms, index, false)) ||
        (await walk(d.route, ms, index, true));
      this.returning = false;
      if (out) return "sim_end";
      await flush();
      this.dockAt(d.station.name, { lat: d.station.lat, lon: d.station.lon });
      await report(state(paused ? "paused" : "charging", index));
      for (;;) {
        while (this.queue.length > 0) {
          const c = this.queue.shift()!;
          if (c.action === "abort") {
            await this.ackAction(c, true);
            return "aborted";
          }
          if (c.action === "pause") {
            await this.ackAction(c, true);
            paused = true;
            this.phase = "paused";
            await report(state("paused", index));
          } else if (paused) {
            await this.ackAction(c, true);
            paused = false;
            this.phase = "running";
          } else await this.ackAction(c, false, "not_paused");
        }
        if (over()) return "sim_end";
        const left = this.chargingLeftMin();
        if (!paused && left <= 0) break;
        // Charging on a virtual clock: on the robot's time line to the minute.
        if (!paused && this.clock) {
          this.due = this.batteryNow();
          await this.pace(left * 60_000, () => this.queue.length > 0 || over());
          await this.beat(() => state("charging", index));
          continue;
        }
        waited = true;
        const woke = await this.sleep(
          this.clock ? CLOCK_POLL_MS : this.opts.pollIntervalMs,
          () => this.queue.length > 0 || over(),
        );
        await this.beat(() => state(paused ? "paused" : "charging", index));
        if (!woke) await this.pollEvery();
      }
      // Resumed by a command (the morning): from the clock's time.
      if (waited) this.due = Math.max(this.due, this.now());
      this.undock();
      this.phase = "running";
      // Leaving the dock: a point there at this time (the stay in the track).
      t = Math.max(t + 0.01, paced ? Math.round(this.trackNow() / 10) / 100 : t + 1);
      last = [t, d.station.lat, d.station.lon, false];
      pending.push(last);
      await report(state("running", index));
      const home =
        (await walk([...d.route].reverse(), "running", index, true)) ||
        (await walk(densify(d.route[0], back), "running", index, false));
      return home ? "sim_end" : null;
    };

    for (let i = 0; i < total; i++) {
      const [x, y, work] = plan.points[i];
      const [lat, lon] = plan.toLatLon(x, y);
      if (paced) {
        await this.pace(
          plan.pointMsAt?.(i) ?? this.opts.pointMs,
          () => this.queue.length > 0 || over(),
        );
        if (over()) return finish("aborted", i, "sim_end");
        t = Math.max(t + 0.01, Math.round(this.trackNow() / 10) / 100);
      }
      if (last) heading = headingDeg(last, lat, lon);
      if (net) {
        this.drain(plan.minAt?.(i) ?? 0);
        if (plan.type === "transit" && last && i > 0)
          this.routeM += distM([last[1], last[2]], [lat, lon]);
        this.dockedPos = { lat, lon };
      }
      last = [t, lat, lon, work];
      if (!paced) t += 1;
      pending.push(last);
      const index = i + 1;
      this.progress = { index, total };
      if (index % STATE_EVERY === 0) await this.sendLive(state("running", index));
      await this.beat(() => state("running", index));
      if (index % CHUNK_POINTS === 0) {
        await flush();
        await this.poll();
      }
      if (holdAfter !== undefined && index === holdAfter) {
        await flush();
        this.phase = "holding";
        await this.waitUntil(() => this.queue.length > 0, timeoutMs, "a command while holding");
        this.phase = "running";
      }
      if (selfPauseAt !== null && index === selfPauseAt) {
        const why = await selfPause(index);
        if (why) return ended(why, index);
      }
      const stop = plan.stops?.get(i);
      if (stop) {
        const why = await hold(stop, index);
        if (why) return ended(why, index);
      }
      const why = await commands(index);
      if (why) return ended(why, index);
      // Network: the battery runs low in a work order with order.dock.
      if (net && plan.dockRoute && plan.type !== "transit" && this.lowBattery(plan.dockRoute)) {
        const gone = await away("battery", index);
        if (gone) return ended(gone, index);
      }
    }
    return finish("done", total);
  }

  // --- orders and commands -------------------------------------------------

  private async awaitOrder(timeoutMs: number): Promise<Order> {
    this.nudged = false;
    let via: Via | "fetch" = "fetch";
    const until = Date.now() + timeoutMs;
    for (;;) {
      const order = await this.fetch(via === "fetch" ? "poll" : via);
      if (order) {
        this.orderLog.push({ orderId: order.order_id, via, at: Date.now() });
        return order;
      }
      this.phase = "waiting_order";
      const left = Math.min(until, this.stopAt ?? until) - Date.now();
      if (left <= 0) throw new Error("fake robot: no order");
      await this.beat(() => this.idleState());
      if (this.clock) {
        // On a virtual clock: a beat as soon as the clock moves; the order
        // is still fetched on a nudge or every pollIntervalMs.
        const fetchAt = Date.now() + Math.min(left, this.opts.pollIntervalMs);
        while (!this.nudged && !this.stopped && Date.now() < fetchAt) {
          await this.sleep(Math.min(fetchAt - Date.now(), CLOCK_POLL_MS), () => this.nudged);
          if (!this.nudged && !this.stopped) await this.beat(() => this.idleState());
        }
      } else await this.sleep(Math.min(left, this.opts.pollIntervalMs), () => this.nudged);
      via = this.nudged ? "live" : "poll";
      this.nudged = false;
      if (this.stopped) throw new Error("fake robot: stopped");
    }
  }

  /** robot_fetch_order; queues its pending commands. Returns the open order. */
  private async fetch(via: Via): Promise<Order | null> {
    this.fetches += 1;
    const data = (await this.rpc("robot_fetch_order", {})) as {
      order: Order | null;
      commands: unknown[];
      snapshot_prefix?: string;
      camera_requests?: unknown[];
    };
    if (typeof data.snapshot_prefix === "string") this.snapshotPrefix = data.snapshot_prefix;
    if (this.camera) {
      for (const r of data.camera_requests ?? []) {
        void this.onCameraRequest(r).catch((e: unknown) =>
          this.fail(`camera_request: ${String(e)}`),
        );
      }
    }
    // The open order is the one the robot takes: its commands are current.
    if (data.order && this.currentOrder === null) {
      this.currentOrder = data.order.order_id;
      // Found by another fetch than awaitOrder's (a live command's check).
      this.nudged = true;
      this.signal();
    }
    for (const c of data.commands) this.receive(c, via);
    return data.order;
  }

  private async poll(): Promise<void> {
    await this.fetch("poll");
  }

  private onLiveAction(payload: unknown) {
    const c = parseInstantAction(payload);
    if (!c || this.known(c.action_id)) return;
    if (c.order_id === this.currentOrder) {
      this.accept(c, "live");
      return;
    }
    // An order the robot does not know as current may be one just
    // dispatched: ask the server first (docs/arayuzler.md, "Güncel olmayan
    // siparişe komut"), and reject only if it is still not the current order.
    this.checking.add(c.action_id);
    const at = Date.now();
    void this.fetch("poll")
      .then(async () => {
        this.checking.delete(c.action_id);
        if (this.seen.has(c.action_id) || this.queued.has(c.action_id)) return;
        if (c.order_id === this.currentOrder) this.accept(c, "live", at);
        else await this.reject(c);
      })
      .catch((e: unknown) => {
        this.checking.delete(c.action_id);
        this.fail(`live instant_action ${c.action_id}: ${String(e)}`);
      });
  }

  private known(actionId: string): boolean {
    return this.seen.has(actionId) || this.queued.has(actionId) || this.checking.has(actionId);
  }

  private receive(raw: unknown, via: Via) {
    const c = parseInstantAction(raw);
    // A live copy under check is the check's to decide (and to log as live).
    if (!c || this.known(c.action_id)) return;
    if (c.order_id === this.currentOrder) this.accept(c, via);
    else
      void this.reject(c).catch((e: unknown) => this.fail(`answer ${c.action_id}: ${String(e)}`));
  }

  /** A command of the current order: logged and queued until applied. */
  private accept(c: Instant, via: Via, at = Date.now()) {
    this.queued.add(c.action_id);
    this.commandsReceived.push(c.action);
    this.commandLog.push({ actionId: c.action_id, orderId: c.order_id, action: c.action, via, at });
    this.queue.push(c);
    this.signal();
  }

  /** Never applied (docs/arayuzler.md "Güncel olmayan siparişe komut"). */
  private async reject(c: Instant) {
    await this.ackAction(c, false, "not_current_order");
  }

  private fail(message: string) {
    this.errors.push(message);
    console.error(`[fake-robot] ${message}`);
  }

  private async ackAction(c: Instant, ok: boolean, message = "") {
    await this.rpc("robot_ack_action", {
      p_result: this.msg({ action_id: c.action_id, ok, message }),
    });
    this.seen.add(c.action_id);
    this.queued.delete(c.action_id);
    this.answers.push({ actionId: c.action_id, orderId: c.order_id, ok, message });
  }

  /**
   * Waits for cond, polling robot_fetch_order every pollIntervalMs meanwhile
   * (and reporting beatState, when given, every heartbeatMs).
   */
  private async waitUntil(
    cond: () => boolean,
    timeoutMs: number,
    what: string,
    beatState?: () => Record<string, unknown>,
  ) {
    const until = Date.now() + timeoutMs;
    while (!cond()) {
      const left = until - Date.now();
      if (left <= 0 || this.stopped) throw new Error(`fake robot: no ${what}`);
      if (beatState) await this.beat(beatState);
      const woke = await this.sleep(Math.min(left, this.opts.pollIntervalMs), cond);
      if (!woke && !cond()) await this.poll();
    }
  }

  /**
   * robot_report_state when heartbeatMs has passed since the last beat, or
   * the virtual clock moved.
   */
  private async beat(state: () => Record<string, unknown>) {
    const moved = this.clock !== null && this.clock() !== this.lastBeatClock;
    if (
      this.opts.heartbeatMs <= 0 ||
      (!moved && Date.now() - this.lastBeat < this.opts.heartbeatMs)
    )
      return;
    this.lastBeat = Date.now();
    this.lastBeatClock = this.clock ? this.clock() : null;
    await this.rpc("robot_report_state", { p_state: state() });
  }

  // --- station network: clock, battery, docking -----------------------------

  /** The robot's clock: the virtual one when given, else the wall clock. */
  now(): number {
    return this.clock ? this.clock() : Date.now();
  }

  /**
   * A track point's time: on a virtual clock the time the robot has driven
   * up to (the clock itself jumps between planner runs), else the clock.
   */
  private trackNow(): number {
    return this.clock ? Math.max(this.due, 0) : Date.now();
  }

  /**
   * The battery's clock: on a virtual clock the robot's own time line (the
   * time driven up to, or the clock while it waits), so a charge ends when
   * it ends, not at the clock's next jump.
   */
  private batteryNow(): number {
    if (!this.clock) return Date.now();
    return this.inOrder ? this.due : Math.max(this.due, this.clock());
  }
  // Driving an order (its time line is `due`), not waiting for one.
  private inOrder = false;

  /**
   * The fleet sim's end moves (a simulated day ended): an order still open
   * then ends as aborted (sim_end), and a robot waiting for an order stops
   * waiting.
   */
  endAt(at: number): void {
    this.stopAt = at;
    this.signal();
  }

  /**
   * Waits ms of driving: on the wall clock a sleep; on a virtual clock until
   * the clock passes the time driven so far (it catches up at once when the
   * clock jumped ahead). Early when cond holds.
   */
  private async pace(ms: number, cond: () => boolean): Promise<void> {
    if (!this.clock) {
      await this.sleep(ms, cond);
      return;
    }
    this.due += ms;
    while (this.clock() < this.due && !cond() && !this.stopped) {
      await this.sleep(CLOCK_POLL_MS, cond);
    }
  }

  private lastPoll = 0;
  /** robot_fetch_order at most every pollIntervalMs (short waits on a virtual clock). */
  private async pollEvery(): Promise<void> {
    if (Date.now() - this.lastPoll < this.opts.pollIntervalMs) return;
    this.lastPoll = Date.now();
    await this.poll();
  }

  private travelMin(metres: number): number {
    return (metres / ((this.transit?.travelKmh ?? 3) * 1000)) * 60;
  }

  /** Battery minutes used (work or travel), as the planner counts them. */
  private drain(minutes: number) {
    const b = this.transit?.battery;
    if (!b || minutes <= 0) return;
    this.settleCharge();
    if (this.batteryMin > 0 && this.batteryMin - minutes <= 0)
      this.fail(
        `battery empty (${this.lastType ?? "?"} order ${this.currentOrder?.slice(0, 8) ?? "-"}, ${this.phase}: ${this.batteryMin.toFixed(1)} of ${minutes.toFixed(1)} min)`,
      );
    this.batteryMin = Math.max(0, this.batteryMin - minutes);
  }

  // Charging on the dock up to now: proportional, the model's charge_min
  // from empty to full; at once when the robot is not paced.
  private settleCharge() {
    const b = this.transit?.battery;
    if (!b || this.chargeSince === null) return;
    const t = this.batteryNow();
    const paced = this.opts.pointMs > 0 || this.clock !== null;
    const gain = paced ? (((t - this.chargeSince) / 60_000) * b.workMin) / b.chargeMin : b.workMin;
    this.batteryMin = Math.min(b.workMin, this.batteryMin + gain);
    this.chargeSince = t;
  }

  /** Minutes until full while charging on the dock; 0 when full or not charging. */
  chargingLeftMin(): number {
    const b = this.transit?.battery;
    if (!b || this.dockedAt === null) return 0;
    this.settleCharge();
    const left = ((b.workMin - this.batteryMin) * b.chargeMin) / b.workMin;
    return left > 0.01 ? left : 0;
  }

  /** state.battery: the modelled soc and supervisor phase, else a fixed soc. */
  private batteryState(fixed: number): { soc: number; supervisor: string } {
    const b = this.transit?.battery;
    if (!b) return { soc: fixed, supervisor: "ok" };
    const charging = this.chargingLeftMin() > 0;
    const soc = Math.round((this.batteryMin / b.workMin) * 1000) / 1000;
    const supervisor = this.dockedAt
      ? charging
        ? "CHARGING"
        : "DOCKED_IDLE"
      : this.returning
        ? "RETURNING"
        : "NORMAL";
    return { soc, supervisor };
  }

  private positionNow(): Record<string, unknown> | null {
    const p = this.dockedPos ?? this.home;
    return p ? { lat: p.lat, lon: p.lon, fix: "rtk_fixed", sigma_m: 0.02 } : null;
  }

  /** Docked at a station (state.dock): charging starts. */
  private dockAt(name: string, at: { lat: number; lon: number } | null) {
    this.dockedAt = name;
    if (at) this.dockedPos = at;
    this.chargeSince = this.batteryNow();
    this.dockLog.push({ station: name, from: this.batteryNow(), to: null });
  }

  /** Off the dock (an order starts, or the dock trip goes back). */
  private undock() {
    if (this.dockedAt === null) return;
    this.settleCharge();
    this.chargeSince = null;
    const open = this.dockLog.at(-1);
    if (open && open.to === null) open.to = this.batteryNow();
    this.dockedAt = null;
  }

  // The battery left would only just take the robot to its dock station:
  // the reserve (15 %) plus the route, as the planner returns a robot to
  // order.dock (the walk inside the parcel to the route's start is free).
  private lowBattery(d: DockRoute): boolean {
    const b = this.transit?.battery;
    if (!b) return false;
    const need = 0.15 * b.workMin + Math.ceil(this.travelMin(d.lengthM));
    return this.batteryMin - need < 1;
  }

  /** The state of a robot without an order, at its station when it has one. */
  private idleState(): Record<string, unknown> {
    return this.msg({
      order_id: null,
      seq: nextSeq(),
      mission_state: "idle",
      progress: null,
      work: false,
      position: this.dockedPos
        ? { lat: this.dockedPos.lat, lon: this.dockedPos.lon, fix: "rtk_fixed", sigma_m: 0.02 }
        : this.home
          ? { lat: this.home.lat, lon: this.home.lon, fix: "rtk_fixed", sigma_m: 0.02 }
          : null,
      heading_deg: null,
      battery: this.batteryState(0.9),
      skipped: 0,
      errors: [],
      ...this.cameraState(),
      ...(this.transit ? { transit: true, dock: this.dockedAt } : {}),
    });
  }

  // --- camera ---------------------------------------------------------------

  private cameraState(): Record<string, unknown> {
    return this.camera ? { camera: { ...this.camera } } : {};
  }

  /**
   * A camera_request (once per request id): a synthetic JPEG into the
   * robot's folder (an object already there counts as uploaded), then
   * robot_report_snapshot; a kind the robot lacks gets camera_unavailable.
   */
  private async onCameraRequest(raw: unknown): Promise<void> {
    const req = parseCameraRequest(raw);
    if (!req || !this.camera || this.cameraSeen.has(req.request_id)) return;
    this.cameraSeen.add(req.request_id);
    if (!this.camera[req.kind]) {
      await this.rpc("robot_report_camera_result", {
        p_result: this.msg({
          request_id: req.request_id,
          ok: false,
          message: "camera_unavailable",
        }),
      });
      this.cameraFailures.push({ requestId: req.request_id, message: "camera_unavailable" });
      return;
    }
    const id = await this.uploadSnapshot(req.kind, "requested", req.request_id, null, null);
    if (id === null) {
      await this.rpc("robot_report_camera_result", {
        p_result: this.msg({ request_id: req.request_id, ok: false, message: "upload_failed" }),
      });
      this.cameraFailures.push({ requestId: req.request_id, message: "upload_failed" });
    }
  }

  /**
   * An automatic photo (spec §5.6) from the front camera: the robot paused
   * itself or hit an error; at most one per reason in two minutes.
   */
  private async autoSnapshot(
    reason: "self_paused" | "error",
    at: Point | null,
    heading: number | null,
  ): Promise<void> {
    if (!this.camera?.front) return;
    const last = this.lastAuto.get(reason);
    if (last !== undefined && Date.now() - last < AUTO_SNAPSHOT_EVERY_MS) return;
    this.lastAuto.set(reason, Date.now());
    const position = at ? { lat: at[1], lon: at[2], fix: "rtk_fixed", sigma_m: 0.02 } : null;
    const id = await this.uploadSnapshot("front", reason, null, position, heading);
    if (id) this.autoSnapshotsSent.push(id);
  }

  /**
   * A synthetic JPEG into the robot's folder (an object already there counts
   * as uploaded), then robot_report_snapshot. Null when the upload failed.
   */
  private async uploadSnapshot(
    kind: "front" | "pano360",
    reason: "requested" | "self_paused" | "error",
    requestId: string | null,
    at: Record<string, unknown> | null,
    heading: number | null,
  ): Promise<string | null> {
    if (!this.snapshotPrefix) await this.fetch("poll");
    const image = kind === "front" ? FAKE_FRONT_JPEG : FAKE_PANO_JPEG;
    const bytes = Buffer.from(image.base64, "base64");
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const path = `${this.snapshotPrefix}${sha256}.jpg`;
    const { error } = await this.client.storage
      .from("robot-snapshots")
      .upload(path, bytes, { contentType: "image/jpeg", upsert: false });
    if (error && !/exists|duplicate/i.test(error.message)) return null;
    const snapshotId = randomUUID();
    await this.rpc("robot_report_snapshot", {
      p_snapshot: this.msg({
        snapshot_id: snapshotId,
        request_id: requestId,
        kind,
        reason,
        sha256,
        bytes: bytes.length,
        width: image.width,
        height: image.height,
        taken_at: now(),
        order_id: this.currentOrder,
        position:
          at ??
          (this.home
            ? { lat: this.home.lat, lon: this.home.lon, fix: "rtk_fixed", sigma_m: 0.02 }
            : null),
        heading_deg: heading,
      }),
    });
    this.snapshotsSent.push(snapshotId);
    return snapshotId;
  }

  /**
   * Sleeps up to ms; resolves true at once when cond already holds (a signal
   * during the caller's last RPC is not lost), or early when signalled and
   * cond holds.
   */
  private sleep(ms: number, cond: () => boolean): Promise<boolean> {
    if (cond() || this.stopped) return Promise.resolve(true);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.wake = null;
        resolve(false);
      }, ms);
      this.wake = () => {
        if (!cond() && !this.stopped) return;
        clearTimeout(timer);
        this.wake = null;
        resolve(true);
      };
    });
  }

  private signal() {
    this.wake?.();
  }

  // --- transport -----------------------------------------------------------

  private async sendLive(state: Record<string, unknown>) {
    if (!this.channel) return;
    const res = await this.channel.send({ type: "broadcast", event: "state", payload: state });
    if (res === "ok") this.liveStatesSent += 1;
  }

  private msg(body: Record<string, unknown>): Record<string, unknown> {
    return { schema: SCHEMA, robot_id: this.opts.robotId, ts: now(), ...body };
  }

  private async rpc(fn: string, args: Record<string, unknown>): Promise<unknown> {
    const { data, error } = await this.client.rpc(fn, args);
    if (error) throw new Error(`fake robot: ${fn}: ${error.message} ${error.details ?? ""}`.trim());
    return data;
  }
}

/**
 * Joins the private channel robot:<robotId> with the client's session and
 * listens to the given broadcast events. Resolves at SUBSCRIBED, or with the
 * failure status (CHANNEL_ERROR, TIMED_OUT, CLOSED); `status` follows later
 * changes too.
 */
export async function joinRobotChannel(
  client: SupabaseClient,
  robotId: string,
  handlers: Record<string, (payload: unknown) => void>,
  timeoutMs = 5000,
): Promise<{ channel: RealtimeChannel; status: string; error?: string }> {
  const { data } = await client.auth.getSession();
  await client.realtime.setAuth(data.session?.access_token ?? null);
  const channel = client.channel(`robot:${robotId}`, {
    config: { private: true, broadcast: { self: false } },
  });
  for (const [event, handle] of Object.entries(handlers)) {
    channel.on("broadcast", { event }, (msg) => handle(msg.payload));
  }
  const result: { channel: RealtimeChannel; status: string; error?: string } = {
    channel,
    status: "JOINING",
  };
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, timeoutMs);
    channel.subscribe((status, err) => {
      result.status = status;
      if (err) result.error = err.message;
      clearTimeout(timer);
      resolve();
    }, timeoutMs);
  });
  return result;
}

// --- the path ---------------------------------------------------------------

/** Station network support of a fake robot (FakeRobotOptions.transit). */
interface Transit {
  travelKmh: number;
  battery: { workMin: number; chargeMin: number } | null;
  mowRateM2H: number | null;
}

/** order.dock of a work order: the station and its route from the entry ([lat, lon]). */
interface DockRoute {
  station: { name: string; lat: number; lon: number };
  route: [number, number][];
  lengthM: number;
}

/** Metres between two [lat, lon] points (local plane; short distances). */
function distM(a: [number, number], b: [number, number]): number {
  const kx = M_PER_DEG * Math.cos((((a[0] + b[0]) / 2) * Math.PI) / 180);
  return Math.hypot((b[1] - a[1]) * kx, (b[0] - a[0]) * M_PER_DEG);
}

/** A straight line from a to b ([lat, lon]) in steps of at most stepM, both ends in. */
function densify(a: [number, number], b: [number, number], stepM = 5): [number, number][] {
  const n = Math.max(1, Math.ceil(distM(a, b) / stepM));
  return Array.from({ length: n + 1 }, (_, s) => [
    a[0] + ((b[0] - a[0]) * s) / n,
    a[1] + ((b[1] - a[1]) * s) / n,
  ]);
}

const lineLength = (pts: [number, number][]) =>
  pts.reduce((m, p, i) => (i === 0 ? 0 : m + distM(pts[i - 1], p)), 0);

/** A site route's points ([lat, lon]) by name, or null. */
function siteRoute(order: Order, name: unknown): [number, number][] | null {
  const f = (order.site?.features ?? []).find(
    (x) => x.properties?.kind === "route" && x.properties?.name === name,
  );
  if (!f || f.geometry.type !== "LineString") return null;
  const coords = f.geometry.coordinates as number[][];
  return coords.length >= 2 ? coords.map(([lon, lat]) => [lat, lon]) : null;
}

/** A site station's point by name, or null. */
function siteStation(
  order: Order,
  name: unknown,
): { name: string; lat: number; lon: number } | null {
  const f = (order.site?.features ?? []).find(
    (x) =>
      x.properties?.kind === "station" &&
      x.properties?.name === name &&
      x.geometry.type === "Point",
  );
  if (!f) return null;
  const [lon, lat] = f.geometry.coordinates as number[];
  return { name: name as string, lat, lon };
}

/** order.dock's station and route, when the order has one the site holds. */
function dockRouteOf(order: Order): DockRoute | null {
  const dock = (order as { dock?: { station?: unknown; route?: unknown } | null }).dock;
  if (!dock) return null;
  const station = siteStation(order, dock.station);
  const route = siteRoute(order, dock.route);
  return station && route ? { station, route, lengthM: lineLength(route) } : null;
}

/** Is [lat, lon] inside the site area of this name? */
function inSiteArea(order: Order, name: string, p: [number, number]): boolean {
  const f = (order.site?.features ?? []).find(
    (x) => x.properties?.kind === "area" && x.properties?.name === name,
  );
  if (!f) return false;
  const kx = M_PER_DEG * Math.cos((p[0] * Math.PI) / 180);
  const toXY = ([lon, lat]: number[]): XY => [(lon - p[1]) * kx, (lat - p[0]) * M_PER_DEG];
  return polygons(f.geometry).some((poly) =>
    inPoly(
      poly.map((ring) => ring.map(toXY)),
      0,
      0,
    ),
  );
}

interface Plan {
  type: MissionType;
  /** Local metres east (x) and north (y), and whether the tool is on. */
  points: [number, number, boolean][];
  toLatLon(x: number, y: number): [number, number];
  /** Stops after the point of this index (0-based). */
  stops?: Map<number, Stop>;
  /** The result for robot_finish_order after `index` points (done or not). */
  result?: (index: number, done: boolean) => Record<string, unknown> | null;
  /** Transit: the station it docks at the end (order.dock), if it docks. */
  dockAt?: { name: string; lat: number; lon: number };
  /** Paced: ms before point i (transit: by the step's length). */
  pointMsAt?: (i: number) => number;
  /** Network: battery minutes point i uses (work or travel). */
  minAt?: (i: number) => number;
  /** Network: order.dock of a work order. */
  dockRoute?: DockRoute | null;
}

/** A stop of the plan: ms of work (paced only), until a time, somewhere else. */
interface Stop {
  ms?: number;
  /** Date.now() to wait for (paced only: the rental's window). */
  until?: number;
  position?: { lat: number; lon: number };
}

// Real-time pace of the stops, in points of the pace (one point ~1.1 s):
// a tree's work about a minute; a refill five minutes at the tank besides the
// way there and back at 4 km/h (0.4 × the work pace per metre).
const TREE_WORK_POINTS = 55;
const REFILL_POINTS = 270;
const RENTAL_LEGS = 4;

/**
 * The robot's path and stops by the order's mission (coverage without one).
 * Network (transit given): `from` is where the robot is; a transit starts
 * there, and a coverage walks from there to its first lane when it is near
 * (inside the parcel), its points taking the planner's work minutes with a
 * mow rate; a work order keeps its order.dock.
 */
function planMission(
  order: Order,
  workWidthM: number,
  pointMs: number,
  transit: Transit | null = null,
  at: { from: { lat: number; lon: number } | null; clocked: boolean } = {
    from: null,
    clocked: false,
  },
): Plan | null | "transit_far" {
  const mission: Mission | null = order.mission === undefined ? null : parseMission(order.mission);
  if (mission?.type === "transit")
    return transit ? planTransit(order, mission, pointMs, transit, at) : null;
  // Network: a point every 2 m, so a large parcel's track (and its coverage
  // computed when the order ends) stays light.
  const plain = planPath(order, workWidthM, transit ? NETWORK_STEP_M : POINT_STEP_M);
  if (!plain) return null;
  const base = transit ? networkWork(order, plain, transit, at.from) : plain;
  if (!mission || (mission.type === "coverage" && !mission.spray)) return base;
  const toXY = base.toXY;
  const lane = (from: XY, to: XY, work: boolean, out: [number, number, boolean][]) => {
    const n = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / POINT_STEP_M));
    for (let s = 1; s <= n; s++)
      out.push([
        from[0] + ((to[0] - from[0]) * s) / n,
        from[1] + ((to[1] - from[1]) * s) / n,
        work,
      ]);
  };

  if (mission.type === "coverage" && mission.spray) {
    // The serpentine in `tanks` parts; back to the refill point between them.
    const spray = mission.spray;
    const tanks = Math.max(1, spray.tanks);
    const n = base.points.length;
    const mixL = (spray.water_l_per_donum * base.areaM2) / 1000;
    const stops = new Map<number, Stop>();
    let refills = 0;
    for (let k = 1; k < tanks; k++) {
      const at = Math.min(n - 1, Math.round((n * k) / tanks) - 1);
      const [x, y] = base.points[at];
      const away = spray.refill_at ? Math.hypot(...minus(toXY(spray.refill_at), [x, y])) : 0;
      stops.set(at, {
        ms: pointMs * (REFILL_POINTS + (2 * away * 0.4) / POINT_STEP_M),
        position: spray.refill_at ?? undefined,
      });
    }
    const refillAt = [...stops.keys()];
    return {
      ...base,
      type: "coverage",
      stops,
      result: (index, done) => {
        refills = refillAt.filter((at) => at < index).length;
        const share = done ? 1 : index / Math.max(1, n);
        return { applied_mix_l: Math.round(mixL * share * 10) / 10, refills };
      },
    };
  }

  if (mission.type === "per_tree") {
    // From tree to tree (tool off), a minute's work at each (tool on).
    const trees = mission.trees.map((t) => toXY(t));
    const points: [number, number, boolean][] = [[trees[0][0], trees[0][1], true]];
    const stops = new Map<number, Stop>([[0, { ms: pointMs * TREE_WORK_POINTS }]]);
    const treeAt = [0];
    for (let k = 1; k < trees.length; k++) {
      lane(trees[k - 1], trees[k], false, points);
      points[points.length - 1][2] = true;
      stops.set(points.length - 1, { ms: pointMs * TREE_WORK_POINTS });
      treeAt.push(points.length - 1);
    }
    return {
      type: "per_tree",
      points,
      toLatLon: base.toLatLon,
      stops,
      result: (index, done) => ({
        trees: mission.trees.map((t, k) =>
          done || treeAt[k] < index
            ? { id: t.id, done: true }
            : { id: t.id, done: false, reason: "sim_end" },
        ),
      }),
    };
  }

  if (mission.type !== "rental") return base;
  // A rental: at the entry before the window; inside it the renter drives it
  // with the remote (RENTAL_LEGS legs out and back within the area, spread
  // over the window); at the window's end it goes home by itself.
  const entry = toXY(mission.entry);
  const start = Date.parse(mission.window_start);
  const end = Date.parse(mission.window_end);
  const box = base.box;
  const targets: XY[] = [
    [(box[0] + box[1]) / 2, (box[2] + box[3]) / 2],
    [box[0] + (box[1] - box[0]) / 4, box[2] + (box[3] - box[2]) / 4],
    [box[1] - (box[1] - box[0]) / 4, box[3] - (box[3] - box[2]) / 4],
    [box[0] + (box[1] - box[0]) / 4, box[3] - (box[3] - box[2]) / 4],
  ];
  const points: [number, number, boolean][] = [[entry[0], entry[1], false]];
  const stops = new Map<number, Stop>();
  const legEnds: number[] = [];
  const legLength: number[] = [];
  for (let k = 0; k < RENTAL_LEGS; k++) {
    stops.set(points.length - 1, { until: start + ((end - start) * k) / (RENTAL_LEGS + 1) });
    const target = targets[k % targets.length];
    const before = points.length;
    lane(entry, target, true, points);
    lane(target, entry, true, points);
    legLength.push((points.length - before) * POINT_STEP_M);
    legEnds.push(points.length - 1);
  }
  stops.set(points.length - 1, { until: end });
  return {
    type: "rental",
    points,
    toLatLon: base.toLatLon,
    stops,
    result: (index, done) => {
      const legs = legEnds.filter((at) => at < index).length;
      const distance = legLength.slice(0, legs).reduce((a, b) => a + b, 0);
      const usedMs = pointMs > 0 ? Math.min(end, Date.now()) - start : done ? end - start : 0;
      return {
        remote_min: Math.max(0, Math.round(usedMs / 60_000)),
        distance_m: Math.round(distance),
        stops: legs,
      };
    },
  };
}

const minus = (a: XY, b: XY): [number, number] => [a[0] - b[0], a[1] - b[1]];

function polygons(geometry: { type: string; coordinates: unknown }): number[][][][] {
  if (geometry.type === "Polygon") return [geometry.coordinates as number[][][]];
  if (geometry.type === "MultiPolygon") return geometry.coordinates as number[][][][];
  return [];
}

function inRing(ring: Ring, x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const inPoly = (poly: Poly, x: number, y: number) =>
  inRing(poly[0], x, y) && !poly.slice(1).some((hole) => inRing(hole, x, y));

/**
 * A serpentine over the area's bounding box: lanes along y, at most
 * 0.8 × work width apart, points every 0.5 m (turns included). A point is
 * mowed unless it is outside the area, within a tree's radius or in a keepout.
 */
interface BasePlan extends Plan {
  toXY(p: { lat: number; lon: number }): XY;
  /** The area's size (outer rings less holes), m². */
  areaM2: number;
  /** The area's box: min x, max x, min y, max y. */
  box: [number, number, number, number];
}

const ringArea = (ring: Ring) =>
  Math.abs(
    ring.reduce((a, [x, y], i) => {
      const [nx, ny] = ring[(i + 1) % ring.length];
      return a + x * ny - nx * y;
    }, 0) / 2,
  );

function planPath(order: Order, workWidthM: number, stepM = POINT_STEP_M): BasePlan | null {
  const features = order.site?.features ?? [];
  const area = features.filter((f) => f.properties?.kind === "area");
  if (area.length === 0) return null;
  const first = polygons(area[0].geometry)[0]?.[0]?.[0];
  if (!first) return null;
  const [lon0, lat0] = first;
  const kx = M_PER_DEG * Math.cos((lat0 * Math.PI) / 180);
  const toXY = ([lon, lat]: number[]): XY => [(lon - lon0) * kx, (lat - lat0) * M_PER_DEG];
  const toPolys = (fs: typeof features): Poly[] =>
    fs.flatMap((f) => polygons(f.geometry).map((p) => p.map((ring) => ring.map(toXY))));

  const areaPolys = toPolys(area);
  const keepouts = toPolys(features.filter((f) => f.properties?.kind === "keepout"));
  const obstacles = features
    .filter((f) => f.properties?.kind === "obstacle" && f.geometry.type === "Point")
    .map((f) => ({
      c: toXY(f.geometry.coordinates as number[]),
      r: Number(f.properties.radius_m ?? 0),
    }));

  const xs = areaPolys.flatMap((p) => p[0].map(([x]) => x));
  const ys = areaPolys.flatMap((p) => p[0].map(([, y]) => y));
  const [minX, maxX, minY, maxY] = [
    Math.min(...xs),
    Math.max(...xs),
    Math.min(...ys),
    Math.max(...ys),
  ];
  const spacing = workWidthM * 0.8;
  const lanes = Math.max(1, Math.ceil((maxX - minX) / spacing));
  const laneGap = (maxX - minX) / lanes;
  const inset = Math.min(spacing / 2, (maxY - minY) / 2);

  // Lane ends, then resampled every 0.5 m.
  const corners: XY[] = [];
  for (let k = 0; k < lanes; k++) {
    const x = minX + (k + 0.5) * laneGap;
    const [y0, y1] = k % 2 === 0 ? [minY + inset, maxY - inset] : [maxY - inset, minY + inset];
    corners.push([x, y0], [x, y1]);
  }
  const path: XY[] = [corners[0]];
  for (let i = 1; i < corners.length; i++) {
    const [ax, ay] = corners[i - 1];
    const [bx, by] = corners[i];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / stepM));
    for (let s = 1; s <= n; s++) path.push([ax + ((bx - ax) * s) / n, ay + ((by - ay) * s) / n]);
  }

  const mowed = (x: number, y: number) =>
    areaPolys.some((p) => inPoly(p, x, y)) &&
    !keepouts.some((p) => inPoly(p, x, y)) &&
    !obstacles.some(({ c, r }) => Math.hypot(x - c[0], y - c[1]) <= r);
  return {
    type: "coverage",
    points: path.map(([x, y]) => [x, y, mowed(x, y)]),
    toLatLon: (x, y) => [lat0 + y / M_PER_DEG, lon0 + x / kx],
    toXY: ({ lat, lon }) => toXY([lon, lat]),
    areaM2: areaPolys.reduce(
      (a, p) => a + ringArea(p[0]) - p.slice(1).reduce((h, r) => h + ringArea(r), 0),
      0,
    ),
    box: [minX, maxX, minY, maxY],
  };
}

// Network work orders: metres between track points (lanes and the walk in).
const NETWORK_STEP_M = 2;
// A transit starts within this of its route's first point (or inside its area).
const TRANSIT_START_M = 15;
// A coverage walks from where the robot is to its first lane when that is
// this near (inside the parcel, from its entry).
const APPROACH_MAX_M = 300;

/**
 * A work order on the network: from where the robot is to the first lane
 * (tool off) when near; with a mow rate the lanes take area / rate minutes
 * in all (the planner's work minutes), the walk the travel minutes; the
 * order's order.dock.
 */
function networkWork(
  order: Order,
  base: BasePlan,
  transit: Transit,
  from: { lat: number; lon: number } | null,
): BasePlan {
  const lanes = base.points.length;
  let points = base.points;
  let lead = 0;
  if (from) {
    const start = base.points[0];
    const [x0, y0] = base.toXY(from);
    const d = Math.hypot(start[0] - x0, start[1] - y0);
    if (d > 0.5 && d <= APPROACH_MAX_M) {
      const n = Math.ceil(d / NETWORK_STEP_M);
      const walk: [number, number, boolean][] = Array.from({ length: n }, (_, s) => [
        x0 + ((start[0] - x0) * s) / n,
        y0 + ((start[1] - y0) * s) / n,
        false,
      ]);
      lead = walk.length;
      points = [...walk, ...base.points];
    }
  }
  // The walk in from the entry takes no time or battery, as the planner
  // counts it (the work starts at the entry).
  const workMin = transit.mowRateM2H ? (base.areaM2 / transit.mowRateM2H) * 60 : null;
  const minAt =
    workMin === null ? undefined : (i: number) => (i < lead ? 0 : workMin / Math.max(1, lanes));
  return {
    ...base,
    points,
    ...(minAt ? { minAt, pointMsAt: (i: number) => minAt(i) * 60_000 } : {}),
    dockRoute: dockRouteOf(order),
  };
}

function headingDeg(from: Point, lat: number, lon: number): number {
  const dn = lat - from[1];
  const de = (lon - from[2]) * Math.cos((lat * Math.PI) / 180);
  return ((Math.atan2(de, dn) * 180) / Math.PI + 360) % 360;
}

// A transit order (station network): the site route named by the mission,
// point by point (the server sends them ≤ 5 m apart); paced at travelKmh
// scaled like the work (pointMs per 0.5 m at the work pace of ~1.6 km/h).
// Ends docked at order.dock's station when params.dock.
function planTransit(
  order: Order,
  mission: Extract<Mission, { type: "transit" }>,
  pointMs: number,
  transit: Transit,
  at: { from: { lat: number; lon: number } | null; clocked: boolean },
): Plan | null | "transit_far" {
  const features = order.site?.features ?? [];
  const routePts = siteRoute(order, mission.route);
  if (!routePts) return null;
  // Where the robot is: at the route's start (15 m), or inside the order's
  // area and finding the start in it (free driving); else transit_far.
  let lead: [number, number][] = [];
  if (at.from) {
    const from: [number, number] = [at.from.lat, at.from.lon];
    const far = distM(from, routePts[0]);
    if (far > TRANSIT_START_M && !(mission.area && inSiteArea(order, mission.area, from)))
      return "transit_far";
    if (far > 0.5) lead = densify(from, routePts[0]).slice(0, -1);
  }
  const coords = [...lead, ...routePts].map(([lat, lon]) => [lon, lat]);
  const [lon0, lat0] = coords[0];
  const kx = M_PER_DEG * Math.cos((lat0 * Math.PI) / 180);
  const points: [number, number, boolean][] = coords.map(([lon, lat]) => [
    (lon - lon0) * kx,
    (lat - lat0) * M_PER_DEG,
    false,
  ]);
  const dock = (order as { dock?: { station?: unknown } }).dock;
  const station =
    mission.dock && typeof dock?.station === "string"
      ? features.find(
          (f) =>
            f.properties?.kind === "station" &&
            f.properties?.name === dock.station &&
            f.geometry.type === "Point",
        )
      : undefined;
  const spot = station?.geometry.coordinates as number[] | undefined;
  // The work pace: 0.5 m per pointMs; transit is travelKmh / 1.6 times faster.
  const speedup = Math.max(0.1, transit.travelKmh / 1.6);
  const step = (i: number) =>
    i === 0 ? 0 : Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  // The lead inside the order's area takes no time or battery (the planner's
  // walk starts at the route).
  const minAt = (i: number) => (i < lead.length ? 0 : (step(i) / (transit.travelKmh * 1000)) * 60);
  const real = transit.battery !== null || at.clocked;
  const dockAt =
    station && spot
      ? { dockAt: { name: station.properties.name as string, lat: spot[1], lon: spot[0] } }
      : {};
  return {
    type: "transit",
    points,
    toLatLon: (x, y) => [lat0 + y / M_PER_DEG, lon0 + x / kx],
    minAt,
    pointMsAt: (i) => (real ? minAt(i) * 60_000 : (pointMs * step(i)) / POINT_STEP_M / speedup),
    ...dockAt,
  };
}
