// Playback engine: queue, shuffle/repeat and two ways of playing behind one interface:
//   • AudioEngine – your own music files (<audio>)
//   • YTEngine    – YouTube through the official IFrame player
// If a video fails (not embeddable, deleted), the player automatically tries the next
// stored alternative.

import { S, getTrack, pushRecent, pref, setPref, updateTrack, addTracks } from './store.js';
import { api } from './api.js';
import { ensureSource } from './resolver.js';
import { shuffled, toast, clamp } from './util.js';
import { t as tr } from './i18n.js';

const listeners = new Set();
export const onPlayer = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const fire = (kind) => listeners.forEach((f) => { try { f(kind); } catch (e) { console.error(e); } });

export const P = {
  base: [],            // original order of the context
  ids: [],             // actual play order (mixed when shuffling)
  i: -1,
  cur: null,
  shuffle: pref('shuffle', false),
  repeat: pref('repeat', 'off'), // off | all | one
  volume: clamp(pref('volume', 0.8), 0, 1),
  muted: false,
  state: 'idle',       // idle | loading | playing | paused
  time: 0,
  dur: 0,
  kind: null,          // audio | yt
  sleepAt: 0,
  autoplay: pref('autoplay', true), // append similar songs at the end of the queue
  auto: new Set(),                  // IDs of the automatically appended (recommended) songs
  pendingTime: 0,
  fails: 0,
  radio: null,         // { label, seeds } while a radio is running: endless similar songs (autoplay is then always on)
};

let active = null;
let token = 0;

// Timing of the last playback attempts (for the diagnostics page): how long does each step take?
export const traces = [];
let curTrace = null;
function newTrace(t, kind) {
  curTrace = { title: t.title, kind, t0: performance.now(), at: Date.now(), marks: {} };
  traces.unshift(curTrace);
  if (traces.length > 15) traces.pop();
}
function markPre(name) { if (curTrace) curTrace.marks['vorladen ' + name] = Math.round(performance.now() - curTrace.t0); }
function mark(name) { if (curTrace && curTrace.marks[name] == null) curTrace.marks[name] = Math.round(performance.now() - curTrace.t0); }
const tried = {};      // trackId → Set(videoId) of sources that already failed

// ------------------------------------------------------------------ Engines

class AudioEngine {
  constructor() {
    const a = (this.el = new Audio());
    a.preload = 'auto';
    a.setAttribute('playsinline', '');
    a.addEventListener('timeupdate', () => onTime(this, a.currentTime, a.duration));
    a.addEventListener('durationchange', () => onTime(this, a.currentTime, a.duration));
    a.addEventListener('ended', () => onEnded(this));
    a.addEventListener('playing', () => onState(this, 'playing'));
    a.addEventListener('waiting', () => { if (!a.paused) onState(this, 'loading'); });
    a.addEventListener('pause', () => { if (!a.ended) onState(this, 'paused'); });
    a.addEventListener('error', () => onError(this, a.error ? a.error.code : 0));
  }
  async load(file, startAt, autoplay) {
    const a = this.el;
    a.src = '/media/' + file;
    if (startAt) a.addEventListener('loadedmetadata', () => { try { a.currentTime = startAt; } catch { /* ignore */ } }, { once: true });
    if (autoplay) await this.play();
    else a.load();
  }
  async play() {
    try { await this.el.play(); } catch (e) {
      if (e.name === 'NotAllowedError') { onState(this, 'paused'); toast(tr('Click Play to start playback.')); }
      else if (e.name !== 'AbortError') throw e;
    }
  }
  pause() { this.el.pause(); }
  seek(t) { try { this.el.currentTime = t; } catch { /* ignore */ } }
  now() { return this.el.currentTime; }
  setVolume(v) { this.el.volume = v; }
  stop() { this.el.pause(); this.el.removeAttribute('src'); this.el.load(); }
}

