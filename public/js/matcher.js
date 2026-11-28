// Matches your own audio files to the songs of a playlist (e.g. one imported from Spotify).
// Compares title, artist and length – pure functions, no browser dependency.

import { norm } from './util.js';

const KEEP = /remix|live|acoustic|akustik|instrumental|karaoke|demo|cover/i;

// "Song (feat. X) - Remastered 2011" → "song"; "(Live)" / "(Remix)" are kept (a different version!)
export function cleanTitle(t) {
  let s = String(t || '').replace(/[\(\[]([^)\]]*)[\)\]]/g, (m, inner) => (KEEP.test(inner) ? ' ' + inner + ' ' : ' '));
  s = s.replace(/\s[-–—]\s(?:remaster(?:ed)?(?:\s\d{4})?|\d{4}\s+remaster(?:ed)?|radio edit|single version|album version|mono|stereo)\s*$/i, '');
  return norm(s);
}

const toks = (s) => norm(s).split(' ').filter((w) => w.length > 1 || /\d/.test(w));

function titleSim(a, b) {
  const A = new Set(toks(cleanTitle(a))), B = new Set(toks(cleanTitle(b)));
  if (!A.size || !B.size) return 0;
  let hit = 0;
  for (const x of A) if (B.has(x)) hit++;
  return hit / Math.max(A.size, B.size);
}

const primaryArtist = (a) => String(a || '').split(/,|;|\s+feat\.?\s|\s+ft\.?\s|\s+&\s|\s+x\s/i)[0].trim();

function artistSim(trackArtist, hay) {
  const prim = toks(primaryArtist(trackArtist));
  if (!prim.length) return null; // unknown
  const H = new Set(toks(hay));
  let hit = 0;
  for (const t of prim) if (H.has(t)) hit++;
  return hit / prim.length;
}

export function pairScore(track, file) {
  const ts = titleSim(track.title, file.title);
  if (ts < 0.75) return 0;
  let s = ts * 60;
  // only compare the artist if the file has one (otherwise neutral) – the file name doesn't count as evidence.
  const as = file.artist ? artistSim(track.artist, file.artist) : null;
  s += as == null ? 12 : as * 25;
  if (track.duration > 0 && file.duration > 0) {
    const d = Math.abs(track.duration - file.duration);
    s += d <= 3 ? 15 : d <= 8 ? 8 : d <= 15 ? 0 : -25;
  }
  return Math.round(s * 10) / 10;
}

export const MATCH_MIN = 65;

// tracks: [{id,title,artist,duration}]   files: [{key,title,artist,duration,name}]
// → { matches:[{trackId,fileKey,score}], unmatchedTracks:[id], unmatchedFiles:[key] }
export function matchFiles(tracks, files) {
  const pairs = [];
  for (const t of tracks) for (const f of files) {
    const s = pairScore(t, f);
    if (s >= MATCH_MIN) pairs.push({ trackId: t.id, fileKey: f.key, score: s });
  }
  pairs.sort((a, b) => b.score - a.score);
  const usedT = new Set(), usedF = new Set(), matches = [];
  for (const p of pairs) {
    if (usedT.has(p.trackId) || usedF.has(p.fileKey)) continue;
    usedT.add(p.trackId); usedF.add(p.fileKey); matches.push(p);
  }
  return {
    matches,
    unmatchedTracks: tracks.filter((t) => !usedT.has(t.id)).map((t) => t.id),
    unmatchedFiles: files.filter((f) => !usedF.has(f.key)).map((f) => f.key),
  };
}
