"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { robotCommandAction } from "@/app/operasyon/hizmet/actions";
import { ActionForm } from "@/components/back-office/action-form";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Facts } from "@/components/ui/facts";
import { statusTone } from "@/components/ui/status";
import { formatDateTime, formatNumber } from "@/lib/i18n";
import { opsRobotsText, robotCodeText } from "@/lib/i18n/messages/ops-robots";
import type { LatLon } from "@/lib/office/local-frame";
import {
  OPEN_MISSION_STATUSES,
  isStale,
  type MissionCommand,
  type RequestMission,
} from "@/lib/robots/data";
import {
  progressPercent,
  type MissionState,
  type RobotAction,
  type RobotState,
} from "@/lib/robots/protocol";
import { RobotCamera } from "./robot-camera";
import { RobotCloseMission } from "./robot-close-mission";
import { RobotMissionMap } from "./robot-mission-map";
import styles from "./robot-live-card.module.css";
import { useRobotChannel } from "./use-robot-channel";

const R = opsRobotsText;
const M = R.mission;
const NONE = "—";

// A command the robot has not answered within this time has not reached it.
export const COMMAND_TIMEOUT_MS = 15_000;
// While a command waits (or the mission's result), the page reads again this often.
const REFRESH_MS = 5_000;
// After the robot's final state, the first read comes sooner.
const CLOSING_REFRESH_MS = 1_000;

// States after which the robot takes no more commands for the order.
const FINAL_STATES: readonly MissionState[] = ["done", "failed", "aborted"];

// The latest command still pending after COMMAND_TIMEOUT_MS, or null (also
// before the clock is known, on the server).
export function unreachedCommand(
  commands: MissionCommand[],
  now: number | null,
): MissionCommand | null {
  if (now == null) return null;
  for (let i = commands.length - 1; i >= 0; i--) {
    const c = commands[i];
    if (c.status !== "pending") continue;
    if (now - Date.parse(c.requestedAt) > COMMAND_TIMEOUT_MS) return c;
  }
  return null;
}

// The newer of the live state (Realtime) and the server's (the page's last
// read), by the robot's seq: Realtime may stop while the robot keeps reporting
// over RPC, and a refresh then brings a newer server state. With it, when the
// robot was last heard from: when this browser received the live message, or
// when the server received its state. Never the message's ts: that is the
// robot's clock, which may be off.
export function newerState(
  live: RobotState | null,
  server: RobotState | null,
  serverSeenAt: string | null,
  liveSeenAt: string | null = null,
): { state: RobotState | null; seenAt: string | null } {
  if (live && (!server || live.seq > server.seq)) return { state: live, seenAt: liveSeenAt };
  return { state: server, seenAt: server ? serverSeenAt : null };
}

// The robot reported the end of the order (done, failed, aborted) but the
// page's mission row is still open: its result is on its way to the server,
// so the page reads again (the mission's status, then its coverage).
export function awaitsServer(status: RequestMission["status"], live: RobotState | null): boolean {
  return (
    OPEN_MISSION_STATUSES.includes(status) &&
    live != null &&
    FINAL_STATES.includes(live.mission_state)
  );
}

// Which commands the mission takes now: pause while it runs (or charges),
// resume while paused, abort while it is open.
export function allowedCommands(
  status: RequestMission["status"],
  state: RobotState | null,
): RobotAction[] {
  const open =
    OPEN_MISSION_STATUSES.includes(status) &&
    !(state && FINAL_STATES.includes(state.mission_state));
  if (!open) return [];
  const phase: string = state?.mission_state ?? status;
  const out: RobotAction[] = [];
  if (phase === "running" || phase === "charging") out.push("pause");
  if (phase === "paused") out.push("resume");
  out.push("abort");
  return out;
}

