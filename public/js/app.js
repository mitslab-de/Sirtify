// Sirtify – start-up, navigation and event wiring.

import { api, upload } from './api.js';
import { lyricsSeek, retryLyrics } from './lyrics.js';
import {
  S, initStore, onChange, commit, getTrack, getPlaylist, libTracks, isLiked, toggleLike, addTracks,
  movePlaylistTrack, addToPlaylist, updatePlaylist, exportBackup, restoreBackup, flush, setPref, artistsIndex, albumsIndex, isFollowing, toggleFollow,
} from './store.js';
import {
  P, playContext, toggle, next, prev, seek, toggleShuffle, toggleMute, restore,
  initMediaSession, warmUp, enqueueNext, setAutoplay, jumpTo, setRepeat, setGapless,
} from './player.js';
import { bulk, resolveAll, unresolvedIds } from './resolver.js';
import { $, $$, esc, I, toast, download, debounce } from './util.js';
import {
  applyTheme, lists, plCover, cov, closeSheet, confirmDialog, bg, rangeFill,
} from './ui.js';
import * as V from './views.js';
import { diagView } from './diag.js';
import {
  trackMenu, addToPlaylistSheet, newPlaylistFlow, playlistMenu, matchFilesSheet, importGroups, importLocalFiles, go, setRerender, chooseSourceSheet, radioForArtist,
  completePlaylistSheet,
} from './actions.js';
import {
  initPlayerUI, openNowPlaying, closeNowPlaying, isNpOpen, openQueue, openSleep, toggleVideo, toggleLyrics, markPlaying,
} from './playerui.js';
import { fromText, parseImportFile, extractLinks } from './importers.js';
import { popover, extractColor } from './ui.js';
import { playIntro } from './intro.js';
import { initRightPanel, toggleRight } from './rightpanel.js';
import { initSuggest, setGo } from './suggest.js';
import { song as songView } from './songpage.js';
import { browse as browseView, historyView, statsView } from './discover.js';
import { forgetAllQueries } from './browsedata.js';
import { showMenu, trackItems, playlistItems, likedItems, artistItems, albumItems } from './ctxmenu.js';
import { loadImgs, onImgs, artistImg, sizeImg } from './artistimg.js';
import { hashColor as hashCol } from './util.js';
import { pref as getPref, DEFAULT_NAME, userName } from './store.js';
import { t as tr, plural, setLang, getLang, locale, translateStatic, tMsg } from './i18n.js';
import { repaintPlayerUI } from './playerui.js';
import { paintRightPanel } from './rightpanel.js';

// ------------------------------------------------------------------ Router

const routes = {
  '': V.home, home: V.home, search: V.search, library: V.library, playlist: V.playlist, liked: V.liked,
  artist: V.artist, album: V.album, calbum: V.calbum, song: songView, mix: V.mix, browse: browseView, history: historyView, stats: statsView, import: V.importView, settings: V.settings, diag: diagView, songs: () => V.library([], { tab: 'songs' }),
};

function parseHash() {
  const raw = (location.hash || '#/').slice(1);
  const [path, qs = ''] = raw.split('?');
  const parts = path.split('/').filter(Boolean);
  const query = Object.fromEntries(new URLSearchParams(qs));
  return { name: parts[0] || '', args: parts.slice(1), query, key: location.hash || '#/' };
}

let current = null;

// Page change: the new content fades in briefly and gently (slightly from below). Only opacity + transform – handled by the
// graphics card without redrawing the page in every frame.
// Web Animations API, so it runs independently of CSS rules; off when "reduce animations" is on.
function pageIn(view) {
  if (document.body.classList.contains('reduce-motion') || !view.animate) return;
  view.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'cubic-bezier(.2,.7,.2,1)' });
  for (const el of [...view.children].slice(0, 8)) {
    el.animate([{ transform: 'translateY(8px)', opacity: 0.6 }, { transform: 'none', opacity: 1 }], { duration: 300, easing: 'cubic-bezier(.16,1,.3,1)' });
  }
}

function render(kind = 'route') {
  const r = parseHash();
  document.body.classList.toggle('route-home', !r.name || r.name === 'home');
  const tq = $('#topq');
  if (tq && kind === 'route') tq.value = r.name === 'search' ? (r.query.q || '') : '';
  const view = $('#view');
  const fn = routes[r.name] || V.home;
  const v = fn(r.args, r.query);
  const routeKey = r.name + '/' + r.args.join('/');
  const sameRoute = current && current.key === routeKey;
  if (kind !== 'route' && kind !== 'force' && sameRoute && v.update) {
    v.update(view, kind);
    current.view = v;
    markPlaying();
    return;
  }
  const top = sameRoute ? view.scrollTop : 0;
  view.innerHTML = v.html();
  current = { key: routeKey, view: v };
  if (v.mount) v.mount(view);
  view.scrollTop = top;
  if (kind === 'route' && !sameRoute) pageIn(view);
  markPlaying();
  renderNav();
  if (!sameRoute) {
    const g = fn === V.playlist || fn === V.liked || fn === V.album || fn === songView || fn === V.mix;
    document.body.classList.toggle('hero-on', g);
    document.documentElement.style.setProperty('--hero', 'var(--cover, #333)');
    if (g && v.hero) extractColor(v.hero).then((col) => { if (col && current && current.key === routeKey) document.documentElement.style.setProperty('--hero', col); });
  }
}
setRerender(() => render('force'));

let imgTimer = 0;
// Song from a search suggestion: an existing library song or a new one (only in the data, not in the library)
const sugId = (s) => (s.lib ? s.lib.id : addTracks([{ title: s.title, artist: s.artist, album: s.album, duration: s.duration, cover: s.cover || null, lib: false }])[0]);

// State of the library sidebar on the left (computer)
const libState = { chip: getPref('libchip', 'playlists'), filter: '', search: false, sort: getPref('libsort', 'recent') };
const SORTS = { recent: 'Recents', alpha: 'Alphabetical', size: 'Number of songs' }; // shown via tr()

function sideItem({ href, active, drop = '', cover, title, sub, subIcon = '' }) {
  return `<a class="sideitem ${active ? 'active' : ''}" href="${href}" ${drop}>${cover}<div class="txt"><div class="t ellip">${esc(title)}</div><div class="s ellip">${subIcon}<span class="ellip">${esc(sub)}</span></div></div></a>`;
}

