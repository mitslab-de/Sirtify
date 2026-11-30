#!/usr/bin/env node
'use strict';
// Sirtify – your private music player. The server runs without dependencies (Node ≥ 18 only) and is started
// invisibly by the desktop app (desktop/main.js, Electron) and stopped again when the window closes.
//   node server.js            → for development only: http://localhost:8787 (this computer only)

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { URL } = require('url');

const spotify = require('./lib/spotify');
const yt = require('./lib/youtube');
const catalog = require('./lib/catalog');
const lyrics = require('./lib/lyrics');
const artists = require('./lib/artists');
const backup = require('./lib/backup');
const history = require('./lib/history');
const catalogUpdate = require('./lib/catalog-update');
const log = require('./lib/log');
const { resolve: resolveTrack } = require('./lib/resolve');

const PORT = parseInt(process.env.PORT, 10) || 8787;
const SERVER_MODE = process.env.SIRTIFY_SERVER_MODE === '1';
const SOCKET_PATH = process.env.SIRTIFY_SOCKET_PATH || '/run/sirtify/sirtify.sock';
const PUBLIC_HOSTS = new Set(String(process.env.SIRTIFY_PUBLIC_HOST || '')
  .split(',').map((x) => x.trim().toLowerCase()).filter(Boolean));
const ALLOWED_USERS = new Set(String(process.env.SIRTIFY_ALLOWED_USERS || '')
  .split(/[\s,]+/).map((x) => x.trim().toLowerCase()).filter(Boolean));
let VERSION = '0';
try { VERSION = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8')).version; } catch { /* doesn't matter */ }

function testTone() {
  const rate = 22050, n = rate, buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const fade = Math.min(1, i / 800, (n - i) / 800);
    buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 9000 * fade), 44 + i * 2);
  }
  return buf;
}
const HOST = process.env.HOST || '127.0.0.1'; // this computer only, never visible on the network
const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public');
const DATA = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
const MEDIA = path.join(DATA, 'media');
const DB_FILE = path.join(DATA, 'db.json');
const MAX_UPLOAD = 1024 * 1024 * 1024; // 1 GB per file
const MAX_JSON = 64 * 1024 * 1024;

fs.mkdirSync(MEDIA, { recursive: true });

// ---------------------------------------------------------------- Persistence

function defaultState() {
  return {
    v: 1,
    rev: 0,
    profile: { name: 'Music fan', color: '#1ed760', avatar: null, setup: false }, // setup:false = welcome window on first start
    settings: {
      theme: 'dark',
      accent: '#1ed760',
      wallpaper: { type: 'none', value: '', blur: 0, dim: 0.35 },
      glass: true,
    },
    tracks: {},
    playlists: [],
    liked: [],
    recent: [],
  };
}

function readJson(file, fallback) {
  let txt;
  try { txt = fs.readFileSync(file, 'utf8'); } catch { return fallback; } // the file doesn't exist (yet)
  try { return JSON.parse(txt.replace(/^﻿/, '')); } // a BOM at the start (some editors/PowerShell) doesn't matter
  catch {
    // never silently overwrite a broken file: first put a copy aside, so nothing gets lost
    try {
      const bad = file.replace(/\.json$/, '') + '.broken-' + Date.now() + '.json';
      fs.copyFileSync(file, bad);
      log.warn(`${path.basename(file)} was not readable – copy saved as ${path.basename(bad)}`);
    } catch { /* doesn't matter */ }
    return fallback;
  }
}

function writeJsonAtomic(file, obj) {
  const tmp = file + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(obj));
  fs.renameSync(tmp, file);
}

let db = readJson(DB_FILE, null) || defaultState();
if (!db.rev) db.rev = 0;

const backups = backup.create(DATA);
const hist = history.create(DATA);
const EXTRA_FILE = path.join(DATA, 'catalog-extra.json');
catalog.setExtraFile(EXTRA_FILE);

