import type { MissionState } from "@/lib/robots/protocol";
import type { Client } from "@/lib/supabase/types";

// Reads of the ops robots page: robot + model + last state, as the signed-in
// ops user (row level security: ops and field staff of the org).

export interface RobotRow {
  id: string;
  name: string;
  modelName: string;
  active: boolean;
  lastSeenAt: string | null;
  missionState: MissionState | null;
  missionId: string | null;
}

// No state for this long means the robot is not connected.
export const STALE_AFTER_MS = 60_000;

export function isStale(lastSeenAt: string | null, now: Date): boolean {
  if (!lastSeenAt) return true;
  return now.getTime() - new Date(lastSeenAt).getTime() > STALE_AFTER_MS;
}

export async function listRobots(supabase: Client): Promise<RobotRow[]> {
  const [robots, states, models] = await Promise.all([
    supabase.from("robot").select("id, name, active, robot_model_id").order("name"),
    supabase.from("robot_state").select("robot_id, mission_id, mission_state, received_at"),
    supabase.from("robot_model").select("id, name"),
  ]);
  if (robots.error) throw robots.error;
  if (states.error) throw states.error;
  if (models.error) throw models.error;
  const stateOf = new Map(states.data.map((s) => [s.robot_id, s]));
  const modelName = new Map(models.data.map((m) => [m.id, m.name]));
  return robots.data.map((r) => {
    const s = stateOf.get(r.id);
    return {
      id: r.id,
      name: r.name,
      modelName: modelName.get(r.robot_model_id) ?? "",
      active: r.active,
      lastSeenAt: s?.received_at ?? null,
      missionState: (s?.mission_state as MissionState | undefined) ?? null,
      missionId: s?.mission_id ?? null,
    };
  });
}

// Active robot models for the registration form.
export async function listRobotModels(supabase: Client): Promise<{ id: string; name: string }[]> {
  const { data, error } = await supabase
    .from("robot_model")
    .select("id, name")
    .eq("active", true)
    .order("name");
  if (error) throw error;
  return data;
}
