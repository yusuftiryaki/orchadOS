#!/usr/bin/env bash
# Entry point of the orchados-sim image (deploy/sim/README.md).
#
#   help                         this text
#   info                         what the package at $ORCHADOS_PKG holds (manifest summary)
#   verify                       sim package verify: checksums, schema, references
#   list                         the package's scenarios (id, name)
#   drive [SCENARIO] [--timeout S] [-- sim drive options]
#                                drive the probe robot headless through one scenario;
#                                writes $ORCHADOS_OUT/run-<id>.json
#   score [SCENARIO] [RUN]       score a run (default $ORCHADOS_OUT/run-<id>.json);
#                                writes $ORCHADOS_OUT/score-<id>.json
#   quickstart [--timeout S]     verify, drive the package's quickstart scenario, score it
#   robot ROBOT [SCENARIO] [--max-run S] [-- launch args]
#                                your own robot (URDF, xacro or SDF inside the container,
#                                e.g. mounted at /robot) through one scenario with
#                                orchados_sim; your stack runs alongside (shell, or a
#                                derived image); writes the bag and run-<id>.json to
#                                $ORCHADOS_OUT and scores it
#   example [SCENARIO] [--max-run S] [-- launch args]
#                                the same with the example robot orchard_scout and its
#                                controller (no stack of yours needed)
#   shell                        bash with ROS 2, orchados_sim and the robot workspace
#   <anything else>              run as a command, e.g. orchados-pipeline, gz, ros2
#
# SCENARIO: a scenario id, a scenario name, a catalog index (0-based) or empty for the
# package's quickstart scenario (manifest.json "quickstart"). --max-run: run seconds
# before the run is cut (default 300; 0 = the task's time limit).
set -eo pipefail

pkg="${ORCHADOS_PKG:-/pkg}"
out="${ORCHADOS_OUT:-/out}"
ws="${ORCHADOS_ROBOT_WS:-/opt/orchados/robot_ws}"
sim_ws="${ORCHADOS_SIM_WS:-/opt/orchados/sim_ws}"

# ROS 2 and Gazebo (vendor packages put gz on PATH through the setup script).
# shellcheck disable=SC1091
source /opt/ros/jazzy/setup.bash
if [ -f "$sim_ws/install/setup.bash" ]; then
  # orchados_sim: own robot in a scene (services/sim-ros/orchados_sim).
  # shellcheck disable=SC1091
  source "$sim_ws/install/setup.bash"
fi
if [ -f "$ws/install/setup.bash" ]; then
  # The buyer's own robot (docs: deploy/sim/README.md "Own robot slot").
  # shellcheck disable=SC1091
  source "$ws/install/setup.bash"
fi
set -u
mkdir -p "$HOME"

op() { orchados-pipeline "$@"; }
now_ms() { date +%s%3N; }

need_pkg() {
  if [ ! -f "$pkg/manifest.json" ]; then
    echo "no package at $pkg (mount it: -v <package dir>:/pkg:ro)" >&2
    exit 2
  fi
}

resolve() {  # prints: <scenario id> <scenario file>
  op sim package scenario "$pkg" "${1:-}"
}

drive() {
  need_pkg
  local sel="" timeout=300
  if [ $# -gt 0 ] && [ "${1#-}" = "$1" ]; then sel="$1"; shift; fi
  if [ "${1:-}" = "--timeout" ]; then timeout="$2"; shift 2; fi
  [ "${1:-}" = "--" ] && shift
  read -r id file < <(resolve "$sel")
  mkdir -p "$out"
  op sim drive "$pkg/world" --scenario "$file" --out "$out/run-$id.json" \
    --timeout "$timeout" "$@"
}

score() {
  need_pkg
  read -r id file < <(resolve "${1:-}")
  local run="${2:-$out/run-$id.json}"
  set +e
  op scenario score "$file" "$run" --scene "$pkg/world" --out "$out/score-$id.json"
  local rc=$?
  set -e
  if [ $rc -ne 0 ] && [ $rc -ne 2 ]; then exit $rc; fi
  echo "score -> $out/score-$id.json ($([ $rc -eq 0 ] && echo PASS || echo FAIL))"
}

launch_run() {  # <launch file> [SCENARIO] [--max-run S] [-- launch args]
  need_pkg
  local launch="$1" sel="" max_run=300
  shift
  if [ $# -gt 0 ] && [ "${1#-}" = "$1" ]; then sel="$1"; shift; fi
  if [ "${1:-}" = "--max-run" ]; then max_run="$2"; shift 2; fi
  [ "${1:-}" = "--" ] && shift
  read -r id file < <(resolve "$sel")
  mkdir -p "$out"
  local run="$out/run-$id.json" bag
  bag="$out/bag-$id-$(date -u +%Y%m%dT%H%M%SZ)"
  rm -f "$run"
  # Gazebo transport stays inside the container unless the caller says otherwise.
  export GZ_IP="${GZ_IP:-127.0.0.1}"
  ros2 launch orchados_sim "$launch" scene:="$pkg/world" scenario:="$file" \
    bag:="$bag" out:="$run" max_run_s:="$max_run" "$@"
  if [ ! -f "$run" ]; then
    echo "no run file $run (see the launch log above; the bag is $bag)" >&2
    exit 1
  fi
  score "$id" "$run"
}

cmd="${1:-help}"
[ $# -gt 0 ] && shift
case "$cmd" in
  help | -h | --help)
    sed -n '2,28p' "$0" | sed 's/^# \{0,1\}//'
    ;;
  info)
    need_pkg
    op sim package info "$pkg"
    ;;
  verify)
    need_pkg
    op sim package verify "$pkg"
    ;;
  list)
    need_pkg
    op sim package scenario "$pkg" --list
    ;;
  drive) drive "$@" ;;
  robot)
    if [ $# -lt 1 ] || [ ! -e "$1" ]; then
      echo "usage: robot <robot file in the container, e.g. /robot/my_robot.urdf> [SCENARIO]" \
        "[--max-run S] [-- launch args]" >&2
      exit 2
    fi
    robot="$1"
    shift
    sel=()
    if [ $# -gt 0 ] && [ "${1#-}" = "$1" ]; then sel=("$1"); shift; fi
    rest=()
    while [ $# -gt 0 ] && [ "$1" != "--" ]; do rest+=("$1"); shift; done
    [ "${1:-}" = "--" ] && shift
    launch_run scene.launch.py "${sel[@]}" "${rest[@]}" -- robot:="$robot" "$@"
    ;;
  example) launch_run example.launch.py "$@" ;;
  score) score "$@" ;;
  quickstart)
    need_pkg
    timeout=300
    if [ "${1:-}" = "--timeout" ]; then timeout="$2"; shift 2; fi
    t0=$(now_ms)
    op sim package verify "$pkg"
    t1=$(now_ms)
    drive "" --timeout "$timeout"
    t2=$(now_ms)
    score ""
    t3=$(now_ms)
    printf 'quickstart wall times: verify %.1f s, drive %.1f s, score %.1f s\n' \
      "$(( t1 - t0 ))e-3" "$(( t2 - t1 ))e-3" "$(( t3 - t2 ))e-3"
    ;;
  shell) exec bash -l ;;
  *) exec "$cmd" "$@" ;;
esac
