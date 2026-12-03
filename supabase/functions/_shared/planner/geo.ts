// Distances and durations of planner-v1 (design §5.2).

import type { ModelSpec } from "./types.ts";

// Road distance from the straight line (design §5.2: as the crow flies × 1.4).
export const DETOUR_FACTOR = 1.4;
const EARTH_RADIUS_KM = 6371.0088;

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

// Whole minutes of mowing for an area.
export function workMinutes(areaM2: number, spec: ModelSpec): number {
  return Math.max(1, Math.ceil((areaM2 / spec.mowRateM2H) * 60));
}

// Whole minutes one way between the station and the parcel.
export function travelMinutes(distanceKm: number, spec: ModelSpec): number {
  return Math.ceil(((distanceKm * DETOUR_FACTOR) / spec.travelKmh) * 60);
}

// Minutes to charge from `left` to a full battery (proportional).
export function chargeMinutes(left: number, spec: ModelSpec): number {
  if (left >= spec.batteryWorkMin) return 0;
  return Math.ceil((spec.chargeMin * (spec.batteryWorkMin - left)) / spec.batteryWorkMin);
}
