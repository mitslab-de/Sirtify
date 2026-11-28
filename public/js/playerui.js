// Player bar, full-screen view ("now playing"), queue, sleep timer.

import {
  P, onPlayer, currentTrack, toggle, next, prev, seek, setVolume, toggleMute, toggleShuffle,
  removeAt, jumpTo, setSleep,
} from './player.js';
import { getTrack, isLiked, toggleLike, onChange, pref, setPref } from './store.js';
import { $, $$, esc, fmtTime, I, clamp } from './util.js';
import { cov, artistLinks, openSheet, setCoverColor, bg, sourceBadge } from './ui.js';
import { chooseSourceSheet, trackMenu } from './actions.js';
import { paintLyrics, highlight, bindLyricsScroll } from './lyrics.js';
import { rightOpen } from './rightpanel.js';
import { songTime } from './lyricfx.js';
import { t as tr } from './i18n.js';

let npOpen = false;

const playIcon = () => (P.state === 'loading' ? I.spinner : P.state === 'playing' ? I.pause : I.play);

function ctrlsHtml(big = false) {
  return `<button class="icon-btn ${P.shuffle ? 'on' : ''}" data-act="shuffle" aria-label="${tr('Shuffle')}" title="${tr('Shuffle')}" aria-pressed="${P.shuffle}">${I.shuffle}</button>
    <button class="icon-btn" data-act="prev" aria-label="${tr('Previous')}" title="${tr('Previous')}">${I.prev}</button>
    <button class="play ${P.state === 'loading' ? 'loading' : ''}" data-act="toggle" aria-label="${tr('Play/Pause')}">${playIcon()}</button>
    <button class="icon-btn" data-act="next" aria-label="${tr('Next')}" title="${tr('Next')}">${I.next}</button>
    <button class="icon-btn ${P.repeat === 'all' ? 'on' : ''}" data-act="repeat-all" aria-label="${tr('Repeat playlist')}" aria-pressed="${P.repeat === 'all'}" title="${tr('Repeat playlist: when the list ends, it starts again from the top')}">${I.repeat}</button>
    <button class="icon-btn ${P.repeat === 'one' ? 'on' : ''}" data-act="repeat-one" aria-label="${tr('Repeat song')}" aria-pressed="${P.repeat === 'one'}" title="${tr('Repeat song: the current song plays over and over')}">${I.repeat1}</button>`;
}

// ------------------------------------------------------------------ Bar

function paintBar() {
  const t = currentTrack();
  document.body.classList.toggle('has-player', !!t);
  $('#player').hidden = !t;
  if (!t) return;
  $('#pl-left').innerHTML = `${cov(t.cover, 's56')}<div class="txt"><div class="nm ellip" data-act="np-open">${esc(t.title)}</div><div class="ar ellip">${artistLinks(t.artist)}</div></div>
    <button class="icon-btn like-btn ${isLiked(t.id) ? 'on' : ''}" data-act="like-cur" aria-label="${tr('Like')}">${isLiked(t.id) ? I.heartFill : I.heart}</button>`;
  $('#pl-left .cov').dataset.act = 'np-open';
  $('#ctrls').innerHTML = ctrlsHtml();
  paintRight();
  document.title = P.state === 'playing' ? `${t.title} • ${t.artist}` : 'Sirtify';
  paintTime();
}

function paintRight() {
  const vol = P.muted ? 0 : P.volume;
  $('#pl-right').innerHTML = `
    <button class="icon-btn ${document.body.classList.contains('show-video') ? 'on' : ''}" data-act="toggle-video" aria-label="${tr('Show video')}" title="${tr('Show video')}" ${P.kind === 'yt' ? '' : 'hidden'}>${I.video}</button>
    <button class="icon-btn" data-act="lyrics-bar" aria-label="${tr('Lyrics')}" title="${tr('Lyrics')}">${I.lyrics}</button>
    <button class="icon-btn" data-act="queue" aria-label="${tr('Queue')}" title="${tr('Queue')}">${I.queue}</button>
    <button class="icon-btn ${rightOpen() ? 'on' : ''}" data-act="right-toggle" aria-label="${tr('“Now playing” view')}" title="${tr('“Now playing” view')}">${I.nowview}</button>
    <button class="icon-btn" data-act="mute" aria-label="${tr('Mute')}" title="${tr('Mute')}">${vol === 0 ? I.mute : I.vol}</button>
    <div class="vslider" id="vol" role="slider" tabindex="0" aria-label="${tr('Volume')}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(vol * 100)}" style="--v:${vol}"><span class="vs-track"><i class="vs-fill"></i></span><b class="vs-thumb"></b><em class="vs-tip">${Math.round(vol * 100)}</em></div>
    <button class="icon-btn" data-act="np-open" aria-label="${tr('Full screen')}" title="${tr('Full screen')}">${I.up}</button>`;
  bindVolume();
  setVolUI(vol);
}

