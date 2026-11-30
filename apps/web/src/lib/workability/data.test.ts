import { describe, expect, it, vi } from "vitest";
import type { Client } from "@/lib/supabase/types";
import { makeCell, PLACE } from "../../../tests/workability-forecast";
import { loadWorkDays, loadWorkForecast, workDays } from "./data";
import { parseWorkForecast } from "./schema";

const NOW = "2026-03-10T03:00:00+00:00";
const P1 = "c0000000-0000-4000-8000-000000000001";
const P2 = "c0000000-0000-4000-8000-000000000002";

function answer(over: Record<string, unknown> = {}) {
  return {
    as_of: NOW,
    parcels: [
      { parcel_id: P1, ...PLACE, cell: "37.1,37.4" },
      { parcel_id: P2, lat: null, lon: null, cell: null },
    ],
    cells: { "37.1,37.4": makeCell({ now: NOW }) },
    ...over,
  };
}

type Args = { p_parcel_ids: string[]; p_as_of?: string };

function client(reply: (args: Args) => Promise<{ data: unknown; error: unknown }>) {
  const rpc = vi.fn((_fn: string, args: Args) => ({ abortSignal: () => reply(args) }));
  return { supabase: { rpc } as unknown as Client, rpc };
}

const ok = (data: unknown) => client(async () => ({ data, error: null }));

describe("parseWorkForecast", () => {
  it("takes the contract's shape", () => {
    const map = parseWorkForecast(answer());
    expect(map?.get(P1)?.cell?.steps.length).toBeGreaterThan(60);
    expect(map?.get(P1)?.asOf).toBe(NOW);
    expect(map?.get(P2)).toEqual({ asOf: NOW, lat: null, lon: null, cell: null });
  });

  it("a cell without a run", () => {
    const cell = {
      source: null,
      issued_at: null,
      fetched_at: null,
      elevation_m: null,
      steps: [],
      recent: [],
      rain: [],
    };
    const map = parseWorkForecast(answer({ cells: { "37.1,37.4": cell } }));
    expect(map?.get(P1)?.cell).toEqual(cell);
    expect(workDays(map?.get(P1), "scan")).toBeNull();
  });

  it("drops only the bad cell", () => {
    const bad = [
      { steps: "none" },
      { ...makeCell({ now: NOW }), steps: [{ at: "x", h: 1, t: 1, rh: 1, w: 1, p: 0 }] },
      { ...makeCell({ now: NOW }), steps: [{ at: NOW, h: 2, t: 1, rh: 1, w: 1, p: 0 }] },
      { ...makeCell({ now: NOW }), steps: [{ at: NOW, h: 1, t: 1, rh: 1, w: 1 }] },
      { ...makeCell({ now: NOW }), issued_at: "yesterday" },
    ];
    for (const cell of bad) {
      const map = parseWorkForecast(answer({ cells: { "37.1,37.4": cell } }));
      expect(map?.get(P1)).toMatchObject({ lat: PLACE.lat, cell: null });
    }
    const other = {
      parcels: [
        { parcel_id: P1, ...PLACE, cell: "a" },
        { parcel_id: P2, ...PLACE, cell: "b" },
      ],
      cells: { a: bad[0], b: makeCell({ now: NOW }) },
    };
    expect(parseWorkForecast(answer(other))?.get(P2)?.cell).not.toBeNull();
  });

  it("rejects anything else", () => {
    for (const data of [
      null,
      undefined,
      "x",
      [],
      {},
      answer({ as_of: null }),
      answer({ parcels: 1 }),
    ])
      expect(parseWorkForecast(data)).toBeNull();
  });
});

describe("loadWorkForecast", () => {
  it("asks for each parcel once, with the moment when given", async () => {
    const { supabase, rpc } = ok(answer());
    const map = await loadWorkForecast(supabase, [P1, P2, P1], NOW);
    expect(rpc).toHaveBeenCalledWith("work_forecast", { p_parcel_ids: [P1, P2], p_as_of: NOW });
    expect(map.size).toBe(2);
    await loadWorkForecast(supabase, [P1]);
    expect(rpc).toHaveBeenLastCalledWith("work_forecast", { p_parcel_ids: [P1] });
  });

  it("asks nothing without parcels", async () => {
    const { supabase, rpc } = ok(answer());
    expect((await loadWorkForecast(supabase, [])).size).toBe(0);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("at most 500 parcels a call; a failed call hides only its own", async () => {
    const ids = Array.from(
      { length: 1001 },
      (_, i) => `c0000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
    );
    const { supabase, rpc } = client(async ({ p_parcel_ids }) =>
      p_parcel_ids.length === 1
        ? { data: null, error: { code: "42501" } }
        : {
            data: answer({
              parcels: p_parcel_ids.map((parcel_id) => ({
                parcel_id,
                ...PLACE,
                cell: "37.1,37.4",
              })),
            }),
            error: null,
          },
    );
    const map = await loadWorkForecast(supabase, ids);
    expect(rpc.mock.calls.map((c) => c[1].p_parcel_ids.length)).toEqual([500, 500, 1]);
    expect(map.size).toBe(1000);
  });

  it("never throws: an error, a missing function, a network failure, a timeout, bad data", async () => {
    const failures = [
      client(async () => ({ data: null, error: { code: "PGRST202" } })),
      client(async () => ({ data: null, error: { code: "42501" } })),
      client(() => Promise.reject(new Error("fetch failed"))),
      client(() => Promise.reject(new DOMException("timeout", "TimeoutError"))),
      ok({ nonsense: true }),
      ok(null),
    ];
    for (const { supabase } of failures) {
      expect((await loadWorkForecast(supabase, [P1])).size).toBe(0);
      expect(await loadWorkDays(supabase, P1, "mowing")).toBeNull();
    }
    const throws = {
      rpc: () => {
        throw new Error("no client");
      },
    } as unknown as Client;
    expect(await loadWorkDays(throws, P1, "scan")).toBeNull();
  });
});

describe("workDays", () => {
  const forecast = parseWorkForecast(answer())!.get(P1);

  it("a scan without a platform has the days on foot beside the wheeled ones", () => {
    expect(workDays(forecast, "scan", null)).toMatchObject({ mudClass: "wheeled" });
    expect(workDays(forecast, "scan", null)?.walkDays).toHaveLength(10);
    for (const [platform, mudClass] of [
      ["walk", "walk"],
      ["atv", "wheeled"],
      ["robot", "wheeled"],
      ["motorcycle", "wheeled"],
    ]) {
      const days = workDays(forecast, "scan", platform);
      expect(days).toMatchObject({ mudClass, walkDays: null });
    }
  });

  it("mowing has one carrier", () => {
    expect(workDays(forecast, "mowing")).toMatchObject({ mudClass: "wheeled", walkDays: null });
  });

  it("counts from the answer's moment, not this machine's clock", () => {
    expect(workDays(forecast, "scan")?.days[0].day).toBe("2026-03-10");
  });

  it("is plain data", () => {
    const days = workDays(forecast, "scan");
    expect(JSON.parse(JSON.stringify(days))).toEqual(days);
  });
});
