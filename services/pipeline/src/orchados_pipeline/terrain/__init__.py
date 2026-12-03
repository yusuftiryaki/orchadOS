"""Terrain layer of parcels (İP23, docs/arazi-katmani.md).

Elevation, slope, aspect, relative position, closed pits and the water coming from upslope,
from two open elevation models (Google GEM-15 and Copernicus GLO-30). Geometry, not a
judgement and not a measurement: nothing here writes public.measurement.

- params.py      the terrain-v1 parameter set
- grid.py        grid algorithms on numpy arrays (Horn, disk mean, priority-flood, D8)
- indicators.py  the values JSON and the geometry of one parcel from its grids
"""

METHOD = "terrain"
METHOD_VERSION = "terrain-v1"
SOURCE = "combined"
