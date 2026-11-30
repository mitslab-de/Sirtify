// Central state (library, playlists, settings) – saved by the local server in data/db.json.
// Window settings (volume, queue) stay in the window storage (localStorage).

import { api } from './api.js';
import { uid, norm, toast } from './util.js';
import { t } from './i18n.js';

// Name as long as nobody has entered their own (new users are asked on first start)
export const DEFAULT_NAME = 'Music fan';
// displayed name: the default name appears in the chosen language
// (older libraries stored the German default name 'Musikfan')
export const userName = () => { const n = (S.data && S.data.profile.name) || DEFAULT_NAME; return n === DEFAULT_NAME || n === 'Musikfan' ? t(DEFAULT_NAME) : n; };
export const S = { data: null, rev: 0, dirty: false, saving: false, version: 0 };

const subs = new Set();
export const onChange = (fn) => { subs.add(fn); return () => subs.delete(fn); };
let queued = false;
export function emit(kind = 'local') {
  if (queued && kind === 'local') return;
  queued = true;
  requestAnimationFrame(() => { queued = false; subs.forEach((f) => { try { f(kind); } catch (e) { console.error(e); } }); });
}

// ---------- Local device settings ----------
// older versions stored under 'qb.*' – take it over to 'sirtify.*' once
try {
  if (!localStorage.getItem('sirtify.__keys')) {
    for (const k of Object.keys(localStorage)) if (k.startsWith('qb.')) { localStorage.setItem('sirtify.' + k.slice(3), localStorage.getItem(k)); localStorage.removeItem(k); }
    localStorage.setItem('sirtify.__keys', '1');
  }
} catch { /* private mode or similar */ }
export function pref(key, def) {
  try { const v = localStorage.getItem('sirtify.' + key); return v == null ? def : JSON.parse(v); } catch { return def; }
}
export function setPref(key, val) {
  try { localStorage.setItem('sirtify.' + key, JSON.stringify(val)); } catch { /* private mode or similar */ }
}

// ---------- Load / save ----------
function normalize(d) {
  d = d && typeof d === 'object' ? d : {};
  d.profile = { name: DEFAULT_NAME, color: '#1ed760', avatar: null, ...(d.profile || {}) };
  d.settings = { theme: 'dark', accent: '#1ed760', glass: true, ...(d.settings || {}) };
  d.settings.wallpaper = { type: 'none', value: '', blur: 0, dim: 0.35, ...(d.settings.wallpaper || {}) };
  d.tracks = d.tracks || {};
  d.playlists = Array.isArray(d.playlists) ? d.playlists : [];
  d.liked = Array.isArray(d.liked) ? d.liked : [];
  d.recent = Array.isArray(d.recent) ? d.recent : [];
  d.followed = Array.isArray(d.followed) ? d.followed : [];
  return d;
}

// Keep the last known state in the browser: this way the app also opens when the server
// can't be reached – viewing the library and playing YouTube songs keeps working.
function cacheNow() {
  try { localStorage.setItem('sirtify.stateCache', JSON.stringify({ rev: S.rev, data: S.data })); } catch { /* full/private */ }
}
let cacheTimer = 0;
const cacheSoon = () => { clearTimeout(cacheTimer); cacheTimer = setTimeout(cacheNow, 1000); };

function setOffline(on) {
  if (S.offline === on) return;
  S.offline = on;
  document.body.classList.toggle('offline', on);
  emit('offline');
}

export async function initStore() {
  let d;
  try {
    d = await api('/api/state');
  } catch (e) {
    const c = pref('stateCache', null);
    if (!c || !c.data) throw e;
    d = c.data;
    S.offline = true;
    document.body.classList.add('offline');
  }
  S.data = normalize(d);
  S.rev = d.rev || 0;
  invalidate();
  if (!S.offline) cacheNow();
  setInterval(poll, 5000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush(); else poll();
  });
}

// New program version on the server (update installed): an open window reloads itself
// as soon as no music is playing – otherwise after the pause. So nobody has to press F5.
let loadedVer = null;
let verToast = false;
function checkVersion(v) {
  if (!v) return;
  if (!loadedVer) { loadedVer = v; return; }
  if (v === loadedVer) return;
  if (document.body.classList.contains('paused') || !document.body.classList.contains('has-player')) {
    flush();
    setTimeout(() => location.reload(), 300);
  } else if (!verToast) {
    verToast = true;
    toast(t('A new Sirtify version is here – the window reloads as soon as the music is paused.'), 'ok', 8000);
  }
}