// ---- Volume slider: stepless and without rebuilding it while dragging (otherwise it loses the pointer mid-drag).
// Click/mouse wheel/arrow keys glide smoothly, dragging follows immediately.
function setVolUI(v) {
  const el = $('#vol');
  if (!el) return;
  el.style.setProperty('--v', String(v));
  // thumb and bubble via translateX: distance in pixels (width minus thumb)
  el.style.setProperty('--vx', (v * Math.max(0, el.clientWidth - 14)).toFixed(2) + 'px');
  el.setAttribute('aria-valuenow', String(Math.round(v * 100)));
  const tip = el.querySelector('.vs-tip');
  if (tip) tip.textContent = String(Math.round(v * 100));
  const mute = $('#pl-right [data-act="mute"]');
  if (mute) mute.innerHTML = v === 0 ? I.mute : I.vol;
}

function bindVolume() {
  const el = $('#vol');
  if (!el) return;
  const PAD = 7; // half a thumb: the slider ends inside, so the thumb doesn't stick out
  const fromX = (x) => { const r = el.getBoundingClientRect(); return clamp((x - r.left - PAD) / Math.max(1, r.width - PAD * 2), 0, 1); };
  const apply = (v) => { setVolume(v); setVolUI(v); };
  let down = null; // { id, x0, moved }
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    down = { id: e.pointerId, x0: e.clientX, moved: false };
    apply(fromX(e.clientX)); // click: glides to the position
    el.focus({ preventScroll: true });
  });
  el.addEventListener('pointermove', (e) => {
    if (!down) return;
    if (!down.moved && Math.abs(e.clientX - down.x0) > 2) { down.moved = true; el.classList.add('drag'); } // from now on without delay
    if (down.moved) apply(fromX(e.clientX));
  });
  const end = () => {
    if (!down) return;
    try { el.releasePointerCapture(down.id); } catch { /* already released */ }
    down = null;
    el.classList.remove('drag');
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('lostpointercapture', end);
  el.addEventListener('wheel', (e) => {
    e.preventDefault();
    const cur = P.muted ? 0 : P.volume;
    apply(clamp(cur - Math.sign(e.deltaY) * 0.04, 0, 1));
  }, { passive: false });
  el.addEventListener('keydown', (e) => {
    const cur = P.muted ? 0 : P.volume;
    const step = e.shiftKey ? 0.1 : 0.05;
    let v = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') v = cur + step;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') v = cur - step;
    else if (e.key === 'Home') v = 0;
    else if (e.key === 'End') v = 1;
    if (v == null) return;
    e.preventDefault();
    e.stopPropagation();
    apply(clamp(v, 0, 1));
  });
}

// ---- Progress bar (player bar + full screen): a custom bar instead of <input type=range>. It moves along in every frame
// (time directly from the player, songTime) instead of jumping every 250 ms. Fill (scaleX) and thumb (translateX) are moved by the
// graphics card without redrawing. Click jumps, dragging follows immediately, arrow keys ±5 s (with Shift ±15 s).
const BARS = [['#seek', '#tm-cur', '#tm-dur'], ['#np-seek', '#np-cur', '#np-dur']];

function barParts(el) {
  if (!el._sb) {
    const track = el.querySelector('.sb-track');
    el._sb = { track, fill: el.querySelector('.sb-fill'), thumb: el.querySelector('.sb-thumb'), w: track.clientWidth, f: -1 };
    if (window.ResizeObserver) new ResizeObserver(() => { el._sb.w = track.clientWidth; el._sb.f = -1; }).observe(track);
  }
  return el._sb;
}

