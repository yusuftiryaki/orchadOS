import { describe, expect, it } from "vitest";
import {
  MAX_STEPS,
  parseLocationforecast,
} from "../../../../../supabase/functions/_shared/forecast/parse.ts";
import { sampleForecast } from "./sample";

type Row = { time: string; data: Record<string, unknown> };
const rowsOf = (body: ReturnType<typeof sampleForecast>) =>
  body.properties.timeseries as unknown as Row[];
const details = (row: Row, block: string) =>
  (row.data[block] as { details: Record<string, unknown> }).details;

describe("parseLocationforecast", () => {
  it("turns rows into 1 and 6 hour steps and drops the final row", () => {
    expect(parseLocationforecast(sampleForecast())).toEqual({
      issuedAt: "2026-11-29T19:19:20Z",
      elevationM: 842,
      steps: [
        {
          at: "2026-12-02T10:00:00Z",
          h: 1,
          t: 11.6,
          rh: 83.9,
          w: 1.9,
          p: 0,
          fog: 0,
          cloud: 2.3,
          sym: "fair_day",
        },
        {
          at: "2026-12-02T11:00:00Z",
          h: 1,
          t: 12.3,
          rh: 83.9,
          w: 1.9,
          p: 0.3,
          fog: 4.5,
          cloud: 2.3,
          sym: "lightrain",
        },
        {
          at: "2026-12-02T12:00:00Z",
          h: 6,
          t: 7.2,
          rh: 80.4,
          w: 3.4,
          p: 1.8,
          cloud: 78.1,
          tn: 5.1,
          tx: 9.4,
          sym: "lightrain",
        },
      ],
    });
  });

  it("drops a row without a required value instead of inventing one", () => {
    for (const [block, key] of [
      ["instant", "air_temperature"],
      ["instant", "relative_humidity"],
      ["instant", "wind_speed"],
      ["next_1_hours", "precipitation_amount"],
    ] as const) {
      const body = sampleForecast();
      delete details(rowsOf(body)[1], block)[key];
      expect(
        parseLocationforecast(body)?.steps.map((s) => s.at),
        key,
      ).toEqual(["2026-12-02T10:00:00Z", "2026-12-02T12:00:00Z"]);
    }
  });

  it("leaves optional values out", () => {
    const body = sampleForecast();
    const coarse = rowsOf(body)[2];
    details(coarse, "next_6_hours").air_temperature_min = null;
    delete details(coarse, "next_6_hours").air_temperature_max;
    (coarse.data.next_6_hours as Record<string, unknown>).summary = {};
    delete details(coarse, "instant").cloud_area_fraction;
    expect(parseLocationforecast(body)?.steps[2]).toEqual({
      at: "2026-12-02T12:00:00Z",
      h: 6,
      t: 7.2,
      rh: 80.4,
      w: 3.4,
      p: 1.8,
    });
  });

  it("never returns overlapping or descending steps", () => {
    const body = sampleForecast();
    const rows = rowsOf(body);
    // A row inside the 6 hour step before it, and one out of order.
    rows.splice(3, 0, { ...rows[1], time: "2026-12-02T15:00:00Z" }, rows[0]);
    expect(parseLocationforecast(body)?.steps.map((s) => s.at)).toEqual([
      "2026-12-02T10:00:00Z",
      "2026-12-02T11:00:00Z",
      "2026-12-02T12:00:00Z",
    ]);
  });

  it("clamps percentages that the database would refuse", () => {
    const body = sampleForecast();
    Object.assign(details(rowsOf(body)[0], "instant"), {
      relative_humidity: 100.4,
      fog_area_fraction: -0.1,
      cloud_area_fraction: 100.2,
    });
    expect(parseLocationforecast(body)?.steps[0]).toMatchObject({ rh: 100, fog: 0, cloud: 100 });
  });

  it("stops at the longest run the database takes", () => {
    const body = sampleForecast();
    const row = rowsOf(body)[0];
    body.properties.timeseries = Array.from({ length: MAX_STEPS + 10 }, (_, i) => ({
      ...row,
      time: new Date(Date.UTC(2026, 10, 29, i)).toISOString().replace(".000Z", "Z"),
    }));
    expect(parseLocationforecast(body)?.steps).toHaveLength(MAX_STEPS);
  });

  it("has no elevation when the answer gives none or an impossible one", () => {
    for (const coordinates of [[37.4, 37.1], [37.4, 37.1, null], [37.4, 37.1, 99999], "x"]) {
      const body = sampleForecast();
      Object.assign(body.geometry, { coordinates });
      expect(parseLocationforecast(body)?.elevationM).toBeNull();
    }
  });

  it("returns null for anything else", () => {
    const noMeta = sampleForecast() as { properties: { meta?: unknown } };
    delete noMeta.properties.meta;
    const badTime = sampleForecast();
    badTime.properties.meta.updated_at = "29 November";
    const noRows = sampleForecast();
    noRows.properties.timeseries = [];
    const onlyFinal = sampleForecast();
    onlyFinal.properties.timeseries = onlyFinal.properties.timeseries.slice(-1);
    for (const body of [
      null,
      undefined,
      "",
      [],
      {},
      { properties: {} },
      noMeta,
      badTime,
      noRows,
      onlyFinal,
      { properties: { meta: { updated_at: "2026-11-29T19:19:20Z" }, timeseries: [null, 5, {}] } },
    ]) {
      expect(parseLocationforecast(body)).toBeNull();
    }
  });
});
