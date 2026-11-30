import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, todayIn } from "@/lib/operations/visits";
import type { Client } from "@/lib/supabase/types";
import { loadWorkDays, loadWorkForecast, workDays } from "@/lib/workability/data";
import { calendarRange, countVerdict, loadJobForecasts } from "@/lib/workability/jobs";
import { DRY_CELL, FAIR, RAINY, recordDryPast, recordRun, WET_CELL } from "../forecast-fixture";
import { purgeForecast, purgeParcels, recordForecast } from "../local-db";
import { anonClient, SEED, serviceClient, signIn } from "./fixtures";

// The work calendar's reads against the local stack (IP20): work_forecast as
// ops, field staff, owner, viewer and anon; the engine on its answer; planned
// visits and scheduled service requests with their day's verdict. Parcels of
// the seed org in their own forecast cells, removed at the end.

const DRY = randomUUID();
const WET = randomUUID();
const NOWHERE = randomUUID();
const PARCELS: string[] = [DRY, WET, NOWHERE];
const MOWING = "91500000-0000-4000-8000-000000000001";
const now = new Date();
const today = todayIn(now);
const tomorrow = addDays(today, 1);

let admin: Client;
let ops: Client;
let visitId: string;
let requestId: string;

function check<T extends { error: unknown }>(result: T, what: string): T {
  if (result.error) throw new Error(`${what}: ${JSON.stringify(result.error)}`);
  return result;
}

// About 1 km off the cell's centre, inside it.
const point = (cell: { lat: number; lon: number }) =>
  `SRID=4326;POINT(${cell.lon + 0.01} ${cell.lat - 0.01})`;

beforeAll(async () => {
  admin = serviceClient();
  ops = (await signIn("ops")).client;
  await purgeForecast();
  check(
    await admin.from("parcel").insert(
      [
        { id: DRY, name: "Hava testi kuru", position: point(DRY_CELL) },
        { id: WET, name: "Hava testi ıslak", position: point(WET_CELL) },
        { id: NOWHERE, name: "Hava testi yersiz", position: null },
      ].map((p) => ({
        ...p,
        position_uncertainty_m: p.position ? 5 : null,
        org_id: SEED.org,
        estimated_area_m2: 10_000,
        status: "active_monitoring" as const,
      })),
    ),
    "parcel",
  );
  for (const [cell, values] of [
    [DRY_CELL, FAIR],
    [WET_CELL, RAINY],
  ] as const) {
    await recordDryPast(cell, now.toISOString());
    await recordRun(cell, { now: now.toISOString(), values });
  }
  visitId = check(
    await admin
      .from("session")
      .insert({
        org_id: SEED.org,
        parcel_id: WET,
        kind: "periodic_scan",
        status: "planned",
        planned_date: tomorrow,
        methodology_version: "methodology-v0.2",
      })
      .select("id")
      .single(),
    "visit",
  ).data!.id;
  const job = check(
    await admin
      .from("session")
      .insert({
        org_id: SEED.org,
        parcel_id: DRY,
        kind: "mowing",
        status: "planned",
        planned_date: tomorrow,
      })
      .select("id")
      .single(),
    "job session",
  ).data!.id;
  requestId = check(
    await admin
      .from("service_request")
      .insert({
        org_id: SEED.org,
        parcel_id: DRY,
        service_type_id: MOWING,
        number: `HT-${DRY.slice(0, 8)}`,
        status: "scheduled",
        season_year: Number(today.slice(0, 4)),
        terms_version: "test",
        area_m2: 10_000,
        area_source: "declared",
        quote_total_kurus: 100_000,
        scheduled_date: tomorrow,
        session_id: job,
      })
      .select("id")
      .single(),
    "service_request",
  ).data!.id;
});

afterAll(async () => {
  await purgeForecast();
  await purgeParcels(PARCELS);
});

