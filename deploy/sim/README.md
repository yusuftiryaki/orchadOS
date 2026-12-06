# orchados-sim: runtime image for simulation packages

A simulation package (`orchados-pipeline sim package`, contract in `docs/arayuzler.md`
"Simülasyon paketi") holds one orchard scene, its ground truth and its scenarios. This
image runs them on any Linux machine with Docker: ROS 2 Jazzy, Gazebo Harmonic
(`ros-jazzy-ros-gz`, the vendor packages ROS 2 Jazzy pairs with Harmonic, gz Python
bindings included) and the pipeline's scene, scenario and scoring command line
(`orchados-pipeline`, extra `sim`, no dev dependencies).

## Build

The build context is a staged folder, not the repository. The same folder is a package's
`tools/`, so a buyer builds the identical image from a package without our repository.

```bash
deploy/sim/stage.sh build/sim-context            # Dockerfile, entrypoint.sh, README.md,
                                                 # pipeline wheel, requirements.txt
docker build -t orchados-sim build/sim-context
# buyer, from an unpacked package:
docker build -t orchados-sim tools/
```

- `requirements.txt` is `uv export --frozen --extra sim --no-dev` of
  `services/pipeline/uv.lock`: the image has the locked versions.
- Behind a TLS-inspecting proxy add `--secret id=extra_ca,src=<ca bundle>` (not needed on
  CI). Images are never pushed to a registry; a buyer builds their own.
- `--build-arg ROS_GZ_PACKAGES="ros-jazzy-ros-gz-sim ros-jazzy-ros-gz-bridge"` leaves out
  `ros_gz_image` and `ros_gz_sim_demos` (RViz): 4.5 GB instead of 6.0 GB.

Measured on a 4-core cloud machine (6 December 2026): a build from scratch 2.5 to 4.5 min
(the apt layer is most of it); from a package's `tools/` with the layers cached 36 s; a
pipeline change rebuilds only the last layers (seconds). Image 5.95 GB uncompressed (apt
layer 2.8 GB, Python environment 0.8 GB with gtsam, OpenCV, SciPy, usd-core; base
`ros:jazzy-ros-base` ~1 GB). `quickstart` on the synthetic demo package (70 trees): verify
1.2 s, drive 301 s wall (296 s simulated, real-time factor ~1), score 1.0 s.

## Run

Mount the package read-only at `/pkg` and a writable folder at `/out`:

```bash
mkdir -p out
docker run --rm -v "$PWD/pkg":/pkg:ro -v "$PWD/out":/out orchados-sim quickstart
```

A zip package is unpacked first (`unzip package.zip`); the folder inside is the package.

| Command | What it does |
| --- | --- |
| `help` | The command list |
| `info` | Manifest summary: scene, parts present and absent, quickstart scenario |
| `verify` | `sim package verify /pkg`: checksums, schema, references, privacy; exit 1 on any problem |
| `list` | Scenarios: index, id, name |
| `drive [SCENARIO] [--timeout S] [-- options]` | Probe robot headless through one scenario (`sim drive --scenario`); `/out/run-<id>.json`. Default timeout 300 s of wall time |
| `score [SCENARIO] [RUN]` | `scenario score` against the package's world; `/out/score-<id>.json`. Prints PASS or FAIL, exits 0 for both |
| `quickstart [--timeout S]` | `verify`, `drive` and `score` of the package's quickstart scenario (dry, no obstacles, RTK fixed, mowing), with wall times |
| `shell` | bash with ROS 2 and the robot workspace sourced |
| anything else | Run as a command: `orchados-pipeline ...`, `gz sim ...`, `ros2 ...` |

SCENARIO is a scenario id, a name, a catalog index (`list`) or empty for the quickstart
scenario. Gazebo writes its logs under `HOME=/tmp/home` inside the container; nothing is
written to `/pkg`.

With the default 300 s cap the drive ends long before the corridors are covered, so the
score's coverage check fails; that is the cap, not the robot (`--timeout 3600` for a full
run of the demo parcel). The run is still a complete `orchados.sim_run/1` and the other
metrics (boundary exits, contacts, link behaviour) are meaningful.

## Own robot slot

The image leaves a ROS 2 workspace at `/opt/orchados/robot_ws`. When
`/opt/orchados/robot_ws/install/setup.bash` exists the entry point sources it before any
command, so a derived image adds a robot without touching this one:

```dockerfile
FROM orchados-sim
COPY robot_ws/src /opt/orchados/robot_ws/src
RUN . /opt/ros/jazzy/setup.sh && cd /opt/orchados/robot_ws \
    && colcon build --merge-install --install-base install
```

The ROS 2 package that spawns a buyer's own robot into a package's world (branch
`claude/sim-kendi-robotun`) is meant to drop in here. Until then a buyer replaces the
`probe_robot` `<include>` in a world (see the package's README) and scores their run with
`score`.

## CI

`.github/workflows/ci-sim-image.yml` builds the image and runs a smoke test when
`deploy/sim/`, the sim, scenario or field code, or the pipeline's lock file changes:
a small synthetic package is built on the runner, then inside the image `verify`, `list`,
`gz sim --versions`, a 60 s `drive` and `score`.
