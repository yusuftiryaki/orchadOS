import { describe, expect, it } from "vitest";
import type { MissionCommand } from "./data";
import {
  attentionList,
  batteryDropping,
  distanceOutside,
  latestPauseOrResume,
  nextFixOnset,
  robotAlerts,
  trackSoc,
  type FleetAlertInput,
} from "./fleet-alerts";
import type { RobotState } from "./protocol";

const NOW = Date.parse("2026-12-04T10:00:00Z");
const ago = (s: number) => new Date(NOW - s * 1000).toISOString();
const M_PER_DEG = 111_320;
const LAT0 = 37.06;
const LON0 = 37.38;
const kx = M_PER_DEG * Math.cos((LAT0 * Math.PI) / 180);
// Local metres east/north of a synthetic origin.
const at = (x: number, y: number) => ({ lat: LAT0 + y / M_PER_DEG, lon: LON0 + x / kx });
const AREA = [at(0, 0), at(20, 0), at(20, 15), at(0, 15)];

function state(over: Partial<RobotState> = {}): RobotState {
  return {
    schema: "orchados.robot/1",
    robot_id: "r1",
    ts: ago(1),
    order_id: "m1",
    seq: 1,
    mission_state: "running",
    progress: { index: 1, total: 10, lap: 0 },
    work: true,
    position: { ...at(10, 7), fix: "rtk_fixed", sigma_m: 0.02 },
    heading_deg: 90,
    battery: { soc: 0.8, supervisor: "NORMAL" },
    skipped: 0,
    errors: [],
    ...over,
  };
}

function input(over: Partial<FleetAlertInput> = {}): FleetAlertInput {
  return {
    robotId: "r1",
    robotName: "MARABA-1",
    state: state(),
    seenAt: ago(2),
    mission: { id: "m1", status: "running", area: AREA },
    commands: [],
    socHistory: [],
    notFixedSince: null,
    ...over,
  };
}

const cmd = (
  action: MissionCommand["action"],
  secondsAgo: number,
  status: MissionCommand["status"] = "ok",
): MissionCommand => ({
  id: `c-${action}-${secondsAgo}`,
  action,
  status,
  requestedAt: ago(secondsAgo),
  message: null,
});

const rules = (i: FleetAlertInput) => robotAlerts(i, NOW).map((a) => a.rule);

describe("distanceOutside", () => {
  it("is zero inside and the distance to the nearest edge outside", () => {
    expect(distanceOutside(at(10, 7), AREA)).toBe(0);
    expect(distanceOutside(at(23, 7), AREA)).toBeCloseTo(3, 1);
    expect(distanceOutside(at(-4, -3), AREA)).toBeCloseTo(5, 1);
  });
});

