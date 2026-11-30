"""Weather sources: grid snapping, the synthetic source, ERA5-Land with a fake CDS.

No network: the CDS client is replaced by a fake that writes small netCDF files
laid out like the CDS output (valid_time, latitude, longitude, expver; ERA5-Land
accumulations since 00 UTC).
"""

from __future__ import annotations

import os
import time
import zipfile
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import numpy as np
import pytest

from orchados_pipeline.weather import derive
from orchados_pipeline.weather import payload as wp
from orchados_pipeline.weather import sources as ws

xr = pytest.importorskip("xarray")

# ---------------------------------------------------------------------------------------
# Grid
# ---------------------------------------------------------------------------------------


def test_snap_and_cells():
    assert ws.snap(37.06) == 37.1
    assert ws.snap(37.04) == 37.0
    assert ws.snap(-0.07) == -0.1
    assert ws.snap(0.02) == 0.0
    cells = ws.cells_for_points("era5_land", [(37.06, 37.38), (37.08, 37.41), (36.9, 37.2)])
    assert [(c.grid_lat, c.grid_lon) for c in cells] == [(36.9, 37.2), (37.1, 37.4)]
    assert cells[1].row() == {
        "source": "era5_land",
        "grid_lat": 37.1,
        "grid_lon": 37.4,
        "resolution_deg": 0.1,
        "elevation_m": None,
    }
    with pytest.raises(ws.SourceError):
        ws.cells_for_points("synthetic", [(91.0, 0.0)])


def test_group_cells_uses_fixed_tiles():
    cells = ws.cells_for_points(
        "era5_land", [(36.8, 37.9), (37.1, 37.4), (37.4, 37.0), (37.5, 37.4), (37.1, 38.0)]
    )
    groups = {box: [(c.grid_lat, c.grid_lon) for c in g] for box, g in ws.group_cells(cells)}
    # Gaziantep: 36.5-37.4 N, 37.0-37.9 E (edges on the half degree of latitude)
    assert groups == {
        (37.44, 36.96, 36.46, 37.94): [(36.8, 37.9), (37.1, 37.4), (37.4, 37.0)],
        (37.44, 37.96, 36.46, 38.94): [(37.1, 38.0)],
        (38.44, 36.96, 37.46, 37.94): [(37.5, 37.4)],
    }


def test_tile_of_a_cell_does_not_depend_on_the_other_cells():
    other = ws.Cell("era5_land", 37.1, 37.4)
    for lat in range(-900, 901, 7):
        for lon in (-1800, -1, 0, 374, 1799, 1800):
            cell = ws.Cell("era5_land", round(lat / 10, 6), round(lon / 10, 6))
            n, w, s, e = box = ws.tile_box(cell)
            assert s <= cell.grid_lat <= n and w <= cell.grid_lon <= e
            assert -90 <= s < n <= 90 and -180 <= w < e <= 180
            grouped = ws.group_cells([cell, other])
            assert any(b == box and cell in g for b, g in grouped)


# ---------------------------------------------------------------------------------------
# Synthetic
# ---------------------------------------------------------------------------------------

START = datetime(2025, 10, 31, 21, tzinfo=UTC)


def _cell(src="synthetic"):
    return ws.Cell(src, 37.1, 37.4)


def test_synthetic_is_deterministic_and_range_independent():
    src = ws.SyntheticSource(seed=19)
    a = src.hourly([_cell()], START, START + timedelta(days=20))[_cell().key]
    b = ws.SyntheticSource(seed=19).hourly(
        [_cell()], START - timedelta(days=3), START + timedelta(days=25)
    )[_cell().key]
    k = 72
    for name in ("t2m_c", "d2m_c", "tp_mm", "ssrd_j", "u10_ms", "v10_ms", "sp_pa"):
        np.testing.assert_array_equal(getattr(a, name), getattr(b, name)[k : k + len(a)])
    c = ws.SyntheticSource(seed=20).hourly([_cell()], START, START + timedelta(days=20))
    assert not np.array_equal(a.t2m_c, c[_cell().key].t2m_c)
    other = ws.Cell("synthetic", 37.2, 37.4)
    d = src.hourly([other], START, START + timedelta(days=20))[other.key]
    assert not np.array_equal(a.t2m_c, d.t2m_c)


