'use strict';
// Sirtify as a desktop program (Electron): its own window, no browser, no terminal.
// The server (server.js) runs as an invisible background process for this window only and ends with it.
// The interface is loaded from http://localhost:<port>, because YouTube only allows embedding from there.

const { app, BrowserWindow, Menu, shell, screen, session } = require('electron');
const { spawn } = require('child_process');
const { migrateOldInstall, migrateDataDir } = require('./migrate');
const platform = require('./platform');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const net = require('net');

// SIRTIFY_BASE / SIRTIFY_PORT: optional, for developers who want to run a second copy with separate data
const PORT = parseInt(process.env.SIRTIFY_PORT, 10) || 8787;
const LOCAL = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
const DEFAULT_BASE = platform.dataBase({ platform: process.platform, env: process.env, homedir: os.homedir(), appData: app.getPath('appData') });
// Keep the old Windows data migration; Linux and macOS use their native application-data folders.
const BASE = process.platform === 'win32' && !process.env.SIRTIFY_BASE
  ? migrateDataDir({ local: LOCAL, fs: { exists: fs.existsSync, rename: fs.renameSync, rm: (d) => fs.rmSync(d, { recursive: true, force: true }) } })
  : DEFAULT_BASE;
const DATA = path.join(BASE, 'data');
const SERVER_JS = path.join(app.getAppPath(), 'server.js');
const ICON = path.join(app.getAppPath(), platform.iconFile(process.platform));
const WINDOW_FILE = path.join(DATA, 'window.json');

// Separate folder for the window storage (volume and similar), kept apart from the music data
const PROFILE = path.join(BASE, 'desktop-profile');
try { fs.mkdirSync(PROFILE, { recursive: true }); } catch { /* Electron creates it otherwise */ }
app.setPath('userData', PROFILE);
// Fixed app ID (the same as in the setup, tools/build-desktop.js): window, Start menu entry and pinned
// taskbar icon reliably belong together (otherwise Windows sometimes shows two icons).
const APP_ID = 'io.github.thesirhub.sirtify';
if (process.platform === 'win32') app.setAppUserModelId(APP_ID);
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

let win = null;
let child = null;
let quitting = false;
let port = PORT;
let serverUp = false; // becomes true once the server has answered for the first time
let restarts = 0;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Language of the program window (splash screen, error page, right-click in text fields) – as chosen in the app.
// Without a setting: new library → English, library from before the language choice → German (same as the app).
let langCache = { at: 0, v: null };
function uiLang() {
  if (langCache.v && Date.now() - langCache.at < 5000) return langCache.v;
  let v = langCache.v || 'en';
  try {
    const d = JSON.parse(fs.readFileSync(path.join(DATA, 'db.json'), 'utf8').replace(/^\uFEFF/, ''));
    const l = d && d.settings && d.settings.lang;
    v = l === 'de' || l === 'en' ? l : (d && d.profile && d.profile.setup === false ? 'en' : 'de');
  } catch (e) { if (e.code === 'ENOENT') v = 'en'; } // no library yet = new user
  langCache = { at: Date.now(), v };
  return v;
}
const L = (en, de) => (uiLang() === 'de' ? de : en);

function httpReq(method, p, portNo = port, timeout = 1500) {
  return new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port: portNo, path: p, method, timeout }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('timeout', () => { req.destroy(); resolve(null); });
    req.on('error', () => resolve(null));
    req.end();
  });
}
async function pingOk(portNo) {
  const r = await httpReq('GET', '/api/ping', portNo);
  if (!r || r.status !== 200) return false;
  try { return ['sirtify', 'quackbeat'].includes(JSON.parse(r.body).app); } catch { return false; } // also a server of an older version
}

// ---------------------------------------------------------------- Start / stop the server

// If the port is taken by something else (not Sirtify), Sirtify uses the next free one; otherwise no window would appear.
function portFree(p) {
  return new Promise((resolve) => {
    const t = net.createServer();
    t.once('error', () => resolve(false));
    t.once('listening', () => t.close(() => resolve(true)));
    t.listen(p, '127.0.0.1');
  });
}

function spawnServer() {
  const env = { ...process.env, DATA_DIR: DATA, PORT: String(port), HOST: '127.0.0.1', ELECTRON_RUN_AS_NODE: '1', SIRTIFY_PARENT_PID: String(process.pid) };
  const c = spawn(process.execPath, [SERVER_JS], { env, stdio: 'ignore', windowsHide: true, cwd: path.dirname(SERVER_JS) });
  c.on('error', () => { if (child === c) child = null; });
  child = c;
  c.on('exit', () => {
    if (child === c) child = null;
    if (quitting || !serverUp) return; // during start-up, startServer() handles this
    // The server stopped while running: restart it quietly (the window reconnects by itself)
    if (restarts < 3) { restarts++; spawnServer(); } else app.quit();
  });
}

