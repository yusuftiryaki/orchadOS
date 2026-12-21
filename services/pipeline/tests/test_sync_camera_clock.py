import stat
from pathlib import Path

import numpy as np
import pytest

from orchados_pipeline import insv_meta, sync
from orchados_pipeline.context import RunContext
from orchados_pipeline.models import (
    FileRole,
    Manifest,
    ManifestFile,
    Producer,
    QrObservation,
    SessionInfo,
    VideoInfo,
)
from orchados_pipeline.params import PipelineParams
from orchados_pipeline.sync import compute_clock, fit_camera_clock
from orchados_pipeline.video import layout_parts

GPS0 = 1_800_000_000_000_000_000
DRIFT = -11e-6
FPS = 30.0
INFO = VideoInfo(width=7680, height=3840, fps=FPS, frame_count=3000, duration_s=100.0)


def gps_of(media_ms: float) -> int:
    """True GPS ns of a media time: media 5000 ms <-> GPS0, drift -11 ppm."""
    return GPS0 + round((media_ms - 5000.0) * 1e6 * (1 + DRIFT))


def make_pairs(n=100, seed=1):
    rng = np.random.default_rng(seed)
    pairs = []
    for i in range(n):
        media = 5000 + i * 1000
        if i % 10 < 3:
            pairs.append((gps_of(media), 2000, media))
        else:
            bias = 15_000_000 + int(rng.integers(0, 3_000_000))
            pairs.append((gps_of(media) + bias, 30000, media))
    return pairs


def write_csv(session: Path, pairs, unlocked=False):
    d = session / "video"
    d.mkdir(parents=True, exist_ok=True)
    lines = ["gps_time_ns,mono_us,rtt_us,media_ms"]
    for g, rtt, m in pairs:
        lines.append(f"{'' if unlocked else g},0,{rtt},{m}")
    (d / "camera_clock.csv").write_text("\n".join(lines) + "\n")


def make_ctx(tmp_path, rels=("video/VID_1.insv",), **sync):
    params = PipelineParams()
    for k, v in sync.items():
        setattr(params.sync, k, v)
    manifest = Manifest(
        producer=Producer(pipeline="t", version="0", params_hash="h", stage="ingest"),
        session=SessionInfo(session_id="S-1", parcel_id="P-1"),
        files=[
            ManifestFile(path=r, role=FileRole.video, size=1, sha256="0", video=INFO) for r in rels
        ],
        event_counts={},
        ubx_frame_counts={},
    )
    return RunContext(tmp_path, tmp_path / "out", params), manifest


def fake_meta(monkeypatch, firsts: dict[str, float | None]):
    def fn(path):
        return firsts[Path(path).relative_to(fake_meta.root).as_posix()]

    monkeypatch.setattr(sync, "first_timestamp_ms", fn)


def forbid_qr(monkeypatch):
    def boom(*a, **k):
        raise AssertionError("QR scan must not run")

    monkeypatch.setattr(sync, "scan_qr", boom)


def test_fit_uses_low_rtt_pairs():
    fit = fit_camera_clock(make_pairs(), 0.3)
    assert fit.residual_rms_ms < 1.0
    assert fit.drift_ppm == pytest.approx(DRIFT * 1e6, abs=1.0)


def test_camera_clock_preferred_over_qr(tmp_path, monkeypatch):
    write_csv(tmp_path, make_pairs())
    ctx, manifest = make_ctx(tmp_path)
    fake_meta.root = tmp_path
    fake_meta(monkeypatch, {"video/VID_1.insv": 5000.0})
    forbid_qr(monkeypatch)
    clock = compute_clock(ctx, manifest)
    assert clock.method == "camera_clock"
    assert clock.camera_pairs == 30
    assert clock.scan_start_camera_s == 0.0
    assert clock.scan_end_camera_s == pytest.approx(100.0)
    assert clock.part_starts_camera_s == {"video/VID_1.insv": 0.0}
    # camera_s 0 is media 5000 ms <-> GPS0; 40 s later is 40 s * (1 - 11 ppm)
    assert abs(clock.camera_to_gps_ns(0.0) - GPS0) < 1_000_000
    assert abs(clock.camera_to_gps_ns(40.0) - gps_of(45000)) < 1_000_000


