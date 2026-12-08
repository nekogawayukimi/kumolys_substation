#!/usr/bin/env bash
# Compile whisper.cpp (MIT) pour l'app : une variante par accélération, rangée dans
# vendor/bin/<système>-<processeur>/whisper/<variante>/whisper-cli.
#   scripts/build-whisper.sh [cpu] [vulkan] [cuda] [metal]
# Par défaut : cpu, plus metal sous macOS. CUDA demande le kit NVIDIA, Vulkan le SDK Vulkan.
set -euo pipefail
WHISPER_VERSION="${WHISPER_VERSION:-v1.9.6}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
case "$(uname -s)" in
  Darwin) OS=darwin ;;
  Linux) OS=linux ;;
  MINGW*|MSYS*|CYGWIN*) OS=win32 ;;
  *) echo "Système non pris en charge" >&2; exit 1 ;;
esac
case "$(uname -m)" in
  x86_64|amd64) ARCH=x64 ;;
  arm64|aarch64) ARCH=arm64 ;;
  *) echo "Processeur non pris en charge" >&2; exit 1 ;;
esac
VARIANTS=("$@")
if [ ${#VARIANTS[@]} -eq 0 ]; then
  VARIANTS=(cpu)
  [ "$OS" = darwin ] && VARIANTS+=(metal)
fi
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
git clone --depth 1 --branch "$WHISPER_VERSION" https://github.com/ggml-org/whisper.cpp "$WORK/src"
DEST="$ROOT/vendor/bin/$OS-$ARCH/whisper"
mkdir -p "$DEST"
for v in "${VARIANTS[@]}"; do
  flags=(-DBUILD_SHARED_LIBS=OFF -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=OFF -DCMAKE_BUILD_TYPE=Release)
  case "$v" in
    cpu) flags+=(-DGGML_METAL=OFF -DGGML_CUDA=OFF -DGGML_VULKAN=OFF) ;;
    metal) flags+=(-DGGML_METAL=ON -DGGML_METAL_EMBED_LIBRARY=ON) ;;
    cuda) flags+=(-DGGML_CUDA=ON) ;;
    vulkan) flags+=(-DGGML_VULKAN=ON) ;;
    *) echo "Variante inconnue : $v" >&2; exit 1 ;;
  esac
  cmake -S "$WORK/src" -B "$WORK/build-$v" "${flags[@]}"
  cmake --build "$WORK/build-$v" --config Release -j --target whisper-cli
  mkdir -p "$DEST/$v"
  exe=whisper-cli; [ "$OS" = win32 ] && exe=whisper-cli.exe
  cp "$(find "$WORK/build-$v" -name "$exe" -type f | head -n1)" "$DEST/$v/$exe"
done
cp "$WORK/src/LICENSE" "$DEST/WHISPER-LICENSE.txt"
echo "${WHISPER_VERSION#v}" > "$DEST/VERSION"
echo "→ $DEST (${VARIANTS[*]})"
