"""Solar position (NOAA solar calculator equations, no refraction).

The scene exporter has its own copy (sim/sun.py, Track S); this one keeps the
scenario tools independent of it. Accurate to well under a degree for
1900–2100, which is enough for a light's direction.
"""

from __future__ import annotations

import math
from datetime import UTC, datetime


def solar_position(t: datetime, lat: float, lon: float) -> tuple[float, float]:
    """(azimuth clockwise from north, elevation) in degrees at UTC time t."""
    if t.tzinfo is None:
        t = t.replace(tzinfo=UTC)
    t = t.astimezone(UTC)
    rad, deg = math.radians, math.degrees
    jd = t.timestamp() / 86400.0 + 2440587.5
    jc = (jd - 2451545.0) / 36525.0
    L = (280.46646 + jc * (36000.76983 + jc * 0.0003032)) % 360
    M = 357.52911 + jc * (35999.05029 - 0.0001537 * jc)
    e = 0.016708634 - jc * (0.000042037 + 0.0000001267 * jc)
    C = (
        math.sin(rad(M)) * (1.914602 - jc * (0.004817 + 0.000014 * jc))
        + math.sin(rad(2 * M)) * (0.019993 - 0.000101 * jc)
        + math.sin(rad(3 * M)) * 0.000289
    )
    omega = 125.04 - 1934.136 * jc
    app_long = L + C - 0.00569 - 0.00478 * math.sin(rad(omega))
    mean_obliq = 23 + (26 + (21.448 - jc * (46.815 + jc * (0.00059 - jc * 0.001813))) / 60) / 60
    obliq = mean_obliq + 0.00256 * math.cos(rad(omega))
    decl = math.asin(math.sin(rad(obliq)) * math.sin(rad(app_long)))
    y = math.tan(rad(obliq / 2)) ** 2
    eq_time = 4 * deg(
        y * math.sin(2 * rad(L))
        - 2 * e * math.sin(rad(M))
        + 4 * e * y * math.sin(rad(M)) * math.cos(2 * rad(L))
        - 0.5 * y * y * math.sin(4 * rad(L))
        - 1.25 * e * e * math.sin(2 * rad(M))
    )
    minutes = t.hour * 60 + t.minute + t.second / 60 + t.microsecond / 6e7
    tst = (minutes + eq_time + 4 * lon) % 1440
    ha = rad(tst / 4 - 180)
    phi = rad(lat)
    cos_zen = math.sin(phi) * math.sin(decl) + math.cos(phi) * math.cos(decl) * math.cos(ha)
    zen = math.acos(max(-1.0, min(1.0, cos_zen)))
    elevation = 90 - deg(zen)
    denom = math.cos(phi) * math.sin(zen)
    if abs(denom) < 1e-12:
        return 180.0, elevation
    cos_az = max(-1.0, min(1.0, (math.sin(phi) * math.cos(zen) - math.sin(decl)) / denom))
    a = deg(math.acos(cos_az))
    azimuth = (a + 180) % 360 if ha > 0 else (540 - a) % 360
    return azimuth, elevation


def light_direction(azimuth_deg: float, elevation_deg: float) -> tuple[float, float, float]:
    """Unit vector the sunlight travels along, x east, y north, z up."""
    az, el = math.radians(azimuth_deg), math.radians(elevation_deg)
    to_sun = (math.sin(az) * math.cos(el), math.cos(az) * math.cos(el), math.sin(el))
    return (-to_sun[0], -to_sun[1], -to_sun[2])
