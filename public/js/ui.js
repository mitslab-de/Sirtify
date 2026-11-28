import { api } from './api.js';
// UI building blocks: theme & background, dialogs (sheets), covers, song rows.

import { S, getTrack, isLiked, playlistCovers } from './store.js';
import { $, esc, fmtTime, fmtDate, fmtAdded, I, hashColor } from './util.js';
import { t as t_ } from './i18n.js';

// ------------------------------------------------------------------ Themes & background

export const THEMES = [
  { id: 'dark', name: 'Dark', bg: '#121212', fg: '#fff' },
  { id: 'amoled', name: 'AMOLED black', bg: '#000', fg: '#fff' },
  { id: 'midnight', name: 'Midnight', bg: '#0b1226', fg: '#dfe8ff' },
  { id: 'grape', name: 'Grape', bg: '#1a1028', fg: '#f0e3ff' },
  { id: 'light', name: 'Light', bg: '#f4f4f6', fg: '#121212' },
];

export const ACCENTS = ['#1ed760', '#1db6ff', '#a259ff', '#ff4d8d', '#ff9d2e', '#ffd23f', '#2ee6c8', '#ff5b4d'];

export const WALLPAPERS = [
  { id: 'aurora', name: 'Aurora', css: 'linear-gradient(135deg,#0f2027,#203a43,#2c5364)' },
  { id: 'sunset', name: 'Sunset', css: 'linear-gradient(135deg,#ff512f,#dd2476)' },
  { id: 'ocean', name: 'Ocean', css: 'linear-gradient(160deg,#00c6ff,#0072ff)' },
  { id: 'forest', name: 'Forest', css: 'linear-gradient(160deg,#134e5e,#71b280)' },
  { id: 'neon', name: 'Neon', css: 'linear-gradient(135deg,#12c2e9,#c471ed,#f64f59)' },
  { id: 'grape', name: 'Berry', css: 'linear-gradient(135deg,#41295a,#2f0743)' },
  { id: 'mesh', name: 'Mesh', css: 'radial-gradient(at 18% 22%,#ff6ec4 0,transparent 52%),radial-gradient(at 82% 12%,#7873f5 0,transparent 52%),radial-gradient(at 50% 92%,#1ed760 0,transparent 55%),#101018' },
  { id: 'dusk', name: 'Dusk', css: 'radial-gradient(circle at 30% 20%,#3a4a7a,#141e30 70%)' },
  { id: 'peach', name: 'Peach', css: 'linear-gradient(135deg,#ffecd2,#fcb69f)' },
  { id: 'sunny', name: 'Sunshine yellow', css: 'radial-gradient(at 15% 20%,#ffe066 0,transparent 50%),radial-gradient(at 85% 15%,#ffb703 0,transparent 50%),radial-gradient(at 70% 85%,#ffd60a 0,transparent 55%),radial-gradient(at 20% 85%,#fb8500 0,transparent 50%),#f4c430' },
  { id: 'carbon', name: 'Carbon', css: 'repeating-linear-gradient(45deg,#151515 0 6px,#1b1b1b 6px 12px)' },
];

const inkFor = (hex) => {
  const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex || '');
  if (!m) return '#000';
  const [r, g, b] = [1, 2, 3].map((i) => parseInt(m[i], 16));
  return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? '#000' : '#fff';
};