describe("work_forecast", () => {
  it("gives staff every parcel, its cell and a complete past", async () => {
    for (const user of ["ops", "field"] as const) {
      const { client } = await signIn(user);
      const map = await loadWorkForecast(client, PARCELS);
      expect([...map.keys()].sort()).toEqual([...PARCELS].sort());
      const wet = map.get(WET)!;
      expect(wet.lat).toBeCloseTo(WET_CELL.lat - 0.01, 6);
      expect(wet.cell?.source).toBe("synthetic");
      expect(wet.cell?.rain).toHaveLength(30);
      expect(wet.cell?.recent.length).toBeGreaterThanOrEqual(47);
      expect(map.get(NOWHERE)).toMatchObject({ lat: null, lon: null, cell: null });
    }
  });

  it("gives owners, viewers and visitors nothing, and nobody an error", async () => {
    for (const user of ["owner", "viewer"] as const) {
      const { client } = await signIn(user);
      expect((await loadWorkForecast(client, [SEED.parcel])).size).toBe(0);
      expect((await loadWorkForecast(client, [DRY])).size).toBe(0);
    }
    expect((await loadWorkForecast(anonClient(), [DRY])).size).toBe(0);
    // A parcel of nobody's: forbidden, so no forecast.
    expect((await loadWorkForecast(ops, [DRY, randomUUID()])).size).toBe(0);
  });

  it("the engine on the answer: a fair and a rainy tomorrow", async () => {
    const fair = (await loadWorkDays(ops, DRY, "mowing"))!;
    expect(fair.days).toHaveLength(10);
    expect(fair.days[0].day).toBe(today);
    expect(fair.days[1]).toMatchObject({ verdict: "suitable", confidence: "high" });
    expect(fair.days[7]).toMatchObject({ verdict: "risky", confidence: "low" });
    const scan = (await loadWorkDays(ops, WET, "scan"))!;
    expect(scan.days[1].verdict).toBe("unsuitable");
    expect(scan.days[1].reasons.map((r) => r.code)).toContain("rain");
    expect(scan.walkDays?.[1].verdict).toBe("unsuitable");
    expect(await loadWorkDays(ops, NOWHERE, "scan")).toBeNull();
  });

  it("the same moment gives the same answer, after a new run as well", async () => {
    const before = (await loadWorkForecast(ops, [DRY])).get(DRY)!;
    await recordRun(DRY_CELL, {
      now: new Date(Date.parse(before.asOf) + 60_000).toISOString(),
      values: RAINY,
      issuedHoursAgo: 0,
      fetchedHoursAgo: 0,
    });
    const again = (await loadWorkForecast(ops, [DRY], before.asOf)).get(DRY)!;
    expect(again).toEqual(before);
    expect(workDays(again, "scan")).toEqual(workDays(before, "scan"));
  });

  it("a failed fetch keeps the last run", async () => {
    await recordForecast({
      source: "synthetic",
      grid_lat: WET_CELL.lat,
      grid_lon: WET_CELL.lon,
      status: "error",
      http_status: 503,
      error: "http_error",
      fetched_at: new Date().toISOString(),
    });
    expect((await loadWorkDays(ops, WET, "scan"))?.days[1].verdict).toBe("unsuitable");
  });
});

describe("jobs of the calendar", () => {
  const orgs = [{ id: SEED.org, name: "" }];

  it("planned visits and scheduled mowing with their verdicts, unsuitable first", async () => {
    const { from, to } = calendarRange(today);
    const rows = (await loadJobForecasts(ops, orgs, from, to)).filter((r) =>
      PARCELS.includes(r.job.parcelId),
    );
    expect(rows.map((r) => [r.job.id, r.job.activity, r.day?.verdict])).toEqual([
      [visitId, "scan", "unsuitable"],
      [requestId, "mowing", "suitable"],
    ]);
    expect(rows[1].job).toMatchObject({
      parcelName: "Hava testi kuru",
      href: `/operasyon/hizmet/${requestId}`,
    });
    expect(rows[1].job.service?.name).toBeTruthy();
    expect(countVerdict(rows, "unsuitable", tomorrow)).toBe(1);
  });

  it("only the user's ops orgs, only the days asked for", async () => {
    expect(await loadJobForecasts(ops, [], today, tomorrow)).toEqual([]);
    const rows = await loadJobForecasts(ops, orgs, addDays(today, 2), addDays(today, 9));
    expect(rows.some((r) => [visitId, requestId].includes(r.job.id))).toBe(false);
  });

  it("without any forecast the jobs are still listed", async () => {
    await purgeForecast();
    const rows = (await loadJobForecasts(ops, orgs, today, tomorrow)).filter((r) =>
      PARCELS.includes(r.job.parcelId),
    );
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.day === null)).toBe(true);
  });
});
