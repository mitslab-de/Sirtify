// Welcome intro (first start): a black layer in front of the app with a name field. After "Weiter" (continue) the last, smallest
// logo bar drops in from above like a rubber ball, bounces over the bars and lands in its place; then everything fades softly into the app.
//
// The bars are not rigid boxes; they are painted onto a canvas in every frame:
// springs control squash/stretch, bulging of the sides and bending, and the flight is a real trajectory with gravity.
// That way everything runs as smoothly as the screen allows (60/120/144 Hz), without steps between frames.
// Texts and buttons use the Web Animations API: neither is affected by the Windows setting "reduce animations"
// (which would squeeze CSS animations to 0.01 ms).
import { esc } from './util.js';

// Logo as in index.html (24-unit grid): [x offset, height] per bar, width 3, all standing on one baseline
const BARS = [[0, 10], [5, 15], [10, 12], [15, 7]];
const GREEN = '#1ed760';
const EXPO_OUT = 'cubic-bezier(.16,1,.3,1)';
const SOFT = 'cubic-bezier(.4,0,.2,1)';

// Damped spring: x'' = K·(target − x) − C·x'   (zeta < 1 = overshoots, feels rubbery)
const spring = (K, zeta) => ({ K, C: 2 * zeta * Math.sqrt(K) });
const SP_BALL = spring(1350, 0.13); // squash/stretch of the falling bar (little damping = wobbles nicely afterwards)
const SP_BAR = spring(520, 0.2);    // the bars that get hit spring back
const SP_GROW = spring(200, 0.42);  // entrance: the bars grow with a slight overshoot
const SP_BEND = spring(300, 0.15);  // bending in flight
const SP_GLIDE = spring(80, 0.88);  // the logo glides to the middle of the screen
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const step = (s, sp, target, dt) => { s.v += (sp.K * (target - s.x) - sp.C * s.v) * dt; s.x += s.v * dt; };

// languages in the selection box – named in English
const LANGS = [['en', 'English'], ['de', 'German']];

// texts of the intro in both languages (the language is chosen here right at the start, English is preselected)
const TXT = {
  en: { aria: 'Welcome to Sirtify', h1: 'Welcome to Sirtify', tag: 'Your music. Just for you.', label: 'What should we call you?', ph: 'Music fan', go: 'Continue' },
  de: { aria: 'Willkommen bei Sirtify', h1: 'Willkommen bei Sirtify', tag: 'Deine Musik. Nur für dich.', label: 'Wie sollen wir dich nennen?', ph: 'Musikfan', go: 'Weiter' },
};

