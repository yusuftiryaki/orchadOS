import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ReportDocument, reportPdf } from "@/lib/pdf/report-pdf";
import { getParcelReport } from "@/lib/portal/data";
import type { Client } from "@/lib/supabase/types";
import { loadExpertWeather, loadWeatherSummary } from "@/lib/weather/data";
import { purgeWeather, recordWeather } from "../local-db";
import { anonClient, serviceClient } from "./fixtures";
import { createPortalFixture, PORTAL, purgePortalFixture, type PortalUser } from "./portal-fixture";
import { PORTAL_WEATHER, recordPortalWeather, WEATHER_CELL } from "./weather-fixture";

// İP19 "Ziyaretler arası hava" against the local stack: synthetic weather rows
// written the loader's way (private.record_weather over psql) for the cell of
// the portal fixture's parcel A, then the owner's report card and PDF, and the
// expert panel's data. Visits: OLD 2026-09-01, PUB 2026-10-01 (published,
// methodology-v0: an October visit is a harvest visit), REVIEW 2026-10-15.

const admin = serviceClient();
const CELL = WEATHER_CELL;
const EXPECTED_LINES = PORTAL_WEATHER.lines;
const SOURCE_NOTE = PORTAL_WEATHER.source;

async function signIn(user: PortalUser): Promise<Client> {
  const client = anonClient();
  const { error } = await client.auth.signInWithPassword({
    email: PORTAL.users[user],
    password: PORTAL.password,
  });
  if (error) throw error;
  return client;
}

beforeAll(async () => {
  await purgeWeather();
  await createPortalFixture(admin);
  expect(recordPortalWeather()).toMatchObject({
    cells_inserted: 1,
    daily_inserted: 366,
    normals_inserted: 365,
  });
}, 60_000);

afterAll(async () => {
  await purgePortalFixture();
  await purgeWeather();
});

describe("report card weather box", () => {
  it("shows the box of the latest published visit to owner and viewer", async () => {
    for (const user of ["owner", "viewer"] as const) {
      const report = (await getParcelReport(await signIn(user), PORTAL.parcelA))!;
      expect(report.latest?.id).toBe(PORTAL.visitPub);
      expect(report.weather).toEqual({
        title: "Ziyaretler arası hava",
        period: PORTAL_WEATHER.period,
        lines: EXPECTED_LINES,
        note: `${SOURCE_NOTE} ${PORTAL_WEATHER.preliminary}`,
      });
    }
  });

  it("keeps the values of the publication when rows are fetched later", async () => {
    // Final rows for the two preliminary days, fetched after publication.
    recordWeather({
      dataset: "synthetic",
      method_version: "test",
      daily: ["2026-09-30", "2026-10-01"].map((day) => ({
        ...CELL,
        day,
        t_min_c: 15,
        t_max_c: 41,
        t_mean_c: 25,
        precip_mm: 1,
        hours_count: 24,
        status: "final",
      })),
    });
    const owner = await signIn("owner");
    const report = (await getParcelReport(owner, PORTAL.parcelA))!;
    expect(report.weather?.lines).toEqual(EXPECTED_LINES);
    expect(report.weather?.note).toContain("Son 2 günün verisi geçicidir.");

    // Now (p_as_of null) the final rows count.
    const now = await loadWeatherSummary(
      owner,
      PORTAL.parcelA,
      { from: "2026-09-02", to: "2026-10-01" },
      null,
    );
    expect(now.temp).toMatchObject({ max_c: 41, max_day: "2026-09-30" });
    expect(now.coverage.preliminary_days).toBe(0);
  });

  it("puts the same box into the PDF", async () => {
    const report = (await getParcelReport(await signIn("owner"), PORTAL.parcelA))!;
    const out = text(expand(ReportDocument({ report, now: new Date() })));
    expect(out).toContain("Ziyaretler arası hava · 1 Eylül – 1 Ekim (30 gün)");
    for (const line of EXPECTED_LINES) expect(out).toContain(line);
    expect(out).toContain(SOURCE_NOTE);
    const pdf = await reportPdf(report);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  }, 30_000);

  it("shows no box for a parcel without a location, and refuses another owner's parcel", async () => {
    const other = await signIn("other");
    const report = (await getParcelReport(other, PORTAL.parcelB))!;
    expect(report.weather ?? null).toBeNull();
    await expect(
      loadWeatherSummary(other, PORTAL.parcelA, { from: "2026-09-02", to: "2026-10-01" }, null),
    ).rejects.toMatchObject({ message: "forbidden" });
  });
});

describe("expert weather panel data", () => {
  it("a published visit: summary as of publication, the box, daily rows of the period", async () => {
    const owner = await signIn("owner");
    const { data: pub } = await admin
      .from("session")
      .select("published_at")
      .eq("id", PORTAL.visitPub)
      .single();
    const weather = await loadExpertWeather(owner, {
      parcelId: PORTAL.parcelA,
      visitTime: "2026-10-01T06:30:00Z",
      previousTime: "2026-09-01T06:30:00Z",
      asOf: pub!.published_at,
      season: "harvest",
    });
    expect(weather.hasPrevious).toBe(true);
    expect(weather.visit.period).toEqual({ from: "2026-09-02", to: "2026-10-01" });
    expect(weather.visit.box?.lines).toEqual(EXPECTED_LINES);
    expect(weather.chart.truncated).toBe(false);
    expect(weather.chart.days).toHaveLength(30);
    expect(weather.chart.days[0]).toMatchObject({ day: "2026-09-02", precip_mm: 1 });
    expect(weather.visit.summary).toMatchObject({
      source: "synthetic",
      heat: { hot_days: 1, kernel_fill_hot_days: 0 },
      water: { et0_mm: 120, deficit_mm: 90 },
      temp: { min_c: 8.6, min_day: "2026-09-20" },
    });
  });

  it("an unpublished visit (as of now) without data in its period: veri eksik", async () => {
    const weather = await loadExpertWeather(await signIn("owner"), {
      parcelId: PORTAL.parcelA,
      visitTime: "2026-10-15T06:30:00Z",
      previousTime: "2026-10-01T06:30:00Z",
      asOf: null,
      season: "harvest",
    });
    expect(weather.visit.period).toEqual({ from: "2026-10-02", to: "2026-10-15" });
    expect(weather.chart.days).toEqual([]);
    expect(weather.visit.box?.lines).toEqual([
      "Yağış: veri eksik (bu dönemin 14 gününden 0'ının verisi var).",
    ]);
  });
});

// Expands function components into react-pdf primitives and reads their text
// (as in src/lib/pdf/boundary-notice.test.tsx).
function expand(node: ReactNode): ReactNode {
  if (Array.isArray(node)) return node.map(expand);
  if (!isValidElement(node)) return node;
  const el = node as ReactElement<{ children?: ReactNode }>;
  if (typeof el.type === "function")
    return expand((el.type as (p: unknown) => ReactNode)(el.props));
  if (typeof el.type === "string" || el.props.children !== undefined) {
    return createElement(el.type, { ...el.props }, expand(el.props.children));
  }
  return el;
}

function text(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(text).join("");
  if (isValidElement(node)) return text((node.props as { children?: ReactNode }).children);
  return "";
}
