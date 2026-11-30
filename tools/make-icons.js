#!/usr/bin/env node
'use strict';
// Draws the Sirtify logo (4 green bars on black – exactly like in the app) and writes all icons:
//   public/icons/ for browsers/PWAs and assets/icons/ for the desktop packages.
// No dependencies (its own PNG writer). Usage: node tools/make-icons.js

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.join(__dirname, '..');
const GREEN = [30, 215, 96];     // #1ed760 = accent color of the app
const BLACK = [0, 0, 0];

// bars as in the app's logo (viewBox 24×24): x, y, width, height, radius 1.5
const BARS = [[3, 10, 3, 10], [8, 5, 3, 15], [13, 8, 3, 12], [18, 13, 3, 7]];
const BOX = { x0: 3, x1: 21, y0: 5, y1: 20 }; // outline of all bars

function inRound(px, py, x, y, w, h, r) {
  if (px < x || px > x + w || py < y || py > y + h) return false;
  const cx = px < x + r ? x + r : px > x + w - r ? x + w - r : px;
  const cy = py < y + r ? y + r : py > y + h - r ? y + h - r : py;
  return (px - cx) ** 2 + (py - cy) ** 2 <= r * r;
}

// opts.round: corner radius of the background as a fraction (0 = black up to the edge), opts.fill: share of the width taken by the bars
function render(size, { round = 0.22, fill = 0.56 } = {}) {
  const ss = size <= 64 ? 6 : 4; // supersampling for smooth edges
  const buf = Buffer.alloc(size * size * 4);
  const bw = BOX.x1 - BOX.x0, bh = BOX.y1 - BOX.y0;
  const scale = (size * fill) / bw;
  const ox = (size - bw * scale) / 2 - BOX.x0 * scale;
  const oy = (size - bh * scale) / 2 - BOX.y0 * scale;
  const R = round * size;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let bg = 0, bar = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const px = x + (sx + 0.5) / ss, py = y + (sy + 0.5) / ss;
          if (round === 0 || inRound(px, py, 0, 0, size, size, R)) bg++;
          const ux = (px - ox) / scale, uy = (py - oy) / scale;
          if (BARS.some(([bx, by, w, h]) => inRound(ux, uy, bx, by, w, h, 1.5))) bar++;
        }
      }
      const n = ss * ss;
      const a = bg / n;                 // opacity of the background
      const t = a ? Math.min(1, bar / bg) : 0; // share of green within the background
      const i = (y * size + x) * 4;
      buf[i] = Math.round(BLACK[0] + (GREEN[0] - BLACK[0]) * t);
      buf[i + 1] = Math.round(BLACK[1] + (GREEN[1] - BLACK[1]) * t);
      buf[i + 2] = Math.round(BLACK[2] + (GREEN[2] - BLACK[2]) * t);
      buf[i + 3] = Math.round(255 * a);
    }
  }
  return buf;
}

const crcTable = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8 bit, RGBA
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) { raw[y * (size * 4 + 1)] = 0; rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4); }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

function ico(sizes) {
  const imgs = sizes.map((s) => png(s, render(s)));
  const head = Buffer.alloc(6 + 16 * sizes.length);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
  let off = head.length;
  sizes.forEach((s, i) => {
    const e = 6 + 16 * i;
    head[e] = s >= 256 ? 0 : s; head[e + 1] = s >= 256 ? 0 : s; head[e + 2] = 0; head[e + 3] = 0;
    head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(imgs[i].length, e + 8); head.writeUInt32LE(off, e + 12);
    off += imgs[i].length;
  });
  return Buffer.concat([head, ...imgs]);
}

const out = path.join(ROOT, 'public', 'icons');
fs.mkdirSync(out, { recursive: true });
const desktopOut = path.join(ROOT, 'assets', 'icons');
fs.mkdirSync(desktopOut, { recursive: true });
const write = (f, b) => { fs.writeFileSync(f, b); console.log(path.relative(ROOT, f), b.length, 'Bytes'); };
write(path.join(out, 'favicon-32.png'), png(32, render(32, { round: 0.2, fill: 0.62 })));
write(path.join(out, 'apple-touch-icon.png'), png(180, render(180, { round: 0, fill: 0.56 })));
write(path.join(out, 'icon-192.png'), png(192, render(192)));
write(path.join(out, 'icon-512.png'), png(512, render(512)));
write(path.join(out, 'icon-maskable-192.png'), png(192, render(192, { round: 0, fill: 0.48 })));
write(path.join(out, 'icon-maskable-512.png'), png(512, render(512, { round: 0, fill: 0.48 })));
write(path.join(desktopOut, 'sirtify.png'), png(512, render(512)));
write(path.join(desktopOut, 'sirtify.ico'), ico([16, 24, 32, 48, 64, 128, 256]));
const iconset = path.join(desktopOut, 'sirtify.iconset');
fs.mkdirSync(iconset, { recursive: true });
for (const size of [16, 32, 128, 256, 512]) {
  write(path.join(iconset, `icon_${size}x${size}.png`), png(size, render(size)));
  write(path.join(iconset, `icon_${size}x${size}@2x.png`), png(size * 2, render(size * 2)));
}
