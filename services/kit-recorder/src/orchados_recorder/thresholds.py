"""Pre-check and alert thresholds, in one place.

The values are the contract in docs/arayuzler.md ("Kit kaydedicisi"); they are
tuned on the real hardware, and a change is written there first.
"""

# LiDAR (Unitree L2)
LIDAR_EXPECTED_PPS = 64_000  # points per second
LIDAR_MIN_RATE_FRACTION = 0.5  # below: pre-check fails, lidar_rate_low while recording
LIDAR_SILENT_S = 3
LIDAR_RATE_WINDOW_S = 3  # points/s and IMU Hz are averaged over this window
BAG_STALL_S = 10  # MCAP not growing this long while points arrive: lidar_not_written
# A dead `ros2 bag` is restarted after 2 s, then 4, 8, ... up to 60 s; the wait
# starts again from 2 s once a process has run BAG_RESTART_RESET_S.
BAG_RESTART_MIN_S = 2
BAG_RESTART_MAX_S = 60
BAG_RESTART_RESET_S = 60

# L2 standby (docs/arayuzler.md, "LiDAR'ın beklemesi")
STANDBY_AFTER_DISCONNECT_S = 60
STANDBY_AFTER_SESSION_S = 300  # with the phone connected
L2_NO_DATA_S = 2  # neither points nor IMU this long: not turning
L2_RETRY_S = 5  # a command without an effect is repeated this often
L2_SPIN_UP_S = 40  # points take ~22 s after a start (measured 2 Dec 2026)

# Receiver
GNSS_SILENT_S = 3

# Clock
PPS_LOST_S = 1.5
CLOCK_MAX_OFFSET_US = 1000
# Without PPS: chrony follows the receiver's USB time. NAV-PVT reaches the Pi this
# long after its epoch (measured on the kit's Pi 4 on 24 Nov 2026 against NTP:
# median 38-39 ms, 34-48; the 55 ms of 20 Nov was a desktop's USB stack); chrony's
# GNSS refclock corrects it with `offset` (setup/chrony-orchados.conf).
CHRONY_USB_OFFSET_MS = 39
CLOCK_USB_MAX_ERROR_US = 5000

# SSD
SSD_MIN_FREE_START_GIB = 30
SSD_LOW_GIB = 20
SSD_STOP_MIB = 512  # below: the session stops with sd_full

# Recording
FSYNC_INTERVAL_S = 1.0
BAG_SEGMENT_S = 180
