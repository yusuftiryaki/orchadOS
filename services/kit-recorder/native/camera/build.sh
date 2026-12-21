#!/usr/bin/env bash
# Builds orchados-camera against Insta360's Camera SDK (not in this repo).
#   ./build.sh <unpacked CameraSDK directory> [out-dir]      (default out: ./build)
# The SDK package must match this machine's architecture (on the kit's Pi: the
# aarch64 / gcc-arm package). Installs <out>/orchados-camera and
# <out>/lib/libCameraSDK.so; the binary finds it through rpath $ORIGIN/lib.
set -euo pipefail

sdk="${1:?usage: $0 <unpacked CameraSDK directory> [out-dir]}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
out="${2:-$here/build}"

[[ -f "$sdk/include/camera/camera.h" ]] || { echo "no include/camera/camera.h under $sdk" >&2; exit 1; }
[[ -f "$sdk/lib/libCameraSDK.so" ]] || { echo "no lib/libCameraSDK.so under $sdk" >&2; exit 1; }

# The ELF header's e_machine (bytes 18-19): 3e 00 = x86-64, b7 00 = aarch64.
want="$(uname -m)"
have="$(od -An -tx1 -j18 -N2 "$sdk/lib/libCameraSDK.so" | tr -d ' \n')"
case "$want:$have" in
  x86_64:3e00 | aarch64:b700) ;;
  *) echo "libCameraSDK.so is machine $have, this machine is $want: wrong SDK package" >&2; exit 1 ;;
esac

mkdir -p "$out/lib"
cp "$sdk/lib/libCameraSDK.so" "$out/lib/"
g++ -std=c++14 -O2 -Wall -o "$out/orchados-camera" "$here/orchados_camera.cpp" \
  -I"$sdk/include" -L"$out/lib" -lCameraSDK -pthread -Wl,-rpath,'$ORIGIN/lib'
echo "built $out/orchados-camera"