function setBar(el, frac) {
  const b = barParts(el);
  const f = Math.round(clamp(frac, 0, 1) * 100000) / 100000;
  if (f === b.f) return;
  b.f = f;
  b.fill.style.transform = `scaleX(${f})`;
  b.thumb.style.transform = `translateX(${(f * b.w).toFixed(2)}px)`;
}

const setText = (el, txt) => { if (el && el._t !== txt) { el._t = txt; el.textContent = txt; } };

function paintTime() {
  const d = P.dur || 0;
  const now = d ? Math.min(d, Math.max(0, songTime())) : 0;
  const frac = d ? now / d : 0;
  for (const [s, c, du] of BARS) {
    const el = $(s);
    if (!el) continue;
    if (el._drag == null) {
      setBar(el, frac);
      setText($(c), fmtTime(now));
      const sec = String(Math.floor(now));
      if (el.getAttribute('aria-valuenow') !== sec) el.setAttribute('aria-valuenow', sec);
    }
    setText($(du), d ? fmtTime(d) : '0:00');
    const max = String(Math.round(d));
    if (el.getAttribute('aria-valuemax') !== max) el.setAttribute('aria-valuemax', max);
  }
}

// runs in every frame while the song is playing (like the lyrics); otherwise one frame after each change is enough.
let timeRaf = 0;
function tickTime() {
  timeRaf = 0;
  paintTime();
  if (P.state === 'playing' && !document.hidden) timeRaf = requestAnimationFrame(tickTime);
}
function kickTime() { if (!timeRaf) timeRaf = requestAnimationFrame(tickTime); }
document.addEventListener('visibilitychange', () => { if (!document.hidden) kickTime(); });

function bindSeek(sel, cur) {
  const el = $(sel);
  if (!el || el._bound) return;
  el._bound = true;
  const fromX = (x) => { const r = barParts(el).track.getBoundingClientRect(); return clamp((x - r.left) / Math.max(1, r.width), 0, 1); };
  const show = (f) => { el._drag = f; setBar(el, f); setText($(cur), fmtTime(f * (P.dur || 0))); };
  let down = null;
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !P.dur) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    down = e.pointerId;
    el.classList.add('drag');
    show(fromX(e.clientX));
  });
  el.addEventListener('pointermove', (e) => { if (down != null) show(fromX(e.clientX)); });
  const end = (commit) => {
    if (down == null) return;
    try { el.releasePointerCapture(down); } catch { /* already released */ }
    down = null;
    el.classList.remove('drag');
    const f = el._drag;
    el._drag = null;
    if (commit && f != null && P.dur) seek(f * P.dur);
    kickTime();
  };
  el.addEventListener('pointerup', () => end(true));
  el.addEventListener('pointercancel', () => end(false));
  el.addEventListener('lostpointercapture', () => end(true));
  el.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 15 : 5;
    let t = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') t = P.time + step;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') t = P.time - step;
    else if (e.key === 'Home') t = 0;
    else if (e.key === 'End') t = Math.max(0, (P.dur || 0) - 1);
    if (t == null || !P.dur) return;
    e.preventDefault();
    e.stopPropagation();
    seek(t);
    kickTime();
  });
}

// ------------------------------------------------------------------ Full screen

export function openNowPlaying() {
  if (!P.cur) return;
  const np = $('#np');
  np.classList.remove('closing');
  np.hidden = false;
  npOpen = true;
  document.body.style.overflow = 'hidden';
  paintNp();
}

export function closeNowPlaying() {
  const np = $('#np');
  if (np.hidden) return;
  npOpen = false;
  np.classList.add('closing');
  setTimeout(() => { if (!npOpen) { np.hidden = true; np.innerHTML = ''; } }, 300);
  document.body.style.overflow = '';
}

export const isNpOpen = () => npOpen;

