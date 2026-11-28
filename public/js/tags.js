// Reads title, artist, album and cover from your own audio files (MP3/ID3, M4A/MP4, FLAC).
// Read-only access in the browser – nothing is changed.
// Returns: { title, artist, album, picture: { mime, data: Uint8Array } | null }

const dec = (enc, bytes) => {
  try {
    if (enc === 1) {
      if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
      if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
      return new TextDecoder('utf-16le').decode(bytes);
    }
    if (enc === 2) return new TextDecoder('utf-16be').decode(bytes);
    if (enc === 3) return new TextDecoder('utf-8').decode(bytes);
    return new TextDecoder('windows-1252').decode(bytes);
  } catch { return ''; }
};
const clean = (s) => String(s || '').replace(/\u0000/g, ' ').replace(/\s+/g, ' ').trim();
const syncsafe = (b, o) => ((b[o] & 0x7f) << 21) | ((b[o + 1] & 0x7f) << 14) | ((b[o + 2] & 0x7f) << 7) | (b[o + 3] & 0x7f);
const u32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const ascii = (b, o, n) => String.fromCharCode(...b.subarray(o, o + n));

function termLen(enc) { return enc === 1 || enc === 2 ? 2 : 1; }
function indexOfTerm(b, from, enc) {
  const w = termLen(enc);
  for (let i = from; i + w <= b.length; i += w) {
    if (w === 1 ? b[i] === 0 : b[i] === 0 && b[i + 1] === 0) return i;
  }
  return -1;
}

function readText(frame) {
  const enc = frame[0];
  return clean(dec(enc, frame.subarray(1)));
}

function readApic(frame, v22) {
  const enc = frame[0];
  let p = 1, mime;
  if (v22) { mime = 'image/' + ascii(frame, 1, 3).toLowerCase().replace('jpg', 'jpeg'); p = 4; }
  else {
    const e = frame.indexOf(0, 1);
    if (e < 0) return null;
    mime = ascii(frame, 1, e - 1) || 'image/jpeg';
    p = e + 1;
  }
  p += 1; // picture type
  const t = indexOfTerm(frame, p, enc);
  if (t < 0) return null;
  p = t + termLen(enc);
  const data = frame.subarray(p);
  if (data.length < 16) return null;
  if (!mime.startsWith('image/')) mime = data[0] === 0x89 ? 'image/png' : 'image/jpeg';
  return { mime, data };
}

function parseId3(b) {
  if (b.length < 10 || ascii(b, 0, 3) !== 'ID3') return null;
  const ver = b[3];
  if (ver < 2 || ver > 4) return null;
  const flags = b[5];
  const size = syncsafe(b, 6);
  let p = 10;
  const end = Math.min(b.length, 10 + size);
  if (flags & 0x40 && ver >= 3) { // extended header
    const ext = ver === 4 ? syncsafe(b, p) : u32(b, p) + 4;
    p += ext;
  }
  const out = { title: '', artist: '', album: '', picture: null };
  const idLen = ver === 2 ? 3 : 4, hdr = ver === 2 ? 6 : 10;
  while (p + hdr <= end) {
    const id = ascii(b, p, idLen);
    if (!/^[A-Z0-9]+$/.test(id)) break;
    let fsize;
    if (ver === 2) fsize = (b[p + 3] << 16) | (b[p + 4] << 8) | b[p + 5];
    else if (ver === 3) fsize = u32(b, p + 4);
    else fsize = syncsafe(b, p + 4);
    const start = p + hdr;
    if (fsize <= 0 || start + fsize > b.length) break;
    const frame = b.subarray(start, start + fsize);
    if (id === 'TIT2' || id === 'TT2') out.title = readText(frame);
    else if (id === 'TPE1' || id === 'TP1') out.artist = readText(frame).split('\u0000')[0];
    else if (id === 'TALB' || id === 'TAL') out.album = readText(frame);
    else if ((id === 'APIC' || id === 'PIC') && !out.picture) out.picture = readApic(frame, ver === 2);
    p = start + fsize;
  }
  return out;
}

// ---- MP4 / M4A ----
function* atoms(b, start, end) {
  let p = start;
  while (p + 8 <= end) {
    let size = u32(b, p);
    const type = ascii(b, p + 4, 4);
    let hdr = 8;
    if (size === 1) { size = u32(b, p + 12); hdr = 16; }
    else if (size === 0) size = end - p;
    if (size < hdr || p + size > end) return;
    yield { type, start: p + hdr, end: p + size };
    p += size;
  }
}

