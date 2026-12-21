import re
import shutil
import subprocess
from pathlib import Path

import pytest

from orchados_recorder.thresholds import CHRONY_USB_OFFSET_MS

ROOT = Path(__file__).parents[1]
SETUP = ROOT / "setup"


def test_setup_files_pin_contract_values():
    assert "dtoverlay=pps-gpio,gpiopin=18" in (SETUP / "config.txt.append").read_text()
    chrony = (SETUP / "chrony-orchados.conf").read_text()
    assert "refclock PPS /dev/pps0 lock GNSS" in chrony and "/run/chrony.gnss.sock" in chrony
    offset = f"offset {CHRONY_USB_OFFSET_MS / 1000:.3f}"
    assert f"refclock SOCK /run/chrony.gnss.sock refid GNSS {offset}" in chrony
    assert "noselect" not in chrony  # the USB time is a source of its own without PPS
    # With the wire fitted, two sources that disagree by more than GNSS's error
    # interval leave chrony without a majority: PPS must win anyway.
    pps = next(line for line in chrony.splitlines() if line.startswith("refclock PPS"))
    assert "prefer" in pps.split() and "trust" in pps.split()
    assert "makestep 1 -1" in chrony
    assert "/run/chrony.gnss.sock" in (ROOT / "config/recorder.toml").read_text()
    assert "Restart=always" in (SETUP / "orchados-recorder.service").read_text()


def test_recorder_unit_runs_the_cli_after_its_dependencies():
    unit = (SETUP / "orchados-recorder.service").read_text()
    assert "orchados-recorder run --config /etc/orchados/recorder.toml" in unit
    after = next(line for line in unit.splitlines() if line.startswith("After="))
    for dep in ("unilidar.service", "chrony.service", "bluetooth.service"):
        assert dep in after


def test_ssd_is_mounted_by_label_with_nofail():
    fstab = (SETUP / "fstab.append").read_text()
    assert "LABEL=ORCHADOS-SSD" in fstab and "/mnt/orchados-ssd" in fstab
    assert "nofail" in fstab


def test_install_script_is_strict_and_installs_the_pieces():
    script = (SETUP / "install.sh").read_text()
    assert script.startswith("#!/usr/bin/env bash")
    assert "set -euo pipefail" in script
    for piece in ("ros-jazzy-ros-base", "chrony", "pps-tools", "bluez", "build_unilidar"):
        assert piece in script
    assert "--system-site-packages" in script
    assert "SystemMaxUse=200M" in script


def test_ssd_hotplug_rule_mounts_by_label():
    rule = (SETUP / "99-orchados-ssd.rules").read_text()
    assert 'ENV{ID_FS_LABEL}=="ORCHADOS-SSD"' in rule
    assert "orchados-ssd-mount.service" in rule
    unit = (SETUP / "orchados-ssd-mount.service").read_text()
    assert "/mnt/orchados-ssd" in unit
    # The unit starts systemd's mount unit (ordered after its fsck), never
    # mount(8) directly: a raw mount at boot raced the SSD's fsck.
    exec_start = next(line for line in unit.splitlines() if line.startswith("ExecStart="))
    assert "systemctl start --no-block" in exec_start
    assert "systemd-escape --path --suffix=mount" in exec_start
    assert " mount /" not in exec_start


def test_lidar_driver_unit_restarts_and_runs_with_ros():
    unit = (SETUP / "unilidar.service").read_text()
    assert "Restart=always" in unit
    assert "/usr/local/bin/orchados-ros-exec" in unit
    wrapper = (SETUP / "orchados-ros-exec").read_text()
    assert "/opt/ros/jazzy/setup.bash" in wrapper
    assert 'exec "$@"' in wrapper


def test_install_script_uses_every_setup_file():
    script = (SETUP / "install.sh").read_text()
    for f in SETUP.rglob("*"):
        name = f.relative_to(SETUP).as_posix()
        if f.is_file() and name != "install.sh":
            assert f'"$SETUP/{name}"' in script, f"install.sh does not install {name}"
    for name in re.findall(r'"\$SETUP/([^"]+)"', script):
        assert (SETUP / name).is_file(), f"install.sh refers to a missing setup/{name}"


