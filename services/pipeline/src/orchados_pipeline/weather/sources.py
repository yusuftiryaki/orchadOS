"""Hourly weather sources: `era5_land` (Copernicus CDS) and `synthetic`.

A source snaps points to its grid and returns, per cell, a regular hourly UTC
series (derive.Hourly) covering a requested range, with NaN where it has no value.
"""

from __future__ import annotations

import hashlib
import json
import math
import os
import time
import zipfile
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import numpy as np

from .derive import (
    GSC,
    LOCAL_OFFSET,
    Hourly,
    deaccumulate,
    pressure_from_elevation,
    sat_vapour_pressure,
)

PIPELINE_ROOT = Path(__file__).resolve().parents[3]
DEFAULT_CACHE = PIPELINE_ROOT / ".weather-cache"
SOURCES = ("era5_land", "synthetic")
GRID_DEG = 0.1


class SourceError(RuntimeError):
    pass


def snap(value: float, step: float = GRID_DEG) -> float:
    """Nearest grid coordinate (half away from zero), rounded to 6 decimals like the
    database's numeric(9,6) cell centres."""
    k = math.floor(abs(value) / step + 0.5)
    return round(math.copysign(k * step, value), 6) if k else 0.0


@dataclass
class Cell:
    source: str
    grid_lat: float
    grid_lon: float
    resolution_deg: float = GRID_DEG
    elevation_m: float | None = None

    @property
    def key(self) -> tuple[str, float, float]:
        return (self.source, self.grid_lat, self.grid_lon)

    def ref(self) -> dict:
        """The fields that tie a daily or normal row to its cell in the payload."""
        return {"source": self.source, "grid_lat": self.grid_lat, "grid_lon": self.grid_lon}

    def row(self) -> dict:
        return {
            **self.ref(),
            "resolution_deg": self.resolution_deg,
            "elevation_m": None if self.elevation_m is None else round(self.elevation_m, 1),
        }


def cells_for_points(source: str, points: Iterable[tuple[float, float]]) -> list[Cell]:
    """Snap points to the 0.1° grid and de-duplicate, in a stable order."""
    seen: dict[tuple[float, float], Cell] = {}
    for lat, lon in points:
        if not (-90 <= lat <= 90 and -180 <= lon <= 180):
            raise SourceError(f"point out of range: {lat}, {lon}")
        k = (snap(lat), snap(lon))
        seen.setdefault(k, Cell(source, *k))
    return [seen[k] for k in sorted(seen)]


def _hours(start: datetime, end: datetime) -> int:
    if end < start:
        raise SourceError(f"empty range {start} .. {end}")
    return int((end - start) / timedelta(hours=1)) + 1


# ---------------------------------------------------------------------------------------
# Synthetic
# ---------------------------------------------------------------------------------------

SYNTHETIC_DATASET = "orchados-synthetic-weather-v1"
SYNTHETIC_ELEVATION_M = 850.0
SYNTHETIC_SEED = 19


def _cos_season(doy: np.ndarray, phase_doy: float) -> np.ndarray:
    return np.cos(2 * np.pi * (doy - phase_doy) / 365.25)


