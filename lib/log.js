'use strict';
// Simple log in data/sirtify.log (trimmed at 1 MB). This makes it possible to look up later
// why e.g. a YouTube search returned nothing – even long after the window was closed.

const fs = require('fs');
const path = require('path');

const dir = () => path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
const file = () => path.join(dir(), 'sirtify.log');
const MAX = 1024 * 1024;

function log(level, msg) {
  const line = `${new Date().toISOString()} [${level}] ${String(msg).replace(/\s+/g, ' ').slice(0, 600)}\n`;
  try {
    fs.mkdirSync(dir(), { recursive: true });
    try { if (fs.statSync(file()).size > MAX) fs.writeFileSync(file(), fs.readFileSync(file(), 'utf8').slice(-MAX / 2)); } catch { /* no file yet */ }
    fs.appendFileSync(file(), line);
  } catch { /* logging must never break anything */ }
  if (level !== 'info') console.error(line.trim());
}

module.exports = { info: (m) => log('info', m), warn: (m) => log('warn', m), error: (m) => log('error', m), file };
