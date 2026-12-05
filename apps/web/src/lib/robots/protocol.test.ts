import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  parseCameraRequest,
  parseCameraResult,
  parseInstantAction,
  parseSnapshot,
  parseVideoSignal,
  parseMission,
  parseOrderResultDetail,
  parseRobotOrder,
  parseRobotState,
  distanceM,
  ORDER_SITE_MAX_SPREAD_M,
  ROUTE_MAX_STEP_M,
  progressPercent,
  type RobotState,
} from "./protocol";

const V1_DIR = path.resolve(__dirname, "../../../../../docs/robot-protocol/v1");

function vector(kind: "valid" | "invalid", name: string): unknown {
  return JSON.parse(readFileSync(path.join(V1_DIR, "vectors", kind, name), "utf8"));
}

function listFiles(dir: string, base = dir): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = path.join(dir, entry);
    return statSync(full).isDirectory() ? listFiles(full, base) : [path.relative(base, full)];
  });
}

describe("robot protocol v1", () => {
  it("parses every valid state vector", () => {
    const names = readdirSync(path.join(V1_DIR, "vectors/valid")).filter((n) =>
      /^state\..*\.json$/.test(n),
    );
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) {
      const raw = vector("valid", name) as { seq: number; mission_state: string };
      const parsed = parseRobotState(raw);
      expect(parsed, name).not.toBeNull();
      expect(parsed!.seq).toBe(raw.seq);
      expect(parsed!.mission_state).toBe(raw.mission_state);
    }
  });

  it("rejects invalid state vectors", () => {
    expect(parseRobotState(vector("invalid", "state.unknown_mission_state.json"))).toBeNull();
    expect(parseRobotState(vector("invalid", "state.missing_seq.json"))).toBeNull();
    expect(parseRobotState(null)).toBeNull();
    expect(parseRobotState("x")).toBeNull();
  });

  it("drops unknown fields", () => {
    const raw = { ...(vector("valid", "state.running.json") as object), extra: 1 };
    const parsed = parseRobotState(raw) as unknown as Record<string, unknown>;
    expect(parsed).not.toBeNull();
    expect("extra" in parsed).toBe(false);
  });

  it("accepts null position, heading and battery", () => {
    const raw = {
      ...(vector("valid", "state.running.json") as object),
      position: null,
      heading_deg: null,
      battery: null,
      order_id: null,
    };
    const parsed = parseRobotState(raw);
    expect(parsed).not.toBeNull();
    expect(parsed!.position).toBeNull();
    expect(parsed!.order_id).toBeNull();
  });

  it("parses a valid instant action and rejects an unknown one", () => {
    expect(parseInstantAction(vector("valid", "instant_action.pause.json"))?.action).toBe("pause");
    expect(parseInstantAction(vector("invalid", "instant_action.unknown_action.json"))).toBeNull();
  });

  it("reads the optional reason of the planner's pause and resume", () => {
    expect(
      parseInstantAction(vector("valid", "instant_action.pause.json"))?.reason,
    ).toBeUndefined();
    expect(parseInstantAction(vector("valid", "instant_action.pause_evening.json"))).toMatchObject({
      action: "pause",
      reason: "planner_evening",
    });
    expect(parseInstantAction(vector("valid", "instant_action.resume_morning.json"))).toMatchObject(
      {
        action: "resume",
        reason: "planner_morning",
      },
    );
  });

  it("computes progress percent", () => {
    const base = parseRobotState(vector("valid", "state.running.json")) as RobotState;
    expect(progressPercent({ ...base, progress: { index: 5, total: 20, lap: 1 } })).toBe(25);
    expect(progressPercent({ ...base, progress: { index: 0, total: 0, lap: 0 } })).toBeNull();
  });

  it("SHA256SUMS matches files", () => {
    const lines = readFileSync(path.join(V1_DIR, "SHA256SUMS"), "utf8").trim().split("\n");
    const listed = new Map(
      lines.map((l) => {
        const [hash, file] = l.split(/\s+/);
        return [file.replace(/^\.\//, ""), hash];
      }),
    );
    const actual = listFiles(V1_DIR).filter((f) => f !== "SHA256SUMS");
    expect([...listed.keys()].sort()).toEqual(actual.sort());
    for (const [file, hash] of listed) {
      const digest = createHash("sha256")
        .update(readFileSync(path.join(V1_DIR, file)))
        .digest("hex");
      expect(digest, file).toBe(hash);
    }
  });
});

describe("robot protocol v1: mission types (multi-service)", () => {
  const order = (name: string) => vector("valid", name) as { mission: unknown };
  it("parses the coverage, spraying, per_tree and rental orders", () => {
    expect(parseMission(order("order.json").mission)).toMatchObject({
      type: "coverage",
      spray: null,
    });
    expect(parseMission(order("order.coverage_spraying.json").mission)).toMatchObject({
      type: "coverage",
      spray: { registration_no: "RX-1234", tanks: 2, refill_at: { lat: 37.0599, lon: 37.3799 } },
    });
    expect(parseMission(order("order.per_tree.json").mission)).toMatchObject({
      type: "per_tree",
      radius_m: 0.8,
      depth_cm: 12,
    });
    expect(parseMission(order("order.rental.json").mission)).toMatchObject({
      type: "rental",
      remote_control: true,
      warn_before_end_min: 15,
    });
  });

  it("rejects an unknown mission type (the agent answers unsupported_mission)", () => {
    const bad = vector("invalid", "order.unknown_mission_type.json") as { mission: unknown };
    expect(parseMission(bad.mission)).toBeNull();
    const ack = vector("valid", "order_ack.unsupported_mission.json") as { reason: string };
    expect(ack.reason).toBe("unsupported_mission");
  });

  it("parses each type's result and rejects a bad one", () => {
    const result = (name: string, kind: "valid" | "invalid" = "valid") =>
      (vector(kind, name) as { result: unknown }).result;
    expect(parseOrderResultDetail("per_tree", result("order_result.per_tree.json"))).toMatchObject({
      trees: [{ done: true }, { done: false, reason: "obstacle" }, { done: true }],
    });
    expect(parseOrderResultDetail("rental", result("order_result.rental.json"))).toEqual({
      type: "rental",
      remote_min: 150,
      distance_m: 2300,
      stops: 4,
    });
    expect(
      parseOrderResultDetail("coverage", result("order_result.coverage_spraying.json")),
    ).toEqual({ type: "coverage", applied_mix_l: 118, refills: 1 });
    expect(
      parseOrderResultDetail("per_tree", result("order_result.per_tree_bad_tree.json", "invalid")),
    ).toBeNull();
    expect(parseOrderResultDetail("rental", { remote_min: -1 })).toBeNull();
  });

  describe("camera (additive)", () => {
    it("reads state.camera and keeps a state without it", () => {
      expect(parseRobotState(vector("valid", "state.camera.json"))!.camera).toEqual({
        front: true,
        live: true,
        pano360: false,
      });
      expect("camera" in parseRobotState(vector("valid", "state.running.json"))!).toBe(false);
    });

    it("treats a malformed camera as none, not as a bad state", () => {
      const raw = { ...(vector("valid", "state.camera.json") as object), camera: { front: 1 } };
      const parsed = parseRobotState(raw);
      expect(parsed).not.toBeNull();
      expect(parsed!.camera).toBeUndefined();
    });

    it("parses the valid camera vectors", () => {
      expect(parseCameraRequest(vector("valid", "camera_request.front.json"))!.kind).toBe("front");
      expect(parseCameraRequest(vector("valid", "camera_request.pano360.json"))!.kind).toBe(
        "pano360",
      );
      for (const name of [
        "snapshot.requested.json",
        "snapshot.self_paused.json",
        "snapshot.pano360.json",
      ]) {
        expect(parseSnapshot(vector("valid", name)), name).not.toBeNull();
      }
      expect(parseCameraResult(vector("valid", "camera_result.busy.json"))!.message).toBe(
        "camera_busy",
      );
      for (const type of ["offer", "answer", "ice", "bye"]) {
        expect(parseVideoSignal(vector("valid", `video_signal.${type}.json`))!.type).toBe(type);
      }
      const fetched = vector("valid", "fetch.camera_requests.json") as {
        camera_requests: unknown[];
      };
      expect(fetched.camera_requests.map(parseCameraRequest).every(Boolean)).toBe(true);
    });

    it("rejects the invalid camera vectors", () => {
      expect(parseCameraRequest(vector("invalid", "camera_request.unknown_kind.json"))).toBeNull();
      expect(parseSnapshot(vector("invalid", "snapshot.bad_sha256.json"))).toBeNull();
      expect(
        parseSnapshot(vector("invalid", "snapshot.requested_without_request.json")),
      ).toBeNull();
      expect(parseCameraResult(vector("invalid", "camera_result.ok_true.json"))).toBeNull();
      expect(parseVideoSignal(vector("invalid", "video_signal.unknown_type.json"))).toBeNull();
      expect(
        parseVideoSignal(vector("invalid", "video_signal.answer_without_sdp.json")),
      ).toBeNull();
    });

    it("caps the snapshot size by kind", () => {
      const front = vector("valid", "snapshot.requested.json") as Record<string, unknown>;
      expect(parseSnapshot({ ...front, bytes: 512 * 1024 })).not.toBeNull();
      expect(parseSnapshot({ ...front, bytes: 512 * 1024 + 1 })).toBeNull();
      const pano = vector("valid", "snapshot.pano360.json") as Record<string, unknown>;
      expect(parseSnapshot({ ...pano, bytes: 4 * 1024 * 1024 + 1 })).toBeNull();
    });
  });
});

describe("robot protocol v1: station network (transit, order.dock, state.dock)", () => {
  const raw = (name: string, kind: "valid" | "invalid" = "valid") =>
    vector(kind, name) as Record<string, unknown>;

  it("parses every valid order vector, old and new", () => {
    const names = readdirSync(path.join(V1_DIR, "vectors/valid")).filter((n) =>
      /^order(\..*)?\.json$/.test(n),
    );
    expect(names).toEqual(
      expect.arrayContaining([
        "order.json",
        "order.transit.json",
        "order.transit_no_dock.json",
        "order.transit_from_area.json",
        "order.coverage_dock.json",
      ]),
    );
    for (const name of names) expect(parseRobotOrder(raw(name)), name).not.toBeNull();
  });

  it("reads the transit missions", () => {
    expect(parseRobotOrder(raw("order.transit.json"))).toMatchObject({
      mission: { type: "transit", route: "E-7c000001", area: null, dock: true, max_offset_m: 3 },
      dock: { station: "ST-5b000002", route: "E-7c000001" },
    });
    expect(parseRobotOrder(raw("order.transit_no_dock.json"))).toMatchObject({
      mission: { type: "transit", route: "E-7c000002", dock: false },
      dock: null,
    });
    expect(parseRobotOrder(raw("order.transit_from_area.json"))).toMatchObject({
      mission: { type: "transit", route: "E-7c000003", area: "H-2026-900001", dock: true },
      dock: { station: "ST-5a000001" },
    });
  });

  it("reads order.dock and the site's station and route on a work order", () => {
    const order = parseRobotOrder(raw("order.coverage_dock.json"))!;
    expect(order.mission).toMatchObject({ type: "coverage", area: "H-2026-900001" });
    expect(order.dock).toEqual({ station: "ST-5a000001", route: "E-7c000003" });
    expect(order.site.stations).toEqual([
      { name: "ST-5a000001", lat: 37.059, lon: 37.374, heading_deg: 90 },
    ]);
    // An order without order.dock keeps today's behaviour (the robot's own dock).
    expect(parseRobotOrder(raw("order.json"))!.dock).toBeNull();
  });

  it("keeps the server's route rules in the vectors (<= 5 m steps, < 4.5 km site)", () => {
    for (const name of [
      "order.transit.json",
      "order.transit_no_dock.json",
      "order.transit_from_area.json",
      "order.coverage_dock.json",
    ]) {
      const order = parseRobotOrder(raw(name))!;
      for (const route of order.site.routes) {
        for (let i = 1; i < route.points.length; i++) {
          expect(distanceM(route.points[i - 1], route.points[i]), name).toBeLessThanOrEqual(
            ROUTE_MAX_STEP_M + 1e-6,
          );
        }
        const first = route.points[0];
        for (const p of route.points)
          expect(distanceM(first, p)).toBeLessThan(ORDER_SITE_MAX_SPREAD_M);
      }
    }
  });

  it("rejects a mission or order.dock naming what the site lacks", () => {
    expect(parseRobotOrder(raw("order.transit_unknown_route.json", "invalid"))).toBeNull();
    expect(parseRobotOrder(raw("order.dock_unknown_station.json", "invalid"))).toBeNull();
    const transit = raw("order.transit.json");
    // A docking transit needs order.dock.
    expect(parseRobotOrder({ ...transit, dock: undefined })).toBeNull();
    // The area of a transit, when given, is one of the site's areas.
    expect(
      parseRobotOrder({
        ...transit,
        mission: { ...(transit.mission as object), area: "H-2026-999999" },
      }),
    ).toBeNull();
    // order.dock's route must exist too.
    expect(
      parseRobotOrder({ ...transit, dock: { station: "ST-5b000002", route: "E-nope" } }),
    ).toBeNull();
    // max_offset_m within the robot's 0.5-50 m, dock a boolean (else the robot
    // would refuse to start: the order is invalid here).
    const params = (p: Record<string, unknown>) => ({
      ...transit,
      dock: undefined,
      mission: { type: "transit", route: "E-7c000001", params: p },
    });
    for (const bad of [
      { max_offset_m: 0 },
      { max_offset_m: 0.3 },
      { max_offset_m: 60 },
      { max_offset_m: "3" },
      { dock: "yes" },
      { dock: 1 },
    ])
      expect(parseRobotOrder(params(bad)), JSON.stringify(bad)).toBeNull();
    for (const good of [{ max_offset_m: 0.5 }, { max_offset_m: 50 }, { dock: false }])
      expect(parseRobotOrder(params(good)), JSON.stringify(good)).not.toBeNull();
    // A null area is no area (the robot agrees).
    expect(
      parseRobotOrder({
        ...transit,
        mission: { ...(transit.mission as object), area: null },
      })?.mission,
    ).toMatchObject({ type: "transit", area: null });
    // The old invalid order vectors stay invalid.
    expect(parseRobotOrder(raw("order.wrong_schema.json", "invalid"))).toBeNull();
    expect(parseRobotOrder(raw("order.unknown_mission_type.json", "invalid"))).toBeNull();
  });

  it("reads state.dock and state.transit, and keeps states without them", () => {
    const docked = parseRobotState(raw("state.docked_at.json"))!;
    expect(docked.dock).toBe("ST-5b000002");
    expect(docked.transit).toBe(true);
    expect(docked.mission_state).toBe("idle");
    const old = parseRobotState(raw("state.running.json"))!;
    expect("dock" in old).toBe(false);
    expect("transit" in old).toBe(false);
    // Not docked: null is kept (the server keeps the last known station).
    expect(parseRobotState({ ...raw("state.docked_at.json"), dock: null })!.dock).toBeNull();
    // Malformed: left out, the state still parses.
    const bad = parseRobotState({ ...raw("state.docked_at.json"), dock: 7, transit: "yes" });
    expect(bad).not.toBeNull();
    expect("dock" in bad!).toBe(false);
    expect("transit" in bad!).toBe(false);
  });

  it("carries the transit codes", () => {
    expect(raw("order_ack.transit_far.json")).toMatchObject({
      accepted: false,
      reason: "transit_far",
    });
    expect(raw("order_result.off_route.json")).toMatchObject({
      outcome: "failed",
      message: "off_route",
    });
    expect(parseOrderResultDetail("transit", {})).toEqual({ type: "transit" });
  });
});
