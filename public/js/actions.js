// Actions: song menu, playlists, change source, finishing an import.

import { api, upload } from './api.js';
import {
  S, getTrack, getPlaylist, isLiked, toggleLike, addTracks, updateTrack, deleteTrack, libTracks,
  createPlaylist, updatePlaylist, deletePlaylist, addToPlaylist, removeFromPlaylist, commit, artistsIndex,
} from './store.js';
import { P, playContext, enqueueNext, enqueueEnd, reloadCurrent, startRadio } from './player.js';
import { resolveAll } from './resolver.js';
import { readFileTags, readDuration } from './tags.js';
import { matchFiles } from './matcher.js';
import { esc, fmtTime, I, toast, norm } from './util.js';
import { openSheet, closeSheet, confirmDialog, promptDialog, cov, plCover } from './ui.js';
import { t as tr, plural, tMsg } from './i18n.js';

export const go = (hash) => { location.hash = hash; };
let rerender = () => {};
export const setRerender = (fn) => { rerender = fn; };

// ------------------------------------------------------------------ Radio (endless similar songs)

const seedOf = (t) => ({ artist: t.artist || '', title: t.title });
const sample = (arr, n) => { const r = arr.slice(); for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r.slice(0, n); };

export function radioForTrack(id) {
  const t = getTrack(id);
  if (!t) return Promise.resolve(false);
  return startRadio({ label: t.title, seeds: [seedOf(t)], firstIds: [id] });
}

// List (playlist, liked songs, album): 12 random songs from it set the style; only new songs are played
export function radioForIds(label, ids) {
  const tracks = ids.map(getTrack).filter(Boolean);
  if (!tracks.length) { toast(tr('The list is empty.')); return Promise.resolve(false); }
  return startRadio({ label, seeds: sample(tracks, 12).map(seedOf), firstIds: [] });
}

export async function radioForArtist(name) {
  let prof = null;
  try { prof = await api('/api/artist?name=' + encodeURIComponent(name)); } catch { /* without a catalog: library only */ }
  const songs = (prof && prof.songs) || [];
  const lib = ((artistsIndex().find(([n]) => n.toLowerCase() === name.toLowerCase()) || [name, []])[1]).map(getTrack).filter(Boolean);
  const seeds = [...songs.slice(0, 6).map((s) => ({ artist: s.artist, title: s.title })), ...lib.slice(0, 4).map(seedOf)];
  const firstIds = songs.length
    ? addTracks(songs.slice(0, 3).map((s) => ({ title: s.title, artist: s.artist, album: s.album, duration: s.duration, cover: s.cover || null, lib: false })))
    : lib.slice(0, 3).map((t) => t.id);
  return startRadio({ label: (prof && prof.name) || name, seeds, firstIds });
}

// ------------------------------------------------------------------ Song menu

export function trackMenu(id, { playlistId = null, index = -1 } = {}) {
  const t = getTrack(id);
  if (!t) return;
  const liked = isLiked(id);
  const items = [
    ['next', I.queue, tr('Play next')],
    ['queue', I.plus, tr('Add to queue')],
    ['addpl', I.library, tr('Add to playlist…')],
    ['like', liked ? I.heartFill : I.heart, tr(liked ? 'Remove from Liked Songs' : 'Add to Liked Songs')],
    ['source', I.swap, tr('Change source / choose another video')],
    ['edit', I.edit, tr('Edit title & artist')],
  ];
  if (t.src && t.src.type === 'yt') items.push(['yt', I.external, tr('Open on YouTube')]);
  if (t.artist) items.push(['artist', I.user, tr('Go to artist')]);
  if (playlistId && index >= 0) items.push(['rm', I.close, tr('Remove from this playlist')]);
  items.push(['del', I.trash, tr('Delete from library'), 'danger']);
  const { el, close } = openSheet({
    title: '',
    body: `<div class="menuhead">${cov(t.cover, 's48')}<div style="min-width:0"><div style="font-weight:700" class="ellip">${esc(t.title)}</div><div class="muted ellip">${esc(t.artist)}</div></div></div>
      <div class="menu">${items.map(([k, ic, label, cls]) => `<button class="menuitem ${cls || ''}" data-m="${k}">${ic}<span>${esc(label)}</span></button>`).join('')}</div>`,
  });
  el.querySelector('.sh-head').style.display = 'none';
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-m]');
    if (!b) return;
    const k = b.dataset.m;
    close();
    if (k === 'next') enqueueNext(id);
    else if (k === 'queue') enqueueEnd(id);
    else if (k === 'addpl') addToPlaylistSheet([id]);
    else if (k === 'like') toast(tr(toggleLike(id) ? 'Added to Liked Songs' : 'Removed from Liked Songs'));
    else if (k === 'source') chooseSourceSheet(id);
    else if (k === 'edit') editTrackSheet(id);
    else if (k === 'yt') window.open(`https://www.youtube.com/watch?v=${t.src.videoId}`, '_blank', 'noopener');
    else if (k === 'artist') go('#/artist/' + encodeURIComponent(t.artist.split(/,\s*/)[0]));
    else if (k === 'rm') { removeFromPlaylist(playlistId, index); toast(tr('Removed from playlist')); }
    else if (k === 'del') {
      if (await confirmDialog(tr('Delete “{title}” from your whole library? (Also from all playlists.)', { title: t.title }), { ok: tr('Delete'), danger: true })) {
        deleteTrack(id);
        toast(tr('Deleted'));
      }
    }
  });
}

