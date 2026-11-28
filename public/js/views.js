// Pages of the app. Every view function returns { html, mount?(el), update?(el, kind) }.

import { api } from './api.js';
import {
  S, getTrack, getPlaylist, libTracks, artistsIndex, albumsIndex, playlistDuration, isLiked, pref, isFollowing, addTracks, createPlaylist, DEFAULT_NAME, userName,
} from './store.js';
import { loadMixes, cachedMixes, mixKey } from './mixes.js';
import { loadBrowse, cachedBrowse, tilesHtml, queryHistory, rememberQuery } from './browsedata.js';
import { bulk, unresolvedIds } from './resolver.js';
import { P, playContext, gaplessOn } from './player.js';
import { $, esc, fmtLong, fmtTime, I, norm, hashColor, toast, debounce, download } from './util.js';
import {
  cov, covAuto, fillCovers, plCover, trackRow, tableHead, lists, THEMES, ACCENTS, WALLPAPERS, bg, rangeFill,
} from './ui.js';
import { fromText, parseImportFile } from './importers.js';
import { artistImg, sizeImg, seedImgs, loadImgs, onImgs } from './artistimg.js';
import { t, plural, locale, getLang, tMsg } from './i18n.js';

const user = () => userName();

function greeting() {
  const h = new Date().getHours();
  return t(h < 5 ? 'Good night' : h < 11 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening');
}

const likedCover = (size = 's56') =>
  `<div class="cov ${size}" style="background:linear-gradient(135deg,#5b3df5,#9fd8e8);color:#fff">${I.heartFill}</div>`;

const artistCover = (name, size = 's64') =>
  `<div class="cov ${size}" style="background:${hashColor(name, 36)};color:#fff;font-weight:800;font-size:28px;border-radius:50%">${esc((name[0] || '?').toUpperCase())}</div>`;


function emptyLibrary() {
  return `<div class="empty"><div class="big">${I.note}</div><h3>${t('Welcome, {name}!', { name: esc(user()) })}</h3>
    <p>${t('Your library is still empty. Bring in your music:')}</p>
    <div class="row-flex" style="justify-content:center;margin-top:14px">
      <a class="btn primary" href="#/import">${I.import} ${t('Import a playlist from Spotify / YouTube')}</a>
      <a class="btn" href="#/import/files">${I.upload} ${t('Upload your own files')}</a>
    </div></div>`;
}

// ================================================================== Home

export function home(args, query) {
  const pls = S.data.playlists;
  const libCount = libTracks().length;
  return {
    html: () => {
      if (!libCount && !pls.length) return `<h1 class="sec-title" style="font-size:30px;margin-top:8px">${greeting()}, ${esc(user())}</h1>${emptyLibrary()}`;
      const quick = [
        `<a class="quickitem" href="#/liked">${likedCover()}<span class="ellip">${t('Liked Songs')}</span></a>`,
        ...pls.slice(0, 5).map((p) => `<a class="quickitem" href="#/playlist/${p.id}">${plCover(p, 's56')}<span class="ellip">${esc(p.name)}</span></a>`),
        `<a class="quickitem" href="#/stats"><div class="cov s56" style="background:linear-gradient(135deg,#1ed760,#0b3d1f);color:#fff">${I.nowview}</div><span class="ellip">${t('Your Recap')}</span></a>`,
        `<a class="quickitem" href="#/browse"><div class="cov s56" style="background:linear-gradient(135deg,#7358ff,#1e3264);color:#fff">${I.browse}</div><span class="ellip">${t('Browse')}</span></a>`,
      ].join('');
      const recent = S.data.recent.map(getTrack).filter(Boolean).slice(0, 12);
      lists.recent = recent.map((t) => t.id);
      const artists = artistsIndex().slice(0, 12);
      const chip = (query && query.chip) || 'all';
      const show = (k) => chip === 'all' || chip === k;
      const chips = [['all', 'All'], ['playlists', 'Playlists'], ['songs', 'Songs'], ['artists', 'Artists']].map(([k, l]) => `<a class="chip ${chip === k ? 'on' : ''}" href="#/?chip=${k}">${t(l)}</a>`).join('');
      return `<h1 class="sec-title home-greet" style="font-size:30px;margin-top:8px">${greeting()}, ${esc(user())}</h1>
        <div class="chips homechips">${chips}</div>
        <div class="quick">${quick}</div>
        ${show('songs') && recent.length ? `<section class="shelf"><h2>${t('Recently played')}</h2><div class="grid row1">${recent.map((x) => `
          <div class="card" data-act="card-play" data-id="${x.id}" data-ctx="recent" tabindex="0">${cov(x.cover, '')}<div class="t ellip">${esc(x.title)}</div><div class="s">${esc(x.artist)}</div>
          <button class="fab" data-act="card-play" data-id="${x.id}" data-ctx="recent" aria-label="${t('Play')}">${I.play}</button></div>`).join('')}</div></section>` : ''}
        ${show('songs') ? `<div id="mixes-box" data-k="${esc(mixKey(cachedMixes()))}">${mixesHtml(cachedMixes())}</div>` : ''}
        ${show('playlists') && pls.length ? `<section class="shelf"><div class="shelfhead"><h2>${t('Your playlists')}</h2><a href="#/library">${t('Show all')}</a></div><div class="grid row1">${pls.slice(0, 12).map(plCard).join('')}</div></section>` : ''}
        ${show('songs') && libCount > 3 ? `<section class="shelf"><h2>${t('Mixed for you')}</h2><div class="row-flex">
          <button class="btn primary" data-act="mix-all">${I.shuffle} ${t('Shuffle everything')}</button>
          <button class="btn" data-act="mix-liked">${I.heart} ${t('Shuffle Liked Songs')}</button></div></section>` : ''}
        ${show('artists') && artists.length > 2 ? `<section class="shelf"><div class="shelfhead"><h2>${t('Your artists')}</h2><a href="#/library?tab=artists">${t('Show all')}</a></div><div class="grid row1">${artists.map(([n, ids]) => `
          <a class="card round" href="#/artist/${encodeURIComponent(n)}">${artistCircle(n, '')}<div class="t ellip">${esc(n)}</div><div class="s">${plural(ids.length, '{n} song', '{n} songs')}</div></a>`).join('')}</div></section>` : ''}`;
    },
    mount: (el) => {
      loadImgs(artistsIndex().slice(0, 12).map((a) => a[0])).then((n) => { if (n) document.dispatchEvent(new CustomEvent('sirtify:imgs')); });
      const box = el.querySelector('#mixes-box');
      if (!box) return;
      fillCovers(box);
      loadMixes().then((d) => {
        const b = document.querySelector('#mixes-box');
        if (!b) return;
        if (b.dataset.k !== mixKey(d)) { b.dataset.k = mixKey(d); b.innerHTML = mixesHtml(d); fillCovers(b); }
        if (d.because) loadImgs(d.because.related).then((n) => { if (n) document.dispatchEvent(new CustomEvent('sirtify:imgs')); });
      }).catch(() => { /* the home page works without mixes too */ });
    },
  };
}

// ---------- Mixes for you (home page) and mix page
function mixCard(m) {
  return `<a class="card" href="#/mix/${encodeURIComponent(m.id)}">${cov(m.covers, '')}<div class="t ellip">${esc(tMsg(m.title))}</div><div class="s">${esc(tMsg(m.sub))}</div>
    <button class="fab" data-act="mix-play" data-id="${esc(m.id)}" aria-label="${t('Play')}">${I.play}</button></a>`;
}
function mixesHtml(d) {
  if (!d || !d.mixes.length) return '';
  let h = `<section class="shelf"><div class="shelfhead"><h2>${t('Mixes for you')}</h2></div><div class="grid row1">${d.mixes.map(mixCard).join('')}</div></section>`;
  if (d.because && d.because.related.length) {
    h += `<section class="shelf"><div class="shelfhead"><h2>${t('Because you listen to {artist}', { artist: esc(d.because.artist) })}</h2></div><div class="grid row1">${d.because.related.map((n) => artistCard(n, t('Artist'))).join('')}</div></section>`;
  }
  return h;
}
const findMix = (id) => { const d = cachedMixes(); return d && d.mixes.find((m) => m.id === id); };
export function playMix(id, shuffle = false) {
  const m = findMix(id);
  if (!m) return;
  playContext(addTracks(m.songs.map(itemOf)), null, shuffle ? { shuffle: true } : {});
}

export function mix(args) {
  const id = decodeURIComponent(args[0] || '');
  const m = findMix(id);
  const total = m ? m.songs.reduce((a, s) => a + (s.duration || 0), 0) : 0;
  const title = m ? tMsg(m.title) : '';
  const fs = m ? (title.length <= 12 ? 96 : title.length <= 20 ? 72 : title.length <= 32 ? 54 : 40) : 54;
  return {
    hero: m && m.covers[0] || null,
    html: () => (m ? `<div id="mixpage"><div class="hero">${cov(m.covers, '')}<div class="meta"><div class="kind">${t('Mix')}</div><h1 style="--fs:${fs}px">${esc(title)}</h1>
        <div class="desc">${esc(tMsg(m.sub))}</div>
        <div class="stats"><b>${t('For {name}', { name: esc(user()) })}</b><span class="rest"> • ${plural(m.songs.length, '{n} song', '{n} songs')}${total ? ', ' + fmtLong(total) : ''} • ${t('changes daily')}</span></div></div></div>
      <div class="actions"><button class="fab" id="mx-play" aria-label="${t('Play')}">${I.play}</button>
        <button class="icon-btn" id="mx-shuffle" title="${t('Shuffle')}" aria-label="${t('Shuffle')}" style="width:44px;height:44px">${I.shuffle}</button>
        <button class="btn" id="mx-save">${I.plus} ${t('Save as playlist')}</button></div>
      <div id="mx-rows">${m.songs.map(catRow).join('')}</div></div>`
      : `<div id="mixpage"><div class="muted" style="padding:24px 0">${t('Loading mix…')}</div></div>`),
    mount: async (el) => {
      let mm = findMix(id);
      if (!mm) {
        try { await loadMixes(); } catch { /* below: not found */ }
        mm = findMix(id);
        const host = el.querySelector('#mixpage');
        if (!host) return;
        if (!mm) { host.innerHTML = `<div class="empty"><div class="big">${I.note}</div><h3>${t('This mix is no longer available today')}</h3><a class="btn" href="#/">${t('Go to Home')}</a></div>`; return; }
        el.innerHTML = mix([encodeURIComponent(id)]).html();
      }
      window.__catResults = () => mm.songs;
      fillCovers(el);
      const q = (s) => el.querySelector(s);
      if (q('#mx-play')) q('#mx-play').addEventListener('click', () => playMix(id));
      if (q('#mx-shuffle')) q('#mx-shuffle').addEventListener('click', () => playMix(id, true));
      if (q('#mx-save')) q('#mx-save').addEventListener('click', () => {
        const name = `${tMsg(mm.title)} · ${new Date().toLocaleDateString(locale(), { day: 'numeric', month: 'short' })}`;
        createPlaylist({ name, trackIds: addTracks(mm.songs.map(itemOf)) });
        toast(t('Playlist “{name}” saved', { name }), 'ok');
      });
    },
  };
}

const plCard = (p) => `<a class="card" href="#/playlist/${p.id}" data-drop-pl="${p.id}">${plCover(p, '')}<div class="t ellip">${esc(p.name)}</div>
  <div class="s">${plural(p.trackIds.length, '{n} song', '{n} songs')}${p.desc ? ' · ' + esc(p.desc) : ''}</div>
  <button class="fab" data-act="pl-play" data-pl="${p.id}" aria-label="${t('Play')}">${I.play}</button></a>`;

// ================================================================== Search

const sq = { q: '', tab: 'all', yt: { q: '', status: 'idle', results: [], err: '' }, cat: { q: '', total: 0, results: [] }, alb: { q: '', items: [] } };
export function setSearchTab(k) { sq.tab = k; if (window.__searchPaint) window.__searchPaint(); }

function matchTracks(q) {
  const toks = norm(q).split(' ').filter(Boolean);
  if (!toks.length) return [];
  return libTracks().filter((t) => {
    const hay = norm(`${t.title} ${t.artist} ${t.album}`);
    return toks.every((x) => hay.includes(x));
  });
}

function ytRow(r, i) {
  return `<div class="row yt" data-i="${i}" data-vid="${esc(r.videoId)}" style="grid-template-columns:40px minmax(0,1fr) 56px 36px 36px">
    <div class="idx"><span class="n">${i + 1}</span><button class="rowplay" data-act="yt-play" aria-label="${t('Play')}">${I.play}</button></div>
    <div class="ti" data-act="yt-play">${cov(r.cover, 's40')}<div style="min-width:0"><div class="nm"><span class="txt">${esc(r.cTitle || r.title)}</span><span class="badge yt">YT</span></div><div class="ar ellip">${esc(r.cArtist || r.channel)}</div></div></div>
    <div class="du">${fmtTime(r.duration)}</div>
    <button class="icon-btn" data-act="yt-add" title="${t('Save to library / playlist')}" aria-label="${t('Save')}">${I.plus}</button><span></span></div>`;
}

// results from the built-in song catalog (search only, not the library)
export function catRow(r, i) {
  return `<div class="row yt" data-i="${i}" data-cat="${i}" style="grid-template-columns:40px minmax(0,1fr) 56px 36px 36px">
    <div class="idx"><span class="n">${i + 1}</span><button class="rowplay" data-act="cat-play" aria-label="${t('Play')}">${I.play}</button></div>
    <div class="ti" data-act="cat-play">${covAuto(r.cover, 's40', r.artist, r.title)}<div style="min-width:0"><div class="nm"><span class="txt">${esc(r.title)}</span>${r.year ? `<span class="badge">${r.year}</span>` : ''}</div><div class="ar ellip">${esc(r.artist)}${r.album ? ' · ' + esc(r.album) : ''}</div></div></div>
    <div class="du">${r.duration ? fmtTime(r.duration) : ''}</div>
    <button class="icon-btn" data-act="cat-add" title="${t('Save to library / playlist')}" aria-label="${t('Save')}">${I.plus}</button><span></span></div>`;
}

export function search(args, query) {
  sq.q = query.q != null ? query.q : ''; // without ?q= the page shows "browse" + search history
  const SEARCH_TABS = [['all', t('All')], ['songs', t('Songs')], ['artists', t('Artists')], ['albums', t('Albums')], ['playlists', t('Playlists')]];
  const albumCard = (a) => `<a class="card" href="#/calbum?artist=${encodeURIComponent(a.artist)}&album=${encodeURIComponent(a.album)}">${cov(a.cover, '')}<div class="t ellip">${esc(a.album)}</div><div class="s">${a.year ? a.year + ' • ' : ''}${esc(a.artist)}</div></a>`;
  const miniLib = (x, i) => `<div class="row yt" data-id="${esc(x.id)}" data-ctx="search" data-i="${i}" draggable="true" style="grid-template-columns:40px minmax(0,1fr) 56px 36px">
    <div class="idx"><span class="n">${i + 1}</span><button class="rowplay" data-act="row-play" aria-label="${t('Play')}">${I.play}</button></div>
    <div class="ti" data-act="row-play">${cov(x.cover, 's40')}<div style="min-width:0"><div class="nm"><span class="txt">${esc(x.title)}</span></div><div class="ar ellip">${esc(x.artist)}</div></div></div>
    <div class="du">${x.duration ? fmtTime(x.duration) : ''}</div><span></span></div>`;
  const body = () => {
    const q = sq.q.trim();
    if (!q) {
      const hist = queryHistory();
      const bd = cachedBrowse();
      return `${hist.length ? `<section class="shelf"><div class="shelfhead"><h2>${t('Recent searches')}</h2><button class="btn sm" data-act="qhist-clear">${t('Clear history')}</button></div>
        <div class="chips">${hist.map((h) => `<a class="chip" href="#/search?q=${encodeURIComponent(h)}">${esc(h)}</a>`).join('')}</div></section>` : ''}
        <section class="shelf"><h2>${t('Browse all')}</h2><div id="browse-box">${bd ? tilesHtml(bd.categories) : `<div class="muted" style="padding:12px 0">${t('Loading …')}</div>`}</div></section>`;
    }
    if (/(spotify\.com|spotify:|youtu\.be|youtube\.com)/i.test(q)) {
      return `<div class="panel"><h3>${t('That looks like a link')}</h3><p class="muted">${t('Do you want to import it?')}</p>
        <a class="btn primary" href="#/import?link=${encodeURIComponent(q)}">${I.import} ${t('Import link')}</a></div>`;
    }
    const nq = norm(q);
    const hits = matchTracks(q);
    const pls = S.data.playlists.filter((p) => norm(p.name).includes(nq));
    lists.search = hits.map((t) => t.id);
    const y = sq.yt;
    const c = sq.cat;
    const cc = q.length >= 2 && c.q === q; // catalog results belong to this search
    const arts = cc && c.artists ? c.artists : [];
    const albs = sq.alb.q === q ? sq.alb.items : [];
    const tabsHtml = `<div class="chips stabs">${SEARCH_TABS.map(([k, l]) => `<button class="chip ${sq.tab === k ? 'on' : ''}" data-act="search-tab" data-v="${k}">${l}</button>`).join('')}</div>`;
    let ytHtml = '';
    if (q.length >= 2) {
      ytHtml = `<section class="shelf"><h2>${t('On YouTube')}</h2>`;
      if (y.q !== q || y.status === 'loading') ytHtml += `<div class="muted" style="padding:12px 0">${t('Searching…')}</div>`;
      else if (y.status === 'error') ytHtml += `<div class="errbox">${esc(y.err)}</div>`;
      else if (!y.results.length) ytHtml += `<div class="muted" style="padding:12px 0">${t('No results.')}</div>`;
      else ytHtml += y.results.map(ytRow).join('');
      ytHtml += '</section>';
    }
    let catHtml = '';
    if (cc && c.results.length) {
      catHtml = `<section class="shelf"><h2>${t('From the song catalog')} <span class="muted" style="font-weight:500;font-size:14px">· ${plural(c.total, '{n} results', '{n} results')}</span></h2>${c.results.map(catRow).join('')}
        ${c.results.length < c.total ? `<div style="padding:10px 0"><button class="btn sm" data-act="cat-more">${t('Show more')}</button></div>` : ''}</section>`;
    }
    const libHtml = hits.length ? `<section class="shelf"><h2>${t('From your library')}</h2>${hits.slice(0, 50).map((t, i) => trackRow(t, i, { ctx: 'search' })).join('')}</section>` : '';
    const artShelf = (grid) => (arts.length ? `<section class="shelf"><h2>${t('Artists')}</h2><div class="grid ${grid ? '' : 'row1'}">${arts.map((a) => artistCard(a.name, t('Artist'))).join('')}</div></section>` : '');
    const albShelf = (grid) => (albs.length ? `<section class="shelf"><h2>${t('Albums')}</h2><div class="grid ${grid ? '' : 'row1'}">${albs.map(albumCard).join('')}</div></section>` : '');
    const plShelf = pls.length ? `<section class="shelf"><h2>${t('Playlists')}</h2><div class="grid">${pls.map(plCard).join('')}</div></section>` : '';
    const none = `<div class="muted" style="padding:16px 0">${t((cc || q.length < 2) ? 'Nothing found.' : 'Searching…')}</div>`;
    if (sq.tab === 'songs') return tabsHtml + (libHtml + catHtml + ytHtml);
    if (sq.tab === 'artists') return tabsHtml + (artShelf(true) || none);
    if (sq.tab === 'albums') return tabsHtml + (albShelf(true) || none);
    if (sq.tab === 'playlists') return tabsHtml + (plShelf || none);
    // All: top result + four songs, then artists, albums, playlists and YouTube
    let top = '';
    const a0 = arts[0];
    if (a0 && (norm(a0.name) === nq || norm(a0.name).startsWith(nq))) {
      top = `<a class="topcard" href="#/artist/${encodeURIComponent(a0.name)}">${artistCircle(a0.name, '')}<div class="tc-t">${esc(a0.name)}</div><div class="tc-s"><span class="vcheck">${I.verified}</span> ${t('Artist')}</div></a>`;
    } else if (hits[0]) {
      const h = hits[0];
      top = `<div class="topcard" data-act="top-play" data-lib="${esc(h.id)}">${cov(h.cover, '')}<div class="tc-t ellip">${esc(h.title)}</div><div class="tc-s ellip">${t('Song')} • ${esc(h.artist)}</div><span class="fab">${I.play}</span></div>`;
    } else if (cc && c.results[0]) {
      const r = c.results[0];
      top = `<div class="topcard" data-act="top-play" data-cat="0">${covAuto(r.cover, '', r.artist, r.title)}<div class="tc-t ellip">${esc(r.title)}</div><div class="tc-s ellip">${t('Song')} • ${esc(r.artist)}</div><span class="fab">${I.play}</span></div>`;
    }
    const mini = [];
    hits.slice(0, 4).forEach((t, i) => mini.push(miniLib(t, i)));
    if (cc) c.results.slice(0, Math.max(0, 4 - mini.length)).forEach((r, i) => mini.push(catRow(r, i)));
    const topgrid = top || mini.length ? `<div class="topgrid">${top ? `<div><h2 class="tg-h">${t('Top result')}</h2>${top}</div>` : ''}<div><h2 class="tg-h">${t('Songs')}</h2>${mini.join('') || `<div class="muted">${t('Searching…')}</div>`}${hits.length + (cc ? c.results.length : 0) > 4 ? `<div style="padding:8px 0"><button class="btn sm" data-act="search-tab" data-v="songs">${t('All songs')}</button></div>` : ''}</div></div>` : '';
    return tabsHtml + topgrid + artShelf(false) + albShelf(false) + plShelf + ytHtml + (!topgrid && !arts.length && !albs.length && !plShelf && cc ? none : '');
  };
  // the catalog is local and fast → almost no delay; "more" appends the next results.
  const loadCat = async (more = false) => {
    const q = sq.q.trim();
    if (q.length < 2 || /(spotify|youtu)/i.test(q)) return;
    const offset = more && sq.cat.q === q ? sq.cat.results.length : 0;
    try {
      const r = await api(`/api/catalog/search?q=${encodeURIComponent(q)}&limit=30&offset=${offset}`);
      if (sq.q.trim() !== q) return;
      sq.cat = { q, total: r.total, results: offset ? sq.cat.results.concat(r.results) : r.results, artists: offset ? sq.cat.artists : [] };
      paint();
      if (!offset) {
        api('/api/catalog/albums?q=' + encodeURIComponent(q)).then((ar) => { if (sq.q.trim() === q) { sq.alb = { q, items: ar.albums || [] }; paint(); } }).catch(() => { /* albums are only an extra */ });
        try {
          const sg = await api('/api/catalog/suggest?q=' + encodeURIComponent(q));
          if (sq.q.trim() === q && sq.cat.q === q) {
            sq.cat.artists = sg.artists.slice(0, 6);
            sg.artists.forEach((a) => { if (a.img) seedImgs({ [a.name]: { img: a.img, fans: 0 } }); });
            paint();
            loadImgs(sg.artists.map((a) => a.name));
          }
        } catch { /* without the artist shelf */ }
      }
    } catch { /* the catalog is only an extra */ }
  };
  const runCat = debounce(() => loadCat(false), 200);
  const rememberSoon = debounce(() => rememberQuery(sq.q), 2500); // search history: only what stays in the field for a moment
  window.__catResults = () => sq.cat.results;
  window.__catMore = () => loadCat(true);
  // the search field in the header calls this (without rebuilding the page)
  window.__setSearch = (q) => {
    sq.q = q;
    history.replaceState(null, '', '#/search' + (q ? '?q=' + encodeURIComponent(q) : ''));
    paint(); runCat(); run(); rememberSoon();
  };
  const run = debounce(async () => {
    const q = sq.q.trim();
    if (q.length < 2 || /(spotify|youtu)/i.test(q) || sq.yt.q === q) return;
    sq.yt = { q, status: 'loading', results: [], err: '' };
    paint();
    try {
      const r = await api('/api/yt/search?music=1&q=' + encodeURIComponent(q));
      if (sq.q.trim() !== q) return;
      sq.yt = { q, status: 'done', results: r.results, err: '' };
    } catch (e) {
      if (sq.q.trim() !== q) return;
      sq.yt = { q, status: 'error', results: [], err: e.message };
    }
    paint();
  }, 600);
  let host = null;
  const paint = () => { if (host) { const el = host.querySelector('#search-results'); if (el) { el.innerHTML = body(); fillCovers(el); } } };
  window.__searchPaint = paint;
  window.__ytResults = () => sq.yt.results;
  return {
    html: () => `<div id="search-results">${body()}</div>`,
    mount: (el) => {
      host = el;
      // searching happens in the search field at the top (#topq, see window.__setSearch)
      const tq = document.querySelector('#topq');
      if (tq && document.activeElement !== tq && !tq.value) tq.focus();
      loadCat(false);
      run();
      if (query.q != null && sq.q.trim().length >= 2) rememberSoon();
      if (!sq.q.trim()) loadBrowse().then(() => { if (!sq.q.trim()) paint(); }).catch(() => {});
    },
    update: (el) => { host = el; paint(); },
  };
}

// ================================================================== Library

onImgs(() => { if (location.hash.startsWith('#/search') && window.__searchPaint) window.__searchPaint(); });

let libTab = 'playlists';

export function library(args, query) {
  if (query.tab) libTab = query.tab;
  return {
    html: () => {
      const tabs = [['playlists', 'Playlists'], ['artists', 'Artists'], ['albums', 'Albums'], ['songs', 'Songs']];
      const chips = `<div class="chips">${tabs.map(([k, l]) => `<button class="chip ${libTab === k ? 'on' : ''}" data-act="lib-tab" data-tab="${k}">${t(l)}</button>`).join('')}</div>`;
      const head = `<div class="row-flex" style="justify-content:space-between;margin-top:8px"><h1 class="sec-title" style="font-size:30px;margin:0">${t('Your Library')}</h1>
        <div class="row-flex"><button class="btn sm" data-act="new-playlist">${I.plus} ${t('Playlist')}</button><a class="btn sm primary" href="#/import">${I.import} ${t('Import')}</a></div></div>`;
      if (libTab === 'playlists') {
        return `${head}${chips}<div class="grid">
          <a class="card" href="#/liked">${likedCover('')}<div class="t">${t('Liked Songs')}</div><div class="s">${plural(S.data.liked.length, '{n} song', '{n} songs')}</div></a>
          ${S.data.playlists.map(plCard).join('')}</div>
          ${S.data.playlists.length ? '' : `<p class="muted" style="margin-top:20px">${t('No playlists yet. Create one or import your Spotify playlists.')}</p>`}`;
      }
      if (libTab === 'artists') {
        const a = artistsIndex();
        return `${head}${chips}${a.length ? `<div class="grid">${a.map(([n, ids]) => `<a class="card" href="#/artist/${encodeURIComponent(n)}">${artistCover(n, '')}<div class="t ellip">${esc(n)}</div><div class="s">${plural(ids.length, '{n} song', '{n} songs')}</div></a>`).join('')}</div>` : `<div class="empty">${t('No artists yet.')}</div>`}`;
      }
      if (libTab === 'albums') {
        const a = albumsIndex();
        return `${head}${chips}${a.length ? `<div class="grid">${a.map(([n, ids]) => { const t = getTrack(ids[0]); return `<a class="card" href="#/album/${encodeURIComponent(n)}">${cov(t && t.cover, '')}<div class="t ellip">${esc(n)}</div><div class="s">${esc(t ? t.artist : '')}</div></a>`; }).join('')}</div>` : `<div class="empty">${t('No albums yet (Spotify imports via album links include album names).')}</div>`}`;
      }
      const all = libTracks().sort((a, b) => b.added - a.added);
      lists.songs = all.map((t) => t.id);
      return `${head}${chips}${all.length ? `${tableHead()}${all.slice(0, 600).map((t, i) => trackRow(t, i, { ctx: 'songs' })).join('')}${all.length > 600 ? `<p class="muted" style="padding:14px">${t('Showing the newest 600 of {n} songs – use search for the rest.', { n: all.length })}</p>` : ''}` : emptyLibrary()}`;
    },
  };
}

// ================================================================== Recommended songs (below playlists)

const recoState = {}; // ctx → { status, items, token }

const recoRow = (r, i) => `<div class="row yt" data-i="${i}" data-reco="${i}" style="grid-template-columns:40px minmax(0,1fr) 56px 118px">
    <div class="idx"><span class="n">${i + 1}</span><button class="rowplay" data-act="reco-play" aria-label="${t('Play')}">${I.play}</button></div>
    <div class="ti" data-act="reco-play">${cov(r.cover, 's40')}<div style="min-width:0"><div class="nm"><span class="txt">${esc(r.title)}</span></div><div class="ar ellip">${esc(r.artist)}${r.album ? ' · ' + esc(r.album) : ''}</div></div></div>
    <div class="du">${r.duration ? fmtTime(r.duration) : ''}</div>
    <button class="btn sm" data-act="reco-add" title="${t('Add to playlist')}" style="padding:0 12px;justify-self:end">${t('Add')}</button></div>`;

function paintReco(el, ctx) {
  const box = el.querySelector('#reco-box');
  const st = recoState[ctx];
  if (!box || !st) return;
  let inner;
  const note = (s) => `<div class="muted" style="padding:12px 0">${t(s)}</div>`;
  if (st.status === 'loading') inner = note('Finding matching songs…');
  else if (st.status === 'error') inner = note('Recommendations are not available right now.');
  else if (!st.items.length) inner = note('No recommendations yet – add a few songs first.');
  else inner = st.items.map(recoRow).join('');
  box.innerHTML = `<section class="shelf" style="margin-top:26px"><div class="row-flex" style="justify-content:space-between"><h2>${t('Recommended songs')}</h2><button class="btn sm" data-act="reco-refresh" data-ctx="${esc(ctx)}">${t('Refresh')}</button></div>
    <div class="muted" style="margin:-4px 0 8px">${t('Based on the songs in this list – in the same style.')}</div>${inner}</section>`;
}

export async function loadReco(el, ctx, ids) {
  const st = (recoState[ctx] ||= { status: 'idle', items: [] });
  const tracks = ids.map(getTrack).filter(Boolean);
  if (!tracks.length) { st.status = 'done'; st.items = []; paintReco(el, ctx); return; }
  st.status = 'loading';
  paintReco(el, ctx);
  const my = (st.token = Math.random());
  try {
    const pick = tracks.length > 25 ? tracks.slice().sort(() => Math.random() - 0.5).slice(0, 25) : tracks;
    const r = await api('/api/recommend', { method: 'POST', body: {
      seeds: pick.map((t) => ({ artist: t.artist, title: t.title })),
      exclude: tracks.map((t) => ({ artist: t.artist, title: t.title })), limit: 12 } });
    if (st.token !== my) return;
    st.items = r.results || [];
    st.status = 'done';
  } catch { if (st.token === my) { st.status = 'error'; st.items = []; } }
  const host = document.querySelector('#view');
  if (host && host.querySelector('#reco-box')) paintReco(host, ctx);
}

export const recoItems = (ctx) => (recoState[ctx] ? recoState[ctx].items : []);
export function recoRemove(ctx, i) {
  const st = recoState[ctx];
  if (!st) return;
  st.items.splice(i, 1);
  const host = document.querySelector('#view');
  if (host) paintReco(host, ctx);
}
export function recoRefresh(ctx) {
  const host = document.querySelector('#view');
  const l = lists[ctx];
  if (host && l) loadReco(host, ctx, l);
}

// when the page opens: show recommendations already loaded right away, otherwise fetch them
export function showReco(el, ctx, ids) {
  const st = recoState[ctx];
  if (st && st.status === 'done' && st.items.length) paintReco(el, ctx);
  else loadReco(el, ctx, ids);
}

// ================================================================== List view (playlist, artist, album, liked songs)

const listState = {}; // ctx → { sort, filter }
const SORTS = [
  ['custom', 'Custom order'], ['title', 'Title'], ['artist', 'Artist'], ['album', 'Album'],
  ['added', 'Recently added'], ['duration', 'Duration'],
];

function sortIds(ids, st) {
  let tr = ids.map((id) => ({ id, t: getTrack(id) })).filter((x) => x.t);
  const f = norm(st.filter);
  if (f) tr = tr.filter(({ t }) => norm(`${t.title} ${t.artist} ${t.album}`).includes(f));
  const cmp = {
    title: (a, b) => a.t.title.localeCompare(b.t.title, locale()),
    artist: (a, b) => (a.t.artist || '').localeCompare(b.t.artist || '', locale()) || (a.t.album || '').localeCompare(b.t.album || '', locale()),
    album: (a, b) => (a.t.album || '').localeCompare(b.t.album || '', locale()),
    added: (a, b) => b.t.added - a.t.added,
    duration: (a, b) => (b.t.duration || 0) - (a.t.duration || 0),
  }[st.sort];
  if (cmp) tr.sort(cmp);
  return tr.map((x) => x.id);
}

function listView({ kind, title, desc = '', covers, ids, ctx, playlist = null, likedCovers = false, reco = false }) {
  const st = (listState[ctx] ||= { sort: 'custom', filter: '' });
  const total = ids.reduce((s, id) => s + ((getTrack(id) && getTrack(id).duration) || 0), 0);
  const count = ids.filter(getTrack).length;
  // Spotify only sent the first 100 songs during the import → add the rest with an export file
  const partialHtml = playlist && playlist.source && playlist.source.partial
    ? `<div class="statusbar"><span>${t('Spotify only sent the first 100 songs of this playlist. If it has more, you can add the rest.')}</span><div class="grow"></div><button class="btn sm primary" data-act="pl-complete" data-pl="${playlist.id}">${t('Add the rest')}</button><button class="icon-btn" data-act="pl-complete-hide" data-pl="${playlist.id}" title="${t('Hide (the playlist is complete)')}" aria-label="${t('Hide note')}">${I.close}</button></div>`
    : '';
  const statusHtml = () => partialHtml + resolveHtml();
  const resolveHtml = () => {
    const open = ids.filter((id) => getTrack(id) && !getTrack(id).src);
    if (bulk.running) {
      const pct = bulk.total ? Math.round((bulk.done / bulk.total) * 100) : 0;
      return `<div class="statusbar"><span>${t('Matching songs…')} ${bulk.done}/${bulk.total}${bulk.failed ? ` (${t('{n} without a match', { n: bulk.failed })})` : ''}${bulk.lastError ? ` – ${t('last:')} ${esc(bulk.lastError)}` : ''}</span><div class="progressbar"><i style="width:${pct}%"></i></div><button class="btn sm" data-act="resolve-cancel">${t('Stop')}</button></div>`;
    }
    if (open.length) return `<div class="statusbar"><span>${plural(open.length, '{n} song has no YouTube source yet (otherwise this happens the first time it plays).', '{n} songs have no YouTube source yet (otherwise this happens the first time they play).')}</span><div class="grow"></div><button class="btn sm primary" data-act="resolve-list" data-ctx="${esc(ctx)}">${t('Match now')}</button></div>`;
    return '';
  };
  const rowsHtml = () => {
    const shown = sortIds(ids, st);
    lists[ctx] = shown;
    if (!shown.length) return `<div class="empty">${st.filter ? t('No results.') : (playlist ? t('This playlist is empty.') + '<br>' + t('Add songs via ⋯ → “Add to playlist” or by importing.') : t('Nothing here yet.'))}</div>`;
    const drag = playlist && st.sort === 'custom' && !st.filter;
    return shown.map((id, i) => trackRow(getTrack(id), i, { ctx, playlistId: playlist ? playlist.id : null, drag })).join('');
  };
  const heroUrl = (playlist && playlist.cover) || (ids.map(getTrack).find((t) => t && t.cover) || {}).cover || null;
  const fs = title.length <= 12 ? 96 : title.length <= 20 ? 72 : title.length <= 32 ? 54 : 40;
  const prof = S.data.profile;
  const ava = `<span class="ava" style="${prof.avatar ? bg(prof.avatar) : `background:${esc(prof.color || 'var(--accent)')}`}">${prof.avatar ? '' : esc((user()[0] || '?').toUpperCase())}</span>`;
  const syncInfo = playlist && playlist.source ? ` · ${t('linked to {src}', { src: playlist.source.kind === 'spotify' ? 'Spotify' : 'YouTube' })}` : '';
  return {
    hero: heroUrl,
    html: () => `<div class="hero">${covers}<div class="meta"><div class="kind">${esc(t(kind))}</div><h1 style="--fs:${fs}px">${esc(title)}</h1>
        ${desc ? `<div class="desc">${esc(desc)}</div>` : ''}
        <div class="stats">${ava}<b>${esc(user())}</b><span class="rest"> • ${plural(count, '{n} song', '{n} songs')}${total ? ', ' + fmtLong(total) : ''}${syncInfo}</span></div></div></div>
      <div class="actions">
        <button class="fab" data-act="list-play" data-ctx="${esc(ctx)}" aria-label="${t('Play')}">${I.play}</button>
        <button class="icon-btn" data-act="list-shuffle" data-ctx="${esc(ctx)}" title="${t('Shuffle')}" aria-label="${t('Shuffle')}" style="width:44px;height:44px">${I.shuffle}</button>
        ${playlist ? `<button class="icon-btn" data-act="pl-menu" data-pl="${playlist.id}" aria-label="${t('More')}" style="width:44px;height:44px">${I.more}</button>` : ''}
        ${playlist && ids.some((id) => getTrack(id) && !(getTrack(id).src && getTrack(id).src.type === 'local')) ? `<button class="btn sm" data-act="pl-match" data-pl="${playlist.id}" title="${t('Play songs from your own music files instead of YouTube')}">${t('Match own files')}</button>` : ''}
        <div class="grow"></div>
        <input type="search" id="lf" placeholder="${t('Filter list')}" value="${esc(st.filter)}" style="width:190px;height:36px;border-radius:999px">
        <select id="ls" style="width:auto;height:36px;border-radius:999px;padding:0 12px">${SORTS.map(([k, l]) => `<option value="${k}" ${st.sort === k ? 'selected' : ''}>${t(l)}</option>`).join('')}</select>
      </div>
      <div id="list-status">${statusHtml()}</div>
      ${tableHead()}<div id="rows">${rowsHtml()}</div><div id="reco-box"></div>`,
    mount: (el) => {
      const rows = el.querySelector('#rows');
      el.querySelector('#lf').addEventListener('input', debounce((e) => { st.filter = e.target.value; rows.innerHTML = rowsHtml(); }, 150));
      el.querySelector('#ls').addEventListener('change', (e) => { st.sort = e.target.value; rows.innerHTML = rowsHtml(); });
      if (reco) showReco(el, ctx, ids);
    },
    update: (el, kindEv) => {
      const stEl = el.querySelector('#list-status');
      if (stEl) stEl.innerHTML = statusHtml();
      if (kindEv !== 'bulk') { const rows = el.querySelector('#rows'); if (rows) rows.innerHTML = rowsHtml(); }
    },
  };
}

export function playlist(args) {
  const p = getPlaylist(args[0]);
  if (!p) return { html: () => `<div class="empty"><div class="big">${I.note}</div><h3>${t('Playlist not found')}</h3><a class="btn" href="#/library">${t('Go to library')}</a></div>` };
  return listView({ kind: 'Playlist', title: p.name, desc: p.desc, covers: plCover(p, ''), ids: p.trackIds, ctx: 'pl:' + p.id, playlist: p, reco: true });
}

export function liked() {
  return listView({ kind: 'Playlist', title: t('Liked Songs'), covers: likedCover(''), ids: S.data.liked, ctx: 'liked', reco: true });
}

// ================================================================== Artist page (profile) + catalog album

const compact = (n) => n.toLocaleString(locale(), { notation: 'compact', maximumFractionDigits: 1 });

// round artist image (photo if known, otherwise the initial)
export function artistCircle(name, size = '') {
  const img = artistImg(name);
  if (img) return `<div class="cov ${size}" style="${bg(sizeImg(img, 250))};border-radius:50%"></div>`;
  return artistCover(name, size);
}
export const artistCard = (n, sub) => `<a class="card round" href="#/artist/${encodeURIComponent(n)}">${artistCircle(n, '')}<div class="t ellip">${esc(n)}</div><div class="s">${esc(sub)}</div></a>`;
const itemOf = (r) => ({ title: r.title, artist: r.artist, album: r.album, duration: r.duration, cover: r.cover || null, lib: false });

export function artist(args) {
  const name = decodeURIComponent(args[0] || '');
  const libIds = (artistsIndex().find(([n]) => n === name) || [name, []])[1];
  const ctx = 'artist:' + name;
  let prof = { name, total: 0, songs: [], albums: [], related: [], img: '', fans: 0 };
  let showAll = false;
  const body = () => {
    const songs = showAll ? prof.songs : prof.songs.slice(0, 5);
    window.__catResults = () => prof.songs;
    lists[ctx] = libIds;
    let h = '';
    if (prof.songs.length) {
      h += `<section class="shelf"><h2>${t('Popular')}</h2>${songs.map(catRow).join('')}${prof.songs.length > 5 ? `<button class="btn sm" data-act="art-more" style="margin-top:8px">${t(showAll ? 'Show less' : 'Show more')}</button>` : ''}</section>`;
    }
    if (libIds.length) {
      h += `<section class="shelf"><h2>${t('From your library')}</h2>${libIds.slice(0, 50).map((id, i) => trackRow(getTrack(id), i, { ctx })).join('')}</section>`;
    }
    if (prof.albums.length) {
      h += `<section class="shelf"><div class="shelfhead"><h2>${t('Discography')}</h2></div><div class="grid row1">${prof.albums.map((a) => `<a class="card" href="#/calbum?artist=${encodeURIComponent(name)}&album=${encodeURIComponent(a.album)}">${cov(a.cover, '')}<div class="t ellip">${esc(a.album)}</div><div class="s">${a.year ? a.year + ' • ' : ''}${t('Album')}</div></a>`).join('')}</div></section>`;
    }
    if (prof.related.length) {
      h += `<section class="shelf"><div class="shelfhead"><h2>${t('Fans also like')}</h2></div><div class="grid row1">${prof.related.map((n) => artistCard(n, t('Artist'))).join('')}</div></section>`;
    }
    if (!h) h = `<div class="empty"><div class="big">${I.note}</div><h3>${t('Nothing here for this artist yet')}</h3><p>${t('Search for their songs to listen to or save them.')}</p></div>`;
    return h;
  };
  const heroHtml = () => {
    const fs = name.length <= 12 ? 96 : name.length <= 20 ? 72 : name.length <= 32 ? 54 : 40;
    const img = prof.img ? sizeImg(prof.img, 1000) : '';
    return `<div class="art-hero ${img ? 'has-img' : ''}" style="${img ? bg(img) : ''}"><div class="art-in"><div class="art-kind"><span class="vcheck">${I.verified}</span> ${t('Artist')}</div>
      <h1 style="--fs:${fs}px">${esc(prof.name || name)}</h1>
      <div class="art-fans">${prof.fans ? t('{n} fans', { n: compact(prof.fans) }) : (prof.total ? t('{n} songs in the catalog', { n: prof.total }) : '')}</div></div></div>`;
  };
  const actionsHtml = () => `<div class="actions"><button class="fab" data-act="art-play" aria-label="${t('Play')}" ${prof.songs.length || libIds.length ? '' : 'disabled'}>${I.play}</button>
    <button class="icon-btn" data-act="art-shuffle" aria-label="${t('Shuffle')}" title="${t('Shuffle')}">${I.shuffle}</button>
    <button class="btn art-follow ${isFollowing(name) ? 'on' : ''}" data-act="art-follow" data-name="${esc(name)}">${t(isFollowing(name) ? 'Following' : 'Follow')}</button>
    <button class="btn" data-act="art-radio" data-name="${esc(name)}" title="${t('Endless similar songs')}">${I.radio} ${t('Radio')}</button></div>`;
  const paintAll = (el) => {
    const host = el.querySelector('#artist-page');
    if (!host) return;
    host.innerHTML = heroHtml() + actionsHtml() + `<div id="art-body">${body()}</div>`;
    fillCovers(host);
    loadImgs(prof.related).then(() => { const b = el.querySelector('#art-body'); if (b && el.querySelector('#artist-page')) { b.innerHTML = body(); fillCovers(b); } });
  };
  window.__artistPlay = (shuffle) => {
    const items = prof.songs.map(itemOf);
    const ids = items.length ? addTracks(items) : libIds;
    if (ids.length) playContext(ids, null, shuffle ? { shuffle: true } : {});
  };
  window.__artistMore = () => { showAll = !showAll; const b = document.querySelector('#art-body'); if (b) { b.innerHTML = body(); fillCovers(b); } };
  return {
    html: () => `<div id="artist-page" class="artist-page"><div class="art-hero"><div class="art-in"><div class="art-kind"><span class="vcheck">${I.verified}</span> ${t('Artist')}</div><h1 style="--fs:${name.length <= 12 ? 96 : name.length <= 20 ? 72 : 54}px">${esc(name)}</h1></div></div>${actionsHtml()}<div id="art-body"><div class="muted" style="padding:16px 0">${t('Loading profile…')}</div></div></div>`,
    mount: async (el) => {
      try {
        const r = await api('/api/artist?name=' + encodeURIComponent(name));
        prof = { ...prof, ...r };
        seedImgs({ [r.name || name]: r.img ? { img: r.img, fans: r.fans || 0 } : null });
      } catch { /* without a profile: library only */ }
      if (!document.querySelector('#artist-page')) return;
      paintAll(el);
    },
  };
}

// album from the catalog (songs not in the library yet)
export function calbum(args, query) {
  const artistName = query.artist || '';
  const albumName = query.album || '';
  let songs = [];
  const paint = () => {
    const host = document.querySelector('#calbum');
    if (!host) return;
    window.__catResults = () => songs;
    const year = (songs.find((s) => s.year) || {}).year;
    const total = songs.reduce((a, s) => a + (s.duration || 0), 0);
    host.innerHTML = `<div class="hero">${cov((songs.find((s) => s.cover) || {}).cover, '')}<div class="meta"><div class="kind">${t('Album')}</div><h1 style="--fs:${albumName.length <= 14 ? 72 : albumName.length <= 26 ? 54 : 40}px">${esc(albumName)}</h1>
      <div class="stats"><a href="#/artist/${encodeURIComponent(artistName)}"><b>${esc(artistName)}</b></a><span class="rest"> • ${year ? year + ' • ' : ''}${plural(songs.length, '{n} song', '{n} songs')}${total ? ', ' + fmtLong(total) : ''}</span></div></div></div>
      <div class="actions"><button class="fab" data-act="art-play" aria-label="${t('Play')}">${I.play}</button></div>
      ${songs.map(catRow).join('') || `<div class="muted" style="padding:12px 0">${t('Loading …')}</div>`}`;
    fillCovers(host);
  };
  window.__artistPlay = () => { if (songs.length) playContext(addTracks(songs.map(itemOf)), null); };
  return {
    html: () => `<div id="calbum"><div class="muted" style="padding:24px 0">${t('Loading album…')}</div></div>`,
    mount: async () => {
      try { songs = (await api(`/api/catalog/album?artist=${encodeURIComponent(artistName)}&album=${encodeURIComponent(albumName)}`)).songs || []; } catch { songs = []; }
      paint();
    },
  };
}

export function album(args) {
  const name = decodeURIComponent(args[0] || '');
  const ids = (albumsIndex().find(([n]) => n === name) || [name, []])[1];
  const t = ids[0] && getTrack(ids[0]);
  return listView({ kind: 'Album', title: name, covers: cov(t && t.cover, ''), ids, ctx: 'album:' + name });
}

// ================================================================== Import

const imp = { tab: 'link', link: '', groups: null, warning: '', busy: '', error: '', resolve: true, localAsPl: true, auto: false, pendingFetch: false, quick: pref('quick', false) };

export function importView(args, query) {
  if (args[0] === 'files') imp.tab = 'files';
  if (query.link) { imp.tab = 'link'; imp.link = query.link; imp.groups = null; imp.auto = query.auto === '1'; imp.pendingFetch = true; }
  const tabs = [['link', 'Link'], ['text', 'List'], ['files', 'File (CSV/JSON)'], ['local', 'Own music']].map(([k, l]) => [k, t(l)]);
  const preview = () => {
    if (!imp.groups) return '';
    const hasOpen = imp.groups.some((g) => g.tracks.some((t) => !t.ytId));
    return `<div class="panel"><h3>${t('Preview')}</h3>
      ${imp.groups.map((g, gi) => `<div class="previewcard" data-g="${gi}">
        <input type="checkbox" class="g-on" checked style="width:20px;height:20px;flex:none" aria-label="${t('Import')}">
        ${cov(g.cover || g.tracks.map((t) => t.cover).filter(Boolean).slice(0, 4), 's64')}
        <div style="flex:1;min-width:0"><input type="text" class="g-name" value="${esc(g.single ? t('Will be added to your library') : g.liked ? t('Liked Songs') : tMsg(g.name))}" ${g.liked || g.single ? 'disabled' : ''}>
        <div class="hint">${plural(g.tracks.length, '{n} song', '{n} songs')}${g.via ? ' · ' + t('via the public Spotify page') : ''} · ${t('e.g.')} ${esc(g.tracks.slice(0, 2).map((t) => (t.artist ? t.artist + ' – ' : '') + t.title).join(' · '))}</div></div></div>`).join('')}
      ${imp.warning ? `<div class="warnbox">${esc(imp.warning)}</div>` : ''}
      ${hasOpen ? `<label class="setrow" style="padding:6px 0"><span><b>${t('Match songs on YouTube automatically')}</b><div class="d">${t('Finds the matching studio version for each song (length, artist, topic channel). Runs in the background.')}</div></span><span class="switch"><input type="checkbox" id="imp-resolve" ${imp.resolve ? 'checked' : ''}><i></i></span></label>` : ''}
      <div class="row-flex" style="margin-top:8px"><button class="btn primary" data-act="imp-go">${I.import} ${t('Import')}</button><button class="btn" data-act="imp-cancel">${t('Discard')}</button></div></div>`;
  };
  const body = () => {
    const busy = imp.busy ? `<div class="muted" style="margin:14px 0">${I.spinner.replace('<svg', '<svg style="display:inline;width:18px;height:18px;vertical-align:-4px;animation:spin 1s linear infinite"')} ${esc(imp.busy)}</div>` : '';
    const err = imp.error ? `<div class="errbox">${esc(imp.error)}</div>` : '';
    if (imp.tab === 'link') {
      return `<div class="field"><label>${t('Spotify or YouTube link(s)')}</label>
        <textarea id="imp-link" style="min-height:100px;font-family:inherit" placeholder="https://open.spotify.com/playlist/…&#10;https://www.youtube.com/playlist?list=…&#10;https://youtu.be/…  ${t('(one link per line)')}">${esc(imp.link)}</textarea>
        <div class="hint">${t('In Spotify: open the playlist → ⋯ → Share → <b>Copy link</b> → click “Import from clipboard” here. The full share text is recognized too.')}</div></div>
        <div class="row-flex"><button class="btn primary" data-act="imp-paste" ${imp.busy ? 'disabled' : ''}>${t('Import from clipboard')}</button>
        <button class="btn" data-act="imp-fetch" ${imp.busy ? 'disabled' : ''}>${I.search} ${t('Load link from field')}</button></div>
        <label class="setrow"><span><b>${t('Import right away')}</b><div class="d">${t('Without preview – the playlist is created directly and the songs are matched.')}</div></span><span class="switch"><input type="checkbox" id="imp-quick" ${imp.quick ? 'checked' : ''}><i></i></span></label>${busy}${err}${preview()}`;
    }
    if (imp.tab === 'text') {
      return `<div class="field"><label>${t('Playlist name')}</label><input type="text" id="imp-tname" placeholder="${t('My list')}" value="${t('My list')}"></div>
        <div class="field"><label>${t('Songs – one per line')}</label><textarea id="imp-text" placeholder="Daft Punk - Get Lucky&#10;The Weeknd - Blinding Lights&#10;…"></textarea>
        <div class="hint">${t('Format “Artist - Title”. Each song is then searched on YouTube.')}</div></div>
        <button class="btn primary" data-act="imp-text">${t('Continue')}</button>${err}${preview()}`;
    }
    if (imp.tab === 'files') {
      return `<div class="drop" id="drop-csv"><div class="big">${I.import}</div><p><b>${t('Drag a CSV or JSON file here')}</b><br>${t('or')}</p><button class="btn" data-act="imp-pick-csv">${t('Choose file')}</button>
        <input type="file" id="csv-in" accept=".csv,.tsv,.json,.txt,.m3u,.m3u8" multiple hidden></div>
        <div class="panel" style="margin-top:16px"><h3>${t('Complete Spotify playlists (also &gt; 100 songs, Liked Songs)')}</h3>
          <ol style="margin:0;padding-left:20px;line-height:1.8"><li>${t('Open <b>exportify.net</b> and sign in with Spotify (official Spotify login).')}</li><li>${t('Download the playlists as <b>CSV</b> – including “Liked Songs”.')}</li><li>${t('Drag the CSV files in here. Everything is copied 1:1 (title, artist, length, album).')}</li></ol>
          <div class="hint" style="margin-top:8px">${t('Alternatively: Spotify data export (Account → Privacy → Download your data) – the JSON files <code>Playlist1.json</code> / <code>YourLibrary.json</code> work as well.')}</div></div>${busy}${err}${preview()}`;
    }
    return `<div class="drop" id="drop-audio"><div class="big">${I.note}</div><p><b>${t('Drag audio files here')}</b><br>MP3, M4A, FLAC, WAV, OGG, OPUS …</p>
        <div class="row-flex" style="justify-content:center"><button class="btn" data-act="imp-pick-audio">${t('Choose files')}</button><button class="btn" data-act="imp-pick-dir">${t('Choose a whole folder')}</button></div>
        <input type="file" id="audio-in" accept="audio/*,.mp3,.m4a,.flac,.ogg,.opus,.wav,.aac" multiple hidden>
        <input type="file" id="dir-in" webkitdirectory multiple hidden></div>
      <label class="setrow"><span><b>${t('Create as playlist')}</b><div class="d">${t('Title, artist and cover are read from the files.')}</div></span><span class="switch"><input type="checkbox" id="local-pl" ${imp.localAsPl ? 'checked' : ''}><i></i></span></label>
      <div class="field"><label>${t('Playlist name')}</label><input type="text" id="local-name" value="${t('My files')}"></div>
      <div id="uplist" class="uplist"></div>${err}`;
  };
  return {
    html: () => `<h1 class="sec-title" style="font-size:30px;margin-top:8px">${t('Import music')}</h1>
      <div class="tabs">${tabs.map(([k, l]) => `<button class="${imp.tab === k ? 'on' : ''}" data-act="imp-tab" data-tab="${k}">${l}</button>`).join('')}</div>
      <div id="imp-body">${body()}</div>`,
    mount: (el) => {
      importHooks.body = () => { const b = el.querySelector('#imp-body'); if (b) { b.innerHTML = body(); bindDrops(el); } };
      importHooks.imp = imp;
      bindDrops(el);
      if (imp.pendingFetch) {
        imp.pendingFetch = false;
        history.replaceState(null, '', '#/import'); // remove the link from the address so it doesn't trigger again
        const b = el.querySelector('[data-act="imp-fetch"]');
        if (b) b.click();
      }
    },
    update: () => {},
  };
}

export const importHooks = { body: () => {}, imp };
export { imp, fromText, parseImportFile };

function bindDrops(el) {
  for (const id of ['drop-csv', 'drop-audio']) {
    const d = el.querySelector('#' + id);
    if (!d) continue;
    ['dragenter', 'dragover'].forEach((ev) => d.addEventListener(ev, (e) => { e.preventDefault(); d.classList.add('over'); }));
    ['dragleave', 'drop'].forEach((ev) => d.addEventListener(ev, (e) => { e.preventDefault(); d.classList.remove('over'); }));
    d.addEventListener('drop', (e) => {
      const files = [...(e.dataTransfer.files || [])];
      if (files.length) document.dispatchEvent(new CustomEvent('sirtify-files', { detail: { kind: id === 'drop-csv' ? 'csv' : 'audio', files } }));
    });
  }
}

// ================================================================== Settings

export function settings() {
  const s = S.data.settings;
  const w = s.wallpaper;
  const unresolved = unresolvedIds().length;
  const stats = { tracks: Object.keys(S.data.tracks).length, pls: S.data.playlists.length };
  return {
    html: () => `<h1 class="sec-title" style="font-size:30px;margin-top:8px">${t('Settings')}</h1>

      <section class="panel"><h3>${t('Language')}</h3>
        <div class="row-flex">${[['en', 'English'], ['de', 'German']].map(([k, l]) => `<button class="btn ${getLang() === k ? 'primary' : ''}" data-act="set-lang" data-v="${k}">${l}</button>`).join('')}</div></section>

      <section class="panel"><h3>${t('Profile')}</h3>
        <div class="row-flex" style="gap:18px">
          <button class="avatar-btn" style="width:72px;height:72px;font-size:30px;${S.data.profile.avatar ? bg(S.data.profile.avatar) : `background:${esc(S.data.profile.color)}`}" data-act="avatar-upload" aria-label="${t('Change profile picture')}">${S.data.profile.avatar ? '' : esc((user()[0] || '?').toUpperCase())}</button>
          <div style="flex:1;min-width:200px"><div class="field" style="margin:0"><label>${t('Your name')}</label><input type="text" id="pf-name" value="${esc(user())}" maxlength="40"></div>
          <div class="hint">${t('Click the picture to choose a photo.')} ${S.data.profile.avatar ? `<a href="#" data-act="avatar-clear">${t('Remove photo')}</a>` : ''}</div></div>
        </div>
        <input type="file" id="avatar-in" accept="image/*" hidden></section>

      <section class="panel"><h3>${t('Design')}</h3>
        <div class="lbl" style="margin-bottom:8px">${t('Color scheme')}</div>
        <div class="themegrid">${THEMES.map((th) => `<button class="themeopt ${s.theme === th.id ? 'on' : ''}" data-act="set-theme" data-v="${th.id}" style="background:${th.bg};color:${th.fg}">${esc(t(th.name))}</button>`).join('')}</div>
        <div class="lbl" style="margin:18px 0 8px">${t('Accent color')}</div>
        <div class="swatches">${ACCENTS.map((c) => `<button class="sw ${s.accent === c ? 'on' : ''}" style="background:${c}" data-act="set-accent" data-v="${c}" aria-label="${c}"></button>`).join('')}
          <label class="sw pick" aria-label="${t('Custom color')}"><input type="color" id="accent-pick" value="${esc(s.accent)}"></label></div>
      </section>

      <section class="panel"><h3>${t('Background')}</h3>
        <div class="wallgrid">
          <button class="wallopt ${w.type === 'none' ? 'on' : ''}" data-act="set-wall" data-type="none">${t('None')}</button>
          <button class="wallopt ${w.type === 'cover' ? 'on' : ''}" data-act="set-wall" data-type="cover" style="background:linear-gradient(180deg,#8a4fff,#111)">${t('Cover color')}<br>${t('(follows the song)')}</button>
          ${WALLPAPERS.map((p) => `<button class="wallopt ${w.type === 'gradient' && w.value === p.id ? 'on' : ''}" data-act="set-wall" data-type="gradient" data-v="${p.id}" style="background:${p.css}">${esc(t(p.name))}</button>`).join('')}
          <button class="wallopt ${w.type === 'image' ? 'on' : ''}" data-act="wall-upload" style="${w.type === 'image' && w.value ? bg(w.value) : ''}">${I.upload}<br>${t('Own image')}</button>
        </div>
        <input type="file" id="wall-in" accept="image/*" hidden>
        <div class="setrow" style="margin-top:10px"><span>${t('Blur')}<div class="d">${t('Only for your own images')}</div></span><input type="range" id="wall-blur" min="0" max="30" value="${w.blur || 0}" style="max-width:200px"></div>
        <div class="setrow"><span>${t('Darken')}<div class="d">${t('Keeps text easy to read')}</div></span><input type="range" id="wall-dim" min="0" max="90" value="${Math.round((w.dim == null ? 0.35 : w.dim) * 100)}" style="max-width:200px"></div>
        <label class="setrow"><span>${t('Glass effect')}<div class="d">${t('Semi-transparent panels over the background')}</div></span><span class="switch"><input type="checkbox" id="glass" ${s.glass !== false ? 'checked' : ''}><i></i></span></label>
        <label class="setrow"><span>${t('Reduce animations')}<div class="d">${t('Less motion: transitions, hover effects and page changes without animation')}</div></span><span class="switch"><input type="checkbox" id="reduce-motion" ${s.reduceMotion ? 'checked' : ''}><i></i></span></label>
      </section>

      <section class="panel"><h3>${t('Music not playing?')}</h3><p class="muted" style="margin-top:0">${t('The test checks the server, sound and YouTube player right on this device and measures how long each step takes.')}</p><a class="btn" href="#/diag">${t('Connection and playback test')}</a></section>

      <section class="panel"><h3>${t('Playback')}</h3>
        <label class="setrow"><span>${t('Autoplay')}<div class="d">${t('When the queue ends, Sirtify keeps playing similar songs (same style, from the song catalog) – like Spotify. Off: it stops.')}</div></span><span class="switch"><input type="checkbox" id="autoplay-sw" ${P.autoplay ? 'checked' : ''}><i></i></span></label>
        <label class="setrow"><span>${t('Gapless transitions')}<div class="d">${t('The next YouTube song is preloaded in the background before the current one ends, so there is hardly any pause between songs. Off: each song loads when it\'s its turn.')}</div></span><span class="switch"><input type="checkbox" id="gapless-sw" ${gaplessOn() ? 'checked' : ''}><i></i></span></label>
      </section>

      <section class="panel" id="backup-panel"><h3>${t('Automatic backup')}</h3><p class="muted">${t('Loading …')}</p></section>
      <section class="panel" id="catalog-panel"><h3>${t('Song catalog')}</h3><p class="muted">${t('Loading …')}</p></section>

      <section class="panel"><h3>${t('Library & backup')}</h3>
        <div class="kv"><span class="muted">${t('Songs')}</span><span>${stats.tracks}</span><span class="muted">${t('Playlists')}</span><span>${stats.pls}</span><span class="muted">${t('Without source')}</span><span>${unresolved}</span></div>
        <div class="row-flex" style="margin-top:14px">
          ${unresolved ? `<button class="btn" data-act="resolve-all">${t('Match all {n} missing sources', { n: unresolved })}</button>` : ''}
          <button class="btn" data-act="backup-export">${I.import} ${t('Download backup')}</button>
          <button class="btn" data-act="backup-import">${I.upload} ${t('Restore backup')}</button>
          <input type="file" id="backup-in" accept=".json" hidden></div>
        <div class="hint" style="margin-top:8px">${t('Everything is also stored in Sirtify\'s data folder (including a daily backup).')}</div></section>

      <section class="panel"><h3>${t('Keyboard shortcuts')}</h3>
        <div class="kv"><code>${t('Space')}</code><span>${t('Play / Pause')}</span><code>←  →</code><span>${t('5 sec back / forward')}</span><code>Shift + ←  →</code><span>${t('Previous / next song')}</span><code>M</code><span>${t('Mute')}</span><code>S</code><span>${t('Shuffle')}</span><code>/</code><span>${t('Search')}</span></div></section>`,
    mount: (el) => settingsMount(el),
    update: () => {},
  };
}

export const settingsHooks = { mount: () => {} };
export const settingsExtras = { mount: () => {} }; // backups + catalog (discover.js)
function settingsMount(el) { el.querySelectorAll('input[type=range]').forEach(rangeFill); settingsHooks.mount(el); settingsExtras.mount(el); }

export { download, toast, $ };
