"""The terrain-v1 parameter set (docs/uzman-ajan-onerileri.md 10.1-10.5).

Copied into every terrain_summary row's params. Not calibrated: the thresholds come from two
parcels and the agents' answers, not from field measurements.
"""

from __future__ import annotations

PARAMS: dict = {
    "version": "terrain-v1",
    "calibrated": False,
    # Window and grid.
    "window_margin_m": 3000,
    "cell_m": 15,
    # Relative position.
    "tpi_radii_m": [150, 500],
    "lower_share_radius_m": 1000,
    # Reliability.
    "min_parcel_cells": 20,
    "agree_slope_deg": 1.0,
    "agree_aspect_deg": 45,
    "agree_tpi_m": 1.0,
    "agree_relief_m": 1.0,
    "agree_upslope_ratio": 2.0,
    # Two upslope areas both below this agree (zero against a sliver is agreement).
    "agree_upslope_floor_ha": 0.5,
    # Upslope area is compared on this grid: GEM-15 2x2 mean against GLO-30's own grid.
    "upslope_cell_m": 30,
    "canopy_offset_dev_m": 0.75,
    "canopy_texture_m": 1.5,
    # Slope and aspect.
    "flat_slope_deg": 0.5,
    "aspect_min_slope_deg": 6,
    "slope_class_pct": [2, 5, 10],
    # Classes.
    "position_low_share": 0.20,
    "position_high_share": 0.80,
    "tpi_low_m": -3,
    # Pits.
    "sink_min_depth_m": 1.0,
    "sink_min_area_m2": 675,
    "sink_glo_min_depth_m": 0.5,
    # Water.
    "flow_line_min_ha": 1.0,
    "runoff_min_upslope_ha": 2,
    "runoff_min_upslope_ratio": 2,
    # GEM no-data.
    "max_nan_share": 0.25,
}
