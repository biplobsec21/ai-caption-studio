/*
 * Caption logic shared by the window (live preview) and the main process (export),
 * so what you see in the preview is what gets burned into the video.
 * Same rules as srt_to_animated_ass.py.
 *
 * A word:  { s: start sec, e: end sec, t: text }
 * A line:  { words: [word...] }   (one row in the editor)
 * A group: { words, start, end }  (what is on screen at once)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Captions = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const SENTENCE_END = /[.?!।؟…,،]$/;

  const DEFAULT_STYLE = {
    mode: 'animated',        // 'animated' (word pop) or 'plain' (whole line)
    words: 3,                // max words on screen
    gap: 0.6,                // pause (s) that starts a new group
    font: 'auto',            // 'auto' = by language
    sizePct: 8,              // text size, % of video width
    marginPct: 22,           // distance from edge, % of video height
    position: 'bottom',      // bottom | middle | top
    textColor: '#FFFFFF',
    highlight: '#FFFF00',
    pop: 118,                // % scale of the spoken word
  };

  const FONT_BY_LANG = { bn: 'Kohinoor Bangla', ar: 'Geeza Pro', ur: 'Geeza Pro', fa: 'Geeza Pro' };

  function fontFor(style, lang) {
    if (style.font && style.font !== 'auto') return style.font;
    return FONT_BY_LANG[lang] || 'Helvetica';
  }

  // ---------- SRT ----------
  const TIME = /^\s*(\d+):(\d\d):(\d\d)[,.](\d{1,3})\s*-->\s*(\d+):(\d\d):(\d\d)[,.](\d{1,3})/;
  const sec = (h, m, s, ms) => +h * 3600 + +m * 60 + +s + +ms.padEnd(3, '0') / 1000;

  function parseSrt(content) {
    const lines = content.replace(/\r\n/g, '\n').split('\n');
    const cues = [];
    for (let i = 0; i < lines.length; ) {
      const m = TIME.exec(lines[i]);
      if (!m) { i++; continue; }
      const text = [];
      i++;
      while (i < lines.length) {
        if (/^\s*\d+\s*$/.test(lines[i]) && i + 1 < lines.length && TIME.test(lines[i + 1])) break;
        if (lines[i].trim()) text.push(lines[i]);
        i++;
      }
      cues.push({ s: sec(m[1], m[2], m[3], m[4]), e: sec(m[5], m[6], m[7], m[8]), raw: text.join(' ') });
    }
    return cues;
  }

  // whisper -ml 1 -sow cues -> clean words
  function cuesToWords(cues) {
    const words = [];
    for (const c of cues) {
      const t = c.raw.trim();
      if (!t || t.includes('�')) continue;        // empty or broken half-character
      if (/^[\[(].*[\])]$/.test(t)) continue;          // [Music], (applause), [_TT_...]
      if (c.e - c.s <= 0) continue;                    // cut-off duplicate at a window edge
      const prev = words[words.length - 1];
      if (prev && !c.raw.startsWith(' ') && c.s - prev.e < 0.05) {
        prev.e = c.e; prev.t += t;                     // piece of the same word
      } else {
        words.push({ s: c.s, e: c.e, t });
      }
    }
    return words;
  }

  function srtTime(t) {
    const ms = Math.max(0, Math.round(t * 1000));
    const p = (n, w = 2) => String(n).padStart(w, '0');
    return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
  }

  // one word per cue, the same format whisper writes (works with the CLI scripts)
  function wordsToSrt(lines) {
    let n = 0;
    return lines.flatMap(l => l.words).map(w => `${++n}\n${srtTime(w.s)} --> ${srtTime(w.e)}\n ${w.t}\n`).join('\n');
  }

  // ---------- editor lines ----------
  function wordsToLines(words) {
    const lines = [];
    let cur = [];
    for (const w of words) {
      if (cur.length) {
        const last = cur[cur.length - 1];
        const chars = cur.reduce((n, x) => n + x.t.length + 1, 0) + w.t.length;
        if (w.s - last.e > 0.8 || SENTENCE_END.test(last.t) || cur.length >= 8 || chars > 48) {
          lines.push({ words: cur }); cur = [];
        }
      }
      cur.push(w);
    }
    if (cur.length) lines.push({ words: cur });
    return lines;
  }

  const lineStart = l => l.words[0].s;
  const lineEnd = l => l.words[l.words.length - 1].e;
  const lineText = l => l.words.map(w => w.t).join(' ');

  // new text for a line: keep word timings if the word count is the same,
  // otherwise spread the line's time over the new words by length
  function setLineText(line, text) {
    const tokens = text.trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) return false;
    if (tokens.length === line.words.length) {
      tokens.forEach((t, i) => { line.words[i].t = t; });
      return true;
    }
    const start = lineStart(line), end = lineEnd(line);
    const total = tokens.reduce((n, t) => n + t.length + 1, 0);
    let at = start;
    line.words = tokens.map(t => {
      const d = (end - start) * (t.length + 1) / total;
      const w = { s: at, e: at + d, t };
      at += d;
      return w;
    });
    return true;
  }

  // move/stretch a line to new start/end, scaling its word timings
  function setLineTimes(line, start, end) {
    const s0 = lineStart(line), e0 = lineEnd(line);
    if (!(end > start)) return false;
    const k = (e0 - s0) > 0 ? (end - start) / (e0 - s0) : 0;
    line.words.forEach((w, i) => {
      if (k) { w.s = start + (w.s - s0) * k; w.e = start + (w.e - s0) * k; }
      else { const d = (end - start) / line.words.length; w.s = start + i * d; w.e = w.s + d; }
    });
    return true;
  }

  // ---------- on-screen groups ----------
  function buildGroups(lines, style) {
    const groups = [];
    for (const line of lines) {
      if (!line.words.length) continue;
      if (style.mode === 'plain') { groups.push({ words: line.words }); continue; }
      let cur = [];
      for (const w of line.words) {
        if (cur.length) {
          const last = cur[cur.length - 1];
          if (cur.length >= style.words || w.s - last.e > style.gap || SENTENCE_END.test(last.t)) {
            groups.push({ words: cur }); cur = [];
          }
        }
        cur.push(w);
      }
      if (cur.length) groups.push({ words: cur });
    }
    groups.forEach((g, i) => {
      g.start = g.words[0].s;
      const lastEnd = g.words[g.words.length - 1].e;
      let end = lastEnd + 0.35;                       // linger a little after the last word
      if (groups[i + 1]) end = Math.min(end, groups[i + 1].words[0].s);
      g.end = Math.max(end, lastEnd);
    });
    return groups;
  }

  // what is on screen at time t: { group, index, active } or null
  function captionAt(groups, t) {
    let lo = 0, hi = groups.length - 1, found = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (groups[mid].start <= t) { found = mid; lo = mid + 1; } else hi = mid - 1;
    }
    if (found < 0 || t >= groups[found].end) return null;
    const g = groups[found];
    let active = 0;
    g.words.forEach((w, i) => { if (w.s <= t) active = i; });
    return { group: g, index: found, active };
  }

  // ---------- ASS export ----------
  const assColour = hex => {             // #RRGGBB -> BBGGRR
    const h = hex.replace('#', '').toUpperCase();
    return h.slice(4, 6) + h.slice(2, 4) + h.slice(0, 2);
  };
  const assTime = t => {
    const cs = Math.max(0, Math.round(t * 100));
    return `${Math.floor(cs / 360000)}:${String(Math.floor(cs / 6000) % 60).padStart(2, '0')}:` +
           `${String(Math.floor(cs / 100) % 60).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`;
  };
  const assText = t => t.replace(/\\/g, '/').replace(/{/g, '(').replace(/}/g, ')');
  const ALIGN = { bottom: 2, middle: 5, top: 8 };

  function buildAss(lines, style, lang, width, height) {
    const size = Math.round(width * style.sizePct / 100);
    const margin = Math.round(height * style.marginPct / 100);
    const outline = Math.round(size / 17) + 1;
    const side = Math.round(width * 0.06);
    const hl = assColour(style.highlight);
    const pop = Math.round(style.pop), settle = Math.round((100 + pop) / 2);
    const out = [
      '[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${width}`, `PlayResY: ${height}`,
      'WrapStyle: 0', 'ScaledBorderAndShadow: yes', '',
      '[V4+ Styles]',
      'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
      // Encoding -1: detect text direction per line (Arabic stays in the right order)
      `Style: Default,${fontFor(style, lang)},${size},&H00${assColour(style.textColor)},&H00FFFFFF,&H00000000,&H90000000,-1,0,0,0,100,100,0,0,1,${outline},${Math.max(1, Math.round(outline / 2))},${ALIGN[style.position] || 2},${side},${side},${margin},-1`,
      '', '[Events]',
      'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ];
    for (const g of buildGroups(lines, style)) {
      if (style.mode === 'plain') {
        out.push(`Dialogue: 0,${assTime(g.start)},${assTime(g.end)},Default,,0,0,0,,{\\fad(120,80)}${assText(g.words.map(w => w.t).join(' '))}`);
        continue;
      }
      g.words.forEach((w, i) => {
        const end = i + 1 < g.words.length ? g.words[i + 1].s : g.end;
        if (end - w.s < 0.02) return;
        const text = g.words.map((x, j) => j === i
          ? `{\\c&H${hl}&\\t(0,90,\\fscx${pop}\\fscy${pop})\\t(90,180,\\fscx${settle}\\fscy${settle})}${assText(x.t)}{\\r}`
          : assText(x.t)).join(' ');
        out.push(`Dialogue: 0,${assTime(w.s)},${assTime(end)},Default,,0,0,0,,${i === 0 ? '{\\fad(150,0)}' : ''}${text}`);
      });
    }
    return out.join('\n') + '\n';
  }

  return {
    DEFAULT_STYLE, fontFor, parseSrt, cuesToWords, wordsToSrt, wordsToLines,
    lineStart, lineEnd, lineText, setLineText, setLineTimes,
    buildGroups, captionAt, buildAss,
  };
});
