#!/usr/bin/env bash
# Runs the whole simulation-scene chain on synthetic data with the pipeline's command
# line and prints where each output is and what it measured
# (docs/simulasyon-sahneleri.md §14):
#
#   demo session -> scene (Gazebo SDF, USD with usd-core) -> 200 scenarios
#   synthetic field run (+ scan of its parcel) -> field physics -> calibrated
#   materials -> the run's scene with those materials
#   derived session -> derived scene
#   with Gazebo: drive two scenarios of the demo scene (sim drive --scenario: the
#   scenario's world, its link drop applied, the probe stops while the link is down),
#   score both;
#   replay the field run in its scene -> validation card in the scene
#   buyer package of the demo scene (world, ground truth, scenarios, tools/ = the Docker
#   build context) as package.zip, verified; a package of the derived scene, verified
#
#   scripts/sim-demo.sh <workdir>          # workdir: new or empty folder
#
# Needs uv and the pipeline's environment (cd services/pipeline && uv sync --extra sim).
# Without gz (Gazebo Harmonic) on PATH the drive, score and validation steps are skipped.
# SIM_DEMO_NO_GAZEBO=1 skips them even with gz. SIM_DEMO_DRIVE_S bounds each corridor
# drive in wall seconds (default 300). Every scenario of the default matrix drops the link
# at 120-150 s run time, so a drive of 300 s meets it and its score shows link_behaviour
# "stopped"; the same cap ends the drive long before the corridors are done, so coverage
# fails: that is the demo's time cap, not the robot. SIM_DEMO_NO_TOOLS=1 leaves tools/ out
# of the demo package (no wheel build).
set -euo pipefail

