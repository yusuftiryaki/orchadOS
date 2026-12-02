"""Satellite observations of parcels (İP21, docs/uydu-izleme.md).

NDVI of a parcel in clear Sentinel-2 L2A scenes, for the weed signal of the staff.
An index, not a measurement: nothing here writes public.measurement.

- scenes.py   the scene search (STAC) and which scenes are usable; no GDAL
- raster.py   reading a parcel's window from the scene files (extra `satellite`)
- derive.py   pixels inside the parcel, clear mask, NDVI statistics and cells
- payload.py  record_satellite payload, files
- db.py       targets and recording over psql
- update.py   fetch what the parcels lack
"""

METHOD = "sentinel2_ndvi"
METHOD_VERSION = "0.1.0"
SOURCE = "sentinel2_l2a"
SYNTHETIC = "synthetic"
