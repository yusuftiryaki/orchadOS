import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { headingFocus, ReplayBar, ReplayPanel } from "@/components/replay/replay-bar";
import { replayText as T } from "@/lib/i18n/messages/replay";
import { replayFrame } from "@/lib/replay/frame";
import { buildTimeline, type HourlyRow } from "@/lib/replay/timeline";
import { replayLook, type ReplayLook } from "@/lib/world/replay-3d";
import { replayLink, weedShown, WorldReplay } from "./world-replay";

// The replay in the 3D world (İP24 Faz 2): the frame -> scene link and the
// bar's world copy. Synthetic hours; no DOM, no WebGL (the scene is a fake
// that records setReplay; the browser test drives the real one).

const utc = (iso: string) => Date.parse(iso);
const RANGE = { from: utc("2026-03-20T00:00:00Z"), to: utc("2026-03-20T03:00:00Z") };
const PLACE = { lat: 37.06, lon: 37.38 };
const noop = () => {};
const escape = (text: string) => text.replaceAll("'", "&#x27;");

function rows(): HourlyRow[] {
  return [0, 1, 2, 3].map((h) => ({
    hour_utc: new Date(RANGE.from + h * 3_600_000).toISOString(),
    t_c: -2.5 + h,
    dewpoint_c: -4,
    precip_mm: h === 2 ? 12 : 0,
    wind_u_ms: 3,
    wind_v_ms: 4,
    status: "final",
    source: "synthetic",
    dataset: "x",
  }));
}

function fakeScene() {
  const calls: (ReplayLook | null)[] = [];
  return { calls, setReplay: (look: ReplayLook | null) => calls.push(look) };
}

describe("replayLink", () => {
  it("hands the scene each hour's look while open and null when closed", () => {
    const scene = fakeScene();
    const onFrame = replayLink(() => scene, false);
    const t = buildTimeline(rows(), RANGE);
    const first = replayFrame(t, 0, PLACE);
    const rainy = replayFrame(t, 2, PLACE);
    onFrame(first);
    onFrame(rainy);
    onFrame(null);
    expect(scene.calls).toHaveLength(3);
    expect(scene.calls[0]).toEqual(replayLook(first, false));
    expect(scene.calls[1]!.rain.count).toBeGreaterThan(0);
    expect(scene.calls[1]!.sway).toBe(true);
    // Closing: the scene restores itself.
    expect(scene.calls[2]).toBeNull();
  });

  it("keeps rain and sway still with reduced motion", () => {
    const scene = fakeScene();
    const t = buildTimeline(rows(), RANGE);
    replayLink(() => scene, true)(replayFrame(t, 2, PLACE));
    expect(scene.calls[0]!.rain.count).toBe(0);
    expect(scene.calls[0]!.sway).toBe(false);
    expect(scene.calls[0]!.animate).toBe(false);
  });

  it("does nothing without a scene", () => {
    const t = buildTimeline(rows(), RANGE);
    expect(() => replayLink(() => null, false)(replayFrame(t, 0, PLACE))).not.toThrow();
  });
});

describe("WorldReplay", () => {
  it("docks the open bar with the world's copy and no open button of its own", () => {
    const html = renderToStaticMarkup(
      <WorldReplay
        parcelId="p"
        place={PLACE}
        audience="owner"
        target={() => null}
        onClose={noop}
      />,
    );
    expect(html).toContain('data-testid="world-replay"');
    expect(html).toContain('data-testid="replay-bar"');
    expect(html).toContain('data-testid="replay-close"');
    expect(html).toContain(escape(T.world.intro.owner));
    expect(html).not.toContain('data-testid="replay-open"');
  });

  it("is nothing while a controlled bar is closed", () => {
    const html = renderToStaticMarkup(
      <ReplayBar parcelId="p" place={PLACE} onFrame={noop} audience="staff" open={false} />,
    );
    expect(html).toBe("");
  });
});

describe("focus and the weed layer", () => {
  it("scrolls the heading into view under a map, never in the world", () => {
    expect(headingFocus(false)).toEqual({ preventScroll: false });
    expect(headingFocus(true)).toEqual({ preventScroll: true });
  });

  it("hides the weed estimate while the replay is open and brings it back after", () => {
    expect(weedShown(true, false)).toBe(true);
    expect(weedShown(true, true)).toBe(false);
    // Closing restores what the switch says.
    expect(weedShown(true, false)).toBe(true);
    expect(weedShown(false, false)).toBe(false);
    expect(weedShown(false, true)).toBe(false);
  });
});

describe("ReplayPanel in the world", () => {
  function panel(over: Partial<Parameters<typeof ReplayPanel>[0]> = {}) {
    return renderToStaticMarkup(
      <ReplayPanel
        status="ready"
        timeline={buildTimeline(rows(), RANGE)}
        index={1}
        playing={false}
        speed={1}
        reduced={false}
        text="metin"
        announced=""
        hasLight={false}
        hasRain={false}
        audience="owner"
        view="world"
        onIndex={noop}
        onPlay={noop}
        onPause={noop}
        onSpeed={noop}
        {...over}
      />,
    );
  }

  it("says the scene is the visit's scan and lists the world's layers", () => {
    const html = panel();
    expect(html).toContain(escape(T.world.scene));
    expect(html).toContain(T.world.legend.light);
    expect(html).toContain(T.world.legend.rain);
    expect(html).toContain(T.world.legend.wind);
    expect(html).toContain(T.frostNote);
    expect(html).not.toContain(T.legend.night);
    // The source note is the map's.
    expect(html).toContain(T.sourceSynthetic);
  });

  it("drops rain and sway from the legend with reduced motion and says so", () => {
    const html = panel({ reduced: true });
    expect(html).toContain(T.world.reducedMotion);
    expect(html).not.toContain(T.world.legend.rain);
    expect(html).not.toContain(T.world.legend.wind);
    expect(html).toContain(T.world.legend.light);
    expect(html).toContain(escape(T.world.scene));
  });

  it("uses no risk wording", () => {
    const words = JSON.stringify(T.world).toLocaleLowerCase("tr");
    for (const w of ["risk", "zarar", "hasar", "tehlike"]) expect(words).not.toContain(w);
  });
});
