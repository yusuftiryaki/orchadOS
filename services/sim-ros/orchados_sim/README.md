# orchados_sim: your own robot in an orchadOS orchard scene

`orchados_sim` is a ROS 2 Jazzy package (ament_python) for Gazebo Harmonic. You bring a
robot description (URDF, xacro or SDF, with Gazebo plugins or `gz_ros2_control`) and your
own navigation stack; one launch command then:

1. opens an orchadOS scene, or one of its scenario worlds, in Gazebo;
2. spawns your robot at the parcel's entry point, on the ground, facing into the parcel;
3. records ground truth from the simulator (the model's world pose and its contacts with
   trees and obstacles), never from your odometry;
4. delivers the scenario's conditions to your stack as topics: a degraded GNSS fix
   (`gnss-sim-v1`), the state of the LTE link and an event stream;
5. stops at the task's time limit (or when your robot reports `task_complete`) and leaves
   an MCAP bag that `orchados-pipeline sim run-from-bag` turns into a run file
   (`orchados.sim_run/1`) and `orchados-pipeline scenario score` grades.

Nothing in this package imports the orchadOS pipeline; it needs ROS 2 Jazzy,
`ros-jazzy-ros-gz` (Gazebo Harmonic) and numpy.

## 1. Install

On Ubuntu 24.04 with ROS 2 Jazzy:

```bash
sudo apt install ros-jazzy-ros-base ros-jazzy-ros-gz ros-jazzy-xacro \
    ros-jazzy-robot-state-publisher ros-jazzy-rosbag2-storage-mcap python3-colcon-common-extensions
mkdir -p ~/orchados_ws/src && cp -r orchados_sim ~/orchados_ws/src/
cd ~/orchados_ws && source /opt/ros/jazzy/setup.bash && colcon build
source install/setup.bash
```

`ros-jazzy-ros-gz` brings Gazebo Harmonic (Gazebo Sim 8) through ROS's vendor packages;
`gz` is then on `PATH` after sourcing `/opt/ros/jazzy/setup.bash`.

**Or use the orchados-sim image.** A simulation package's `tools/` folder builds a Docker
image (ROS 2 Jazzy, Gazebo Harmonic, the orchadOS scoring tools) with this package
already built; its `robot` command runs `scene.launch.py` on the package's world and
scores the run, and `example` does the same with the example robot (§7):

```bash
docker build -t orchados-sim tools/
docker run --rm -v "$PWD":/pkg:ro -v "$PWD/out":/out -v /path/to/my_robot:/robot:ro \
    orchados-sim robot /robot/my_robot.urdf.xacro <scenario> --max-run 0 -- \
    robot_name:=my_robot cmd_vel_topic:=/my_robot/cmd_vel bridge:=/robot/bridge.yaml
```

Your packages (meshes, controllers, navigation) go into a ROS 2 workspace at
`/opt/orchados/robot_ws` in an image built `FROM orchados-sim`. Details: `tools/README.md`
(in the repository `deploy/sim/README.md`).

## 2. What you receive from orchadOS

- a **scene folder**: `scene.json` (trees, parcel boundary, entry point, row direction,
  in the local `orchard` frame) and `gazebo/` (`world.sdf`, `models/`);
- a **scenario folder** (optional): `scenarios/<id>.json` (task, time limit, conditions)
  and `worlds/<id>/world.sdf` (the scene with the scenario's ground state, sun and
  obstacles).

Positions everywhere are metres in the scene's `orchard` frame: x east, y north, z up;
yaw counter-clockwise from east.

## 3. Run

```bash
ros2 launch orchados_sim scene.launch.py \
    scene:=/data/scene scenario:=/data/scenarios/scenarios/<id>.json \
    robot:=/path/to/my_robot.urdf.xacro robot_name:=my_robot \
    cmd_vel_topic:=/my_robot/cmd_vel bridge:=/path/to/my_robot_bridge.yaml \
    bag:=/data/runs/run1 out:=/data/runs/run1.json
```

Start your own stack (nav, localization, controllers) in another terminal or launch file
with `use_sim_time:=true`. The run starts when the harness receives the first ground-truth
pose of your model and the recorder is up; run time `t_s` counts from there, and the
scenario's condition windows are in run time.

