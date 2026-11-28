'use strict';
// Spotify import without an account and without keys: the public embed page of a playlist/album/song contains
// the track list (at most 100 entries per playlist). Only metadata (title, artist, length, cover) is read,
// no audio.

const { upstream, request } = require('./net');

function httpError(msg, status) {
  const e = new Error(msg);
  e.status = status;
  return e;
}

// ---------- Link detection ----------

// Returns { kind:'spotify', type, id } | { kind:'youtube', video, list } | { kind:'short', url } | null
function parseLink(input) {
  const s = String(input || '').trim();
  if (!s) return null;

  let m = s.match(/^spotify:(playlist|album|track):([A-Za-z0-9]{10,30})$/);
  if (m) return { kind: 'spotify', type: m[1], id: m[2] };

  let u;
  try { u = new URL(/^https?:\/\//i.test(s) ? s : 'https://' + s); } catch { return null; }
  const host = u.hostname.replace(/^www\./, '').replace(/^m\./, '');

  if (host === 'open.spotify.com' || host === 'play.spotify.com') {
    m = u.pathname.match(/\/(playlist|album|track)\/([A-Za-z0-9]{10,30})/);
    if (m) return { kind: 'spotify', type: m[1], id: m[2] };
    return null;
  }
  if (host === 'spotify.link' || host.endsWith('spotify.app.link')) return { kind: 'short', url: u.toString() };

  if (host === 'youtu.be') {
    const id = u.pathname.slice(1).split('/')[0];
    return { kind: 'youtube', video: id || null, list: u.searchParams.get('list') };
  }
  if (host === 'youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
    let video = u.searchParams.get('v');
    const list = u.searchParams.get('list');
    m = u.pathname.match(/\/(?:shorts|embed|live)\/([\w-]{11})/);
    if (m) video = m[1];
    if (video || list) return { kind: 'youtube', video, list };
  }
  return null;
}

// ---------- Embed page ----------

const clean = (s) => String(s == null ? '' : s).replace(/[   ]+/g, ' ').replace(/\s+/g, ' ').trim();

function pickCover(entity) {
  const cands = [];
  if (entity.coverArt && entity.coverArt.sources) cands.push(...entity.coverArt.sources);
  if (entity.visualIdentity && Array.isArray(entity.visualIdentity.image)) cands.push(...entity.visualIdentity.image);
  if (Array.isArray(entity.images)) cands.push(...entity.images);
  const withUrl = cands.filter((c) => c && c.url);
  if (!withUrl.length) return null;
  // prefer a medium size (≥300px)
  withUrl.sort((a, b) => (a.width || 0) - (b.width || 0));
  return (withUrl.find((c) => (c.width || 0) >= 300) || withUrl[withUrl.length - 1]).url;
}

function findKey(node, key) {
  let found = null;
  (function rec(n) {
    if (found || !n || typeof n !== 'object') return;
    if (!Array.isArray(n) && n[key] !== undefined) { found = n; return; }
    for (const k of Object.keys(n)) rec(n[k]);
  })(node);
  return found;
}

// Collects all JSON blocks of a page (Next.js data, application/json scripts, possibly URL/Base64 encoded).
function jsonBlocks(html) {
  const out = [];
  const re = /<script[^>]*?(?:id="([^"]*)")?[^>]*?(?:type="application\/json")?[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    const body = (m[2] || '').trim();
    if (body.length < 20) continue;
    const tries = [() => JSON.parse(body), () => JSON.parse(decodeURIComponent(body)), () => JSON.parse(Buffer.from(body, 'base64').toString('utf8'))];
    for (const t of tries) { try { const j = t(); if (j && typeof j === 'object') { out.push(j); break; } } catch { /* next attempt */ } }
  }
  return out;
}

const SP_TRACK = /^spotify:track:/;

// Independent of the structure: the longest array whose entries have spotify:track: URIs.
function genericTracks(data) {
  let best = [];
  (function rec(n) {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) {
      const hits = n.filter((x) => x && typeof x === 'object' && typeof (x.uri || (x.track && x.track.uri)) === 'string' && SP_TRACK.test(x.uri || x.track.uri));
      if (hits.length > best.length) best = hits;
    }
    for (const k of Object.keys(n)) rec(n[k]);
  })(data);
  return best.map((raw) => {
    const t = raw.track && raw.track.uri ? raw.track : raw;
    const artists = Array.isArray(t.artists) ? t.artists.map((a) => a && (a.name || (a.profile && a.profile.name))).filter(Boolean).join(', ') : '';
    const dur = t.duration && typeof t.duration === 'object' ? (t.duration.totalMilliseconds || 0) : (t.duration || t.duration_ms || t.durationMs || 0);
    return {
      title: clean(t.title || t.name || t.trackName),
      artist: clean(t.subtitle || artists || t.artist || t.artistName),
      album: clean(t.album && (t.album.name || t.album)),
      duration: Math.round(dur / 1000),
      cover: pickCover(t) || null,
      spotifyUri: t.uri,
    };
  }).filter((t) => t.title);
}

