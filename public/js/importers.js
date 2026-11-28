// Parsers for file imports. All return "groups": [{ name, tracks: [{ title, artist, album, duration, cover, spotifyUri }] }]
//  • Exportify CSV (https://exportify.net – exports complete Spotify playlists, including Liked Songs)
//  • Spotify data export (JSON: YourLibrary.json / Playlist1.json …, Account → Privacy → Account data)
//  • free text "Artist - Title" per line
//  • M3U/M3U8 lists

import { norm } from './util.js';
import { t as tr } from './i18n.js';

// Extracts all Spotify/YouTube links from any text (e.g. the text Spotify adds when sharing).
const LINK_HOSTS = /(open\.spotify\.com|play\.spotify\.com|spotify\.link|spotify\.app\.link|youtu\.be|youtube\.com|music\.youtube\.com)/i;
export function extractLinks(text) {
  const out = [];
  const found = String(text || '').match(/https?:\/\/[^\s<>"')\]]+|spotify:(?:playlist|album|track):[A-Za-z0-9]+/g) || [];
  for (let l of found) {
    l = l.replace(/[.,;!?]+$/, '');
    if ((l.startsWith('spotify:') || LINK_HOSTS.test(l)) && !out.includes(l)) out.push(l);
  }
  return out;
}

export function parseCsv(text) {
  text = text.replace(/^﻿/, '');
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',' || c === ';' || c === '\t') {
      // determine the separator from the header line only → here simply allow all three if line 1 uses them
      if (c === DELIM.v) { row.push(cell); cell = ''; } else cell += c;
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); if (row.some((x) => x !== '')) rows.push(row); }
  return rows;
}
const DELIM = { v: ',' };

function detectDelimiter(text) {
  const first = text.replace(/^﻿/, '').split(/\r?\n/, 1)[0] || '';
  const counts = { ',': 0, ';': 0, '\t': 0 };
  let q = false;
  for (const c of first) { if (c === '"') q = !q; else if (!q && c in counts) counts[c]++; }
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
}

export function fromCsv(text, name = 'Import') {
  DELIM.v = detectDelimiter(text);
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error(tr('The CSV file doesn\'t contain any songs.'));
  const head = rows[0].map((h) => norm(h));
  const col = (...res) => head.findIndex((h) => res.some((r) => r.test(h)));
  const iTitle = col(/^track name$/, /^name$/, /^title$/, /^song$/, /^track$/, /track name/);
  const iArtist = col(/^artist names?$/, /^artist name s$/, /^artists?$/, /artist/);
  const iAlbum = col(/^album name$/, /^album$/, /album name/);
  const iDur = col(/duration/);
  const iUri = col(/track uri/, /^uri$/, /spotify uri/);
  const iImg = col(/image/, /cover/);
  if (iTitle < 0) throw new Error(tr('No title column found. Expected e.g. an Exportify CSV (“Track Name”, “Artist Name(s)”).'));
  const durHead = iDur >= 0 ? head[iDur] : '';
  const tracks = [];
  for (const r of rows.slice(1)) {
    const title = (r[iTitle] || '').trim();
    if (!title) continue;
    let dur = iDur >= 0 ? parseFloat(String(r[iDur]).replace(',', '.')) : 0;
    if (isNaN(dur)) dur = 0;
    // Exportify: milliseconds; some tools: seconds
    const seconds = /ms|milli/.test(durHead) || dur > 3000 ? Math.round(dur / 1000) : Math.round(dur);
    tracks.push({
      title,
      artist: iArtist >= 0 ? (r[iArtist] || '').replace(/;\s*/g, ', ').trim() : '',
      album: iAlbum >= 0 ? (r[iAlbum] || '').trim() : '',
      duration: seconds,
      spotifyUri: iUri >= 0 && /^spotify:track:/.test(r[iUri] || '') ? r[iUri].trim() : null,
      cover: iImg >= 0 && /^https?:/.test(r[iImg] || '') ? r[iImg].trim() : null,
    });
  }
  if (!tracks.length) throw new Error(tr('The CSV file doesn\'t contain any songs.'));
  return [{ name, tracks }];
}

