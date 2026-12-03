# Terrain layer `terrain-v1` (İP23) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** For every parcel with a boundary, compute terrain indicators once from two open elevation models (Google GEM-15, Copernicus GLO-30), store them, show them to ops, and show owners a plain "Arazi" line (elevation, slope, water direction) when the two sources agree.

**Architecture:**
- **Pipeline:** a new package `orchados_pipeline/terrain/` mirrors `satellite/`:
  - it reads a ~3 km window around the parcel from both sources' public COGs onto one UTM 15 m grid;
  - it computes slope, aspect, relative position, closed pits and upslope area with numpy;
  - it applies the `terrain-v1` reliability rules and records one row per parcel and boundary version through `private.record_terrain` over psql.
- **Database:** an insert-only table `public.terrain_summary` that staff read. Owners only see `public.parcel_terrain()`, which returns rounded, display-ready fields when the reliability conditions hold, else null. The migration also fills the empty `elevation_diff_m` of the weather cell function.
- **Web:** an ops "Arazi" panel on the ops parcel page and a one-paragraph "Arazi" line on the owner's parcel report. Both read through typed loaders in `lib/terrain/`.

**Tech Stack:** Python 3.12 + uv, numpy, rasterio (extra `satellite`, already present), pyproj (rasterio dependency); Postgres/Supabase + pgTAP; Next.js + Vitest (+ zod, as `lib/satellite/types.ts`).

**Spec:**
- `docs/arazi-katmani.md`: design note; owner decisions of 2 Dec 2026.
- `docs/uzman-ajan-onerileri.md` §10: thresholds; 10.8 owner display; 10.11 answers.

Read both before any task.

## Global Constraints

- **Language and commits:** Docs Turkish; code, identifiers, comments, commits English. Every commit ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Migration:**
  - File: `supabase/migrations/20261203100000_terrain_summary.sql`, a timestamp after `20261202110000`; `scripts/check-migration-order.sh` must pass.
  - The table calls `select private.attach_demo_guard('public.terrain_summary')`. It gives no user access or identity, so there is no account guard.
- **Schema doc first:** `docs/veri-modeli.md` gets a "Arazi katmanı (İP23)" section in the same task, before the SQL.
- **No field questions:** no change to the field app, protocols or `metric_definition`. Temperature loggers are out.
- **Method:** `method = 'terrain'`, `method_version = 'terrain-v1'`, `source = 'combined'`. Every row carries `params` with `"calibrated": false`.
- **Sources** (exact):
  - GEM-15 tile `https://storage.googleapis.com/climate-and-sustainability/gem-15/p{G(lat)}_p{G(lon)}/w{lon}s{lat}/{dtm|dsm}/zall/mosaic.tif`, where `lat`, `lon` are the integer degrees of the tile's south-west corner and `G(x) = 10*floor(x/10)`. Example for N36 E37: `p30_p30/w37s36`. The `dsm` file has 5 bands in this order: `dsm, dsm_percentile_5, dsm_percentile_50, dsm_percentile_95, dsm_std`. Vertical datum EGM96. CRS is the tile's own UTM zone (N36 E37: EPSG:32637), pixel 15 m.
  - GLO-30 tile `https://copernicus-dem-30m.s3.eu-central-1.amazonaws.com/Copernicus_DSM_COG_10_N{lat:02d}_00_E{lon:03d}_00_DEM/Copernicus_DSM_COG_10_N{lat:02d}_00_E{lon:03d}_00_DEM.tif`, EGM2008.
  - Geoid grids `https://cdn.proj.org/us_nga_egm96_15.tif` and `https://cdn.proj.org/us_nga_egm08_25.tif`. GLO-30 heights go to EGM96 as `H96 = H08 + N08 − N96`, sampled at the parcel centroid (≈ −1.11 m near Gaziantep).
  - Only the northern and eastern hemispheres are supported (`lat ≥ 0`, `lon ≥ 0`); other places raise `TerrainError("unsupported tile")`.
