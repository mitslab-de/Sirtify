# Sirtify – Development

Technical notes for anyone who wants to work on the code. Installation and usage are described in [README.md](README.md), the song catalog in [CATALOG.md](CATALOG.md).

---

## Project structure

| Folder / file | Contents |
|---|---|
| `desktop/main.js` | Electron main process: one window (single instance), starts the server invisibly as a child process, shows a splash screen, stops the server when the window closes |
| `desktop/platform.js` | native data locations, icons and package hints for Windows, Linux and macOS |
| `desktop/migrate.js` | moves an older Windows installation and data folder over to the current locations on first start |
| `server.js` | Node.js server without dependencies: REST API, static files, streaming of the user's own audio files |
| `lib/` | Spotify/YouTube import, matching songs to YouTube videos, song catalog, mixes and recommendations, lyrics, artist photos, backups, listening history, request pacing |
| `public/` | user interface: vanilla JavaScript ES modules, no framework, no build step |
| `public/js/i18n.js`, `public/js/lang-de.js` | languages: translation helpers and the German texts |
| `public/js/intro.js` | welcome screen on first start: language and name |
| `catalog/` | place for a self-built song catalog (`catalog.json`) and artist list (`artists.json`). **Not in the repository** (see [CATALOG.md](CATALOG.md)) |
| `tools/` | build the song catalog and artist list, draw the icons, build the program and the installer |
| `assets/icons/` | generated Windows, Linux and macOS application icons |

---

## Architecture

```mermaid
flowchart LR
    subgraph PC["Your PC"]
        EXE["Sirtify<br>(Electron window)"] -- "starts / stops" --> SRV["server.js<br>Node.js, 127.0.0.1 only"]
        EXE -- "http://localhost:port" --> UI["public/<br>interface (ES modules)"]
        UI -- "REST /api/*" --> SRV
        SRV <--> DATA[("native SirtifyData/data folder<br>db.json · history.jsonl<br>media/ · backups/")]
        SRV -.-> CAT[("catalog/<br>optional, self-built")]
    end
    UI -- "IFrame player" --> YT["YouTube"]
    SRV -- "search, import, lyrics,<br>photos, charts" --> EXT["YouTube · Spotify · LRCLIB<br>Deezer · Apple"]
```

## Start-up

1. The Sirtify desktop executable starts `server.js` as a child process (Electron in Node mode, `ELECTRON_RUN_AS_NODE=1`) on `127.0.0.1:8787`. If that port is taken, it uses the next free one.
2. The window shows a splash screen right away and then loads `http://localhost:<port>/`. **It has to be `localhost`:** the YouTube player can't be embedded from `file://` pages or bare IP addresses.
3. On close, the window asks the server to save (`POST /api/shutdown`) and the server exits. If the program disappears unexpectedly, the server stops itself (it watches `SIRTIFY_PARENT_PID`). If the server crashes, the program restarts it up to three times.

A second start only brings the existing window to the front.

---

## Data locations

| System | Base folder |
|---|---|
| Windows | `%LOCALAPPDATA%\SirtifyData` |
| Linux | `$XDG_CONFIG_HOME/SirtifyData`, normally `~/.config/SirtifyData` |
| macOS | `~/Library/Application Support/SirtifyData` |

The base folder contains `data/` with the library, history, media, backups, chart catalog and window bounds, plus `desktop-profile/` for volume, queue and playback position. `SIRTIFY_BASE` overrides it on every platform. Existing Windows users retain the original path and migration behavior.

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

**Requirements:** [Node.js](https://nodejs.org) 18 or newer. The project itself has no npm dependencies; the build script downloads Electron, `@electron/packager` and (for `--setup`) `electron-builder` once into a separate build folder (`SIRTIFY_BUILD_DIR`, otherwise the system temporary folder).

```bash
node tools/build-desktop.js --platform win --public --setup    # Windows x64 NSIS installer
node tools/build-desktop.js --platform linux --public --setup  # Linux x64 AppImage and DEB
node tools/build-desktop.js --platform mac --public --setup    # unsigned macOS arm64 DMG
```

The command must run on the requested operating system. Without `--setup` it produces only an unpacked application directory; without `--public` it includes a local personal catalog. Windows uses NSIS. Linux produces AppImage and DEB files carrying `local` in their release filenames, and macOS produces an unsigned DMG carrying the same `local` marker. These desktop builds listen only on localhost. Tagged commits are built and published by `.github/workflows/build.yml` together with SHA-256 checksums.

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
