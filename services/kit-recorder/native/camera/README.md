# orchados-camera

Small helper that links Insta360's Camera SDK (2.1.8) so the Python recorder
does not have to. The recorder starts it and talks JSON lines over
stdin/stdout; a crash in the closed-source SDK takes down only this process.
The SDK package is never in the repo.

Build (on the Pi, with the aarch64 package; `install.sh` does this when
`/opt/orchados/insta360-camera-sdk` exists):

    ./build.sh /opt/orchados/insta360-camera-sdk /opt/orchados/camera

Needs the camera in "Android ile kontrol" mode (USB `2e1a:0002`) and the udev
rule `setup/99-orchados-camera.rules`. Smoke test (does not record):

    printf '{"id":1,"cmd":"connect"}\n{"id":2,"cmd":"status"}\n{"id":3,"cmd":"media_time"}\n' \
      | /opt/orchados/camera/orchados-camera

Protocol: see the header of `orchados_camera.cpp` and `docs/arayuzler.md`.
Requests: `connect`, `status`, `prepare`, `sync_time`, `start`, `stop`,
`media_time`, `list`, `delete`. Events: `capture_stopped`, `temperature_high`,
`storage_full`, `battery_low`, `disconnected`.

Timing: the recorder allows 15 s for `connect`, `prepare` and `stop` and 5 s
for every other request. `prepare` polls (at most 8 s) until the camera lists
the resolution after the switch to both lenses; the other commands are single
SDK calls.