describe("robotAlerts", () => {
  it("is empty for a healthy robot", () => {
    expect(rules(input())).toEqual([]);
  });

  it("out of bounds: more than 2 m and more than sigma outside while running or starting", () => {
    expect(
      rules(input({ state: state({ position: { ...at(21.5, 7), fix: "rtk_fixed" } }) })),
    ).toEqual([]);
    expect(
      rules(input({ state: state({ position: { ...at(23, 7), fix: "rtk_fixed" } }) })),
    ).toEqual(["out_of_bounds"]);
    // A wide sigma widens the margin.
    expect(
      rules(
        input({
          state: state({ position: { ...at(23, 7), fix: "gps", sigma_m: 4 }, work: false }),
        }),
      ),
    ).toEqual([]);
    expect(
      rules(
        input({
          state: state({ mission_state: "starting", position: { ...at(23, 7), fix: "rtk_fixed" } }),
        }),
      ),
    ).toEqual(["out_of_bounds"]);
    // Paused, or on another order: not this rule.
    expect(
      rules(
        input({
          state: state({ mission_state: "charging", position: { ...at(30, 7), fix: "rtk_fixed" } }),
        }),
      ),
    ).toEqual([]);
    expect(
      rules(
        input({
          state: state({ order_id: "other", position: { ...at(30, 7), fix: "rtk_fixed" } }),
        }),
      ),
    ).toEqual([]);
  });

  it("error: any error code in the last state", () => {
    expect(rules(input({ state: state({ errors: ["stuck"] }) }))).toEqual(["error"]);
  });

  it("silent: an open mission and not heard for over 60 s, dated from last heard", () => {
    const a = robotAlerts(input({ seenAt: ago(240) }), NOW);
    expect(a).toEqual([{ rule: "silent", since: NOW - 240_000 }]);
    expect(rules(input({ seenAt: ago(240), mission: null }))).toEqual([]);
    expect(
      rules(input({ seenAt: ago(240), mission: { id: "m1", status: "done", area: AREA } })),
    ).toEqual([]);
  });

  it("battery: critical below 15 %, low below 25 %, only while running", () => {
    expect(rules(input({ state: state({ battery: { soc: 0.1, supervisor: "NORMAL" } }) }))).toEqual(
      ["battery_critical"],
    );
    expect(rules(input({ state: state({ battery: { soc: 0.2, supervisor: "NORMAL" } }) }))).toEqual(
      ["battery_low"],
    );
    expect(
      rules(
        input({
          state: state({
            mission_state: "charging",
            battery: { soc: 0.1, supervisor: "CHARGING" },
          }),
        }),
      ),
    ).toEqual([]);
  });

  it("self paused: paused and the latest pause/resume command (any age) is not a pause", () => {
    const paused = state({ mission_state: "paused", work: false });
    // No command at all: the robot stopped itself.
    expect(rules(input({ state: paused }))).toEqual(["self_paused"]);
    expect(rules(input({ state: paused, commands: [cmd("pause", 60)] }))).toEqual([]);
    // An old pause still counts: no time window.
    expect(rules(input({ state: paused, commands: [cmd("pause", 11 * 60)] }))).toEqual([]);
    // Resumed, then paused again without a command.
    expect(
      rules(input({ state: paused, commands: [cmd("pause", 30 * 60), cmd("resume", 60)] })),
    ).toEqual(["self_paused"]);
    // Other actions do not matter.
    expect(
      rules(
        input({ state: paused, commands: [cmd("pause", 30 * 60), cmd("abort", 60, "failed")] }),
      ),
    ).toEqual([]);
  });

  it("self paused: the planner's evening pause stays silent all night", () => {
    const paused = state({ mission_state: "paused", work: false });
    const evening = { ...cmd("pause", 0), requestedAt: "2026-12-03T18:00:00Z" };
    for (const hour of [18.5, 22, 2 + 24, 6 + 24]) {
      const at = Date.parse("2026-12-03T00:00:00Z") + hour * 3_600_000;
      const a = robotAlerts(
        input({ state: paused, commands: [evening], seenAt: new Date(at).toISOString() }),
        at,
      );
      expect(a.map((x) => x.rule)).not.toContain("self_paused");
    }
  });

  it("latestPauseOrResume picks the newest by request time", () => {
    expect(latestPauseOrResume([])).toBeNull();
    expect(latestPauseOrResume([cmd("resume", 5), cmd("pause", 60)])?.action).toBe("resume");
    expect(latestPauseOrResume([cmd("abort", 1), cmd("pause", 60)])?.action).toBe("pause");
  });

  it("command unreached: a command pending over 15 s", () => {
    const a = robotAlerts(input({ commands: [cmd("abort", 20, "pending")] }), NOW);
    expect(a).toEqual([{ rule: "command_unreached", since: NOW - 20_000 }]);
    expect(rules(input({ commands: [cmd("abort", 5, "pending")] }))).toEqual([]);
  });

  it("battery dropping: over 10 points in 10 minutes seen here, while running", () => {
    const history = [
      { at: NOW - 9 * 60_000, soc: 0.8 },
      { at: NOW, soc: 0.68 },
    ];
    expect(rules(input({ socHistory: history }))).toEqual(["battery_dropping"]);
    expect(rules(input({ socHistory: [history[0], { at: NOW, soc: 0.72 }] }))).toEqual([]);
    expect(
      rules(
        input({
          socHistory: [
            { at: NOW - 11 * 60_000, soc: 0.9 },
            { at: NOW, soc: 0.7 },
          ],
        }),
      ),
    ).toEqual([]);
  });

  it("position quality: working without rtk_fixed for over 30 s", () => {
    expect(rules(input({ notFixedSince: NOW - 31_000 }))).toEqual(["fix_quality"]);
    expect(rules(input({ notFixedSince: NOW - 10_000 }))).toEqual([]);
    expect(rules(input({ notFixedSince: NOW - 31_000, state: state({ work: false }) }))).toEqual(
      [],
    );
  });

  it("mission failed: the robot reports failed and the mission is still open", () => {
    expect(rules(input({ state: state({ mission_state: "failed", work: false }) }))).toEqual([
      "mission_failed",
    ]);
    expect(
      rules(
        input({
          state: state({ mission_state: "failed", work: false }),
          mission: { id: "m1", status: "failed", area: AREA },
        }),
      ),
    ).toEqual([]);
  });

  it("lists several rules heaviest first", () => {
    const s = state({ errors: ["e"], battery: { soc: 0.2, supervisor: "NORMAL" } });
    expect(rules(input({ state: s, seenAt: ago(120) }))).toEqual([
      "error",
      "silent",
      "battery_low",
    ]);
  });
});

