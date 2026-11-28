// Small helpers + icon set (all inline, no external dependencies).
import { t, locale } from './i18n.js';

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

export const esc = (s) =>
  String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-5);

export const clamp = (n, a, b) => Math.min(b, Math.max(a, n));

export function fmtTime(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

export function fmtLong(sec) {
  sec = Math.floor(sec || 0);
  const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
  if (h) return t('{h} hr {m} min', { h, m });
  return t('{m} min', { m: Math.max(1, m) });
}

// "2 weeks ago" style, anything older than about 5 weeks with a date
export function fmtAdded(ts) {
  if (!ts) return '';
  const s = (Date.now() - ts) / 1000;
  if (s < 3600) return t('{n} min ago', { n: Math.max(1, Math.round(s / 60)) });
  if (s < 86400) return t('{n} hr ago', { n: Math.round(s / 3600) });
  const d = s / 86400;
  if (d < 7) { const n = Math.max(1, Math.round(d)); return n === 1 ? t('1 day ago') : t('{n} days ago', { n }); }
  if (d < 35) { const n = Math.round(d / 7); return n === 1 ? t('1 week ago') : t('{n} weeks ago', { n }); }
  return new Date(ts).toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' });
}

export function fmtDate(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleDateString(locale(), { day: '2-digit', month: 'short', year: 'numeric' });
}

export const norm = (s) =>
  String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();

export function debounce(fn, ms) {
  let t;
  const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  d.flush = (...a) => { clearTimeout(t); fn(...a); };
  return d;
}

export function hashColor(str, l = 38) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return `hsl(${h % 360} 45% ${l}%)`;
}

