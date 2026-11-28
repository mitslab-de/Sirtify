'use strict';
// Song catalog: a built-in file (catalog/catalog.json) with a large number of well-known songs
// (only title, artist, album, length, year, genre, cover link – no audio). It does NOT show up in the
// library, only in search and in recommendations (autoplay, recommended songs).
// Only when you play or save a result does it become part of your data; its YouTube source is
// then looked up on first play, like for any other song. The file is built with tools/build-catalog.js.

const fs = require('fs');
const path = require('path');

const FILE = () => process.env.CATALOG_FILE || path.join(__dirname, '..', 'catalog', 'catalog.json');

let cache = null;
let extraFile = null; // data/catalog-extra.json: fresh charts, updated weekly by the server

function setExtraFile(file) { extraFile = file || null; cache = null; }
function readExtra() {
  if (!extraFile) return null;
  try { return JSON.parse(fs.readFileSync(extraFile, 'utf8')); } catch { return null; }
}

const norm = (s) =>
  String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();

const primaryOf = (artist) => norm(String(artist || '').split(/,| featuring | feat\.? | & /i)[0]);
const keyOf = (artist, title) => primaryOf(artist) + '|' + norm(String(title || '').replace(/\s*[([].*?[)\]]/g, ''));

// Group the many iTunes genre names into a few families
const FAMILIES = [
  ['hiphop', /hip[\s-]?hop|rap|trap|drill/i],
  ['rnb', /r&b|r\s?and\s?b|soul|funk|urban|neo/i],
  ['latin', /latin|reggaet|salsa|bachata|urbano|musica mexicana/i],
  ['country', /country|bluegrass|americana/i],
  ['metal', /metal/i],
  ['rock', /rock|alternative|punk|indie|grunge|emo|new wave|britpop/i],
  ['dance', /dance|house|electro|edm|techno|trance|dubstep|club/i],
  ['pop', /pop|schlager|singer|songwriter|k-pop|teen/i],
  ['soundtrack', /soundtrack|filmmusik/i],
];
const family = (g) => { const x = FAMILIES.find(([, re]) => re.test(g || '')); return x ? x[0] : null; };

