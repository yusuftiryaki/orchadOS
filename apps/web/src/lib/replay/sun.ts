// Where the sun stands (NOAA Solar Calculator, after Meeus "Astronomical
// Algorithms"; the spreadsheet formulas of gml.noaa.gov/grad/solcalc): azimuth
// in degrees clockwise from north, elevation above the horizon in degrees
// (geometric, without refraction). Accurate to well under a degree between
// 1900 and 2100, plenty for shading a map hour by hour.

export interface SunPosition {
  azimuthDeg: number;
  elevationDeg: number;
}

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

export function sunPosition(utcMs: number, latDeg: number, lonDeg: number): SunPosition {
  const jd = utcMs / 86_400_000 + 2_440_587.5;
  const jc = (jd - 2_451_545) / 36_525;
  const l0 = (((280.46646 + jc * (36000.76983 + jc * 0.0003032)) % 360) + 360) % 360;
  const m = 357.52911 + jc * (35999.05029 - 0.0001537 * jc);
  const e = 0.016708634 - jc * (0.000042037 + 0.0000001267 * jc);
  const c =
    Math.sin(rad(m)) * (1.914602 - jc * (0.004817 + 0.000014 * jc)) +
    Math.sin(rad(2 * m)) * (0.019993 - 0.000101 * jc) +
    Math.sin(rad(3 * m)) * 0.000289;
  const trueLong = l0 + c;
  const omega = 125.04 - 1934.136 * jc;
  const appLong = trueLong - 0.00569 - 0.00478 * Math.sin(rad(omega));
  const meanObliq = 23 + (26 + (21.448 - jc * (46.815 + jc * (0.00059 - jc * 0.001813))) / 60) / 60;
  const obliq = meanObliq + 0.00256 * Math.cos(rad(omega));
  const decl = deg(Math.asin(Math.sin(rad(obliq)) * Math.sin(rad(appLong))));
  const y = Math.tan(rad(obliq / 2)) ** 2;
  // Equation of time, minutes.
  const eqTime =
    4 *
    deg(
      y * Math.sin(2 * rad(l0)) -
        2 * e * Math.sin(rad(m)) +
        4 * e * y * Math.sin(rad(m)) * Math.cos(2 * rad(l0)) -
        0.5 * y * y * Math.sin(4 * rad(l0)) -
        1.25 * e * e * Math.sin(2 * rad(m)),
    );
  const minutesUtc = (((utcMs % 86_400_000) + 86_400_000) % 86_400_000) / 60_000;
  const trueSolar = (((minutesUtc + eqTime + 4 * lonDeg) % 1440) + 1440) % 1440;
  const hourAngle = trueSolar / 4 < 0 ? trueSolar / 4 + 180 : trueSolar / 4 - 180;
  const cosZenith =
    Math.sin(rad(latDeg)) * Math.sin(rad(decl)) +
    Math.cos(rad(latDeg)) * Math.cos(rad(decl)) * Math.cos(rad(hourAngle));
  const zenith = deg(Math.acos(Math.min(1, Math.max(-1, cosZenith))));
  const sinZ = Math.sin(rad(zenith));
  let azimuth: number;
  if (sinZ < 1e-9) {
    azimuth = 180;
  } else {
    const cosAz =
      (Math.sin(rad(latDeg)) * Math.cos(rad(zenith)) - Math.sin(rad(decl))) /
      (Math.cos(rad(latDeg)) * sinZ);
    const a = deg(Math.acos(Math.min(1, Math.max(-1, cosAz))));
    azimuth = hourAngle > 0 ? (a + 180) % 360 : (540 - a) % 360;
  }
  return { azimuthDeg: azimuth, elevationDeg: 90 - zenith };
}

// 0 at night, 1 in daylight, a smooth step through civil twilight (the sun
// from 6° below to 6° above the horizon): dawn and dusk pass softly.
export function daylight(elevationDeg: number): number {
  const t = Math.min(1, Math.max(0, (elevationDeg + 6) / 12));
  return t * t * (3 - 2 * t);
}
