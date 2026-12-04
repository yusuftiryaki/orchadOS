// The live view's signalling (docs/arayuzler.md "Robot görev protokolü" ›
// "Kamera"; spec 2026-12-04-filo-haritasi-design.md §5.4), as a state
// machine with its I/O injected: the browser's RTCPeerConnection, the
// robot-video open call, the RPCs and the clock. Pure enough for unit tests
// with a fake peer connection.
//
//   start: open (robot-video) -> recvonly offer, ICE gathered (non-trickle)
//          -> ops_robot_video_signal(offer) -> connecting
//   robot's answer (its channel, filtered by session id) -> setRemoteDescription
//   peer connected -> live;   no connection in CONNECT_TIMEOUT_MS -> failed
//   (no_connection), session closed;   robot's bye -> ended (its reason)
//   the session's end (expires_at) -> ended (expired), session closed;
//   stop() -> ended (closed), also while opening (closed once open returns)

import type { IceCandidate, VideoSignal } from "./protocol";

export const CONNECT_TIMEOUT_MS = 15_000;
// Gathering ICE candidates before the offer leaves (non-trickle; aiortc on the
// robot answers with all of its own at once).
export const ICE_GATHER_MS = 2_000;

export type VideoPhase = "idle" | "opening" | "connecting" | "live" | "ended" | "failed";

export interface VideoStatus {
  phase: VideoPhase;
  sessionId: string | null;
  expiresAt: string | null;
  // failed: an error code (live, not_found, no_connection, unsupported, …);
  // ended: closed, expired, replaced, robot_ended, …
  reason: string | null;
}

export interface IceServerConfig {
  urls: string[];
  username?: string;
  credential?: string;
}

/** The part of RTCPeerConnection the session uses. */
export interface PeerLike {
  addTransceiver(kind: "video", init: { direction: "recvonly" }): unknown;
  createOffer(): Promise<{ type: string; sdp?: string }>;
  setLocalDescription(d: { type: string; sdp?: string }): Promise<void>;
  setRemoteDescription(d: { type: "answer"; sdp: string }): Promise<void>;
  addIceCandidate(c: IceCandidate): Promise<void>;
  readonly localDescription: { sdp: string } | null;
  readonly iceGatheringState: string;
  readonly connectionState: string;
  onicegatheringstatechange: (() => void) | null;
  onconnectionstatechange: (() => void) | null;
  ontrack: ((ev: { streams: readonly unknown[] }) => void) | null;
  close(): void;
}

export interface VideoApi {
  open(
    robotId: string,
  ): Promise<
    | { ok: true; sessionId: string; expiresAt: string; iceServers: IceServerConfig[] }
    | { ok: false; error: string }
  >;
  signal(sessionId: string, type: "offer" | "ice", payload: Record<string, unknown>): Promise<void>;
  extend(sessionId: string): Promise<string>;
  close(
    sessionId: string,
    reason: "closed" | "no_connection" | "robot_ended" | "expired",
  ): Promise<void>;
}