class SyntheticSource:
    """Deterministic hourly weather resembling Gaziantep (about 850 m).

    Every value is a function of (seed, cell, hour) only, never of the requested
    range, so overlapping fetches agree and reruns give the same rows. Seasonal
    and diurnal temperature curve (January mean about 3 °C, July about 28 °C, July
    afternoons about 36 °C), smooth multi-day anomalies (winter frosts down to
    about -10 °C, some summer days above 38 °C, the odd frost night in the late
    frost window), winter-heavy rain (about 500-600 mm a year, almost none June to
    September), humidity, wind, clear-sky-based solar radiation and pressure.
    """

    name = "synthetic"
    dataset = SYNTHETIC_DATASET
    resolution_deg = GRID_DEG

    def __init__(self, seed: int = SYNTHETIC_SEED):
        if seed < 0:
            raise SourceError("seed must be non-negative")
        self.seed = seed

    def elevation(self, cell: Cell) -> float:
        return SYNTHETIC_ELEVATION_M

    def elevations(self, cells: list[Cell]) -> None:
        for c in cells:
            c.elevation_m = self.elevation(c)

    def _ints(self, cell: Cell) -> list[int]:
        return [
            self.seed,
            int(round((cell.grid_lat + 90) * 10)),
            int(round((cell.grid_lon + 180) * 10)),
        ]

    def _knot(self, cell: Cell, j: int) -> float:
        # Temperature anomaly knots every 3 days (smooth spells), standard normal.
        return float(np.random.default_rng([*self._ints(cell), 1, j + 100000]).standard_normal())

    def _day(self, cell: Cell, ordinal: int) -> dict:
        rng = np.random.default_rng([*self._ints(cell), 2, ordinal])
        u = rng.random(8)
        return {
            "wet_u": u[0],
            "amount_u": u[1],
            "rain_start": int(u[2] * 24),
            "rain_len": 2 + int(u[3] * 7),
            "wind": u[4],
            "dir": u[5] * 2 * np.pi,
            "cloud": u[6],
            "daily_noise": rng.standard_normal(),
        }

    def hourly(self, cells: list[Cell], start: datetime, end: datetime) -> dict[tuple, Hourly]:
        n = _hours(start, end)
        utc = np.array([start + timedelta(hours=k) for k in range(n)])
        local = [t + LOCAL_OFFSET for t in utc]
        ordinal = np.array([t.toordinal() for t in local])
        hour = np.array([t.hour for t in local], dtype=float)
        doy = np.array([t.timetuple().tm_yday for t in local], dtype=float)
        # days since an epoch, as a float, for the smooth anomaly
        tday = ordinal + hour / 24.0
        out = {}
        for cell in cells:
            cell.elevation_m = self.elevation(cell)
            out[cell.key] = self._series(cell, start, utc, ordinal, hour, doy, tday)
        return out

    def _series(self, cell, start, utc, ordinal, hour, doy, tday) -> Hourly:
        cs = _cos_season(doy, 18.0)  # -1 mid-July, +1 mid-January
        t_season = 15.8 - 12.8 * cs
        amp = 6.5 - 2.0 * cs  # diurnal half range: 4.5 winter, 8.5 summer
        sd = 3.0 + 1.0 * cs  # anomaly std: 4 winter, 2 summer

        # smooth anomaly: cosine interpolation between knots every 3 days
        j = np.floor(tday / 3.0).astype(int)
        frac = tday / 3.0 - j
        knots = {k: self._knot(cell, k) for k in np.unique(np.concatenate([j, j + 1]))}
        k0 = np.array([knots[k] for k in j])
        k1 = np.array([knots[k] for k in j + 1])
        w = (1 - np.cos(np.pi * frac)) / 2
        anomaly = sd * ((1 - w) * k0 + w * k1)

        days = {o: self._day(cell, int(o)) for o in np.unique(ordinal)}
        dn = np.array([days[o]["daily_noise"] for o in ordinal])
        diurnal = np.cos(2 * np.pi * (hour - 15.0) / 24.0)
        t2m = t_season + anomaly + 0.8 * dn + amp * diurnal

        # rain: wet-day probability and mean amount follow the winter-heavy season
        wint = 0.5 + 0.5 * _cos_season(doy, 15.0)  # 1 mid-January, 0 mid-July
        p_wet = 0.006 + 0.34 * wint
        mean_mm = 4.0 + 6.0 * wint
        tp = np.zeros(len(utc))
        wet_day = np.zeros(len(utc), dtype=bool)
        for i, o in enumerate(ordinal):
            d = days[o]
            if d["wet_u"] < p_wet[i]:
                wet_day[i] = True
                total = -mean_mm[i] * math.log(1 - 0.999 * d["amount_u"])
                h0, ln = d["rain_start"], d["rain_len"]
                # local hours h0 .. h0+ln-1 (mod 24) of that day get equal shares;
                # the amount stamped t covers the hour before t
                if (hour[i] - 1 - h0) % 24 < ln:
                    tp[i] = round(total / ln, 3)

        # humidity: daily RH target (higher on wet days), constant vapour pressure
        rh = np.clip(0.55 + 0.17 * cs + 0.15 * wet_day, 0.2, 0.95)
        t_day_mean = t_season + anomaly + 0.8 * dn
        ea = rh * sat_vapour_pressure(t_day_mean)
        td = 237.3 * np.log(ea / 0.6108) / (17.27 - np.log(ea / 0.6108))
        td = np.minimum(td, t2m)

        # wind 10 m: daily level plus an afternoon maximum
        level = np.array([1.6 + 2.4 * days[o]["wind"] for o in ordinal])
        speed = np.maximum(0.3, level + 0.9 * np.sin(2 * np.pi * (hour - 9.0) / 24.0))
        theta = np.array([days[o]["dir"] for o in ordinal])
        u10, v10 = speed * np.cos(theta), speed * np.sin(theta)

        # solar: extraterrestrial radiation of the hour before t times a clearness index
        ssrd = np.zeros(len(utc))
        lat = math.radians(cell.grid_lat)
        for i, t in enumerate(utc):
            mid = t - timedelta(minutes=30)
            solar_h = (mid.hour + mid.minute / 60 + cell.grid_lon / 15.0) % 24
            dy = mid.timetuple().tm_yday
            decl = 0.409 * math.sin(2 * math.pi / 365 * dy - 1.39)
            dr = 1 + 0.033 * math.cos(2 * math.pi / 365 * dy)
            omega = math.radians(15 * (solar_h - 12))
            cosz = math.sin(lat) * math.sin(decl) + math.cos(lat) * math.cos(decl) * math.cos(omega)
            if cosz > 0:
                d = days[ordinal[i]]
                kt = 0.32 if wet_day[i] else 0.74 - 0.25 * d["cloud"] ** 3
                ssrd[i] = GSC * 60 * dr * cosz * kt * 1e6  # J m-2 in the hour

        p0 = pressure_from_elevation(SYNTHETIC_ELEVATION_M) * 1000
        sp = p0 + 300 * anomaly / np.maximum(sd, 1e-6) * -1  # high pressure on cold spells

        return Hourly(
            start=start,
            t2m_c=np.round(t2m, 3),
            d2m_c=np.round(td, 3),
            tp_mm=tp,
            ssrd_j=np.round(ssrd, 0),
            u10_ms=np.round(u10, 3),
            v10_ms=np.round(v10, 3),
            sp_pa=np.round(sp, 1),
            preliminary=np.zeros(len(utc), dtype=bool),
        )