export function applyTheme() {
  const s = S.data.settings;
  const root = document.documentElement;
  root.dataset.theme = THEMES.some((t) => t.id === s.theme) ? s.theme : 'dark';
  root.style.setProperty('--accent', s.accent || '#1ed760');
  root.style.setProperty('--accent-ink', inkFor(s.accent));
  const w = s.wallpaper || { type: 'none' };
  const wall = $('#wall');
  const has = w.type && w.type !== 'none';
  document.body.classList.toggle('has-wall', has);
  document.body.classList.toggle('glass', s.glass !== false);
  document.body.classList.toggle('reduce-motion', !!s.reduceMotion);
  root.style.setProperty('--wall-blur', (w.blur || 0) + 'px');
  root.style.setProperty('--wall-dim', String(w.dim == null ? 0.35 : w.dim));
  wall.style.background = '';
  root.style.setProperty('--wall-img', 'none');
  if (w.type === 'gradient') {
    const p = WALLPAPERS.find((x) => x.id === w.value);
    wall.style.background = p ? p.css : '';
  } else if (w.type === 'color') {
    wall.style.background = w.value || '#222';
  } else if (w.type === 'image' && w.value) {
    root.style.setProperty('--wall-img', `url("${w.value.replace(/"/g, '%22')}")`);
  } else if (w.type === 'cover') {
    wall.style.background = 'linear-gradient(180deg, var(--cover) 0%, var(--bg-solid) 85%)';
  }
  const meta = document.querySelector('meta[name=theme-color]');
  if (meta) meta.content = getComputedStyle(document.body).getPropertyValue('--bg-solid').trim() || '#121212';
}

// fill of a normal slider (input type=range): the share as --p for the track
export function rangeFill(inp) {
  const min = +inp.min || 0, max = inp.max === '' ? 100 : +inp.max;
  inp.style.setProperty('--p', (max > min ? ((inp.value - min) / (max - min)) * 100 : 0) + '%');
}

// ------------------------------------------------------------------ Cover color

const colorCache = new Map();
export function extractColor(url) {
  if (!url) return Promise.resolve(null);
  if (colorCache.has(url)) return Promise.resolve(colorCache.get(url));
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = c.height = 16;
        const x = c.getContext('2d', { willReadFrequently: true });
        x.drawImage(img, 0, 0, 16, 16);
        const d = x.getImageData(0, 0, 16, 16).data;
        let r = 0, g = 0, b = 0, wsum = 0;
        for (let i = 0; i < d.length; i += 4) {
          const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
          const sat = mx ? (mx - mn) / mx : 0;
          const w = 0.15 + sat * sat * 3 + (mx > 30 ? 0.2 : 0);
          r += d[i] * w; g += d[i + 1] * w; b += d[i + 2] * w; wsum += w;
        }
        r /= wsum; g /= wsum; b /= wsum;
        // darken, so white text stays readable
        const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        const k = lum > 0.38 ? 0.38 / lum : 1;
        const col = `rgb(${Math.round(r * k)},${Math.round(g * k)},${Math.round(b * k)})`;
        colorCache.set(url, col);
        resolve(col);
      } catch { colorCache.set(url, null); resolve(null); }
    };
    img.onerror = () => { colorCache.set(url, null); resolve(null); };
    img.src = url;
  });
}

export async function setCoverColor(track) {
  let col = null;
  if (track && track.cover) col = await extractColor(track.cover);
  if (!col && track) col = hashColor(track.artist + track.title, 30);
  document.documentElement.style.setProperty('--cover', col || '#3a3a3a');
}

// ------------------------------------------------------------------ Covers / images

export const bg = (url) => `background-image:url(&quot;${esc(String(url).replace(/"/g, '%22'))}&quot;)`;

export function cov(urls, size = 's48', extra = '') {
  const list = Array.isArray(urls) ? urls.filter(Boolean) : urls ? [urls] : [];
  if (list.length >= 4) {
    return `<div class="cov mosaic ${size} ${extra}">${list.slice(0, 4).map((u) => `<i style="${bg(u)}"></i>`).join('')}</div>`;
  }
  if (list.length) return `<div class="cov ${size} ${extra}" style="${bg(list[0])}"></div>`;
  return `<div class="cov ${size} ${extra}">${I.note}</div>`;
}

export const plCover = (p, size = 's48', extra = '') => cov(playlistCovers(p), size, extra);

// ------------------------------------------------------------------ Dialogs

let sheetClose = null;

