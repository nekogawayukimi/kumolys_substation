#!/usr/bin/env bash
# FFmpeg LGPL pour macOS (aucun build LGPL n'est publié) : sans --enable-gpl ni
# --enable-nonfree, avec VideoToolbox (encodeur H.264 du système), libopus et libvpx.
# Rangé dans vendor/bin/darwin-<processeur>/.
#
# Autonome (1.1.1) : opus et libvpx sont compilés ici en bibliothèques statiques et liés dans
# ffmpeg/ffprobe, sans rien prendre de Homebrew. La 1.1.0 dépendait de
# /opt/homebrew/opt/openh264/lib/libopenh264.8.dylib, absent chez qui n'a pas Homebrew : la
# copie lisible échouait. OpenH264 n'est plus utile sous macOS (VideoToolbox, sinon VP9).
# Outils de compilation seulement : brew install nasm pkg-config
set -euo pipefail
FFMPEG_VERSION="${FFMPEG_VERSION:-9.1}"
OPUS_VERSION="${OPUS_VERSION:-1.5.2}"
VPX_VERSION="${VPX_VERSION:-v1.16.0}"
# macOS le plus ancien pris en charge par Electron 45.
export MACOSX_DEPLOYMENT_TARGET="${MACOSX_DEPLOYMENT_TARGET:-12.0}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ARCH=$([ "$(uname -m)" = arm64 ] && echo arm64 || echo x64)
JOBS="$(sysctl -n hw.ncpu)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
PREFIX="$WORK/prefix"
mkdir -p "$PREFIX"
# Aucune bibliothèque de Homebrew ne doit être trouvée : seules celles compilées ici.
export PKG_CONFIG_LIBDIR="$PREFIX/lib/pkgconfig"
export PKG_CONFIG_PATH=
export CFLAGS="-mmacosx-version-min=$MACOSX_DEPLOYMENT_TARGET"
export LDFLAGS="-mmacosx-version-min=$MACOSX_DEPLOYMENT_TARGET"

# Opus (BSD), statique.
curl -fsSL "https://downloads.xiph.org/releases/opus/opus-$OPUS_VERSION.tar.gz" -o "$WORK/opus.tar.gz"
tar -xzf "$WORK/opus.tar.gz" -C "$WORK"
(cd "$WORK/opus-$OPUS_VERSION" &&
  ./configure --prefix="$PREFIX" --disable-shared --enable-static --disable-doc \
    --disable-extra-programs &&
  make -j"$JOBS" && make install)

# libvpx (BSD), statique.
git clone --depth 1 --branch "$VPX_VERSION" https://github.com/webmproject/libvpx "$WORK/libvpx"
(cd "$WORK/libvpx" &&
  ./configure --prefix="$PREFIX" --disable-shared --enable-static --enable-pic \
    --disable-examples --disable-tools --disable-docs --disable-unit-tests \
    --enable-vp9-highbitdepth &&
  make -j"$JOBS" && make install)

curl -fsSL "https://ffmpeg.org/releases/ffmpeg-$FFMPEG_VERSION.tar.xz" -o "$WORK/ffmpeg.tar.xz"
tar -xJf "$WORK/ffmpeg.tar.xz" -C "$WORK"
cd "$WORK/ffmpeg-$FFMPEG_VERSION"
# --disable-autodetect : rien n'est ajouté selon ce qui traîne sur la machine (SDL, xz, libass…
# de Homebrew). Seules les bibliothèques du système (/usr/lib, /System) restent dynamiques.
./configure --disable-doc --disable-ffplay --disable-debug --disable-network \
  --disable-autodetect --pkg-config-flags=--static \
  --extra-cflags="-I$PREFIX/include $CFLAGS" --extra-ldflags="-L$PREFIX/lib $LDFLAGS" \
  --extra-libs=-liconv \
  --enable-zlib --enable-bzlib --enable-iconv \
  --enable-videotoolbox --enable-audiotoolbox \
  --enable-libopus --enable-libvpx
make -j"$JOBS"
DEST="$ROOT/vendor/bin/darwin-$ARCH"
mkdir -p "$DEST"
cp ffmpeg ffprobe "$DEST/"
cp COPYING.LGPLv2.1 "$DEST/FFMPEG-LICENSE.txt"
{
  echo "https://ffmpeg.org/releases/ffmpeg-$FFMPEG_VERSION.tar.xz"
  echo "opus $OPUS_VERSION, libvpx $VPX_VERSION (statiques), macOS $MACOSX_DEPLOYMENT_TARGET et plus"
} > "$DEST/FFMPEG-SOURCE.txt"
# Vérification : aucune bibliothèque hors du système.
node "$ROOT/scripts/check-binaries.mjs" "$DEST"
echo "→ $DEST"
