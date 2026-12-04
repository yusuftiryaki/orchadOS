import { describe, expect, it } from "vitest";
import { BASEMAP_KEY, readBasemap, writeBasemap } from "./fleet-basemap";

const memory = () => {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  };
};

describe("fleet basemap preference", () => {
  it("satellite by default; the remembered choice wins", () => {
    const store = memory();
    expect(readBasemap(store)).toBe("satellite");
    writeBasemap(store, "osm");
    expect(store.getItem(BASEMAP_KEY)).toBe("osm");
    expect(readBasemap(store)).toBe("osm");
    writeBasemap(store, "satellite");
    expect(readBasemap(store)).toBe("satellite");
  });

  it("missing, unknown or throwing storage keeps the default", () => {
    expect(readBasemap(null)).toBe("satellite");
    const store = memory();
    store.setItem(BASEMAP_KEY, "terrain");
    expect(readBasemap(store)).toBe("satellite");
    const broken = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    expect(readBasemap(broken)).toBe("satellite");
    expect(() => writeBasemap(broken, "osm")).not.toThrow();
  });
});
