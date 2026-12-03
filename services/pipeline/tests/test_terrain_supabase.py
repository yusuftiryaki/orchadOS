"""Terrain update against the local database (İP23).

Registers its own parcel with a boundary (the seed parcels stay untouched: the injected
loader fails every other target) and purges it afterwards with testing.purge_parcels.
"""

from __future__ import annotations

import json
import uuid

import pytest

pytest.importorskip("rasterio")
from affine import Affine  # noqa: E402
from test_terrain_indicators import plane, scene  # noqa: E402

from orchados_pipeline.terrain import db as tdb  # noqa: E402
from orchados_pipeline.terrain import update as tu  # noqa: E402
from orchados_pipeline.terrain.sources import TerrainError  # noqa: E402

pytestmark = pytest.mark.supabase

ORG = "b0000000-0000-4000-8000-000000000001"
# A square far from anything seeded.
LON, LAT = 37.2345, 36.9876
WKT = (
    f"POLYGON(({LON} {LAT},{LON + 0.001} {LAT},{LON + 0.001} {LAT + 0.001},"
    f"{LON} {LAT + 0.001},{LON} {LAT}))"
)


@pytest.fixture
def parcel():
    from orchados_pipeline.weather.db import DbError, Psql

    try:
        db = Psql("local")
        pid = str(uuid.uuid4())
        db.query(
            "insert into public.parcel (id, org_id, name) "
            f"values ('{pid}', '{ORG}', 'terrain test');\n"
            "insert into public.boundary (org_id, parcel_id, version, geom, source) "
            f"values ('{ORG}', '{pid}', 1, extensions.st_geomfromtext('{WKT}', 4326), "
            "'owner_declared');"
        )
        if not db.json("select to_json(to_regproc('private.record_terrain') is not null)::text;"):
            pytest.skip("terrain migration not applied")
    except DbError as e:
        pytest.skip(f"local database not reachable: {e}")
    yield db, pid
    db.query(f"select count(*) from testing.purge_parcels(array['{pid}'::uuid]);")


def test_record_and_targets_against_local_supabase(parcel):
    db, pid = parcel

    def load(ring, params):
        lons = [p[0] for p in ring]
        if not (LON - 1e-6 <= min(lons) and max(lons) <= LON + 0.0011):
            raise TerrainError("not the test parcel")
        return scene(plane(3.0, 90.0)), Affine(15, 0, 350000.0, 0, -15, 4080000.0), "EPSG:32637"

    def rows() -> int:
        return db.json(
            f"select count(*)::text from public.terrain_summary where parcel_id = '{pid}';"
        )

    log: list[str] = []
    failed = tu.update("local", log=log.append, load=load)
    assert rows() == 1
    assert any("recorded: parcel" in line and "1 new" in line for line in log)
    assert failed == len([line for line in log if line.startswith("error:")])
    row = json.loads(
        db.query(
            "select row_to_json(t)::text from (select method_version, params->>'calibrated' c, "
            f"values->>'slope_status' s from public.terrain_summary where parcel_id = '{pid}') t;"
        )[0]
    )
    assert row["method_version"] == "terrain-v1" and row["c"] == "false"

    # The parcel is no longer a target: a second run records nothing for it.
    assert pid not in {t["parcel_id"] for t in tdb.targets(db)}
    tu.update("local", log=log.append, load=load)
    assert rows() == 1
