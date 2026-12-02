import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const readLink = vi.fn();
vi.mock("@/lib/pruning/link-server", () => ({
  LINK_TOKEN: /^[0-9a-f]{64}$/,
  readLink: (...args: unknown[]) => readLink(...args),
}));

const { POST } = await import("./route");

const T = "ab".repeat(32);
const post = (body: string) =>
  POST(new NextRequest("http://localhost/budama/veri", { method: "POST", body }));

describe("POST /budama/veri", () => {
  beforeEach(() => readLink.mockReset());

  it("refuses a bad body without reading the link", async () => {
    for (const body of ["", "nope", "[]", JSON.stringify({ token: "abc" }), "x".repeat(2000)]) {
      const r = await post(body);
      expect(r.status).toBe(400);
      expect(r.headers.get("cache-control")).toBe("no-store");
    }
    expect(readLink).not.toHaveBeenCalled();
  });

  it("maps the outcome to a status, never cached", async () => {
    readLink.mockResolvedValueOnce({ ok: false, reason: "invalid" });
    const invalid = await post(JSON.stringify({ token: T }));
    expect(invalid.status).toBe(404);
    expect(invalid.headers.get("cache-control")).toBe("no-store");

    readLink.mockResolvedValueOnce({ ok: false, reason: "unavailable" });
    expect((await post(JSON.stringify({ token: T }))).status).toBe(503);

    readLink.mockResolvedValueOnce({ ok: true, view: { parcelName: "A" }, advice: null });
    const ok = await post(JSON.stringify({ token: T }));
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toBe("no-store");
    expect(await ok.json()).toEqual({ view: { parcelName: "A" }, advice: null });
    expect(readLink).toHaveBeenLastCalledWith(T);
  });
});
