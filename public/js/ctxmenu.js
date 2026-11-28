// Right-click menus (computer): songs, playlists, artists, albums. With submenus, arrow keys and Esc.
// showMenu() only draws; the entries are built by trackItems()/playlistItems()/… Catching the right-click happens in app.js.

import {
  S, getTrack, getPlaylist, isLiked, toggleLike, addTracks, addToPlaylist, createPlaylist, removeFromPlaylist,
  deleteTrack, deletePlaylist, isFollowing, toggleFollow, albumsIndex,
} from './store.js';
import { P, playContext, enqueueNext, enqueueEnd } from './player.js';
import {
  go, chooseSourceSheet, editTrackSheet, editPlaylistSheet, refreshPlaylist, playlistMenu, queuePlaylist, radioForTrack, radioForArtist, radioForIds,
} from './actions.js';
import { resolveAll } from './resolver.js';
import { esc, I, toast } from './util.js';
import { confirmDialog, promptDialog } from './ui.js';
import { t as tr } from './i18n.js';

let st = null; // { els: [menu levels], timer, mark, off }

export const menuOpen = () => !!st;

export function closeMenu() {
  if (!st) return;
  const s = st;
  st = null;
  clearTimeout(s.timer);
  s.els.forEach((e) => e.remove());
  if (s.mark) s.mark.classList.remove('ctx-on');
  s.off();
}

function fit(el, x, y) {
  const w = el.offsetWidth, h = el.offsetHeight;
  el.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + 'px';
  el.style.top = Math.max(8, Math.min(y, innerHeight - h - 8)) + 'px';
}

function level(items, depth, place) {
  while (st.els.length > depth) st.els.pop().remove();
  const el = document.createElement('div');
  el.className = 'ctxmenu' + (depth ? ' sub' : '');
  el.setAttribute('role', 'menu');
  el.innerHTML = items.map((it, i) => (it.sep ? '<hr>'
    : `<button role="menuitem" data-i="${i}" class="${it.danger ? 'danger ' : ''}${it.on ? 'on' : ''}" ${it.disabled ? 'disabled' : ''}>${it.icon || '<span class="noic"></span>'}<span class="mi-t">${esc(it.raw ? it.label : tr(it.label))}</span>${it.sub ? `<span class="chev">${I.right}</span>` : ''}</button>`)).join('');
  document.body.appendChild(el);
  st.els.push(el);
  place(el);
  el.addEventListener('mouseover', (e) => {
    const b = e.target.closest('button[data-i]');
    if (!b || b.disabled || !st) return;
    const it = items[+b.dataset.i];
    clearTimeout(st.timer);
    b.focus({ preventScroll: true });
    if (it.sub) st.timer = setTimeout(() => openSub(el, b, it, depth), 110);
    else st.timer = setTimeout(() => { if (st) while (st.els.length > depth + 1) st.els.pop().remove(); }, 150);
  });
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-i]');
    if (!b || b.disabled) return;
    const it = items[+b.dataset.i];
    if (it.sub) { openSub(el, b, it, depth); return; }
    closeMenu();
    if (it.run) Promise.resolve().then(() => it.run()).catch((err) => toast(err.message || String(err), 'err'));
  });
  el._items = items;
  return el;
}

function openSub(parent, btn, it, depth) {
  if (!st || (st.els[depth + 1] && st.els[depth + 1]._from === btn)) return;
  const r = btn.getBoundingClientRect();
  const sub = level(it.sub, depth + 1, (el) => {
    const w = el.offsetWidth;
    const pr = parent.getBoundingClientRect();
    const left = pr.right + w + 4 <= innerWidth ? pr.right - 2 : pr.left - w + 2;
    el.style.left = Math.max(8, left) + 'px';
    el.style.top = '0px';
    fit(el, Math.max(8, left), r.top - 4);
  });
  sub._from = btn;
  return sub;
}

