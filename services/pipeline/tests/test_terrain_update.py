"""Terrain payload and update loop (İP23) with injected loaders: no network, no database."""

from __future__ import annotations

import json

import pytest

pytest.importorskip("rasterio")
from affine import Affine  # noqa: E402
from test_terrain_indicators import N, plane, scene  # noqa: E402

from orchados_pipeline.cli import main  # noqa: E402
from orchados_pipeline.terrain import db as tdb  # noqa: E402
from orchados_pipeline.terrain import update as tu  # noqa: E402
from orchados_pipeline.terrain.sources import TerrainError  # noqa: E402

CRS = "EPSG:32637"
LEFT, TOP = 350000.0, 4080000.0
BOUNDARY = {
    "type": "Polygon",
    "coordinates": [[[37.2, 36.9], [37.201, 36.9], [37.201, 36.901], [37.2, 36.9]]],
}
PID, BID = "11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"


def fake_load(ring, params):
    return scene(plane(3.0, 90.0)), Affine(15, 0, LEFT, 0, -15, TOP), CRS


def test_compute_payload_shape():
    row = tu.summarize(PID, BID, BOUNDARY, load=fake_load)
    assert row["method"] == "terrain" and row["source"] == "combined"
    assert row["method_version"] == "terrain-v1"
    assert row["params"]["calibrated"] is False
    assert row["geometry"]["type"] == "FeatureCollection"
    json.dumps(row)
    # Every coordinate lies inside the window of the fake transform (lon/lat of its corners).
    from rasterio.warp import transform

    xs, ys = [LEFT, LEFT + N * 15], [TOP - N * 15, TOP]
    (lo, hi), (la, lb) = transform(CRS, "EPSG:4326", xs, ys)[0:2]
    lon0, lon1 = sorted((lo, hi))
    lat0, lat1 = sorted((la, lb))

    def walk(c):
        if isinstance(c[0], float):
            assert lon0 - 1e-4 <= c[0] <= lon1 + 1e-4
            assert lat0 - 1e-4 <= c[1] <= lat1 + 1e-4
        else:
            for i in c:
                walk(i)

    for f in row["geometry"]["features"]:
        walk(f["geometry"]["coordinates"])


def test_bad_boundary_is_a_value_error():
    with pytest.raises(ValueError):
        tu.summarize(PID, BID, {"type": "Point", "coordinates": [0, 0]}, load=fake_load)


class FakeDb:
    def __init__(self, parcels, flow_parcels=()):
        self.parcels, self.recorded = parcels, []
        self.flow_parcels, self.flows = list(flow_parcels), []

    def connect(self, target):
        return self

    def targets(self, conn):
        return self.parcels

    def record(self, conn, payload, dry_run=False):
        self.recorded.append((payload, dry_run))
        return {"inserted": 1, "skipped": 0}

    def flow_targets(self, conn):
        return self.flow_parcels

    def record_flow(self, conn, payload, dry_run=False):
        self.flows.append((payload, dry_run))
        return {"inserted": 1, "skipped": 0}


def test_update_continues_after_a_failed_parcel(monkeypatch):
    other = "33333333-3333-4333-8333-333333333333"
    fake = FakeDb(
        [
            {"parcel_id": PID, "boundary_id": BID, "boundary": BOUNDARY},
            {"parcel_id": other, "boundary_id": BID, "boundary": BOUNDARY},
        ]
    )
    monkeypatch.setattr(tdb, "connect", fake.connect)
    monkeypatch.setattr(tdb, "targets", fake.targets)
    monkeypatch.setattr(tdb, "record", fake.record)
    monkeypatch.setattr(tdb, "flow_targets", fake.flow_targets)
    monkeypatch.setattr(tdb, "record_flow", fake.record_flow)
    calls = []

    def load(ring, params):
        calls.append(ring)
        if len(calls) == 1:
            raise TerrainError(
                "GEM-15 dtm tile could not be read", url="https://x/w37s36/dtm/zall/mosaic.tif"
            )
        return fake_load(ring, params)

    log: list[str] = []
    assert tu.update("local", log=log.append, load=load) == 1
    assert len(fake.recorded) == 1
    assert fake.recorded[0][0]["summaries"][0]["parcel_id"] == other
    text = "\n".join(log)
    assert "error: parcel 1: GEM-15 dtm tile could not be read" in text
    assert PID not in text and other not in text and "37.2" not in text and "w37s36" not in text


