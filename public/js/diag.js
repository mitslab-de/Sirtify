// Diagnostics page: measures on the device itself whether the server, sound and YouTube player work – and how long it takes.

import { api } from './api.js';
import { esc, I } from './util.js';
import { traces, diagYouTube } from './player.js';
import { t as tr, locale } from './i18n.js';

let report = [];
let running = false;

const ok = (t, d = '') => ({ s: 'ok', t, d });
const bad = (t, d = '') => ({ s: 'bad', t, d });
const warn = (t, d = '') => ({ s: 'warn', t, d });

async function timed(fn) {
  const t0 = performance.now();
  try { const v = await fn(); return { ms: Math.round(performance.now() - t0), v }; } catch (e) { return { ms: Math.round(performance.now() - t0), e }; }
}

export async function runDiagnose(update) {
  report = [];
  const push = (r) => { report.push(r); update(); };

  // 1. Environment
  push(ok(tr('Address'), location.origin));
  push(window.isSecureContext ? ok(tr('Secure connection'), tr('yes (localhost)')) : warn(tr('Secure connection'), tr('no – YouTube may reject embedding')));
  push(ok('Browser', navigator.userAgent));
  try {
    if (navigator.getAutoplayPolicy) push(ok(tr('Autoplay policy'), navigator.getAutoplayPolicy('mediaelement')));
  } catch { /* not supported */ }

  // 2. Server
  const pings = [];
  let info = null;
  for (let i = 0; i < 3; i++) {
    const r = await timed(() => api('/api/ping'));
    if (r.e) { push(bad(tr('Server'), r.e.message)); break; }
    pings.push(r.ms); info = r.v;
  }
  if (pings.length) push(ok(tr('Server responds'), tr('{ms} ms · version {v} · running for {s} s', { ms: pings.join(' / '), v: info.version, s: info.uptime })));

  // 3. Own sound (without YouTube)
  const a = new Audio('/api/testtone.wav');
  a.volume = 0.2;
  const t0 = performance.now();
  const tone = await new Promise((resolve) => {
    a.addEventListener('playing', () => resolve({ ok: true, ms: Math.round(performance.now() - t0) }), { once: true });
    a.addEventListener('error', () => resolve({ ok: false, why: tr('Audio error') }), { once: true });
    a.play().catch((e) => resolve({ ok: false, why: e.name === 'NotAllowedError' ? tr('Sound without a click was blocked – press the test button again') : e.message }));
    setTimeout(() => resolve({ ok: false, why: tr('Timed out') }), 6000);
  });
  push(tone.ok ? ok(tr('Test tone (1 s, quiet)'), tr('starts after {ms} ms – do you hear a short tone?', { ms: tone.ms })) : bad(tr('Test tone'), tone.why));

  // 4. Server → YouTube
  const s = await timed(() => api('/api/yt/search?q=' + encodeURIComponent('daft punk get lucky')));
  if (s.e) push(bad(tr('Server reaches YouTube search'), `${s.e.message} (${s.ms} ms)`));
  else push(s.v.results.length ? ok(tr('Server reaches YouTube search'), tr('{n} results in {ms} ms', { n: s.v.results.length, ms: s.ms })) : warn(tr('YouTube search'), tr('no results ({ms} ms) – YouTube may be showing a consent page', { ms: s.ms })));

  // 5. YouTube player in the browser
  push(ok(tr('Testing the YouTube player …'), tr('loads the script from youtube.com and briefly plays a muted video')));
  const y = await diagYouTube();
  report.pop();
  if (y.error && y.ready == null) push(bad(tr('YouTube script'), tr('{e} – blocked by an ad blocker, firewall or missing internet?', { e: y.error })));
  else {
    push(ok(tr('YouTube player loaded'), tr('after {ms} ms ({host})', { ms: y.ready, host: y.host })));
    if (y.first != null) push(ok(tr('YouTube video starts'), tr('after {ms} ms (muted)', { ms: y.first })));
    else if (y.error) push(bad(tr('YouTube video doesn\'t start'), `${y.error}${/ error 15[03]|101/.test(y.error) ? ' – ' + tr('embedding is rejected') : ''}`));
    else push(bad(tr('YouTube video doesn\'t start'), tr('no response from the player within 15 s')));
  }
  if (y.events.length) push(ok(tr('Player events'), y.events.join(' · ')));
  push(ok(tr('Done'), new Date().toLocaleTimeString(locale())));
}