function parseMp4(b) {
  const find = (start, end, path) => {
    const [head, ...rest] = path;
    for (const a of atoms(b, start, end)) {
      if (a.type !== head) continue;
      const s = head === 'meta' ? a.start + 4 : a.start; // meta has 4 bytes of version/flags
      if (!rest.length) return { ...a, start: s };
      const r = find(s, a.end, rest);
      if (r) return r;
    }
    return null;
  };
  const ilst = find(0, b.length, ['moov', 'udta', 'meta', 'ilst']);
  if (!ilst) return null;
  const out = { title: '', artist: '', album: '', picture: null };
  for (const item of atoms(b, ilst.start, ilst.end)) {
    for (const d of atoms(b, item.start, item.end)) {
      if (d.type !== 'data') continue;
      const flags = u32(b, d.start) & 0xffffff;
      const payload = b.subarray(d.start + 8, d.end);
      if (item.type === '©nam') out.title = clean(dec(3, payload));
      else if (item.type === '©ART' || item.type === 'aART') { if (!out.artist) out.artist = clean(dec(3, payload)); }
      else if (item.type === '©alb') out.album = clean(dec(3, payload));
      else if (item.type === 'covr' && payload.length > 16) {
        out.picture = { mime: flags === 14 ? 'image/png' : 'image/jpeg', data: payload };
      }
    }
  }
  return out;
}

// ---- FLAC ----
function parseFlac(b) {
  if (ascii(b, 0, 4) !== 'fLaC') return null;
  const out = { title: '', artist: '', album: '', picture: null };
  let p = 4;
  while (p + 4 <= b.length) {
    const last = b[p] & 0x80, type = b[p] & 0x7f;
    const len = (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3];
    const s = p + 4;
    if (s + len > b.length) break;
    const blk = b.subarray(s, s + len);
    if (type === 4) { // Vorbis comments (little endian)
      const le = (o) => blk[o] | (blk[o + 1] << 8) | (blk[o + 2] << 16) | (blk[o + 3] << 24);
      let o = 4 + le(0);
      const n = le(o); o += 4;
      for (let i = 0; i < n && o + 4 <= blk.length; i++) {
        const l = le(o); o += 4;
        const kv = new TextDecoder('utf-8').decode(blk.subarray(o, o + l)); o += l;
        const eq = kv.indexOf('=');
        if (eq < 0) continue;
        const k = kv.slice(0, eq).toUpperCase(), v = clean(kv.slice(eq + 1));
        if (k === 'TITLE') out.title = v; else if (k === 'ARTIST' && !out.artist) out.artist = v; else if (k === 'ALBUM') out.album = v;
      }
    } else if (type === 6 && !out.picture) { // picture
      let o = 4;
      const ml = u32(blk, o); o += 4;
      const mime = ascii(blk, o, ml); o += ml;
      const dl = u32(blk, o); o += 4 + dl + 16;
      const pl = u32(blk, o); o += 4;
      out.picture = { mime, data: blk.subarray(o, o + pl) };
    }
    if (last) break;
    p = s + len;
  }
  return out;
}

export function parseTags(bytes) {
  try {
    return parseId3(bytes) || parseFlac(bytes) || parseMp4(bytes) || null;
  } catch { return null; }
}

// "Artist - Title.mp3" → { artist, title }
export function fromFilename(name) {
  const base = name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').replace(/^\d{1,3}[\s.\-)]+\s*/, '').trim();
  const m = base.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  return m ? { artist: m[1].trim(), title: m[2].trim() } : { artist: '', title: base };
}

// Reads tags from a File (only the start, or for MP4 possibly the end of the file).
export async function readFileTags(file) {
  const fb = fromFilename(file.name);
  let tags = null;
  try {
    const head = new Uint8Array(await file.slice(0, Math.min(file.size, 6 * 1024 * 1024)).arrayBuffer());
    tags = parseTags(head);
    // MP4: 'moov' may be at the end of the file
    if (!tags && /\.(m4a|mp4|aac)$/i.test(file.name) && file.size > head.length) {
      const all = new Uint8Array(await file.slice(0, Math.min(file.size, 80 * 1024 * 1024)).arrayBuffer());
      tags = parseTags(all);
    }
  } catch { /* ignore, the file name is enough */ }
  return {
    title: (tags && tags.title) || fb.title,
    artist: (tags && tags.artist) || fb.artist,
    album: (tags && tags.album) || '',
    picture: tags && tags.picture,
  };
}

// Determine the duration with an audio element.
export function readDuration(file) {
  return new Promise((resolve) => {
    const a = new Audio();
    const url = URL.createObjectURL(file);
    const done = (v) => { URL.revokeObjectURL(url); a.removeAttribute('src'); resolve(v); };
    a.preload = 'metadata';
    a.onloadedmetadata = () => done(isFinite(a.duration) ? Math.round(a.duration) : 0);
    a.onerror = () => done(0);
    setTimeout(() => done(0), 8000);
    a.src = url;
  });
}
