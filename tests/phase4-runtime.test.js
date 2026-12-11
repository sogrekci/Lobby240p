'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TEMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'lobby240p-phase4-runtime-'));
const ARCHIVE = path.join(TEMP_ROOT, 'archive');
const OUTSIDE = path.join(TEMP_ROOT, 'outside');
fs.mkdirSync(path.join(ARCHIVE, 'games', 'roms'), { recursive: true });
fs.mkdirSync(OUTSIDE, { recursive: true });
process.env.LOBBY240P_TEST_ARCHIVE_ROOT = ARCHIVE;

const { server, HOST, RUNTIME_DIR } = require('../system/server');

const VERSION_DIR = path.join(ARCHIVE, 'runtime', 'emulatorjs', '4.2.3');
fs.mkdirSync(path.join(VERSION_DIR, 'cores'), { recursive: true });
fs.writeFileSync(path.join(VERSION_DIR, 'loader.js'), '/* loader */');
fs.writeFileSync(path.join(VERSION_DIR, 'cores', 'fceumm-wasm.data'), Buffer.alloc(1000, 7));
fs.writeFileSync(path.join(VERSION_DIR, 'compression.wasm'), 'wasm');
fs.mkdirSync(path.join(ARCHIVE, 'runtime', 'emulatorjs', '.install-4.2.2'), { recursive: true });
fs.writeFileSync(path.join(ARCHIVE, 'runtime', 'emulatorjs', '.install-4.2.2', 'loader.js'), 'partial');
fs.mkdirSync(path.join(ARCHIVE, 'settings'), { recursive: true });
fs.writeFileSync(path.join(ARCHIVE, 'settings', 'lobby240p.conf'), 'secret=1');
fs.writeFileSync(path.join(OUTSIDE, 'outside.js'), 'OUTSIDE');

let baseUrl;
test.before(async () => {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, HOST, resolve);
  });
  baseUrl = `http://${HOST}:${server.address().port}`;
});

test.after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  fs.rmSync(TEMP_ROOT, { recursive: true, force: true });
});

const get = (urlPath, options = {}) => fetch(baseUrl + urlPath, { redirect: 'manual', ...options });

test('the runtime area lives beside games/ in the data archive root', () => {
  assert.equal(RUNTIME_DIR, path.join(ARCHIVE, 'runtime'));
});

test('runtime files are served read-only with the right types, HEAD and ranges', async () => {
  const loader = await get('/runtime/emulatorjs/4.2.3/loader.js');
  assert.equal(loader.status, 200);
  assert.match(loader.headers.get('content-type'), /application\/javascript/);
  assert.equal(await loader.text(), '/* loader */');

  assert.equal((await get('/runtime/emulatorjs/4.2.3/compression.wasm')).headers.get('content-type'), 'application/wasm');

  const head = await get('/runtime/emulatorjs/4.2.3/cores/fceumm-wasm.data', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('content-length'), '1000');

  const range = await get('/runtime/emulatorjs/4.2.3/cores/fceumm-wasm.data', { headers: { Range: 'bytes=0-9' } });
  assert.equal(range.status, 206);
  assert.equal((await range.arrayBuffer()).byteLength, 10);

  for (const method of ['POST', 'PUT', 'DELETE']) {
    assert.equal((await get('/runtime/emulatorjs/4.2.3/loader.js', { method })).status, 405, method);
  }
});

test('hidden install folders, other data areas and traversal are not served', async () => {
  for (const urlPath of [
    '/runtime/emulatorjs/.install-4.2.2/loader.js',
    '/runtime/../settings/lobby240p.conf',
    '/runtime/%2e%2e/settings/lobby240p.conf',
    '/settings/lobby240p.conf',
    '/runtime/emulatorjs/4.2.3/missing.js',
    '/runtime/',
  ]) {
    const response = await get(urlPath);
    assert.equal(response.status, 404, urlPath);
    assert.doesNotMatch(await response.text(), /secret=1|partial/);
  }
});

test('a symlink inside runtime/ is not followed', async (t) => {
  try {
    fs.symlinkSync(path.join(OUTSIDE, 'outside.js'), path.join(VERSION_DIR, 'linked.js'), 'file');
  } catch (error) {
    if (['EPERM', 'EACCES', 'ENOSYS'].includes(error.code)) return t.skip('symlinks unavailable');
    throw error;
  }
  const response = await get('/runtime/emulatorjs/4.2.3/linked.js');
  assert.equal(response.status, 404);
  assert.doesNotMatch(await response.text(), /OUTSIDE/);
});

test('the offline player is served with a CSP that keeps requests on this machine', async () => {
  const { OFFLINE_PLAYER_CSP } = require('../system/server');
  const offline = await get('/system/player.html?rom=x&runtime=local&ejs=4.2.3');
  assert.equal(offline.status, 200);
  assert.equal(offline.headers.get('content-security-policy'), OFFLINE_PLAYER_CSP);
  assert.equal(offline.headers.get('cross-origin-embedder-policy'), 'require-corp');
  assert.doesNotMatch(OFFLINE_PLAYER_CSP, /https?:|\*/);
  assert.match(OFFLINE_PLAYER_CSP, /connect-src 'self' blob: data:/);

  // Other player pages only refuse frames from other sites (code review
  // 2026-12-11); the launcher refuses every frame.
  for (const urlPath of [
    '/system/player.html?rom=x&runtime=local&fallback=1',
    '/system/player.html?rom=x&runtime=cdn',
    '/system/player.html',
  ]) {
    const response = await get(urlPath);
    assert.equal(response.headers.get('content-security-policy'), "frame-ancestors 'self'", urlPath);
  }
  assert.match(OFFLINE_PLAYER_CSP, /frame-ancestors 'self'/);
  const launcher = await get('/system/index.html?runtime=local');
  assert.equal(launcher.headers.get('content-security-policy'), "frame-ancestors 'none'");
  assert.equal(launcher.headers.get('x-frame-options'), 'DENY');
});

