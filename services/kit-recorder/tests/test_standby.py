import socket

from orchados_recorder.lidar import LidarSample
from orchados_recorder.standby import MotorControl, UdpMotor, motor_packet

S = 1_000_000


class Bench:
    """MotorControl driven once a second, with a simple L2: spinning or not."""

    def __init__(self, spinning=True, powered=True, spin_up_s=22):
        self.sent = []
        self.t = 100 * S
        self.powered = powered
        self.spin_up_s = spin_up_s
        self.spin_since = self.t - 60 * S if spinning else None
        self.motor = MotorControl(self._send, self.t)
        self.recording = False
        self.deaf = False  # commands are lost

    def _send(self, spin):
        self.sent.append("start" if spin else "stop")
        if self.deaf or not self.powered:
            return
        if not spin:
            self.spin_since = None
        elif self.spin_since is None:
            self.spin_since = self.t

    def sample(self):
        if not self.powered or self.spin_since is None:
            return LidarSample(self.t, 0, 0)
        ready = self.t - self.spin_since >= self.spin_up_s * S
        return LidarSample(self.t, 60_000 if ready else 0, 250)

    def run(self, seconds):
        for _ in range(seconds):
            self.t += S
            self.motor.update(self.sample(), self.recording)

    def connect(self, connected=True):
        self.motor.set_connected(connected, self.t)

    @property
    def spinning(self):
        return self.spin_since is not None


def test_packets_are_the_ones_the_sdk_sends():
    # Captured from the SDK on the Pi (2 December 2026): the header, the command and
    # its CRC. Bytes 24-29 are uninitialised memory in the SDK; we send zeros.
    stop = bytes.fromhex("55aa050a64000000200000000200000001000000" + "71bfbb9f")
    start = bytes.fromhex("55aa050a64000000200000000200000000000000" + "14d80727")
    assert motor_packet(False) == stop + bytes(6) + b"\x00\xff"
    assert motor_packet(True) == start + bytes(6) + b"\x00\xff"


def test_udp_motor_sends_to_the_l2():
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as l2:
        l2.bind(("127.0.0.1", 0))
        l2.settimeout(2)
        motor = UdpMotor(f"127.0.0.1:{l2.getsockname()[1]}")
        motor(False)
        assert l2.recv(100) == motor_packet(False)


def test_a_spinning_l2_is_stopped_at_service_start():
    b = Bench(spinning=True)
    b.run(1)
    assert b.sent == ["stop"] and not b.spinning
    b.run(60)
    assert b.sent == ["stop"]  # silent: nothing more to send


def test_a_lost_stop_is_repeated_every_five_seconds():
    b = Bench(spinning=True)
    b.deaf = True
    b.run(11)
    assert b.sent == ["stop"] * 3


def test_an_l2_powered_later_is_stopped():
    b = Bench(spinning=False, powered=False)
    b.run(10)
    assert b.sent == []
    b.powered, b.spin_since = True, b.t
    b.run(2)
    assert b.sent == ["stop"] and not b.spinning


def test_connecting_starts_the_l2_at_once_and_only_once():
    b = Bench(spinning=False)
    b.run(5)
    b.connect()
    b.run(1)
    assert b.sent == ["start"]
    b.run(120)  # 22 s of spin-up, IMU only, must not look like a fault
    assert b.sent == ["start"] and b.spinning


def test_a_start_without_an_answer_is_repeated_every_five_seconds():
    b = Bench(spinning=False)
    b.deaf = True
    b.connect()
    b.run(11)
    assert b.sent == ["start"] * 3


def test_imu_without_points_is_started_again_after_forty_seconds():
    b = Bench(spinning=False, spin_up_s=10_000)
    b.connect()
    b.run(39)
    assert b.sent == ["start"]
    b.run(3)
    assert b.sent == ["start", "start"]


def test_disconnecting_stops_after_a_minute():
    b = Bench(spinning=False)
    b.connect()
    b.run(60)
    b.connect(False)
    b.run(59)
    assert "stop" not in b.sent
    b.run(2)
    assert b.sent[-1] == "stop" and not b.spinning


def test_a_short_disconnect_does_not_stop():
    b = Bench(spinning=False)
    b.connect()
    b.run(60)
    b.connect(False)
    b.run(30)
    b.connect()
    b.run(300)
    assert b.sent == ["start"]


def test_never_stopped_while_recording_even_without_the_phone():
    b = Bench(spinning=False)
    b.connect()
    b.run(60)
    b.recording = True
    b.run(5)
    b.connect(False)
    b.run(3600)
    assert b.sent == ["start"] and b.spinning


def test_an_l2_that_falls_silent_while_recording_is_started_again():
    b = Bench(spinning=False)
    b.connect()
    b.recording = True
    b.run(60)
    b.spin_since = None
    b.run(4)
    assert b.sent == ["start", "start"] and b.spinning


def test_stops_five_minutes_after_a_session_with_the_phone_connected():
    b = Bench(spinning=False)
    b.connect()
    b.recording = True
    b.run(60)
    b.recording = False
    b.run(299)
    assert "stop" not in b.sent
    b.run(3)
    assert b.sent[-1] == "stop"


def test_stops_a_minute_after_a_session_without_the_phone():
    b = Bench(spinning=False)
    b.connect()
    b.recording = True
    b.run(60)
    b.connect(False)
    b.run(300)
    b.recording = False
    b.run(59)
    assert "stop" not in b.sent
    b.run(3)
    assert b.sent[-1] == "stop"


def test_disconnecting_never_prolongs_the_wait_after_a_session():
    b = Bench(spinning=False)
    b.connect()
    b.recording = True
    b.run(60)
    b.recording = False
    b.run(280)
    b.connect(False)  # 20 s were left
    b.run(23)
    assert b.sent[-1] == "stop"


def test_a_start_request_spins_a_waiting_l2():
    b = Bench(spinning=False)
    b.connect()
    b.recording = True
    b.run(60)
    b.recording = False
    b.run(310)
    assert not b.spinning
    b.motor.request(b.t)
    b.run(400)
    assert b.sent == ["start", "stop", "start"] and b.spinning


def test_a_network_error_is_not_raised():
    def broken(spin):
        raise OSError("network is unreachable")

    motor = MotorControl(broken, 0)
    motor.set_connected(True, 0)
    motor.update(LidarSample(S, 0, 0), False)
