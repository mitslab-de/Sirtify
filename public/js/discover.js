// Browse (categories), listening history, recap (stats) and the settings sections backups/catalog.

import { api } from './api.js';
import { S, addTracks, DEFAULT_NAME, userName } from './store.js';
import { playContext } from './player.js';
import { esc, I, fmtLong, toast } from './util.js';
import { cov, covAuto, fillCovers, confirmDialog } from './ui.js';
import { catRow, artistCircle, settingsExtras } from './views.js';
import { loadImgs } from './artistimg.js';
import { loadBrowse, cachedBrowse, tilesHtml } from './browsedata.js';
import { t, plural, locale, tMsg } from './i18n.js';

const asItem = (r) => ({ title: r.title, artist: r.artist, album: r.album || '', duration: r.duration || 0, cover: r.cover || null, lib: false });

const user = () => userName();

// ================================================================== Browse

const catCache = new Map(); // id → { day, data }
const today = () => new Date().toISOString().slice(0, 10);

export function browse(args) {
  const id = args[0] ? decodeURIComponent(args[0]) : '';
  return id ? browseCategory(id) : browseHome();
}

// Without a song catalog (public version): an understandable hint instead of empty categories
function noCatalogHtml() {
  return `<div class="empty" style="padding:36px 0"><div class="big">${I.note}</div><h3>${t('No song catalog yet')}</h3>
    <p>${t('Browse, mixes and radio need a song catalog. For legal reasons Sirtify doesn\'t ship one.')}</p>
    <p class="muted">${t('You can still find songs any time via search (YouTube), playlist import or your own files.')}</p>
    <div class="row-flex" style="justify-content:center;margin-top:14px"><button class="btn primary" data-act="charts-load">${t('Load current charts')}</button><a class="btn" href="#/settings">${t('Settings')}</a></div>
    <p class="hint" style="margin-top:14px">${t('You can build a large catalog yourself – see <code>CATALOG.md</code> in the project.')}</p></div>`;
}

function browseHome() {
  return {
    html: () => `<h1 class="sec-title" style="font-size:28px;margin-top:8px">${t('Browse')}</h1><p class="muted" style="margin:0 0 4px">${t('Browse by style, decade and charts. The selection is reshuffled every day.')}</p>
      <div id="bh">${cachedBrowse() ? tilesHtml(cachedBrowse().categories) : `<div class="muted" style="padding:16px 0">${t('Loading …')}</div>`}</div>`,
    mount: (el) => {
      Promise.all([api('/api/catalog/info').catch(() => null), loadBrowse()]).then(([info, d]) => {
        const b = el.querySelector('#bh');
        if (b && b.isConnected) b.innerHTML = info && !info.count ? noCatalogHtml() : tilesHtml(d.categories);
      })
        .catch(() => { const b = el.querySelector('#bh'); if (b) b.innerHTML = `<div class="errbox">${t('The categories could not be loaded.')}</div>`; });
    },
  };
}

function categoryHtml(c) {
  const title = tMsg(c.title);
  const fs = title.length <= 12 ? 84 : title.length <= 20 ? 64 : 48;
  const covers = c.songs.map((s) => s.cover).filter(Boolean);
  return `<div id="catpage" class="catpage" style="--cc:${esc(c.color)}">
    <div class="hero cat-hero">${cov(covers, '')}<div class="meta"><div class="kind">${t('Category')}</div><h1 style="--fs:${fs}px">${esc(title)}</h1>
      <div class="stats"><span class="rest">${t('{n} songs out of {total}', { n: c.songs.length, total: c.total.toLocaleString(locale()) })} · ${t('changes daily')}</span></div></div></div>
    <div class="actions"><button class="fab" id="bc-play" aria-label="${t('Play')}">${I.play}</button>
      <button class="icon-btn" id="bc-shuffle" title="${t('Shuffle')}" aria-label="${t('Shuffle')}" style="width:44px;height:44px">${I.shuffle}</button></div>
    <div id="bc-rows">${c.songs.map(catRow).join('')}</div></div>`;
}