# ---------------------------------------------------------------------------------------
# ERA5-Land (Copernicus Climate Data Store)
# ---------------------------------------------------------------------------------------

ERA5_LAND_DATASET = "reanalysis-era5-land"
# CDS variable name -> netCDF short name
ERA5_VARIABLES = {
    "2m_temperature": "t2m",
    "2m_dewpoint_temperature": "d2m",
    "total_precipitation": "tp",
    "surface_solar_radiation_downwards": "ssrd",
    "10m_u_component_of_wind": "u10",
    "10m_v_component_of_wind": "v10",
    "surface_pressure": "sp",
}
# Normals need only precipitation and the chill models.
NORMALS_VARIABLES = ("2m_temperature", "total_precipitation")
ACCUMULATED = ("tp", "ssrd")
# ERA5-Land-T (preliminary) arrives about 5 days after real time; the final data
# replace it 2-3 months later.
ERA5_LAND_LAG_DAYS = 5
PRELIMINARY_AGE_DAYS = 92  # without expver: days younger than this are preliminary
FINAL_EXPVERS = {"1", "0001"}
# A cached month is reused for good once it is older than this; younger months
# may still change (preliminary -> final) and are reused only while fresh.
CACHE_FINAL_AGE_DAYS = 100
CACHE_FRESH_HOURS = 12
# Requests ask whole 1° x 1° tiles at fixed places, never a box around the cells: a
# tile's cached months stay valid when an orchard is added. The latitude edges lie
# on the half degree, so that 37.0 N does not cut the Gaziantep orchards in two.
TILE_CELLS = 10
TILE_LAT_OFFSET_CELLS = 5
DEFAULT_CDSAPI_URL = "https://cds.climate.copernicus.eu/api"


