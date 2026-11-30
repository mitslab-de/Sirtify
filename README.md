<p align="center">
  <img src="docs/images/logo.png" alt="Sirtify logo" width="112">
</p>

<h1 align="center">Sirtify</h1>

<p align="center">
  <b>Your music. Just for you.</b><br>
  A private music player for Windows, Linux and macOS. Bring your playlists from Spotify and YouTube, add your own music files, and play everything in one place – with synced lyrics, daily mixes, radio and your personal listening recap.<br>
  No account · no cloud · no ads · no tracking · free and open source
</p>

<p align="center">
  <a href="../../releases/latest"><b>Download</b></a> ·
  <a href="#installation">Install</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#song-catalog-optional">Song catalog</a> ·
  <a href="#tips-and-shortcuts">Tips</a> ·
  <a href="#legal">Legal</a>
</p>

<p align="center">
  <img src="docs/images/home.png" alt="Sirtify home page with playlists, recently played songs, mixes and the now playing panel" width="100%">
</p>

<p align="center"><sub>All screenshots show a made-up demo library with invented artists and songs.</sub></p>

---

## Why Sirtify

- **All your music in one app.** Spotify playlists, YouTube videos and playlists, and your own MP3/FLAC collection – side by side in one library.
- **Private by design.** No sign-up, no account, no analytics. Your library, history and settings never leave your PC.
- **The full streaming-app experience.** Library, search with suggestions, artist pages, time-synced lyrics, daily mixes, radio, autoplay and a yearly recap.
- **Fast and light.** Installs in seconds without admin rights, starts in about a second, and nothing keeps running once you close the window.
- **Open source.** MIT-licensed – read the code, change it, build it yourself.

---

## Features

