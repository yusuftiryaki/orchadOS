"""Pure weather derivations: FAO-56, ERA5-Land accumulations, chill, local days."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta

import numpy as np
import pytest

from orchados_pipeline.weather import derive as d

# ---------------------------------------------------------------------------------------
# FAO-56 worked examples
# ---------------------------------------------------------------------------------------


def test_fao56_example_8_extraterrestrial_radiation():
    # 3 September at 20°S: J = 246, Ra = 32.2 MJ m-2 day-1
    assert d.extraterrestrial_radiation(-20.0, 246) == pytest.approx(32.2, abs=0.05)


def test_fao56_example_14_wind_to_2m():
    # 3.2 m/s at 10 m -> 2.4 m/s at 2 m
    assert float(d.wind_speed_2m(3.2, 0.0)) == pytest.approx(2.4, abs=0.01)
    assert float(d.wind_speed_2m(0.0, -3.2)) == pytest.approx(2.4, abs=0.01)


def test_fao56_example_18_brussels_6_july():
    """Daily ET0, Brussels 6 July (50°48'N, 100 m): 3.9 mm/day and the intermediates."""
    lat, z, doy = 50 + 48 / 60, 100.0, 187
    t_max, t_min, rh_max, rh_min = 21.5, 12.3, 84.0, 63.0
    u2 = float(d.wind_speed_2m(10 / 3.6, 0.0))  # 10 km/h at 10 m
    assert u2 == pytest.approx(2.078, abs=0.002)

    assert d.slope_vapour_pressure((t_max + t_min) / 2) == pytest.approx(0.122, abs=0.0005)
    p = d.pressure_from_elevation(z)
    assert p == pytest.approx(100.1, abs=0.05)
    assert d.psychrometric_constant(p) == pytest.approx(0.0666, abs=0.0001)
    ea = d.ea_from_rh_extremes(t_min, t_max, rh_min, rh_max)
    assert ea == pytest.approx(1.409, abs=0.002)

    ra = d.extraterrestrial_radiation(lat, doy)
    assert ra == pytest.approx(41.09, abs=0.05)
    n_max = d.daylight_hours(lat, doy)
    assert n_max == pytest.approx(16.1, abs=0.05)
    rs = d.solar_from_sunshine(ra, 9.25, n_max)
    assert rs == pytest.approx(22.07, abs=0.05)
    rso = d.clear_sky_radiation(ra, z)
    assert rso == pytest.approx(30.90, abs=0.05)
    assert d.net_longwave(t_min, t_max, ea, rs, rso) == pytest.approx(3.71, abs=0.02)
    assert d.net_radiation(t_min, t_max, ea, rs, lat, doy, z) == pytest.approx(13.28, abs=0.03)

    et0 = d.et0_penman_monteith(
        t_min=t_min, t_max=t_max, ea=ea, rs=rs, u2=u2, lat_deg=lat, doy=doy, elevation_m=z
    )
    assert et0 == pytest.approx(3.9, abs=0.05)
    # the measured surface pressure gives the same answer as eq. 7
    et0_p = d.et0_penman_monteith(
        t_min=t_min,
        t_max=t_max,
        ea=ea,
        rs=rs,
        u2=u2,
        lat_deg=lat,
        doy=doy,
        pressure_kpa=p,
        elevation_m=z,
    )
    assert et0_p == pytest.approx(et0, abs=1e-9)


def test_et0_never_negative():
    et0 = d.et0_penman_monteith(
        t_min=-10, t_max=-5, ea=0.5, rs=0.5, u2=0.5, lat_deg=37, doy=10, elevation_m=850
    )
    assert et0 >= 0


def test_relative_humidity_from_dewpoint():
    assert float(d.relative_humidity(20.0, 20.0)) == pytest.approx(100.0)
    # e°(10)/e°(20) = 1.2280 / 2.3383
    assert float(d.relative_humidity(20.0, 10.0)) == pytest.approx(52.52, abs=0.05)
    assert float(d.relative_humidity(5.0, 6.0)) == 100.0  # capped


# ---------------------------------------------------------------------------------------
# ERA5-Land accumulations
# ---------------------------------------------------------------------------------------


def _accumulate(amounts: np.ndarray, utc_hours: np.ndarray, carry: float) -> np.ndarray:
    """ERA5-Land style: since 00 UTC; the 00 UTC stamp holds the previous day's total.

    `carry` is the accumulation already reached at the hour before the first one.
    """
    acc, run = [], carry
    for a, h in zip(amounts, utc_hours, strict=True):
        run = a if h == 1 else run + a
        acc.append(run)
    return np.array(acc)


def test_deaccumulate_across_utc_midnight():
    # 20, 21, 22, 23 UTC, then 00 (previous-day total), 01 (restart), 02, 03
    hours = np.array([20, 21, 22, 23, 0, 1, 2, 3])
    amounts = np.array([0.5, 0.0, 1.0, 2.0, 3.0, 4.0, 0.0, 0.25])
    acc = _accumulate(amounts, hours, carry=10.0)
    assert acc.tolist() == [10.5, 10.5, 11.5, 13.5, 16.5, 4.0, 4.0, 4.25]
    got = d.deaccumulate(acc, hours)
    assert np.isnan(got[0])  # no predecessor for the first value
    np.testing.assert_allclose(got[1:], amounts[1:])


def test_deaccumulate_first_value_at_01_and_negative_noise():
    got = d.deaccumulate(np.array([0.7, 0.69, 1.0]), np.array([1, 2, 3]))
    np.testing.assert_allclose(got, [0.7, 0.0, 0.31])


# ---------------------------------------------------------------------------------------
# Dynamic Model
# ---------------------------------------------------------------------------------------


def _chillr_dynamic_model(temps: np.ndarray) -> np.ndarray:
    """Line-by-line port of chillR::Dynamic_Model (temp_models.R, summ = TRUE).

    R is 1-based: R x[l] is x[l - 1] here.
    """
    e0, e1, a0, a1, slope, tf = 4153.5, 12888.8, 139500, 2567000000000000000, 1.6, 277
    tk = temps + 273
    aa = a0 / a1
    ee = e1 - e0
    sr = np.exp(slope * tf * (tk - tf) / tk)
    xi = sr / (1 + sr)
    xs = aa * np.exp(ee / tk)
    eak1 = np.exp(-a1 * np.exp(-e1 / tk))
    x = [0.0]
    for r in range(2, len(temps) + 1):  # R: for (l in 2:length(HourTemp))
        s = x[r - 2]  # S <- x[l-1]
        if x[r - 2] >= 1:
            s = s * (1 - xi[r - 3])  # S*(1-xi[l-2])
        x.append(xs[r - 2] - (xs[r - 2] - s) * eak1[r - 2])  # xs[l-1], eak1[l-1]
    x = np.array(x)
    delta = np.zeros(len(temps))
    ii = np.where(x >= 1)[0]
    delta[ii] = x[ii] * xi[ii - 1]
    return np.cumsum(delta)


def _winter_hours(n: int, seed: int = 7) -> np.ndarray:
    rng = np.random.default_rng(seed)
    h = np.arange(n)
    return (
        5
        + 7 * np.sin(2 * np.pi * h / 24)
        - 4 * np.sin(2 * np.pi * h / (24 * 40))
        + rng.normal(0, 2, n)
    )


def test_dynamic_model_matches_chillr():
    temps = _winter_hours(24 * 120)
    ref = _chillr_dynamic_model(temps)
    ours = np.cumsum(d.dynamic_model_portions(temps))
    # chillR credits the portion of hour l to l + 1
    np.testing.assert_allclose(ours[:-1], ref[1:], rtol=1e-12, atol=1e-12)
    assert ref[-1] > 30  # a cool 120-day winter gathers tens of portions


def test_dynamic_model_temperature_response():
    def per_day(t: float) -> float:
        temps = np.full(24 * 30, t)
        return float(d.dynamic_model_portions(temps).sum() / 30)

    rates = {t: per_day(t) for t in (-5, 0, 3, 6, 8, 10, 13, 16, 20)}
    # most effective around 6-8 °C; little at freezing, none when warm
    assert max(rates, key=rates.get) in (6, 8)
    assert rates[6] == pytest.approx(0.9, abs=0.2)
    assert rates[-5] < 0.05 and rates[16] < 0.05 and rates[20] == 0.0
    assert rates[3] < rates[6] and rates[10] < rates[8] and rates[13] < rates[10]


def test_dynamic_model_reset_and_nan():
    temps = _winter_hours(24 * 20)
    full = d.dynamic_model_portions(temps)
    reset = np.zeros(len(temps), dtype=bool)
    reset[24 * 10] = True
    split = d.dynamic_model_portions(temps, reset)
    np.testing.assert_allclose(split[: 24 * 10], full[: 24 * 10])
    np.testing.assert_allclose(split[24 * 10 :], d.dynamic_model_portions(temps[24 * 10 :]))
    gappy = temps.copy()
    gappy[5] = np.nan
    out = d.dynamic_model_portions(gappy)
    assert out[5] == 0.0 and np.isfinite(out).all()


# ---------------------------------------------------------------------------------------
# Calendar helpers
# ---------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    "day,season",
    [
        (date(2026, 10, 31), date(2025, 11, 1)),
        (date(2026, 11, 1), date(2026, 11, 1)),
        (date(2027, 2, 28), date(2026, 11, 1)),
        (date(2028, 2, 29), date(2027, 11, 1)),
        (date(2027, 3, 1), date(2026, 11, 1)),
    ],
)
def test_chill_season_start(day, season):
    assert d.chill_season_start(day) == season


