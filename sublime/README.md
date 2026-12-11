<p align="center">
  <img src="docs/images/logo.png" width="128" alt="Kumolys SubLime logo">
</p>

<h1 align="center">Kumolys SubLime</h1>

<p align="center">
  <b>The free subtitle editor for people who care about every frame.</b><br>
  Write, time, style and proofread subtitles on Windows, macOS, Linux and Android.<br>
  Free and open source (AGPL-3.0) · no account · no ads · no tracking
</p>

<p align="center">
  <a href="https://github.com/kumolys/SubLime/releases/latest"><b>⬇ Download</b></a> ·
  <a href="#why-sublime">Why SubLime</a> ·
  <a href="#features">Features</a> ·
  <a href="docs/en/README.md">User guide</a> ·
  <a href="docs/fr/README.md">Guide en français</a>
</p>

<p align="center">
  <img src="docs/images/editor.jpg" width="900" alt="Kumolys SubLime: video with the subtitle on top, waveform with each line, current line editor and the list of lines">
</p>

## Why SubLime

Kumolys SubLime is a modern, fast and complete subtitle editor, built for fansubbers,
translators, broadcast and accessibility teams alike. Everything runs on your own computer:
your files never leave it, and the app works fully offline.

- **Feels familiar from minute one.** Aegisub-style keyboard shortcuts, the same `.ass` project
  section (your video and active line reopen by themselves) and the same timing workflow.
- **Everything in one window.** Video, waveform, current line and the line grid sit in panels
  you can drag and dock wherever you like, with ready-made layouts for timing, typesetting and
  proofreading.
- **Powerful tools built in.** Local speech-to-text, OCR for hard-coded subtitles, AI translation
  with your own key, a spelling and grammar checker, font collection: no plug-ins to hunt for.
- **Truly free.** Open source under the AGPL-3.0, no account, no subscription, no telemetry.

## Features

- **ASS, SSA, SRT, WebVTT, TTML2 and DFXP**, subtitle tracks of MKV/MP4/M2TS/TS videos (open, extract, PGS with OCR), plus export to XML (USF) and plain text.
- **Video player with FFmpeg built in**: H.264, H.265, AV1, VP9, AC-3, DTS, Opus, AAC, PCM, MP4
  and MKV, frame-accurate stepping with the arrow keys, times in frames as soon as a video is
  loaded.
- **Waveform and spectrogram** with snapping to the voice and to keyframes; the always-visible
  **[▶]** (play the line) and **▶** (play on) buttons.
- **ASS panel**: move, rotate and scale text right on the video, set alignment, font and colours
  without typing a single tag.
- **Templates** to start fast: blank project, French animation standards, karaoke, television,
  deaf and hard of hearing.
- **Whisper transcription on your machine**, using your CPU or GPU (Metal, CUDA, Vulkan); models
  download on demand.
- **OCR for burned-in subtitles** (PaddleOCR): one or two areas, more than 100 languages.
- **AI translation** with your own API key, kept in your system keychain.
- **Proofreader** for spelling, grammar and typography (English, French, Spanish, Italian), with
  characters-per-second checks.
- **Style manager, script properties and fonts**, with "Collect fonts" to deliver a complete
  project.
- **Copy, cut and paste lines**, right-click menu on the grid (insert, duplicate, split, merge…).
- **Customisable shortcuts**: contexts, profiles and `hotkey.json` import.
- **15 interface languages**: English, French, German, Spanish, Italian, Portuguese, Dutch,
  Polish, Russian, Hungarian, Czech, Japanese, Korean, Simplified and Traditional Chinese.
- **Signed automatic updates** (Ed25519), checked before anything is installed.
- **Installs next to Kumolys Substation** if you also use it.

## Screenshots

**Start screen: recent files and templates**

<p align="center">
  <img src="docs/images/home.jpg" width="900" alt="Start screen of Kumolys SubLime: recent files and project templates">
</p>

**ASS panel: typeset directly on the video**

<p align="center">
  <img src="docs/images/asspanel.jpg" width="900" alt="ASS panel: position, alignment, rotation, scale and font of the line, with the tools on the video">
</p>

## Download

Get the latest version from the [**Releases**](https://github.com/kumolys/SubLime/releases/latest) page:

| System                              | File                                                     |
| ----------------------------------- | -------------------------------------------------------- |
| **Windows 10 and 11** (x64, ARM64)  | `Kumolys-SubLime-…-win-x64.exe`, `…-win-arm64.exe`       |
| **macOS** (Apple Silicon and Intel) | `Kumolys-SubLime-…-mac-arm64.dmg`, `…-mac-x64.dmg`       |
| **Linux** (x86-64, ARM64)           | `.AppImage`, `.deb` (Debian, Ubuntu) or `.rpm` (Fedora…) |
| **Android** (phone and tablet)      | `kumolys-sublime-….apk`, in the `android-v…` releases    |

- **macOS**: the app is not signed with a paid Apple developer account. The first time, open it
  with right-click › Open, then "Open anyway".
- **Windows**: SmartScreen may warn about a new app; choose "More info" › "Run anyway".
- **Android**: there is no Play Store version; allow "Install unknown apps" for your browser or
  file manager.

New to SubLime? The [**user guide**](docs/en/README.md) walks you through your first project.

## About

Kumolys SubLime is free and open-source software developed by the Kumolys group, in
partnership with [Yuzuki](https://www.yuzuki.tv). It shares its editor with Kumolys Substation;
each SubLime version is released a few days after the matching Substation version.

Found a bug or have an idea? [Open an issue](https://github.com/kumolys/SubLime/issues/new).

## Licence

The code is released under the **GNU Affero General Public License v3.0 only**
(AGPL-3.0-only), see [LICENSE](LICENSE). The names **Kumolys** and **Kumolys SubLime** and their
logos are trademarks: the code licence grants no rights to them, see
[TRADEMARK.md](TRADEMARK.md).

Bundled third-party programs keep their own licences: [FFmpeg](https://ffmpeg.org) (LGPL 2.1 or
later, built without GPL parts), [whisper.cpp](https://github.com/ggml-org/whisper.cpp) (MIT),
[ONNX Runtime](https://github.com/microsoft/onnxruntime) (MIT) with
[PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) models (Apache-2.0), the OCR algorithm of
[VideOCR](https://github.com/timminator/VideOCR) (MIT) and
[LanguageTool](https://github.com/languagetool-org/languagetool) (LGPL-2.1) with a minimal
OpenJDK (GPL-2.0 with Classpath exception).

## Building from source

```sh
npm install
npm run dev                       # run the app with live reload
npm run typecheck && npm test
node scripts/fetch-binaries.mjs   # FFmpeg (LGPL) for this system in vendor/bin/
npm run dist                      # installers in release/
npm run android                   # Android app in android/
```

Contributions are welcome after signing the contributor agreement, see
[CONTRIBUTING.md](CONTRIBUTING.md) and [CLA.md](CLA.md).