export function showMenu(x, y, items, { mark = null } = {}) {
  closeMenu();
  const clean = items.filter(Boolean);
  // remove duplicate/unneeded separators
  const flat = clean.filter((it, i) => !(it.sep && (i === 0 || i === clean.length - 1 || clean[i - 1].sep)));
  if (!flat.length) return;
  const onDown = (e) => { if (!e.target.closest('.ctxmenu')) closeMenu(); };
  const onWheel = (e) => { if (!e.target.closest('.ctxmenu')) closeMenu(); };
  const onKey = (e) => {
    if (!st) return;
    const top = st.els[st.els.length - 1];
    const btns = [...top.querySelectorAll('button:not([disabled])')];
    const cur = btns.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!btns.length) return;
      const n = e.key === 'ArrowDown' ? (cur + 1) % btns.length : (cur <= 0 ? btns.length - 1 : cur - 1);
      btns[n].focus();
    } else if (e.key === 'ArrowRight' && cur >= 0) {
      const it = top._items[+btns[cur].dataset.i];
      if (it && it.sub) { e.preventDefault(); const sub = openSub(top, btns[cur], it, st.els.length - 1); if (sub) { const f = sub.querySelector('button:not([disabled])'); if (f) f.focus(); } }
    } else if (e.key === 'ArrowLeft' && st.els.length > 1) {
      e.preventDefault();
      const gone = st.els.pop();
      const from = gone._from;
      gone.remove();
      if (from) from.focus();
    }
  };
  document.addEventListener('mousedown', onDown, true);
  document.addEventListener('wheel', onWheel, { capture: true, passive: true });
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('blur', closeMenu);
  window.addEventListener('resize', closeMenu);
  st = {
    els: [], timer: 0, mark,
    off: () => {
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('wheel', onWheel, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('blur', closeMenu);
      window.removeEventListener('resize', closeMenu);
    },
  };
  if (mark) mark.classList.add('ctx-on');
  level(flat, 0, (el) => fit(el, x, y));
}

// ------------------------------------------------------------------ Entries

const firstArtist = (a) => String(a || '').split(/,\s*/)[0];
const sep = { sep: true };

// ref: { id } (song in the data) or { item } (result from the catalog/YouTube/recommendations – only created when needed)
export function trackItems(ref, opts = {}) {
  let id = ref.id || null;
  const ensure = () => id || (id = addTracks([ref.item])[0]);
  const t = id ? getTrack(id) : ref.item;
  if (!t) return [];
  const liked = id ? isLiked(id) : false;
  const inLib = !!id && t.lib !== false;
  const artists = String(t.artist || '').split(/,\s*/).filter(Boolean);
  const items = [
    { label: 'Play', icon: I.play, run: () => (opts.play ? opts.play() : playContext([ensure()], ensure())) },
    { label: 'Play next', icon: I.queue, run: () => enqueueNext(ensure()) },
    { label: 'Add to queue', icon: I.plus, run: () => enqueueEnd(ensure()) },
    sep,
    {
      label: 'Add to playlist', icon: I.library,
      sub: [
        { label: 'New playlist…', icon: I.plus, run: async () => { const name = await promptDialog({ title: tr('New playlist'), label: tr('Name'), value: t.title || tr('New playlist'), ok: tr('Create') }); if (name) { createPlaylist({ name, trackIds: [ensure()] }); toast(tr('Playlist “{name}” created', { name }), 'ok'); } } },
        { label: 'Liked Songs', icon: liked ? I.checkc : I.heart, on: liked, run: () => { if (isLiked(ensure())) toast(tr('Already in Liked Songs')); else { toggleLike(ensure()); toast(tr('Added to Liked Songs')); } } },
        sep,
        ...S.data.playlists.map((p) => {
          const has = !!id && p.trackIds.includes(id);
          return { label: p.name, raw: true, icon: has ? I.check : I.library, on: has, run: () => { const n = addToPlaylist(p.id, [ensure()]); toast(n ? tr('Added to “{name}”', { name: p.name }) : tr('Already in the playlist')); } };
        }),
      ],
    },
    { label: liked ? 'Remove from Liked Songs' : 'Add to Liked Songs', icon: liked ? I.heartFill : I.heart, run: () => toast(tr(toggleLike(ensure()) ? 'Added to Liked Songs' : 'Removed from Liked Songs')) },
  ];
  if (opts.playlistId && opts.index >= 0) items.push({ label: 'Remove from this playlist', icon: I.close, run: () => { removeFromPlaylist(opts.playlistId, opts.index); toast(tr('Removed from playlist')); } });
  items.push(sep);
  items.push({ label: 'Lyrics and details', icon: I.lyrics, run: () => go('#/song/' + encodeURIComponent(ensure())) });
  items.push({ label: 'Start song radio', icon: I.radio, run: () => radioForTrack(ensure()) });
  if (artists.length === 1) items.push({ label: 'Go to artist', icon: I.user, run: () => go('#/artist/' + encodeURIComponent(artists[0])) });
  else if (artists.length > 1) items.push({ label: 'Go to artist', icon: I.user, sub: artists.map((a) => ({ label: a, raw: true, icon: I.user, run: () => go('#/artist/' + encodeURIComponent(a)) })) });
  if (t.album) {
    items.push({ label: 'Go to album', icon: I.note, run: () => go(inLib ? '#/album/' + encodeURIComponent(t.album) : `#/calbum?artist=${encodeURIComponent(firstArtist(t.artist))}&album=${encodeURIComponent(t.album)}`) });
  }
  if (id) {
    items.push(sep);
    items.push({ label: 'Change source', icon: I.swap, run: () => chooseSourceSheet(id) });
    items.push({ label: 'Edit title and artist', icon: I.edit, run: () => editTrackSheet(id) });
    if (t.src && t.src.type === 'yt') items.push({ label: 'Open on YouTube', icon: I.external, run: () => window.open(`https://www.youtube.com/watch?v=${t.src.videoId}`, '_blank', 'noopener') });
  }
  if (inLib) {
    items.push(sep);
    items.push({
      label: 'Delete from library', icon: I.trash, danger: true,
      run: async () => { if (await confirmDialog(tr('Delete “{title}” from your whole library? (Also from all playlists.)', { title: t.title }), { ok: tr('Delete'), danger: true })) { deleteTrack(id); toast(tr('Deleted')); } },
    });
  }
  return items;
}

