import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { pruningLinkText as T } from "@/lib/i18n/messages/pruning-link";
import type { LinkAdvice } from "@/lib/pruning/link";
import LinkArOverlay from "./link-ar-overlay";

// The empty-ground trial is offered on the demo link only (İP22,
// docs/superpowers/specs/2026-12-02-budama-usta-baglantisi-design.md §3).

const advice: LinkAdvice = {
  parcelId: "p",
  sessionId: "s",
  origin: { lat: 40.1, lon: 29.2 },
  trees: [
    { treeId: "a", code: "S1-1", footEn: [0, 0], segments: [], cuts: [] },
    { treeId: "b", code: "S1-2", footEn: [4, 0], segments: [], cuts: [] },
  ],
};

const overlay = (demo: boolean) =>
  renderToStaticMarkup(<LinkArOverlay advice={advice} bare={[]} demo={demo} onClose={() => {}} />);

describe("LinkArOverlay", () => {
  it("offers real trees or empty ground on the demo link", () => {
    const html = overlay(true);
    expect(html).toContain(T.ar.realTrees);
    expect(html).toContain(T.ar.emptyGround);
  });

  it("never offers empty ground on a real link", () => {
    const html = overlay(false);
    expect(html).not.toContain(T.ar.emptyGround);
    expect(html).not.toContain(T.ar.realTrees);
  });

  it("waits for a tap before asking for the camera on a real link", () => {
    const html = overlay(false);
    expect(html).toContain('data-phase="intro"');
    expect(html).toContain(T.ar.start);
    expect(html).not.toContain(T.ar.starting);
  });
});
