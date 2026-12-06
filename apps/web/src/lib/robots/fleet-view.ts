import type {
  FleetMission,
  FleetRelocation,
  FleetRobot,
  FleetStation,
  FleetStationLeg,
} from "./fleet";
import { routeLeftM } from "./fleet-transit";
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
  const byDock = dockIndex(stations);
  for (const { robot, state } of robots) {
    const at = dockedAt(robot, state, byDock);
    if (at && out.has(at)) out.set(at, out.get(at)! + 1);
  }
  return out;
}

// The robot's name of each station ("ST-…") -> its id.
function dockIndex(stations: readonly FleetStation[]): Map<string, string> {
  return new Map(stations.map((s) => [stationDockName(s.id), s.id]));
}

// The station a robot is docked at (its id), else null.
function dockedAt(
  robot: FleetRobot,
  state: RobotState | null,
  byDock: ReadonlyMap<string, string>,
): string | null {
  if (state && state.dock !== undefined) return (state.dock && byDock.get(state.dock)) || null;
  return isCharging(state) ? robot.homeStationId : null;
}

// The station panel (fleet map, station network spec §9): a station's
// robots now and its planned stops.
export interface StationRobotRow {
  robotId: string;
  name: string;
  battery: number | null;
  charging: boolean;
}

export interface StationComingRow {
  robotId: string;
  name: string;
  // A transit order walking here (metres left along its route, null when
  // unknown); else a work order that docks here when it ends.
  transit: boolean;
  leftM: number | null;
}

export interface StationHomeRow {
  robotId: string;
  name: string;
  // Docked here now.
  here: boolean;
}

export interface StationLegRow {
  id: string;
  robotId: string;
  name: string;
  kind: FleetStationLeg["kind"];
  status: string;
  startAt: string;
  endAt: string;
}

export interface StationSummary {
  docked: StationRobotRow[];
  // Docked robots at or above the charge slots.
  full: boolean;
  coming: StationComingRow[];
  home: StationHomeRow[];
  // Robots whose approved or walking relocation makes this their new home.
  relocating: { robotId: string; name: string; status: FleetRelocation["status"] }[];
  // Planned stops here that have not ended, earliest first.
  legs: StationLegRow[];
}

export function stationSummary(
  station: FleetStation,
  stations: readonly FleetStation[],
  rows: readonly { robot: FleetRobot; state: RobotState | null; mission: FleetMission | null }[],
  relocations: readonly FleetRelocation[],
  legs: readonly FleetStationLeg[],
  now: number,
): StationSummary {
  const byDock = dockIndex(stations);
  const dockName = stationDockName(station.id);
  // A station of another org never holds this one's robots.
  const mine = rows.filter((r) => !station.orgId || r.robot.orgId === station.orgId);
  const nameOf = new Map(rows.map((r) => [r.robot.id, r.robot.name]));
  const docked: StationRobotRow[] = [];
  const here = new Set<string>();
  const coming: StationComingRow[] = [];
  for (const { robot, state, mission } of mine) {
    if (dockedAt(robot, state, byDock) === station.id) {
      here.add(robot.id);
      docked.push({
        robotId: robot.id,
        name: robot.name,
        battery: batteryPercent(state),
        charging: isCharging(state),
      });
      continue;
    }
    if (mission?.dockStation !== dockName) continue;
    const transit = mission.kind === "transit";
    const pos = state?.position;
    coming.push({
      robotId: robot.id,
      name: robot.name,
      transit,
      leftM: transit && mission.route && pos ? routeLeftM(mission.route, pos) : null,
    });
  }
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "tr");
  return {
    docked: docked.sort(byName),
    full: docked.length >= station.chargeSlots,
    coming: coming.sort(
      (a, b) =>
        Number(b.transit) - Number(a.transit) ||
        (a.leftM ?? Infinity) - (b.leftM ?? Infinity) ||
        byName(a, b),
    ),
    home: mine
      .filter((r) => r.robot.homeStationId === station.id)
      .map((r) => ({ robotId: r.robot.id, name: r.robot.name, here: here.has(r.robot.id) }))
      .sort(byName),
    relocating: relocations
      .filter((r) => r.toStationId === station.id && nameOf.has(r.robotId))
      .map((r) => ({ robotId: r.robotId, name: nameOf.get(r.robotId)!, status: r.status }))
      .sort(byName),
    legs: legs
      .filter((l) => l.stationId === station.id && Date.parse(l.endAt) > now)
      .map((l) => ({ ...l, name: nameOf.get(l.robotId) ?? "" }))
      .sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt) || byName(a, b)),
  };
}

// The battery as a whole percentage.
export function batteryPercent(state: RobotState | null): number | null {
  const soc = state?.battery?.soc;
  return soc == null ? null : Math.round(Math.max(0, Math.min(1, soc)) * 100);
}
