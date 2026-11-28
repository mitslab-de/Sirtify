// Browse categories (tiles) and search history. A small file of its own, so search and the browse page can share them.

import { api } from './api.js';
import { pref, setPref } from './store.js';
import { esc } from './util.js';
import { tMsg } from './i18n.js';

const today = () => new Date().toISOString().slice(0, 10);
let cache = null; // { day, data }

export const cachedBrowse = () => (cache && cache.day === today() ? cache.data : null);

export async function loadBrowse() {
  if (cachedBrowse()) return cache.data;
  const data = await api('/api/browse');
  cache = { day: today(), data };
  return data;
}

export function tilesHtml(cats) {
  if (!cats || !cats.length) return '';
  return `<div class="btiles">${cats.map((c) => `<a class="btile" href="#/browse/${encodeURIComponent(c.id)}" style="background:${esc(c.color)}"><span class="bt-t">${esc(tMsg(c.title))}</span>${c.cover ? `<span class="bt-c" style="background-image:url(&quot;${esc(c.cover)}&quot;)"></span>` : ''}</a>`).join('')}</div>`;
}

// ---- Search history (only on this device)
export const queryHistory = () => { const h = pref('qhist', []); return Array.isArray(h) ? h : []; };
export function rememberQuery(q) {
  q = String(q || '').trim();
  if (q.length < 2 || /(spotify|youtu)/i.test(q)) return;
  const h = queryHistory().filter((x) => x.toLowerCase() !== q.toLowerCase());
  h.unshift(q);
  setPref('qhist', h.slice(0, 10));
}
export function forgetQuery(q) { setPref('qhist', queryHistory().filter((x) => x !== q)); }
export function forgetAllQueries() { setPref('qhist', []); }