@pytest.mark.skipif(shutil.which("bash") is None, reason="no bash")
@pytest.mark.parametrize("name", ["install.sh", "orchados-ros-exec"])
def test_shell_scripts_parse(name):
    subprocess.run(["bash", "-n", str(SETUP / name)], check=True)


def _shell_function(script: str, name: str) -> str:
    m = re.search(rf"^{name}\(\) \{{\n.*?^\}}\n", script, re.S | re.M)
    assert m, f"install.sh has no {name}()"
    return m.group(0)


def _run_put_block(target: Path, block: Path) -> int:
    script = (SETUP / "install.sh").read_text()
    prelude = "\n".join(
        line for line in script.splitlines() if line.startswith(("BLOCK_BEGIN=", "BLOCK_END="))
    )
    body = (
        "set -euo pipefail\n"
        f"{prelude}\n"
        "note() { :; }\n"
        f"{_shell_function(script, 'put_block')}"
        'put_block "$1" "$2"\n'
    )
    return subprocess.run(["bash", "-c", body, "put_block", str(target), str(block)]).returncode


@pytest.mark.skipif(shutil.which("bash") is None, reason="no bash")
def test_put_block_replaces_the_file_by_rename(tmp_path):
    # /boot/firmware/config.txt is on FAT: never rewrite it in place, so a power
    # cut leaves the old or the new file, not a truncated one.
    target = tmp_path / "config.txt"
    target.write_text("arm_64bit=1\n")
    block = tmp_path / "block"
    block.write_text("dtoverlay=pps-gpio,gpiopin=18\n")
    inode = target.stat().st_ino
    assert _run_put_block(target, block) == 0
    text = target.read_text()
    assert text.startswith("arm_64bit=1\n# >>> orchados kit-recorder >>>\n")
    assert "dtoverlay=pps-gpio,gpiopin=18\n# <<< orchados kit-recorder <<<\n" in text
    assert target.stat().st_ino != inode  # a new file renamed over the old one
    assert sorted(p.name for p in tmp_path.iterdir()) == ["block", "config.txt"]
    # Again: nothing changes.
    inode = target.stat().st_ino
    assert _run_put_block(target, block) == 1
    assert target.read_text() == text and target.stat().st_ino == inode
    assert sorted(p.name for p in tmp_path.iterdir()) == ["block", "config.txt"]
    # A new block replaces the old one.
    block.write_text("dtparam=audio=off\n")
    assert _run_put_block(target, block) == 0
    text = target.read_text()
    assert "pps-gpio" not in text and text.count("# >>> orchados kit-recorder >>>") == 1


def test_recorder_unit_is_ordered_after_the_ssd_mount_but_does_not_need_it():
    # Power-loss recovery looks at the SSD at start: wait for the boot-time mount
    # (or its 10 s device timeout), but keep running without the SSD.
    unit = (SETUP / "orchados-recorder.service").read_text()
    after = next(line for line in unit.splitlines() if line.startswith("After="))
    assert "mnt-orchados\\x2dssd.mount" in after.split("=", 1)[1].split()
    for key in ("RequiresMountsFor=", "BindsTo=", "Requires=", "PartOf="):
        assert not any(line.startswith(key) for line in unit.splitlines())


UNILIDAR_HEADER = "unitree_lidar_ros2/src/unitree_lidar_ros2/include/unitree_lidar_ros2.h"


def _unilidar_patches(script: str) -> list[Path]:
    names = re.findall(r'"\$SETUP/(patches/unilidar_sdk2-[^"]+\.patch)"', script)
    assert names, "install.sh lists no setup/patches/unilidar_sdk2-*.patch"
    return [SETUP / name for name in names]


def _hunk_sides(patch: Path) -> tuple[str, str]:
    # Pre- and post-image of the patch's hunks, in order, each hunk followed by a
    # filler line so hunks of different patches never share context.
    before, after = [], []
    in_hunk = False
    for line in patch.read_text().splitlines():
        if line.startswith("@@"):
            in_hunk = True
            continue
        if line.startswith("diff --git"):
            in_hunk = False
        if not in_hunk or line.startswith("\\"):
            continue
        tag, body = line[:1], line[1:]
        if tag in (" ", "-"):
            before.append(body)
        if tag in (" ", "+"):
            after.append(body)
    filler = "// -- orchados test filler --"
    return "\n".join([*before, filler, ""]), "\n".join([*after, filler, ""])