export function shuffled(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function toast(msg, kind = '', ms = 3200) {
  const box = document.getElementById('toasts');
  if (!box) return;
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.textContent = msg;
  box.appendChild(el);
  while (box.children.length > 3) box.firstChild.remove();
  setTimeout(() => el.remove(), ms);
}

export function download(filename, text, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

const p = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
export const I = {
  play: p('M8 5.14v13.72a1 1 0 0 0 1.5.86l11.04-6.86a1 1 0 0 0 0-1.72L9.5 4.28A1 1 0 0 0 8 5.14z'),
  pause: p('M7 4h3.5a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zm6.5 0H17a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-3.5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z'),
  next: p('M16 5h2a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM5 6.1 13.4 12 5 17.9V6.1z'),
  prev: p('M8 5H6a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h2a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1zm11 1.1L10.6 12l8.4 5.9V6.1z'),
  shuffle: p('M17.6 3.6 22 8l-4.4 4.4-1.4-1.4L18.2 9H16c-1.4 0-2.1.5-3 1.7l-1.2 1.8-1.7-1.1 1.2-1.8C12.6 8 14 7 16 7h2.2l-2-2 1.4-1.4zM3 7h3.5c1.9 0 3.1.8 4.2 2.4l.9 1.4-1.7 1.1-.9-1.4C8.3 9.6 7.6 9 6.5 9H3V7zm0 8h3.5c1.1 0 1.8-.6 2.5-1.5l5-7.5C15 4.8 16.2 4 18 4v2c-1.1 0-1.8.6-2.4 1.5l-5 7.5C9.5 16.7 8.3 17 6.5 17H3v-2zm13.2 1H18l-2 2 1.4 1.4L22 16l-4.4-4.4L16.2 13l2 2H16c-1.4 0-2.2-.4-3.1-1.6l1.1-1.8c.7 1 1.2 1.4 2.2 1.4z'),
  repeat: p('M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z'),
  repeat1: p('M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4zm-4-6.5h-1.2L10.6 11v1.1l.9-.4V15H13v-4.5z'),
  heart: p('M16.5 3c-1.74 0-3.41.81-4.5 2.09C10.91 3.81 9.24 3 7.5 3 4.42 3 2 5.42 2 8.5c0 3.78 3.4 6.86 8.55 11.54L12 21.35l1.45-1.32C18.6 15.36 22 12.28 22 8.5 22 5.42 19.58 3 16.5 3zm-4.4 15.55-.1.1-.1-.1C7.14 14.24 4 11.39 4 8.5 4 6.5 5.5 5 7.5 5c1.54 0 3.04.99 3.57 2.36h1.87C13.46 5.99 14.96 5 16.5 5c2 0 3.5 1.5 3.5 3.5 0 2.89-3.14 5.74-7.9 10.05z'),
  heartFill: p('m12 21.35-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z'),
  home: p('M12.5 3.2a1 1 0 0 0-1 0L3 8.1a1 1 0 0 0-.5.9V20a1 1 0 0 0 1 1H9a1 1 0 0 0 1-1v-5h4v5a1 1 0 0 0 1 1h5.5a1 1 0 0 0 1-1V9a1 1 0 0 0-.5-.9l-8.5-4.9z'),
  search: p('M10.5 3a7.5 7.5 0 0 1 5.9 12.1l4.3 4.3-1.4 1.4-4.3-4.3A7.5 7.5 0 1 1 10.5 3zm0 2a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11z'),
  library: p('M4 4h2v16H4V4zm5 0h2v16H9V4zm4.6.4 1.9-.5 4.2 15.5-1.9.5-4.2-15.5z'),
  plus: p('M11 4h2v7h7v2h-7v7h-2v-7H4v-2h7V4z'),
  more: p('M5 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zm7 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zm7 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z'),
  queue: p('M3 5h12v2H3V5zm0 4h12v2H3V9zm0 4h8v2H3v-2zm13 0v3.3A3 3 0 1 0 18 19v-6h3v-2h-5z'),
  vol: p('M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1c2.9.9 5 3.5 5 6.7s-2.1 5.8-5 6.7v2.1c4-.9 7-4.5 7-8.8s-3-7.9-7-8.8z'),
  mute: p('M3 9v6h4l5 5V4L7 9H3zm13.6 3 2.7-2.7-1.4-1.4-2.7 2.7-2.7-2.7-1.4 1.4 2.7 2.7-2.7 2.7 1.4 1.4 2.7-2.7 2.7 2.7 1.4-1.4-2.7-2.7z'),
  close: p('m6.4 5 5.6 5.6L17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6l5.6-5.6L5 6.4 6.4 5z'),
  down: p('M5.7 8.3 12 14.6l6.3-6.3 1.4 1.4-7.7 7.7-7.7-7.7 1.4-1.4z'),
  left: p('m15.7 5.7-6.3 6.3 6.3 6.3-1.4 1.4L6.6 12l7.7-7.7 1.4 1.4z'),
  right: p('m8.3 5.7 6.3 6.3-6.3 6.3 1.4 1.4 7.7-7.7-7.7-7.7-1.4 1.4z'),
  video: p('M4 5h11a2 2 0 0 1 2 2v2.5l4-2.5v10l-4-2.5V17a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z'),
  settings: p('M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zm8.4 5.1-.1-.1a7.8 7.8 0 0 0 0-3l1.9-1.5-2-3.4-2.3.9a8 8 0 0 0-2.6-1.5L14.9 2h-4l-.4 2.5A8 8 0 0 0 7.9 6l-2.3-.9-2 3.4 1.9 1.5a7.8 7.8 0 0 0 0 3L3.6 14.5l2 3.4 2.3-.9c.8.7 1.6 1.2 2.6 1.5l.4 2.5h4l.4-2.5c1-.3 1.8-.8 2.6-1.5l2.3.9 2-3.4-1.8-1.4z'),
  import: p('M12 3v10.2l3.6-3.6L17 11l-6 6-6-6 1.4-1.4L11 13.2V3h1zM4 19h16v2H4v-2z'),
  trash: p('M9 3h6l1 2h4v2H4V5h4l1-2zM6 8h12l-1 13H7L6 8zm4 2v9h1.5v-9H10zm2.5 0v9H14v-9h-1.5z'),
  edit: p('M3 17.25V21h3.75L17.8 9.94l-3.75-3.75L3 17.25zM20.7 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z'),
  check: p('m9.5 16.6-4.1-4.1L4 13.9l5.5 5.5L20 8.9 18.6 7.5z'),
  note: p('M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z'),
  link: p('M10.6 13.4a1 1 0 0 1 0-1.4l3-3a3 3 0 1 1 4.2 4.2l-1.5 1.5-1.4-1.4 1.5-1.5a1 1 0 0 0-1.4-1.4l-3 3a1 1 0 0 1-1.4 0zm2.8-2.8a1 1 0 0 1 0 1.4l-3 3a3 3 0 1 1-4.2-4.2l1.5-1.5 1.4 1.4-1.5 1.5a1 1 0 0 0 1.4 1.4l3-3a1 1 0 0 1 1.4 0z'),
  refresh: p('M17.65 6.35A7.96 7.96 0 0 0 12 4a8 8 0 1 0 7.73 10h-2.08A6 6 0 1 1 12 6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z'),
  swap: p('M7 4 3 8l4 4V9h8V7H7V4zm10 8v3H9v2h8v3l4-4-4-4z'),
  upload: p('M11 16V7.8l-3.6 3.6L6 10l6-6 6 6-1.4 1.4L13 7.8V16h-2zM4 18h16v2H4v-2z'),
  user: p('M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zm0 2c-4 0-8 2-8 5v2h16v-2c0-3-4-5-8-5z'),
  palette: p('M12 3a9 9 0 0 0 0 18c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.3-.5-.7-.5-1.2 0-1 .9-1.8 1.8-1.8H17a5 5 0 0 0 5-5c0-4.4-4.5-7.7-10-7.7zM6.5 12a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm3-4a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm5 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm3 4a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3z'),
  spinner: p('M12 2a10 10 0 1 0 10 10h-2a8 8 0 1 1-8-8V2z'),
  external: p('M14 3h7v7h-2V6.4l-9.3 9.3-1.4-1.4L17.6 5H14V3zM5 5h6v2H5v12h12v-6h2v8H3V5h2z'),
  up: p('m12 7.7 7.7 7.7-1.4 1.4L12 10.5l-6.3 6.3-1.4-1.4L12 7.7z'),
  // lyrics = a hand-held microphone at an angle: round head, hollow handle getting narrower – as an outline
  lyrics: '<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="15.3" cy="8.7" r="5"/><path d="M14.87 13.69 6.67 19.45A1.5 1.5 0 0 1 4.55 17.33L10.32 9.14"/></g></svg>',
  radio: p('M3.24 6.15C2.51 6.43 2 7.17 2 8v12c0 1.1.89 2 2 2h16c1.11 0 2-.9 2-2V8c0-1.1-.89-2-2-2H8.3l8.26-3.34L15.88 1 3.24 6.15zM7 20c-1.66 0-3-1.34-3-3s1.34-3 3-3 3 1.34 3 3-1.34 3-3 3zm13-8h-2v-2h-2v2H4V8h16v4z'),
  clock: p('M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16zm.5-13H11v6l5.2 3.1.8-1.3-4.5-2.7V7z'),
  browse: p('M4 4h7v7H4V4zm9 0h7v7h-7V4zM4 13h7v7H4v-7zm9 0h7v7h-7v-7z'),
  nowview: p('M3 3h18a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zm1 2v14h9V5H4zm11 0v14h5V5h-5z'),
  list: p('M3 5h18v2H3V5zm0 6h18v2H3v-2zm0 6h18v2H3v-2z'),
  pin: p('M16 9V4h1V2H7v2h1v5l-2 3v2h5.2v7h1.6v-7H18v-2l-2-3z'),
  plusc: p('M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16zm1-13h-2v4H7v2h4v4h2v-4h4v-2h-4V7z'),
  checkc: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m10.6 16.6-3.9-3.9 1.4-1.4 2.5 2.5 5.3-5.3 1.4 1.4z" fill="#000"/></svg>',
  verified: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m10.6 16.6-3.9-3.9 1.4-1.4 2.5 2.5 5.3-5.3 1.4 1.4z" fill="#000"/></svg>',
  expand: p('M14 3h7v7h-2V6.4l-4.3 4.3-1.4-1.4L17.6 5H14V3zM3 14h2v3.6l4.3-4.3 1.4 1.4L6.4 19H10v2H3v-7z'),
  sleep: p('M12.3 3a9 9 0 1 0 8.7 11.4A7 7 0 0 1 12.3 3z'),
};

export const icon = (n) => I[n] || '';