def test_synthetic_payload_is_reproducible():
    src = ws.SyntheticSource()
    p1 = wp.fetch_payload(src, [_cell()], date(2026, 1, 1), date(2026, 1, 10), "2026-01-11T00:00Z")
    p2 = wp.fetch_payload(
        ws.SyntheticSource(), [_cell()], date(2026, 1, 1), date(2026, 1, 10), "2026-01-11T00:00Z"
    )
    assert p1 == p2


def test_synthetic_climate_resembles_gaziantep():
    src = ws.SyntheticSource()
    cell = _cell()
    p = wp.fetch_payload(src, [cell], date(2022, 10, 1), date(2025, 9, 30), "x")
    rows = p["daily"]
    assert len(rows) == 3 * 365 + 1
    assert all(r["hours_count"] == 24 and r["status"] == "final" for r in rows)
    assert p["cells"][0]["elevation_m"] == 850.0
    for y in (2023, 2024, 2025):
        wy = [r for r in rows if f"{y - 1}-10-01" <= r["day"] <= f"{y}-09-30"]
        precip = sum(r["precip_mm"] for r in wy)
        summer = sum(r["precip_mm"] for r in wy if r["day"][5:7] in ("06", "07", "08", "09"))
        frost = sum(r["t_min_c"] < 0 for r in wy)
        hot = sum(r["t_max_c"] >= 38 for r in wy)
        assert 300 < precip < 800, (y, precip)
        assert summer < 0.1 * precip
        assert 20 < frost < 110
        assert hot >= 1
        winter = [r for r in wy if r["day"][5:7] in ("11", "12", "01", "02")]
        assert 700 < sum(r["chill_hours"] for r in winter) < 1800
        assert 40 < sum(r["chill_portions"] for r in winter) < 110
    jul = [r for r in rows if r["day"][5:7] == "07"]
    jan = [r for r in rows if r["day"][5:7] == "01"]
    assert 33 < np.mean([r["t_max_c"] for r in jul]) < 40
    assert -5 < np.mean([r["t_min_c"] for r in jan]) < 2
    assert np.mean([r["et0_mm"] for r in jul]) > 4 * np.mean([r["et0_mm"] for r in jan])


def test_synthetic_has_a_late_frost_night_somewhere():
    src = ws.SyntheticSource()
    p = wp.fetch_payload(src, [_cell()], date(2015, 3, 15), date(2025, 5, 15), "x")
    late = [r for r in p["daily"] if "03-15" <= r["day"][5:] <= "05-15" and r["t_min_c"] < 0]
    assert late


# ---------------------------------------------------------------------------------------
# ERA5-Land with a fake CDS client
# ---------------------------------------------------------------------------------------

TODAY = date(2026, 11, 27)
PRELIM_FROM = datetime(2026, 9, 1)
ELEV = 850.0


def _truth_t2m_k(t: datetime) -> float:
    return 273.15 + 2 + 0.25 * t.hour


def _acc(t: datetime, per_hour: float) -> float:
    """ERA5-Land accumulation of a constant hourly amount: since 00 UTC, 24 h at 00."""
    return per_hour * (24 if t.hour == 0 else t.hour)


