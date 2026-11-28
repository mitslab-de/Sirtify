// Song page #/song/<id>: large cover, title, the full lyrics (scrolling along while the song plays) and more by the artist.

import { api } from './api.js';
import { getTrack, isLiked, toggleLike } from './store.js';
import { P, onPlayer, playContext, toggle, seek } from './player.js';
import { loadLyrics } from './lyrics.js';
import { lineHtml, createFx, lineAt, songTime, glideScroll } from './lyricfx.js';
import { esc, I, fmtTime } from './util.js';
import { cov, covAuto, fillCovers, artistLinks } from './ui.js';
import { catRow } from './views.js';
import { showMenu, trackItems } from './ctxmenu.js';
import { radioForTrack } from './actions.js';
import { t as tr } from './i18n.js';

const offsetOf = (t) => (t && Number.isFinite(t.lyricsOffset) ? t.lyricsOffset : 0);
const sigOf = (t) => [t.title, t.artist, t.album, t.cover, t.duration].join('|');

function lyricsHtml(res) {
  if (!res) return `<div class="sp-msg">${tr('Looking for lyrics …')}</div>`;
  if (res.state === 'error') return `<div class="sp-msg">${esc(res.error || tr('The lyrics service isn\'t reachable.'))} <button class="btn sm" data-sp-retry>${tr('Try again')}</button></div>`;
  if (res.state === 'none') return `<div class="sp-msg">${tr('I couldn\'t find lyrics for this song.')}</div>`;
  const d = res.data;
  if (d.synced && d.synced.length) {
    return d.synced.map((l, i) => (l.text ? `<p class="ln" data-i="${i}">${lineHtml(l.text)}</p>` : `<p class="ln gap" data-i="${i}">•••</p>`)).join('');
  }
  if (d.plain) return `<div class="sp-msg" style="margin-bottom:12px">${tr('This song only has lyrics without timing – they won\'t scroll along.')}</div><div class="sp-plain">${esc(d.plain)}</div>`;
  if (d.instrumental) return `<div class="sp-msg">${tr('Instrumental – nothing to sing along to here.')}</div>`;
  return `<div class="sp-msg">${tr('I couldn\'t find lyrics for this song.')}</div>`;
}

