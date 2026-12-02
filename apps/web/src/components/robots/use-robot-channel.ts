"use client";

import type { RealtimeChannel } from "@supabase/supabase-js";
import { useEffect, useState } from "react";
import { parseRobotState, type RobotState } from "@/lib/robots/protocol";
import { createClient } from "@/lib/supabase/browser";

// The robot's live state: the `state` broadcasts on its private Realtime
// channel robot:<id> (docs/arayuzler.md "Robot görev protokolü"), joined with
// the signed-in ops user's session (the channel policy admits the org's ops).
// Read only: commands go through ops_robot_command. A message that does not
// parse, or that is older than the one shown (lower seq), is ignored. Without
// a robot, or until the channel is joined, `connected` is false. A state is
// kept with the robot it came from, so a new robot id starts empty.
export function useRobotChannel(robotId: string | null): {
  state: RobotState | null;
  connected: boolean;
} {
  const [heard, setHeard] = useState<{ robotId: string; state: RobotState } | null>(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!robotId) return;
    const client = createClient();
    let channel: RealtimeChannel | null = null;
    let cancelled = false;

    (async () => {
      const { data } = await client.auth.getSession();
      await client.realtime.setAuth(data.session?.access_token ?? null);
      if (cancelled) return;
      channel = client.channel(`robot:${robotId}`, { config: { private: true } });
      channel.on("broadcast", { event: "state" }, (msg) => {
        const next = parseRobotState(msg.payload);
        if (!next) return;
        setHeard((prev) =>
          prev && prev.robotId === robotId && next.seq <= prev.state.seq
            ? prev
            : { robotId, state: next },
        );
      });
      channel.subscribe((status) => {
        if (!cancelled) setConnected(status === "SUBSCRIBED");
      });
    })().catch(() => {
      if (!cancelled) setConnected(false);
    });

    return () => {
      cancelled = true;
      setConnected(false);
      if (channel) void client.removeChannel(channel);
    };
  }, [robotId]);

  return { state: heard && heard.robotId === robotId ? heard.state : null, connected };
}
