# orchados-sim: runtime image for simulation packages

A simulation package (`orchados-pipeline sim package`, contract in `docs/arayuzler.md`
"Simülasyon paketi") holds one orchard scene, its ground truth and its scenarios. This
image runs them on any Linux machine with Docker: ROS 2 Jazzy, Gazebo Harmonic
(`ros-jazzy-ros-gz`, the vendor packages ROS 2 Jazzy pairs with Harmonic, gz Python
bindings included), the pipeline's scene, scenario and scoring command line
(`orchados-pipeline`, extra `sim`, no dev dependencies) and `orchados_sim`, the ROS 2
package that puts a buyer's own robot in a scene (`services/sim-ros/orchados_sim`).

## Build

The build context is a staged folder, not the repository. The same folder is a package's
`tools/`, so a buyer builds the identical image from a package without our repository.

```bash
deploy/sim/stage.sh build/sim-context            # Dockerfile, entrypoint.sh, README.md,
                                                 # pipeline wheel, requirements.txt,
                                                 # orchados_sim/ (ROS 2 package)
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
With `orchados_sim` built in (6 December 2026, an 8-core workstation, legacy builder,
narrowed `ROS_GZ_PACKAGES`): image 4.53 GB, the `orchados_sim` layer builds in 2 s;
`example --max-run 60` on a small derived package (13 trees) took 89 s wall: Gazebo start
and spawn, 60 s of run time (601 samples, 23.8 m), bag conversion and score.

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
| `robot ROBOT [SCENARIO] [--max-run S] [-- launch args]` | Your own robot (a URDF, xacro or SDF file inside the container, e.g. mounted at `/robot`) through one scenario with `orchados_sim`'s `scene.launch.py`; bag and `/out/run-<id>.json`, then `score`. `--max-run` cuts the run (default 300 run seconds, 0 = the task's time limit); launch arguments after `--` (`robot_name:=`, `cmd_vel_topic:=`, `bridge:=`, `robot_args:=` ...) |
| `example [SCENARIO] [--max-run S] [-- launch args]` | The same with the example robot `orchard_scout` and its controller (`example.launch.py`), which drive on the contract topics only |
| `shell` | bash with ROS 2, `orchados_sim` and the robot workspace sourced |
| anything else | Run as a command: `orchados-pipeline ...`, `gz sim ...`, `ros2 ...` |

SCENARIO is a scenario id, a name, a catalog index (`list`) or empty for the quickstart
scenario. Gazebo writes its logs under `HOME=/tmp/home` inside the container; nothing is
written to `/pkg`.

With the default 300 s cap the drive ends long before the corridors are covered, so the
score's coverage check fails; that is the cap, not the robot (`--timeout 3600` for a full
run of the demo parcel). The run is still a complete `orchados.sim_run/1` and the other
metrics (boundary exits, contacts, link behaviour) are meaningful.

## Your own robot

`orchados_sim` is built into `/opt/orchados/sim_ws` and sourced by the entry point. Its
contract (spawn pose, ground truth from Gazebo, the condition topics `/orchados/gnss/fix`,
`/orchados/gnss/pose`, `/orchados/link`, `/orchados/events`, the stop-on-link-loss rule,
the bag and its conversion with `sim run-from-bag`) is in the package's README
(`orchados_sim/README.md` in this folder) and in `docs/arayuzler.md` "Simülasyon: kendi
robotun".

```bash
# the example robot and controller, 60 run seconds of the quickstart scenario
docker run --rm -v "$PWD/pkg":/pkg:ro -v "$PWD/out":/out orchados-sim example --max-run 60
# a robot file of yours, mounted read-only
docker run --rm -v "$PWD/pkg":/pkg:ro -v "$PWD/out":/out -v "$PWD/my_robot":/robot:ro \
    orchados-sim robot /robot/my_robot.urdf.xacro <scenario> --max-run 0 -- \
    robot_name:=my_robot cmd_vel_topic:=/my_robot/cmd_vel bridge:=/robot/bridge.yaml
```

`robot` blocks for the run; your navigation stack (with `use_sim_time:=true`) must run at
the same time and in the same ROS 2 graph. Two ways:

- **Derived image** (recommended): your packages (description with meshes, controllers,
  navigation) in a ROS 2 workspace at `/opt/orchados/robot_ws`; the entry point sources
  it after `orchados_sim`, so `package://` mesh paths resolve. Start your stack and
  `robot` from one wrapper script or launch file (`ros2 launch orchados_sim
  scene.launch.py ...` is the launch file `robot` calls).

  ```dockerfile
  FROM orchados-sim
  COPY robot_ws/src /opt/orchados/robot_ws/src
  RUN . /opt/ros/jazzy/setup.sh && cd /opt/orchados/robot_ws \
      && colcon build --merge-install --install-base install
  ```

- **Stack outside the container:** `--network host` (and the same `ROS_DOMAIN_ID`) puts
  the container's topics in the host's ROS 2 graph. `robot` and `example` set
  `GZ_IP=127.0.0.1` unless it is set, so Gazebo transport stays in the container.

The run ends at the task's time limit, at `--max-run`, or when the robot publishes
`task_complete` on `/orchados/robot/events`. Each run writes a new bag folder
`/out/bag-<id>-<UTC time>` (with the run world next to it) and replaces
`/out/run-<id>.json` and `/out/score-<id>.json`.

## CI

`.github/workflows/ci-sim-image.yml` builds the image and runs a smoke test when
`deploy/sim/`, the sim, scenario or field code, or the pipeline's lock file changes:
a small synthetic package is built on the runner, then inside the image `verify`, `list`,
`gz sim --versions`, a 60 s `drive` and `score`, and a 60 s `example` (the example robot
through `orchados_sim`, converted and scored). `orchados_sim`'s own tests run in
`ci-sim-ros.yml`.