function paintNp() {
  if (!npOpen) return;
  const t = currentTrack();
  if (!t) { closeNowPlaying(); return; }
  const np = $('#np');
  const src = !t.src ? tr('Looking for a source…') : t.src.type === 'local' ? tr('Your own file') : 'YouTube' + (t.auto ? ' · ' + tr('matched automatically') : '');
  np.innerHTML = `<div class="nphead">
      <button class="icon-btn" data-act="np-close" aria-label="${tr('Close')}">${I.down}</button>
      <div class="sub">${tr('Now playing')}</div>
      <button class="icon-btn" data-act="np-menu" aria-label="${tr('More')}">${I.more}</button></div>
    <div class="stage"><div class="cov art" style="${t.cover ? bg(t.cover) : ''}">${t.cover ? '' : I.note}</div><div class="lyr" id="lyr"></div></div>
    <div class="info">
      <div class="titlerow"><div style="flex:1;min-width:0"><h2 class="ellip">${esc(t.title)}</h2><div class="ar ellip">${artistLinks(t.artist)}</div></div>
        <button class="icon-btn like-btn ${isLiked(t.id) ? 'on' : ''}" data-act="like-cur" aria-label="${tr('Like')}" style="width:44px;height:44px">${isLiked(t.id) ? I.heartFill : I.heart}</button></div>
      <div class="seekrow"><span class="tm" id="np-cur">0:00</span><div class="sbar" id="np-seek" role="slider" tabindex="0" aria-label="${tr('Position')}" aria-valuemin="0" aria-valuemax="0" aria-valuenow="0"><span class="sb-track"><i class="sb-fill"></i></span><b class="sb-thumb"></b></div><span class="tm" id="np-dur">0:00</span></div>
      <div class="ctrls" id="np-ctrls">${ctrlsHtml(true)}</div>
      <div class="bottomrow">
        <button class="icon-btn ${pref('lyrics', false) ? 'on' : ''}" data-act="lyrics" aria-label="${tr('Lyrics')}" title="${tr('Lyrics')}" aria-pressed="${pref('lyrics', false)}">${I.lyrics}</button>
        <button class="icon-btn ${document.body.classList.contains('show-video') ? 'on' : ''}" data-act="toggle-video" aria-label="${tr('Show video')}" title="${tr('Show video')}" ${P.kind === 'yt' ? '' : 'style="visibility:hidden"'}>${I.video}</button>
        <button class="icon-btn ${P.sleepAt ? 'on' : ''}" data-act="sleep" aria-label="${tr('Sleep timer')}" title="${tr('Sleep timer')}">${I.sleep}</button>
        <button class="icon-btn" data-act="queue" aria-label="${tr('Queue')}" title="${tr('Queue')}">${I.queue}</button></div>
      <div class="srcline">${esc(src)}${sourceBadge(t).includes('data-check') ? ` · <a href="#" data-act="np-source">${tr('Check version')}</a>` : ''}</div>
    </div>`;
  bindSeek('#np-seek', '#np-cur');
  np.classList.toggle('show-lyrics', pref('lyrics', false));
  if (pref('lyrics', false)) { bindLyricsScroll(); paintLyrics(t); }
  paintTime();
}

// show/hide the lyrics in the full-screen player (icon in the player or in the bar)
export function toggleLyrics(forceOn = false) {
  const on = forceOn ? true : !pref('lyrics', false);
  setPref('lyrics', on);
  if (!npOpen) openNowPlaying(); else paintNp();
}

// ------------------------------------------------------------------ Queue

