import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { RobotState } from "@/lib/robots/protocol";
import type { MissionCommand, RequestMission } from "@/lib/robots/data";
import { RobotLiveCard, awaitsServer, newerState, unreachedCommand } from "./robot-live-card";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
// The server actions module is "use server"; the card only passes them on.
vi.mock("@/app/operasyon/hizmet/actions", () => ({ robotCommandAction: async () => ({}) }));

const MISSION: RequestMission = {
  id: "22222222-2222-4222-8222-222222222222",
  status: "running",
  robotId: "11111111-1111-4111-8111-111111111111",
  robotName: "MARABA-01",
  site: {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: { kind: "area", name: "H-2026-900001" },
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [37.38, 37.06],
              [37.3802, 37.06],
              [37.3802, 37.0601],
              [37.38, 37.06],
            ],
          ],
        },
      },
    ],
  },
  dispatchedAt: "2026-12-02T08:00:00Z",
  finishedAt: null,
  reason: null,
};

const state = (mission_state: RobotState["mission_state"]): RobotState => ({
  schema: "orchados.robot/1",
  robot_id: MISSION.robotId,
  ts: "2026-12-02T08:05:00Z",
  order_id: MISSION.id,
  seq: 42,
  mission_state,
  progress: { index: 5, total: 20, lap: 1 },
  work: true,
  position: { lat: 37.06005, lon: 37.3801, fix: "rtk_fixed" },
  heading_deg: 90,
  battery: { soc: 0.8, supervisor: "ok" },
  skipped: 0,
  errors: [],
});

function render(
  mission_state: RobotState["mission_state"],
  status: RequestMission["status"],
  commands: MissionCommand[] = [],
) {
  return renderToStaticMarkup(
    <RobotLiveCard
      mission={{ ...MISSION, status }}
      initialState={state(mission_state)}
      initialTrack={[]}
      commands={commands}
    />,
  );
}

const buttons = (html: string) =>
  [...html.matchAll(/data-robot-command="([a-z]+)"/g)].map((m) => m[1]).sort();

describe("robot live card", () => {
  it("paused: resume and abort, no pause", () => {
    expect(buttons(render("paused", "paused"))).toEqual(["abort", "resume"]);
    expect(render("paused", "paused")).toContain("Sürdür");
  });

  it("running (or charging): pause and abort, no resume", () => {
    expect(buttons(render("running", "running"))).toEqual(["abort", "pause"]);
    expect(render("running", "running")).toContain("Duraklat");
    expect(buttons(render("charging", "running"))).toEqual(["abort", "pause"]);
  });

  it("done: no command buttons", () => {
    expect(buttons(render("done", "done"))).toEqual([]);
    // A final state ends the commands even before the mission row closes.
    expect(buttons(render("done", "running"))).toEqual([]);
  });

  it("shows the state, progress, battery and the robot", () => {
    const html = render("running", "running");
    // Turkish puts the sign first (%25), as the rest of the site.
    expect(html).toContain("%25");
    expect(html).toContain("Çalışıyor");
    expect(html).toContain("%80");
    expect(html).toContain("MARABA-01");
    expect(html).toContain('data-testid="robot-mission-map"');
  });

  it("without a state: the mission status, no progress", () => {
    const html = renderToStaticMarkup(
      <RobotLiveCard
        mission={{ ...MISSION, status: "dispatched" }}
        initialState={null}
        initialTrack={[]}
        commands={[]}
      />,
    );
    expect(html).toContain("Gönderildi");
    expect(html).not.toContain("%25");
    expect(buttons(html)).toEqual(["abort"]);
  });
});

describe("unreached command", () => {
  const cmd = (status: MissionCommand["status"], requestedAt: string): MissionCommand => ({
    id: "c1",
    action: "pause",
    status,
    requestedAt,
    message: null,
  });
  const now = Date.parse("2026-12-02T08:00:20Z");

  it("a command pending for more than 15 s has not reached the robot", () => {
    expect(unreachedCommand([cmd("pending", "2026-12-02T08:00:00Z")], now)?.id).toBe("c1");
    expect(unreachedCommand([cmd("pending", "2026-12-02T08:00:10Z")], now)).toBeNull();
    expect(unreachedCommand([cmd("ok", "2026-12-02T08:00:00Z")], now)).toBeNull();
    expect(unreachedCommand([cmd("pending", "2026-12-02T08:00:00Z")], null)).toBeNull();
  });
});

describe("newer state", () => {
  const at = (seq: number, ts: string): RobotState => ({ ...state("running"), seq, ts });
  const SERVER_SEEN = "2026-12-02T08:10:01Z";

  it("the live state wins when its seq is higher, with its own ts", () => {
    const live = at(50, "2026-12-02T08:10:05Z");
    expect(newerState(live, at(42, "2026-12-02T08:10:00Z"), SERVER_SEEN)).toEqual({
      state: live,
      seenAt: "2026-12-02T08:10:05Z",
    });
  });

  it("the server's state wins when newer (Realtime stopped, the refresh brought it)", () => {
    const server = at(60, "2026-12-02T08:10:00Z");
    expect(newerState(at(50, "2026-12-02T08:09:00Z"), server, SERVER_SEEN)).toEqual({
      state: server,
      seenAt: SERVER_SEEN,
    });
    // Equal seq: the same message; the server's receipt is kept.
    expect(newerState(at(60, "2026-12-02T08:10:00Z"), server, SERVER_SEEN).seenAt).toBe(
      SERVER_SEEN,
    );
  });

  it("without a live state, the server's; without a server state, the live one", () => {
    const server = at(42, "2026-12-02T08:10:00Z");
    expect(newerState(null, server, SERVER_SEEN)).toEqual({ state: server, seenAt: SERVER_SEEN });
    const live = at(1, "2026-12-02T08:10:05Z");
    expect(newerState(live, null, null)).toEqual({ state: live, seenAt: live.ts });
    expect(newerState(null, null, null)).toEqual({ state: null, seenAt: null });
  });
});

describe("awaits server", () => {
  it("the robot reported a final state but the mission row is still open: read again", () => {
    expect(awaitsServer("running", state("done"))).toBe(true);
    expect(awaitsServer("paused", state("aborted"))).toBe(true);
  });

  it("not while the robot works, nor once the mission row is closed", () => {
    expect(awaitsServer("running", state("running"))).toBe(false);
    expect(awaitsServer("running", null)).toBe(false);
    expect(awaitsServer("done", state("done"))).toBe(false);
  });
});
