'use strict';

const path = require('path');

function dataBase({ platform, env, homedir, appData }) {
  if (env.SIRTIFY_BASE) return path.resolve(env.SIRTIFY_BASE);
  if (platform === 'win32') return path.join(env.LOCALAPPDATA || path.join(homedir, 'AppData', 'Local'), 'SirtifyData');
  return path.join(appData, 'SirtifyData');
}

function iconFile(platform) {
  if (platform === 'win32') return path.join('assets', 'icons', 'sirtify.ico');
  return path.join('assets', 'icons', 'sirtify.png');
}

function reinstallHint(platform) {
  if (platform === 'win32') return 'Sirtify-<version>-windows-x64.exe';
  if (platform === 'darwin') return 'Sirtify-<version>-macos-arm64.dmg';
  return 'Sirtify-<version>-linux-x64.AppImage or the .deb package';
}

module.exports = { dataBase, iconFile, reinstallHint };
