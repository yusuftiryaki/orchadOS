"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { fleetCommandAction } from "@/app/operasyon/filo/actions";
import { ActionForm } from "@/components/back-office/action-form";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Facts } from "@/components/ui/facts";
import { statusTone } from "@/components/ui/status";
import { formatDateTime, formatNumber } from "@/lib/i18n";
import { fleetMapText as F } from "@/lib/i18n/messages/fleet-map";
import { opsRobotsText as R, robotCodeText } from "@/lib/i18n/messages/ops-robots";
import { serviceHref } from "@/lib/operations/services";
import { unreachedCommand } from "@/lib/robots/commands";
import type {
  FleetCommand,
  FleetMission,
  FleetRelocation,
  FleetRobot,
  FleetStation,
} from "@/lib/robots/fleet";
import { routeLeftM } from "@/lib/robots/fleet-transit";
import { stationDockName } from "@/lib/robots/fleet-view";
import { batteryPercent } from "@/lib/robots/fleet-view";
import { progressPercent, type RobotState } from "@/lib/robots/protocol";
import { allowedCommands } from "../robot-live-card";
import liveStyles from "../robot-live-card.module.css";
import styles from "./fleet.module.css";

const M = R.mission;
const NONE = "—";

// What the camera block (spec §5) gets in the panel: the robot, its newest
// state (state.camera says what it can do), whether it is silent (no camera
// buttons then) and its open mission (its photos carry a mark).
export interface FleetCameraSlotProps {
  robot: FleetRobot;
  state: RobotState | null;
  stale: boolean;
  missionId: string | null;
}

