// Sing-along view: gets the lyrics from the server (/api/lyrics) and lights up the current line.

import { api } from './api.js';
import { P, seek } from './player.js';
import { getTrack } from './store.js';
import { $, esc } from './util.js';
import { lineHtml, createFx, lineAt, songTime, glideScroll } from './lyricfx.js';
import { t as tr } from './i18n.js';

const cache = new Map(); // trackId → Promise<{ state, data }>
let shownId = null;      // song whose lyrics are currently in the DOM
let lines = [];          // time-synced lines of the song shown
let activeIdx = -2;
let holdUntil = 0;       // after a swipe/scroll by the user, briefly don't scroll along automatically

const fx = createFx(() => { const box = $('#lyr'); return box && lines.length ? { box, tick: () => highlight() } : null; });

export function loadLyrics(t, force = false) {
  if (!force && cache.has(t.id)) return cache.get(t.id);
  const q = new URLSearchParams({ artist: t.artist || '', title: t.title || '', album: t.album || '', duration: t.duration || 0 });
  const p = api('/api/lyrics?' + q)
    .then((data) => ({ state: data && data.found ? 'ok' : 'none', data }))
    .catch((e) => { cache.delete(t.id); return { state: 'error', error: e.message }; });
  cache.set(t.id, p);
  return p;
}

const offsetOf = (t) => (t && Number.isFinite(t.lyricsOffset) ? t.lyricsOffset : 0);

function bodyHtml(res, t) {
  if (!res) return `<div class="lyr-msg">${tr('Looking for lyrics …')}</div>`;
  if (res.state === 'error') return `<div class="lyr-msg">${esc(res.error || tr('The lyrics service isn\'t reachable.'))}<br><a href="#" data-act="lyr-retry">${tr('Try again')}</a></div>`;
  if (res.state === 'none') return `<div class="lyr-msg">${tr('I couldn\'t find lyrics for this song.')}</div>`;
  const d = res.data;
  if (d.instrumental && !d.synced && !d.plain) return `<div class="lyr-msg">${tr('Instrumental – nothing to sing along to here.')}</div>`;
  if (d.synced) {
    return `<div class="lyr-lines">${d.synced.map((l, i) =>
      l.text ? `<p class="ln" data-act="lyr-seek" data-i="${i}">${lineHtml(l.text)}</p>` : `<p class="ln gap" data-i="${i}">•••</p>`).join('')}<div class="lyr-end"></div></div>`;
  }
  return `<div class="lyr-note">${tr('This song only has lyrics without timing – they won\'t scroll along.')}</div>
    <div class="lyr-plain">${esc(d.plain).replace(/\n/g, '<br>')}</div>`;
}

// Fills the lyrics box in the full-screen player (#lyr) for the current song.
export function paintLyrics(t) {
  const box = $('#lyr');
  if (!box || !t) return;
  shownId = t.id;
  lines = [];
  activeIdx = -2;
  box.innerHTML = bodyHtml(null, t);
  box.scrollTop = 0;
  loadLyrics(t).then((res) => {
    if (shownId !== t.id || !$('#lyr')) return; // a different song by now
    const fresh = getTrack(t.id) || t;
    $('#lyr').innerHTML = bodyHtml(res, fresh);
    lines = res.state === 'ok' && res.data.synced ? res.data.synced : [];
    activeIdx = -2;
    highlight(P.time, true);
  });
}

export function retryLyrics() {
  const t = getTrack(P.cur);
  if (!t) return;
  cache.delete(t.id);
  paintLyrics(t);
}

// Called on every time update of the player and – while the song is playing – in every frame.
// The time always comes directly from the player (songTime), not from the 250 ms tick.
export function highlight(_time, jump = false) {
  if (!lines.length) return;
  const box = $('#lyr');
  if (!box) return;
  fx.kick();
  const off = offsetOf(getTrack(shownId));
  const idx = lineAt(lines, songTime(), off);
  if (idx === activeIdx && !jump) return;
  const els = box.querySelectorAll('.ln');
  els.forEach((el, i) => {
    el.classList.toggle('on', i === idx);
    el.classList.toggle('past', i < idx);
  });
  activeIdx = idx;
  const el = idx >= 0 ? els[idx] : null;
  if (el && Date.now() > holdUntil) glideScroll(el, { instant: jump });
}

export function lyricsSeek(el) {
  const l = lines[+el.dataset.i];
  if (!l) return;
  holdUntil = 0;
  seek(Math.max(0, l.t + offsetOf(getTrack(shownId))));
}

// If the user scrolls, leave them 4 seconds to read in peace.
export function bindLyricsScroll() {
  const box = $('#lyr');
  if (!box || box.dataset.bound) return;
  box.dataset.bound = '1';
  const hold = () => { holdUntil = Date.now() + 4000; };
  box.addEventListener('wheel', hold, { passive: true });
  box.addEventListener('touchmove', hold, { passive: true });
}
