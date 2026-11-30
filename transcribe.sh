#!/usr/bin/env bash
# Transcribe clips to text with timestamps (offline, whisper.cpp + ffmpeg).
#
#   ./transcribe.sh                      all clips in arabic/ bangla/ international/
#   ./transcribe.sh bangla               every clip in one folder
#   ./transcribe.sh "bangla/[123].mp4"   one clip (several paths are fine too)
#
# The language comes from the folder the clip is in:
#   arabic -> Arabic, bangla -> Bangla, international -> auto-detect
#
# Options:
#   --lang <code>    override the language (ar, bn, en, auto, ...)
#   --model <name>   whisper model (default: large-v3 for Bangla, large-v3-turbo otherwise)
#   --translate      write an English translation instead of the original language
#   --force          (folder runs) redo clips that already have a transcript
#   --setup          only install the tools and download the model
#
# Output: transcripts/<folder>/<clip name>.txt  (one line per segment, with timestamps)
#         transcripts/<folder>/<clip name>.srt  (subtitles)

set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
MODEL=""   # empty = pick per language (see model_for)
LANG_OVERRIDE=""
TRANSLATE=0
FORCE=0
SETUP_ONLY=0
INPUTS=()

while [ $# -gt 0 ]; do
  case "$1" in
    --lang)      LANG_OVERRIDE="${2:?--lang needs a value}"; shift 2 ;;
    --model)     MODEL="${2:?--model needs a value}"; shift 2 ;;
    --translate) TRANSLATE=1; shift ;;
    --force)     FORCE=1; shift ;;
    --setup)     SETUP_ONLY=1; shift ;;
    -h|--help)   sed -n '2,20p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    -*)          echo "Unknown option: $1 (try --help)" >&2; exit 1 ;;
    *)           INPUTS+=("$1"); shift ;;
  esac
done

# Turbo is fast and good for most languages, but poor at Bangla: use large-v3 there.
model_for() {
  if [ -n "$MODEL" ]; then echo "$MODEL"; return; fi
  case "$1" in
    bn) echo large-v3 ;;
    *)  echo large-v3-turbo ;;
  esac
}