def test_water_year_start():
    assert d.water_year_start(date(2026, 9, 30)) == date(2025, 10, 1)
    assert d.water_year_start(date(2026, 10, 1)) == date(2026, 10, 1)


def test_local_midnight_and_required_range():
    assert d.local_midnight_utc(date(2026, 1, 2)) == datetime(2026, 1, 1, 21, tzinfo=UTC)
    assert d.local_day(datetime(2026, 1, 1, 21, tzinfo=UTC)) == date(2026, 1, 2)
    assert d.local_day(datetime(2026, 1, 1, 20, 59, tzinfo=UTC)) == date(2026, 1, 1)
    start, end = d.required_range(date(2026, 1, 5), date(2026, 1, 6))
    assert start == datetime(2025, 10, 31, 21, tzinfo=UTC)
    assert end == datetime(2026, 1, 6, 21, tzinfo=UTC)  # amount stamped local 7 Jan 00:00
    start, _ = d.required_range(date(2026, 1, 5), date(2026, 1, 6), chill=False)
    assert start == datetime(2026, 1, 4, 21, tzinfo=UTC)


# ---------------------------------------------------------------------------------------
# Local-day aggregation
# ---------------------------------------------------------------------------------------

SEASON0 = datetime(2025, 10, 31, 21, tzinfo=UTC)  # local 1 Nov 2025 00:00


