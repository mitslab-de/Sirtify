'use strict';
// Keeps the catalog up to date: fetches the current Apple charts (USA, Germany, UK – overall and per genre, top 100 each)
// and stores them in data/catalog-extra.json. lib/catalog.js adds these songs to the built-in catalog (only what's
// still missing there). Runs automatically about once a week; metadata only (title, artist, album, cover), no audio.

const fs = require('fs');
const path = require('path');
const { request } = require('./net');
const log = require('./log');

const base = () => 'https://itunes.apple.com';
const GENRES = { 14: 'Pop', 18: 'Hip-Hop/Rap', 15: 'R&B/Soul', 21: 'Rock', 6: 'Country', 17: 'Dance', 7: 'Electronic', 20: 'Alternative' };
const PLAN = [
  ['us', [0, 18, 14, 15, 21, 6, 17, 7, 20]],
  ['de', [0, 18, 14, 15, 21, 17, 7]],
  ['gb', [0, 14, 18, 17]],
];
const BAD_TITLE = /karaoke|tribute|instrumental|made famous|originally performed|cover version|8-bit|lullaby|ringtone|[([]\s*live\b/i;
const MAX_AGE_DAYS = 6;

const coverUrl = (u) => (u ? String(u).replace(/\/\d+x\d+bb\./, '/200x200bb.') : '');
const label = (x) => (x && x.label) || '';

async function fetchList(country, genre) {
  const url = `${base()}/${country}/rss/topsongs/limit=100${genre ? '/genre=' + genre : ''}/json`;
  try {
    const r = await request(url, { timeout: 20000, gapMs: 1200, headers: { accept: 'application/json' } });
    if (!r.ok) return [];
    const j = JSON.parse(r.body);
    const e = j && j.feed && j.feed.entry;
    return Array.isArray(e) ? e : e ? [e] : [];
  } catch (e) {
    log.warn(`Catalog update: ${country}/${genre || 'all'} not loaded (${e.message})`);
    return [];
  }
}

async function build() {
  const map = new Map(); // "artist|title" → entry
  for (const [country, genres] of PLAN) {
    for (const g of genres) {
      const entries = await fetchList(country, g);
      for (const x of entries) {
        const artist = label(x['im:artist']).replace(/\s+/g, ' ').trim();
        const title = label(x['im:name']).replace(/\s+/g, ' ').trim();
        if (!artist || !title || BAD_TITLE.test(title)) continue;
        const k = (artist.split(/,| & | feat\.? /i)[0] + '|' + title.replace(/\s*[([].*?[)\]]/g, '')).toLowerCase();
        const e = map.get(k) || { artist, title, album: label(x['im:collection'] && x['im:collection']['im:name']), cover: coverUrl(label(x['im:image'] && x['im:image'][2])), year: +String(label(x['im:releaseDate'])).slice(0, 4) || 0, genre: (x.category && x.category.attributes && x.category.attributes.term) || GENRES[g] || '', countries: new Set() };
        e.countries.add(country);
        map.set(k, e);
      }
    }
  }
  return [...map.values()].slice(0, 1500).map((e) => ({
    artist: e.artist, title: e.title, album: e.album, cover: e.cover, year: e.year, genre: e.genre,
    de: e.countries.has('de') && !e.countries.has('us') && !e.countries.has('gb'), // "German" only if it's only in the German charts
  }));
}

// Fetches new charts and writes the extra file (the old one stays if nothing came back). Returns the count.
async function update(file) {
  const tracks = await build();
  if (tracks.length < 20) throw new Error('The charts couldn\'t be loaded right now (internet?).');
  const tmp = file + '.tmp';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify({ v: 1, updated: new Date().toISOString(), tracks }));
  fs.renameSync(tmp, file);
  log.info(`Catalog update: ${tracks.length} current chart songs saved`);
  return tracks.length;
}

function due(file, now = Date.now()) {
  try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); return now - Date.parse(j.updated) > MAX_AGE_DAYS * 86400000; } catch { return true; }
}

module.exports = { update, due, build };
