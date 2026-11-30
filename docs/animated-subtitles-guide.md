# Animated Subtitles Guide (Shorts / Reels Style)

Burn animated, word-by-word subtitles into your clips:

- 2–3 words on screen at a time
- the word being spoken turns **yellow** and **pops** (scales up)
- each new group of words fades in
- works with Bangla, English and mixed Bangla + English

**Tools:** whisper.cpp (transcription), Python 3, `srt_to_animated_ass.py` (the animation script), ffmpeg.

> This guide continues from **clip-transcription-guide.md**. You need whisper.cpp, a model and ffmpeg installed first.

---

## 1. Requirements

| Tool | Check it works |
|---|---|
| Python 3 | `python --version` (Windows) / `python3 --version` (macOS/Linux) |
| ffmpeg | `ffmpeg -version` |
| whisper.cpp | see clip-transcription-guide.md |
| `srt_to_animated_ass.py` | put it in your working folder |

Install Python if missing: Windows `winget install Python.Python.3.12`, macOS `brew install python`.

### Font (important for Bangla)

Download a font that has **both Bangla and English letters**, both free on Google Fonts:
- **Hind Siliguri** (script default)
- **Noto Sans Bengali**

Create a folder named `fonts` next to your clips and put the `.ttf` files in it.
Without a proper font, Bangla letters may appear as boxes.

---

## 2. Get word-level timing

The animation needs a start/end time for **every word**. Run whisper with `-ml 1 -sow`:

```
ffmpeg -i myclip.mp4 -ar 16000 -ac 1 myclip.wav
whisper-cli -m models/ggml-large-v3-turbo.bin -f myclip.wav -l auto -ml 1 -sow -osrt -of myclip_words
```

