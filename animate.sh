#!/usr/bin/env bash
# Burn animated, word-by-word subtitles (Shorts / Reels style) into clips.
#
#   ./animate.sh "bangla/[123].mp4"    one clip (several paths are fine too)
#   ./animate.sh bangla                every clip in one folder
#   ./animate.sh                       every clip in arabic/ bangla/ international/
#
# 2-3 words on screen, the spoken word turns yellow and pops, groups fade in.
# Language/model come from the folder, like transcribe.sh.
#
# Style options:
#   --words <n>        max words on screen at once (default 3)
#   --highlight <c>    spoken-word colour: yellow, green, red, cyan, orange,
#                      pink, white, or BBGGRR hex (default yellow)
#   --position <p>     bottom (default), middle or top
#   --size <px>        text size (default: 8% of the video width)
#   --margin <px>      distance from the top/bottom edge (default: 22% of height)
#   --font <name>      font (default: Kohinoor Bangla / Geeza Pro / Helvetica)
#   --gap <sec>        pause that starts a new word group (default 0.6)
#   --pop <percent>    how much the spoken word grows (default 118)
# Other options:
#   --lang <code>      override the language (ar, bn, en, auto, ...)
#   --model <name>     whisper model (default: large-v3 for Bangla, turbo otherwise)
#   --retranscribe     redo the word timings (otherwise they are reused)
#   --force            (folder runs) redo clips that already have a video
#
# Word timings: transcripts/<folder>/<clip name>.words.srt
#   (fix a wrong word there with any text editor, then run again)
# Output:       animated/<folder>/<clip name>.mp4

set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
MODEL=""
LANG_OVERRIDE=""
RETRANSCRIBE=0
FORCE=0
FONT=""
SIZE=""
MARGIN=""
STYLE=()     # passed straight to srt_to_animated_ass.py
INPUTS=()

while [ $# -gt 0 ]; do
  case "$1" in
    --words|--highlight|--position|--gap|--pop)
                   STYLE+=("$1" "${2:?$1 needs a value}"); shift 2 ;;
    --size)        SIZE="${2:?--size needs a value}"; shift 2 ;;
    --margin)      MARGIN="${2:?--margin needs a value}"; shift 2 ;;
    --font)        FONT="${2:?--font needs a value}"; shift 2 ;;
    --lang)        LANG_OVERRIDE="${2:?--lang needs a value}"; shift 2 ;;
    --model)       MODEL="${2:?--model needs a value}"; shift 2 ;;
    --retranscribe) RETRANSCRIBE=1; shift ;;
    --force)       FORCE=1; shift ;;
    -h|--help)     sed -n '2,30p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    -*)            echo "Unknown option: $1 (try --help)" >&2; exit 1 ;;
    *)             INPUTS+=("$1"); shift ;;
  esac
done

# ---------- tools ----------
command -v python3 >/dev/null 2>&1 || { echo "Need python3 (brew install python)." >&2; exit 1; }
command -v whisper-cli >/dev/null 2>&1 || { echo "Need whisper.cpp: run ./transcribe.sh --setup first." >&2; exit 1; }

# The standard Homebrew ffmpeg has no libass; ffmpeg-full does.
find_ffmpeg() {
  local p
  for p in "$(brew --prefix ffmpeg-full 2>/dev/null)/bin/ffmpeg" "$(command -v ffmpeg 2>/dev/null)"; do
    # capture first: "| grep -q" would close the pipe early and fail under pipefail
    [ -x "$p" ] && [[ "$("$p" -hide_banner -filters 2>/dev/null)" == *" ass "* ]] && { echo "$p"; return 0; }
  done
  return 1
}
if ! FFMPEG="$(find_ffmpeg)"; then
  echo "==> Installing ffmpeg-full (ffmpeg with subtitle support, one time)"
  brew install ffmpeg-full
  FFMPEG="$(find_ffmpeg)" || { echo "ffmpeg-full installed but has no subtitle filter." >&2; exit 1; }
fi
FFPROBE="$(dirname "$FFMPEG")/ffprobe"

