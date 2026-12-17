"""Insta360 `.insv` recordings through the vendor's Media SDK.

The SDK is not part of this repository (no licence file came with it). It is
found through ORCHADOS_INSTA360_SDK, the directory that holds the SDK's
`MediaSDKTest` tool (e.g. /opt/MediaSDK-3.1.5-linux/bin), or at the default
location the SDK's .deb installs to.

Only the selected frames are stitched: `MediaSDKTest -image_sequence_dir <dir>
-export_frame_index 12-57-103` writes one equirectangular image per frame
index. The pipeline never exports the whole 8K video.

The SDK stitches with OpenGL and needs an X display. Without one it exits 0
and writes black images, so on a headless machine (no DISPLAY) the tool is run
under `xvfb-run` when that is installed, and blank images are always rejected.

Status: run on a real X4 Air `.insv` (MediaSDK 3.1.5, 2026-12-17): the exported
images sort in frame order by the number in their file name and the horizon is
level. Still to be checked on a straight walk (docs/gorevler/insta360-sdk.md):
the image's centre column facing the direction of travel. FlowState is on and
direction lock off (Insta360Params): the view is levelled and follows the
camera's yaw, smoothed, as `heading_deg` (the direction of travel) assumes. The
Studio export uses the same settings (docs/bulut-isleme.md).
"""

from __future__ import annotations

import os
import re
import shutil
import subprocess
from pathlib import Path

import cv2
import numpy as np

from .params import Insta360Params

DEFAULT_SDK_BIN = Path("/opt/MediaSDK-3.1.5-linux/bin")
TOOL = "MediaSDKTest"
INSV = ".insv"
_IMAGE_SUFFIXES = {".jpg", ".jpeg", ".png"}
XVFB_RUN = "xvfb-run"
XVFB_SCREEN = "-screen 0 1920x1080x24"
# An exported image is blank when nearly all of it is (almost) black.
BLANK_LEVEL = 10
BLANK_SHARE = 0.9


class Insta360Error(RuntimeError):
    pass


def is_insv(path: str | Path) -> bool:
    return Path(path).suffix.lower() == INSV


def find_tool() -> Path | None:
    """MediaSDKTest from ORCHADOS_INSTA360_SDK, else the .deb's location; None if absent."""
    env = os.environ.get("ORCHADOS_INSTA360_SDK")
    candidates = [Path(env)] if env else []
    candidates.append(DEFAULT_SDK_BIN)
    for c in candidates:
        tool = c if c.is_file() else c / TOOL
        if tool.is_file() and os.access(tool, os.X_OK):
            return tool
    return None


def require_tool() -> Path:
    tool = find_tool()
    if tool is None:
        raise Insta360Error(
            ".insv recordings need the Insta360 Media SDK: install it or set "
            "ORCHADOS_INSTA360_SDK to the directory holding MediaSDKTest"
        )
    return tool


def display_wrapper() -> list[str]:
    """`xvfb-run` prefix when there is no X display and Xvfb is installed, else []."""
    if os.environ.get("DISPLAY"):
        return []
    xvfb = shutil.which(XVFB_RUN)
    return [xvfb, "-a", "-s", XVFB_SCREEN] if xvfb else []


def is_blank(path: Path) -> bool:
    img = cv2.imread(str(path), cv2.IMREAD_REDUCED_GRAYSCALE_8)
    if img is None:
        return True
    return float(np.mean(img <= BLANK_LEVEL)) > BLANK_SHARE


def _frame_number(path: Path) -> int:
    nums = re.findall(r"\d+", path.stem)
    return int(nums[-1]) if nums else -1


def export_frames(
    inputs: list[Path], indices: list[int], out_dir: Path, params: Insta360Params
) -> dict[int, Path]:
    """Stitches the given frame indices; returns {frame index: equirectangular image}."""
    wanted = sorted(set(indices))
    if not wanted:
        return {}
    tool = require_tool()
    if out_dir.exists():
        shutil.rmtree(out_dir)
    out_dir.mkdir(parents=True)
    w, h = params.output_size
    cmd = [*display_wrapper(), str(tool), "-inputs", *[str(p) for p in inputs]]
    cmd += ["-image_sequence_dir", str(out_dir), "-image_type", "jpg"]
    cmd += ["-export_frame_index", "-".join(str(i) for i in wanted)]
    cmd += ["-output_size", f"{w}x{h}"]
    if params.stitch_type != "template":
        cmd += ["-stitch_type", params.stitch_type]
    if not params.cuda:
        cmd += ["-disable_cuda"]
    if params.model_root_dir:
        cmd += ["-model_root_dir", params.model_root_dir.rstrip("/") + "/"]
    if params.flowstate:
        cmd += ["-enable_flowstate"]
    if params.direction_lock:
        cmd += ["-enable_directionlock"]
    try:
        done = subprocess.run(
            cmd, capture_output=True, text=True, timeout=params.timeout_s, check=False
        )
    except subprocess.TimeoutExpired as exc:
        raise Insta360Error(f"{TOOL} did not finish in {params.timeout_s} s") from exc
    if done.returncode != 0 or "error:" in done.stdout:
        tail = (done.stdout + done.stderr).strip().splitlines()[-5:]
        raise Insta360Error(f"{TOOL} failed ({done.returncode}): " + " | ".join(tail))
    images = sorted(
        (p for p in out_dir.rglob("*") if p.suffix.lower() in _IMAGE_SUFFIXES),
        key=lambda p: (_frame_number(p), p.name),
    )
    if len(images) != len(wanted):
        raise Insta360Error(f"{TOOL} wrote {len(images)} images for {len(wanted)} requested frames")
    blank = [p.name for p in images if is_blank(p)]
    if blank:
        hint = "" if os.environ.get("DISPLAY") else f" (no DISPLAY: install {XVFB_RUN})"
        raise Insta360Error(
            f"{TOOL} wrote {len(blank)} blank images, e.g. {blank[0]}: "
            f"it needs an OpenGL display{hint}"
        )
    return dict(zip(wanted, images, strict=True))
