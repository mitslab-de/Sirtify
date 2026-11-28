'use strict';
// Artist photos and covers from Deezer (public API, no key). Only image addresses and names are stored;
// the browser loads the images directly from Deezer's image server. Well-known artists are already in catalog/artists.json,
// everything else is looked up the first time it's needed and remembered in data/art-cache.json.

const fs = require('fs');
const path = require('path');
const { request } = require('./net');
const { norm } = require('./catalog');
const log = require('./log');

const BASE = () => 'https://api.deezer.com';
const DATA = () => path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
const CACHE_FILE = () => path.join(DATA(), 'art-cache.json');
const PRE_FILE = () => process.env.ARTISTS_FILE || path.join(__dirname, '..', 'catalog', 'artists.json');

let pre = null;
let cache = null;
let timer = null;

function loadPre() {
  if (pre) return pre;
  try { pre = JSON.parse(fs.readFileSync(PRE_FILE(), 'utf8')); } catch { pre = { v: 1, artists: {} }; }
  pre.artists ||= {};
  return pre;
}
function loadCache() {
  if (cache) return cache;
  try { cache = JSON.parse(fs.readFileSync(CACHE_FILE(), 'utf8')); } catch { cache = {}; }
  cache.artists ||= {};
  cache.covers ||= {};
  return cache;
}
function saveSoon() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    try {
      fs.mkdirSync(DATA(), { recursive: true });
      fs.writeFileSync(CACHE_FILE() + '.tmp', JSON.stringify(cache));
      fs.renameSync(CACHE_FILE() + '.tmp', CACHE_FILE());
    } catch { /* doesn't matter */ }
  }, 1500);
}

const imgUrl = (hash, size = 500) => (hash ? `https://cdn-images.dzcdn.net/images/artist/${hash}/${size}x${size}-000000-80-0-0.jpg` : '');
const hashOf = (u) => { const m = /\/artist\/([0-9a-f]{32})\//.exec(u || ''); return m ? m[1] : null; };
const primary = (a) => norm(String(a || '').split(/,| featuring | feat\.? | & /i)[0]);
const cleanTitle = (t) => norm(String(t || '').replace(/\s*[([].*?[)\]]/g, ''));

async function dz(pathq) {
  const r = await request(BASE() + pathq, { timeout: 10000, priority: true, gapMs: 120 });
  if (!r.ok) throw new Error('Deezer responded with status ' + r.status);
  return JSON.parse(r.body);
}

// Only from memory/file – no network (for quick answers)
function peek(name) {
  const key = norm(name);
  const p = loadPre().artists[key];
  if (p) return { name: p[0], img: imgUrl(p[1]), fans: p[2] || 0 };
  const c = loadCache();
  if (key in c.artists) { const v = c.artists[key]; return v ? { name: v[0], img: imgUrl(v[1]), fans: v[2] || 0 } : null; }
  return undefined; // unknown
}

// Lookup: among all Deezer artists with exactly this name, the one with the most fans wins
async function artist(name) {
  const key = norm(name);
  if (!key) return null;
  const known = peek(name);
  if (known !== undefined) return known;
  try {
    const j = await dz('/search/artist?q=' + encodeURIComponent(name) + '&limit=10');
    const best = (j.data || []).filter((x) => norm(x.name) === key).sort((a, b) => (b.nb_fan || 0) - (a.nb_fan || 0))[0];
    const h = best && hashOf(best.picture_big || best.picture_medium || best.picture);
    loadCache().artists[key] = best && h ? [best.name, h, best.nb_fan || 0] : null;
    saveSoon();
    return best && h ? { name: best.name, img: imgUrl(h), fans: best.nb_fan || 0 } : null;
  } catch (e) {
    log.warn('Deezer artist "' + String(name).slice(0, 40) + '": ' + e.message);
    return undefined; // not remembered, try again later
  }
}

// Several names at once; unknown ones are looked up (at most `max` per call)
async function batch(names, max = 8) {
  const out = {};
  let looked = 0;
  for (const n of names) {
    let v = peek(n);
    if (v === undefined && looked < max) { looked++; v = await artist(n); }
    if (v !== undefined) out[n] = v;
  }
  return out;
}

// Cover for a song (for catalog entries without an image)
async function cover(artistName, title) {
  const pa = primary(artistName);
  const t = cleanTitle(title);
  if (!pa || !t) return '';
  const key = pa + '|' + t;
  const c = loadCache();
  if (key in c.covers) return c.covers[key];
  try {
    const j = await dz('/search/track?q=' + encodeURIComponent(`${pa} ${t}`) + '&limit=10');
    const hit = (j.data || []).find((x) => norm(x.artist && x.artist.name).includes(pa) && cleanTitle(x.title) === t);
    const url = (hit && hit.album && (hit.album.cover_medium || hit.album.cover)) || '';
    c.covers[key] = url;
    saveSoon();
    return url;
  } catch (e) {
    log.warn('Deezer-Cover: ' + e.message);
    return '';
  }
}

const reset = () => { pre = null; cache = null; };

module.exports = { artist, batch, peek, cover, imgUrl, hashOf, reset };
