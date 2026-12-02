import type { ParcelSignal } from "./data";
import type { WeedLevel } from "./types";

// Order of the ops list: confirmed weeds first, then what waits for a second
// look, then the rest by name.
const RANK: Record<WeedLevel, number> = { high: 0, medium: 1, low: 2, none: 4 };

function rank(row: ParcelSignal): number {
  if (row.signal?.status === "ok" && row.signal.level) return RANK[row.signal.level];
  if (row.signal?.status === "unconfirmed") return 3;
  return row.signal && row.signal.status !== "no_data" ? 5 : 6;
}

export function sortSignals(rows: ParcelSignal[]): ParcelSignal[] {
  return [...rows].sort(
    (a, b) => rank(a) - rank(b) || a.parcelName.localeCompare(b.parcelName, "tr"),
  );
}

// Parcels with a confirmed increase.
export function raisedCount(rows: ParcelSignal[]): number {
  return rows.filter(
    (r) => r.signal?.status === "ok" && r.signal.level !== null && r.signal.level !== "none",
  ).length;
}
