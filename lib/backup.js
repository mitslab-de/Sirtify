'use strict';
// Automatic backup of the library (db.json): once a day, the last 14 versions are kept (data/backups/).
// Before every restore, the current state is backed up separately ("-vorher"), so nothing gets lost.

const fs = require('fs');
const path = require('path');

const KEEP_DAILY = 14;
const KEEP_BEFORE = 3;
const NAME = /^db-(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})(?:-(\d+))?(-vorher)?\.json$/;
// Sort key: time, and the running number within the same minute
const sortKey = (f) => { const m = NAME.exec(f); return `${m[1]}${m[2]}${m[3]}${m[4]}${m[5]}${String(m[6] || 0).padStart(4, '0')}`; };
const newestFirst = (a, b) => (sortKey(b) > sortKey(a) ? 1 : sortKey(b) < sortKey(a) ? -1 : 0);

const pad = (n) => String(n).padStart(2, '0');
const day = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const stamp = (d = new Date()) => `${day(d)}_${pad(d.getHours())}-${pad(d.getMinutes())}`;

function create(dataDir) {
  const dir = path.join(dataDir, 'backups');
  const ensureDir = () => fs.mkdirSync(dir, { recursive: true });

  // Also take over old daily backups from earlier versions (data/backup-YYYY-MM-DD.json)
  function migrateLegacy() {
    try {
      for (const f of fs.readdirSync(dataDir)) {
        const m = /^backup-(\d{4}-\d{2}-\d{2})\.json$/.exec(f);
        if (!m) continue;
        ensureDir();
        const target = path.join(dir, `db-${m[1]}_00-00.json`);
        if (!fs.existsSync(target)) fs.renameSync(path.join(dataDir, f), target); else fs.rmSync(path.join(dataDir, f), { force: true });
      }
    } catch { /* not critical */ }
  }

  function files() {
    try { return fs.readdirSync(dir).filter((f) => NAME.test(f)); } catch { return []; }
  }

  function prune() {
    const all = files().sort(newestFirst);
    const daily = all.filter((f) => !NAME.exec(f)[7]);
    const before = all.filter((f) => NAME.exec(f)[7]);
    for (const f of [...daily.slice(KEEP_DAILY), ...before.slice(KEEP_BEFORE)]) fs.rmSync(path.join(dir, f), { force: true });
  }

  // Copies the database file (as it currently is on disk) into a new backup.
  function make(dbFile, kind = '') {
    if (!fs.existsSync(dbFile)) return null;
    ensureDir();
    const st = stamp();
    let n = 0;
    const nameOf = () => `db-${st}${n ? '-' + n : ''}${kind ? '-' + kind : ''}.json`;
    while (fs.existsSync(path.join(dir, nameOf()))) n++;
    const name = nameOf();
    fs.copyFileSync(dbFile, path.join(dir, name));
    prune();
    return name;
  }

  // Is there already a backup today? If not, make one now.
  function ensureToday(dbFile) {
    const today = day();
    if (files().some((f) => f.startsWith('db-' + today) && !NAME.exec(f)[7])) return null;
    return make(dbFile);
  }

  function info(name) {
    const m = NAME.exec(name);
    if (!m) return null;
    const p = path.join(dir, name);
    let size = 0, songs = 0, playlists = 0;
    try {
      size = fs.statSync(p).size;
      const j = JSON.parse(fs.readFileSync(p, 'utf8'));
      songs = Object.values(j.tracks || {}).filter((t) => t && t.lib !== false).length;
      playlists = (j.playlists || []).length;
    } catch { /* a broken file is still listed */ }
    return { name, at: new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).toISOString(), before: !!m[7], size, songs, playlists };
  }

  function list() {
    return files().sort(newestFirst).map(info).filter(Boolean);
  }

  function read(name) {
    if (!NAME.test(String(name))) throw Object.assign(new Error('Invalid backup.'), { status: 400 });
    const p = path.join(dir, name);
    if (!fs.existsSync(p)) throw Object.assign(new Error('Backup not found.'), { status: 404 });
    const j = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (!j || typeof j !== 'object' || typeof j.tracks !== 'object' || !Array.isArray(j.playlists)) throw Object.assign(new Error('This backup is damaged.'), { status: 422 });
    return j;
  }

  return { dir, migrateLegacy, ensureToday, make, list, read, prune };
}

module.exports = { create, NAME, KEEP_DAILY };