function genericMeta(data, type) {
  let meta = null;
  (function rec(n) {
    if (meta || !n || typeof n !== 'object') return;
    if (!Array.isArray(n) && typeof n.uri === 'string' && new RegExp('^spotify:' + type + ':').test(n.uri) && (n.name || n.title)) { meta = n; return; }
    for (const k of Object.keys(n)) rec(n[k]);
  })(data);
  return meta;
}

function parseEmbedHtml(html, type) {
  const blocks = jsonBlocks(html);
  if (!blocks.length) throw httpError('The Spotify page has an unexpected format (no data found).', 502);

  // 1. Known format: entity.trackList
  for (const data of blocks) {
    const entity = findKey(data, 'trackList');
    if (entity && Array.isArray(entity.trackList) && entity.trackList.length) {
      const name = clean(entity.name || entity.title);
      const cover = pickCover(entity);
      const tracks = entity.trackList
        .filter((t) => t && (t.title || t.name))
        .map((t) => ({
          title: clean(t.title || t.name),
          artist: clean(t.subtitle || (t.artists || []).map((a) => a.name).join(', ')),
          album: type === 'album' ? name : '',
          duration: Math.round((t.duration || 0) / 1000),
          cover: type === 'album' ? cover : null,
          spotifyUri: t.uri || null,
        }));
      if (tracks.length) {
        return { name: name || 'Spotify-Import', description: clean(entity.description || ''), owner: clean(type === 'playlist' ? entity.subtitle : ''), cover, tracks, truncated: type === 'playlist' && tracks.length >= 100 };
      }
    }
  }

  // 2. Structure-independent fallback
  for (const data of blocks) {
    let tracks = genericTracks(data);
    if (type === 'track' && !tracks.length) {
      const m = genericMeta(data, 'track') || findKey(data, 'artists');
      if (m) tracks = [{ title: clean(m.name || m.title), artist: clean((m.artists || []).map((a) => a.name).join(', ') || m.subtitle), album: clean(m.album && m.album.name), duration: Math.round((m.duration || m.duration_ms || 0) / 1000), cover: pickCover(m), spotifyUri: m.uri || null }].filter((t) => t.title);
    }
    if (tracks.length) {
      const meta = genericMeta(data, type) || {};
      const cover = pickCover(meta) || null;
      return { name: type === 'track' ? 'Importierter Song' : clean(meta.name || meta.title) || 'Spotify-Import', description: clean(meta.description || ''), owner: '', cover, tracks, truncated: type === 'playlist' && tracks.length >= 100 };
    }
  }
  throw httpError('No songs were found on the Spotify page. Is the playlist really public and not empty?', 404);
}

const fs = require('fs');
const path = require('path');

// If there's a problem, store the raw Spotify answer so the format can be checked.
function dumpDebug(info) {
  try {
    const dir = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'spotify-debug.txt');
    fs.writeFileSync(file, info);
    return file;
  } catch { return null; }
}

async function viaEmbed(type, id) {
  let r;
  try {
    r = await request(`${upstream.spotifyWeb}/embed/${type}/${id}`);
  } catch (e) {
    const cause = e && e.cause && (e.cause.code || e.cause.message) ? ` (${e.cause.code || e.cause.message})` : '';
    throw httpError(`Can't connect to Spotify${cause}. Check your internet, firewall or antivirus.`, 502);
  }
  if (r.status === 404) throw httpError('Spotify doesn\'t know this link (or the playlist is private).', 404);
  if (!r.ok) {
    dumpDebug(`Status ${r.status}\nURL ${r.url}\n\n${String(r.body).slice(0, 20000)}`);
    throw httpError(`Spotify responded with status ${r.status}. Details: data/spotify-debug.txt`, 502);
  }
  try {
    return parseEmbedHtml(r.body, type);
  } catch (e) {
    const f = dumpDebug(`Status ${r.status}\nURL ${r.url}\nFehler: ${e.message}\n\n${String(r.body).slice(0, 300000)}`);
    if (f) e.message += ' (Diagnose gespeichert: data/spotify-debug.txt)';
    throw e;
  }
}

// Through the public embed page Spotify only returns the first 100 songs of a playlist. For longer
// playlists the app offers "add the rest" with an export file (Exportify CSV).
async function importSpotify(type, id) {
  return { ...(await viaEmbed(type, id)), via: 'embed' };
}

async function expandShortLink(url) {
  const r = await request(url);
  return r.url;
}

module.exports = { parseLink, importSpotify, parseEmbedHtml, expandShortLink };
