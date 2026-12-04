import { describe, expect, it } from "vitest";
import { formatReport, parseArgs, resolveTarget, type Report } from "./config";

const TEST = "https://testref0000000000.supabase.co";
const PILOT = "https://pilotref000000000.supabase.co";
const POOLER =
  "postgresql://postgres.testref0000000000@aws-0-eu-central-1.pooler.supabase.com:5432/postgres";

describe("resolveTarget", () => {
  it("accepts the local stack", () => {
    expect(
      resolveTarget({
        SUPABASE_URL: "http://127.0.0.1:54321",
        FLEET_SIM_DB_URL: "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
      }),
    ).toEqual({ kind: "local" });
  });

  it("accepts the test project over its pooler or its direct host", () => {
    expect(
      resolveTarget({ SUPABASE_URL: TEST, FLEET_SIM_DB_URL: POOLER, PILOT_SUPABASE_URL: PILOT }),
    ).toEqual({ kind: "hosted", ref: "testref0000000000" });
    expect(
      resolveTarget({
        SUPABASE_URL: TEST,
        FLEET_SIM_DB_URL: "postgresql://postgres@db.testref0000000000.supabase.co:5432/postgres",
        PILOT_SUPABASE_URL: PILOT,
      }).kind,
    ).toBe("hosted");
  });

  it("refuses the pilot, by its API URL or its database", () => {
    expect(() =>
      resolveTarget({
        SUPABASE_URL: PILOT,
        FLEET_SIM_DB_URL: POOLER.replace("testref0000000000", "pilotref000000000"),
        PILOT_SUPABASE_URL: PILOT,
      }),
    ).toThrow(/pilot/);
    expect(() =>
      resolveTarget({
        SUPABASE_URL: TEST,
        FLEET_SIM_DB_URL: POOLER.replace("testref0000000000", "pilotref000000000"),
        PILOT_SUPABASE_URL: PILOT,
      }),
    ).toThrow(/pilot/);
  });

  it("needs the pilot's URL for a hosted project", () => {
    expect(() => resolveTarget({ SUPABASE_URL: TEST, FLEET_SIM_DB_URL: POOLER })).toThrow(
      /PILOT_SUPABASE_URL/,
    );
  });

  it("refuses a database of another project, or a mixed target", () => {
    expect(() =>
      resolveTarget({
        SUPABASE_URL: TEST,
        FLEET_SIM_DB_URL: POOLER.replace("testref0000000000", "otherref00000000"),
        PILOT_SUPABASE_URL: PILOT,
      }),
    ).toThrow(/not SUPABASE_URL's project/);
    expect(() =>
      resolveTarget({
        SUPABASE_URL: "http://127.0.0.1:54321",
        FLEET_SIM_DB_URL: POOLER,
        PILOT_SUPABASE_URL: PILOT,
      }),
    ).toThrow(/same stack/);
    expect(() => resolveTarget({ SUPABASE_URL: TEST })).toThrow(/required/);
  });
});

describe("parseArgs", () => {
  it("has the defaults of the design", () => {
    expect(parseArgs(["run"])).toMatchObject({
      command: "run",
      hours: 4,
      fast: false,
      prepTanks: "auto",
      camera: false,
    });
    expect(parseArgs(["load"])).toMatchObject({ parcels: 24, robots: 4 });
  });

  it("takes hours up to 5.5", () => {
    expect(parseArgs(["run", "--hours", "5.5", "--fast"])).toMatchObject({
      hours: 5.5,
      fast: true,
    });
    expect(parseArgs(["run", "--hours", "0.01"]).hours).toBe(0.01);
    for (const bad of ["6", "0", "-1", "x"]) {
      expect(() => parseArgs(["run", "--hours", bad])).toThrow(/--hours/);
    }
  });

  it("refuses unknown commands and options", () => {
    expect(() => parseArgs([])).toThrow(/usage/);
    expect(() => parseArgs(["purge"])).toThrow(/usage/);
    expect(() => parseArgs(["status", "--hours", "2"])).toThrow(/unknown option/);
    expect(() => parseArgs(["load", "--parcels", "40"])).toThrow(/--parcels/);
  });

  it("takes --camera for run only", () => {
    expect(parseArgs(["run", "--camera"]).camera).toBe(true);
    expect(() => parseArgs(["load", "--camera"])).toThrow(/unknown option/);
  });

  it("takes --prep-tanks auto or off for run only", () => {
    expect(parseArgs(["run", "--prep-tanks", "off"]).prepTanks).toBe("off");
    expect(() => parseArgs(["run", "--prep-tanks", "maybe"])).toThrow(/--prep-tanks/);
    expect(() => parseArgs(["load", "--prep-tanks", "off"])).toThrow(/unknown option/);
  });
});

describe("formatReport", () => {
  const report: Report = {
    since: "2026-12-04T05:00:00+00:00",
    now: "2026-12-04T09:00:00+00:00",
    planner_enabled: true,
    runs: {
      total: 3,
      by_status: { done: 3 },
      nightly: 0,
      errors: [],
      last: [
        {
          started_at: "2026-12-04T08:50:00+00:00",
          trigger: "tick",
          mode: "event",
          status: "done",
          commit_day: null,
          error: null,
        },
      ],
    },
    assignments: [{ start_day: "2026-12-04", status: "done", n: 2 }],
    warnings_last_run: { robot_offline: 1 },
    warnings_since: {},
    missions: { done: 2 },
    robots: [
      {
        name: "Sim robot 1",
        active: true,
        mission_state: "idle",
        received_at: "2026-12-04T08:59:00+00:00",
        done: 2,
      },
    ],
    requests: { done: 2, scheduled: 10 },
    services: [
      {
        code: "spraying",
        open: 1,
        missions: { done: 1 },
        trees_done: 0,
        refills: 1,
        remote_min: 0,
        applications: 1,
        tanks_today: { used: 2 },
        warnings: { prep_missing: 1 },
      },
      {
        code: "harvest_helper",
        open: 0,
        missions: { done: 1 },
        trees_done: 0,
        refills: 0,
        remote_min: 120,
        applications: 0,
        tanks_today: {},
        warnings: {},
      },
    ],
    forecast: { runs: 0, last_fetched_at: null, last_day: null },
  };

  it("says what ran, what was done and what is missing", () => {
    const text = formatReport("fleet-sim run", report, [
      { name: "Sim robot 1", done: 2, aborted: 0, errors: 0 },
    ]);
    expect(text).toContain("plan runs: 3 (done 3)");
    expect(text).toContain("missions: done 2");
    expect(text).toContain("2026-12-04 done 2");
    expect(text).toContain("warnings of the last plan: robot_offline 1");
    expect(text).toContain("this run done 2");
    expect(text).toContain("no forecast yet");
  });

  it("lists the services and the tank preparation", () => {
    const text = formatReport("fleet-sim run", report, undefined, {
      mode: "off",
      missing: 2,
      recorded: 0,
      errors: [],
    });
    expect(text).toContain(
      "spraying: open 1; missions done 1; refills 1, application records 1, tanks today: used 2; warnings prep_missing 1",
    );
    expect(text).toContain("harvest_helper: open 0; missions done 1; remote 120 min");
    expect(text).toContain("2 missing at the start, left to /operasyon/istasyon");
  });
});