function load() {
  if (cache) return cache;
  let raw = null;
  try { raw = JSON.parse(fs.readFileSync(FILE(), 'utf8')); } catch { /* no file → empty catalog */ }
  const covers = (raw && raw.covers) || [];
  const genres = (raw && raw.genres) || [];
  const items = ((raw && raw.tracks) || []).map((t, i) => ({
    i,
    artist: t[0], title: t[1], album: t[2] || '', duration: t[3] || 0, cover: t[4] >= 0 ? covers[t[4]] || '' : '', year: t[5] || 0,
    genre: t[6] >= 0 ? genres[t[6]] || '' : '', hit: t[7] === 1, de: t[8] === 1,
    na: norm(t[0]), nt: norm(t[1]), hay: norm(`${t[0]} ${t[1]} ${t[2] || ''}`),
    pa: primaryOf(t[0]), key: keyOf(t[0], t[1]), fam: null,
  }));
  // Add fresh chart songs from the extra file (only what the base catalog doesn't have yet)
  const extra = readExtra();
  let extraCount = 0;
  if (extra && Array.isArray(extra.tracks)) {
    const baseKeys = new Set(items.map((it) => it.key));
    const baseDe = new Set(items.filter((it) => it.de).map((it) => it.pa));
    const baseArtists = new Set(items.map((it) => it.pa));
    for (const e of extra.tracks) {
      if (!e || !e.artist || !e.title) continue;
      const key = keyOf(e.artist, e.title);
      if (baseKeys.has(key)) continue;
      baseKeys.add(key);
      const pa = primaryOf(e.artist);
      const de = baseDe.has(pa) ? true : baseArtists.has(pa) ? false : !!e.de; // known artists keep their market
      items.push({
        i: items.length, artist: e.artist, title: e.title, album: e.album || '', duration: 0, cover: e.cover || '', year: e.year || 0,
        genre: e.genre || '', hit: true, de, na: norm(e.artist), nt: norm(e.title), hay: norm(`${e.artist} ${e.title} ${e.album || ''}`), pa, key, fam: null,
      });
      extraCount++;
    }
  }
  // Artist profile: genre families of all their songs (so that e.g. a hip-hop artist also counts as hip-hop for songs
  // without a genre of their own) and songs per artist / per key
  const profile = new Map();
  const rawProfile = new Map(); // artist → Map(raw genre → share)
  const byArtist = new Map();
  const byKey = new Map();
  for (const it of items) {
    const f = family(it.genre);
    if (f) { const m = profile.get(it.pa) || new Map(); m.set(f, (m.get(f) || 0) + 1); profile.set(it.pa, m); }
    if (it.genre) { const m = rawProfile.get(it.pa) || new Map(); const g = norm(it.genre); m.set(g, (m.get(g) || 0) + 1); rawProfile.set(it.pa, m); }
    if (!byArtist.has(it.pa)) byArtist.set(it.pa, []);
    byArtist.get(it.pa).push(it);
    if (!byKey.has(it.key)) byKey.set(it.key, it);
  }
  const artistFam = new Map(); // artist → [[family, share], …] (only shares ≥ 25 %)
  for (const [a, m] of profile) {
    const tot = [...m.values()].reduce((x, y) => x + y, 0);
    artistFam.set(a, [...m].map(([f, n]) => [f, n / tot]).filter(([, p]) => p >= 0.25).sort((x, y) => y[1] - x[1]));
  }
  for (const it of items) { const af = artistFam.get(it.pa); it.fam = af && af.length ? af[0][0] : family(it.genre); }
  const artistRaw = new Map();
  for (const [a, m] of rawProfile) { const tot = [...m.values()].reduce((x, y) => x + y, 0); artistRaw.set(a, new Map([...m].map(([g, n]) => [g, n / tot]).filter(([, p]) => p >= 0.2))); }
  // Market: German artists (de) – everything else counts as international/US
  const artistDe = new Map();
  for (const it of items) if (it.de) artistDe.set(it.pa, true);
  // Statistics per main artist (number of songs, well-known songs, display name = most frequent solo spelling)
  const artistStat = new Map();
  for (const it of items) {
    let s = artistStat.get(it.pa);
    if (!s) { s = { count: 0, hits: 0, names: new Map(), fallback: String(it.artist).split(/,| featuring | feat\.? | & /i)[0].trim() }; artistStat.set(it.pa, s); }
    s.count++;
    if (it.hit) s.hits++;
    if (it.na === it.pa) s.names.set(it.artist, (s.names.get(it.artist) || 0) + 1);
  }
  for (const s of artistStat.values()) s.name = [...s.names].sort((x, y) => y[1] - x[1])[0] ? [...s.names].sort((x, y) => y[1] - x[1])[0][0] : s.fallback;
  // Albums (for the album search): per main artist + album name
  const albums = new Map();
  for (const it of items) {
    if (!it.album) continue;
    const k = it.pa + '|' + stripParen(it.album);
    let a = albums.get(k);
    if (!a) { a = { pa: it.pa, album: it.album, cover: '', year: 0, count: 0, na: stripParen(it.album), hay: norm(it.album + ' ' + it.pa) }; albums.set(k, a); }
    a.count++;
    if (!a.cover && it.cover) a.cover = it.cover;
    if (it.year && (!a.year || it.year < a.year)) a.year = it.year;
  }
  cache = { items, built: (raw && raw.built) || null, artistFam, artistRaw, artistDe, byArtist, byKey, artistStat, albums, extra: { updated: (extra && extra.updated) || null, count: extraCount } };
  return cache;
}

// All search words must occur. Order: exact title > title starts with > exact artist > match in title > rest;
// on a tie the order of the file is kept (well-known hits come first).
function search(q, { limit = 30, offset = 0 } = {}) {
  const { items } = load();
  const nq = norm(q);
  const toks = nq.split(' ').filter(Boolean);
  if (!toks.length) return { total: 0, results: [] };
  const hits = [];
  for (const it of items) {
    if (!toks.every((t) => it.hay.includes(t))) continue;
    let s = 0;
    if (it.nt === nq) s += 100;
    else if (it.nt.startsWith(nq)) s += 60;
    if (it.na === nq) s += 80;
    else if (it.na.startsWith(nq)) s += 40;
    for (const t of toks) { if (it.nt.includes(t)) s += 6; if (it.na.includes(t)) s += 4; }
    if (it.hit) s += 3; // slightly prefer well-known songs
    hits.push([s, it]);
  }
  hits.sort((a, b) => b[0] - a[0] || a[1].i - b[1].i);
  return {
    total: hits.length,
    results: hits.slice(offset, offset + limit).map(([, it]) => pub(it)),
  };
}

