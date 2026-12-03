import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);

function call(z: string, x: string, y: string, headers: Record<string, string> = {}) {
  const request = new Request(`https://orchados.example/harita/uydu/${z}/${x}/${y}`, {
    headers: { "sec-fetch-site": "same-origin", ...headers },
  });
  return GET(request, { params: Promise.resolve({ z, x, y }) });
}

const jpeg = () =>
  vi.fn(async () => new Response(JPG, { headers: { "content-type": "image/jpeg" } }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

// The shared handler (lib/map/tile-route.ts) is tested in depth through
// app/harita/karo; here what differs for the satellite imagery.
describe("satellite tile proxy route", () => {
  it("fetches the EOX 2017 mosaic without anything of the visitor", async () => {
    const fetchMock = jpeg();
    vi.stubGlobal("fetch", fetchMock);
    const res = await call("15", "19786", "12745.jpg", {
      cookie: "sb-access-token=secret",
      "x-forwarded-for": "198.51.100.7",
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(res.headers.get("cache-control")).toMatch(/s-maxage=2592000/);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2017_3857/default/g/15/12745/19786.jpg",
    );
    const sent = new Headers(init.headers);
    expect([...sent.keys()].sort()).toEqual(["accept", "user-agent"]);
    expect(sent.get("accept")).toBe("image/jpeg");
    expect(JSON.stringify(init)).not.toMatch(/198\.51\.100\.7|secret/);
  });

  it("stops at zoom 15, takes .jpg only, and stays over the service area", async () => {
    const fetchMock = jpeg();
    vi.stubGlobal("fetch", fetchMock);
    expect((await call("16", "39572", "25490.jpg")).status).toBe(404);
    expect((await call("3", "4", "5.png")).status).toBe(404);
    // London at zoom 15.
    expect((await call("15", "16374", "10896.jpg")).status).toBe(404);
    expect((await call("3", "4", "5.jpg", { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("ignores the map's upstream setting", async () => {
    vi.stubEnv("MAP_TILE_UPSTREAM", "https://tiles.orchados.example/osm/{z}/{x}/{y}.png");
    const fetchMock = jpeg();
    vi.stubGlobal("fetch", fetchMock);
    expect((await call("2", "2", "1.jpg")).status).toBe(200);
    expect((fetchMock.mock.calls[0] as unknown as [string])[0]).toMatch(
      /^https:\/\/tiles\.maps\.eox\.at\//,
    );
  });
});