| Argument | Default | Meaning |
| --- | --- | --- |
| `scene` | (required) | scene folder |
| `robot` | (required) | `.urdf`, `.xacro` / `.urdf.xacro`, `.sdf` or a model folder with `model.sdf` |
| `scenario` | | scenario file; its world, task time limit and conditions are used |
| `world` | scenario's world, else `<scene>/gazebo/world.sdf` | another world SDF |
| `robot_args` | | xacro arguments, e.g. `'use_lidar:=true'` |
| `robot_name` | `robot` | Gazebo model name (the contact labels use it) |
| `cmd_vel_topic` | `/cmd_vel` | ROS topic of your velocity commands (`Twist` or `TwistStamped`, detected); recorded as the commanded speed |
| `bridge` | | `ros_gz_bridge` YAML for your robot's Gazebo topics (not needed with `gz_ros2_control`) |
| `robot_state_publisher` | `true` | start `robot_state_publisher` for URDF/xacro (`use_sim_time`) |
| `headless` | `true` | `gz sim -s --headless-rendering`; `false` opens the GUI |
| `systems` | `imu` | world systems to add when missing: `imu`, `sensors` (rendering: cameras, GPU LiDAR) |
| `rtf` | (world's, 1.0) | real time factor; `0` runs as fast as possible |
| `max_run_s` | `0` | end earlier than the task's `time_limit_s` (run seconds) |
| `bag` | `./orchados_run_<id>_<time>` | bag folder (must not exist) |
| `out` | | run file to write after the run (needs `orchados-pipeline`, see §6) |
| `record_topics` | | more topics to record, comma separated (e.g. `/clock,/tf`) |
| `spawn_z_offset` | `0.05` | metres above the ground mesh at the entry |
| `pose_timeout_s` | `180` | give up when no ground-truth pose arrives (wall seconds) |

The world the robot runs in is written next to the bag (`<bag>-world/`): the scene's or
scenario's world without orchadOS's `probe_robot`, with a contact sensor on every tree
and obstacle. The scene folder is never changed. `GZ_SIM_RESOURCE_PATH` gets that folder,
the scene's models and every ROS package's `share/` (so `package://` mesh URIs resolve).

Parallel runs on one machine need separate Gazebo partitions: `GZ_PARTITION=run1 ros2
launch ...` (and a separate `ROS_DOMAIN_ID`).

## 4. The topic contract (`orchados.sim_ros/1`)

### Published by the harness, for your stack

| Topic | Type | Content |
| --- | --- | --- |
| `/orchados/info` | `std_msgs/String` (JSON, transient local) | `scene_id`, `scenario_id`, `task` (kind, polygon, target tree, station, time limit), `spawn` {x, y, z, yaw}, `frame` (`orchard`), `origin` {lat, lon, h} of the frame, `entry`, `row_azimuth_deg`, `time_cap_s`. The condition windows are not in it |
| `/orchados/gnss/fix` | `sensor_msgs/NavSatFix` | the degraded position as latitude/longitude (tangent plane at `origin`; if the scene has no georeference, a fixed origin at 37.07 N, 37.38 E); `status.status` 2 (GBAS_FIX) when `fixed`, 0 (FIX) when `float` or `degraded`; diagonal covariance from the quality |
| `/orchados/gnss/pose` | `geometry_msgs/PoseWithCovarianceStamped` | the same position in the `orchard` frame; orientation is not measured (identity, rotation variance 1e6) |
| `/orchados/gnss/quality` | `std_msgs/String` | `fixed`, `float` or `degraded` |
| `/orchados/link` | `std_msgs/Bool` | `true` = LTE link up, `false` inside a scenario's link drop |
| `/orchados/events` | `std_msgs/String` (JSON) | condition events `{"t_s", "type", "data"}`: `link_lost`, `link_restored`, `gnss_degraded` (`data.quality`), `gnss_restored` |

All four GNSS/link topics come at 10 Hz of simulation time, stamped with simulation time.
Without a scenario the fix is ground truth (quality `fixed`) and the link is always up.

`gnss-sim-v1` (estimates, not field measurements): `fixed` = 2 cm white noise per axis;
`float` (inside an `rtk_lost` scenario's window) = a bias wandering at 0.1 m/s, capped at
1.5 m, plus 0.3 m noise; `degraded` (`canopy_degraded`, under a crown) = 0.3 m noise
plus occasional 1 m multipath jumps. The error sequence is seeded by the scenario id.

### Published by your stack (optional)

| Topic | Type | Content |
| --- | --- | --- |
| `/orchados/robot/events` | `std_msgs/String` | JSON `{"type": "stop", "data": {"reason": "link_lost"}}`, or `estop`, `jam` (`data.state` `start`/`end`); `task_complete` ends the run |
| `/orchados/robot/wheel_speed_mps` | `std_msgs/Float64` | mean wheel speed × wheel radius; recorded as `v_wheel_mps` when present at every step |
| `/orchados/robot/power_w` | `std_msgs/Float64` | electrical power drawn; gives the energy metrics |

### What is scored and how your robot should behave

- **Link drop:** your robot must stop by itself within 2 s of the drop's start and stay
  stopped (true speed ≤ 0.05 m/s) until the link is back; scoring checks it
  (`link_behaviour`, a failure reason). The harness does not stop the robot for you.
- **RTK loss:** whether to stop or carry on is up to your robot; `gnss_behaviour` is
  reported but not a failure reason.
- Contacts with trunks and obstacles (from the simulator), parcel boundary and no-go
  zones (true position), coverage, trees visited, time limit: see the scenario's
  `scoring_version` (`scoring-v1`).

### Recorded by the harness

| Topic | Content |
| --- | --- |
| `/orchados/truth/pose` | `geometry_msgs/PoseStamped`: the model's world pose from Gazebo's PosePublisher (added to your model at run time through `/world/orchard/entity/system/add`; your files are not changed) |
| `/orchados/truth/contacts` | `ros_gz_interfaces/Contacts` from the tree and obstacle contact sensors (not recorded: up to 1 kHz) |
| `/orchados/harness/meta` | JSON, transient local; again at the end with `end` (`time_limit_s`, `max_run_s`, `task_complete`, `no_pose`) |
| `/orchados/harness/sample` | JSON per 10 Hz step: `t_s`, `t_sim`, true `x`, `y`, `z`, `yaw`, your last `cmd_v`, `cmd_w`, optional `wheel_mps`, `power_w`; with a scenario also `est_x`, `est_y`, `gnss_quality`, `link` |
| `/orchados/harness/event` | JSON run events: condition events, `contact` (`data.with`: `trunk:<tree_id>`, `crown:<tree_id>`, `obstacle:<id>`), your `stop`/`estop`/`jam` stamped with run time |

The bag also holds every contract topic and your `cmd_vel_topic`.

## 5. Spawn pose

`labels.entry` of `scene.json` (if missing, the extent's min corner + 1 m); z = the
ground mesh height there + `spawn_z_offset`; yaw along the tree rows
(`labels.row_azimuth_deg`), in the direction that points towards the parcel centre (mean
of the boundary's vertices). The pose is in `/orchados/info` (`spawn`). Your model's origin
should be on the ground contact plane (as usual for URDF with `base_link` or
`base_footprint` at the wheels' contact).

## 6. Run file and score

```bash
orchados-pipeline sim run-from-bag /data/runs/run1 --scene /data/scene \
    --scenario /data/scenarios/scenarios/<id>.json --out run1.json
orchados-pipeline scenario score /data/scenarios/scenarios/<id>.json run1.json \
    --scene /data/scene --out score.json      # exit code 0 passed, 2 failed
```

With `out:=` the launch file runs the first command itself when `orchados-pipeline` is on
`PATH` (or `ORCHADOS_PIPELINE` names the command, e.g. `"uv run --project <pipeline>
orchados-pipeline"`); otherwise it prints it. The converter reads the bag with the `mcap`
Python package and needs no ROS.

## 7. Example robot

`robots/orchard_scout/orchard_scout.urdf.xacro` (0.56 × 0.42 m, 18 kg, Gazebo DiffDrive
on `/scout/cmd_vel`, odometry on `/scout/odom`) and `example_controller`, which plans from
`scene.json` and the scenario file and steers on `/orchados/gnss/pose`, `/orchados/link`,
`/orchados/gnss/quality` and its own wheel odometry only (pure pursuit; holds while the
link is down or GNSS is not `fixed`; reports `stop` events and `task_complete`):

```bash
ros2 launch orchados_sim example.launch.py scene:=/data/scene \
    scenario:=/data/scenarios/scenarios/<id>.json bag:=/data/runs/scout out:=/data/runs/scout.json
```

## 8. Tests

```bash
cd ~/orchados_ws && colcon test --packages-select orchados_sim && colcon test-result --verbose
```

`test/test_pure.py` needs only numpy and pytest. `test/test_launch_gazebo.py` runs the
example robot on a tiny scenario in Gazebo (about 30 s) and is skipped when rclpy, `gz` or
the installed package are missing.

## 9. Limits

- Gazebo applies friction only; the scene's rolling resistance and sinkage are
  information in `scene.json`.
- Contacts are reported for collisions of your model with tree trunks, crowns and
  obstacles. Self-contacts and ground contacts are not events.
- The GNSS and link conditions are applied to the contract topics, not to sensors inside
  Gazebo. If your robot has its own Gazebo NavSat sensor, it sees perfect positions; use
  the contract topics instead.
- One robot per run.