# ---------- setup: tools + model ----------
setup() {
  local missing=()
  command -v ffmpeg >/dev/null 2>&1 || missing+=(ffmpeg)
  command -v whisper-cli >/dev/null 2>&1 || missing+=(whisper.cpp)
  if [ ${#missing[@]} -gt 0 ]; then
    if ! command -v brew >/dev/null 2>&1; then
      echo "Missing: ${missing[*]}. Install Homebrew (https://brew.sh) or these tools, then retry." >&2
      exit 1
    fi
    echo "==> Installing ${missing[*]} with Homebrew"
    brew install "${missing[@]}"
  fi
}

# Download a model once (resumable).
ensure_model() {
  local file="$ROOT/models/ggml-$1.bin"
  [ -s "$file" ] && return 0
  echo "==> Downloading model $1 (one time)"
  mkdir -p "$ROOT/models"
  # -C - resumes a partial download; retries cover dropped connections
  curl -L --fail --progress-bar -C - --retry 20 --retry-all-errors --retry-delay 3 \
    -o "$file.part" \
    "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-$1.bin"
  mv "$file.part" "$file"
}

# ---------- helpers ----------
# Folder name anywhere in the path decides the language.
lang_for() {
  if [ -n "$LANG_OVERRIDE" ]; then echo "$LANG_OVERRIDE"; return; fi
  case "/$1/" in
    */arabic/*)        echo ar ;;
    */bangla/*)        echo bn ;;
    */international/*) echo auto ;;
    *)                 echo auto ;;
  esac
}

is_media() {
  case "$(echo "${1##*.}" | tr '[:upper:]' '[:lower:]')" in
    mp4|mov|mkv|webm|avi|m4v|mp3|m4a|wav|aac|ogg|opus|flac) return 0 ;;
    *) return 1 ;;
  esac
}

# Drop zero-length segments (whisper's cut-off partial lines) and renumber.
clean_srt() {
  awk 'BEGIN { RS=""; FS="\n" }
       { split($2, t, " --> "); if (t[1] == t[2]) next
         text = $3; for (i = 4; i <= NF; i++) text = text " " $i
         sub(/^ +/, "", text); if (text == "") next
         printf "%d\n%s\n%s\n\n", ++n, $2, text }' "$1" > "$1.tmp" && mv "$1.tmp" "$1"
}

# SRT -> "[00:00:01 --> 00:00:04] text" lines
srt_to_txt() {
  awk 'BEGIN { RS=""; FS="\n" }
       { split($2, t, " --> ")
         printf "[%s --> %s] %s\n", substr(t[1], 1, 8), substr(t[2], 1, 8), $3 }' "$1"
}

DONE=0; SKIPPED=0; FAILED=0

transcribe_one() {
  local file="$1"
  local abs dir folder name lang model outdir base wav log
  abs="$(cd "$(dirname "$file")" && pwd)/$(basename "$file")"
  dir="$(dirname "$abs")"
  folder="$(basename "$dir")"
  name="$(basename "$abs")"; name="${name%.*}"
  lang="$(lang_for "$abs")"
  outdir="$ROOT/transcripts/$folder"
  base="$outdir/$name"

  if [ -s "$base.txt" ] && [ "$FORCE" -eq 0 ] && [ "${2:-}" != explicit ]; then
    echo "--  skip (already done): $folder/$name"
    SKIPPED=$((SKIPPED + 1)); return 0
  fi

  model="$(model_for "$lang")"
  echo "==> $folder/$(basename "$abs")  [language: $lang, model: $model]"
  ensure_model "$model"
  mkdir -p "$outdir"
  wav="$(mktemp -t transcribe).wav"
  log="$(mktemp -t transcribe-log)"

  # -mc 0: no carried-over context, which stops repeated/looping lines
  local args=(-m "$ROOT/models/ggml-$model.bin" -f "$wav" -l "$lang" -mc 0 -osrt -of "$base" -np)
  [ "$TRANSLATE" -eq 1 ] && args+=(--translate)

  if ffmpeg -nostdin -loglevel error -y -i "$abs" -ar 16000 -ac 1 -c:a pcm_s16le "$wav" \
     && whisper-cli "${args[@]}" >"$log" 2>&1 \
     && [ -s "$base.srt" ]; then
    clean_srt "$base.srt"
    srt_to_txt "$base.srt" > "$base.txt"
    echo "    saved: transcripts/$folder/$name.txt (+ .srt)"
    DONE=$((DONE + 1))
  else
    echo "    FAILED: $abs" >&2
    tail -5 "$log" >&2
    FAILED=$((FAILED + 1))
  fi
  rm -f "$wav" "${wav%.wav}" "$log"
}

# ---------- main ----------
setup
if [ "$SETUP_ONLY" -eq 1 ]; then
  if [ -n "$MODEL" ]; then ensure_model "$MODEL"; else ensure_model large-v3-turbo; ensure_model large-v3; fi
  echo "Setup complete."; exit 0
fi

if [ ${#INPUTS[@]} -eq 0 ]; then
  INPUTS=("$ROOT/arabic" "$ROOT/bangla" "$ROOT/international")
fi

for input in "${INPUTS[@]}"; do
  # allow "bangla" from anywhere, not just from the app folder
  [ ! -e "$input" ] && [ -e "$ROOT/$input" ] && input="$ROOT/$input"
  if [ -d "$input" ]; then
    for f in "$input"/*; do
      [ -f "$f" ] && is_media "$f" && transcribe_one "$f"
    done
  elif [ -f "$input" ]; then
    transcribe_one "$input" explicit
  else
    echo "Not found: $input" >&2
    FAILED=$((FAILED + 1))
  fi
done

echo
echo "Done: $DONE transcribed, $SKIPPED skipped, $FAILED failed."
[ "$FAILED" -eq 0 ]
