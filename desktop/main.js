// Caption Studio: main process.
// Runs the same tools as the CLI scripts (ffmpeg-full, whisper-cli, the models
// in ../models) and stores data next to theirs:
//   transcripts/<folder>/<name>.project.json   editor lines + style
//   transcripts/<folder>/<name>.words.srt      word timings (same file animate.sh uses)
//   animated/<folder>/<name>.mp4               exported video (default)

const { app, BrowserWindow, ipcMain, dialog, shell, Menu, net } = require('electron');
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const Captions = require('./captions');

// Workspace: the folder holding models/, transcripts/ and animated/.
// Run from the project (./studio.sh): the project folder.
// Packaged .app: chosen once and remembered; build.js bakes in the project
// folder as the default.
let ROOT = path.resolve(__dirname, '..');
const MODELS = () => path.join(ROOT, 'models');
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return {}; } };

function loadWorkspace() {
  const forced = process.env.CAPTION_STUDIO_WORKSPACE;   // for testing with another folder
  if (forced) { fs.mkdirSync(path.join(forced, 'models'), { recursive: true }); return forced; }
  if (!app.isPackaged) return ROOT;
  const saved = readJson(settingsFile()).workspace;
  if (saved && fs.existsSync(saved)) return saved;
  const baked = readJson(path.join(__dirname, 'default-workspace.json')).workspace;
  if (baked && fs.existsSync(baked)) return baked;
  const docs = path.join(app.getPath('documents'), 'Caption Studio');
  fs.mkdirSync(path.join(docs, 'models'), { recursive: true });
  return docs;
}

async function chooseWorkspace() {
  const r = await dialog.showOpenDialog(win, {
    title: 'Choose workspace folder',
    message: 'Pick the folder with models/ (whisper models). Transcripts and exports are saved there too.',
    defaultPath: ROOT,
    properties: ['openDirectory', 'createDirectory'],
  });
  if (r.canceled) return;
  ROOT = r.filePaths[0];
  fs.writeFileSync(settingsFile(), JSON.stringify({ ...readJson(settingsFile()), workspace: ROOT }, null, 1));
  if (win) win.webContents.reload();
}
const MEDIA_EXT = ['mp4', 'mov', 'mkv', 'webm', 'm4v', 'avi', 'mp3', 'm4a', 'wav', 'aac', 'ogg', 'opus', 'flac'];

// Apps opened from Finder don't get the shell PATH, so add Homebrew's.
const ENV = { ...process.env, PATH: ['/opt/homebrew/bin', '/usr/local/bin', process.env.PATH].join(':') };

let win;
let running = null;   // the current long job (child process), so it can be cancelled

// ---------- tools ----------
function findTool(candidates, check) {
  for (const c of candidates) {
    const p = c.includes('/') ? c : (spawnSync('which', [c], { env: ENV, encoding: 'utf8' }).stdout || '').trim();
    if (p && fs.existsSync(p) && (!check || check(p))) return p;
  }
  return null;
}
const hasAss = p => (spawnSync(p, ['-hide_banner', '-filters'], { encoding: 'utf8' }).stdout || '').includes(' ass ');

function tools() {
  const ffmpeg = findTool(['/opt/homebrew/opt/ffmpeg-full/bin/ffmpeg', '/usr/local/opt/ffmpeg-full/bin/ffmpeg', 'ffmpeg'], hasAss);
  return {
    ffmpeg,
    ffprobe: ffmpeg ? path.join(path.dirname(ffmpeg), 'ffprobe') : null,
    whisper: findTool(['/opt/homebrew/bin/whisper-cli', '/usr/local/bin/whisper-cli', 'whisper-cli']),
    models: fs.existsSync(MODELS()) ? fs.readdirSync(MODELS()).filter(f => /^ggml-.*\.bin$/.test(f)).map(f => f.slice(5, -4)) : [],
    workspace: ROOT,
  };
}

// run a process; onLine gets each stdout/stderr line. Rejects with the last output on failure.
function run(cmd, args, onLine) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { env: ENV });
    running = child;
    let tail = [];
    const feed = buf => buf.toString().split(/\r?\n|\r/).forEach(l => {
      if (!l.trim()) return;
      tail.push(l); if (tail.length > 30) tail.shift();
      if (onLine) onLine(l);
    });
    child.stdout.on('data', feed);
    child.stderr.on('data', feed);
    child.on('error', reject);
    child.on('close', (code, signal) => {
      if (running === child) running = null;
      if (signal) reject(new Error('Cancelled'));
      else if (code !== 0) reject(new Error(tail.slice(-6).join('\n') || `${path.basename(cmd)} exited with ${code}`));
      else resolve(tail.join('\n'));
    });
  });
}

