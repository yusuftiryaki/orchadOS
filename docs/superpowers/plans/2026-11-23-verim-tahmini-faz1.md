# Yield estimation, phase 1 (İP18) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A versioned pipeline stage that counts nut clusters in a summer scan's tree crops and turns the visible counts (plus LiDAR crown volume when present) into per-tree and per-parcel cluster and fresh-yield estimates with p10/p50/p90, a calibration command that fits the model to reference trees, and an evaluation command, all proven on synthetic crops with ground truth.

**Architecture:** New package `services/pipeline/src/orchados_pipeline/fruit/` (`yield` is a Python keyword). It consumes the `crops` stage contract (`crops.json`, `orchados.tree_crop/1`) and optionally `crown.json` (`lidar crown`). Pieces: a synthetic crops-run generator with truth, a swappable detector (phase 1: `color`), a log-linear count model with a fresh-mass factor and a random + systematic uncertainty split, `calibrate`, `eval`, and a CLI group `orchados-pipeline yield ...`. No database work in this phase.

**Tech Stack:** Python 3.12, uv, numpy, opencv-python-headless, pydantic, pytest (all already dependencies).

**Spec:** `docs/verim-tahmini.md` (Turkish). Executors read both.

## Global Constraints

- Docs Turkish; code, identifiers, comments, commits English. Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- No field data in the repo; tests synthetic. Reference CSVs are field data and never committed.
- Reports are byte-identical for the same inputs and parameters; no timestamps. `producer.params_hash = hash_object(params.model_dump())` (`orchados_pipeline.hashing`).
- Method `yield_estimate` `0.1.0`; detector `color` `0.1.0`. Schemas: `orchados.yield_estimate/1`, `orchados.yield_detections/1`, `orchados.yield_truth/1`, `orchados.yield_model/1`, `orchados.yield_eval/1`.
- Crop geometry is the `crops` stage's: `f = (size/2)/tan(fov/2)`, principal point at the image centre, `fov = clamp(2*atan2(crown_width_m/2, d)*1.2, 50, 110)` degrees, `pitch = atan2(target_height_m - camera_height_m, d)` with `target_height_m = 1.5` (`crops.view_geometry`).
- Defaults (spec §4–§7): `cluster_radius_m = 0.06`, `crown_width_m = 5.0`, `volume_floor_m3 = 0.5`, prior `cluster_mass_kg = 0.05`, prior `count_systematic_rel = 0.25`, prior `cluster_mass_rel_sigma = 0.17`, `dry_fraction = None`, `one_side_confidence = 0.5`, truth visibility threshold `0.3` of a cluster's projected area, minimum matched calibration trees `8`.
- Measurement rows reuse `orchados_pipeline.lidar.models.LidarMeasurement`; metrics `visible_cluster_count` (unit `count`), `cluster_count_estimate` (`count`), `yield_estimate_kg` (`kg`); uncertainty of an estimate = `(p90 - p10) / 2.563`, of the visible count = `sqrt(max(visible, 1))`.
- A model whose `calibration.status != "field"` makes the report `uncalibrated: true`.

## Review Focus

1. **Tree in `trees.json` with no crop** (or a crops run whose `status` is `no_tree_positions` / `inventory_session`, i.e. no crops at all): status `no_crops`, no estimate, counted in `parcel.trees_without_crops`; the run exits 0 with a message, totals are 0 not NaN. → Task 4 `test_tree_without_crops_is_listed_not_estimated`, `test_empty_crops_run_writes_empty_report`.
2. **Off year / zero clusters everywhere:** totals 0, quantiles finite, no division by zero in the parcel interval. → Task 4 `test_zero_visible_gives_zero_not_nan`.
3. **`crown.json` that misses some trees or is from another parcel:** trees without a volume use the no-volume coefficients; an estimate never fails on a missing volume. → Task 4 `test_missing_volume_uses_no_volume_model`.
4. **Reference CSV whose tree ids do not match the report** (typo, other parcel): `calibrate` fails with the unmatched ids listed, and with fewer than 8 matches it fails instead of fitting noise. → Task 5 `test_calibrate_unmatched_ids_fail`, `test_calibrate_too_few_trees_fail`.
5. **Neighbour trees at the crop edges:** their clusters are not counted for the centre tree. → Task 3 `test_neighbour_clusters_outside_window`.