export function openQueue() {
  let off = () => {};
  const render = (el) => {
    const cur = P.ids[P.i];
    const row = (id, idx, isCur) => {
      const t = getTrack(id);
      if (!t) return '';
      return `<div class="optrow ${isCur ? 'sel' : ''}" data-jump="${idx}">${cov(t.cover, 's48')}<div class="txt"><div class="t ellip">${esc(t.title)}${P.auto.has(id) ? ` <span class="badge">${tr('Recommended')}</span>` : ''}</div><div class="s ellip">${esc(t.artist)}</div></div>
        ${isCur ? '' : `<button class="icon-btn" data-rm="${idx}" aria-label="${tr('Remove')}" title="${tr('Remove')}">${I.close}</button>`}</div>`;
    };
    const nextIds = P.ids.slice(P.i + 1);
    el.querySelector('.sh-body').innerHTML = !cur ? `<div class="empty">${tr('The queue is empty.')}</div>` : `
      <div class="lbl" style="margin:4px 0 6px">${tr('Now playing')}</div>${row(cur, P.i, true)}
      <div class="lbl" style="margin:14px 0 6px">${tr('Next up')} (${nextIds.length})</div>
      ${nextIds.slice(0, 200).map((id, k) => row(id, P.i + 1 + k, false)).join('') || `<div class="muted" style="padding:8px">${tr('Nothing else in the queue.')}</div>`}`;
  };
  openSheet({
    title: tr('Queue'),
    wide: true,
    onMount: (el) => {
      render(el);
      off = onPlayer((k) => { if (k === 'queue' || k === 'track') render(el); });
      el.addEventListener('click', (e) => {
        const rm = e.target.closest('[data-rm]');
        if (rm) { removeAt(+rm.dataset.rm); return; }
        const j = e.target.closest('[data-jump]');
        if (j) jumpTo(+j.dataset.jump);
      });
    },
    onClose: () => off(),
  });
}

export function openSleep() {
  const opts = [5, 15, 30, 45, 60, 90];
  const { el, close } = openSheet({
    title: tr('Sleep timer'),
    body: `<div class="menu">${opts.map((m) => `<button class="menuitem" data-min="${m}">${I.sleep}<span>${tr('Pause after {m} minutes', { m })}</span></button>`).join('')}
      ${P.sleepAt ? `<button class="menuitem danger" data-min="0">${I.close}<span>${tr('Turn off timer')}</span></button>` : ''}</div>`,
  });
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-min]');
    if (!b) return;
    setSleep(+b.dataset.min || null);
    close();
  });
}

export function toggleVideo() {
  const on = document.body.classList.toggle('show-video');
  setPref('video', on);
  paintRight();
  if (npOpen) paintNp();
}

export function currentTrackMenu() { if (P.cur) trackMenu(P.cur); }
export function currentSource() { if (P.cur) chooseSourceSheet(P.cur); }

// ------------------------------------------------------------------ Init

// after a language change: redraw the bar and the full-screen view
export function repaintPlayerUI() {
  if (currentTrack()) paintBar();
  if (npOpen) paintNp();
}

export function markPlaying() {
  $$('.row[data-id]').forEach((r) => r.classList.toggle('playing', r.dataset.id === P.cur));
}

export function initPlayerUI() {
  if (pref('video', false)) document.body.classList.add('show-video');
  bindSeek('#seek', '#tm-cur');
  document.addEventListener('sirtify:right', () => paintRight());
  let lastTrack = null;
  onPlayer((kind) => {
    if (kind === 'track') {
      paintBar();
      markPlaying();
      const t = currentTrack();
      if (t && t.id !== lastTrack) setCoverColor(t);
      lastTrack = t && t.id;
      if (npOpen) paintNp();
      kickTime();
    } else if (kind === 'state') {
      kickTime();
      $('#ctrls').innerHTML = ctrlsHtml();
      const t = currentTrack();
      if (t) document.title = P.state === 'playing' ? `${t.title} • ${t.artist}` : 'Sirtify';
      const nc = $('#np-ctrls');
      if (nc) { nc.innerHTML = ctrlsHtml(true); }
    } else if (kind === 'time') { kickTime(); if (npOpen && pref('lyrics', false)) highlight(P.time); }
    else if (kind === 'volume') setVolUI(P.muted ? 0 : P.volume);
    else if (kind === 'mode') {
      $('#ctrls').innerHTML = ctrlsHtml();
      const nc = $('#np-ctrls');
      if (nc) { nc.innerHTML = ctrlsHtml(true); }
    } else if (kind === 'sleep' && npOpen) paintNp();
  });
  // update the heart in the player when favorites change
  onChange(() => {
    const t = currentTrack();
    if (!t) return;
    const liked = isLiked(t.id);
    $$('.like-btn').forEach((b) => { b.classList.toggle('on', liked); b.innerHTML = liked ? I.heartFill : I.heart; });
  });
}

export { toggle, next, prev, toggleShuffle, toggleMute, toggleLike };
