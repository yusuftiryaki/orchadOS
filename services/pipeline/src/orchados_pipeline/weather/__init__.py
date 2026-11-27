"""Weather data (IP19): hourly reanalysis to daily rows per grid cell.

Contract: docs/veri-modeli.md "Hava verisi (İP19)", thresholds docs/metodoloji.md 9.1.
The pipeline fetches hourly UTC data for the grid cells of the active parcels,
derives local-day values (Europe/Istanbul, UTC+3, no DST) and writes the payload of
`private.record_weather(p_payload jsonb)`: `cells[]`, `daily[]`, `normals[]`.
"""

from __future__ import annotations

import os

METHOD = "weather_daily"
# Version of the derivation (aggregation, ET0, chill models). Bump it when a change
# to derive.py changes any value; the database keeps rows of every version.
METHOD_VERSION_DEFAULT = "1.0.0"
NORMAL_PERIOD_DEFAULT = "1991-2020"


def method_version() -> str:
    """WEATHER_METHOD_VERSION overrides the package's derivation version."""
    return os.environ.get("WEATHER_METHOD_VERSION") or METHOD_VERSION_DEFAULT