def _qr_fallback_setup(monkeypatch, tmp_path):
    calls = []

    def fake_scan(part, first, last, stride, cluster, params):
        calls.append(cluster)
        cam = 1.0 if cluster == "start" else 90.0
        return [
            QrObservation(
                video=part.rel,
                frame_index=int(cam * FPS) + k,
                camera_s=cam + k / FPS,
                gps_time_ms=(GPS0 // 1_000_000) + int((cam + k / FPS) * 1000),
                session_tag=None,
                gps_time_ns_est=GPS0 + int((cam + k / FPS) * 1e9),
                cluster=cluster,
            )
            for k in range(3)
        ]

    monkeypatch.setattr(sync, "scan_qr", fake_scan)
    return calls


@pytest.mark.parametrize("case", ["no_csv", "unlocked", "no_meta"])
def test_falls_back_to_qr(tmp_path, monkeypatch, case):
    if case != "no_csv":
        write_csv(tmp_path, make_pairs(), unlocked=case == "unlocked")
    ctx, manifest = make_ctx(tmp_path)
    fake_meta.root = tmp_path
    fake_meta(monkeypatch, {"video/VID_1.insv": None if case == "no_meta" else 5000.0})
    calls = _qr_fallback_setup(monkeypatch, tmp_path)
    clock = compute_clock(ctx, manifest)
    assert clock.method == "qr_linear"
    assert calls == ["start", "end"]
    assert clock.part_starts_camera_s is None
    unused = [w for w in clock.warnings if "camera clock pairs" in w]
    if case == "no_meta":
        assert unused and "ins_meta_dump" in unused[0] and "VID_1.insv" in unused[0]
    else:
        assert not unused


def test_qr_error_names_the_unread_camera_clock(tmp_path, monkeypatch):
    """A kit-camera session shows no QR: the error must say why the pairs were unused."""
    write_csv(tmp_path, make_pairs())
    ctx, manifest = make_ctx(tmp_path)
    fake_meta.root = tmp_path
    fake_meta(monkeypatch, {"video/VID_1.insv": None})
    monkeypatch.setattr(sync, "scan_qr", lambda *a, **k: [])
    with pytest.raises(sync.SyncError) as err:
        compute_clock(ctx, manifest)
    text = str(err.value)
    assert "readable QR time codes" in text
    assert "100 camera clock pairs" in text and "ins_meta_dump" in text


def test_parts_with_gap(tmp_path, monkeypatch):
    rels = ("video/VID_1.insv", "video/VID_2.insv")
    write_csv(tmp_path, make_pairs())
    ctx, manifest = make_ctx(tmp_path, rels)
    fake_meta.root = tmp_path
    # part 1 lasts 100 s; part 2 starts 2.5 s after its end
    fake_meta(monkeypatch, {rels[0]: 5000.0, rels[1]: 5000.0 + 102_500.0})
    forbid_qr(monkeypatch)
    clock = compute_clock(ctx, manifest)
    assert clock.part_starts_camera_s[rels[1]] == pytest.approx(102.5)
    assert clock.scan_end_camera_s == pytest.approx(202.5)
    assert any("2500 ms" in w and "back-to-back" in w for w in clock.warnings)
    parts = layout_parts(tmp_path, [(r, INFO) for r in rels], clock.part_starts_camera_s)
    gps = clock.camera_to_gps_ns(parts[1].camera_s(30))  # 1 s into part 2
    assert abs(gps - gps_of(5000 + 102_500 + 1000)) < 1_000_000


@pytest.mark.parametrize(("qr_shift_ms", "warns"), [(80, True), (20, False)])
def test_camera_vs_qr_warning(tmp_path, monkeypatch, qr_shift_ms, warns):
    write_csv(tmp_path, make_pairs())
    ctx, manifest = make_ctx(tmp_path, camera_qr_compare=True)
    fake_meta.root = tmp_path
    fake_meta(monkeypatch, {"video/VID_1.insv": 5000.0})

    def fake_scan(part, first, last, stride, cluster, params):
        out = []
        for k in range(3):
            cam = (1.0 if cluster == "start" else 90.0) + k / FPS
            gps = gps_of(5000 + cam * 1000) + qr_shift_ms * 1_000_000
            out.append(
                QrObservation(
                    video=part.rel,
                    frame_index=int(cam * FPS),
                    camera_s=cam,
                    gps_time_ms=gps // 1_000_000,
                    session_tag=None,
                    gps_time_ns_est=gps,
                    cluster=cluster,
                )
            )
        return out

    monkeypatch.setattr(sync, "scan_qr", fake_scan)
    clock = compute_clock(ctx, manifest)
    assert clock.method == "camera_clock"
    assert any("differ by" in w for w in clock.warnings) is warns


def test_insv_meta_skips_log_line(tmp_path, monkeypatch):
    tool = tmp_path / "ins_meta_dump"
    tool.write_text(
        "#!/bin/sh\n"
        "echo 'V3Reader::ReadHeader: version 3'\n"
        'echo \'{"camera_type":"X4","first_timestamp_ms":1234567890}\'\n'
    )
    tool.chmod(tool.stat().st_mode | stat.S_IEXEC)
    video = tmp_path / "a.insv"
    video.write_bytes(b"x")
    monkeypatch.setenv("ORCHADOS_INSV_META", str(tool))
    assert insv_meta.first_timestamp_ms(video) == pytest.approx(1234567.89)
    monkeypatch.setenv("ORCHADOS_INSV_META", str(tmp_path / "missing"))
    assert insv_meta.first_timestamp_ms(video) is None