// Width of the library sidebar: drag, collapse/expand, widen (remembered)
const SIDE = { min: 72, def: 336, max: 560 };
function applySide(w, save = true) {
  w = Math.max(SIDE.min, Math.min(SIDE.max, Math.round(w)));
  const collapsed = w < 200;
  if (collapsed) w = SIDE.min;
  document.documentElement.style.setProperty('--side-w', w + 'px');
  document.body.classList.toggle('side-collapsed', collapsed);
  if (save) setPref('sidew', w);
}
function initSideResize() {
  const sw = getPref('sidew', null);
  if (sw) applySide(sw, false);
  const rz = $('#side-resizer');
  if (!rz) return;
  rz.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    rz.setPointerCapture(e.pointerId);
    document.body.classList.add('resizing');
    const left = $('#side').getBoundingClientRect().left;
    const move = (ev) => applySide(ev.clientX - left, false);
    const up = (ev) => {
      rz.removeEventListener('pointermove', move);
      rz.removeEventListener('pointerup', up);
      document.body.classList.remove('resizing');
      applySide(ev.clientX - left, true);
    };
    rz.addEventListener('pointermove', move);
    rz.addEventListener('pointerup', up);
  });
  rz.addEventListener('dblclick', () => applySide(SIDE.def));
}

function renderSideList() {
  const list = $('#sidelist');
  if (!list) return;
  const h = location.hash || '#/';
  const q = libState.filter.trim().toLowerCase();
  const hit = (s) => !q || String(s).toLowerCase().includes(q);
  const who = userName();
  let html = '';
  if (libState.chip === 'playlists') {
    const pls = S.data.playlists.slice();
    if (libState.sort === 'alpha') pls.sort((x, y) => x.name.localeCompare(y.name, 'de', { sensitivity: 'base' }));
    else if (libState.sort === 'size') pls.sort((x, y) => y.trackIds.length - x.trackIds.length);
    if (hit(tr('Liked Songs'))) html += sideItem({ href: '#/liked', active: h.startsWith('#/liked'), drop: 'data-drop-liked', cover: '<div class="cov s48" style="background:linear-gradient(135deg,#450af5,#c4efd9);color:#fff">' + I.heartFill + '</div>', title: tr('Liked Songs'), sub: 'Playlist • ' + who, subIcon: I.pin });
    if (hit(tr('All songs'))) html += sideItem({ href: '#/library?tab=songs', active: h.startsWith('#/library?tab=songs'), cover: '<div class="cov s48">' + I.note + '</div>', title: tr('All songs'), sub: plural(libTracks().length, '{n} song', '{n} songs') });
    html += pls.filter((p) => hit(p.name)).map((p) => sideItem({ href: '#/playlist/' + p.id, active: h === '#/playlist/' + p.id, drop: 'data-drop-pl="' + p.id + '"', cover: plCover(p, 's48'), title: p.name, sub: 'Playlist • ' + who })).join('');
  } else if (libState.chip === 'artists') {
    const lib = new Map(artistsIndex().map(([n, ids]) => [n.toLowerCase(), [n, ids.length]]));
    const all = [...S.data.followed.map((n) => [n, (lib.get(n.toLowerCase()) || [n, 0])[1], true])];
    for (const [k, [n, c]] of lib) if (!S.data.followed.some((f) => f.toLowerCase() === k)) all.push([n, c, false]);
    let arr = all.filter(([n]) => hit(n));
    if (libState.sort === 'alpha') arr = arr.slice().sort((x, y) => x[0].localeCompare(y[0], 'de', { sensitivity: 'base' }));
    loadImgs(arr.slice(0, 60).map(([n]) => n));
    html = arr.map(([n, c, fol]) => {
      const img = artistImg(n);
      const cover = '<div class="cov s48 round" style="' + (img ? 'background-image:url(&quot;' + esc(sizeImg(img, 250)) + '&quot;)' : 'background:' + hashCol(n, 36) + ';color:#fff;font-weight:700;font-size:20px') + '">' + (img ? '' : esc((n[0] || '?').toUpperCase())) + '</div>';
      return sideItem({ href: '#/artist/' + encodeURIComponent(n), active: h.startsWith('#/artist/' + encodeURIComponent(n)), cover, title: n, sub: fol ? tr('Artist') : tr('Artist') + ' • ' + plural(c, '{n} song', '{n} songs') });
    }).join('');
  } else {
    let arr = albumsIndex().filter(([n]) => hit(n));
    if (libState.sort === 'size') arr = arr.slice().sort((x, y) => y[1].length - x[1].length);
    html = arr.map(([n, ids]) => { const t = getTrack(ids[0]); return sideItem({ href: '#/album/' + encodeURIComponent(n), active: h.startsWith('#/album/' + encodeURIComponent(n)), cover: cov(t && t.cover, 's48'), title: n, sub: 'Album • ' + (t ? t.artist : '') }); }).join('');
  }
  list.innerHTML = html || `<div class="muted" style="padding:16px">${tr('Nothing found.')}</div>`;
}

function renderNav() {
  const ch = $('#libchips');
  if (ch) ch.innerHTML = [['playlists', 'Playlists'], ['artists', 'Artists'], ['albums', 'Albums']].map(([k, l]) => `<button class="chip ${libState.chip === k ? 'on' : ''}" data-act="lib-chip" data-v="${k}">${tr(l)}</button>`).join('');
  const sb = $('#lib-sort-btn');
  if (sb) sb.innerHTML = `<span>${tr(SORTS[libState.sort])}</span>${I.list}`;
  const lf = $('#lib-filter');
  if (lf) lf.hidden = !libState.search;
  renderSideList();
  paintAvatar();
}

function paintAvatar() {
  const p = S.data.profile;
  document.querySelectorAll('.avatar-btn').forEach((el) => {
    el.style.background = p.avatar ? '' : p.color || 'var(--accent)';
    el.style.backgroundImage = p.avatar ? `url("${p.avatar}")` : '';
    el.textContent = p.avatar ? '' : (userName()[0] || '?').toUpperCase();
    el.title = userName();
  });
}

