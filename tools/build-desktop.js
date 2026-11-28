#!/usr/bin/env node
'use strict';
// Builds the Windows program: dist/Sirtify/Sirtify.exe (Electron + this app) and, if wanted, the setup file.
//   node tools/build-desktop.js                    → dist/Sirtify (with the song catalog, if present in catalog/)
//   node tools/build-desktop.js --public           → dist/Sirtify without the song catalog/artist photo list (for publishing)
//   node tools/build-desktop.js --public --setup   → also dist/Sirtify-<version>.exe
// Setup (electron-builder, NSIS): double-click → installs without questions to %LOCALAPPDATA%\Programs\sirtify (no admin),
// Start menu + desktop, entry under Windows → Apps (can be uninstalled there), starts Sirtify. The installed files carry
// no "from the internet" mark → no SmartScreen warning when opening it later. Data stays in ...\SirtifyData.
// Electron and the packager are downloaded once into a work folder outside the project (needs internet,
// ~120 MB). The folder can be set with SIRTIFY_BUILD_DIR; the second run works without a download.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const WORK = path.resolve(process.env.SIRTIFY_BUILD_DIR || path.join(os.tmpdir(), 'sirtify-build'));
const ELECTRON = '45.2.1';
const PACKAGER = '20.3.0';
const BUILDER = '25.1.8';
// same app ID as in desktop/main.js (APP_ID) – otherwise the window and the pinned icon don't belong together
const APP_ID = 'io.github.thesirhub.sirtify';
const OUT = path.join(ROOT, 'dist');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

// only this goes into the program (everything else – docs, images, tools, your own data – stays out)
const INCLUDE = ['desktop', 'lib', 'public', 'catalog', 'windows', 'server.js', 'LICENSE'];

async function main() {
  fs.mkdirSync(WORK, { recursive: true });
  const wp = path.join(WORK, 'package.json');
  const needBuilder = process.argv.includes('--setup') && !fs.existsSync(path.join(WORK, 'node_modules', 'electron-builder'));
  if (!fs.existsSync(path.join(WORK, 'node_modules', '@electron', 'packager')) || needBuilder) {
    fs.writeFileSync(wp, JSON.stringify({ name: 'sirtify-build', private: true, dependencies: { electron: ELECTRON, '@electron/packager': PACKAGER, 'electron-builder': BUILDER } }, null, 2));
    console.log('Downloading Electron …');
    const r = spawnSync('npm', ['install', '--no-audit', '--no-fund'], { cwd: WORK, stdio: 'inherit', shell: true });
    if (r.status !== 0) throw new Error('npm install failed');
  }

  // copy the program files into a clean folder
  const stage = path.join(WORK, 'stage');
  fs.rmSync(stage, { recursive: true, force: true });
  fs.mkdirSync(stage, { recursive: true });
  for (const name of INCLUDE) {
    if (fs.existsSync(path.join(ROOT, name))) fs.cpSync(path.join(ROOT, name), path.join(stage, name), { recursive: true });
  }
  // only what's needed goes into package.json of the program package
  fs.writeFileSync(path.join(stage, 'package.json'), JSON.stringify({
    name: 'sirtify', productName: 'Sirtify', version: pkg.version, description: pkg.description, main: 'desktop/main.js', private: true, license: pkg.license,
  }, null, 2));
  if (process.argv.includes('--public')) {
    for (const f of ['catalog.json', 'artists.json']) fs.rmSync(path.join(stage, 'catalog', f), { force: true });
    console.log('Public build: without a song catalog');
  }

  const mod = await import(require('url').pathToFileURL(path.join(WORK, 'node_modules', '@electron', 'packager', 'dist', 'index.js')).href).catch(() => import('@electron/packager'));
  const packager = mod.packager || mod.default;
  fs.mkdirSync(OUT, { recursive: true });
  const tmpOut = path.join(WORK, 'out');
  fs.rmSync(tmpOut, { recursive: true, force: true });
  const paths = await packager({
    dir: stage, out: tmpOut, name: 'Sirtify', executableName: 'Sirtify', platform: 'win32', arch: 'x64', overwrite: true, asar: false,
    icon: path.join(ROOT, 'windows', 'sirtify.ico'), appVersion: pkg.version, appCopyright: 'Sirtify', prune: false, quiet: true,
    electronVersion: ELECTRON,
    win32metadata: { CompanyName: 'Sirtify', FileDescription: 'Sirtify', ProductName: 'Sirtify', InternalName: 'Sirtify', OriginalFilename: 'Sirtify.exe' },
    ignore: [],
  });
  const built = paths[0];
  // remove what's not needed from Electron: keep only the German and English language packs
  const loc = path.join(built, 'locales');
  if (fs.existsSync(loc)) for (const f of fs.readdirSync(loc)) if (!/^(de|en-US|en-GB)\.pak$/.test(f)) fs.rmSync(path.join(loc, f), { force: true });

  const target = path.join(OUT, 'Sirtify');
  fs.rmSync(target, { recursive: true, force: true });
  fs.cpSync(built, target, { recursive: true });
  console.log('Done: ' + target);
  if (process.argv.includes('--setup')) await buildSetup(target, stage);
}

async function buildSetup(appDir, stage) {
  const name = 'Sirtify';
  const ico = path.join(ROOT, 'windows', 'sirtify.ico');
  const out = path.join(WORK, 'setup-out');
  fs.rmSync(out, { recursive: true, force: true });
  // electron-builder reads name/version/publisher from package.json of the project folder
  const sp = JSON.parse(fs.readFileSync(path.join(stage, 'package.json'), 'utf8'));
  // name determines the installation folder (%LOCALAPPDATA%\Programs\<name>)
  fs.writeFileSync(path.join(stage, 'package.json'), JSON.stringify({ ...sp, author: 'Sirtify', description: 'Sirtify - private music player' }, null, 2));
  const { build, Platform, Arch } = require(path.join(WORK, 'node_modules', 'electron-builder'));
  const files = await build({
    projectDir: stage,
    prepackaged: appDir,
    targets: Platform.WINDOWS.createTarget(['nsis'], Arch.x64),
    publish: 'never',
    config: {
      appId: APP_ID,
      productName: name,
      executableName: 'Sirtify',
      copyright: 'Sirtify',
      electronVersion: ELECTRON,
      directories: { output: out },
      win: { target: [{ target: 'nsis', arch: ['x64'] }], icon: ico, signAndEditExecutable: false },
      nsis: {
        oneClick: true, perMachine: false, allowElevation: false,
        runAfterFinish: true,
        createDesktopShortcut: 'always', createStartMenuShortcut: true, menuCategory: false,
        shortcutName: name, uninstallDisplayName: name,
        installerIcon: ico, uninstallerIcon: ico,
        deleteAppDataOnUninstall: false,
        artifactName: 'Sirtify-${version}.${ext}', // installer: a double-click installs silently and opens Sirtify
      },
    },
  });
  const exe = files.find((f) => /\.exe$/i.test(f) && !/blockmap/i.test(f));
  if (!exe) throw new Error('The setup was not created');
  const dest = path.join(OUT, path.basename(exe));
  fs.copyFileSync(exe, dest);
  console.log('Setup: ' + dest + ' (' + Math.round(fs.statSync(dest).size / 1048576) + ' MB)');
}

main().catch((e) => { console.error('Build failed: ' + e.message); process.exit(1); });