// ------------------------------------------------------------------ Add to playlist

export function addToPlaylistSheet(ids) {
  const pls = S.data.playlists;
  openSheet({
    title: ids.length > 1 ? tr('Add {n} songs to…', { n: ids.length }) : tr('Add to playlist'),
    body: `<div class="menu">
      <button class="optrow" data-new>${cov(null, 's48')}<div class="txt"><div class="t">${tr('New playlist…')}</div></div></button>
      <button class="optrow" data-like>${cov(null, 's48')}<div class="txt"><div class="t">${tr('Liked Songs')}</div><div class="s">${plural(S.data.liked.length, '{n} song', '{n} songs')}</div></div></button>
      ${pls.map((p) => `<button class="optrow" data-pl="${p.id}">${plCover(p, 's48')}<div class="txt"><div class="t ellip">${esc(p.name)}</div><div class="s">${plural(p.trackIds.length, '{n} song', '{n} songs')}</div></div></button>`).join('')}
    </div>`,
    onMount: (el, close) => {
      el.addEventListener('click', async (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.hasAttribute('data-new')) {
          close();
          const name = await promptDialog({ title: tr('New playlist'), label: tr('Name'), value: tr('New playlist'), ok: tr('Create') });
          if (name) { createPlaylist({ name, trackIds: ids }); toast(tr('Playlist “{name}” created', { name }), 'ok'); }
        } else if (b.hasAttribute('data-like')) {
          close();
          let n = 0;
          for (const id of ids) if (!isLiked(id)) { toggleLike(id); n++; }
          toast(n ? tr('{n} added to Liked Songs', { n }) : tr('Already in Liked Songs'));
        } else if (b.dataset.pl) {
          close();
          const n = addToPlaylist(b.dataset.pl, ids);
          toast(n ? tr('Added to “{name}”', { name: getPlaylist(b.dataset.pl).name }) : tr('Already in the playlist'));
        }
      });
    },
  });
}

export async function newPlaylistFlow() {
  const name = await promptDialog({ title: tr('New playlist'), label: tr('Name'), value: tr('My playlist'), ok: tr('Create') });
  if (!name) return null;
  const id = createPlaylist({ name });
  go('#/playlist/' + id);
  return id;
}

// ------------------------------------------------------------------ Change source

