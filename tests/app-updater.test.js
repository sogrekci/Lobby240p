'use strict';

// One-click updates (1.1): CHECK FOR UPDATES and UPDATE NOW against a
// pretended GitHub (real HTTP on 127.0.0.1) and packages signed with a key
// made here.

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');

const { createAppUpdater, parseRelease, isGitHubFileServer } = require('../system/appUpdater');
const { createDataStore } = require('../system/dataStore');
const { signRelease } = require('../system/releaseSignature');
const { createStoredZip } = require('../system/zipWriter');
const versions = require('../system/versions');

const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
const publicKeys = [publicKey.export({ format: 'der', type: 'spki' }).toString('base64')];
const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');
const changelog = (version) => `# Changelog\n\n## [${version}] - 2027-03-05\n\n### Added\n\n- **New:** x.\n`;

const cleanups = [];
test.after(async () => { for (const cleanup of cleanups) await cleanup(); });

function packageOf(version, extra = {}) {
  const files = {
    'CHANGELOG.md': changelog(version),
    'README.md': 'read me',
    'start.sh': 'exit 1',
    'system/start.js': '',
    'system/server.js': `// ${version}`,
    'system/index.html': '<!doctype html>',
    'guide/README.md': 'guide',
    'games/roms/readme.txt': 'x',
    'settings/README.md': 'x',
    'saves/README.md': 'x',
    'runtime/README.md': 'x',
    ...extra,
  };
  return createStoredZip(Object.entries(files).map(([name, text]) => ({ name: `Lobby240p-${version}/${name}`, data: Buffer.from(text) })));
}

// The release server: /latest, and the files behind a redirect to another
// origin, as GitHub has them.
async function github({ version = '1.2.0', zip = packageOf(version), signature = signRelease(privateKey, version, sha256(zip)), release = {} } = {}) {
  const hub = {
    requests: [],
    zip,
    signature,
    latest: {
      tag_name: `v${version}`,
      draft: false,
      prerelease: false,
      published_at: '2027-03-05T10:00:00Z',
      body: 'text that is never shown',
      assets: [
        { name: `Lobby240p-${version}.zip`, size: zip.length, state: 'uploaded', browser_download_url: 'http://127.0.0.1:1/evil' },
        { name: `Lobby240p-${version}.zip.sig`, size: 89, state: 'uploaded' },
      ],
      ...release,
    },
    onZip: null,
  };
  const listen = async (handler) => {
    const server = http.createServer((req, res) => { hub.requests.push(req.url); handler(req, res); });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    cleanups.push(() => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }));
    return `http://127.0.0.1:${server.address().port}`;
  };
  hub.files = await listen((req, res) => {
    if (req.url.endsWith('.sig')) return res.end(`${hub.signature}\n`);
    if (hub.onZip) return hub.onZip(req, res);
    return res.end(hub.zip);
  });
  hub.url = await listen((req, res) => {
    if (req.url === '/latest') return hub.status ? res.writeHead(hub.status).end() : res.end(JSON.stringify(hub.latest));
    res.writeHead(302, { Location: hub.files + req.url });
    return res.end();
  });
  return hub;
}

function updater(hub, { own = '1.1.0', git = false, ...options } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lobby240p-update-')));
  cleanups.push(() => fs.rmSync(root, { recursive: true, force: true }));
  if (own) fs.writeFileSync(path.join(root, 'CHANGELOG.md'), changelog(own));
  fs.writeFileSync(path.join(root, 'start.sh'), 'mine');
  const app = createAppUpdater({
    dataStore: createDataStore(root),
    root,
    about: () => ({ version: own, git }),
    publicKeys,
    releaseUrl: `${hub.url}/latest`,
    downloadUrl: `${hub.url}/download`,
    mayFollow: (url) => url.origin === hub.files,
    ...options,
  });
  const at = (...names) => path.join(root, 'runtime', ...names);
  return { app, root, at };
}

async function installed(app, version = '1.2.0') {
  await app.check();
  app.install(version);
  await app.whenIdle();
  return app.status();
}

// Nothing of a refused update may be left to start.
function assertNothingInstalled({ root, at }) {
  assert.equal(versions.chosenVersion(root), null);
  assert.equal(fs.existsSync(at('lobby240p', '1.2.0')), false);
  assert.equal(fs.existsSync(at('lobby240p-downloads')), false);
}

