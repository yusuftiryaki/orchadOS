// The fleet map's basemap (spec 2026-12-04-filo-haritasi-design.md §4.3):
// satellite by default (the owner's ruling), the street map (OSM) on the
// toggle; the choice is remembered in this browser (localStorage). Storage
// may be missing or throw (private windows, blocked site data): then the
// default holds and nothing is remembered.

export type FleetBasemap = "satellite" | "osm";

export const DEFAULT_BASEMAP: FleetBasemap = "satellite";
export const BASEMAP_KEY = "orchados.fleet.basemap";

type Store = Pick<Storage, "getItem" | "setItem">;

export function readBasemap(store: Store | null | undefined): FleetBasemap {
  try {
    return store?.getItem(BASEMAP_KEY) === "osm" ? "osm" : DEFAULT_BASEMAP;
  } catch {
    return DEFAULT_BASEMAP;
  }
}

export function writeBasemap(store: Store | null | undefined, value: FleetBasemap): void {
  try {
    store?.setItem(BASEMAP_KEY, value);
  } catch {
    // Not remembered; the map still switches.
  }
}

// A tiny store for useSyncExternalStore: this tab's changes and other tabs'.
const listeners = new Set<() => void>();

function browserStore(): Store | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function subscribeBasemap(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === BASEMAP_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

// What is shown when storage cannot be written: kept for this page.
let session: FleetBasemap | null = null;

export function currentBasemap(): FleetBasemap {
  return session ?? readBasemap(browserStore());
}

export function setBasemap(value: FleetBasemap): void {
  session = value;
  writeBasemap(browserStore(), value);
  for (const l of listeners) l();
}
