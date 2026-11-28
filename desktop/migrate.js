'use strict';
// Moves an older installation (program folder %LOCALAPPDATA%\Sirtify) over to the setup installation
// (Sirtify-<version>.exe → %LOCALAPPDATA%\Programs\sirtify, entry under Windows → Apps).
// Runs when the newly installed program starts:
//  1. Shortcuts (pinned to the taskbar, desktop, Start menu) that still point to the old program point
//     to the new one afterwards – with the same app ID (AppUserModelID), so window and pinned icon are one.
//  2. The old program folder is deleted (if that fails because the old program is still running, again on the next start).
// The music data (see migrateDataDir) is never touched.
// Works without Electron: all access to files/shortcuts is passed in as functions.

const path = require('path');

const norm = (p) => path.resolve(String(p || '')).toLowerCase();
const inside = (file, dir) => { const f = norm(file), d = norm(dir); return f === d || f.startsWith(d + path.sep); };

// opts: { oldDir, exe, appId, linkDirs: [folders], fs: { exists, list, rm }, readLink(p) → { target } | null, writeLink(p, details) → bool }
// result: { relinked: [shortcuts], removed: bool, skipped: reason | null }
function migrateOldInstall(opts) {
  const { oldDir, exe, appId, linkDirs, fs, readLink, writeLink } = opts;
  const out = { relinked: [], removed: false, skipped: null };
  if (!oldDir || !exe) { out.skipped = 'no paths'; return out; }
  if (path.basename(norm(oldDir)) !== 'sirtify') { out.skipped = 'unexpected old folder'; return out; } // safety net: never delete anything else
  if (inside(exe, oldDir)) { out.skipped = 'running from the old folder itself'; return out; }
  if (!fs.exists(path.join(oldDir, 'Sirtify.exe'))) { out.skipped = 'no old installation'; return out; }

  const exeDir = path.dirname(exe);
  for (const dir of linkDirs) {
    let names = [];
    try { names = fs.list(dir).filter((n) => n.toLowerCase().endsWith('.lnk')); } catch { continue; }
    for (const n of names) {
      const file = path.join(dir, n);
      let link = null;
      try { link = readLink(file); } catch { link = null; }
      if (!link || !link.target || !inside(link.target, oldDir)) continue;
      const ok = writeLink(file, { target: exe, cwd: exeDir, args: '', icon: exe, iconIndex: 0, appUserModelId: appId, description: 'Sirtify - dein Musik-Player' });
      if (ok) out.relinked.push(file);
    }
  }
  try { fs.rm(oldDir); out.removed = !fs.exists(path.join(oldDir, 'Sirtify.exe')); } catch { out.removed = false; }
  return out;
}

// Data folder: older versions used a different folder name, now %LOCALAPPDATA%\SirtifyData. On the first start
// of the new version the old folder is simply renamed (same disk → instant, nothing is copied). If that
// fails (e.g. an old version is still running and keeps files open), the old folder is used for this start – nothing
// is ever lost. Leftovers from very old versions (program copy "app", browser profile "profile") are removed.
// fs: { exists, rename, rm }. Result: path of the data folder to use.
function migrateDataDir({ local, fs }) {
  const now = path.join(local, 'SirtifyData');
  const old = path.join(local, 'QuackBeat');
  if (fs.exists(now) || !fs.exists(old)) return now;
  try { fs.rename(old, now); } catch { return old; }
  for (const legacy of ['app', 'profile']) {
    try { if (fs.exists(path.join(now, legacy))) fs.rm(path.join(now, legacy)); } catch { /* doesn't matter */ }
  }
  return now;
}

module.exports = { migrateOldInstall, migrateDataDir, inside };
