import { describe, expect, it, vi } from "vitest";
import {
  envFrom,
  handleWeatherForecast,
  MET_URL,
  requestUrl,
  RUN_BUDGET_MS,
  type ForecastDeps,
  type Target,
} from "../../../../../supabase/functions/_shared/forecast/handler.ts";
import { METHOD_VERSION } from "../../../../../supabase/functions/_shared/forecast/parse.ts";
import { sampleForecast } from "./sample";

// The weather-forecast Edge Function with a mocked fetch; nothing leaves the process.

const ENV = {
  SUPABASE_URL: "http://kong:8000",
  SUPABASE_SERVICE_ROLE_KEY: "service",
  ORCHADOS_CRON_SECRET: "cron-local",
  WEATHER_FORECAST_USER_AGENT: "forecast-test/1.0 contact.example.test",
};
const NOW = new Date("2026-11-29T22:23:05Z");
const LAST_MODIFIED = "Sun, 29 Nov 2026 22:10:11 GMT";
const VALIDITY = {
  expires: "Sun, 29 Nov 2026 22:41:48 GMT",
  "last-modified": LAST_MODIFIED,
};

const target = (overrides: Partial<Target> = {}): Target => ({
  grid_lat: 37.1,
  grid_lon: 37.4,
  elevation_m: 841.6,
  last_modified: null,
  ...overrides,
});

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });

interface Call {
  url: string;
  headers: Headers;
  body: unknown;
}

// Answers the database calls; `met` answers the n-th MET Norway request.
function setup(
  targets: Target[],
  met: (n: number, init?: RequestInit) => Response | Promise<Response>,
  options: { deps?: Partial<ForecastDeps>; record?: (payload: Payload) => Response } = {},
) {
  const calls: Call[] = [];
  const logs: string[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const fetchImpl = async (url: string, init?: RequestInit): Promise<Response> => {
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : null;
    calls.push({ url, headers: new Headers(init?.headers), body });
    if (url.endsWith("/rpc/forecast_claim_targets")) return json(targets);
    if (url.endsWith("/rpc/record_weather_forecast")) {
      return options.record?.(body.p_payload) ?? json({ inserted: true });
    }
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    try {
      return await met(calls.filter((c) => c.url.startsWith(MET_URL)).length - 1, init);
    } finally {
      inFlight--;
    }
  };
  const deps: ForecastDeps = {
    env: ENV,
    fetchImpl,
    now: () => NOW,
    log: (code) => logs.push(code),
    ...options.deps,
  };
  return {
    deps,
    logs,
    calls,
    met: () => calls.filter((c) => c.url.startsWith(MET_URL)),
    recorded: () =>
      calls
        .filter((c) => c.url.endsWith("/rpc/record_weather_forecast"))
        .map((c) => (c.body as { p_payload: Payload }).p_payload),
    maxInFlight: () => maxInFlight,
  };
}
type Payload = Record<string, unknown>;

const post = (headers: Record<string, string> = { "x-orchados-cron-secret": "cron-local" }) =>
  new Request("http://edge/functions/v1/weather-forecast", { method: "POST", headers, body: "{}" });

async function run(s: ReturnType<typeof setup>) {
  const res = await handleWeatherForecast(post(), s.deps);
  return { status: res.status, body: await res.json() };
}

describe("caller checks", () => {
  it("accepts only POST", async () => {
    const s = setup([], () => json({}));
    const res = await handleWeatherForecast(new Request("http://edge/x"), s.deps);
    expect(res.status).toBe(405);
    expect(s.calls).toHaveLength(0);
  });

  it("accepts only the cron secret, never a user's or the service role's token", async () => {
    for (const headers of [
      {},
      { "x-orchados-cron-secret": "wrong" },
      { "x-orchados-cron-secret": "" },
      { authorization: "Bearer service" },
    ] as Record<string, string>[]) {
      const s = setup([target()], () => json({}));
      const res = await handleWeatherForecast(post(headers), s.deps);
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "unauthorized" });
      expect(s.calls).toHaveLength(0);
    }
  });

  it("is closed when no cron secret is configured", async () => {
    const s = setup([target()], () => json({}), {
      deps: { env: { ...ENV, ORCHADOS_CRON_SECRET: undefined } },
    });
    const res = await handleWeatherForecast(post({ "x-orchados-cron-secret": "" }), s.deps);
    expect(res.status).toBe(401);
    expect(s.calls).toHaveLength(0);
  });

  it("claims and requests nothing without a User-Agent", async () => {
    for (const value of [undefined, "", "  "]) {
      const s = setup([target()], () => json({}), {
        deps: { env: { ...ENV, WEATHER_FORECAST_USER_AGENT: value } },
      });
      expect(await run(s)).toEqual({ status: 503, body: { error: "not_configured" } });
      expect(s.calls).toHaveLength(0);
    }
  });

  it("reads its environment by name", () => {
    expect(envFrom((key) => `v:${key}`)).toEqual({
      SUPABASE_URL: "v:SUPABASE_URL",
      SUPABASE_SERVICE_ROLE_KEY: "v:SUPABASE_SERVICE_ROLE_KEY",
      ORCHADOS_CRON_SECRET: "v:ORCHADOS_CRON_SECRET",
      WEATHER_FORECAST_USER_AGENT: "v:WEATHER_FORECAST_USER_AGENT",
    });
  });
});

