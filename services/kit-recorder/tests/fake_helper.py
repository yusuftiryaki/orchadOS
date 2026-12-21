"""A stand-in for orchados-camera speaking its exact JSON-lines protocol.

Replies are framed like native/camera/orchados_camera.cpp: `{"id": n, "ok": true,
"data": {...}}` or `{"id": n, "ok": false, "error": "..."}`; events are
`{"event": "..."}` lines. `connect` also emits an unsolicited event, `hang`
never answers (to test hangs) and `fail` answers `ok: false`. The camera is a
small state machine: `start`/`stop` record, `stop` and `list` return camera
paths, `media_time` follows the wall clock while recording.
"""

import json
import sys
import time

DIR = "/DCIM/Camera01/"


def emit(obj):
    print(json.dumps(obj), flush=True)


def reply(rid, data):
    emit({"id": rid, "ok": True, "data": data})


recording = False
rec_started = 0.0
files: list[str] = []
take = 0

for line in sys.stdin:
    req = json.loads(line)
    rid, cmd = req["id"], req["cmd"]

    if cmd == "connect":
        emit({"event": "battery_low"})
        reply(rid, {"model": "Insta360 X4 Air", "serial": "IAREA2312ABCD", "firmware": "1.0.0"})
    elif cmd == "status":
        reply(
            rid,
            {
                "recording": recording,
                "battery_pct": 80,
                "on_adapter": False,
                "storage": "ok",
                "free_bytes": 500_000_000_000,
            },
        )
    elif cmd == "prepare":
        reply(rid, {"resolution": req.get("resolution", "7680_3840_30")})
    elif cmd == "sync_time":
        reply(rid, {})
    elif cmd == "start":
        recording, rec_started = True, time.monotonic()
        reply(rid, {})
    elif cmd == "stop":
        if not recording:
            emit({"id": rid, "ok": False, "error": "StopRecording returned no file"})
            continue
        recording = False
        take += 1
        made = [
            f"{DIR}VID_20261221_101500_00_{take:03d}.insv",
            f"{DIR}VID_20261221_101500_10_{take:03d}.insv",
        ]
        files += made
        reply(rid, {"files": made})
    elif cmd == "media_time":
        ms = int((time.monotonic() - rec_started) * 1000) if recording else 1234
        reply(rid, {"media_ms": ms})
    elif cmd == "list":
        reply(rid, {"files": files})
    elif cmd == "delete":
        gone = [f for f in req.get("files", []) if f in files]
        files = [f for f in files if f not in gone]
        failed = [f for f in req.get("files", []) if f not in gone]
        reply(rid, {"deleted": gone, "failed": failed})
    elif cmd == "hang":
        time.sleep(30)
    elif cmd == "fail":
        emit({"id": rid, "ok": False, "error": "boom"})
    else:
        emit({"id": rid, "ok": False, "error": "unknown command " + cmd})