function probe(file) {
  const t = tools();
  const r = spawnSync(t.ffprobe, ['-v', 'error', '-show_entries', 'stream=codec_type,width,height:format=duration', '-of', 'json', file], { encoding: 'utf8' });
  const j = JSON.parse(r.stdout || '{}');
  const v = (j.streams || []).find(s => s.codec_type === 'video' && s.width);
  return { duration: +((j.format || {}).duration || 0), width: v ? v.width : 0, height: v ? v.height : 0, hasVideo: !!v };
}

// ---------- project files ----------
function paths(video) {
  const folder = path.basename(path.dirname(video));
  const name = path.basename(video, path.extname(video));
  const dir = path.join(ROOT, 'transcripts', folder);
  return {
    project: path.join(dir, `${name}.project.json`),
    words: path.join(dir, `${name}.words.srt`),
    output: path.join(ROOT, 'animated', folder, `${name}.mp4`),
  };
}

function send(channel, data) { if (win && !win.isDestroyed()) win.webContents.send(channel, data); }

// ---------- IPC ----------
ipcMain.handle('tools', () => tools());

ipcMain.handle('pick-video', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Select a video',
    defaultPath: ROOT,
    properties: ['openFile'],
    filters: [{ name: 'Video / audio', extensions: MEDIA_EXT }],
  });
  return r.canceled ? null : r.filePaths[0];
});

ipcMain.handle('open-video', (_e, file) => {
  if (!MEDIA_EXT.includes(path.extname(file).slice(1).toLowerCase())) throw new Error('Not a video or audio file.');
  const p = paths(file);
  let project = null;
  if (fs.existsSync(p.project)) {
    try { project = JSON.parse(fs.readFileSync(p.project, 'utf8')); } catch { project = null; }
  } else if (fs.existsSync(p.words)) {
    // made by animate.sh: build lines from its word timings
    const words = Captions.cuesToWords(Captions.parseSrt(fs.readFileSync(p.words, 'utf8')));
    if (words.length) project = { lang: guessLang(file), lines: Captions.wordsToLines(words) };
  }
  return { file, url: pathToFileURL(file).href, name: path.basename(file), info: probe(file), project, output: p.output };
});

function guessLang(file) {
  const f = `/${path.basename(path.dirname(file)).toLowerCase()}/`;
  return f.includes('bangla') ? 'bn' : f.includes('arabic') ? 'ar' : 'auto';
}

ipcMain.handle('save-project', (_e, file, project) => {
  const p = paths(file);
  fs.mkdirSync(path.dirname(p.project), { recursive: true });
  fs.writeFileSync(p.project, JSON.stringify({ ...project, video: file, savedAt: new Date().toISOString() }, null, 1));
  fs.writeFileSync(p.words, Captions.wordsToSrt(project.lines));
  return true;
});

