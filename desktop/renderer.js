/* Caption Studio: window logic. Caption rules live in captions.js. */
const C = window.Captions;
const $ = id => document.getElementById(id);
const video = $('video');

const state = {
  tools: null,
  file: null, url: null, info: null, output: null,
  lang: 'auto', model: 'auto',
  lines: [],
  style: { ...C.DEFAULT_STYLE },
  groups: [],
  styled: false, exported: false,
};
const undoStack = [];

const LANGS = ['auto', 'bn', 'ar', 'en', 'hi', 'ur', 'fa', 'tr', 'id', 'ms', 'es', 'fr', 'de', 'ru', 'zh', 'ja'];
const langName = code => {
  if (!code || code === 'auto') return 'Auto-detect';
  try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(code); } catch { return code; }
};
const FONTS = ['auto', 'Kohinoor Bangla', 'Bangla Sangam MN', 'Geeza Pro', 'SF Arabic', 'Noto Nastaliq Urdu',
               'Helvetica Neue', 'Helvetica', 'Arial', 'Avenir Next', 'Futura', 'Impact'];
const SWATCHES = ['#FFFF00', '#00FF66', '#FF3B30', '#00E5FF', '#FFA500', '#FF69B4', '#FFFFFF'];

// ---------- helpers ----------
function fmt(t) {
  t = Math.max(0, t || 0);
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
}
function parseTime(str) {
  const m = /^\s*(?:(\d+):)?(\d+(?:\.\d+)?)\s*$/.exec(str);
  return m ? (+(m[1] || 0)) * 60 + +m[2] : NaN;
}
let toastTimer;
function toast(msg, { error = false, actions = [], ms = 5000 } = {}) {
  const el = $('toast');
  el.className = 'toast' + (error ? ' error' : '');
  el.textContent = '';
  const span = document.createElement('span'); span.className = 'msg'; span.textContent = msg; el.append(span);
  for (const [label, fn] of actions) {
    const b = document.createElement('button'); b.className = 'btn small'; b.textContent = label;
    b.onclick = () => { fn(); el.classList.add('hidden'); };
    el.append(b);
  }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), actions.length ? ms * 2 : ms);
}
const errText = e => String(e && e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

// ---------- steps ----------
function updateSteps() {
  const has = !!state.file, lines = state.lines.length > 0;
  const status = { 1: has ? 'done' : 'current', 2: lines ? 'done' : has ? 'current' : '',
                   3: lines ? (state.styled ? 'done' : 'current') : '',
                   4: state.exported ? 'done' : lines && state.styled ? 'current' : '' };
  document.querySelectorAll('#steps li').forEach(li => { li.className = status[li.dataset.step] || ''; });
  $('exportBtn').disabled = !lines;
}

// ---------- open ----------
async function openFile(file) {
  if (!file) return;
  try {
    await flushSave();
    const r = await window.api.openVideo(file);
    Object.assign(state, { file: r.file, url: r.url, info: r.info, output: r.output, styled: false, exported: false });
    const p = r.project;
    state.lines = p && p.lines ? p.lines : [];
    state.lang = p && p.lang ? p.lang : 'auto';
    state.model = p && p.model ? p.model : 'auto';
    state.style = { ...C.DEFAULT_STYLE, ...(p && p.style || {}) };
    undoStack.length = 0;

    $('empty').classList.add('hidden');
    $('work').classList.remove('hidden');
    video.src = r.url;
    $('audioOnly').classList.toggle('hidden', r.info.hasVideo);
    document.title = `${r.name} · Caption Studio`;
    $('langSel').value = LANGS.includes(guessLang(r.file)) ? guessLang(r.file) : 'auto';
    updateModelNote();
    $('saveStatus').textContent = p ? 'Loaded saved transcript' : '';
    showStartCard(!state.lines.length);
    renderMeta(); renderLines(); syncStyleControls(); regroup(); layoutFrame(); updateSteps();
  } catch (e) {
    toast(errText(e), { error: true });
  }
}
function guessLang(file) {
  const f = file.toLowerCase();
  return f.includes('/bangla/') ? 'bn' : f.includes('/arabic/') ? 'ar' : 'auto';
}
async function chooseFile() { openFile(await window.api.pickVideo()); }

function renderMeta() {
  const i = state.info || {};
  const bits = [];
  if (state.lines.length) bits.push(`<span class="badge">${langName(state.lang)}</span>`);
  bits.push(i.hasVideo ? `${i.width}×${i.height}` : 'audio only');
  bits.push(fmt(i.duration));
  if (state.lines.length) bits.push(`${state.lines.length} lines`);
  $('meta').innerHTML = bits.join(' · ');
  $('retranscribeBtn').classList.toggle('hidden', !state.lines.length);
}

function showStartCard(show, keepOption = false) {
  $('startCard').classList.toggle('hidden', !show);
  $('cancelStartBtn').classList.toggle('hidden', !keepOption);
  $('lines').classList.toggle('hidden', show && !keepOption ? true : false);
  $('tips').classList.toggle('hidden', !state.lines.length);
}

// ---------- transcribe ----------
async function transcribe() {
  if (state.lines.length && !confirm('Replace the current transcript (and your edits) with a new one?')) return;
  showProgress('Starting…');
  try {
    const r = await window.api.transcribe(state.file, { lang: $('langSel').value, model: $('modelSel').value });
    pushUndo();
    Object.assign(state, { lines: r.lines, lang: r.lang, model: r.model });
    showStartCard(false);
    renderMeta(); renderLines(); syncStyleControls(); applyCapStyle(); regroup(); updateSteps();
    await saveNow();
    toast(`Transcribed in ${langName(r.lang)}: ${r.lines.length} lines. Click any line to edit it.`);
  } catch (e) {
    const msg = errText(e);
    toast(msg === 'Cancelled' ? 'Transcription cancelled.' : `Transcription failed:\n${msg}`, { error: msg !== 'Cancelled' });
  } finally {
    hideProgress();
  }
}

function showProgress(stage) {
  $('progStage').textContent = stage;
  $('progNote').textContent = '';
  $('progBar').style.width = '0';
  $('progBar').parentElement.classList.add('indeterminate');
  $('progress').classList.remove('hidden');
}
function hideProgress() { $('progress').classList.add('hidden'); }
window.api.onProgress(p => {
  $('progStage').textContent = p.stage;
  const bar = $('progBar');
  if (p.pct > 0) { bar.parentElement.classList.remove('indeterminate'); bar.style.width = p.pct + '%'; }
  else { bar.parentElement.classList.add('indeterminate'); }
  if (p.lang) {
    $('progNote').textContent = `Language: ${langName(p.lang)}` +
      (p.model === 'large-v3' ? ' · using the large model for accuracy, this can take a few minutes' : '') +
      (p.pct > 0 ? ` · ${p.pct}%` : '');
  } else if (p.pct > 0) {
    $('progNote').textContent = `${p.pct}%`;
  }
});

// ---------- editor ----------
function pushUndo() {
  undoStack.push(JSON.stringify(state.lines));
  if (undoStack.length > 100) undoStack.shift();
}
function undo() {
  if (!undoStack.length) return;
  state.lines = JSON.parse(undoStack.pop());
  changed(true);
}
// after any edit: redraw what depends on the lines and save
function changed(rerender) {
  if (rerender) renderLines();
  renderMeta(); regroup(); updateSteps(); scheduleSave();
}

function renderLines() {
  const box = $('lines');
  box.textContent = '';
  state.lines.forEach((line, i) => {
    const row = document.createElement('div');
    row.className = 'row'; row.dataset.i = i;

    const times = document.createElement('div'); times.className = 'times';
    for (const which of ['start', 'end']) {
      const inp = document.createElement('input');
      inp.type = 'text'; inp.dataset.which = which; inp.spellcheck = false;
      inp.value = fmt(which === 'start' ? C.lineStart(line) : C.lineEnd(line));
      inp.title = which === 'start' ? 'Start time' : 'End time';
      times.append(inp);
    }

    const text = document.createElement('div');
    text.className = 'text';
    text.contentEditable = 'plaintext-only';
    text.dir = 'auto';
    text.spellcheck = false;
    text.textContent = C.lineText(line);

    const acts = document.createElement('div'); acts.className = 'row-actions';
    for (const [act, label, title] of [['play', '▶', 'Play this line'], ['merge', '⤓', 'Join with the next line'], ['delete', '✕', 'Delete line']]) {
      if (act === 'merge' && i === state.lines.length - 1) continue;
      const b = document.createElement('button'); b.dataset.act = act; b.textContent = label; b.title = title;
      acts.append(b);
    }
    row.append(times, text, acts);
    box.append(row);
  });
  activeRow = -1;
}

const rowIndex = el => +el.closest('.row').dataset.i;

function caretOffset(el) {
  const sel = getSelection();
  if (!sel.rangeCount) return 0;
  const r = sel.getRangeAt(0), pre = r.cloneRange();
  pre.selectNodeContents(el); pre.setEnd(r.endContainer, r.endOffset);
  return pre.toString().length;
}
function focusText(i, offset) {
  const el = document.querySelector(`.row[data-i="${i}"] .text`);
  if (!el) return;
  el.focus();
  const node = el.firstChild;
  const sel = getSelection(), r = document.createRange();
  if (node) { r.setStart(node, Math.min(offset, node.length)); r.collapse(true); }
  else { r.selectNodeContents(el); r.collapse(true); }
  sel.removeAllRanges(); sel.addRange(r);
}

// save the text of row i; returns false if the line was deleted
function commitText(i, el) {
  const line = state.lines[i];
  if (!line) return true;
  const text = el.textContent.replace(/\s+/g, ' ').trim();
  if (text === C.lineText(line)) return true;
  pushUndo();
  if (!text) { state.lines.splice(i, 1); changed(true); return false; }
  C.setLineText(line, text);
  el.textContent = C.lineText(line);
  changed(false);
  return true;
}

function splitLine(i, el) {
  const line = state.lines[i];
  const raw = el.textContent, off = caretOffset(el);
  const before = raw.slice(0, off).trim(), after = raw.slice(off).trim();
  if (!before || !after) return;
  pushUndo();
  C.setLineText(line, `${before} ${after}`);
  const k = before.split(/\s+/).length;
  state.lines.splice(i, 1, { words: line.words.slice(0, k) }, { words: line.words.slice(k) });
  changed(true);
  focusText(i + 1, 0);
}

function mergeLines(i) {     // join line i+1 into line i
  if (i < 0 || i + 1 >= state.lines.length) return;
  pushUndo();
  const at = C.lineText(state.lines[i]).length + 1;
  state.lines[i].words.push(...state.lines[i + 1].words);
  state.lines.splice(i + 1, 1);
  changed(true);
  return at;
}

$('lines').addEventListener('click', e => {
  const row = e.target.closest('.row');
  if (!row) return;
  const i = +row.dataset.i, act = e.target.dataset.act;
  if (act === 'delete') {
    pushUndo(); state.lines.splice(i, 1); changed(true);
    toast('Line deleted.', { actions: [['Undo', undo]] });
  } else if (act === 'merge') {
    mergeLines(i);
  } else if (act === 'play') {
    seek(C.lineStart(state.lines[i])); video.play();
  } else if (!e.target.closest('input, .text')) {
    seek(C.lineStart(state.lines[i]));
  }
});
$('lines').addEventListener('focusin', e => {
  if (e.target.classList.contains('text')) { video.pause(); seek(C.lineStart(state.lines[rowIndex(e.target)])); }
});
$('lines').addEventListener('focusout', e => {
  if (e.target.classList.contains('text') && !e.target.dataset.skipCommit) commitText(rowIndex(e.target), e.target);
  delete e.target.dataset.skipCommit;
});
$('lines').addEventListener('keydown', e => {
  const el = e.target;
  if (el.classList.contains('text')) {
    const i = rowIndex(el);
    if (e.key === 'Enter') {
      e.preventDefault();
      el.dataset.skipCommit = '1';
      splitLine(i, el);
    } else if (e.key === 'Backspace' && i > 0 && caretOffset(el) === 0 && getSelection().isCollapsed) {
      e.preventDefault();
      el.dataset.skipCommit = '1';
      if (commitText(i, el) === false) return;
      const at = mergeLines(i - 1);
      focusText(i - 1, at);
    } else if (e.key === 'Escape') {
      el.dataset.skipCommit = '1';
      el.textContent = C.lineText(state.lines[i]);
      el.blur();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      el.blur();
      focusText(Math.max(0, Math.min(state.lines.length - 1, i + (e.shiftKey ? -1 : 1))), 0);
    }
  } else if (el.matches('.times input') && e.key === 'Enter') {
    el.blur();
  }
});
$('lines').addEventListener('change', e => {
  const inp = e.target;
  if (!inp.matches('.times input')) return;
  const i = rowIndex(inp), line = state.lines[i];
  const v = parseTime(inp.value);
  let s = C.lineStart(line), en = C.lineEnd(line);
  if (inp.dataset.which === 'start') s = v; else en = v;
  if (!(s >= 0) || !(en > s) || en > (state.info.duration || Infinity) + 1) {
    inp.classList.add('bad');
    toast('Use a time like 0:12.50, with the end after the start.', { error: true });
    return;
  }
  inp.classList.remove('bad');
  pushUndo();
  C.setLineTimes(line, s, en);
  state.lines.sort((a, b) => C.lineStart(a) - C.lineStart(b));
  changed(true);
  seek(s);
});

// ---------- save ----------
let saveTimer = null;
function scheduleSave() {
  $('saveStatus').textContent = 'Editing…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 700);
}
async function saveNow() {
  clearTimeout(saveTimer); saveTimer = null;
  if (!state.file || !state.lines.length) return;
  try {
    await window.api.saveProject(state.file, { lang: state.lang, model: state.model, lines: state.lines, style: state.style });
    $('saveStatus').textContent = 'Saved';
  } catch (e) {
    $('saveStatus').textContent = 'Not saved';
    toast(`Could not save: ${errText(e)}`, { error: true });
  }
}
async function flushSave() {
  const el = document.activeElement;
  if (el && el.classList && el.classList.contains('text')) el.blur();
  if (saveTimer) await saveNow();
}

// ---------- video & caption preview ----------
function seek(t) { video.currentTime = Math.max(0, t + 0.001); drawCaption(true); }

function layoutFrame() {
  if (!state.info) return;
  const stage = $('stage').getBoundingClientRect();
  const vw = state.info.hasVideo ? state.info.width : 720, vh = state.info.hasVideo ? state.info.height : 1280;
  const maxW = stage.width - 28, maxH = stage.height - 28;
  const k = Math.min(maxW / vw, maxH / vh);
  const frame = $('frame');
  frame.style.width = Math.max(50, vw * k) + 'px';
  frame.style.height = Math.max(50, vh * k) + 'px';
  applyCapStyle();
}
new ResizeObserver(layoutFrame).observe($('stage'));

// libass sizes text so the font's full height (ascent + descent) equals the size;
// CSS sizes the em box. Measure the font to make the preview match the export.
const metricCache = {};
function fontHeightRatio(font) {
  if (!metricCache[font]) {
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.font = `bold 100px "${font}"`;
    const m = ctx.measureText('Hgবআ');
    const r = (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent) / 100;
    metricCache[font] = r > 0.5 && r < 3 ? r : 1.2;
  }
  return metricCache[font];
}

function applyCapStyle() {
  const s = state.style, cap = $('cap'), frame = $('frame');
  const fw = frame.clientWidth, fh = frame.clientHeight;
  if (!fw) return;
  const font = C.fontFor(s, state.lang);
  const vw = state.info && state.info.hasVideo ? state.info.width : 720;
  const assSize = fw * s.sizePct / 100;                         // same rule as the export
  const outline = (assSize / 17 + fw / vw);                     // export: size/17 + 1 (video px)
  cap.style.fontFamily = `"${font}", "Kohinoor Bangla", "Geeza Pro", sans-serif`;
  cap.style.fontSize = (assSize / fontHeightRatio(font)) + 'px';
  cap.style.color = s.textColor;
  cap.style.setProperty('--outline', (outline * 2).toFixed(1) + 'px');
  cap.style.setProperty('--hl', s.highlight);
  cap.style.setProperty('--pop', (s.pop / 100) + 'em');
  cap.style.setProperty('--settle', ((100 + s.pop) / 200) + 'em');
  cap.style.top = cap.style.bottom = ''; cap.style.transform = '';
  if (s.position === 'top') cap.style.top = s.marginPct + '%';
  else if (s.position === 'middle') { cap.style.top = '50%'; cap.style.transform = 'translateY(-50%)'; }
  else cap.style.bottom = s.marginPct + '%';
}

function regroup() {
  state.groups = C.buildGroups(state.lines, state.style);
  drawCaption(true);
}

let lastKey = null, lastGroup = -1, activeRow = -1;
function drawCaption(force) {
  const t = video.currentTime;
  const c = C.captionAt(state.groups, t);
  const key = c ? (state.style.mode === 'plain' ? `${c.index}` : `${c.index}:${c.active}`) : '';
  if (key === lastKey && !force) return;
  lastKey = key;
  const cap = $('cap');
  cap.textContent = '';
  if (!c) { lastGroup = -1; return; }
  c.group.words.forEach((w, j) => {
    if (j) cap.append(' ');
    const span = document.createElement('span');
    span.textContent = w.t;
    if (state.style.mode !== 'plain' && j === c.active) span.className = 'hl';
    cap.append(span);
  });
  if (c.index !== lastGroup) {
    cap.classList.remove('fade'); void cap.offsetWidth; cap.classList.add('fade');
    lastGroup = c.index;
  }
}

function markActiveRow() {
  const t = video.currentTime;
  let idx = -1;
  for (let i = 0; i < state.lines.length; i++) {
    if (C.lineStart(state.lines[i]) <= t + 0.01) idx = i; else break;
  }
  if (idx >= 0 && t > C.lineEnd(state.lines[idx]) + 0.5) idx = -1;
  if (idx === activeRow) return;
  const box = $('lines');
  box.querySelectorAll('.row.active').forEach(r => r.classList.remove('active'));
  activeRow = idx;
  if (idx < 0) return;
  const row = box.querySelector(`.row[data-i="${idx}"]`);
  if (!row) return;
  row.classList.add('active');
  const editing = document.activeElement && box.contains(document.activeElement);
  if (!video.paused && !editing) row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function tick() {
  if (state.file) {
    drawCaption(false);
    markActiveRow();
    const d = video.duration || (state.info && state.info.duration) || 0;
    $('timeNow').textContent = fmt(video.currentTime);
    $('timeTotal').textContent = fmt(d);
    if (!seeking && d) $('seek').value = Math.round(video.currentTime / d * 1000);
  }
  requestAnimationFrame(tick);
}
let seeking = false;
$('seek').addEventListener('input', () => {
  seeking = true;
  const d = video.duration || (state.info && state.info.duration) || 0;
  video.currentTime = $('seek').value / 1000 * d;
});
$('seek').addEventListener('change', () => { seeking = false; });
function togglePlay() { if (video.paused) video.play(); else video.pause(); }
$('playBtn').onclick = togglePlay;
video.addEventListener('play', () => { $('playBtn').textContent = '❚❚'; });
video.addEventListener('pause', () => { $('playBtn').textContent = '▶'; });
video.addEventListener('click', togglePlay);

// ---------- style controls ----------
function syncStyleControls() {
  const s = state.style;
  document.querySelectorAll('.seg').forEach(seg => {
    seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.val === s[seg.dataset.key]));
  });
  document.querySelectorAll('#stylePanel [data-key]').forEach(el => {
    if (el.matches('input, select')) el.value = s[el.dataset.key];
  });
  $('swatches').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.c.toUpperCase() === s.highlight.toUpperCase()));
  $('hlCustom').value = s.highlight;
  $('wordsOut').textContent = s.words;
  $('popOut').textContent = s.pop + '%';
  $('sizeOut').textContent = s.sizePct + '%';
  $('marginOut').textContent = s.marginPct + '%';
  $('stylePanel').classList.toggle('off', s.mode === 'plain');
  $('fontSel').options[0].textContent = `Auto (${C.fontFor({ font: 'auto' }, state.lang)})`;
}
function setStyle(key, val) {
  state.style[key] = val;
  state.styled = true;
  syncStyleControls(); applyCapStyle(); regroup(); updateSteps();
  if (state.lines.length) scheduleSave();
}