// The live card of a request's robot mission: state, progress, battery and
// when the robot was last heard from; the map of the site with the track and
// the robot; pause, resume and abort. Live states come from the robot's
// Realtime channel while the mission is open; the server's last state is the
// start. While a command is pending the page refreshes so its answer shows.
export function RobotLiveCard({
  mission,
  initialState,
  initialTrack,
  commands,
  lastSeenAt = null,
}: {
  mission: RequestMission;
  initialState: RobotState | null;
  initialTrack: LatLon[];
  commands: MissionCommand[];
  // When the server received initialState.
  lastSeenAt?: string | null;
}) {
  const router = useRouter();
  const missionOpen = OPEN_MISSION_STATUSES.includes(mission.status);
  const channel = useRobotChannel(missionOpen ? mission.robotId : null);
  const live = channel.state?.order_id === mission.id ? channel.state : null;
  // This mission's state, and the robot's latest whatever its order (where it
  // is, when it was heard from).
  const current = newerState(live, initialState, lastSeenAt).state;
  const heard = newerState(channel.state, initialState, lastSeenAt, channel.receivedAt);

  // Positions heard live since the page loaded, after the stored track.
  const [trail, setTrail] = useState<{ seq: number | null; points: LatLon[] }>({
    seq: null,
    points: [],
  });
  if (live && live.seq !== trail.seq) {
    setTrail({
      seq: live.seq,
      points: live.position
        ? [...trail.points, { lat: live.position.lat, lon: live.position.lon }]
        : trail.points,
    });
  }

  // The clock, only in the browser (the server render has no "now").
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, []);

  const pending = commands.some((c) => c.status === "pending");
  const closing = awaitsServer(mission.status, live);
  useEffect(() => {
    if (!pending && !closing) return;
    // The robot's result usually follows its final state at once.
    const first = closing ? setTimeout(() => router.refresh(), CLOSING_REFRESH_MS) : null;
    const timer = setInterval(() => router.refresh(), REFRESH_MS);
    return () => {
      if (first) clearTimeout(first);
      clearInterval(timer);
    };
  }, [pending, closing, router]);

  const position = heard.state?.position ?? null;
  const robot = position ? { lat: position.lat, lon: position.lon } : null;
  const seenAt = heard.seenAt;
  const stale = now != null && isStale(seenAt, new Date(now));
  const percent = current ? progressPercent(current) : null;
  const soc = current?.battery?.soc;
  const allowed = allowedCommands(mission.status, current);
  const unreached = unreachedCommand(commands, now);
  const last = commands.at(-1);

  return (
    <div className={styles.card} data-testid="robot-live-card" data-mission-id={mission.id}>
      <span className={styles.badges}>
        <Badge tone={statusTone(mission.status)} testId="robot-mission-status">
          {R.missionStatus[mission.status] ?? mission.status}
        </Badge>
        {missionOpen && channel.connected && !stale && <Badge tone="success">{M.live}</Badge>}
        {missionOpen && stale && <Badge tone="warning">{R.noConnection}</Badge>}
      </span>
      <Facts
        rows={[
          [M.robot, mission.robotName || NONE],
          [
            M.state,
            current ? (
              <span key="state" data-testid="robot-mission-state">
                {R.missionState[current.mission_state] ?? current.mission_state}
              </span>
            ) : (
              M.noState
            ),
          ],
          [
            M.progress,
            current && percent != null
              ? M.progressValue(
                  formatNumber(percent),
                  formatNumber(current.progress.index),
                  formatNumber(current.progress.total),
                )
              : NONE,
          ],
          [M.battery, soc != null ? M.batteryValue(formatNumber(soc * 100)) : NONE],
          [M.lastSeen, seenAt ? formatDateTime(seenAt) : R.neverSeen],
          [M.dispatchedAt, formatDateTime(mission.dispatchedAt)],
          ...(mission.finishedAt
            ? ([[M.finishedAt, formatDateTime(mission.finishedAt)]] as [string, string][])
            : []),
          ...(mission.reason
            ? ([[M.reason, robotCodeText("mission", mission.reason)]] as [string, string][])
            : []),
        ]}
      />
      <RobotMissionMap
        site={mission.site}
        track={trail.points.length ? [...initialTrack, ...trail.points] : initialTrack}
        robot={robot}
        label={M.mapLabel}
      />
      {last && (
        <p className={styles.hint} data-testid="robot-last-command">
          {M.lastCommand(M.command[last.action] ?? last.action, M.commandStatus[last.status])}
          {last.status === "failed" && last.message
            ? ` ${robotCodeText("command", last.message)}`
            : ""}
        </p>
      )}
      {unreached && (
        <Alert tone="warning" testId="robot-command-unreached">
          <p>{M.unreached}</p>
        </Alert>
      )}
      {allowed.length > 0 && (
        <div className={styles.commands} data-testid="robot-commands">
          {allowed.map((action) => (
            <ActionForm key={action} action={robotCommandAction} inline>
              <input type="hidden" name="mission_id" value={mission.id} />
              <input type="hidden" name="action" value={action} />
              <Button
                type="submit"
                size="sm"
                variant={action === "abort" ? "danger" : "secondary"}
                data-robot-command={action}
              >
                {M.command[action]}
              </Button>
            </ActionForm>
          ))}
        </div>
      )}
      {allowed.includes("abort") && <p className={styles.hint}>{M.abortHint}</p>}
      <RobotCamera
        robotId={mission.robotId}
        state={heard.state}
        stale={stale}
        missionId={mission.id}
      />
      {missionOpen && <RobotCloseMission missionId={mission.id} />}
    </div>
  );
}