export function openSheet({ title = '', body = '', foot = '', wide = false, onMount, onClose } = {}) {
  closeSheet();
  const root = $('#sheet-root');
  const back = document.createElement('div');
  back.className = 'backdrop';
  back.innerHTML = `<div class="sheet ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <div class="sh-head"><h3>${esc(title)}</h3><button class="icon-btn" data-sheet-close aria-label="${t_('Close')}" title="${t_('Close')}">${I.close}</button></div>
    <div class="sh-body">${body}</div>${foot ? `<div class="sh-foot">${foot}</div>` : ''}</div>`;
  root.appendChild(back);
  const close = () => { back.remove(); if (sheetClose === close) sheetClose = null; if (onClose) onClose(); document.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
  back.querySelector('[data-sheet-close]').addEventListener('click', close);
  sheetClose = close;
  const el = back.querySelector('.sheet');
  if (onMount) onMount(el, close);
  return { el, close };
}

export function closeSheet() { if (sheetClose) sheetClose(); }

export function confirmDialog(message, { ok = 'OK', danger = false, title = t_('Are you sure?') } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const fin = (v) => { if (!done) { done = true; resolve(v); } };
    openSheet({
      title,
      body: `<p style="margin:4px 0 8px">${esc(message)}</p>`,
      foot: `<button class="btn" data-no>${t_('Cancel')}</button><button class="btn ${danger ? 'danger' : 'primary'}" data-yes>${esc(ok)}</button>`,
      onMount: (el, close) => {
        el.querySelector('[data-no]').onclick = () => { fin(false); close(); };
        el.querySelector('[data-yes]').onclick = () => { fin(true); close(); };
        el.querySelector('[data-yes]').focus();
      },
      onClose: () => fin(false),
    });
  });
}

export function promptDialog({ title, label = '', value = '', ok = t_('Save'), cancel = t_('Cancel'), multiline = false, placeholder = '' }) {
  return new Promise((resolve) => {
    let done = false;
    const fin = (v) => { if (!done) { done = true; resolve(v); } };
    openSheet({
      title,
      body: `<div class="field">${label ? `<label>${esc(label)}</label>` : ''}${multiline
        ? `<textarea style="min-height:90px;font-family:inherit" placeholder="${esc(placeholder)}">${esc(value)}</textarea>`
        : `<input type="text" value="${esc(value)}" placeholder="${esc(placeholder)}">`}</div>`,
      foot: `<button class="btn" data-no>${esc(cancel)}</button><button class="btn primary" data-yes>${esc(ok)}</button>`,
      onMount: (el, close) => {
        const inp = el.querySelector('input,textarea');
        const go = () => { fin(inp.value.trim()); close(); };
        el.querySelector('[data-no]').onclick = () => { fin(null); close(); };
        el.querySelector('[data-yes]').onclick = go;
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !multiline) go(); });
        inp.focus(); inp.select && inp.select();
      },
      onClose: () => fin(null),
    });
  });
}

// ------------------------------------------------------------------ Song rows

export const lists = {}; // ctx → current ID list (for "play from here")

export function artistLinks(artist) {
  if (!artist) return `<span class="muted">${t_('Unknown')}</span>`;
  return artist.split(/,\s*/).filter(Boolean)
    .map((a) => `<a href="#/artist/${encodeURIComponent(a)}" data-stop>${esc(a)}</a>`).join(', ');
}

export function sourceBadge(t) {
  if (!t.src) return t.noSource ? `<span class="badge warn" title="${t_('No source found')}">${t_('missing')}</span>` : `<span class="badge warn" title="${t_('Will be searched on YouTube the first time it plays')}">${t_('pending')}</span>`;
  if (t.src.type === 'local') return `<span class="badge loc" title="${t_('Your own file')}">${t_('File')}</span>`;
  if (t.auto && t.conf === false) return `<span class="badge warn" data-check title="${t_('Automatic match uncertain – ⋯ → Change source')}">${t_('check')}</span>`;
  return '';
}

// The four bars of the "now playing" indicator: start phase from the page clock, so the motion continues seamlessly
// after the row is redrawn (duration per bar as in app.css).
const EQ_DUR = [1.15, 0.9, 1.3, 1.0];
export function eqBars() {
  const t = performance.now() / 1000;
  return EQ_DUR.map((d) => `<i style="animation-delay:-${(t % d).toFixed(3)}s"></i>`).join('');
}