export function chooseSourceSheet(id) {
  const t = getTrack(id);
  if (!t) return;
  const cur = t.src && t.src.type === 'yt' ? t.src.videoId : null;
  const row = (a, selected) => {
    const diff = t.duration && a.duration ? a.duration - t.duration : null;
    const d = diff == null ? '' : Math.abs(diff) <= 3 ? ' · ' + tr('matches the length') : ` · ${diff > 0 ? '+' : ''}${diff}s`;
    return `<div class="optrow ${selected ? 'sel' : ''}" data-vid="${esc(a.videoId)}">
      <div class="cov s48" style="background-image:url('https://i.ytimg.com/vi/${esc(a.videoId)}/mqdefault.jpg')"></div>
      <div class="txt"><div class="t ellip">${esc(a.title)}</div><div class="s ellip">${esc(a.channel || '')} · ${fmtTime(a.duration)}${d}</div></div>
      <a class="icon-btn" href="https://www.youtube.com/watch?v=${esc(a.videoId)}" target="_blank" rel="noopener" title="${tr('Watch on YouTube')}" data-ext>${I.external}</a></div>`;
  };
  let results = (t.alts || []).slice();
  if (cur && !results.some((a) => a.videoId === cur)) results.unshift({ videoId: cur, title: t.ytTitle || t.title, channel: '', duration: 0 });
  // too few choices stored (e.g. a song from the search, never matched) → search for matching videos right away
  const autoFind = results.filter((a) => a.videoId !== cur).length < 3;
  const listHtml = () => results.length
    ? results.map((a) => row(a, a.videoId === cur)).join('')
    : `<div class="empty" style="padding:20px">${tr(autoFind ? 'Finding matching videos…' : 'No results yet – search above.')}</div>`;
  const { el, close } = openSheet({
    title: tr('Choose source'),
    wide: true,
    body: `<div class="muted" style="margin-bottom:10px">${tr('For “{title}” – {artist}', { title: esc(t.title), artist: esc(t.artist) })}${t.duration ? ' (' + fmtTime(t.duration) + ')' : ''}. ${tr('Choose the version that sounds exactly like the original.')}</div>
      <div class="row-flex" style="margin-bottom:10px"><input type="search" id="src-q" placeholder="${tr('Search differently…')}" value="${esc((t.artist + ' ' + t.title).trim())}" style="flex:1;min-width:180px"><button class="btn" id="src-go">${tr('Search')}</button></div>
      <div id="src-list" class="menu">${listHtml()}</div><div id="src-auto" class="muted" style="padding:6px 8px">${autoFind && results.length ? tr('Finding more matching videos…') : ''}</div>
      <div class="row-flex" style="margin-top:14px"><button class="btn" id="src-file">${I.upload} ${tr('Use own audio file')}</button><input type="file" id="src-fi" accept="audio/*,.mp3,.m4a,.flac,.ogg,.opus,.wav,.aac" hidden>
      <button class="btn" id="src-link">${I.link} ${tr('Paste YouTube link')}</button></div>`,
  });
  const list = el.querySelector('#src-list');
  const apply = (vid) => {
    updateTrack(id, { src: { type: 'yt', videoId: vid }, auto: false, conf: true });
    close();
    toast(tr('Source saved'), 'ok');
    if (P.cur === id) reloadCurrent();
  };
  list.addEventListener('click', (e) => {
    if (e.target.closest('[data-ext]')) return;
    const r = e.target.closest('[data-vid]');
    if (r) apply(r.dataset.vid);
  });
  const saveAlts = () => commit((d) => { if (d.tracks[id]) d.tracks[id].alts = results.slice(0, 8).map((a) => ({ videoId: a.videoId, title: a.title, channel: a.channel, duration: a.duration })); });
  let manual = false; // once the user has searched themselves, the automatic search doesn't overwrite anything
  if (autoFind) {
    const qs = new URLSearchParams({ artist: t.artist || '', title: t.title || '', duration: String(t.duration || 0), prio: '1' });
    api('/api/resolve?' + qs).then((r) => {
      if (manual || !list.isConnected) return;
      const seen = new Set(results.map((a) => a.videoId));
      for (const a of r.alts || []) if (!seen.has(a.videoId)) { seen.add(a.videoId); results.push(a); }
      list.innerHTML = results.length ? listHtml() : `<div class="empty" style="padding:20px">${tr('Nothing found – try a different search above.')}</div>`;
      el.querySelector('#src-auto').textContent = '';
      if ((r.alts || []).length) saveAlts();
    }).catch((e) => {
      if (manual || !list.isConnected) return;
      el.querySelector('#src-auto').textContent = '';
      if (!results.length) list.innerHTML = `<div class="errbox">${esc(e.message)}</div>`;
      else toast(e.message, 'err');
    });
  }
  const doSearch = async () => {
    const q = el.querySelector('#src-q').value.trim();
    if (!q) return;
    manual = true;
    el.querySelector('#src-auto').textContent = '';
    list.innerHTML = `<div class="empty" style="padding:20px">${tr('Searching…')}</div>`;
    try {
      const r = await api('/api/yt/search?q=' + encodeURIComponent(q));
      results = r.results;
      list.innerHTML = results.length ? results.map((a) => row(a, a.videoId === cur)).join('') : `<div class="empty" style="padding:20px">${tr('Nothing found.')}</div>`;
      saveAlts();
    } catch (e) { list.innerHTML = `<div class="errbox">${esc(e.message)}</div>`; }
  };
  el.querySelector('#src-go').onclick = doSearch;
  el.querySelector('#src-q').addEventListener('keydown', (e) => { if (e.key === 'Enter') doSearch(); });
  el.querySelector('#src-link').onclick = async () => {
    const link = await promptDialog({ title: tr('YouTube link'), label: tr('Link to the video'), placeholder: 'https://www.youtube.com/watch?v=…', ok: tr('Apply') });
    const m = link && link.match(/(?:v=|youtu\.be\/|shorts\/|embed\/)([\w-]{11})/);
    if (m) { close(); updateTrack(id, { src: { type: 'yt', videoId: m[1] }, auto: false, conf: true }); toast(tr('Source saved'), 'ok'); if (P.cur === id) reloadCurrent(); }
    else if (link) toast(tr('That is not a valid YouTube link.'), 'err');
  };
  const fi = el.querySelector('#src-fi');
  el.querySelector('#src-file').onclick = () => fi.click();
  fi.onchange = async () => {
    const f = fi.files[0];
    if (!f) return;
    try {
      toast(tr('Uploading…'));
      const up = await upload(f, 'audio');
      const dur = await readDuration(f);
      updateTrack(id, { src: { type: 'local', file: up.file }, auto: false, duration: t.duration || dur });
      close();
      toast(tr('File assigned'), 'ok');
      if (P.cur === id) reloadCurrent();
    } catch (e) { toast(e.message, 'err'); }
  };
}