class Incomplete(SourceError):
    """The request budget (--max-requests) ran out before every month was cached."""


def cds_client():
    """A cdsapi client from CDSAPI_KEY (and CDSAPI_URL) or ~/.cdsapirc."""
    import cdsapi

    key = os.environ.get("CDSAPI_KEY")
    url = os.environ.get("CDSAPI_URL") or (DEFAULT_CDSAPI_URL if key else None)
    if key:
        return cdsapi.Client(url=url, key=key, quiet=True, progress=False)
    rc = Path(os.environ.get("CDSAPI_RC", Path.home() / ".cdsapirc"))
    if not rc.is_file():
        raise SourceError(
            "no CDS credentials: set CDSAPI_KEY (and optionally CDSAPI_URL) or create "
            "~/.cdsapirc (services/pipeline/README.md, Hava verisi)"
        )
    return cdsapi.Client(quiet=True, progress=False)


def tile_box(cell: Cell) -> tuple[float, float, float, float]:
    """CDS area [N, W, S, E] of the fixed tile holding the cell, padded by just under
    half a grid step (so it holds its own grid points and no others)."""
    pad = GRID_DEG / 2 - 0.01

    def edges(value: float, offset: int, limit: float) -> tuple[float, float]:
        k = round(value / GRID_DEG)
        first = (k - offset) // TILE_CELLS * TILE_CELLS + offset
        low, high = first * GRID_DEG - pad, (first + TILE_CELLS - 1) * GRID_DEG + pad
        return round(max(low, -limit), 2), round(min(high, limit), 2)

    s, n = edges(cell.grid_lat, TILE_LAT_OFFSET_CELLS, 90.0)
    w, e = edges(cell.grid_lon, 0, 180.0)
    return (n, w, s, e)


def group_cells(
    cells: list[Cell],
) -> list[tuple[tuple[float, float, float, float], list[Cell]]]:
    """(tile box, its cells) for every tile with a cell, in a stable order."""
    groups: dict[tuple[float, float, float, float], list[Cell]] = {}
    for c in sorted(cells, key=lambda c: (c.grid_lat, c.grid_lon)):
        groups.setdefault(tile_box(c), []).append(c)
    return list(groups.items())


def _months(first: date, last: date) -> list[tuple[int, int]]:
    out, y, m = [], first.year, first.month
    while (y, m) <= (last.year, last.month):
        out.append((y, m))
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)
    return out


def _month_end(y: int, m: int) -> date:
    return (date(y + 1, 1, 1) if m == 12 else date(y, m + 1, 1)) - timedelta(days=1)


