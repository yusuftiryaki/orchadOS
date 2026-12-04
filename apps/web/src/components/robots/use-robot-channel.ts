"use client";

import { useEffect, useRef, useState } from "react";
import { parseRobotState, type RobotState } from "@/lib/robots/protocol";
import { subscribeRobot, type RobotChannelEvent } from "./robot-channel-hub";

// The robot's live state: the `state` broadcasts on its private Realtime
// channel robot:<id> (docs/arayuzler.md "Robot görev protokolü"), joined with
// the signed-in ops user's session through the shared subscription
// (robot-channel-hub.ts; the channel policies let the org's ops listen; only
// the robot itself may send). Read only: commands go through
// ops_robot_command. A message that does not
// parse, or that is older than the one shown (lower seq), is ignored. Without
// a robot, or until the channel is joined, `connected` is false. A state is
// kept with the robot it came from, so a new robot id starts empty.
// `receivedAt` is when this browser received the state shown (ISO 8601): the
// robot's own clock (the message's ts) may be wrong, so staleness is judged
// by the receipt.
export function useRobotChannel(robotId: string | null): {
  state: RobotState | null;
  receivedAt: string | null;
  connected: boolean;
} {
  const [heard, setHeard] = useState<Heard | null>(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!robotId) return;
    const stop = subscribeRobot(
      robotId,
      (event: RobotChannelEvent, payload: unknown) => {
        if (event !== "state") return;
        const next = parseRobotState(payload);
        if (!next) return;
        const receivedAt = new Date().toISOString();
        setHeard((prev) => nextHeard(prev, robotId, next, receivedAt));
      },
      setConnected,
    );
    return () => {
      stop();
      setConnected(false);
    };
  }, [robotId]);

  const mine = heard && heard.robotId === robotId ? heard : null;
  return { state: mine?.state ?? null, receivedAt: mine?.receivedAt ?? null, connected };
}

/** Every broadcast on the robot's channel, through the shared subscription. */
export function useRobotEvents(
  robotId: string | null,
  onEvent: (event: RobotChannelEvent, payload: unknown) => void,
): void {
  const handlerRef = useRef(onEvent);
  useEffect(() => {
    handlerRef.current = onEvent;
  });
  useEffect(() => {
    if (!robotId) return;
    return subscribeRobot(robotId, (event, payload) => handlerRef.current(event, payload));
  }, [robotId]);
}

export interface Heard {
  robotId: string;
  state: RobotState;
  // This browser's clock when the state arrived.
  receivedAt: string;
}

// The state to keep after a message of robotId arrives at receivedAt: the new
// one unless the robot's last kept state has the same or a higher seq.
export function nextHeard(
  prev: Heard | null,
  robotId: string,
  next: RobotState,
  receivedAt: string,
): Heard | null {
  if (prev && prev.robotId === robotId && next.seq <= prev.state.seq) return prev;
  return { robotId, state: next, receivedAt };
}
