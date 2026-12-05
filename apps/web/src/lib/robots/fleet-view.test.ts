import { describe, expect, it } from "vitest";
import type { FleetRobot, FleetStation } from "./fleet";
import {
  batteryBand,
  batteryPercent,
  chargingByStation,
  markerTone,
  stationDockName,
} from "./fleet-view";
import type { RobotState } from "./protocol";

const state = (over: Partial<RobotState>): RobotState => ({
  schema: "orchados.robot/1",
  robot_id: "r",
  ts: "2026-12-04T10:00:00Z",
  order_id: null,
  seq: 1,
  mission_state: "idle",
  progress: { index: 0, total: 0, lap: 0 },
  work: false,
  position: null,
  heading_deg: null,
  battery: { soc: 0.5, supervisor: "NORMAL" },
  skipped: 0,
  errors: [],
  ...over,
});

const robot = (id: string, home: string | null): FleetRobot => ({
  id,
  orgId: "o",
  name: id,
  modelName: "",
  homeStationId: home,
  state: null,
  seenAt: null,
});

describe("fleet view", () => {
  it("colours by mission state", () => {
    expect(markerTone("running")).toBe("working");
    expect(markerTone("starting")).toBe("working");
    expect(markerTone("paused")).toBe("paused");
    expect(markerTone("charging")).toBe("charging");
    expect(markerTone("failed")).toBe("failed");
    expect(markerTone("done")).toBe("idle");
    expect(markerTone(null)).toBe("idle");
  });

  it("bands the battery", () => {
    expect(batteryBand(undefined)).toBe("unknown");
    expect(batteryBand(0.1)).toBe("critical");
    expect(batteryBand(0.2)).toBe("low");
    expect(batteryBand(0.25)).toBe("ok");
    expect(batteryPercent(state({ battery: { soc: 0.714, supervisor: "N" } }))).toBe(71);
    expect(batteryPercent(state({ battery: null }))).toBeNull();
  });

  it("counts charging robots at their home station", () => {
    const stations: FleetStation[] = [
      { id: "s1", name: "A", lat: 0, lon: 0, chargeSlots: 4 },
      { id: "s2", name: "B", lat: 0, lon: 0, chargeSlots: 2 },
    ];
    const counts = chargingByStation(stations, [
      { robot: robot("r1", "s1"), state: state({ mission_state: "charging" }) },
      { robot: robot("r2", "s1"), state: state({ battery: { soc: 0.3, supervisor: "CHARGING" } }) },
      { robot: robot("r3", "s1"), state: state({ mission_state: "running" }) },
      { robot: robot("r4", null), state: state({ mission_state: "charging" }) },
    ]);
    expect(Object.fromEntries(counts)).toEqual({ s1: 2, s2: 0 });
  });

  it("counts a robot reporting state.dock where it docked, not at home (station network)", () => {
    const stations: FleetStation[] = [
      { id: "5a000001-0000-4000-8000-000000000001", name: "Ev", lat: 0, lon: 0, chargeSlots: 1 },
      { id: "5b000002-0000-4000-8000-000000000002", name: "Kuzey", lat: 0, lon: 0, chargeSlots: 2 },
    ];
    const [home, north] = stations.map((s) => s.id);
    const counts = chargingByStation(stations, [
      // Docked away from home, idle (not charging): counted at Kuzey.
      { robot: robot("r1", home), state: state({ dock: "ST-5b000002" }) },
      // Reports dock null while charging at home: it is not docked anywhere.
      { robot: robot("r2", home), state: state({ dock: null, mission_state: "charging" }) },
      // An unknown station name counts nowhere.
      { robot: robot("r3", home), state: state({ dock: "ST-ffffffff" }) },
    ]);
    expect(counts.get(home)).toBe(0);
    expect(counts.get(north)).toBe(1);
    expect(stationDockName(north)).toBe("ST-5b000002");
  });
});