class YTEngine {
  constructor() {
    this.player = null;
    this.readyP = null;
    this.timer = 0;
    this.ignorePauseUntil = 0;
    this.userPauseAt = 0;
    this.vol = 80;
    this.noCookie = false;
    this.curVideoId = null;
    this.pre = { player: null, readyP: null, videoId: null, ready: false, started: false, loading: false };
  }
  playerVars() {
    const vars = { playsinline: 1, controls: 0, disablekb: 1, fs: 0, rel: 0, modestbranding: 1, iv_load_policy: 3, enablejsapi: 1 };
    if (/^https?:$/.test(location.protocol)) vars.origin = location.origin;
    return vars;
  }
  // Events of both players go through the same functions; what matters is WHICH player (e.target) reports them.
  events(resolve) {
    return {
      onReady: () => resolve && resolve(),
      onStateChange: (e) => { if (e.target === this.player && diagHook) diagHook('state', e.data); this.stateChange(e.data, e.target); },
      onError: (e) => {
        if (e.target !== this.player) { this.preError(); return; }
        if (diagHook) diagHook('error', e.data);
        onError(this, e.data);
      },
    };
  }
  ensure() {
    if (this.readyP) return this.readyP;
    this.readyP = new Promise((resolve, reject) => {
      const create = () => {
        try {
          this.player = new window.YT.Player('yt-host', {
            width: '100%', height: '100%', playerVars: this.playerVars(),
            ...(this.noCookie ? { host: 'https://www.youtube-nocookie.com' } : {}),
            events: this.events(resolve),
          });
        } catch (e) { reject(e); }
      };
      if (window.YT && window.YT.Player) return create();
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => { if (prev) prev(); create(); };
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      s.onerror = () => reject(new Error(tr('The YouTube player couldn\'t be loaded (internet?).')));
      document.head.appendChild(s);
      setTimeout(() => reject(new Error(tr('The YouTube player isn\'t responding.'))), 20000);
    }).catch((e) => { this.readyP = null; throw e; });
    return this.readyP;
  }
  stateChange(s, src) {
    if (src && src !== this.player) { this.preState(s, src); return; } // message from the preload player
    // -1 unstarted, 0 ended, 1 playing, 2 paused, 3 buffering, 5 cued
    if (s === 1) { this.startTimer(); onState(this, 'playing'); }
    else if (s === 3) onState(this, 'loading');
    else if (s === 2) {
      // ignore ghost pauses right after loading – unless the user paused themselves.
      const userPaused = Date.now() - this.userPauseAt < 2000;
      if (userPaused || Date.now() > this.ignorePauseUntil) { this.stopTimer(); onState(this, 'paused'); }
    }
    else if (s === 0) { this.stopTimer(); onEnded(this); }
    else if (s === 5) onState(this, 'paused');
  }
  startTimer() {
    this.stopTimer();
    this.timer = setInterval(() => {
      try { onTime(this, this.player.getCurrentTime(), this.player.getDuration()); } catch { /* player not ready yet */ }
    }, 250);
  }
  stopTimer() { clearInterval(this.timer); this.timer = 0; }
  syncState() {
    try { if (this.player && this.player.getPlayerState) this.stateChange(this.player.getPlayerState()); } catch { /* ignore */ }
  }
  async load(videoId, startAt, autoplay) {
    await this.ensure();
    // The next song has already been preloaded in the second player → just switch (no loading, hardly any pause)
    if (autoplay && !startAt && this.pre.videoId === videoId && this.pre.ready && this.pre.player) {
      this.swapToPre(videoId);
      return 'swap';
    }
    this.clearPre();
    this.ignorePauseUntil = Date.now() + 1200;
    const arg = { videoId, startSeconds: startAt || 0 };
    this.curVideoId = videoId;
    if (autoplay) this.player.loadVideoById(arg); else this.player.cueVideoById(arg);
    this.player.setVolume(this.vol);
  }