// ------------------------------------------------------------------ Clicks

const rowCtx = (el) => {
  const row = el.closest('.row');
  return row && { id: row.dataset.id, ctx: row.dataset.ctx, i: +row.dataset.i, pl: row.dataset.pl, row };
};

function playFromList(ctx, id) {
  const ids = lists[ctx];
  if (!ids || !ids.length) return;
  playContext(ids, id);
}

const actions = {
  // Navigation
  back: () => {
    // A directly opened route (common for a Home Screen app) has no useful
    // browser history. In that case the back button still returns home.
    if (history.length > 1) history.back();
    else if (location.hash !== '#/') location.hash = '#/';
  },
  forward: () => history.forward(),
  'open-settings': () => go('#/settings'),
  'go-library': () => go('#/library'),
  'lib-collapse': () => applySide(document.body.classList.contains('side-collapsed') ? SIDE.def : SIDE.min),
  'lib-expand': () => applySide(parseInt(getComputedStyle(document.documentElement).getPropertyValue('--side-w'), 10) >= 500 ? SIDE.def : SIDE.max),
  'art-play': () => window.__artistPlay && window.__artistPlay(false),
  'art-shuffle': () => window.__artistPlay && window.__artistPlay(true),
  'art-more': () => window.__artistMore && window.__artistMore(),
  'art-follow': (el) => {
    const on = toggleFollow(el.dataset.name);
    document.querySelectorAll('.art-follow').forEach((b) => { b.classList.toggle('on', on); b.textContent = tr(on ? 'Following' : 'Follow'); });
    toast(on ? tr('You\'re now following “{name}”', { name: el.dataset.name }) : tr('Unfollowed'));
  },
  'lib-chip': (el) => { libState.chip = el.dataset.v; setPref('libchip', libState.chip); renderNav(); },
  'lib-search': () => {
    libState.search = !libState.search;
    if (!libState.search) libState.filter = '';
    renderNav();
    if (libState.search) { const i = $('#lib-filter'); i.value = libState.filter; i.focus(); }
  },
  'lib-sort': (el) => popover(el, Object.entries(SORTS).map(([k, l]) => ({ label: tr(l), on: libState.sort === k, run: () => { libState.sort = k; setPref('libsort', k); renderNav(); } })), { align: 'right' }),
  'create-menu': (el) => popover(el, [
    { label: tr('New playlist'), icon: I.plus, run: () => newPlaylistFlow() },
    { label: tr('Import playlist (Spotify, YouTube)'), icon: I.import, run: () => go('#/import') },
    { label: tr('Add your own files'), icon: I.upload, run: () => go('#/import/files') },
  ]),
  'avatar-menu': (el) => popover(el, [
    { label: tr('Your Recap'), icon: I.nowview, run: () => go('#/stats') },
    { label: tr('Listening history'), icon: I.clock, run: () => go('#/history') },
    { label: tr('Settings'), icon: I.settings, run: () => go('#/settings') },
    { label: tr('Connection and playback test'), icon: I.refresh, run: () => go('#/diag') },
  ], { align: 'right' }),
  'right-toggle': () => toggleRight(),
  'rp-jump': (el) => jumpTo(+el.dataset.i),
  'new-playlist': () => newPlaylistFlow(),
  'lib-tab': (el) => go('#/library?tab=' + el.dataset.tab),

  // Playback from lists
  'row-play': (el) => { const r = rowCtx(el); if (r) playFromList(r.ctx, r.id); },
  'card-play': (el) => playFromList(el.dataset.ctx, el.dataset.id),
  'mix-play': (el) => V.playMix(el.dataset.id),
  'art-radio': (el) => radioForArtist(el.dataset.name),
  'search-tab': (el) => V.setSearchTab(el.dataset.v),
  'qhist-clear': () => { forgetAllQueries(); if (window.__searchPaint) window.__searchPaint(); },
  'top-play': (el) => {
    if (el.dataset.lib) { playFromList('search', el.dataset.lib); return; }
    const list = window.__catResults ? window.__catResults() : [];
    const i = +el.dataset.cat;
    if (!list[i]) return;
    const ids = addTracks(list.map(asItem));
    playContext(ids, ids[i]);
  },
  'pl-play': (el) => { const p = getPlaylist(el.dataset.pl); if (p) playContext(p.trackIds); },
  'list-play': (el) => playFromList(el.dataset.ctx, null),
  'list-shuffle': (el) => { const ids = lists[el.dataset.ctx]; if (ids) playContext(ids, null, { shuffle: true }); },
  'mix-all': () => playContext(libTracks().map((t) => t.id), null, { shuffle: true }),
  'mix-liked': () => playContext(S.data.liked, null, { shuffle: true }),
  like: (el) => { const r = rowCtx(el); if (r) toggleLike(r.id); },
  menu: (el) => {
    const r = rowCtx(el);
    if (!r) return;
    const p = r.pl ? getPlaylist(r.pl) : null;
    trackMenu(r.id, { playlistId: p ? p.id : null, index: p ? p.trackIds.indexOf(r.id) : -1 });
  },
  'pl-menu': (el) => playlistMenu(el.dataset.pl),
  'pl-match': (el) => matchFilesSheet(el.dataset.pl || null),
  'pl-complete': (el) => completePlaylistSheet(el.dataset.pl),
  'pl-complete-hide': (el) => {
    const p = getPlaylist(el.dataset.pl);
    if (p && p.source) updatePlaylist(p.id, { source: { ...p.source, partial: undefined } });
  },
  'resolve-list': (el) => resolveAll(lists[el.dataset.ctx] || [], { retryFailed: true }),
  'resolve-all': () => resolveAll(unresolvedIds(), { retryFailed: true }),
  'resolve-cancel': () => { bulk.cancel = true; },

  // YouTube results from the search
  // Search results: the clicked song plays, the results below follow, then autoplay (similar songs)
  'yt-play': (el) => {
    const row = el.closest('.row');
    const list = window.__ytResults ? window.__ytResults() : [];
    const i = list.findIndex((x) => x.videoId === (row && row.dataset.vid));
    if (i < 0) return;
    const ids = addTracks(list.map((r) => ({ title: r.cTitle || r.title, artist: r.cArtist || r.channel, duration: r.duration, cover: r.cover, ytId: r.videoId, ytTitle: r.title, lib: false })));
    playContext(ids, ids[i]);
  },
  'yt-add': (el) => { const r = ytFromRow(el); if (r) addToPlaylistSheet(addTracks([r])); },
  // Catalog results: only when played/saved does the song end up in the data (without a library entry, lib:false)
  'cat-play': (el) => {
    const row = el.closest('.row');
    const list = window.__catResults ? window.__catResults() : [];
    const i = row ? +row.dataset.cat : -1;
    if (!list[i]) return;
    const ids = addTracks(list.map((r) => ({ title: r.title, artist: r.artist, album: r.album, duration: r.duration, cover: r.cover || null, lib: false })));
    playContext(ids, ids[i]);
  },
  // Recommended songs below a playlist
  'reco-play': (el) => {
    const ctx = recoCtx(), list = V.recoItems(ctx), row = el.closest('.row'), i = row ? +row.dataset.reco : -1;
    if (!list[i]) return;
    const ids = addTracks(list.map((r) => ({ title: r.title, artist: r.artist, album: r.album, duration: r.duration, cover: r.cover || null, lib: false })));
    playContext(ids, ids[i]);
  },
  'reco-add': (el) => {
    const ctx = recoCtx(), list = V.recoItems(ctx), row = el.closest('.row'), i = row ? +row.dataset.reco : -1;
    const r = list[i];
    if (!r) return;
    const [id] = addTracks([{ title: r.title, artist: r.artist, album: r.album, duration: r.duration, cover: r.cover || null, lib: false }]);
    if (ctx === 'liked') { if (!isLiked(id)) toggleLike(id); } else if (ctx.startsWith('pl:')) addToPlaylist(ctx.slice(3), [id]);
    V.recoRemove(ctx, i);
    toast(tr('Added'), 'ok');
  },
  'reco-refresh': (el) => V.recoRefresh(el.dataset.ctx),
  'cat-add': (el) => { const r = catFromRow(el); if (r) addToPlaylistSheet(addTracks([r])); },
  'cat-more': () => { if (window.__catMore) window.__catMore(); },

  // Player
  toggle: () => toggle(),
  next: () => next(),
  prev: () => prev(),
  shuffle: () => toggleShuffle(),
  'repeat-all': () => toast(tr({ all: 'Repeating playlist', off: 'Repeat off' }[setRepeat('all')])),
  'repeat-one': () => toast(tr({ one: 'Repeating song', off: 'Repeat off' }[setRepeat('one')])),
  mute: () => toggleMute(),
  'like-cur': () => { if (P.cur) toggleLike(P.cur); },
  queue: () => openQueue(),
  sleep: () => openSleep(),
  'toggle-video': () => toggleVideo(),
  lyrics: () => toggleLyrics(),
  'lyrics-bar': () => toggleLyrics(true),
  'lyr-seek': (el) => lyricsSeek(el),
  'lyr-retry': () => retryLyrics(),
  'np-open': () => openNowPlaying(),
  'np-close': () => closeNowPlaying(),
  'np-menu': () => { if (P.cur) trackMenu(P.cur); },
  'np-source': () => { if (P.cur) chooseSourceSheet(P.cur); },

  // Import
  'imp-tab': (el) => { V.imp.tab = el.dataset.tab; V.imp.groups = null; V.imp.error = ''; V.imp.warning = ''; render('force'); },
  'imp-fetch': impFetch,
  'imp-paste': impPaste,
  'imp-text': impText,
  'imp-go': impGo,
  'imp-cancel': () => { V.imp.groups = null; V.imp.warning = ''; V.importHooks.body(); },
  'imp-pick-csv': () => $('#csv-in').click(),
  'imp-pick-audio': () => $('#audio-in').click(),
  'imp-pick-dir': () => $('#dir-in').click(),

  // Settings
  // Language: switch right away (without a reload, the music keeps playing) and remember it
  'set-lang': (el) => { const l = el.dataset.v === 'de' ? 'de' : 'en'; commit((d) => { d.settings.lang = l; }); setPref('lang', l); relang(l); },
  'set-theme': (el) => { setSetting((s) => { s.theme = el.dataset.v; }); },
  'set-accent': (el) => { setSetting((s) => { s.accent = el.dataset.v; }); },
  'set-wall': (el) => { setSetting((s) => { s.wallpaper = { ...s.wallpaper, type: el.dataset.type, value: el.dataset.v || '' }; }); },
  'wall-upload': () => $('#wall-in').click(),
  'avatar-upload': () => $('#avatar-in').click(),
  'avatar-clear': () => { commit((d) => { d.profile.avatar = null; }); render('force'); },
  // Without a song catalog: load the current charts once and update them weekly from now on (chosen deliberately with this button)
  'charts-load': async (el) => {
    el.disabled = true; el.textContent = tr('Loading charts …');
    try {
      const r = await api('/api/catalog/update', { method: 'POST', body: {} });
      setSetting((s) => { s.chartUpdates = true; });
      toast(tr('{n} current chart songs loaded – reloading …', { n: (r.extraCount || 0).toLocaleString(locale()) }), 'ok');
      setTimeout(() => location.reload(), 900);
    } catch (err) { toast(err.message, 'err'); el.disabled = false; el.textContent = tr('Load current charts'); }
  },
  'backup-export': () => download(`sirtify-backup-${new Date().toISOString().slice(0, 10)}.json`, exportBackup()),
  'backup-import': () => $('#backup-in').click(),
};

