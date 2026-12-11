# Kumolys SubLime user guide

<img src="../images/logo.png" width="64" align="right" alt="">

This guide takes you from installation to your first finished subtitle file. It covers the
desktop app (Windows, macOS, Linux); the Android app works the same way on a single screen.

**Contents:** [Install](#1-install) · [First project](#2-your-first-project) ·
[The window](#3-the-window) · [Timing](#4-timing-with-the-waveform) ·
[Editing lines](#5-editing-lines) · [Styles and typesetting](#6-styles-and-typesetting) ·
[Tools](#7-tools) · [Saving and formats](#8-saving-and-formats) ·
[Preferences](#9-preferences) · [Shortcuts](#10-keyboard-shortcuts) · [Android](#11-android) ·
[Help](#12-help)

## 1. Install

Download the installer for your system from the
[Releases page](https://github.com/kumolys/SubLime/releases/latest):

- **Windows 10 and 11**: run `Kumolys-SubLime-…-win-x64.exe` (or `…-win-arm64.exe`). If
  SmartScreen warns about a new app, choose _More info_ › _Run anyway_.
- **macOS**: open the `.dmg` and drag Kumolys SubLime into _Applications_. The first time,
  right-click the app › _Open_, then _Open anyway_.
- **Linux**: use the `.AppImage` (make it executable), the `.deb` (Debian, Ubuntu) or the
  `.rpm` (Fedora, openSUSE).

Kumolys SubLime installs next to Kumolys Substation: both can live on the same computer.
Updates are offered inside the app and are verified (signed) before installing.

## 2. Your first project

<img src="../images/home.jpg" width="800" alt="Start screen">

The start screen shows your **recent files** and the **project templates**:

| Template                   | What you get                                                  |
| -------------------------- | ------------------------------------------------------------- |
| **Blank project**          | SubLime's default settings: one Default style, TV.709 colours |
| French animation standards | 7 styles: italics, top, signs…                                |
| Karaoke                    | Romaji + translation styles, `\k` tags                        |
| Television                 | Broadcast charter, 2 lines                                    |
| Deaf and hard of hearing   | One colour per speaker                                        |

- **New project** (Ctrl+N) starts from the blank project; click a template to start from it.
- **Open…** (Ctrl+O) opens an `.ass`, `.ssa`, `.srt`, `.vtt`, `.ttml` or `.dfxp` file. You can
  also drop a file on the window, or double-click it in your file manager.
- **Open…** also accepts a video (`.mkv`, `.mp4`, `.m2ts`, `.ts`) or a `.sup` file: the
  **Subtitle tracks** window lists the video's tracks, opens one or extracts several to the folder
  of your choice. PGS (image) tracks can be read with OCR.
- **Recent folders** in the sidebar lists the folders of the files you opened recently.

To add a video, use _Video/Audio › Import local video_. In an `.ass`
file, the video, the active line and the playback position are remembered in the file itself,
so they come back when you reopen it.

## 3. The window

<img src="../images/editor.jpg" width="800" alt="Editor">

The editor is made of panels you can drag by their tab and dock anywhere:

- **Video**: the picture with the subtitles drawn on top. **[▶]** plays the current line only,
  **▶** plays on from there, **❚❚** pauses. The frame number next to the time can be selected and
  copied.
- **Waveform**: the sound of the video, with one box per line. Switch to _Spectrogram_ if you
  prefer, and use _Snap to voice_ and _Magnet_ (keyframes) for precise timing.
- **Current line**: style, actor, effect, layer, start, end, duration, margins, CPS (characters
  per second) and the text itself.
- **Lines**: every line of the file. Click to select, Shift/Ctrl-click for several, right-click
  for the line menu.

Four ready-made layouts are in the _View_ menu: **Classic** (Alt+1), **Timing** (Alt+2),
**Typesetting** (Alt+3) and **Proofreading** (Alt+4). Your own layouts can be saved too.

## 4. Timing with the waveform

1. Select a line, then drag on the waveform to mark where it starts and ends.
2. Press **S** to hear the selection, **R** to hear the line as it is saved, **Q** / **W** to hear
   just before the start / just after the end.
3. Press **G** to confirm the timing, or **Shift+G** to confirm and go to the next line.
4. **B** and **N** set the start and end to the current video frame; **←** and **→** move one
   frame.

Times are shown in frames as soon as a video is loaded; you can switch between times and frames.
The CPS column turns red when a line is too fast to read.

## 5. Editing lines

- **Add a line** under the selection, **Duplicate**, **Delete**, **Merge** (keep the first text or
  join texts) from the buttons above the grid or the right-click menu.
- **Copy, cut and paste** whole lines with Ctrl+C, Ctrl+X, Ctrl+V; Ctrl+Shift+V pastes over the
  selected lines.
- **Find and replace** with Ctrl+F and Ctrl+R; shift times with Ctrl+I.
- **Comment** a line to keep it in the file without showing it.
- **History** shows the earlier versions of a line and who wrote them (the author name comes from
  _Preferences › General_).

## 6. Styles and typesetting

<img src="../images/asspanel.jpg" width="800" alt="ASS panel">

- The **style manager** sets fonts, sizes, colours, outlines and margins for each style.
- The **ASS panel** (Ctrl+Shift+A, or the _ASS panel_ button) lets you place text without typing
  tags: drag the text on the video, rotate it, scale it, pick the alignment, the font and the
  colours. Apply to the current line, the selection or a whole style.
- **Fonts**: SubLime uses the fonts installed on your computer and those embedded in the file. A
  warning shows when a font is missing; _Collect fonts_ gathers every font of the project so you
  can deliver it complete.

## 7. Tools

All tools run on your computer; your files are not sent anywhere unless you choose AI
translation.

- **Proofreader** (F7 for the next issue): spelling, grammar and typography in English, French,
  Spanish and Italian, with your own dictionary.
- **Whisper transcription**: creates timed lines from the speech of the video. Choose a model in
  _Preferences › Whisper_; it is downloaded once.
- **OCR of burned-in subtitles**: draw one or two areas on the video, choose the language, and
  SubLime reads the hard-coded text into new lines.
- **AI translation**: enter your API key in _Preferences › AI translation_ (it is kept in your
  system keychain), then translate the selected lines.

## 8. Saving and formats

- **Save** with Ctrl+S (or F2). A backup copy is kept while you work, so an unexpected crash does
  not lose your changes.
- **Save as…** to change the name or the format: ASS, SSA, SRT, WebVTT, TTML2; export to XML
  (USF) and plain text.
- `.ass` files start with `; Script generated by Kumolys SubLime` followed by the version.

## 9. Preferences

Open _Preferences_ from the _File_ menu (Windows, Linux), the _Kumolys SubLime_ menu (macOS) or
the button at the bottom of the start screen.

| Section               | What it does                                           |
| --------------------- | ------------------------------------------------------ |
| General               | Your author name                                       |
| Fonts                 | Font sources and the cache of fonts                    |
| Project in .ass files | What is written in the project section of `.ass` files |
| Video and FFmpeg      | Video decoding, hardware acceleration, video copies    |
| Whisper               | Transcription models and acceleration                  |
| Subtitle OCR          | OCR models                                             |
| AI translation        | Provider, model and API key                            |
| Proofreader           | Built-in engine and its languages                      |
| Updates               | Automatic checks and installation                      |

The interface language is in _View › Language_ (15 languages).

## 10. Keyboard shortcuts

| Keys            | Action                                     |
| --------------- | ------------------------------------------ |
| Ctrl+N / Ctrl+O | New / Open                                 |
| Ctrl+S, F2      | Save                                       |
| Ctrl+Z / Ctrl+Y | Undo / Redo                                |
| Space           | Play the selection                         |
| S / R           | Play the timing selection / the saved line |
| Q / W           | Play before the start / after the end      |
| G / Shift+G     | Confirm timing / confirm and go to next    |
| B / N           | Start / end at the video frame             |
| ← / →           | Previous / next frame                      |
| ↑ / ↓, Z / X    | Previous / next line                       |
| Ctrl+F / Ctrl+R | Find / Find and replace                    |
| Ctrl+I          | Shift times                                |
| Alt+1 … Alt+4   | Layouts                                    |
| Ctrl+Shift+A    | ASS panel                                  |
| F7              | Next proofreader issue                     |

Every shortcut can be changed in _View › Keyboard shortcuts…_, with profiles and import of an
existing `hotkey.json`.

## 11. Android

Install `kumolys-sublime-….apk` from the `android-v…` releases (allow _Install unknown apps_).
On a phone the editor uses one column: video and waveform on top, lines as cards, and a _Line N_
screen to edit a line. On a tablet the layout is the same as on a computer. Files are opened from
the device (Downloads, Documents, SD card); the proofreader is not available on Android.

## 12. Help

- _Help › Report a problem_ opens a new issue on GitHub.
- _Help › About Kumolys SubLime_ shows the version, the licences and the source code.

Kumolys SubLime is free and open-source software developed by the Kumolys group, in
partnership with [Yuzuki](https://www.yuzuki.tv).
