"""Solar position (NOAA algorithm, after Meeus): azimuth and geometric elevation.

Accurate to about 0.01 degrees for dates between 1901 and 2099; no atmospheric
refraction (the elevation is geometric).
"""

from __future__ import annotations

import math
from datetime import UTC, datetime


def parse_utc(text: str) -> datetime:
    """ISO 8601 with Z or an offset; a naive time is taken as UTC."""
    t = datetime.fromisoformat(text.replace("Z", "+00:00"))
    return t.replace(tzinfo=UTC) if t.tzinfo is None else t.astimezone(UTC)


def solar_position(time_utc: datetime, lat: float, lon: float) -> tuple[float, float]:
    """(azimuth degrees clockwise from north, elevation degrees) of the sun."""
    t = time_utc if time_utc.tzinfo else time_utc.replace(tzinfo=UTC)
    t = t.astimezone(UTC)
    jd = t.timestamp() / 86400.0 + 2440587.5
    jc = (jd - 2451545.0) / 36525.0

    l0 = (280.46646 + jc * (36000.76983 + jc * 0.0003032)) % 360.0
    m = 357.52911 + jc * (35999.05029 - 0.0001537 * jc)
    e = 0.016708634 - jc * (0.000042037 + 0.0000001267 * jc)
    mr = math.radians(m)
    c = (
        math.sin(mr) * (1.914602 - jc * (0.004817 + 0.000014 * jc))
        + math.sin(2 * mr) * (0.019993 - 0.000101 * jc)
        + math.sin(3 * mr) * 0.000289
    )
    true_long = l0 + c
    omega = 125.04 - 1934.136 * jc
    app_long = true_long - 0.00569 - 0.00478 * math.sin(math.radians(omega))
    eps0 = 23 + (26 + (21.448 - jc * (46.815 + jc * (0.00059 - jc * 0.001813))) / 60) / 60
    eps = eps0 + 0.00256 * math.cos(math.radians(omega))
    decl = math.asin(math.sin(math.radians(eps)) * math.sin(math.radians(app_long)))

    y = math.tan(math.radians(eps) / 2) ** 2
    l0r = math.radians(l0)
    eq_time = 4 * math.degrees(
        y * math.sin(2 * l0r)
        - 2 * e * math.sin(mr)
        + 4 * e * y * math.sin(mr) * math.cos(2 * l0r)
        - 0.5 * y * y * math.sin(4 * l0r)
        - 1.25 * e * e * math.sin(2 * mr)
    )  # minutes
    minutes = t.hour * 60 + t.minute + t.second / 60 + t.microsecond / 6e7
    true_solar = (minutes + eq_time + 4 * lon) % 1440
    hour_angle = true_solar / 4 - 180 if true_solar >= 0 else true_solar / 4 + 180
    ha = math.radians(hour_angle)
    phi = math.radians(lat)

    cos_zen = math.sin(phi) * math.sin(decl) + math.cos(phi) * math.cos(decl) * math.cos(ha)
    zen = math.acos(max(-1.0, min(1.0, cos_zen)))
    elevation = 90.0 - math.degrees(zen)
    az = math.degrees(
        math.atan2(math.sin(ha), math.cos(ha) * math.sin(phi) - math.tan(decl) * math.cos(phi))
    )
    azimuth = (az + 180.0) % 360.0
    return azimuth, elevation


def sun_direction(azimuth_deg: float, elevation_deg: float) -> tuple[float, float, float]:
    """Unit vector the sunlight travels along (from the sun to the scene), ENU."""
    a, e = math.radians(azimuth_deg), math.radians(elevation_deg)
    to_sun = (math.sin(a) * math.cos(e), math.cos(a) * math.cos(e), math.sin(e))
    return (-to_sun[0], -to_sun[1], -to_sun[2])
