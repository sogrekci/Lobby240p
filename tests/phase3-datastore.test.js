'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TEMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'lobby240p-phase3-datastore-'));
const ARCHIVE = path.join(TEMP_ROOT, 'archive');
const OUTSIDE = path.join(TEMP_ROOT, 'outside');
fs.mkdirSync(path.join(ARCHIVE, 'games', 'roms'), { recursive: true });
fs.mkdirSync(OUTSIDE, { recursive: true });
process.env.LOBBY240P_TEST_ARCHIVE_ROOT = ARCHIVE;

const { AREA_MAX_BYTES, DataStoreError, createDataStore } = require('../system/dataStore');
const { server, HOST, dataStore } = require('../system/server');

let symlinksAvailable = true;
function makeSymlink(target, linkPath, type) {
  try {
    fs.symlinkSync(target, linkPath, type);
    return true;
  } catch (error) {
    if (['EPERM', 'EACCES', 'ENOSYS'].includes(error.code)) {
      symlinksAvailable = false;
      return false;
    }
    throw error;
  }
}

function listDir(dir) {
  return fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [];
}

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

test('server data store is rooted beside games/ in the data archive root', () => {
  assert.equal(dataStore.root, path.resolve(ARCHIVE));
  assert.equal(dataStore.areaRoot('settings'), path.join(ARCHIVE, 'settings'));
});

test('writes create the area and nested folders, and reads round-trip', () => {
  const store = createDataStore(ARCHIVE);
  assert.equal(store.readText('settings', 'lobby240p.conf'), null);

  store.writeText('settings', 'lobby240p.conf', 'global.preview.crt=true\n');
  assert.equal(store.readText('settings', 'lobby240p.conf'), 'global.preview.crt=true\n');

  store.writeFile('saves', 'nes/Game 100% [v1]/state.bin', Buffer.from([1, 2, 3]));
  assert.deepEqual([...store.readFile('saves', 'nes/Game 100% [v1]/state.bin')], [1, 2, 3]);

  store.writeText('settings', 'lobby240p.conf', 'global.preview.crt=false\n');
  assert.equal(store.readText('settings', 'lobby240p.conf'), 'global.preview.crt=false\n');
  assert.deepEqual(listDir(path.join(ARCHIVE, 'settings')), ['lobby240p.conf']);
});

test('unknown areas and unsafe relative paths are rejected before touching disk', () => {
  const store = createDataStore(ARCHIVE);
  const rejectedPaths = [
    '', '../games/roms/evil.nes', 'a/../../escape', '/absolute.conf', '\\\\server\\share',
    'C:\\temp\\x', 'C:relative', '.hidden', 'dir/.hidden/file', 'a//b', './file', 'bad\0name',
  ];
  for (const rejected of rejectedPaths) {
    assert.throws(() => store.writeText('settings', rejected, 'x'), (error) => (
      error instanceof DataStoreError && error.code === 'invalid-path'
    ), JSON.stringify(rejected));
  }
  for (const area of ['games', 'system', '..', '', 'Settings']) {
    assert.throws(() => store.writeText(area, 'file.txt', 'x'), { code: 'invalid-area' });
  }
  assert.equal(fs.existsSync(path.join(ARCHIVE, 'games', 'roms', 'evil.nes')), false);
  assert.equal(fs.existsSync(path.join(TEMP_ROOT, 'escape')), false);
});

test('oversized content is rejected without creating a file', () => {
  const store = createDataStore(ARCHIVE);
  const tooLarge = Buffer.alloc(AREA_MAX_BYTES.settings + 1);
  assert.throws(() => store.writeFile('settings', 'huge.bin', tooLarge), { code: 'too-large' });
  assert.equal(fs.existsSync(path.join(ARCHIVE, 'settings', 'huge.bin')), false);
  assert.throws(() => store.writeFile('settings', 'x.txt', 42), { code: 'invalid-content' });
});

test('a failed write leaves the previous file intact and removes the temp file', (t) => {
  const store = createDataStore(ARCHIVE);
  store.writeText('settings', 'library-state.json', '{"version":3}');

  t.mock.method(fs, 'renameSync', () => {
    const error = new Error('simulated crash before rename');
    error.code = 'EIO';
    throw error;
  });
  assert.throws(() => store.writeText('settings', 'library-state.json', '{"version":4}'), /simulated crash/);
  t.mock.restoreAll();

  assert.equal(store.readText('settings', 'library-state.json'), '{"version":3}');
  assert.equal(listDir(path.join(ARCHIVE, 'settings')).some((name) => name.endsWith('.tmp')), false);
});

