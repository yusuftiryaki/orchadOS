import { describe, expect, it } from "vitest";
import {
  DEFAULT_SLOT_FNS,
  handleFleetPlanner,
  multiServiceInputs,
  slotInputs,
  verdictsFrom,
  type PlannerDeps,
  type SlotFns,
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
    // workability-v3's hour slots by default: planner-v2.1.
    expect(calls[2].args.p_result).toMatchObject({
      methodVersion: "planner-v2.1",
      assignments: [],
      stats: { workabilityVersion: "workability-v3" },
    });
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

describe("hour slots and light holds (workability-v3, design 2026-12-06-calisma-saatleri §3)", () => {
  const now = "2027-05-10T05:00:00Z";
  const today = "2027-05-10";
  const forecast = {
    parcels: [
      { parcel_id: "p-a", lat: 37.06, lon: 37.39, cell: "c" },
      { parcel_id: "p-s", lat: 37.06, lon: 37.39, cell: "c" },
    ],
    cells: { c: makeCell({ now }) },
  };
  const req = (id: string, over: Record<string, unknown> = {}) => ({
    id,
    number: "H-1",
    parcelId: `p-${id}`,
    createdAt: "2027-04-01T00:00:00Z",
    status: "scheduled",
    scheduledDate: today,
    areaM2: 1200,
    lat: 37.06,
    lon: 37.39,
    siteReady: true,
    hasPrice: true,
    modelIds: ["m"],
    earliest: today,
    deadline: "2027-05-20",
    pinned: false,
    plannedBefore: true,
    inProgress: false,
    ...over,
  });
  const input = {
    ...emptyInput,
    now,
    workEndHour: 24,
    requests: [
      req("a"),
      req("s", {
        activity: "spraying",
        capabilities: [
          { modelId: "m", attachmentModelId: null, areaRateM2H: 600, treesPerH: null },
        ],
      }),
    ],
    assignments: [
      {
        id: "as-a",
        requestId: "a",
        robotId: "r-1",
        startDay: today,
        dayCount: 1,
        slots: [{ day: today, start: "2027-05-10T05:00:00Z", end: "2027-05-10T07:00:00Z" }],
        seq: 1,
        status: "committed",
        locked: false,
        missionId: null,
      },
    ],
  } as unknown as Parameters<typeof slotInputs>[0];
  const calls: { activity: string; parcels: string[]; opts: unknown }[] = [];
  const fns: SlotFns = {
    version: "workability-v3",
    hourSlots: (_f, _now, activity, parcels, opts) => {
      calls.push({ activity, parcels: parcels.map((p) => p.id), opts });
      return Object.fromEntries(
        parcels.map((p) => [
          p.id,
          {
            [today]: {
              verdict: "risky",
              slots: [
                {
                  start: "2027-05-10T12:00:00Z",
                  end: "2027-05-10T15:00:00Z",
                  cls: "ok",
                  codes: [],
                },
              ],
            },
          },
        ]),
      );
    },
    lightDispatchCheck: (_cell, _now, activity) =>
      activity === "mowing" ? { ok: false, holds: ["rain"] } : { ok: true, holds: [] },
  };

  it("nothing without workability-v3's functions (the whole working day); its own by default", () => {
    expect(slotInputs(input, forecast, null)).toEqual({});
    expect(DEFAULT_SLOT_FNS?.version).toBe("workability-v3");
  });

  it("workability-v3's own functions: slots for the parcels, a light check of today's job", () => {
    const out = slotInputs(input, forecast, DEFAULT_SLOT_FNS);
    expect(out.workabilityVersion).toBe("workability-v3");
    const days = out.hourSlotsBy?.mowing?.["p-a"] ?? {};
    expect(Object.keys(days).length).toBeGreaterThan(0);
    // Mowing ends at sunset (about 19:55 local in May at 37° N): every
    // slot ends by 21:00 local.
    for (const slots of Object.values(days))
      for (const sl of slots)
        expect(
          new Date(Date.parse(sl.end) + 3 * 3_600_000).toISOString().slice(11, 16) <= "21:00",
        ).toBe(true);
    expect(out.slotVerdictsBy?.mowing?.["p-a"]).toBeDefined();
    // Today's committed mowing job got the light check (held or not).
    expect(out.lightHolds).toBeTypeOf("object");
  });

  it("slots per activity with their day verdicts, spraying with its hours, holds of today's jobs", () => {
    calls.length = 0;
    const out = slotInputs(input, forecast, fns);
    expect(calls).toEqual([
      { activity: "mowing", parcels: ["p-a"], opts: undefined },
      { activity: "spraying", parcels: ["p-s"], opts: { sprayHours: { s: 2 } } },
    ]);
    expect(out.hourSlotsBy?.mowing?.["p-a"]?.[today]).toHaveLength(1);
    expect(out.slotVerdictsBy?.spraying?.["p-s"]?.[today]).toBe("risky");
    expect(out.lightHolds).toEqual({ a: ["rain"] });
    expect(out.workabilityVersion).toBe("workability-v3");
  });

  it("the run carries the slots: planner-v2.1, the slots' verdicts, the version on its stats", async () => {
    const { calls: rpc, fetchImpl } = fakeDb({
      fleet_planner_claim: [{ run_id: "run-1", input, forecast }],
      fleet_planner_apply: [{ rerun: false }],
    });
    const res = await handleFleetPlanner(post({ org_id: ORG }), { ...deps(fetchImpl), slots: fns });
    expect(res.status).toBe(200);
    const result = rpc.find((c) => c.name === "fleet_planner_apply")?.args.p_result as {
      methodVersion: string;
      stats: Record<string, unknown>;
      warnings: { code: string; detail: Record<string, unknown> }[];
    };
    expect(result.methodVersion).toBe("planner-v2.1");
    expect(result.stats.workabilityVersion).toBe("workability-v3");
  });
});

describe("review fixes (package P): workability-v3 near the end of the window", () => {
  // The fixture's mowing window on 10 May 2027 ends at 19:00 local; at
  // 17:10 one hour is left (18:00-19:00): the day is unsuitable for it, the
  // hour still a slot (before: no slot, every robot at work paused).
  const now = "2027-05-10T14:10:00Z";
  const today = "2027-05-10";
  const forecast = {
    parcels: [{ parcel_id: "p-a", lat: 37.06, lon: 37.39, cell: "c" }],
    cells: { c: makeCell({ now: "2027-05-10T05:00:00Z" }) },
  };
  const req = {
    id: "a",
    number: "H-1",
    parcelId: "p-a",
    createdAt: "2027-04-01T00:00:00Z",
    status: "scheduled",
    scheduledDate: today,
    areaM2: 1200,
    lat: 37.06,
    lon: 37.39,
    siteReady: true,
    hasPrice: true,
    modelIds: ["m"],
    earliest: today,
    deadline: "2027-05-20",
    pinned: false,
    plannedBefore: true,
    inProgress: false,
  };

  it("the hours left of today are slots even when the day is unsuitable for them", () => {
    const input = {
      ...emptyInput,
      now,
      workEndHour: 24,
      requests: [req],
    } as unknown as Parameters<typeof slotInputs>[0];
    const out = slotInputs(input, forecast, DEFAULT_SLOT_FNS);
    const todaySlots = out.hourSlotsBy?.mowing?.["p-a"]?.[today] ?? [];
    expect(todaySlots.length).toBeGreaterThan(0);
    for (const s of todaySlots) expect(Date.parse(s.start)).toBeGreaterThanOrEqual(Date.parse(now));
  });

  it("a job past its days paused by the planner gets the light check; spraying hours count refills", () => {
    const calls: string[] = [];
    const fns: SlotFns = {
      version: "workability-v3",
      hourSlots: () => ({}),
      lightDispatchCheck: (_c, _n, activity) => {
        calls.push(activity);
        return { ok: false, holds: ["rain"] };
      },
    };
    let sprayHoursSeen: unknown;
    const spy: SlotFns = {
      ...fns,
      hourSlots: (_f, _n, activity, _p, opts) => {
        if (activity === "spraying") sprayHoursSeen = opts?.sprayHours;
        return {};
      },
    };
    const input = {
      ...emptyInput,
      now,
      workEndHour: 24,
      robots: [
        {
          id: "r-1",
          modelId: "m",
          tankL: 100,
          openMission: { missionId: "m-1", requestId: "a", status: "paused", pausedBy: "planner" },
        },
      ],
      requests: [
        req,
        {
          ...req,
          id: "s",
          parcelId: "p-a",
          activity: "spraying",
          capabilities: [
            { modelId: "m", attachmentModelId: null, areaRateM2H: 600, treesPerH: null },
            { modelId: "m2", attachmentModelId: null, areaRateM2H: 1200, treesPerH: null },
          ],
          spray: { mixL: 250 },
        },
      ],
      assignments: [
        {
          id: "as-a",
          requestId: "a",
          robotId: "r-1",
          startDay: "2027-05-09",
          dayCount: 1,
          slots: [
            { day: "2027-05-09", start: "2027-05-09T05:00:00Z", end: "2027-05-09T15:00:00Z" },
          ],
          seq: 1,
          status: "dispatched",
          locked: false,
          missionId: "m-1",
        },
      ],
    } as unknown as Parameters<typeof slotInputs>[0];
    expect(slotInputs(input, forecast, fns).lightHolds).toEqual({ a: ["rain"] });
    expect(calls).toEqual(["mowing"]);
    slotInputs(input, forecast, spy);
    // 1200 m² at the slowest rate (600 m²/h): 2 h; 250 L in 100 L tanks: 2
    // refill trips of 45 minutes: 3.5 h.
    expect(sprayHoursSeen).toEqual({ s: 3.5 });
  });
});