if [ $# -ne 1 ]; then
  echo "usage: $0 <workdir>" >&2
  exit 2
fi
work="$1"
if [ -e "$work" ] && [ -n "$(ls -A "$work" 2>/dev/null)" ]; then
  echo "sim demo: $work is not empty (outputs are never overwritten); choose a new folder" >&2
  exit 2
fi
mkdir -p "$work"
work="$(cd "$work" && pwd)"
here="$(cd "$(dirname "$0")/.." && pwd)"
pipeline="$here/services/pipeline"
drive_s="${SIM_DEMO_DRIVE_S:-300}"
timings="$work/timings.tsv"
: >"$timings"

op() { uv run --quiet --project "$pipeline" orchados-pipeline "$@"; }
py() { uv run --quiet --project "$pipeline" python - "$@"; }

step() {
  local name="$1"
  shift
  echo
  echo "== $name"
  local t0 ms
  t0=$(date +%s%N)
  "$@"
  ms=$((($(date +%s%N) - t0) / 1000000))
  printf '%s\t%d.%d\n' "$name" $((ms / 1000)) $((ms % 1000 / 100)) >>"$timings"
}

if py <<<'import pxr' 2>/dev/null; then formats="sdf,usd"; else formats="sdf"; fi
if [ -z "${SIM_DEMO_NO_GAZEBO:-}" ] && command -v gz >/dev/null 2>&1; then
  have_gz=1
else
  have_gz=0
fi

step "demo session" op sim demo-session "$work/demo" --workers 4
step "demo scene" op sim export "$work/demo" --out "$work/scene" --format "$formats"
step "scenarios" op scenario generate "$work/scene" --out "$work/scenarios"
step "field run" op field synth "$work/field" --width 30 --height 4 --jam 25,2 --scan
step "field physics" op field extract "$work/field" --robot maraba-i --state dry \
  --surfaces "$work/field/surfaces.geojson" --out "$work/field_physics.json" \
  --run-out "$work/field_run.json"
step "calibration" op field calibrate "$work/field_physics.json" --out "$work/materials.json"
step "field scene" op sim export "$work/field" --out "$work/field_scene" \
  --surface surulmus --materials "$work/materials.json"
step "derived session" op scenario derive "$work/derived" --seed 1
step "derived scene" op sim export "$work/derived" --out "$work/derived_scene" --derived

# Two scenarios of the demo scene: dry and clear (the scene's own world, apart from the
# sun), and wet with debris (a variant world). Both have the matrix's link drop.
read -r dry_file wet_file wet_world < <(py "$work/scenarios" <<'EOF'
import json, sys
from pathlib import Path
out = Path(sys.argv[1])
rows = json.loads((out / "catalog.json").read_text())["scenarios"]
def pick(state, oset):
    for r in rows:
        s = json.loads((out / r["file"]).read_text())
        v = s["variation"]
        if (v["surface_state"], v["obstacle_set"], v["gnss"], s["task"]["name"]) == (
            state, oset, "rtk_fixed", "mow"):
            return r
    raise SystemExit(f"no {state}/{oset} mow scenario")
d, w = pick("dry", "clear"), pick("wet", "debris")
print(out / d["file"], out / w["file"], out / w["world"])
EOF
)

if [ "$have_gz" = 1 ]; then
  step "drive demo scene" op sim drive "$work/scene" --scenario "$dry_file" \
    --out "$work/demo_run.json" --timeout "$drive_s"
  step "score demo run" op scenario score "$dry_file" "$work/demo_run.json" \
    --scene "$work/scene" --out "$work/demo_score.json" || true
  # --scenario opens the scenario's world (here $wet_world) and applies its conditions.
  step "drive variant" op sim drive "$work/scene" --scenario "$wet_file" \
    --out "$work/variant_run.json" --timeout "$drive_s"
  step "score variant run" op scenario score "$wet_file" "$work/variant_run.json" \
    --scene "$work/scene" --out "$work/variant_score.json" || true
  step "compare" op scenario compare "$work/demo_score.json" "$work/variant_score.json" \
    --out "$work/compare.md"
  step "replay field run" op sim drive "$work/field_scene" --out "$work/replay_run.json" \
    --replay "$work/field_run.json" --timeout 900
  step "validation" op field validate --field "$work/field_run.json" \
    --sim "$work/replay_run.json" --scene "$work/field_scene" --state dry
else
  echo
  echo "== Gazebo: gz is not on PATH (or SIM_DEMO_NO_GAZEBO is set); skipped: sim drive (demo scene, variant, field replay),"
  echo "   scenario score and compare, field validate. Install Gazebo Harmonic (gz-harmonic)"
  echo "   to run them (docs/simulasyon-sahneleri.md §14)."
fi

stage_tools() {
  "$here/deploy/sim/stage.sh" "$work/tools" >/dev/null
}
tools_arg=()
if [ -z "${SIM_DEMO_NO_TOOLS:-}" ]; then
  step "stage tools" stage_tools
  tools_arg=(--tools "$work/tools")
fi
step "demo package" op sim package "$work/scene" --out "$work/package.zip" \
  --scenarios "$work/scenarios" --session "$work/demo" "${tools_arg[@]}" \
  --change "Demo package of the synthetic demo parcel A"
step "verify package" op sim package verify "$work/package.zip"
step "derived package" op sim package "$work/derived_scene" --out "$work/derived_package" \
  --session "$work/derived"
step "verify derived" op sim package verify "$work/derived_package"

echo
echo "================ summary"
py "$work" "$have_gz" <<'EOF'
import json, sys
from pathlib import Path
w, have_gz = Path(sys.argv[1]), sys.argv[2] == "1"
J = lambda p: json.loads(Path(p).read_text())

def size(p: Path) -> str:
    n = sum(f.stat().st_size for f in p.rglob("*") if f.is_file()) if p.is_dir() else p.stat().st_size
    return f"{n / 1e6:.1f} MB"

s = J(w / "scene/scene.json")
trunks = sum(t["trunk"]["source"] == "cloud" for t in s["trees"])
crowns = sum(t["crown"] is not None for t in s["trees"])
ex = s["extent"]
cells = (round((ex["max_x"] - ex["min_x"]) / s["ground"]["cell_m"]),
         round((ex["max_y"] - ex["min_y"]) / s["ground"]["cell_m"]))
print(f"demo scene      {w / 'scene'}")
print(f"  scene {s['scene_id']}, {s['method']}, formats {','.join(s['formats'])}, "
      f"season {s['season']}, ground state {s['ground']['state']}")
print(f"  trees {len(s['trees'])}, trunks from the cloud {trunks}, crowns {crowns}; "
      f"ground ~{cells[0]} x {cells[1]} cells of {s['ground']['cell_m']} m")
print(f"  row azimuth {s['labels']['row_azimuth_deg']:.2f} deg; sun {s['sun']['time_utc']} "
      f"az {s['sun']['azimuth_deg']:g} el {s['sun']['elevation_deg']:g} (no georef: rounded)")
print(f"  size: scene {size(w / 'scene')}, gazebo {size(w / 'scene/gazebo')}"
      + (f", usd {size(w / 'scene/usd')}" if (w / "scene/usd").exists() else "")
      + f"; demo cloud {size(w / 'demo/lidar/cloud.ply')}")
cat = J(w / "scenarios/catalog.json")
print(f"scenarios       {w / 'scenarios'}: {len(cat['scenarios'])} scenarios and worlds")

truth = {z["zone"]["surface"]: z["truth"] for z in J(w / "field/field_truth.json")["zones"]}
ph = J(w / "field_physics.json")
print(f"field physics   {w / 'field_physics.json'}: segments {ph['segments_used']}/"
      f"{ph['segments_total']}, jams {len(ph['jams'])}")
for c, v in ph["classes"].items():
    t = truth[c]
    print(f"  {c:12s} n {v['n']:4d}  slip {v['slip_p50']:.4f} (truth {t['slip_at_nominal']})  "
          f"Crr {v['rolling_resistance_p50']:.4f} (truth {t['rolling_resistance']})  "
          f"roughness {v['roughness_rms_m_p50']:.4f} m (truth {t['roughness_rms_m']})")
m = J(w / "materials.json")
print(f"materials       {w / 'materials.json'}: {m['version']}, calibrated {m['calibrated']}")
for c in truth:
    d = m["classes"][c]["dry"]
    print(f"  {c}.dry: Crr {d['rolling_resistance']:.4f}, roughness {d['roughness_rms_m']:.4f} m, "
          f"mu {d['mu']} (mu not measured: too few high-slip segments)")
fs = J(w / "field_scene/scene.json")
print(f"field scene     {w / 'field_scene'}: scene {fs['scene_id']}, surface "
      f"{fs['ground']['surface_class']}, materials {fs['materials_version']}, "
      f"validation {fs['validation']}")
ds = J(w / "derived_scene/scene.json")
print(f"derived scene   {w / 'derived_scene'}: {ds['source']['kind']}, seed "
      f"{ds['source']['derived_seed']}, {ds['source']['distributions_version']}, "
      f"trees {len(ds['trees'])}, size {size(w / 'derived_scene')}")

import zipfile
m = J(w / "derived_package/manifest.json")
print(f"derived package {w / 'derived_package'}: {m['package_id']}, "
      f"{sum(f['size'] for f in m['files']) / 1e6:.1f} MB, parts "
      + ", ".join(k for k, v in m["parts"].items() if v["present"]))
with zipfile.ZipFile(w / "package.zip") as z:
    root = z.namelist()[0].split("/")[0]
    m = json.loads(z.read(f"{root}/manifest.json"))
    print(f"demo package    {w / 'package.zip'}: {m['package_id']} v{m['package_version']}, "
          f"zip {size(w / 'package.zip')}, unpacked "
          f"{sum(i.file_size for i in z.infolist()) / 1e6:.1f} MB, {len(m['files'])} files")
    tops: dict[str, list[int]] = {}
    for f in m["files"]:
        parts = f["path"].split("/")
        key = "/".join(parts[:2]) if len(parts) > 2 else f["path"]
        tops.setdefault(key, [0, 0])
        tops[key][0] += 1
        tops[key][1] += f["size"]
    for k in sorted(tops):
        n, b = tops[k]
        print(f"  {k:36s} {n:4d} files {b / 1e6:8.2f} MB")
    for k, v in m["parts"].items():
        print(f"  part {k:13s} {'yes' if v['present'] else 'no: ' + v['reason']}")
    print(f"  quickstart scenario {m['quickstart']['scenario_id']} ({m['quickstart']['name']})")

if have_gz:
    for name in ("demo", "variant"):
        r, sc = J(w / f"{name}_run.json"), J(w / f"{name}_score.json")
        mt = sc["metrics"]
        print(f"{name + ' run':15s} {w / (name + '_run.json')}: {len(r['samples']['t_s'])} samples, "
              f"{r['samples']['t_s'][-1]:.0f} s, {r['notes']}")
        print(f"  score {'PASS' if sc['passed'] else 'FAIL'}: coverage {mt['coverage_ratio']:.3f}, "
              f"boundary exits {mt['boundary_violations']}, contacts {mt['contacts']}, "
              f"failures {sc['failures']}")
        drops = [(e["t_s"], e["type"]) for e in r["events"] if e["type"].startswith("link")]
        t, v = r["samples"]["t_s"], r["samples"]["v_ground_mps"]
        lost = [ts for ts, k in drops if k == "link_lost"]
        latency = None
        if lost:
            latency = next((a - lost[0] for a, b in zip(t, v) if a >= lost[0] and b <= 0.05), None)
        p95 = mt.get("position_error_p95_m")
        print(f"  link_behaviour {mt['link_behaviour']} (link events {drops}, stop latency "
              f"{'-' if latency is None else f'{latency:.1f} s'}), gnss_behaviour "
              f"{mt.get('gnss_behaviour')}, position error p95 "
              f"{'-' if p95 is None else f'{p95:.3f} m'}")
        if "coverage" in sc["failures"]:
            print("  (coverage fails because SIM_DEMO_DRIVE_S ends the drive early)")
    print(f"compare         {w / 'compare.md'}")
    card = J(w / "field_scene/validation.json")
    print(f"validation      {w / 'field_scene/validation.json'} (replay of the field run)")
    for k, v in card["metrics"].items():
        f = lambda x: "-" if x is None else f"{x:.4g}"
        print(f"  {k:16s} field {f(v['field'])}  sim {f(v['sim'])}  diff {f(v['abs_diff'])}")
    for n in card["notes"]:
        print(f"  note: {n}")
else:
    print("Gazebo steps skipped (no gz on PATH): no runs, scores or validation card")

print("wall times (s):")
for line in (w / "timings.tsv").read_text().splitlines():
    name, sec = line.split("\t")
    print(f"  {name:20s} {sec}")
EOF