describe("request", () => {
  it("sends the cell centre, the elevation and the User-Agent, nothing else", async () => {
    const s = setup([target()], () => json(sampleForecast(), 200, VALIDITY));
    await run(s);
    expect(s.met()).toHaveLength(1);
    expect(s.met()[0].url).toBe(`${MET_URL}?lat=37.1&lon=37.4&altitude=842`);
    expect([...s.met()[0].headers.keys()].sort()).toEqual(["accept", "user-agent"]);
    expect(s.met()[0].headers.get("user-agent")).toBe(ENV.WEATHER_FORECAST_USER_AGENT);
  });

  it("formats coordinates with at most four decimals", () => {
    expect(requestUrl({ grid_lat: 37, grid_lon: 37.5, elevation_m: null })).toBe(
      `${MET_URL}?lat=37&lon=37.5`,
    );
    expect(requestUrl({ grid_lat: 37.123456, grid_lon: -0.1, elevation_m: 0 })).toBe(
      `${MET_URL}?lat=37.1235&lon=-0.1&altitude=0`,
    );
    // 0.1 steps of doubles.
    expect(requestUrl({ grid_lat: 0.1 * 3, grid_lon: 37.400000000000006, elevation_m: null })).toBe(
      `${MET_URL}?lat=0.3&lon=37.4`,
    );
  });

  it("sends the stored Last-Modified back unchanged", async () => {
    const s = setup([target({ last_modified: LAST_MODIFIED })], () =>
      json(sampleForecast(), 200, VALIDITY),
    );
    await run(s);
    expect(s.met()[0].headers.get("if-modified-since")).toBe(LAST_MODIFIED);
  });

  it("requests one cell at a time", async () => {
    const s = setup(
      [target(), target({ grid_lat: 37.2 }), target({ grid_lat: 37.3 })],
      async () => {
        await new Promise((resolve) => setTimeout(resolve, 1));
        return json(sampleForecast(), 200, VALIDITY);
      },
    );
    expect((await run(s)).body).toEqual({ claimed: 3, recorded: 3, not_modified: 0, failed: 0 });
    expect(s.maxInFlight()).toBe(1);
    expect(s.met().map((c) => new URL(c.url).searchParams.get("lat"))).toEqual([
      "37.1",
      "37.2",
      "37.3",
    ]);
  });

  it("claims at most 20 cells with the service role", async () => {
    const s = setup([], () => json({}));
    expect(await run(s)).toEqual({
      status: 200,
      body: { claimed: 0, recorded: 0, not_modified: 0, failed: 0 },
    });
    expect(s.calls).toHaveLength(1);
    expect(s.calls[0].body).toEqual({ p_limit: 20 });
    expect(s.calls[0].headers.get("authorization")).toBe("Bearer service");
  });
});

