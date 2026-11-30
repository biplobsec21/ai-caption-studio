#!/usr/bin/env bash
# Burn transcripts (subtitles) into videos. Run transcribe.sh first.
#
#   ./burn.sh                       every clip in arabic/ bangla/ international/
#   ./burn.sh bangla                every clip in one folder
#   ./burn.sh "bangla/[123].mp4"    one clip (several paths are fine too)
#
# Uses transcripts/<folder>/<clip name>.srt for each clip.
# Audio-only clips (.wav, .mp3, ...) get a black vertical video with the text.
#
# Options:
#   --size <px>      text size in pixels (default: 6.5% of the video width)
#   --position <p>   bottom (default), middle or top. Use top/middle if the
#                    video already has text at the bottom
#   --margin <px>    distance from the top/bottom edge (default: 12% of the height)
#   --font <name>    font (default: Kohinoor Bangla / Geeza Pro / Helvetica by folder)
#   --force          (folder runs) redo clips that already have a subtitled video
#
# Output: subtitled/<folder>/<clip name>.mp4

set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
SIZE=""
MARGIN=""
POSITION="bottom"
FONT=""
FORCE=0
INPUTS=()

while [ $# -gt 0 ]; do
  case "$1" in
    --size)    SIZE="${2:?--size needs a value}"; shift 2 ;;
    --margin)  MARGIN="${2:?--margin needs a value}"; shift 2 ;;
    --position) POSITION="${2:?--position needs a value}"; shift 2 ;;
    --font)    FONT="${2:?--font needs a value}"; shift 2 ;;
    --force)   FORCE=1; shift ;;
    -h|--help) sed -n '2,19p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    -*)        echo "Unknown option: $1 (try --help)" >&2; exit 1 ;;
    *)         INPUTS+=("$1"); shift ;;
  esac
done

# ---------- ffmpeg with subtitle support ----------
# The standard Homebrew ffmpeg has no libass, so it cannot draw subtitles.
# ffmpeg-full has it and installs next to ffmpeg without replacing it.
find_ffmpeg() {
  local p
  for p in "$(brew --prefix ffmpeg-full 2>/dev/null)/bin/ffmpeg" "$(command -v ffmpeg 2>/dev/null)"; do
    # capture first: "| grep -q" would close the pipe early and fail under pipefail
    [ -x "$p" ] && [[ "$("$p" -hide_banner -filters 2>/dev/null)" == *" ass "* ]] && { echo "$p"; return 0; }
  done
  return 1
}

if ! FFMPEG="$(find_ffmpeg)"; then
  command -v brew >/dev/null 2>&1 || { echo "Need ffmpeg with libass. Install Homebrew (https://brew.sh) and retry." >&2; exit 1; }
  echo "==> Installing ffmpeg-full (ffmpeg with subtitle support, one time)"
  brew install ffmpeg-full
  FFMPEG="$(find_ffmpeg)" || { echo "ffmpeg-full installed but has no subtitle filter." >&2; exit 1; }
fi
FFPROBE="$(dirname "$FFMPEG")/ffprobe"

# ASS alignment: 2 = bottom center, 5 = middle center, 8 = top center
case "$POSITION" in
  bottom) ALIGN=2 ;;
  middle) ALIGN=5 ;;
  top)    ALIGN=8 ;;
  *) echo "--position must be bottom, middle or top" >&2; exit 1 ;;
esac