  // ---- Preloading: a second, invisible player loads the next song muted and pauses it
  async ensurePre() {
    if (this.pre.readyP) return this.pre.readyP;
    this.pre.readyP = this.ensure().then(() => new Promise((resolve, reject) => {
      const wrap = document.getElementById('yt-wrap');
      if (!wrap) { reject(new Error('no player area')); return; }
      if (!document.getElementById('yt-host2')) { const d = document.createElement('div'); d.id = 'yt-host2'; wrap.appendChild(d); }
      try {
        this.pre.player = new window.YT.Player('yt-host2', {
          width: '100%', height: '100%', playerVars: this.playerVars(),
          ...(this.noCookie ? { host: 'https://www.youtube-nocookie.com' } : {}),
          events: this.events(() => { try { this.pre.player.getIframe().style.visibility = 'hidden'; } catch { /* ignore */ } resolve(); }),
        });
      } catch (e) { reject(e); }
      setTimeout(() => reject(new Error('The preload player is not responding.')), 20000);
    })).catch((e) => { this.pre.readyP = null; throw e; });
    return this.pre.readyP;
  }
  async preload(videoId) {
    if (!videoId || this.pre.videoId === videoId || this.curVideoId === videoId) return;
    this.pre.videoId = videoId;
    this.pre.ready = false;
    this.pre.started = false;
    this.pre.loading = true;
    try { await this.ensurePre(); } catch { if (this.pre.videoId === videoId) this.pre.videoId = null; this.pre.loading = false; return; }
    if (this.pre.videoId !== videoId) return; // something else by now
    try {
      const pp = this.pre.player;
      pp.mute();
      pp.loadVideoById({ videoId, startSeconds: 0 });
      markPre('start');
      setTimeout(() => { if (this.pre.videoId === videoId && !this.pre.ready) { this.pre.loading = false; } }, 15000);
    } catch { this.pre.videoId = null; this.pre.loading = false; }
  }
  preState(s, src) {
    if (src !== this.pre.player) return;
    // 1 = playing (muted) → pause right away, the start is buffered then; after that "ready"
    if (s === 1 && this.pre.loading && this.pre.videoId) {
      this.pre.started = true;
      try { src.pauseVideo(); } catch { /* ignore */ }
    } else if (s === 2 && this.pre.started && this.pre.videoId) {
      this.pre.ready = true;
      this.pre.loading = false;
      markPre('bereit');
    } else if (s === 1 && !this.pre.videoId) {
      try { src.stopVideo(); } catch { /* ignore */ }
    }
  }
  preError() { this.pre.videoId = null; this.pre.ready = false; this.pre.loading = false; }
  clearPre() {
    if (this.pre.videoId || this.pre.loading) { try { this.pre.player && this.pre.player.stopVideo(); } catch { /* ignore */ } }
    this.pre.videoId = null; this.pre.ready = false; this.pre.started = false; this.pre.loading = false;
  }
  swapToPre(videoId) {
    const nu = this.pre.player, old = this.player;
    this.ignorePauseUntil = Date.now() + 1500;
    this.player = nu;
    this.pre.player = old;
    this.pre.videoId = null; this.pre.ready = false; this.pre.started = false; this.pre.loading = false;
    this.curVideoId = videoId;
    try { nu.getIframe().style.visibility = 'visible'; old.getIframe().style.visibility = 'hidden'; } catch { /* ignore */ }
    try { nu.seekTo(0, true); nu.unMute(); nu.setVolume(this.vol); nu.playVideo(); } catch { /* ignore */ }
    try { old.mute(); old.stopVideo(); } catch { /* ignore */ }
    markPre('umgeschaltet');
  }
  async play() { await this.ensure(); this.player.playVideo(); }
  pause() { this.userPauseAt = Date.now(); if (this.player) this.player.pauseVideo(); }
  seek(t) { if (this.player) this.player.seekTo(t, true); }
  now() { return this.player && this.player.getCurrentTime ? this.player.getCurrentTime() : NaN; }
  setVolume(v) { this.vol = Math.round(v * 100); if (this.player && this.player.setVolume) this.player.setVolume(this.vol); }
  // the requested volume applies to the playing player; the preload player stays muted until the switch
  stop() { this.stopTimer(); this.clearPre(); try { if (this.player) this.player.stopVideo(); } catch { /* ignore */ } }
  warm() { this.ensure().catch(() => {}); }
  // error 153: some environments only accept YouTube's privacy-enhanced host
  switchToNoCookie() {
    if (this.noCookie) return false;
    this.noCookie = true;
    this.stopTimer();
    try { if (this.player && this.player.destroy) this.player.destroy(); } catch { /* ignore */ }
    try { if (this.pre.player && this.pre.player.destroy) this.pre.player.destroy(); } catch { /* ignore */ }
    this.pre = { player: null, readyP: null, videoId: null, ready: false, started: false, loading: false };
    this.curVideoId = null;
    this.player = null;
    this.readyP = null;
    const wrap = document.getElementById('yt-wrap');
    if (wrap && !document.getElementById('yt-host')) { const d = document.createElement('div'); d.id = 'yt-host'; wrap.appendChild(d); }
    return true;
  }
}

let diagHook = null;

const engines = { audio: null, yt: null };
const engine = (k) => (engines[k] ||= k === 'audio' ? new AudioEngine() : new YTEngine());

// Warm-up: the YouTube player is loaded on the first click, so that starting a song later works without waiting.
export function warmUp() {
  try { engine('yt').warm(); } catch { /* ignore */ }
}