describe("outcomes", () => {
  it("200: records the parsed run", async () => {
    const s = setup([target()], () => json(sampleForecast(), 200, VALIDITY));
    expect((await run(s)).body).toEqual({ claimed: 1, recorded: 1, not_modified: 0, failed: 0 });
    expect(s.recorded()).toEqual([
      {
        source: "met_norway",
        grid_lat: 37.1,
        grid_lon: 37.4,
        status: "ok",
        http_status: 200,
        expires_at: "2026-11-29T22:41:48.000Z",
        last_modified: LAST_MODIFIED,
        fetched_at: "2026-11-29T22:23:05.000Z",
        issued_at: "2026-11-29T19:19:20Z",
        elevation_m: 842,
        method_version: METHOD_VERSION,
        steps: expect.arrayContaining([expect.objectContaining({ h: 6, p: 1.8 })]),
      },
    ]);
    expect(s.logs).toEqual([]);
  });

  it("203: the same, with a warning", async () => {
    const s = setup([target()], () => json(sampleForecast(), 203, VALIDITY));
    expect((await run(s)).body).toMatchObject({ recorded: 1, failed: 0 });
    expect(s.recorded()[0]).toMatchObject({ status: "ok", http_status: 203 });
    expect(s.logs).toEqual(["deprecated_version"]);
  });

  it("304: not_modified", async () => {
    const s = setup([target({ last_modified: LAST_MODIFIED })], () => {
      return new Response(null, { status: 304, headers: VALIDITY });
    });
    expect((await run(s)).body).toEqual({ claimed: 1, recorded: 0, not_modified: 1, failed: 0 });
    expect(s.recorded()).toEqual([
      {
        source: "met_norway",
        grid_lat: 37.1,
        grid_lon: 37.4,
        status: "not_modified",
        http_status: 304,
        expires_at: "2026-11-29T22:41:48.000Z",
        last_modified: LAST_MODIFIED,
        fetched_at: "2026-11-29T22:23:05.000Z",
      },
    ]);
  });

  it("missing or unreadable validity headers become null", async () => {
    const s = setup([target()], () => json(sampleForecast(), 200, { expires: "soon" }));
    await run(s);
    expect(s.recorded()[0]).toMatchObject({ expires_at: null, last_modified: null });
  });

  it.each([
    [403, "forbidden"],
    [429, "rate_limited"],
  ])("%i: records %s and ends the run", async (status, error) => {
    const s = setup([target(), target({ grid_lat: 37.2 }), target({ grid_lat: 37.3 })], (n) =>
      n === 0 ? json(sampleForecast(), 200, VALIDITY) : new Response("no", { status }),
    );
    expect((await run(s)).body).toEqual({ claimed: 3, recorded: 1, not_modified: 0, failed: 1 });
    expect(s.met()).toHaveLength(2);
    expect(s.recorded()[1]).toEqual({
      source: "met_norway",
      grid_lat: 37.2,
      grid_lon: 37.4,
      status: "error",
      http_status: status,
      error,
      fetched_at: "2026-11-29T22:23:05.000Z",
    });
    expect(s.logs).toEqual([error]);
  });

  it("other statuses: an error, the run goes on", async () => {
    const s = setup([target(), target({ grid_lat: 37.2 })], (n) =>
      n === 0
        ? new Response("bad gateway", { status: 502 })
        : json(sampleForecast(), 200, VALIDITY),
    );
    expect((await run(s)).body).toEqual({ claimed: 2, recorded: 1, not_modified: 0, failed: 1 });
    expect(s.recorded()[0]).toMatchObject({ status: "error", http_status: 502, error: "http_502" });
  });

  it("an unreadable body: parse_error", async () => {
    for (const body of ["<html>", "{}", ""]) {
      const s = setup([target()], () => new Response(body, { status: 200, headers: VALIDITY }));
      expect((await run(s)).body).toMatchObject({ recorded: 0, failed: 1 });
      expect(s.recorded()).toEqual([
        {
          source: "met_norway",
          grid_lat: 37.1,
          grid_lon: 37.4,
          status: "error",
          http_status: 200,
          error: "parse_error",
          fetched_at: "2026-11-29T22:23:05.000Z",
        },
      ]);
    }
  });

  const aborted = (init?: RequestInit) =>
    new Promise<never>((_, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
    });

  it("no answer in time: timeout, the run goes on", async () => {
    const s = setup(
      [target(), target({ grid_lat: 37.2 })],
      (n, init) => (n === 0 ? aborted(init) : json(sampleForecast(), 200, VALIDITY)),
      { deps: { timeoutMs: 5 } },
    );
    expect((await run(s)).body).toEqual({ claimed: 2, recorded: 1, not_modified: 0, failed: 1 });
    expect(s.recorded()[0]).toMatchObject({ status: "error", error: "timeout" });
    expect(s.logs).toEqual(["timeout"]);
  });

  it("the timeout covers the body and is 10 seconds", async () => {
    vi.useFakeTimers();
    try {
      const s = setup([target()], (_, init) => {
        const res = json(sampleForecast(), 200, VALIDITY);
        res.text = () => aborted(init);
        return res;
      });
      const done = run(s);
      await vi.advanceTimersByTimeAsync(9_999);
      expect(s.recorded()).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(1);
      expect((await done).body).toMatchObject({ failed: 1 });
      expect(s.recorded()[0]).toMatchObject({ http_status: 200, error: "timeout" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("a network failure: network_error", async () => {
    const s = setup([target()], () => Promise.reject(new Error("dns: api.met.no")));
    expect((await run(s)).body).toMatchObject({ failed: 1 });
    expect(s.recorded()[0]).toMatchObject({ status: "error", error: "network_error" });
    expect(s.recorded()[0]).not.toHaveProperty("http_status");
  });

  it("starts no new request after the run budget", async () => {
    let clock = NOW.getTime();
    const s = setup(
      [target(), target({ grid_lat: 37.2 })],
      () => {
        clock += RUN_BUDGET_MS + 1;
        return json(sampleForecast(), 200, VALIDITY);
      },
      { deps: { now: () => new Date(clock) } },
    );
    expect((await run(s)).body).toEqual({ claimed: 2, recorded: 1, not_modified: 0, failed: 0 });
    expect(s.logs).toEqual(["run_budget"]);
  });
});

describe("database failures", () => {
  it("a failed claim: 500, no request", async () => {
    const s = setup([], () => json({}));
    s.deps.fetchImpl = async () => json({ message: "permission denied for function x" }, 403);
    expect(await run(s)).toEqual({ status: 500, body: { error: "failed" } });
    expect(s.logs).toEqual(["claim_http_403"]);
  });

  it("an unreachable database: 500", async () => {
    const s = setup([], () => json({}));
    s.deps.fetchImpl = () => Promise.reject(new Error("connect http://kong:8000"));
    expect(await run(s)).toEqual({ status: 500, body: { error: "failed" } });
    expect(s.logs).toEqual(["claim_unreachable"]);
  });

  it("a refused run is recorded as an error of the cell", async () => {
    const s = setup(
      [target(), target({ grid_lat: 37.2 })],
      () => json(sampleForecast(), 200, VALIDITY),
      {
        record: (payload) =>
          payload.status === "ok" && payload.grid_lat === 37.1
            ? json({ message: "invalid_input", details: "steps[0].t" }, 400)
            : json({ inserted: true }),
      },
    );
    expect((await run(s)).body).toEqual({ claimed: 2, recorded: 1, not_modified: 0, failed: 1 });
    expect(s.recorded().map((p) => [p.grid_lat, p.status, p.error ?? null])).toEqual([
      [37.1, "ok", null],
      [37.1, "error", "record_failed"],
      [37.2, "ok", null],
    ]);
    expect(s.logs).toEqual(["record_invalid_input"]);
  });
});

it("logs carry codes only: no coordinates, User-Agent or body", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
  try {
    const s = setup([target()], () => new Response("37.1 37.4", { status: 403 }));
    delete s.deps.log;
    await run(s);
    expect(error.mock.calls).toEqual([["weather-forecast: forbidden"]]);
  } finally {
    error.mockRestore();
  }
});
