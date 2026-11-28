'use strict';
// Small HTTP helpers for outgoing requests (Spotify / YouTube / LRCLIB).
// All base URLs of the services used are listed here in one place.
//

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const upstream = {
  spotifyWeb: 'https://open.spotify.com',
  youtube: 'https://www.youtube.com',
  lrclib: 'https://lrclib.net',
};

// Limits parallel outgoing requests so we don't trigger rate limits.
class Limiter {
  constructor(max) { this.max = max; this.active = 0; this.q = []; }
  run(fn, priority = false) {
    return new Promise((resolve, reject) => {
      const go = () => {
        this.active++;
        Promise.resolve().then(fn).then(resolve, reject).finally(() => {
          this.active--;
          const n = this.q.shift();
          if (n) n();
        });
      };
      if (this.active < this.max) go(); else if (priority) this.q.unshift(go); else this.q.push(go);
    });
  }
}
const limiter = new Limiter(2);

// ---- Being considerate to YouTube/Spotify: an even pace + a pause after errors ----------------------------
// If many searches come quickly one after another (e.g. when matching a long playlist), YouTube cuts the connection
// for a while ("fetch failed"). So: a minimum gap between requests, a short pause after errors (it grows with further
// errors) and up to 4 attempts before an error is reported.
const GAP_MS = () => 600;
const BACKOFF_MS = () => 3000;
const hosts = new Map(); // host → { next, cooldownUntil, fails }
const hostState = (url) => {
  let h = 'x';
  try { h = new URL(url).host; } catch { /* ignore */ }
  if (!hosts.has(h)) hosts.set(h, { next: 0, cooldownUntil: 0, fails: 0 });
  return hosts.get(h);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const isTransient = (e) => !!e && (e.retryable || e.name === 'AbortError' || /fetch failed|terminated|socket|ECONN|ETIMEDOUT|ENOTFOUND|UND_ERR/i.test(`${e.message} ${e.cause && (e.cause.code || e.cause.message)}`));

async function fetchOnce(url, { method, headers, body, timeout, text }) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await fetch(url, {
      method,
      body,
      redirect: 'follow',
      signal: ctl.signal,
      headers: {
        'user-agent': UA,
        'accept-language': 'de-DE,de;q=0.9,en;q=0.8',
        ...headers,
      },
    });
    const out = { status: res.status, ok: res.ok, url: res.url, headers: res.headers };
    out.body = text ? await res.text() : await res.arrayBuffer();
    return out;
  } finally {
    clearTimeout(t);
  }
}

async function request(url, { method = 'GET', headers = {}, body, timeout = 15000, text = true, priority = false, gapMs } = {}) {
  const st = hostState(url);
  const MAX_TRIES = 4;
  for (let i = 0; ; i++) {
    // If an error pause is running for this server, everyone waits (clicks don't shorten it).
    const pause = st.cooldownUntil - Date.now();
    if (pause > 0) await sleep(pause);
    try {
      const out = await limiter.run(async () => {
        const wait = st.next - Date.now();
        if (wait > 0) await sleep(priority ? Math.min(wait, 150) : wait);
        st.next = Date.now() + (gapMs != null ? Math.min(gapMs, GAP_MS()) : priority ? 150 : GAP_MS());
        return fetchOnce(url, { method, headers, body, timeout, text });
      }, priority);
      if (out.status === 429 || out.status >= 500) throw Object.assign(new Error(`Status ${out.status}`), { retryable: true, out });
      st.fails = 0;
      return out;
    } catch (e) {
      if (!isTransient(e) || i >= MAX_TRIES - 1) {
        if (e.out) return e.out; // pass the last 429/5xx answer on to the caller
        throw e;
      }
      st.fails++;
      st.cooldownUntil = Math.max(st.cooldownUntil, Date.now() + Math.min(60000, BACKOFF_MS() * 2 ** (st.fails - 1)));
      st.next = Math.max(st.next, st.cooldownUntil + GAP_MS());
    }
  }
}

// Small TTL cache
function ttlCache(ttlMs, max = 500) {
  const m = new Map();
  return {
    get(k) {
      const e = m.get(k);
      if (!e) return undefined;
      if (e.t < Date.now()) { m.delete(k); return undefined; }
      return e.v;
    },
    set(k, v) {
      if (m.size >= max) m.delete(m.keys().next().value);
      m.set(k, { v, t: Date.now() + ttlMs });
    },
  };
}

module.exports = { UA, upstream, request, ttlCache };
