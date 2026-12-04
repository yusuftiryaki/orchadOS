"use client";

import { useEffect, useRef, useState } from "react";
import { parseRobotState, type RobotState } from "@/lib/robots/protocol";
import { subscribeRobot } from "../robot-channel-hub";
import { nextHeard, type Heard } from "../use-robot-channel";

// At most this many robot channels at once (spec §3: per-robot channels up to
// 100 robots; beyond that an org-wide channel is to be reconsidered). The
// caller lists the robots that matter most first.
export const FLEET_CHANNEL_CAP = 100;

// The live states of many robots: the private Realtime channel robot:<id> of
// each robot (the org's ops and field staff listen, only the robot sends),
// joined through the shared subscription (robot-channel-hub.ts): one
// subscription per robot topic in this browser, so the camera block of the
// selected robot (its snapshots and video signals) listens on the same one
// and neither drops the other's events when it leaves. Robots are added and
// removed as the list changes; a robot keeps its subscription while it stays
// listed. `onState` sees every newer state as it arrives (this browser's
// receipt time), for what the screen keeps over time.
export function useFleetChannels(
  robotIds: readonly string[],
  onState?: (robotId: string, state: RobotState, receivedAt: number) => void,
): { heard: ReadonlyMap<string, Heard>; connected: ReadonlySet<string> } {
  const [heard, setHeard] = useState<ReadonlyMap<string, Heard>>(new Map());
  const [connected, setConnected] = useState<ReadonlySet<string>>(new Set());
  const onStateRef = useRef(onState);
  useEffect(() => {
    onStateRef.current = onState;
  });

  const stops = useRef(new Map<string, () => void>());
  const lastSeq = useRef(new Map<string, number>());

  const key = robotIds.slice(0, FLEET_CHANNEL_CAP).join(",");

  useEffect(() => {
    const wanted = new Set(key ? key.split(",") : []);
    for (const [id, stop] of stops.current) {
      if (wanted.has(id)) continue;
      stops.current.delete(id);
      stop();
      setConnected((prev) => without(prev, id));
    }
    for (const id of wanted) {
      if (stops.current.has(id)) continue;
      // The hub tells the current connection at once (inside subscribeRobot)
      // and its changes after; nothing once this robot's listening stops.
      let active = true;
      const stop = subscribeRobot(
        id,
        (event, payload) => {
          if (event !== "state") return;
          const next = parseRobotState(payload);
          if (!next) return;
          // The newest only, by the robot's seq (like useRobotChannel).
          if (next.seq <= (lastSeq.current.get(id) ?? -1)) return;
          lastSeq.current.set(id, next.seq);
          const at = Date.now();
          const receivedAt = new Date(at).toISOString();
          setHeard((prev) => {
            const kept = nextHeard(prev.get(id) ?? null, id, next, receivedAt);
            if (kept === prev.get(id)) return prev;
            const out = new Map(prev);
            out.set(id, kept!);
            return out;
          });
          onStateRef.current?.(id, next, at);
        },
        (isConnected) => {
          if (!active) return;
          setConnected((prev) => (isConnected ? withId(prev, id) : without(prev, id)));
        },
      );
      stops.current.set(id, () => {
        active = false;
        stop();
      });
    }
  }, [key]);

  // Every subscription goes when the screen goes (the hub leaves a channel
  // with its last listener).
  useEffect(() => {
    const open = stops.current;
    return () => {
      for (const stop of open.values()) stop();
      open.clear();
    };
  }, []);

  return { heard, connected };
}

function withId(set: ReadonlySet<string>, id: string): ReadonlySet<string> {
  if (set.has(id)) return set;
  return new Set([...set, id]);
}

function without(set: ReadonlySet<string>, id: string): ReadonlySet<string> {
  if (!set.has(id)) return set;
  const out = new Set(set);
  out.delete(id);
  return out;
}
