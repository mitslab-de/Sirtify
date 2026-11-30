#!/usr/bin/env node
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const WORK = path.resolve(process.env.SIRTIFY_BUILD_DIR || path.join(os.tmpdir(), 'sirtify-build'));
const ELECTRON = '45.2.1';
const PACKAGER = '20.3.0';
const BUILDER = '25.1.8';
const APP_ID = 'io.github.thesirhub.sirtify';
const OUT = path.join(ROOT, 'dist');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const INCLUDE = ['assets', 'desktop', 'lib', 'public', 'catalog', 'server.js', 'LICENSE'];
const HOST_PLATFORM = { win32: 'win', linux: 'linux', darwin: 'mac' }[process.platform];
const MAC_FRAMEWORK = path.join('Contents', 'Frameworks', 'Electron Framework.framework', 'Electron Framework');

function option(name) {
  const exact = process.argv.find((arg) => arg.startsWith(`--${name}=`));
  if (exact) return exact.slice(name.length + 3);
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : null;
}

const TARGET = option('platform') || HOST_PLATFORM;
const TARGETS = {
  win: { packager: 'win32', arch: 'x64', folder: 'Sirtify-windows-x64' },
  linux: { packager: 'linux', arch: 'x64', folder: 'Sirtify-linux-x64' },
  mac: { packager: 'darwin', arch: 'arm64', folder: 'Sirtify-macos-arm64' },
};