export function trackRow(t, i, { ctx, playlistId = null, drag = false, album = true } = {}) {
  const liked = isLiked(t.id);
  return `<div class="row" data-id="${t.id}" data-ctx="${esc(ctx)}" data-i="${i}" draggable="true" ${drag ? 'data-reorder="1"' : ''} ${playlistId ? `data-pl="${playlistId}"` : ''}>
    <div class="idx"><span class="n">${i + 1}</span><span class="eq">${eqBars()}</span><button class="rowplay" data-act="row-play" aria-label="${t_('Play')}">${I.play}</button></div>
    <div class="ti" data-act="row-play">${cov(t.cover, 's40')}<div style="min-width:0"><div class="nm"><span class="txt"><a class="songlink" href="#/song/${encodeURIComponent(t.id)}" data-stop draggable="false">${esc(t.title)}</a></span>${sourceBadge(t)}</div><div class="ar ellip">${artistLinks(t.artist)}</div></div></div>
    <div class="al ellip">${album && t.album ? `<a href="#/album/${encodeURIComponent(t.album)}" data-stop>${esc(t.album)}</a>` : ''}</div>
    <div class="da">${fmtAdded(t.added)}</div>
    <button class="icon-btn like ${liked ? 'on' : ''}" data-act="like" aria-label="${t_('Like')}">${liked ? I.heartFill : I.heart}</button>
    <div class="du">${t.duration ? fmtTime(t.duration) : ''}</div>
    <button class="icon-btn more" data-act="menu" aria-label="${t_('More')}">${I.more}</button>
  </div>`;
}

export const tableHead = (album = true) =>
  `<div class="thead"><div style="text-align:center">#</div><div>${t_('Title')}</div><div>${album ? t_('Album') : ''}</div><div class="da">${t_('Date added')}</div><div></div><div style="display:flex;justify-content:flex-end" title="${t_('Duration')}">${I.clock}</div><div></div></div>`;


// ------------------------------------------------------------------ Small menu at a button (create, account, sorting)
let popClose = null;
export function popover(anchor, items, { align = 'left' } = {}) {
  if (popClose) popClose();
  const el = document.createElement('div');
  el.className = 'popover';
  el.innerHTML = items.map((it, i) => `<button data-i="${i}" class="${it.on ? 'on' : ''}">${it.icon || ''}<span>${esc(it.label)}</span></button>`).join('');
  document.body.appendChild(el);
  const r = anchor.getBoundingClientRect();
  let left = align === 'right' ? r.right - el.offsetWidth : r.left;
  left = Math.max(8, Math.min(left, innerWidth - el.offsetWidth - 8));
  let top = r.bottom + 6;
  if (top + el.offsetHeight > innerHeight - 8) top = Math.max(8, r.top - el.offsetHeight - 6);
  el.style.left = left + 'px';
  el.style.top = top + 'px';
  const onDown = (e) => { if (!el.contains(e.target)) close(); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  function close() {
    el.remove();
    document.removeEventListener('mousedown', onDown, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('blur', close);
    popClose = null;
  }
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-i]');
    if (!b) return;
    const it = items[+b.dataset.i];
    close();
    if (it && it.run) it.run();
  });
  setTimeout(() => document.addEventListener('mousedown', onDown, true), 0);
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('blur', close);
  popClose = close;
  return close;
}


// Cover placeholder that fetches a cover from the server by itself (for catalog songs without an image)
export function covAuto(url, size, artist, title) {
  if (url) return cov(url, size);
  return `<div class="cov ${size}" data-ca="${esc(artist)}" data-ct="${esc(title)}">${I.note}</div>`;
}
export async function fillCovers(root) {
  if (!root) return;
  const els = [...root.querySelectorAll('.cov[data-ca]')].slice(0, 30);
  let i = 0;
  const worker = async () => {
    while (i < els.length) {
      const el = els[i++];
      const a = el.dataset.ca, t = el.dataset.ct;
      el.removeAttribute('data-ca');
      try {
        const r = await api('/api/cover?artist=' + encodeURIComponent(a) + '&title=' + encodeURIComponent(t));
        if (r.cover && el.isConnected) { el.style.backgroundImage = `url("${r.cover}")`; el.innerHTML = ''; }
      } catch { /* stays a placeholder */ }
    }
  };
  await Promise.all([worker(), worker()]);
}
