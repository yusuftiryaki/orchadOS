# syntax=docker/dockerfile:1
# orchadOS simulation runtime: ROS 2 Jazzy + Gazebo Harmonic (ros-jazzy-ros-gz) + the
# pipeline's scene, scenario and scoring command line (orchados-pipeline, extra "sim").
#
# The build context is a staged folder, not the repository: deploy/sim/stage.sh writes it
# (this Dockerfile, entrypoint.sh, the pipeline wheel and its pinned requirements). A
# simulation package's tools/ folder is the same staged folder, so a buyer builds the
# identical image without our repository:
#
#   deploy/sim/stage.sh build/sim-context && docker build -t orchados-sim build/sim-context
#   docker build -t orchados-sim <package>/tools            # buyer, from a package
#
# Run (package read-only, outputs to a writable folder): see deploy/sim/README.md.
#
#   docker run --rm -v <pkg>:/pkg:ro -v <out>:/out orchados-sim quickstart
#
# Own robot: the ROS 2 package orchados_sim (services/sim-ros/orchados_sim) is built into
# /opt/orchados/sim_ws; the entry point's `robot` and `example` commands launch it. A
# buyer's robot packages (meshes, xacro, controllers) go into a ROS 2 workspace at
# /opt/orchados/robot_ws in a derived image (`FROM orchados-sim`); the entry point sources
# it after sim_ws when /opt/orchados/robot_ws/install/setup.bash exists.

FROM ghcr.io/astral-sh/uv:0.11.32 AS uv

FROM ros:jazzy-ros-base

ARG DEBIAN_FRONTEND=noninteractive
# ros-jazzy-ros-gz brings Gazebo Harmonic through the ROS vendor packages (gz_sim_vendor,
# gz_tools_vendor, gz_transport_vendor ... with the gz Python bindings), the pairing ROS 2
# Jazzy supports. ROS_GZ_PACKAGES can narrow it, e.g. to
# "ros-jazzy-ros-gz-sim ros-jazzy-ros-gz-bridge" (no demos, no RViz).
ARG ROS_GZ_PACKAGES="ros-jazzy-ros-gz"
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        ${ROS_GZ_PACKAGES} \
        ros-jazzy-xacro \
        ros-jazzy-robot-state-publisher \
        ros-jazzy-rosbag2-storage-mcap \
        python3-colcon-common-extensions \
        python3-venv \
        tini \
    && rm -rf /var/lib/apt/lists/*

COPY --from=uv /uv /usr/local/bin/uv

# The pipeline in its own environment on the system Python 3.12. System site packages stay
# visible so the gz Python bindings of the vendor packages (if present) are importable;
# otherwise `sim drive` falls back to `gz topic` subprocesses.
ENV VIRTUAL_ENV=/opt/orchados/venv \
    UV_NO_CACHE=1 \
    UV_PYTHON_DOWNLOADS=never
COPY requirements.txt /opt/orchados/dist/
# Optional build secret `extra_ca`: a CA bundle for builds behind a TLS-inspecting proxy
# (docker build --secret id=extra_ca,src=ca.pem). Not needed on CI.
RUN --mount=type=secret,id=extra_ca,required=false \
    if [ -s /run/secrets/extra_ca ]; then export SSL_CERT_FILE=/run/secrets/extra_ca; fi \
    && uv venv --system-site-packages --python /usr/bin/python3.12 "$VIRTUAL_ENV" \
    && uv pip install --python "$VIRTUAL_ENV/bin/python" -r /opt/orchados/dist/requirements.txt
# orchados_sim (own robot in a scene) with the system Python and ROS 2, like any ROS 2
# package; it does not import the pipeline (it calls `orchados-pipeline sim run-from-bag`).
COPY orchados_sim /opt/orchados/sim_ws/src/orchados_sim
RUN bash -c 'source /opt/ros/jazzy/setup.bash && cd /opt/orchados/sim_ws \
      && colcon build --merge-install --install-base install \
      && rm -rf build log'
# The pipeline itself last: a code change rebuilds only this layer.
COPY *.whl /opt/orchados/dist/
RUN uv pip install --python "$VIRTUAL_ENV/bin/python" --no-deps --offline /opt/orchados/dist/*.whl \
    && rm -rf /opt/orchados/dist

# sim drive starts its Gazebo bridge with `python -I`, which ignores PYTHONPATH, where the
# ROS setup script puts the vendor packages' gz bindings: a .pth file makes them visible
# to the environment's interpreter in isolated mode too (the libraries still come from
# LD_LIBRARY_PATH, which the entry point sets by sourcing the ROS setup script).
RUN bash -c 'source /opt/ros/jazzy/setup.bash \
      && echo "$PYTHONPATH" | tr ":" "\n" | grep "/opt/ros/jazzy/opt/gz_.*_vendor/lib/python" \
      > "$VIRTUAL_ENV/lib/python3.12/site-packages/gz_vendor.pth" \
      && "$VIRTUAL_ENV/bin/python" -I -c "import gz.transport13, gz.msgs10.twist_pb2"'

COPY entrypoint.sh /opt/orchados/entrypoint.sh
RUN chmod 0755 /opt/orchados/entrypoint.sh \
    && mkdir -p /opt/orchados/robot_ws /pkg /out

ENV PATH=/opt/orchados/venv/bin:$PATH \
    ORCHADOS_PKG=/pkg \
    ORCHADOS_OUT=/out \
    ORCHADOS_ROBOT_WS=/opt/orchados/robot_ws \
    ORCHADOS_SIM_WS=/opt/orchados/sim_ws \
    HOME=/tmp/home
LABEL org.opencontainers.image.title="orchados-sim" \
      org.opencontainers.image.description="orchadOS orchard simulation package runtime (ROS 2 Jazzy, Gazebo Harmonic)"

WORKDIR /out
ENTRYPOINT ["/usr/bin/tini", "--", "/opt/orchados/entrypoint.sh"]
CMD ["help"]