class FakeCds:
    def __init__(self, zip_split: bool = False, fail_after_day: int | None = None):
        self.requests: list[dict] = []
        self.zip_split = zip_split
        self.fail_after_day = fail_after_day

    def retrieve(self, dataset, request, target):
        assert dataset == "reanalysis-era5-land"
        self.requests.append(request)
        days = [int(x) for x in request["day"]]
        if self.fail_after_day and request["month"] == "11" and max(days) > self.fail_after_day:
            raise RuntimeError("the request you have submitted is not valid: no data yet")
        n, w, s, e = request["area"]
        lats = np.round(np.arange(np.ceil(s * 10), np.floor(n * 10) + 1)[::-1] / 10, 1)
        lons = np.round(np.arange(np.ceil(w * 10), np.floor(e * 10) + 1) / 10, 1)
        y, m = int(request["year"]), int(request["month"])
        times = (
            [datetime(y, m, dd, hh) for dd in days for hh in range(24)]
            if request["variable"] != ["geopotential"]
            else [datetime(y, m, days[0])]
        )
        shape = (len(times), len(lats), len(lons))

        def field(fn):
            v = np.array([fn(t) for t in times], dtype="float32")
            return (
                ("valid_time", "latitude", "longitude"),
                np.broadcast_to(v[:, None, None], shape).copy(),
            )

        coords = {
            "valid_time": np.array(times, dtype="datetime64[ns]"),
            "latitude": lats,
            "longitude": lons,
            "expver": ("valid_time", ["0005" if t >= PRELIM_FROM else "0001" for t in times]),
            "number": 0,
        }
        if request["variable"] == ["geopotential"]:
            ds = xr.Dataset({"z": field(lambda t: ELEV * 9.80665)}, coords=coords)
            ds.to_netcdf(target, engine="h5netcdf")
            return
        allv = {
            "t2m": lambda t: _truth_t2m_k(t),
            "d2m": lambda t: _truth_t2m_k(t) - 3,
            "u10": lambda t: 3.0,
            "v10": lambda t: -4.0,
            "sp": lambda t: 92000.0,
            "tp": lambda t: _acc(t, 0.0001),
            "ssrd": lambda t: _acc(t, 360000.0),
        }
        wanted = {ws.ERA5_VARIABLES[v] for v in request["variable"]}
        inst = {k: field(f) for k, f in allv.items() if k in wanted and k not in ("tp", "ssrd")}
        accu = {k: field(f) for k, f in allv.items() if k in wanted and k in ("tp", "ssrd")}
        if not self.zip_split:
            xr.Dataset({**inst, **accu}, coords=coords).to_netcdf(target, engine="h5netcdf")
            return
        tmp = Path(target).parent / "parts"
        tmp.mkdir(exist_ok=True)
        a, b = (
            tmp / "data_stream-oper_stepType-instant.nc",
            tmp / "data_stream-oper_stepType-accum.nc",
        )
        xr.Dataset(inst, coords=coords).to_netcdf(a, engine="h5netcdf")
        xr.Dataset(accu, coords=coords).to_netcdf(b, engine="h5netcdf")
        with zipfile.ZipFile(target, "w") as z:
            z.write(a, a.name)
            z.write(b, b.name)


def _era5(tmp_path, fake, **kw) -> ws.Era5LandSource:
    return ws.Era5LandSource(
        tmp_path / "cache", client_factory=lambda: fake, today=TODAY, log=lambda _m: None, **kw
    )


def _check_rows(rows, prelim: bool):
    assert rows
    for r in rows:
        assert r["hours_count"] == 24
        assert r["t_min_c"] == pytest.approx(2.0)
        assert r["t_max_c"] == pytest.approx(7.75)
        assert r["t_mean_c"] == pytest.approx(4.875, abs=0.006)
        assert r["precip_mm"] == pytest.approx(2.4, abs=1e-3)
        assert r["solar_mj_m2"] == pytest.approx(8.64, abs=1e-3)
        assert r["wind_mean_ms"] == pytest.approx(5 * derive.WIND_10M_TO_2M, abs=0.01)
        assert r["et0_mm"] is not None
        assert r["status"] == ("preliminary" if prelim else "final")


