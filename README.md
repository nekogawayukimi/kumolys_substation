<p align="center">
  <img src="build/icon.png" width="128" alt="Logo de Kumolys Substation">
</p>

<h1 align="center">Kumolys Substation</h1>

<p align="center">
  L'éditeur de sous-titres de <a href="https://github.com/nekogawayukimi/kumolys">Kumolys</a>, sur votre ordinateur et votre téléphone.<br>
  macOS · Windows · Linux · Android — version 1.1.6 — logiciel libre (AGPL-3.0)
</p>

<p align="center">
  <a href="https://github.com/nekogawayukimi/kumolys_substation/releases/latest"><b>Télécharger</b></a> ·
  <a href="#fonctions">Fonctions</a> ·
  <a href="#en-images">En images</a> ·
  <a href="#licence">Licence</a>
</p>

<p align="center">
  <img src="docs/captures/editeur-coedition.jpg" width="900" alt="Kumolys Substation : vidéo, forme d'onde, ligne en cours et lignes ; Léa modifie le même fichier en même temps">
</p>

Kumolys Substation sert à écrire, caler et relire des sous-titres, pour l'animation, la
télévision, les plateformes ou le sous-titrage pour sourds et malentendants. L'app ouvre les
fichiers de votre ordinateur et ceux de votre instance Kumolys, qu'elle **modifie à plusieurs en
temps réel** avec les autres personnes de l'équipe, qu'elles travaillent dans l'app ou dans le
navigateur. Tout le reste tourne sur votre machine : vidéo, transcription, OCR, correcteur.

Ses raccourcis, son lecteur et son fichier de projet reprennent ceux d'Aegisub et de Moetomo :
on y retrouve tout de suite ses habitudes.

## Fonctions

- **Fichiers ASS, SSA, SRT, WebVTT, TTML2 et DFXP**, ouverts depuis l'ordinateur ou depuis une instance
  Kumolys (dossier personnel, partages, dossiers de groupe et dossiers serveur), export en
  XML (USF) et TXT.
- **Co-édition avec une instance Kumolys** : chacun voit les lignes que les autres modifient,
  sans verrou ni conflit ; l'enregistrement est automatique et Ctrl+S l'impose tout de suite.
- **Lecteur vidéo avec FFmpeg embarqué** : H.264, H.265, AV1, VP9, AC-3, DTS, Opus, AAC, PCM,
  MP4 et MKV ; forme d'onde, spectrogramme, calage sur la voix et aimant sur les images clés.
- **Boutons [▶] et ▶ toujours visibles** (lire la ligne, ou continuer au-delà), temps en images
  dès qu'une vidéo est chargée, flèches du clavier pour avancer image par image.
- **Panneaux déplaçables** (dispositions Classique, Calage, Positionnement, Relecture) et
  **panneau ASS** pour placer, tourner et mettre à l'échelle le texte directement sur la vidéo.
- **Transcription Whisper en local**, avec la puissance de l'ordinateur (processeur, Metal, CUDA
  ou Vulkan) ; les modèles se téléchargent à la demande.
- **OCR des sous-titres incrustés**, d'après VideOCR : une ou deux zones, plus de 100 langues,
  file d'attente ; PaddleOCR tourne sur l'ordinateur.
- **Traduction par IA** avec votre propre clé d'API, gardée dans le trousseau du système.
- **Correcteur** d'orthographe, de grammaire et de typographie (français, anglais, espagnol,
  italien), avec les règles de la syntaxe française et des contrôles de CPS.
- **Copier, couper et coller des lignes** et clic droit sur la grille comme dans Aegisub
  (insérer avant ou après, dupliquer, scinder, fusionner, coller par-dessus…).
- **Projet Aegisub** : la section `[Aegisub Project Garbage]` des fichiers .ass est lue et écrite
  (vidéo rouverte toute seule, ligne active, position dans la vidéo).
- **Gestionnaire de styles, en-tête du script, polices** de l'ordinateur et de Kumolys Fonts,
  avec « Collecter les polices » pour livrer un projet complet.
- **Raccourcis de Moetomo et d'Aegisub**, personnalisables (contextes, profils, import de
  `hotkey.json`).
- **Mises à jour automatiques**, signées (Ed25519) et vérifiées avant l'installation.

## En images

**L'accueil : projets récents, modèles et fichiers de l'instance**

<p align="center">
  <img src="docs/captures/accueil.jpg" width="900" alt="Accueil de Kumolys Substation : projets récents, nouveaux projets à partir d'un modèle, sources de l'ordinateur et de l'instance">
</p>

**Le panneau ASS, pour placer le texte sur la vidéo**

<p align="center">
  <img src="docs/captures/panneau-ass.jpg" width="900" alt="Panneau ASS : position, alignement, rotation, échelle et police de la ligne, avec les outils sur la vidéo">
</p>