let dbDirty = false;
function writeDbNow() {
  try { backups.ensureToday(DB_FILE); } catch (e) { log.warn('Backup failed: ' + e.message); } // state before the first write of the day
  writeJsonAtomic(DB_FILE, db);
}
function persistSoon() {
  if (dbDirty) return;
  dbDirty = true;
  setTimeout(() => {
    dbDirty = false;
    try { writeDbNow(); } catch (e) { console.error('Saving failed:', e.message); }
  }, 150);
}

// ---------------------------------------------------------------- Helpers

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif',
  '.ico': 'image/x-icon', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac',
  '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg', '.weba': 'audio/webm',
  '.webm': 'audio/webm', '.mp4': 'audio/mp4',
};
const AUDIO_EXT = new Set(['.mp3', '.m4a', '.aac', '.flac', '.wav', '.ogg', '.oga', '.opus', '.weba', '.webm', '.mp4']);
const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif']);

function send(res, status, body, headers = {}) {
  const isObj = body !== null && typeof body === 'object' && !Buffer.isBuffer(body);
  const data = isObj ? JSON.stringify(body) : body;
  res.writeHead(status, {
    'content-type': isObj ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
    ...securityHeaders(),
    ...headers,
  });
  res.end(data);
}

function securityHeaders() {
  return {
    'content-security-policy': "default-src 'self'; script-src 'self' 'unsafe-inline' https://www.youtube.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' blob:; frame-src https://www.youtube.com https://www.youtube-nocookie.com; connect-src 'self' https:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    ...(SERVER_MODE ? { 'strict-transport-security': 'max-age=31536000' } : {}),
  };
}

function fail(res, e) {
  const status = e.status || (e instanceof URIError ? 400 : 500);
  if (status >= 500) console.error('[error]', e.message);
  send(res, status, { error: e.message || 'Unknown error' });
}

// number from the request as a limit: integer, at least 1, at most max (otherwise the default)
const lim = (v, def, max) => { const n = parseInt(v, 10); return Math.min(max, n >= 1 ? n : def); };

function readBody(req, limit = MAX_JSON) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let n = 0;
    req.on('data', (c) => {
      n += c.length;
      if (n > limit) { reject(Object.assign(new Error('Request too large.'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

// ---------------------------------------------------------------- Streaming files

function serveFile(req, res, file, { immutable = false } = {}) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, 'Not found');
    const ext = path.extname(file).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    const base = {
      'content-type': type,
      'accept-ranges': 'bytes',
      'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
      ...securityHeaders(),
    };
    const range = req.headers.range;
    if (range) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!m || (m[1] === '' && m[2] === '')) {
        res.writeHead(416, { 'content-range': `bytes */${st.size}` });
        return res.end();
      }
      let start, end;
      if (m[1] === '') { start = Math.max(0, st.size - parseInt(m[2], 10)); end = st.size - 1; }
      else { start = parseInt(m[1], 10); end = m[2] === '' ? st.size - 1 : Math.min(parseInt(m[2], 10), st.size - 1); }
      if (start > end || start >= st.size) {
        res.writeHead(416, { 'content-range': `bytes */${st.size}` });
        return res.end();
      }
      res.writeHead(206, { ...base, 'content-range': `bytes ${start}-${end}/${st.size}`, 'content-length': end - start + 1 });
      if (req.method === 'HEAD') return res.end();
      return fs.createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);
    }
    res.writeHead(200, { ...base, 'content-length': st.size });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
  });
}

function serveStatic(req, res, pathname) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { return send(res, 400, 'Invalid address'); }
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep) && file !== PUBLIC) return send(res, 403, 'Verboten');
  fs.stat(file, (err, st) => {
    if (!err && st.isFile()) return serveFile(req, res, file);
    // SPA fallback for routes without a file extension
    if (!path.extname(rel)) return serveFile(req, res, path.join(PUBLIC, 'index.html'));
    send(res, 404, 'Not found');
  });
}

// ---------------------------------------------------------------- Upload