@pytest.mark.parametrize("zip_split", [False, True])
def test_era5_land_fetch_payload(tmp_path, zip_split):
    fake = FakeCds(zip_split=zip_split)
    src = _era5(tmp_path, fake)
    cell = ws.Cell("era5_land", 37.1, 37.4)
    p = wp.fetch_payload(src, [cell], date(2026, 11, 10), date(2026, 11, 12), "t")
    assert p["cells"][0]["elevation_m"] == ELEV
    rows = p["daily"]
    assert [r["day"] for r in rows] == ["2026-11-10", "2026-11-11", "2026-11-12"]
    _check_rows(rows, prelim=True)
    assert rows[0]["dataset"] == "reanalysis-era5-land" and rows[0]["method"] == "weather_daily"
    months = [(r["year"], r["month"]) for r in fake.requests if r["variable"] != ["geopotential"]]
    # from October 2026 (the day before the chill season start) to November 2026
    assert months == [("2026", "10"), ("2026", "11")]
    req = fake.requests[0]
    assert req["data_format"] == "netcdf"
    assert set(req["variable"]) == set(ws.ERA5_VARIABLES)
    assert req["time"] == [f"{h:02d}:00" for h in range(24)]
    n, w, s, e = req["area"]
    assert (n, w, s, e) == (37.44, 36.96, 36.46, 37.94)  # the tile, not the cell
    # the current month is asked only up to today - lag
    nov = [r for r in fake.requests if (r["year"], r["month"]) == ("2026", "11")][0]
    assert nov["day"][-1] == "22"
    assert (tmp_path / "cache" / ".gitignore").read_text().strip().endswith("*")


def test_era5_land_final_days_and_month_boundary(tmp_path):
    src = _era5(tmp_path, FakeCds())
    cell = ws.Cell("era5_land", 37.1, 37.4)
    # 1 Feb local starts at 31 Jan 21:00 UTC: hours from two monthly files
    p = wp.fetch_payload(src, [cell], date(2026, 1, 31), date(2026, 2, 1), "t")
    _check_rows(p["daily"], prelim=False)


def test_era5_land_status_by_age_without_expver(tmp_path, monkeypatch):
    src = _era5(tmp_path, FakeCds())
    cell = ws.Cell("era5_land", 37.1, 37.4)
    orig = ws._normalise

    def drop_expver(ds):
        ds = orig(ds)
        return ds.drop_vars("expver", errors="ignore")

    monkeypatch.setattr(ws, "_normalise", drop_expver)
    p = wp.fetch_payload(src, [cell], date(2026, 8, 20), date(2026, 8, 30), "t")
    status = {r["day"]: r["status"] for r in p["daily"]}
    cutoff = (TODAY - timedelta(days=ws.PRELIMINARY_AGE_DAYS)).isoformat()
    assert all((s == "preliminary") == (d >= cutoff) for d, s in status.items())
    assert set(status.values()) == {"final", "preliminary"}


def test_era5_land_cache_reuse_and_refresh(tmp_path):
    cell = ws.Cell("era5_land", 37.1, 37.4)
    first = FakeCds()
    wp.fetch_payload(_era5(tmp_path, first), [cell], date(2026, 10, 30), date(2026, 11, 2), "t")
    assert len(first.requests) == 15  # Oct 2025 .. Nov 2026 + geopotential

    again = FakeCds()
    p = wp.fetch_payload(_era5(tmp_path, again), [cell], date(2026, 10, 30), date(2026, 11, 2), "t")
    assert again.requests == []
    _check_rows(p["daily"], prelim=True)

    # stale recent months are fetched again; settled months stay cached
    old = time.time() - 2 * ws.CACHE_FRESH_HOURS * 3600
    for f in (tmp_path / "cache").rglob("*.nc"):
        os.utime(f, (old, old))
    third = FakeCds()
    wp.fetch_payload(_era5(tmp_path, third), [cell], date(2026, 10, 30), date(2026, 11, 2), "t")
    assert [(r["year"], r["month"]) for r in third.requests] == [
        ("2026", "08"),
        ("2026", "09"),
        ("2026", "10"),
        ("2026", "11"),
    ]