function buildControls() {
  const langSel = $('langSel');
  LANGS.forEach(l => langSel.add(new Option(l === 'auto' ? 'Auto-detect (recommended)' : langName(l), l)));
  fillModelSelect();
  const fontSel = $('fontSel');
  FONTS.forEach(f => fontSel.add(new Option(f === 'auto' ? 'Auto' : f, f)));

  const sw = $('swatches');
  SWATCHES.forEach(c => {
    const b = document.createElement('button');
    b.dataset.c = c; b.style.background = c; b.title = c;
    b.onclick = () => setStyle('highlight', c);
    sw.append(b);
  });
  const custom = document.createElement('input');
  custom.type = 'color'; custom.id = 'hlCustom'; custom.title = 'Custom colour';
  custom.oninput = () => setStyle('highlight', custom.value.toUpperCase());
  sw.append(custom);

  document.querySelectorAll('.seg').forEach(seg => seg.addEventListener('click', e => {
    if (e.target.dataset.val) setStyle(seg.dataset.key, e.target.dataset.val);
  }));
  document.querySelectorAll('#stylePanel input[data-key], #stylePanel select[data-key]').forEach(el => {
    el.addEventListener('input', () => {
      const v = el.type === 'range' ? +el.value : el.value;
      setStyle(el.dataset.key, el.type === 'color' ? v.toUpperCase() : v);
    });
  });
  $('resetStyleBtn').onclick = () => { state.style = { ...C.DEFAULT_STYLE }; setStyle('mode', state.style.mode); };
}

