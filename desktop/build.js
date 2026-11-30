// Build "Caption Studio.app".
//
//   npm run package   personal build → ../dist/Caption Studio.app
//                     (this project folder is the default workspace)
//   npm run release   public build → ../dist/release/ (.app, .dmg, .zip)
//                     (no local path inside; the workspace defaults to
//                      ~/Documents/Caption Studio on the user's Mac)
//
// The app does not bundle whisper models (several GB) or the Homebrew tools;
// it uses whisper-cli and ffmpeg-full from Homebrew and the models in its
// workspace folder (changeable from the File menu).

const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { packager } = require('@electron/packager');

const HERE = __dirname;
const PROJECT = path.resolve(HERE, '..');
const RELEASE = process.argv.includes('--release');
const OUT = RELEASE ? path.join(PROJECT, 'dist', 'release') : path.join(PROJECT, 'dist');
const APP = path.join(OUT, 'Caption Studio.app');
const VERSION = require('./package.json').version;
// BUILD_ARCH=arm64 builds the Apple Silicon app on any Mac (CI uses Intel runners)
const ARCH = process.env.BUILD_ARCH || process.arch;

function icns() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-icon-'));
  // use the committed icon.icns when present (CI machines can't always render the SVG)
  const committed = path.join(HERE, 'icon.icns');
  if (fs.existsSync(committed)) return { file: committed, tmp };
  const set = path.join(tmp, 'icon.iconset');
  fs.mkdirSync(set);
  execFileSync('qlmanage', ['-t', '-s', '1024', '-o', tmp, path.join(HERE, 'icon.svg')], { stdio: 'ignore' });
  const png = path.join(tmp, 'icon.svg.png');
  for (const s of [16, 32, 128, 256, 512]) {
    execFileSync('sips', ['-z', String(s), String(s), png, '--out', path.join(set, `icon_${s}x${s}.png`)], { stdio: 'ignore' });
    execFileSync('sips', ['-z', String(s * 2), String(s * 2), png, '--out', path.join(set, `icon_${s}x${s}@2x.png`)], { stdio: 'ignore' });
  }
  const out = path.join(tmp, 'icon.icns');
  execFileSync('iconutil', ['-c', 'icns', set, '-o', out]);
  return { file: out, tmp };
}

(async () => {
  console.log('==> Making icon');
  const icon = icns();

  // personal build: default workspace = this project (has models/, transcripts/, animated/)
  const baked = path.join(HERE, 'default-workspace.json');
  fs.rmSync(baked, { force: true });
  if (!RELEASE) fs.writeFileSync(baked, JSON.stringify({ workspace: PROJECT }));

  try {
    console.log('==> Packaging');
    fs.rmSync(APP, { recursive: true, force: true });
    const [dir] = await packager({
      dir: HERE,
      name: 'Caption Studio',
      executableName: 'Caption Studio',
      appBundleId: 'local.caption-studio',
      appCategoryType: 'public.app-category.video',
      appVersion: VERSION,
      platform: 'darwin',
      arch: ARCH,
      icon: icon.file,
      out: OUT,
      overwrite: true,
      asar: true,
      prune: true,
      ignore: [/^\/build\.js$/, /^\/icon\.svg$/, /^\/icon\.icns$/, /^\/dist(\/|$)/],
    });
    fs.renameSync(path.join(dir, 'Caption Studio.app'), APP);
    fs.rmSync(dir, { recursive: true, force: true });

    // ad-hoc signature, so macOS (Apple Silicon) runs the modified bundle
    console.log('==> Signing (ad-hoc)');
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', APP], { stdio: 'inherit' });
    execFileSync('codesign', ['--verify', '--deep', '--strict', APP], { stdio: 'inherit' });
    console.log(`\nBuilt: ${APP}`);

    if (RELEASE) {
      const base = path.join(OUT, `AI-Caption-Studio-${VERSION}-mac-${ARCH}`);
      // .zip: ditto keeps the bundle's symlinks and signature intact
      console.log('==> Zipping');
      fs.rmSync(`${base}.zip`, { force: true });
      execFileSync('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', APP, `${base}.zip`]);
      // .dmg: the app plus an Applications shortcut to drag it onto
      console.log('==> Making disk image');
      const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-dmg-'));
      execFileSync('ditto', [APP, path.join(stage, 'Caption Studio.app')]);
      fs.symlinkSync('/Applications', path.join(stage, 'Applications'));
      fs.rmSync(`${base}.dmg`, { force: true });
      execFileSync('hdiutil', ['create', '-volname', 'AI Caption Studio', '-srcfolder', stage,
                               '-format', 'UDZO', '-ov', `${base}.dmg`], { stdio: 'ignore' });
      fs.rmSync(stage, { recursive: true, force: true });
      console.log(`Release files:\n  ${base}.dmg\n  ${base}.zip`);
    }
  } finally {
    fs.rmSync(baked, { force: true });
    fs.rmSync(icon.tmp, { recursive: true, force: true });
  }
})().catch(e => { console.error(e); process.exit(1); });
