#!/usr/bin/env bash
# Stages the Docker build context of the simulation image (deploy/sim/Dockerfile):
#
#   deploy/sim/stage.sh <out dir>     # new or empty folder
#
# Writes Dockerfile, entrypoint.sh, README.md, the pipeline wheel
# (orchados_pipeline-<version>-py3-none-any.whl), requirements.txt (the pipeline's
# locked dependencies with the "sim" extra, no dev group; uv export --frozen) and
# orchados_sim/ (the ROS 2 package that puts a buyer's own robot in a scene,
# services/sim-ros/orchados_sim). The same folder goes into a simulation package as
# tools/ (sim package --tools <out dir>).
set -euo pipefail
if [ $# -ne 1 ]; then
  echo "usage: $0 <out dir>" >&2
  exit 2
fi
out="$1"
if [ -e "$out" ] && [ -n "$(ls -A "$out" 2>/dev/null)" ]; then
  echo "stage: $out is not empty" >&2
  exit 2
fi
here="$(cd "$(dirname "$0")" && pwd)"
pipeline="$(cd "$here/../../services/pipeline" && pwd)"
mkdir -p "$out"
out="$(cd "$out" && pwd)"
uv build --quiet --wheel --project "$pipeline" --out-dir "$out"
uv export --quiet --frozen --project "$pipeline" --extra sim --no-dev --no-emit-project \
  --no-hashes --format requirements-txt -o "$out/requirements.txt"
cp "$here/Dockerfile" "$here/entrypoint.sh" "$out/"
cp -r "$here/../../services/sim-ros/orchados_sim" "$out/orchados_sim"
find "$out/orchados_sim" \( -name __pycache__ -o -name .pytest_cache \) -prune -exec rm -rf {} +
cp "$here/README.md" "$out/README.md"
rm -f "$out/.gitignore"
echo "staged $(ls "$out" | tr '\n' ' ')-> $out"
