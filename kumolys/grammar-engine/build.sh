#!/usr/bin/env bash
# Construit le correcteur de Kumolys Substation (LanguageTool + petit serveur local, voir
# src/main/java/li/kumolys/grammar/Main.java) dans grammar/ à la racine du dépôt :
#   grammar/lib/*.jar   le serveur et ses dépendances (LanguageTool, français, anglais,
#                       espagnol, italien), identiques sur toutes les machines
#   grammar/jre/        Java minimal (jlink) pour la machine de construction, si --jre
# build-release.sh met ce dossier dans l'archive ; Kumolys le lance comme processus enfant.
# Il faut un JDK 17 ou plus récent et Maven.
#
#   vendor/grammar/build.sh [--jre] [DOSSIER_DE_SORTIE]
set -Eeuo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
WITH_JRE=0
if [[ "${1:-}" == "--jre" ]]; then WITH_JRE=1; shift; fi
OUT="${1:-$ROOT/grammar}"

command -v mvn >/dev/null || { echo "Maven (mvn) est nécessaire." >&2; exit 1; }
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
cp -r "$HERE/pom.xml" "$HERE/src" "$WORK/"
# Maven ne sert qu'à récupérer LanguageTool et ses dépendances ; la compilation se fait avec javac.
(cd "$WORK" && mvn -q -B dependency:copy-dependencies -DincludeScope=runtime \
  -DoutputDirectory=target/lib)
mkdir -p "$WORK/classes"
# Windows (Git Bash) : un chemin contenant « * » n'est pas converti pour javac, d'où un chemin
# Windows écrit à la main.
CLASSPATH_LIB="$WORK/target/lib/*"
if command -v cygpath >/dev/null; then CLASSPATH_LIB="$(cygpath -w "$WORK/target/lib")\\*"; fi
javac --release 17 -encoding UTF-8 -cp "$CLASSPATH_LIB" -d "$WORK/classes" \
  "$WORK"/src/main/java/li/kumolys/grammar/*.java
printf 'Main-Class: li.kumolys.grammar.Main\n' >"$WORK/manifest.txt"
jar --create --file "$WORK/target/kumolys-grammar.jar" --manifest "$WORK/manifest.txt" -C "$WORK/classes" .

rm -rf "$OUT"
mkdir -p "$OUT/lib"
cp "$WORK/target/kumolys-grammar.jar" "$WORK"/target/lib/*.jar "$OUT/lib/"
cp "$HERE/README.md" "$OUT/"

if [[ "$WITH_JRE" == 1 ]]; then
  # Modules relevés avec jdeps sur lib/ (LanguageTool, Jackson, serveur HTTP du JDK).
  jlink --add-modules java.base,java.logging,java.xml,java.desktop,java.naming,java.sql,java.management,java.net.http,jdk.httpserver,jdk.unsupported,jdk.crypto.ec,jdk.zipfs \
    --strip-debug --no-header-files --no-man-pages --compress=zip-6 --output "$OUT/jre"
  # Java tourne sans interface (-Djava.awt.headless=true) : bibliothèques graphiques et son
  # retirées, elles demanderaient X11, libjpeg, libpng… absents des serveurs.
  for lib in jawt awt_xawt splashscreen jsound fontmanager javajpeg lcms; do
    rm -f "$OUT/jre/lib/lib$lib".{so,dylib} "$OUT/jre/bin/$lib.dll"
  done
  # Linux : le Java copié vient de la machine de construction et exige sa version de glibc.
  # Construit sur un système trop récent (glibc 2.38+), il ne démarre pas sur Ubuntu 22.04
  # (glibc 2.35) : le correcteur retombe alors sur l'orthographe seule. Construire sur
  # Ubuntu 22.04 (ou Debian 12), par exemple dans un conteneur.
  if [[ "$(uname -s)" == Linux ]] && command -v objdump >/dev/null; then
    need="$(objdump -T "$OUT"/jre/bin/java "$OUT"/jre/lib/*.so "$OUT"/jre/lib/server/*.so 2>/dev/null |
      grep -o 'GLIBC_[0-9.]*' | sed 's/GLIBC_//' | sort -uV | tail -n 1)"
    if [[ -n "$need" && "$(printf '%s\n2.35\n' "$need" | sort -V | tail -n 1)" != 2.35 ]]; then
      echo "Ce Java exige glibc $need : il ne démarrera pas sur Ubuntu 22.04 (2.35)." >&2
      echo "Construisez le correcteur sur Ubuntu 22.04 (KUMOLYS_GRAMMAR_ANY_GLIBC=1 pour passer outre)." >&2
      [[ "${KUMOLYS_GRAMMAR_ANY_GLIBC:-0}" == 1 ]] || exit 1
    fi
  fi
fi
echo "Correcteur prêt dans $OUT ($(du -sh "$OUT" | cut -f1))"
