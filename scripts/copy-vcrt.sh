#!/usr/bin/env bash
# Copie les bibliothèques d'exécution de Visual C++ (dossier Redist de Visual Studio) dans
# vendor/vcrt/<processeur>/, livrées à la racine de l'app Windows (electron-builder.yml).
#   scripts/copy-vcrt.sh x64|arm64
set -euo pipefail
ARCH="${1:?x64 ou arm64}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VS="$("/c/Program Files (x86)/Microsoft Visual Studio/Installer/vswhere.exe" -latest -products '*' -property installationPath | tr -d '\r')"
VS="$(cygpath -u "$VS")"
CRT="$(find "$VS/VC/Redist/MSVC" -maxdepth 3 -type d -path "*/$ARCH/Microsoft.VC14*.CRT" | sort -V | tail -n1)"
[ -n "$CRT" ] || { echo "Microsoft.VC14x.CRT introuvable pour $ARCH" >&2; exit 1; }
DEST="$ROOT/vendor/vcrt/$ARCH"
mkdir -p "$DEST"
cp "$CRT"/*.dll "$DEST/"
echo "→ $DEST ($(ls "$DEST" | tr '\n' ' '))"