async function startServer() {
  // Is a Sirtify server still running on the port (e.g. left over)? Then shut it down cleanly.
  if (await pingOk(port)) {
    await httpReq('POST', '/api/shutdown');
    for (let i = 0; i < 20 && (await pingOk(port)); i++) await sleep(250);
  }
  if (!(await portFree(port))) {
    // Something else uses the port: take the next free one (the window storage belongs to the port and loads again there)
    let p = port + 1;
    while (p < port + 50 && !(await portFree(p))) p++;
    port = p;
  }
  fs.mkdirSync(DATA, { recursive: true });
  spawnServer();
  for (let i = 0; i < 80; i++) { // up to 20 s
    if (await pingOk(port)) { serverUp = true; return true; }
    if (!child) return false;
    await sleep(250);
  }
  return false;
}

async function stopServer() {
  if (!child) return;
  const c = child;
  await httpReq('POST', '/api/shutdown', port, 1500); // saves before exiting
  await new Promise((resolve) => {
    const t = setTimeout(() => { try { c.kill(); } catch { /* already gone */ } resolve(); }, 2500);
    c.once('exit', () => { clearTimeout(t); resolve(); });
  });
  child = null;
}

// ---------------------------------------------------------------- Window

function loadBounds() {
  try {
    const b = JSON.parse(fs.readFileSync(WINDOW_FILE, 'utf8'));
    if (!b || !(b.width >= 600) || !(b.height >= 400)) return null;
    if (typeof b.x === 'number' && typeof b.y === 'number') {
      const vis = screen.getAllDisplays().some((d) => b.x < d.bounds.x + d.bounds.width - 80 && b.x + b.width > d.bounds.x + 80 && b.y >= d.bounds.y - 10 && b.y < d.bounds.y + d.bounds.height - 80);
      if (!vis) { delete b.x; delete b.y; }
    }
    return b;
  } catch { return null; }
}
function saveBounds() {
  if (!win || win.isDestroyed()) return;
  try {
    const maximized = win.isMaximized();
    const b = (maximized || win.isFullScreen()) ? (win.__normal || win.getNormalBounds()) : win.getBounds();
    fs.writeFileSync(WINDOW_FILE, JSON.stringify({ ...b, maximized }));
  } catch { /* not critical */ }
}

function createWindow() {
  const saved = loadBounds() || {};
  win = new BrowserWindow({
    width: saved.width || 1280, height: saved.height || 820, x: saved.x, y: saved.y,
    minWidth: 900, minHeight: 560, // below this the layout (library | content | player) no longer fits
    title: 'Sirtify', icon: ICON, backgroundColor: '#000000', show: false, autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      autoplayPolicy: 'no-user-gesture-required', spellcheck: false,
    },
  });
  Menu.setApplicationMenu(null);
  if (saved.maximized) win.maximize();
  win.once('ready-to-show', () => { win.show(); });

  // Identify as a normal Chrome browser (YouTube player), without "Electron" or the app name in the user agent
  const ua = win.webContents.getUserAgent().replace(/\s?Electron\/\S+/, '').replace(/\s?sirtify\/\S+/i, '');
  win.webContents.setUserAgent(ua);

  win.on('resize', () => { if (!win.isMaximized() && !win.isFullScreen()) win.__normal = win.getBounds(); });
  win.on('move', () => { if (!win.isMaximized() && !win.isFullScreen()) win.__normal = win.getBounds(); });
  win.on('close', saveBounds);
  win.on('closed', () => { win = null; });

  // Keyboard: F11 full screen, F5 / Ctrl+R reload, Ctrl + / − / 0 zoom
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    const wc = win.webContents;
    const ctrl = input.control || input.meta;
    if (input.key === 'F11') { e.preventDefault(); win.setFullScreen(!win.isFullScreen()); }
    else if (input.key === 'F5' || (ctrl && !input.shift && input.key.toLowerCase() === 'r')) { e.preventDefault(); wc.reload(); }
    else if (ctrl && (input.key === '+' || input.key === '=')) { e.preventDefault(); wc.setZoomLevel(Math.min(wc.getZoomLevel() + 0.5, 3)); }
    else if (ctrl && (input.key === '-' || input.key === '_')) { e.preventDefault(); wc.setZoomLevel(Math.max(wc.getZoomLevel() - 0.5, -3)); }
    else if (ctrl && input.key === '0') { e.preventDefault(); wc.setZoomLevel(0); }
    else if (input.key === 'Escape' && win.isFullScreen()) { /* the page may use Esc itself */ }
  });

  // External links open in the default browser, never a second Sirtify window or a foreign page in the program window
  const own = (u) => { try { const x = new URL(u); return x.hostname === 'localhost' && Number(x.port) === port; } catch { return false; } };
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url) && !own(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!own(url)) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); } });
  win.webContents.on('page-title-updated', (e) => { e.preventDefault(); win.setTitle('Sirtify'); });

  // Right-click in text fields / on selected text: cut, copy, paste (Electron shows nothing by itself)
  win.webContents.on('context-menu', (e, p) => {
    if (!p.isEditable && !p.selectionText) return;
    const items = [];
    if (p.isEditable) {
      items.push({ label: L('Cut', 'Ausschneiden'), role: 'cut', enabled: p.editFlags.canCut });
      items.push({ label: L('Copy', 'Kopieren'), role: 'copy', enabled: p.editFlags.canCopy });
      items.push({ label: L('Paste', 'Einfügen'), role: 'paste', enabled: p.editFlags.canPaste });
      items.push({ type: 'separator' });
      items.push({ label: L('Select all', 'Alles auswählen'), role: 'selectAll', enabled: p.editFlags.canSelectAll });
    } else {
      items.push({ label: L('Copy', 'Kopieren'), role: 'copy' });
    }
    Menu.buildFromTemplate(items).popup({ window: win });
  });

  win.loadURL(splash());
}

