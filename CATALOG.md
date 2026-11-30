# Song catalog: how to get one into Sirtify

Sirtify works fine on its own: you can search YouTube, import playlists from Spotify or YouTube and play your own music files. A **song catalog** adds the discovery features on top. This guide explains what a catalog is, why the download doesn't include one, and three ways to get one into your app, from one click to a full catalog with 100,000+ songs.

---

## Contents

- [What is a song catalog?](#what-is-a-song-catalog)
- [Why the download doesn't include one](#why-the-download-doesnt-include-one)
- [Which way is right for you?](#which-way-is-right-for-you)
- [Way 1: load the current charts inside the app (one click)](#way-1-load-the-current-charts-inside-the-app-one-click)
- [Way 2: build a large catalog with the included tools](#way-2-build-a-large-catalog-with-the-included-tools)
- [Way 3: let an AI coding assistant do it (copy-paste prompt)](#way-3-let-an-ai-coding-assistant-do-it-copy-paste-prompt)
- [Catalog file format](#catalog-file-format)
- [Troubleshooting](#troubleshooting)
- [Rules: please read](#rules-please-read)

---

## What is a song catalog?

A catalog is a large list of known songs. For every song it stores only **metadata**:

- artist, title and album,
- length,
- release year,
- a style/genre,
- a link to the cover image,
- whether the song was a chart hit, and whether the artist is mainly known in Germany.

**It contains no music and no audio.** Songs from the catalog are still played through the official YouTube player (or from your own files), exactly like imported songs.

With a catalog, Sirtify can offer:

| Feature | Without catalog | With catalog |
|---|---|---|
| Search | your library + YouTube results | additionally catalog songs, artists and albums, with suggestions while you type |
| *Browse* | a hint how to get a catalog | categories by style, decade and charts |
| Start page | your playlists and recently played | additionally daily mixes ("Your Mix", artist mixes, style mixes, throwback, top hits) |
| Radio and autoplay | not available | similar songs from a song, artist, playlist or album; autoplay when a playlist ends |
| Artist pages | your own songs by that artist | popular songs, discography, similar artists, artist photo and fan count |

---

## Why the download doesn't include one

The song data comes from public services such as Apple's iTunes Search API, Wikipedia and Apple's chart feeds. These services allow you to *query* them, but their terms don't allow passing the collected data on as a ready-made database. So the public release ships **without** a catalog, and every user builds their own for **personal use only**. The tools to do that are part of this project.

---

## Which way is right for you?

| | Way 1: charts button | Way 2: build tool | Way 3: AI assistant |
|---|---|---|---|
| **Songs** | about 1,000–1,500 current hits | 100,000+ songs (decades of hits, full discographies of thousands of artists) | same as Way 2, tailored to your taste |
| **Effort** | one click | a few commands | copy one prompt, answer a few questions |
| **Time** | under a minute | about 1–2 hours (runs unattended) | about 1–2 hours (runs unattended) |
| **Needs** | only the installed app | [Node.js](https://nodejs.org) 18+, the source code, internet | an AI coding assistant that can run commands on your PC, Node.js, the source code |
| **Updates** | automatically about once a week (if turned on) | run the tool again whenever you like | ask the assistant again |

```mermaid
flowchart TD
    Q{"How many songs<br>do you want?"}
    Q -- "current hits are enough" --> W1["Way 1<br>click 'Aktuelle Charts laden'<br>in the app"]
    Q -- "100,000+ songs" --> Q2{"Do you use an AI<br>coding assistant?"}
    Q2 -- no --> W2["Way 2<br>run the build tools yourself"]
    Q2 -- yes --> W3["Way 3<br>paste the prompt below"]
    W2 --> R["Your own build of Sirtify<br>with your catalog"]
    W3 --> R
    W1 --> S["Charts in your data folder,<br>updated weekly if you want"]
```

You can combine them: build a large catalog (Way 2 or 3) **and** keep the automatic chart updates on (Way 1), so new hits are added every week.

---

## Way 1: load the current charts inside the app (one click)

This works in the normal installed app. Nothing else is needed.

1. Open Sirtify and click **Browse** at the top, next to the search bar.
2. Without a catalog, the page shows a short explanation and a button **"Load current charts"**. Click it.
3. Sirtify downloads Apple's public top song charts for the **USA, Germany and the UK**, overall and per genre (pop, hip-hop/rap, rock, dance, R&B, country and more). This takes a few seconds up to a minute.
4. Done: browse categories, charts mixes, radio and autoplay now work with about 1,000–1,500 current hits.

**Keep them up to date automatically:** open **Settings** (click your profile picture in the top right → *Settings*) → section **Song catalog** → turn on **"Load current charts automatically"**. Sirtify then refreshes the charts about once a week in the background while the app is open.

The chart songs are stored as `data/catalog-extra.json` below the platform-specific `SirtifyData` folder described in README.md, so they survive app updates. To remove them, turn the switch off and delete that file while Sirtify is closed.

---

## Way 2: build a large catalog with the included tools

This builds the big catalog (100,000+ songs) on your own PC and puts it into your own build of Sirtify.

### What you need

- Windows 10/11 x64, Linux x64 or macOS on Apple Silicon.
- **[Node.js](https://nodejs.org) 18 or newer** (the "LTS" version is fine). Check with `node --version` in a terminal.
- The **source code** of Sirtify: on the GitHub page click **Code → Download ZIP** and unzip it, or clone it with Git.
- An internet connection and some patience (about 1–2 hours; the PC can be used normally meanwhile).
- About 500 MB of free disk space (download cache, Electron download and the finished build). The finished catalog itself is only about 10–15 MB.

### Step by step

Open a terminal **in the project folder** (the folder that contains `package.json`). On Windows you can open the folder in Explorer, click the address bar, type `powershell` and press Enter.

**Step 1: build the song catalog**

```bash
node tools/build-catalog.js
```

This creates `catalog/catalog.json`. It takes about 1–2 hours because it deliberately waits a few seconds between requests so no service is overloaded. You'll see progress in the terminal. **You can stop it at any time** (Ctrl+C or close the window) and start it again later: everything already downloaded is kept in a cache folder (`tools/.cache`) and isn't downloaded again.

**Step 2: build the artist list (photos and fan counts)**

```bash
node tools/build-artists.js
```

This creates `catalog/artists.json` with artist photos and fan counts from Deezer's public API, for every artist with at least 3 songs in the catalog (a few minutes). It's optional, but makes artist pages and search look much better. Its progress is saved continuously, so it can be restarted too.

**Step 3: build Sirtify with your catalog**

```bash
node tools/build-desktop.js --platform <win|linux|mac> --setup
```

Replace the value with your current operating system. This builds the program with your catalog and its native package in `dist/`. The first build downloads Electron, `@electron/packager` and `electron-builder` once (a few hundred MB). Don't add `--public` here: that option removes the catalog on purpose.

**Step 4: install your build**

Close Sirtify if it's running, then install the new `.exe`, `.AppImage`/`.deb` or `.dmg` from `dist/` as described in README.md.

This installs your build like a normal update. **Your library (playlists, liked songs, history) is not touched**; it lives in a separate platform-specific data folder. Start Sirtify again: search, browse, mixes, radio and artist pages now use your catalog.

```mermaid
flowchart LR
    S1["1 · build-catalog.js<br>catalog.json<br>about 1–2 h"] --> S2["2 · build-artists.js<br>artists.json<br>a few minutes"]
    S2 --> S3["3 · build-desktop.js --platform … --setup<br>native package in dist/"]
    S3 --> S4["4 · run the setup"]
    S4 --> S5["Start Sirtify:<br>search, browse, mixes,<br>radio, artist pages"]
```

### What the tool collects, and from where

| Source | What it provides |
|---|---|
| **Apple iTunes Search / Lookup API** | For every artist in the built-in artist lists: up to 200 songs with album, length, year, genre and cover link. |
| **Wikipedia** | The US Billboard Year-End Hot 100 of every year since 1970, and the German number-one hits of every year since 1990. These become "hit" songs and feed the decade and throwback categories. |
| **Apple charts (RSS)** | Current top songs for the USA, Germany and the UK, overall and per genre. |
| **Deezer public API** (step 2) | Artist photos and fan counts. |

**Filters:** the tool leaves out karaoke, tribute, cover, instrumental, 8-bit, lullaby and ringtone versions, live recordings, audiobooks, radio plays, podcasts, comedy, children's songs, DJ mixes and anything longer than 12 minutes. Title additions like "(Remastered 2011)", "(Deluxe Edition)" or "- Radio Edit" are removed, and duplicates (the same song on several albums) are merged into one entry.

**Pacing:** requests are spaced about 3 seconds apart per service. If a service answers "too many requests", the tool waits longer and tries again. Please don't shorten these pauses.

### Tailor the catalog to your taste

The catalog is built from artist lists at the top of [`tools/build-catalog.js`](tools/build-catalog.js):

| List | Contents |
|---|---|
| `US` | big international artists (searched in the US store) |
| `DE` | big German artists (searched in the German store) |
| `US2` | more international artists, a good place for your own additions |
| `DE2` | more German-speaking artists, a good place for your own additions |

Each list is a single text with artist names separated by `|`, for example:

```js
const US2 = `Lil Pump|Ski Mask the Slump God|Trippie Redd|Your Favorite Artist|Another Artist`;
```

1. Open `tools/build-catalog.js` in any text editor (Notepad works).
2. Add the artists you listen to at the end of `US2` (international) or `DE2` (German), each separated by `|`. Use the exact spelling the artist uses on Apple Music/iTunes.
3. Save the file and run steps 1–4 again. Artists that were already downloaded come from the cache, so a re-run only fetches the new ones and is much faster.

Artists that appear in several lists are only fetched once.

### Advanced options

| Setting | Effect |
|---|---|
| `CATALOG_CACHE` (environment variable) | use another folder for the download cache instead of `tools/.cache`, e.g. `$env:CATALOG_CACHE = "D:\catalog-cache"` |
| `CATALOG_FILE` (environment variable) | let the server load a catalog from another path (useful for development) |
| `ARTISTS_FILE` (environment variable) | same for the artist list |
| deleting `tools/.cache` | forces a complete fresh download next time |

### Alternative: add a catalog to an installed app without rebuilding

The installed program is not packed, so advanced users can copy `catalog.json` and `artists.json` into the installed application's `resources/app/catalog/` folder while Sirtify is closed. **Caution:** installing an update replaces the program folder, so you'd have to copy the files again after every update. Rebuilding (steps 3–4) is the cleaner way.

---

## Way 3: let an AI coding assistant do it (copy-paste prompt)

If you have an AI coding assistant that can work on your PC and run commands, it can do Way 2 for you and tailor the artist lists to your taste.

1. Download the source code (see Way 2, "What you need") and unzip it.
2. Open the AI assistant **in that folder**.
3. Copy the prompt below, paste it and send it. Answer its questions about your music taste.
4. When it's done, start Sirtify.

```text
I have the source code of "Sirtify" (a private cross-platform music player built with Electron and Node.js)
in this folder. Please build a song catalog for my personal use, exactly as described in CATALOG.md,
and install a build of Sirtify that includes it.

1. Read CATALOG.md, DEVELOPMENT.md and tools/build-catalog.js first.
2. Check that Node.js 18 or newer is installed ("node --version"). If it isn't, tell me how to install it
   and stop.
3. Ask me what music I listen to: countries/languages, genres, decades and my favorite artists.
   Add fitting artists to the lists US2 (international) and DE2 (German-speaking) at the top of
   tools/build-catalog.js. Names are separated by "|"; use the spelling used on Apple Music/iTunes.
   Don't remove or change existing entries without asking me. Show me the names you added.
4. Run "node tools/build-catalog.js". It takes about 1-2 hours and may be restarted at any time
   (the cache in tools/.cache keeps everything already downloaded). Run it in the background if you can,
   and tell me the progress from time to time.
5. Run "node tools/build-artists.js".
6. Check the result: catalog/catalog.json must use format v3
   ({ v: 3, built, covers, genres, tracks: [[artist, title, album, durationSeconds, coverIndex, year,
   genreIndex, hit, german], ...] }) and must contain metadata only, no audio. Tell me how many songs
   and how many different artists it contains.
7. Detect my operating system and build Sirtify with "node tools/build-desktop.js --platform <win|linux|mac> --setup"
   (without --public, so the catalog is included).
8. Ask me to close Sirtify, then tell me to install the package created in dist/ for my system.
   The existing SirtifyData folder described in README.md must not be touched, changed or deleted.
9. Tell me when I can start Sirtify again.

Rules:
- Only use the public services the tool already uses (Apple iTunes Search API and charts RSS, Wikipedia,
  Deezer's public API). Don't add other sources, don't scrape websites and don't use any API keys.
- Don't shorten the built-in pauses between requests.
- Never download music, audio or videos from anywhere.
- The catalog is for my personal use only: never commit it to Git, never upload or share it anywhere.
- Don't change the app's code or the .gitignore, and don't push anything to GitHub.
```

---

## Catalog file format

For developers and the curious. `catalog/catalog.json` is a single JSON object (format version 3):

```json
{
  "v": 3,
  "built": "2026-11-26",
  "covers": ["https://is1-ssl.mzstatic.com/image/thumb/.../200x200bb.jpg", "..."],
  "genres": ["Pop", "Hip-Hop/Rap", "Rock", "..."],
  "tracks": [
    ["Artist", "Title", "Album", 215, 0, 2019, 1, 1, 0]
  ]
}
```

Each entry in `tracks` is an array:

| Index | Field | Meaning |
|---|---|---|
| 0 | artist | artist name as shown in the store |
| 1 | title | song title (cleaned of "Remastered", "Radio Edit" etc.) |
| 2 | album | album name (may be empty) |
| 3 | duration | length in seconds (0 if unknown) |
| 4 | coverIndex | index into `covers` (cover links are shared to keep the file small) |
| 5 | year | release year (0 if unknown) |
| 6 | genreIndex | index into `genres` |
| 7 | hit | `1` if the song was in the charts or the year-end lists |
| 8 | german | `1` if the artist is mainly known in Germany (used for the German charts and mixes) |

`catalog/artists.json` maps artist names to a Deezer photo ID and a fan count.

Chart songs loaded in the app (Way 1) are stored separately in `%LOCALAPPDATA%\SirtifyData\data\catalog-extra.json` and added on top of the built-in catalog.

---

## Troubleshooting

| Problem | Solution |
|---|---|
| `node` is not recognized | Install Node.js from [nodejs.org](https://nodejs.org) (LTS), then open a **new** terminal. |
| The build tool seems stuck | It waits several seconds between requests and longer when a service is busy. As long as no error appears, let it run. If needed, stop it (Ctrl+C) and start it again: it continues from the cache. |
| Many "429" or "403" messages | A service is limiting requests. The tool waits and retries automatically. If it keeps happening, stop it and try again a few hours later. |
| The "Aktuelle Charts laden" button shows an error | Check your internet connection and try again later. Apple's chart feed is occasionally unavailable. |
| After installing, Sirtify still has no catalog | Check that `catalog/catalog.json` exists **before** step 3, and that you built **without** `--public`. Then rebuild and reinstall. |
| Running scripts is blocked in PowerShell | Use the command exactly as shown (`powershell -ExecutionPolicy Bypass -File ...`); it only applies to that one script. |
| Electron won't start from a very deep folder | Windows has trouble with paths longer than 260 characters. Move the project to a short path such as `C:\Sirtify-src`. |

---

## Rules: please read

- **The catalog is for you only.** It's excluded by `.gitignore` and is never part of the public release. Please don't upload or share it anywhere (GitHub, file hosts, forks, releases).
- **Respect the services.** Follow the terms of Apple, Wikipedia and Deezer. The tool asks slowly on purpose; please keep it that way.
- **No music downloads.** Sirtify never downloads music, audio or videos. Songs are played through the official YouTube player or from your own files.
