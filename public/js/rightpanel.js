// Right side panel "now playing" (computer): large cover, title, lyrics preview, next songs.
// Only shown when a song is loaded and the view is turned on (icon in the player bar).

import { P, onPlayer, currentTrack } from './player.js';
import { getTrack, isLiked, onChange, pref, setPref } from './store.js';
import { $, esc, I } from './util.js';
import { artistLinks, bg } from './ui.js';
import { loadLyrics } from './lyrics.js';
import { lineAt, songTime } from './lyricfx.js';
import { t as tr } from './i18n.js';

const wide = () => matchMedia('(min-width: 1180px)').matches; // below this there's no room for the third column
export const rightOpen = () => wide() && pref('right', true) && !!P.cur;

let shownId = null;   // song whose panel is currently shown
let lines = [];       // time-synced lyrics lines (or empty)
let plain = [];       // lyrics without timing (first lines)
let activeIdx = -2;

export function applyRightClass() { document.body.classList.toggle('has-right', rightOpen()); }

export function toggleRight() {
  setPref('right', !pref('right', true));
  paintRightPanel(true);
  document.dispatchEvent(new CustomEvent('sirtify:right'));
}

const offsetOf = (t) => (t && Number.isFinite(t.lyricsOffset) ? t.lyricsOffset : 0);

// lyrics preview: current line bright, the lines before/after dimmed
function paintLyricsPreview(force = false) {
  const box = $('#rp-lyr');
  const card = $('#rp-lyrcard');
  if (!box || !card) return;
  if (!lines.length) return;
  const t = getTrack(shownId);
  const idx = lineAt(lines, songTime(), offsetOf(t));
  if (idx === activeIdx && !force) return;
  activeIdx = idx;
  const from = Math.max(0, Math.min(idx, lines.length - 4));
  const pick = lines.slice(from, from + 4).map((l, k) => ({ l, i: from + k })).filter((x) => x.l.text);
  box.innerHTML = pick.map(({ l, i }) => `<div class="l ${i === idx ? 'on' : ''}">${esc(l.text)}</div>`).join('') || '<div class="l">…</div>';
  // fade in line changes softly (not on the first draw)
  if (!force) { box.classList.remove('swap'); void box.offsetWidth; box.classList.add('swap'); }
}

export function paintRightPanel(full = false) {
  applyRightClass();
  const el = $('#right');
  if (!el) return;
  if (!rightOpen()) { el.innerHTML = ''; shownId = null; return; }
  const t = currentTrack();
  if (!t) return;
  if (!full && shownId === t.id && el.firstChild) { paintNext(); return; }
  shownId = t.id;
  lines = []; plain = []; activeIdx = -2;
  const yt = t.src && t.src.type === 'yt';
  el.innerHTML = `<div class="rp-head"><span>${P.radio ? 'Radio · ' + esc(P.radio.label) : tr('Now playing')}</span><button class="icon-btn" data-act="right-toggle" aria-label="${tr('Close')}" title="${tr('Close')}">${I.close}</button></div>
    <div class="rp-scroll">
      <div class="rp-cover" style="${t.cover ? bg(t.cover) : ''}">${t.cover ? '' : I.note}</div>
      ${yt ? `<button class="rp-pill" data-act="toggle-video">${tr('Switch to video')}</button>` : ''}
      <div class="rp-titlerow"><div style="min-width:0;flex:1"><div class="rp-t"><a class="songlink" href="#/song/${encodeURIComponent(t.id)}">${esc(t.title)}</a></div><div class="rp-a">${artistLinks(t.artist)}</div></div>
        <button class="icon-btn like-btn ${isLiked(t.id) ? 'on' : ''}" data-act="like-cur" aria-label="${tr('Like')}">${isLiked(t.id) ? I.heartFill : I.heart}</button></div>
      <div class="rp-card rp-lyrics" id="rp-lyrcard" data-act="lyrics-bar" hidden><div class="rp-card-h">${tr('Lyrics preview')}</div><div id="rp-lyr"></div></div>
      <div class="rp-card" id="rp-next"></div>
    </div>`;
  paintNext();
  const my = t.id;
  loadLyrics(t).then((res) => {
    if (shownId !== my) return;
    const card = $('#rp-lyrcard');
    if (!card || res.state !== 'ok') return;
    const d = res.data;
    if (d.synced && d.synced.length) {
      lines = d.synced;
      card.hidden = false;
      paintLyricsPreview(true);
    } else if (d.plain) {
      plain = d.plain.split('\n').filter(Boolean).slice(0, 4);
      card.hidden = false;
      $('#rp-lyr').innerHTML = plain.map((x) => `<div class="l on">${esc(x)}</div>`).join('');
    }
  });
}

function paintNext() {
  const box = $('#rp-next');
  if (!box) return;
  const ids = P.ids.slice(P.i + 1, P.i + 4);
  if (!ids.length) { box.hidden = true; return; }
  box.hidden = false;
  box.innerHTML = `<div class="rp-card-h" style="display:flex;justify-content:space-between;align-items:baseline">${tr('Next up')}<a href="#" data-act="queue" style="font-size:13px;color:var(--sub);font-weight:700">${tr('Open queue')}</a></div>` +
    ids.map((id, k) => {
      const x = getTrack(id);
      if (!x) return '';
      const bgc = x.cover ? bg(x.cover) : '';
      return `<div class="rp-nrow" data-act="rp-jump" data-i="${P.i + 1 + k}"><div class="cov s40" style="${bgc}">${x.cover ? '' : I.note}</div><div style="min-width:0"><div class="rp-nt ellip">${esc(x.title)}</div><div class="rp-na ellip">${esc(x.artist)}</div></div></div>`;
    }).join('');
}

export function initRightPanel() {
  onPlayer((kind) => {
    if (kind === 'track') paintRightPanel();
    else if (kind === 'time') { if (shownId && rightOpen()) paintLyricsPreview(); }
    else if (kind === 'queue') paintNext();
  });
  onChange(() => {
    const t = currentTrack();
    if (!t || !rightOpen()) return;
    const liked = isLiked(t.id);
    document.querySelectorAll('#right .like-btn').forEach((b) => { b.classList.toggle('on', liked); b.innerHTML = liked ? I.heartFill : I.heart; });
  });
  window.addEventListener('resize', () => applyRightClass());
  paintRightPanel();
}
