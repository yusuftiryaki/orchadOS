import type { MissionCommand } from "./data";

// A command the robot has not answered within this time has not reached it.
export const COMMAND_TIMEOUT_MS = 15_000;

// The latest command still pending after COMMAND_TIMEOUT_MS, or null (also
// before the clock is known, on the server).
export function unreachedCommand(
  commands: readonly MissionCommand[],
  now: number | null,
): MissionCommand | null {
  if (now == null) return null;
  for (let i = commands.length - 1; i >= 0; i--) {
    const c = commands[i];
    if (c.status !== "pending") continue;
    if (now - Date.parse(c.requestedAt) > COMMAND_TIMEOUT_MS) return c;
  }
  return null;
}
