// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { replayText as T } from "@/lib/i18n/messages/replay";
import type { Client } from "@/lib/supabase/types";
import { ReplayBar } from "./replay-bar";

// Küçült / Genişlet of the replay dock in the 3D world (İP24 Faz 2,
// docs/gecmisi-canlandirma.md §9). Rendered in jsdom with a fake client that
// answers every requested hour with synthetic weather and no suggestions.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PLACE = { lat: 37.06, lon: 37.38 };
const HOUR = 3_600_000;
const noop = () => {};

function fakeClient(): Client {
  const rpc = async (name: string, args: { p_from?: string; p_to?: string }) => {
    if (name === "parcel_weather_events") return { data: [], error: null };
    const from = Date.parse(args.p_from!);
    const to = Date.parse(args.p_to!);
    const data = [];
    for (let t = from; t <= to; t += HOUR) {
      data.push({
        hour_utc: new Date(t).toISOString(),
        t_c: 4,
        dewpoint_c: 1,
        precip_mm: 0,
        wind_u_ms: 1,
        wind_v_ms: 1,
        status: "final",
        source: "synthetic",
        dataset: "x",
      });
    }
    return { data, error: null };
  };
  return { rpc } as unknown as Client;
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

const byId = (id: string) => container.querySelector<HTMLElement>(`[data-testid="${id}"]`);

async function mount(view: "map" | "world") {
  await act(async () => {
    root.render(
      <ReplayBar
        parcelId="p"
        place={PLACE}
        onFrame={noop}
        client={fakeClient()}
        audience="owner"
        view={view}
        open
        onClose={noop}
      />,
    );
  });
  // The suggestions, then the hours.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(byId("replay-scrubber")).not.toBeNull();
}

async function click(el: HTMLElement) {
  await act(async () => {
    el.click();
  });
}

describe("the world dock's collapse toggle", () => {
  it("is absent under the map", async () => {
    await mount("map");
    expect(byId("replay-collapse")).toBeNull();
    expect(byId("replay-chart")).not.toBeNull();
  });

  it("collapses to the controls, the readout and the source note, and expands back", async () => {
    await mount("world");
    const toggle = byId("replay-collapse")!;
    expect(toggle.textContent).toBe(T.world.collapse);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const body = document.getElementById(toggle.getAttribute("aria-controls")!);
    expect(body).not.toBeNull();
    expect(body!.contains(byId("replay-chart"))).toBe(true);
    expect(byId("replay-from")).not.toBeNull();
    expect(byId("replay-legend")).not.toBeNull();

    toggle.focus();
    await click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.textContent).toBe(T.world.expand);
    // Focus stays on the toggle.
    expect(document.activeElement).toBe(toggle);
    for (const gone of ["replay-chart", "replay-from", "replay-show", "replay-legend"]) {
      expect(byId(gone), gone).toBeNull();
    }
    expect(container.textContent).not.toContain(T.events);
    expect(container.textContent).not.toContain(T.world.intro.owner);
    for (const kept of [
      "replay-title",
      "replay-close",
      "replay-pause",
      "replay-speed",
      "replay-scrubber",
      "replay-readout",
      "replay-live",
      "replay-source",
    ]) {
      expect(byId(kept), kept).not.toBeNull();
    }
    expect(byId("replay-source")!.textContent).toContain(T.sourceSynthetic);

    await click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(toggle.textContent).toBe(T.world.collapse);
    expect(document.activeElement).toBe(toggle);
    for (const back of ["replay-chart", "replay-from", "replay-legend"]) {
      expect(byId(back), back).not.toBeNull();
    }
    expect(container.textContent).toContain(T.events);
  });

  it("keeps playing and the current hour through a collapse and expand", async () => {
    await mount("world");
    // Playing (no reduced motion in jsdom): two hours on.
    expect(byId("replay-pause")).not.toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    const scrubber = () => byId("replay-scrubber") as HTMLInputElement;
    expect(scrubber().value).toBe("2");
    const readout = byId("replay-readout")!.textContent;

    const toggle = byId("replay-collapse")!;
    await click(toggle);
    expect(byId("replay-pause")).not.toBeNull();
    expect(scrubber().value).toBe("2");
    expect(byId("replay-readout")!.textContent).toBe(readout);
    await click(toggle);
    expect(byId("replay-pause")).not.toBeNull();
    expect(scrubber().value).toBe("2");

    // Still running: the next tick moves on.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(scrubber().value).toBe("3");
  });
});