function setSetting(fn) {
  commit((d) => fn(d.settings));
  applyTheme();
  if (current && current.key.startsWith('settings')) render('force');
}

const recoCtx = () => { const b = document.querySelector('#reco-box [data-act="reco-refresh"]'); return b ? b.dataset.ctx : ''; };

function catFromRow(el) {
  const row = el.closest('.row');
  const r = row && row.dataset.cat != null && (window.__catResults ? window.__catResults() : [])[+row.dataset.cat];
  return r ? { title: r.title, artist: r.artist, album: r.album, duration: r.duration, cover: r.cover || null, lib: false } : null;
}

function ytFromRow(el) {
  const row = el.closest('.row');
  const vid = row && row.dataset.vid;
  const r = vid && (window.__ytResults ? window.__ytResults() : []).find((x) => x.videoId === vid);
  if (!r) return null;
  return { title: r.cTitle || r.title, artist: r.cArtist || r.channel, duration: r.duration, cover: r.cover, ytId: r.videoId, ytTitle: r.title, lib: false };
}

document.addEventListener('click', (e) => {
  const act = e.target.closest('[data-act]');
  const a = e.target.closest('a[href]');
  // With nested elements the inner one wins (link in a row → link; button in a card → button).
  if (a && (!act || act.contains(a))) {
    if (a.dataset.act === undefined && a.getAttribute('href') === '#') e.preventDefault();
    if (a.hasAttribute('data-ext') || a.target === '_blank') return;
    return;
  }
  if (!act) return;
  const fn = actions[act.dataset.act];
  if (!fn) return;
  e.preventDefault();
  e.stopPropagation();
  Promise.resolve(fn(act, e)).catch((err) => toast(err.message || String(err), 'err'));
});