export function fromSpotifyJson(obj, fallbackName = 'Import') {
  const groups = [];
  const map = (t) => ({
    title: t.trackName || t.track || t.name || '',
    artist: t.artistName || t.artist || '',
    album: t.albumName || t.album || '',
    duration: 0,
    spotifyUri: t.trackUri || t.uri || null,
  });
  if (Array.isArray(obj.playlists)) {
    for (const p of obj.playlists) {
      const tracks = (p.items || []).map((it) => it.track && map(it.track)).filter((t) => t && t.title);
      if (tracks.length) groups.push({ name: p.name || fallbackName, tracks });
    }
  }
  if (Array.isArray(obj.tracks)) {
    const tracks = obj.tracks.map(map).filter((t) => t.title);
    if (tracks.length) groups.push({ name: tr('Liked Songs (Spotify)'), tracks, liked: true });
  }
  if (Array.isArray(obj) && obj[0] && (obj[0].trackName || obj[0].master_metadata_track_name)) {
    // Streaming history: unique songs
    const seen = new Set();
    const tracks = [];
    for (const e of obj) {
      const title = e.trackName || e.master_metadata_track_name;
      const artist = e.artistName || e.master_metadata_album_artist_name || '';
      const k = norm(artist + title);
      if (!title || seen.has(k)) continue;
      seen.add(k);
      tracks.push({ title, artist, album: e.master_metadata_album_album_name || '', duration: 0 });
    }
    if (tracks.length) groups.push({ name: tr('From your streaming history'), tracks });
  }
  if (!groups.length) throw new Error(tr('No playlists or songs were found in this JSON file.'));
  return groups;
}

// "Artist - Title" (also "Title by Artist" / tab / semicolon)
export function fromText(text, name = 'My list') {
  const tracks = [];
  for (let line of text.split(/\r?\n/)) {
    line = line.replace(/^\s*\d+[.)]\s+/, '').trim();
    if (!line) continue;
    let artist = '', title = line;
    let m = line.match(/^(.+?)\s+[-–—]\s+(.+)$/) || line.match(/^(.+?)\t+(.+)$/) || line.match(/^(.+?);\s*(.+)$/);
    if (m) { artist = m[1].trim(); title = m[2].trim(); }
    else if ((m = line.match(/^(.+?)\s+(?:von|by)\s+(.+)$/i))) { title = m[1].trim(); artist = m[2].trim(); }
    tracks.push({ title, artist, album: '', duration: 0 });
  }
  if (!tracks.length) throw new Error(tr('No lines found.'));
  return [{ name, tracks }];
}

export function fromM3u(text, name = 'M3U-Import') {
  const tracks = [];
  let pending = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#EXTINF:')) {
      const m = line.match(/^#EXTINF:(-?\d+)[^,]*,(.*)$/);
      if (m) pending = { duration: Math.max(0, parseInt(m[1], 10)), label: m[2].trim() };
    } else if (!line.startsWith('#')) {
      const base = decodeURIComponent(line.split(/[\\/]/).pop() || line).replace(/\.[^.]+$/, '');
      const label = (pending && pending.label) || base;
      const m = label.match(/^(.+?)\s+[-–—]\s+(.+)$/);
      tracks.push({ title: m ? m[2].trim() : label, artist: m ? m[1].trim() : '', album: '', duration: pending ? pending.duration : 0 });
      pending = null;
    }
  }
  if (!tracks.length) throw new Error(tr('No entries in the M3U file.'));
  return [{ name, tracks }];
}

export async function parseImportFile(file) {
  const text = await file.text();
  const base = file.name.replace(/\.[^.]+$/, '');
  const nice = base.replace(/[_]+/g, ' ');
  if (/\.json$/i.test(file.name)) {
    const j = JSON.parse(text);
    if (j && (j.app === 'sirtify' || j.app === 'quackbeat')) throw new Error(tr('This is a Sirtify backup – please restore it under Settings → Backup.'));
    return fromSpotifyJson(j, nice);
  }
  if (/\.m3u8?$/i.test(file.name)) return fromM3u(text, nice);
  if (/\.(csv|tsv)$/i.test(file.name)) return fromCsv(text, nice);
  if (/\.txt$/i.test(file.name)) return fromText(text, nice);
  // unknown → try as CSV, otherwise as text
  try { return fromCsv(text, nice); } catch { return fromText(text, nice); }
}
