"""``lidar advice upload``: the worker's link bundle as an asset (kind pruning_advice).

The bytes written by ``write_link_bundle`` go to the media bucket (content addressed,
as ``lidar upload`` does for world clouds), then one public.asset row records them,
signed in as the ops user of the environment. Only synthetic bundles of the session
given, on the demo org, are accepted: real gardens wait for the validation of
docs/budama-onerisi.md §7 (the database serves no real org's advice either,
private.pruning_advice_asset). `demo load` records the demo's own advice through its SQL.
"""

from __future__ import annotations

import json
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any

from ...demo.ids import ORG_ID as DEMO_ORG_ID
from ...hashing import sha256_file
from ...media import MediaStore, media_key, media_uri
from ...upload import SupabaseCatalog, UploadError
from ..upload import LidarUploadError
from . import METHOD_VERSION
from .web import LINK_SCHEMA

KIND = "pruning_advice"
MEDIA_TYPE = "application/json"
PIPELINE = "lidar_pruning_advice"


def advice_asset_row(
    body: dict,
    sha256: str,
    byte_size: int,
    org_id: str,
    parcel_id: str,
    session_id: str,
    origin_sigma_m: float | None = None,
) -> dict[str, Any]:
    """public.asset row of a link bundle (no time; positions are in the bundle's ENU frame).

    position is the origin of that frame. The asset table wants an uncertainty with every
    position and the bundle carries none, so it is recorded only when origin_sigma_m (the
    registration's point sigma, as for world clouds) is given.
    """
    origin = body["origin"]
    position = (
        f"SRID=4326;POINT({origin['lon']!r} {origin['lat']!r})"
        if origin_sigma_m is not None
        else None
    )
    return {
        "org_id": org_id,
        "parcel_id": parcel_id,
        "session_id": session_id,
        "kind": KIND,
        "tree_id": None,
        "uri": media_uri(media_key(org_id, parcel_id, sha256)),
        "content_hash": sha256,
        "byte_size": byte_size,
        "mime_type": MEDIA_TYPE,
        "position": position,
        "position_uncertainty_m": origin_sigma_m,
        "pose": {"schema": LINK_SCHEMA, "tree_count": len(body["trees"]), "crs": "local_enu"},
        "quality_score": None,
        "pipeline": PIPELINE,
        "pipeline_version": METHOD_VERSION,
        "params_hash": body["method"]["model_sha256"],
    }


class AdviceCatalog(SupabaseCatalog):
    """upload.SupabaseCatalog plus the pruning advice assets of a session."""

    def pruning_advices(self, session_id: str) -> set[str]:
        rows = self.client.select(
            "asset",
            {"session_id": f"eq.{session_id}", "kind": f"eq.{KIND}", "select": "content_hash"},
        )
        return {r["content_hash"] for r in rows}


def read_bundle(path: Path, session_id: str) -> dict:
    try:
        body = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise LidarUploadError(f"{path}: not a readable JSON bundle ({exc})") from exc
    if not isinstance(body, dict) or body.get("schema") != LINK_SCHEMA:
        schema = body.get("schema") if isinstance(body, dict) else None
        raise LidarUploadError(f"{path}: schema {schema!r}, expected {LINK_SCHEMA}")
    if body.get("synthetic") is not True:
        raise LidarUploadError(f"{path}: only synthetic link bundles are uploaded")
    if body.get("session_id") != session_id:
        raise LidarUploadError(f"{path} is for session {body.get('session_id')}, not {session_id}")
    origin, method = body.get("origin"), body.get("method")
    if (
        not isinstance(body.get("trees"), list)
        or not isinstance(origin, dict)
        or not all(isinstance(origin.get(k), (int, float)) for k in ("lat", "lon"))
        or not isinstance(method, dict)
        or not isinstance(method.get("model_sha256"), str)
    ):
        raise LidarUploadError(f"{path}: trees, origin or method.model_sha256 missing")
    return body


def upload_advice(
    path: Path,
    session_id: str,
    catalog,
    store: MediaStore,
    log: Callable[[str], None] = print,
) -> bool:
    """Object, then row. True if the row was created, False if the hash is recorded.

    catalog: session(), pruning_advices() and insert_asset() (AdviceCatalog).
    """
    path = Path(path)
    body = read_bundle(path, session_id)
    session = catalog.session(session_id)
    if session.org_id != DEMO_ORG_ID:
        raise LidarUploadError(
            f"session {session.id} is not in the demo org: pruning advice is demo only "
            "until real gardens are validated (docs/budama-onerisi.md §7)"
        )
    if body.get("parcel_id") != session.parcel_id:
        raise LidarUploadError(
            f"{path.name} parcel {body.get('parcel_id')} differs from the session's "
            f"{session.parcel_id}"
        )
    sha256 = sha256_file(path)
    byte_size = path.stat().st_size
    key = media_key(session.org_id, session.parcel_id, sha256)
    prefix = key.rsplit("/", 1)[0]
    if key not in store.keys(prefix):
        store.put(key, path, MEDIA_TYPE)
    n = len(body["trees"])
    if sha256 in catalog.pruning_advices(session.id):
        log(f"pruning advice: already recorded ({n} trees)")
        return False
    catalog.insert_asset(
        advice_asset_row(body, sha256, byte_size, session.org_id, session.parcel_id, session.id)
    )
    log(f"pruning advice: recorded ({n} trees, {byte_size} bytes, sha256 {sha256})")
    return True


def run(path: Path, session_id: str, env: dict[str, str] | None = None) -> int:
    """`lidar advice upload`: 0 done, 1 refused or failed."""
    from ...media import SupabaseMediaStore
    from ...supabase import Credentials, SupabaseClient, SupabaseError

    try:
        read_bundle(path, session_id)
        with SupabaseClient.sign_in(Credentials.from_env(env)) as client:
            upload_advice(path, session_id, AdviceCatalog(client), SupabaseMediaStore(client))
    except (SupabaseError, LidarUploadError, UploadError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1
    return 0