// ---------- whisper models ----------
function fillModelSelect() {
  const sel = $('modelSel'), keep = sel.value;
  sel.textContent = '';
  sel.add(new Option('Auto (large-v3 for Bangla, turbo otherwise)', 'auto'));
  state.tools.models.forEach(m => sel.add(new Option(m, m)));
  sel.value = [...sel.options].some(o => o.value === keep) ? keep : 'auto';
  updateModelNote();
}

// explain in the Transcribe panel when the model it needs isn't downloaded
function updateModelNote() {
  const have = state.tools.models, note = $('modelNote');
  note.textContent = '';
  $('transcribeBtn').disabled = !have.length;
  const link = (text) => {
    const b = document.createElement('button'); b.className = 'link'; b.textContent = text;
    b.onclick = openModels; return b;
  };
  if (!have.length) {
    note.append('No model downloaded yet. ', link('Download a model…'));
  } else if ($('modelSel').value === 'auto' && $('langSel').value === 'bn' && !have.includes('large-v3')) {
    note.append(`large-v3 (best for Bangla) isn't downloaded, so ${have.includes('large-v3-turbo') ? 'turbo' : have[0]} will be used. `, link('Download it…'));
  } else {
    note.append(link('Download more models…'));
  }
}

async function refreshTools() {
  state.tools = await window.api.tools();
  const t = state.tools, missing = [];
  if (!t.whisper) missing.push('whisper-cli (brew install whisper.cpp)');
  if (!t.ffmpeg) missing.push('ffmpeg-full (brew install ffmpeg-full)');
  if (!t.models.length) missing.push('a whisper model');
  $('toolWarn').textContent = missing.length ? 'Missing: ' + missing.join(', ') : '';
  $('getModelBtn').classList.toggle('hidden', t.models.length > 0);
  $('modelCount').textContent = t.models.length ? t.models.join(', ') : 'none yet';
  $('workspace').textContent = t.workspace.replace(/^\/Users\/[^/]+/, '~');
  $('workspace').title = t.workspace;
  if ($('modelSel').options.length) fillModelSelect();
}

