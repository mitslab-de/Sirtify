# Sirtify – Development

Technical notes for anyone who wants to work on the code. Installation and usage are described in [README.md](README.md), the song catalog in [CATALOG.md](CATALOG.md).

---

## Project structure

| Folder / file | Contents |
|---|---|
| `desktop/main.js` | Electron main process: one window (single instance), starts the server invisibly as a child process, shows a splash screen, stops the server when the window closes |
| `desktop/migrate.js` | moves an older installation and data folder over to the current locations on first start |
| `server.js` | Node.js server without dependencies: REST API, static files, streaming of the user's own audio files |
| `lib/` | Spotify/YouTube import, matching songs to YouTube videos, song catalog, mixes and recommendations, lyrics, artist photos, backups, listening history, request pacing |
| `public/` | user interface: vanilla JavaScript ES modules, no framework, no build step |
| `public/js/i18n.js`, `public/js/lang-de.js` | languages: translation helpers and the German texts |
| `public/js/intro.js` | welcome screen on first start: language and name |
| `catalog/` | place for a self-built song catalog (`catalog.json`) and artist list (`artists.json`). **Not in the repository** (see [CATALOG.md](CATALOG.md)) |
| `tools/` | build the song catalog and artist list, draw the icons, build the program and the installer |
| `windows/` | program icon |

---

## Architecture

```mermaid
flowchart LR
    subgraph PC["Your PC"]
        EXE["Sirtify.exe<br>(Electron window)"] -- "starts / stops" --> SRV["server.js<br>Node.js, 127.0.0.1 only"]
        EXE -- "http://localhost:port" --> UI["public/<br>interface (ES modules)"]
        UI -- "REST /api/*" --> SRV
        SRV <--> DATA[("%LOCALAPPDATA%\SirtifyData\data<br>db.json · history.jsonl<br>media/ · backups/")]
        SRV -.-> CAT[("catalog/<br>optional, self-built")]
    end
    UI -- "IFrame player" --> YT["YouTube"]
    SRV -- "search, import, lyrics,<br>photos, charts" --> EXT["YouTube · Spotify · LRCLIB<br>Deezer · Apple"]
```

## Start-up

1. `Sirtify.exe` starts `server.js` as a child process (Electron in Node mode, `ELECTRON_RUN_AS_NODE=1`) on `127.0.0.1:8787`. If that port is taken, it uses the next free one.
2. The window shows a splash screen right away and then loads `http://localhost:<port>/`. **It has to be `localhost`:** the YouTube player can't be embedded from `file://` pages or bare IP addresses.
3. On close, the window asks the server to save (`POST /api/shutdown`) and the server exits. If the program disappears unexpectedly, the server stops itself (it watches `SIRTIFY_PARENT_PID`). If the server crashes, the program restarts it up to three times.

A second start of `Sirtify.exe` only brings the existing window to the front.

---

## Data locations

| What | Where |
|---|---|
| Program | `%LOCALAPPDATA%\Programs\sirtify` (installed by the setup) |
| Library | `%LOCALAPPDATA%\SirtifyData\data`: `db.json` (library and settings), `history.jsonl` (listening history), `media/` (uploaded audio files), `backups/` (daily backups), `catalog-extra.json` (charts loaded in the app) |
| Window storage | `%LOCALAPPDATA%\SirtifyData\desktop-profile` (volume, queue, playback position); window size and position in `data\window.json` |

New users start with an empty library; the welcome intro asks for the language and a name (`profile.setup === false`).

`db.json` is read defensively: a UTF-8 byte order mark is stripped, and a damaged file is never silently overwritten – it's copied aside first (`db.broken-<timestamp>.json`), and the user can restore a daily backup in the settings.

---

## Languages