function validateTarget() {
  if (!TARGETS[TARGET]) throw new Error('Use --platform win, --platform linux or --platform mac');
  if (TARGET !== HOST_PLATFORM) throw new Error(`${TARGET} packages must be built on ${TARGET}; this host is ${HOST_PLATFORM || process.platform}`);
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: 'inherit', ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} failed with exit code ${result.status}`);
}

function prepareIcons() {
  run(process.execPath, [path.join(ROOT, 'tools', 'make-icons.js')]);
  if (TARGET !== 'mac') return;
  const iconset = path.join(ROOT, 'assets', 'icons', 'sirtify.iconset');
  run('iconutil', ['-c', 'icns', iconset, '-o', path.join(ROOT, 'assets', 'icons', 'sirtify.icns')]);
}

function icon() {
  const ext = TARGET === 'win' ? 'ico' : TARGET === 'mac' ? 'icns' : 'png';
  return path.join(ROOT, 'assets', 'icons', `sirtify.${ext}`);
}

function verifyMacBundle(appPath) {
  const framework = path.join(appPath, MAC_FRAMEWORK);
  if (!fs.existsSync(framework)) throw new Error(`Incomplete macOS app bundle: missing ${framework}`);
  const pending = [appPath];
  while (pending.length) {
    const current = pending.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const entryPath = path.join(current, entry.name);
      if (entry.isSymbolicLink()) {
        const target = fs.readlinkSync(entryPath);
        if (path.isAbsolute(target)) throw new Error(`Invalid absolute symlink in macOS app bundle: ${entryPath} -> ${target}`);
      } else if (entry.isDirectory()) {
        pending.push(entryPath);
      }
    }
  }
  console.log('Verified macOS framework: ' + framework);
}

async function main() {
  validateTarget();
  prepareIcons();
  fs.mkdirSync(WORK, { recursive: true });
  const workPackage = path.join(WORK, 'package.json');
  const needBuilder = process.argv.includes('--setup') && !fs.existsSync(path.join(WORK, 'node_modules', 'electron-builder'));
  if (!fs.existsSync(path.join(WORK, 'node_modules', '@electron', 'packager')) || needBuilder) {
    fs.writeFileSync(workPackage, JSON.stringify({ name: 'sirtify-build', private: true, dependencies: { electron: ELECTRON, '@electron/packager': PACKAGER, 'electron-builder': BUILDER } }, null, 2));
    run('npm', ['install', '--no-audit', '--no-fund', '--prefix', WORK], { shell: process.platform === 'win32' });
  }

  const stage = path.join(WORK, 'stage');
  fs.rmSync(stage, { recursive: true, force: true });
  fs.mkdirSync(stage, { recursive: true });
  for (const name of INCLUDE) if (fs.existsSync(path.join(ROOT, name))) fs.cpSync(path.join(ROOT, name), path.join(stage, name), { recursive: true });
  fs.writeFileSync(path.join(stage, 'package.json'), JSON.stringify({
    name: 'sirtify', productName: 'Sirtify', version: pkg.version, description: pkg.description,
    main: 'desktop/main.js', private: true, license: pkg.license, author: 'Sirtify',
    homepage: 'https://github.com/THE-SIR-HUB/Sirtify',
    repository: { type: 'git', url: 'https://github.com/THE-SIR-HUB/Sirtify.git' },
  }, null, 2));
  if (process.argv.includes('--public')) {
    for (const file of ['catalog.json', 'artists.json']) fs.rmSync(path.join(stage, 'catalog', file), { force: true });
    console.log('Public build: without a song catalog');
  }

  const mod = await import(require('url').pathToFileURL(path.join(WORK, 'node_modules', '@electron', 'packager', 'dist', 'index.js')).href);
  const packager = mod.packager || mod.default;
  const tmpOut = path.join(WORK, 'out');
  fs.rmSync(tmpOut, { recursive: true, force: true });
  const target = TARGETS[TARGET];
  const options = {
    dir: stage, out: tmpOut, name: 'Sirtify', executableName: 'Sirtify', platform: target.packager, arch: target.arch,
    overwrite: true, asar: false, icon: icon(), appVersion: pkg.version, appCopyright: 'Sirtify', prune: false,
    quiet: true, electronVersion: ELECTRON, ignore: [],
  };
  if (TARGET === 'win') options.win32metadata = { CompanyName: 'Sirtify', FileDescription: 'Sirtify', ProductName: 'Sirtify', InternalName: 'Sirtify', OriginalFilename: 'Sirtify.exe' };
  if (TARGET === 'mac') options.appBundleId = APP_ID;
  const paths = await packager(options);
  const built = paths[0];
  const locales = TARGET === 'mac' ? path.join(built, 'Sirtify.app', 'Contents', 'Resources', 'locales') : path.join(built, 'locales');
  if (fs.existsSync(locales)) for (const file of fs.readdirSync(locales)) if (!/^(de|en-US|en-GB)\.pak$/.test(file)) fs.rmSync(path.join(locales, file), { force: true });

  fs.mkdirSync(OUT, { recursive: true });
  const appDir = path.join(OUT, target.folder);
  fs.rmSync(appDir, { recursive: true, force: true });
  fs.cpSync(built, appDir, { recursive: true, verbatimSymlinks: TARGET === 'mac' });
  console.log('Application: ' + appDir);
  if (TARGET === 'mac') verifyMacBundle(path.join(appDir, 'Sirtify.app'));
  if (process.argv.includes('--setup')) await buildPackages(appDir, stage);
}

async function buildPackages(appDir, stage) {
  const output = path.join(WORK, 'package-out');
  fs.rmSync(output, { recursive: true, force: true });
  if (TARGET === 'mac') {
    const dmgRoot = path.join(WORK, 'dmg-root');
    const destination = path.join(OUT, `Sirtify-${pkg.version}-local-macos-arm64.dmg`);
    fs.rmSync(dmgRoot, { recursive: true, force: true });
    fs.mkdirSync(dmgRoot, { recursive: true });
    fs.cpSync(path.join(appDir, 'Sirtify.app'), path.join(dmgRoot, 'Sirtify.app'), { recursive: true, verbatimSymlinks: true });
    fs.symlinkSync('/Applications', path.join(dmgRoot, 'Applications'));
    const dmgApp = path.join(dmgRoot, 'Sirtify.app');
    verifyMacBundle(dmgApp);
    run('codesign', ['--force', '--deep', '--sign', '-', dmgApp]);
    run('codesign', ['--verify', '--deep', '--strict', '--verbose=2', dmgApp]);
    fs.rmSync(destination, { force: true });
    run('hdiutil', ['create', '-volname', 'Sirtify', '-srcfolder', dmgRoot, '-ov', '-format', 'UDZO', destination]);
    console.log('Package: ' + destination + ' (' + Math.round(fs.statSync(destination).size / 1048576) + ' MB)');
    return;
  }
  const { build, Platform, Arch } = require(path.join(WORK, 'node_modules', 'electron-builder'));
  let targets;
  const config = {
    appId: APP_ID, productName: 'Sirtify', executableName: 'Sirtify', copyright: 'Sirtify',
    electronVersion: ELECTRON, directories: { output },
  };
  if (TARGET === 'win') {
    targets = Platform.WINDOWS.createTarget(['nsis'], Arch.x64);
    config.win = { icon: icon(), signAndEditExecutable: false };
    config.nsis = {
      oneClick: true, perMachine: false, allowElevation: false, runAfterFinish: true,
      createDesktopShortcut: 'always', createStartMenuShortcut: true, shortcutName: 'Sirtify',
      uninstallDisplayName: 'Sirtify', installerIcon: icon(), uninstallerIcon: icon(), deleteAppDataOnUninstall: false,
      artifactName: 'Sirtify-${version}-windows-x64.${ext}',
    };
  } else if (TARGET === 'linux') {
    targets = Platform.LINUX.createTarget(['AppImage', 'deb'], Arch.x64);
    config.linux = {
      icon: path.join(stage, 'assets', 'icons', 'sirtify.png'), category: 'AudioVideo;Audio;Player',
      maintainer: 'Sirtify contributors', synopsis: 'Private music player',
      target: [{ target: 'AppImage', arch: ['x64'] }, { target: 'deb', arch: ['x64'] }],
      artifactName: 'Sirtify-${version}-local-linux-x64.${ext}',
    };
  }
  const files = await build({ projectDir: stage, prepackaged: appDir, targets, publish: 'never', config });
  const artifacts = files.filter((file) => /\.(exe|AppImage|deb|dmg)$/i.test(file));
  if (!artifacts.length) throw new Error('No distributable package was created');
  for (const file of artifacts) {
    const destination = path.join(OUT, path.basename(file));
    fs.copyFileSync(file, destination);
    console.log('Package: ' + destination + ' (' + Math.round(fs.statSync(destination).size / 1048576) + ' MB)');
  }
}

main().catch((error) => { console.error('Build failed: ' + error.message); process.exit(1); });
