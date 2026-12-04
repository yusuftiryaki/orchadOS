import { describe, expect, it } from "vitest";
import type { FleetRobot, FleetStation } from "./fleet";
import { batteryBand, batteryPercent, chargingByStation, markerTone } from "./fleet-view";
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
});
