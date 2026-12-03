import { sunPosition, type SunPosition } from "./sun";
import { hourAt, type ReplayHour, type Timeline } from "./timeline";
import {
  frostLevel,
  precipClass,
  wind,
  type FrostLevel,
  type PrecipClass,
  type Wind,
} from "./weather";

// One frame of the replay: everything the map (or later the 3D world) draws
// for an hour. Built from the time line and the place; no map, no DOM.

export interface ReplayFrame {
  hourUtc: number;
  hour: ReplayHour | null;
  sun: SunPosition;
  precip: PrecipClass;
  frost: FrostLevel;
  wind: Wind | null;
}

export function replayFrame(
  t: Timeline,
  index: number,
  place: { lat: number; lon: number },
): ReplayFrame {
  const hourUtc = hourAt(t, index);
  const hour = t.hours[index] ?? null;
  return {
    hourUtc,
    hour,
    sun: sunPosition(hourUtc, place.lat, place.lon),
    precip: precipClass(hour?.precipMm),
    frost: frostLevel(hour?.tC),
    wind: hour ? wind(hour.windU, hour.windV) : null,
  };
}

// Where the sun is computed: the middle of the map's bounds, else of the
// terrain field's square, else Gaziantep.
export function replayPlace(
  bounds: [[number, number], [number, number]] | null,
  bbox: [number, number, number, number] | null,
): { lat: number; lon: number } {
  if (bounds) {
    const [[w, s], [e, n]] = bounds;
    return { lat: (s + n) / 2, lon: (w + e) / 2 };
  }
  if (bbox) return { lat: (bbox[1] + bbox[3]) / 2, lon: (bbox[0] + bbox[2]) / 2 };
  return { lat: 37.06, lon: 37.38 };
}