describe("trackSoc, batteryDropping, nextFixOnset", () => {
  it("keeps 10 minutes of samples", () => {
    const h = trackSoc(
      [
        { at: NOW - 11 * 60_000, soc: 0.9 },
        { at: NOW - 60_000, soc: 0.8 },
      ],
      state(),
      NOW,
    );
    expect(h).toEqual([
      { at: NOW - 60_000, soc: 0.8 },
      { at: NOW, soc: 0.8 },
    ]);
    expect(trackSoc([], state({ battery: null }), NOW)).toEqual([]);
    expect(batteryDropping([{ at: NOW, soc: 0.5 }], NOW)).toBe(false);
  });

  it("starts, keeps and clears the onset", () => {
    const float = state({ position: { ...at(1, 1), fix: "rtk_float" } });
    expect(nextFixOnset(null, float, 5)).toBe(5);
    expect(nextFixOnset(5, float, 9)).toBe(5);
    expect(nextFixOnset(5, state(), 9)).toBeNull();
    expect(nextFixOnset(5, state({ ...float, work: false }), 9)).toBeNull();
    expect(nextFixOnset(null, state({ position: null }), 7)).toBe(7);
  });
});

describe("attentionList", () => {
  const robot = (id: string, name: string, over: Partial<FleetAlertInput>) =>
    input({ robotId: id, robotName: name, ...over });

  it("one row per robot, heaviest rule first, others as tags", () => {
    const { rows } = attentionList(
      [
        robot("r1", "A", {
          state: state({ errors: ["e"], battery: { soc: 0.2, supervisor: "N" } }),
        }),
      ],
      NOW,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].primary.rule).toBe("error");
    expect(rows[0].others.map((o) => o.rule)).toEqual(["battery_low"]);
  });

  it("orders critical before warning, the oldest first within a level", () => {
    const { rows } = attentionList(
      [
        robot("w", "W", { commands: [cmd("abort", 30, "pending")] }),
        robot("s1", "S1", { seenAt: ago(120) }),
        robot("s2", "S2", { seenAt: ago(600) }),
        robot("ok", "OK", {}),
      ],
      NOW,
    );
    expect(rows.map((r) => r.robotId)).toEqual(["s2", "s1", "w"]);
    expect(rows.map((r) => r.primary.level)).toEqual(["critical", "critical", "warning"]);
  });

  it("dates a rule without its own start from when it was first seen, and forgets it once cleared", () => {
    const err = robot("r1", "A", { state: state({ errors: ["e"] }) });
    const first = attentionList([err], NOW);
    expect(first.rows[0].primary.since).toBe(NOW);
    const later = attentionList(
      [err, robot("r2", "B", { state: state({ errors: ["e"] }) })],
      NOW + 5000,
      first.onsets,
    );
    expect(later.rows.map((r) => [r.robotId, r.primary.since])).toEqual([
      ["r1", NOW],
      ["r2", NOW + 5000],
    ]);
    const cleared = attentionList([robot("r1", "A", {})], NOW + 9000, later.onsets);
    expect(cleared.rows).toEqual([]);
    expect([...cleared.onsets.keys()]).toEqual([]);
  });
});
