"use client";

import type { RealtimeChannel } from "@supabase/supabase-js";
import { useEffect, useRef, useState } from "react";
import { parseRobotState, type RobotState } from "@/lib/robots/protocol";
import { createClient } from "@/lib/supabase/browser";
import { nextHeard, type Heard } from "../use-robot-channel";

// At most this many robot channels at once (spec §3: per-robot channels up to
// 100 robots; beyond that an org-wide channel is to be reconsidered). The
// caller lists the robots that matter most first.
export const FLEET_CHANNEL_CAP = 100;

// The live states of many robots: one private Realtime channel robot:<id> per
// robot (the same channels and policies as useRobotChannel: the org's ops and
// field staff listen, only the robot sends), joined on one client. Channels
// are added and removed as the list changes; a robot keeps its channel while
// it stays listed. `onState` sees every newer state as it arrives (this
// browser's receipt time), for what the screen keeps over time.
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

  const clientRef = useRef<ReturnType<typeof createClient> | null>(null);
  const channels = useRef(new Map<string, RealtimeChannel>());
  const lastSeq = useRef(new Map<string, number>());
  const authed = useRef<Promise<void> | null>(null);

  const key = robotIds.slice(0, FLEET_CHANNEL_CAP).join(",");

  useEffect(() => {
    const wanted = new Set(key ? key.split(",") : []);
    clientRef.current ??= createClient();
    const client = clientRef.current;
    authed.current ??= (async () => {
      const { data } = await client.auth.getSession();
      await client.realtime.setAuth(data.session?.access_token ?? null);
    })();
    let cancelled = false;

    for (const [id, channel] of channels.current) {
      if (wanted.has(id)) continue;
      channels.current.delete(id);
      void client.removeChannel(channel);
      setConnected((prev) => without(prev, id));
    }
    void authed.current
      .then(() => {
        if (cancelled) return;
        for (const id of wanted) {
          if (channels.current.has(id)) continue;
          const channel = client.channel(`robot:${id}`, { config: { private: true } });
          channels.current.set(id, channel);
          channel.on("broadcast", { event: "state" }, (msg) => {
            const next = parseRobotState(msg.payload);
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
          });
          channel.subscribe((status) => {
            if (channels.current.get(id) !== channel) return;
            setConnected((prev) =>
              status === "SUBSCRIBED" ? withId(prev, id) : without(prev, id),
            );
          });
        }
      })
      .catch(() => {
        // Without Realtime the map lives on its 30-second reads.
      });
    return () => {
      cancelled = true;
    };
  }, [key]);

  // All channels go when the screen goes.
  useEffect(() => {
    const open = channels.current;
    return () => {
      const client = clientRef.current;
      for (const channel of open.values()) void client?.removeChannel(channel);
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
