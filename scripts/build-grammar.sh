#!/usr/bin/env bash
# Construit le correcteur de Substation (LanguageTool, français, anglais, espagnol, italien)
# dans vendor/grammar, avec le Java minimal (jlink) de cette machine : electron-builder le
# livre dans les ressources de l'app (grammar/), lancé hors ligne par src/main/grammar.ts.
# Il faut un JDK 17 ou plus récent ; Maven est pris dans le PATH, sinon téléchargé depuis
# Maven Central (machines ARM de GitHub Actions, qui n'en ont pas).
#
#   scripts/build-grammar.sh
set -Eeuo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MAVEN_VERSION=3.9.9
MAVEN_SHA512=a555254d6b53d267965a3404ecb14e53c3827c09c3b94b5678835887ab404556bfaf78dcfe03ba76fa2508649dca8531c74bca4d5846513522404d48e8c4ac8b

if ! command -v mvn >/dev/null; then
  tools="$ROOT/vendor/maven"
  if [[ ! -x "$tools/apache-maven-$MAVEN_VERSION/bin/mvn" ]]; then
    mkdir -p "$tools"
    archive="$tools/maven.tar.gz"
    curl -fsSL -o "$archive" \
      "https://repo1.maven.org/maven2/org/apache/maven/apache-maven/$MAVEN_VERSION/apache-maven-$MAVEN_VERSION-bin.tar.gz"
    echo "$MAVEN_SHA512  $archive" | sha512sum -c - >/dev/null 2>&1 ||
      echo "$MAVEN_SHA512  $archive" | shasum -a 512 -c - >/dev/null
    tar -xzf "$archive" -C "$tools"
    rm -f "$archive"
  fi
  export PATH="$tools/apache-maven-$MAVEN_VERSION/bin:$PATH"
fi

bash "$ROOT/kumolys/grammar-engine/build.sh" --jre "$ROOT/vendor/grammar"

