import cv2
import numpy as np
import pytest

from orchados_pipeline.events import GnssEvent
from orchados_pipeline.models import FileRole, QrObservation
from orchados_pipeline.params import SyncParams
from orchados_pipeline.sync import (
    _detect,
    check_qr_events,
    decode_event_payload,
    decode_qr_payload,
    encode_qr_payload,
    estimate_lag,
    fit_clock,
    scan_qr,
)
from orchados_pipeline.synthetic import _background, _draw_qr
from orchados_pipeline.video import layout_parts, probe


def test_qr_payload_roundtrip():
    text = encode_qr_payload(1475000000123, "4f2a9c1e-7b2d-4e8f")
    assert text == "OQ1:1475000000123:4f2a9c1e"
    assert decode_qr_payload(text) == (1475000000123, "4f2a9c1e")
    assert decode_qr_payload("OQ1:42") == (42, None)
    assert decode_qr_payload("https://example.com") is None


def test_event_payload_formats():
    assert decode_event_payload("OQ1:1476350122250:S-1") == (1476350122250, "S-1")
    assert decode_event_payload("2026-10-18T09:15:04.250Z") == (1476350122250, None)
    assert decode_event_payload("2026-10-18T09:15:04.250") is None  # no time zone
    assert decode_event_payload("start") is None


def test_detect_reads_codes_the_classic_detector_misses():
    # A sharp code whose finder patterns OpenCV's classic QRCodeDetector fails to
    # locate (whatever the background): the cause of the flaky CI sync failures.
    detectors = (cv2.QRCodeDetector(), cv2.QRCodeDetectorAruco())
    for seed in (1, 7, 57793):
        background = _background(960, 480, seed)
        for gps_ms in (1476435618200, 1476435618300, 1476435618400):
            text = encode_qr_payload(gps_ms, "synth-0001")
            assert _detect(detectors, _draw_qr(background.copy(), text)) == text
        assert _detect(detectors, background) == ""


def _qr_event(gps_ns, payload, line=2):
    return GnssEvent(line, 0, gps_ns, "qr_sync", payload)


def _video_obs(gps_ms):
    return QrObservation(
        video="v.mp4",
        frame_index=0,
        camera_s=0.0,
        gps_time_ms=gps_ms,
        session_tag="S-1",
        gps_time_ns_est=gps_ms * 1_000_000,
        cluster="start",
    )


def test_qr_event_checks_warn_on_large_differences():
    qr_ms = 1476350122200
    events = [
        _qr_event(qr_ms * 1_000_000 + 40_000_000, f"OQ1:{qr_ms}:S-1"),  # fine
        _qr_event(qr_ms * 1_000_000 + 18_000_000_000, f"OQ1:{qr_ms}:S-1", 3),  # UTC on phone
        _qr_event(None, f"OQ1:{qr_ms}:S-1", 4),
        _qr_event(qr_ms * 1_000_000, f"OQ1:{qr_ms}:S-2", 5),
        _qr_event(qr_ms * 1_000_000, "start", 6),
        _qr_event(qr_ms * 1_000_000 + 60_000_000_000, f"OQ1:{qr_ms + 60_000}", 7),
    ]
    checks = check_qr_events(events, [_video_obs(qr_ms + 300)], "S-1", SyncParams())
    ok, utc, no_gps, other, text, unseen = checks
    assert ok.warning is None
    assert ok.event_minus_qr_ms == 40.0 and ok.nearest_video_qr_ms == 300.0
    assert "18000 ms" in utc.warning and "UTC" in utc.warning
    assert "no GPS time" in no_gps.warning and no_gps.event_minus_qr_ms is None
    assert "does not match" in other.warning
    assert "not a QR time code" in text.warning and text.qr_gps_time_ms is None
    assert "line 7" in unseen.warning and "no QR read from the video" in unseen.warning


