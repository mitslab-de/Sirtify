'use strict';
// YouTube: search, playlist and video metadata from the public pages.
// Nothing is downloaded – only metadata is read; playback happens later
// through the official YouTube player (IFrame API) in the browser.

const { upstream, request, ttlCache } = require('./net');

// Without these cookies, users in the EU end up on the consent page.
const COOKIE = 'SOCS=CAI; CONSENT=YES+cb.20210328-17-p0.de+FX+917';

const searchCache = ttlCache(10 * 60 * 1000);

async function ytGet(pathAndQuery, priority = false) {
  const r = await request(upstream.youtube + pathAndQuery, { headers: { cookie: COOKIE }, priority });
  if (!r.ok) throw httpError(`YouTube responded with status ${r.status}`, 502);
  return r.body;
}

function httpError(msg, status) {
  const e = new Error(msg);
  e.status = status;
  return e;
}

// Reads a JSON object that follows `marker` in the HTML (bracket-balanced,
// string-aware) – more robust than a regex up to </script>.
function extractJsonAfter(html, marker) {
  let i = html.indexOf(marker);
  if (i < 0) return null;
  i = html.indexOf('{', i + marker.length);
  if (i < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let j = i; j < html.length; j++) {
    const c = html[j];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) {
        try { return JSON.parse(html.slice(i, j + 1)); } catch { return null; }
      }
    }
  }
  return null;
}

function walk(node, fn) {
  if (Array.isArray(node)) { for (const x of node) walk(x, fn); return; }
  if (node && typeof node === 'object') {
    fn(node);
    for (const k of Object.keys(node)) walk(node[k], fn);
  }
}

function textOf(x) {
  if (!x) return '';
  if (typeof x === 'string') return x;
  if (x.simpleText) return x.simpleText;
  if (Array.isArray(x.runs)) return x.runs.map((r) => r.text).join('');
  if (x.content) return x.content;
  return '';
}

function parseDuration(s) {
  if (!s) return 0;
  const p = String(s).split(':').map((n) => parseInt(n, 10));
  if (p.some(Number.isNaN)) return 0;
  return p.reduce((a, n) => a * 60 + n, 0);
}

const thumb = (id) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

function parseSearchHtml(html) {
  const data = extractJsonAfter(html, 'ytInitialData');
  if (!data) return [];
  const out = [];
  const seen = new Set();
  walk(data, (o) => {
    const v = o.videoRenderer;
    if (!v || !v.videoId || seen.has(v.videoId)) return;
    const dur = parseDuration(textOf(v.lengthText));
    if (!dur) return; // skip livestreams / premieres without a length
    seen.add(v.videoId);
    out.push({
      videoId: v.videoId,
      title: textOf(v.title),
      channel: textOf(v.ownerText) || textOf(v.longBylineText) || textOf(v.shortBylineText),
      duration: dur,
      cover: thumb(v.videoId),
    });
  });
  return out;
}

// For the search in the app: only short music videos. Left out: livestreams/unknown length, anything over 12 minutes (podcasts, audiobooks,
// hour-long mixes, full albums) and titles that sound like a podcast/audiobook/hour-long mix.
const NOT_MUSIC = /\b(podcast|h[öo]rbuch|h[öo]rspiel|audiobook|full album|livestream|live stream|stundenlang|nonstop|non-stop|\d+\s*(hours?|stunden|std\.?)|folge\s*\d+|episode\s*\d+)\b/i;
const MAX_MUSIC_SECONDS = 12 * 60;
function onlyMusic(list) {
  return list.filter((r) => r.duration >= 30 && r.duration <= MAX_MUSIC_SECONDS && !NOT_MUSIC.test(String(r.title || '')));
}

async function search(q, limit = 12, priority = false) {
  q = String(q || '').trim();
  if (!q) return [];
  const key = q.toLowerCase();
  let res = searchCache.get(key);
  if (!res) {
    // sp=EgIQAQ%3D%3D  → videos only
    const html = await ytGet(`/results?search_query=${encodeURIComponent(q)}&sp=EgIQAQ%253D%253D&hl=de`, priority);
    res = parseSearchHtml(html);
    if (res.length) searchCache.set(key, res);
  }
  return res.slice(0, limit);
}

function parsePlaylistData(data) {
  const videos = [];
  let token = null;
  walk(data, (o) => {
    const v = o.playlistVideoRenderer;
    if (v && v.videoId && v.isPlayable !== false) {
      videos.push({
        videoId: v.videoId,
        title: textOf(v.title),
        channel: textOf(v.shortBylineText) || textOf(v.longBylineText),
        duration: parseInt(v.lengthSeconds, 10) || parseDuration(textOf(v.lengthText)),
        cover: thumb(v.videoId),
      });
    }
    const c = o.continuationItemRenderer;
    if (c) {
      const t = c.continuationEndpoint && c.continuationEndpoint.continuationCommand &&
        c.continuationEndpoint.continuationCommand.token;
      if (t) token = t;
    }
  });
  return { videos, token };
}

