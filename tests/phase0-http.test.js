'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { closeServer } = require('./helpers/closeServer');

const FIXTURE_ARCHIVE = path.resolve(__dirname, 'fixtures', 'archive');
process.env.LOBBY240P_TEST_ARCHIVE_ROOT = FIXTURE_ARCHIVE;

const {
  server,
  HOST,
  MAX_EXISTS_BODY_BYTES,
  MAX_EXISTS_PATHS,
} = require('../system/server');

let baseUrl;

test.before(async () => {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, HOST, resolve);
  });
  baseUrl = `http://${HOST}:${server.address().port}`;
});

test.after(async () => {
  await closeServer(server);
});

async function request(urlPath, options = {}) {
  return fetch(baseUrl + urlPath, { redirect: 'manual', ...options });
}

test('static serving exposes required assets but not repository files or dotfiles', async () => {
  const allowed = [
    '/system/index.html',
    '/system/css/es.css',
    '/system/js/appState.js',
    '/system/js/input.js',
    '/system/js/gameIdentity.js',
    '/system/js/gamepadNavigation.js',
    '/system/js/libraryDiscovery.js',
    '/system/img/splash.PNG',
    '/games/roms/gamelist-good/gamelist.xml',
    '/games/roms/gamelist-good/media/images/Normal%20Game.png',
    '/games/roms/gamelist-good/media/videos/Normal%20Game.mp4',
    '/games/roms/gamelist-good/roms/Normal%20Game.nes',
    '/games/bios/readme.txt',
  ];
  for (const urlPath of allowed) {
    const response = await request(urlPath);
    assert.equal(response.status, 200, urlPath);
  }

  const blocked = [
    '/.git/config',
    '/.gitignore',
    '/README.md',
    '/PROJECT-DEVELOPMENT.md',
    '/LOBBY240P-AUDIT.md',
    '/LICENSE',
    '/system/.DS_Store',
  ];
  for (const urlPath of blocked) {
    const response = await request(urlPath);
    assert.equal(response.status, 404, urlPath);
  }

  const index = await request('/system/index.html');
  assert.equal(index.headers.get('cross-origin-opener-policy'), 'same-origin');
  assert.equal(index.headers.get('cross-origin-embedder-policy'), 'require-corp');
});

test('HTTP methods are enforced with Allow headers and HEAD has no body', async () => {
  const methodCases = [
    ['/system/index.html', 'DELETE', 405, 'GET, HEAD'],
    ['/api/systems', 'POST', 405, 'GET'],
    ['/api/exists', 'GET', 405, 'POST'],
    ['/api/scan-folder?system=nes', 'POST', 405, 'GET'],
  ];
  for (const [urlPath, method, status, allow] of methodCases) {
    const response = await request(urlPath, { method });
    assert.equal(response.status, status, `${method} ${urlPath}`);
    assert.equal(response.headers.get('allow'), allow);
  }

  const head = await request('/system/index.html', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal((await head.arrayBuffer()).byteLength, 0);
});

test('HEAD of a library file says when a cloud folder has not downloaded it', async (t) => {
  const url = '/games/roms/gamelist-good/media/videos/Normal%20Game.mp4';
  const head = () => request(url, { method: 'HEAD' });
  assert.equal((await head()).headers.get('x-not-downloaded'), null);
  // Such a file has a size and no blocks.
  const stat = fs.stat;
  t.mock.method(fs, 'stat', (file, callback) => stat(file, (error, stats) => {
    if (stats) Object.assign(stats, { blocks: 0, size: 2000000 });
    callback(error, stats);
  }));
  assert.equal((await head()).headers.get('x-not-downloaded'), '1');
});

test('scan-folder rejects dot escapes and accepts a normal system', async () => {
  for (const systemId of ['.', '..', '%2e', '%2e%2e']) {
    const response = await request(`/api/scan-folder?system=${systemId}`);
    assert.equal(response.status, 400, systemId);
  }

  const valid = await request('/api/scan-folder?system=scan-cart');
  assert.equal(valid.status, 200);
  const payload = await valid.json();
  assert.equal(Array.isArray(payload.games), true);
});

test('/api/exists validates JSON shape, count, item types, and body size', async () => {
  const post = (body) => request('/api/exists', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  });

  const normal = await post(JSON.stringify({
    paths: [
      '/games/demo/demogame.zip',
      '/games/roms/gamelist-good/roms/Missing Game.nes',
      "/games/roms/gamelist-good/roms/Odd 100% + 日本 O'Brien [v1] & More.NES",
    ],
  }));
  assert.equal(normal.status, 200);
  assert.deepEqual(await normal.json(), {
    '/games/demo/demogame.zip': false,
    '/games/roms/gamelist-good/roms/Missing Game.nes': false,
    "/games/roms/gamelist-good/roms/Odd 100% + 日本 O'Brien [v1] & More.NES": true,
  });

  assert.equal((await post(JSON.stringify({ paths: Array(300).fill('/games/missing.zip') }))).status, 200);
  assert.equal((await post('{bad json')).status, 400);
  assert.equal((await post(JSON.stringify({}))).status, 400);
  assert.equal((await post(JSON.stringify({ paths: 'not-an-array' }))).status, 400);
  assert.equal((await post(JSON.stringify({ paths: ['/valid', 42] }))).status, 400);
  assert.equal((await post(JSON.stringify({ paths: Array(MAX_EXISTS_PATHS + 1).fill('/x') }))).status, 413);

  // An oversized body is refused from its declared length, before it is
  // read, and the connection is closed. Sending the whole body with fetch
  // raced that close (ECONNRESET or EPIPE about half the time), so only the
  // header and one byte are sent here.
  const status = await new Promise((resolve, reject) => {
    const req = http.request(`${baseUrl}/api/exists`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': MAX_EXISTS_BODY_BYTES + 1 },
    }, (res) => {
      res.resume();
      resolve(res.statusCode);
    });
    req.on('error', reject);
    req.write('{');
  });
  assert.equal(status, 413);
});

test('single HTTP ranges return exact headers and byte counts', async () => {
  const mediaPath = path.join(
    FIXTURE_ARCHIVE,
    'games', 'roms', 'gamelist-good', 'media', 'videos', 'Normal Game.mp4',
  );
  const fileSize = fs.statSync(mediaPath).size;
  const mediaUrl = '/games/roms/gamelist-good/media/videos/Normal%20Game.mp4';

  const cases = [
    ['bytes=0-99', 0, 99],
    ['bytes=100-', 100, fileSize - 1],
    ['bytes=-100', fileSize - 100, fileSize - 1],
    ['bytes=0-999999999', 0, fileSize - 1],
  ];
  for (const [range, start, end] of cases) {
    const response = await request(mediaUrl, { headers: { Range: range } });
    const expectedLength = end - start + 1;
    assert.equal(response.status, 206, range);
    assert.equal(response.headers.get('content-range'), `bytes ${start}-${end}/${fileSize}`);
    assert.equal(Number(response.headers.get('content-length')), expectedLength);
    assert.equal((await response.arrayBuffer()).byteLength, expectedLength);
  }

  const invalid = [
    `bytes=${fileSize}-`,
    'bytes=100-99',
    'bytes=wat',
    'bytes=0-1,4-5',
  ];
  for (const range of invalid) {
    const response = await request(mediaUrl, { headers: { Range: range } });
    assert.equal(response.status, 416, range);
    assert.equal(response.headers.get('content-range'), `bytes */${fileSize}`);
    assert.equal(Number(response.headers.get('content-length')), 0);
    assert.equal((await response.arrayBuffer()).byteLength, 0);
  }
});
