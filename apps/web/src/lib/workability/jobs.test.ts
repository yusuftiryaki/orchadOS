import { describe, expect, it } from "vitest";
import type { Visit } from "@/lib/operations/data";
import { makeCell, PLACE } from "../../../tests/workability-forecast";
import {
  calendarRange,
  countVerdict,
  jobsSource,
  jobForecasts,
  serviceActivity,
  visitJobs,
  type Job,
} from "./jobs";
import type { ParcelForecast } from "./schema";

const NOW = "2026-03-10T03:00:00Z";
const ORG = "a0000000-0000-4000-8000-000000000001";

const visit = (over: Partial<Visit>): Visit => ({
  id: "v",
  org_id: ORG,
  parcel_id: "p",
  parcel_name: "Kuzey",
  kind: "periodic_scan",
  status: "planned",
  planned_date: "2026-03-11",
  started_at: null,
  ended_at: null,
  created_at: NOW,
  lead_user_id: null,
  notes: null,
  methodology_version: null,
  scan_platform: null,
  ...over,
});

const job = (over: Partial<Job>): Job => ({
  id: "j",
  type: "visit",
  parcelId: "dry",
  parcelName: "Kuru",
  day: "2026-03-11",
  activity: "scan",
  platform: null,
  kind: "periodic_scan",
  href: "/",
  ...over,
});

const forecast = (rain: number): ParcelForecast => ({
  asOf: NOW,
  ...PLACE,
  cell: makeCell({ now: NOW, rain: (o) => (o === -1 ? rain : 0) }),
});

const FORECASTS = new Map([
  ["dry", forecast(0)],
  ["wet", forecast(25)],
]);

describe("visit jobs", () => {
  it("planned visits of the user's orgs within the days", () => {
    const visits = [
      visit({ id: "first", planned_date: "2026-03-10" }),
      visit({ id: "last", planned_date: "2026-03-19", kind: "inventory", scan_platform: "walk" }),
      visit({ id: "before", planned_date: "2026-03-09" }),
      visit({ id: "after", planned_date: "2026-03-20" }),
      visit({ id: "undated", planned_date: null }),
      visit({ id: "done", status: "captured" }),
      visit({ id: "cancelled", status: "cancelled" }),
      visit({ id: "other org", org_id: "other" }),
      visit({ id: "check", kind: "verification" }),
    ];
    const jobs = visitJobs(visits, new Set([ORG]), "2026-03-10", "2026-03-19");
    expect(jobs.map((j) => j.id)).toEqual(["first", "last", "check"]);
    expect(jobs.every((j) => j.activity === "scan")).toBe(true);
    expect(jobs[1]).toMatchObject({ kind: "inventory", platform: "walk", day: "2026-03-19" });
    expect(jobs[0].href).toBe("/operasyon/ziyaret/first");
  });

  it("today and the next nine days", () => {
    expect(calendarRange("2026-03-10")).toEqual({ from: "2026-03-10", to: "2026-03-19" });
  });
});

it("the robot services have rules (workability-v3)", () => {
  expect(serviceActivity("mowing")).toBe("mowing");
  expect(serviceActivity("spraying")).toBe("spraying");
  expect(serviceActivity("tillage")).toBe("tillage");
  expect(serviceActivity("harvest")).toBeNull();
  expect(serviceActivity(undefined)).toBeNull();
});

describe("job forecasts", () => {
  it("unsuitable first, then by day and parcel", () => {
    const rows = jobForecasts(
      [
        job({ id: "dry later", day: "2026-03-13" }),
        job({ id: "dry", day: "2026-03-11" }),
        job({ id: "wet later", parcelId: "wet", day: "2026-03-12" }),
        job({ id: "wet", parcelId: "wet", activity: "mowing", type: "service" }),
        job({ id: "unknown", parcelId: "none" }),
      ],
      FORECASTS,
    );
    expect(rows.map((r) => [r.job.id, r.day?.verdict ?? null])).toEqual([
      ["wet", "unsuitable"],
      ["wet later", "unsuitable"],
      ["dry", "suitable"],
      ["unknown", null],
      ["dry later", "suitable"],
    ]);
    expect(countVerdict(rows, "unsuitable")).toBe(2);
    expect(countVerdict(rows, "unsuitable", "2026-03-12")).toBe(1);
    expect(countVerdict(rows, "unsuitable", "2026-03-13")).toBe(0);
  });

  it("on foot beside the wheeled verdict when it differs and no platform is set", () => {
    const [open] = jobForecasts([job({ parcelId: "wet" })], FORECASTS);
    expect(open.walk?.verdict).toBe("risky");
    const [atv] = jobForecasts([job({ parcelId: "wet", platform: "atv" })], FORECASTS);
    expect(atv.day?.verdict).toBe("unsuitable");
    expect(atv.walk).toBeNull();
    const [walk] = jobForecasts([job({ parcelId: "wet", platform: "walk" })], FORECASTS);
    expect(walk.day?.verdict).toBe("risky");
    const [same] = jobForecasts([job({})], FORECASTS);
    expect(same.walk).toBeNull();
  });

  it("names the synthetic source only when every forecast shown is synthetic", () => {
    const [row] = jobForecasts([job({})], FORECASTS);
    const synthetic = { ...row, source: "synthetic" };
    const none = { ...row, day: null, source: null };
    expect(jobsSource([synthetic, none])).toBe("synthetic");
    expect(jobsSource([synthetic, { ...row, source: "met_norway" }])).toBeNull();
    expect(jobsSource([none])).toBeNull();
    expect(jobsSource([])).toBeNull();
  });

  it("a day outside the forecast has none", () => {
    const [row] = jobForecasts([job({ day: "2026-03-25" })], FORECASTS);
    expect(row.day).toBeNull();
  });
});
