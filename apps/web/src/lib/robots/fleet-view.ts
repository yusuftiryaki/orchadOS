import type { FleetRobot, FleetStation } from "./fleet";
import type { MissionState, RobotState } from "./protocol";

// How the fleet map draws a robot and a station (spec §4.3). Pure.

// The marker's colour: by the mission state.
export type MarkerTone = "working" | "paused" | "charging" | "idle" | "failed";

export function markerTone(phase: MissionState | null): MarkerTone {
  switch (phase) {
    case "received":
    case "starting":
    case "running":
      return "working";
    case "paused":
      return "paused";
    case "charging":
      return "charging";
    case "failed":
      return "failed";
    default:
      return "idle";
  }
}

// The battery ring's band: below 15 % critical, below 25 % low.
export type BatteryBand = "ok" | "low" | "critical" | "unknown";

export function batteryBand(soc: number | null | undefined): BatteryBand {
  if (soc == null) return "unknown";
  if (soc < 0.15) return "critical";
  if (soc < 0.25) return "low";
  return "ok";
}

// Charging: the mission says so or the battery supervisor does (docked).
export function isCharging(state: RobotState | null): boolean {
  return state?.mission_state === "charging" || state?.battery?.supervisor === "CHARGING";
}

// The robot's name of a station (state.dock, site station): ST-<first 8 hex>.
export function stationDockName(stationId: string): string {
  return `ST-${stationId.slice(0, 8)}`;
}

// Robots docked at each station (station network, spec 2026-12-05 §9): a
// robot counts where its state.dock says it is docked; an old agent that
// never reports state.dock counts at its home station while charging.
export function chargingByStation(
  stations: readonly FleetStation[],
  robots: readonly { robot: FleetRobot; state: RobotState | null }[],
): Map<string, number> {
  const out = new Map(stations.map((s) => [s.id, 0]));
  const byDock = new Map(stations.map((s) => [stationDockName(s.id), s.id]));
  for (const { robot, state } of robots) {
    let at: string | null | undefined;
    if (state && state.dock !== undefined) at = state.dock ? byDock.get(state.dock) : null;
    else at = isCharging(state) ? robot.homeStationId : null;
    if (at && out.has(at)) out.set(at, out.get(at)! + 1);
  }
  return out;
}

// The battery as a whole percentage.
export function batteryPercent(state: RobotState | null): number | null {
  const soc = state?.battery?.soc;
  return soc == null ? null : Math.round(Math.max(0, Math.min(1, soc)) * 100);
}