- The code is in English, and so are the texts: `t('Library')`, `t('{n} songs', { n })`, `plural(n, '{n} song', '{n} songs')`. `public/js/lang-de.js` maps them to German. A missing entry falls back to English, so the interface never shows empty labels.
- **Adding a text:** write it in English with `t('…')` and add the German line to `lang-de.js`.
- Texts that come from the server (error messages, mix and category names, weekdays) are English and are translated in the browser with `tMsg()`: an exact entry in `lang-de.js` or one of the patterns in `i18n.js` for texts with names or numbers in them.
- Fixed texts in `public/index.html` carry `data-i18n`, `data-i18n-label`, `data-i18n-title` or `data-i18n-ph` (`translateStatic()`).
- The intro asks for the language first; Settings → *Language* switches at any time without a reload (`relang()` in `public/js/app.js` redraws everything, the music keeps playing). The choice is stored in `settings.lang`.
- The program window (splash screen, error page, cut/copy/paste menu in text fields) reads the language from `db.json` (`uiLang()` in `desktop/main.js`).

---

## Deliberate limits

- **Never download or extract audio from YouTube.** Playback only through the official YouTube IFrame player or the user's own files.
- Spotify imports only read metadata (title, artist, album, length) from a share link or a CSV/JSON export.
- The server only listens on `127.0.0.1` and only answers requests whose `Host` is `localhost`, `127.0.0.1` or `[::1]` (protection against DNS rebinding). Write requests from other websites are rejected (origin check). Request bodies and strings are size-limited.
- The window only grants the clipboard and full-screen permissions.
- No telemetry, no accounts, no update checks against any server of the developer.

---

## External services

| Service | Used for |
|---|---|
| YouTube | playback (IFrame player), search, matching songs to videos |
| LRCLIB | lyrics (time-synced where available) |
| Deezer (public API) | artist photos, missing covers |
| Apple (iTunes Search API, charts RSS) | building a catalog (`tools/build-catalog.js`); weekly chart updates only when turned on (`settings.chartUpdates`; without a setting, only when a built-in catalog exists) |
| Spotify | only when importing links |

All outgoing requests go through `lib/net.js`, which paces requests per host and retries on temporary errors.

---

## Animations

- Transitions run by default; Settings → *Design* → *Reduce animations* turns them off (`settings.reduceMotion` → class `body.reduce-motion`). The Windows setting is deliberately not used, so the app's own switch decides.
- Moving parts (lyrics, progress bar, volume slider, page changes) only animate `opacity` and `transform`, so the graphics card does the work and nothing is repainted per frame.

---

## Build

**Requirements:** [Node.js](https://nodejs.org) 18 or newer. The project itself has no npm dependencies; the build script downloads Electron, `@electron/packager` and (for `--setup`) `electron-builder` once into a separate build folder (`SIRTIFY_BUILD_DIR`, default `%TEMP%\sirtify-build`).

```powershell
node tools/build-desktop.js --public --setup   # dist/Sirtify-<version>.exe without a song catalog (public release)
node tools/build-desktop.js --setup            # the same, including catalog/ if present
node tools/build-desktop.js --public           # only the program folder dist/Sirtify
```

The setup (electron-builder/NSIS) installs per user without admin rights to `%LOCALAPPDATA%\Programs\sirtify`, creates Start menu and desktop shortcuts with the app ID `io.github.thesirhub.sirtify` (the same as `APP_ID` in `desktop/main.js`, so pinned taskbar icons and the window belong together), registers the uninstaller under Windows → Apps and starts Sirtify. Installed files carry no "downloaded from the internet" mark, so SmartScreen only asks once, for the setup itself.

### Options

| Variable | Effect |
|---|---|
| `SIRTIFY_BASE` | use another data folder (e.g. a copy), so the real library stays untouched |
| `SIRTIFY_PORT` | use another port |
| `CATALOG_FILE`, `ARTISTS_FILE` | load the catalog / artist list from another path |
| `CATALOG_CACHE` | cache folder of `tools/build-catalog.js` (default `tools/.cache`) |

Electron doesn't start from folders with very long paths (over 260 characters); keep the project in a short path.

---

## Privacy rules for contributors

- Never commit personal data: your library (`data/`), backups, logs or a song catalog. The `.gitignore` excludes all of these; please keep it that way.
- Example data in screenshots or issues should be made up.
