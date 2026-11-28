#!/usr/bin/env node
'use strict';
// Builds catalog/artists.json: photo address (only the hash) and fan count per artist from the public Deezer API.
// Only artists with at least 3 songs in the catalog. Usage:  node tools/build-artists.js   (about 5 minutes, needs internet)
// Among artists with the same name, the one with the most fans wins. Progress is saved continuously.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'catalog', 'artists.json');
const cat = require(path.join(ROOT, 'lib', 'catalog.js'));
const norm = cat.norm;

process.env.CATALOG_FILE = process.env.CATALOG_FILE || path.join(ROOT, 'catalog', 'catalog.json');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hashOf = (u) => { const m = /\/artist\/([0-9a-f]{32})\//.exec(u || ''); return m ? m[1] : null; };

(async () => {
  const raw = JSON.parse(fs.readFileSync(process.env.CATALOG_FILE, 'utf8'));
  const stat = new Map(); // norm → { name, n, solo:Map }
  for (const t of raw.tracks) {
    const first = String(t[0]).split(/,| featuring | feat\.? | & /i)[0].trim();
    const k = norm(first);
    if (!k) continue;
    const s = stat.get(k) || { n: 0, names: new Map(), fb: first };
    s.n++;
    if (norm(t[0]) === k) s.names.set(t[0], (s.names.get(t[0]) || 0) + 1);
    stat.set(k, s);
  }
  const list = [...stat].filter(([, s]) => s.n >= 3).sort((a, b) => b[1].n - a[1].n);
  const out = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : { v: 1, artists: {} };
  out.artists ||= {};
  let done = 0, found = 0;
  for (const [k, s] of list) {
    done++;
    if (k in out.artists) { if (out.artists[k]) found++; continue; }
    const name = [...s.names].sort((x, y) => y[1] - x[1])[0] ? [...s.names].sort((x, y) => y[1] - x[1])[0][0] : s.fb;
    try {
      const r = await fetch('https://api.deezer.com/search/artist?q=' + encodeURIComponent(name) + '&limit=10', { headers: { 'user-agent': 'Sirtify/1.0 (music player; artist photos)' } });
      if (r.status === 429) { await sleep(8000); done--; list.push([k, s]); continue; }
      const j = await r.json();
      const best = (j.data || []).filter((x) => norm(x.name) === k).sort((a, b) => (b.nb_fan || 0) - (a.nb_fan || 0))[0];
      const h = best && hashOf(best.picture_big || best.picture_medium);
      out.artists[k] = best && h ? [best.name, h, best.nb_fan || 0] : null;
      if (out.artists[k]) found++;
    } catch (e) { console.log('Error for', name, e.message); await sleep(3000); }
    if (done % 25 === 0) { fs.writeFileSync(OUT, JSON.stringify(out)); console.log(`[${done}/${list.length}] found: ${found}`); }
    await sleep(220);
  }
  fs.writeFileSync(OUT, JSON.stringify(out));
  console.log(`Done: ${found} of ${list.length} artists with a photo → ${OUT} (${(fs.statSync(OUT).size / 1024).toFixed(0)} KB)`);
})();