# ---------- helpers ----------
lang_for() {
  if [ -n "$LANG_OVERRIDE" ]; then echo "$LANG_OVERRIDE"; return; fi
  case "/$1/" in
    */arabic/*) echo ar ;;
    */bangla/*) echo bn ;;
    *)          echo auto ;;
  esac
}

model_for() {
  if [ -n "$MODEL" ]; then echo "$MODEL"; return; fi
  case "$1" in
    bn) echo large-v3 ;;
    *)  echo large-v3-turbo ;;
  esac
}

font_for() {
  if [ -n "$FONT" ]; then echo "$FONT"; return; fi
  case "/$1/" in
    */bangla/*) echo "Kohinoor Bangla" ;;
    */arabic/*) echo "Geeza Pro" ;;
    *)          echo "Helvetica" ;;   # other scripts fall back automatically
  esac
}

is_media() {
  case "$(echo "${1##*.}" | tr '[:upper:]' '[:lower:]')" in
    mp4|mov|mkv|webm|avi|m4v|mp3|m4a|wav|aac|ogg|opus|flac) return 0 ;;
    *) return 1 ;;
  esac
}

DONE=0; SKIPPED=0; FAILED=0

animate_one() {
  local file="$1"
  local abs folder name lang model words out dims w h size margin outline tmp
  abs="$(cd "$(dirname "$file")" && pwd)/$(basename "$file")"
  folder="$(basename "$(dirname "$abs")")"
  name="$(basename "$abs")"; name="${name%.*}"
  lang="$(lang_for "$abs")"
  model="$(model_for "$lang")"
  words="$ROOT/transcripts/$folder/$name.words.srt"
  out="$ROOT/animated/$folder/$name.mp4"

  # a file named on the command line is always redone; only folder runs skip
  if [ -s "$out" ] && [ "$FORCE" -eq 0 ] && [ "${2:-}" != explicit ]; then
    echo "--  skip (already done): $folder/$name"
    SKIPPED=$((SKIPPED + 1)); return 0
  fi

  echo "==> $folder/$(basename "$abs")"
  tmp="$(mktemp -d -t animate)"
  mkdir -p "$(dirname "$words")" "$(dirname "$out")"

  # 1. word-level timings (reused if present, so hand fixes are kept)
  if [ ! -s "$words" ] || [ "$RETRANSCRIBE" -eq 1 ]; then
    if [ ! -s "$ROOT/models/ggml-$model.bin" ]; then
      echo "    model $model missing: run ./transcribe.sh --setup" >&2
      FAILED=$((FAILED + 1)); rm -rf "$tmp"; return 0
    fi
    echo "    word timings  [language: $lang, model: $model]"
    if ! { "$FFMPEG" -nostdin -loglevel error -y -i "$abs" -ar 16000 -ac 1 -c:a pcm_s16le "$tmp/a.wav" \
           && whisper-cli -m "$ROOT/models/ggml-$model.bin" -f "$tmp/a.wav" -l "$lang" \
                -mc 0 -ml 1 -sow -osrt -of "$tmp/words" -np >"$tmp/whisper.log" 2>&1 \
           && [ -s "$tmp/words.srt" ]; }; then
      echo "    FAILED (transcription): $abs" >&2
      tail -5 "$tmp/whisper.log" >&2 2>/dev/null || true
      FAILED=$((FAILED + 1)); rm -rf "$tmp"; return 0
    fi
    mv "$tmp/words.srt" "$words"
  else
    echo "    word timings  [reusing transcripts/$folder/$name.words.srt]"
  fi

  # 2. animated subtitles sized to the real video
  dims="$("$FFPROBE" -v error -select_streams v:0 -show_entries stream=width,height -of csv=p=0:s=x "$abs" | head -1)"
  local input=(-i "$abs")
  if [ -z "$dims" ]; then
    # audio only: black vertical background, exactly as long as the audio
    local dur
    dims="720x1280"
    dur="$("$FFPROBE" -v error -show_entries format=duration -of csv=p=0 "$abs")"
    input=(-f lavfi -i "color=c=black:s=$dims:r=30" -i "$abs" -t "$dur" -map 0:v -map 1:a)
  fi
  w="${dims%x*}"; h="${dims#*x}"
  size="${SIZE:-$(( w * 8 / 100 ))}"
  margin="${MARGIN:-$(( h * 22 / 100 ))}"
  outline=$(( size / 17 + 1 ))

  if ! python3 "$ROOT/srt_to_animated_ass.py" "$words" "$tmp/subs.ass" \
         --width "$w" --height "$h" --size "$size" --margin "$margin" --outline "$outline" \
         --font "$(font_for "$abs")" ${STYLE[@]+"${STYLE[@]}"} | sed 's/^/    /'; then
    echo "    FAILED (subtitles): $abs" >&2
    FAILED=$((FAILED + 1)); rm -rf "$tmp"; return 0
  fi

  # 3. burn
  if "$FFMPEG" -nostdin -hide_banner -loglevel error -y "${input[@]}" \
       -vf "ass=$tmp/subs.ass" -c:v libx264 -preset medium -crf 18 -pix_fmt yuv420p \
       -c:a aac -b:a 192k -movflags +faststart "$out" 2>"$tmp/ffmpeg.log"; then
    echo "    saved: animated/$folder/$name.mp4"
    DONE=$((DONE + 1))
  else
    echo "    FAILED (video): $abs" >&2
    tail -5 "$tmp/ffmpeg.log" >&2
    rm -f "$out"
    FAILED=$((FAILED + 1))
  fi
  rm -rf "$tmp"
}

# ---------- main ----------
if [ ${#INPUTS[@]} -eq 0 ]; then
  INPUTS=("$ROOT/arabic" "$ROOT/bangla" "$ROOT/international")
fi

for input in "${INPUTS[@]}"; do
  [ ! -e "$input" ] && [ -e "$ROOT/$input" ] && input="$ROOT/$input"
  if [ -d "$input" ]; then
    for f in "$input"/*; do
      [ -f "$f" ] && is_media "$f" && animate_one "$f"
    done
  elif [ -f "$input" ]; then
    animate_one "$input" explicit
  else
    echo "Not found: $input" >&2
    FAILED=$((FAILED + 1))
  fi
done

echo
echo "Done: $DONE animated, $SKIPPED skipped, $FAILED failed."
[ "$FAILED" -eq 0 ]