const dlState = {};    // name -> { received, total, retry }
const gb = n => (n / 1e9).toFixed(n < 1e9 ? 2 : 1) + ' GB';

async function renderModels() {
  const list = await window.api.modelList();
  $('modelsDir').textContent = state.tools.workspace.replace(/^\/Users\/[^/]+/, '~') + '/models';
  const box = $('modelList');
  box.textContent = '';
  for (const m of list) {
    const row = document.createElement('div'); row.className = 'model-row';
    const info = document.createElement('div');
    const name = document.createElement('div'); name.className = 'name'; name.textContent = m.name;
    const size = document.createElement('small'); size.textContent = m.size; name.append(size);
    const note = document.createElement('div'); note.className = 'note'; note.textContent = m.note;
    info.append(name, note);

    const side = document.createElement('div');
    const d = dlState[m.name];
    if (m.installed) {
      side.innerHTML = '<span class="ok">✓ Installed</span>';
    } else if (m.downloading) {
      const b = document.createElement('button'); b.className = 'btn small'; b.textContent = 'Cancel';
      b.onclick = () => window.api.cancelDownload(m.name);
      side.append(b);
    } else {
      const b = document.createElement('button'); b.className = 'btn small primary';
      b.textContent = m.partial ? `Resume (${gb(m.partial)} done)` : 'Download';
      b.onclick = () => downloadModel(m.name);
      side.append(b);
    }
    row.append(info, side);

    if (m.downloading) {
      const dl = document.createElement('div'); dl.className = 'dl'; dl.dataset.model = m.name;
      dl.innerHTML = '<div class="bar"><div></div></div><span></span>';
      row.append(dl);
      paintDownload(dl, d);
    }
    box.append(row);
  }
}