def test_unilidar_driver_is_pinned_and_patched_before_the_build():
    script = (SETUP / "install.sh").read_text()
    # One upstream commit: the patches are written against it.
    m = re.search(r"^UNILIDAR_COMMIT=([0-9a-f]{40})$", script, re.M)
    assert m
    commit = m.group(1)
    patches = _unilidar_patches(script)
    assert {p.name for p in (SETUP / "patches").glob("unilidar_sdk2-*.patch")} == {
        p.name for p in patches
    }
    for patch in patches:
        text = patch.read_text()
        assert f"a/{UNILIDAR_HEADER}" in text and f"b/{UNILIDAR_HEADER}" in text
        assert commit in text  # the patch header names the commit it was made on
    build = _shell_function(script, "build_unilidar")
    assert '"$UNILIDAR_COMMIT"' in build and "--depth 1" in build
    assert build.index("apply_patches") < build.index("colcon build")


def test_unilidar_patches_fix_the_imu_bugs():
    script = (SETUP / "install.sh").read_text()
    after = "".join(_hunk_sides(p)[1] for p in _unilidar_patches(script))
    # unilidar_sdk2 #33: the IMU packet is fetched once, in the if().
    assert after.count("lsdk_->getImuData(imu)") == 1
    assert "if (lsdk_->getImuData(imu))" in after
    # unilidar_sdk2 #14: the SDK's quaternion is w, x, y, z (as in the ROS 1 driver
    # and the node's own tf).
    for axis, i in (("w", 0), ("x", 1), ("y", 2), ("z", 3)):
        assert f"imuMsg.orientation.{axis} = imu.quaternion[{i}];" in after


@pytest.mark.skipif(shutil.which("git") is None, reason="no git")
def test_unilidar_patches_applied(tmp_path):
    # apply_patches on a checkout holding each patch's pre-image: applies once,
    # the second run changes nothing, a file that matches neither side fails.
    script = (SETUP / "install.sh").read_text()
    patches = _unilidar_patches(script)
    src = tmp_path / "unilidar_sdk2"
    header = src / UNILIDAR_HEADER
    header.parent.mkdir(parents=True)
    sides = [_hunk_sides(p) for p in patches]
    header.write_text("".join(before for before, _ in sides))
    subprocess.run(["git", "init", "-q", str(src)], check=True)
    body = (
        "set -euo pipefail\n"
        "note() { :; }\n"
        'warn() { echo "WARNING: $*" >&2; }\n'
        f"{_shell_function(script, 'apply_patches')}"
        'apply_patches "$@"\n'
    )

    def run() -> int:
        argv = ["bash", "-c", body, "apply_patches", str(src), *map(str, patches)]
        return subprocess.run(argv).returncode

    assert run() == 0
    patched = "".join(after for _, after in sides)
    assert header.read_text() == patched
    assert run() == 0
    assert header.read_text() == patched
    header.write_text("something else\n")
    assert run() != 0


def test_lidar_address_does_not_claim_the_whole_subnet():
    # Wi-Fi networks are often 192.168.1.0/24 too. A /24 on eth0 would send the
    # whole LAN (SSH, the phone's network, the gateway) out of the L2's cable once
    # it has a link; only the L2 itself is routed there.
    netplan = (SETUP / "netplan-orchados-lidar.yaml").read_text()
    assert "192.168.1.2/32" in netplan
    assert "192.168.1.2/24" not in netplan
    assert re.search(r"- to: 192\.168\.1\.62/32\s+scope: link", netplan)


SOURCES_WITHOUT_UPDATES = """\
Types: deb
URIs: http://ports.ubuntu.com/ubuntu-ports/
Suites: noble
Components: main restricted universe multiverse

Types: deb
URIs: http://ports.ubuntu.com/ubuntu-ports/
Suites: noble-security
Components: main restricted universe multiverse
"""


