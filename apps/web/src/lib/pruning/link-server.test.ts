import { describe, expect, it } from "vitest";
import { LINK_SCHEMA } from "./link";
import { PRUNING_LINK_HEADER, parseLinkView, readLink } from "./link-server";

const T = "0123456789abcdef".repeat(4);
const ENV = { url: "http://supabase.test", anonKey: "anon-key" };

const BUNDLE = {
  schema: LINK_SCHEMA,
  synthetic: true,
  parcel_id: "p1",
  session_id: "s1",
  origin: { lat: 40.1, lon: 29.2 },
  trees: [
    {
      tree_id: "t1",
      code: "S1-1",
      foot_en: [10, 5],
      segments: [
        [0, 0, 0, 0, 0, 800, 60, -1],
        [0, 0, 800, 300, 0, 1500, 12, 0],
      ],
      cuts: [{ id: "t1#4", cut_mm: [0, 0, 800] }],
    },
  ],
};

function rawView(advice: unknown = null) {
  return {
    parcel_name: "Parsel A",
    expires_at: "2027-04-01T00:00:00+03:00",
    demo: true,
    trees: [
      { tree_id: "t1", code: "S1-1", position: [29.2, 40.1] },
      { tree_id: "t2", code: "S1-2", position: null },
    ],
    advice,
  };
}

const ADVICE_REF = {
  asset_id: "a1",
  object_path: "org/p1/advice/link.json",
  scanned_on: "2026-12-01",
};

type Reply = { status: number; body: unknown };

// A fake fetch that records every request and answers by path.
function fakeFetch(routes: { rpc: Reply; object?: Reply }) {
  const calls: { url: string; method: string; headers: Headers }[] = [];
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, method: init?.method ?? "GET", headers: new Headers(init?.headers) });
    const reply = url.includes("/rest/v1/rpc/pruning_link_view")
      ? routes.rpc
      : url.includes("/storage/v1/object/")
        ? (routes.object ?? { status: 404, body: { message: "not found" } })
        : { status: 500, body: {} };
    return new Response(JSON.stringify(reply.body), {
      status: reply.status,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  return { fn, calls };
}

describe("parseLinkView", () => {
  it("converts the RPC's snake_case and drops the object path", () => {
    const v = parseLinkView(rawView(ADVICE_REF));
    expect(v).toEqual({
      parcelName: "Parsel A",
      expiresAt: "2027-04-01T00:00:00+03:00",
      demo: true,
      trees: [
        { treeId: "t1", code: "S1-1", position: [29.2, 40.1] },
        { treeId: "t2", code: "S1-2", position: null },
      ],
      advice: { assetId: "a1", scannedOn: "2026-12-01" },
    });
    expect(JSON.stringify(v)).not.toContain("object_path");
  });

  it("rejects a malformed view", () => {
    expect(() => parseLinkView(null)).toThrow();
    expect(() => parseLinkView({ ...rawView(), trees: "x" })).toThrow();
  });
});

describe("readLink", () => {
  it("sends the token in the link header", async () => {
    const f = fakeFetch({ rpc: { status: 200, body: rawView() } });
    const r = await readLink(T, { fetch: f.fn, env: ENV });
    expect(r).toEqual({ ok: true, view: parseLinkView(rawView()), advice: null });
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0].headers.get(PRUNING_LINK_HEADER)).toBe(T);
    expect(f.calls[0].headers.get("apikey")).toBe("anon-key");
  });

  it("maps pruning_link_invalid to invalid", async () => {
    const f = fakeFetch({
      rpc: { status: 400, body: { code: "P0001", message: "pruning_link_invalid" } },
    });
    expect(await readLink(T, { fetch: f.fn, env: ENV })).toEqual({
      ok: false,
      reason: "invalid",
    });
  });

  it("maps any other error to unavailable", async () => {
    const f = fakeFetch({ rpc: { status: 500, body: { message: "boom" } } });
    expect(await readLink(T, { fetch: f.fn, env: ENV })).toEqual({
      ok: false,
      reason: "unavailable",
    });
  });

  it("downloads the advice object with the same header", async () => {
    const f = fakeFetch({
      rpc: { status: 200, body: rawView(ADVICE_REF) },
      object: { status: 200, body: BUNDLE },
    });
    const r = await readLink(T, { fetch: f.fn, env: ENV });
    expect(r).toEqual({ ok: true, view: parseLinkView(rawView(ADVICE_REF)), advice: BUNDLE });
    const get = f.calls.find((c) => c.url.includes("/storage/v1/object/media/"));
    expect(get?.url).toContain("/storage/v1/object/media/org/p1/advice/link.json");
    expect(get?.headers.get(PRUNING_LINK_HEADER)).toBe(T);
  });

  it("sends back only the worker's fields of the stored bundle", async () => {
    const stored = {
      ...BUNDLE,
      model: { secret: 1 },
      trees: (BUNDLE as { trees: Record<string, unknown>[] }).trees.map((t) => ({
        ...t,
        reasons: ["x"],
      })),
    };
    const f = fakeFetch({
      rpc: { status: 200, body: rawView(ADVICE_REF) },
      object: { status: 200, body: stored },
    });
    const r = await readLink(T, { fetch: f.fn, env: ENV });
    expect(r.ok && r.advice).toEqual(BUNDLE);
  });

  it("is unavailable when the object cannot be read", async () => {
    const f = fakeFetch({ rpc: { status: 200, body: rawView(ADVICE_REF) } });
    expect(await readLink(T, { fetch: f.fn, env: ENV })).toEqual({
      ok: false,
      reason: "unavailable",
    });
  });

  it("serves no advice on a real org's link and does not download it", async () => {
    const real = { ...rawView(ADVICE_REF), demo: false };
    const f = fakeFetch({
      rpc: { status: 200, body: real },
      object: { status: 200, body: BUNDLE },
    });
    const r = await readLink(T, { fetch: f.fn, env: ENV });
    expect(r).toEqual({
      ok: true,
      view: { ...parseLinkView(real), advice: null },
      advice: null,
    });
    expect(f.calls.some((c) => c.url.includes("/storage/v1/object/"))).toBe(false);
  });

  it("is unavailable when the bundle is not synthetic", async () => {
    const f = fakeFetch({
      rpc: { status: 200, body: rawView(ADVICE_REF) },
      object: { status: 200, body: { ...BUNDLE, synthetic: false } },
    });
    expect(await readLink(T, { fetch: f.fn, env: ENV })).toEqual({
      ok: false,
      reason: "unavailable",
    });
  });
});
