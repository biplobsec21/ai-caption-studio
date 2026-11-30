<div align="center">

<img src="docs/images/icon.png" width="112" alt="AI Caption Studio app icon">

# AI Caption Studio

### Free, offline AI captions and animated subtitles for Mac: Bangla, Arabic, English and 90+ languages

Transcribe any video **on your own Mac** with OpenAI's Whisper model, fix the transcript beside the video,<br>
and export **word-by-word animated captions** for YouTube Shorts, Instagram Reels and TikTok. No upload, no subscription.

[![Download](https://img.shields.io/github/v/release/biplobsec21/ai-caption-studio?label=Download&color=ffd400)](https://github.com/biplobsec21/ai-caption-studio/releases/latest)
[![macOS](https://img.shields.io/badge/macOS-Apple%20Silicon-black?logo=apple)](#requirements)
[![Electron](https://img.shields.io/badge/Electron-45.3.2-47848F?logo=electron&logoColor=white)](#tech-stack)
[![whisper.cpp](https://img.shields.io/badge/whisper.cpp-1.9.6-6e40c9)](https://github.com/ggml-org/whisper.cpp)
[![FFmpeg](https://img.shields.io/badge/FFmpeg-9.1-007808?logo=ffmpeg&logoColor=white)](https://ffmpeg.org)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/biplobsec21/ai-caption-studio?style=social)](https://github.com/biplobsec21/ai-caption-studio/stargazers)

<img src="docs/images/demo-animated-captions.gif" width="850" alt="Animated word-by-word captions in English, Bangla and Arabic made with AI Caption Studio">

<sub>The same three demo clips exported with the app: English, Bangla and Arabic, each with its own highlight colour.</sub>

**[⬇ Download for Mac (Apple Silicon)](https://github.com/biplobsec21/ai-caption-studio/releases/latest)** · **If this saves you time, please ⭐ star the repo.** It helps other creators find it.

</div>

---

## Contents

- [Features](#features)
- [Screenshots](#screenshots)
- [Download and install](#download)
- [Run from source](#quick-start)
- [How to use the app](#how-to-use-the-app)
- [Build a standalone .app](#build-a-standalone-app)
- [Command-line tools](#command-line-tools)
- [Tech stack and versions](#tech-stack)
- [Requirements](#requirements)
- [Whisper models](#whisper-models)
- [Where your files go](#where-your-files-go)
- [Troubleshooting](#troubleshooting)
- [FAQ](#faq)
- [Contributing](#contributing)
- [License](#license)

## Features

- **Automatic transcription in the video's own language.** Whisper detects the spoken language and writes the transcript in its own script: Bangla (বাংলা), Arabic (العربية), English, Hindi, Urdu and the other languages Whisper supports.
- **100% offline and private.** Your videos never leave your Mac. After a one-time model download, no internet is needed.
- **Transcript editor next to the video.** Timestamps on every line, click to jump, type to fix words, <kbd>Enter</kbd> to split a line, <kbd>⌫</kbd> to join, <kbd>⌘Z</kbd> to undo. Edits save automatically.
- **Animated captions, previewed live.** 1–6 words on screen, the spoken word changes colour and pops, each group fades in. Or use plain line-by-line subtitles.
- **Style controls.** Highlight colour, text colour, font, size, position (top, middle or bottom) and distance from the edge.
- **Right-to-left done right.** Arabic and mixed Arabic + English captions keep the correct word order in the preview and in the exported video.
- **Export a ready-to-post MP4.** H.264 + AAC at your clip's own resolution. Defaults are tuned for vertical 9:16 and square clips; for landscape, lower the **Size** slider.
- **One-click model downloads.** Progress bar, pause and resume, automatic retry when the connection drops.
- **Command-line tools too.** Batch-transcribe folders, burn subtitles or animated captions from the terminal.

## Screenshots

| Edit the transcript beside the video | Bangla, corrected in the editor |
|---|---|
| ![AI Caption Studio transcript editor with English animated caption preview](docs/images/03-editor-english.png) | ![Bangla transcription and animated Bangla captions on Mac](docs/images/04-editor-bangla.png) |
| **Arabic, right-to-left, 2 words on screen** | **Download Whisper models in the app** |
| ![Arabic transcription with right-to-left animated subtitles](docs/images/05-editor-arabic.png) | ![Whisper model download manager with progress and resume](docs/images/06-models.png) |
| **Start: drop a video** | **Transcribe: language auto-detected** |
| ![AI Caption Studio start screen](docs/images/01-start.png) | ![Transcribe panel with automatic language detection](docs/images/02-transcribe.png) |

<sub>Demo clips were made with macOS text-to-speech. The Bangla transcript was corrected in the editor before the screenshot, because the synthetic voice produced a few misspellings.</sub>

<a id="download"></a>
## Download and install

The easiest way. You don't need Node.js or git.

**1. Install [Homebrew](https://brew.sh)** (skip if you have it), then the two engines the app uses:

```bash
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
```

```bash
brew install whisper.cpp ffmpeg-full
```

**2. Download** `AI-Caption-Studio-<version>-mac-arm64.dmg` from the **[latest release](https://github.com/biplobsec21/ai-caption-studio/releases/latest)**, open it, and drag **Caption Studio** into **Applications**.

**3. Allow it to open (one time).** The app is free and open source but not notarized by Apple, so macOS blocks the first launch with *"Apple could not verify…"*. Either:

- open **System Settings → Privacy & Security**, scroll down and click **Open Anyway** next to *Caption Studio*, or
- run this once in Terminal:

  ```bash
  xattr -dr com.apple.quarantine "/Applications/Caption Studio.app"
  ```

**4. Open Caption Studio** and click **Download a model…** → **large-v3-turbo** (1.6 GB). Add **large-v3** (3.1 GB) for the best Bangla. Models and your projects are saved in `~/Documents/Caption Studio` (change it in **File → Change Workspace…**).

> Prefer not to run a downloaded app? [Build it yourself](#quick-start) from the source code in a few commands.

<a id="quick-start"></a>
## Run from source

**1. Install [Homebrew](https://brew.sh)** if you don't have it:

```bash
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
```

**2. Install the tools** (Node.js, Whisper, and FFmpeg with subtitle support):

```bash
brew install node whisper.cpp ffmpeg-full
```

> `ffmpeg-full` installs alongside any `ffmpeg` you already have. It's needed because the standard `ffmpeg` formula can't draw subtitles.

**3. Download the app:**

```bash
git clone https://github.com/biplobsec21/ai-caption-studio.git
cd ai-caption-studio
```

**4. Start it** (the first run installs Electron, about 250 MB):

```bash
./studio.sh
```

**5. Download a model** in the app: click **Download a model…**, then **large-v3-turbo** (1.6 GB). For the best Bangla accuracy, also download **large-v3** (3.1 GB).

That's it. Drop a video on the window.

## How to use the app

1. **Select video:** click **Open video** (<kbd>⌘O</kbd>) or drag a video or audio file onto the window. Audio-only files are exported with a black vertical background.
2. **Transcribe:** keep **Auto-detect**, or pick the language if the voice has a strong accent. Click **Transcribe**. A 1-minute clip takes seconds with `large-v3-turbo`, and a few minutes with `large-v3`.
3. **Edit:** the transcript is on the left, the video on the right.
   - Click a line to jump to it; the line being spoken is highlighted.
   - Type to fix words. <kbd>Enter</kbd> splits a line at the cursor, <kbd>⌫</kbd> at the start joins it with the line above.
   - Change a line's start or end time directly (e.g. `0:12.50`).
   - <kbd>Space</kbd> plays and pauses, <kbd>⌘Z</kbd> undoes.
4. **Animate & export:** choose a style below the video and watch the live preview. Click **Export video** (<kbd>⌘E</kbd>). The preview matches the exported video.

<a id="build-a-standalone-app"></a>
## Build a standalone .app

Turn it into a normal Mac app you can keep in **Applications** and open from the Dock:

```bash
cd desktop
npm install
npm run package
```

This creates `dist/Caption Studio.app` (about 250 MB). Models are **not** bundled: the app finds Homebrew's tools and uses the models in its **workspace** folder (this project by default; change it in **File → Change Workspace…**).

`npm run release` makes the public build instead, in `dist/release/`: the `.app`, a `.dmg` and a `.zip`, with `~/Documents/Caption Studio` as the default workspace.

> Builds are signed ad hoc, not notarized. One you build yourself opens without the Gatekeeper step.

## Command-line tools

Prefer the terminal or need batch processing? The same engine works as scripts. Put clips in `arabic/`, `bangla/` or `international/`. The folder sets the language (Arabic, Bangla, auto-detect).

```bash
./transcribe.sh --setup                 # one time: install tools, download models
./transcribe.sh                         # transcribe every clip → transcripts/<folder>/<name>.txt + .srt
./transcribe.sh "bangla/my clip.mp4"    # one clip
./burn.sh bangla --position top         # burn plain subtitles → subtitled/<folder>/
./animate.sh "bangla/my clip.mp4"       # animated word-by-word captions → animated/<folder>/
./animate.sh bangla --words 4 --highlight green --position middle
```

Every script has `--help`. Clips named directly are always processed; folder runs skip clips that are already done (add `--force` to redo them). The desktop app and the scripts share the same transcripts, so a fix made in the app is used by `animate.sh`.

More detail: [docs/clip-transcription-guide.md](docs/clip-transcription-guide.md) and [docs/animated-subtitles-guide.md](docs/animated-subtitles-guide.md).

<a id="tech-stack"></a>
## Tech stack and versions

| Part | Technology | Version used |
|---|---|---|
| Desktop app | [Electron](https://www.electronjs.org) (HTML, CSS, JavaScript, no framework) | 45.3.2 |
| App packaging | [@electron/packager](https://github.com/electron/packager) | 20.3.0 |
| Runtime for building | [Node.js](https://nodejs.org) | 22.12 or newer (tested on 26.13) |
| Speech-to-text | [whisper.cpp](https://github.com/ggml-org/whisper.cpp) (`whisper-cli`), OpenAI Whisper models | 1.9.6 |
| Video and captions | [FFmpeg](https://ffmpeg.org) `ffmpeg-full` with libass, HarfBuzz, FriBidi | 9.1 |
| Caption format | ASS (Advanced SubStation Alpha), rendered by libass | |
| CLI scripts | Bash, Python 3 (for `srt_to_animated_ass.py`) | macOS system Python 3.9+ |
| Package manager | [Homebrew](https://brew.sh) | current |

**Dependencies.** npm installs only Electron and @electron/packager (dev). Homebrew provides `node`, `whisper.cpp` and `ffmpeg-full`. The app uses macOS fonts: Kohinoor Bangla, Geeza Pro and Helvetica.

### Project structure

```
ai-caption-studio/
├── desktop/                 Electron app
│   ├── main.js              runs whisper + ffmpeg, files, downloads, menu
│   ├── renderer.js          editor, live caption preview, style panel
│   ├── captions.js          caption rules shared by preview and export
│   ├── index.html, styles.css, preload.js
│   └── build.js             builds dist/Caption Studio.app
├── transcribe.sh            CLI: clips → .txt + .srt
├── burn.sh                  CLI: burn plain subtitles
├── animate.sh               CLI: animated word-by-word captions
├── srt_to_animated_ass.py   word timings → animated .ass
├── studio.sh                start the desktop app
├── arabic/ bangla/ international/   your clips (not committed)
└── docs/                    guides and screenshots
```

## Requirements

- **macOS on Apple Silicon** (M1 or newer). Tested on an M4 Pro with macOS 27. Intel Macs should work but haven't been tested.
- **8 GB RAM** or more (16 GB recommended for `large-v3`).
- **2–5 GB free disk** for models, plus room for your videos.
- Internet only for installing the tools and downloading models.

## Whisper models

| Model | Size | Best for |
|---|---|---|
| `large-v3-turbo` | 1.6 GB | **Recommended.** Fast and accurate for most languages |
| `large-v3` | 3.1 GB | Most accurate. Used automatically for Bangla |
| `medium` | 1.5 GB | Older or slower Macs |
| `small` | 488 MB | Quick drafts, lower accuracy |

Download them in the app (**File → Manage Models…**) or with `./transcribe.sh --setup`. They are saved in `models/`.

## Where your files go

All data stays in the **workspace** folder (`~/Documents/Caption Studio` for the downloaded app, the project folder when run from source):

| Folder | Contents |
|---|---|
| `models/` | Whisper models |
| `transcripts/<folder>/` | `<name>.project.json` (your edits and style), `<name>.words.srt` (word timings), `.txt`/`.srt` from the CLI |
| `animated/<folder>/` | exported videos with animated captions |
| `subtitled/<folder>/` | videos from `burn.sh` |

## Troubleshooting

| Problem | Fix |
|---|---|
| *"Apple could not verify Caption Studio…"* | System Settings → Privacy & Security → **Open Anyway**, or `xattr -dr com.apple.quarantine "/Applications/Caption Studio.app"` |
| "Missing: whisper-cli" | `brew install whisper.cpp` |
| "Missing: ffmpeg-full" or export fails | `brew install ffmpeg-full` |
| "Missing: a whisper model" | Click **Download a model…** on the start screen |
| Wrong language detected (e.g. Bangla shown as Hindi) | Pick the language in the Transcribe panel instead of Auto-detect, then **Re-transcribe** |
| Bangla has spelling mistakes | Download `large-v3` (used automatically for Bangla), then fix the remaining words in the editor |
| Captions cover text already in the video | Set **Position** to Top or Middle, or change **From edge** |
| Model download stopped | Open **File → Manage Models…** and click **Resume**: it continues where it stopped |
| `./studio.sh: permission denied` | `chmod +x studio.sh transcribe.sh burn.sh animate.sh` |
| Electron download failed during install | Run `./studio.sh` again: it retries the download |

## FAQ

**Is it free?** Yes. MIT-licensed, no account, no watermark, no limits.

**Does it upload my videos?** No. Transcription and rendering run locally with whisper.cpp and FFmpeg.

**Which languages are supported?** Every language Whisper supports (about 99). The app is tuned and tested for **Bangla, Arabic and English**, including right-to-left Arabic captions.

**Windows or Linux?** Not yet. The app is built and tested for macOS. The engine (whisper.cpp, FFmpeg, Electron) is cross-platform, so contributions are welcome.

**Can it translate?** The CLI has `./transcribe.sh --translate` to produce an English translation. The app transcribes in the original language.

## Contributing

Issues and pull requests are welcome: bug reports, new caption styles, more languages, Windows support. For a bug, please include your macOS version, Mac model and the clip's language.

## License

[MIT](LICENSE) © biplobsec21

Built on [whisper.cpp](https://github.com/ggml-org/whisper.cpp) (MIT), [OpenAI Whisper](https://github.com/openai/whisper) models (MIT), [FFmpeg](https://ffmpeg.org) and [Electron](https://www.electronjs.org). FFmpeg and whisper.cpp are installed separately through Homebrew, not bundled.

<div align="center">

**⭐ Star [AI Caption Studio](https://github.com/biplobsec21/ai-caption-studio) if it helped you make captions faster.**

<sub>Keywords: offline auto caption generator for Mac, AI subtitle generator, Whisper transcription app, Bangla subtitles, Bengali speech to text, Arabic subtitles, animated captions for Reels, Shorts and TikTok, word-by-word captions, free alternative to online caption tools.</sub>

</div>
