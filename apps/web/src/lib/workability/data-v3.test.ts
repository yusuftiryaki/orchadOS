import { describe, expect, it } from "vitest";
import { makeCell, PLACE } from "../../../tests/workability-forecast";
import { workDays } from "./data";
import { slotsText } from "./format";
import { parseWorkForecast } from "./schema";

// workability-v3 on the screens' data path: flags from work_forecast, robot
// activities assessed with v3, scan with v1, cloud kept by the schema.

const NOW = "2026-06-15T00:00:00Z";
const P1 = "c0000000-0000-4000-8000-000000000001";

function answer(entry: Record<string, unknown> = {}, cloud?: number) {
  const cell = makeCell({ now: NOW, base: cloud === undefined ? {} : { cloud } });
  return {
    as_of: NOW,
    parcels: [{ parcel_id: P1, ...PLACE, cell: "37.1,37.4", ...entry }],
    cells: { "37.1,37.4": cell },
  };
}

describe("work forecast for workability-v3", () => {
  it("parses the night flags only when set, and keeps cloud", () => {
    expect(parseWorkForecast(answer())?.get(P1)?.flags).toBeUndefined();
    const flagged = parseWorkForecast(answer({ night_irrigated: true }, 40))?.get(P1);
    expect(flagged?.flags).toEqual({ nightSprayingBlocked: false, nightIrrigated: true });
    expect(flagged?.cell?.steps[0].cloud).toBe(40);
  });

  it("robot activities are v3 with slots, scan stays v1", () => {
    const forecast = parseWorkForecast(answer())?.get(P1);
    const tillage = workDays(forecast, "tillage");
    expect(tillage?.version).toBe("workability-v3");
    expect(slotsText(tillage!.days[1])).toBe("07.00–24.00 (gece)");
    const scan = workDays(forecast, "scan");
    expect(scan?.version).toBe("workability-v1");
    expect(scan?.days[1].slots).toBeUndefined();
  });

  it("the flags reach the engine", () => {
    const tillage = workDays(
      parseWorkForecast(answer({ night_irrigated: true }))?.get(P1),
      "tillage",
    );
    expect(slotsText(tillage!.days[1])).toBe("07.00–19.00");
  });
});