// Right-click menu (mouse only): songs, playlists, artists, albums, the current song
function ctxTarget(t) {
  const row = t.closest('.row');
  if (row) {
    if (row.dataset.id) {
      const p = row.dataset.pl ? getPlaylist(row.dataset.pl) : null;
      const id = row.dataset.id;
      return { mark: row, items: trackItems({ id }, { playlistId: p ? p.id : null, index: p ? p.trackIds.indexOf(id) : -1, play: () => playFromList(row.dataset.ctx, id) }) };
    }
    let item = null, play = null;
    if (row.dataset.cat != null) { item = catFromRow(row); play = () => actions['cat-play'](row); }
    else if (row.dataset.reco != null) { const r = V.recoItems(recoCtx())[+row.dataset.reco]; item = r ? asItem(r) : null; play = () => actions['reco-play'](row); }
    else if (row.dataset.vid) { item = ytFromRow(row); play = () => actions['yt-play'](row); }
    return item ? { mark: row, items: trackItems({ item }, { play }) } : null;
  }
  const card = t.closest('.card[data-id]');
  if (card) return { mark: card, items: trackItems({ id: card.dataset.id }) };
  const a = t.closest('a.sideitem, a.card');
  if (a) {
    const href = a.getAttribute('href') || '';
    let m;
    let items = null;
    if ((m = href.match(/^#\/playlist\/(.+)$/))) items = playlistItems(decodeURIComponent(m[1]));
    else if (href === '#/liked') items = likedItems();
    else if ((m = href.match(/^#\/artist\/(.+)$/))) items = artistItems(decodeURIComponent(m[1]));
    else if ((m = href.match(/^#\/album\/(.+)$/))) items = albumItems(decodeURIComponent(m[1]));
    return items && items.length ? { mark: a, items } : null;
  }
  if (P.cur && t.closest('#pl-left, #right .rp-cover, #right .rp-titlerow')) return { mark: null, items: trackItems({ id: P.cur }) };
  const nr = t.closest('#right .rp-nrow[data-i]');
  if (nr && P.ids[+nr.dataset.i]) return { mark: nr, items: trackItems({ id: P.ids[+nr.dataset.i] }) };
  return null;
}
document.addEventListener('contextmenu', (e) => {
  const t = e.target;
  if (!t.closest) return;
  if (t.closest('.ctxmenu')) { e.preventDefault(); return; }
  if (t.closest('input, textarea, select, [contenteditable="true"], .sheet, .backdrop, #np, .popover, #sug')) return;
  const hit = ctxTarget(t);
  if (!hit || !hit.items.length) return;
  e.preventDefault();
  showMenu(e.clientX, e.clientY, hit.items, { mark: hit.mark });
});

// "Check version" link in the full-screen player and similar (href="#")
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-act]');
  if (a) e.preventDefault();
});

// Sliders & switches in the settings
document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.type === 'range') rangeFill(t);
  if (t.id === 'accent-pick') setSettingLive((s) => { s.accent = t.value; });
  else if (t.id === 'wall-blur') setSettingLive((s) => { s.wallpaper.blur = +t.value; });
  else if (t.id === 'wall-dim') setSettingLive((s) => { s.wallpaper.dim = +t.value / 100; });
});
const saveSettingsSoon = debounce(() => commit(() => {}), 300);
function setSettingLive(fn) { fn(S.data.settings); applyTheme(); saveSettingsSoon(); }

document.addEventListener('change', async (e) => {
  const t = e.target;
  try {
    if (t.id === 'glass') { setSetting((s) => { s.glass = t.checked; }); }
    else if (t.id === 'reduce-motion') { setSetting((s) => { s.reduceMotion = t.checked; }); }
    else if (t.id === 'chart-auto') { setSetting((s) => { s.chartUpdates = t.checked; }); }
    else if (t.id === 'autoplay-sw') setAutoplay(t.checked);
    else if (t.id === 'gapless-sw') setGapless(t.checked);
    else if (t.id === 'imp-resolve') V.imp.resolve = t.checked;
    else if (t.id === 'imp-quick') { V.imp.quick = t.checked; setPref('quick', t.checked); }
    else if (t.id === 'local-pl') V.imp.localAsPl = t.checked;
    else if (t.id === 'pf-name') {
      const name = t.value.trim() || DEFAULT_NAME;
      commit((d) => { d.profile.name = name; });
      renderNav();
    } else if (t.id === 'wall-in' && t.files[0]) {
      const up = await upload(t.files[0], 'wallpaper');
      setSetting((s) => { s.wallpaper = { ...s.wallpaper, type: 'image', value: up.url, blur: s.wallpaper.blur || 0, dim: s.wallpaper.dim == null ? 0.35 : s.wallpaper.dim }; });
      toast(tr('Background set'), 'ok');
    } else if (t.id === 'avatar-in' && t.files[0]) {
      const up = await upload(t.files[0], 'cover');
      commit((d) => { d.profile.avatar = up.url; });
      render('force');
    } else if (t.id === 'csv-in') { await handleFiles('csv', [...t.files]); t.value = ''; }
    else if (t.id === 'audio-in' || t.id === 'dir-in') { await handleFiles('audio', [...t.files]); t.value = ''; }
    else if (t.id === 'backup-in' && t.files[0]) {
      const text = await t.files[0].text();
      if (await confirmDialog(tr('Your current library will be replaced by the backup. Continue?'), { ok: tr('Restore'), danger: true })) {
        restoreBackup(text);
        applyTheme();
        toast(tr('Backup restored'), 'ok');
        render('force');
      }
      t.value = '';
    }
  } catch (err) { toast(err.message || String(err), 'err', 5000); }
});

document.addEventListener('sirtify-files', (e) => handleFiles(e.detail.kind, e.detail.files));

// ------------------------------------------------------------------ Import flows

async function impFetch() {
  const imp = V.imp;
  const box = $('#imp-link');
  imp.link = box ? box.value : imp.link;
  let links = extractLinks(imp.link);
  if (!links.length) links = imp.link.split(/\s+/).filter(Boolean);
  if (!links.length) { toast(tr('Please paste a link.')); return; }
  Object.assign(imp, { busy: tr('Loading …'), error: '', warning: '', groups: null });
  V.importHooks.body();
  const groups = [], warns = [], errs = [];
  for (let i = 0; i < links.length; i++) {
    imp.busy = tr('Loading {i} of {n} …', { i: i + 1, n: links.length });
    V.importHooks.body();
    try {
      const r = await api('/api/import?url=' + encodeURIComponent(links[i]));
      const single = r.type === 'track' || r.type === 'video';
      groups.push({
        name: r.name, desc: r.description, cover: r.cover, tracks: r.tracks, via: r.via, single,
        // partial: Spotify only sent the first 100 songs → the playlist offers "add the rest"
        source: single ? null : { url: links[i], kind: r.source, ...(r.truncated ? { partial: true } : {}) },
      });
      if (r.warning) warns.push(tMsg(r.warning));
    } catch (e) { errs.push(links.length > 1 ? `${links[i]}\n→ ${e.message}` : e.message); }
  }
  Object.assign(imp, { busy: '', groups: groups.length ? groups : null, warning: [...new Set(warns)].join(' '), error: errs.join('\n\n') });
  const direct = imp.auto || imp.quick;
  imp.auto = false;
  if (direct && groups.length && !errs.length) {
    const id = importGroups(groups, { resolve: true });
    if (imp.warning) toast(imp.warning, '', 7000);
    Object.assign(imp, { groups: null, link: '', warning: '', error: '' });
    if (groups.length === 1 && id) go('#/playlist/' + id); else go('#/library');
    return;
  }
  V.importHooks.body();
}

// One tap: take a link from the clipboard and load it
async function impPaste() {
  let text = '';
  try { text = await navigator.clipboard.readText(); } catch { /* the browser refuses, or an insecure context (http) */ }
  const links = extractLinks(text);
  const box = $('#imp-link');
  if (!links.length) {
    toast(tr(text ? 'There\'s no Spotify/YouTube link in the clipboard.' : 'Can\'t access the clipboard – paste the link into the field with Ctrl+V.'), 'err', 5000);
    if (box) box.focus();
    return;
  }
  if (box) box.value = links.join('\n');
  impFetch();
}

// Load automatically right after pasting into the field
document.addEventListener('paste', (e) => {
  if (!e.target || e.target.id !== 'imp-link') return;
  setTimeout(() => { if (extractLinks(e.target.value).length) impFetch(); }, 50);
});

function impText() {
  const imp = V.imp;
  try {
    imp.groups = fromText($('#imp-text').value, ($('#imp-tname').value || tr('My list')).trim());
    imp.error = '';
  } catch (e) { imp.groups = null; imp.error = e.message; }
  V.importHooks.body();
}

function impGo() {
  const imp = V.imp;
  const cards = $$('.previewcard');
  const chosen = [];
  cards.forEach((c, i) => {
    if (!c.querySelector('.g-on').checked) return;
    const g = imp.groups[i];
    chosen.push({ ...g, name: c.querySelector('.g-name').value.trim() || g.name });
  });
  if (!chosen.length) { toast(tr('Nothing selected.')); return; }
  const resolve = $('#imp-resolve') ? $('#imp-resolve').checked : false;
  imp.resolve = resolve;
  const id = importGroups(chosen, { resolve });
  Object.assign(imp, { groups: null, link: '', warning: '', error: '' });
  if (chosen.length === 1 && id) go('#/playlist/' + id);
  else go('#/library');
}

const AUDIO_RE = /\.(mp3|m4a|aac|flac|wav|ogg|oga|opus|weba|webm|mp4)$/i;

async function handleFiles(kind, files) {
  const imp = V.imp;
  if (!files.length) return;
  if (kind === 'csv') {
    Object.assign(imp, { tab: 'files', busy: tr('Reading files …'), error: '', groups: null });
    V.importHooks.body();
    const groups = [], errs = [];
    for (const f of files) {
      try { groups.push(...(await parseImportFile(f))); } catch (e) { errs.push(`${f.name}: ${e.message}`); }
    }
    Object.assign(imp, { busy: '', groups: groups.length ? groups : null, error: errs.join('\n'), warning: '' });
    V.importHooks.body();
    return;
  }
  const audio = files.filter((f) => AUDIO_RE.test(f.name) || f.type.startsWith('audio/'));
  if (!audio.length) { toast(tr('No audio files found.'), 'err'); return; }
  if (parseHash().name !== 'import') go('#/import');
  imp.tab = 'local';
  if (parseHash().name !== 'import' || !$('#uplist')) { await new Promise((r) => setTimeout(r, 120)); }
  audio.sort((a, b) => (a.webkitRelativePath || a.name).localeCompare(b.webkitRelativePath || b.name, 'de', { numeric: true }));
  const folder = audio[0].webkitRelativePath ? audio[0].webkitRelativePath.split('/')[0] : '';
  const nameInput = $('#local-name');
  if (folder && nameInput && nameInput.value === tr('My files')) nameInput.value = folder;
  const wantPl = $('#local-pl') ? $('#local-pl').checked : true;
  const plName = (nameInput && nameInput.value.trim()) || folder || tr('My files');
  const list = $('#uplist');
  const rows = new Map();
  if (list) {
    list.innerHTML = audio.map((f, i) => `<div class="upitem" data-u="${i}"><span class="ellip" style="flex:1">${esc(f.name)}</span><div class="progressbar"><i></i></div><span class="st" style="width:70px;text-align:right">${tr('waiting')}</span></div>`).join('');
    audio.forEach((f, i) => rows.set(f, list.querySelector(`[data-u="${i}"]`)));
  }
  const ids = await importLocalFiles(audio, (f, n, tot, pr, done, err) => {
    const r = rows.get(f);
    if (!r) return;
    r.querySelector('.progressbar i').style.width = Math.round(pr * 100) + '%';
    r.querySelector('.st').textContent = err ? tr('Error') : done ? tr('Done') : Math.round(pr * 100) + '%';
    if (err) r.title = err;
  });
  if (!ids.length) { toast(tr('No file could be imported.'), 'err'); return; }
  toast(plural(ids.length, '{n} file imported', '{n} files imported'), 'ok');
  if (wantPl && ids.length > 1) {
    const { createPlaylist } = await import('./store.js');
    const pid = createPlaylist({ name: plName, trackIds: [...new Set(ids)] });
    go('#/playlist/' + pid);
  } else go('#/library?tab=songs');
}

// Drag & drop onto the whole window: audio files go straight to the import
window.addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
window.addEventListener('drop', (e) => {
  if (!e.dataTransfer || !e.dataTransfer.files.length) return;
  if (e.target.closest && e.target.closest('.drop')) return; // handled there already
  e.preventDefault();
  const files = [...e.dataTransfer.files];
  const audio = files.filter((f) => AUDIO_RE.test(f.name));
  if (audio.length) handleFiles('audio', audio);
  else if (files.some((f) => /\.(csv|json|m3u8?|txt)$/i.test(f.name))) { go('#/import/files'); setTimeout(() => handleFiles('csv', files), 150); }
});

// ------------------------------------------------------------------ Keyboard

document.addEventListener('keydown', (e) => {
  const tag = (e.target.tagName || '').toLowerCase();
  const typing = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable;
  if (e.key === 'Escape' && isNpOpen()) { closeNowPlaying(); return; }
  if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === ' ') { e.preventDefault(); toggle(); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); e.shiftKey ? next() : seek(P.time + 5); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); e.shiftKey ? prev() : seek(P.time - 5); }
  else if (e.key === 'm' || e.key === 'M') toggleMute();
  else if (e.key === 's' || e.key === 'S') toggleShuffle();
  else if (e.key === '/') {
    e.preventDefault();
    const tq = $('#topq');
    if (tq) { tq.focus(); tq.select(); }
  }
});