// ------------------------------------------------------------------ Listening history (for the recap and history list)
// A play counts after 30 seconds heard (for songs under 1 minute, after half). It is stored on the server
// (data/history.jsonl); only the time the song is actually playing is counted.
let hist = null; // { id, t0, s, last }
function histBegin(id) { histEnd(); hist = { id, t0: Date.now(), s: 0, last: 0 }; }
function histTick() {
  if (!hist) return;
  const now = performance.now();
  if (P.state === 'playing' && hist.last) hist.s += Math.min(1, (now - hist.last) / 1000);
  hist.last = P.state === 'playing' ? now : 0;
}
function histEnd(beacon = false) {
  if (!hist) return;
  histTick();
  const h = hist;
  hist = null;
  const t = getTrack(h.id);
  if (!t) return;
  const dur = t.duration || P.dur || 0;
  if (!(h.s >= 30 || (dur > 0 && dur < 60 && h.s >= dur * 0.5))) return;
  const body = JSON.stringify({ a: t.artist || '', ti: t.title, al: t.album || '', s: Math.round(h.s), t: h.t0 });
  try {
    if (beacon && navigator.sendBeacon) navigator.sendBeacon('/api/history', new Blob([body], { type: 'text/plain' }));
    else fetch('/api/history', { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(() => {});
  } catch { /* the history is only an extra */ }
}
window.addEventListener('pagehide', () => histEnd(true));

// ------------------------------------------------------------------ Engine callbacks

function onState(eng, s) {
  if (eng !== active) return;
  if (s === 'playing') { P.fails = 0; mark('playing'); }
  if (P.state === s) return;
  P.state = s;
  histTick();
  document.body.classList.toggle('paused', s !== 'playing');
  updateSession();
  fire('state');
}

let lastPersist = 0;
let lastPos = 0;
function onTime(eng, t, d) {
  if (eng !== active) return;
  if (isFinite(t)) P.time = t;
  if (isFinite(d) && d > 0) {
    if (Math.abs(d - P.dur) > 0.5) {
      P.dur = d;
      const tr = getTrack(P.cur);
      if (tr && !tr.duration) updateTrack(tr.id, { duration: Math.round(d) });
    }
  }
  histTick();
  maybePreload();
  fire('time');
  const now = Date.now();
  if (now - lastPersist > 5000) { lastPersist = now; setPref('pos', { id: P.cur, t: P.time }); }
  if (now - lastPos > 1000 && 'mediaSession' in navigator && P.dur > 0 && P.time <= P.dur) {
    lastPos = now;
    try { navigator.mediaSession.setPositionState({ duration: P.dur, position: P.time, playbackRate: 1 }); } catch { /* ignore */ }
  }
  if (P.sleepAt && now >= P.sleepAt) { setSleep(null); pause(); toast(tr('Sleep timer: playback stopped. Good night.')); }
}

// About 25 seconds before the end, a second player preloads the next song (if it's a YouTube song).
export const gaplessOn = () => pref('gapless', true);
export function setGapless(on) { setPref('gapless', !!on); if (!on && engines.yt) engines.yt.clearPre(); fire('mode'); }
function maybePreload() {
  if (!active || active !== engines.yt || P.state !== 'playing' || !P.dur || P.repeat === 'one' || !gaplessOn()) return;
  const left = P.dur - P.time;
  if (left > 25 || left < 0.5) return;
  const ni = P.i + 1 < P.ids.length ? P.i + 1 : P.repeat === 'all' ? 0 : -1;
  const t = ni >= 0 ? getTrack(P.ids[ni]) : null;
  if (!t || !t.src || t.src.type !== 'yt') return;
  active.preload(t.src.videoId);
}

function onEnded(eng) {
  if (eng !== active) return;
  histEnd();
  next(true);
}

const YT_ERRORS = {
  2: 'invalid video ID',
  5: 'error in the HTML5 player',
  100: 'video not found or private',
  101: 'the owner doesn\'t allow embedding',
  150: 'the owner doesn\'t allow embedding',
  153: 'YouTube rejects this address (error 153)',
};
const ytErr = (code) => (YT_ERRORS[code] ? tr(YT_ERRORS[code]) : tr('Error {s}', { s: code }));
const isIpHost = () => /^(\d{1,3}\.){3}\d{1,3}$/.test(location.hostname) || /^\[/.test(location.hostname);
let hintedOrigin = 0;

function onError(eng, code) {
  if (eng !== active) return;
  const t = getTrack(P.cur);
  const my = token;
  if (!t) return failed(my);
  const set = (tried[t.id] ||= new Set());
  if (t.src && t.src.type === 'yt') set.add(t.src.videoId);
  if (code === 153 && eng.switchToNoCookie && eng.switchToNoCookie()) {
    toast(tr('YouTube rejects the embed – trying privacy mode …'));
    startTrack(t.id, { startAt: 0 });
    return;
  }
  if (t.src && t.src.type === 'yt') {
    // Error 153 concerns the address of the app, not the single video – alternatives would fail the same way.
    const originProblem = code === 153 || (isIpHost() && (code === 101 || code === 150));
    if (originProblem && Date.now() - hintedOrigin > 30000) {
      hintedOrigin = Date.now();
      toast(tr('YouTube blocks playback from this address ({err}). Close Sirtify and start it again.', { err: ytErr(code) }), 'err', 9000);
    }
    const alt = code === 153 ? null : (t.alts || []).find((a) => !set.has(a.videoId) && (!t.duration || !a.duration || Math.abs(a.duration - t.duration) < 20));
    if (alt) {
      // quietly take the next stored version – the user shouldn't notice
      updateTrack(t.id, { src: { type: 'yt', videoId: alt.videoId }, auto: true });
      startTrack(t.id, { startAt: 0 });
      return;
    }
    const giveUp = () => {
      if (my !== token) return;
      if (!originProblem) toast(tr('“{title}” can\'t be played on YouTube ({err}). Pick another video via ⋯ → “Change source”.', { title: t.title, err: ytErr(code) }), 'err', 6000);
      failed(my);
    };
    // no alternative stored: ask the server for a new version (without the ones that already failed)
    if (!originProblem && code !== 153 && set.size < 4) {
      reResolve(t, set).then((best) => {
        if (my !== token) return;
        if (best) startTrack(t.id, { startAt: 0 }); else giveUp();
      }).catch(giveUp);
      return;
    }
    giveUp();
    return;
  } else {
    toast(tr('“{title}” couldn\'t be played (format?).', { title: t.title }), 'err', 4500);
  }
  failed(my);
}

async function reResolve(t, set) {
  const qs = new URLSearchParams({ artist: t.artist || '', title: t.title, duration: String(t.duration || 0), prio: '1', exclude: [...set].join(',') });
  const r = await api('/api/resolve?' + qs);
  const best = (r.alts || []).find((a) => !set.has(a.videoId)) || null;
  if (!best) return null;
  updateTrack(t.id, { src: { type: 'yt', videoId: best.videoId }, auto: true, conf: false, alts: (r.alts || []).map((a) => ({ videoId: a.videoId, title: a.title, channel: a.channel, duration: a.duration })) });
  return best;
}

function failed(my) {
  if (my !== token) return;
  P.fails++;
  if (P.fails >= 4 || P.ids.length < 2) {
    P.fails = 0;
    P.state = 'paused';
    document.body.classList.add('paused');
    fire('state');
    return;
  }
  next(true);
}

// ------------------------------------------------------------------ Starting a song

let watchdog = 0;
// If a song neither plays nor reports an error after a while, don't hang silently.
function armWatchdog(my, eng) {
  clearTimeout(watchdog);
  watchdog = setTimeout(() => {
    if (my !== token || P.state !== 'loading') return;
    let st = null;
    try { if (eng.player && eng.player.getPlayerState) st = eng.player.getPlayerState(); } catch { /* ignore */ }
    if (eng === engines.yt && (st === -1 || st === 5 || st === 2 || st === null)) {
      // the player is ready but doesn't start by itself → the browser is blocking automatic playback
      P.state = 'paused';
      document.body.classList.add('paused');
      fire('state');
      toast(tr('Playback start was blocked – click Play once.'), '', 8000);
    } else {
      toast(tr('This is taking unusually long … (slow internet / YouTube?). Click Play to try again.'), '', 8000);
      P.state = 'paused';
      document.body.classList.add('paused');
      fire('state');
    }
  }, 9000);
}

async function startTrack(id, { autoplay = true, startAt = 0 } = {}) {
  const my = ++token;
  clearTimeout(watchdog);
  const t = getTrack(id);
  if (!t) { failed(my); return; }
  P.cur = id;
  P.time = startAt;
  P.dur = t.duration || 0;
  P.state = 'loading';
  P.loadStart = Date.now();
  document.body.classList.remove('paused');
  newTrace(t, t.src ? (t.src.type === 'local' ? 'audio' : 'yt') : 'suche');
  fire('track');
  persist();
  if (autoplay) { pushRecent(id); histBegin(id); }

  let src = t.src;
  if (!src) {
    try { src = await ensureSource(id, { prio: true }); } catch (e) {
      if (my !== token) return;
      toast(e.message, 'err');
      failed(my);
      return;
    }
    if (my !== token) return;
    mark('quelle');
    fire('track');
  }

  const kind = src.type === 'local' ? 'audio' : 'yt';
  const eng = engine(kind);
  if (active && active !== eng) active.stop();
  active = eng;
  P.kind = kind;
  document.body.classList.toggle('yt-active', kind === 'yt');
  applyVolume();
  if (curTrace) curTrace.kind = kind;
  if (autoplay) armWatchdog(my, eng);
  try {
    await eng.load(kind === 'audio' ? src.file : src.videoId, startAt, autoplay);
    mark('engine');
  } catch (e) {
    if (my !== token) return;
    toast(e.message || tr('Playback failed.'), 'err');
    failed(my);
    return;
  }
  if (my !== token) return;
  if (!autoplay) { P.state = 'paused'; document.body.classList.add('paused'); fire('state'); }
  updateSession();
  prefetchNext();
  maybeRefill();
}

// Match the next song in advance, so the transition works without a pause.
async function prefetchNext() {
  for (let k = 1; k <= 3; k++) {
    const nid = P.ids[P.i + k];
    const t = nid && getTrack(nid);
    if (t && !t.src && !t.noSource) { try { await ensureSource(nid); } catch { /* tried again on playback */ } }
  }
}

// ------------------------------------------------------------------ Public controls

export const currentTrack = () => (P.cur ? getTrack(P.cur) : null);

export function playContext(ids, startId = null, { shuffle } = {}) {
  ids = ids.filter((id) => getTrack(id));
  if (!ids.length) { toast(tr('No songs to play.')); return; }
  if (shuffle !== undefined) { P.shuffle = shuffle; setPref('shuffle', shuffle); }
  P.base = ids.slice();
  P.radio = null;     // normal playback ends a running radio
  P.auto = new Set(); // new context → discard old recommendations
  let start = startId ? ids.indexOf(startId) : -1;
  if (start < 0) start = P.shuffle ? Math.floor(Math.random() * ids.length) : 0;
  if (P.shuffle) {
    const rest = ids.filter((_, i) => i !== start);
    P.ids = [ids[start], ...shuffled(rest)];
    P.i = 0;
  } else {
    P.ids = ids.slice();
    P.i = start;
  }
  P.fails = 0;
  startTrack(P.ids[P.i]);
}

export function playOne(id) { playContext([id], id); }

// Radio: first plays `firstIds` (e.g. the chosen song), then 30 similar songs from the catalog; later new blocks
// are added automatically (always from the same seed songs, never repeats). Returns true if it started.
export async function startRadio({ label, seeds = [], firstIds = [] }) {
  const clean = seeds.filter((s) => s && s.title).map((s) => ({ artist: s.artist || '', title: s.title }));
  toast(tr('Starting “{label}” radio …', { label }));
  let list = [];
  try {
    const r = await api('/api/recommend', { method: 'POST', body: { seeds: clean, exclude: clean, limit: 30, perArtist: 2 } });
    list = (r && r.results) || [];
  } catch { list = []; }
  const first = firstIds.filter((id) => getTrack(id));
  if (!list.length && !first.length) { toast(tr('I don\'t know any matching songs for a “{label}” radio yet.', { label }), 'err'); return false; }
  const recIds = addTracks(list.map((x) => ({ title: x.title, artist: x.artist, album: x.album, duration: x.duration, cover: x.cover || null, lib: false })));
  const have = new Set(first);
  const rest = [...new Set(recIds)].filter((id) => !have.has(id));
  const order = [...first, ...rest];
  P.base = order.slice();
  P.ids = order.slice();
  P.i = 0;
  P.fails = 0;
  P.auto = new Set(rest);
  P.radio = list.length ? { label, seeds: clean } : null;
  if (!list.length) toast(tr('There are no similar songs to “{label}” in the catalog yet – only the song itself will play.', { label }));
  persist();
  startTrack(order[0]);
  fire('queue');
  return true;
}

export function toggle() {
  if (!P.cur) return;
  if (P.state === 'idle') { startTrack(P.cur, { startAt: P.pendingTime || 0 }); P.pendingTime = 0; return; }
  if (P.state === 'loading') {
    // Shortly after the click the normal loading is still running – if it gets stuck, the button should still do something.
    if (Date.now() - (P.loadStart || 0) < 2500) return;
    if (active) { active.play(); return; }
    startTrack(P.cur, { startAt: P.time || 0 });
    return;
  }
  if (P.state === 'playing') pause(); else resume();
}

export function pause() { if (active) active.pause(); }
export function resume() {
  if (P.state === 'idle') return toggle();
  if (active) { active.play(); return; }
  if (P.cur) startTrack(P.cur, { startAt: P.time || 0 });
}

// ------------------------------------------------------------------ Autoplay
// When the queue ends (and "repeat: all" is off), Sirtify automatically appends similar songs
// (same style as the songs played, from the song catalog). They are marked "Empfohlen" (recommended) in the queue.
// New songs are fetched two songs before the end already, so it continues without a pause.

let recLoading = null;

function recSeeds() {
  if (P.radio && P.radio.seeds && P.radio.seeds.length) return P.radio.seeds; // a radio sticks to its seed songs (no drifting)
  const ids = P.ids.filter((id) => !P.auto.has(id));
  const pool = ids.length ? ids : P.ids;
  const last = pool.slice(-4);
  const rest = pool.slice(0, -4);
  const picked = shuffled(rest).slice(0, 10);
  return [...picked, ...last].map(getTrack).filter(Boolean).map((t) => ({ artist: t.artist || '', title: t.title || '' }));
}

// One "block" of recommendations = 9 new songs; when it's done, the next block follows automatically (never the same songs).
export const REC_BLOCK = 9;

export async function recommendMore(count = REC_BLOCK) {
  if (recLoading) return recLoading;
  recLoading = (async () => {
    // exclude: everything in the queue (including earlier blocks) and what was played recently
    const seen = new Set([...P.ids, ...((S.data && S.data.recent) || [])]);
    const exclude = [...seen].map(getTrack).filter(Boolean).map((t) => ({ artist: t.artist || '', title: t.title || '' }));
    const r = await api('/api/recommend', { method: 'POST', body: { seeds: recSeeds(), exclude, limit: count } });
    const list = (r && r.results) || [];
    if (!list.length) return [];
    const ids = addTracks(list.map((x) => ({ title: x.title, artist: x.artist, album: x.album, duration: x.duration, cover: x.cover || null, lib: false })));
    const have = new Set(P.ids);
    const fresh = [...new Set(ids)].filter((id) => !have.has(id));
    for (const id of fresh) { P.ids.push(id); P.base.push(id); P.auto.add(id); }
    if (fresh.length) { persist(); fire('queue'); }
    return fresh;
  })().finally(() => { recLoading = null; });
  return recLoading;
}

// load more two songs before the end
function maybeRefill() {
  if ((!P.autoplay && !P.radio) || P.repeat === 'all' || recLoading || P.ids.length - P.i > 2) return;
  recommendMore().catch(() => {});
}

export function setAutoplay(on) {
  P.autoplay = !!on;
  setPref('autoplay', P.autoplay);
  fire('mode');
  if (P.autoplay && P.cur) maybeRefill();
}

// The queue has ended: get recommendations and keep playing; if that doesn't work, stop or start over.
async function continueWithRecommendations(auto) {
  const my = token;
  P.state = 'loading';
  fire('state');
  let fresh = [];
  try { fresh = await recommendMore(); } catch { fresh = []; }
  if (my !== token) return; // the user has started something else in the meantime
  if (fresh.length) {
    P.i = P.ids.indexOf(fresh[0]);
    startTrack(P.ids[P.i]);
    return;
  }
  if (auto) { P.i = 0; startTrack(P.ids[0], { autoplay: false }); return; }
  P.i = 0;
  startTrack(P.ids[0]);
}

export function next(auto = false) {
  if (!P.ids.length) return;
  if (auto && P.repeat === 'one') { histEnd(); histBegin(P.cur); seek(0); if (active) active.play(); return; }
  let ni = P.i + 1;
  if (ni >= P.ids.length) {
    if (P.repeat === 'all') ni = 0;
    else if (P.autoplay || P.radio) { if (!recLoading) continueWithRecommendations(auto); return; }
    else if (!auto) ni = 0;
    else { P.i = 0; startTrack(P.ids[0], { autoplay: false }); return; }
  }
  P.i = ni;
  startTrack(P.ids[ni]);
}

export function prev() {
  if (!P.ids.length) return;
  if (P.time > 3) { seek(0); return; }
  let pi = P.i - 1;
  if (pi < 0) pi = P.repeat === 'all' ? P.ids.length - 1 : 0;
  P.i = pi;
  startTrack(P.ids[pi]);
}

export function seek(t) {
  t = clamp(t, 0, P.dur || t);
  if (active) active.seek(t);
  P.time = t;
  seekAt = performance.now();
  fire('time');
}

// Exact playback time for the sing-along lyrics: asks the player directly (P.time is only updated every 250 ms).
// shortly after seeking the YouTube player still reports the old position → then the target time counts.
let seekAt = -1e9;
export function liveTime() {
  if (performance.now() - seekAt < 600 || P.state === 'loading') return P.time;
  try {
    const v = active && active.now ? active.now() : NaN;
    if (Number.isFinite(v)) return v;
  } catch { /* player not ready yet */ }
  return P.time;
}

export function setVolume(v) {
  P.volume = clamp(v, 0, 1);
  P.muted = false;
  setPref('volume', P.volume);
  applyVolume();
  fire('volume');
}
export function toggleMute() { P.muted = !P.muted; applyVolume(); fire('volume'); }
// The slider position (0–1) is converted into a volume that feels more even: finer at the bottom,
// coarser at the top (hearing is logarithmic). Without a curve, low settings jump up "with a bang".
export const VOLUME_CURVE = 1.6;
export const gainOf = (pos) => Math.pow(clamp(pos, 0, 1), VOLUME_CURVE);
function applyVolume() {
  const v = P.muted ? 0 : gainOf(P.volume);
  if (engines.audio) engines.audio.setVolume(v);
  if (engines.yt) engines.yt.setVolume(v);
}

export function toggleShuffle() {
  P.shuffle = !P.shuffle;
  setPref('shuffle', P.shuffle);
  if (P.cur) {
    if (P.shuffle) {
      const rest = P.base.slice();
      const at = rest.indexOf(P.cur);
      if (at >= 0) rest.splice(at, 1);
      P.ids = [P.cur, ...shuffled(rest)];
      P.i = 0;
    } else {
      P.ids = P.base.slice();
      P.i = Math.max(0, P.ids.indexOf(P.cur));
    }
    persist();
  }
  fire('mode');
}

// mode: 'all' (repeat playlist) or 'one' (repeat song); pressing again = off
export function setRepeat(mode) {
  P.repeat = P.repeat === mode ? 'off' : mode;
  setPref('repeat', P.repeat);
  fire('mode');
  return P.repeat;
}

export function enqueueNext(id) {
  if (!P.cur) return playOne(id);
  P.ids.splice(P.i + 1, 0, id);
  const b = P.base.indexOf(P.cur);
  P.base.splice(b < 0 ? P.base.length : b + 1, 0, id);
  persist(); fire('queue');
  toast(tr('Playing next'));
}

export function enqueueEnd(id) {
  if (!P.cur) return playOne(id);
  P.ids.push(id);
  P.base.push(id);
  persist(); fire('queue');
  toast(tr('Added to queue'));
}

export function removeAt(index) {
  if (index === P.i || index < 0 || index >= P.ids.length) return;
  const [id] = P.ids.splice(index, 1);
  if (index < P.i) P.i--;
  const b = P.base.indexOf(id);
  if (b >= 0) P.base.splice(b, 1);
  persist(); fire('queue');
}

export function jumpTo(index) {
  if (index < 0 || index >= P.ids.length) return;
  P.i = index;
  startTrack(P.ids[index]);
}

export function setSleep(minutes) {
  P.sleepAt = minutes ? Date.now() + minutes * 60000 : 0;
  fire('sleep');
}

// Forces the player to reload a specific video (after "change source").
export function reloadCurrent() { if (P.cur) startTrack(P.cur, { startAt: 0 }); }

// ------------------------------------------------------------------ Persistence (per device)

function persist() { setPref('queue', { base: P.base, ids: P.ids, i: P.i, cur: P.cur }); }

export function restore() {
  const q = pref('queue', null);
  if (!q || typeof q !== 'object' || typeof q.cur !== 'string' || !getTrack(q.cur)) return;
  const ok = (id) => typeof id === 'string' && !!getTrack(id);
  // Read the stored queue defensively: a damaged entry must never block the start of the app
  P.base = (Array.isArray(q.base) ? q.base : []).filter(ok);
  P.ids = (Array.isArray(q.ids) ? q.ids : []).filter(ok);
  P.i = Math.max(0, P.ids.indexOf(q.cur));
  if (!P.ids.length) { P.ids = [q.cur]; P.base = [q.cur]; P.i = 0; }
  P.cur = q.cur;
  const pos = pref('pos', null);
  P.pendingTime = pos && pos.id === q.cur ? Math.max(0, (Number(pos.t) || 0) - 1) : 0;
  P.time = P.pendingTime;
  P.dur = getTrack(q.cur).duration || 0;
  P.state = 'idle';
  document.body.classList.add('paused');
  fire('track');
}

// ------------------------------------------------------------------ Lock screen / media keys

function updateSession() {
  if (!('mediaSession' in navigator)) return;
  const t = currentTrack();
  if (!t) return;
  try {
    const art = t.cover ? [{ src: new URL(t.cover, location.href).href, sizes: '512x512' }] : [];
    navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.artist || '', album: t.album || 'Sirtify', artwork: art });
    navigator.mediaSession.playbackState = P.state === 'playing' ? 'playing' : 'paused';
  } catch { /* ignore */ }
}

// When returning to the app, sync the display with the actual player state.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && active && active.syncState && P.cur) active.syncState();
});

