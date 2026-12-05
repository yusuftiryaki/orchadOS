# Orchard Simulation Scenes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn a scan session (registered cloud + tree inventory) into Gazebo and USD orchard scenes with task scenarios and scoring, and calibrate the scenes' ground physics from MARABA-I field recordings.

**Architecture:** Three tracks on top of shared contracts that already exist on the base branch (`services/pipeline/src/orchados_pipeline/sim/{materials,scene,run_log}.py`, tests `tests/test_sim_contracts.py`, format summary `docs/arayuzler.md` "Simülasyon sahneleri"). Track S exports scenes (`orchados-pipeline sim ...`), Track P records and analyses robot runs (`orchados-pipeline field ...` + kit recorder), Track Q generates scenarios, derived scenes and scores runs (`orchados-pipeline scenario ...`). Tracks run in parallel on separate branches; they meet only through the shared contracts and the Gazebo naming contract below.

**Tech Stack:** Python 3.12, uv, numpy, scipy (add as explicit dependency), pydantic 2, mcap + mcap-ros2-support, xml.etree for SDF, `usd-core` (optional extra `sim`), Gazebo Harmonic (`gz sim`, optional at test time).

**Spec:** `docs/simulasyon-sahneleri.md` (answers to its open questions in §13 are binding).

## Global Constraints

- Code, identifiers, comments, commit messages in English; `docs/` in Turkish (match the style of the surrounding doc: short sentences, tables, no marketing).
- No field data in the repo: tests use synthetic sessions (`lidar.synthetic.make_plot`, `field synth`) or tiny fixtures.
- Every output carries its method version: scenes `sim-scene-v1`, field analysis `field-physics-v1`, scoring `scoring-v1`, derived-scene distributions `distributions-v0`. Re-running never deletes older outputs.
- Pipeline style: `ruff check` and `ruff format` clean (line length 100), `uv run pytest` green in `services/pipeline` (and `services/kit-recorder` for Task P1). New pytest marker `gazebo` (needs `gz` on PATH; skipped otherwise), registered in `pyproject.toml` like `rtklib`.
- CLI groups follow `terrain/cli.py`: module `<pkg>/cli.py` with `add_parser(sub)` and `run(args)`, registered in `orchados_pipeline/cli.py` next to `terrain`.
- Shared contracts (`sim/materials.py`, `sim/scene.py`, `sim/run_log.py`, `sim/__init__.py` constants) are **not changed** by any track. If a track needs a change, it adds a note to its PR description instead; integration decides.
- Gazebo naming contract (`sim/__init__.py`, `docs/arayuzler.md`): world `orchard`; ground models `orchard_ground_dry` / `orchard_ground_wet`, world includes the scene's state with `<include><uri>model://orchard_ground_<state></uri>`; trees model `orchard_trees`, link `tree_<tree_id>`, collisions `trunk` and `crown`; robot `probe_robot`, cmd topic `/model/probe_robot/cmd_vel`, pose topic `/model/probe_robot/pose`; directional light `sun`; resource path `GZ_SIM_RESOURCE_PATH=<scene>/gazebo/models`.
- MARABA-I constants (from `maraba/ros2/src/robot_sim/gazebo/hoverbot.sdf`): mass 15 kg, chassis box 0.7 × 0.5 × 0.18 m, drive wheel radius 0.0825 m, wheel separation 0.5 m, two caster spheres radius 0.045 m with mu 0.05, physics DART step 0.001 s.
- Language of claims: docs say "sınama" for motion; nothing claims field-validated physics without a validation card.

## Review Focus

- A session whose cloud never saw the ground under parts of the parcel (holes under crowns, unscanned edges): ground mesh must be continuous (holes filled), not spiked down to crown points or missing triangles. Test in Task S2.
- An inventory tree with no trunk found in the cloud, or a tree with too few crown points: scene still has the trunk (default radius, `source="default"`) and `crown=None`; export never fails on one bad tree. Test in Task S3.
- Field run with gaps (GNSS float/none epochs, MCAP topics missing, robot standing still for minutes): extraction skips those segments and reports counts; it never divides by ~0 speed. Test in Task P4.
- Scenario obstacles placed on trunks, outside the boundary, or overlapping each other: generator rejects such placements deterministically (same seed → same scenarios). Test in Task Q1.
- A run that leaves the boundary and comes back several times, or starts outside it at the entry point: violations are counted per exit, the entry approach outside the boundary within 3 m of `labels.entry` is not a violation. Test in Task Q2.

---

## Track S — scene export (`orchados_pipeline/sim/`)

Files owned by S: `sim/ground.py`, `sim/trees.py`, `sim/mesh.py`, `sim/sun.py`, `sim/sdf.py`, `sim/usd.py`, `sim/export.py`, `sim/demo_session.py`, `sim/drive.py`, `sim/cli.py`, tests `tests/sim/test_*.py`, `services/pipeline/README.md` section "Simülasyon sahneleri", root `CLAUDE.md` command rows for `sim`.

### Task S1: Mesh utilities and ground heightmap

**Files:**
- Create: `services/pipeline/src/orchados_pipeline/sim/mesh.py`, `services/pipeline/src/orchados_pipeline/sim/ground.py`
- Test: `services/pipeline/tests/sim/test_ground.py`, `services/pipeline/tests/sim/__init__.py`
- Modify: `services/pipeline/pyproject.toml` (add `scipy>=1.13` to dependencies; `uv lock`)

**Interfaces:**
- Produces:
  - `mesh.TriMesh` dataclass `(vertices: np.ndarray (N,3) float64, faces: np.ndarray (M,3) int64)`; `mesh.write_obj(mesh: TriMesh, path: Path) -> Path` (1-based faces, 6-decimal vertices, `o <name>` line); `mesh.convex_hull(points: np.ndarray) -> TriMesh | None` (scipy ConvexHull, outward-facing winding; None for < 4 non-coplanar points); `mesh.grid_mesh(z: np.ndarray, x0: float, y0: float, cell_m: float) -> TriMesh` (two triangles per cell, counter-clockwise seen from +z).
  - `ground.Heightmap` dataclass `(z: np.ndarray (ny,nx), x0: float, y0: float, cell_m: float)` with `height_at(x: np.ndarray, y: np.ndarray) -> np.ndarray` (bilinear).
  - `ground.heightmap_from_cloud(points: np.ndarray, cell_m: float = 0.5, extent: Extent | None = None, spike_m: float = 0.3) -> Heightmap`: per-cell minimum z; a cell whose minimum is more than `spike_m` above the median of its 5×5 neighbourhood minima is treated as unseen; unseen cells filled from the nearest seen cell (`scipy.ndimage.distance_transform_edt(..., return_indices=True)`); one 3×3 mean smoothing pass.
  - `ground.add_roughness(hm: Heightmap, rms_m: float, fine_cell_m: float, seed: int) -> Heightmap`: bilinear upsample to `fine_cell_m`, add Gaussian noise low-passed with a 3×3 mean filter, rescaled so the added field's RMS equals `rms_m`.

