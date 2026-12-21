"""A stand-in for orchados-camera speaking the real JSON-lines protocol.

`status` sleeps (to test hangs); everything else answers at once. `connect`
also emits an unsolicited event.
"""

import json
import sys
import time


def reply(rid, **data):
    print(json.dumps({"id": rid, "ok": True, **data}), flush=True)


for line in sys.stdin:
    req = json.loads(line)
    rid, cmd = req["id"], req["cmd"]

    if cmd == "connect":
        print(json.dumps({"event": "battery_low"}), flush=True)
        reply(rid, model="Insta360 X4 Air", serial="IAREA2312ABCD", firmware="1.0.0")
    elif cmd == "status":
        time.sleep(30)
    elif cmd == "media_time":
        reply(rid, media_ms=1234)
    elif cmd == "fail":
        print(json.dumps({"id": rid, "ok": False, "error": "boom"}), flush=True)
    else:
        reply(
            rid,
        )