ipcMain.handle('transcribe', async (_e, file, opts) => {
  const t = tools();
  if (!t.ffmpeg || !t.whisper) throw new Error('ffmpeg-full or whisper-cli is missing. Install them with: brew install whisper.cpp ffmpeg-full');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'caption-studio-'));
  const wav = path.join(tmp, 'audio.wav');
  const modelFile = m => path.join(MODELS(), `ggml-${m}.bin`);
  try {
    send('progress', { stage: 'Extracting audio', pct: 0 });
    await run(t.ffmpeg, ['-nostdin', '-y', '-loglevel', 'error', '-i', file, '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wav]);

    // 1. language
    let lang = opts.lang;
    if (lang === 'auto') {
      send('progress', { stage: 'Detecting language', pct: 0 });
      const detector = t.models.includes('large-v3-turbo') ? 'large-v3-turbo' : t.models[0];
      if (!detector) throw new Error('No whisper model in models/. Run ./transcribe.sh --setup.');
      const out = await run(t.whisper, ['-m', modelFile(detector), '-f', wav, '-l', 'auto', '-dl']);
      const m = /auto-detected language: (\w+)/.exec(out);
      lang = m ? m[1] : 'en';
      send('progress', { stage: 'Detected language', pct: 0, lang });
    }

    // 2. model: large-v3 for Bangla (turbo is poor there), turbo otherwise
    let model = opts.model;
    if (model === 'auto') model = lang === 'bn' ? 'large-v3' : 'large-v3-turbo';
    if (!t.models.includes(model)) {
      const fallback = t.models.includes('large-v3-turbo') ? 'large-v3-turbo' : t.models[0];
      if (!fallback) throw new Error(`Model ${model} not found in models/. Run ./transcribe.sh --setup.`);
      model = fallback;
    }

    // 3. word-level transcript
    send('progress', { stage: `Transcribing (${model})`, pct: 0, lang, model });
    await run(t.whisper, ['-m', modelFile(model), '-f', wav, '-l', lang, '-mc', '0', '-ml', '1', '-sow',
                          '-osrt', '-of', path.join(tmp, 'words'), '-pp'], line => {
      const m = /progress\s*=\s*(\d+)%/.exec(line);
      if (m) send('progress', { stage: `Transcribing (${model})`, pct: +m[1], lang, model });
    });
    const words = Captions.cuesToWords(Captions.parseSrt(fs.readFileSync(path.join(tmp, 'words.srt'), 'utf8')));
    if (!words.length) throw new Error('No speech found in this clip.');
    return { lang, model, lines: Captions.wordsToLines(words) };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

ipcMain.handle('pick-output', async (_e, file) => {
  const def = paths(file).output;
  fs.mkdirSync(path.dirname(def), { recursive: true });
  const r = await dialog.showSaveDialog(win, { title: 'Export video', defaultPath: def, filters: [{ name: 'MP4 video', extensions: ['mp4'] }] });
  return r.canceled ? null : r.filePath;
});

ipcMain.handle('export', async (_e, file, out, project) => {
  const t = tools();
  if (!t.ffmpeg) throw new Error('ffmpeg-full is missing. Run: brew install ffmpeg-full');
  const info = probe(file);
  const w = info.hasVideo ? info.width : 720, h = info.hasVideo ? info.height : 1280;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'caption-studio-'));
  const ass = path.join(tmp, 'subs.ass');
  fs.writeFileSync(ass, Captions.buildAss(project.lines, project.style, project.lang, w, h));
  const input = info.hasVideo
    ? ['-i', file]
    // audio only: black vertical background, exactly as long as the audio
    : ['-f', 'lavfi', '-i', `color=c=black:s=${w}x${h}:r=30`, '-i', file, '-t', String(info.duration), '-map', '0:v', '-map', '1:a'];
  try {
    send('progress', { stage: 'Exporting video', pct: 0 });
    await run(t.ffmpeg, ['-nostdin', '-y', '-hide_banner', '-loglevel', 'error', '-progress', 'pipe:1', '-nostats',
      ...input, '-vf', `ass=${ass}`, '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out], line => {
      const m = /^out_time_us=(\d+)/.exec(line);
      if (m && info.duration) send('progress', { stage: 'Exporting video', pct: Math.min(100, Math.round(+m[1] / 1e4 / info.duration)) });
    });
    return out;
  } catch (err) {
    fs.rmSync(out, { force: true });
    throw err;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ---------- model downloads ----------
const MODEL_LIST = [
  { name: 'large-v3-turbo', size: '1.6 GB', note: 'Recommended. Fast and accurate for most languages.' },
  { name: 'large-v3', size: '3.1 GB', note: 'Most accurate, slower. Used automatically for Bangla.' },
  { name: 'medium', size: '1.5 GB', note: 'Balanced, for older or slower Macs.' },
  { name: 'small', size: '488 MB', note: 'Fastest. Lower accuracy, good for quick drafts.' },
];
const downloads = new Map();   // name -> AbortController
const modelUrl = name => `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-${name}.bin`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fatal = msg => Object.assign(new Error(msg), { fatal: true });

ipcMain.handle('model-list', () => {
  const have = tools().models;
  return MODEL_LIST.map(m => {
    const part = path.join(MODELS(), `ggml-${m.name}.bin.part`);
    return { ...m, installed: have.includes(m.name), downloading: downloads.has(m.name),
             partial: fs.existsSync(part) ? fs.statSync(part).size : 0 };
  });
});

// one attempt: continue the .part file from where it stopped
async function fetchResume(url, part, signal, onProgress) {
  let have = fs.existsSync(part) ? fs.statSync(part).size : 0;
  const res = await net.fetch(url, { signal, headers: have ? { Range: `bytes=${have}-` } : {} });
  if (res.status === 416 && have) return;                   // nothing left to fetch
  if (res.status === 404) throw fatal('This model is not available for download.');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  if (res.status === 200) have = 0;                          // server ignored the range: start over
  const total = have + Number(res.headers.get('content-length') || 0);

  const { bavail, bsize } = fs.statfsSync(path.dirname(part));
  if (bavail * bsize < (total - have) + 200e6) {
    throw fatal(`Not enough disk space: need ${((total - have) / 1e9).toFixed(1)} GB free.`);
  }

  const out = fs.createWriteStream(part, { flags: have ? 'a' : 'w' });
  let received = have, last = 0;
  try {
    for await (const chunk of res.body) {
      if (!out.write(chunk)) await new Promise(r => out.once('drain', r));
      received += chunk.length;
      if (Date.now() - last > 250) { onProgress(received, total); last = Date.now(); }
    }
  } finally {
    await new Promise(r => out.end(r));
  }
  if (total && received < total) throw new Error('Connection dropped');
  onProgress(received, total);
}

ipcMain.handle('download-model', async (_e, name) => {
  if (!MODEL_LIST.some(m => m.name === name)) throw new Error('Unknown model.');
  if (downloads.has(name)) return false;
  const ctrl = new AbortController();
  downloads.set(name, ctrl);
  fs.mkdirSync(MODELS(), { recursive: true });
  const final = path.join(MODELS(), `ggml-${name}.bin`), part = `${final}.part`;
  const progress = (received, total) => send('download', { name, received, total });
  try {
    // dropped connections are common on multi-GB files: retry, resuming each time
    for (let attempt = 1; ; attempt++) {
      try { await fetchResume(modelUrl(name), part, ctrl.signal, progress); break; }
      catch (err) {
        if (ctrl.signal.aborted) throw new Error('Cancelled');
        if (err.fatal || attempt >= 10) throw err;
        send('download', { name, retry: attempt });
        await sleep(Math.min(2000 * attempt, 15000));
        if (ctrl.signal.aborted) throw new Error('Cancelled');
      }
    }
    fs.renameSync(part, final);
    send('download', { name, done: true });
    return true;
  } finally {
    downloads.delete(name);
  }
});

ipcMain.handle('cancel-download', (_e, name) => { const c = downloads.get(name); if (c) c.abort(); return true; });

ipcMain.handle('choose-workspace', () => chooseWorkspace());
ipcMain.handle('cancel', () => { if (running) running.kill('SIGTERM'); return true; });
ipcMain.handle('reveal', (_e, file) => shell.showItemInFolder(file));
ipcMain.handle('open-file', (_e, file) => shell.openPath(file));

// ---------- window ----------
function createWindow() {
  win = new BrowserWindow({
    width: 1400, height: 900, minWidth: 1000, minHeight: 640,
    title: 'Caption Studio',
    backgroundColor: '#16171b',
    titleBarStyle: 'hiddenInset',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  win.loadFile(path.join(__dirname, 'index.html'));
  win.on('closed', () => {
    win = null;
    if (running) running.kill('SIGTERM');
    downloads.forEach(c => c.abort());   // the .part file stays, so the next download resumes
  });
}

// ---------- menu ----------
// Undo/redo go through the window: inside a text field they undo typing,
// elsewhere they undo transcript edits (split, join, delete, retime).
function buildMenu() {
  const toWindow = cmd => () => send('menu', cmd);
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu' },
    { label: 'File', submenu: [
      { label: 'Open Video…', accelerator: 'CmdOrCtrl+O', click: toWindow('open') },
      { label: 'Save', accelerator: 'CmdOrCtrl+S', click: toWindow('save') },
      { label: 'Export Video…', accelerator: 'CmdOrCtrl+E', click: toWindow('export') },
      { type: 'separator' },
      { label: 'Manage Models…', click: toWindow('models') },
      { label: 'Change Workspace…', click: () => chooseWorkspace() },
      { label: 'Show Workspace in Finder', click: () => shell.openPath(ROOT) },
      { type: 'separator' },
      { role: 'close' },
    ] },
    { label: 'Edit', submenu: [
      { label: 'Undo', accelerator: 'CmdOrCtrl+Z', click: toWindow('undo') },
      { label: 'Redo', accelerator: 'Shift+CmdOrCtrl+Z', click: toWindow('redo') },
      { type: 'separator' },
      { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' },
    ] },
    { label: 'View', submenu: [
      { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' },
      { type: 'separator' }, { role: 'togglefullscreen' },
      ...(app.isPackaged ? [] : [{ type: 'separator' }, { role: 'reload' }, { role: 'toggleDevTools' }]),
    ] },
    { role: 'windowMenu' },
  ]));
}

app.whenReady().then(() => {
  ROOT = loadWorkspace();
  buildMenu();
  createWindow();
});
app.on('window-all-closed', () => app.quit());
