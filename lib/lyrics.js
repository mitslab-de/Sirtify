'use strict';
// Lyrics to sing along. The lyrics are NOT shipped with the app; they are fetched when needed
// from the public community service LRCLIB (lrclib.net, no key) and only kept in memory.
// Time-synced lyrics come in LRC format ("[01:23.45] line").

const { upstream, request, ttlCache } = require('./net');

const HIT = ttlCache(12 * 3600 * 1000, 300);
const MISS = ttlCache(10 * 60 * 1000, 300);

const LRC_UA = 'Sirtify/1.0 (privater Musik-Player)';

const secOf = (m, s, f) => Math.round((parseInt(m, 10) * 60 + parseInt(s, 10) + (f ? parseInt(f, 10) / 10 ** f.length : 0)) * 100) / 100;

// Reads time-synced lines. Word stamps from extended LRC ("<00:12.40>") are removed – the app shows whole lines.
function parseLrc(text) {
  const out = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
    if (!stamps.length) continue; // skip meta lines like [ar:…]
    const line = raw.replace(/\[[^\]]*\]/g, '').replace(/<\d+:\d+(?:[.:]\d+)?>/g, '').replace(/\s+/g, ' ').trim();
    for (const m of stamps) out.push({ t: secOf(m[1], m[2], m[3]), text: line });
  }
  out.sort((a, b) => a.t - b.t);
  // empty lines at the start are not needed, and neither are several empty lines in a row
  return out.filter((l, i) => !(l.text === '' && (i === 0 || out[i - 1].text === '')));
}

const mainArtist = (a) => String(a || '').split(/\s*(?:,|;|&|\bfeat\.?\b|\bft\.?\b|\bx\b|\bund\b|\band\b)\s*/i)[0].trim();
const cleanTitle = (t) =>
  String(t || '')
    .replace(/\s*[([][^)\]]*(?:feat|ft\.|with|remaster|version|edit|mix|live|bonus)[^)\]]*[)\]]/gi, '')
    .replace(/\s+-\s+(?:\d{4}\s+)?(?:remaster(?:ed)?|single version|radio edit|live|mono|stereo).*$/i, '')
    .trim();

const down = () => Object.assign(new Error('The lyrics service isn\'t reachable right now.'), { status: 502 });

// retries after dropouts already happen in lib/net.js
async function get(path, params) {
  let r;
  try { r = await request(`${upstream.lrclib}${path}?${new URLSearchParams(params)}`, { headers: { 'user-agent': LRC_UA }, timeout: 12000 }); } catch { throw down(); }
  if (r.status === 404) return null;
  if (!r.ok) throw down();
  try { return JSON.parse(r.body); } catch { throw Object.assign(new Error('The lyrics service sent an unreadable answer.'), { status: 502 }); }
}

function shape(hit) {
  if (!hit) return null;
  const synced = hit.syncedLyrics ? parseLrc(hit.syncedLyrics) : [];
  const plain = hit.plainLyrics ? String(hit.plainLyrics).trim() : '';
  if (!synced.length && !plain && !hit.instrumental) return null;
  return {
    found: true,
    instrumental: !!hit.instrumental,
    synced: synced.length ? synced : null,
    plain: plain || (synced.length ? synced.map((l) => l.text).join('\n') : ''),
    matched: { artist: hit.artistName || '', title: hit.trackName || '', duration: hit.duration || 0 },
  };
}

function best(list, duration) {
  const ok = (Array.isArray(list) ? list : []).filter((h) => h && (h.syncedLyrics || h.plainLyrics || h.instrumental));
  if (!ok.length) return null;
  const score = (h) => {
    const d = duration && h.duration ? Math.abs(h.duration - duration) : 3;
    return d + (h.syncedLyrics ? 0 : 6); // prefer time-synced lyrics
  };
  const sorted = ok.slice().sort((a, b) => score(a) - score(b));
  const top = sorted[0];
  // If we know the length, better no lyrics than lyrics from a completely different version.
  if (duration && top.duration && Math.abs(top.duration - duration) > 12) return null;
  return top;
}

async function lookup({ artist, title, album, duration }) {
  artist = String(artist || '').trim();
  title = String(title || '').trim();
  if (!title) throw Object.assign(new Error('Title missing.'), { status: 400 });
  duration = Math.round(Number(duration) || 0);

  const key = [artist, title, duration].join('|').toLowerCase();
  const cached = HIT.get(key);
  if (cached) return cached;
  if (MISS.get(key)) return { found: false };

  const a1 = mainArtist(artist);
  const t1 = cleanTitle(title) || title;
  let hit = null;

  // 1) exact match (LRCLIB requires the length ± 2 s)
  if (artist && duration) {
    hit = await get('/api/get', { artist_name: a1 || artist, track_name: title, ...(album ? { album_name: album } : {}), duration });
    if (!hit && t1 !== title) hit = await get('/api/get', { artist_name: a1 || artist, track_name: t1, duration });
  }
  // 2) search by title + artist, 3) free search
  if (!hit) hit = best(await get('/api/search', { track_name: t1, ...(a1 ? { artist_name: a1 } : {}) }), duration);
  if (!hit) hit = best(await get('/api/search', { q: `${a1} ${t1}`.trim() }), duration);

  const out = shape(hit);
  if (out) { HIT.set(key, out); return out; }
  MISS.set(key, true);
  return { found: false };
}

module.exports = { lookup, parseLrc, mainArtist, cleanTitle };