def test_cli_compute_writes_a_payload(tmp_path, monkeypatch):
    from orchados_pipeline.terrain import sources

    monkeypatch.setattr(sources, "load", fake_load)
    monkeypatch.setattr(tu, "sources", sources)
    b = tmp_path / "b.json"
    b.write_text(json.dumps(BOUNDARY))
    out = tmp_path / "p.json"
    args = ["terrain", "compute", "--boundary", str(b), "--parcel-id", PID]
    # summarize's default `load` was bound at import: patch it through its defaults.
    monkeypatch.setattr(tu.summarize, "__defaults__", (fake_load, sources.to_lonlat, tu.PARAMS))
    assert main([*args, "--boundary-id", BID, "--out", str(out)]) == 0
    assert json.loads(out.read_text())["summaries"][0]["parcel_id"] == PID


def test_db_prefers_terrain_url(monkeypatch):
    monkeypatch.setenv("TERRAIN_DB_URL", "postgres://t")
    monkeypatch.setenv("SATELLITE_DB_URL", "postgres://s")
    monkeypatch.setenv("PGPASSWORD", "x")
    monkeypatch.setattr(tdb, "Psql", lambda target: target)
    tdb.connect("remote")
    import os

    assert os.environ["WEATHER_DB_URL"] == "postgres://t"
    assert "$ter$" in tdb.record_sql({"summaries": []}, True)


def test_update_writes_flow_for_flow_targets(monkeypatch):
    only_flow = "44444444-4444-4444-8444-444444444444"
    fake = FakeDb(
        [{"parcel_id": PID, "boundary_id": BID, "boundary": BOUNDARY}],
        [
            {"parcel_id": PID, "boundary_id": BID, "boundary": BOUNDARY},
            {"parcel_id": only_flow, "boundary_id": BID, "boundary": BOUNDARY},
        ],
    )
    for name in ("connect", "targets", "record", "flow_targets", "record_flow"):
        monkeypatch.setattr(tdb, name, getattr(fake, name))
    calls = []

    def load(ring, params):
        calls.append(ring)
        return fake_load(ring, params)

    log: list[str] = []
    assert tu.update("local", log=log.append, load=load) == 0
    # One load per parcel, although PID is in both lists.
    assert len(calls) == 2
    assert len(fake.recorded) == 1
    ids = [p["flows"][0]["parcel_id"] for p, _ in fake.flows]
    assert ids == [PID, only_flow]
    item = fake.flows[0][0]["flows"][0]
    assert item["method"] == "terrain_flow" and item["method_version"] == "flow-v2"
    assert item["params"] == {"calibrated": False, "cell_m": 30, "size_m": 2000}
    assert item["field"]["cols"] == item["field"]["rows"] == 67
    assert len(item["field"]["elev"]) == len(item["field"]["slope"]) == 67 * 67
    text = "\n".join(log)
    assert PID not in text and only_flow not in text and "37.2" not in text


def test_flow_failure_counts_and_does_not_stop_others(monkeypatch):
    other = "55555555-5555-4555-8555-555555555555"
    fake = FakeDb(
        [],
        [
            {"parcel_id": PID, "boundary_id": BID, "boundary": BOUNDARY},
            {"parcel_id": other, "boundary_id": BID, "boundary": BOUNDARY},
        ],
    )
    for name in ("connect", "targets", "record", "flow_targets", "record_flow"):
        monkeypatch.setattr(tdb, name, getattr(fake, name))
    n = []

    def boom(*a, **k):
        n.append(1)
        if len(n) == 1:
            raise ValueError("secret 37.2")
        return {"bbox": [0, 0, 1, 1], "cols": 1, "rows": 1, "dir": [0], "speed": [0], "acc": [0]}

    monkeypatch.setattr(tu, "build_field", boom)
    log: list[str] = []
    assert tu.update("local", log=log.append, load=fake_load) == 1
    assert [p["flows"][0]["parcel_id"] for p, _ in fake.flows] == [other]
    assert "error: parcel 1: flow: ValueError" in "\n".join(log)
    assert "37.2" not in "\n".join(log)


def test_flow_record_sql_tag():
    sql = tdb.record_flow_sql({"flows": []}, True)
    assert "$flw$" in sql and "record_terrain_flow" in sql and sql.rstrip().endswith("rollback;")


def test_flow_targets_asks_for_the_current_version():
    seen = []

    class Db:
        def json(self, sql):
            seen.append(sql)
            return []

    assert tdb.flow_targets(Db()) == []
    assert "terrain_flow_targets('flow-v2')" in seen[0]