test('symlinked areas, folders and targets are rejected', (t) => {
  const linkedArchive = path.join(TEMP_ROOT, 'linked-archive');
  fs.mkdirSync(linkedArchive, { recursive: true });
  if (!makeSymlink(OUTSIDE, path.join(linkedArchive, 'saves'), process.platform === 'win32' ? 'junction' : 'dir')) {
    return t.skip('symlink creation is unavailable on this platform');
  }
  const store = createDataStore(linkedArchive);
  assert.throws(() => store.writeText('saves', 'x.sav', 'data'), { code: 'unsafe-path' });
  assert.throws(() => store.readText('saves', 'x.sav'), { code: 'unsafe-path' });

  fs.mkdirSync(path.join(linkedArchive, 'settings'));
  makeSymlink(OUTSIDE, path.join(linkedArchive, 'settings', 'nested'), process.platform === 'win32' ? 'junction' : 'dir');
  assert.throws(() => store.writeText('settings', 'nested/file.conf', 'x'), { code: 'unsafe-path' });

  fs.writeFileSync(path.join(OUTSIDE, 'target.conf'), 'outside');
  makeSymlink(path.join(OUTSIDE, 'target.conf'), path.join(linkedArchive, 'settings', 'linked.conf'), 'file');
  assert.throws(() => store.writeText('settings', 'linked.conf', 'overwrite'), { code: 'unsafe-path' });
  assert.throws(() => store.readText('settings', 'linked.conf'), { code: 'unsafe-path' });

  assert.deepEqual(listDir(OUTSIDE), ['target.conf']);
  assert.equal(fs.readFileSync(path.join(OUTSIDE, 'target.conf'), 'utf8'), 'outside');
});

test('a directory or file in the way of a data path is rejected', () => {
  const store = createDataStore(ARCHIVE);
  fs.mkdirSync(path.join(ARCHIVE, 'saves', 'is-a-dir'), { recursive: true });
  assert.throws(() => store.writeText('saves', 'is-a-dir', 'x'), { code: 'unsafe-path' });
  store.writeText('saves', 'plain-file', 'x');
  assert.throws(() => store.writeText('saves', 'plain-file/child', 'x'), { code: 'unsafe-path' });
});

test('data areas are never served as static files', async () => {
  const store = createDataStore(ARCHIVE);
  store.writeText('settings', 'lobby240p.conf', 'secret=1\n');
  for (const urlPath of ['/settings/lobby240p.conf', '/saves/', '/runtime/', '/games/../settings/lobby240p.conf']) {
    const response = await fetch(baseUrl + urlPath, { redirect: 'manual' });
    assert.equal(response.status, 404, urlPath);
    assert.doesNotMatch(await response.text(), /secret=1/);
  }
});

test('moveFile moves within an area with the same checks; removeDirectory stays inside', (t) => {
  const store = createDataStore(ARCHIVE);
  store.writeText('runtime', 'downloads/job/cores/a.data', 'A');
  store.writeText('runtime', 'emulatorjs/4.2.3/cores/a.data', 'old');
  store.moveFile('runtime', 'downloads/job/cores/a.data', 'emulatorjs/4.2.3/cores/a.data');
  assert.equal(store.readText('runtime', 'emulatorjs/4.2.3/cores/a.data'), 'A');
  assert.equal(store.readText('runtime', 'downloads/job/cores/a.data'), null);

  assert.throws(() => store.moveFile('runtime', 'downloads/job/missing', 'emulatorjs/x'), { code: 'invalid-path' });
  assert.throws(() => store.moveFile('runtime', 'emulatorjs/4.2.3/cores/a.data', '../settings/evil'), { code: 'invalid-path' });

  assert.equal(store.removeDirectory('runtime', 'downloads/job'), true);
  assert.equal(fs.existsSync(path.join(ARCHIVE, 'runtime', 'downloads', 'job')), false);
  assert.equal(store.removeDirectory('runtime', 'downloads/nothing'), false);
  for (const bad of ['..', '../games', '', 'emulatorjs/4.2.3/cores/a.data']) {
    assert.throws(() => store.removeDirectory('runtime', bad), JSON.stringify(bad));
  }
  assert.ok(fs.existsSync(path.join(ARCHIVE, 'games')));

  if (symlinksAvailable) {
    fs.mkdirSync(path.join(OUTSIDE, 'keep'), { recursive: true });
    fs.writeFileSync(path.join(OUTSIDE, 'keep', 'file'), 'keep');
    fs.symlinkSync(path.join(OUTSIDE, 'keep'), path.join(ARCHIVE, 'runtime', 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
    assert.throws(() => store.removeDirectory('runtime', 'linked'), { code: 'unsafe-path' });
    assert.equal(fs.readFileSync(path.join(OUTSIDE, 'keep', 'file'), 'utf8'), 'keep');
  } else {
    t.diagnostic('symlink part skipped');
  }
});
