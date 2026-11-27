"""Pure derivations: hourly UTC series -> local-day rows (docs/veri-modeli.md, İP19).

Local day: Europe/Istanbul, UTC+3 all year (no daylight saving since 2016).

- Instantaneous fields (temperature, dewpoint, wind, pressure) at UTC time t belong
  to the local day of t + 3 h: local day D takes the samples at local 00:00..23:00,
  i.e. UTC D-1 21:00 .. D 20:00.
- Hourly amounts (precipitation, solar radiation) are stored at the end of their
  hour, as ERA5-Land stamps them; the amount stamped t covers (t - 1 h, t] and
  belongs to the local day of t + 3 h - 1 h: local day D takes the amounts stamped
  UTC D-1 22:00 .. D 21:00.

FAO-56 references: Allen, Pereira, Raes, Smith (1998), Crop evapotranspiration,
FAO Irrigation and Drainage Paper 56, chapter 3 (equation numbers in comments).

Chill portions: the Dynamic Model (Fishman, Erez, Couvillon 1987, J. Theor. Biol.
127; Erez et al. 1990) with the constants of Erez and Fishman as used by
chillR::Dynamic_Model (Luedeling; E0 = 4153.5, E1 = 12888.8, A0 = 139500,
A1 = 2.567e18, slope = 1.6, Tf = 277 K). See dynamic_model_portions().
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta

import numpy as np

LOCAL_OFFSET = timedelta(hours=3)
CHILL_HOURS_MIN_C = 0.0
CHILL_HOURS_MAX_C = 7.2
CHILL_SEASON_START = (11, 1)  # month, day; local 00:00
# Days with fewer temperature hours than this are not written (the tail of the
# fetched range, before the source has the whole local day).
MIN_HOURS_PER_DAY = 20

GSC = 0.0820  # solar constant, MJ m-2 min-1 (FAO-56 eq. 21)
SIGMA = 4.903e-9  # Stefan-Boltzmann, MJ K-4 m-2 day-1 (FAO-56 eq. 39)
# Wind speed at 10 m -> 2 m above a short grass surface (FAO-56 eq. 47).
WIND_10M_TO_2M = 4.87 / math.log(67.8 * 10.0 - 5.42)


# ---------------------------------------------------------------------------------------
# FAO-56 building blocks
# ---------------------------------------------------------------------------------------


def sat_vapour_pressure(t_c):
    """e°(T), kPa (eq. 11). Works on floats and arrays."""
    return 0.6108 * np.exp(17.27 * np.asarray(t_c, dtype=float) / (np.asarray(t_c) + 237.3))


def slope_vapour_pressure(t_c: float) -> float:
    """Δ, kPa °C-1 (eq. 13)."""
    return float(4098.0 * sat_vapour_pressure(t_c) / (t_c + 237.3) ** 2)


def pressure_from_elevation(z_m: float) -> float:
    """Atmospheric pressure, kPa (eq. 7)."""
    return 101.3 * ((293.0 - 0.0065 * z_m) / 293.0) ** 5.26


def psychrometric_constant(p_kpa: float) -> float:
    """γ, kPa °C-1 (eq. 8)."""
    return 0.665e-3 * p_kpa


def ea_from_rh_extremes(t_min: float, t_max: float, rh_min: float, rh_max: float) -> float:
    """Actual vapour pressure from RHmax and RHmin, kPa (eq. 17)."""
    return float(
        (sat_vapour_pressure(t_min) * rh_max / 100 + sat_vapour_pressure(t_max) * rh_min / 100) / 2
    )


def _sun_geometry(lat_deg: float, doy: int) -> tuple[float, float, float, float]:
    phi = math.radians(lat_deg)
    dr = 1 + 0.033 * math.cos(2 * math.pi / 365 * doy)  # eq. 23
    delta = 0.409 * math.sin(2 * math.pi / 365 * doy - 1.39)  # eq. 24
    x = -math.tan(phi) * math.tan(delta)
    ws = math.acos(min(1.0, max(-1.0, x)))  # eq. 25
    return phi, dr, delta, ws


def extraterrestrial_radiation(lat_deg: float, doy: int) -> float:
    """Ra, MJ m-2 day-1 (eq. 21)."""
    phi, dr, delta, ws = _sun_geometry(lat_deg, doy)
    return (
        24
        * 60
        / math.pi
        * GSC
        * dr
        * (ws * math.sin(phi) * math.sin(delta) + math.cos(phi) * math.cos(delta) * math.sin(ws))
    )


def daylight_hours(lat_deg: float, doy: int) -> float:
    """N, hours (eq. 34)."""
    return 24 / math.pi * _sun_geometry(lat_deg, doy)[3]


def solar_from_sunshine(ra: float, n: float, n_max: float, a_s=0.25, b_s=0.50) -> float:
    """Rs from sunshine hours, MJ m-2 day-1 (Angstrom, eq. 35)."""
    return (a_s + b_s * n / n_max) * ra


def clear_sky_radiation(ra: float, z_m: float) -> float:
    """Rso, MJ m-2 day-1 (eq. 37)."""
    return (0.75 + 2e-5 * z_m) * ra


def net_longwave(t_min: float, t_max: float, ea: float, rs: float, rso: float) -> float:
    """Rnl, MJ m-2 day-1 (eq. 39). Rs/Rso is limited to 1.0."""
    ratio = min(1.0, rs / rso) if rso > 0 else 1.0
    tk4 = ((t_max + 273.16) ** 4 + (t_min + 273.16) ** 4) / 2
    return SIGMA * tk4 * (0.34 - 0.14 * math.sqrt(max(ea, 0.0))) * (1.35 * ratio - 0.35)


def net_radiation(
    t_min: float, t_max: float, ea: float, rs: float, lat_deg: float, doy: int, z_m: float
) -> float:
    """Rn = Rns - Rnl with albedo 0.23 (eqs. 38, 40)."""
    ra = extraterrestrial_radiation(lat_deg, doy)
    rso = clear_sky_radiation(ra, z_m)
    return 0.77 * rs - net_longwave(t_min, t_max, ea, rs, rso)


def et0_penman_monteith(
    *,
    t_min: float,
    t_max: float,
    ea: float,
    rs: float,
    u2: float,
    lat_deg: float,
    doy: int,
    elevation_m: float | None = None,
    pressure_kpa: float | None = None,
) -> float:
    """Daily reference evapotranspiration ET0, mm day-1 (FAO-56 eq. 6, G = 0).

    Pressure: the given surface pressure, else eq. 7 from the elevation (0 m when
    neither is known). Net radiation from section 3 (Ra from latitude and day,
    Rso from elevation, albedo 0.23). Negative results are returned as 0.
    """
    z = elevation_m if elevation_m is not None else 0.0
    p = pressure_kpa if pressure_kpa is not None else pressure_from_elevation(z)
    t_mean = (t_max + t_min) / 2
    delta = slope_vapour_pressure(t_mean)
    gamma = psychrometric_constant(p)
    es = float(sat_vapour_pressure(t_max) + sat_vapour_pressure(t_min)) / 2  # eq. 12
    rn = net_radiation(t_min, t_max, ea, rs, lat_deg, doy, z)
    num = 0.408 * delta * rn + gamma * 900 / (t_mean + 273) * u2 * (es - ea)
    den = delta + gamma * (1 + 0.34 * u2)
    return max(0.0, num / den)


def wind_speed_2m(u10, v10):
    """Wind speed at 2 m from the 10 m components (eq. 47)."""
    return np.hypot(np.asarray(u10, dtype=float), np.asarray(v10, dtype=float)) * WIND_10M_TO_2M


def relative_humidity(t_c, td_c):
    """RH % from temperature and dewpoint, limited to 100."""
    return np.minimum(100.0, 100.0 * sat_vapour_pressure(td_c) / sat_vapour_pressure(t_c))


# ---------------------------------------------------------------------------------------
# ERA5-Land accumulations
# ---------------------------------------------------------------------------------------


def deaccumulate(acc: np.ndarray, utc_hours: np.ndarray) -> np.ndarray:
    """Hourly amounts from ERA5-Land accumulations on a regular hourly grid.

    ERA5-Land accumulates `tp` and `ssrd` from 00 UTC: the value stamped hh:00
    (hh = 01..23) is the amount since 00 UTC of the same day, and the value stamped
    00 UTC is the total of the whole previous UTC day (ECMWF, ERA5-Land
    documentation, "accumulations"). The amount of the hour ending at t is therefore
    acc(t) at 01 UTC (the accumulation restarted) and acc(t) - acc(t - 1 h)
    otherwise, including 00 UTC (24 h total minus the 23 h total). The first hour of
    the series has no predecessor and is NaN unless it is 01 UTC. Small negative
    differences from packing are set to 0.
    """
    acc = np.asarray(acc, dtype=float)
    utc_hours = np.asarray(utc_hours)
    out = np.full_like(acc, np.nan)
    prev = np.concatenate([[np.nan], acc[:-1]])
    out[:] = acc - prev
    first = utc_hours == 1
    out[first] = acc[first]
    return np.where(out < 0, 0.0, out)


# ---------------------------------------------------------------------------------------
# Chill
# ---------------------------------------------------------------------------------------

DM_E0 = 4153.5
DM_E1 = 12888.8
DM_A0 = 139500.0
DM_A1 = 2.567e18
DM_SLOPE = 1.6
DM_TF = 277.0


def dynamic_model_portions(t_c: np.ndarray, reset: np.ndarray | None = None) -> np.ndarray:
    """Chill portion gained in each hour (Dynamic Model), hour by hour in order.

    The same recursion as chillR::Dynamic_Model (temp_models.R): the intermediate
    product x starts at 0; each hour with temperature T (TK = T + 273) does
        S = x                if x < 1
        S = x (1 - xi_prev)  if x >= 1   (a portion was fixed in the previous hour)
        x = xs - (xs - S) exp(-k1)
        portion = x * xi     if x >= 1
    with xi = sr / (1 + sr), sr = exp(slope Tf (TK - Tf) / TK), xs = A0/A1 exp((E1 -
    E0) / TK), k1 = A1 exp(-E1 / TK). chillR credits the portion of hour l to index
    l + 1 (and never uses the last temperature); here it is credited to the hour
    whose temperature produced it, so cumulative sums equal chillR's shifted by one
    hour. `reset[i]` true restarts the model before hour i (season start, 1 November
    00:00 local). A NaN temperature leaves the state unchanged and gains nothing.
    """
    t = np.asarray(t_c, dtype=float)
    tk = t + 273.0
    with np.errstate(over="ignore", invalid="ignore"):
        sr = np.exp(DM_SLOPE * DM_TF * (tk - DM_TF) / tk)
        xi = sr / (1 + sr)
        xs = DM_A0 / DM_A1 * np.exp((DM_E1 - DM_E0) / tk)
        eak1 = np.exp(-DM_A1 * np.exp(-DM_E1 / tk))
    out = np.zeros_like(t)
    x = 0.0
    xi_prev = 0.0
    rs = np.zeros(len(t), dtype=bool) if reset is None else np.asarray(reset, dtype=bool)
    xs_l, xi_l, ek_l, ok = xs.tolist(), xi.tolist(), eak1.tolist(), np.isfinite(t).tolist()
    for i in range(len(t)):
        if rs[i]:
            x, xi_prev = 0.0, 0.0
        if not ok[i]:
            continue
        s = x * (1 - xi_prev) if x >= 1 else x
        x = xs_l[i] - (xs_l[i] - s) * ek_l[i]
        if x >= 1:
            out[i] = x * xi_l[i]
        xi_prev = xi_l[i]
    return out


def chill_season_start(day: date) -> date:
    """1 November of the chill season that contains `day`."""
    m, d = CHILL_SEASON_START
    year = day.year if (day.month, day.day) >= (m, d) else day.year - 1
    return date(year, m, d)


def water_year_start(day: date) -> date:
    """1 October of the water year that contains `day`."""
    return date(day.year if day.month >= 10 else day.year - 1, 10, 1)


# ---------------------------------------------------------------------------------------
# Hourly series and local days
# ---------------------------------------------------------------------------------------


def local_midnight_utc(day: date) -> datetime:
    """UTC instant of local 00:00 of `day`."""
    return datetime(day.year, day.month, day.day, tzinfo=UTC) - LOCAL_OFFSET


def local_day(t_utc: datetime) -> date:
    return (t_utc + LOCAL_OFFSET).date()


@dataclass
class Hourly:
    """A regular hourly UTC series for one grid cell.

    times[k] = start + k hours. Instantaneous fields at that time; `tp_mm` and
    `ssrd_j` are the amounts of the hour ending at that time (already
    de-accumulated). NaN marks a missing value; a field that the source does not
    provide is None. `preliminary[k]` is true when the value at k is preliminary.
    """

    start: datetime
    t2m_c: np.ndarray
    d2m_c: np.ndarray | None = None
    tp_mm: np.ndarray | None = None
    ssrd_j: np.ndarray | None = None
    u10_ms: np.ndarray | None = None
    v10_ms: np.ndarray | None = None
    sp_pa: np.ndarray | None = None
    preliminary: np.ndarray | None = None

    def __post_init__(self) -> None:
        if self.start.tzinfo is None or self.start.utcoffset() != timedelta(0):
            raise ValueError("Hourly.start must be an aware UTC datetime")
        if self.start.minute or self.start.second or self.start.microsecond:
            raise ValueError("Hourly.start must be on the hour")
        n = len(self.t2m_c)
        for name in ("d2m_c", "tp_mm", "ssrd_j", "u10_ms", "v10_ms", "sp_pa", "preliminary"):
            arr = getattr(self, name)
            if arr is not None and len(arr) != n:
                raise ValueError(f"Hourly.{name} has {len(arr)} values, t2m_c has {n}")

    def __len__(self) -> int:
        return len(self.t2m_c)

    @property
    def end(self) -> datetime:
        return self.start + timedelta(hours=len(self) - 1)

    def index(self, t_utc: datetime) -> int:
        return int((t_utc - self.start) / timedelta(hours=1))


def required_range(first: date, last: date, chill: bool = True) -> tuple[datetime, datetime]:
    """UTC hours a series must cover to derive local days first..last.

    From local 00:00 of `first` (or of the chill season start before it, so the
    portions run from 1 November) to the amount stamped local 00:00 of last + 1.
    """
    start_day = chill_season_start(first) if chill else first
    return local_midnight_utc(start_day), local_midnight_utc(last + timedelta(days=1))


def _days(first: date, last: date) -> list[date]:
    return [first + timedelta(days=i) for i in range((last - first).days + 1)]


def _window(arr: np.ndarray | None, idx: np.ndarray) -> np.ndarray | None:
    """arr[idx] with NaN (or False) outside the array; idx has shape (days, 24)."""
    if arr is None:
        return None
    a = np.asarray(arr)
    fill = False if a.dtype == bool else np.nan
    ok = (idx >= 0) & (idx < len(a))
    out = np.full(idx.shape, fill, dtype=a.dtype if a.dtype == bool else float)
    out[ok] = a[idx[ok]]
    return out


def _r(x, nd: int):
    """Rounded float, or None for NaN/None (stable values for record_weather's dedup)."""
    if x is None:
        return None
    x = float(x)
    if not math.isfinite(x):
        return None
    v = round(x, nd)
    return 0.0 if v == 0 else v


def daily_rows(
    h: Hourly,
    first: date,
    last: date,
    *,
    lat_deg: float,
    elevation_m: float | None,
    min_hours: int = MIN_HOURS_PER_DAY,
) -> list[dict]:
    """Local-day values for first..last (contract columns of `weather_daily`).

    The series must start at or before local 00:00 of 1 November of the chill
    season that contains `first` (required_range), otherwise ValueError: the
    portions are a sequential model. Days with fewer than `min_hours` temperature
    hours are left out. Fields the source lacks are None.
    """
    if last < first:
        return []
    season0 = local_midnight_utc(chill_season_start(first))
    if h.start > season0:
        raise ValueError(
            f"hourly series starts {h.start.isoformat()}, after the chill season start "
            f"{season0.isoformat()} needed for {first}"
        )
    n = len(h)
    times = [h.start + timedelta(hours=k) for k in range(n)]
    reset = np.array(
        [(t + LOCAL_OFFSET).timetuple()[1:5] == (*CHILL_SEASON_START, 0, 0) for t in times]
    )
    portions = dynamic_model_portions(h.t2m_c, reset)

    days = _days(first, last)
    i0 = np.array([h.index(local_midnight_utc(d)) for d in days])
    inst = i0[:, None] + np.arange(24)[None, :]
    acc = inst + 1

    t = _window(h.t2m_c, inst)
    td = _window(h.d2m_c, inst)
    u = _window(h.u10_ms, inst)
    v = _window(h.v10_ms, inst)
    sp = _window(h.sp_pa, inst)
    tp = _window(h.tp_mm, acc)
    ss = _window(h.ssrd_j, acc)
    cp = _window(portions, inst)
    pre_i = _window(h.preliminary, inst)
    pre_a = _window(h.preliminary, acc)

    rows: list[dict] = []
    with np.errstate(invalid="ignore"), _quiet_nanwarnings():
        valid_t = np.isfinite(t)
        hours = valid_t.sum(axis=1)
        t_min = np.nanmin(np.where(valid_t, t, np.nan), axis=1)
        t_max = np.nanmax(np.where(valid_t, t, np.nan), axis=1)
        t_mean = np.nanmean(t, axis=1)
        chill_h = ((t >= CHILL_HOURS_MIN_C) & (t <= CHILL_HOURS_MAX_C)).sum(axis=1)
        chill_p = np.nansum(cp, axis=1)
        if td is not None:
            rh = np.nanmean(relative_humidity(t, td), axis=1)
            ea = np.nanmean(sat_vapour_pressure(td), axis=1)
        if u is not None and v is not None:
            wind = np.nanmean(wind_speed_2m(u, v), axis=1)
        if sp is not None:
            p_kpa = np.nanmean(sp, axis=1) / 1000.0
        if tp is not None:
            precip = np.where(np.isfinite(tp).any(axis=1), np.nansum(tp, axis=1), np.nan)
        if ss is not None:
            solar = np.where(np.isfinite(ss).any(axis=1), np.nansum(ss, axis=1) / 1e6, np.nan)

    for k, d in enumerate(days):
        if hours[k] < max(1, min_hours):
            continue
        rs = solar[k] if ss is not None else np.nan
        u2 = wind[k] if (u is not None and v is not None) else np.nan
        e_a = ea[k] if td is not None else np.nan
        p = p_kpa[k] if sp is not None and math.isfinite(p_kpa[k]) else None
        et0 = None
        if all(math.isfinite(x) for x in (t_min[k], t_max[k], rs, u2, e_a)):
            et0 = et0_penman_monteith(
                t_min=float(t_min[k]),
                t_max=float(t_max[k]),
                ea=float(e_a),
                rs=float(rs),
                u2=float(u2),
                lat_deg=lat_deg,
                doy=d.timetuple().tm_yday,
                elevation_m=elevation_m,
                pressure_kpa=p,
            )
        prelim = False
        if pre_i is not None:
            prelim = bool(pre_i[k].any() or pre_a[k].any())
        rows.append(
            {
                "day": d.isoformat(),
                "t_min_c": _r(t_min[k], 2),
                "t_max_c": _r(t_max[k], 2),
                "t_mean_c": _r(t_mean[k], 2),
                "precip_mm": _r(precip[k], 2) if tp is not None else None,
                "et0_mm": _r(et0, 2),
                "rh_mean_pct": _r(rh[k], 1) if td is not None else None,
                "wind_mean_ms": _r(wind[k], 2) if (u is not None and v is not None) else None,
                "solar_mj_m2": _r(rs, 2),
                "chill_hours": int(chill_h[k]),
                "chill_portions": _r(chill_p[k], 4),
                "hours_count": int(hours[k]),
                "status": "preliminary" if prelim else "final",
            }
        )
    return rows


class _quiet_nanwarnings:
    """Silence numpy's "all-NaN slice" / "mean of empty slice" warnings."""

    def __enter__(self):
        import warnings

        self._cm = warnings.catch_warnings()
        self._cm.__enter__()
        warnings.simplefilter("ignore", category=RuntimeWarning)
        return self

    def __exit__(self, *exc):
        return self._cm.__exit__(*exc)


# ---------------------------------------------------------------------------------------
# Normals
# ---------------------------------------------------------------------------------------

NORMAL_FIELDS = ("precip_mm", "chill_hours", "chill_portions")


def parse_period(period: str) -> tuple[int, int]:
    try:
        a, b = (int(x) for x in period.split("-"))
    except ValueError as e:
        raise ValueError(f"period must be YYYY-YYYY, got {period!r}") from e
    if not (1950 <= a <= b <= 2100):
        raise ValueError(f"bad period {period!r}")
    return a, b


def normals_from_daily(rows: list[dict], period: str) -> list[dict]:
    """Calendar-day means over the period's years (`weather_normal` values).

    Every calendar day of the period gets the mean of its non-null values;
    02-29 averages the leap years only. A field without any value is None.
    """
    y0, y1 = parse_period(period)
    acc: dict[str, dict[str, list[float]]] = {}
    for r in rows:
        d = date.fromisoformat(r["day"])
        if not (y0 <= d.year <= y1):
            continue
        md = f"{d.month:02d}-{d.day:02d}"
        slot = acc.setdefault(md, {f: [] for f in NORMAL_FIELDS})
        for f in NORMAL_FIELDS:
            if r.get(f) is not None:
                slot[f].append(float(r[f]))
    out = []
    for md in sorted(acc):
        vals = acc[md]
        out.append(
            {
                "month_day": md,
                **{
                    f: (_r(sum(vals[f]) / len(vals[f]), 4) if vals[f] else None)
                    for f in NORMAL_FIELDS
                },
            }
        )
    return out
