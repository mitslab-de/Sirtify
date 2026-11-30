'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const PUBLIC_HOST = 'sirtify.test.ts.net';
const LOGIN = 'owner@example.com';

async function freePort() {
  return new Promise((resolve, reject) => {
    const socket = net.createServer();
    socket.once('error', reject);
    socket.listen(0, '127.0.0.1', () => {
      const port = socket.address().port;
      socket.close((e) => e ? reject(e) : resolve(port));
    });
  });
}

async function waitForServer(url, child) {
  for (let i = 0; i < 80; i++) {
    if (child.exitCode !== null) throw new Error(`server exited with ${child.exitCode}`);
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch { /* starting */ }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('server did not start');
}

async function request(port, pathname, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, path: pathname, method, headers }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.once('error', reject);
    req.end(body);
  });
}

test('server mode enforces host, Tailscale identity, HTTPS origin and security headers', async (t) => {
  const port = await freePort();
  const dataDir = fs.mkdtempSync(path.join(ROOT, '.test-data-'));
  const child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      DATA_DIR: dataDir,
      SIRTIFY_SERVER_MODE: '1',
      SIRTIFY_PUBLIC_HOST: PUBLIC_HOST,
      SIRTIFY_ALLOWED_USERS: LOGIN,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (x) => { output += x; });
  child.stderr.on('data', (x) => { output += x; });
  t.after(async () => {
    if (child.exitCode === null) {
      child.kill('SIGTERM');
      await new Promise((resolve) => child.once('exit', resolve));
    }
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  const url = `http://127.0.0.1:${port}`;
  await waitForServer(`${url}/api/ping`, child);

  let res = await request(port, '/', { headers: { host: 'attacker.invalid' } });
  assert.equal(res.status, 403);

  res = await request(port, '/api/state', { headers: { host: PUBLIC_HOST } });
  assert.equal(res.status, 401);

  const authHeaders = { host: PUBLIC_HOST, 'tailscale-user-login': LOGIN };
  res = await request(port, '/api/state', { headers: authHeaders });
  assert.equal(res.status, 200, output);
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assert.match(res.headers['content-security-policy'], /frame-ancestors 'none'/);
  assert.equal(res.headers['strict-transport-security'], 'max-age=31536000');

  const state = JSON.parse(res.body);
  const writeHeaders = { ...authHeaders, origin: `https://${PUBLIC_HOST}`, 'content-type': 'application/json' };
  res = await request(port, '/api/state', { method: 'PUT', headers: writeHeaders, body: JSON.stringify(state) });
  assert.equal(res.status, 200, output);
  res = await request(port, '/api/state', { method: 'PUT', headers: writeHeaders, body: JSON.stringify(state) });
  assert.equal(res.status, 409, 'a stale browser state must not overwrite a newer revision');

  res = await request(port, '/api/backups/run', { method: 'POST', headers: authHeaders });
  assert.equal(res.status, 403);

  res = await request(port, '/api/backups/run', {
    method: 'POST',
    headers: { ...authHeaders, origin: `http://${PUBLIC_HOST}` },
  });
  assert.equal(res.status, 403);

  res = await request(port, '/api/backups/run', {
    method: 'POST',
    headers: { ...authHeaders, origin: `https://${PUBLIC_HOST}` },
  });
  assert.equal(res.status, 200, output);
});

test('server mode refuses a non-loopback bind', async () => {
  const port = await freePort();
  const child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '0.0.0.0',
      SIRTIFY_SERVER_MODE: '1',
      SIRTIFY_PUBLIC_HOST: PUBLIC_HOST,
      SIRTIFY_ALLOWED_USERS: LOGIN,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (x) => { stderr += x; });
  const code = await new Promise((resolve) => child.once('exit', resolve));
  assert.equal(code, 1);
  assert.match(stderr, /must listen on localhost/);
});