async function playlist(listId, max = 3000) {
  const html = await ytGet(`/playlist?list=${encodeURIComponent(listId)}&hl=de`);
  const data = extractJsonAfter(html, 'ytInitialData');
  if (!data) throw httpError('The YouTube playlist couldn\'t be read (private or deleted?).', 404);
  let title = '';
  walk(data, (o) => {
    if (!title && o.playlistMetadataRenderer && o.playlistMetadataRenderer.title) title = o.playlistMetadataRenderer.title;
  });
  const first = parsePlaylistData(data);
  if (!first.videos.length && !title) throw httpError('The playlist is empty, private or doesn\'t exist.', 404);
  const videos = [...first.videos];
  let token = first.token;
  const apiKey = (html.match(/"INNERTUBE_API_KEY":"([^"]+)"/) || [])[1];
  const clientVersion = (html.match(/"INNERTUBE_CONTEXT_CLIENT_VERSION":"([^"]+)"/) || [])[1] || '2.20240101.00.00';
  let warning = null;
  // More pages (YouTube returns about 100 entries first).
  for (let guard = 0; token && apiKey && videos.length < max && guard < 60; guard++) {
    try {
      const r = await request(`${upstream.youtube}/youtubei/v1/browse?key=${apiKey}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: COOKIE },
        body: JSON.stringify({
          context: { client: { clientName: 'WEB', clientVersion, hl: 'de', gl: 'DE' } },
          continuation: token,
        }),
      });
      if (!r.ok) throw new Error('status ' + r.status);
      const page = parsePlaylistData(JSON.parse(r.body));
      for (const v of page.videos) videos.push(v);
      token = page.token === token ? null : page.token;
    } catch (e) {
      warning = 'Only part of the playlist could be loaded.';
      break;
    }
  }
  if (token && !apiKey) warning = 'Only the first entries of the playlist could be loaded.';
  const seen = new Set();
  return { title: title || 'YouTube-Playlist', videos: videos.filter((v) => !seen.has(v.videoId) && seen.add(v.videoId)), warning };
}

async function video(videoId) {
  // Watch page: provides title, channel and length.
  try {
    const html = await ytGet(`/watch?v=${encodeURIComponent(videoId)}&hl=de`);
    const pr = extractJsonAfter(html, 'ytInitialPlayerResponse');
    const d = pr && pr.videoDetails;
    if (d && d.videoId) {
      return {
        videoId: d.videoId,
        title: d.title,
        channel: d.author,
        duration: parseInt(d.lengthSeconds, 10) || 0,
        cover: thumb(d.videoId),
      };
    }
  } catch { /* continue with oEmbed */ }
  const r = await request(
    `${upstream.youtube}/oembed?format=json&url=${encodeURIComponent('https://www.youtube.com/watch?v=' + videoId)}`,
    { headers: { cookie: COOKIE } },
  );
  if (!r.ok) throw httpError('Video not found or not available.', 404);
  const j = JSON.parse(r.body);
  return { videoId, title: j.title, channel: j.author_name, duration: 0, cover: thumb(videoId) };
}

const NOISE = /\s*[\(\[\{【](?:official|offizielles?|music|lyrics?|lyric video|audio|video|hd|hq|4k|remaster(?:ed)?(?: \d{4})?|visuali[sz]er|mv|m\/v|explicit|clip)[^\)\]\}】]*[\)\]\}】]/gi;

// "Artist - Title (Official Video)" → { artist, title }
function cleanTitle(rawTitle, channel) {
  let t = String(rawTitle || '').replace(NOISE, '').replace(/\s+/g, ' ').trim();
  let ch = String(channel || '').replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').trim();
  let artist = ch, title = t;
  const m = t.match(/^(.+?)\s+[-–—|]\s+(.+)$/);
  if (m) { artist = m[1].trim(); title = m[2].trim(); }
  title = title.replace(/\s*(?:ft\.?|feat\.?)\s.+$/i, (x) => x).trim();
  return { artist: artist || 'Unknown', title: title || t || 'Unknown' };
}

module.exports = {
  onlyMusic, MAX_MUSIC_SECONDS, search, playlist, video, cleanTitle, parseSearchHtml, parsePlaylistData, extractJsonAfter, parseDuration };
