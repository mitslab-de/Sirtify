// Mixes "for you": the server builds them from your listening history (/api/mixes); here the seed songs are collected and the result
// kept in memory. They are only fetched again when the most played artists or the day change (mixes change daily).

import { api } from './api.js';
import { S, getTrack, libTracks } from './store.js';

let cache = null;   // { sig, data }
let loading = null; // { sig, p }

function seeds() {
  const w = new Map();
  const add = (id, x) => w.set(id, (w.get(id) || 0) + x);
  S.data.recent.forEach((id, i) => add(id, 4 * (1 - i / 40) + 1)); // recently played counts most
  S.data.liked.forEach((id) => add(id, 2));
  for (const t of libTracks()) add(t.id, 1);
  const list = [];
  const per = new Map();
  for (const [id, x] of [...w].sort((a, b) => b[1] - a[1])) {
    const t = getTrack(id);
    if (!t || !t.artist) continue;
    const pa = String(t.artist).split(',')[0].trim().toLowerCase();
    if ((per.get(pa) || 0) >= 3) continue;
    per.set(pa, (per.get(pa) || 0) + 1);
    list.push({ artist: t.artist, title: t.title, w: Math.round(x * 10) / 10 });
    if (list.length >= 90) break;
  }
  return list;
}

function signature(list) {
  const sum = new Map();
  for (const s of list) { const k = String(s.artist).split(',')[0].trim().toLowerCase(); sum.set(k, (sum.get(k) || 0) + s.w); }
  const top = [...sum].sort((a, b) => b[1] - a[1]).slice(0, 4).map((x) => x[0]);
  return new Date().toISOString().slice(0, 10) + '|' + top.join('~');
}

export const cachedMixes = () => (cache ? cache.data : null);
export const mixKey = (d) => (d ? d.mixes.map((m) => m.id).join(',') + '|' + (d.because ? d.because.artist : '') : '');

export async function loadMixes() {
  const list = seeds();
  const sig = signature(list);
  if (cache && cache.sig === sig) return cache.data;
  if (loading && loading.sig === sig) return loading.p;
  const p = api('/api/mixes', { method: 'POST', body: { seeds: list } })
    .then((data) => { cache = { sig, data }; return data; })
    .finally(() => { loading = null; });
  loading = { sig, p };
  return p;
}