export function initMediaSession() {
  if (!('mediaSession' in navigator)) return;
  const set = (a, fn) => { try { navigator.mediaSession.setActionHandler(a, fn); } catch { /* not supported */ } };
  set('play', () => resume());
  set('pause', () => pause());
  set('previoustrack', () => prev());
  set('nexttrack', () => next());
  set('seekto', (d) => seek(d.seekTime));
  set('seekbackward', (d) => seek(P.time - (d.seekOffset || 10)));
  set('seekforward', (d) => seek(P.time + (d.seekOffset || 10)));
}

// Diagnostics: loads the YouTube player and plays a short, muted video – measures times and errors.
export async function diagYouTube(videoId = 'jNQXAC9IVRw', timeout = 15000) {
  const eng = engine('yt');
  const out = { events: [], ready: null, first: null, error: null, host: eng.noCookie ? 'nocookie' : 'standard' };
  const t0 = performance.now();
  const ms = () => Math.round(performance.now() - t0);
  diagHook = (kind, data) => { out.events.push(`${ms()} ms: ${kind} ${data}`); };
  try {
    if (active) { try { active.pause(); } catch { /* ignore */ } }
    try { await eng.ensure(); out.ready = ms(); } catch (e) { out.error = e.message; return out; }
    try { eng.player.mute(); } catch { /* ignore */ }
    eng.ignorePauseUntil = Date.now() + 1500;
    eng.player.loadVideoById({ videoId, startSeconds: 0 });
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      await new Promise((r) => setTimeout(r, 150));
      const last = out.events[out.events.length - 1] || '';
      if (/ state 1$/.test(last) || out.events.some((e) => / state 1$/.test(e))) { out.first = ms(); break; }
      if (out.events.some((e) => / error /.test(e))) { out.error = out.events.find((e) => / error /.test(e)); break; }
    }
    try { eng.player.stopVideo(); eng.player.unMute(); } catch { /* ignore */ }
    return out;
  } finally { diagHook = null; }
}