def test_fit_clock_offset_and_drift():
    offset, drift_ppm = 1_475_000_000_000_000_000, 25.0
    cam = np.concatenate([np.linspace(0, 10, 100), np.linspace(3590, 3600, 100)])
    true = offset + np.round(cam * 1e9 * (1 + drift_ppm * 1e-6)).astype(np.int64)
    # Displayed values are floored to the 100 ms refresh; the estimate adds half of it.
    shown = (true // 100_000_000) * 100_000_000 + 50_000_000
    shown[5] += 3_000_000_000  # a misread QR
    fit = fit_clock(cam, shown, fit_drift=True)
    assert abs(fit.offset_ns - offset) < 10e6
    assert fit.drift_ppm == pytest.approx(drift_ppm, abs=3.0)
    assert not fit.inliers[5] and fit.inliers.sum() == 199
    assert fit.residual_rms_ms < 40


def test_fit_clock_offset_only():
    cam = np.linspace(0, 2, 20)
    gps = 10**18 + np.round(cam * 1e9).astype(np.int64) + 7_000_000
    fit = fit_clock(cam, gps, fit_drift=False)
    assert fit.drift_ppm == 0.0 and fit.offset_ns == 10**18 + 7_000_000


def test_qr_scan_on_synthetic_video(synthetic_session):
    session, truth = synthetic_session
    info = probe(session / "video" / "VID_0001.mp4")
    part = layout_parts(session, [("video/VID_0001.mp4", info)])[0]
    obs = scan_qr(part, 0, 40, 1, "start", SyncParams())
    assert {o.frame_index for o in obs} == {i for i in truth.qr_frames if i < 40}
    for o in obs:
        true_ns = truth.clock_offset_ns + o.camera_s * 1e9 * (1 + truth.clock_drift_ppm * 1e-6)
        assert 0 <= true_ns - o.gps_time_ms * 1e6 < 100e6  # shown value floors the true time
        assert o.session_tag == "synth-00"


def test_clock_from_synthetic_session(processed_run):
    ctx, _, truth = processed_run
    from orchados_pipeline.models import ClockModel, read_model

    clock = read_model(ClockModel, ctx.sync_path)
    assert clock.method == "qr_linear" and clock.n_start > 10 and clock.n_end > 10
    assert abs(clock.offset_ns - truth.clock_offset_ns) < 15e6
    # Scan window lies between the start and end QR segments.
    assert clock.scan_start_camera_s < 3.0 < clock.scan_end_camera_s
    assert clock.qr_sync_events == 2
    # qr_sync events carry the QR text; the end one had no PPS and was rebuilt from the anchor.
    start, end = clock.qr_sync_checks
    assert [start.gps_time_derived, end.gps_time_derived] == [False, True]
    for c in (start, end):
        assert c.event_minus_qr_ms == pytest.approx(30.0)  # synthetic BLE latency
        assert c.nearest_video_qr_ms is not None and abs(c.nearest_video_qr_ms) < 1000
        assert c.warning is None
    assert not any("qr_sync event" in w for w in clock.warnings)


@pytest.mark.parametrize("lag_s", [0.0, 0.137, -0.42, 1.25])
def test_estimate_lag_cross_correlation(lag_s):
    rng = np.random.default_rng(42)
    rate = 200.0
    n = 4000
    base = np.convolve(rng.normal(size=n + 400), np.hanning(25), "same")[200:-200]
    t = np.arange(n) / rate
    gyro = np.interp(t - lag_s, t, base) + rng.normal(scale=0.05, size=n)
    est = estimate_lag(base, gyro, rate, max_lag_s=2.0)
    assert est.lag_s == pytest.approx(lag_s, abs=1.5 / rate / 4)
    assert est.peak_correlation > 0.8


def test_estimate_lag_three_axis():
    rng = np.random.default_rng(1)
    rate, lag = 100.0, 0.33
    base = np.convolve(rng.normal(size=(3000, 3)).ravel(), np.ones(9) / 9, "same").reshape(3000, 3)
    t = np.arange(3000) / rate
    shifted = np.stack([np.interp(t - lag, t, base[:, k]) for k in range(3)], axis=1)
    est = estimate_lag(base, shifted, rate, max_lag_s=1.0)
    assert est.lag_s == pytest.approx(lag, abs=0.01)


def test_video_role_present(processed_run):
    ctx, _, _ = processed_run
    from orchados_pipeline.models import Manifest, read_model

    assert read_model(Manifest, ctx.manifest_path).by_role(FileRole.video)


def _dual_lens_video(path, qr_lens: int, n: int = 30, qr_until: int = 10, fps: int = 30):
    """An .insv-like file: two video streams (one per lens), the QR seen by one lens only."""
    import av

    rng = np.random.default_rng(3)
    with av.open(str(path), "w", format="mp4") as out:
        streams = []
        for _ in range(2):
            s = out.add_stream("mpeg4", rate=fps)
            s.codec_context.width, s.codec_context.height = 640, 640
            s.codec_context.pix_fmt = "yuv420p"
            s.codec_context.options = {"qmin": "2", "qmax": "4"}
            streams.append(s)
        for i in range(n):
            for lens, s in enumerate(streams):
                img = _background(640, 640, rng)
                if lens == qr_lens and i < qr_until:
                    img = _draw_qr(img, encode_qr_payload(10**12 + i * 33, "dual"))
                for pkt in s.encode(av.VideoFrame.from_ndarray(img, format="bgr24")):
                    out.mux(pkt)
        for s in streams:
            for pkt in s.encode():
                out.mux(pkt)


@pytest.mark.parametrize("qr_lens", [0, 1])
def test_qr_is_found_by_either_lens_of_an_insv(tmp_path, qr_lens):
    video = tmp_path / "video" / "VID_0001.insv"
    video.parent.mkdir()
    _dual_lens_video(video, qr_lens)
    part = layout_parts(tmp_path, [("video/VID_0001.insv", probe(video))])[0]
    obs = scan_qr(part, 0, 30, 1, "start", SyncParams())
    assert [o.frame_index for o in obs] == list(range(10))
    assert all(o.session_tag == "dual" for o in obs)


def _counting_detect(monkeypatch):
    from orchados_pipeline import sync

    calls = []
    real = sync._detect

    def counted(detectors, frame):
        calls.append(1)
        return real(detectors, frame)

    monkeypatch.setattr(sync, "_detect", counted)
    return calls


def test_qr_scan_is_coarse_then_fine_around_readings(synthetic_session, monkeypatch):
    session, truth = synthetic_session
    video = session / "video" / "VID_0001.mp4"
    part = layout_parts(session, [("video/VID_0001.mp4", probe(video))])[0]
    calls = _counting_detect(monkeypatch)
    obs = scan_qr(part, 0, 48, 1, "start", SyncParams(qr_coarse_stride=5))
    # Every QR frame is still read, but the frames far from a reading are skipped.
    assert {o.frame_index for o in obs} == {i for i in truth.qr_frames if i < 48}
    assert len(calls) < 40


def test_qr_scan_without_a_code_only_looks_at_every_coarse_frame(synthetic_session, monkeypatch):
    session, truth = synthetic_session
    video = session / "video" / "VID_0001.mp4"
    part = layout_parts(session, [("video/VID_0001.mp4", probe(video))])[0]
    assert not {i for i in truth.qr_frames if 40 <= i < 100}
    calls = _counting_detect(monkeypatch)
    assert scan_qr(part, 40, 100, 1, "end", SyncParams(qr_coarse_stride=5)) == []
    assert len(calls) == 12