def _run_ensure_updates_pocket(sources: Path) -> int:
    script = (SETUP / "install.sh").read_text()
    body = (
        "set -euo pipefail\n"
        "note() { :; }\n"
        f"{_shell_function(script, 'ensure_updates_pocket')}"
        'ensure_updates_pocket "$1"\n'
    )
    return subprocess.run(["bash", "-c", body, "x", str(sources)]).returncode


@pytest.mark.skipif(shutil.which("bash") is None, reason="no bash")
def test_install_adds_the_updates_pocket_when_the_image_lacks_it(tmp_path):
    # A Pi image shipped without noble-updates: noble-security had raised libzstd1
    # past the libzstd-dev that ROS needs, and apt could not install ros-base.
    sources = tmp_path / "ubuntu.sources"
    sources.write_text(SOURCES_WITHOUT_UPDATES)
    assert _run_ensure_updates_pocket(sources) == 0
    text = sources.read_text()
    assert "Suites: noble noble-updates\n" in text
    assert "Suites: noble-security\n" in text
    # Again: nothing changes.
    assert _run_ensure_updates_pocket(sources) == 0
    assert sources.read_text() == text
    # A missing file (sources elsewhere) is left alone.
    assert _run_ensure_updates_pocket(tmp_path / "none.sources") == 0


def _run_configure_chrony(tmp_path: Path, pps_present: bool) -> str:
    """configure_chrony with systemctl and install_file stubbed; returns the calls."""
    script = (SETUP / "install.sh").read_text()
    pps = tmp_path / "pps0"
    if pps_present:
        pps.touch()
    calls = tmp_path / "calls"
    body = (
        "set -euo pipefail\n"
        f"SETUP={SETUP}\nCHRONY_CONF={tmp_path / 'chrony.conf'}\nPPS_DEV={pps}\n"
        "log() { :; }\nnote() { :; }\nwarn() { :; }\n"
        "install_file() { return 0; }\n"
        f'systemctl() {{ echo "systemctl $*" >> {calls}; }}\n'
        f"{_shell_function(script, 'configure_chrony')}"
        "configure_chrony\n"
    )
    subprocess.run(["bash", "-c", body], check=True)
    return calls.read_text() if calls.exists() else ""


@pytest.mark.skipif(shutil.which("bash") is None, reason="no bash")
def test_chrony_is_not_restarted_before_the_pps_device_exists(tmp_path):
    # chronyd exits on a refclock PPS whose device is missing, and /dev/pps0 only
    # appears once the overlay is loaded after the reboot.
    assert "restart chrony" not in _run_configure_chrony(tmp_path, pps_present=False)
    assert "restart chrony" in _run_configure_chrony(tmp_path, pps_present=True)


def test_install_brings_the_l2_driver_build_dependencies():
    # unitree_lidar_ros2's package.xml depends on pcl_conversions and pcl, which
    # ros-base does not carry; colcon stopped at find_package(pcl_conversions).
    ros = _shell_function((SETUP / "install.sh").read_text(), "install_ros")
    assert "ros-jazzy-pcl-conversions" in ros and "libpcl-dev" in ros


def test_lidar_driver_runs_the_node_alone_with_our_parameters():
    # The upstream launch.py also starts rviz2, which ros-base lacks: the launch
    # failed on the Pi. The node's built-in defaults swap the two addresses, so
    # every parameter comes from our file.
    env = (SETUP / "unilidar.env").read_text()
    cmd = next(line for line in env.splitlines() if line.startswith("UNILIDAR_CMD="))
    assert "launch" not in cmd
    assert cmd.split("=", 1)[1].split() == [
        "ros2",
        "run",
        "unitree_lidar_ros2",
        "unitree_lidar_ros2_node",
        "--ros-args",
        "--params-file",
        "/etc/orchados/unilidar-params.yaml",
    ]
    params = (SETUP / "unilidar-params.yaml").read_text()
    script = (SETUP / "install.sh").read_text()
    assert '"$SETUP/unilidar-params.yaml" "$ETC/unilidar-params.yaml"' in script
    for line in (
        "lidar_ip: 192.168.1.62",
        "local_ip: 192.168.1.2",
        "lidar_port: 6101",
        "local_port: 6201",
        "initialize_type: 2",  # UDP
        "use_system_timestamp: true",
        "cloud_topic: unilidar/cloud",
        "imu_topic: unilidar/imu",
    ):
        assert re.search(rf"^\s+{re.escape(line)}(\s+#.*)?$", params, re.M), line
    # Work mode bit 0: the wide 192 deg field of view ("negatif açı kipi",
    # docs/tarama-kiti.md); Ethernet, 3D, IMU on, self-start are the zero bits.
    mode = int(re.search(r"^\s+work_mode: (\d+)$", params, re.M).group(1))
    assert mode == 1
    toml = (ROOT / "config/recorder.toml").read_text()
    assert 'points_topic = "/unilidar/cloud"' in toml and 'imu_topic = "/unilidar/imu"' in toml


