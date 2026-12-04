import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseInstantAction, parseRobotState, progressPercent, type RobotState } from "./protocol";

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
