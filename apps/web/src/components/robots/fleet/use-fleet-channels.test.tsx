// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RobotChannelEvent } from "../robot-channel-hub";
import { useRobotEvents } from "../use-robot-channel";
import { useFleetChannels } from "./use-fleet-channels";

// The fleet screen (useFleetChannels) and the selected robot's camera block
// (useRobotEvents, as RobotCamera listens) share one subscription per robot
// topic through robot-channel-hub.ts: the topic is joined once, both hear
// their events, and one leaving does not close it for the other.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Handler = (msg: { payload: unknown }) => void;
interface FakeChannel {
  topic: string;
  handlers: Map<string, Handler>;
}

const joined: FakeChannel[] = [];
const removed: string[] = [];

vi.mock("@/lib/supabase/browser", () => {
  const client = {
    auth: { getSession: async () => ({ data: { session: { access_token: "t" } } }) },
    realtime: { setAuth: async () => {} },
    channel(topic: string) {
      const ch: FakeChannel & Record<string, unknown> = {
        topic,
        handlers: new Map(),
        on(_type: string, filter: { event: string }, fn: Handler) {
          ch.handlers.set(filter.event, fn);
          return ch;
        },
        subscribe(cb: (status: string) => void) {
          cb("SUBSCRIBED");
          return ch;
        },
      };
      joined.push(ch);
      return ch;
    },
    async removeChannel(ch: FakeChannel) {
      removed.push(ch.topic);
      return "ok";
    },
  };
  return { createClient: () => client };
});

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

function state(robotId: string, seq: number) {
  return {
    schema: "orchados.robot/1",
    robot_id: robotId,
    ts: "2026-12-04T10:00:00Z",
    order_id: null,
    seq,
    mission_state: "idle",
    progress: { index: 0, total: 0, lap: 1 },
    work: false,
    position: null,
    heading_deg: null,
    battery: { soc: 0.8, supervisor: "ok" },
    skipped: 0,
    errors: [],
    camera: { front: true, live: false, pano360: false },
  };
}

const cameraEvents: RobotChannelEvent[] = [];

function Fleet({ ids }: { ids: string[] }) {
  const { heard, connected } = useFleetChannels(ids);
  return <output data-heard={heard.size} data-connected={[...connected].sort().join(",")} />;
}

function Camera({ robotId }: { robotId: string }) {
  useRobotEvents(robotId, (event) => cameraEvents.push(event));
  return null;
}

function Screen({ camera }: { camera: boolean }) {
  return (
    <>
      <Fleet ids={[A, B]} />
      {camera && <Camera robotId={A} />}
    </>
  );
}

const flush = () =>
  act(async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  });

const topicsOf = (topic: string) => joined.filter((c) => c.topic === topic);
const send = (topic: string, event: string, payload: unknown) => {
  const live = topicsOf(topic).filter((c) => !removed.includes(c.topic));
  for (const c of live) c.handlers.get(event)?.({ payload });
};

let container: HTMLDivElement;
const fleetSeen = {
  get heard() {
    return Number(container.querySelector("output")?.dataset.heard ?? -1);
  },
  get connected() {
    return (container.querySelector("output")?.dataset.connected ?? "").split(",").filter(Boolean);
  },
};
let root: Root;

beforeEach(() => {
  joined.length = 0;
  removed.length = 0;
  cameraEvents.length = 0;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  act(() => root.unmount());
  await flush();
  container.remove();
});

describe("useFleetChannels with a camera block", () => {
  it("subscribes each robot topic once and both hear their events", async () => {
    act(() => root.render(<Screen camera />));
    await flush();
    expect(topicsOf(`robot:${A}`)).toHaveLength(1);
    expect(topicsOf(`robot:${B}`)).toHaveLength(1);
    expect(fleetSeen.connected).toEqual([A, B]);

    act(() => send(`robot:${A}`, "state", state(A, 1)));
    act(() => send(`robot:${A}`, "snapshot", { snapshot_id: "x" }));
    expect(fleetSeen.heard).toBe(1);
    expect(cameraEvents).toEqual(["state", "snapshot"]);
  });

  it("keeps the fleet's subscription when the camera block goes, and leaves once at the end", async () => {
    act(() => root.render(<Screen camera />));
    await flush();
    act(() => root.render(<Screen camera={false} />));
    await flush();
    expect(removed).toEqual([]);
    act(() => send(`robot:${A}`, "state", state(A, 2)));
    expect(fleetSeen.heard).toBe(1);
    expect(cameraEvents).toEqual([]);

    // The camera block again: the same subscription, already connected.
    act(() => root.render(<Screen camera />));
    await flush();
    expect(topicsOf(`robot:${A}`)).toHaveLength(1);

    act(() => root.unmount());
    await flush();
    expect(removed.sort()).toEqual([`robot:${A}`, `robot:${B}`]);
    root = createRoot(container);
  });

  it("a camera block mounted first is joined by the fleet without a second subscription", async () => {
    act(() => root.render(<Camera robotId={A} />));
    await flush();
    act(() =>
      root.render(
        <>
          <Camera robotId={A} />
          <Fleet ids={[A]} />
        </>,
      ),
    );
    await flush();
    expect(topicsOf(`robot:${A}`)).toHaveLength(1);
    // Told the connection at once, though the topic was joined before.
    expect(fleetSeen.connected).toEqual([A]);
  });
});