// ------------------------------------------------------------------ Edit song

export function editTrackSheet(id) {
  const t = getTrack(id);
  if (!t) return;
  openSheet({
    title: tr('Edit song'),
    body: `<div class="field"><label>${tr('Title')}</label><input type="text" id="e-title" value="${esc(t.title)}"></div>
      <div class="field"><label>${tr('Artists')}</label><input type="text" id="e-artist" value="${esc(t.artist)}"></div>
      <div class="field"><label>${tr('Album')}</label><input type="text" id="e-album" value="${esc(t.album || '')}"></div>`,
    foot: `<button class="btn" data-no>${tr('Cancel')}</button><button class="btn primary" data-yes>${tr('Save')}</button>`,
    onMount: (el, close) => {
      el.querySelector('[data-no]').onclick = close;
      el.querySelector('[data-yes]').onclick = () => {
        updateTrack(id, {
          title: el.querySelector('#e-title').value.trim() || t.title,
          artist: el.querySelector('#e-artist').value.trim(),
          album: el.querySelector('#e-album').value.trim(),
        });
        close();
        toast(tr('Saved'));
      };
    },
  });
}

// ------------------------------------------------------------------ Playlist menu

export function playlistMenu(pid) {
  const p = getPlaylist(pid);
  if (!p) return;
  const items = [
    ['edit', I.edit, tr('Change name & description')],
    ['cover', I.upload, tr('Choose own cover')],
  ];
  if (p.cover) items.push(['uncover', I.close, tr('Reset cover')]);
  if (p.source) items.push(['sync', I.refresh, tr('Update from source (get new songs)')]);
  if (p.trackIds.some((id) => getTrack(id) && !getTrack(id).src)) items.push(['resolve', I.link, tr('Match all missing sources')]);
  items.push(['match', I.upload, tr('Match own music files')]);
  items.push(['queue', I.queue, tr('Add whole playlist to queue')]);
  items.push(['del', I.trash, tr('Delete playlist'), 'danger']);
  const { el, close } = openSheet({
    title: '',
    body: `<div class="menuhead">${plCover(p, 's48')}<div style="min-width:0"><div style="font-weight:700" class="ellip">${esc(p.name)}</div><div class="muted">${plural(p.trackIds.length, '{n} song', '{n} songs')}</div></div></div>
      <div class="menu">${items.map(([k, ic, l, c]) => `<button class="menuitem ${c || ''}" data-m="${k}">${ic}<span>${esc(l)}</span></button>`).join('')}</div>
      <input type="file" accept="image/*" id="pl-cover-in" hidden>`,
  });
  el.querySelector('.sh-head').style.display = 'none';
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-m]');
    if (!b) return;
    const k = b.dataset.m;
    if (k === 'cover') { el.querySelector('#pl-cover-in').click(); return; }
    close();
    if (k === 'edit') editPlaylistSheet(pid);
    else if (k === 'uncover') updatePlaylist(pid, { cover: null });
    else if (k === 'sync') refreshPlaylist(pid);
    else if (k === 'resolve') resolveAll(p.trackIds, { retryFailed: true });
    else if (k === 'match') matchFilesSheet(pid);
    else if (k === 'queue') queuePlaylist(p);
    else if (k === 'del') {
      if (await confirmDialog(tr('Delete playlist “{name}”? The songs stay in your library.', { name: p.name }), { ok: tr('Delete'), danger: true })) {
        deletePlaylist(pid);
        go('#/library');
        toast(tr('Playlist deleted'));
      }
    }
  });
  el.querySelector('#pl-cover-in').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try { const up = await upload(f, 'cover'); updatePlaylist(pid, { cover: up.url }); close(); toast(tr('Cover set'), 'ok'); } catch (er) { toast(er.message, 'err'); }
  };
}
function enqueueEndQuiet(id) { P.ids.push(id); P.base.push(id); }
export function queuePlaylist(p) {
  if (!p.trackIds.length) return;
  p.trackIds.forEach((id) => (P.cur ? enqueueEndQuiet(id) : null));
  if (!P.cur) playContext(p.trackIds);
  toast(tr('Added to queue'));
}