test('the runtime helper builds only versioned 4.x URLs', () => {
  const runtime = require('../system/js/emulatorjsRuntime');
  assert.equal(runtime.cdnDataUrl('4.2.3'), 'https://cdn.emulatorjs.org/4.2.3/data/');
  assert.equal(runtime.localDataUrl('4.3.0-pre'), '/runtime/emulatorjs/4.3.0-pre/');
  for (const bad of ['stable', 'latest', '3.1.5', '4.2', '4.2.3/../x', '', null]) {
    assert.equal(runtime.isValidVersion(bad), false, String(bad));
    assert.throws(() => runtime.cdnDataUrl(bad));
  }
});

test('GET /api/runtime reports the reference, downloadable versions, installs and core tables', async () => {
  const response = await get('/api/runtime');
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.reference, '4.2.3');
  const downloadable = body.downloadable.map((entry) => entry.version);
  assert.ok(downloadable.includes('4.2.3'));
  for (const entry of body.downloadable) {
    assert.ok(entry.totalBytes > 100 * 1024 * 1024, entry.version);
    assert.deepEqual(body.coreTables[entry.version].nes.slice(0, 1), ['fceumm'], entry.version);
    assert.deepEqual(body.coreTables[entry.version].psp, ['ppsspp'], entry.version);
  }

  // The fixture folder holds a fake 4.2.3 with a stub loader: it is listed
  // but cannot match the real manifest.
  const installed = body.installed.find((entry) => entry.version === '4.2.3');
  assert.equal(installed.label, 'incomplete');
  assert.ok(installed.issues.some((issue) => issue.startsWith('loader.js: wrong')));
  assert.equal((await get('/api/runtime', { method: 'POST' })).status, 405);
});

test('the install API validates requests without starting a download', async () => {
  const status = await (await get('/api/runtime/install')).json();
  assert.deepEqual(status, { job: null });

  const post = (body) => get('/api/runtime/install', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  assert.equal((await post({ version: '4.2.9', scope: 'all' })).status, 404);
  assert.equal((await post({ version: 'stable', scope: 'all' })).status, 400);
  assert.equal((await post({ version: '4.2.3', scope: 'some' })).status, 400);
  assert.equal((await post({ version: '4.2.3', scope: 'mine', systems: 'nes' })).status, 400);
  assert.equal((await post([])).status, 400);
  assert.equal((await get('/api/runtime/install', { method: 'PUT' })).status, 405);

  const cancel = await (await get('/api/runtime/install', { method: 'DELETE' })).json();
  assert.equal(cancel.cancelled, false);

  const runtime = await (await get('/api/runtime')).json();
  const reference = runtime.downloadable.find((entry) => entry.version === '4.2.3');
  assert.ok(reference.sharedBytes > 0);
  assert.ok(reference.coreBytes.fceumm > 0);
  assert.equal(reference.sharedBytes + Object.values(reference.coreBytes).reduce((a, b) => a + b, 0), reference.totalBytes);
});

test('the console frame pack is gone: /api/frames does not exist', async () => {
  assert.equal((await get('/api/frames')).status, 404);
});

test('CHECK FOR NEW VERSIONS: POST asks GitHub, keeps the answer in runtime/ and GET /api/runtime reports it', async (t) => {
  const before = await (await get('/api/runtime')).json();
  assert.deepEqual(before.releases, { checkedAt: null, versions: [] });

  // GitHub is replaced for this test; requests to the test server pass through.
  const realFetch = globalThis.fetch;
  const asked = [];
  let answer = () => new Response(JSON.stringify([
    { tag_name: 'v4.3.0-pre', prerelease: true, draft: false, published_at: '2026-05-17T10:00:00Z' },
    { tag_name: 'v4.2.4', prerelease: false, draft: false, published_at: '2026-11-01T10:00:00Z' },
    { tag_name: 'v4.2.3', prerelease: false, draft: false, published_at: '2025-07-05T10:00:00Z' },
  ]), { status: 200 });
  globalThis.fetch = async (url, options) => {
    if (String(url).startsWith('https://api.github.com/')) {
      asked.push({ url: String(url), headers: options.headers });
      return answer();
    }
    return realFetch(url, options);
  };
  t.after(() => { globalThis.fetch = realFetch; });

  const response = await get('/api/runtime/releases', { method: 'POST' });
  assert.equal(response.status, 200);
  const { releases } = await response.json();
  assert.deepEqual(releases.versions, [{ version: '4.2.4', publishedAt: '2026-11-01T10:00:00Z' }]);
  assert.match(releases.checkedAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(asked.length, 1);
  assert.equal(asked[0].url, 'https://api.github.com/repos/EmulatorJS/EmulatorJS/releases?per_page=30');
  assert.equal(asked[0].headers['User-Agent'], 'Lobby240p');
  assert.ok(fs.existsSync(path.join(ARCHIVE, 'runtime', 'emulatorjs-releases.json')));

  assert.deepEqual((await (await get('/api/runtime')).json()).releases, releases);
  assert.deepEqual((await (await get('/api/runtime/releases')).json()).releases, releases);

  // A failed check answers 502 with the reason and keeps the last answer.
  answer = () => new Response('rate limited', { status: 403 });
  const failed = await get('/api/runtime/releases', { method: 'POST' });
  assert.equal(failed.status, 502);
  const failure = await failed.json();
  assert.equal(failure.error, 'GitHub answered HTTP 403');
  assert.deepEqual(failure.releases, releases);
  assert.equal((await get('/api/runtime/releases', { method: 'PUT' })).status, 405);
});
