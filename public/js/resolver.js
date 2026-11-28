// Assigns a playable source to imported songs (e.g. from Spotify).
// How it works: the server searches YouTube, rates the results (studio version, matching length, Topic channel)
// and returns the best candidates. The best one is stored, the others as alternatives.

import { api } from './api.js';
import { S, getTrack, commit, emit } from './store.js';
import { t as tr } from './i18n.js';

const inflight = new Map();
export const bulk = { running: false, total: 0, done: 0, failed: 0, cancel: false, lastError: '' };

export function needsSource(t) { return t && !t.src; }

export function ensureSource(id, { prio = false } = {}) {
  if (inflight.has(id)) return inflight.get(id);
  const p = (async () => {
    const t = getTrack(id);
    if (!t) throw new Error(tr('Song not found.'));
    if (t.src) return t.src;
    const qs = new URLSearchParams({ artist: t.artist || '', title: t.title, duration: String(t.duration || 0) });
    if (prio) qs.set('prio', '1'); // the user is waiting for it → serve before the background matching
    const r = await api('/api/resolve?' + qs);
    if (!r.best) {
      commit((d) => { if (d.tracks[id]) d.tracks[id].noSource = Date.now(); });
      throw new Error(tr('No source found for “{title}”.', { title: t.title }));
    }
    const src = { type: 'yt', videoId: r.best.videoId };
    commit((d) => {
      const x = d.tracks[id];
      if (!x) return;
      if (!x.src) {
        x.src = src;
        x.auto = true;
        x.conf = !!r.confident;
      }
      x.alts = r.alts.map((a) => ({ videoId: a.videoId, title: a.title, channel: a.channel, duration: a.duration }));
      delete x.noSource;
      if (!x.cover && r.best.cover) x.cover = r.best.cover;
      if (!x.duration && r.best.duration) x.duration = r.best.duration;
    });
    return getTrack(id).src;
  })().finally(() => inflight.delete(id));
  inflight.set(id, p);
  return p;
}

// Match many songs one after another (slightly in parallel).
export async function resolveAll(ids, { retryFailed = false } = {}) {
  if (bulk.running) return;
  const todo = ids.filter((id) => {
    const t = getTrack(id);
    return t && !t.src && (retryFailed || !t.noSource);
  });
  if (!todo.length) return;
  Object.assign(bulk, { running: true, total: todo.length, done: 0, failed: 0, cancel: false, lastError: '' });
  emit('bulk');
  let i = 0;
  const retry = [];
  // "No source found" is final; network/YouTube dropouts (the server reports an error) are retried at the end.
  const worker = async () => {
    while (!bulk.cancel) {
      const id = todo[i++];
      if (!id) return;
      try { await ensureSource(id); } catch (e) {
        if (!/^Keine Quelle/.test(e.message || '')) retry.push(id); else bulk.failed++;
        bulk.lastError = e.message || '';
      }
      bulk.done++;
      emit('bulk');
      await new Promise((r) => setTimeout(r, 250));
    }
  };
  await Promise.all([worker(), worker()]);
  for (let round = 0; round < 2 && retry.length && !bulk.cancel; round++) {
    await new Promise((r) => setTimeout(r, 6000 * (round + 1))); // give YouTube a breather
    const again = retry.splice(0).filter((id) => { const t = getTrack(id); return t && !t.src; });
    for (const id of again) {
      if (bulk.cancel) break;
      try { await ensureSource(id); } catch (e) { if (round === 1 || /^Keine Quelle/.test(e.message || '')) bulk.failed++; else retry.push(id); bulk.lastError = e.message || ''; }
      emit('bulk');
      await new Promise((r) => setTimeout(r, 600));
    }
  }
  bulk.failed += retry.length;
  bulk.running = false;
  emit('bulk');
}

export function unresolvedIds() {
  return Object.values(S.data.tracks).filter((t) => !t.src).map((t) => t.id);
}
