# Correcteur de Kumolys Substation

Orthographe, grammaire, typographie et style en français, anglais, espagnol et italien, grâce à
[LanguageTool](https://languagetool.org) 6.8 (LGPL-2.1 ou plus récente), entièrement local.

`Main.java` est un petit serveur HTTP qui n'écoute que sur 127.0.0.1 et exige un jeton
(`KUMOLYS_GRAMMAR_TOKEN`). Kumolys le démarre à la première vérification et l'arrête après
10 minutes sans demande. Il utilise `grammar/jre/bin/java` s'il existe, sinon le Java 17+ du
système. Sans Java, Substation revient au vérificateur d'orthographe Hunspell.

Construction : `vendor/grammar/build.sh --jre` (JDK 17+ et Maven).
