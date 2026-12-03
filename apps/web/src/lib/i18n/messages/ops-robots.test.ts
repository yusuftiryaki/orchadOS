import { describe, expect, it } from "vitest";
import { opsRobotsText, robotCodeText } from "./ops-robots";

// The robot's short codes (docs/arayuzler.md "Robot görev protokolü", maraba
// robot_fleet_agent) reach ops in Turkish.
describe("robot codes", () => {
  it("every mission reason the agent and the protocol define has a Turkish text", () => {
    for (const code of [
      "busy",
      "robot_busy",
      "docked",
      "site_invalid",
      "reload_failed",
      "map_timeout",
      "start_refused",
      "invalid_order",
      "agent_restarted",
      "cancelled",
      "local_abort",
      "ops_closed",
    ]) {
      const text = robotCodeText("mission", code);
      expect(text, code).not.toBe(code);
      expect(text, code).not.toMatch(/[a-z]+_[a-z]+/);
    }
  });

  it("every command message has a Turkish text", () => {
    for (const code of ["not_current_order", "order_closed", "agent_restarted"]) {
      expect(robotCodeText("command", code), code).not.toBe(code);
    }
  });

  it("agent_restarted reads differently for a mission and a command", () => {
    expect(robotCodeText("mission", "agent_restarted")).toContain("görevi yeniden gönderin");
    expect(robotCodeText("command", "agent_restarted")).toBe(
      "Robot yeniden başladı; komutu yeniden gönderin.",
    );
  });

  it("docked: the robot starts only off the dock", () => {
    expect(robotCodeText("mission", "docked")).toBe(
      "Robot istasyonda; görev ancak istasyondan çıkmışken başlar.",
    );
  });

  it("an unknown code, free text or an inherited key stays as it is", () => {
    expect(robotCodeText("mission", "brand_new_code")).toBe("brand_new_code");
    expect(robotCodeText("command", "mission_runner did not answer")).toBe(
      "mission_runner did not answer",
    );
    expect(robotCodeText("mission", "toString")).toBe("toString");
  });

  it("deactivating a busy robot has its own message, naming the last resort", () => {
    expect(opsRobotsText.errors.robot_busy).toContain("açık bir görevi var");
    expect(opsRobotsText.errors.robot_busy).toContain("Görevi robotsuz kapat");
  });
});
