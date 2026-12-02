import { afterEach, describe, expect, it, vi } from "vitest";
import { GPS_BUDGET_MS, phonePosition } from "./phone-position";

// The tree list falls back to code order when the position is slow, the
// permission prompt included (İP22).

const stubGeolocation = (getCurrentPosition: Geolocation["getCurrentPosition"]) =>
  vi.stubGlobal("navigator", { geolocation: { getCurrentPosition } });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("phonePosition", () => {
  it("gives the position when it comes in time", async () => {
    stubGeolocation((ok) =>
      ok({ coords: { latitude: 40.1, longitude: 29.2 } } as GeolocationPosition),
    );
    await expect(phonePosition()).resolves.toEqual({ latitude: 40.1, longitude: 29.2 });
  });

  it("gives null when the browser never answers (permission prompt left open)", async () => {
    vi.useFakeTimers();
    stubGeolocation(() => {});
    const result = phonePosition();
    await vi.advanceTimersByTimeAsync(GPS_BUDGET_MS);
    await expect(result).resolves.toBeNull();
  });

  it("ignores a position that comes after the budget", async () => {
    vi.useFakeTimers();
    let late: PositionCallback | null = null;
    stubGeolocation((ok) => {
      late = ok;
    });
    const result = phonePosition();
    await vi.advanceTimersByTimeAsync(GPS_BUDGET_MS);
    late!({ coords: { latitude: 1, longitude: 2 } } as GeolocationPosition);
    await expect(result).resolves.toBeNull();
  });

  it("gives null when denied or missing", async () => {
    stubGeolocation((_ok, fail) => fail?.({ code: 1 } as GeolocationPositionError));
    await expect(phonePosition()).resolves.toBeNull();
    vi.stubGlobal("navigator", {});
    await expect(phonePosition()).resolves.toBeNull();
  });
});
