#!/usr/bin/env python3
"""Turn a word-level SRT (whisper -ml 1 -sow) into animated Shorts/Reels subtitles.

    python3 srt_to_animated_ass.py myclip_words.srt myclip.ass [options]

- 2-3 words on screen at a time
- the word being spoken turns a highlight colour and pops (scales up)
- each new group of words fades in
- works with Bangla, Arabic (right-to-left), English and mixed text
"""
import argparse
import re
import sys

TIME = re.compile(r"^\s*(\d+):(\d\d):(\d\d)[,.](\d{1,3})\s*-->\s*(\d+):(\d\d):(\d\d)[,.](\d{1,3})")
SENTENCE_END = (".", "?", "!", "।", "؟", "…", ",", "،")
# ASS colours are BBGGRR; names are easier to remember
COLOURS = {
    "yellow": "00FFFF", "green": "00FF00", "red": "0000FF", "cyan": "FFFF00",
    "orange": "00A5FF", "pink": "B469FF", "white": "FFFFFF",
}
ALIGN = {"bottom": 2, "middle": 5, "top": 8}


def seconds(h, m, s, ms):
    return int(h) * 3600 + int(m) * 60 + int(s) + int(ms.ljust(3, "0")) / 1000


def parse_srt(path):
    """Return [(start, end, raw_text)] for every cue, keeping the leading space."""
    with open(path, encoding="utf-8-sig", errors="replace") as f:
        lines = f.read().replace("\r\n", "\n").split("\n")
    cues = []
    i = 0
    while i < len(lines):
        m = TIME.match(lines[i])
        if not m:
            i += 1
            continue
        start, end = seconds(*m.group(1, 2, 3, 4)), seconds(*m.group(5, 6, 7, 8))
        text = []
        i += 1
        while i < len(lines):
            # the next cue starts with an index line followed by a time line
            if lines[i].strip().isdigit() and i + 1 < len(lines) and TIME.match(lines[i + 1]):
                break
            if lines[i].strip():
                text.append(lines[i])
            i += 1
        cues.append((start, end, " ".join(text)))
    return cues


def to_words(cues):
    """Clean cues into words; join pieces that whisper split inside a word."""
    words = []
    for start, end, raw in cues:
        text = raw.strip()
        if not text or "�" in text:  # empty, or a broken half-character
            continue
        if end - start <= 0:  # whisper's cut-off duplicate at a 30 s window edge
            continue
        if re.fullmatch(r"[\[(].*[\])]", text):  # [Music], (applause), [_TT_...]
            continue
        if words and not raw.startswith(" ") and start - words[-1][1] < 0.05:
            s, _, t = words[-1]
            words[-1] = [s, end, t + text]
        else:
            words.append([start, end, text])
    return words


def group_words(words, max_words, gap, max_chars):
    groups, cur = [], []
    for w in words:
        if cur:
            chars = sum(len(x[2]) + 1 for x in cur) + len(w[2])
            if (len(cur) >= max_words or w[0] - cur[-1][1] > gap
                    or cur[-1][2].endswith(SENTENCE_END) or chars > max_chars):
                groups.append(cur)
                cur = []
        cur.append(w)
    if cur:
        groups.append(cur)
    return groups