class Era5LandSource:
    """Hourly ERA5-Land from the CDS, month by month, cached on disk.

    Requests: one per (tile, month, variable set), netCDF; the tiles are fixed
    (tile_box), so the request does not depend on which cells it serves. Cached
    months under `<cache>/era5_land/<tile box>/<varset>/YYYY-MM.nc` with a `.json`
    sidecar; months older than CACHE_FINAL_AGE_DAYS are reused for good,
    younger ones only for CACHE_FRESH_HOURS, so an interrupted run resumes and the
    daily update refetches what may still change. `max_requests` limits the CDS
    requests of one run (Incomplete when it runs out).
    """

    name = "era5_land"
    dataset = ERA5_LAND_DATASET
    resolution_deg = GRID_DEG

    def __init__(
        self,
        cache_dir: Path | None = None,
        *,
        client_factory: Callable[[], object] = cds_client,
        today: date | None = None,
        max_requests: int | None = None,
        variables: tuple[str, ...] = tuple(ERA5_VARIABLES),
        log: Callable[[str], None] = print,
    ):
        self.cache = Path(cache_dir or os.environ.get("WEATHER_CACHE_DIR") or DEFAULT_CACHE)
        self._factory = client_factory
        self._client = None
        self.today = today or (datetime.now(UTC) + LOCAL_OFFSET).date()
        self.max_requests = max_requests
        self.requests = 0
        self.variables = tuple(variables)
        self.log = log

    # -- cache ---------------------------------------------------------------------------

    def _ensure_cache(self) -> None:
        self.cache.mkdir(parents=True, exist_ok=True)
        gi = self.cache / ".gitignore"
        if not gi.exists():
            gi.write_text("# downloaded weather data, never committed\n*\n")

    def _varset(self) -> str:
        if set(self.variables) == set(ERA5_VARIABLES):
            return "all"
        short = sorted(ERA5_VARIABLES[v] for v in self.variables)
        return "-".join(short)

    def _dir(self, box) -> Path:
        n, w, s, e = box
        return self.cache / "era5_land" / f"n{n}_w{w}_s{s}_e{e}"

    def _client_once(self):
        if self._client is None:
            self._client = self._factory()
        return self._client

    def _retrieve(self, request: dict, target: Path) -> None:
        if self.max_requests is not None and self.requests >= self.max_requests:
            raise Incomplete(f"request budget of {self.max_requests} used up")
        self.requests += 1
        tmp = target.with_suffix(".part")
        tmp.unlink(missing_ok=True)
        self.log(
            f"cds: {ERA5_LAND_DATASET} {request.get('year')}-{request.get('month')} "
            f"area {request['area']}"
        )
        self._client_once().retrieve(ERA5_LAND_DATASET, request, str(tmp))
        tmp.replace(target)

    def _month_file(self, box, y: int, m: int) -> Path | None:
        """The cached (or freshly downloaded) file of one month; None if nothing yet."""
        last_wanted = min(_month_end(y, m), self.today - timedelta(days=ERA5_LAND_LAG_DAYS))
        if last_wanted < date(y, m, 1):
            return None
        d = self._dir(box) / self._varset()
        path, meta_path = d / f"{y:04d}-{m:02d}.nc", d / f"{y:04d}-{m:02d}.json"
        if path.exists() and meta_path.exists():
            meta = json.loads(meta_path.read_text())
            settled = _month_end(y, m) <= self.today - timedelta(days=CACHE_FINAL_AGE_DAYS)
            age_h = (time.time() - path.stat().st_mtime) / 3600
            if meta.get("last_day") == _month_end(y, m).isoformat() and settled:
                return path
            if (
                age_h < CACHE_FRESH_HOURS
                and (meta.get("last_day") or "") >= last_wanted.isoformat()
            ):
                return path
        self._ensure_cache()
        d.mkdir(parents=True, exist_ok=True)
        # The newest days may not be published yet: shorten the request a few times.
        err: Exception | None = None
        for back in range(4):
            last = last_wanted - timedelta(days=back)
            if last < date(y, m, 1):
                break
            req = {
                "variable": list(self.variables),
                "year": f"{y:04d}",
                "month": f"{m:02d}",
                "day": [f"{k:02d}" for k in range(1, last.day + 1)],
                "time": [f"{h:02d}:00" for h in range(24)],
                "area": list(box),
                "data_format": "netcdf",
                "download_format": "unarchived",
            }
            try:
                self._retrieve(req, path)
            except Incomplete:
                raise
            except Exception as e:  # noqa: BLE001 - CDS raises plain exceptions
                err = e
                if last < self.today - timedelta(days=CACHE_FINAL_AGE_DAYS):
                    break  # an old month that fails is a real error
                continue
            meta_path.write_text(
                json.dumps(
                    {
                        "dataset": ERA5_LAND_DATASET,
                        "variables": list(self.variables),
                        "area": list(box),
                        "last_day": last.isoformat(),
                        "fetched_at": datetime.now(UTC).isoformat(),
                        "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
                    }
                )
            )
            return path
        raise SourceError(f"CDS request for {y:04d}-{m:02d} area {list(box)} failed: {err}")

    def _geo_file(self, box) -> Path:
        d = self._dir(box)
        path = d / "geopotential.nc"
        if path.exists():
            return path
        self._ensure_cache()
        d.mkdir(parents=True, exist_ok=True)
        # The invariant field: any one hour gives the cell's surface geopotential.
        req = {
            "variable": ["geopotential"],
            "year": "2020",
            "month": "01",
            "day": ["01"],
            "time": ["00:00"],
            "area": list(box),
            "data_format": "netcdf",
            "download_format": "unarchived",
        }
        self._retrieve(req, path)
        return path

    # -- reading -------------------------------------------------------------------------

    def elevations(self, cells: list[Cell]) -> None:
        for box, group in group_cells(cells):
            ds = open_cds_netcdf(self._geo_file(box))
            for c in group:
                z = _point(ds, "z", c)
                c.elevation_m = float(np.nanmean(z)) / 9.80665 if np.isfinite(z).any() else None

    def hourly(self, cells: list[Cell], start: datetime, end: datetime) -> dict[tuple, Hourly]:
        n = _hours(start, end)
        # one more UTC day in front: the amounts of the first hours are differences
        first = (start - timedelta(days=1)).date()
        months = _months(first, end.date())
        out: dict[tuple, Hourly] = {}
        incomplete: Incomplete | None = None
        files_by_group = []
        for box, group in group_cells(cells):
            files = []
            for y, m in months:
                try:
                    f = self._month_file(box, y, m)
                except Incomplete as e:
                    incomplete = e
                    break
                if f is not None:
                    files.append(f)
            files_by_group.append((group, files))
        if incomplete is not None:
            raise incomplete
        self.elevations(cells)
        for group, files in files_by_group:
            series = read_hourly(files, group, start, n, self.today)
            out.update(series)
        return out