// Drag & drop (computer):
//  1) drag a song onto a playlist on the left (or a playlist tile) and drop it = add it there
//  2) reorder a song within a playlist in "custom order"
const DND = 'application/x-sirtify';
let drag = null; // { id | item, from, pl }

const asItem = (r) => ({ title: r.title, artist: r.artist, album: r.album, duration: r.duration, cover: r.cover || null, lib: false });
function dragPayload(row) {
  if (row.dataset.id) return { id: row.dataset.id };
  if (row.dataset.cat != null) { const r = (window.__catResults ? window.__catResults() : [])[+row.dataset.cat]; return r ? { item: asItem(r) } : null; }
  if (row.dataset.reco != null) { const r = V.recoItems(recoCtx())[+row.dataset.reco]; return r ? { item: asItem(r) } : null; }
  if (row.dataset.vid) {
    const r = (window.__ytResults ? window.__ytResults() : []).find((x) => x.videoId === row.dataset.vid);
    return r ? { item: { title: r.cTitle || r.title, artist: r.cArtist || r.channel, duration: r.duration, cover: r.cover, ytId: r.videoId, ytTitle: r.title, lib: false } } : null;
  }
  return null;
}
function clearDrag() {
  drag = null;
  $$('.row.drag-over, .row.dragging').forEach((r) => r.classList.remove('drag-over', 'dragging'));
  $$('.drop-target').forEach((x) => x.classList.remove('drop-target'));
  document.body.classList.remove('is-dragging');
}
const dropTargetOf = (e) => e.target.closest && e.target.closest('[data-drop-pl], [data-drop-liked]');
function autoScrollSide(e) {
  const l = $('#sidelist');
  if (!l) return;
  const r = l.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right) return;
  if (e.clientY < r.top + 36 && e.clientY >= r.top - 4) l.scrollTop -= 14;
  else if (e.clientY > r.bottom - 36 && e.clientY <= r.bottom + 4) l.scrollTop += 14;
}
document.addEventListener('dragstart', (e) => {
  const row = e.target.closest && e.target.closest('.row');
  if (!row) return;
  const payload = dragPayload(row);
  if (!payload) { e.preventDefault(); return; }
  drag = { ...payload, from: row.dataset.reorder ? +row.dataset.i : -1, pl: row.dataset.pl || null };
  e.dataTransfer.effectAllowed = 'copyMove';
  e.dataTransfer.setData(DND, '1');
  const nm = row.querySelector('.nm .txt');
  e.dataTransfer.setData('text/plain', nm ? nm.textContent : '');
  row.classList.add('dragging');
  document.body.classList.add('is-dragging');
});
document.addEventListener('dragend', clearDrag);
document.addEventListener('dragover', (e) => {
  if (!drag) return;
  const t = dropTargetOf(e);
  if (t) {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    $$('.drop-target').forEach((x) => { if (x !== t) x.classList.remove('drop-target'); });
    t.classList.add('drop-target');
    autoScrollSide(e);
    return;
  }
  $$('.drop-target').forEach((x) => x.classList.remove('drop-target'));
  const row = e.target.closest && e.target.closest('.row[data-reorder]');
  if (row && drag.from >= 0 && row.dataset.pl && row.dataset.pl === drag.pl) {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    $$('.row.drag-over').forEach((r) => r.classList.remove('drag-over'));
    row.classList.add('drag-over');
  }
  autoScrollSide(e);
});
document.addEventListener('dragleave', (e) => {
  const t = dropTargetOf(e);
  if (t && !t.contains(e.relatedTarget)) t.classList.remove('drop-target');
});
document.addEventListener('drop', (e) => {
  if (!drag) return;
  const t = dropTargetOf(e);
  if (t) {
    e.preventDefault();
    const id = drag.id || addTracks([drag.item])[0];
    const trk = getTrack(id);
    const liked = tr('Liked Songs');
    if (t.hasAttribute('data-drop-liked')) {
      if (isLiked(id)) toast(tr('“{title}” is already in “{list}”.', { title: trk.title, list: liked }));
      else { toggleLike(id); toast(tr('Added “{title}” to “{list}”', { title: trk.title, list: liked }), 'ok'); }
    } else {
      const pid = t.dataset.dropPl;
      const p = getPlaylist(pid);
      const added = p ? addToPlaylist(pid, [id]) : 0;
      if (p) toast(tr(added ? 'Added “{title}” to “{list}”' : '“{title}” is already in “{list}”.', { title: trk.title, list: p.name }), added ? 'ok' : '');
    }
    clearDrag();
    return;
  }
  const row = e.target.closest && e.target.closest('.row[data-reorder]');
  if (row && drag.from >= 0 && row.dataset.pl && row.dataset.pl === drag.pl) {
    e.preventDefault();
    const to = +row.dataset.i;
    if (to !== drag.from) movePlaylistTrack(row.dataset.pl, drag.from, to);
  }
  clearDrag();
});