| | |
|---|---|
| **Library** | Playlists, Liked Songs, artists and albums in a sidebar you can sort, filter, resize and collapse. Drag and drop songs onto playlists, reorder by hand, right-click anything. |
| **Import** | Spotify playlist, album and song links · YouTube videos and playlists · [Exportify](https://exportify.net) CSV (full Spotify playlists incl. Liked Songs) · Spotify data export (JSON) · M3U · plain "Artist - Title" lists. |
| **Your own files** | MP3, M4A, FLAC, WAV, OGG, OPUS. Title, artist, album and cover are read from the file tags. Files can also be matched to imported songs, which then play from your file. |
| **Playback** | Queue, shuffle, repeat playlist or song, sleep timer, video view and system media keys. **Gapless** transitions and **self-repair** when a video isn't available. |
| **Lyrics** | Time-synced lyrics in full screen, on the song page and in the side panel. The current line lights up as it's sung; click a line to jump there. |
| **Discovery** | Search with suggestions and a top result, Browse by style, decade and charts, artist pages with popular songs and albums, daily mixes based on what you play, radio from any song, artist, playlist or album, and autoplay when a playlist ends. *(Needs a [song catalog](#song-catalog-optional).)* |
| **Your Recap** | Listening time, top artists and songs, favorite styles, when you listen – per week, month, year or all time – and a full listening history. |
| **Design** | Dark, AMOLED black, midnight, grape and light themes, accent colors, wallpapers or your own background image, glass effect, background in the color of the current cover. |
| **Safety net** | Automatic daily backup of your library (last 14 days), restore with one click, export/import of a full backup file. |
| **Languages** | English and German, switchable at any time in Settings. |

### Screenshots

| Playlist | Light theme with wallpaper |
|---|---|
| <img src="docs/images/playlist.png" alt="Playlist page with song list, album, date added and length" width="100%"> | <img src="docs/images/playlist-light.png" alt="The same layout in the light theme with a wallpaper" width="100%"> |
| **Your Recap** | **Settings** |
| <img src="docs/images/recap.png" alt="Your Recap: listening time, plays, songs and top artists" width="100%"> | <img src="docs/images/settings.png" alt="Settings: language, profile, color schemes and accent colors" width="100%"> |

---

## Installation

Choose the edition that matches how you want to use Sirtify:

| Edition | Runs where? | Access |
|---|---|---|
| **Linux Local** | On your Linux desktop, only while Sirtify is open | This device only |
| **macOS Local** | On your Mac, only while Sirtify is open | This device only |
| **Linux Server (Ubuntu)** | Continuously on an Ubuntu server | Your approved devices through Tailscale |
| Windows | On your Windows desktop, only while Sirtify is open | This device only |

### Linux Local

Download either the AppImage or DEB from the [latest release](../../releases/latest). The word `local` in the filename makes clear that this edition is not a network server.

Run the AppImage:

```bash
cd ~/Downloads
chmod +x Sirtify-*-local-linux-x64.AppImage
./Sirtify-*-local-linux-x64.AppImage
```

Or install the DEB on Ubuntu, Debian or Mint:

```bash
cd ~/Downloads
sudo apt install ./Sirtify-*-local-linux-x64.deb
```

The Local edition listens exclusively on `127.0.0.1` and cannot be opened from another device.

### Linux Server (Ubuntu)

Use this edition when you want one always-on library that you can reach privately from your own computers and phones. Sirtify listens on a protected Unix socket and is published as HTTPS only inside your tailnet. If `tailscale status` already lists your devices, do not run `tailscale up` again and do not configure a tag.

On Ubuntu Server 24.04 LTS, install the prerequisites and verify the existing Tailscale connection:

```bash
sudo apt update
sudo apt install -y nodejs curl
node --version        # must show v18 or newer
tailscale version     # must show 1.98.9 or newer
tailscale status
```

Then download and install the clearly labelled **Linux Server** package from the release:

```bash
cd /tmp
curl -fLO https://github.com/mitslab-de/Sirtify/releases/download/v4.2.0/Sirtify-4.2.0-linux-server.tar.gz
tar -xzf Sirtify-4.2.0-linux-server.tar.gz
cd Sirtify-4.2.0-linux-server
sudo ./server/install.sh
sudo tailscale serve --bg unix:/run/sirtify/sirtify.sock
tailscale serve status
```

The installer reads the hostname and your login from the existing Tailscale connection automatically. Open the `https://...ts.net` address printed by the final command. There is no Sirtify network port to forward: do not add DynDNS, a reverse proxy or Tailscale Funnel. The complete security, backup, update, restore and troubleshooting guide is in **[Ubuntu Server deployment](server/README.md)**.

On a phone, Sirtify automatically switches to a compact touch layout. Use **Add to Home Screen** in Safari or Chrome to launch it like an app with the Sirtify logo. The phone must be connected to the same Tailscale network.

### macOS Local and Windows

Download the package for your system from the [latest release](../../releases/latest):

| System | Package | Installation |
|---|---|---|
| Windows 10/11 x64 | `Sirtify-<version>-windows-x64.exe` | Run the installer. It installs per user and creates Start-menu and desktop shortcuts. |
| macOS Apple Silicon (local) | `Sirtify-<version>-local-macos-arm64.dmg` | Open the DMG and drag Sirtify into Applications. |

Installing a newer package keeps the library. Uninstalling the program also leaves the separate data folder untouched.

Packages marked **local** run only on the device on which they are opened; their server listens exclusively on localhost. They are intentionally separate from the always-on Ubuntu Server edition.

### "Windows protected your PC"?

When you start the setup, Windows may show a blue window saying *"Microsoft Defender SmartScreen prevented an unrecognized app from starting"* – with only a **Don't run** button.

1. Click the small link **More info** below the text.
2. A second button appears: click **Run anyway**.

On a German Windows the same steps are called *Weitere Informationen* → *Trotzdem ausführen*. Your browser may also say the file "isn't commonly downloaded" – choose **Keep**.

**Why does this happen?** SmartScreen warns about every program that has no paid digital signature and hasn't been downloaded by many people yet. It doesn't mean anything was found in the file. You only see it once, when you run the setup – Sirtify itself starts without a warning afterwards.

**Want to check the file first?** The setup is built from exactly the code in this repository. Each release lists the file's SHA-256 checksum, and you can upload the file to [VirusTotal](https://www.virustotal.com) to scan it with dozens of virus scanners.

### macOS says Sirtify cannot be opened

The first macOS builds are not signed or notarized. After copying Sirtify to Applications, Control-click the app, choose **Open**, then confirm **Open**. macOS remembers the choice. Do not bypass this warning for a package whose checksum does not match `SHA256SUMS.txt` in the release.

### Getting started

1. Choose your language and name on first start (both can be changed later in **Settings**).
2. Import a playlist (**Import → Import from clipboard** after copying a Spotify or YouTube link) or add your own music files.
3. Optional: load the current charts for search, mixes and radio – see [Song catalog](#song-catalog-optional).

---

## How it works

Sirtify is a desktop app built with [Electron](https://www.electronjs.org). When you open it, it starts a small music server that runs invisibly **only while the window is open** and only accepts connections from your own PC.

```mermaid
flowchart LR
  subgraph PC["Your PC"]
    direction TB
    W["Sirtify window<br/>(user interface)"]
    S["Local server<br/>127.0.0.1 only"]
    D[("SirtifyData<br/>library · history ·<br/>backups · your files")]
    W <-->|"local API"| S
    S <--> D
  end
  subgraph NET["Online services – only for the features you use"]
    direction TB
    YT["YouTube<br/>playback · search · matching"]
    LR["LRCLIB<br/>lyrics"]
    DZ["Deezer<br/>artist photos · covers"]
    AP["Apple<br/>charts, only if enabled"]
    SP["Spotify<br/>only when importing"]
  end
  PC --> NET
```

### Importing and matching

An import never contains audio – only the song info. Sirtify then finds a playable source for every song:

```mermaid
flowchart TD
  A["Spotify or YouTube link,<br/>CSV, JSON, M3U, text list"] --> B["Read song info:<br/>title · artist · album · length"]
  B --> C["Search YouTube for each song"]
  C --> D{"Score every result"}
  D -->|"matching length, official or Topic channel,<br/>no live, cover, remix or sped-up version"| E["Best video becomes the source,<br/>runner-ups are kept as alternatives"]
  D -->|"no clear winner"| F["Song is marked 'check' –<br/>pick another video in one click"]
  G["Your own audio files"] --> H["Matched by title, artist and length"]
  H --> I["Song plays from your file"]
```

Requests to YouTube are spaced out and retried automatically, so even long playlists are matched completely. Songs you click are matched first.

### Playback

```mermaid
flowchart LR
  P["Song starts"] --> Q{"Source"}
  Q -->|"your file"| R["Built-in audio player"]
  Q -->|"YouTube"| T["Official YouTube player"]
  T -->|"about 25 s before the end"| U["Next song is preloaded<br/>in a second, hidden player"]
  U --> V["Instant switch – gapless"]
  T -->|"video not available"| X["Try a saved alternative"]
  X -->|"none left"| Y["Ask the server for<br/>another version"]
  Y -->|"nothing found"| Z["Skip with a notice"]
```

### Mixes, radio and recommendations

Recommendations are calculated **on your PC** from the song catalog and your listening history – no online profile involved. Sirtify looks at the style of the artists you play, their market (e.g. German-language music stays with German-language music), similar release years and well-known songs, limits songs per artist and never repeats what's in your queue or what you just heard. Mixes are rebuilt every day; a radio keeps using the songs you started it from, so it doesn't drift off.

### Where your data lives

| System | Data folder |
|---|---|
| Windows | `%LOCALAPPDATA%\SirtifyData` |
| Linux | `$XDG_CONFIG_HOME/SirtifyData`, normally `~/.config/SirtifyData` |
| macOS | `~/Library/Application Support/SirtifyData` |

Each data folder contains `data/db.json`, `data/history.jsonl`, `data/backups/`, `data/media/`, `data/window.json` and the separate `desktop-profile/` browser storage.

---

## Song catalog (optional)

A song catalog is a big list of known songs – title, artist, album, year, length and a cover link, **no music**. It unlocks search suggestions, Browse, daily mixes, radio, autoplay and artist pages. Sirtify doesn't ship one, because the data comes from services whose terms don't allow passing it on. Everything else works without it.

**Option 1 – one click:** open **Browse** and click **Load current charts**. Sirtify loads the public Apple charts (USA, Germany, UK, overall and per genre) – about 1,000–1,500 current hits – and can refresh them weekly (Settings → *Song catalog*).

**Option 2 – a big catalog with 100,000+ songs, tailored to your taste:** let an AI coding assistant that can run commands on your PC build it for you. Download the source code (**Code → Download ZIP**), unzip it, open your AI assistant in that folder and send it this prompt:

<details>
<summary><b>Show the prompt</b></summary>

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

</details>

Prefer to do it yourself? The step-by-step guide is in **[CATALOG.md](CATALOG.md)**.

---

## Tips and shortcuts

- **Right-click** songs, playlists, artists and albums: play next, add to queue or playlist, start a radio, change the source, edit, delete.
- **Drag and drop** a song onto a playlist in the sidebar (or onto Liked Songs) to add it.
- **Spotify playlists with more than 100 songs:** a share link only delivers the first 100. The playlist then shows **Add the rest** – export it with [Exportify](https://exportify.net) and drop the CSV in; missing songs are added in the original order, without duplicates.
- **Play your own files instead of YouTube:** in an imported playlist choose **Match own files** and select your music folder.
- **Wrong version of a song:** right-click → **Change source** shows other videos, or paste your own YouTube link.
- **Now playing panel:** on wide windows the right side shows the cover, a lyrics preview and what's up next.

| Key | Action |
|---|---|
| Space | Play / pause |
| ← / → | Seek 5 seconds |
| Shift + ← / → | Previous / next song |
| M | Mute |
| S | Shuffle |
| / | Search |
| F11 | Full screen |
| Ctrl + / − / 0 | Zoom |

---

## Troubleshooting

- **A song doesn't play:** profile picture → **Connection and playback test**. It checks the server, sound and YouTube player and tells you what's wrong.
- **Some songs have no source:** playlist → ⋯ → **Match all missing sources**.
- **An import stopped working:** Spotify and YouTube change their pages from time to time. Exportify CSV, text lists and your own files always work.
- **Restore an older state of your library:** Settings → **Automatic backup** → choose a day → **Restore**.

---

## Privacy

- There are no accounts, no analytics and no telemetry. Nothing is ever sent to the developers of Sirtify.
- Sirtify only contacts the services below, and only for the features you use:

| Service | Used for |
|---|---|
| YouTube | playback through the official embedded player, search, matching songs to videos |
| LRCLIB | lyrics (loaded when shown, not stored) |
| Deezer (public API) | artist photos and missing covers |
| Apple (iTunes Search API, charts RSS) | charts and song catalog, only if you load or build one |
| Spotify | only when you import a Spotify link |

- Local editions listen only on `127.0.0.1`. The Ubuntu Server edition uses a protected Unix socket behind Tailscale Serve; neither mode exposes a Sirtify port to the LAN or internet.

---

## Building from source

You only need [Node.js](https://nodejs.org) 18 or newer (the finished app doesn't).

Run the command on the target operating system:

```bash
node tools/build-desktop.js --platform win --public --setup    # Windows x64
node tools/build-desktop.js --platform linux --public --setup  # AppImage + DEB, Linux x64
node tools/build-desktop.js --platform mac --public --setup    # DMG, macOS arm64
```

Leave out `--public` to include a personal catalog from `catalog/`, or leave out `--setup` to create only the unpacked application directory. Cross-platform packaging is deliberately rejected: each package is built and checked on its native GitHub Actions runner.

The first build downloads Electron, `@electron/packager` and `electron-builder` once into a folder outside the project. Code structure, API and options: **[DEVELOPMENT.md](DEVELOPMENT.md)**.

---

## Legal

- **Independent project.** Sirtify is not affiliated with, endorsed by or connected to Spotify, YouTube/Google, Apple, Deezer or LRCLIB. All product names, logos and trademarks belong to their respective owners and are used only to describe compatibility.
- **No music included, no downloads.** Sirtify contains no music and never downloads, records or converts audio from YouTube or any other service. YouTube videos play only through YouTube's official embedded player, with YouTube's own ads and terms; other audio comes from files you provide yourself.
- **Your responsibility.** You are responsible for using Sirtify in line with the terms of the services you use with it and with the laws of your country. Only add music files you have the right to use.
- **Third-party content.** Lyrics, cover art, artist photos and song information are provided by the services listed under [Privacy](#privacy) and remain the property of their rights holders. They are shown for personal use only.
- **Song catalog.** A catalog you build or load is for your personal use only and must not be redistributed.
- **No warranty.** Sirtify is provided "as is", without warranty of any kind. The authors are not liable for any damage or data loss arising from its use – the automatic backups exist for a reason, but keep your own copies of anything important.

## License

[MIT](LICENSE) © The Sirtify contributors – use, change and share the code freely.