const pub = (it) => ({ artist: it.artist, title: it.title, album: it.album, duration: it.duration, cover: it.cover, year: it.year, genre: it.genre });

// Recommendations (autoplay / recommended songs): songs in the same style as the seed songs.
// Style = genre family of the artists involved (hip-hop, R&B, pop, rock …), plus a similar year, the same/related
// artists (features), well-known songs preferred. Songs from `exclude` and the seed songs themselves never appear,
// at most `perArtist` songs per artist, so it stays varied.
function recommend({ seeds = [], exclude = [], limit = 30, perArtist = 2 } = {}, rand = Math.random) {
  const { items, artistFam, artistRaw, artistDe, byArtist, byKey } = load();
  if (!items.length) return { results: [] };
  const skip = new Set();
  for (const e of exclude) skip.add(keyOf(e.artist, e.title));
  const seedArtists = new Map(); // artist → weight
  const fam = new Map();         // family → weight
  const raw = new Map();         // raw genre → weight (finer, e.g. "german pop" vs "k pop")
  let deSeeds = 0;
  const years = [];
  let known = 0;
  for (const s of seeds) {
    const k = keyOf(s.artist, s.title);
    skip.add(k);
    const exact = byKey.get(k);
    const pa = primaryOf(s.artist);
    const list = byArtist.get(pa);
    if (!exact && !list) continue; // artist not in the catalog → no known style
    known++;
    seedArtists.set(pa, (seedArtists.get(pa) || 0) + 1);
    const af = artistFam.get(pa) || (exact && exact.fam ? [[exact.fam, 1]] : []);
    for (const [f, p] of af) fam.set(f, (fam.get(f) || 0) + p);
    const ar = artistRaw.get(pa);
    if (ar) for (const [g, p] of ar) raw.set(g, (raw.get(g) || 0) + p);
    if (artistDe.get(pa)) deSeeds++;
    if (exact && exact.year) years.push(exact.year);
    else if (list) { const ys = list.map((x) => x.year).filter(Boolean); if (ys.length) years.push(ys.sort((a, b) => a - b)[Math.floor(ys.length / 2)]); }
  }
  const famTot = [...fam.values()].reduce((a, b) => a + b, 0) || 1;
  const artTot = [...seedArtists.values()].reduce((a, b) => a + b, 0) || 1;
  const medYear = years.length ? years.sort((a, b) => a - b)[Math.floor(years.length / 2)] : 0;
  const rawTot = [...raw.values()].reduce((a, b) => a + b, 0) || 1;
  const wantDe = known ? deSeeds / known : 0; // share of German seed artists
  const seedNames = [...seedArtists.keys()];

  const scored = [];
  for (const it of items) {
    if (skip.has(it.key)) continue;
    let s = rand() * 10;
    if (known) {
      const af = artistFam.get(it.pa);
      let famScore = 0;
      if (af) for (const [f, p] of af) famScore += ((fam.get(f) || 0) / famTot) * p;
      else if (it.fam) famScore = (fam.get(it.fam) || 0) / famTot * 0.6;
      if (famScore === 0 && !seedArtists.has(it.pa)) continue; // different style → don't recommend
      // same market: German playlist → German songs, international → no German artists
      const itDe = !!artistDe.get(it.pa);
      if (wantDe >= 0.6 && !itDe) continue;
      if (wantDe <= 0.2 && itDe) continue;
      let rawScore = 0;
      const arr = artistRaw.get(it.pa);
      if (arr) for (const [g, p] of arr) rawScore += ((raw.get(g) || 0) / rawTot) * p;
      s += famScore * 28 + Math.min(1, rawScore * 1.5) * 28;
      if (seedArtists.has(it.pa)) s += Math.min(1, (seedArtists.get(it.pa) / artTot) * 3) * 16;
      else if (seedNames.some((n) => n.length > 3 && it.na.includes(n))) s += 8; // feature with one of the artists
    }
    if (medYear && it.year) s += Math.max(0, 8 - Math.abs(it.year - medYear) * 0.8);
    if (it.hit) s += 18;
    scored.push([s, it]);
  }
  scored.sort((a, b) => b[0] - a[0]);
  const out = [];
  const per = new Map();
  for (const [, it] of scored) {
    if ((per.get(it.pa) || 0) >= perArtist) continue;
    per.set(it.pa, (per.get(it.pa) || 0) + 1);
    out.push(it);
    if (out.length >= limit) break;
  }
  return { results: out.map(pub) };
}

