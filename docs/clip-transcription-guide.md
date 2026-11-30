# Clip Transcription Guide (Bangla, English and Any Language)

Transcribe local video/audio clips from the command line, offline and free, using **whisper.cpp** (Whisper model) and **ffmpeg**.

- Whisper understands ~99 languages and can **auto-detect** the language.
- Output: plain text (`.txt`) and subtitles with timestamps (`.srt`).
- Optional: translate any language into English.

---

## 1. Install the tools

### ffmpeg (converts clips to audio)

| OS | Command |
|---|---|
| Windows | `winget install ffmpeg` |
| macOS | `brew install ffmpeg` |
| Linux (Debian/Ubuntu) | `sudo apt install ffmpeg` |

Check it works:
```
ffmpeg -version
```

### whisper.cpp (the transcription engine)

Requirements: `git`, `cmake`, and a C++ compiler (Windows: Visual Studio Build Tools with "Desktop development with C++"; macOS: Xcode Command Line Tools; Linux: `build-essential`).

```
git clone https://github.com/ggml-org/whisper.cpp
cd whisper.cpp
cmake -B build
cmake --build build -j --config Release
```

The program is created at:
- macOS/Linux: `./build/bin/whisper-cli`
- Windows: `.\build\bin\Release\whisper-cli.exe`

---

## 2. Download a multilingual model

Run inside the `whisper.cpp` folder:
```
sh ./models/download-ggml-model.sh large-v3-turbo
```
(On Windows, run `models\download-ggml-model.cmd large-v3-turbo` instead.)

| Model | Speed | Accuracy | Use when |
|---|---|---|---|
| `small` | Fast | OK | Weak PC, quick drafts |
| `medium` | Medium | Good | Balanced |
| `large-v3-turbo` | Fairly fast | Very good | **Recommended starting point** |
| `large-v3` | Slow | Best | Best Bangla accuracy |

> Do **not** use models ending in `.en`, because they only understand English.

---

## 3. Convert your clip to 16 kHz mono WAV

```
ffmpeg -i myclip.mp4 -ar 16000 -ac 1 myclip.wav
```

---

## 4. Transcribe

macOS/Linux:
```
./build/bin/whisper-cli -m models/ggml-large-v3-turbo.bin -f myclip.wav -l auto -otxt -osrt
```

Windows:
```
.\build\bin\Release\whisper-cli.exe -m models\ggml-large-v3-turbo.bin -f myclip.wav -l auto -otxt -osrt
```

Output files:
- `myclip.wav.txt`: plain transcript
- `myclip.wav.srt`: subtitles with timestamps

### Useful options

| Option | What it does |
|---|---|
| `-l auto` | Auto-detect language (any language) |
| `-l bn` | Force Bangla |
| `-l en` | Force English |
| `--translate` | Output an **English translation** of any language |
| `-otxt` | Save plain text |
| `-osrt` | Save SRT subtitles |
| `-ovtt` | Save VTT subtitles |
| `--prompt "..."` | Give an example of the style/words you expect |
| `-t 8` | Use 8 CPU threads (set to your core count) |

---

## 5. Mixed Bangla and English speech

Whisper picks **one language per 30-second window**. With mixed Bangla/English speech it may:
- write English words in Bangla script, or
- translate part of the speech instead of transcribing it.

**Fixes to try:**

1. Force Bangla and give a mixed-style prompt:
   ```
   whisper-cli -m models/ggml-large-v3-turbo.bin -f myclip.wav -l bn --prompt "আজকে আমরা AI tools নিয়ে কথা বলবো" -otxt -osrt
   ```
2. Test 5–10 of your real clips with both `-l auto` and `-l bn` and keep whichever is more accurate.
3. Try `large-v3` instead of `large-v3-turbo`.
4. If mixed speech is still poor, use **Gemini** (online): upload the audio and ask:
   > Transcribe exactly. Keep Bangla in Bangla script and English words in English letters. Add timestamps.

---

## 6. Batch: transcribe a whole folder

Put your clips in a folder named `clips` inside `whisper.cpp`.

### Windows (PowerShell)
```powershell
New-Item -ItemType Directory -Force -Path .\transcripts | Out-Null
Get-ChildItem .\clips\*.mp4 | ForEach-Object {
  $wav = ".\transcripts\$($_.BaseName).wav"
  ffmpeg -y -i $_.FullName -ar 16000 -ac 1 $wav
  .\build\bin\Release\whisper-cli.exe -m models\ggml-large-v3-turbo.bin -f $wav -l auto -otxt -osrt
  Remove-Item $wav
}
```

### macOS/Linux (bash)
```bash
mkdir -p transcripts
for f in clips/*.mp4; do
  n=$(basename "$f" .mp4)
  ffmpeg -y -i "$f" -ar 16000 -ac 1 "transcripts/$n.wav"
  ./build/bin/whisper-cli -m models/ggml-large-v3-turbo.bin -f "transcripts/$n.wav" -l auto -otxt -osrt
  rm "transcripts/$n.wav"
done
```

Transcripts (`.txt` and `.srt`) are saved in the `transcripts` folder.

> For other formats (`.mov`, `.mkv`, `.mp3`, `.m4a`), change `*.mp4` in the script.

---

## 7. Troubleshooting

| Problem | Fix |
|---|---|
| `ffmpeg` not found | Restart the terminal after installing, or add ffmpeg to PATH |
| `whisper-cli` not found | Check the path: Windows uses `build\bin\Release\` |
| Very slow | Use a smaller model (`small`/`medium`) or add `-t <cores>` |
| Wrong language detected | Force it with `-l bn` or `-l en` |
| English words in Bangla script | Use `--prompt` with mixed-style text (Section 5) |
| Output is translated, not transcribed | Remove `--translate` and set `-l` explicitly |
| Repeated/looping lines | Try `large-v3`, or split long audio into smaller parts |

---

## 8. Next step (for the app)

Wrap these steps into one Rust CLI using the `whisper-rs` crate:
```
transcribe myclip.mp4 --lang auto
```
This CLI can later become the engine of the desktop app (Tauri UI with "Open file" and "Paste link" options).