export function editPlaylistSheet(pid) {
  const p = getPlaylist(pid);
  openSheet({
    title: tr('Edit playlist'),
    body: `<div class="field"><label>${tr('Name')}</label><input type="text" id="ep-name" value="${esc(p.name)}"></div>
      <div class="field"><label>${tr('Description')}</label><textarea id="ep-desc" style="min-height:90px;font-family:inherit">${esc(p.desc || '')}</textarea></div>`,
    foot: `<button class="btn" data-no>${tr('Cancel')}</button><button class="btn primary" data-yes>${tr('Save')}</button>`,
    onMount: (el, close) => {
      el.querySelector('[data-no]').onclick = close;
      el.querySelector('[data-yes]').onclick = () => {
        updatePlaylist(pid, { name: el.querySelector('#ep-name').value.trim() || p.name, desc: el.querySelector('#ep-desc').value.trim() });
        close();
      };
    },
  });
}

// ------------------------------------------------------------------ Finishing an import

// r.tracks (from the server or a parser) → track objects for the store
export const mapImported = (list) => list.map((t) => ({
  title: t.title, artist: t.artist, album: t.album, duration: t.duration, cover: t.cover,
  spotifyUri: t.spotifyUri || null, ytId: t.ytId || null, ytTitle: t.ytTitle,
}));

// groups: [{ name, desc, cover, tracks, source?, liked? }]
export function importGroups(groups, { resolve = true } = {}) {
  let lastId = null;
  const allIds = [];
  let total = 0;
  for (const g of groups) {
    const ids = addTracks(mapImported(g.tracks));
    allIds.push(...ids);
    total += ids.length;
    if (g.single) continue; // single song: only into the library, no playlist of its own
    if (g.liked) {
      commit((d) => { const have = new Set(d.liked); d.liked = [...ids.filter((x) => !have.has(x)).reverse(), ...d.liked]; });
    } else {
      lastId = createPlaylist({ name: g.name, desc: g.desc || '', trackIds: [...new Set(ids)], source: g.source || null, cover: g.cover || null });
    }
  }
  if (resolve) resolveAll(allIds);
  toast(plural(total, '{n} song imported', '{n} songs imported'), 'ok');
  return lastId;
}