function paintDownload(dl, d) {
  if (!dl) return;
  const bar = dl.querySelector('.bar'), label = dl.querySelector('span');
  if (!d || !d.total) {
    bar.classList.add('indeterminate'); label.textContent = d && d.retry ? `reconnecting (try ${d.retry + 1})…` : 'starting…';
    return;
  }
  bar.classList.remove('indeterminate');
  const pct = Math.floor(d.received / d.total * 100);
  bar.firstChild.style.width = pct + '%';
  label.textContent = `${gb(d.received)} of ${gb(d.total)} · ${pct}%` + (d.retry ? ` · reconnecting (try ${d.retry + 1})…` : '');
}

async function downloadModel(name) {
  dlState[name] = null;
  const p = window.api.downloadModel(name);
  await new Promise(r => setTimeout(r, 50));     // let main register it before redrawing
  renderModels();
  try {
    await p;
    toast(`Model ${name} downloaded. Ready to transcribe.`);
  } catch (e) {
    const msg = errText(e);
    toast(msg === 'Cancelled' ? `Download of ${name} paused. Click Resume to continue.` : `Download of ${name} failed:\n${msg}`,
          { error: msg !== 'Cancelled' });
  } finally {
    delete dlState[name];
    await refreshTools();
    if (!$('modelsModal').classList.contains('hidden')) renderModels();
  }
}