# ---------- helpers ----------
font_for() {
  if [ -n "$FONT" ]; then echo "$FONT"; return; fi
  case "/$1/" in
    */bangla/*) echo "Kohinoor Bangla" ;;
    */arabic/*) echo "Geeza Pro" ;;
    *)          echo "Helvetica" ;;   # other scripts (Arabic, Bangla...) fall back automatically
  esac
}

is_media() {
  case "$(echo "${1##*.}" | tr '[:upper:]' '[:lower:]')" in
    mp4|mov|mkv|webm|avi|m4v|mp3|m4a|wav|aac|ogg|opus|flac) return 0 ;;
    *) return 1 ;;
  esac
}

# SRT -> ASS sized to the real video, so text is not stretched on vertical clips.
# Args: srt width height font size margin
srt_to_ass() {
  local srt="$1" w="$2" h="$3" font="$4" size="$5" margin="$6"
  local outline=$(( size / 12 + 1 )) side=$(( w / 15 ))
  cat <<EOF
[Script Info]
ScriptType: v4.00+
PlayResX: $w
PlayResY: $h
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,$font,$size,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,1,0,0,0,100,100,0,0,1,$outline,1,$ALIGN,$side,$side,$margin,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
EOF
  # 00:00:01,234 -> 0:00:01.23 ; multi-line text joined with \N ; braces removed
  awk 'BEGIN { RS=""; FS="\n" }
       function t(s) { gsub(/,/, ".", s); return substr(s, 2, 10) }
       { split($2, tt, " --> "); sub(/\r$/, "", tt[2])
         text = $3; for (i = 4; i <= NF; i++) text = text "\\N" $i
         gsub(/[{}]/, "", text); sub(/^ +/, "", text)
         printf "Dialogue: 0,%s,%s,Default,,0,0,0,,%s\n", t(tt[1]), t(tt[2]), text }' "$srt"
}

DONE=0; SKIPPED=0; FAILED=0

burn_one() {
  local file="$1"
  local abs folder name srt out dims w h size margin ass log
  abs="$(cd "$(dirname "$file")" && pwd)/$(basename "$file")"
  folder="$(basename "$(dirname "$abs")")"
  name="$(basename "$abs")"; name="${name%.*}"
  srt="$ROOT/transcripts/$folder/$name.srt"
  out="$ROOT/subtitled/$folder/$name.mp4"

  if [ ! -s "$srt" ]; then
    echo "--  no transcript yet: $folder/$name  (run: ./transcribe.sh \"$file\")" >&2
    FAILED=$((FAILED + 1)); return 0
  fi
  if [ -s "$out" ] && [ "$FORCE" -eq 0 ] && [ "${2:-}" != explicit ]; then
    echo "--  skip (already done): $folder/$name"
    SKIPPED=$((SKIPPED + 1)); return 0
  fi

  dims="$("$FFPROBE" -v error -select_streams v:0 -show_entries stream=width,height -of csv=p=0:s=x "$abs" | head -1)"
  local input=(-i "$abs")
  if [ -z "$dims" ]; then
    # audio only: black 720x1280 background, as long as the audio
    dims="720x1280"
    local dur
    dur="$("$FFPROBE" -v error -show_entries format=duration -of csv=p=0 "$abs")"
    input=(-f lavfi -i "color=c=black:s=$dims:r=30" -i "$abs" -t "$dur" -map 0:v -map 1:a)
  fi
  w="${dims%x*}"; h="${dims#*x}"
  size="${SIZE:-$(( w * 65 / 1000 ))}"
  margin="${MARGIN:-$(( h * 12 / 100 ))}"

  echo "==> $folder/$(basename "$abs")  [${w}x${h}, font: $(font_for "$abs")]"
  mkdir -p "$(dirname "$out")"
  ass="$(mktemp -t burn).ass"
  log="$(mktemp -t burn-log)"
  srt_to_ass "$srt" "$w" "$h" "$(font_for "$abs")" "$size" "$margin" > "$ass"

  if "$FFMPEG" -nostdin -hide_banner -loglevel error -y "${input[@]}" \
       -vf "ass=$ass" -c:v libx264 -preset medium -crf 20 -pix_fmt yuv420p \
       -c:a aac -b:a 192k -movflags +faststart "$out" 2>"$log"; then
    echo "    saved: subtitled/$folder/$name.mp4"
    DONE=$((DONE + 1))
  else
    echo "    FAILED: $abs" >&2
    tail -5 "$log" >&2
    rm -f "$out"
    FAILED=$((FAILED + 1))
  fi
  rm -f "$ass" "${ass%.ass}" "$log"
}

# ---------- main ----------
if [ ${#INPUTS[@]} -eq 0 ]; then
  INPUTS=("$ROOT/arabic" "$ROOT/bangla" "$ROOT/international")
fi

for input in "${INPUTS[@]}"; do
  [ ! -e "$input" ] && [ -e "$ROOT/$input" ] && input="$ROOT/$input"
  if [ -d "$input" ]; then
    for f in "$input"/*; do
      [ -f "$f" ] && is_media "$f" && burn_one "$f"
    done
  elif [ -f "$input" ]; then
    burn_one "$input" explicit
  else
    echo "Not found: $input" >&2
    FAILED=$((FAILED + 1))
  fi
done

echo
echo "Done: $DONE burned, $SKIPPED skipped, $FAILED failed."
[ "$FAILED" -eq 0 ]