# ---------------------------------------------------------------------------------------
# netCDF reading (xarray + h5netcdf)
# ---------------------------------------------------------------------------------------


def open_cds_netcdf(path: Path):
    """One dataset from a CDS download: a netCDF file, or a zip of netCDF files
    (the CDS splits instantaneous and accumulated fields into two files)."""
    import xarray as xr

    path = Path(path)
    with open(path, "rb") as f:
        magic = f.read(4)
    if magic[:2] == b"PK":
        parts = []
        with zipfile.ZipFile(path) as z:
            for name in sorted(z.namelist()):
                if name.endswith(".nc"):
                    # rewritten every time: a refetched month replaces its parts
                    target = path.parent / f"{path.stem}.{Path(name).name}"
                    target.write_bytes(z.read(name))
                    parts.append(_normalise(xr.load_dataset(target, engine="h5netcdf")))
        if not parts:
            raise SourceError(f"{path}: zip without netCDF files")
        return xr.merge(parts, compat="override", join="outer")
    # loaded into memory and closed: month files are small and may be replaced
    return _normalise(xr.load_dataset(path, engine="h5netcdf"))


def _normalise(ds):
    """valid_time as the time coordinate, no ensemble dimension."""
    if "valid_time" not in ds.coords and "time" in ds.coords:
        ds = ds.rename({"time": "valid_time"})
    for dim in ("number",):
        if dim in ds.dims:
            ds = ds.isel({dim: 0})
        elif dim in ds.coords:
            ds = ds.drop_vars(dim)
    if "expver" in ds.dims:
        # old CDS layout: a separate expver dimension (final 1, preliminary 5); merge
        # the two and fall back to the age rule for the status
        ds = ds.max(dim="expver").drop_vars("expver", errors="ignore")
    return ds


