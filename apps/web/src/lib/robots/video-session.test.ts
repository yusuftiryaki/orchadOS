import { describe, expect, it } from "vitest";
import {
  cameraButtons,
  mergeSnapshots,
  remaining,
  requestStatus,
  type SnapshotRow,
} from "./camera";
import type { RobotState, VideoSignal } from "./protocol";
import {
  CONNECT_TIMEOUT_MS,
  ICE_GATHER_MS,
  VideoSession,
  type PeerLike,
  type VideoApi,
  type VideoStatus,
} from "./video-session";

// The live view's signalling with a fake RTCPeerConnection and a hand-driven
// clock, and the camera block's pure rules.

const ROBOT = "92000000-0000-4000-8000-000000000001";
const SESSION = "66666666-6666-4666-8666-666666666666";
const T0 = Date.parse("2026-12-04T08:00:00Z");

class FakePeer implements PeerLike {
  localDescription: { sdp: string } | null = null;
  iceGatheringState = "new";
  connectionState = "new";
  onicegatheringstatechange: (() => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  ontrack: ((ev: { streams: readonly unknown[] }) => void) | null = null;
  transceivers: unknown[] = [];
  remote: string | null = null;
  candidates: unknown[] = [];
  closed = false;
  addTransceiver(kind: "video", init: { direction: "recvonly" }) {
    this.transceivers.push([kind, init.direction]);
    return {};
  }
  async createOffer() {
    return { type: "offer", sdp: "v=0 offer" };
  }
  async setLocalDescription(d: { sdp?: string }) {
    this.localDescription = { sdp: `${d.sdp} +candidates` };
    // Gathering finishes on the next turn.
    queueMicrotask(() => {
      this.iceGatheringState = "complete";
      this.onicegatheringstatechange?.();
    });
  }
  async setRemoteDescription(d: { sdp: string }) {
    this.remote = d.sdp;
  }
  async addIceCandidate(c: unknown) {
    this.candidates.push(c);
  }
  connect(state: string) {
    this.connectionState = state;
    this.onconnectionstatechange?.();
  }
  close() {
    this.closed = true;
  }
}

function harness(
  open: Awaited<ReturnType<VideoApi["open"]>> | null = null,
  gate: Promise<void> | null = null,
) {
  let now = T0;
  const timers: { at: number; fn: () => void; id: number }[] = [];
  let nextId = 0;
  const calls: string[] = [];
  const statuses: VideoStatus[] = [];
  const streams: unknown[] = [];
  let peer: FakePeer | null = null;
  const api: VideoApi = {
    open: async () => {
      calls.push("open");
      if (gate) await gate;
      return (
        open ?? {
          ok: true,
          sessionId: SESSION,
          expiresAt: new Date(T0 + 5 * 60_000).toISOString(),
          iceServers: [{ urls: ["stun:stun.cloudflare.com:3478"] }],
        }
      );
    },
    signal: async (_id, type, payload) => {
      calls.push(`signal:${type}:${String(payload.sdp ?? "")}`);
    },
    extend: async () => {
      calls.push("extend");
      return new Date(T0 + 10 * 60_000).toISOString();
    },
    close: async (_id, reason) => {
      calls.push(`close:${reason}`);
    },
  };
  const session = new VideoSession(ROBOT, {
    api,
    createPeer: (servers) => {
      calls.push(`peer:${servers.length}`);
      peer = new FakePeer();
      return peer;
    },
    onStatus: (s) => statuses.push(s),
    onStream: (s) => streams.push(s),
    now: () => now,
    setTimer: (fn, ms) => {
      const id = ++nextId;
      timers.push({ at: now + ms, fn, id });
      return id;
    },
    clearTimer: (h) => {
      const i = timers.findIndex((t) => t.id === h);
      if (i >= 0) timers.splice(i, 1);
    },
  });
  const advance = async (ms: number) => {
    now += ms;
    for (;;) {
      const due = timers.filter((t) => t.at <= now).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      timers.splice(timers.indexOf(due), 1);
      due.fn();
      await Promise.resolve();
    }
  };
  const signal = (body: Partial<VideoSignal> & { type: string }): VideoSignal =>
    ({
      schema: "orchados.robot/1",
      robot_id: ROBOT,
      ts: "2026-12-04T08:00:01Z",
      video_session_id: SESSION,
      ...body,
    }) as VideoSignal;
  return { session, calls, statuses, streams, advance, signal, peer: () => peer! };
}

describe("VideoSession", () => {
  it("offers recvonly with the gathered candidates, takes the answer and goes live", async () => {
    const h = harness();
    await h.session.start();
    expect(h.peer().transceivers).toEqual([["video", "recvonly"]]);
    expect(h.calls).toEqual(["open", "peer:1", "signal:offer:v=0 offer +candidates"]);
    expect(h.session.current.phase).toBe("connecting");
    await h.session.onSignal(h.signal({ type: "answer", sdp: "v=0 answer" }));
    expect(h.peer().remote).toBe("v=0 answer");
    h.peer().connect("connected");
    expect(h.session.current.phase).toBe("live");
    // The connect timeout no longer fires.
    await h.advance(CONNECT_TIMEOUT_MS + 1);
    expect(h.session.current.phase).toBe("live");
  });

  it("ignores signals of another session", async () => {
    const h = harness();
    await h.session.start();
    await h.session.onSignal(
      h.signal({
        type: "answer",
        sdp: "other",
        video_session_id: "77777777-7777-4777-8777-777777777777",
      }),
    );
    expect(h.peer().remote).toBeNull();
  });

  it("fails with no_connection after 15 s and closes the session", async () => {
    const h = harness();
    await h.session.start();
    await h.advance(CONNECT_TIMEOUT_MS);
    expect(h.session.current).toMatchObject({ phase: "failed", reason: "no_connection" });
    expect(h.calls.at(-1)).toBe("close:no_connection");
    expect(h.streams.at(-1)).toBeNull();
  });

  it("ends at the session's end, unless extended", async () => {
    const h = harness();
    await h.session.start();
    h.peer().connect("connected");
    await h.advance(4 * 60_000);
    await h.session.extend();
    expect(h.session.current.expiresAt).toBe(new Date(T0 + 10 * 60_000).toISOString());
    await h.advance(2 * 60_000);
    expect(h.session.current.phase).toBe("live");
    await h.advance(4 * 60_000);
    expect(h.session.current).toMatchObject({ phase: "ended", reason: "expired" });
    // Closed (and audited with its duration) right away, not by the next open.
    expect(h.calls.at(-1)).toBe("close:expired");
    expect(h.peer().closed).toBe(true);
  });

  it("ends on the robot's bye and records it unless the server closed it", async () => {
    const h = harness();
    await h.session.start();
    await h.session.onSignal(h.signal({ type: "bye", reason: "no_connection" }));
    expect(h.session.current).toMatchObject({ phase: "ended", reason: "no_connection" });
    expect(h.calls.at(-1)).toBe("close:robot_ended");
    const r = harness();
    await r.session.start();
    await r.session.onSignal(r.signal({ type: "bye", reason: "replaced" }));
    expect(r.session.current.reason).toBe("replaced");
    expect(r.calls.some((c) => c.startsWith("close"))).toBe(false);
  });

  it("stop closes the session and the peer", async () => {
    const h = harness();
    await h.session.start();
    await h.session.stop();
    expect(h.session.current).toMatchObject({ phase: "ended", reason: "closed" });
    expect(h.calls.at(-1)).toBe("close:closed");
    expect(h.peer().closed).toBe(true);
  });

  it("stop while opening closes the session once open returns", async () => {
    let release!: () => void;
    const h = harness(null, new Promise<void>((r) => (release = r)));
    const started = h.session.start();
    await h.session.stop();
    expect(h.session.current).toMatchObject({ phase: "ended", reason: "closed" });
    expect(h.calls).toEqual(["open"]);
    release();
    await started;
    expect(h.calls).toEqual(["open", "close:closed"]);
    expect(h.session.current).toMatchObject({ phase: "ended", reason: "closed" });
  });

  it("reports a refused open with its code and makes no peer", async () => {
    const h = harness({ ok: false, error: "live" });
    await h.session.start();
    expect(h.session.current).toMatchObject({ phase: "failed", reason: "live" });
    expect(h.calls).toEqual(["open"]);
  });

  it("sends the offer after ICE_GATHER_MS even if gathering never completes", async () => {
    const h = harness();
    const started = h.session.start();
    await Promise.resolve();
    await Promise.resolve();
    const peer = h.peer();
    peer.onicegatheringstatechange = null;
    peer.iceGatheringState = "gathering";
    await h.advance(ICE_GATHER_MS);
    await started;
    expect(h.calls.some((c) => c.startsWith("signal:offer"))).toBe(true);
  });
});

const baseState = {
  schema: "orchados.robot/1",
  robot_id: ROBOT,
  ts: "2026-12-04T08:00:00Z",
  order_id: null,
  seq: 1,
  mission_state: "idle",
  progress: { index: 0, total: 0, lap: 0 },
  work: false,
  position: null,
  heading_deg: null,
  battery: null,
  skipped: 0,
  errors: [],
} as RobotState;

describe("camera rules", () => {
  it("shows buttons only for a robot that reports a camera and is heard from", () => {
    const camera = { front: true, live: false, pano360: true };
    expect(cameraButtons({ ...baseState, camera }, false)).toEqual(camera);
    expect(cameraButtons({ ...baseState, camera }, true)).toBeNull();
    expect(cameraButtons(baseState, false)).toBeNull();
    expect(
      cameraButtons({ ...baseState, camera: { front: false, live: false, pano360: false } }, false),
    ).toBeNull();
    expect(cameraButtons(null, false)).toBeNull();
  });

  it("reads a pending request older than 60 s as expired", () => {
    const row = {
      id: "q",
      kind: "front" as const,
      status: "pending" as const,
      message: null,
      requestedAt: "2026-12-04T08:00:00Z",
      snapshotId: null,
    };
    expect(requestStatus(row, T0 + 59_000)).toBe("pending");
    expect(requestStatus(row, T0 + 61_000)).toBe("expired");
    expect(requestStatus({ ...row, status: "failed" }, T0 + 61_000)).toBe("failed");
    expect(requestStatus(row, null)).toBe("pending");
  });

  it("merges snapshots newest first, keeping a signed URL", () => {
    const row = (id: string, takenAt: string, url: string | null): SnapshotRow => ({
      id,
      kind: "front",
      reason: "requested",
      takenAt,
      missionId: null,
      width: 640,
      height: 360,
      storagePath: `${id}.jpg`,
      url,
    });
    const merged = mergeSnapshots(
      [row("a", "2026-12-04T08:00:00Z", "u-a"), row("b", "2026-12-04T08:01:00Z", null)],
      [row("a", "2026-12-04T08:00:00Z", null), row("c", "2026-12-04T07:00:00Z", "u-c")],
      2,
    );
    expect(merged.map((r) => [r.id, r.url])).toEqual([
      ["b", null],
      ["a", "u-a"],
    ]);
  });

  it("formats the time left", () => {
    expect(remaining("2026-12-04T08:05:00Z", T0)).toBe("5:00");
    expect(remaining("2026-12-04T08:00:09Z", T0)).toBe("0:09");
    expect(remaining("2026-12-04T07:00:00Z", T0)).toBe("0:00");
    expect(remaining(null, T0)).toBeNull();
  });
});