function handleUpload(req, res, url) {
  const kind = url.searchParams.get('kind') || 'audio';
  const name = String(url.searchParams.get('name') || 'datei');
  const ext = path.extname(name).toLowerCase();
  const allowed = kind === 'audio' ? AUDIO_EXT : IMAGE_EXT;
  if (!allowed.has(ext)) return send(res, 415, { error: `File type ${ext || '(none)'} is not supported.` });
  const declared = parseInt(req.headers['content-length'], 10);
  if (declared > MAX_UPLOAD) return send(res, 413, { error: 'File too large (max. 1 GB).' });

  const tmp = path.join(MEDIA, `.upload-${crypto.randomBytes(6).toString('hex')}`);
  const out = fs.createWriteStream(tmp);
  const hash = crypto.createHash('sha1');
  let size = 0;
  let aborted = false;

  const cleanup = () => fs.unlink(tmp, () => {});
  req.on('data', (c) => {
    size += c.length;
    if (size > MAX_UPLOAD && !aborted) {
      aborted = true;
      req.destroy();
      out.destroy();
      cleanup();
      return;
    }
    hash.update(c);
  });
  req.on('aborted', () => { aborted = true; out.destroy(); cleanup(); });
  req.pipe(out);
  out.on('error', (e) => { cleanup(); if (!res.headersSent) fail(res, e); });
  out.on('finish', () => {
    if (aborted) return;
    if (!size) { cleanup(); return send(res, 400, { error: 'Empty file.' }); }
    // content hash as the file name → identical uploads are deduplicated automatically.
    const file = hash.digest('hex').slice(0, 20) + ext;
    const dest = path.join(MEDIA, file);
    if (fs.existsSync(dest)) { cleanup(); return send(res, 200, { file, url: '/media/' + file, size, dup: true }); }
    fs.rename(tmp, dest, (err) => {
      if (err) { cleanup(); return fail(res, err); }
      send(res, 200, { file, url: '/media/' + file, size, dup: false });
    });
  });
}

// ---------------------------------------------------------------- Import

async function handleImport(url) {
  let link = spotify.parseLink(url);
  if (link && link.kind === 'short') link = spotify.parseLink(await spotify.expandShortLink(link.url));
  if (!link) throw Object.assign(new Error('Link not recognized. Supported: Spotify playlist/album/song, YouTube video/playlist.'), { status: 400 });

  if (link.kind === 'spotify') {
    const r = await spotify.importSpotify(link.type, link.id);
    const warning = r.truncated
      ? 'Spotify sends at most 100 songs through a link. If the playlist has more, you can add the rest afterwards in the playlist via “Add the rest”.'
      : null;
    return { source: 'spotify', type: link.type, url, ...r, warning };
  }

  // YouTube: mix playlists ("RD…") can't be read → only the single video.
  const isRealList = link.list && !/^(RD|UL|LL|WL)/.test(link.list);
  if (isRealList) {
    const pl = await yt.playlist(link.list);
    const tracks = pl.videos.map((v) => {
      const c = yt.cleanTitle(v.title, v.channel);
      return { title: c.title, artist: c.artist, album: '', duration: v.duration, cover: v.cover, ytId: v.videoId, ytTitle: v.title };
    });
    return { source: 'youtube', type: 'playlist', url, name: pl.title, description: '', cover: tracks[0] && tracks[0].cover, tracks, warning: pl.warning };
  }
  if (!link.video) throw Object.assign(new Error('This YouTube list can\'t be imported (mix/private). Please use a single video or a public playlist.'), { status: 400 });
  const v = await yt.video(link.video);
  const c = yt.cleanTitle(v.title, v.channel);
  return {
    source: 'youtube', type: 'video', url, name: c.title, description: '', cover: v.cover, warning: null,
    tracks: [{ title: c.title, artist: c.artist, album: '', duration: v.duration, cover: v.cover, ytId: v.videoId, ytTitle: v.title }],
  };
}

// ---------------------------------------------------------------- Router

