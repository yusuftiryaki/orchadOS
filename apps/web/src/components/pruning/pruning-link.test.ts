import { describe, expect, it } from "vitest";
import type { LinkView } from "@/lib/pruning/link";
import { linkState } from "./pruning-link";

// A bundle the page cannot read ends as "no advice", not as a failure with a
// retry that would fetch the same bundle (İP22).

const view = { parcelName: "A", demo: true, trees: [] } as unknown as LinkView;

describe("linkState", () => {
  it("shows no advice when the bundle is missing", () => {
    expect(linkState({ view, advice: null })).toEqual({ kind: "noAdvice", view });
  });

  it("shows no advice when the bundle cannot be read", () => {
    expect(linkState({ view, advice: { schema: "something-else" } })).toEqual({
      kind: "noAdvice",
      view,
    });
  });
});