def test_era5_land_request_budget_and_resume(tmp_path):
    cell = ws.Cell("era5_land", 37.1, 37.4)
    fake = FakeCds()
    with pytest.raises(ws.Incomplete):
        wp.fetch_payload(
            _era5(tmp_path, fake, max_requests=5),
            [cell],
            date(2026, 10, 30),
            date(2026, 11, 2),
            "t",
        )
    assert len(fake.requests) == 5
    more = FakeCds()
    p = wp.fetch_payload(_era5(tmp_path, more), [cell], date(2026, 10, 30), date(2026, 11, 2), "t")
    assert len(more.requests) == 10  # the 9 remaining months + geopotential
    assert len(p["daily"]) == 4


def test_era5_land_new_cell_in_a_tile_needs_no_request(tmp_path):
    days = (date(2026, 10, 30), date(2026, 11, 2))
    a, b = ws.Cell("era5_land", 37.1, 37.4), ws.Cell("era5_land", 36.8, 37.9)
    wp.fetch_payload(_era5(tmp_path, FakeCds()), [a], *days, "t")
    # an interrupted backfill goes on from its cache when an orchard is added
    again = FakeCds()
    p = wp.fetch_payload(_era5(tmp_path, again), [a, b], *days, "t")
    assert again.requests == []
    assert len(p["daily"]) == 8
    # a cell of another tile costs its own months only
    other = FakeCds()
    far = ws.Cell("era5_land", 37.1, 38.0)
    wp.fetch_payload(_era5(tmp_path, other), [a, b, far], *days, "t")
    assert len(other.requests) == 15
    assert {tuple(r["area"]) for r in other.requests} == {ws.tile_box(far)}


def test_era5_land_shortens_a_request_for_unpublished_days(tmp_path):
    cell = ws.Cell("era5_land", 37.1, 37.4)
    fake = FakeCds(fail_after_day=20)
    src = _era5(tmp_path, fake)
    series = src.hourly(
        [cell], datetime(2026, 10, 31, 21, tzinfo=UTC), datetime(2026, 11, 22, 21, tzinfo=UTC)
    )
    nov = [r["day"][-1] for r in fake.requests if r["month"] == "11"]
    assert nov == ["22", "21", "20"]
    h = series[cell.key]
    # hours after 20 Nov 23:00 UTC are missing: local 21 Nov has 3 hours and is left out
    assert np.isnan(h.t2m_c[-1]) and np.isfinite(h.t2m_c[0])
    rows = derive.daily_rows(
        h, date(2026, 11, 10), date(2026, 11, 22), lat_deg=37.1, elevation_m=ELEV
    )
    assert rows[-1]["day"] == "2026-11-20"


def test_era5_land_normals_variables(tmp_path):
    fake = FakeCds()
    src = _era5(tmp_path, fake, variables=ws.NORMALS_VARIABLES)
    cell = ws.Cell("era5_land", 37.1, 37.4)
    h = src.hourly([cell], START, START + timedelta(days=2))[cell.key]
    assert h.d2m_c is None and h.u10_ms is None and h.ssrd_j is None
    assert np.allclose(h.tp_mm[1:], 0.1)
    assert set(fake.requests[0]["variable"]) == set(ws.NORMALS_VARIABLES)
    files = [f for f in (tmp_path / "cache").rglob("*.nc") if f.name != "geopotential.nc"]
    assert files and all(f.parent.name == "t2m-tp" for f in files)


def test_cds_client_needs_credentials(monkeypatch, tmp_path):
    monkeypatch.delenv("CDSAPI_KEY", raising=False)
    monkeypatch.delenv("CDSAPI_URL", raising=False)
    monkeypatch.setenv("CDSAPI_RC", str(tmp_path / "missing"))
    with pytest.raises(ws.SourceError, match="CDSAPI_KEY"):
        ws.cds_client()


def test_cds_client_from_environment(monkeypatch):
    import cdsapi

    seen = {}

    class Client:
        def __init__(self, **kw):
            seen.update(kw)

    monkeypatch.setattr(cdsapi, "Client", Client)
    monkeypatch.setenv("CDSAPI_KEY", "not-a-real-key")
    monkeypatch.delenv("CDSAPI_URL", raising=False)
    ws.cds_client()
    assert seen["url"] == ws.DEFAULT_CDSAPI_URL and seen["key"] == "not-a-real-key"