export function playlistItems(pid) {
  const p = getPlaylist(pid);
  if (!p) return [];
  const has = p.trackIds.length > 0;
  const items = [
    { label: 'Play', icon: I.play, disabled: !has, run: () => playContext(p.trackIds) },
    { label: 'Shuffle', icon: I.shuffle, disabled: !has, run: () => playContext(p.trackIds, null, { shuffle: true }) },
    { label: 'Add to queue', icon: I.queue, disabled: !has, run: () => queuePlaylist(p) },
    { label: 'Start playlist radio', icon: I.radio, disabled: !has, run: () => radioForIds(p.name, p.trackIds) },
    sep,
    { label: 'Edit name and description', icon: I.edit, run: () => editPlaylistSheet(pid) },
  ];
  if (p.trackIds.some((id) => getTrack(id) && !getTrack(id).src)) items.push({ label: 'Match all missing sources', icon: I.link, run: () => resolveAll(p.trackIds, { retryFailed: true }) });
  if (p.source) items.push({ label: 'Update from source', icon: I.refresh, run: () => refreshPlaylist(pid) });
  items.push({ label: 'More options…', icon: I.more, run: () => playlistMenu(pid) });
  items.push(sep);
  items.push({
    label: 'Delete playlist', icon: I.trash, danger: true,
    run: async () => { if (await confirmDialog(tr('Delete playlist “{name}”? The songs stay in your library.', { name: p.name }), { ok: tr('Delete'), danger: true })) { deletePlaylist(pid); if ((location.hash || '').includes(pid)) go('#/library'); toast(tr('Playlist deleted')); } },
  });
  return items;
}

export function likedItems() {
  const ids = S.data.liked;
  return [
    { label: 'Play', icon: I.play, disabled: !ids.length, run: () => playContext(ids) },
    { label: 'Shuffle', icon: I.shuffle, disabled: !ids.length, run: () => playContext(ids, null, { shuffle: true }) },
    { label: 'Add to queue', icon: I.queue, disabled: !ids.length, run: () => queuePlaylist({ trackIds: ids }) },
    { label: 'Start radio', icon: I.radio, disabled: !ids.length, run: () => radioForIds(tr('Liked Songs'), ids) },
  ];
}

export function artistItems(name) {
  const on = isFollowing(name);
  return [
    { label: 'Open artist profile', icon: I.user, run: () => go('#/artist/' + encodeURIComponent(name)) },
    { label: 'Start artist radio', icon: I.radio, run: () => radioForArtist(name) },
    { label: on ? 'Unfollow' : 'Follow', icon: on ? I.check : I.plusc, run: () => toast(toggleFollow(name) ? tr('You\'re now following “{name}”', { name }) : tr('Unfollowed')) },
  ];
}

export function albumItems(name) {
  const ids = (albumsIndex().find(([n]) => n === name) || [name, []])[1];
  return [
    { label: 'Play', icon: I.play, disabled: !ids.length, run: () => playContext(ids) },
    { label: 'Add to queue', icon: I.queue, disabled: !ids.length, run: () => queuePlaylist({ trackIds: ids }) },
    { label: 'Start radio', icon: I.radio, disabled: !ids.length, run: () => radioForIds(name, ids) },
    { label: 'Open album', icon: I.note, run: () => go('#/album/' + encodeURIComponent(name)) },
  ];
}

export const curRef = () => (P.cur && getTrack(P.cur) ? { id: P.cur } : null);