function browseCategory(id) {
  const cached = () => { const e = catCache.get(id); return e && e.day === today() ? e.data : null; };
  return {
    hero: null,
    html: () => (cached() ? categoryHtml(cached()) : `<div id="catpage"><div class="muted" style="padding:24px 0">${t('Loading …')}</div></div>`),
    mount: async (el) => {
      let c = cached();
      if (!c) {
        try { c = await api('/api/browse/' + encodeURIComponent(id)); catCache.set(id, { day: today(), data: c }); } catch { c = null; }
        const host = el.querySelector('#catpage');
        if (!host) return;
        if (!c) { host.innerHTML = `<div class="empty"><div class="big">${I.note}</div><h3>${t('This category doesn\'t exist')}</h3><a class="btn" href="#/browse">${t('All categories')}</a></div>`; return; }
        if (!c.total) { host.innerHTML = noCatalogHtml(); return; }
        el.innerHTML = categoryHtml(c);
      }
      window.__catResults = () => c.songs;
      fillCovers(el);
      const play = (shuffle) => playContext(addTracks(c.songs.map(asItem)), null, shuffle ? { shuffle: true } : {});
      const a = el.querySelector('#bc-play'), b = el.querySelector('#bc-shuffle');
      if (a) a.addEventListener('click', () => play(false));
      if (b) b.addEventListener('click', () => play(true));
    },
  };
}

// ================================================================== Listening history

const dayLabel = (ts) => {
  const d = new Date(ts), n = new Date();
  const mid = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((mid(n) - mid(d)) / 86400000);
  if (diff === 0) return t('Today');
  if (diff === 1) return t('Yesterday');
  return d.toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' });
};
const clock = (ts) => new Date(ts).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });

let histCache = null;

function historyBody(events) {
  if (!events.length) return `<div class="empty"><div class="big">${I.clock}</div><h3>${t('Nothing in your history yet')}</h3><p>${t('A song counts once you\'ve listened to it for at least 30 seconds.')}</p></div>`;
  let last = '';
  return events.map((e, i) => {
    const lab = dayLabel(e.t);
    const head = lab !== last ? `<h2 class="hist-day">${esc(lab)}</h2>` : '';
    last = lab;
    return `${head}<div class="row yt" data-i="${i}" data-cat="${i}" style="grid-template-columns:40px minmax(0,1fr) 64px 36px">
      <div class="idx"><span class="n">${i + 1}</span><button class="rowplay" data-act="cat-play" aria-label="${t('Play')}">${I.play}</button></div>
      <div class="ti" data-act="cat-play">${covAuto(e.cover, 's40', e.a, e.ti)}<div style="min-width:0"><div class="nm"><span class="txt">${esc(e.ti)}</span></div><div class="ar ellip">${esc(e.a)}${e.al ? ' · ' + esc(e.al) : ''}</div></div></div>
      <div class="du">${esc(clock(e.t))}</div>
      <button class="icon-btn" data-act="cat-add" title="${t('Save to playlist')}" aria-label="${t('Save')}">${I.plus}</button></div>`;
  }).join('');
}

export function historyView() {
  const items = (ev) => ev.map((e) => asItem({ artist: e.a, title: e.ti, album: e.al, cover: e.cover }));
  return {
    html: () => `<div id="histpage"><div class="row-flex" style="justify-content:space-between;margin-top:8px"><h1 class="sec-title" style="margin:0;font-size:28px">${t('Listening history')}</h1>
        <div class="row-flex"><a class="btn sm" href="#/stats">${I.nowview} ${t('Your Recap')}</a><button class="btn sm" id="hist-clear">${t('Clear history')}</button></div></div>
      <p class="muted" style="margin:6px 0 4px">${t('The songs you played last – stored only on this computer.')}</p>
      <div id="hist-rows">${histCache ? historyBody(histCache) : `<div class="muted" style="padding:16px 0">${t('Loading …')}</div>`}</div></div>`,
    mount: async (el) => {
      const show = (ev) => { histCache = ev; window.__catResults = () => items(ev); const b = el.querySelector('#hist-rows'); if (b) { b.innerHTML = historyBody(ev); fillCovers(b); } };
      if (histCache) { window.__catResults = () => items(histCache); fillCovers(el); }
      try { const r = await api('/api/history?limit=300'); if (el.querySelector('#hist-rows')) show(r.events); } catch { /* the old state stays */ }
      const clr = el.querySelector('#hist-clear');
      if (clr) clr.addEventListener('click', async () => {
        if (!(await confirmDialog(t('Delete your whole listening history and recap? This can\'t be undone.'), { ok: t('Delete'), danger: true }))) return;
        try { await api('/api/history', { method: 'DELETE' }); histCache = []; statsCache.clear(); show([]); toast(t('History cleared')); } catch (e) { toast(e.message, 'err'); }
      });
    },
  };
}