async function route(req, res) {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  const q = url.searchParams;

  const host = String(req.headers.host || '').toLowerCase();
  const localHost = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host);
  const publicHost = PUBLIC_HOSTS.has(host) || PUBLIC_HOSTS.has(host.replace(/:\d+$/, ''));
  // Desktop mode remains localhost-only. Server mode additionally trusts exactly the configured
  // Tailscale Serve hostname, never arbitrary Host headers (DNS rebinding protection).
  if (!localHost && !(SERVER_MODE && publicHost)) {
    return send(res, 403, { error: 'Host is not allowed.' });
  }
  if (SERVER_MODE) {
    const login = String(req.headers['tailscale-user-login'] || '').trim().toLowerCase();
    // The only unauthenticated route is a health check over the protected Unix socket.
    const localHealth = localHost && p === '/api/ping' && !req.socket.remoteAddress;
    if (!localHealth && !ALLOWED_USERS.has(login)) return send(res, 401, { error: 'Tailscale user is not allowed.' });
  }
  // write requests only from our own page – not from foreign websites in the browser.
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.headers.origin) {
    let ok = false;
    try {
      const origin = new URL(req.headers.origin);
      ok = origin.host === req.headers.host && (!SERVER_MODE || localHost || origin.protocol === 'https:');
    } catch { /* invalid */ }
    if (!ok) return send(res, 403, { error: 'Foreign origin rejected.' });
  }
  if (SERVER_MODE && req.method !== 'GET' && req.method !== 'HEAD' && !req.headers.origin) {
    return send(res, 403, { error: 'Origin header required.' });
  }

  if (!p.startsWith('/api/') && !p.startsWith('/media/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
    return serveStatic(req, res, p);
  }

  try {
    // --- Media
    if (p.startsWith('/media/')) {
      const file = path.basename(decodeURIComponent(p.slice(7)));
      if (!/^[a-f0-9]{20}\.[a-z0-9]{2,5}$/.test(file)) return send(res, 404, 'Not found');
      return serveFile(req, res, path.join(MEDIA, file), { immutable: true });
    }
    if (req.method === 'DELETE' && p.startsWith('/api/media/')) {
      const file = path.basename(p.slice(11));
      if (!/^[a-f0-9]{20}\.[a-z0-9]{2,5}$/.test(file)) return send(res, 400, { error: 'Invalid name.' });
      fs.unlink(path.join(MEDIA, file), () => {});
      return send(res, 200, { ok: true });
    }
    if (req.method === 'POST' && p === '/api/upload') return handleUpload(req, res, url);

    // --- State
    if (p === '/api/info') {
      return send(res, 200, { name: 'Sirtify', port: PORT });
    }
    if (p === '/api/rev') return send(res, 200, { rev: db.rev, v: VERSION });
    // sign of life (desktop app, diagnostics)
    if (p === '/api/ping') return send(res, 200, { ok: true, app: 'sirtify', version: VERSION, pid: process.pid, uptime: Math.round(process.uptime()) });
    // test tone (1 second, 440 Hz) for the diagnostics: checks speakers/playback without YouTube
    if (p === '/api/testtone.wav') return send(res, 200, testTone(), { 'content-type': 'audio/wav' });
    // stop the server – only from this computer (desktop app when closing, installer during updates). Saves first.
    if (p === '/api/shutdown' && req.method === 'POST') {
      const ra = req.socket.remoteAddress || '';
      if (!/^(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/.test(ra)) return send(res, 403, { error: 'Only allowed locally.' });
      send(res, 200, { ok: true });
      setTimeout(() => { try { if (dbDirty) writeDbNow(); } catch { /* doesn't matter */ } process.exit(0); }, 150);
      return;
    }
    if (p === '/api/state' && req.method === 'GET') return send(res, 200, db);
    if (p === '/api/state' && req.method === 'PUT') {
      const body = JSON.parse((await readBody(req)).toString('utf8'));
      if (!body || typeof body !== 'object' || !body.tracks || typeof body.tracks !== 'object' || Array.isArray(body.tracks) || !Array.isArray(body.playlists)) {
        return send(res, 400, { error: 'Invalid state.' });
      }
      if (SERVER_MODE && Number(body.rev) !== db.rev) {
        return send(res, 409, { error: 'The library changed in another window.', rev: db.rev });
      }
      body.rev = db.rev + 1;
      db = body;
      persistSoon();
      return send(res, 200, { rev: db.rev });
    }

    // --- Import / YouTube
    if (p === '/api/import') return send(res, 200, await handleImport(q.get('url')));
    // sing-along lyrics (LRCLIB, time-synced if available)
    if (p === '/api/lyrics') {
      return send(res, 200, await lyrics.lookup({ artist: q.get('artist'), title: q.get('title'), album: q.get('album'), duration: q.get('duration') }));
    }
    // song catalog (built-in file, only visible in search)
    if (p === '/api/catalog/search') {
      return send(res, 200, catalog.search(q.get('q'), { limit: lim(q.get('limit'), 30, 100), offset: Math.max(0, parseInt(q.get('offset'), 10) || 0) }));
    }
    if (p === '/api/catalog/info') return send(res, 200, { ...catalog.info(), updating });
    // suggestions below the search field (text, artists with a photo, songs)
    if (p === '/api/catalog/suggest') {
      const r = catalog.suggest(q.get('q'));
      r.artists = r.artists.map((a) => { const i = artists.peek(a.name); return { ...a, img: i ? i.img : '' }; });
      return send(res, 200, r);
    }
    if (p === '/api/catalog/album') return send(res, 200, catalog.album(q.get('artist'), q.get('album')));
    // artist page: photo, popular songs, albums, similar artists
    if (p === '/api/artist') {
      const name = String(q.get('name') || '');
      const prof = catalog.artistProfile(name);
      const info = await artists.artist(prof.name || name);
      return send(res, 200, { ...prof, name: (info && info.name) || prof.name || name, img: info ? info.img : '', fans: info ? info.fans : 0 });
    }
    // photos for several artists: ?names=a|b|c
    if (p === '/api/artists') {
      const names = String(q.get('names') || '').split('|').map((x) => x.trim()).filter(Boolean).slice(0, 40);
      return send(res, 200, { items: await artists.batch(names) });
    }
    // cover for a song if the catalog has none
    if (p === '/api/cover') return send(res, 200, { cover: await artists.cover(q.get('artist'), q.get('title')) });
    // recommendations in the same style (autoplay / recommended songs): { seeds:[{artist,title}], exclude:[{artist,title}], limit }
    if (p === '/api/recommend' && req.method === 'POST') {
      const b = JSON.parse((await readBody(req, 2e6)).toString('utf8'));
      const list = (a) => (Array.isArray(a) ? a.slice(0, 400).map((x) => ({ artist: String((x && x.artist) || ''), title: String((x && x.title) || '') })) : []);
      return send(res, 200, catalog.recommend({ seeds: list(b.seeds), exclude: list(b.exclude), limit: lim(b.limit, 30, 60), perArtist: lim(b.perArtist, 2, 5) }));
    }
    // "for you": mixes from the listening history { seeds:[{artist,title,w}] }
    if (p === '/api/mixes' && req.method === 'POST') {
      const b = JSON.parse((await readBody(req, 2e6)).toString('utf8'));
      const seeds = Array.isArray(b.seeds) ? b.seeds.slice(0, 200).map((x) => ({ artist: String((x && x.artist) || ''), title: String((x && x.title) || ''), w: Number(x && x.w) || 1 })) : [];
      return send(res, 200, catalog.mixes({ seeds }));
    }
    // --- Backups: automatically every day, view / back up now / restore here
    if (p === '/api/backups' && req.method === 'GET') return send(res, 200, { backups: backups.list(), keep: backup.KEEP_DAILY });
    if (p === '/api/backups/run' && req.method === 'POST') {
      writeJsonAtomic(DB_FILE, db);
      const name = backups.make(DB_FILE);
      return send(res, 200, { name, backups: backups.list() });
    }
    if (p === '/api/backups/restore' && req.method === 'POST') {
      const b = JSON.parse((await readBody(req, 1e5)).toString('utf8'));
      const data = backups.read(String(b.name || '')); // checks name and content
      writeJsonAtomic(DB_FILE, db);
      const safety = backups.make(DB_FILE, 'vorher'); // back up the current state, in case it was the wrong one
      data.rev = db.rev + 1;
      db = data;
      writeJsonAtomic(DB_FILE, db);
      log.info('Library restored from ' + b.name + ' (previous state saved as ' + safety + ')');
      return send(res, 200, { rev: db.rev, safety, backups: backups.list() });
    }
    // --- Listening history and recap
    if (p === '/api/history' && req.method === 'POST') {
      let b = {};
      try { b = JSON.parse((await readBody(req, 1e5)).toString('utf8')); } catch { /* invalid → rejected below */ }
      return send(res, 200, { ok: hist.add(b) });
    }
    if (p === '/api/history' && req.method === 'GET') {
      const before = Number(q.get('before')) || Infinity;
      return send(res, 200, { events: hist.recent(lim(q.get('limit'), 200, 500), before).map((e) => ({ ...e, cover: catalog.coverOf(e.a, e.ti) })) });
    }
    if (p === '/api/history' && req.method === 'DELETE') { hist.clear(); return send(res, 200, { ok: true }); }
    if (p === '/api/stats') {
      const range = ['week', 'month', 'year', 'all'].includes(q.get('range')) ? q.get('range') : 'week';
      return send(res, 200, hist.stats(range, { artistFamilyOf: catalog.artistFamilyOf, cover: catalog.coverOf }));
    }
    // --- Catalog: album search, browse categories, chart update
    if (p === '/api/catalog/albums') return send(res, 200, { albums: catalog.searchAlbums(q.get('q'), lim(q.get('limit'), 8, 20)) });
    if (p === '/api/browse') return send(res, 200, catalog.browse());
    if (p.startsWith('/api/browse/')) {
      const c = catalog.browse(decodeURIComponent(p.slice(12)));
      return c ? send(res, 200, c) : send(res, 404, { error: 'Category not found.' });
    }
    if (p === '/api/catalog/update' && req.method === 'POST') {
      if (updating) return send(res, 409, { error: 'The update is already running.' });
      await runCatalogUpdate();
      return send(res, 200, { ...catalog.info(), updating: false });
    }
    if (p === '/api/yt/search') {
      const music = q.get('music') === '1'; // search in the app: hide podcasts, mixes and livestreams
      const raw = await yt.search(q.get('q'), music ? 30 : 15);
      const results = (music ? yt.onlyMusic(raw).slice(0, 15) : raw).map((r) => {
        const c = yt.cleanTitle(r.title, r.channel);
        return { ...r, cTitle: c.title, cArtist: c.artist };
      });
      return send(res, 200, { results });
    }
    if (p === '/api/yt/video') return send(res, 200, await yt.video(q.get('id')));
    if (p === '/api/resolve') {
      const exclude = String(q.get('exclude') || '').split(',').map((x) => x.trim()).filter((x) => /^[\w-]{6,20}$/.test(x)).slice(0, 20);
      return send(res, 200, await resolveTrack({ artist: q.get('artist'), title: q.get('title'), duration: q.get('duration'), priority: q.get('prio') === '1', exclude }));
    }

    return send(res, 404, { error: 'Unknown endpoint.' });
  } catch (e) {
    if (e instanceof SyntaxError) return send(res, 400, { error: 'Invalid JSON.' });
    fail(res, e);
  }
}

let updating = false;
async function runCatalogUpdate() {
  updating = true;
  try { await catalogUpdate.update(EXTRA_FILE); catalog.reset(); } finally { updating = false; }
}
// load current charts automatically? Switch in the settings (settings.chartUpdates). Without a setting:
// on if your own song catalog is installed; the public version (without a catalog) loads nothing by itself.
function autoCharts() {
  const st = db && db.settings;
  if (st && typeof st.chartUpdates === 'boolean') return st.chartUpdates;
  const i = catalog.info();
  return i.count - i.extraCount > 0;
}

function maintenance() {
  try { backups.migrateLegacy(); backups.ensureToday(DB_FILE); } catch (e) { log.warn('Backup at start-up failed: ' + e.message); }
  const timers = [
    setInterval(() => { try { backups.ensureToday(DB_FILE); } catch (e) { log.warn('Backup failed: ' + e.message); } }, 6 * 3600 * 1000),
    setInterval(() => { if (autoCharts() && catalogUpdate.due(EXTRA_FILE)) runCatalogUpdate().catch((e) => log.warn('Catalog update: ' + e.message)); }, 6 * 3600 * 1000),
  ];
  timers.push(setTimeout(() => { if (autoCharts() && catalogUpdate.due(EXTRA_FILE)) runCatalogUpdate().catch((e) => log.warn('Catalog update: ' + e.message)); }, 45000));
  timers.forEach((t) => t.unref());
}

const server = http.createServer((req, res) => {
  route(req, res).catch((e) => { try { fail(res, e); } catch { /* ignore */ } });
});
server.requestTimeout = 0;      // large uploads may take longer
server.headersTimeout = 30000;

function start(port = PORT) {
  if (SERVER_MODE && (!PUBLIC_HOSTS.size || !ALLOWED_USERS.size)) {
    return Promise.reject(new Error('Server mode requires SIRTIFY_PUBLIC_HOST and SIRTIFY_ALLOWED_USERS.'));
  }
  return new Promise((resolve, reject) => {
    const target = SERVER_MODE ? SOCKET_PATH : { port, host: HOST };
    if (SERVER_MODE) {
      if (!path.isAbsolute(SOCKET_PATH)) return reject(new Error('SIRTIFY_SOCKET_PATH must be an absolute path.'));
      try {
        const stale = fs.lstatSync(SOCKET_PATH);
        if (!stale.isSocket()) return reject(new Error('SIRTIFY_SOCKET_PATH exists and is not a Unix socket.'));
        fs.unlinkSync(SOCKET_PATH);
      } catch (e) {
        if (e.code !== 'ENOENT') return reject(e);
      }
    }
    server.listen(target, () => {
      if (SERVER_MODE) fs.chmodSync(SOCKET_PATH, 0o600);
      const location = SERVER_MODE ? SOCKET_PATH : `http://localhost:${server.address().port}`;
      console.log(`\n  Sirtify server running at ${location}\n  Data folder: ${DATA}\n`);
      maintenance();
      resolve(server);
    });
  });
}

function flushAndExit() { try { if (dbDirty) writeDbNow(); } catch { /* doesn't matter */ } process.exit(0); }

if (require.main === module) {
  // started by the desktop program: if the program disappears (even after a hard crash), the server stops itself
  const parent = parseInt(process.env.SIRTIFY_PARENT_PID, 10);
  if (parent > 0) {
    setInterval(() => { try { process.kill(parent, 0); } catch (e) { if (e.code === 'ESRCH') flushAndExit(); } }, 2000).unref();
  }
  process.on('SIGTERM', flushAndExit);
  process.on('SIGINT', flushAndExit);
  server.once('error', (e) => {
    if (e.code === 'EADDRINUSE') {
      console.log(`\n  Sirtify is already running at ${SERVER_MODE ? SOCKET_PATH : `port ${PORT}`} – nothing else to do.\n`);
      process.exit(0);
    }
    console.error('Server could not start:', e.message);
    process.exit(1);
  });
  start().catch((e) => {
    console.error('Server could not start:', e.message);
    process.exit(1);
  });
}
module.exports = { start, server };