export async function refreshPlaylist(pid) {
  const p = getPlaylist(pid);
  if (!p || !p.source) return;
  toast(tr('Fetching current list…'));
  try {
    const r = await api('/api/import?url=' + encodeURIComponent(p.source.url));
    const ids = addTracks(mapImported(r.tracks));
    const have = new Set(p.trackIds);
    const fresh = ids.filter((id) => !have.has(id));
    if (fresh.length) addToPlaylist(pid, fresh);
    updatePlaylist(pid, { source: { ...p.source, synced: Date.now() } });
    const gone = p.trackIds.filter((id) => !ids.includes(id) && getTrack(id) && getTrack(id).spotifyUri).length;
    toast(fresh.length ? plural(fresh.length, '{n} new song added', '{n} new songs added') : tr('Playlist is already up to date'), 'ok');
    if (gone) toast(plural(gone, '{n} song is no longer in the source (it stays here).', '{n} songs are no longer in the source (they stay here).'), '', 5000);
    // show the 100-song note only as long as the playlist hasn't been completed with an export file
    if (r.warning && (!r.truncated || p.source.partial)) toast(tMsg(r.warning), '', 6000);
    resolveAll(fresh);
  } catch (e) { toast(e.message, 'err', 5000); }
}

// Through a link Spotify only sends the first 100 songs. The rest comes from an export file
// (Exportify CSV or Spotify data export) – it completes the playlist: order as in the
// file, no duplicates, sources already matched are kept.
export function completePlaylistSheet(pid) {
  const p = getPlaylist(pid);
  if (!p) return;
  const { el, close } = openSheet({
    title: tr('Add the rest of the playlist'),
    body: `<p style="margin-top:0">${tr('Spotify only sends the first 100 songs through a link. Here\'s how to get the rest of “{name}”:', { name: esc(p.name) })}</p>
      <ol style="margin:0 0 14px;padding-left:20px;line-height:1.8">
        <li>${tr('Open {link} and sign in with your Spotify account.', { link: '<a href="https://exportify.net" target="_blank" rel="noopener"><b>exportify.net</b></a>' })}</li>
        <li>${tr('Click <b>Export</b> next to the playlist. A CSV file is downloaded.')}<br><span class="muted">${tr('The playlist has to be in your Spotify library (your own or a saved playlist).')}</span></li>
        <li>${tr('Drag the file in here or choose it.')}</li></ol>
      <div class="drop" id="cmp-drop"><div class="big">${I.import}</div><p><b>${tr('Drag the CSV file here')}</b><br>${tr('or')}</p><button class="btn" id="cmp-pick">${tr('Choose file')}</button>
        <input type="file" id="cmp-in" accept=".csv,.tsv,.json" hidden></div>
      <div id="cmp-msg"></div>`,
  });
  const msg = el.querySelector('#cmp-msg');
  const fi = el.querySelector('#cmp-in');
  const run = async (file) => {
    if (!file) return;
    msg.innerHTML = `<p class="muted">${tr('Reading file…')}</p>`;
    let groups;
    try {
      const { parseImportFile } = await import('./importers.js');
      groups = await parseImportFile(file);
    } catch (e) { msg.innerHTML = `<div class="errbox">${esc(e.message)}</div>`; return; }
    const cur = getPlaylist(pid);
    if (!cur) { close(); return; }
    // First check whether the file fits the playlist – only then create anything (otherwise "cancel" would leave
    // foreign songs in the library). Compared by Spotify ID, otherwise artist + title.
    const keyOf = (t) => t.spotifyUri || norm(`${t.artist} ${t.title}`);
    const have = new Set(cur.trackIds.map(getTrack).filter(Boolean).flatMap((t) => [t.spotifyUri, norm(`${t.artist} ${t.title}`)].filter(Boolean)));
    const fit = (g) => g.tracks.filter((t) => have.has(keyOf(t)) || have.has(norm(`${t.artist} ${t.title}`))).length;
    // with several lists in one file (Spotify data export), take the one that fits the playlist best
    const g = groups.filter((x) => !x.liked).sort((a, b) => fit(b) - fit(a))[0] || groups[0];
    const matching = fit(g);
    close();
    const need = Math.min(10, Math.ceil(cur.trackIds.length / 2));
    if (cur.trackIds.length && matching < need) {
      const ok = await confirmDialog(tr('This file doesn\'t fit “{name}” well: only {a} of {b} songs are in it. Add {n} songs anyway?', { name: cur.name, a: matching, b: cur.trackIds.length, n: g.tracks.length }), { ok: tr('Add anyway'), title: tr('Different playlist?') });
      if (!ok) return;
    }
    const ids = addTracks(mapImported(g.tracks));
    const inFile = new Set(ids);
    const before = new Set(cur.trackIds);
    // order of the file, then songs that are only in this playlist (e.g. added by hand)
    const order = [...new Set([...ids, ...cur.trackIds.filter((id) => !inFile.has(id))])];
    const fresh = order.filter((id) => !before.has(id));
    updatePlaylist(pid, { trackIds: order, source: cur.source ? { ...cur.source, partial: undefined } : cur.source });
    toast(fresh.length ? plural(fresh.length, '{n} song added – the playlist is now complete', '{n} songs added – the playlist is now complete') : tr('Nothing was missing – the playlist is complete'), 'ok', 5000);
    if (fresh.length) resolveAll(fresh);
  };
  el.querySelector('#cmp-pick').onclick = () => fi.click();
  fi.onchange = () => run(fi.files[0]);
  const drop = el.querySelector('#cmp-drop');
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', (e) => run((e.dataTransfer.files || [])[0]));
}


