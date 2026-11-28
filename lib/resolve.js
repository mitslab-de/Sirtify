'use strict';
// Matches a song (artist, title, length) to the best fitting YouTube video.
// Goal: the same studio version as on Spotify – no live / cover / remix /
// slowed versions, matching length, "Artist - Topic" channels preferred.

const yt = require('./youtube');

const BAD_WORDS = [
  'live', 'cover', 'remix', 'karaoke', 'instrumental', 'slowed', 'sped up', 'speed up', 'reverb',
  'nightcore', '8d', 'reaction', 'tutorial', 'mashup', 'megamix', 'full album', 'playlist',
  'acoustic', 'piano version', 'tiktok', 'bass boosted', 'remastered live', 'concert', 'lesson',
  'parody', 'shorts', 'extended', 'loop', '1 hour', '10 hours',
];

const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const tokens = (s) => norm(s).split(' ').filter((w) => w.length > 1 || /\d/.test(w));

function overlap(wanted, haystack) {
  const w = tokens(wanted);
  if (!w.length) return 0;
  const h = new Set(tokens(haystack));
  let hit = 0;
  for (const t of w) if (h.has(t)) hit++;
  return hit / w.length;
}

function hasWord(text, word) {
  return (' ' + norm(text) + ' ').includes(' ' + norm(word) + ' ');
}

// "Daft Punk, Pharrell Williams" / "A feat. B" / "A & B" → "Daft Punk"
const primaryArtist = (a) => String(a || '').split(/,|;|\s+feat\.?\s|\s+ft\.?\s|\s+&\s|\s+x\s/i)[0].trim();

function score(c, want) {
  const cTitle = c.title || '';
  const cChan = c.channel || '';
  const all = cTitle + ' ' + cChan;
  let s = 0;

  s += overlap(want.title, cTitle) * 45;
  // the artist may be in the title OR in the channel name
  const prim = primaryArtist(want.artist);
  const art = Math.max(overlap(want.artist, cTitle), overlap(want.artist, cChan), overlap(prim, cTitle), overlap(prim, cChan));
  s += art * 28;

  if (/-\s*topic$/i.test(cChan)) s += 22;               // automatically generated studio uploads
  else if (norm(cChan) === norm(want.artist) || norm(cChan) === norm(prim)) s += 12;  // official artist channel
  else if (/vevo$/i.test(cChan.replace(/\s+/g, ''))) s += 8;

  if (/official audio|offizielles audio|audio only/i.test(cTitle)) s += 8;
  else if (/official (music )?video|offizielles (musik)?video/i.test(cTitle)) s += 5;
  else if (/lyrics?/i.test(cTitle)) s += 2;

  for (const w of BAD_WORDS) {
    if (hasWord(all, w) && !hasWord(want.title + ' ' + want.artist, w)) s -= 28;
  }

  if (want.duration > 0 && c.duration > 0) {
    const d = Math.abs(want.duration - c.duration);
    if (d <= 2) s += 32;
    else if (d <= 5) s += 22;
    else if (d <= 10) s += 8;
    else if (d <= 20) s -= 12;
    else s -= 35;
  } else if (c.duration > 12 * 60) {
    s -= 25;
  }
  return Math.round(s * 10) / 10;
}

// exclude: video IDs that already failed (not embeddable or similar) – another version is searched for
async function resolve({ artist, title, duration, priority = false, exclude = [] }) {
  const want = { artist: artist || '', title: title || '', duration: Number(duration) || 0 };
  if (!want.title) throw Object.assign(new Error('Title missing.'), { status: 400 });
  const skip = new Set(exclude);
  const query = `${primaryArtist(want.artist)} ${want.title}`.trim();
  let results = (await yt.search(query, 15, priority)).filter((r) => !skip.has(r.videoId));
  // second attempt with an addition, in case the first search returned little
  if (results.length < 3 || skip.size) {
    const more = await yt.search(query + ' audio', 15, priority).catch(() => []);
    const seen = new Set(results.map((r) => r.videoId));
    for (const r of more) if (!seen.has(r.videoId) && !skip.has(r.videoId)) results.push(r);
  }
  const ranked = results
    .map((r) => ({ ...r, score: score(r, want) }))
    .sort((a, b) => b.score - a.score);
  return {
    best: ranked[0] || null,
    alts: ranked.slice(0, 6),
    confident: !!ranked[0] && ranked[0].score >= 45,
  };
}

module.exports = { resolve, score, norm, primaryArtist };
