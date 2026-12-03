import { HOUR_MS } from "./time.ts";

// Sunrise and sunset of a local day at a place, as fractional hours since the
// epoch (UTC). The sunrise equation with the Sun's upper limb and standard
// refraction (−0.833°); good to about two minutes in Turkey, where an hour
// slot is decided by its midpoint.

const RAD = Math.PI / 180;
const DAY_2000 = Date.UTC(2000, 0, 1) / (24 * HOUR_MS);
// Julian days of 2000-01-01 12:00 UTC and of the epoch.
const J2000 = 2_451_545;
const EPOCH_JD = 2_440_587.5;

export interface SunTimes {
  sunrise: number;
  sunset: number;
}

export function sunTimes(day: number, lat: number, lon: number): SunTimes {
  const mean = day - DAY_2000 - lon / 360;
  const anomaly = (357.5291 + 0.98560028 * mean) * RAD;
  const centre =
    1.9148 * Math.sin(anomaly) +
    0.02 * Math.sin(2 * anomaly) +
    0.0003 * Math.sin(3 * anomaly);
  const longitude = anomaly + (centre + 180 + 102.9372) * RAD;
  const transit =
    J2000 +
    mean +
    0.0053 * Math.sin(anomaly) -
    0.0069 * Math.sin(2 * longitude);
  const sinDecl = Math.sin(longitude) * Math.sin(23.4397 * RAD);
  const cosDecl = Math.sqrt(1 - sinDecl * sinDecl);
  const cosAngle =
    (Math.sin(-0.833 * RAD) - Math.sin(lat * RAD) * sinDecl) /
    (Math.cos(lat * RAD) * cosDecl);
  // Polar day and night (not in Turkey) become the whole day and no day.
  const angle = Math.acos(Math.min(1, Math.max(-1, cosAngle))) / RAD;
  const hours = (jd: number) => (jd - EPOCH_JD) * 24;
  return {
    sunrise: hours(transit - angle / 360),
    sunset: hours(transit + angle / 360),
  };
}