| Option | What it does |
|---|---|
| `-ml 1` | Max segment length 1, giving one word per subtitle |
| `-sow` | Split on word boundaries (don't cut words in half) |
| `-of myclip_words` | Output name, creating `myclip_words.srt` |

> For mixed Bangla/English, you can also add `-l bn --prompt "আজকে আমরা AI tools নিয়ে কথা বলবো"` (see the transcription guide).

---

## 3. Create the animated subtitle file

```
python srt_to_animated_ass.py myclip_words.srt myclip.ass
```

This creates `myclip.ass` (Advanced SubStation Alpha, a subtitle format that supports animation).

**Default layout is vertical (1080×1920)** for Shorts/Reels/TikTok.
For a horizontal video (1920×1080):

```
python srt_to_animated_ass.py myclip_words.srt myclip.ass --width 1920 --height 1080 --margin 120 --size 72
```

> Set `--width`/`--height` to your video's real resolution. Check it with
> `ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of csv=p=0 myclip.mp4`

---

## 4. Burn subtitles into the video

```
ffmpeg -i myclip.mp4 -vf "ass=myclip.ass:fontsdir=fonts" -c:a copy myclip_subtitled.mp4
```

- `ass=myclip.ass`: draws the animated subtitles
- `fontsdir=fonts`: uses the fonts in your `fonts` folder
- `-c:a copy`: keeps the original audio without re-encoding

Better quality (bigger file):
```
ffmpeg -i myclip.mp4 -vf "ass=myclip.ass:fontsdir=fonts" -c:v libx264 -crf 18 -preset veryfast -c:a copy myclip_subtitled.mp4
```

> **Windows tip:** keep the `.ass` file and `fonts` folder in the same folder where you run ffmpeg, and use relative paths. Full paths like `C:\...` break the `ass=` filter unless you escape them.

---

## 5. Customize the style

| Option | Default | What it changes |
|---|---|---|
| `--words` | `3` | Max words on screen at once |
| `--gap` | `0.6` | Pause (seconds) that starts a new word group |
| `--font` | `Hind Siliguri` | Font name (must be in `fonts` folder or installed) |
| `--size` | `86` | Text size |
| `--outline` | `5` | Black outline thickness |
| `--margin` | `420` | Distance from the bottom (px). Bigger = higher on screen |
| `--highlight` | `00FFFF` | Highlight colour of the spoken word |
| `--width` / `--height` | `1080` / `1920` | Video resolution |

### Highlight colours

ASS colours are written **BBGGRR** (blue-green-red), not RGB.

| Colour | Value |
|---|---|
| Yellow | `00FFFF` |
| Green | `00FF00` |
| Red | `0000FF` |
| Cyan | `FFFF00` |
| Orange | `00A5FF` |
| Pink | `B469FF` |

Example: 4 words, green highlight, bigger text, higher position:
```
python srt_to_animated_ass.py myclip_words.srt myclip.ass --words 4 --highlight 00FF00 --size 100 --margin 600
```

---

## 6. Batch: whole folder at once

Put clips in a `clips` folder. Fonts in `fonts`. Script and whisper model paths as shown.

### Windows (PowerShell)
```powershell
New-Item -ItemType Directory -Force -Path .\output | Out-Null
Get-ChildItem .\clips\*.mp4 | ForEach-Object {
  $n = $_.BaseName
  ffmpeg -y -i $_.FullName -ar 16000 -ac 1 "$n.wav"
  .\whisper.cpp\build\bin\Release\whisper-cli.exe -m .\whisper.cpp\models\ggml-large-v3-turbo.bin -f "$n.wav" -l auto -ml 1 -sow -osrt -of "${n}_words"
  python srt_to_animated_ass.py "${n}_words.srt" "$n.ass"
  ffmpeg -y -i $_.FullName -vf "ass=$n.ass:fontsdir=fonts" -c:a copy ".\output\${n}_subtitled.mp4"
  Remove-Item "$n.wav"
}
```

### macOS/Linux (bash)
```bash
mkdir -p output
for f in clips/*.mp4; do
  n=$(basename "$f" .mp4)
  ffmpeg -y -i "$f" -ar 16000 -ac 1 "$n.wav"
  ./whisper.cpp/build/bin/whisper-cli -m whisper.cpp/models/ggml-large-v3-turbo.bin -f "$n.wav" -l auto -ml 1 -sow -osrt -of "${n}_words"
  python3 srt_to_animated_ass.py "${n}_words.srt" "$n.ass"
  ffmpeg -y -i "$f" -vf "ass=$n.ass:fontsdir=fonts" -c:a copy "output/${n}_subtitled.mp4"
  rm "$n.wav"
done
```

Finished videos are saved in `output`.

> **Tip:** check the subtitles of one clip before running the whole batch.

---

## 7. Fix mistakes before burning

Whisper sometimes gets a word wrong or the timing is slightly off.

1. Install **Aegisub** (free subtitle editor).
2. Open `myclip.ass` (and the video, via *Video → Open Video*).
3. Fix the text or timing of the line.
   *Each word is its own line, so a wrong word appears in 2–3 lines of its group. Fix it in all of them.*
4. Save, then run Step 4 again.

Easier option: fix the word in `myclip_words.srt` with any text editor, then re-run Steps 3 and 4.

---

## 8. Troubleshooting

| Problem | Fix |
|---|---|
| Bangla shows as boxes / broken letters | Put Hind Siliguri or Noto Sans Bengali in `fonts` and use `fontsdir=fonts` |
| `No words found in the SRT` | Check `myclip_words.srt` exists and is not empty |
| Several words per line instead of one | Make sure you used `-ml 1 -sow` in Step 2 |
| Subtitles too small / too big | Check `--width`/`--height` match the video, then adjust `--size` |
| Subtitles cover faces or app buttons | Increase `--margin` to move them up |
| Subtitles out of sync | Re-run Step 2 with `large-v3`; check the clip has no long silent intro cut |
| ffmpeg error on `ass=` filter (Windows) | Use relative paths; run ffmpeg from the folder with the `.ass` file |
| `python` not found | Use `python3` (macOS/Linux) or `py` (Windows) |

---

## 9. Full workflow at a glance

```
myclip.mp4
   │  ffmpeg (16 kHz mono)
   ▼
myclip.wav
   │  whisper-cli -ml 1 -sow -osrt
   ▼
myclip_words.srt   (one word per line, with timing)
   │  srt_to_animated_ass.py
   ▼
myclip.ass         (animated subtitles)
   │  ffmpeg -vf ass=...
   ▼
myclip_subtitled.mp4
```

---

## 10. Next step (for the app)

In the desktop app, these steps become one button:
**Open clip / Paste link → Transcribe → Pick style (colour, words, position) → Preview → Export video.**
The style options in Section 5 map directly to UI controls.