// The selected robot (spec §4.2): name and model, mission state, progress,
// battery, position quality, last heard, the request page, the mission
// commands (the live card's buttons and ops_robot_command; ops of the
// robot's org only) and the camera slot: the host passes the camera block
// (FleetScreen mounts RobotCamera there).
export function FleetRobotPanel({
  robot,
  state,
  seenAt,
  stale,
  live,
  mission,
  commands,
  canCommand,
  now,
  onClose,
  cameraSlot,
  relocation = null,
  stations = [],
}: {
  robot: FleetRobot;
  state: RobotState | null;
  seenAt: string | null;
  stale: boolean;
  live: boolean;
  mission: FleetMission | null;
  commands: readonly FleetCommand[];
  canCommand: boolean;
  now: number | null;
  onClose: () => void;
  cameraSlot?: (props: FleetCameraSlotProps) => ReactNode;
  // Station network: the robot's approved or walking relocation, and the
  // stations (names for the transit line).
  relocation?: FleetRelocation | null;
  stations?: readonly FleetStation[];
}) {
  const transit = transitLine(mission, state, stations);
  const newHome = relocation ? stations.find((s) => s.id === relocation.toStationId) : undefined;
  const percent = state ? progressPercent(state) : null;
  const battery = batteryPercent(state);
  const allowed = mission ? allowedCommands(mission.status, state) : [];
  const unreached = unreachedCommand(commands, now);
  const last = commands.at(-1);
  const fix = state?.position?.fix ?? null;

  return (
    <section
      className={styles.panel}
      data-testid="fleet-robot-panel"
      data-robot-id={robot.id}
      aria-labelledby="fleet-panel-title"
    >
      <header className={styles.panelHeader}>
        <h2 id="fleet-panel-title" className={styles.panelTitle}>
          {robot.name}
        </h2>
        <Button size="sm" variant="secondary" onClick={onClose}>
          {F.panel.close}
        </Button>
      </header>
      <span className={liveStyles.badges}>
        {mission && (
          <Badge tone={statusTone(mission.status)} testId="fleet-mission-status">
            {R.missionStatus[mission.status] ?? mission.status}
          </Badge>
        )}
        {live && !stale && <Badge tone="success">{F.live}</Badge>}
        {relocation && (
          <Badge tone="info" testId="fleet-relocation">
            {F.relocation.status[relocation.status]}
            {newHome ? ` · ${F.relocation.to(newHome.name)}` : ""}
          </Badge>
        )}
        {stale && <Badge tone="warning">{F.stale}</Badge>}
      </span>
      <Facts
        rows={[
          [F.panel.model, robot.modelName || NONE],
          [
            F.panel.state,
            state ? (
              <span key="state" data-testid="fleet-robot-state">
                {R.missionState[state.mission_state] ?? state.mission_state}
              </span>
            ) : (
              M.noState
            ),
          ],
          [
            F.panel.mission,
            mission ? (R.missionStatus[mission.status] ?? mission.status) : F.panel.noMission,
          ],
          ...(transit
            ? ([
                [
                  F.transit.label,
                  <span key="transit" data-testid="fleet-transit">
                    {transit}
                  </span>,
                ],
              ] as [string, ReactNode][])
            : []),
          [
            F.panel.progress,
            state && percent != null
              ? M.progressValue(
                  formatNumber(Math.round(percent)),
                  formatNumber(state.progress.index),
                  formatNumber(state.progress.total),
                )
              : NONE,
          ],
          [F.panel.battery, battery != null ? M.batteryValue(formatNumber(battery)) : NONE],
          [F.panel.position, fix ? (F.fix[fix] ?? fix) : F.robots.noPosition],
          [F.panel.lastSeen, seenAt ? formatDateTime(seenAt) : R.neverSeen],
        ]}
      />
      {state && state.errors.length > 0 && (
        <Alert tone="danger" testId="fleet-robot-errors">
          <p>{state.errors.map((e) => robotCodeText("mission", e)).join(", ")}</p>
        </Alert>
      )}
      {mission?.serviceRequestId && canCommand && (
        <Link href={serviceHref.request(mission.serviceRequestId)} className={styles.link}>
          {F.panel.request}
        </Link>
      )}
      {last && (
        <p className={liveStyles.hint} data-testid="fleet-last-command">
          {M.lastCommand(M.command[last.action] ?? last.action, M.commandStatus[last.status])}
          {last.status === "failed" && last.message
            ? ` ${robotCodeText("command", last.message)}`
            : ""}
        </p>
      )}
      {unreached && (
        <Alert tone="warning" testId="fleet-command-unreached">
          <p>{M.unreached}</p>
        </Alert>
      )}
      {mission && allowed.length > 0 && canCommand && (
        <div className={liveStyles.commands} data-testid="fleet-robot-commands">
          {allowed.map((action) => (
            <ActionForm key={action} action={fleetCommandAction} inline>
              <input type="hidden" name="mission_id" value={mission.id} />
              <input type="hidden" name="robot_id" value={robot.id} />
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
      {mission && allowed.length > 0 && !canCommand && (
        <p className={liveStyles.hint}>{F.panel.commandsOpsOnly}</p>
      )}
      {/* Camera (spec §5.7): empty (and hidden) while the robot reports none or is silent. */}
      {cameraSlot && (
        <div className={styles.cameraSlot} data-testid="fleet-camera-slot">
          {cameraSlot({ robot, state, stale, missionId: mission?.id ?? null })}
        </div>
      )}
    </section>
  );
}

// A transit order's line: where to and how far along its route.
function transitLine(
  mission: FleetMission | null,
  state: RobotState | null,
  stations: readonly FleetStation[],
): string | null {
  if (!mission || mission.kind !== "transit") return null;
  const pos = state?.position;
  const left = mission.route && pos ? routeLeftM(mission.route, pos) : null;
  const km = left == null ? null : formatNumber(left / 1000, 1);
  const station = mission.dockStation
    ? stations.find((s) => stationDockName(s.id) === mission.dockStation)
    : undefined;
  if (km == null) return F.transit.unknownLeft;
  return station ? F.transit.toStation(station.name, km) : F.transit.toEntry(km);
}
