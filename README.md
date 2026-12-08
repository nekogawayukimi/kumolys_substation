# Kumolys Substation

Éditeur de sous-titres pour ordinateur (macOS, Windows, Linux) et Android, compagnon de [Kumolys](https://github.com/nekogawayukimi/kumolys). Version 1.1.0, numérotée indépendamment de Kumolys.

> Projet en cours de construction : ce dépôt reçoit le code au fur et à mesure.

## Ce que fait l'application

- Ouvre et enregistre les fichiers **ASS, SRT, VTT et TTML2** de l'ordinateur.
- Se connecte à une **instance Kumolys** : ouverture et **co-édition en temps réel** des fichiers personnels, de groupe, partagés et des dossiers serveur. Une connexion à une instance au moins tous les 6 mois est nécessaire pour utiliser l'application.
- Lecteur vidéo avec **FFmpeg embarqué** (H.264, H.265, AV1, VP9, AC-3, DTS, Opus, AAC, PCM, MP4) et forme d'onde.
- **Whisper en local**, avec la puissance de l'ordinateur, pour la transcription.
- **OCR des sous-titres incrustés** (reprise de [VideOCR](https://github.com/timminator/VideOCR)) : une ou deux zones, réglages de VideOCR, file d'attente ; PaddleOCR tourne sur l'ordinateur.
- **Traduction par IA**, la clé d'API étant gardée dans le trousseau du système.
- **Panneaux déplaçables** (dispositions Classique, Calage, Positionnement, Relecture) et **panneau ASS** de positionnement interactif sur la vidéo.
- Raccourcis de Moetomo et d'Aegisub, personnalisables (profils, import de `hotkey.json`).

## Installation

Les installateurs seront publiés dans les _Releases_ de ce dépôt.

- **macOS** : l'application n'est pas signée par un compte développeur Apple. Au premier lancement, ouvrez-la par clic droit › Ouvrir, puis « Ouvrir quand même ».
- **Windows** et **Linux** : installateurs classiques.
- Les mises à jour automatiques sont signées (Ed25519) et vérifiées avant installation.

## Android (téléphone et tablette)

L'APK est construite avec [Capacitor](https://capacitorjs.com) à partir de la même interface : sur téléphone, l'éditeur passe en une colonne (vidéo et forme d'onde en haut, lignes en cartes, écran « Ligne N » pour éditer et caler, mode calage en tournant le téléphone) ; sur tablette, il garde les panneaux de l'ordinateur.

- Pas de Play Store : l'APK est publiée dans les _Releases_ de ce dépôt. Pour l'installer, autorisez « Installer des applis inconnues » pour votre navigateur ou votre gestionnaire de fichiers.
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

Les contributions sont acceptées après signature de l'accord de contribution, voir [CONTRIBUTING.md](CONTRIBUTING.md) et [CLA.md](CLA.md).

---

**English.** Kumolys Substation is a desktop (macOS, Windows, Linux) and Android subtitle editor for Kumolys. It opens local ASS/SRT/VTT/TTML2 files and co-edits files stored on a Kumolys instance. Code licensed under AGPL-3.0-only; the Kumolys names and logos are trademarks (see TRADEMARK.md). Contributions require signing the CLA.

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