- [ ] **Step 1: Write failing tests** in `tests/sim/test_ground.py`:
  - `test_heightmap_recovers_tilted_plane`: `make_plot([["mature","mature"],["mature","young"]], np.random.default_rng(1), leafy=True, slope=(0.05, -0.02))`; heightmap at 0.5 m; at 50 random interior points `abs(hm.height_at(x,y) - (0.05*x - 0.02*y)) < 0.1`.
  - `test_heightmap_fills_holes_under_crowns`: delete all ground points within 2 m of each trunk centre (keep tree points); every cell finite and within 0.15 m of the plane (no cell at crown height).
  - `test_grid_mesh_and_obj`: 3×4 grid → 12 vertices, 12 faces; all face normals have z > 0; `write_obj` file has 12 `v` and 12 `f` lines and faces are 1-based.
  - `test_convex_hull_box_and_degenerate`: 8 cube corners → 12 faces, all normals point away from centroid; 3 points → None.
  - `test_add_roughness_rms`: flat 20×20 m heightmap, `rms_m=0.03`, fine 0.1 m → RMS of (result − flat) within 10 % of 0.03; same seed → identical array.
- [ ] **Step 2:** `uv run pytest tests/sim/test_ground.py -q` → FAIL (import errors).
- [ ] **Step 3:** Implement `mesh.py` and `ground.py` per the interfaces.
- [ ] **Step 4:** Tests pass; `uv run ruff check . && uv run ruff format --check .`.
- [ ] **Step 5:** Commit `sim: ground heightmap and mesh utilities`.

### Task S2: Trees, labels and season

**Files:**
- Create: `services/pipeline/src/orchados_pipeline/sim/trees.py`
- Test: `services/pipeline/tests/sim/test_trees.py`

**Interfaces:**
- Consumes: `lidar.cloud.extract_trees`, `lidar.cloud.load_tree_positions`, the trunk search used by `lidar/trunk_check.py` (`thin_for_trunks`, `registration.trunk_candidates`), `lidar/skeleton.py` models (`SkeletonReport`, `TreeSkeleton`), `sim.scene.SceneTree/Trunk/Crown/Labels`, `mesh.convex_hull`, `ground.Heightmap`.
- Produces:
  - `trees.TreeParams` (pydantic): `match_m=0.5`, `default_trunk_radius_m=0.08`, `default_trunk_height_m=0.6`, `crown_min_points=50`, `branch_min_radius_m=0.02`, `branch_max_order=2`.
  - `trees.build_trees(points: np.ndarray, frame: LocalFrame, positions: list[TreePosition], hm: Heightmap, p: TreeParams, skeleton: SkeletonReport | None = None) -> tuple[list[SceneTree], dict[str, TriMesh]]` — the dict maps tree_id → crown mesh (hull, or merged branch cylinders when the skeleton has the tree). Trunk base z = `hm.height_at`. Trunk position and radius from the matched cloud candidate (`source="cloud"`), else inventory position and defaults (`source="default"`). Crown hull from the tree's points above trunk height; `crown=None` below `crown_min_points`. With a skeleton: `kind="branches"`, branches of order ≤ `branch_max_order` and radius ≥ `branch_min_radius_m` as 8-sided cylinders.
  - `trees.labels_from_geojson(path: Path | None, frame: LocalFrame, trees: list[SceneTree]) -> Labels`: GeoJSON FeatureCollection in lon/lat; feature `properties.role` ∈ `boundary` (Polygon), `no_go` (Polygon, any number), `entry` (Point). Missing file → `Labels(boundary=None)`. `row_azimuth_deg` always estimated from the trees (principal direction of nearest-neighbour vectors, folded to 0–180), None for < 3 trees.
  - `trees.season_of(date_iso: str | None) -> Season`: Dec–Feb winter, Mar–May spring, Jun–Aug summer, Sep–Nov autumn; None → "summer".