// Splash screen until the server answers (black with green bars like the icon)
const splash = () => 'data:text/html;charset=utf-8,' + encodeURIComponent(`<!doctype html><meta charset="utf-8"><title>Sirtify</title>
<style>html,body{height:100%;margin:0;background:#000;display:grid;place-items:center;font:15px "Segoe UI",sans-serif;color:#aaa}
.b{display:flex;gap:7px;align-items:flex-end;height:54px;margin-bottom:22px;justify-content:center}.b i{width:9px;background:#1ed760;border-radius:3px 3px 0 0;transform-origin:50% 100%;height:54px;animation:e 1.1s ease-in-out infinite}
.b i:nth-child(2){animation-delay:-.3s}.b i:nth-child(3){animation-delay:-.6s}.b i:nth-child(4){animation-delay:-.9s}
@keyframes e{0%,100%{transform:scaleY(.25)}50%{transform:scaleY(1)}}h1{margin:0 0 6px;font-size:22px;color:#fff;text-align:center;font-weight:600}p{margin:0;text-align:center}</style>
<div><div class="b"><i></i><i></i><i></i><i></i></div><h1>Sirtify</h1><p>${L('starting …', 'startet …')}</p></div>`);

function showError(msg) {
  if (!win) return;
  const installer = platform.reinstallHint(process.platform).replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(`<body style="font:15px system-ui,sans-serif;background:#111;color:#eee;padding:48px"><h2 style="margin-top:0">${L('Sirtify could not start', 'Sirtify konnte nicht starten')}</h2><p>${msg}</p><p style="color:#999">${L(`Please reinstall Sirtify (${installer}).`, `Bitte Sirtify neu installieren (${installer}).`)}</p></body>`));
}

// Clean up an older installation (program folder %LOCALAPPDATA%\Sirtify): point shortcuts to the new program
// and delete the old program folder (desktop/migrate.js). Only in the built program; runs with their own SIRTIFY_BASE
// leave the real installation alone.
function migrateFromOldVersion() {
  if (!app.isPackaged || process.platform !== 'win32' || process.env.SIRTIFY_BASE) return;
  const roaming = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  try {
    const r = migrateOldInstall({
      oldDir: path.join(LOCAL, 'Sirtify'),
      exe: process.execPath,
      appId: APP_ID,
      linkDirs: [
        path.join(roaming, 'Microsoft', 'Internet Explorer', 'Quick Launch', 'User Pinned', 'TaskBar'),
        app.getPath('desktop'),
        path.join(roaming, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
      ],
      fs: { exists: fs.existsSync, list: fs.readdirSync, rm: (d) => fs.rmSync(d, { recursive: true, force: true, maxRetries: 2 }) },
      readLink: (p) => shell.readShortcutLink(p),
      writeLink: (p, details) => shell.writeShortcutLink(p, 'update', details),
    });
    if (r.relinked.length || r.removed) console.log('[Sirtify] old installation moved over:', JSON.stringify(r));
  } catch (e) { console.error('[Sirtify] moving the old installation failed:', e && e.message); }
}

// ---------------------------------------------------------------- Start-up

if (!app.requestSingleInstanceLock()) {
  app.quit(); // Sirtify is already running – the existing window comes to the front (see second-instance)
} else {
  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
  });

  app.whenReady().then(async () => {
    // Only allow what is needed: clipboard (import) and full screen; camera, location, notifications etc. stay off
    const allowed = new Set(['clipboard-read', 'clipboard-sanitized-write', 'fullscreen']);
    session.defaultSession.setPermissionRequestHandler((wc, permission, cb) => cb(allowed.has(permission)));
    session.defaultSession.setPermissionCheckHandler((wc, permission) => allowed.has(permission));
    createWindow(); // visible right away with the splash screen
    const ok = await startServer();
    if (!ok) { await stopServer(); showError(L('The internal music server did not respond.', 'Der interne Musik-Server hat nicht geantwortet.')); return; }
    if (win) win.loadURL(`http://localhost:${port}/`);
    setTimeout(migrateFromOldVersion, 4000);
  });

  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', (e) => {
    if (quitting) return;
    quitting = true;
    e.preventDefault();
    // wait briefly so the window can still send its last listening-history entry, then stop the server
    sleep(500).then(stopServer).finally(() => app.exit(0));
  });
}
