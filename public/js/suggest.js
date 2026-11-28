// Suggestion box below the search field: text suggestions, artists with a photo, songs.
// ↑/↓ select, Enter opens the search page or the selected entry, Esc closes.

import { api } from './api.js';
import { S, getTrack, libTracks, isLiked, isFollowing, toggleFollow, keysOf } from './store.js';
import { $, esc, I, norm, debounce } from './util.js';
import { cov, fillCovers, covAuto } from './ui.js';
import { artistImg, loadImgs, onImgs, seedImgs } from './artistimg.js';
import { rememberQuery } from './browsedata.js';
import { t as tr } from './i18n.js';

const st = { q: '', data: null, items: [], active: -1, open: false };
let go = (h) => { location.hash = h; };
export const setGo = (fn) => { go = fn; };

const boldPrefix = (text, typed) => {
  const t = String(text);
  return t.toLowerCase().startsWith(typed.toLowerCase()) ? `<b>${esc(t.slice(0, typed.length))}</b>${esc(t.slice(typed.length))}` : esc(t);
};

function libraryHits(q) {
  const toks = norm(q).split(' ').filter(Boolean);
  if (!toks.length) return [];
  return libTracks().filter((t) => { const h = norm(`${t.title} ${t.artist} ${t.album}`); return toks.every((x) => h.includes(x)); }).slice(0, 2);
}

function build() {
  const q = st.q.trim();
  const d = st.data || { queries: [], artists: [], songs: [] };
  const items = [{ t: 'query', q }];
  for (const x of d.queries) items.push({ t: 'query', q: x });
  const art = d.artists[0];
  if (art) items.push({ t: 'artist', name: art.name });
  const seen = new Set();
  const songs = [];
  for (const t of libraryHits(q)) { songs.push({ lib: t, artist: t.artist, title: t.title, cover: t.cover, album: t.album }); seen.add(keysOf(t)[0]); }
  for (const s of d.songs) { if (songs.length >= 5) break; songs.push(s); }
  songs.slice(0, 5).forEach((s) => items.push({ t: 'song', s }));
  st.items = items;
}

const likedKey = (it) => it.s.lib ? isLiked(it.s.lib.id) : (() => { const k = norm(String(it.s.artist).split(',')[0]) + '|' + norm(it.s.title); return S.data.liked.some((id) => { const t = getTrack(id); return t && norm(String(t.artist).split(',')[0]) + '|' + norm(t.title) === k; }); })();

function paint() {
  const el = $('#sug');
  if (!el) return;
  if (!st.open || !st.q.trim()) { el.hidden = true; return; }
  build();
  const typed = st.q.trim();
  const rows = st.items.map((it, i) => {
    const a = i === st.active ? ' active' : '';
    if (it.t === 'query') return `<div class="sg-row${a}" data-i="${i}" data-act="sug-go"><span class="sg-ico">${I.search}</span><span class="sg-q">${boldPrefix(it.q, typed)}</span></div>`;
    if (it.t === 'artist') {
      const img = artistImg(it.name);
      return `<div class="sg-row${a}" data-i="${i}" data-act="sug-go"><div class="cov s48 round" style="${img ? `background-image:url(&quot;${esc(img)}&quot;)` : ''}">${img ? '' : esc((it.name[0] || '?').toUpperCase())}</div>
        <div class="sg-t"><div class="nm ellip">${esc(it.name)} <span class="vcheck">${I.verified}</span></div><div class="sub">${tr('Artist')}</div></div>
        <button class="sg-follow ${isFollowing(it.name) ? 'on' : ''}" data-act="sug-follow" data-i="${i}">${tr(isFollowing(it.name) ? 'Following' : 'Follow')}</button></div>`;
    }
    const s = it.s;
    const liked = likedKey(it);
    return `<div class="sg-row${a}" data-i="${i}" data-act="sug-go">${covAuto(s.cover, 's48', s.artist, s.title)}
      <div class="sg-t"><div class="nm ellip">${esc(s.title)}</div><div class="sub ellip">Song • ${esc(String(s.artist).split(',').join(', '))}</div></div>
      <button class="sg-plus ${liked ? 'on' : ''}" data-act="sug-like" data-i="${i}" aria-label="${tr(liked ? 'Remove from Liked Songs' : 'Add to Liked Songs')}" title="${tr(liked ? 'Remove from Liked Songs' : 'Add to Liked Songs')}">${liked ? I.checkc : I.plusc}</button></div>`;
  }).join('');
  el.innerHTML = `<div class="sg-keys"><span class="kbd">↑</span><span class="kbd">↓</span><span>${tr('Navigate')}</span><span class="grow"></span><span class="kbd">${tr('Enter')}</span><span>${tr('Search')}</span></div>${rows}`;
  el.hidden = false;
  fillCovers(el);
}