// ------------------------------------------------------------------ Start

// First start (new library): welcome intro asking for a name (public/js/intro.js). Anyone who closes the window before that
// gets it again on the next start.
// The language is at the very top of the intro (English preselected); changing it there switches the app behind it as well.
function welcome() {
  return playIntro({
    name: '',
    lang: getLang(),
    onLang: (l) => { setPref('lang', l); relang(l); },
    onName: (n, l = getLang()) => {
      commit((dd) => { if (n) dd.profile.name = n; dd.profile.setup = true; dd.settings.lang = l; });
      setPref('lang', l);
      renderNav();
      render('force');
    },
  });
}

// Which language? Stored setting → last one chosen in this window → new library: English,
// library from before the language choice: German (so nothing changes for existing users).
function pickLang() {
  const s = S.data && S.data.settings && S.data.settings.lang;
  if (s === 'en' || s === 'de') return s;
  const p = getPref('lang', null);
  if (p === 'en' || p === 'de') return p;
  return S.data && S.data.profile.setup === false ? 'en' : 'de';
}

// fixed texts that are not in index.html (icon + word)
function paintStatic() {
  const setIcon = (sel, html) => { const el = document.querySelector(sel); if (el) el.innerHTML = html; };
  setIcon('#btn-back2', I.left);
  setIcon('#btn-fwd2', I.right);
  setIcon('#homebtn', I.home);
  setIcon('#tsbrowse', I.browse);
  setIcon('#lh-title', I.library + `<span>${tr('Library')}</span>`);
  setIcon('#lh-create', I.plus + `<span>${tr('Create')}</span>`);
  setIcon('#lib-search-btn', I.search);
  setIcon('#lh-expand', I.expand);
  translateStatic();
}