def _series(days: int = 3, **over) -> d.Hourly:
    n = 24 * days + 1
    base = {
        "t2m_c": np.full(n, 5.0),
        "d2m_c": np.full(n, 0.0),
        "tp_mm": np.zeros(n),
        "ssrd_j": np.zeros(n),
        "u10_ms": np.full(n, 3.0),
        "v10_ms": np.full(n, 4.0),
        "sp_pa": np.full(n, 92000.0),
        "preliminary": np.zeros(n, dtype=bool),
    }
    base.update(over)
    return d.Hourly(start=SEASON0, **base)


def _at(t: datetime) -> int:
    return int((t - SEASON0) / timedelta(hours=1))


def test_daily_rows_local_day_boundaries():
    h = _series()
    # local 1 Nov 23:00 (UTC 20:00) is the last hour of 1 Nov; local 2 Nov 00:00 is 2 Nov
    h.t2m_c[_at(datetime(2025, 11, 1, 20, tzinfo=UTC))] = -3.0
    h.t2m_c[_at(datetime(2025, 11, 1, 21, tzinfo=UTC))] = 12.0
    # the amount stamped 21:00 UTC covers local 23:00-24:00 of 1 Nov; 22:00 is 2 Nov
    h.tp_mm[_at(datetime(2025, 11, 1, 21, tzinfo=UTC))] = 1.0
    h.tp_mm[_at(datetime(2025, 11, 1, 22, tzinfo=UTC))] = 2.0
    # the amount stamped local 00:00 of 1 Nov belongs to 31 Oct, not to 1 Nov
    h.tp_mm[0] = 50.0
    # radiation: 1 MJ in each of 10 hours of 2 Nov
    for k in range(10):
        h.ssrd_j[_at(datetime(2025, 11, 2, 5 + k, tzinfo=UTC))] = 1e6
    rows = d.daily_rows(h, date(2025, 11, 1), date(2025, 11, 2), lat_deg=37.1, elevation_m=850)
    r1, r2 = rows
    assert r1["day"] == "2025-11-01" and r2["day"] == "2025-11-02"
    assert r1["t_min_c"] == -3.0 and r1["t_max_c"] == 5.0
    assert r1["t_mean_c"] == pytest.approx((23 * 5 - 3) / 24, abs=0.005)
    assert r2["t_max_c"] == 12.0 and r2["t_min_c"] == 5.0
    assert r1["precip_mm"] == 1.0 and r2["precip_mm"] == 2.0
    assert r1["solar_mj_m2"] == 0.0 and r2["solar_mj_m2"] == 10.0
    assert r1["hours_count"] == 24 and r2["hours_count"] == 24
    assert r1["chill_hours"] == 23  # 5 °C hours; -3 °C is outside 0-7.2
    assert r2["chill_hours"] == 23  # 12 °C hour is outside
    assert r1["wind_mean_ms"] == pytest.approx(5 * d.WIND_10M_TO_2M, abs=0.005)
    assert r1["rh_mean_pct"] == pytest.approx(
        float(np.mean(d.relative_humidity(h.t2m_c[:24], h.d2m_c[:24]))), abs=0.05
    )
    assert r1["status"] == "final"
    assert r2["et0_mm"] is not None and r2["et0_mm"] >= 0


