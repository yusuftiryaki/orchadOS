"""Database access over psql, the weather loader's path (weather/db.py).

Remote: psql "$SATELLITE_DB_URL" with $PGPASSWORD (session pooler, port 5432).
"""

from __future__ import annotations

import json
import os

from ..weather.db import TARGETS, DbError, Psql

__all__ = ["TARGETS", "DbError", "connect", "record", "record_sql", "targets"]


def connect(target: str) -> Psql:
    if target == "remote" and os.environ.get("SATELLITE_DB_URL"):
        os.environ["WEATHER_DB_URL"] = os.environ["SATELLITE_DB_URL"]
    return Psql(target)


def record_sql(payload: dict, dry_run: bool) -> str:
    text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    if "$sat$" in text:
        raise DbError("payload contains the quoting tag")
    end = "rollback" if dry_run else "commit"
    return f"begin;\nselect private.record_satellite($sat${text}$sat$::jsonb)::text;\n{end};\n"


def record(db: Psql, payload: dict, dry_run: bool = False) -> dict:
    for line in reversed(db.query(record_sql(payload, dry_run))):
        if line.startswith("{"):
            return json.loads(line)
    return {}


def targets(db: Psql) -> list[dict]:
    rows = db.json(
        "select coalesce(json_agg(json_build_object('parcel_id', parcel_id, 'boundary', boundary, "
        "'last_observed_at', last_observed_at) order by parcel_id), '[]'::json)::text "
        "from private.satellite_targets();"
    )
    return rows or []