// ================================================================== Recap (stats)

const RANGES = [['week', 'Week'], ['month', 'Month'], ['year', 'Year'], ['all', 'All time']];
const RANGE_TEXT = { week: 'in the last 7 days', month: 'in the last 30 days', year: 'in the last 12 months', all: 'in total' };
const rangeText = (r) => t(RANGE_TEXT[r]);
const statsCache = new Map(); // range → data
let statsRange = 'week';

const part = (h) => t(h >= 5 && h < 11 ? 'in the morning' : h >= 11 && h < 14 ? 'around noon' : h >= 14 && h < 18 ? 'in the afternoon' : h >= 18 && h < 23 ? 'in the evening' : 'at night');
const mins = (s) => Math.round(s / 60);

function bars(values, labelFn, titleFn, cls = '') {
  const max = Math.max(1, ...values);
  return `<div class="bars ${cls}">${values.map((v, i) => `<div class="bar" title="${esc(titleFn(v, i))}"><i style="height:${Math.max(v ? 4 : 1, Math.round((v / max) * 100))}%"></i><span>${esc(labelFn(i))}</span></div>`).join('')}</div>`;
}

function statsHtml(d) {
  const tabs = `<div class="chips">${RANGES.map(([k, l]) => `<button class="chip ${statsRange === k ? 'on' : ''}" data-range="${k}">${t(l)}</button>`).join('')}</div>`;
  const head = `<div class="row-flex" style="justify-content:space-between;margin-top:8px"><h1 class="sec-title" style="margin:0;font-size:28px">${t('Your Recap')}</h1><a class="btn sm" href="#/history">${I.clock} ${t('Listening history')}</a></div>${tabs}`;
  if (!d) return `${head}<div class="muted" style="padding:16px 0">${t('Loading …')}</div>`;
  if (d.empty) return `${head}<div class="empty"><div class="big">${I.nowview}</div><h3>${t('Nothing to see here yet')}</h3><p>${t('Listen to a few songs – a song counts after 30 seconds. Then Sirtify shows you here what you listened to {range}.', { range: rangeText(statsRange) })}</p></div>`;
  const hero = `<div class="wr-hero"><div class="wr-kicker">${t('{name}\'s Sirtify Recap', { name: esc(user()) })}</div><div class="wr-big">${esc(fmtLong(d.seconds))}</div><div class="wr-sub">${t('of music {range}', { range: esc(rangeText(d.range)) })}</div></div>`;
  const tile = (v, l) => `<div class="wr-tile"><b>${esc(String(v))}</b><span>${esc(l)}</span></div>`;
  const word = (n, one, many) => plural(n, one, many).replace(/^\S+\s/, ''); // only the word, the number is shown large above it
  const tiles = `<div class="wr-tiles">${tile(d.plays, word(d.plays, '{n} play', '{n} plays'))}${tile(d.songs, word(d.songs, '{n} song', '{n} songs'))}${tile(d.artists, word(d.artists, '{n} artist', '{n} artists'))}${tile(d.newArtists, t('newly discovered'))}</div>`;
  const a1 = d.topArtists[0];
  const arts = a1 ? `<section class="shelf"><h2>${t('Your top artists')}</h2><div class="wr-arts">
      <a class="wr-a1" href="#/artist/${encodeURIComponent(a1.name)}">${artistCircle(a1.name, '')}<div class="t ellip">${esc(a1.name)}</div><div class="s">${t('No. 1')} · ${plural(a1.plays, '{n} play', '{n} plays')} · ${t('{m} min', { m: mins(a1.seconds) })}</div></a>
      <div class="wr-alist">${d.topArtists.slice(1, 6).map((a, i) => `<a class="wr-arow" href="#/artist/${encodeURIComponent(a.name)}"><span class="rk">${i + 2}</span>${artistCircle(a.name, 's40')}<span class="nm ellip">${esc(a.name)}</span><span class="muted">${plural(a.plays, '{n}×', '{n}×')}</span></a>`).join('')}</div></div></section>` : '';
  const songs = d.topSongs.length ? `<section class="shelf"><h2>${t('Your top songs')}</h2>${d.topSongs.slice(0, 8).map((s, i) => `<div class="row yt" data-i="${i}" data-cat="${i}" style="grid-template-columns:40px minmax(0,1fr) 110px 36px">
      <div class="idx"><span class="n">${i + 1}</span><button class="rowplay" data-act="cat-play" aria-label="${t('Play')}">${I.play}</button></div>
      <div class="ti" data-act="cat-play">${covAuto(s.cover, 's40', s.artist, s.title)}<div style="min-width:0"><div class="nm"><span class="txt">${esc(s.title)}</span></div><div class="ar ellip">${esc(s.artist)}</div></div></div>
      <div class="du" style="width:auto;text-align:right">${plural(s.plays, '{n}×', '{n}×')}</div>
      <button class="icon-btn" data-act="cat-add" title="${t('Save to playlist')}" aria-label="${t('Save')}">${I.plus}</button></div>`).join('')}</section>` : '';
  const styles = d.styles.length ? `<section class="shelf"><h2>${t('Your style')}</h2><div class="wr-styles">${d.styles.map((s) => `<div class="wr-style"><span class="nm">${esc(tMsg(s.label))}</span><div class="track"><i style="width:${Math.max(3, s.pct)}%"></i></div><span class="pct">${s.pct} %</span></div>`).join('')}</div></section>` : '';
  const wd = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((x) => tMsg(x));
  const when = `<section class="shelf"><h2>${t('When you listen')}</h2>
    ${d.best ? `<p class="wr-fact">${t('You listen most on <b>{day}</b>, especially <b>{part}</b> (around {h}:00).', { day: esc(tMsg(d.best.weekday)), part: part(d.best.hour), h: d.best.hour })}</p>` : ''}
    <div class="wr-cols"><div><div class="muted wr-cap">${t('Time of day')}</div>${bars(d.hours, (h) => (h % 6 === 0 ? String(h) : ''), (v, h) => t('{h}:00: {m} min', { h, m: mins(v) }), 'hours')}</div>
    <div><div class="muted wr-cap">${t('Weekday')}</div>${bars(d.weekdays, (i) => wd[i], (v, i) => `${wd[i]}: ${t('{m} min', { m: mins(v) })}`, 'days')}</div></div></section>`;
  const series = d.series.length > 1 ? `<section class="shelf"><h2>${t('Over time')}</h2>${bars(d.series.map((x) => x.seconds), (i) => (d.series.length > 14 && i % 5 !== 0 ? '' : tMsg(d.series[i].label)), (v, i) => `${tMsg(d.series[i].label)}: ${t('{m} min', { m: mins(v) })}`, 'series')}</section>` : '';
  return `${head}${hero}${tiles}${arts}${songs}${styles}${when}${series}`;
}