def _point(ds, var: str, cell: Cell) -> np.ndarray:
    if var not in ds:
        return np.array([np.nan])
    sel = ds[var].sel(latitude=cell.grid_lat, longitude=cell.grid_lon, method="nearest")
    if (
        abs(float(sel.latitude) - cell.grid_lat) > GRID_DEG / 2
        or abs(float(sel.longitude) - cell.grid_lon) > GRID_DEG / 2
    ):
        raise SourceError(f"cell {cell.grid_lat},{cell.grid_lon} is not in the downloaded area")
    return np.asarray(sel.values, dtype=float).ravel()


def read_hourly(
    files: list[Path], cells: list[Cell], start: datetime, n: int, today: date
) -> dict[tuple, Hourly]:
    """Regular hourly series start .. start + (n-1) h from monthly CDS files."""
    grid_start = start - timedelta(days=1)
    m = n + 24
    idx_time = np.array(
        [
            np.datetime64((grid_start + timedelta(hours=k)).replace(tzinfo=None), "ns")
            for k in range(m)
        ]
    )
    utc_hours = np.array([(grid_start + timedelta(hours=k)).hour for k in range(m)])
    out = {}
    datasets = [open_cds_netcdf(f) for f in files]
    for cell in cells:
        cols: dict[str, np.ndarray] = {}
        prelim = np.zeros(m, dtype=bool)
        have_expver = False
        for short in [ERA5_VARIABLES[v] for v in ERA5_VARIABLES]:
            cols[short] = np.full(m, np.nan)
        for ds in datasets:
            times = np.asarray(ds["valid_time"].values, dtype="datetime64[ns]")
            pos = np.searchsorted(idx_time, times)
            ok = (pos < m) & (idx_time[np.minimum(pos, m - 1)] == times)
            for short in cols:
                if short in ds:
                    vals = _point(ds, short, cell)
                    cols[short][pos[ok]] = vals[ok]
            if "expver" in ds.coords and ds["expver"].ndim == 1:
                have_expver = True
                ev = [str(x).strip() for x in np.asarray(ds["expver"].values)]
                pre = np.array([e not in FINAL_EXPVERS for e in ev])
                prelim[pos[ok]] = pre[ok]
        if not have_expver:
            cutoff = np.datetime64(
                datetime.combine(today - timedelta(days=PRELIMINARY_AGE_DAYS), datetime.min.time()),
                "ns",
            )
            prelim = idx_time >= cutoff
        tp = deaccumulate(cols["tp"], utc_hours) * 1000.0  # m -> mm
        ssrd = deaccumulate(cols["ssrd"], utc_hours)  # J m-2
        sl = slice(24, 24 + n)

        def present(short, arr, cols=cols, sl=sl):
            return arr[sl] if np.isfinite(cols[short]).any() else None

        out[cell.key] = Hourly(
            start=start,
            t2m_c=cols["t2m"][sl] - 273.15,
            d2m_c=None if not np.isfinite(cols["d2m"]).any() else cols["d2m"][sl] - 273.15,
            tp_mm=present("tp", tp),
            ssrd_j=present("ssrd", ssrd),
            u10_ms=present("u10", cols["u10"]),
            v10_ms=present("v10", cols["v10"]),
            sp_pa=present("sp", cols["sp"]),
            preliminary=prelim[sl],
        )
    for ds in datasets:
        ds.close()
    return out


def make_source(name: str, **kw):
    if name == "synthetic":
        return SyntheticSource(seed=kw.get("seed", SYNTHETIC_SEED))
    if name == "era5_land":
        return Era5LandSource(
            kw.get("cache_dir"),
            today=kw.get("today"),
            max_requests=kw.get("max_requests"),
            variables=kw.get("variables", tuple(ERA5_VARIABLES)),
            log=kw.get("log", print),
        )
    raise SourceError(f"unknown source {name!r} (one of {', '.join(SOURCES)})")