window.api.onDownload(d => {
  if (d.done) return;
  const prev = dlState[d.name] || {};
  dlState[d.name] = d.retry ? { ...prev, retry: d.retry } : { received: d.received, total: d.total, retry: 0 };
  paintDownload(document.querySelector(`.dl[data-model="${d.name}"]`), dlState[d.name]);
});

function openModels() {
  $('modelsModal').classList.remove('hidden');
  renderModels();
}
$('closeModels').onclick = () => $('modelsModal').classList.add('hidden');
$('modelsModal').addEventListener('click', e => { if (e.target.id === 'modelsModal') $('closeModels').onclick(); });
$('manageModels').onclick = openModels;
$('getModelBtn').onclick = openModels;
$('langSel').addEventListener('change', updateModelNote);
$('modelSel').addEventListener('change', updateModelNote);

// ---------- export ----------
async function exportVideo() {
  if (!state.lines.length) return;
  await flushSave();
  const out = await window.api.pickOutput(state.file);
  if (!out) return;
  video.pause();
  showProgress('Exporting video');
  try {
    await window.api.exportVideo(state.file, out, { lang: state.lang, lines: state.lines, style: state.style });
    state.exported = true; updateSteps();
    toast(`Exported: ${out.split('/').pop()}`, { actions: [['Play', () => window.api.openFile(out)], ['Show in Finder', () => window.api.reveal(out)]] });
  } catch (e) {
    const msg = errText(e);
    toast(msg === 'Cancelled' ? 'Export cancelled.' : `Export failed:\n${msg}`, { error: msg !== 'Cancelled' });
  } finally {
    hideProgress();
  }
}

