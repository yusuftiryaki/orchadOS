import type { SupabaseClient } from "@supabase/supabase-js";
import { parseMission, type Mission } from "../../src/lib/robots/protocol";

// A fake fleet unit speaking orchados.robot/1 over the robot RPCs, for the
// fake fleet tests with a moving clock (no Realtime, no sleeping): it fetches
// its order, acknowledges it, works it until its slot's end and finishes it
// with the result of the mission's type (docs/arayuzler.md "Görev türleri"):
// - coverage: mows; a spraying returns to its refill point between tanks
//   (refills = tanks - 1) and reports the mix applied;
// - per_tree: visits the trees in the given order; the third one is skipped
//   ("obstacle"), the rest done;
// - rental: goes to the entry and waits; its remote control is accepted only
//   inside the window of the rental order (remoteAllowed); it reports the
//   remote's minutes, the way and the stops, and drives back by itself.
// Relative imports only (Playwright may load it too).

const SCHEMA = "orchados.robot/1";

export interface UnitOrder {
  id: string;
  requestId: string;
  mission: Mission;
  // Sim ms when today's work ends (the slot's end).
  until: number;
}

export interface RemoteAttempt {
  at: number;
  accepted: boolean;
}

/** The robot's rule for its physical remote: only a rental order, only inside its window. */
export function remoteAllowed(order: Pick<UnitOrder, "mission"> | null, at: number): boolean {
  const m = order?.mission;
  if (!m || m.type !== "rental") return false;
  return at >= Date.parse(m.window_start) && at < Date.parse(m.window_end);
}

export class FleetUnit {
  order: UnitOrder | null = null;
  paused = false;
  refuseNext: string | null = null;
  refused: string[] = [];
  remoteLog: RemoteAttempt[] = [];
  finished: { orderId: string; type: Mission["type"]; result: Record<string, unknown> }[] = [];
  /** Refill trips back to the station (spraying). */
  refills = 0;
  private remoteMin = 0;
  private seq = Date.now() * 1000;

  constructor(
    readonly id: string,
    readonly client: SupabaseClient,
    /** The slot end of the request's open assignment on a day (sim ms). */
    private readonly slotEnd: (requestId: string, day: string) => Promise<number>,
    /** The request of a mission (read with the service role). */
    private readonly requestOf: (orderId: string) => Promise<string>,
  ) {}

  private message(body: Record<string, unknown>) {
    return { schema: SCHEMA, robot_id: this.id, ts: new Date().toISOString(), ...body };
  }

  private async rpc(fn: string, args: Record<string, unknown> = {}) {
    const { data, error } = await this.client.rpc(fn, args);
    if (error) throw new Error(`${this.id} ${fn}: ${error.message} ${error.details ?? ""}`);
    return data as Record<string, unknown>;
  }

  async report(state: string, work = state === "running") {
    this.seq += 1;
    await this.rpc("robot_report_state", {
      p_state: this.message({
        order_id: this.order?.id ?? null,
        seq: this.seq,
        mission_state: state,
        progress: null,
        work,
        position: null,
        battery: { soc: 0.9, supervisor: "ok" },
        skipped: 0,
        errors: [],
      }),
    });
  }

  /** The person at the robot presses the remote's dead man's switch at `at`. */
  tryRemote(at: number): boolean {
    const accepted = remoteAllowed(this.order, at);
    this.remoteLog.push({ at, accepted });
    return accepted;
  }

  private result(order: UnitOrder): Record<string, unknown> {
    const m = order.mission;
    if (m.type === "per_tree")
      return {
        trees: m.trees.map((t, i) =>
          i === 2 ? { id: t.id, done: false, reason: "obstacle" } : { id: t.id, done: true },
        ),
      };
    if (m.type === "rental") return { remote_min: this.remoteMin, distance_m: 1800, stops: 3 };
    if (m.type === "transit") return {}; // no orders of this kind yet (package B2)
    if (m.spray) {
      this.refills += m.spray.tanks - 1;
      return { applied_mix_l: m.spray.tanks * m.spray.tank_l * 0.75, refills: m.spray.tanks - 1 };
    }
    return {};
  }

  /** One step at sim time `clock` of day `day`: commands, a new order, work, a state. */
  async act(clock: number, day: string) {
    const fetched = await this.rpc("robot_fetch_order");
    for (const c of (fetched.commands ?? []) as { action_id: string; action: string }[]) {
      await this.rpc("robot_ack_action", {
        p_result: this.message({ action_id: c.action_id, ok: true, message: "" }),
      });
      if (c.action === "pause") this.paused = true;
      else if (c.action === "resume") {
        this.paused = false;
        if (this.order) this.order.until = await this.slotEnd(this.order.requestId, day);
      }
    }
    const order = fetched.order as { order_id: string; mission: unknown } | null;
    if (order && this.order?.id !== order.order_id) {
      const requestId = await this.requestOf(order.order_id);
      const mission = parseMission(order.mission);
      if (this.refuseNext || !mission) {
        await this.rpc("robot_ack_order", {
          p_ack: this.message({
            order_id: order.order_id,
            accepted: false,
            reason: mission ? this.refuseNext : "unsupported_mission",
          }),
        });
        this.refused.push(requestId);
        this.refuseNext = null;
        await this.report("idle");
        return;
      }
      await this.rpc("robot_ack_order", {
        p_ack: this.message({
          order_id: order.order_id,
          accepted: true,
          work_width_m: 0.6,
          agent_version: "fake-fleet",
        }),
      });
      this.order = {
        id: order.order_id,
        requestId,
        mission,
        until: await this.slotEnd(requestId, day),
      };
      this.remoteMin = 0;
      this.paused = false;
    }
    const o = this.order;
    if (o && o.mission.type === "rental") {
      // The person drives it for most of the window, ten minutes a step.
      if (this.tryRemote(clock)) this.remoteMin += 10;
    }
    if (o && !this.paused && clock >= o.until) {
      const result = this.result(o);
      await this.report("done", false);
      await this.rpc("robot_finish_order", {
        p_result: this.message({
          order_id: o.id,
          outcome: "done",
          last_chunk_seq: -1,
          message: "",
          result,
        }),
      });
      this.finished.push({ orderId: o.id, type: o.mission.type, result });
      this.order = null;
    }
    const remote = this.order !== null && remoteAllowed(this.order, clock);
    await this.report(
      this.order ? (this.paused ? "paused" : "running") : "idle",
      remote || undefined,
    );
  }
}