- [ ] **Step 1: Failing tests:**
  - `test_trunks_found_in_cloud`: 2×3 `make_plot` (mature/young, `position_error_m=0.3`); every tree `trunk.source == "cloud"` and the fitted trunk position is within 0.1 m of `plot.true_centers` (closer than the inventory position).
  - `test_missing_trunk_falls_back_to_default`: remove all points within 1 m of one tree; that tree has `trunk.source == "default"`, radius 0.08, and `crown is None`; the others are unaffected.
  - `test_crown_hull_matches_truth`: leafy plot; for each tree `abs(crown.diameter_m - truth["crown_diameter_m"]) < 0.4` and the hull mesh's vertices all lie within the tree's points' bounding box + 0.05 m.
  - `test_labels_from_geojson`: boundary square in lon/lat built with `frame.to_latlon`, one `no_go`, one `entry` → local coordinates within 1 cm; trees on a 0° row grid → `row_azimuth_deg` within 2° of 0 or 180 folded (expect 0 or 90 depending on axis — assert the folded value equals the grid's row direction computed in the test).
  - `test_season_of`: `"2026-01-10"` → winter, `"2026-07-01"` → summer, None → summer.
- [ ] **Step 2–4:** Run (FAIL), implement, run (PASS), ruff.
- [ ] **Step 5:** Commit `sim: trees, trunks, crowns and labels for scenes`.

### Task S3: Gazebo SDF export with probe robot and sun

**Files:**
- Create: `services/pipeline/src/orchados_pipeline/sim/sun.py`, `services/pipeline/src/orchados_pipeline/sim/sdf.py`
- Test: `services/pipeline/tests/sim/test_sdf.py`

**Interfaces:**
- Consumes: `sim.materials.Materials`, `sim.scene.SceneManifest`, constants in `sim/__init__.py`, `mesh.write_obj`.
- Produces:
  - `sun.solar_position(time_utc: datetime, lat: float, lon: float) -> tuple[float, float]` → (azimuth clockwise from north, elevation) degrees; NOAA solar position algorithm.
  - `sdf.write_gazebo(scene_dir: Path, scene: SceneManifest, ground: dict[str, TriMesh], crowns: dict[str, TriMesh], materials: Materials) -> Path` writes `gazebo/world.sdf` and the model folders listed in `docs/arayuzler.md` "Simülasyon sahneleri" (each with `model.config` + `model.sdf`), returns the world path. `ground` maps state → mesh (both states get the same geometry; only friction differs). Ground link: static, mesh collision + visual, `<surface><friction><ode><mu>` and `<mu2>` from `materials.values(scene.ground.surface_class, state)`. Trees: one static model, link per tree: `trunk` cylinder collision+visual (brown), `crown` mesh collision+visual (green) when present. Probe robot: MARABA-I constants (Global Constraints), drive wheels mu 1.0 so the ground's friction governs (state in a comment that Gazebo combines the two surfaces' friction and how — check the gz-physics DART behaviour and write what it is), `gz-sim-diff-drive-system` on `/model/probe_robot/cmd_vel`, `gz-sim-pose-publisher-system` publishing the model pose on `/model/probe_robot/pose`, `gz-sim-contact-system` world plugin plus a contact sensor on the chassis. World: SDF 1.10, name `orchard`, DART physics step 0.001, plugins Physics, UserCommands, SceneBroadcaster, Contact; directional light `sun` whose direction comes from `scene.sun`; robot spawned at `labels.entry` (else extent's min corner + 1 m) on the ground height, yaw along `row_azimuth_deg`.
- [ ] **Step 1: Failing tests:**
  - `test_solar_position_known_value`: 2026-06-21 09:00 UTC at 37.07 N, 37.38 E → elevation within 1° and azimuth within 1° of the NOAA calculator's value (reference computed once with an independent implementation, e.g. `pvlib.solarposition` installed only for that, and hard-coded with its source in a comment).
  - `test_world_structure`: build a tiny scene (2 trees, one without crown) → parse every written SDF with `xml.etree`; world name `orchard`; exactly one include `model://orchard_ground_dry` for a dry scene; `orchard_trees/model.sdf` has links `tree_t1`, `tree_t2`, collisions `trunk` (both) and `crown` (only t1); ground dry `mu` equals `default_materials().values("kirac_tasli","dry").mu`, wet model's equals the wet value; light `sun` exists; every `<uri>` of a mesh resolves to an existing file relative to its `model.sdf`.
  - `test_probe_robot_constants`: probe model mass 15, wheel radius 0.0825, `wheel_separation` 0.5, cmd topic `/model/probe_robot/cmd_vel`, pose topic `/model/probe_robot/pose`.
  - `@pytest.mark.gazebo test_gazebo_loads_world_and_robot_moves`: with `GZ_SIM_RESOURCE_PATH` set, start `gz sim -s -r <world>` in a subprocess, publish `linear: {x: 0.5}` on the cmd topic for 4 s with `gz topic`, read one pose message → robot moved ≥ 1 m from spawn; kill the server.
- [ ] **Step 2–4:** Run (FAIL), implement, run (PASS). Try to install Gazebo Harmonic in the session (`packages.osrfoundation.org` apt repo, `gz-harmonic`) and run the `gazebo`-marked test; if installing is impossible, leave it skipped and say so in the PR.
- [ ] **Step 5:** Commit `sim: Gazebo world export with probe robot`.

### Task S4: USD export (optional extra)

**Files:**
- Create: `services/pipeline/src/orchados_pipeline/sim/usd.py`
- Modify: `services/pipeline/pyproject.toml` (`[project.optional-dependencies] sim = ["usd-core>=24.11"]`; `uv lock`)
- Test: `services/pipeline/tests/sim/test_usd.py` (`pytest.importorskip("pxr")`)

**Interfaces:**
- Produces: `usd.write_usd(scene_dir: Path, scene: SceneManifest, ground: TriMesh, crowns: dict[str, TriMesh], materials: Materials) -> Path` → `usd/scene.usda`. Stage: `metersPerUnit = 1`, `upAxis = Z`, default prim `/World`; `UsdPhysics.Scene` `/World/physicsScene`; `/World/Ground` Mesh with `CollisionAPI` + `MeshCollisionAPI` (approximation `none`) bound to `/World/Materials/<class>_<state>` with `UsdPhysics.MaterialAPI` (static and dynamic friction = mu); `/World/Trees/tree_<id>/trunk` Cylinder + CollisionAPI; `/World/Trees/tree_<id>/crown` Mesh + CollisionAPI + MeshCollisionAPI(`convexHull`); custom attributes `orchados:rollingResistance`, `orchados:roughnessRmsM`, `orchados:sinkageM` on the material prim; semantic labels as Isaac's convention (`SemanticsAPI:Semantics` applied schema with `semantic:Semantics:params:semanticType = "class"` and `semanticData` = `ground` / `trunk` / `crown`) written via `prim.AddAppliedSchema` and `CreateAttribute`, plus `orchados:treeId` on tree prims.
- [ ] **Step 1: Failing test** `test_usd_stage`: open the written stage with `Usd.Stage.Open`; `UsdGeom.GetStageUpAxis == "Z"`; ground has `PhysicsCollisionAPI`; material friction equals the materials value; each tree has trunk and (when present) crown prims; `semanticData` of a crown prim is `"crown"`.
- [ ] **Step 2–4:** Run (FAIL/skip without extra → `uv sync --extra sim`), implement, PASS.
- [ ] **Step 5:** Commit `sim: OpenUSD scene export`.

### Task S5: Export orchestration, demo session and CLI

**Files:**
- Create: `services/pipeline/src/orchados_pipeline/sim/export.py`, `services/pipeline/src/orchados_pipeline/sim/demo_session.py`, `services/pipeline/src/orchados_pipeline/sim/cli.py`
- Modify: `services/pipeline/src/orchados_pipeline/cli.py` (register `sim`), `services/pipeline/README.md` (section "Simülasyon sahneleri", Turkish), root `CLAUDE.md` (pipeline command table rows for `sim export`, `sim demo-session`, `sim drive`)
- Test: `services/pipeline/tests/sim/test_export.py`

**Interfaces:**
- Consumes: S1–S4, `lidar.cloud.load_session_cloud`, `sim.materials.load_materials/write_materials`, `sim.scene.write_scene`, `hashing.hash_object`.
- Produces:
  - `export.ExportParams` (pydantic): `cell_m=0.5`, `roughness_cell_m: float | None = None`, `surface: SurfaceClass = "kirac_tasli"`, `state: SurfaceState = "dry"`, `formats: list = ["sdf"]`, `georef: bool = False`, `time_utc: str | None = None` (else the cloud's `gps_time_start_ns`, else `<scan date>T09:00:00Z`, else `2026-06-15T09:00:00Z`), `seed: int = 0`, `tree: TreeParams`.
  - `export.export_scene(session_dir: Path, out_dir: Path, p: ExportParams, materials_path: Path | None = None, parcel_geojson: Path | None = None, skeleton_path: Path | None = None, kind: Literal["scan","derived"] = "scan") -> SceneManifest`. Reads `<session>/trees.json`; skeleton defaults to `<session>.processed/lidar/skeleton.json` if present; for `kind="derived"` reads `<session>/derived.json` (`{"seed": int, "distributions_version": str}`, written by Task Q3) into `SceneSource`. Writes `materials.json` (the materials used), `scene.json`, Gazebo always, USD when `"usd"` in formats. `scene_id = hash_object({inputs' sha256, params})[:16]`. Refuses to overwrite a non-empty `out_dir` that holds a different `scene_id` (versioned outputs: write a new folder).
  - `demo_session.write_demo_session(dest: Path, visit_key: str | None = None, profile: str = "test") -> Path`: a session folder (`lidar/cloud.ply`, `lidar/cloud.json`, `trees.json`, `parcel.geojson` with boundary and entry) for demo parcel A's main summer visit (default) from `demo.world.visit_cloud` — see how `demo/build.py` (around line 652) builds it; boundary from the parcel spec.
  - CLI: `orchados-pipeline sim export <session> --out <dir> [--format sdf,usd] [--surface ...] [--state dry|wet] [--cell 0.5] [--roughness-cell 0.1] [--materials materials.json] [--parcel parcel.geojson] [--skeleton skeleton.json] [--georef] [--time ISO] [--derived]`; `orchados-pipeline sim demo-session <dest> [--visit KEY]`. Prints one summary line (trees, cloud trunks / default, crowns, ground cells, formats, out).
- [ ] **Step 1: Failing tests:**
  - `test_export_synthetic_session` (lidar synth session via `write_plot_session`): manifest validates; `source.kind == "scan"`; `georef is None`; `ground.meshes` has `dry` and `wet` paths that exist; tree count equals `trees.json`; `materials_version == "materials-v0"`; re-export into the same folder with the same params succeeds and yields the same `scene_id`; different `--cell` into the same folder raises.
  - `test_export_with_calibrated_materials`: a materials file with `otlu.dry.mu = 0.9` and `calibrated=True` → ground dry `mu` in SDF is 0.9; `materials_calibrated` true.
  - `test_export_georef_flag`: `georef=True` → origin equals `cloud.json`'s.
  - `test_demo_session_exports` (profile `test`): `write_demo_session` then `export_scene` with `parcel.geojson` → boundary label present and every tree inside it.
  - `test_cli_sim_export`: `main(["sim","export",...])` returns 0 and writes `scene.json`.
- [ ] **Step 2–4:** Run (FAIL), implement, PASS; full `uv run pytest -q` green.
- [ ] **Step 5:** Commit `sim: scene export command and demo session`.

### Task S6: Drive the probe robot (Gazebo) and record a run

**Files:**
- Create: `services/pipeline/src/orchados_pipeline/sim/drive.py`
- Modify: `sim/cli.py` (`sim drive`)
- Test: `services/pipeline/tests/sim/test_drive.py`

**Interfaces:**
- Consumes: `sim.scene.read_scene`, `sim.run_log.SimRun/RunSamples/RunEvent/write_run`.
- Produces:
  - `drive.corridor_path(scene: SceneManifest) -> list[tuple[float, float]]`: waypoints along the mid-lines between adjacent tree rows (rows by clustering tree positions across `labels.row_azimuth_deg`), boustrophedon order, starting from the end nearest the robot's spawn point; a single row gives its two sides at 1.5 m offset.
  - `drive.pure_pursuit(pose: tuple[float, float, float], path, lookahead_m=1.0, v_mps=0.5) -> tuple[float, float, int]` → (v, ω, index of the next waypoint); pure function.
  - `drive.drive_gazebo(scene_dir: Path, out: Path, world: Path | None = None, v_mps: float = 0.5, timeout_s: float = 900, replay: SimRun | None = None) -> SimRun`: starts `gz sim -s -r` headless with `GZ_SIM_RESOURCE_PATH`, follows `corridor_path` with `pure_pursuit` (or, with `replay`, re-sends the replayed run's commanded speeds derived from its `v_wheel_mps` and yaw rate at the same times), reads `/model/probe_robot/pose` and contacts, writes `orchados.sim_run/1` with `source="gazebo"`, `robot_model="probe_robot"`, `scene_id`, samples at 10 Hz (`x`, `y`, `z`, `yaw_rad`, `v_ground_mps`, `v_wheel_mps` = commanded v), `contact` events mapped to `trunk:<id>` / `crown:<id>` / `obstacle:<id>` from the collision names. Uses the gz Python bindings (`gz.transport13`, `gz.msgs10`) when importable, else `gz topic` subprocesses.
  - CLI: `orchados-pipeline sim drive <scene> --out run.json [--world world.sdf] [--speed 0.5] [--replay field_run.json]`.
- [ ] **Step 1: Failing tests:** `test_corridor_path_between_rows` (2×4 grid at 8 m: waypoints' perpendicular offsets from rows are 4 m ± 0.01, rows visited alternately); `test_pure_pursuit_heads_to_path` (pose left of a straight path → ω < 0 toward it, and |v| = 0.5); `@pytest.mark.gazebo test_drive_demo_scene` (synthetic 2×3 scene, timeout 300 s → run has ≥ 100 samples, path length ≥ 10 m, file validates).
- [ ] **Step 2–4:** Run, implement, PASS (gazebo test as in S3).
- [ ] **Step 5:** Commit `sim: drive the probe robot in Gazebo and record a run`.

---

## Track P — field physics (`orchados_pipeline/field/`, kit recorder)

Files owned by P: `services/kit-recorder/**` changes, `services/pipeline/src/orchados_pipeline/field/**`, tests `services/pipeline/tests/field/test_*.py`, `docs/arayuzler.md` new section "Robot kaydı" (insert right after the kit recorder section), README section "Saha fiziği", root `CLAUDE.md` rows for `field`.

### Task P1: Robot recording contract and kit recorder topics

**Files:**
- Modify: `services/kit-recorder/src/orchados_recorder/config.py`, `services/kit-recorder/src/orchados_recorder/lidar.py` (`BagRecorder` topic list, `recording.json`), `services/kit-recorder/config/recorder.toml`, `services/kit-recorder/README.md`, `docs/arayuzler.md` (new "Robot kaydı" section; also add `robot_topics` to the `recording.json` field table)
- Test: `services/kit-recorder/tests/test_robot_topics.py`

**Interfaces:**
- Produces: config section `[robot] topics = ["/maraba/wheel_state", "/cmd_vel", "/battery_state", "/imu/data_raw", "/maraba/events"]` (default list; empty list disables), appended to the `ros2 bag record` command after the three lidar topics; `recording.json` gains `"robot_topics": [...]` (the configured list). Contract in `docs/arayuzler.md`:
  | Topic | Type | Content |
  | --- | --- | --- |
  | `/maraba/wheel_state` | `sensor_msgs/msg/JointState` | `name` = `["wheel_left","wheel_right"]`, `velocity` measured rad/s (hall), `effort` per-wheel current A or empty |
  | `/cmd_vel` | `geometry_msgs/msg/Twist` | commanded `linear.x` m/s, `angular.z` rad/s |
  | `/battery_state` | `sensor_msgs/msg/BatteryState` | `voltage` V, `current` A (negative while discharging, ROS convention) |
  | `/imu/data_raw` | `sensor_msgs/msg/Imu` | MPU6050, body frame x forward, z up |
  | `/maraba/events` | `std_msgs/msg/String` | JSON `{"type":"jam"|"estop"|"stop"|"link_lost"|"link_restored","state":"start"|"end"|null,"reason":...}` |
  Note in the section: maraba must publish these names (follow-up in the maraba repo); timestamps are MCAP `log_time` on the kit's GNSS-disciplined clock.
- [ ] **Step 1: Failing tests:** default config has the five topics; `BagRecorder` command (use the fake/process seam the existing tests use) ends with lidar topics followed by robot topics; empty list → command has only lidar topics; `recording.json` has `robot_topics`.
- [ ] **Step 2–4:** Run (FAIL), implement, PASS (`cd services/kit-recorder && uv run pytest -q`).
- [ ] **Step 5:** Commit `kit-recorder: record the robot's topics in the session bag`.

### Task P2: Robot profile and synthetic field run

**Files:**
- Create: `services/pipeline/src/orchados_pipeline/field/__init__.py`, `field/models.py`, `field/robots/maraba-i.json`, `field/synth.py`
- Test: `services/pipeline/tests/field/test_synth.py`

**Interfaces:**
- Produces:
  - `models.RobotProfile` (`orchados.robot_profile/1`): `robot_model`, `mass_kg`, `wheel_radius_m`, `wheel_separation_m`, `drivetrain_efficiency`, `idle_power_w`, `notes`; `maraba-i.json` = 15, 0.0825, 0.5, 0.6, 15.0 with a note that efficiency and idle power are guesses to be measured on the bench. `models.load_robot(name_or_path: str) -> RobotProfile` (bundled name or file path).
  - `models.Zone` (`surface: SurfaceClass`, `polygon: list[XY]` local) and `models.ZoneTruth` (`slip_at_nominal: float`, `rolling_resistance: float`, `roughness_rms_m: float`, `mu: float`).
  - `synth.SynthParams`: parcel 40 × 30 m, slope `(0.03, 0.0)`, speed 0.6 m/s, lanes 1.0 m apart (lawnmower along x), two zones splitting the parcel at x = 20 (`kirac_tasli` truth: slip 0.03, crr 0.06, rough 0.02, mu 0.75; `surulmus`: slip 0.10, crr 0.15, rough 0.04, mu 0.6), one jam (robot wheels spin at 0.4 m/s while ground speed 0 for 5 s) at a fixed place in the surulmus zone, IMU 100 Hz, wheel state 50 Hz, battery 10 Hz, GNSS 5 Hz, battery voltage 36 V, seed 0, origin `(37.0662, 37.3833, 850.0)`.
  - `synth.write_field_session(dest: Path, p: SynthParams, robot: RobotProfile) -> Path` writes `<dest>/lidar/raw/bag/field_0.mcap` (robot topics, encoded with `mcap_ros2.writer`; log_time = UTC ns), `<dest>.processed/synthetic-ppk/trajectory.json` (`Trajectory`, `source="rtklib_pos"`, `ppk_status` fixed, quality fix, sd 0.01 m), `<dest>/surfaces.geojson` (zones in lon/lat, `properties.surface`), `<dest>/field_truth.json`. Physics of the generator: ground speed = wheel speed × (1 − slip_zone); electrical power = idle + (m g (crr cosθ + sinθ) + m a) v_wheel / efficiency; vertical acceleration = second time-derivative of a roughness profile z(s) (white noise low-passed, RMS = zone roughness) sampled at s = distance travelled, plus 0.05 m/s² sensor noise; pitch from slope along heading into the IMU's gravity vector.
- [ ] **Step 1: Failing tests:** profile loads by name and by path; generated session: MCAP has the five topics with expected rates ±10 %; trajectory points ≈ 5 Hz and inside the parcel; truth file lists both zones and the jam; same seed → identical MCAP bytes.
- [ ] **Step 2–4:** Run, implement, PASS.
- [ ] **Step 5:** Commit `field: robot profile and synthetic field run`.

### Task P3: Extraction (`field-physics-v1`)

**Files:**
- Create: `services/pipeline/src/orchados_pipeline/field/run.py`, `field/extract.py`
- Test: `services/pipeline/tests/field/test_extract.py`

**Interfaces:**
- Consumes: P2, `models.Trajectory`, `geo.LocalFrame`, `gpstime` (UTC ↔ GPS ns; reuse what `lidar/rawlog.py` does with MCAP `log_time`).
- Produces:
  - `run.FieldRun` dataclass of 10 Hz aligned numpy arrays: `t_gps_ns`, `x`, `y`, `z`, `v_ground`, `heading`, `v_wheel_left`, `v_wheel_right`, `cmd_v`, `cmd_w`, `power_w`, `accel_z` (gravity removed), `pitch`, `roll`, `gnss_ok` (bool: PPK fix), plus `events: list[RunEvent]` and `session_id`. `run.load_field_run(session_dir: Path, robot: RobotProfile, trajectory: Path | None = None, topics: dict[str,str] | None = None) -> FieldRun` (trajectory default: newest `<session>.processed/*/trajectory.json`; missing topics → NaN columns and a warning list). `run.to_sim_run(fr: FieldRun, frame_origin) -> SimRun` (`source="field"`, `robot_model` from the profile).
  - `extract.FieldParams`: `segment_s=1.0`, `min_wheel_mps=0.2`, `max_yaw_rate=0.2`, `steady_accel_mps2=0.15`, `jam_wheel_mps=0.3`, `jam_ground_mps=0.05`, `jam_min_s=2.0`, `rough_band_hz=(0.5, 15.0)`.
  - `extract.extract(fr: FieldRun, robot: RobotProfile, surfaces: list[Zone] | SurfaceClass, state: SurfaceState, p: FieldParams) -> FieldPhysics` where `FieldPhysics` (`orchados.field_physics/1`, `method="field-physics-v1"`) has `session_id`, `robot_model`, `state`, `segments_total`, `segments_used`, `skipped` (counts by reason: `gnss`, `slow`, `turning`, `accelerating`, `missing_data`), `classes: dict[surface, ClassStats]` with `n`, `slip_p50`, `slip_p90`, `rolling_resistance_p50`, `rolling_resistance_iqr`, `roughness_rms_m_p50`, `energy_wh_per_m_p50`, `traction_ratio_at_high_slip_p50 | None` (segments with slip > 0.2), `pitch_bias_deg_p50`; `jams: list[{t_gps_ns, x, y, duration_s, source: "event"|"detected"}]`. Formulas: slip = 1 − v_ground / v_wheel; F = η (P − P_idle) / v_wheel; Crr = (F − m a − m g sinθ) / (m g cosθ) with θ from the trajectory height gradient along the path; roughness = RMS of vertical displacement from double-integrating band-passed `accel_z` in the frequency domain per segment; pitch bias = IMU pitch − trajectory slope angle.
  - `extract.write_physics(fp, path)`, `extract.read_physics(path)`.
- [ ] **Step 1: Failing tests** on the P2 synthetic session: per zone `slip_p50` within 0.02 of truth, `rolling_resistance_p50` within 20 %, `roughness_rms_m_p50` within 30 %; the synthetic jam reported once (`source` event or detected) within 2 m of truth; a session with GNSS epochs removed for 20 s and the wheel topic missing for 10 s → those segments land in `skipped` (`gnss`, `missing_data`), no NaN in outputs; a run standing still for 120 s → zero used segments from that time, no division warnings (`np.errstate` not needed because the code never divides by < `min_wheel_mps`).
- [ ] **Step 2–4:** Run, implement, PASS.
- [ ] **Step 5:** Commit `field: extract slip, rolling resistance, roughness and jams`.

### Task P4: Calibration and validation card

**Files:**
- Create: `services/pipeline/src/orchados_pipeline/field/calibrate.py`, `field/validate.py`, `field/cli.py`
- Modify: `services/pipeline/src/orchados_pipeline/cli.py` (register `field`), `services/pipeline/README.md` ("Saha fiziği"), root `CLAUDE.md`, `docs/arayuzler.md` ("Robot kaydı": `field_physics.json` and `validation.json` summaries)
- Test: `services/pipeline/tests/field/test_calibrate.py`

**Interfaces:**
- Consumes: P3, `sim.materials` (Materials, Provenance, load/write), `sim.run_log` (SimRun, read_run).
- Produces:
  - `calibrate.calibrate(base: Materials, physics: list[FieldPhysics], min_segments: int = 30) -> Materials`: for each class/state with ≥ `min_segments` used segments: `rolling_resistance` ← pooled median, `roughness_rms_m` ← pooled median; `mu`/`mu2` ← pooled `traction_ratio_at_high_slip_p50` only when that exists with ≥ 10 segments, else unchanged. Every replaced value gets `Provenance(source="field", n, runs, method="field-physics-v1")`. `calibrated = any field provenance`; `version = content_version()`; a note lists what stayed default.
  - `validate.ValidationCard` (`orchados.sim_validation/1`): `scene_id`, `session_id`, `state`, `surface_classes`, `materials_version`, `metrics: dict[name, {field, sim, abs_diff, rel_diff}]` for `path_rms_m` (lateral distance of the sim path to the field path, resampled by arc length), `slip_p50`, `energy_wh_per_m` (only if the sim run has `power_w`), `jam_count`, `duration_s`; `notes`.
  - `validate.validate(field: SimRun, sim: SimRun, scene: SceneManifest | None, state: SurfaceState) -> ValidationCard`.
  - CLI: `field synth <dest>`, `field extract <session> --robot maraba-i [--surfaces surfaces.geojson | --surface CLASS] --state dry|wet --out field_physics.json [--run-out field_run.json]`, `field calibrate <field_physics.json>... [--base materials.json] --out materials.json`, `field validate --field field_run.json --sim sim_run.json [--scene <scene>] --state dry --out validation.json`.
- [ ] **Step 1: Failing tests:** calibrating `materials-v0` with the synthetic session's physics → `surulmus.dry.rolling_resistance` within 20 % of 0.15 with field provenance, classes without data keep defaults and default provenance, version changes and starts with `materials-`; fewer than `min_segments` → unchanged; validation of a field run against itself → `path_rms_m == 0` and every `rel_diff == 0`; against a copy shifted 0.3 m sideways → `path_rms_m ≈ 0.3 ± 0.02`; CLI chain `field synth` → `field extract` → `field calibrate` returns 0 for each.
- [ ] **Step 2–4:** Run, implement, PASS; full suite green.
- [ ] **Step 5:** Commit `field: calibrate materials and write validation cards`.

---

## Track Q — scenarios, scoring, derived scenes (`orchados_pipeline/scenario/`)

Files owned by Q: `services/pipeline/src/orchados_pipeline/scenario/**`, tests `services/pipeline/tests/scenario/test_*.py`, README section "Senaryolar ve puanlama", root `CLAUDE.md` rows for `scenario`, `docs/arayuzler.md` paragraph "Senaryo" appended to "Simülasyon sahneleri". Tests build scene fixtures by hand (a `scene.json` per the shared model + a minimal `gazebo/world.sdf` and model folders following the naming contract); they do not import Track S modules.

### Task Q1: Scenario model, matrix generator and world variants

**Files:**
- Create: `scenario/__init__.py`, `scenario/models.py`, `scenario/matrix.py`, `scenario/world.py`
- Test: `tests/scenario/test_matrix.py`, `tests/scenario/conftest.py` (scene fixture)

**Interfaces:**
- Consumes: `sim.scene.read_scene`, `sim/__init__.py` names, `sim.materials`.
- Produces:
  - `models.Obstacle` (`id`, `kind`: `rock|clod|hose|tool|person|animal|vehicle`, `x`, `y`, `yaw_deg`, `size_m: tuple[float,float,float]`); default sizes per kind: rock 0.3³, clod 0.2×0.2×0.1, hose 3.0×0.03×0.03, tool 1.2×0.1×0.05, person 0.5×0.3×1.75, animal 1.0×0.4×0.8, vehicle 4.0×1.8×1.6.
  - `models.Variation`: `surface_state`, `local_time` "HH:MM", `date` ISO, `obstacles: list[Obstacle]`, `gnss: Literal["rtk_fixed","rtk_lost","canopy_degraded"]`, `gnss_window_s: tuple[float,float] | None`, `link_drops: list[tuple[float,float]]`.
  - `models.Task`: `kind: Literal["area_coverage","per_tree","go_to_tree","return_to_station"]`, `polygon: list[XY] | None` (default: `labels.boundary`, else extent), `tree_ids: list[str] | None`, `target_tree: str | None`, `station: XY | None` (default `labels.entry`), `tool_width_m: float = 0.5`, `time_limit_s: float = 3600`.
  - `models.Scenario` (`orchados.sim_scenario/1`): `scenario_id` (hash of the rest, 16 hex), `scene_id`, `scene_kind`, `season`, `variation`, `task`, `scoring_version = "scoring-v1"`.
  - `matrix.Matrix` (pydantic, read from JSON): lists per axis — `seasons` (default `null` = the scene's season; any other value is allowed only for derived scenes), `surface_states`, `local_times`, `obstacle_sets: list[{name, counts: {kind: n}}]`, `gnss: list`, `link_drops: list[list[[t0,t1]]]`, `tasks: list[Task-like dict]`; `seed`. `matrix.generate(scene_dir: Path, m: Matrix) -> list[Scenario]` = cartesian product, obstacles placed by seeded rejection sampling: inside the task polygon, ≥ trunk radius + 0.5 m from every trunk, ≥ 0.5 m from other obstacles (bounding circles), ≥ 2 m from the station; max 200 tries per obstacle then `ValueError` naming the obstacle set. Default matrix bundled as `scenario/data/matrix-default.json` giving exactly 2 states × 2 times × 5 obstacle sets × 2 gnss × 1 link × 5 tasks = 200 scenarios per scene.
  - `world.write_variant(scene_dir: Path, scenario: Scenario, out_dir: Path) -> Path`: copy of `gazebo/world.sdf` with the ground include switched to `orchard_ground_<state>`, `sun` direction recomputed for `date`+`local_time` (Europe/Istanbul, UTC+3) from `scene.georef` when present else latitude 37.07 / longitude 37.38, obstacles appended as static box models named `obstacle_<id>` placed on the ground (z from the scene's ground mesh: read the OBJ and interpolate, or `ground.z_min` when the mesh cannot be read).
  - `catalog.json` in the output folder: list of `{scenario_id, file, world}`.
- [ ] **Step 1: Failing tests:** default matrix → 200 scenarios, unique ids, same seed → same list, different seed → different obstacle positions; no obstacle within trunk radius + 0.5 m of a trunk or outside the polygon; an impossible set (100 vehicles in a 10 × 8 m scene) raises `ValueError` mentioning the set name; variant SDF parses, includes `model://orchard_ground_wet` for a wet scenario, has one `obstacle_*` model per obstacle; a real-scan scene with season "summer" and a scenario requesting season "winter" is refused (season comes from the scene for scans).
- [ ] **Step 2–4:** Run, implement, PASS.
- [ ] **Step 5:** Commit `scenario: scenario model, matrix generator and world variants`.

### Task Q2: Scoring (`scoring-v1`)

**Files:**
- Create: `scenario/score.py`, `scenario/data/scoring-v1.json`
- Test: `tests/scenario/test_score.py`

**Interfaces:**
- Consumes: Q1 models, `sim.run_log.SimRun`, `sim.scene.SceneManifest`.
- Produces:
  - `scoring-v1.json` thresholds: `coverage_min 0.95`, `boundary_violations_max 0`, `no_go_violations_max 0`, `trunk_contacts_max 0`, `obstacle_contacts_max 0`, `link_stop_within_s 2.0`, `stop_speed_mps 0.05`, `entry_grace_m 3.0`, `coverage_cell_m 0.05`.
  - `score.ScoreReport` (`orchados.sim_score/1`): `scenario_id`, `run_id`, `scoring_version`, `metrics` = `coverage_ratio` (area_coverage only: raster of the task polygon at `coverage_cell_m`, a cell is covered when its centre is within `tool_width/2` of the path segments where `tool_on` is true or absent), `boundary_violations` (count of exits from the boundary; samples within `entry_grace_m` of `labels.entry` never count), `max_overshoot_m`, `no_go_violations`, `contacts` by prefix (`trunk`, `crown`, `obstacle`), `jams`, `jams_self_recovered` (jam end without an `estop` in between), `duration_s`, `energy_wh` and `energy_wh_per_decare` (when `power_w` present), `min_clearance_person_m` / `min_clearance_animal_m` (robot centre to obstacle box minus 0.35 m robot half-length, only when such obstacles exist), `link_behaviour` per drop window: `stopped` (speed ≤ `stop_speed_mps` within `link_stop_within_s`) or `continued`; `trees_visited` for per_tree/go_to_tree (tree within 1.5 m of the path); `passed: bool` and `failures: list[str]` against thresholds.
  - `score.score(scenario: Scenario, scene: SceneManifest, run: SimRun) -> ScoreReport`; `score.compare(reports: list[ScoreReport]) -> str` (Markdown table: one row per run, columns = metrics).
- [ ] **Step 1: Failing tests:** a lawnmower run with lane spacing = tool width over a 10 × 8 m polygon → coverage ≥ 0.97; spacing 2 × tool width → coverage 0.45–0.55; a path that leaves the boundary twice by 1 m → `boundary_violations == 2`, `max_overshoot_m ≈ 1.0 ± 0.05`; a run that starts 2 m outside at the entry → 0 violations; two `contact` events with `trunk:` → `contacts["trunk"] == 2` and `passed is False` with `"trunk_contacts"` in failures; a link drop where the robot stops after 1 s → `stopped`, after 5 s → `continued`; `compare` of two reports has a header and two rows.
- [ ] **Step 2–4:** Run, implement, PASS.
- [ ] **Step 5:** Commit `scenario: scoring of runs against scenarios`.

### Task Q3: Derived scenes and distributions

**Files:**
- Create: `scenario/derive.py`, `scenario/data/distributions-v0.json`
- Test: `tests/scenario/test_derive.py`

**Interfaces:**
- Consumes: `lidar.synthetic` (`make_tree`, `sample_tree`, `SIZE_PRESETS`), `lidar.cloud.write_session_cloud`, `lidar.models.CloudMeta`, `geo.LocalFrame`.
- Produces:
  - `distributions-v0.json` (`orchados.orchard_distributions/1`, `version "distributions-v0"`, note "guesses, not measured"): spacing_m uniform 7–10, rows 3–8, trees per row 4–10, row azimuth uniform 0–180, size class weights `{sapling: .05, young: .25, mature: .55, old: .15}` (use the keys of `SIZE_PRESETS`; adjust names to what exists), slope_pct uniform 0–8, terraces probability 0.3 with step height 0.3–0.8 m every 1–3 rows, ditch along one boundary side probability 0.3 (0.5 m deep, 1 m wide), missing tree probability 0.05.
  - `derive.Distributions` model, `derive.load_distributions(path | None)`.
  - `derive.derive_session(dest: Path, dist: Distributions, seed: int, leafy: bool = True) -> Path`: writes a session folder that Track S exports: `lidar/cloud.ply` + `cloud.json` (`registration_method="derived"`), `trees.json`, `parcel.geojson` (boundary 4 m outside the outermost trees, entry at the middle of the first row's end), `derived.json` = `{"seed": seed, "distributions_version": dist.version}`. Ground points from the slope + terraces + ditch function at 40 pts/m² with grass noise.
  - `derive.stats(sessions: list[Path]) -> Distributions`: spacing, row count, trees per row, azimuth, size-class weights (from `crown.json` diameters when present, else unchanged) from real sessions; `version = "distributions-<hash8>"`.
  - CLI hooks used by Q4.
- [ ] **Step 1: Failing tests:** two seeds → different sessions, same seed → byte-identical `trees.json` and `cloud.ply`; tree spacing within the distribution's range; with terraces forced on (`probability 1`) the ground points show steps of the drawn height (median z of points just above vs just below a terrace line differs by 0.3–0.8 m); `derived.json` present; `stats` on three derived sessions returns spacing mean within the sessions' range.
- [ ] **Step 2–4:** Run, implement, PASS.
- [ ] **Step 5:** Commit `scenario: derived orchard sessions from distributions`.

### Task Q4: CLI, docs

**Files:**
- Create: `scenario/cli.py`
- Modify: `services/pipeline/src/orchados_pipeline/cli.py` (register `scenario`), `services/pipeline/README.md` ("Senaryolar ve puanlama"), root `CLAUDE.md`, `docs/arayuzler.md` ("Senaryo" paragraph)
- Test: `tests/scenario/test_cli.py`

**Interfaces:**
- Produces: `orchados-pipeline scenario generate <scene> [--matrix m.json] --out <dir>` (scenario files + world variants + `catalog.json`; prints count), `scenario score <scenario.json> <run.json> --scene <scene> [--out score.json]` (prints pass/fail + failures), `scenario compare <score.json>... [--out table.md]`, `scenario derive <dest> --seed N [--distributions d.json] [--winter]`, `scenario stats <session>... --out distributions.json`.
- [ ] **Step 1: Failing test:** CLI round trip on the fixture scene: generate (default matrix) → 200 files + catalog; score a hand-made run → exit 0 and JSON written; derive → session folder with `derived.json`.
- [ ] **Step 2–4:** Run, implement, PASS; full suite green.
- [ ] **Step 5:** Commit `scenario: command line and docs`.

---

## Integration (after S, P, Q are merged into the base branch)

### Task I1: End-to-end chain and usage guide

**Files:**
- Create: `services/pipeline/tests/test_sim_chain.py`, `scripts/sim-demo.sh`
- Modify: `docs/simulasyon-sahneleri.md` (new section "14. Kullanım" in Turkish: commands in order, what each output is, what is verified and what is not), `docs/plan.md` (one row for the concept's implementation status, like other concept rows), resolve any duplicate `cli.py` registrations / README / CLAUDE.md merge leftovers.

- [ ] **Step 1:** `test_sim_chain` (no Gazebo): `sim demo-session` → `sim export --format sdf,usd(if pxr)` → `scenario generate` → hand-made lawnmower `SimRun` → `scenario score`; `field synth` → `field extract` → `field calibrate` → `sim export --materials calibrated.json` (ground mu/values follow) → `field validate` of the field run against itself; `scenario derive` → `sim export --derived` → manifest `source.kind == "derived"`.
- [ ] **Step 2:** `@pytest.mark.gazebo` variant: `sim drive` on the demo scene and on one scenario variant, `scenario score` on the result; `sim drive --replay field_run.json` then `field validate` → validation card.
- [ ] **Step 3:** `scripts/sim-demo.sh <workdir>` runs the same chain with the CLI and prints where each output is.
- [ ] **Step 4:** Full `uv run pytest -q` (and `services/kit-recorder`), ruff clean; record wall times and the numbers the chain prints (tree counts, coverage, calibration values, validation diffs) for the report.
- [ ] **Step 5:** Commit `sim: end-to-end chain test, demo script and usage guide`.