// switch the language without a reload: redraw everything visible
function relang(l) {
  setLang(l);
  paintStatic();
  renderNav();
  render('force');
  repaintPlayerUI();
  paintRightPanel(true);
}

async function boot() {
  setLang(getPref('lang', 'en'));
  paintStatic();
  initSideResize();
  const lf = document.querySelector('#lib-filter');
  if (lf) lf.addEventListener('input', () => { libState.filter = lf.value; renderSideList(); });
  try {
    await initStore();
  } catch (e) {
    const bc = document.getElementById('boot-cover'); if (bc) bc.remove();
    $('#view').innerHTML = `<div class="empty"><h3>${tr('Can\'t reach the server')}</h3><p>${esc(e.message)}</p><button class="btn primary" onclick="location.reload()">${tr('Try again')}</button></div>`;
    return;
  }
  setLang(pickLang());
  setPref('lang', getLang());
  paintStatic();
  applyTheme();
  initPlayerUI();
  initRightPanel();
  initMediaSession();
  setGo(go);
  initSuggest();
  onImgs(() => { clearTimeout(imgTimer); imgTimer = setTimeout(renderSideList, 250); });
  document.addEventListener('sirtify:imgs', () => { if ((location.hash === '#/' || location.hash.startsWith('#/?')) && !$('#view').querySelector('input:focus')) render('force'); });
  document.addEventListener('sirtify:sug-play', (e) => { const id = sugId(e.detail); if (id) playContext([id], id); });
  document.addEventListener('sirtify:sug-like', (e) => { const id = sugId(e.detail); if (id) toast(tr(toggleLike(id) ? 'Added to Liked Songs' : 'Removed from Liked Songs'), 'ok'); });
  restore();
  render('route');
  renderNav();
  const cover = document.getElementById('boot-cover');
  if (S.data.profile.setup === false) { welcome(); if (cover) cover.remove(); } // the intro is already on top
  else if (cover) cover.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 280, easing: 'ease-out' }).finished.catch(() => {}).finally(() => cover.remove());
  window.addEventListener('hashchange', () => { closeSheet(); render('route'); const v = $('#view'); if (v) v.scrollTop = 0; });
  onChange((kind) => {
    if (kind === 'remote') { applyTheme(); const l = S.data.settings.lang; if ((l === 'en' || l === 'de') && l !== getLang()) relang(l); }
    renderNav();
    render(kind === 'bulk' ? 'bulk' : 'change');
  });
  // warm up the YouTube player only when it's needed (nothing is loaded from YouTube before)
  if (Object.values(S.data.tracks).some((t) => !t.src || t.src.type === 'yt')) {
    document.addEventListener('pointerdown', warmUp, { once: true });
  }
  // earlier versions also ran as a web app with a service worker – remove its registration and cache
  if (navigator.serviceWorker) navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister())).catch(() => {});
  if (window.caches) caches.keys().then((ks) => ks.forEach((k) => caches.delete(k))).catch(() => {});
  window.addEventListener('pagehide', flush);
}

boot();
export { enqueueNext, cov, bg };