export function statsView() {
  return {
    html: () => `<div id="statspage">${statsHtml(statsCache.get(statsRange))}</div>`,
    mount: (el) => {
      const host = () => el.querySelector('#statspage');
      const paint = () => {
        const h = host();
        if (!h) return;
        const d = statsCache.get(statsRange);
        h.innerHTML = statsHtml(d);
        window.__catResults = () => (d && d.topSongs ? d.topSongs.map((s) => asItem(s)) : []);
        fillCovers(h);
        if (d && d.topArtists) loadImgs(d.topArtists.map((a) => a.name)).then((n) => { if (n && host()) { const x = host(); x.innerHTML = statsHtml(statsCache.get(statsRange)); fillCovers(x); } });
      };
      const load = async () => {
        const range = statsRange;
        try { statsCache.set(range, await api('/api/stats?range=' + range)); } catch { return; }
        if (range === statsRange) paint();
      };
      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-range]');
        if (!b) return;
        statsRange = b.dataset.range;
        paint();
        load();
      });
      paint();
      load();
    },
  };
}

// ================================================================== Settings: backups + catalog

const when = (iso) => new Date(iso).toLocaleString(locale(), { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

function backupsHtml(r) {
  const rows = r.backups.map((b) => `<div class="bk-row"><div><b>${esc(when(b.at))}</b>${b.before ? ` <span class="badge">${t('before restore')}</span>` : ''}<div class="muted">${plural(b.songs, '{n} song', '{n} songs')} · ${plural(b.playlists, '{n} playlist', '{n} playlists')}</div></div>
    <button class="btn sm" data-restore="${esc(b.name)}">${t('Restore')}</button></div>`).join('');
  return `<h3>${t('Automatic backup')}</h3>
    <p class="muted" style="margin-top:0">${t('Sirtify backs up your library (songs, playlists, Liked Songs) every day on its own. The last {n} days are kept. When you restore, the current state is backed up first.', { n: r.keep })}</p>
    <div class="row-flex" style="margin-bottom:10px"><button class="btn" data-bk-run>${t('Back up now')}</button></div>
    <div class="bk-list">${rows || `<div class="muted">${t('No backup yet – the first one is created the next time something is saved.')}</div>`}</div>`;
}

function catalogHtml(i) {
  const upd = i.extraUpdated ? when(i.extraUpdated) : t('never');
  const base = (i.count || 0) - (i.extraCount || 0);
  const pref = S.data.settings.chartUpdates;
  const auto = typeof pref === 'boolean' ? pref : base > 0; // without a setting: on if your own catalog is installed (same as the server)
  return `<h3>${t('Song catalog')}</h3>
    <div class="kv"><span class="muted">${t('Songs in the catalog')}</span><span>${(i.count || 0).toLocaleString(locale())}</span><span class="muted">${t('of which current chart songs')}</span><span>${(i.extraCount || 0).toLocaleString(locale())}</span><span class="muted">${t('Charts last updated')}</span><span>${esc(upd)}</span></div>
    <label class="setrow" style="margin-top:10px"><span>${t('Load current charts automatically')}<div class="d">${t('About once a week the Apple charts (USA, Germany, UK): only titles, artists and cover links, no music.')}</div></span><span class="switch"><input type="checkbox" id="chart-auto" ${auto ? 'checked' : ''}><i></i></span></label>
    ${base > 0 ? '' : `<p class="hint" style="margin:6px 0 10px">${t('No large song catalog is installed. How to build one yourself is explained in <code>CATALOG.md</code> in the project.')}</p>`}
    <button class="btn" data-cat-update ${i.updating ? 'disabled' : ''}>${t(i.updating ? 'Updating …' : 'Load charts now')}</button>`;
}

settingsExtras.mount = (el) => {
  const bk = el.querySelector('#backup-panel');
  const ct = el.querySelector('#catalog-panel');
  const loadBk = async () => { try { const r = await api('/api/backups'); if (bk) bk.innerHTML = backupsHtml(r); } catch { if (bk) bk.innerHTML = `<h3>${t('Automatic backup')}</h3><p class="muted">${t('Not reachable right now.')}</p>`; } };
  const loadCt = async () => { try { const r = await api('/api/catalog/info'); if (ct) ct.innerHTML = catalogHtml(r); } catch { /* stays empty */ } };
  loadBk();
  loadCt();
  if (bk) {
    bk.addEventListener('click', async (e) => {
      const run = e.target.closest('[data-bk-run]');
      const rest = e.target.closest('[data-restore]');
      try {
        if (run) { await api('/api/backups/run', { method: 'POST', body: {} }); toast(t('Backed up'), 'ok'); loadBk(); }
        else if (rest) {
          const b = (await api('/api/backups')).backups.find((x) => x.name === rest.dataset.restore);
          if (!b) { toast(t('This backup no longer exists.'), 'err'); loadBk(); return; }
          if (!(await confirmDialog(t('Restore the library from {when} ({songs}, {pls})? The current state is backed up first.', { when: when(b.at), songs: plural(b.songs, '{n} song', '{n} songs'), pls: plural(b.playlists, '{n} playlist', '{n} playlists') }), { ok: t('Restore'), title: t('Restore backup?') }))) return;
          await api('/api/backups/restore', { method: 'POST', body: { name: b.name } });
          toast(t('Restored – reloading …'), 'ok');
          setTimeout(() => location.reload(), 900);
        }
      } catch (err) { toast(err.message, 'err'); }
    });
  }
  if (ct) {
    ct.addEventListener('click', async (e) => {
      if (!e.target.closest('[data-cat-update]')) return;
      ct.querySelector('[data-cat-update]').disabled = true;
      ct.querySelector('[data-cat-update]').textContent = t('Updating …');
      try { const r = await api('/api/catalog/update', { method: 'POST', body: {} }); toast(t('Catalog updated ({n} current chart songs)', { n: (r.extraCount || 0).toLocaleString(locale()) }), 'ok'); }
      catch (err) { toast(err.message, 'err'); }
      loadCt();
    });
  }
};