**OCR des sous-titres incrustés et traduction par IA**

<p align="center">
  <img src="docs/captures/ocr.jpg" width="49%" alt="Extraire les sous-titres incrustés (OCR) : zone sur la vidéo, langue, plage et modèles">
  <img src="docs/captures/traduction-ia.jpg" width="49%" alt="Préférences › Traduction IA : fournisseur, modèle et clé d'API gardée dans le trousseau">
</p>

_Captures de la version 1.1.5 sous Linux, connectée à une instance Kumolys de démonstration où
Yukimi et Léa travaillent sur le même fichier._

## Télécharger

Les installateurs sont dans les [**Releases**](https://github.com/nekogawayukimi/kumolys_substation/releases/latest) de ce dépôt :

| Système                             | Fichier                                                    |
| ----------------------------------- | ---------------------------------------------------------- |
| **Windows 10 et 11** (x64, ARM64)   | `Kumolys-Substation-…-win-x64.exe`, `…-win-arm64.exe`      |
| **macOS** (Apple Silicon, Intel)    | `Kumolys-Substation-…-mac-arm64.dmg`, `…-mac-x64.dmg`      |
| **Linux** (x86-64, ARM64)           | `.AppImage`, `.deb` (Debian, Ubuntu) ou `.rpm` (Fedora…)   |
| **Android** (téléphone et tablette) | `kumolys-substation-….apk`, dans les versions `android-v…` |

- **Premier lancement** : connectez-vous une fois à votre instance Kumolys (le navigateur s'ouvre,
  l'app ne voit jamais votre mot de passe). Ensuite l'app marche aussi hors connexion, tant
  qu'elle s'est connectée à une instance dans les 6 derniers mois.
- **macOS** : l'application n'est pas signée par un compte développeur Apple. Au premier
  lancement, ouvrez-la par clic droit › Ouvrir, puis « Ouvrir quand même ».
- **Android** : pas de Play Store ; autorisez « Installer des applis inconnues » pour votre
  navigateur ou votre gestionnaire de fichiers.

## Android (téléphone et tablette)

L'APK est construite avec [Capacitor](https://capacitorjs.com) à partir de la même interface : sur téléphone, l'éditeur passe en une colonne (vidéo et forme d'onde en haut, lignes en cartes, écran « Ligne N » pour éditer et caler, mode calage en tournant le téléphone) ; sur tablette, il garde les panneaux de l'ordinateur.

- Connexion à une instance comme sur ordinateur (navigateur du téléphone, retour sur 127.0.0.1), jeton d'appareil chiffré par l'Android Keystore.
- Instance avec son propre certificat : installez-le dans Android (Paramètres › Sécurité › Chiffrement et identifiants).

```sh
npm run android                  # construit l'interface et la copie dans android/
cd android && ./gradlew assembleDebug
```

L'APK de version est signée par une clé locale : `android/keystore.properties` (`storeFile`, `storePassword`, `keyAlias`, `keyPassword`), jamais dans le dépôt, ou les variables `KUMOLYS_KEYSTORE…`. Comme la clé des mises à jour du bureau, elle est gardée en copie chiffrée (scrypt + AES-256-GCM) : `node scripts/android-key.mjs generate <copie.json>` la crée, `node scripts/android-key.mjs restore <copie.json> android` la remet en place. En CI, la copie va dans le secret `KUMOLYS_ANDROID_KEY_BACKUP` et sa phrase secrète dans `KUMOLYS_ANDROID_KEY_PASSPHRASE` ; sans eux, seule l'APK de débogage est construite. La CI GitHub (`.github/workflows/android.yml`) construit l'APK, l'essaie dans un émulateur (téléphone et tablette) et publie les captures sur la branche `ci/android-captures`.

## Licence

Le code est publié sous licence **GNU Affero General Public License v3.0 uniquement** (AGPL-3.0-only), voir [LICENSE](LICENSE).

Le nom **Kumolys**, le nom **Kumolys Substation** et leurs logos sont des marques protégées : la licence du code ne donne aucun droit sur elles, voir [TRADEMARK.md](TRADEMARK.md).

### Programmes tiers livrés avec l'app

Ces programmes sont des exécutables séparés, lancés par l'app ; ils gardent leur propre licence :

| Programme                                                            | Rôle                                                                                        | Licence                                                                                                 | Sources                                                                                                                                                                                                                           |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [FFmpeg](https://ffmpeg.org) (ffmpeg, ffprobe)                       | lecture de tous les formats vidéo et audio, copies lisibles, forme d'onde, son pour Whisper | **LGPL 2.1 ou ultérieure** : build sans `--enable-gpl` ni `--enable-nonfree`, donc sans libx264/libx265 | Windows et Linux : [BtbN/FFmpeg-Builds](https://github.com/BtbN/FFmpeg-Builds) (build `lgpl`, somme SHA-256 vérifiée) ; macOS : compilé depuis [ffmpeg.org](https://ffmpeg.org/download.html) par `scripts/build-ffmpeg-macos.sh` |
| [whisper.cpp](https://github.com/ggml-org/whisper.cpp) (whisper-cli) | transcription locale                                                                        | **MIT**                                                                                                 | compilé par `scripts/build-whisper.sh` (variantes processeur, Metal, CUDA, Vulkan)                                                                                                                                                |
| Modèles Whisper (ggml)                                               | téléchargés à la demande, jamais inclus dans l'installateur                                 | **MIT** (OpenAI Whisper)                                                                                | [huggingface.co/ggerganov/whisper.cpp](https://huggingface.co/ggerganov/whisper.cpp), empreinte SHA-1 publiée par whisper.cpp vérifiée                                                                                            |

### OCR des sous-titres incrustés

L'OCR reprend l'algorithme de [VideOCR](https://github.com/timminator/VideOCR) (**MIT**, © timminator),
réécrit en TypeScript ; son interface (PySimpleGUI) et le mode Google Lens ne sont pas repris.

| Composant                                                                                                                                           | Rôle                                                           | Licence                                                        |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | -------------------------------------------------------------- |
| [ONNX Runtime](https://github.com/microsoft/onnxruntime) (`onnxruntime-node`, DirectML sous Windows)                                                | exécute les modèles PaddleOCR                                  | **MIT**                                                        |
| Modèles [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) PP-OCRv6 / PP-OCRv5, conversion ONNX [RapidOCR](https://github.com/RapidAI/RapidOCR) | détection et reconnaissance du texte, téléchargés à la demande | **Apache-2.0**                                                 |
| Dictionnaires de [wordninja-enhanced](https://github.com/timminator/wordninja-enhanced)                                                             | espaces manquants (anglais, français, allemand…)               | **MIT** ; listes de mots du Leipzig Corpora Collection (CC BY) |
| [opencc-js](https://github.com/nk2028/opencc-js)                                                                                                    | chinois traditionnel → simplifié                               | **MIT** et **Apache-2.0** (dictionnaires OpenCC)               |

Les modèles sont copiés dans la version publiée `ocr-models-1` du dépôt (action « Publier les
modèles OCR », `.github/workflows/ocr-models.yml`) ; l'app vérifie leur empreinte SHA-256 et
prend l'original sur ModelScope si la copie manque.

Les textes de licence sont copiés à côté des programmes (`FFMPEG-LICENSE.txt`, `WHISPER-LICENSE.txt`)
et l'adresse exacte des sources utilisées dans `FFMPEG-SOURCE.txt`. Les copies vidéo H.264 passent
par l'encodeur du système (VideoToolbox, Media Foundation, NVENC, Quick Sync, AMF, VA-API) ou
OpenH264 ; sans lui, en VP9 (libvpx, BSD). Rien n'est sous GPL : l'ensemble reste compatible
avec l'AGPL-3.0 de l'app.

### Correcteur

Le correcteur utilise [LanguageTool](https://github.com/languagetool-org/languagetool) (**LGPL-2.1**),
livré avec l'app et lancé hors ligne avec un Java minimal (OpenJDK, **GPL-2.0 avec exception
Classpath**), construits par `scripts/build-grammar.sh`.

## Contribuer

Les contributions sont acceptées après signature de l'accord de contribution, voir [CONTRIBUTING.md](CONTRIBUTING.md) et [CLA.md](CLA.md).

**English.** Kumolys Substation is a desktop (macOS, Windows, Linux) and Android subtitle editor for Kumolys. It opens local ASS/SRT/VTT/TTML2 files and co-edits files stored on a Kumolys instance in real time. Video playback (bundled FFmpeg), Whisper transcription, burned-in subtitle OCR and the grammar checker all run locally; AI translation uses your own API key, kept in the system keychain. Downloads are in the [Releases](https://github.com/nekogawayukimi/kumolys_substation/releases/latest). Code licensed under AGPL-3.0-only; the Kumolys names and logos are trademarks (see TRADEMARK.md). Contributions require signing the CLA.

## Développement

```sh
npm install
npm run sync -- ../kumolys   # copie l’interface de Substation depuis un clone de Kumolys
npm run dev       # lance l'app avec rechargement
npm run typecheck && npm test
npm run build
node scripts/fetch-binaries.mjs   # FFmpeg LGPL de ce système dans vendor/bin/
scripts/build-whisper.sh          # whisper.cpp (cpu, + metal sous macOS)
```

Sans `vendor/bin/`, l'app cherche FFmpeg dans `KUMOLYS_BIN_DIR` puis dans le `PATH`.

Le dossier `kumolys/` est une copie synchronisée du code de Kumolys (voir `kumolys/SYNC.json`
pour le commit d'origine) : ne pas le modifier à la main, faire la modification dans Kumolys
puis relancer `npm run sync`.
