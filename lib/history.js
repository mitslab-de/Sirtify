'use strict';
// Listening history: every play that was actually heard (at least 30 s) is stored as one line in data/history.jsonl
// { t: start time (ms), a: artist, ti: title, al: album, s: seconds heard }. This is used for the recap
// (stats: time, top songs/artists, style, time of day) and the history list. Stays entirely on this computer.

const fs = require('fs');
const path = require('path');

const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
const primary = (a) => String(a || '').split(/,| featuring | feat\.? | & /i)[0].trim();

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const WD_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function create(dataDir) {
  const file = path.join(dataDir, 'history.jsonl');
  let cache = null; // { size, mtime, events }

  function load() {
    let st;
    try { st = fs.statSync(file); } catch { return []; }
    if (cache && cache.size === st.size && cache.mtime === st.mtimeMs) return cache.events;
    const events = [];
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      if (!line) continue;
      try { const e = JSON.parse(line); if (e && e.t && e.a != null && e.ti) events.push(e); } catch { /* skip a broken line */ }
    }
    cache = { size: st.size, mtime: st.mtimeMs, events };
    return events;
  }

  // Store one play. Returns false if it's invalid or a duplicate.
  function add(raw, now = Date.now()) {
    const s = Math.round(Number(raw && raw.s));
    const a = String((raw && raw.a) || '').trim().slice(0, 200);
    const ti = String((raw && raw.ti) || '').trim().slice(0, 200);
    if (!ti || !(s >= 1 && s <= 4 * 3600)) return false;
    let t = Number(raw.t);
    if (!(t > now - 8 * 86400000 && t < now + 3600000)) t = now - s * 1000;
    const e = { t: Math.round(t), a, ti, al: String(raw.al || '').slice(0, 200), s };
    const events = load();
    const last = events[events.length - 1];
    if (last && last.t === e.t && last.a === e.a && last.ti === e.ti) return false; // sent twice
    fs.appendFileSync(file, JSON.stringify(e) + '\n');
    events.push(e); // keep the cache up to date
    try { const st = fs.statSync(file); cache = { size: st.size, mtime: st.mtimeMs, events }; } catch { cache = null; }
    return true;
  }

  // Delete the whole history
  function clear() {
    try { fs.rmSync(file, { force: true }); } catch { /* ignore */ }
    cache = null;
  }

  function recent(limit = 200, before = Infinity) {
    const ev = load();
    const out = [];
    for (let i = ev.length - 1; i >= 0 && out.length < limit; i--) if (ev[i].t < before) out.push(ev[i]);
    return out;
  }

  const startOf = (range, now) => ({ week: now - 7 * 86400000, month: now - 30 * 86400000, year: now - 365 * 86400000 }[range] || 0);

  // catalog: { artistFamilyOf(name) → { fam, de } | null, cover(artist, title) → url }
  function stats(range = 'week', catalog = null, now = Date.now()) {
    const all = load();
    const from = startOf(range, now);
    const ev = all.filter((e) => e.t >= from);
    const out = { range, plays: ev.length, seconds: 0, songs: 0, artists: 0, newArtists: 0, topSongs: [], topArtists: [], styles: [], hours: Array(24).fill(0), weekdays: Array(7).fill(0), series: [], best: null, empty: ev.length === 0 };
    if (!ev.length) return out;

    const songs = new Map(), arts = new Map();
    const firstSeen = new Map();
    for (const e of all) { const k = norm(primary(e.a)); if (!firstSeen.has(k)) firstSeen.set(k, e.t); }
    const famSec = new Map();
    for (const e of ev) {
      out.seconds += e.s;
      const sk = norm(primary(e.a)) + '|' + norm(e.ti);
      const so = songs.get(sk) || { artist: e.a, title: e.ti, album: e.al || '', plays: 0, seconds: 0 };
      so.plays++; so.seconds += e.s; if (e.al && !so.album) so.album = e.al;
      songs.set(sk, so);
      const ak = norm(primary(e.a));
      const ao = arts.get(ak) || { name: primary(e.a) || e.a, plays: 0, seconds: 0, spell: new Map() };
      ao.plays++; ao.seconds += e.s;
      const sp = primary(e.a); ao.spell.set(sp, (ao.spell.get(sp) || 0) + 1);
      arts.set(ak, ao);
      const d = new Date(e.t);
      out.hours[d.getHours()] += e.s;
      out.weekdays[(d.getDay() + 6) % 7] += e.s;
      if (catalog && catalog.artistFamilyOf) {
        const f = catalog.artistFamilyOf(primary(e.a));
        if (f) { const key = f.label; famSec.set(key, (famSec.get(key) || 0) + e.s); }
      }
    }
    out.songs = songs.size;
    out.artists = arts.size;
    for (const [k] of arts) if (firstSeen.get(k) >= from) out.newArtists++;
    out.topSongs = [...songs.values()].sort((a, b) => b.plays - a.plays || b.seconds - a.seconds).slice(0, 10)
      .map((s) => ({ ...s, cover: (catalog && catalog.cover && catalog.cover(s.artist, s.title)) || '' }));
    out.topArtists = [...arts.values()].sort((a, b) => b.plays - a.plays || b.seconds - a.seconds).slice(0, 10)
      .map((a) => ({ name: [...a.spell].sort((x, y) => y[1] - x[1])[0][0], plays: a.plays, seconds: a.seconds }));
    const famTot = [...famSec.values()].reduce((x, y) => x + y, 0);
    out.styles = famTot ? [...famSec].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([label, sec]) => ({ label, pct: Math.round((sec / famTot) * 100) })) : [];

    // time series for the chart
    const day = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    if (range === 'week' || range === 'month') {
      const n = range === 'week' ? 7 : 30;
      const today = day(new Date(now));
      const buckets = [];
      for (let i = n - 1; i >= 0; i--) { const t0 = today - i * 86400000; const dd = new Date(t0); buckets.push({ t0, label: range === 'week' ? WD_SHORT[(dd.getDay() + 6) % 7] : String(dd.getDate()), seconds: 0 }); }
      for (const e of ev) { const t0 = day(new Date(e.t)); const b = buckets.find((x) => x.t0 === t0); if (b) b.seconds += e.s; }
      out.series = buckets.map(({ label, seconds }) => ({ label, seconds }));
    } else {
      const first = new Date(ev.reduce((m, e) => Math.min(m, e.t), now));
      const months = [];
      const end = new Date(now);
      let y = first.getFullYear(), m = first.getMonth();
      if (range === 'year') { y = end.getFullYear(); m = end.getMonth() - 11; while (m < 0) { m += 12; y--; } }
      while (y < end.getFullYear() || (y === end.getFullYear() && m <= end.getMonth())) { months.push({ y, m, label: MONTHS[m], seconds: 0 }); m++; if (m > 11) { m = 0; y++; } }
      const use = months.slice(-24);
      for (const e of ev) { const d = new Date(e.t); const b = use.find((x) => x.y === d.getFullYear() && x.m === d.getMonth()); if (b) b.seconds += e.s; }
      out.series = use.map(({ label, seconds }) => ({ label, seconds }));
    }
    const wi = out.weekdays.indexOf(Math.max(...out.weekdays));
    const hi = out.hours.indexOf(Math.max(...out.hours));
    out.best = { weekday: WEEKDAYS[wi], hour: hi };
    return out;
  }

  return { file, add, recent, stats, load, clear };
}

module.exports = { create };
