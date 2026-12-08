#!/usr/bin/env bash
# FFmpeg LGPL pour macOS (aucun build LGPL n'est publié) : sans --enable-gpl ni
# --enable-nonfree, avec VideoToolbox (encodeur H.264 du système), libopus, libvpx et
# OpenH264 (BSD). Rangé dans vendor/bin/darwin-<processeur>/.
#   brew install nasm pkg-config opus libvpx openh264
set -euo pipefail
FFMPEG_VERSION="${FFMPEG_VERSION:-9.1}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ARCH=$([ "$(uname -m)" = arm64 ] && echo arm64 || echo x64)
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
curl -fsSL "https://ffmpeg.org/releases/ffmpeg-$FFMPEG_VERSION.tar.xz" -o "$WORK/ffmpeg.tar.xz"
tar -xJf "$WORK/ffmpeg.tar.xz" -C "$WORK"
cd "$WORK/ffmpeg-$FFMPEG_VERSION"
./configure --disable-doc --disable-ffplay --disable-debug --disable-network \
  --enable-videotoolbox --enable-audiotoolbox --enable-libopus --enable-libvpx --enable-libopenh264
make -j"$(sysctl -n hw.ncpu)"
DEST="$ROOT/vendor/bin/darwin-$ARCH"
mkdir -p "$DEST"
cp ffmpeg ffprobe "$DEST/"
cp COPYING.LGPLv2.1 "$DEST/FFMPEG-LICENSE.txt"
echo "https://ffmpeg.org/releases/ffmpeg-$FFMPEG_VERSION.tar.xz" > "$DEST/FFMPEG-SOURCE.txt"
echo "→ $DEST"