---

### Task 1: Docs

**Files:** Create `docs/verim-tahmini.md` (spec) and this plan; modify `docs/plan.md` (İP18 row in "İş paketleri", progress row), `docs/veri-modeli.md` (four planned metric rows in "Metrik kaydı örnekleri", marked İP18 Faz 2), `CLAUDE.md` ("Önce oku" pointer).

- [x] Write the docs; `git diff --stat` shows only docs.
- [x] Commit `docs: plan yield estimation from summer scans (İP18)`.

### Task 2: Models and synthetic crops run

**Files:** Create `fruit/__init__.py`, `fruit/models.py`, `fruit/synth.py`, `fruit/cli.py` (group + `synth`); modify `cli.py` (register the group like `lidar`); test `tests/fruit/test_synth.py`. (Paths under `services/pipeline/src/orchados_pipeline/` and `services/pipeline/`.)

**Interfaces (produces):**
- `fruit/models.py`:
  - `YieldParams(Model)`: `cluster_radius_m=0.06, crown_width_m=5.0, min_area_frac: float, fill_frac: float`, colour thresholds (names chosen in Task 3), `volume_floor_m3=0.5, one_side_confidence=0.5`; `load(path: Path | None) -> YieldParams` (JSON override, unknown keys rejected).
  - `Quantiles(Model)`: `p10, p50, p90: float`.
  - `CountCoefficients(Model)`: `b0, b1, b2: float` (b2 = 0 for the no-volume model), `sigma: float`.
  - `CalibrationInfo(Model)`: `status: Literal["synthetic", "field"]`, `n_trees: int`, `inputs_sha256: str`.
  - `YieldModel(Model)`: schema `orchados.yield_model/1`; `with_volume, without_volume: CountCoefficients`; `cluster_mass_kg, cluster_mass_rel_sigma, count_systematic_rel: float`; `dry_fraction: float | None`; `calibration: CalibrationInfo`; property `model_id -> str` = `hash_object(self.model_dump(by_alias=True))[:16]`.
  - `Detection(Model)`: `x, y, r_px, score: float`, `n: int` (clusters this blob counts for), `in_window: bool`.
  - `CropDetections(Model)`: `tree_id, slot_code, direction, image: str, expected_r_px, window_half_px: float, detections: list[Detection], count: int` (Σ n of in-window detections).
  - `DetectionSet(Model)`: schema, `producer, detector, detector_version, crops: list[CropDetections]`.
  - `TreeYield(Model)`: `tree_id, slot_code, status: Literal["ok","one_side","no_crops"], sides: list[str], visible_count: int, visible_count_4: float, crown_volume_m3: float | None, clusters, yield_kg_fresh: Quantiles | None, confidence: float | None`.
  - `ParcelYield(Model)`: `trees_total, trees_estimated, trees_without_crops: int; clusters, yield_kg_fresh: Quantiles; systematic_rel: float`.
  - `YieldReport(Model)`: schema `orchados.yield_estimate/1`, `producer, method="yield_estimate", method_version="0.1.0", detector, detector_version, model_id, calibration, uncalibrated: bool, session_id, parcel_id: str | None, trees: list[TreeYield], parcel: ParcelYield, measurements: list[LidarMeasurement]`.
  - `TruthCluster(Model)`: `cluster_id: int, x, y, r_px, visible_frac: float`; `TruthCrop(Model)`: `tree_id, direction, image: str, visible: list[TruthCluster]` (target tree's clusters with `visible_frac >= 0.3`); `TruthTree(Model)`: `tree_id, slot_code, n_clusters: int, crown_volume_m3, crown_diameter_m: float`; `YieldTruth(Model)`: schema, `seed: int, stage: str, trees: list[TruthTree], crops: list[TruthCrop]`.
- `fruit/synth.py`: `SynthConfig(Model)`: `rows=2, trees_per_row=6, row_spacing_m=8.0, tree_spacing_m=7.0, size=512, stage: Literal["green","blush","red"]="blush", seed=0, camera_height_m=2.0, distance_range_m=(3.0, 4.0), leaf_density=11.0, clusters_per_m2=6.0, drop_crops=0`; `make_crops_run(dest: Path, cfg: SynthConfig) -> YieldTruth`, writing `dest/crops.json` (`CropSet`, crops under `dest/crops/<slot>-<dir>.jpg`, JPEG q90 via `imaging.write_image`), `dest/trees.json`, `dest/crown.json` (`LidarReport`, method `synthetic`, rows `crown_volume` m3 and `crown_diameter` m), `dest/truth.json`.

Scene rules (spec §8): crown = leaf-clump spheres (r 0.18–0.30 m) filling an ellipsoid of horizontal radius U(1.0, 2.2) m; clusters ~ Poisson(load · 6 · crown surface m²) with load U(0.2, 1.0) and one tree in six at load ≤ 0.1; cluster = 3 spheres r 0.035 m stacked 0.04 m apart; radial fraction mostly near the surface, some inside; z below the crown centre more often. Render = per-sphere z-buffer splat with an id buffer, Lambert shading, colour jitter, sky above the horizon, soil below, whole scene (neighbours included). Nut colour by stage. `drop_crops` removes that many crops (seeded) to exercise missing sides. RNG `np.random.default_rng([seed, index])`.

- [x] Tests (`tests/fruit/test_synth.py`): `test_synth_is_deterministic` (two runs, same seed → identical bytes of `crops.json` and `truth.json`); `test_crops_json_is_a_crop_set` (validates as `CropSet`, 4 crops per tree, images exist with recorded sha256); `test_truth_is_consistent` (each crop's visible ids ⊂ tree's clusters, visible ≤ n_clusters, union over four sides / total in [0.3, 0.8] over the plot); `test_drop_crops` (`drop_crops=3` → 3 fewer crops).
- [x] Run, fail; implement; run `uv run pytest tests/fruit -q` and `uv run ruff check src tests` → pass.
- [x] CLI `yield synth <dir> [--rows --trees-per-row --stage --seed --size --drop-crops]` prints trees, clusters, crops.
- [x] Commit `pipeline: synthetic crops run with nut cluster truth (İP18)`.

### Task 3: Colour detector

**Files:** Create `fruit/detect.py`; test `tests/fruit/test_detect.py`.

**Interfaces:** Consumes Task 2 models. Produces `DETECTOR = "color"`, `DETECTOR_VERSION = "0.1.0"`; `focal_px(crop: CropRecord, size: int) -> float`; `expected_radius_px(crop, size, cluster_radius_m, crown_radius_m, front_frac) -> float` (= f · r / max(distance − front_frac · R, distance / 2); `front_frac = 0.5`); `window_half_px(crop, size, crown_radius_m) -> float` (= f · R / distance); `detect_color(img_bgr: np.ndarray, r_px: float, params: YieldParams) -> list[Detection]` (`in_window=False`); `detect_run(run_dir: Path, cset: CropSet, crown_radius_m: dict[str, float], params: YieldParams, producer: Producer) -> DetectionSet` (sets `in_window` by `|x - cx| <= window_half_px`, `R` from `crown_radius_m` else `crown_width_m/2`). `CropDetections.image_size` carries the crop width.

Algorithm (spec §4): Lab; hull mask = red-ish (a* high) or light yellow-green (L*, b* high, a* not foliage-low); open/close with a kernel ~ r_px/2; connected components; drop area < `min_area_frac·π r²`; `n = max(1, round(area / (fill_frac·π r²)))`; centroid; score = mean mask strength. Thresholds tuned on synthetic and kept in `YieldParams`.

- [x] Tests: `test_detect_blush_precision_recall` and `test_detect_red_precision_recall` (synthetic 1×3 plot, matching in-window detections to truth visible clusters within 1.5·r_px: precision ≥ 0.8, recall ≥ 0.7; counting `n` toward matches); `test_detect_green_runs` (green stage returns a DetectionSet, recall recorded, no threshold — spec says weak); `test_neighbour_clusters_outside_window` (close planting, `tree_spacing_m=4.5`; detections over a neighbour's clusters get `in_window=False`; centre-tree count excludes them); `test_expected_radius_scales_with_distance`.
- [x] Run, fail; implement; pass; ruff clean.
- [x] Commit `pipeline: colour nut cluster detector (İP18)`.

### Task 4: Estimator and `yield estimate`

**Files:** Create `fruit/estimate.py`, `fruit/default_model.json` (prior placeholder: b1 = 1.0, b0 = ln 2, b2 = 0, sigma 0.4, status synthetic, n_trees 0; replaced in Task 5); modify `fruit/cli.py`; test `tests/fruit/test_estimate.py`.

**Interfaces:** Consumes Tasks 2–3. Produces `load_model(path: Path | None) -> YieldModel` (None → packaged default via `importlib.resources`); `predict(v4: float, volume_m3: float | None, model, params) -> tuple[float, float]` (μ = predicted ln(N+1), σ); `tree_quantiles(mu, sigma, model) -> tuple[Quantiles, Quantiles]`; `parcel_total(trees: list[TreeYield], mus_sigmas: list[tuple[float, float]], model) -> ParcelYield`; `estimate(run_dir: Path, *, crown_path: Path | None, model_path: Path | None, params_path: Path | None, out_dir: Path | None, session_id: str | None, parcel_id: str | None) -> YieldReport` writing `<out>/yield.json` and `<out>/detections.json` (default out `<run_dir>/yield/`; `run_dir` may also be a `crops.json` path).

Formulas (spec §5–§6): `v4 = v · 4 / n_sides`; with volume `μ = b0 + b1·ln(v4+1) + b2·ln(max(H, floor))`, else no-volume coefficients. Tree: clusters `q = exp(μ + z·σ) − 1` (z = −1.2816, 0, 1.2816), clipped ≥ 0; kg `m · (exp(μ + z·σk) − 1)` with `σk = sqrt(σ² + mass_rel²)`. Parcel: `E = exp(μ+σ²/2) − 1`, `Var = (exp(σ²)−1)·exp(2μ+σ²)`; `T = ΣE`; clusters sd = `sqrt(ΣVar + (count_sys·T)²)`; kg `Tk = m·T`, sd = `sqrt(m²·ΣVar + (sys_kg·Tk)²)` with `sys_kg = sqrt(count_sys² + mass_rel²)` (reported as `systematic_rel`); p50 = mean, p10/p90 = mean ∓ 1.2816·sd clipped ≥ 0. Status `one_side` → confidence 0.5, `ok` → 1.0. Trees sorted by `slot_code`, floats rounded (counts 1 decimal, kg 2 decimals).

- [x] Tests: `test_prediction_monotonic` (μ grows with v4 and, for b2 > 0, with volume); `test_missing_side_scales_to_four`; `test_zero_visible_gives_zero_not_nan`; `test_parcel_interval_contains_mean_and_grows_with_systematic`; `test_tree_without_crops_is_listed_not_estimated`; `test_empty_crops_run_writes_empty_report` (status `no_tree_positions` CropSet → report with zero trees estimated, exit 0); `test_missing_volume_uses_no_volume_model`; `test_report_is_deterministic` (two runs → same bytes); `test_measurement_rows` (three rows per estimated tree, units, uncertainty rule); `test_uncalibrated_flag`.
- [x] Run, fail; implement; pass; ruff clean.
- [x] CLI `yield estimate <run|crops.json> [--crown] [--model] [--params] [--out] [--session-id] [--parcel-id]`; default `--crown`: `<run>/crown.json` if present. Prints trees estimated, parcel p10/p50/p90 kg, `uncalibrated` warning.
- [x] Commit `pipeline: yield estimate from visible nut clusters (İP18)`.

### Task 5: Calibrate, evaluate, default model, end to end

**Files:** Create `fruit/calibrate.py`, `fruit/evaluate.py`; regenerate `fruit/default_model.json`; modify `fruit/cli.py`; tests `tests/fruit/test_calibrate.py`, `tests/fruit/test_end_to_end.py`.

**Interfaces:** Produces `fit_count(v4: np.ndarray, volume: np.ndarray (nan = missing), n: np.ndarray) -> tuple[CountCoefficients | None, CountCoefficients]` (with-volume fit needs ≥ 8 rows with volume, else None); `read_reference(path: Path) -> list[ReferenceRow]` (`ReferenceRow(tree_id, cluster_count: float | None, harvest_kg_fresh: float | None)`, header exactly `tree_id,cluster_count,harvest_kg_fresh`); `calibrate(reports: list[YieldReport], *, truth: YieldTruth | None, reference: list[ReferenceRow] | None, prior: YieldModel) -> YieldModel`; `EvalResult(Model)` (schema `orchados.yield_eval/1`: `n_trees, count_mae, count_mape, count_bias_rel, log_r2, parcel_true, parcel_p10, parcel_p50, parcel_p90, parcel_err_rel, parcel_in_interval, detection_precision, detection_recall: float | None`); `evaluate(report, truth, detections: DetectionSet | None) -> EvalResult`.

Rules (spec §7): exactly one of truth / reference; match by `tree_id` over estimated trees; unmatched reference ids → `ValueError` naming them; < 8 matches → `ValueError`. Counts → `fit_count` (lstsq; σ = residual std with ddof = number of coefficients); missing with-volume fit keeps the prior's. kg → `m = Σkg / ΣN` (N = hand count, else model mean), `mass_rel = std(kg_i/N_i)/mean/√n`. Field: `count_systematic_rel = σ/√n`. Synthetic (truth): systematic values and mass stay the prior's. `inputs_sha256` = hash of the sorted matched rows.

- [x] Tests: `test_fit_recovers_coefficients` (pure numbers: b = (0.3, 1.1, 0.25), σ = 0.1, 60 rows → within 0.05); `test_calibrate_unmatched_ids_fail`; `test_calibrate_too_few_trees_fail`; `test_reference_mass_only_keeps_prior_counts`; `test_field_status_clears_uncalibrated`; `test_eval_perfect_report` (report built from truth counts → mape 0).
- [x] Generate the default model: `yield synth /tmp/cal --rows 4 --trees-per-row 10 --seed 7 --stage blush`, `yield estimate /tmp/cal --model <placeholder>`, `yield calibrate /tmp/cal/yield/yield.json --truth /tmp/cal/truth.json --out src/orchados_pipeline/fruit/default_model.json`. Record the command in `services/pipeline/README.md`.
- [x] `test_end_to_end_synthetic` (seed 1, 2×6, blush, default model): `parcel_err_rel <= 0.25`, truth within p10–p90, `log_r2 >= 0.6`, detection precision ≥ 0.8; and CLI smoke `synth → estimate → eval` via `cli.main`.
- [x] CLI `yield calibrate <yield.json>... (--truth T | --reference CSV) [--prior model.json] --out model.json`, `yield eval <yield.json> <truth.json> [--detections]` (writes `eval.json` next to `yield.json`, prints the numbers).
- [x] Run all pipeline tests `uv run pytest -q`, ruff clean.
- [x] Docs: `services/pipeline/README.md` section "Verim tahmini", `CLAUDE.md` commands row, `docs/plan.md` progress row (phase 1 done, synthetic only), `docs/verim-tahmini.md` §1 statuses.
- [x] Commit `pipeline: yield calibration, evaluation and synthetic default model (İP18)`.
