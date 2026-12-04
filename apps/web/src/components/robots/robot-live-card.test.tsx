import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { RobotState } from "@/lib/robots/protocol";
import { isStale, type MissionCommand, type RequestMission } from "@/lib/robots/data";
import { RobotLiveCard, awaitsServer, newerState, unreachedCommand } from "./robot-live-card";
import { nextHeard } from "./use-robot-channel";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
// The server actions module is "use server"; the card only passes them on.
vi.mock("@/app/operasyon/hizmet/actions", () => ({
  robotCommandAction: async () => ({}),
  robotCloseMissionAction: async () => ({}),
}));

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

  it("the camera block follows the robot's state.camera", () => {
    const withCamera = (camera: RobotState["camera"]) =>
      renderToStaticMarkup(
        <RobotLiveCard
          mission={MISSION}
          initialState={{ ...state("running"), camera }}
          initialTrack={[]}
          commands={[]}
        />,
      );
    const actions = (html: string) =>
      [...html.matchAll(/data-camera-action="([a-z0-9]+)"/g)].map((m) => m[1]);
    expect(actions(withCamera({ front: true, live: false, pano360: false }))).toEqual(["front"]);
    expect(actions(withCamera({ front: true, live: true, pano360: true }))).toEqual([
      "front",
      "pano360",
      "live",
    ]);
    // An older agent sends no camera: no block at all.
    expect(render("running", "running")).not.toContain('data-testid="robot-camera"');
    expect(withCamera({ front: false, live: false, pano360: false })).not.toContain(
      'data-testid="robot-camera"',
    );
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

describe("robot codes in Turkish", () => {
  it("the mission's reason and a failed command's message are shown in Turkish", () => {
    const html = renderToStaticMarkup(
      <RobotLiveCard
        mission={{ ...MISSION, status: "rejected", reason: "site_invalid" }}
        initialState={null}
        initialTrack={[]}
        commands={[
          {
            id: "c1",
            action: "pause",
            status: "failed",
            requestedAt: "2026-12-02T08:00:00Z",
            message: "order_closed",
          },
        ]}
      />,
    );
    expect(html).toContain("Robot saha dosyasını geçersiz buldu");
    expect(html).not.toContain("site_invalid");
    expect(html).toContain("Görev kapandığı için komut robota gitmedi.");
    expect(html).not.toContain("order_closed");
  });

  it("an unknown code or the robot's free text stays as it is", () => {
    const html = renderToStaticMarkup(
      <RobotLiveCard
        mission={{ ...MISSION, status: "failed", reason: "mission_runner is not running" }}
        initialState={null}
        initialTrack={[]}
        commands={[]}
      />,
    );
    expect(html).toContain("mission_runner is not running");
  });
});

describe("close without the robot", () => {
  it("an open mission offers it, behind a dialog that says the robot is not stopped", () => {
    const html = render("running", "running");
    expect(html).toContain('data-testid="robot-close-open"');
    expect(html).toContain("Görevi robotsuz kapat");
    // The dialog's text (closed until the button opens it).
    expect(html).toContain("yalnız görev kaydını kapatır");
    expect(html).toContain("robot durdurulmaz");
    expect(html).toContain("Robot çalışıyorsa sahada");
    expect(html).toMatch(new RegExp(`name="mission_id" value="${MISSION.id}"`));
    expect(html).toContain('data-testid="robot-close-confirm"');
  });

  it("a dispatched mission the robot never fetched offers it too", () => {
    expect(render("idle", "dispatched")).toContain('data-testid="robot-close-open"');
  });

  it("a closed mission does not", () => {
    expect(render("done", "done")).not.toContain("robot-close-open");
    expect(render("aborted", "aborted")).not.toContain("robot-close-open");
  });

  it("the reason ops_closed reads in Turkish", () => {
    const html = renderToStaticMarkup(
      <RobotLiveCard
        mission={{ ...MISSION, status: "aborted", reason: "ops_closed" }}
        initialState={null}
        initialTrack={[]}
        commands={[]}
      />,
    );
    expect(html).toContain("operasyon tarafından robotsuz kapatıldı");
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

  it("the live state wins when its seq is higher, seen when the browser received it", () => {
    const live = at(50, "2026-12-02T08:10:05Z");
    expect(
      newerState(live, at(42, "2026-12-02T08:10:00Z"), SERVER_SEEN, "2026-12-02T08:10:06Z"),
    ).toEqual({ state: live, seenAt: "2026-12-02T08:10:06Z" });
  });

  it("a robot clock far behind does not make a fresh live state stale", () => {
    // The robot's ts is 10 minutes old; the browser got the message just now.
    const live = at(50, "2026-12-02T08:00:00Z");
    const now = new Date("2026-12-02T08:10:10Z");
    const { seenAt } = newerState(live, null, null, "2026-12-02T08:10:06Z");
    expect(seenAt).toBe("2026-12-02T08:10:06Z");
    expect(isStale(seenAt, now)).toBe(false);
    expect(isStale(live.ts, now)).toBe(true);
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
    expect(newerState(live, null, null, "2026-12-02T08:10:07Z")).toEqual({
      state: live,
      seenAt: "2026-12-02T08:10:07Z",
    });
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

describe("live state receipt", () => {
  const at = (seq: number, ts: string): RobotState => ({ ...state("running"), seq, ts });
  const ROBOT = MISSION.robotId;

  it("keeps the browser's receipt time with a newer state", () => {
    const first = nextHeard(null, ROBOT, at(1, "2026-12-02T07:00:00Z"), "2026-12-02T08:00:01Z");
    expect(first).toEqual({
      robotId: ROBOT,
      state: at(1, "2026-12-02T07:00:00Z"),
      receivedAt: "2026-12-02T08:00:01Z",
    });
    const second = nextHeard(first, ROBOT, at(2, "2026-12-02T07:00:01Z"), "2026-12-02T08:00:02Z");
    expect(second?.receivedAt).toBe("2026-12-02T08:00:02Z");
  });

  it("an older or repeated seq keeps the earlier state and its receipt", () => {
    const kept = nextHeard(null, ROBOT, at(5, "2026-12-02T07:00:00Z"), "2026-12-02T08:00:01Z");
    expect(nextHeard(kept, ROBOT, at(5, "2026-12-02T07:00:09Z"), "2026-12-02T08:00:09Z")).toBe(
      kept,
    );
    expect(nextHeard(kept, ROBOT, at(4, "2026-12-02T07:00:09Z"), "2026-12-02T08:00:09Z")).toBe(
      kept,
    );
  });

  it("another robot's state starts over", () => {
    const kept = nextHeard(null, ROBOT, at(5, "2026-12-02T07:00:00Z"), "2026-12-02T08:00:01Z");
    const other = nextHeard(kept, "other", at(1, "2026-12-02T07:00:00Z"), "2026-12-02T08:00:02Z");
    expect(other).toMatchObject({ robotId: "other", receivedAt: "2026-12-02T08:00:02Z" });
  });
});
