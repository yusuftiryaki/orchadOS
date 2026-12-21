"""First-frame media timestamp of an .insv file, via the `ins_meta_dump` helper.

The helper (native/ins_meta_dump, built against the Insta360 SDK, which is not in
this repo) prints JSON on stdout. The SDK logs a line before it, so non-JSON
lines are skipped. Its field `first_timestamp_ms` is in microseconds despite the
name (measured 2026-12-21: it equals the camera's media clock x 1000).
"""

from __future__ import annotations

import json
import os
import subprocess
from pathlib import Path

DEFAULT_TOOL = Path(__file__).resolve().parents[2] / "native/ins_meta_dump/build/ins_meta_dump"


def tool_path() -> Path:
    env = os.environ.get("ORCHADOS_INSV_META")
    return Path(env) if env else DEFAULT_TOOL


def first_timestamp_ms(path: Path) -> float | None:
    """Camera media time of the file's first frame, in milliseconds.

    None when the tool or the file is missing or yields no usable value.
    """
    tool = tool_path()
    if not tool.is_file() or not Path(path).is_file():
        return None
    try:
        out = subprocess.run(
            [str(tool), str(path)], capture_output=True, text=True, timeout=60, check=False
        ).stdout
    except (OSError, subprocess.SubprocessError):
        return None
    for line in out.splitlines():
        line = line.strip()
        if not line.startswith("{"):
            continue
        try:
            value = json.loads(line).get("first_timestamp_ms")
        except (json.JSONDecodeError, AttributeError):
            continue
        if isinstance(value, int | float) and not isinstance(value, bool):
            return float(value) / 1000.0
    return None
