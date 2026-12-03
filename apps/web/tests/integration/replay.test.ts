import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Client } from "@/lib/supabase/types";
import { loadReplayEvents, loadReplayHours } from "@/lib/replay/data";
import { eventLabel, readout } from "@/lib/replay/format";
import { replayFrame } from "@/lib/replay/frame";
import { localToUtcMs } from "@/lib/replay/time";
import { buildTimeline, eventRange, hasData, indexOf } from "@/lib/replay/timeline";
import { purgeWeather, recordWeatherHourly } from "../local-db";
import { anonClient, serviceClient } from "./fixtures";
import { createPortalFixture, PORTAL, purgePortalFixture, type PortalUser } from "./portal-fixture";
import { WEATHER_CELL } from "./weather-fixture";

// İP24 replay against the local stack: synthetic hourly rows written the
// loader's way (private.record_weather_hourly over psql) for the cell of the
// portal fixture's parcel A, read through PostgREST with the real grants by
// the owner, the viewer and a user of another parcel. Dates are in last year,
// so the suggestions always fall in the last two years.

const admin = serviceClient();
const Y = new Date().getUTCFullYear() - 1;
const day = (md: string) => `${Y}-${md}`;
const midnight = (md: string) => localToUtcMs(day(md))!;
const iso = (ms: number) => new Date(ms).toISOString().replace(".000Z", "Z");

async function signIn(user: PortalUser): Promise<Client> {
  const client = anonClient();
  const { error } = await client.auth.signInWithPassword({
    email: PORTAL.users[user],
    password: PORTAL.password,
  });
  if (error) throw error;
  return client;
}

// 24 values: `base` everywhere, `set` overrides by local hour.
const day24 = (base: number, set: Record<number, number> = {}) =>
  Array.from({ length: 24 }, (_, h) => set[h] ?? base);

beforeAll(async () => {
  await purgeWeather();
  await createPortalFixture(admin);
  expect(
    recordWeatherHourly({
      fetched_at: "2026-01-01T00:00:00Z",
      dataset: "synthetic",
      method_version: "test",
      cells: [{ ...WEATHER_CELL, resolution_deg: 0.1, elevation_m: 850 }],
      hourly: [
        // A late frost night: 4 April 05:00 local −1.8 °C, light north-west wind.
        {
          ...WEATHER_CELL,
          start_utc: iso(midnight("04-04")),
          status: "final",
          t_c: day24(3, { 4: -1.2, 5: -1.8 }),
          precip_mm: day24(0),
          wind_u_ms: day24(1.414),
          wind_v_ms: day24(-1.414),
        },
        // A downpour on 10 June: 2.5 mm an hour for ten hours.
        {
          ...WEATHER_CELL,
          start_utc: iso(midnight("06-10")),
          status: "final",
          t_c: day24(18),
          precip_mm: day24(0, {
            10: 2.5,
            11: 2.5,
            12: 2.5,
            13: 2.5,
            14: 2.5,
            15: 2.5,
            16: 2.5,
            17: 2.5,
            18: 2.5,
            19: 2.5,
          }),
        },
        // A hot afternoon on 20 July.
        {
          ...WEATHER_CELL,
          start_utc: iso(midnight("07-20")),
          status: "preliminary",
          t_c: day24(30, { 15: 39.4 }),
        },
      ],
    }),
  ).toMatchObject({ cells_inserted: 1, hourly_inserted: 72, hourly_skipped: 0 });
}, 60_000);

afterAll(async () => {
  await purgePortalFixture();
  await purgeWeather();
});

describe("parcel_weather_hourly", () => {
  it("gives owner and viewer the hours of the range, as the replay reads them", async () => {
    for (const user of ["owner", "viewer"] as const) {
      const range = {
        from: midnight("04-04") - 6 * 3_600_000,
        to: midnight("04-04") + 6 * 3_600_000,
      };
      const rows = await loadReplayHours(await signIn(user), PORTAL.parcelA, range);
      expect(rows).toHaveLength(7);
      const t = buildTimeline(rows, range);
      expect(t.source).toBe("synthetic");
      const frame = replayFrame(t, indexOf(range, midnight("04-04") + 5 * 3_600_000), {
        lat: 37.1,
        lon: 37.6,
      });
      expect(frame.frost).toBe("light");
      expect(frame.sun.elevationDeg).toBeLessThan(0);
      expect(readout(frame)).toBe(`4 Nisan ${Y} 05:00 · −1,8 °C · yağış yok · rüzgâr KB 2 m/sn`);
      // The six hours before local midnight have no rows: empty slots, not an error.
      expect(t.hours.slice(0, 6).every((h) => h === null)).toBe(true);
    }
  });

  it("is forbidden to a user without the parcel", async () => {
    const range = { from: midnight("04-04"), to: midnight("04-05") };
    await expect(
      loadReplayHours(await signIn("other"), PORTAL.parcelA, range),
    ).rejects.toMatchObject({
      message: "forbidden",
    });
    await expect(loadReplayEvents(await signIn("other"), PORTAL.parcelA)).rejects.toMatchObject({
      message: "forbidden",
    });
  });

  it("refuses more than seven days", async () => {
    const range = { from: midnight("04-01"), to: midnight("04-08") + 3_600_000 };
    await expect(
      loadReplayHours(await signIn("owner"), PORTAL.parcelA, range),
    ).rejects.toMatchObject({
      message: "invalid_input",
    });
  });

  it("returns no rows where the cell has none (the bar says so)", async () => {
    const range = { from: midnight("05-01"), to: midnight("05-02") };
    const rows = await loadReplayHours(await signIn("owner"), PORTAL.parcelA, range);
    expect(hasData(buildTimeline(rows, range))).toBe(false);
  });
});

describe("parcel_weather_events", () => {
  it("suggests the hot day, the downpour and the late frost, newest first", async () => {
    const events = await loadReplayEvents(await signIn("owner"), PORTAL.parcelA);
    expect(events.map(eventLabel)).toEqual([
      `Sıcak gün · 20 Temmuz ${Y} · en yüksek 39,4 °C`,
      `Sağanak · 10 Haziran ${Y} · 25 mm`,
      `Geç don · 4 Nisan ${Y} · en düşük −1,8 °C`,
    ]);
    const frost = events[2]!;
    expect(frost.peakHourUtc).toBe(midnight("04-04") + 5 * 3_600_000);
    // The suggestion opens the night with its coldest hour inside.
    const range = eventRange(frost);
    const rows = await loadReplayHours(await signIn("viewer"), PORTAL.parcelA, range);
    const t = buildTimeline(rows, range);
    expect(t.hours[indexOf(range, frost.peakHourUtc)]?.tC).toBe(-1.8);
    expect(day("04-04")).toBe(frost.firstDay);
  });
});
