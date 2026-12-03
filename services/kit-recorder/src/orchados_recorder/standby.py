"""Standby of the Unitree L2: its motor turns only around a recording.

Rules and timings: docs/arayuzler.md, "LiDAR'ın beklemesi". The command is a
runtime state of the L2, not a stored setting: a power cycle spins it up again.
"""

from __future__ import annotations

import logging
import math
import socket
import struct
import zlib
from collections.abc import Callable

from .lidar import LidarSample
from .thresholds import (
    L2_NO_DATA_S,
    L2_RETRY_S,
    L2_SPIN_UP_S,
    STANDBY_AFTER_DISCONNECT_S,
    STANDBY_AFTER_SESSION_S,
)

log = logging.getLogger(__name__)

_US = 1_000_000
# unitree_lidar_protocol.h (unilidar_sdk2 v2.0.10)
_HEADER = bytes.fromhex("55aa050a")
_USER_CMD_PACKET = 100
_USER_CMD_STANDBY = 2  # value 0: start, 1: standby
_PACKET_SIZE = 32


def motor_packet(spin: bool) -> bytes:
    """LidarUserCtrlCmd: start the rotation or put the L2 in standby."""
    data = struct.pack("<II", _USER_CMD_STANDBY, 0 if spin else 1)
    head = _HEADER + struct.pack("<II", _USER_CMD_PACKET, _PACKET_SIZE)
    return head + data + struct.pack("<II", zlib.crc32(data), 0) + b"\x00\x00\x00\xff"


class UdpMotor:
    """Sends the packets to the L2 (`ip:port`); works next to the ROS driver."""

    def __init__(self, address: str) -> None:
        host, _, port = address.rpartition(":")
        self._target = (host, int(port))
        self._sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self._sock.setblocking(False)

    def __call__(self, spin: bool) -> None:
        self._sock.sendto(motor_packet(spin), self._target)


class MotorControl:
    """Decides when the L2 turns and repeats the command until the data agrees.

    `update` runs once a second with what arrived since the last call.
    """

    def __init__(self, send: Callable[[bool], None], now_us: int) -> None:
        self._send_packet = send
        self._connected = False
        self._recording = False
        # Until when the L2 turns without a recording; inf: until told otherwise.
        self._keep_until: float = now_us
        self._wanted = False
        self._wanted_since = now_us
        self._last_data_us: int | None = None
        self._last_points_us: int | None = None
        self._last_cmd: bool | None = None
        self._last_cmd_us = now_us
        self._send_failed = False

    def set_connected(self, connected: bool, now_us: int) -> None:
        if connected == self._connected:
            return
        self._connected = connected
        if connected:
            self._keep_until = math.inf
        else:
            self._keep_until = min(self._keep_until, now_us + STANDBY_AFTER_DISCONNECT_S * _US)

    def request(self, now_us: int) -> None:
        """A start_session arrived: have the L2 turn for it."""
        wait_until = now_us + STANDBY_AFTER_DISCONNECT_S * _US
        self._keep_until = math.inf if self._connected else max(self._keep_until, wait_until)

    def update(self, sample: LidarSample, recording: bool) -> None:
        now = sample.mono_us
        if sample.points > 0:
            self._last_points_us = now
        data = sample.points > 0 or sample.imu_messages > 0
        if data:
            self._last_data_us = now
        if self._recording and not recording:
            wait_s = STANDBY_AFTER_SESSION_S if self._connected else STANDBY_AFTER_DISCONNECT_S
            self._keep_until = now + wait_s * _US
        self._recording = recording

        wanted = recording or now < self._keep_until
        if wanted and not self._wanted:
            self._wanted_since = now
        self._wanted = wanted
        if wanted:
            self._keep_spinning(now)
        elif data:
            self._send(False, now, L2_RETRY_S)

    def _keep_spinning(self, now: int) -> None:
        if self._last_data_us is None or now - self._last_data_us >= L2_NO_DATA_S * _US:
            self._send(True, now, L2_RETRY_S)
            return
        since = max(self._last_points_us or 0, self._wanted_since)
        if now - since >= L2_SPIN_UP_S * _US:  # IMU only, longer than a spin-up
            self._send(True, now, L2_SPIN_UP_S)

    def _send(self, spin: bool, now: int, gap_s: float) -> None:
        repeated = spin == self._last_cmd
        if repeated and now - self._last_cmd_us < gap_s * _US:
            return
        log.log(
            logging.DEBUG if repeated else logging.INFO,
            "L2 motor: %s",
            "start" if spin else "standby",
        )
        self._last_cmd, self._last_cmd_us = spin, now
        try:
            self._send_packet(spin)
        except OSError as exc:
            if not self._send_failed:
                log.warning("cannot send to the L2: %s", exc)
            self._send_failed = True
        else:
            self._send_failed = False