export function song(args) {
  const id = decodeURIComponent(args[0] || '');
  const t = getTrack(id);
  if (!t) return { html: () => `<div class="empty"><div class="big">${I.note}</div><h3>${tr('Song not found')}</h3><a class="btn" href="#/library">${tr('Go to library')}</a></div>` };

  const fs = t.title.length <= 12 ? 96 : t.title.length <= 20 ? 72 : t.title.length <= 32 ? 54 : 40;
  const first = String(t.artist || '').split(/,\s*/)[0];
  const albumLink = t.album
    ? `<a href="${t.lib === false ? `#/calbum?artist=${encodeURIComponent(first)}&album=${encodeURIComponent(t.album)}` : '#/album/' + encodeURIComponent(t.album)}">${esc(t.album)}</a>` : '';
  const playingNow = () => P.cur === id && (P.state === 'playing' || P.state === 'loading');

  const view = {
    hero: t.cover || null,
    html: () => `<div id="song-page" data-sig="${esc(sigOf(t))}">
      <div class="hero">${covAuto(t.cover, '', t.artist, t.title)}<div class="meta"><div class="kind">Song</div><h1 style="--fs:${fs}px">${esc(t.title)}</h1>
        <div class="stats"><b>${artistLinks(t.artist)}</b><span class="rest">${albumLink ? ' • ' + albumLink : ''}${t.year ? ' • ' + t.year : ''}${t.duration ? ' • ' + fmtTime(t.duration) : ''}</span></div></div></div>
      <div class="actions">
        <button class="fab" id="sp-fab" aria-label="${tr('Play')}">${playingNow() ? I.pause : I.play}</button>
        <button class="icon-btn like-btn ${isLiked(id) ? 'on' : ''}" id="sp-like" aria-label="${tr('Like')}" style="width:44px;height:44px">${isLiked(id) ? I.heartFill : I.heart}</button>
        <button class="icon-btn" id="sp-radio" aria-label="${tr('Song radio')}" title="${tr('Song radio: endless similar songs')}" style="width:44px;height:44px">${I.radio}</button>
        <button class="icon-btn" id="sp-menu" aria-label="${tr('More')}" title="${tr('More')}" style="width:44px;height:44px">${I.more}</button>
      </div>
      <section class="shelf"><h2>${tr('Lyrics')}</h2><div id="sp-lyr" class="sp-lyr">${lyricsHtml(null)}</div></section>
      <div id="sp-more"></div>
    </div>`,

    mount: (el) => {
      const page = el.querySelector('#song-page');
      if (!page) return;
      const box = page.querySelector('#sp-lyr');
      const fab = page.querySelector('#sp-fab');
      let lines = [];
      let active = -2;
      let hold = 0;
      const fx = createFx(() => (lines.length && P.cur === id ? { box, tick: () => highlight(false) } : null));
      fillCovers(page);

      const visible = (n) => {
        const vr = el.getBoundingClientRect(), r = n.getBoundingClientRect();
        return r.bottom > vr.top && r.top < vr.bottom;
      };
      const highlight = (scroll) => {
        const cur = P.cur === id;
        const els = box.querySelectorAll('.ln');
        if (!lines.length || !cur) {
          if (active !== -2 || box.classList.contains('live')) { box.classList.remove('live'); els.forEach((e) => e.classList.remove('on', 'past')); active = -2; }
          return;
        }
        const idx = lineAt(lines, songTime(), offsetOf(getTrack(id)));
        if (idx === active && !scroll && box.classList.contains('live')) return;
        const prev = els[active];
        const follow = scroll || (Date.now() > hold && !!prev && visible(prev));
        box.classList.add('live');
        els.forEach((e, i) => { e.classList.toggle('on', i === idx); e.classList.toggle('past', i < idx); });
        active = idx;
        const n = idx >= 0 ? els[idx] : null;
        if (n && follow) glideScroll(n);
      };
      const syncFab = () => { fab.innerHTML = playingNow() ? I.pause : I.play; };

      const showLyrics = (res) => {
        if (!box.isConnected) return;
        box.innerHTML = lyricsHtml(res);
        const synced = res.state === 'ok' && res.data.synced && res.data.synced.length;
        lines = synced ? res.data.synced : [];
        active = -2;
        highlight(false);
        fx.kick();
      };
      const fetchLyrics = (force) => { box.innerHTML = lyricsHtml(null); loadLyrics(getTrack(id) || t, force).then(showLyrics); };
      fetchLyrics(false);

      fab.addEventListener('click', () => { if (P.cur === id) toggle(); else playContext([id], id); });
      page.querySelector('#sp-like').addEventListener('click', () => toggleLike(id));
      page.querySelector('#sp-radio').addEventListener('click', () => radioForTrack(id));
      page.querySelector('#sp-menu').addEventListener('click', (e) => { const r = e.currentTarget.getBoundingClientRect(); showMenu(r.left, r.bottom + 4, trackItems({ id })); });
      box.addEventListener('click', (e) => {
        if (e.target.closest('[data-sp-retry]')) { fetchLyrics(true); return; }
        const ln = e.target.closest('.ln[data-i]');
        const l = ln && lines[+ln.dataset.i];
        if (!l || ln.classList.contains('gap')) return;
        hold = 0;
        if (P.cur === id) { seek(Math.max(0, l.t + offsetOf(getTrack(id)))); highlight(true); fx.kick(); } else playContext([id], id);
      });
      const pause = () => { hold = Date.now() + 4000; };
      page.addEventListener('wheel', pause, { passive: true });
      page.addEventListener('touchmove', pause, { passive: true });

      const off = onPlayer((kind) => {
        if (!box.isConnected) { off(); return; }
        if (kind === 'time') { highlight(false); fx.kick(); }
        else if (kind === 'state') { syncFab(); fx.kick(); }
        else if (kind === 'track') { active = -2; syncFab(); highlight(false); fx.kick(); }
      });

      // more by the artist
      (async () => {
        try {
          const prof = await api('/api/artist?name=' + encodeURIComponent(first));
          const more = (prof.songs || []).filter((s) => String(s.title).toLowerCase() !== t.title.toLowerCase()).slice(0, 5);
          const host = page.querySelector('#sp-more');
          if (!more.length || !host || !host.isConnected) return;
          window.__catResults = () => more;
          host.innerHTML = `<section class="shelf"><div class="shelfhead"><h2>${tr('Popular by {name}', { name: esc(first) })}</h2><a href="#/artist/${encodeURIComponent(first)}">${tr('Go to artist')}</a></div>${more.map(catRow).join('')}</section>`;
          fillCovers(host);
        } catch { /* continue without the extra */ }
      })();
    },

    // called on a NEW instance on every data change → work only through the DOM
    update: (el) => {
      const page = el.querySelector('#song-page');
      if (!page) return;
      const cur = getTrack(id);
      if (!cur) return;
      if (page.dataset.sig !== sigOf(cur)) { el.innerHTML = view.html(); view.mount(el); return; }
      const like = page.querySelector('#sp-like');
      if (like) { like.classList.toggle('on', isLiked(id)); like.innerHTML = isLiked(id) ? I.heartFill : I.heart; }
    },
  };
  return view;
}