async function poll() {
  if (S.saving) return;
  try {
    const info = await api('/api/rev');
    const { rev } = info;
    checkVersion(info.v);
    if (S.offline) {
      // the server is back
      if (S.dirty && rev === S.rev) { setOffline(false); saveSoon(); toast(t('Back online – saving changes'), 'ok'); return; }
      const d = await api('/api/state');
      const lost = S.dirty;
      S.data = normalize(d); S.rev = d.rev || 0; S.dirty = false;
      invalidate(); setOffline(false); cacheNow(); emit('remote');
      toast(t(lost ? 'Back online – loaded the state from the server (offline changes discarded).' : 'Back online'), 'ok');
      return;
    }
    if (S.dirty) return;
    if (rev === S.rev || S.dirty || S.saving) return;
    const d = await api('/api/state');
    if (S.dirty || S.saving) return;
    S.data = normalize(d);
    S.rev = d.rev || 0;
    invalidate();
    cacheNow();
    emit('remote');
  } catch {
    if (!S.offline) setOffline(true); // server not reachable
  }
}

let saveTimer = 0;
function saveSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(save, 500); }
export function flush() { if (S.dirty) { clearTimeout(saveTimer); save(); } }

async function save() {
  if (S.offline) return; // done after the server comes back (poll)
  if (S.saving) { saveSoon(); return; }
  S.saving = true;
  const v = S.version;
  try {
    const r = await api('/api/state', { method: 'PUT', body: S.data });
    S.rev = r.rev;
    S.data.rev = r.rev;
    if (v === S.version) S.dirty = false; else saveSoon();
  } catch (e) {
    if (e.status === 409) {
      // Another browser saved first. Never overwrite its newer library with a stale full-state PUT.
      try {
        const d = await api('/api/state');
        S.data = normalize(d); S.rev = d.rev || 0; S.dirty = false;
        invalidate(); cacheNow(); emit('remote');
        toast(t('The library changed in another window. The newest version was loaded.'), 'error', 8000);
      } catch { setOffline(true); }
    } else setOffline(true);
  } finally {
    S.saving = false;
  }
}

export function commit(fn) {
  fn(S.data);
  S.version++;
  S.dirty = true;
  saveSoon();
  cacheSoon();
  emit('local');
}

// ---------- Tracks ----------
let keyIdx = null;
let likedSet = null;
function invalidate() { keyIdx = null; likedSet = null; }

export const getTrack = (id) => S.data.tracks[id];
export const allTracks = () => Object.values(S.data.tracks);
// Songs that were only listened to via search (lib:false) don't count as part of the library.
export const libTracks = () => Object.values(S.data.tracks).filter((t) => t.lib !== false);

export function keysOf(t) {
  const k = [];
  if (t.spotifyUri) k.push('sp:' + t.spotifyUri);
  if (t.src && t.src.type === 'yt' && !t.auto) k.push('yt:' + t.src.videoId);
  if (t.src && t.src.type === 'local') k.push('lo:' + t.src.file);
  if (!t.spotifyUri && !(t.src && t.src.type !== 'yt')) k.push('nm:' + norm(t.artist) + '|' + norm(t.title));
  return k;
}

function buildIndex() {
  keyIdx = new Map();
  for (const t of Object.values(S.data.tracks)) for (const k of keysOf(t)) keyIdx.set(k, t.id);
}

// Adds songs (deduplicated) and returns the IDs in input order.
export function addTracks(list) {
  const ids = [];
  commit((d) => {
    if (!keyIdx) buildIndex();
    for (const raw of list) {
      const cand = {
        title: String(raw.title || t('Unknown')).trim(),
        artist: String(raw.artist || '').trim(),
        album: raw.album || '',
        duration: Math.round(raw.duration || 0),
        cover: raw.cover || null,
        spotifyUri: raw.spotifyUri || null,
        src: raw.src || (raw.ytId ? { type: 'yt', videoId: raw.ytId } : null),
      };
      const keys = keysOf(cand);
      let id = null;
      for (const k of keys) if (keyIdx.has(k)) { id = keyIdx.get(k); break; }
      if (id) {
        const t = d.tracks[id];
        if (!t.cover && cand.cover) t.cover = cand.cover;
        if (!t.duration && cand.duration) t.duration = cand.duration;
        if (!t.album && cand.album) t.album = cand.album;
      } else {
        id = uid();
        d.tracks[id] = { id, ...cand, alts: [], added: Date.now(), ytTitle: raw.ytTitle || undefined };
        if (raw.lib === false) d.tracks[id].lib = false;
        for (const k of keysOf(d.tracks[id])) keyIdx.set(k, id);
      }
      ids.push(id);
    }
  });
  return ids;
}

export function updateTrack(id, patch) {
  commit((d) => {
    const t = d.tracks[id];
    if (!t) return;
    Object.assign(t, patch);
  });
  keyIdx = null;
}

export function deleteTrack(id) {
  const t = S.data.tracks[id];
  let fileToDrop = null;
  commit((d) => {
    delete d.tracks[id];
    for (const p of d.playlists) p.trackIds = p.trackIds.filter((x) => x !== id);
    d.liked = d.liked.filter((x) => x !== id);
    d.recent = d.recent.filter((x) => x !== id);
    if (t && t.src && t.src.type === 'local') {
      const still = Object.values(d.tracks).some((o) => o.src && o.src.type === 'local' && o.src.file === t.src.file);
      if (!still) fileToDrop = t.src.file;
    }
  });
  invalidate();
  if (fileToDrop) api('/api/media/' + fileToDrop, { method: 'DELETE' }).catch(() => {});
}

