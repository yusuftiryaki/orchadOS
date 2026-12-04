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

// Robots charging at each station: a robot counts at its home station.
export function chargingByStation(
  stations: readonly FleetStation[],
  robots: readonly { robot: FleetRobot; state: RobotState | null }[],
): Map<string, number> {
  const out = new Map(stations.map((s) => [s.id, 0]));
  for (const { robot, state } of robots) {
    const home = robot.homeStationId;
    if (home && out.has(home) && isCharging(state)) out.set(home, out.get(home)! + 1);
  }
  return out;
}

// The battery as a whole percentage.
export function batteryPercent(state: RobotState | null): number | null {
  const soc = state?.battery?.soc;
  return soc == null ? null : Math.round(Math.max(0, Math.min(1, soc)) * 100);
}