// Suggestions below the search field: text suggestions, matching artists, matching songs
function suggest(q) {
  const { artistStat } = load();
  const nq = norm(q);
  if (!nq) return { queries: [], artists: [], songs: [] };
  const arts = [];
  for (const [pa, s] of artistStat) {
    let rank = 0;
    if (pa === nq) rank = 3;
    else if (pa.startsWith(nq)) rank = 2;
    else if (nq.length >= 3 && pa.split(' ').some((w) => w.startsWith(nq))) rank = 1;
    if (rank) arts.push([rank, s.hits, s.count, s]);
  }
  arts.sort((a, b) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2]);
  const artists = arts.slice(0, 3).map(([, hits, count, s]) => ({ name: s.name, songs: count, hits }));
  const songs = search(q, { limit: 6 }).results;
  const queries = [];
  for (const a of artists) if (norm(a.name) !== nq && !queries.includes(a.name.toLowerCase())) queries.push(a.name.toLowerCase());
  for (const s of songs) {
    const t = (s.title + ' ' + String(s.artist).split(',')[0]).toLowerCase();
    if (norm(s.title).startsWith(nq) && !queries.includes(t)) queries.push(t);
  }
  return { queries: queries.slice(0, 3), artists, songs };
}

const stripParen = (s) => norm(String(s || '').replace(/\s*[([].*?[)\]]/g, ''));
function shuffleCopy(a) { const r = a.slice(); for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; }

// Artist profile: popular songs (well-known first), albums, similar artists
function artistProfile(name) {
  const { byArtist, artistStat, artistFam, artistDe } = load();
  const pa = norm(name);
  const st = artistStat.get(pa);
  if (!st) return { name, total: 0, songs: [], albums: [], related: [] };
  const list = byArtist.get(pa) || [];
  const sorted = list.slice().sort((a, b) => (b.hit - a.hit) || (a.i - b.i));
  const seen = new Set();
  const songs = [];
  for (const it of sorted) { if (seen.has(it.key)) continue; seen.add(it.key); songs.push(pub(it)); if (songs.length >= 10) break; }
  const alb = new Map();
  for (const it of list) {
    if (!it.album || it.na !== pa) continue;
    const k = stripParen(it.album);
    const a = alb.get(k) || { album: it.album, cover: '', year: 0, count: 0 };
    a.count++;
    if (!a.cover && it.cover) a.cover = it.cover;
    if (it.year && (!a.year || it.year < a.year)) a.year = it.year;
    alb.set(k, a);
  }
  const albums = [...alb.values()].filter((a) => a.count >= 2).sort((x, y) => (y.year || 0) - (x.year || 0)).slice(0, 12);
  const fam = (artistFam.get(pa) || [])[0];
  const de = !!artistDe.get(pa);
  const cand = [];
  if (fam) for (const [k, s] of artistStat) if (k !== pa && s.hits >= 5 && (artistFam.get(k) || [])[0] && artistFam.get(k)[0][0] === fam[0] && !!artistDe.get(k) === de) cand.push([s.hits, s.name]);
  cand.sort((x, y) => y[0] - x[0]);
  const related = shuffleCopy(cand.slice(0, 24)).slice(0, 6).map((x) => x[1]);
  return { name: st.name, total: list.length, songs, albums, related };
}

function album(artistName, albumName) {
  const { byArtist } = load();
  const list = byArtist.get(norm(artistName)) || [];
  const want = stripParen(albumName);
  const seen = new Set();
  const songs = [];
  for (const it of list) {
    if (stripParen(it.album) !== want || seen.has(it.key)) continue;
    seen.add(it.key);
    songs.push(pub(it));
  }
  return { songs };
}

