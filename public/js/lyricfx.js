// Lyrics effect for full screen and the song page: the whole current line lights up (the lyrics service LRCLIB only knows
// line times, no times for single words).
// • The current line changes frame-accurately (per screen frame instead of every 250 ms); the time comes directly from the player
//   and runs on evenly between two measurements (songTime).
// • Scrolling along glides smoothly (glideScroll) instead of jumping; the color change of the lines runs via CSS.

import { P, liveTime } from './player.js';
import { esc } from './util.js';

export const lineHtml = (text) => esc(text);

// the line becomes bright this many seconds before its time – so it's fully there when it's sung
// (brightening takes 0.2 s via CSS).
export const LEAD = 0.15;

// last line whose time has been reached (lines are sorted); -1 = before the first line.
export function lineAt(lines, time, off) {
  let lo = 0, hi = lines.length - 1, r = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].t + off <= time + LEAD) { r = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return r;
}

// Evenly running playback time: counts on between two measurements of the player, small jumps back
// (measurement noise) are ignored, real jumps (seeking, song change) are taken over right away.
let lastRaw = NaN, base = 0, baseAt = 0;
export function songTime() {
  const now = performance.now();
  const playing = P.state === 'playing';
  const raw = liveTime();
  const ext = base + (playing ? Math.min(1, (now - baseAt) / 1000) : 0);
  if (raw !== lastRaw || !playing) {
    const back = ext - raw;
    base = playing && raw === raw && back > 0 && back < 0.25 ? ext : raw;
    baseAt = now;
    lastRaw = raw;
    return base;
  }
  return ext;
}

// runs in every frame while the song is playing and lets the owner determine the active line again.
// getState() → { box, tick } or null (nothing to do).
export function createFx(getState) {
  let raf = 0;
  const frame = () => {
    raf = 0;
    const s = getState();
    if (!s || !s.box.isConnected) return;
    s.tick();
    if (P.state === 'playing' && !raf) raf = requestAnimationFrame(frame);
  };
  return { kick() { if (!raf) raf = requestAnimationFrame(frame); } };
}

// ------------------------------------------------------------------ smooth scrolling along

// starts right away and eases out (feels direct, without a start-up delay)
const ease = (x) => 1 - Math.pow(1 - x, 3);

function scrollParent(node) {
  for (let n = node.parentElement; n; n = n.parentElement) {
    const oy = getComputedStyle(n).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && n.scrollHeight > n.clientHeight) return n;
  }
  return document.scrollingElement;
}

// Scrolls so that `node` is in the middle of its scroll area – smoothly (0.48 s), instantly with "reduce animations".
// If the user turns the mouse wheel or swipes, the glide stops.
export function glideScroll(node, { instant = false } = {}) {
  const box = scrollParent(node);
  if (!box) return;
  const br = box === document.scrollingElement ? { top: 0, height: innerHeight } : box.getBoundingClientRect();
  const nr = node.getBoundingClientRect();
  const max = box.scrollHeight - box.clientHeight;
  const to = Math.max(0, Math.min(max, box.scrollTop + (nr.top + nr.height / 2) - (br.top + br.height / 2)));
  if (box._glide) cancelAnimationFrame(box._glide);
  box._glide = 0;
  if (instant || document.body.classList.contains('reduce-motion') || Math.abs(to - box.scrollTop) < 1) { box.scrollTop = to; return; }
  if (!box._glideBound) {
    box._glideBound = true;
    const stop = () => { if (box._glide) { cancelAnimationFrame(box._glide); box._glide = 0; } };
    box.addEventListener('wheel', stop, { passive: true });
    box.addEventListener('touchstart', stop, { passive: true });
  }
  const from = box.scrollTop, t0 = performance.now(), dur = 480;
  const step = (now) => {
    const k = Math.min(1, (now - t0) / dur);
    box.scrollTop = from + (to - from) * ease(k);
    box._glide = k < 1 ? requestAnimationFrame(step) : 0;
  };
  box._glide = requestAnimationFrame(step);
}
