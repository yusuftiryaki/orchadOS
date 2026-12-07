import { describe, expect, it } from "vitest";
import type { FleetMission, FleetRobot, FleetStation, FleetStationLeg } from "./fleet";
import {
  batteryBand,
  batteryPercent,
  chargingByStation,
  markerTone,
  stationDockName,
  stationSummary,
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

  describe("the station panel's summary", () => {
    const HOME = "5a000001-0000-4000-8000-000000000001";
    const NORTH = "5b000002-0000-4000-8000-000000000002";
    const stations: FleetStation[] = [
      { id: HOME, orgId: "o", name: "Ev", lat: 0, lon: 0, chargeSlots: 2, kind: "depot" },
      { id: NORTH, orgId: "o", name: "Kuzey", lat: 0, lon: 0, chargeSlots: 1, kind: "charge" },
    ];
    const mission = (over: Partial<FleetMission>): FleetMission => ({
      id: "m",
      orgId: "o",
      robotId: "r",
      status: "running",
      parcelId: null,
      serviceRequestId: null,
      area: null,
      workWidthM: null,
      dispatchedAt: "2026-12-04T09:00:00Z",
      kind: "service",
      route: null,
      dockStation: null,
      ...over,
    });
    const named = (id: string, home: string | null, name: string) => ({
      ...robot(id, home),
      name,
    });
    const leg = (over: Partial<FleetStationLeg>): FleetStationLeg => ({
      id: "l",
      robotId: "r1",
      stationId: NORTH,
      kind: "charge",
      status: "planned",
      startAt: "2026-12-04T12:00:00Z",
      endAt: "2026-12-04T12:40:00Z",
      ...over,
    });
    const now = Date.parse("2026-12-04T10:00:00Z");

    it("lists the docked robots, the ones on their way, home robots and planned stops", () => {
      const s = stationSummary(
        stations[1],
        stations,
        [
          // Docked at Kuzey, charging.
          {
            robot: named("r1", HOME, "Robot 1"),
            state: state({ dock: "ST-5b000002", mission_state: "charging" }),
            mission: null,
          },
          // Walking to Kuzey on a transit order: 100 m left of its route.
          {
            robot: named("r2", NORTH, "Robot 2"),
            state: state({ position: { lat: 0, lon: 0, fix: "rtk_fixed" } }),
            mission: mission({
              kind: "transit",
              dockStation: "ST-5b000002",
              route: [
                { lat: 0, lon: 0 },
                { lat: 0.0009, lon: 0 },
              ],
            }),
          },
          // Mowing; docks at Kuzey when done.
          {
            robot: named("r3", NORTH, "Robot 3"),
            state: state({ mission_state: "running" }),
            mission: mission({ dockStation: "ST-5b000002" }),
          },
          // Another org's robot reporting the same dock name: not here.
          {
            robot: { ...named("r4", null, "Yabancı"), orgId: "x" },
            state: state({ dock: "ST-5b000002" }),
            mission: null,
          },
        ],
        [
          { robotId: "r1", status: "approved", toStationId: NORTH },
          { robotId: "r9", status: "approved", toStationId: NORTH },
        ],
        [
          leg({
            id: "b",
            robotId: "r3",
            kind: "night",
            startAt: "2026-12-04T19:00:00Z",
            endAt: "2026-12-05T05:00:00Z",
          }),
          leg({ id: "a", robotId: "r2" }),
          // Ended, and another station's.
          leg({ id: "c", endAt: "2026-12-04T09:00:00Z" }),
          leg({ id: "d", stationId: HOME }),
        ],
        now,
      );
      expect(s.docked).toEqual([{ robotId: "r1", name: "Robot 1", battery: 50, charging: true }]);
      expect(s.full).toBe(true);
      expect(s.coming.map((c) => [c.robotId, c.transit])).toEqual([
        ["r2", true],
        ["r3", false],
      ]);
      expect(s.coming[0].leftM).toBeGreaterThan(95);
      expect(s.coming[0].leftM).toBeLessThan(105);
      expect(s.coming[1].leftM).toBeNull();
      expect(s.home).toEqual([
        { robotId: "r2", name: "Robot 2", here: false },
        { robotId: "r3", name: "Robot 3", here: false },
      ]);
      // A relocation of a robot this user cannot see is left out.
      expect(s.relocating).toEqual([{ robotId: "r1", name: "Robot 1", status: "approved" }]);
      expect(s.legs.map((l) => [l.id, l.name, l.kind])).toEqual([
        ["a", "Robot 2", "charge"],
        ["b", "Robot 3", "night"],
      ]);
    });

    it("is not full below its charge slots; an old agent counts at home while charging", () => {
      const s = stationSummary(
        stations[0],
        stations,
        [
          {
            robot: named("r1", HOME, "Robot 1"),
            state: state({ mission_state: "charging" }),
            mission: null,
          },
        ],
        [],
        [],
        now,
      );
      expect(s.docked.map((d) => d.robotId)).toEqual(["r1"]);
      expect(s.home).toEqual([{ robotId: "r1", name: "Robot 1", here: true }]);
      expect(s.full).toBe(false);
    });
  });
});