test('CHECK FOR UPDATES tells the latest release, and goes online only when asked', async () => {
  const hub = await github();
  const { app } = updater(hub);
  const { processId, ...status } = app.status();
  assert.match(processId, /^[0-9a-f]{16}$/);
  assert.deepEqual(status, { version: '1.1.0', git: false, latest: null, ready: null, earlier: null, failed: null, canRestart: false, job: null });
  assert.equal(hub.requests.length, 0);
  const { latest } = await app.check();
  assert.deepEqual(latest, { version: '1.2.0', date: '2027-03-05', size: hub.zip.length, oneClick: true, newer: true });
  assert.deepEqual(hub.requests, ['/latest']);

  assert.equal((await updater(hub, { own: '1.2.0' }).app.check()).latest.newer, false);
  assert.equal((await updater(hub, { own: '1.10.0' }).app.check()).latest.newer, false);
});

test('a check that fails says why and keeps the last answer', async () => {
  const hub = await github();
  const { app } = updater(hub);
  await app.check();
  hub.status = 403;
  await assert.rejects(app.check(), { code: 'check-failed', message: 'GitHub answered HTTP 403' });
  assert.equal(app.status().latest.version, '1.2.0');
  hub.status = 0;
  for (const broken of [{ tag_name: '../../x' }, { tag_name: 'v1.3.0-beta' }, { prerelease: true }, { draft: true }, { tag_name: undefined }]) {
    hub.latest = { ...hub.latest, tag_name: 'v1.3.0', prerelease: false, draft: false, ...broken };
    await assert.rejects(app.check(), { message: 'unexpected answer from GitHub' }, JSON.stringify(broken));
  }
  const offline = updater(hub, { fetchImpl: async () => { throw new TypeError('fetch failed'); } });
  await assert.rejects(offline.app.check(), { message: 'could not reach GitHub' });
});

test('a git clone is not updated here', async () => {
  const hub = await github();
  const { app } = updater(hub, { git: true });
  await assert.rejects(app.check(), { code: 'git-clone' });
  assert.throws(() => app.install('1.2.0'), { code: 'git-clone' });
  assert.equal(hub.requests.length, 0);
});

test('UPDATE NOW downloads, verifies and unpacks the release, and chooses it', async () => {
  const hub = await github();
  const { app, root, at } = updater(hub);
  const status = await installed(app);
  assert.equal(status.job.status, 'done');
  assert.equal(status.job.error, null);
  assert.equal(status.job.doneBytes, hub.zip.length);
  assert.equal(status.ready, '1.2.0');
  assert.equal(versions.chosenVersion(root), '1.2.0');
  assert.equal(fs.readFileSync(at('lobby240p', '1.2.0', 'system', 'server.js'), 'utf8'), '// 1.2.0');
  assert.equal(JSON.parse(fs.readFileSync(at('lobby240p', '1.2.0', 'installed.json'), 'utf8')).sha256, sha256(hub.zip));

  // Data folders and start scripts are the unpacked folder's own.
  assert.deepEqual(fs.readdirSync(at('lobby240p', '1.2.0')).sort(), ['CHANGELOG.md', 'README.md', 'guide', 'installed.json', 'system']);
  assert.equal(fs.readFileSync(path.join(root, 'start.sh'), 'utf8'), 'mine');
  assert.equal(fs.existsSync(at('lobby240p-downloads')), false);
  // The addresses are made here: the one in GitHub's answer is not used.
  assert.deepEqual(hub.requests, ['/latest',
    '/download/v1.2.0/Lobby240p-1.2.0.zip.sig', '/download/v1.2.0/Lobby240p-1.2.0.zip.sig',
    '/download/v1.2.0/Lobby240p-1.2.0.zip', '/download/v1.2.0/Lobby240p-1.2.0.zip']);
});

