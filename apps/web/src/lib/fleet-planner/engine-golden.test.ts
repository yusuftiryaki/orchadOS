import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { plan } from "../../../../../supabase/functions/_shared/planner/engine.ts";
import type {
  PlannerInput,
  PlannerOutput,
} from "../../../../../supabase/functions/_shared/planner/types.ts";

// planner-v2 must stay byte for byte the same while the station network is
// off (docs/superpowers/specs/2026-12-05-istasyon-agi-design.md §6): every
// input the planner-v2 suites (engine, engine-v2, handler) passed to plan(),
// with the output the planner-v2 engine gave, recorded before planner-v3 was
// added. Each is replayed and compared as JSON text.

const FIXTURE = fileURLToPath(new URL("./fixtures/planner-v2-golden.jsonl", import.meta.url));
const cases = readFileSync(FIXTURE, "utf8")
  .split("\n")
  .filter((line) => line.trim() !== "")
  .map((line) => JSON.parse(line) as { input: PlannerInput; output: PlannerOutput });

describe("planner-v2 golden outputs (network off)", () => {
  it("has the recorded cases", () => {
    expect(cases.length).toBeGreaterThanOrEqual(80);
  });

  it.each(cases.map((c, i) => [i, c] as const))("case %i gives the same output", (_, c) => {
    expect(c.input.network).toBeUndefined();
    const out = plan(structuredClone(c.input));
    expect(out.methodVersion).toBe("planner-v2");
    expect(JSON.stringify(out)).toBe(JSON.stringify(c.output));
  });
});