- **Privacy:** requests carry only tile URLs and byte ranges; no boundary, parcel id or name leaves the machine. Real parcel coordinates never go into the repo; tests use synthetic rasters.
- **`terrain-v1` parameters** (in `terrain/params.py` and copied into every row's `params`):
  - window and grid: `window_margin_m = 3000`, `cell_m = 15`;
  - relative position: `tpi_radii_m = [150, 500]`, `lower_share_radius_m = 1000`;
  - reliability: `min_parcel_cells = 20`, `agree_slope_deg = 1.0`, `agree_aspect_deg = 45` (applied only when both slopes ≥ 1°), `agree_tpi_m = 1.0`, `agree_relief_m = 1.0`, `agree_upslope_ratio = 2.0` (the larger upslope area ≤ 2 × the smaller), `canopy_offset_dev_m = 0.75`, `canopy_texture_m = 1.5`;
  - slope and aspect: `flat_slope_deg = 0.5`, `aspect_min_slope_deg = 6`, `slope_class_pct = [2, 5, 10]` (`flat` < 2 ≤ `gentle` < 5 ≤ `moderate` < 10 ≤ `steep`);
  - classes: `position_low_share = 0.20`, `position_high_share = 0.80`, `tpi_low_m = -3`;
  - pits: `sink_min_depth_m = 1.0`, `sink_min_area_m2 = 675`, `sink_glo_min_depth_m = 0.5`;
  - water: `flow_line_min_ha = 1.0`, `runoff_min_upslope_ha = 5`, `runoff_min_upslope_ratio = 5`;
  - GEM no-data: `max_nan_share = 0.25` (share of parcel cells without GEM data above which in-parcel indicators are `unreliable`).
- **Owner display** (`docs/uzman-ajan-onerileri.md` 10.8):
  - The owner sees elevation rounded to 10 m (GLO-30 value), slope in percent rounded to 0.5 with its class word, water direction as one of 8 compass points, and relief rounded to 0.5 m.
  - "Yukarıdan gelen su" is shown only when `runoff_path`; the area is given in dönüm, rounded to 10.
  - Never shown: relative position, pits, percent ranks, raw accumulation, any "risk" word.
  - The line is shown only when slope status is `ok`, GEM canopy is not suspect in the data, and the inventory is not suspect: more than half of the parcel's `active` trees with `age_class in ('productive','old')`. Otherwise there is no line and no "unreliable" text.
- **Owner copy** (exact; `{…}` filled by `lib/terrain/text.ts`):
  - line 1: `Bahçenizin yüksekliği yaklaşık {elevation} m.`
  - line 2 (not flat): `Arazi {dirDative} doğru {classWord} (%{pct}); en yüksek ve en alçak yeri arasında yaklaşık {relief} m fark var.`
  - line 2 (flat): `Arazi düz (eğim %{pct}); en yüksek ve en alçak yeri arasında yaklaşık {relief} m fark var.`
  - line 3 (`runoff`): `Yukarıdaki yaklaşık {donum} dönümün yağmur suyu bahçenizden geçiyor: su {inAblative} girip {outAblative} çıkıyor.`
  - note: `Kaynak: Google GEM-15 ve Copernicus GLO-30 uydu yükseklik verileri. Değerler yaklaşıktır, bahçenizde ölçülmedi. Set, duvar ve hendek gibi küçük yapılar bu verilerde görünmez.`
  - class words: `gentle` "hafif eğimli", `moderate` "eğimli", `steep` "dik".
  - Directions by code:

    | Code | Dative | Ablative |
    | --- | --- | --- |
    | N | kuzeye | kuzeyden |
    | NE | kuzeydoğuya | kuzeydoğudan |
    | E | doğuya | doğudan |
    | SE | güneydoğuya | güneydoğudan |
    | S | güneye | güneyden |
    | SW | güneybatıya | güneybatıdan |
    | W | batıya | batıdan |
    | NW | kuzeybatıya | kuzeybatıdan |

## Out of Scope (this plan)

- Maps: the ops flow-line map and the owner's arrow on a map. This plan gives text and facts only; maps are a later step.
- The inventory report and PDF line, the demo dataset's terrain, and the ops late-frost visit ordering (`relative_position`).
- The PPK ground source (`ppk_ground`): a later migration adds it.

## Review Focus

1. **Parcel window crossing a 1° tile edge:** the window is assembled from every intersecting tile of each source, with no NaN seam (owned by Task 3).
2. **GEM no-data inside the parcel** (masked water, low texture): terrain operations use GLO-30 as filler. If more than `max_nan_share` of the parcel's cells lack GEM data, in-parcel indicators are `unreliable`, so the owner gets no line (Task 2).
3. **Small parcel** (< 20 GEM cells, ≈ 0.45 ha): in-parcel indicators are `too_small`, context indicators are still computed, the owner gets null (Tasks 2, 1).
4. **Boundary redrawn:** a new boundary version makes the parcel a target again and the owner reads the row of the newest boundary only; old rows stay (Task 1).
5. **Flat parcel** (< 0.5°): no direction anywhere; the owner sees the flat sentence, never a compass word (Tasks 2, 6).

---

### Task 1: Data model, migration and pgTAP

**Files:**
- Modify: `docs/veri-modeli.md` (new section "Arazi katmanı (İP23)"; correct the İP19 sentence saying `elevation_diff_m` is always empty)
- Modify: `docs/plan.md` (İP23 row: "Arazi katmanı", P2, link to `docs/arazi-katmani.md`)
- Create: `supabase/migrations/20261203100000_terrain_summary.sql`
- Create: `supabase/tests/88_terrain.test.sql`

**Interfaces:**
- Produces:
  - **table** `public.terrain_summary`:
    - columns: `id uuid pk`, `org_id`, `parcel_id`, `boundary_id uuid not null references public.boundary(id)`, `source text check in ('combined')`, `values jsonb not null` (object), `geometry jsonb not null` (GeoJSON FeatureCollection, ≤ 200 features), `method text`, `method_version text`, `params jsonb` (object), `computed_at timestamptz`, `created_at`;
    - FK `(parcel_id, org_id)`; unique `(parcel_id, boundary_id, source, method_version)`;
    - insert-only triggers as `satellite_observation`;
    - RLS select for `authz.user_org_ids()`; grant select to authenticated, service_role.
  - **`private.record_terrain(p_payload jsonb) returns jsonb`** `{inserted, skipped}`:
    - payload `{"summaries": [{parcel_id, boundary_id, source, values, geometry, method, method_version, params, computed_at}]}`;
    - errors `invalid_input` (22023) with `detail` = path, using the `private.weather_require` / `weather_field_*` helpers;
    - rejects a `boundary_id` not of that parcel;
    - rejects demo-org parcels unless `private.is_demo_real_place(parcel_id)`;
    - `on conflict do nothing`; revoked from every API role.
  - **`private.terrain_targets(p_version text default 'terrain-v1') returns table (parcel_id uuid, boundary_id uuid, boundary jsonb)`**: newest boundary of every parcel that is not passive, is not in a demo org (unless `is_demo_real_place`), and has no row for (newest boundary, version). Revoked from API roles.
  - **`public.parcel_terrain(p_parcel_id uuid) returns jsonb`** (security definer):
    - `forbidden` 42501 unless the caller reads the parcel (same check as `public.parcel_weed_layer`);
    - null unless the newest-boundary row of `terrain-v1` passes the owner conditions in Global Constraints;
    - else `{version, elevation_m, slope_pct, slope_class, direction, relief_m, runoff}`:
      - `direction` is null when `slope_class = 'flat'`;
      - `runoff` is null or `{upslope_donum, in, out}`;
      - all values already rounded;
    - granted to authenticated.
  - **`private.parcel_weather_cell(uuid, text)`**: same signature, re-created. `elevation_diff_m = values->'elevation_m'->>'glo'` of the parcel's newest `terrain-v1` row minus `weather_cell.elevation_m`; null when either is null.
  - **Values JSON** written by Task 4 and read here (keys fixed):
    - in-parcel and context indicators:
      - `cells`, `cells_glo`, `area_ha`, `regional_offset_m`;
      - `elevation_m: {gem, glo}`;
      - `relief_p5_p95_m: {gem, glo, status}`;
      - `slope_deg: {gem, glo, p90, status}`;
      - `aspect_deg: {gem, glo, status}`;
      - `tpi_150_m: {gem, glo, status}`, `tpi_500_m: {gem, glo, status}`;
      - `lower_share_1km`;
      - `pit: {depth_m, area_m2, status}`;
      - `upslope_area_ha: {gem, glo, status}`, `upslope_ratio`;
    - water: `runoff: {in, out} | null`;
    - canopy: `canopy: {dsm_minus_dtm_m, texture_m, data_suspect}`;
    - classes: `slope_class`, `direction`, `relative_position`, `tpi_low`, `pit_reported`, `runoff_path`;
    - every `status ∈ {ok, unreliable, too_small}`; direction codes as in Global Constraints.

- [ ] **Step 1: Write the doc sections**

  Write the `docs/veri-modeli.md` section (table, the four functions, values keys and owner conditions, pointer to `docs/arazi-katmani.md`) and the `docs/plan.md` row.

- [ ] **Step 2: Write the failing pgTAP file**

  Name the tests in `supabase/tests/88_terrain.test.sql`:
  - `record_terrain inserts once and skips a repeat`: the result is `{"inserted":1,"skipped":0}`, then `{"inserted":0,"skipped":1}`.
  - `record_terrain rejects a boundary of another parcel`: throws 22023 with detail `summaries[0].boundary_id`.
  - `record_terrain rejects a made-up demo parcel`: throws 22023.
  - `terrain_summary refuses update and delete`.
  - `terrain_targets lists a parcel without a row and drops it after record; a new boundary version lists it again`.
  - `parcel_terrain returns rounded owner fields when slope is ok`: a row with GLO elevation 477.77, slope 1.59°, NW aspect, relief 3.28 m, `runoff_path` true, GEM upslope 10.42 ha. Expected result: `elevation_m = 480`, `slope_pct = 3`, `slope_class = 'gentle'`, `direction = 'NW'`, `relief_m = 3.5`, `runoff = {"upslope_donum":100,"in":"N","out":"SE"}`.
  - `parcel_terrain is null when slope status is unreliable`.
  - `parcel_terrain is null when the canopy data is suspect`.
  - `parcel_terrain is null when most active trees are productive or old`.
  - `parcel_terrain is null for a parcel whose newest boundary has no row`.
  - `parcel_terrain forbids a user of another org`.
  - `parcel_terrain direction is null for a flat parcel`.
  - `parcel_weather_cell elevation_diff_m is GLO elevation minus cell elevation`.

- [ ] **Step 3: Run it to verify it fails**

  Run `pnpm db:reset && pnpm db:test`. Expected: `88_terrain` fails (functions missing); every other file passes.

- [ ] **Step 4: Write the migration**

  Write `20261203100000_terrain_summary.sql`: table, triggers, guard, RLS, `record_terrain`, `terrain_targets`, `parcel_terrain`, the re-created `parcel_weather_cell`, grants. Rounding:
  - `round(x/10)*10` for elevation;
  - `round(x*2)/2` for slope percent and relief;
  - `round(ha)*10` for dönüm (1 ha = 10 dönüm, rounded to 10);
  - slope percent is `tan(radians(slope_deg))*100`.

- [ ] **Step 5: Run the tests to verify they pass**

  Run `pnpm db:reset && pnpm db:test && scripts/check-migration-order.sh`. Expected: all pass.

- [ ] **Step 6: Regenerate web types**

  Run `pnpm web:typegen`. Expected: `apps/web/src/lib/database.types.ts` gains `terrain_summary` and `parcel_terrain`.

- [ ] **Step 7: Commit**

  Commit message: `feat(db): terrain_summary, record_terrain and the owner's parcel_terrain (İP23)`.

### Task 2: Grid algorithms and indicators

**Files:**
- Create: `services/pipeline/src/orchados_pipeline/terrain/__init__.py`
- Create: `services/pipeline/src/orchados_pipeline/terrain/params.py`
- Create: `services/pipeline/src/orchados_pipeline/terrain/grid.py`
- Create: `services/pipeline/src/orchados_pipeline/terrain/indicators.py`
- Test: `services/pipeline/tests/test_terrain_grid.py`, `services/pipeline/tests/test_terrain_indicators.py`

**Interfaces:**
- Produces:
  - `params.PARAMS: dict` (Global Constraints values plus `"version": "terrain-v1"`, `"calibrated": False`).
  - `grid.horn(z: np.ndarray, cell_m: float) -> tuple[np.ndarray, np.ndarray]`: slope in degrees and aspect in degrees. Aspect is the downslope direction, clockwise from north (row 0 = north).
  - `grid.disk_mean(z: np.ndarray, radius_m: float, cell_m: float) -> np.ndarray`: NaN-free input; edge-normalised.
  - `grid.fill_depressions(z: np.ndarray) -> np.ndarray`: priority-flood (Barnes), with the edges as outlets.
  - `grid.flow_accumulation(filled: np.ndarray) -> np.ndarray`: D8, cell counts including itself. Flats are resolved by draining toward the nearest lower cell.
  - `grid.compass8(deg: float) -> str` (`N`, `NE`, …).
  - `indicators.Grids` (dataclass):
    - `gem_dtm`, `gem_dsm`, `gem_p5`, `gem_p95` (15 m);
    - `glo` (EGM96, on the same 15 m grid);
    - `glo30` (on a 30 m grid aligned to the same origin);
    - `parcel` (bool mask, 15 m), `parcel30` (bool mask, 30 m);
    - `cell_m`.
  - `indicators.compute(g: Grids, params: dict) -> tuple[dict, dict]`: the values JSON of Task 1 and a GeoJSON FeatureCollection in grid coordinates (`[col, row]`). Task 3 transforms it to lon/lat. Features:
    - flow lines with ≥ `flow_line_min_ha` that cross the parcel;
    - `entry` and `exit` points;
    - `low_point` and `high_point`;
    - the reported pit (if any).

- [ ] **Step 1: Write the failing grid tests**

  - `test_horn_plane_slope_and_aspect`: a plane falling 1 m per 15 m to the north-west gives slope `atan(sqrt(2)/15)` within 0.01° and aspect 315° within 0.5°, away from the edges.
  - `test_disk_mean_constant`: a constant 7 gives 7 everywhere.
  - `test_fill_depressions_bowl`: a 3 m deep bowl on a plane fills to its spill height; the max fill equals 3 m within 0.01.
  - `test_flow_accumulation_valley`: on a V valley sloping south, the bottom-centre cell accumulates every cell (count = H×W within 1%).
  - `test_compass8`: `[(0,"N"),(44,"NE"),(135,"SE"),(337.6,"N"),(292,"NW")]`.

- [ ] **Step 2: Run them to verify they fail**

  Run `cd services/pipeline && uv run pytest tests/test_terrain_grid.py -v`. Expected: ImportError.

- [ ] **Step 3: Implement `params.py` and `grid.py`**

  - Use FFT convolution for `disk_mean` and `heapq` for the priority flood.
  - Process cells by descending filled height for accumulation.
  - Flats: add `1e-6 ×` the distance (in cells) to the nearest lower cell before choosing D8 drops.

- [ ] **Step 4: Run them to verify they pass**

  Same command as Step 2. Expected: PASS.

- [ ] **Step 5: Write the failing indicator tests**

  All grids are synthetic, 400×400 cells; the parcel is a 7×7 block (49 cells) in the middle unless stated.
  - `test_gentle_agreeing_parcel`: GEM = GLO = a 1.6° plane facing NW (+3.7 m on GEM). Expect:
    - `slope_deg.status == "ok"`, `slope_class == "gentle"`, `direction == "NW"`;
    - `regional_offset_m ≈ 3.7` and `canopy.data_suspect is False`.
  - `test_canopy_bump_makes_slope_unreliable`: same, but GEM DTM and DSM get +2 m inside the parcel and `p95 − p5 = 2.7`. Expect:
    - `canopy.data_suspect is True`;
    - `slope_deg.status == "unreliable"` (GLO slope 1.6°, GEM slope differs by > 1°).
  - `test_small_parcel_too_small`: a 4×4 parcel. Expect:
    - `slope_deg.status == "too_small"`, `pit.status == "too_small"`;
    - `tpi_500_m.gem` is a number.
  - `test_flat_parcel_has_no_direction`: a 0.2° plane. Expect `slope_class == "flat"` and `direction is None`.
  - `test_gem_nan_share`: 30% of the parcel's GEM cells are NaN. Expect `slope_deg.status == "unreliable"`.
  - `test_runoff_path_from_upslope_valley`: a valley draining ~10 ha through the parcel from north to south-east in both sources. Expect:
    - `runoff_path is True`, `runoff == {"in": "N", "out": "SE"}`;
    - `upslope_area_ha.status == "ok"`.
  - `test_pit_reported_only_when_glo_confirms`: a 1.5 m deep, 900 m² pit in GEM.
    - With the GLO bowl present (0.8 m): `pit_reported is True`.
    - Without it: `pit_reported is False`.
  - `test_relative_position_and_tpi_low`: the parcel 4 m below a surrounding plateau. Expect `tpi_low is True` and `relative_position == "low"`.

- [ ] **Step 6: Run them to verify they fail**

  Run `uv run pytest tests/test_terrain_indicators.py -v`. Expected: ImportError.

- [ ] **Step 7: Implement `indicators.compute`**

  Rules:
  - **GEM no-data:** NaN GEM cells are filled from `glo` before any terrain operation; the share of NaN cells is counted inside the parcel.
  - **Regional offset:** the median of `gem_dtm − glo` over the window.
  - **Canopy suspicion in the data:**
    - `|parcel mean(gem_dtm − glo) − regional_offset| > canopy_offset_dev_m`;
    - and the parcel mean of `gem_p95 − gem_p5` ≥ `canopy_texture_m`.
  - **Agreement checks:**
    - slope compares GEM with `glo30` slope on `parcel30`;
    - aspect compares the circular difference;
    - TPI and relief compare both on 15 m;
    - upslope area uses the ratio.
  - **Status order:** `too_small` (< `min_parcel_cells`) before `unreliable` (no agreement, NaN share above the limit, or for the in-parcel GEM values `canopy.data_suspect`).
  - **Direction:** `compass8(aspect)` unless the slope is below `flat_slope_deg`.
  - **Runoff:**
    - `in` and `out` are the compass bearings from the parcel centroid to the first and last parcel-boundary crossings of the largest accumulation flow line;
    - `runoff_path` requires upslope ≥ `runoff_min_upslope_ha` or ≥ `runoff_min_upslope_ratio` × the parcel area, plus `upslope_area_ha.status == "ok"`.

- [ ] **Step 8: Run all terrain tests to verify they pass**

  Run `uv run pytest tests/test_terrain_grid.py tests/test_terrain_indicators.py -v`. Expected: PASS.

- [ ] **Step 9: Commit**

  Commit message: `feat(pipeline): terrain-v1 grid algorithms and indicators (İP23)`.

### Task 3: Source reading

**Files:**
- Create: `services/pipeline/src/orchados_pipeline/terrain/sources.py`
- Test: `services/pipeline/tests/test_terrain_sources.py`

**Interfaces:**
- Consumes: `indicators.Grids` (Task 2).
- Produces:
  - `sources.TerrainError(RuntimeError)`.
  - `sources.gem_url(kind: str, lat: int, lon: int) -> str` and `sources.glo_url(lat: int, lon: int) -> str`.
  - `sources.tiles_for(bounds_lonlat: tuple[float, float, float, float]) -> list[tuple[int, int]]`.
  - `sources.load(ring_lonlat: list[tuple[float, float]], params: dict, opener=rasterio.open, geoid=sample_geoid) -> tuple[Grids, Affine, str]`: the grids, the 15 m transform and the CRS string.
  - `sources.sample_geoid(lon: float, lat: float) -> float`: `N08 − N96`.
  - `sources.to_lonlat(fc: dict, transform: Affine, crs: str) -> dict`: grid coordinates to lon/lat with 6 decimals.

- [ ] **Step 1: Write the failing tests**

  - `test_urls`:
    - `gem_url("dtm", 36, 37)` ends with `/p30_p30/w37s36/dtm/zall/mosaic.tif`;
    - `glo_url(36, 37)` contains `N36_00_E037_00_DEM`.
  - `test_unsupported_tile`: lat −1 raises `TerrainError`.
  - `test_tiles_for_edge_window`: bounds crossing lon 38.0 return `[(36, 37), (36, 38)]`.
  - `test_load_mosaics_two_tiles_without_seam`:
    - The fake `opener` serves small in-memory GeoTIFFs (rasterio `MemoryFile`). Use a 1 m/15 m plane for GEM in EPSG:32637, split across two tiles, and the same plane minus 3.7 m for GLO in EPSG:4326.
    - Expect no NaN in the parcel area of `gem_dtm` or `glo`.
    - Expect `glo` ≈ plane − 3.7 + the fake geoid shift (−1.11) within 0.2 m.

- [ ] **Step 2: Run them to verify they fail**

  Run `uv run pytest tests/test_terrain_sources.py -v`. Expected: ImportError.

- [ ] **Step 3: Implement `sources.py`**

  - **Target CRS:** the UTM zone of the parcel centroid.
  - **Grid:** snapped to multiples of 15 m, covering the parcel bounds plus `window_margin_m`.
  - **GEM:** each intersecting tile is reprojected into the grid with `Resampling.nearest` when CRS matches, else bilinear; tiles are combined with "first non-NaN".
  - **GLO:** bilinear into the 15 m and the 30 m grids, then `+ geoid` shift.
  - **Masks:** `rasterio.features.rasterize` with `all_touched=False`.
  - **Network:** every file is opened through `/vsicurl/` with `GDAL_DISABLE_READDIR_ON_OPEN=EMPTY_DIR`. A file that fails to open raises `TerrainError(url)`.

- [ ] **Step 4: Run them to verify they pass**

  Same command as Step 2. Expected: PASS.

- [ ] **Step 5: Commit**

  Commit message: `feat(pipeline): read GEM-15 and GLO-30 windows onto one grid (İP23)`.

### Task 4: Payload, loader, CLI and the scheduled run

**Files:**
- Create: `services/pipeline/src/orchados_pipeline/terrain/payload.py`, `db.py`, `update.py`, `cli.py`
- Modify: `services/pipeline/src/orchados_pipeline/cli.py` (register `terrain`, as `satellite` at lines 263 and 290)
- Modify: `.github/workflows/satellite-data.yml` ("Update" step: after the satellite update, run `uv run orchados-pipeline terrain update --target remote`, honouring the workflow's dry-run input)
- Modify: `CLAUDE.md` (pipeline command table: `terrain compute|load|update`), `services/pipeline/README.md` ("Arazi katmanı" paragraph)
- Test: `services/pipeline/tests/test_terrain_update.py`, `services/pipeline/tests/test_terrain_supabase.py`

**Interfaces:**
- Consumes:
  - `sources.load` and `sources.to_lonlat` (Task 3);
  - `indicators.compute` and `params.PARAMS` (Task 2);
  - `private.record_terrain` and `private.terrain_targets` (Task 1).
- Produces:
  - **CLI:**
    - `orchados-pipeline terrain compute --boundary <geojson> --parcel-id <uuid> --boundary-id <uuid> --out <payload.json>`;
    - `orchados-pipeline terrain load <payload> --target local|remote [--dry-run]`;
    - `orchados-pipeline terrain update --target local|remote [--dry-run]`.
  - **DB access:** `terrain/db.py` reuses `weather.db.Psql`. Env `TERRAIN_DB_URL` overrides `WEATHER_DB_URL`, as `satellite/db.py` does. The quoting tag is `$ter$`.
  - **`update.update(target, dry_run=False, log=print, load=sources.load) -> int`**: the number of parcels that failed; one parcel's `TerrainError` does not stop the others.

- [ ] **Step 1: Write the failing tests**

  - `test_compute_payload_shape`:
    - With a fake `load` returning Task 2's gentle-plane grids, the payload has one summary;
    - it carries `method_version == "terrain-v1"`, `params["calibrated"] is False` and `geometry["type"] == "FeatureCollection"`;
    - no coordinates outside the fake transform's extent.
  - `test_update_continues_after_a_failed_parcel`:
    - Two targets; the first one's `load` raises `TerrainError`.
    - Expect a return value of 1 and the second one recorded (a fake db records the calls).
  - `test_record_and_targets_against_local_supabase` (marked like `test_chain_supabase.py`, skipped without local Supabase). It follows that file's setup and cleanup and records only on a parcel the test registers itself, never on a seed parcel.
    - `update("local")` with a fake `load` records that parcel;
    - a second run records nothing new.

- [ ] **Step 2: Run them to verify they fail**

  Run `uv run pytest tests/test_terrain_update.py tests/test_terrain_supabase.py -v`. Expected: ImportError.

- [ ] **Step 3: Implement**

  Implement payload, db, update and cli, following `satellite/payload.py`, `db.py`, `update.py` and `cli.py`. Then wire the top-level CLI, the workflow step and the docs.

- [ ] **Step 4: Run the pipeline suite**

  Run `uv run pytest`. Expected: PASS, the Supabase test included when the local stack runs.

- [ ] **Step 5: Commit**

  Commit message: `feat(pipeline): orchados-pipeline terrain compute|load|update (İP23)`.

### Task 5: Web loaders and owner text

**Files:**
- Create: `apps/web/src/lib/terrain/types.ts`, `apps/web/src/lib/terrain/data.ts`, `apps/web/src/lib/terrain/text.ts`
- Create: `apps/web/src/lib/i18n/messages/terrain.ts`
- Test: `apps/web/src/lib/terrain/text.test.ts`, `apps/web/tests/integration/terrain.test.ts`

**Interfaces:**
- Consumes: `public.parcel_terrain` and the `terrain_summary` table (Task 1, typed by typegen).
- Produces:
  - `types.ownerTerrainSchema` (zod) and `type OwnerTerrain`;
  - `types.opsTerrainSchema` and `type OpsTerrain = { values; computedAt; methodVersion }`;
  - `data.loadOwnerTerrain(supabase, parcelId): Promise<OwnerTerrain | null>`: an error returns null, so the report never fails;
  - `data.loadOpsTerrain(supabase, parcelId): Promise<OpsTerrain | null>`: the newest row of the newest boundary;
  - `text.ownerTerrainLines(t: OwnerTerrain): { lines: string[]; note: string }`: exact copy from Global Constraints;
  - `messages/terrain.ts`: the owner copy, direction words, class words and ops labels.

- [ ] **Step 1: Write the failing unit tests**

  `text.test.ts`:
  - `gentle NW with runoff` gives:
    - `["Bahçenizin yüksekliği yaklaşık 480 m.", "Arazi kuzeybatıya doğru hafif eğimli (%3); en yüksek ve en alçak yeri arasında yaklaşık 3,5 m fark var.", "Yukarıdaki yaklaşık 100 dönümün yağmur suyu bahçenizden geçiyor: su kuzeyden girip güneydoğudan çıkıyor."]`;
    - decimals with a comma, via the codebase's `formatNumber`.
  - `flat without runoff` gives two lines, the second `"Arazi düz (eğim %0,5); en yüksek ve en alçak yeri arasında yaklaşık 1 m fark var."`.
  - `note is the fixed source sentence`.

- [ ] **Step 2: Write the failing integration test**

  `tests/integration/terrain.test.ts`, over PostgREST with the real grants. It records rows through a `recordTerrain(payload)` helper added to `tests/local-db.ts` (same shape as `recordWeather`, tag `$ter$`). Rows go on the portal fixture's parcels (`tests/integration/portal-fixture.ts`), which its own purge removes; never on seed parcels.
  - `owner reads the rounded line of an agreeing parcel`.
  - `owner gets null when slope is unreliable`.
  - `owner cannot select terrain_summary rows` (empty array).
  - `ops read the newest row through loadOpsTerrain`.
  - `a user of another org gets 42501`.

- [ ] **Step 3: Run them to verify they fail**

  Run `pnpm web:test -- terrain`. Expected: FAIL (modules missing).

- [ ] **Step 4: Implement `types.ts`, `data.ts`, `text.ts` and `messages/terrain.ts`**

- [ ] **Step 5: Run them to verify they pass**

  Same command as Step 3. Expected: PASS.

- [ ] **Step 6: Commit**

  Commit message: `feat(web): terrain loaders and the owner's terrain text (İP23)`.

### Task 6: Ops panel and owner line

**Files:**
- Create: `apps/web/src/components/operations/terrain-panel.tsx`, `apps/web/src/components/portal/terrain-line.tsx`
- Modify: `apps/web/src/app/operasyon/parsel/[parcelId]/page.tsx` (load `loadOpsTerrain` beside `getRobotNote`; render the panel after the robot note panel)
- Modify: `apps/web/src/lib/portal/data.ts` (report gains `terrain?: OwnerTerrain | null` from `loadOwnerTerrain`), `apps/web/src/components/portal/parcel-report.tsx` (render `TerrainLineView` in the parcel's section, before the weather box)
- Test: `apps/web/src/components/operations/terrain-panel.test.tsx`, `apps/web/src/components/portal/terrain-line.test.tsx`

**Interfaces:**
- Consumes: `OpsTerrain`, `OwnerTerrain`, `ownerTerrainLines`, `messages/terrain.ts` (Task 5).
- Produces:
  - `TerrainPanel({ terrain }: { terrain: OpsTerrain | null })`:
    - `Panel` with title "Arazi" and `testId="parcel-terrain"`;
    - with no row: `EmptyState` "Arazi hesaplanmadı";
    - with a row: a `Facts` list of elevation (GEM and GLO), slope (°, %, p90, status), direction, relief, TPI 150 and 500, lower share, pit, upslope area and ratio, canopy, relative position, `runoff_path`, then "terrain-v1 · {computedAt}";
    - a status other than `ok` shows as a warning `Badge` ("güvenilmez", "parsel küçük").
  - `TerrainLineView({ terrain }: { terrain: OwnerTerrain })`:
    - `<section data-testid="terrain-line">` with heading "Arazi", the lines as `<p>`, and the note in the weather box's small grey style (reuse `styles.weatherNote`);
    - not rendered when `report.terrain` is null.

- [ ] **Step 1: Write the failing component tests**

  - `terrain-panel.test.tsx`:
    - `shows empty state without a row`;
    - `marks an unreliable slope with a warning badge`.
  - `terrain-line.test.tsx`:
    - `renders the three lines and the note`;
    - `renders nothing for null` (from the report view).

- [ ] **Step 2: Run them to verify they fail**

  Run `pnpm web:test -- terrain-panel terrain-line`. Expected: FAIL.

- [ ] **Step 3: Implement the components and wire both pages**

- [ ] **Step 4: Run lint, unit and integration tests**

  Run `pnpm web:lint && pnpm web:test`. Expected: PASS.

- [ ] **Step 5: Look at both pages**

  Run `pnpm web:dev` with a recorded row for a seed parcel (`terrain load` on a payload from `terrain compute` with a fake boundary). Screenshot `/operasyon/parsel/<id>` and `/portal/parsel/<id>` at 390 and 1440 px, as `docs/tasarim-sistemi.md` asks.

- [ ] **Step 6: Commit**

  Commit message: `feat(web): ops terrain panel and the owner's terrain line (İP23)`.

### Task 7: First real run

**Files:**
- Modify: `docs/arazi-katmani.md` (status table: what is built; §8 with the recorded results)

**Interfaces:**
- Consumes: Tasks 1–6 merged to `main` and deployed (`deploy-db`).

- [ ] **Step 1: Dry-run locally against real sources**

  On a local DB, register a parcel with demo parcel A's boundary (from `services/pipeline/src/orchados_pipeline/demo/dataset.py`). Run `uv run orchados-pipeline terrain update --target local --dry-run`. Expected log values:
  - demo A: slope `unreliable`, `canopy.data_suspect` true;
  - values close to §8 of the design note.

- [ ] **Step 2: Ask the user before writing to a hosted project**

  The pilot write is `terrain update --target remote`, run through the `satellite-data` workflow or by hand. Wait for the user's yes.

- [ ] **Step 3: Run on test, then pilot**

  Run the workflow (`gh workflow run satellite-data.yml -f project=test`, then `pilot` on `release`). Expected:
  - "recorded" lines for each parcel;
  - the pilot parcel's owner page shows the Arazi line;
  - demo A shows none.

- [ ] **Step 4: Update the design note and commit**

  Commit message: `docs: terrain-v1 first run results (İP23)`.
