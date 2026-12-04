"use client";

import type { RealtimeChannel } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/browser";

// One subscription per robot channel robot:<id> in this browser, shared by
// every component that listens to it (the live card's state, the camera
// block's snapshots and video signals). supabase-js hands back the same
// channel object for the same topic, so two components joining it on their
// own would subscribe twice and the first to leave would close it for both.
// The channel is joined with the first listener and left with the last.
// Read only: the channel policies let the org's ops and field staff listen,
// and only the robot itself may send.

export const ROBOT_CHANNEL_EVENTS = ["state", "video_signal", "snapshot", "camera_result"] as const;
export type RobotChannelEvent = (typeof ROBOT_CHANNEL_EVENTS)[number];

export type EventListener = (event: RobotChannelEvent, payload: unknown) => void;
export type StatusListener = (connected: boolean) => void;

interface Entry {
  events: Set<EventListener>;
  statuses: Set<StatusListener>;
  connected: boolean;
  channel: RealtimeChannel | null;
  closed: boolean;
}

const entries = new Map<string, Entry>();
// A channel being left: supabase-js would hand the closing channel back to a
// new join of the same topic until removeChannel is done.
const leaving = new Map<string, Promise<unknown>>();

function join(robotId: string, entry: Entry) {
  const client = createClient();
  (async () => {
    await leaving.get(robotId);
    const { data } = await client.auth.getSession();
    await client.realtime.setAuth(data.session?.access_token ?? null);
    if (entry.closed) return;
    const channel = client.channel(`robot:${robotId}`, { config: { private: true } });
    for (const event of ROBOT_CHANNEL_EVENTS) {
      channel.on("broadcast", { event }, (msg) => {
        for (const listener of [...entry.events]) listener(event, msg.payload);
      });
    }
    entry.channel = channel;
    channel.subscribe((status) => {
      if (entry.closed) return;
      entry.connected = status === "SUBSCRIBED";
      for (const listener of [...entry.statuses]) listener(entry.connected);
    });
  })().catch(() => {
    entry.connected = false;
    for (const listener of [...entry.statuses]) listener(false);
  });
}

/**
 * Listens to the robot's channel; the returned function stops listening.
 * `onStatus` hears the current connection state at once, then its changes.
 */
export function subscribeRobot(
  robotId: string,
  onEvent: EventListener,
  onStatus?: StatusListener,
): () => void {
  let entry = entries.get(robotId);
  if (!entry) {
    entry = {
      events: new Set(),
      statuses: new Set(),
      connected: false,
      channel: null,
      closed: false,
    };
    entries.set(robotId, entry);
    join(robotId, entry);
  }
  const mine = entry;
  mine.events.add(onEvent);
  if (onStatus) {
    mine.statuses.add(onStatus);
    onStatus(mine.connected);
  }
  return () => {
    mine.events.delete(onEvent);
    if (onStatus) mine.statuses.delete(onStatus);
    if (mine.events.size > 0 || mine.statuses.size > 0) return;
    mine.closed = true;
    if (entries.get(robotId) === mine) entries.delete(robotId);
    if (!mine.channel) return;
    const removal = createClient()
      .removeChannel(mine.channel)
      .catch(() => undefined)
      .finally(() => {
        if (leaving.get(robotId) === removal) leaving.delete(robotId);
      });
    leaving.set(robotId, removal);
  };
}