def ass_time(t):
    t = max(t, 0)
    cs = int(round(t * 100))
    return "%d:%02d:%02d.%02d" % (cs // 360000, cs // 6000 % 60, cs // 100 % 60, cs % 100)


def clean(text):
    return text.replace("\\", "/").replace("{", "(").replace("}", ")")


def build(words, a):
    hl = COLOURS.get(a.highlight.lower(), a.highlight.strip("&Hh"))
    pop = a.pop
    max_chars = int((a.width * 0.88) / (a.size * 0.5)) * 2  # about two lines
    groups = group_words(words, a.words, a.gap, max_chars)

    out = [
        "[Script Info]",
        "ScriptType: v4.00+",
        "PlayResX: %d" % a.width,
        "PlayResY: %d" % a.height,
        "WrapStyle: 0",
        "ScaledBorderAndShadow: yes",
        "",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, "
        "Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, "
        "Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
        # Encoding -1 = detect text direction per line; otherwise libass forces
        # left-to-right and Arabic words get reordered around the highlight
        "Style: Default,%s,%d,&H00FFFFFF,&H00FFFFFF,&H00000000,&H90000000,-1,0,0,0,100,100,0,0,1,%s,%s,%d,%d,%d,%d,-1"
        % (a.font, a.size, a.outline, max(1, round(a.outline / 2)), ALIGN[a.position],
           int(a.width * 0.06), int(a.width * 0.06), a.margin),
        "",
        "[Events]",
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ]

    for gi, g in enumerate(groups):
        next_start = groups[gi + 1][0][0] if gi + 1 < len(groups) else None
        # keep the group a little after the last word, but never over the next group
        group_end = g[-1][1] + 0.35
        if next_start is not None:
            group_end = min(group_end, next_start)
        group_end = max(group_end, g[-1][1])

        for i, (start, _, _) in enumerate(g):
            end = g[i + 1][0] if i + 1 < len(g) else group_end
            if end - start < 0.02:
                continue
            parts = []
            for j, (_, _, text) in enumerate(g):
                if j == i:
                    # highlight colour, quick pop up, settle slightly larger
                    parts.append(
                        "{\\c&H%s&\\t(0,90,\\fscx%d\\fscy%d)\\t(90,180,\\fscx%d\\fscy%d)}%s{\\r}"
                        % (hl, pop, pop, (100 + pop) // 2, (100 + pop) // 2, clean(text)))
                else:
                    parts.append(clean(text))
            fade = "{\\fad(150,0)}" if i == 0 else ""
            out.append("Dialogue: 0,%s,%s,Default,,0,0,0,,%s%s"
                       % (ass_time(start), ass_time(end), fade, " ".join(parts)))
    return "\n".join(out) + "\n", len(groups)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("srt", help="word-level SRT from whisper (-ml 1 -sow)")
    p.add_argument("ass", help="animated subtitle file to write")
    p.add_argument("--words", type=int, default=3, help="max words on screen at once (3)")
    p.add_argument("--gap", type=float, default=0.6, help="pause in seconds that starts a new group (0.6)")
    p.add_argument("--font", default="Hind Siliguri", help="font name")
    p.add_argument("--size", type=int, default=86, help="text size in px (86)")
    p.add_argument("--outline", type=float, default=5, help="black outline thickness (5)")
    p.add_argument("--margin", type=int, default=420, help="distance from the edge in px (420)")
    p.add_argument("--position", choices=sorted(ALIGN), default="bottom", help="bottom, middle or top")
    p.add_argument("--highlight", default="00FFFF",
                   help="spoken-word colour: BBGGRR hex or a name (%s)" % ", ".join(COLOURS))
    p.add_argument("--pop", type=int, default=118, help="pop scale of the spoken word in %% (118)")
    p.add_argument("--width", type=int, default=1080, help="video width (1080)")
    p.add_argument("--height", type=int, default=1920, help="video height (1920)")
    a = p.parse_args()

    if not re.fullmatch(r"[0-9A-Fa-f]{6}", COLOURS.get(a.highlight.lower(), a.highlight.strip("&Hh"))):
        sys.exit("--highlight must be BBGGRR hex (e.g. 00FFFF) or one of: %s" % ", ".join(COLOURS))

    words = to_words(parse_srt(a.srt))
    if not words:
        sys.exit("No words found in the SRT: %s" % a.srt)
    text, n = build(words, a)
    with open(a.ass, "w", encoding="utf-8") as f:
        f.write(text)
    print("%d words in %d groups -> %s" % (len(words), n, a.ass))


if __name__ == "__main__":
    main()
