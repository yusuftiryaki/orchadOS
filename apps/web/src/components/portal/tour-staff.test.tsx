import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { t } from "@/lib/i18n";
import { TourTreePanel } from "./tour-tree-panel";
import { TourVisitPicker } from "./tour-visit-picker";

// The staff tour's differences in the shared viewer
// (docs/superpowers/specs/2026-12-03-uzman-gezi-design.md): visits in review
// labelled with a notice, and no owner tree card.

const visits = [
  { visit: { id: "v-review", time: "2026-11-20T09:00:00Z" }, inReview: true },
  { visit: { id: "v-pub", time: "2026-10-01T09:00:00Z" }, inReview: false },
];
const noop = () => {};

describe("tour visit picker", () => {
  it("labels visits in review and warns that the one on screen is not published", () => {
    const html = renderToStaticMarkup(
      <TourVisitPicker visits={visits} index={0} onChange={noop} showsReview />,
    );
    expect(html).toContain(`(${t.staffTour.inReview})`);
    expect(html).toContain('data-testid="tour-in-review"');
    expect(html).toContain(t.staffTour.notPublished);
    // The published visit carries no label.
    expect(html.match(/İncelemede\)/g)).toHaveLength(1);
  });

  it("says nothing on a published visit", () => {
    const html = renderToStaticMarkup(
      <TourVisitPicker visits={visits} index={1} onChange={noop} showsReview />,
    );
    expect(html).not.toContain('data-testid="tour-in-review"');
  });

  it("never labels or warns in the owner's tour", () => {
    const html = renderToStaticMarkup(
      <TourVisitPicker visits={visits} index={0} onChange={noop} showsReview={false} />,
    );
    expect(html).not.toContain(t.staffTour.inReview);
    expect(html).not.toContain(t.staffTour.notPublished);
  });

  it("shows no picker for a single visit", () => {
    const html = renderToStaticMarkup(
      <TourVisitPicker visits={[visits[1]]} index={0} onChange={noop} showsReview />,
    );
    expect(html).not.toContain('data-testid="tour-visit"');
  });
});

describe("tour tree panel", () => {
  const tree = { id: "t1", code: "S1-1", state: "healthy" as const };

  it("links the owner's tree card", () => {
    const html = renderToStaticMarkup(
      <TourTreePanel
        tree={tree}
        distanceM={4}
        link={{ href: "/portal/parsel/p1/agac/t1", label: t.portal.tour.openCard }}
        canStep={false}
        onStep={noop}
        onClose={noop}
      />,
    );
    expect(html).toContain('href="/portal/parsel/p1/agac/t1"');
  });

  it("links the expert's review, never the owner's card", () => {
    const html = renderToStaticMarkup(
      <TourTreePanel
        tree={tree}
        distanceM={4}
        link={{ href: "/uzman/ziyaret/v1?agac=t1", label: t.staffTour.reviewTree }}
        canStep={false}
        onStep={noop}
        onClose={noop}
      />,
    );
    expect(html).toContain(t.staffTour.reviewTree);
    expect(html).not.toContain("/portal/");
  });

  it("shows no link without one (ops)", () => {
    const html = renderToStaticMarkup(
      <TourTreePanel
        tree={tree}
        distanceM={4}
        link={null}
        canStep={false}
        onStep={noop}
        onClose={noop}
      />,
    );
    expect(html).not.toContain('data-testid="tour-tree-card"');
    expect(html).toContain('data-testid="tour-tree-close"');
  });
});
