// Artist photos (from Deezer, via the server): fetched once per name, then from memory.

import { api } from './api.js';
import { norm } from './util.js';

const cache = new Map();   // norm(name) → { img, fans } | null (= no photo found)
const pending = new Set();
const subs = new Set();

export const onImgs = (fn) => { subs.add(fn); return () => subs.delete(fn); };
export const artistInfo = (name) => cache.get(norm(name));
export const artistImg = (name) => { const v = cache.get(norm(name)); return v && v.img ? v.img : ''; };
export const sizeImg = (url, size) => (url ? url.replace('/500x500-', `/${size}x${size}-`) : '');

export function seedImgs(map) {
  for (const [n, v] of Object.entries(map || {})) if (v !== undefined) cache.set(norm(n), v);
}

export async function loadImgs(names) {
  const need = [...new Set(names)].filter((n) => n && !cache.has(norm(n)) && !pending.has(norm(n)));
  if (!need.length) return 0;
  need.forEach((n) => pending.add(norm(n)));
  let got = 0;
  for (let i = 0; i < need.length; i += 25) {
    const part = need.slice(i, i + 25);
    try {
      const r = await api('/api/artists?names=' + encodeURIComponent(part.join('|')));
      got += Object.keys(r.items || {}).length;
      seedImgs(r.items);
    } catch { /* continue without a photo */ }
    part.forEach((n) => pending.delete(norm(n)));
    subs.forEach((f) => { try { f(); } catch { /* doesn't matter */ } });
  }
  return got;
}