test('a package that is not signed for this version is never unpacked', async () => {
  const other = crypto.generateKeyPairSync('ed25519').privateKey;
  const zip = packageOf('1.2.0');
  const old = packageOf('1.0.9');
  for (const [name, options] of Object.entries({
    'no signature': { zip, signature: '' },
    'another key': { zip, signature: signRelease(other, '1.2.0', sha256(zip)) },
    'an older release offered as a newer one': { zip: old, signature: signRelease(privateKey, '1.0.9', sha256(old)) },
    'a changed file': { zip: Buffer.concat([zip.subarray(0, 60), Buffer.from('!'), zip.subarray(61)]), signature: signRelease(privateKey, '1.2.0', sha256(zip)) },
  })) {
    const place = updater(await github(options));
    const { job, ready } = await installed(place.app);
    assert.equal(job.status, 'failed', name);
    assert.match(job.error, /signature is not valid/, name);
    assert.equal(ready, null, name);
    assertNothingInstalled(place);
  }
});

test('a signed ZIP that is not the version\'s package is refused too', async () => {
  for (const [zip, reason] of [
    [packageOf('1.2.0', { 'CHANGELOG.md': changelog('1.1.5') }), /names version 1\.1\.5/],
    [packageOf('1.3.0'), /is not in Lobby240p-1\.2\.0\//],
    [packageOf('1.2.0', { '../../../evil.js': 'x' }), /could not be unpacked/],
    [packageOf('1.2.0', { 'system/.hidden/x.js': 'x' }), /could not be unpacked/],
  ]) {
    const place = updater(await github({ zip }));
    const { job } = await installed(place.app);
    assert.equal(job.status, 'failed');
    assert.match(job.error, reason);
    assertNothingInstalled(place);
    assert.equal(fs.existsSync(path.join(place.root, 'evil.js')), false);
  }
});

test('only the release the last check found, with both its files, can be installed', async () => {
  const hub = await github();
  const { app } = updater(hub);
  assert.throws(() => app.install('1.2.0'), { code: 'not-found' }, 'not checked yet');
  await app.check();
  assert.throws(() => app.install('1.3.0'), { code: 'not-found' });
  hub.latest.assets.pop();
  assert.equal((await app.check()).latest.oneClick, false, 'no signature there');
  assert.throws(() => app.install('1.2.0'), /no signed package/);
  const current = updater(await github({ version: '1.1.0' }));
  await current.app.check();
  assert.throws(() => current.app.install('1.1.0'), { code: 'not-found' }, 'not newer');
});

test('a download can be cancelled, and one that stands still or breaks off ends', async () => {
  const hub = await github();
  const half = (req, res) => { res.writeHead(200); res.write(hub.zip.subarray(0, 100)); };
  hub.onZip = half;
  const place = updater(hub);
  await place.app.check();
  place.app.install('1.2.0');
  while (place.app.status().job.doneBytes === 0) await new Promise((resolve) => { setTimeout(resolve, 5); });
  assert.equal(place.app.status().job.status, 'downloading');
  assert.throws(() => place.app.install('1.2.0'), { code: 'busy' });
  place.app.cancel();
  await place.app.whenIdle();
  assert.equal(place.app.status().job.status, 'cancelled');
  assertNothingInstalled(place);

  const stalled = updater(hub, { stallTimeoutMs: 100 });
  assert.equal((await installed(stalled.app)).job.error, 'the download stood still');
  assertNothingInstalled(stalled);

  // More than GitHub said: given up before it is all read.
  hub.onZip = (req, res) => res.end(Buffer.concat([hub.zip, Buffer.alloc(10)]));
  assert.equal((await installed(place.app)).job.status, 'failed');
  assertNothingInstalled(place);

  // And again, whole.
  hub.onZip = null;
  assert.equal((await installed(place.app)).job.status, 'done');
});

test('a release\'s files come from GitHub\'s own servers only', async () => {
  for (const [url, allowed] of [
    ['https://release-assets.githubusercontent.com/x?sig=1', true],
    ['https://objects.githubusercontent.com/x', true],
    ['http://objects.githubusercontent.com/x', false],
    ['https://objects.githubusercontent.com:8443/x', false],
    ['https://githubusercontent.com.example.org/x', false],
    ['https://evilgithubusercontent.com/x', false],
    ['http://127.0.0.1:8080/x', false],
  ]) assert.equal(isGitHubFileServer(new URL(url)), allowed, url);

  const hub = await github();
  const place = updater(hub, { mayFollow: undefined });
  assert.equal((await installed(place.app)).job.status, 'failed', 'the redirect to another origin is not followed');
  assert.equal(hub.requests.length, 2, 'the check and the first answer');
  assertNothingInstalled(place);
});

test('the size in GitHub\'s answer is believed only within reason', () => {
  const release = (size) => ({
    tag_name: 'v1.2.0', draft: false, prerelease: false, published_at: 'x',
    assets: [{ name: 'Lobby240p-1.2.0.zip', size, state: 'uploaded' }, { name: 'Lobby240p-1.2.0.zip.sig', state: 'uploaded' }],
  });
  assert.deepEqual(parseRelease(release(5)), { version: '1.2.0', date: null, size: 5, oneClick: true });
  for (const size of [0, -1, 1e12, '5', undefined]) assert.equal(parseRelease(release(size)).oneClick, false);
});

test('/api/update answers for this copy; nothing here goes online', async () => {
  const { server, HOST } = require('../system/server');
  server.listen(0, HOST);
  await once(server, 'listening');
  try {
    const url = `http://${HOST}:${server.address().port}/api/update`;
    const status = await (await fetch(url)).json();
    assert.deepEqual(Object.keys(status), ['version', 'git', 'latest', 'ready', 'earlier', 'failed', 'canRestart', 'processId', 'job']);
    const post = (body) => fetch(`${url}/install`, { method: 'POST', body: JSON.stringify(body) });
    assert.equal((await post({})).status, 400);
    const refused = await post({ version: '9999.0.0' });
    assert.equal(refused.status, 409);
    assert.ok((await refused.json()).error);
    assert.equal((await fetch(`${url}/install`, { method: 'DELETE' })).status, 200);
    assert.equal((await fetch(url, { method: 'POST' })).status, 405);
    assert.equal((await fetch(`${url}/check`)).status, 405);
    assert.equal((await fetch(`${url}/restart`, { method: 'POST', body: '{}' })).status, 400);
    assert.equal((await fetch(`${url}/restart`, { method: 'POST', body: '{"version":"1.0.0"}' })).status, 409, 'not started by start.js');
    for (const route of ['check', 'install', 'restart']) {
      assert.equal((await fetch(`${url}/${route}`, { method: 'POST', headers: { Origin: 'http://example.com' } })).status, 403);
    }
  } finally {
    await new Promise((resolve) => { server.close(resolve); });
  }
});

// An updater as version `running` sees it, with `installed` in runtime/.
function place(hub, { own = '1.1.0', running = own, installed: there = [], broken = [], chosen = null, ...options }) {
  const result = updater(hub, { own, canRestart: () => true, about: () => ({ version: running, git: false }), ...options });
  for (const version of [...there, ...broken]) {
    fs.mkdirSync(result.at('lobby240p', version, 'system'), { recursive: true });
    fs.writeFileSync(result.at('lobby240p', version, 'system', 'server.js'), '');
    if (there.includes(version)) fs.writeFileSync(result.at('lobby240p', version, 'installed.json'), '{}');
  }
  if (chosen) fs.writeFileSync(result.at('lobby240p', 'current.txt'), chosen);
  result.kept = () => versions.installedVersions(result.root).map((entry) => entry.version);
  return result;
}

test('RESTART chooses the newer version or the one before, and nothing else', async () => {
  const hub = await github();
  const first = place(hub, { installed: ['1.2.0'] });
  assert.equal(first.app.status().ready, '1.2.0');
  assert.equal(first.app.status().earlier, null, 'nothing before the folder\'s own');
  first.app.restart('1.2.0');
  assert.equal(versions.chosenVersion(first.root), '1.2.0');

  const second = place(hub, { running: '1.2.0', installed: ['1.2.0'], chosen: '1.2.0' });
  assert.equal(second.app.status().ready, null);
  assert.equal(second.app.status().earlier, '1.1.0');
  for (const version of ['1.2.0', '1.3.0', '../x', '', null]) {
    assert.throws(() => second.app.restart(version), { code: 'not-found' }, String(version));
  }
  second.app.restart('1.1.0');
  assert.equal(versions.chosenVersion(second.root), null, 'the folder\'s own');

  const third = place(hub, { running: '1.3.0', installed: ['1.2.0', '1.3.0'], chosen: '1.3.0' });
  assert.equal(third.app.status().earlier, '1.2.0', 'the one before, not the oldest');

  const manual = place(hub, { installed: ['1.2.0'], chosen: '1.2.0', canRestart: () => false });
  assert.equal(manual.app.status().ready, '1.2.0');
  assert.throws(() => manual.app.restart('1.2.0'), { code: 'no-starter' });
  const notChosen = place(hub, { installed: ['1.2.0'], canRestart: () => false });
  assert.equal(notChosen.app.status().ready, null, 'a start by hand would not start it');
});

test('versions no longer needed are removed once a version has started', async () => {
  const hub = await github();
  const after = (options) => {
    const result = place(hub, options);
    result.app.started();
    return result.kept();
  };
  assert.deepEqual(after({ running: '1.4.0', installed: ['1.2.0', '1.3.0', '1.4.0'], broken: ['1.5.0'] }), ['1.3.0', '1.4.0'],
    'the running one and the one before');
  assert.deepEqual(after({ running: '1.2.0', installed: ['1.2.0', '1.3.0'] }), ['1.2.0', '1.3.0'], 'gone back: the newer one stays');
  assert.deepEqual(after({ own: '1.3.0', installed: ['1.2.0', '1.3.0', '1.4.0'] }), ['1.4.0'], 'a newer ZIP was unpacked by hand');
  assert.deepEqual(after({ running: '1.2.0', installed: ['1.2.0'], broken: ['1.1.5'] }), ['1.2.0']);
  assert.deepEqual(after({ running: '1.4.0', installed: ['1.2.0', '1.3.0', '1.4.0'], canRestart: () => false }), ['1.2.0', '1.3.0', '1.4.0'],
    'only when start.js runs');
});

test('a version that did not start is said, removed and not tried again, and can be downloaded anew', async () => {
  const hub = await github();
  const { app, root, kept } = place(hub, { installed: ['1.2.0'], chosen: '1.2.0', failedVersion: '1.2.0' });
  assert.equal(app.status().failed, '1.2.0');
  assert.equal(app.status().ready, null);
  app.started();
  assert.deepEqual(kept(), []);
  assert.equal(versions.chosenVersion(root), null);
  const status = await installed(app);
  assert.equal(status.ready, '1.2.0');
  assert.equal(status.failed, null);

  // The one before runs in its place, from runtime/.
  const later = place(hub, { running: '1.2.0', installed: ['1.2.0', '1.3.0'], chosen: '1.3.0', failedVersion: '1.3.0' });
  later.app.started();
  assert.deepEqual(later.kept(), ['1.2.0']);
  assert.equal(versions.chosenVersion(later.root), '1.2.0');
});

test('every version start.js tried in vain is left out, not only the one asked for', async () => {
  const hub = await github();
  const { app, kept } = place(hub, {
    running: '1.2.0', installed: ['1.2.0', '1.3.0', '1.4.0', '1.5.0'], chosen: '1.4.0', failedVersion: '1.4.0',
  });
  assert.equal(app.status().ready, '1.5.0', 'it was not tried');
  app.started();
  assert.deepEqual(kept(), ['1.2.0', '1.5.0']);
});

test('a newer download takes the place of one never started, and the running version stays', async () => {
  const hub = await github({ version: '1.4.0' });
  const { app, root, kept } = place(hub, { running: '1.2.0', installed: ['1.2.0', '1.3.0'], chosen: '1.3.0' });
  const status = await installed(app, '1.4.0');
  assert.equal(status.ready, '1.4.0');
  assert.deepEqual(kept(), ['1.2.0', '1.4.0']);

  // What 1.4.0 then does when it starts.
  const next = createAppUpdater({
    dataStore: createDataStore(root), root, about: () => ({ version: '1.4.0', git: false }), canRestart: () => true,
  });
  next.started();
  assert.deepEqual(kept(), ['1.2.0', '1.4.0']);
  assert.equal(next.status().earlier, '1.2.0');
});

test('a release that comes before a failed and withdrawn one can be started', async () => {
  const hub = await github({ version: '1.1.1' });
  const { app, root, kept } = place(hub, { installed: ['1.2.0'], chosen: '1.2.0', failedVersion: '1.2.0' });
  app.started();
  assert.equal(app.status().failed, '1.2.0');
  const status = await installed(app, '1.1.1');
  assert.equal(status.ready, '1.1.1');
  app.restart('1.1.1');
  assert.equal(versions.chosenVersion(root), '1.1.1');
  assert.deepEqual(kept(), ['1.1.1']);
});
