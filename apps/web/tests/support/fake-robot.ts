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
// network, docs/arayuzler.md "İstasyon ağı"; minimal, package D extends it):
// states carry state.transit and state.dock; a transit order walks its site
// route point by point (no track; paced, at travelKmh) and, when it docks,
// ends at order.dock's station and reports state.dock there. Used
// by the web integration tests, the Playwright e2e and the fleet sim. Relative
// imports only: Playwright and the fleet sim CLI load it too.

const SCHEMA = "orchados.robot/1";
const AGENT_VERSION = "fake-robot/0.1.0";
/** The seed's simulated MARABA-I (supabase/seed.sql), robot@example.com. */
export const SEED_ROBOT_ID = "92000000-0000-4000-8000-000000000001";

const STATE_EVERY = 20; // points between live states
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
   * (silent for 15 minutes = offline). Default 0: off.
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
   * Station network (minimal): report state.transit true and state.dock
   * (`dock`: the station it starts docked at, "ST-…", or null); walk transit
   * orders at travelKmh (default 3) when paced. Default: none, as before.
   */
  transit?: { dock?: string | null; travelKmh?: number; at?: { lat: number; lon: number } };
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
    Omit<FakeRobotOptions, "url" | "anonKey" | "home" | "camera" | "transit">
  >;
  /** Station network: transit support, the station it is docked at now. */
  private readonly transit: { travelKmh: number } | null;
  dockedAt: string | null = null;
  private dockedPos: { lat: number; lon: number } | null = null;
  private readonly home: { lat: number; lon: number } | null;
  private readonly camera: { front: boolean; live: boolean; pano360: boolean } | null;
  private snapshotPrefix: string | null = null;
  private readonly cameraSeen = new Set<string>();
  // Last automatic photo per reason: at most one in two minutes (spec §5.6).
  private readonly lastAuto = new Map<string, number>();
  private lastBeat = 0;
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
    this.transit = opts.transit ? { travelKmh: opts.transit.travelKmh ?? 3 } : null;
    this.dockedAt = opts.transit?.dock ?? null;
    this.dockedPos = opts.transit?.at ?? null;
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
    if (opts.refuse) {
      await this.rpc("robot_ack_order", {
        p_ack: this.msg({
          order_id: orderId,
          accepted: false,
          reason: opts.refuse,
          agent_version: AGENT_VERSION,
        }),
      });
      this.currentOrder = null;
      if (!this.stopped) this.phase = "idle";
      return { orderId, outcome: "rejected" };
    }
    try {
      const plan = planMission(order, this.opts.workWidthM, this.opts.pointMs, this.transit);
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
    const paced = this.opts.pointMs > 0;
    let t = Math.floor(Date.now() / 1000);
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
        work: atHome || stopPos ? false : (last?.[3] ?? false),
        position:
          atHome && this.home
            ? { lat: this.home.lat, lon: this.home.lon, fix: "rtk_fixed", sigma_m: 0.02 }
            : stopPos
              ? { lat: stopPos.lat, lon: stopPos.lon, fix: "rtk_fixed", sigma_m: 0.02 }
              : last
                ? { lat: last[1], lon: last[2], fix: "rtk_fixed", sigma_m: 0.02 }
                : null,
        heading_deg: atHome || stopPos ? null : heading,
        battery: { soc: 0.8, supervisor: "ok" },
        skipped: 0,
        errors: [],
        ...this.cameraState(),
        ...(this.transit ? { transit: true, dock: null } : {}),
      });
    const flush = async () => {
      if (pending.length === 0) return;
      // A transit order sends no track (package D adds it).
      if (plan.type === "transit") {
        pending = [];
        return;
      }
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
      // Docked at the end of a transit: where it is now (state.dock).
      if (plan.type === "transit" && outcome === "done" && plan.dockAt) {
        this.dockedAt = plan.dockAt.name;
        this.dockedPos = { lat: plan.dockAt.lat, lon: plan.dockAt.lon };
        await this.rpc("robot_report_state", { p_state: this.idleState() });
      } else if (plan.type === "transit" || last) {
        this.dockedAt = null;
        this.dockedPos = last ? { lat: last[1], lon: last[2] } : this.dockedPos;
      }
      return outcome;
    };
    const over = () => this.stopAt !== null && Date.now() >= this.stopAt;

    this.lastResult = null;
    this.lastType = plan.type;
    this.phase = "running";
    // Out of the station.
    if (this.transit) this.dockedAt = null;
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
      const until = Date.now() + (paced ? (stop.ms ?? 0) : 0);
      const at = paced && stop.until !== undefined ? Math.max(until, stop.until) : until;
      for (;;) {
        const why = await commands(index);
        if (why) return why;
        if (over()) return "sim_end";
        if (Date.now() >= at) break;
        const woke = await this.sleep(
          Math.min(at - Date.now(), this.opts.pollIntervalMs),
          () => this.queue.length > 0 || over(),
        );
        await this.beat(() => state("running", index));
        if (!woke && Date.now() < at) await this.poll();
      }
      stopPos = null;
      return null;
    };

    for (let i = 0; i < total; i++) {
      const [x, y, work] = plan.points[i];
      const [lat, lon] = plan.toLatLon(x, y);
      if (paced) {
        await this.sleep(
          plan.pointMsAt?.(i) ?? this.opts.pointMs,
          () => this.queue.length > 0 || over(),
        );
        if (over()) return finish("aborted", i, "sim_end");
        t = Math.max(t + 0.01, Math.round(Date.now() / 10) / 100);
      }
      if (last) heading = headingDeg(last, lat, lon);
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
      const left = until - Date.now();
      if (left <= 0) throw new Error("fake robot: no order");
      await this.beat(() => this.idleState());
      await this.sleep(Math.min(left, this.opts.pollIntervalMs), () => this.nudged);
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

  /** robot_report_state when heartbeatMs has passed since the last beat. */
  private async beat(state: () => Record<string, unknown>) {
    if (this.opts.heartbeatMs <= 0 || Date.now() - this.lastBeat < this.opts.heartbeatMs) return;
    this.lastBeat = Date.now();
    await this.rpc("robot_report_state", { p_state: state() });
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
      battery: { soc: 0.9, supervisor: "ok" },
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

/** The robot's path and stops by the order's mission (coverage without one). */
function planMission(
  order: Order,
  workWidthM: number,
  pointMs: number,
  transit: { travelKmh: number } | null = null,
): Plan | null {
  const mission: Mission | null = order.mission === undefined ? null : parseMission(order.mission);
  if (mission?.type === "transit")
    return transit ? planTransit(order, mission, pointMs, transit) : null;
  const base = planPath(order, workWidthM);
  if (!base) return null;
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

function planPath(order: Order, workWidthM: number): BasePlan | null {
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
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / POINT_STEP_M));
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
  transit: { travelKmh: number },
): Plan | null {
  const features = order.site?.features ?? [];
  const route = features.find(
    (f) => f.properties?.kind === "route" && f.properties?.name === mission.route,
  );
  if (!route || route.geometry.type !== "LineString") return null;
  const coords = route.geometry.coordinates as number[][];
  if (coords.length < 2) return null;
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
  const at = station?.geometry.coordinates as number[] | undefined;
  // The work pace: 0.5 m per pointMs; transit is travelKmh / 1.6 times faster.
  const speedup = Math.max(0.1, transit.travelKmh / 1.6);
  return {
    type: "transit",
    points,
    toLatLon: (x, y) => [lat0 + y / M_PER_DEG, lon0 + x / kx],
    pointMsAt: (i) =>
      i === 0
        ? 0
        : (pointMs * Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1])) /
          POINT_STEP_M /
          speedup,
    ...(station && at
      ? { dockAt: { name: station.properties.name as string, lat: at[1], lon: at[0] } }
      : {}),
  };
}