// ---------- wiring ----------
$('openBtn').onclick = chooseFile;
$('emptyOpenBtn').onclick = chooseFile;
$('transcribeBtn').onclick = transcribe;
$('retranscribeBtn').onclick = () => showStartCard(true, true);
$('cancelStartBtn').onclick = () => showStartCard(false);
$('exportBtn').onclick = exportVideo;
$('cancelBtn').onclick = () => window.api.cancel();

// drag & drop anywhere
window.addEventListener('dragover', e => { e.preventDefault(); $('drop').classList.add('over'); });
window.addEventListener('dragleave', e => { if (!e.relatedTarget) $('drop').classList.remove('over'); });
window.addEventListener('drop', e => {
  e.preventDefault(); $('drop').classList.remove('over');
  const f = e.dataTransfer.files[0];
  if (f) openFile(window.api.pathForFile(f));
});

// File / Edit menu (⌘O, ⌘S, ⌘E, ⌘Z, ⇧⌘Z come from the app menu)
const isTyping = el => el && el.matches && el.matches('input, select, textarea, [contenteditable]');
window.api.onMenu(cmd => {
  if (cmd === 'open') chooseFile();
  else if (cmd === 'save') flushSave().then(saveNow);
  else if (cmd === 'export') exportVideo();
  else if (cmd === 'models') openModels();
  else if (cmd === 'undo') { if (isTyping(document.activeElement)) document.execCommand('undo'); else undo(); }
  else if (cmd === 'redo') { if (isTyping(document.activeElement)) document.execCommand('redo'); }
});

window.addEventListener('keydown', e => {
  if (isTyping(e.target)) return;
  // preventDefault also stops Space from pressing a focused button
  if (e.key === ' ' && state.file) { e.preventDefault(); togglePlay(); }
  else if (e.key === 'ArrowLeft' && state.file) seek(video.currentTime - 2);
  else if (e.key === 'ArrowRight' && state.file) seek(video.currentTime + 2);
});
window.addEventListener('beforeunload', () => { if (saveTimer) saveNow(); });

(async function init() {
  state.tools = await window.api.tools();
  buildControls();
  syncStyleControls();
  await refreshTools();
  $('changeWs').onclick = () => window.api.chooseWorkspace();
  updateSteps();
  requestAnimationFrame(tick);
})();