def test_daily_rows_chill_portions_sum_to_the_model():
    h = _series(days=5, t2m_c=_winter_hours(24 * 5 + 1))
    rows = d.daily_rows(h, date(2025, 11, 1), date(2025, 11, 5), lat_deg=37, elevation_m=None)
    total = d.dynamic_model_portions(h.t2m_c)[: 24 * 5].sum()
    assert sum(r["chill_portions"] for r in rows) == pytest.approx(total, abs=1e-3)
    # the same day derived from a later first day keeps the season's state
    later = d.daily_rows(h, date(2025, 11, 4), date(2025, 11, 5), lat_deg=37, elevation_m=None)
    assert later == rows[3:]


def test_daily_rows_season_resets_on_1_november():
    start = datetime(2025, 10, 30, 21, tzinfo=UTC)  # local 31 Oct 00:00
    n = 24 * 3 + 1
    temps = np.full(n, 6.0)
    h = d.Hourly(start=start, t2m_c=temps)
    rows = d.daily_rows(h, date(2025, 11, 1), date(2025, 11, 2), lat_deg=37, elevation_m=None)
    fresh = d.daily_rows(
        d.Hourly(start=SEASON0, t2m_c=temps[24:]),
        date(2025, 11, 1),
        date(2025, 11, 2),
        lat_deg=37,
        elevation_m=None,
    )
    assert [r["chill_portions"] for r in rows] == [r["chill_portions"] for r in fresh]