export interface VideoDeps {
  api: VideoApi;
  createPeer: (iceServers: IceServerConfig[]) => PeerLike;
  onStatus: (status: VideoStatus) => void;
  onStream: (stream: unknown | null) => void;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export class VideoSession {
  private status: VideoStatus = { phase: "idle", sessionId: null, expiresAt: null, reason: null };
  private peer: PeerLike | null = null;
  private connectTimer: unknown = null;
  private expiryTimer: unknown = null;
  private readonly now: () => number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;

  constructor(
    private readonly robotId: string,
    private readonly deps: VideoDeps,
  ) {
    this.now = deps.now ?? Date.now;
    this.setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  }

  get current(): VideoStatus {
    return this.status;
  }

  private get over(): boolean {
    return this.status.phase === "ended" || this.status.phase === "failed";
  }

  private set(next: Partial<VideoStatus>) {
    this.status = { ...this.status, ...next };
    this.deps.onStatus(this.status);
  }

  async start(): Promise<void> {
    if (this.status.phase !== "idle") return;
    this.set({ phase: "opening" });
    let opened;
    try {
      opened = await this.deps.api.open(this.robotId);
    } catch {
      opened = { ok: false as const, error: "failed" };
    }
    if (this.over) {
      // stop() while opening: the session exists on the server now; close it.
      if (opened.ok) await this.deps.api.close(opened.sessionId, "closed").catch(() => undefined);
      return;
    }
    if (!opened.ok) {
      this.set({ phase: "failed", reason: opened.error });
      return;
    }
    this.set({ sessionId: opened.sessionId, expiresAt: opened.expiresAt });
    this.armExpiry();
    try {
      const peer = this.deps.createPeer(opened.iceServers);
      this.peer = peer;
      peer.ontrack = (ev) => this.deps.onStream(ev.streams[0] ?? null);
      peer.onconnectionstatechange = () => this.onConnection();
      peer.addTransceiver("video", { direction: "recvonly" });
      await peer.setLocalDescription(await peer.createOffer());
      await this.gathered(peer);
      if (this.over) return;
      const sdp = peer.localDescription?.sdp;
      if (!sdp) throw new Error("no offer");
      this.set({ phase: "connecting" });
      this.connectTimer = this.setTimer(() => void this.fail("no_connection"), CONNECT_TIMEOUT_MS);
      await this.deps.api.signal(opened.sessionId, "offer", { sdp });
    } catch {
      await this.fail("no_connection");
    }
  }

  /** A video_signal from the robot's channel (any session: filtered here). */
  async onSignal(signal: VideoSignal): Promise<void> {
    if (this.over || !this.peer || signal.video_session_id !== this.status.sessionId) return;
    if (signal.type === "answer") {
      try {
        await this.peer.setRemoteDescription({ type: "answer", sdp: signal.sdp });
      } catch {
        await this.fail("no_connection");
      }
    } else if (signal.type === "ice") {
      await this.peer.addIceCandidate(signal.candidate).catch(() => undefined);
    } else if (signal.type === "bye") {
      const reason = signal.reason ?? "robot_ended";
      this.finish("ended", reason);
      // Server-side closes (replaced, expired) are recorded already.
      if (reason !== "replaced" && reason !== "expired" && this.status.sessionId) {
        await this.deps.api.close(this.status.sessionId, "robot_ended").catch(() => undefined);
      }
    }
  }

  async extend(): Promise<void> {
    const id = this.status.sessionId;
    if (!id || this.over) return;
    const until = await this.deps.api.extend(id);
    if (this.over) return;
    this.set({ expiresAt: until });
    this.armExpiry();
  }

  /** Closed on the screen: the panel, the tab hidden, the page left. */
  async stop(): Promise<void> {
    if (this.over || this.status.phase === "idle") {
      if (this.status.phase === "idle") this.finish("ended", "closed");
      return;
    }
    const id = this.status.sessionId;
    this.finish("ended", "closed");
    if (id) await this.deps.api.close(id, "closed").catch(() => undefined);
  }

  private onConnection() {
    const state = this.peer?.connectionState;
    if (this.over) return;
    if (state === "connected") {
      if (this.connectTimer) this.clearTimer(this.connectTimer);
      this.connectTimer = null;
      this.set({ phase: "live" });
    } else if (state === "failed") {
      void this.fail("no_connection");
    }
  }

  private async fail(reason: string) {
    if (this.over) return;
    const id = this.status.sessionId;
    this.finish("failed", reason);
    if (id) await this.deps.api.close(id, "no_connection").catch(() => undefined);
  }

  private finish(phase: "ended" | "failed", reason: string) {
    if (this.connectTimer) this.clearTimer(this.connectTimer);
    if (this.expiryTimer) this.clearTimer(this.expiryTimer);
    this.connectTimer = this.expiryTimer = null;
    this.peer?.close();
    this.peer = null;
    this.deps.onStream(null);
    this.set({ phase, reason });
  }

  private armExpiry() {
    if (this.expiryTimer) this.clearTimer(this.expiryTimer);
    const left = Date.parse(this.status.expiresAt ?? "") - this.now();
    this.expiryTimer = this.setTimer(
      () => {
        if (this.over) return;
        const id = this.status.sessionId;
        this.finish("ended", "expired");
        // Recorded now (with its duration), not when the next view opens.
        if (id) void this.deps.api.close(id, "expired").catch(() => undefined);
      },
      Math.max(0, Number.isFinite(left) ? left : 0),
    );
  }

  private gathered(peer: PeerLike): Promise<void> {
    if (peer.iceGatheringState === "complete") return Promise.resolve();
    return new Promise((resolve) => {
      const timer = this.setTimer(resolve, ICE_GATHER_MS);
      peer.onicegatheringstatechange = () => {
        if (peer.iceGatheringState !== "complete") return;
        this.clearTimer(timer);
        resolve();
      };
    });
  }
}