async function uploadCover(picture) {
  if (!picture || !picture.data) return null;
  try {
    const ext = /png/.test(picture.mime) ? 'png' : /webp/.test(picture.mime) ? 'webp' : 'jpg';
    return (await upload(new File([picture.data], `cover.${ext}`, { type: picture.mime }), 'cover')).url;
  } catch { return null; }
}

const AUDIO_RE = /\.(mp3|m4a|aac|flac|wav|ogg|oga|opus|weba|webm|mp4)$/i;

// Match your own files to the songs of a playlist (title/artist/length) → playback from the file instead of YouTube.
export function matchFilesSheet(pid) {
  const p = pid ? getPlaylist(pid) : null;
  const ids = p ? p.trackIds : libTracks().map((t) => t.id);
  const pool = ids.map(getTrack).filter((t) => t && !(t.src && t.src.type === 'local'));
  if (!pool.length) { toast(tr('All songs already have their own file')); return; }
  const { el, close } = openSheet({
    title: tr('Match own files'),
    wide: true,
    body: `<div id="m-body"><p class="muted" style="margin-top:0">${p ? tr('Choose your audio files or a whole folder (e.g. purchased MP3s). Sirtify matches them to the <b>{n} songs</b> of the playlist “{name}” – by title, artist and length.', { n: pool.length, name: esc(p.name) }) : tr('Choose your audio files or a whole folder (e.g. purchased MP3s). Sirtify matches them to the <b>{n} songs</b> in your library – by title, artist and length.', { n: pool.length })}
        ${tr('These songs then play from your own files instead of YouTube.')}</p>
      <div class="row-flex"><button class="btn primary" id="m-files">${I.upload} ${tr('Choose files')}</button><button class="btn" id="m-dir">${tr('Choose a whole folder')}</button></div></div>
      <input type="file" id="m-fi" accept="audio/*,.mp3,.m4a,.flac,.ogg,.opus,.wav,.aac" multiple hidden>
      <input type="file" id="m-di" webkitdirectory multiple hidden>`,
  });
  const body = el.querySelector('#m-body');
  el.querySelector('#m-files').onclick = () => el.querySelector('#m-fi').click();
  el.querySelector('#m-dir').onclick = () => el.querySelector('#m-di').click();
  const analyze = async (fileList) => {
    const files = [...fileList].filter((f) => AUDIO_RE.test(f.name) || f.type.startsWith('audio/'));
    if (!files.length) { toast(tr('No audio files found.'), 'err'); return; }
    const infos = [];
    for (let i = 0; i < files.length; i++) {
      body.innerHTML = `<p>${tr('Reading files… {a} of {b}', { a: i + 1, b: files.length })}</p><div class="progressbar"><i style="width:${Math.round((i / files.length) * 100)}%"></i></div>`;
      const f = files[i];
      const [tags, dur] = await Promise.all([readFileTags(f), readDuration(f)]);
      infos.push({ key: i, file: f, title: tags.title, artist: tags.artist, album: tags.album, picture: tags.picture, duration: dur, name: f.name });
    }
    const res = matchFiles(pool.map((t) => ({ id: t.id, title: t.title, artist: t.artist, duration: t.duration })), infos);
    const rows = res.matches.map((m) => {
      const t = getTrack(m.trackId), f = infos[m.fileKey];
      return `<label class="optrow" style="cursor:pointer"><input type="checkbox" data-k="${m.fileKey}" data-t="${m.trackId}" checked style="width:20px;height:20px;flex:none">
        <div class="txt"><div class="t ellip">${esc(t.title)} <span class="muted">– ${esc(t.artist)}</span></div><div class="s ellip">⇄ ${esc(f.name)}${f.duration ? ' · ' + fmtTime(f.duration) : ''}</div></div></label>`;
    }).join('');
    body.innerHTML = `<p>${tr('<b>{a} of {b}</b> songs found', { a: res.matches.length, b: pool.length })}${res.unmatchedFiles.length ? ', ' + tr('{n} files without a matching song', { n: res.unmatchedFiles.length }) : ''}.</p>
      ${res.matches.length ? `<div class="menu" style="max-height:44vh;overflow:auto">${rows}</div>` : `<div class="warnbox">${tr('No file matches the songs. Check that the files have title/artist in their tags or file name (“Artist - Title.mp3”).')}</div>`}
      ${res.unmatchedFiles.length ? `<label class="setrow" style="padding:10px 0"><span>${tr(p ? 'Add the remaining {n} files to the playlist as new songs' : 'Add the remaining {n} files to the library as new songs', { n: res.unmatchedFiles.length })}</span><span class="switch"><input type="checkbox" id="m-extra"><i></i></span></label>` : ''}
      <div class="row-flex" style="margin-top:12px;justify-content:flex-end"><button class="btn" id="m-cancel">${tr('Cancel')}</button><button class="btn primary" id="m-go" ${res.matches.length || res.unmatchedFiles.length ? '' : 'disabled'}>${tr('Match')}</button></div>`;
    body.querySelector('#m-cancel').onclick = close;
    body.querySelector('#m-go').onclick = async () => {
      const chosen = [...body.querySelectorAll('input[data-k]:checked')].map((c) => ({ k: +c.dataset.k, t: c.dataset.t }));
      const extra = body.querySelector('#m-extra') && body.querySelector('#m-extra').checked
        ? res.unmatchedFiles.map((k) => infos[k].file) : [];
      let done = 0, failed = 0;
      const total = chosen.length + extra.length;
      const show = (name) => { body.innerHTML = `<p>${tr('Uploading… {a} of {b}', { a: done, b: total })}${name ? '<br><span class="muted">' + esc(name) + '</span>' : ''}</p><div class="progressbar"><i style="width:${total ? Math.round((done / total) * 100) : 0}%"></i></div>`; };
      show('');
      for (const c of chosen) {
        const f = infos[c.k], t = getTrack(c.t);
        show(f.name);
        try {
          const up = await upload(f.file, 'audio');
          const patch = { src: { type: 'local', file: up.file }, auto: false, conf: true };
          if (!t.duration && f.duration) patch.duration = f.duration;
          if (!t.cover) { const cv = await uploadCover(f.picture); if (cv) patch.cover = cv; }
          if (!t.album && f.album) patch.album = f.album;
          updateTrack(c.t, patch);
        } catch (e) { failed++; }
        done++;
      }
      if (extra.length) {
        show(tr('More files…'));
        const newIds = await importLocalFiles(extra);
        if (p && newIds.length) addToPlaylist(p.id, newIds);
        done += extra.length;
      }
      close();
      toast(failed ? tr('{a} songs matched, {b} failed.', { a: chosen.length - failed, b: failed }) : tr('{n} songs now play from your files', { n: chosen.length }), failed ? 'err' : 'ok', 5000);
    };
  };
  el.querySelector('#m-fi').onchange = (e) => analyze(e.target.files);
  el.querySelector('#m-di').onchange = (e) => analyze(e.target.files);
}

// Upload your own files → create tracks. Returns the track IDs.
export async function importLocalFiles(files, onProgress) {
  const ids = [];
  let n = 0;
  for (const f of files) {
    n++;
    try {
      const [tags, dur] = await Promise.all([readFileTags(f), readDuration(f)]);
      const up = await upload(f, 'audio', (pr) => onProgress && onProgress(f, n, files.length, pr));
      const cover = await uploadCover(tags.picture);
      const [id] = addTracks([{ title: tags.title, artist: tags.artist, album: tags.album, duration: dur, cover, src: { type: 'local', file: up.file } }]);
      ids.push(id);
      if (onProgress) onProgress(f, n, files.length, 1, true);
    } catch (e) {
      if (onProgress) onProgress(f, n, files.length, 0, false, e.message);
    }
  }
  return ids;
}

export { closeSheet };