export function playIntro({ name = '', lang = 'en', preview = false, onName, onLang } = {}) {
  let cur = lang === 'de' ? 'de' : 'en';
  const L = () => TXT[cur];
  return new Promise((resolve) => {
    const old = document.getElementById('intro');
    if (old) old.remove();
    const k = Math.max(5, Math.min(11, Math.floor(Math.min(window.innerWidth / 36, window.innerHeight / 62)))); // px per logo unit
    const W = 3 * k;            // bar width
    const G = 2600;             // gravity in px/s²

    const root = document.createElement('div');
    root.id = 'intro';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', L().aria);
    root.style.setProperty('--k', k + 'px');
    root.innerHTML = `
      <div class="in-stage">
        <div class="in-logo" aria-hidden="true"></div>
        <form class="in-form" autocomplete="off">
          <div class="in-lang in-item">
            <button type="button" class="in-lang-btn" aria-haspopup="listbox" aria-expanded="false" aria-label="Language">
              <svg class="in-globe" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.7 3.9 5.7 3.9 9s-1.3 6.3-3.9 9c-2.6-2.7-3.9-5.7-3.9-9S9.4 5.7 12 3z"/></svg>
              <span class="in-lang-cur"><span class="in-lang-txt"></span></span>
              <svg class="in-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
            </button>
            <ul class="in-lang-menu" role="listbox" aria-label="Language" hidden>
              ${LANGS.map(([id, nm]) => `<li role="option" data-l="${id}" tabindex="-1"><span>${nm}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg></li>`).join('')}
            </ul>
          </div>
          <h1 class="in-item" data-t="h1"></h1>
          <p class="in-tag in-item" data-t="tag"></p>
          <label class="in-item" for="in-name" data-t="label"></label>
          <input class="in-item" id="in-name" type="text" maxlength="40" value="${esc(name)}" spellcheck="false" autocomplete="off">
          <button class="in-go in-item" type="submit" data-t="go"></button>
        </form>
      </div>
      <canvas class="in-canvas" aria-hidden="true"></canvas>`;
    document.body.appendChild(root);

    const spacer = root.querySelector('.in-logo');
    const form = root.querySelector('.in-form');
    const input = root.querySelector('#in-name');
    const button = root.querySelector('.in-go');
    // ---------------------------------------------------------------- Language: selection box with a drop-down menu
    const langBtn = root.querySelector('.in-lang-btn');
    const langTxt = root.querySelector('.in-lang-txt');
    const menu = root.querySelector('.in-lang-menu');
    const opts = [...menu.querySelectorAll('li[data-l]')];
    const chev = root.querySelector('.in-chev');
    const nameOf = (id) => (LANGS.find(([l]) => l === id) || LANGS[0])[1];
    const paintTexts = () => {
      for (const el of root.querySelectorAll('[data-t]')) el.textContent = L()[el.dataset.t];
      input.placeholder = L().ph;
      root.setAttribute('aria-label', L().aria);
      document.documentElement.lang = cur;
      for (const o of opts) { const on = o.dataset.l === cur; o.classList.toggle('on', on); o.setAttribute('aria-selected', String(on)); }
    };
    langTxt.textContent = nameOf(cur);
    paintTexts();

    let menuOpen = false;
    let menuAnim = null;
    let swapAnims = [];
    let swapTimer = 0;
    const openMenu = (focusFirst = false) => {
      if (menuOpen || started) return;
      menuOpen = true;
      langBtn.setAttribute('aria-expanded', 'true');
      menu.hidden = false;
      if (menuAnim) menuAnim.cancel();
      menuAnim = menu.animate(
        [{ opacity: 0, transform: 'translate(-50%, -8px) scale(.94)' }, { opacity: 1, transform: 'translate(-50%, 0) scale(1)' }],
        { duration: 260, easing: 'cubic-bezier(.34,1.4,.64,1)' },
      );
      opts.forEach((o, i) => o.animate([{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none' }], { duration: 220, delay: 40 + i * 35, easing: EXPO_OUT, fill: 'backwards' }));
      chev.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(180deg)' }], { duration: 260, easing: EXPO_OUT, fill: 'forwards' });
      const sel = opts.find((o) => o.dataset.l === cur) || opts[0];
      if (focusFirst) sel.focus({ preventScroll: true });
    };
    const closeMenu = (refocus = false) => {
      if (!menuOpen) return;
      menuOpen = false;
      langBtn.setAttribute('aria-expanded', 'false');
      if (menuAnim) menuAnim.cancel();
      menuAnim = menu.animate(
        [{ opacity: 1, transform: 'translate(-50%, 0) scale(1)' }, { opacity: 0, transform: 'translate(-50%, -6px) scale(.96)' }],
        { duration: 160, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' },
      );
      const a = menuAnim;
      a.finished.then(() => { if (a === menuAnim && !menuOpen) { menu.hidden = true; a.cancel(); } }).catch(() => {});
      chev.animate([{ transform: 'rotate(180deg)' }, { transform: 'rotate(0deg)' }], { duration: 220, easing: EXPO_OUT, fill: 'forwards' });
      if (refocus) langBtn.focus({ preventScroll: true });
    };
    // choose a language: the name in the box rolls out/in softly, all texts of the intro cross-fade briefly
    // chosen with the mouse: cursor straight into the name field (the next step); with the keyboard: back to the box
    const choose = (id, viaKey = false) => {
      closeMenu(viaKey);
      if (!viaKey && !started) setTimeout(() => input.focus({ preventScroll: true }), 180);
      if (id === cur) return;
      cur = id;
      langTxt.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-60%)' }], { duration: 140, easing: 'cubic-bezier(.4,0,1,1)' })
        .finished.catch(() => {}).then(() => {
          langTxt.textContent = nameOf(cur);
          langTxt.animate([{ opacity: 0, transform: 'translateY(60%)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: EXPO_OUT });
        });
      const texts = [...root.querySelectorAll('[data-t]'), input];
      for (const a of swapAnims) a.cancel();
      swapAnims = texts.map((el) => el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, easing: 'ease-in', fill: 'forwards' }));
      clearTimeout(swapTimer);
      swapTimer = setTimeout(() => {
        paintTexts();
        for (const a of swapAnims) a.cancel();
        swapAnims = started ? [] : texts.map((el) => el.animate([{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 280, easing: EXPO_OUT }));
      }, 125);
      if (typeof onLang === 'function') { try { onLang(cur); } catch (err) { console.error(err); } }
    };
    langBtn.addEventListener('click', () => (menuOpen ? closeMenu() : openMenu()));
    langBtn.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); openMenu(true); }
    });
    menu.addEventListener('click', (e) => { const o = e.target.closest('li[data-l]'); if (o) choose(o.dataset.l); });
    menu.addEventListener('keydown', (e) => {
      const i = opts.indexOf(document.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = (i + (e.key === 'ArrowDown' ? 1 : opts.length - 1)) % opts.length; opts[n].focus({ preventScroll: true }); }
      else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (i >= 0) choose(opts[i].dataset.l, true); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(true); }
      else if (e.key === 'Tab') closeMenu();
    });
    // a click outside closes the menu
    root.addEventListener('pointerdown', (e) => { if (menuOpen && !e.target.closest('.in-lang')) closeMenu(); });
    const items = [...root.querySelectorAll('.in-item')];
    const canvas = root.querySelector('.in-canvas');
    const ctx = canvas.getContext('2d');

    // ---------------------------------------------------------------- State
    const bars = BARS.slice(0, 3).map(([x, h], i) => ({
      x: x * k, H: h * k,
      grow: { x: 0, v: 0 }, def: { x: 0, v: 0 },       // growth (0…1) and deformation (−: squashed, +: stretched)
      delay: 0.1 + i * 0.12, idleP: 1.9 + i * 0.43, idleO: i * 2.1,
    }));
    const slotX = BARS[3][0] * k;
    const ball = { mode: 'off', x: slotX, y: 0, vx: 0, vy: 0, H: BARS[3][1] * k, def: { x: 0, v: 0 }, bend: { x: 0, v: 0 }, on: -1, ct: 0, leg: 0, rot: 0, flight: null };
    const glide = { x: 0, v: 0 }; let glideTarget = 0;
    // landing order: bar 1, 2, 3, floor (place of the 4th bar), a small extra bounce on the floor
    const ROUTE = [0, 1, 2, 3, 3];
    const APEX = [7.5 * k, 7 * k, 9.5 * k, 3.4 * k];  // jump height above the higher point per jump (3rd jump high: somersault)
    const surfaceX = (i) => (i < 3 ? bars[i].x : slotX);
    const surfaceY = (i) => (i < 3 ? -bars[i].H * bars[i].grow.x * (1 + bars[i].def.x) : 0); // top edge (y positive downwards, baseline = 0)
    const restY = (i) => (i < 3 ? -bars[i].H : 0);

    let phase = 'enter'; let t = 0; let raf = 0; let last = 0; let skipped = false; let started = false; let finished = false;
    const events = [];
    const at = (time, fn) => { events.push({ time, fn }); events.sort((a, b) => a.time - b.time); };

    // ---------------------------------------------------------------- Drawing
    let dpr = 1; let cw = 0; let ch = 0;
    function resize() {
      dpr = Math.min(3, window.devicePixelRatio || 1);
      cw = window.innerWidth; ch = window.innerHeight;
      canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
    }
    resize();
    window.addEventListener('resize', resize);

    // Soft bar: rounded ends, the sides bulge outwards when squashed, the top can bend sideways
    function jelly(cx, by, H, d0, bend, rot = 0) {
      const d = clamp(d0, -0.55, 0.6);
      const h = Math.max(1, H * (1 + d));
      const w = W / Math.sqrt(clamp(1 + d, 0.35, 3));          // the volume stays about the same
      const hw = w / 2; const r = Math.min(hw, h / 2);
      const bulge = d < 0 ? -d * w * 0.75 : -d * w * 0.18;      // squashed: bulging, stretched: slightly narrower in the middle
      const b = bend;
      ctx.save();
      ctx.translate(cx, by);
      if (rot) { ctx.translate(0, -h / 2); ctx.rotate(rot); ctx.translate(0, h / 2); } // somersault: rotation around its own center
      ctx.beginPath();
      ctx.moveTo(-hw, -r);
      ctx.ellipse(0, -r, hw, r, 0, Math.PI, 0, true);           // lower end
      ctx.quadraticCurveTo(hw + bulge + b * 0.12, -h / 2, b + hw, -h + r); // the side starts vertically and bends towards the top (an arc instead of a slope)
      ctx.ellipse(b, -h + r, hw, r, 0, 0, Math.PI, true);       // upper end
      ctx.quadraticCurveTo(-hw - bulge + b * 0.12, -h / 2, -hw, -r);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    function draw() {
      const rect = spacer.getBoundingClientRect();
      const ox = rect.left; const oy = rect.bottom + glide.x;   // origin = left baseline of the logo
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cw, ch);
      ctx.fillStyle = GREEN;
      for (const b of bars) if (b.grow.x > 0.003) jelly(ox + b.x + W / 2, oy, b.H * b.grow.x, b.def.x, 0);
      if (ball.mode !== 'off') jelly(ox + ball.x + W / 2, oy + ball.y, ball.H, ball.def.x, ball.bend.x * (ball.flight && ball.flight.flip ? 0.4 : 1), ball.rot);
      return { ox, oy, rect };
    }

    // ---------------------------------------------------------------- Physics (in small steps so the springs stay stable)
    function launch(fromI, toI, apex, flip = false) {
      const x0 = ball.x; const y0 = ball.y;
      const x1 = surfaceX(toI); const y1 = restY(toI);
      const top = Math.min(y0, y1) - apex;                     // apex
      const vy0 = -Math.sqrt(2 * G * (y0 - top));
      const tUp = -vy0 / G; const tDown = Math.sqrt(2 * (y1 - top) / G);
      ball.vx = (x1 - x0) / (tUp + tDown);
      ball.vy = vy0;
      ball.mode = 'fly';
      ball.rot = 0;
      ball.flight = { t: 0, T: tUp + tDown, flip, dir: Math.sign(x1 - x0) || 1 };
      ball.def.v += 3;                                         // stretch when pushing off
      ball.bend.v -= Math.sign(x1 - x0) * W * 5;               // the top lags behind briefly (bends)
    }

    function land(i) {
      const impact = Math.min(Math.abs(ball.vy), 2100);
      const vxBefore = ball.vx;
      ball.mode = 'contact'; ball.on = i; ball.ct = 0;
      ball.rot = 0; ball.flight = null;                         // after the somersault it stands upright again
      ball.y = surfaceY(i);
      ball.vx = 0; ball.vy = 0;
      ball.def.v -= 2.6 + impact * 0.0058;                     // impact: flat, wide and round – then it wobbles
      ball.bend.v += clamp(vxBefore * 1.1, -W * 9, W * 9);     // the top keeps swinging in the direction of flight
      // only the bar that gets hit gives way and springs back – the others stay still (landing on the floor: none)
      if (i < 3) bars[i].def.v -= 1.8 + impact * 0.0034;
    }

    function physics(dt) {
      t += dt;
      while (events.length && events[0].time <= t) events.shift().fn();

      // bars: grow (entrance), breathe slightly while waiting for the name, otherwise rest
      for (const b of bars) {
        if (t >= b.delay) step(b.grow, SP_GROW, 1, dt);
        const idle = phase === 'enter' || phase === 'wait' ? 0.018 * Math.sin((2 * Math.PI * t) / b.idleP + b.idleO) : 0;
        step(b.def, SP_BAR, idle, dt);
      }
      step(glide, SP_GLIDE, glideTarget, dt);

      if (ball.mode === 'fly') {
        ball.vy += G * dt;
        ball.x += ball.vx * dt;
        ball.y += ball.vy * dt;
        const speed = Math.hypot(ball.vx, ball.vy);
        const spinning = ball.flight && ball.flight.flip;
        if (ball.flight) {
          ball.flight.t += dt;
          if (spinning) {                                        // one full turn, easing in and out, upright again shortly before landing
            const p = clamp((ball.flight.t / ball.flight.T - 0.05) / 0.8, 0, 1);
            ball.rot = ball.flight.dir * 2 * Math.PI * p * p * p * (p * (p * 6 - 15) + 10);
          }
        }
        step(ball.def, SP_BALL, clamp(speed * 0.00015, 0, 0.34) * (spinning ? 0.5 : 1), dt);   // fast = stretched
        step(ball.bend, SP_BEND, clamp(-ball.vx * 0.08, -0.6 * W, 0.6 * W), dt); // the top trails the movement
        const target = ROUTE[ball.leg];
        if (ball.vy > 0 && ball.y >= surfaceY(target)) land(target);
      } else if (ball.mode === 'contact') {
        ball.ct += dt;
        ball.y = surfaceY(ball.on);                            // moves along with the bar that gives way
        ball.x += (surfaceX(ball.on) - ball.x) * Math.min(1, dt * 30);
        step(ball.def, SP_BALL, 0, dt);
        step(ball.bend, SP_BEND, 0, dt);
        const next = ball.leg + 1;
        const contactTime = ball.on < 3 ? 0.14 : 0.15;          // moves down with the bar and springs back up with it
        if (next < ROUTE.length && ball.ct >= contactTime) {
          ball.leg = next;
          launch(ball.on, ROUTE[next], APEX[next - 1], next === 3); // from the 3rd bar to the floor: somersault
        } else if (next >= ROUTE.length && ball.ct > 0.35 && Math.abs(ball.def.x) < 0.006 && Math.abs(ball.def.v) < 0.08) {
          ball.mode = 'rest';
          complete();
        }
      } else if (ball.mode === 'rest') {
        step(ball.def, SP_BALL, 0, dt);
        step(ball.bend, SP_BEND, 0, dt);
      }
    }

    function frame(now) {
      if (finished) return;
      if (!last) last = now;
      let dt = Math.min(0.05, (now - last) / 1000);              // don't jump after stalls
      last = now;
      while (dt > 0) { const s = Math.min(dt, 1 / 480); physics(s); dt -= s; }
      draw();
      raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);

    // ---------------------------------------------------------------- 1. Entrance
    const textIn = (el, i) => el.animate(
      [{ opacity: 0, transform: 'translateY(18px)', filter: 'blur(8px)' }, { opacity: 1, transform: 'none', filter: 'blur(0px)' }],
      { duration: 850, delay: 340 + i * 70, easing: EXPO_OUT, fill: 'backwards' },
    );
    const entrance = items.map(textIn);
    at(1.35, () => { if (phase === 'enter') phase = 'wait'; });
    const focusTimer = setTimeout(() => { if (!started && !menuOpen && document.activeElement === document.body) input.focus({ preventScroll: true }); }, 1250);

    // ---------------------------------------------------------------- 2. After "Weiter" (continue)
    function go() {
      closeMenu();
      started = true;
      phase = 'exit';
      clearTimeout(focusTimer);
      for (const a of entrance) { try { a.finish(); } catch { /* already finished */ } }
      for (const b of bars) { b.grow.x = Math.max(b.grow.x, 0.999); }
      input.blur();
      root.classList.add('busy');
      button.animate([{ transform: 'scale(1)' }, { transform: 'scale(.93)', offset: 0.35 }, { transform: 'scale(1)' }], { duration: 280, easing: SOFT });
      // the texts leave one after another from top to bottom and blur (the button last, after its press effect)
      items.forEach((el, i) => el.animate(
        [{ opacity: 1, transform: 'none', filter: 'blur(0px)' }, { opacity: 0, transform: 'translateY(-14px)', filter: 'blur(6px)' }],
        { duration: 420, delay: 100 + i * 50, easing: 'cubic-bezier(.5,0,.75,0)', fill: 'forwards' },
      ));
      const start = t;
      at(start + 0.45, () => {                                   // the logo glides softly to the middle
        const r = spacer.getBoundingClientRect();
        glideTarget = window.innerHeight / 2 - (r.top + r.height / 2);
        for (const b of bars) b.def.v += 0.9;                    // a small swing when the glide starts
      });
      at(start + 1.0, () => {                                    // the last bar drops in from above
        const r = spacer.getBoundingClientRect();
        phase = 'drop';
        ball.mode = 'fly'; ball.leg = 0;
        ball.x = surfaceX(0);
        ball.y = -(r.bottom + glide.x) - ball.H - 40;              // just above the top edge of the screen
        ball.vx = 0; ball.vy = 380;
        ball.def.x = 0.22; ball.def.v = 0; ball.bend.x = 0; ball.bend.v = 0; ball.rot = 0; ball.flight = null;
      });
      root.addEventListener('click', skip);
    }

    // ---------------------------------------------------------------- 3. Done: a wave across the logo, then fade into the app
    function complete() {
      if (phase === 'done') return;
      phase = 'done';
      const t0 = t;
      [...bars.map((b) => b.def), ball.def].forEach((d, i) => at(t0 + 0.05 + i * 0.075, () => { d.v += 3.1; }));
      at(t0 + (skipped ? 0.2 : 0.95), fadeOut);
    }

    function fadeOut() {
      const view = document.getElementById('view');
      if (view) view.animate([{ opacity: 0, transform: 'translateY(14px)', filter: 'blur(4px)' }, { opacity: 1, transform: 'none', filter: 'blur(0px)' }], { duration: 900, delay: 220, easing: EXPO_OUT, fill: 'backwards' });
      const a = root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: skipped ? 450 : 950, easing: SOFT, fill: 'forwards' });
      a.finished.catch(() => {}).finally(cleanup);
    }

    function skip() {
      if (!started || skipped || phase === 'done') return;
      skipped = true;
      events.length = 0;
      const r = spacer.getBoundingClientRect();
      glideTarget = window.innerHeight / 2 - (r.top + r.height / 2);
      glide.x = glideTarget; glide.v = 0;
      ball.mode = 'rest'; ball.x = slotX; ball.y = 0; ball.def.x = -0.12; ball.def.v = 0; ball.bend.x = 0; ball.bend.v = 0; ball.rot = 0; ball.flight = null;
      for (const b of bars) { b.grow.x = 1; b.grow.v = 0; }
      for (const el of items) el.style.opacity = '0';
      complete();
    }
    function onKey(e) { if (e.key === 'Escape') skip(); }
    document.addEventListener('keydown', onKey, true);

    function cleanup() {
      if (finished) return;
      finished = true;
      cancelAnimationFrame(raf);
      clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', resize);
      root.remove();
      resolve();
    }

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (started) return;
      const value = input.value.trim().slice(0, 40);
      if (!preview && typeof onName === 'function') { try { onName(value, cur); } catch (err) { console.error(err); } }
      go();
    });
  });
}