// ------------------------------------------------------------------ Mixes ("made for you")
// Mixes are built from the listening history (seeds: [{artist,title,w}], w = weight): "Dein Mix", one mix each for the three most played artists,
// style mixes (German rap, pop …), throwback and two chart mixes. Same day = same mixes (the randomness comes from the date),
// the next day they are reshuffled. Without a history there are only the chart mixes.
function seededRand(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = (h ^ (h >>> 16)) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const FAM_NAME = { hiphop: 'Hip-Hop', rnb: 'R&B', latin: 'Latin', country: 'Country', metal: 'Metal', rock: 'Rock', dance: 'Dance', pop: 'Pop', soundtrack: 'Film Music' };

function mixes({ seeds = [] } = {}, day = new Date().toISOString().slice(0, 10)) {
  const c = load();
  if (!c.items.length) return { mixes: [], because: null };
  const { byArtist, artistStat, artistFam, artistDe, items } = c;
  const mk = (id, title, sub, songs) => {
    const covers = [];
    for (const s of songs) if (s.cover && !covers.includes(s.cover)) { covers.push(s.cover); if (covers.length === 4) break; }
    return { id, title, sub, covers, songs };
  };
  const shuffle = (a, rnd) => { const r = a.slice(); for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; };
  const dedupe = (list) => { const seen = new Set(); return list.filter((s) => { const k = keyOf(s.artist, s.title); if (seen.has(k)) return false; seen.add(k); return true; }); };
  const subOf = (main, songs) => {
    const names = [];
    for (const s of songs) { const n = String(s.artist).split(/,| featuring | feat\.? | & /i)[0].trim(); if (n && norm(n) !== norm(main) && !names.includes(n)) names.push(n); if (names.length === 2) break; }
    return [main, ...names].filter(Boolean).join(', ') + ' and more';
  };

  // Sum up the listening history per main artist
  const byA = new Map();
  for (const s of seeds.slice(0, 200)) {
    const pa = primaryOf(s.artist);
    if (!pa || !artistStat.has(pa)) continue;
    const g = byA.get(pa) || { pa, w: 0, seeds: [] };
    g.w += Number(s.w) || 1;
    if (g.seeds.length < 6) g.seeds.push({ artist: s.artist, title: s.title });
    byA.set(pa, g);
  }
  const top = [...byA.values()].sort((a, b) => b.w - a.w);
  const out = [];

  if (top.length) {
    const all = top.slice(0, 40).flatMap((g) => g.seeds);
    // 1) Your mix
    const daily = recommend({ seeds: all, limit: 30, perArtist: 2 }, seededRand(day + 'daily')).results;
    if (daily.length >= 10) out.push(mk('daily', 'Your Mix', subOf(artistStat.get(top[0].pa).name, daily), daily));
    // 2) Artist mixes: their best-known songs + similar songs
    for (const g of top.slice(0, 3)) {
      const st = artistStat.get(g.pa);
      const rnd = seededRand(day + 'a' + g.pa);
      const own = (byArtist.get(g.pa) || []).filter((x) => x.hit).sort((a, b) => a.i - b.i).slice(0, 12).map(pub);
      const rec = recommend({ seeds: g.seeds, limit: 26, perArtist: 2 }, rnd).results;
      const ownS = shuffle(own, rnd).slice(0, 9), recS = rec.slice();
      const merged = [];
      while ((ownS.length || recS.length) && merged.length < 40) { if (ownS.length) merged.push(ownS.shift()); for (let k = 0; k < 2 && recS.length; k++) merged.push(recS.shift()); }
      const songs = dedupe(merged).slice(0, 30);
      if (songs.length >= 10) out.push(mk('a-' + g.pa.replace(/\s+/g, '-'), st.name + ' Mix', subOf(st.name, songs), songs));
    }
    // 3) Style mixes (the two most frequent styles, German ones separately)
    const fw = new Map();
    for (const g of top) {
      const f = (artistFam.get(g.pa) || [])[0];
      if (!f) continue;
      const key = f[0] + (artistDe.get(g.pa) ? '|de' : '');
      const e = fw.get(key) || { w: 0, seeds: [] };
      e.w += g.w; e.seeds.push(...g.seeds.slice(0, 3));
      fw.set(key, e);
    }
    const totalW = [...fw.values()].reduce((a, b) => a + b.w, 0) || 1;
    for (const [key, e] of [...fw].sort((a, b) => b[1].w - a[1].w).slice(0, 2)) {
      if (e.w / totalW < 0.15) continue;
      const [f, de] = key.split('|');
      const name = de ? (f === 'hiphop' ? 'German Rap' : f === 'pop' ? 'German Pop' : 'German ' + FAM_NAME[f]) : FAM_NAME[f];
      const songs = recommend({ seeds: e.seeds.slice(0, 40), limit: 30, perArtist: 2 }, seededRand(day + key)).results;
      if (songs.length >= 10) out.push(mk('g-' + key.replace('|', '-'), name + ' Mix', subOf(artistStat.get((top.find((g) => ((artistFam.get(g.pa) || [[]])[0] || [])[0] === f && !!artistDe.get(g.pa) === !!de) || top[0]).pa).name, songs), songs));
    }
    // 4) Throwback: older hits in your own style
    const pool = recommend({ seeds: all, limit: 500, perArtist: 4 }, seededRand(day + 'tb')).results;
    const rt = seededRand(day + 'tb2');
    let tb = dedupe(shuffle(pool.filter((s) => s.year && s.year <= 2012), rt)).slice(0, 30);
    if (tb.length < 12) tb = dedupe(shuffle(pool.filter((s) => s.year && s.year <= 2016), rt)).slice(0, 30);
    if (tb.length >= 12) out.push(mk('throwback', 'Throwback Mix', subOf(artistStat.get(top[0].pa).name, tb), tb));
  }

  // 5) Chart mixes (always): well-known, newer songs – international and German
  const chart = (id, title, de) => {
    const rnd = seededRand(day + id);
    const pool = [];
    for (const [pa, st] of artistStat) { if (st.hits < 12 || !!artistDe.get(pa) !== de) continue; for (const it of (byArtist.get(pa) || []).slice(0, 8)) if (it.hit && it.year >= 2019) pool.push(it); }
    const picked = [];
    const per = new Map();
    for (const it of shuffle(pool, rnd)) { if ((per.get(it.pa) || 0) >= 2) continue; per.set(it.pa, (per.get(it.pa) || 0) + 1); picked.push(pub(it)); if (picked.length >= 30) break; }
    if (picked.length >= 10) out.push(mk(id, title, 'Well-known songs of recent years', dedupe(picked)));
  };
  chart('hits-de', 'Top Hits Germany', true);
  chart('hits-us', 'Top Hits International', false);

  // "Because you listen to …": artists similar to the most played one
  let because = null;
  if (top.length) { const p = artistProfile(artistStat.get(top[0].pa).name); if (p.related.length) because = { artist: p.name, related: p.related }; }
  return { mixes: out, because };
}

const info = () => { const c = load(); return { count: c.items.length, built: c.built, extraUpdated: c.extra.updated, extraCount: c.extra.count }; };

// ------------------------------------------------------------------ Albums, style name, cover (for search and recap)
function searchAlbums(q, limit = 8) {
  const { albums, artistStat } = load();
  const nq = norm(q);
  const toks = nq.split(' ').filter(Boolean);
  if (!toks.length) return [];
  const hits = [];
  for (const a of albums.values()) {
    if (a.count < 3 || !toks.every((t) => a.hay.includes(t))) continue;
    let sc = Math.log(a.count + 1) * 2;
    if (a.na === nq) sc += 100; else if (a.na.startsWith(nq)) sc += 50; else if (toks.every((t) => a.na.includes(t))) sc += 20;
    if (a.pa === nq) sc += 30;
    hits.push([sc + (a.year || 0) / 1e4, a]);
  }
  hits.sort((x, y) => y[0] - x[0]);
  return hits.slice(0, limit).map(([, a]) => ({ artist: (artistStat.get(a.pa) || {}).name || a.pa, album: a.album, cover: a.cover, year: a.year, count: a.count }));
}

const FAM_LABEL = { hiphop: 'Hip-Hop', rnb: 'R&B', latin: 'Latin', country: 'Country', metal: 'Metal', rock: 'Rock', dance: 'Dance', pop: 'Pop', soundtrack: 'Film music' };
function artistFamilyOf(name) {
  const { artistFam, artistDe } = load();
  const pa = norm(name);
  const f = (artistFam.get(pa) || [])[0];
  if (!f) return null;
  const de = !!artistDe.get(pa);
  const label = de ? (f[0] === 'hiphop' ? 'German rap' : f[0] === 'pop' ? 'German pop' : 'German ' + FAM_LABEL[f[0]]) : FAM_LABEL[f[0]];
  return { fam: f[0], de, label };
}
function coverOf(artist, title) {
  const it = load().byKey.get(keyOf(artist, title));
  return it ? it.cover : '';
}

// ------------------------------------------------------------------ Browse (categories)
const BROWSE = [
  ['hits-de', 'Charts Germany', '#e8115b', (it) => it.de && it.year >= 2021],
  ['hits-us', 'Charts International', '#1e3264', (it) => !it.de && it.year >= 2021],
  ['neu', 'New releases', '#8d67ab', (it) => it.year >= new Date().getFullYear() - 1],
  ['deutschrap', 'German rap', '#e13300', (it) => it.fam === 'hiphop' && it.de],
  ['hiphop', 'Hip-Hop', '#bc5900', (it) => it.fam === 'hiphop' && !it.de],
  ['pop', 'Pop', '#148a08', (it) => it.fam === 'pop' && !it.de],
  ['deutschpop', 'German pop', '#477d95', (it) => it.fam === 'pop' && it.de && !/schlager/i.test(it.genre)],
  ['schlager', 'Schlager & party', '#af2896', (it) => it.de && (/schlager/i.test(it.genre) || it.fam === 'dance')],
  ['rnb', 'R&B', '#dc148c', (it) => it.fam === 'rnb'],
  ['rock', 'Rock', '#e91429', (it) => it.fam === 'rock' || it.fam === 'metal'],
  ['dance', 'Dance & electronic', '#7358ff', (it) => it.fam === 'dance' && !it.de],
  ['country', 'Country', '#a56752', (it) => it.fam === 'country'],
  ['latin', 'Latin', '#e1118c', (it) => it.fam === 'latin'],
  ['y2010', '2010s', '#503750', (it) => it.year >= 2010 && it.year <= 2019],
  ['y2000', '2000s', '#0d73ec', (it) => it.year >= 2000 && it.year <= 2009],
  ['y1990', '90s', '#608108', (it) => it.year >= 1990 && it.year <= 1999],
  ['y1980', '80s', '#ba5d07', (it) => it.year >= 1980 && it.year <= 1989],
  ['y1970', '70s', '#8c1932', (it) => it.year >= 1970 && it.year <= 1979],
];

function browseList(id, day) {
  const def = BROWSE.find((b) => b[0] === id);
  if (!def) return null;
  const { items } = load();
  const rnd = seededRand(day + 'browse' + id);
  const pool = items.filter((it) => it.hit && def[3](it));
  // random, but well-known artists (many fans) and songs with a cover are preferred; at most 3 per artist
  let artistsLib = null;
  try { artistsLib = require('./artists'); } catch { /* without fan counts */ }
  const fans = new Map();
  const fansOf = (pa) => {
    if (!fans.has(pa)) { let n = 0; try { const i = artistsLib && artistsLib.peek(pa); n = (i && i.fans) || 0; } catch { n = 0; } fans.set(pa, n); }
    return fans.get(pa);
  };
  const mixed = pool.map((it) => [rnd() * 1.2 + (it.cover ? 0.4 : 0) + Math.min(2.5, Math.log10(fansOf(it.pa) + 10) / 3), it]).sort((a, b) => b[0] - a[0]).map((x) => x[1]);
  const per = new Map();
  const out = [];
  for (const it of mixed) {
    if ((per.get(it.pa) || 0) >= 3) continue;
    per.set(it.pa, (per.get(it.pa) || 0) + 1);
    out.push(pub(it));
    if (out.length >= 50) break;
  }
  return { id, title: def[1], color: def[2], total: pool.length, songs: out };
}

function browse(id = null, day = new Date().toISOString().slice(0, 10)) {
  if (id) return browseList(id, day);
  const cats = [];
  for (const [cid] of BROWSE) {
    const c = browseList(cid, day);
    if (c && c.songs.length >= 10) cats.push({ id: c.id, title: c.title, color: c.color, cover: (c.songs.find((x) => x.cover) || {}).cover || '' });
  }
  return { categories: cats };
}
const reset = () => { cache = null; };

module.exports = { search, searchAlbums, recommend, suggest, artistProfile, album, mixes, browse, artistFamilyOf, coverOf, setExtraFile, info, reset, norm, keyOf, family };
