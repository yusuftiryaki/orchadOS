import { describe, expect, it } from "vitest";
import {
  dockPeaks,
  formatNetworkReport,
  formatReport,
  parseArgs,
  resolveTarget,
  type NetworkReport,
  type Report,
} from "./config";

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

  it("takes commit-today, with --network and nothing else", () => {
    expect(parseArgs(["commit-today"]).command).toBe("commit-today");
    expect(parseArgs(["commit-today", "--network"]).network).toBe(true);
    expect(() => parseArgs(["commit-today", "--hours", "2"])).toThrow(/unknown option/);
    expect(() => parseArgs(["commit-today", "--fast"])).toThrow(/unknown option/);
  });

  it("takes refresh, with --network and nothing else", () => {
    expect(parseArgs(["refresh"]).command).toBe("refresh");
    expect(parseArgs(["refresh", "--network"]).network).toBe(true);
    expect(() => parseArgs(["refresh", "--hours", "2"])).toThrow(/unknown option/);
    expect(() => parseArgs(["refresh", "--parcels", "24"])).toThrow(/unknown option/);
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

  it("takes --network for every command and --approve-relocations with it for run", () => {
    expect(parseArgs(["load", "--network"])).toMatchObject({ network: true });
    expect(parseArgs(["status", "--network"])).toMatchObject({ network: true });
    expect(parseArgs(["run", "--network", "--approve-relocations", "--fast"])).toMatchObject({
      network: true,
      approveRelocations: true,
      fast: true,
    });
    expect(parseArgs(["run"])).toMatchObject({ network: false, approveRelocations: false });
    expect(() => parseArgs(["run", "--approve-relocations"])).toThrow(/needs --network/);
    expect(() => parseArgs(["load", "--approve-relocations", "--network"])).toThrow(
      /unknown option/,
    );
    expect(() => parseArgs(["load", "--network", "--parcels", "24"])).toThrow(/not for --network/);
    expect(() => parseArgs(["run", "--network", "--camera"])).toThrow(/not for --network/);
  });
});

describe("dockPeaks", () => {
  it("counts the robots docked at once per station, an undocking first at the same instant", () => {
    const peaks = dockPeaks(
      [
        { station: "ST-a", from: 0, to: 10 },
        { station: "ST-a", from: 5, to: 20 },
        { station: "ST-a", from: 10, to: null },
        { station: "ST-b", from: 0, to: 1 },
      ],
      30,
    );
    expect(peaks.get("ST-a")).toBe(2);
    expect(peaks.get("ST-b")).toBe(1);
  });
});

describe("formatNetworkReport", () => {
  const report: NetworkReport = {
    since: "2026-12-05T10:00:00Z",
    now: "2026-12-05T11:00:00Z",
    clock: { from: "2026-12-06T04:00:00Z", to: "2026-12-06T16:00:00Z" },
    planner_enabled: true,
    network_enabled: true,
    runs: { total: 3, by_status: { done: 3 }, methods: ["planner-v3"], errors: [] },
    warnings_since: { relocation_proposed: 1 },
    missions: { "transit:done": 4, "service:done": 2 },
    refused_charging: 0,
    robots: [
      {
        name: "Ağ robotu 1",
        home: "Doğu",
        at_station: "Doğu",
        jobs_done: 2,
        transits_done: 4,
        km: 7.5,
        transit_km: 6.01,
        charge_stops: 1,
        dock_trips: 2,
        nights: [{ day: "2026-12-06", station: "Batı" }],
      },
    ],
    stations: [
      { name: "Doğu", kind: "charge", charge_slots: 2, homes: 1, peak_docked: 3, robots_docked: 3 },
    ],
    off_route: {
      transit_missions: 0,
      transit_points: 0,
      dock_trip_points: 0,
      failed_off_route: 0,
      checked_missions: 6,
    },
    relocations: [
      {
        proposed_at: "2026-12-05T10:01:00Z",
        robot: "Ağ robotu 1",
        from_station: "Batı",
        to_station: "Doğu",
        origin: "planner",
        mode: "self",
        status: "done",
        planned_day: "2026-12-06",
        path_km: 6.01,
        charge_stops: 1,
        u_min_target: 900,
        started_at: "2026-12-06T04:00:00Z",
        completed_at: "2026-12-05T10:50:00Z",
      },
    ],
    legs: { "transit:done": 4 },
    transit_with_charge: 1,
    legs_not_done: [{ kind: "transit", status: "skipped", why: "chain", n: 1 }],
    regions: [{ station: "Doğu", jobs_done: 2, area_m2: 9000 }],
    requests: { requested: 1 },
  };

  it("lists robots, stations over their places, off route and relocations", () => {
    const text = formatNetworkReport("fleet-sim status --network", report);
    expect(text).toContain("Ağ robotu 1 (home Doğu, at Doğu): 7.5 km (on transit orders 6.01 km)");
    expect(text).toContain("nights: 12-06 Batı");
    expect(text).toContain("Doğu (charge): 3/2 OVER");
    expect(text).toContain("off route: 0 (");
    expect(text).toContain(
      "Ağ robotu 1: Batı → Doğu (planner, self) done, day 2026-12-06, 6.01 km, 1 charging stop(s)",
    );
    expect(text).toContain("transit skipped: chain 1");
    expect(text).toContain("jobs done by region: Doğu 2");
  });

  it("tells the working hours, evening work and robots not docked at a day's end", () => {
    const text = formatNetworkReport("fleet-sim status --network", {
      ...report,
      work_hours: { start: 7, end: 24 },
      evening_work: { robots: 2, points: 140 },
      off_hours_work: { robots: 0, points: 0 },
      day_end_undocked: [{ robot: "Ağ robotu 1", day: "2026-12-06" }],
    });
    expect(text).toContain(
      "working hours 07:00-24:00; work after 19:00: 2 robot(s), 140 points; outside working hours: 0 points; not docked at the end of a day: Ağ robotu 1 2026-12-06",
    );
    expect(formatNetworkReport("x", report)).not.toContain("working hours");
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
