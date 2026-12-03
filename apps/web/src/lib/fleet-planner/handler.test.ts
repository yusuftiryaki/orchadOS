import { describe, expect, it } from "vitest";
import {
  handleFleetPlanner,
  multiServiceInputs,
  verdictsFrom,
  type PlannerDeps,
} from "../../../../../supabase/functions/_shared/planner/handler.ts";
import { makeCell } from "../../../tests/workability-forecast";

// The fleet-planner Edge Function's handling with a mocked fetch: who may
// call it, the claim -> plan -> apply round, reruns and failures.

const ENV = {
  SUPABASE_URL: "http://db.test",
  SUPABASE_SERVICE_ROLE_KEY: "service",
  ORCHADOS_CRON_SECRET: "secret",
};
const ORG = "fe000000-0000-4000-8000-000000000001";

const emptyInput = {
  now: "2027-05-10T05:00:00Z",
  mode: "event",
  commit: false,
  horizonDays: 14,
  workStartHour: 7,
  workEndHour: 19,
  nightlyDone: false,
  stations: [],
  robots: [],
  requests: [],
  assignments: [],
};

function post(
  body: unknown,
  headers: Record<string, string> = { "x-orchados-cron-secret": "secret" },
) {
  return new Request("http://edge.test/fleet-planner", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

function fakeDb(answers: Record<string, unknown[]>) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const fetchImpl = async (url: string, init?: RequestInit) => {
    const name = url.split("/rpc/")[1];
    calls.push({ name, args: JSON.parse(String(init?.body ?? "{}")) });
    const next = answers[name]?.shift();
    if (next instanceof Error)
      return new Response(JSON.stringify({ message: next.message }), { status: 400 });
    return new Response(JSON.stringify(next ?? null), { status: 200 });
  };
  return { calls, fetchImpl };
}

function deps(fetchImpl: PlannerDeps["fetchImpl"]): PlannerDeps {
  return { env: ENV, fetchImpl, log: () => undefined };
}

// A demo visitor's access token (unsigned; only the claims are read).
function demoToken() {
  const part = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${part({ alg: "none" })}.${part({ app_metadata: { demo: true } })}.x`;
}

describe("fleet-planner Edge Function", () => {
  it("opens only with the cron secret; a demo token is refused first", async () => {
    const { calls, fetchImpl } = fakeDb({});
    const d = deps(fetchImpl);
    expect((await handleFleetPlanner(post({}, {}), d)).status).toBe(401);
    expect(
      (await handleFleetPlanner(post({}, { "x-orchados-cron-secret": "wrong" }), d)).status,
    ).toBe(401);
    const demo = await handleFleetPlanner(
      post({}, { "x-orchados-cron-secret": "secret", authorization: `Bearer ${demoToken()}` }),
      d,
    );
    expect(demo.status).toBe(403);
    expect(await demo.json()).toEqual({ error: "demo_read_only" });
    expect(
      (await handleFleetPlanner(new Request("http://edge.test", { method: "GET" }), d)).status,
    ).toBe(405);
    expect((await handleFleetPlanner(post({ trigger: "boom" }), d)).status).toBe(400);
    expect((await handleFleetPlanner(post({ org_id: "not-a-uuid" }), d)).status).toBe(400);
    expect(calls).toEqual([]);
  });

  it("plans every org with the planner on, and again when the apply asks for a rerun", async () => {
    const { calls, fetchImpl } = fakeDb({
      fleet_planner_orgs: [[ORG]],
      fleet_planner_claim: [
        { run_id: "run-1", input: emptyInput, forecast: { parcels: [], cells: {} } },
        { run_id: "run-2", input: emptyInput, forecast: { parcels: [], cells: {} } },
      ],
      fleet_planner_apply: [{ rerun: true }, { rerun: false }],
    });
    const res = await handleFleetPlanner(post({ trigger: "tick" }), deps(fetchImpl));
    expect(res.status).toBe(200);
    expect(calls.map((c) => c.name)).toEqual([
      "fleet_planner_orgs",
      "fleet_planner_claim",
      "fleet_planner_apply",
      "fleet_planner_claim",
      "fleet_planner_apply",
    ]);
    expect(calls[1].args).toEqual({ p_org_id: ORG, p_trigger: "tick" });
    // The rerun is an event run.
    expect(calls[3].args).toEqual({ p_org_id: ORG, p_trigger: "event" });
    expect(calls[2].args.p_run_id).toBe("run-1");
    expect(calls[2].args.p_result).toMatchObject({ methodVersion: "planner-v2", assignments: [] });
  });

  it("stops when the claim is skipped, and closes a run that failed", async () => {
    const skipped = fakeDb({ fleet_planner_claim: [{ skipped: "busy" }] });
    const res = await handleFleetPlanner(
      post({ trigger: "event", org_id: ORG }),
      deps(skipped.fetchImpl),
    );
    expect(await res.json()).toEqual({ runs: [{ org_id: ORG, run_id: null, skipped: "busy" }] });

    const failing = fakeDb({
      fleet_planner_claim: [{ run_id: "run-1", input: emptyInput, forecast: {} }],
      fleet_planner_apply: [new Error("invalid_input")],
      fleet_planner_fail: [null],
    });
    const out = await handleFleetPlanner(post({ org_id: ORG }), deps(failing.fetchImpl));
    expect(out.status).toBe(500);
    expect(failing.calls.at(-1)).toEqual({
      name: "fleet_planner_fail",
      args: { p_run_id: "run-1", p_error: "invalid_input" },
    });
  });
});

describe("verdicts from work_forecast", () => {
  it("gives workability-v1's mowing verdict per parcel and day; nothing without a forecast", () => {
    const now = "2027-05-10T05:00:00Z";
    const cell = makeCell({ now });
    const out = verdictsFrom(
      {
        parcels: [
          { parcel_id: "p1", lat: 37.07, lon: 37.38, cell: "37.1,37.4" },
          { parcel_id: "p2", lat: null, lon: null, cell: null },
          { parcel_id: "p3", lat: 37.07, lon: 37.38, cell: "broken" },
        ],
        cells: { "37.1,37.4": cell, broken: { steps: "no" } },
      },
      now,
    );
    expect(Object.keys(out)).toEqual(["p1"]);
    expect(out.p1["2027-05-11"]).toBe("suitable");
    expect(Object.keys(out.p1)).toHaveLength(10);
  });
});

describe("multi-service inputs", () => {
  const now = "2027-05-10T05:00:00Z";
  const forecast = (w: number) => ({
    parcels: [{ parcel_id: "p-s", lat: 37.07, lon: 37.38, cell: "c" }],
    cells: { c: makeCell({ now, base: { w } }) },
  });
  const request = {
    id: "s",
    parcelId: "p-s",
    activity: "spraying",
    spray: { prescription: "approved" },
  } as unknown as (typeof emptyInput)["requests"][number];
  const assignment = {
    id: "a",
    requestId: "s",
    robotId: "r",
    startDay: "2027-05-10",
    dayCount: 1,
    slots: [{ day: "2027-05-10", start: "2027-05-10T06:00:00Z", end: "2027-05-10T08:00:00Z" }],
    seq: 1,
    status: "committed",
    locked: false,
    missionId: null,
  } as unknown as (typeof emptyInput)["assignments"][number];
  const input = { ...emptyInput, requests: [request], assignments: [assignment] } as never;

  it("gives spraying verdicts for spraying parcels only", () => {
    const out = multiServiceInputs(input, forecast(4.5));
    expect(Object.keys(out.verdictsBy ?? {})).toEqual(["spraying"]);
    expect(out.verdictsBy?.spraying?.["p-s"]?.["2027-05-11"]).toBe("unsuitable");
    expect(verdictsFrom(forecast(4.5), now)["p-s"]["2027-05-11"]).toBe("suitable");
  });

  it("holds today's spraying when the hours of the job are windy", () => {
    expect(multiServiceInputs(input, forecast(4.5)).sprayHolds).toEqual({ s: ["wind"] });
    expect(multiServiceInputs(input, forecast(1.5)).sprayHolds).toEqual({});
    expect(multiServiceInputs(input, undefined).sprayHolds).toEqual({ s: ["forecast_missing"] });
  });
});