def test_daily_rows_needs_the_season_start():
    h = d.Hourly(start=SEASON0 + timedelta(hours=1), t2m_c=np.full(48, 5.0))
    with pytest.raises(ValueError, match="chill season start"):
        d.daily_rows(h, date(2025, 11, 1), date(2025, 11, 1), lat_deg=37, elevation_m=None)


def test_daily_rows_short_days_missing_fields_and_preliminary():
    n = 24 + 6  # local 1 Nov complete, 2 Nov only 6 hours
    h = d.Hourly(
        start=SEASON0,
        t2m_c=np.full(n, 3.0),
        preliminary=np.array([False] * 23 + [True] * 7),
    )
    rows = d.daily_rows(h, date(2025, 11, 1), date(2025, 11, 3), lat_deg=37, elevation_m=None)
    assert [r["day"] for r in rows] == ["2025-11-01"]
    r = rows[0]
    assert r["status"] == "preliminary"
    for k in ("precip_mm", "et0_mm", "rh_mean_pct", "wind_mean_ms", "solar_mj_m2"):
        assert r[k] is None
    rows = d.daily_rows(
        h, date(2025, 11, 1), date(2025, 11, 2), lat_deg=37, elevation_m=None, min_hours=6
    )
    assert rows[1]["hours_count"] == 6


def test_daily_rows_nan_hours_are_not_counted():
    temps = np.full(24 * 2 + 1, 4.0)
    temps[3:6] = np.nan
    h = d.Hourly(start=SEASON0, t2m_c=temps)
    (r,) = d.daily_rows(h, date(2025, 11, 1), date(2025, 11, 1), lat_deg=37, elevation_m=None)
    assert r["hours_count"] == 21 and r["chill_hours"] == 21


def test_hourly_validation():
    with pytest.raises(ValueError, match="UTC"):
        d.Hourly(start=datetime(2025, 1, 1), t2m_c=np.zeros(2))
    with pytest.raises(ValueError, match="on the hour"):
        d.Hourly(start=datetime(2025, 1, 1, 0, 30, tzinfo=UTC), t2m_c=np.zeros(2))
    with pytest.raises(ValueError, match="tp_mm"):
        d.Hourly(start=SEASON0, t2m_c=np.zeros(2), tp_mm=np.zeros(3))


# ---------------------------------------------------------------------------------------
# Normals
# ---------------------------------------------------------------------------------------


def test_normals_from_daily_and_leap_day():
    rows = []
    for year in (2019, 2020, 2021):
        day = date(year, 1, 1)
        while day.year == year:
            rows.append(
                {
                    "day": day.isoformat(),
                    "precip_mm": float(year - 2018),
                    "chill_hours": 10,
                    "chill_portions": 0.5 if year != 2021 else None,
                }
            )
            day += timedelta(days=1)
    normals = d.normals_from_daily(rows, "2019-2021")
    assert len(normals) == 366
    by = {n["month_day"]: n for n in normals}
    assert by["01-01"]["precip_mm"] == 2.0  # mean of 1, 2, 3
    assert by["02-29"]["precip_mm"] == 2.0  # 2020 only
    assert by["03-01"]["chill_portions"] == 0.5  # null of 2021 left out
    assert by["12-31"]["chill_hours"] == 10.0
    assert d.normals_from_daily(rows, "2020-2020")[0]["precip_mm"] == 2.0


@pytest.mark.parametrize("bad", ["1991", "2020-1991", "x-y", "1800-1900"])
def test_parse_period_rejects(bad):
    with pytest.raises(ValueError):
        d.parse_period(bad)