function traceTable() {
  if (!traces.length) return `<p class="muted">${tr('No song played yet – click a song and then open this page again.')}</p>`;
  return `<div class="kv" style="grid-template-columns:auto auto auto auto auto;gap:4px 14px;font-size:13px"><b>Song</b><b>${tr('Type')}</b><b>${tr('Source found')}</b><b>${tr('Player ready')}</b><b>${tr('Sound playing')}</b>
    ${traces.map((t) => `<span class="ellip" style="max-width:240px">${esc(t.title)}</span><span>${esc(t.kind)}</span><span>${t.marks.quelle != null ? t.marks.quelle + ' ms' : '–'}</span><span>${t.marks.engine != null ? t.marks.engine + ' ms' : '–'}</span><span>${t.marks.playing != null ? t.marks.playing + ' ms' : `<span style="color:#ff8a8a">${tr('never')}</span>`}</span>`).join('')}</div>`;
}

export function diagView() {
  const rows = () => report.map((r) => `<div class="setrow" style="padding:6px 0;align-items:flex-start"><span style="width:64px;flex:none;font-weight:700;color:${r.s === 'ok' ? 'var(--accent)' : r.s === 'warn' ? '#e0a100' : '#e5484d'}">${r.s === 'ok' ? 'OK' : r.s === 'warn' ? tr('Warning') : tr('Error')}</span><span style="flex:1;min-width:0"><b>${esc(r.t)}</b><div class="d" style="word-break:break-word">${esc(r.d)}</div></span></div>`).join('');
  const text = () => report.map((r) => `${r.s === 'ok' ? '[OK]   ' : r.s === 'warn' ? '[WARN] ' : '[ERROR]'} ${r.t}: ${r.d}`).join('\n') + '\n\nRecent playback attempts:\n'
    + traces.map((t) => `${t.title} (${t.kind}): source ${t.marks.quelle ?? '-'} ms, player ${t.marks.engine ?? '-'} ms, sound ${t.marks.playing ?? 'never'} ms`).join('\n');
  return {
    html: () => `<h1 class="sec-title" style="font-size:30px;margin-top:8px">${tr('Connection and playback test')}</h1>
      <p class="muted">${tr('Checks on this computer that everything needed for playback is there, and measures how long each step takes.')}</p>
      <div class="row-flex" style="margin-bottom:12px"><button class="btn primary" id="diag-run">${I.play} ${tr('Start test')}</button><button class="btn" id="diag-copy">${tr('Copy result')}</button></div>
      <section class="panel"><h3>${tr('Result')}</h3><div id="diag-rows">${rows() || `<p class="muted">${tr('Not started yet.')}</p>`}</div></section>
      <section class="panel"><h3>${tr('Recent playback attempts (time since click)')}</h3><div id="diag-trace">${traceTable()}</div></section>`,
    mount: (el) => {
      const upd = () => { const r = el.querySelector('#diag-rows'); if (r) r.innerHTML = rows(); const t = el.querySelector('#diag-trace'); if (t) t.innerHTML = traceTable(); };
      el.querySelector('#diag-run').onclick = async (e) => {
        if (running) return;
        running = true; e.target.disabled = true;
        try { await runDiagnose(upd); } finally { running = false; e.target.disabled = false; upd(); }
      };
      el.querySelector('#diag-copy').onclick = async () => {
        const t = text();
        try { await navigator.clipboard.writeText(t); } catch {
          const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
        }
        const b = el.querySelector('#diag-copy'); const o = b.textContent; b.textContent = tr('Copied'); setTimeout(() => { b.textContent = o; }, 1500);
      };
    },
    update: () => {},
  };
}
