'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { EventEmitter, once } = require('node:events');
const { Writable } = require('node:stream');
const { closeServer } = require('./helpers/closeServer');

process.env.LOBBY240P_TEST_ARCHIVE_ROOT = path.resolve(__dirname, 'fixtures', 'archive');
const { server: appServer, HOST, pipeFile } = require('../system/server');
const ROOT = path.resolve(__dirname, '..');
let appBaseUrl;

test.before(async () => {
  await new Promise((resolve, reject) => {
    appServer.once('error', reject);
    appServer.listen(0, HOST, resolve);
  });
  appBaseUrl = `http://${HOST}:${appServer.address().port}`;
});

test.after(async () => {
  await closeServer(appServer);
});

test('static read-stream errors are owned locally and end with a 500 when possible', async () => {
  const req = new EventEmitter();
  class FakeResponse extends Writable {
    constructor() {
      super();
      this.headersSent = false;
      this.statusCode = null;
      this.destroyedByHandler = false;
    }
    _write(_chunk, _encoding, callback) { callback(); }
    writeHead(statusCode) {
      this.headersSent = true;
      this.statusCode = statusCode;
    }
    destroy(error) {
      this.destroyedByHandler = true;
      return super.destroy(error);
    }
  }
  const res = new FakeResponse();
  pipeFile(req, res, path.join(ROOT, 'definitely-not-present.phase1b'));
  await once(res, 'finish');
  assert.equal(res.statusCode, 500);
  assert.equal(res.writableEnded, true);
});

test('an aborted exists request is discarded and the server remains responsive', async () => {
  await new Promise((resolve) => {
    const target = new URL('/api/exists', appBaseUrl);
    const req = http.request({
      hostname: target.hostname,
      port: target.port,
      path: target.pathname,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    req.on('error', () => resolve());
    req.on('close', resolve);
    req.write('{"paths":["/games/demo/');
    req.destroy();
  });

  const response = await fetch(`${appBaseUrl}/api/systems`);
  assert.equal(response.status, 200);
  assert.equal(Array.isArray(await response.json()), true);
});

test('occupied port produces a clear nonzero startup failure', { timeout: 10000 }, async () => {
  const blocker = http.createServer((_req, res) => res.end('occupied'));
  await new Promise((resolve, reject) => {
    blocker.once('error', reject);
    blocker.listen(0, HOST, resolve);
  });
  const port = blocker.address().port;

  const child = spawn(process.execPath, ['system/server.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  // 'close', not 'exit': at 'exit' the child's output may not all be read
  // yet (Node's child_process documentation).
  const [exitCode] = await once(child, 'close');
  await new Promise((resolve) => blocker.close(resolve));

  assert.notEqual(exitCode, 0, `exit code; output: ${output}`);
  assert.match(output, /already in use|EADDRINUSE/i, `output: ${output}`);
  assert.doesNotMatch(output, /server running/i);
});

test('launch scripts delegate browser opening until the server listen callback', () => {
  const shell = fs.readFileSync(path.join(ROOT, 'start.sh'), 'utf8');
  const batch = fs.readFileSync(path.join(ROOT, 'start.bat'), 'utf8');
  const command = fs.readFileSync(path.join(ROOT, 'start.command'), 'utf8');
  const server = fs.readFileSync(path.join(ROOT, 'system', 'server.js'), 'utf8');

  assert.match(shell, /LOBBY240P_OPEN_BROWSER="\$\{LOBBY240P_OPEN_BROWSER:-1\}" exec node start\.js/);
  assert.match(shell, /command -v node/, 'a missing Node.js is explained');
  // macOS runs a double-clicked .command in Terminal (a .sh only opens in an editor).
  assert.match(command, /exec \.\/start\.sh/);
  // Windows has no such permission.
  for (const script of process.platform === 'win32' ? [] : ['start.sh', 'start.command']) {
    assert.ok(fs.statSync(path.join(ROOT, script)).mode & 0o111, `${script} is executable`);
  }
  assert.match(batch, /where node/);
  assert.match(batch, /set "LOBBY240P_OPEN_BROWSER=1"[\s\S]*node "%~dp0system\\start\.js"/);
  assert.match(batch, /cd \/d "%~dp0system" \|\| \(/, 'a missing system folder stops the script');
  assert.doesNotMatch(shell, /xdg-open|\bopen "\$URL"/);
  assert.doesNotMatch(batch, /start "" http/);
  assert.ok(server.indexOf('server.listen(PORT, HOST') < server.indexOf('openBrowser(url);'));
});