@pytest.mark.skipif(shutil.which("bash") is None, reason="no bash")
def test_ros_exec_gives_ros_a_log_directory_without_home(tmp_path):
    # systemd units have no HOME; rcl's default log directory is ~/.ros/log, so
    # the L2 node aborted at start ("Failed to get logging directory").
    ros_setup = tmp_path / "setup.bash"
    ros_setup.write_text("")
    wrapper = tmp_path / "orchados-ros-exec"
    text = (SETUP / "orchados-ros-exec").read_text()
    assert "/opt/ros/jazzy/setup.bash" in text
    wrapper.write_text(text.replace("/opt/ros/jazzy/setup.bash", str(ros_setup)))
    log_root = tmp_path / "run"
    env = {
        "PATH": "/usr/bin:/bin",
        "ORCHADOS_ROS_WS": str(tmp_path / "ws"),
        "ORCHADOS_RUN_DIR": str(log_root),
    }
    out = subprocess.run(
        ["bash", str(wrapper), "printenv", "ROS_LOG_DIR"],
        env=env,
        capture_output=True,
        text=True,
        check=True,
    ).stdout.strip()
    assert out == str(log_root / "ros-log")
    assert (log_root / "ros-log").is_dir()
    # An explicit ROS_LOG_DIR is kept.
    out = subprocess.run(
        ["bash", str(wrapper), "printenv", "ROS_LOG_DIR"],
        env={**env, "ROS_LOG_DIR": "/elsewhere"},
        capture_output=True,
        text=True,
        check=True,
    ).stdout.strip()
    assert out == "/elsewhere"


def test_camera_udev_rule():
    rule = (SETUP / "99-orchados-camera.rules").read_text()
    assert 'ATTR{idVendor}=="2e1a"' in rule
    assert 'ATTR{idProduct}=="0002"' in rule  # control mode; 1005 is file transfer
    assert 'MODE="0660"' in rule


def test_install_builds_camera_helper_when_sdk_present():
    script = (SETUP / "install.sh").read_text()
    assert "native/camera/build.sh" in script
    assert "ORCHADOS_CAMERA_SDK:-/opt/orchados/insta360-camera-sdk" in script
    assert "camera SDK not found; camera control off" in script
    assert "99-orchados-camera.rules" in script
    assert (ROOT / "native/camera/build.sh").exists()


def test_camera_step_is_idempotent_on_rerun(tmp_path):
    # install_file returns 1 when the file is already in place; under
    # `set -e` that must not abort the install.
    script = (SETUP / "install.sh").read_text()
    start = script.index("install_camera_helper() {")
    end = script.index("\n}\n", start) + 3
    func = script[start:end]
    sdk = tmp_path / "sdk"
    sdk.mkdir()
    (tmp_path / "native/camera").mkdir(parents=True)
    build = tmp_path / "native/camera/build.sh"
    build.write_text("#!/bin/sh\nexit 0\n")
    build.chmod(0o755)
    harness = f"""set -euo pipefail
log() {{ :; }}; note() {{ :; }}; warn() {{ :; }}
udevadm() {{ :; }}
install_file() {{ return 1; }}
SRC={tmp_path} SETUP={tmp_path} PREFIX={tmp_path}/out
export ORCHADOS_CAMERA_SDK={sdk}
{func}
install_camera_helper
install_camera_helper
echo done
"""
    result = subprocess.run(["bash", "-c", harness], capture_output=True, text=True)
    assert result.returncode == 0, result.stderr
    assert "done" in result.stdout