// ---------- Following artists ----------
export const isFollowing = (name) => S.data.followed.some((n) => norm(n) === norm(name));
export function toggleFollow(name) {
  let on = false;
  commit((d) => {
    const i = d.followed.findIndex((n) => norm(n) === norm(name));
    if (i >= 0) d.followed.splice(i, 1); else { d.followed.unshift(name); on = true; }
  });
  return on;
}

// ---------- Favorites ----------
export function isLiked(id) {
  if (!likedSet) likedSet = new Set(S.data.liked);
  return likedSet.has(id);
}
export function toggleLike(id) {
  const on = !isLiked(id);
  commit((d) => {
    d.liked = on ? [id, ...d.liked.filter((x) => x !== id)] : d.liked.filter((x) => x !== id);
    if (on && d.tracks[id]) delete d.tracks[id].lib;
  });
  likedSet = null;
  return on;
}

export function pushRecent(id) {
  commit((d) => { d.recent = [id, ...d.recent.filter((x) => x !== id)].slice(0, 40); });
}

// ---------- Playlists ----------
export const getPlaylist = (id) => S.data.playlists.find((p) => p.id === id);

export function createPlaylist({ name, desc = '', trackIds = [], source = null, cover = null }) {
  const id = uid();
  commit((d) => {
    d.playlists.unshift({ id, name: name || t('New playlist'), desc, cover, trackIds: [...trackIds], created: Date.now(), updated: Date.now(), source });
    for (const t of trackIds) if (d.tracks[t]) delete d.tracks[t].lib;
  });
  return id;
}

export function updatePlaylist(id, patch) {
  commit((d) => { const p = d.playlists.find((x) => x.id === id); if (p) Object.assign(p, patch, { updated: Date.now() }); });
}

export function deletePlaylist(id) {
  commit((d) => { d.playlists = d.playlists.filter((p) => p.id !== id); });
}

export function addToPlaylist(pid, ids) {
  let added = 0;
  commit((d) => {
    const p = d.playlists.find((x) => x.id === pid);
    if (!p) return;
    const have = new Set(p.trackIds);
    for (const id of ids) {
      if (d.tracks[id]) delete d.tracks[id].lib;
      if (!have.has(id)) { p.trackIds.push(id); have.add(id); added++; }
    }
    p.updated = Date.now();
  });
  return added;
}

export function removeFromPlaylist(pid, index) {
  commit((d) => { const p = d.playlists.find((x) => x.id === pid); if (p) { p.trackIds.splice(index, 1); p.updated = Date.now(); } });
}

export function movePlaylistTrack(pid, from, to) {
  commit((d) => {
    const p = d.playlists.find((x) => x.id === pid);
    if (!p || from === to || from < 0 || from >= p.trackIds.length) return;
    const [x] = p.trackIds.splice(from, 1);
    p.trackIds.splice(clampIdx(to, p.trackIds.length), 0, x);
    p.updated = Date.now();
  });
}
const clampIdx = (i, n) => Math.max(0, Math.min(n, i));

// ---------- Derived data ----------
export function coverOf(t) { return t && t.cover ? t.cover : null; }

// Up to 4 cover URLs for a mosaic (or 1 custom cover).
export function playlistCovers(p) {
  if (p.cover) return [p.cover];
  const out = [];
  for (const id of p.trackIds) {
    const t = S.data.tracks[id];
    if (t && t.cover && !out.includes(t.cover)) out.push(t.cover);
    if (out.length >= 4) break;
  }
  return out.length >= 4 ? out : out.slice(0, 1);
}

export function playlistDuration(p) {
  let s = 0;
  for (const id of p.trackIds) { const t = S.data.tracks[id]; if (t) s += t.duration || 0; }
  return s;
}

export function artistsIndex() {
  const m = new Map();
  for (const t of libTracks()) {
    const first = (t.artist || 'Unknown').split(/,|;| feat\.| ft\./i)[0].trim() || 'Unknown';
    if (!m.has(first)) m.set(first, []);
    m.get(first).push(t.id);
  }
  return [...m.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
}

export function albumsIndex() {
  const m = new Map();
  for (const t of libTracks()) {
    if (!t.album) continue;
    if (!m.has(t.album)) m.set(t.album, []);
    m.get(t.album).push(t.id);
  }
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

// Complete backup / restore
export function exportBackup() { return JSON.stringify({ app: 'sirtify', exported: new Date().toISOString(), data: S.data }, null, 1); }
export function restoreBackup(text) {
  const j = JSON.parse(text);
  const d = j && (j.app === 'sirtify' || j.app === 'quackbeat') ? j.data : null; // also backups of older versions
  if (!d || typeof d.tracks !== 'object' || !Array.isArray(d.playlists)) throw new Error(t('This isn\'t a Sirtify backup.'));
  commit((cur) => { Object.keys(cur).forEach((k) => delete cur[k]); Object.assign(cur, normalize(d), { rev: S.rev }); });
  invalidate();
}
