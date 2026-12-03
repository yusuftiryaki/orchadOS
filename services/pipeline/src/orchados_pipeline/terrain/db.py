"""Database access over psql, the weather loader's path (weather/db.py).

Remote: psql "$TERRAIN_DB_URL" (else $SATELLITE_DB_URL, else $WEATHER_DB_URL) with
$PGPASSWORD (session pooler, port 5432).
"""

from __future__ import annotations

import json
import os

from ..weather.db import TARGETS, DbError, Psql
from .params import FLOW

__all__ = [
    "TARGETS",
    "DbError",
    "connect",
    "flow_targets",
    "record",
    "record_flow",
    "record_flow_sql",
    "record_sql",
    "targets",
]

TAG = "$ter$"
FLOW_TAG = "$flw$"


def connect(target: str) -> Psql:
    if target == "remote":
        url = os.environ.get("TERRAIN_DB_URL") or os.environ.get("SATELLITE_DB_URL")
        if url:
            os.environ["WEATHER_DB_URL"] = url
    return Psql(target)


def record_sql(payload: dict, dry_run: bool) -> str:
    text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    if TAG in text:
        raise DbError("payload contains the quoting tag")
    end = "rollback" if dry_run else "commit"
    return f"begin;\nselect private.record_terrain({TAG}{text}{TAG}::jsonb)::text;\n{end};\n"


def record(db: Psql, payload: dict, dry_run: bool = False) -> dict:
    for line in reversed(db.query(record_sql(payload, dry_run))):
        if line.startswith("{"):
            return json.loads(line)
    return {}


def targets(db: Psql) -> list[dict]:
    rows = db.json(
        "select coalesce(json_agg(json_build_object('parcel_id', parcel_id, "
        "'boundary_id', boundary_id, 'boundary', boundary) order by parcel_id), '[]'::json)::text "
        "from private.terrain_targets();"
    )
    return rows or []


def record_flow_sql(payload: dict, dry_run: bool) -> str:
    text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    if FLOW_TAG in text:
        raise DbError("payload contains the quoting tag")
    end = "rollback" if dry_run else "commit"
    return (
        f"begin;\nselect private.record_terrain_flow({FLOW_TAG}{text}{FLOW_TAG}::jsonb)::text;\n"
        f"{end};\n"
    )


def record_flow(db: Psql, payload: dict, dry_run: bool = False) -> dict:
    """Records {"flows": [...]} through private.record_terrain_flow."""
    for line in reversed(db.query(record_flow_sql(payload, dry_run))):
        if line.startswith("{"):
            return json.loads(line)
    return {}


def flow_targets(db: Psql) -> list[dict]:
    """Parcels whose newest boundary lacks a field of the current version (FLOW)."""
    rows = db.json(
        "select coalesce(json_agg(json_build_object('parcel_id', parcel_id, "
        "'boundary_id', boundary_id, 'boundary', boundary) order by parcel_id), '[]'::json)::text "
        f"from private.terrain_flow_targets('{FLOW['version']}');"
    )
    return rows or []