async function load() {
  const q = st.q.trim();
  if (!q) { st.data = null; paint(); return; }
  try {
    const d = await api('/api/catalog/suggest?q=' + encodeURIComponent(q));
    if (st.q.trim() !== q) return;
    st.data = d;
    d.artists.forEach((a) => { if (a.img) seedImgs({ [a.name]: { img: a.img, fans: 0 } }); });
    st.active = -1;
    paint();
    loadImgs(d.artists.map((a) => a.name));
  } catch { /* suggestions are only an extra */ }
}
const loadSoon = debounce(load, 120);

export function closeSuggest() { st.open = false; st.active = -1; paint(); }

function activate(i, how = 'go') {
  const it = st.items[i];
  if (!it) return;
  if (how === 'follow' && it.t === 'artist') { toggleFollow(it.name); paint(); return; }
  if (how === 'like' && it.t === 'song') { document.dispatchEvent(new CustomEvent('sirtify:sug-like', { detail: it.s })); setTimeout(paint, 80); return; }
  closeSuggest();
  if (it.t === 'query') { rememberQuery(it.q); go('#/search?q=' + encodeURIComponent(it.q)); }
  else if (it.t === 'artist') { $('#topq').value = ''; go('#/artist/' + encodeURIComponent(it.name)); }
  else document.dispatchEvent(new CustomEvent('sirtify:sug-play', { detail: it.s }));
}

export function initSuggest() {
  const inp = $('#topq');
  const el = $('#sug');
  if (!inp || !el) return;
  inp.addEventListener('input', () => { st.q = inp.value; st.open = true; st.active = -1; $('#ts-clear').hidden = !inp.value; if (!inp.value.trim()) { st.data = null; paint(); } else { paint(); loadSoon(); } });
  inp.addEventListener('focus', () => { if (inp.value.trim()) { st.q = inp.value; st.open = true; paint(); loadSoon(); } });
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!st.open) return;
      e.preventDefault();
      const n = st.items.length;
      if (!n) return;
      st.active = e.key === 'ArrowDown' ? (st.active + 1) % n : (st.active - 1 + n) % n;
      paint();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (st.active >= 0) activate(st.active);
      else if (inp.value.trim()) { closeSuggest(); rememberQuery(inp.value.trim()); go('#/search?q=' + encodeURIComponent(inp.value.trim())); }
    } else if (e.key === 'Escape') {
      if (st.open) closeSuggest(); else { inp.value = ''; $('#ts-clear').hidden = true; inp.blur(); }
    }
  });
  // clicks inside the box: the input field keeps the focus
  el.addEventListener('mousedown', (e) => e.preventDefault());
  el.addEventListener('mousemove', (e) => {
    const row = e.target.closest('.sg-row');
    if (!row) return;
    const i = +row.dataset.i;
    if (i !== st.active) { st.active = i; el.querySelectorAll('.sg-row').forEach((r) => r.classList.toggle('active', +r.dataset.i === i)); }
  });
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const row = b.closest('.sg-row');
    const i = +(b.dataset.i != null ? b.dataset.i : row && row.dataset.i);
    e.stopPropagation();
    if (b.dataset.act === 'sug-follow') activate(i, 'follow');
    else if (b.dataset.act === 'sug-like') activate(i, 'like');
    else activate(i);
  }, true);
  $('#ts-clear').addEventListener('click', () => { inp.value = ''; $('#ts-clear').hidden = true; st.q = ''; st.data = null; paint(); inp.focus(); });
  document.addEventListener('mousedown', (e) => { if (st.open && !e.target.closest('.tsw')) closeSuggest(); });
  window.addEventListener('blur', () => closeSuggest());
  window.addEventListener('hashchange', () => closeSuggest());
  onImgs(() => { if (st.open) paint(); });
}
