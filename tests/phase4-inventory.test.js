'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createDataStore } = require('../system/dataStore');
const { createRuntimeInventory, compareVersions } = require('../system/runtimeInventory');

const sha256 = (content) => crypto.createHash('sha256').update(content).digest('hex');

const FILES = {
  'loader.js': 'loader',
  'emulator.min.js': 'emulator',
  'localization/en-US.json': '{}',
  'cores/reports/fceumm.json': '{"core":"fceumm"}',
  'cores/fceumm-wasm.data': 'fceumm plain',
  'cores/fceumm-legacy-wasm.data': 'fceumm legacy',
  'cores/reports/ppsspp.json': '{"core":"ppsspp"}',
  'cores/ppsspp-thread-wasm.data': 'ppsspp thread',
};
const CORE_OF = (file) => /cores\/(?:reports\/)?([a-z0-9_]+?)(?:-thread)?(?:-legacy)?(?:-wasm\.data|\.json)$/.exec(file)?.[1] || null;

function manifestFor(version) {
  return {
    format: 1,
    version,
    systems: { nes: ['fceumm', 'nestopia'], psp: ['ppsspp'] },
    cores: ['fceumm', 'ppsspp'],
    totalBytes: 0,
    files: Object.entries(FILES).map(([file, content]) => {
      const core = CORE_OF(file);
      const entry = { path: file, size: Buffer.byteLength(content), sha256: sha256(content) };
      return core ? { ...entry, core } : entry;
    }),
  };
}

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lobby240p-inventory-'));
  const manifestDir = path.join(root, 'manifests');
  fs.mkdirSync(manifestDir);
  for (const version of ['4.2.3', '4.2.2']) {
    fs.writeFileSync(path.join(manifestDir, `${version}.json`), JSON.stringify(manifestFor(version)));
  }
  fs.writeFileSync(path.join(manifestDir, 'broken.json'), '{');
  const dataStore = createDataStore(root);
  const inventory = createRuntimeInventory({ runtimeDir: path.join(root, 'runtime'), manifestDir, dataStore });
  const install = (version, files) => {
    for (const [file, content] of Object.entries(files)) {
      const target = path.join(root, 'runtime', 'emulatorjs', version, file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content);
    }
  };
  return { root, inventory, install, versionDir: (version) => path.join(root, 'runtime', 'emulatorjs', version) };
}

test('manifest versions are listed in order and broken manifests are ignored', (t) => {
  const { root, inventory } = setup();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  assert.deepEqual(inventory.manifestVersions(), ['4.2.2', '4.2.3']);
  assert.equal(inventory.loadManifest('broken'), null);
  assert.equal(inventory.loadManifest('../manifests/4.2.3'), null);
});

test('a complete reference install is labeled reference; another version verified', (t) => {
  const { root, inventory, install } = setup();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  install('4.2.3', FILES);
  install('4.2.2', FILES);
  const listed = inventory.listInstalled();
  assert.deepEqual(listed.map((entry) => [entry.version, entry.label]), [['4.2.3', 'reference'], ['4.2.2', 'verified']]);
  assert.deepEqual(listed[0].cores, ['fceumm', 'ppsspp']);
  assert.deepEqual(listed[0].issues, []);
  assert.ok(listed[0].bytes > 0);
});

test('an "only my systems" install with whole cores is still complete', (t) => {
  const { root, inventory, install } = setup();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const onlyNes = Object.fromEntries(Object.entries(FILES).filter(([file]) => !file.includes('ppsspp')));
  install('4.2.3', onlyNes);
  const [entry] = inventory.listInstalled();
  assert.equal(entry.label, 'reference');
  assert.deepEqual(entry.cores, ['fceumm']);
});

test('missing shared files, partial cores and corrupt files make a version incomplete', (t) => {
  const { root, inventory, install, versionDir } = setup();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const partial = { ...FILES };
  delete partial['localization/en-US.json'];
  delete partial['cores/fceumm-legacy-wasm.data'];
  install('4.2.3', partial);
  let [entry] = inventory.listInstalled();
  assert.equal(entry.label, 'incomplete');
  assert.deepEqual(entry.cores, ['ppsspp']);
  assert.deepEqual(entry.issues.sort(), ['cores/fceumm-legacy-wasm.data: missing', 'localization/en-US.json: missing']);

  install('4.2.3', FILES);
  const core = path.join(versionDir('4.2.3'), 'cores', 'ppsspp-thread-wasm.data');
  fs.writeFileSync(core, 'ppsspp THREAD'); // same size, other bytes
  const later = new Date(Date.now() + 5000); // a fast disk writes both in one tick of the clock
  fs.utimesSync(core, later, later);
  [entry] = inventory.listInstalled();
  assert.equal(entry.label, 'incomplete');
  assert.deepEqual(entry.issues, ['cores/ppsspp-thread-wasm.data: wrong']);
});

test('verification is remembered, and a changed file is re-hashed', (t) => {
  const { root, inventory, install, versionDir } = setup();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  install('4.2.3', FILES);
  assert.equal(inventory.listInstalled()[0].label, 'reference');
  const recordPath = path.join(root, 'runtime', 'emulatorjs', '4.2.3.verified.json');
  assert.equal(Object.keys(JSON.parse(fs.readFileSync(recordPath, 'utf8')).files).length, Object.keys(FILES).length);

  const loader = path.join(versionDir('4.2.3'), 'loader.js');
  fs.writeFileSync(loader, 'LOADER');
  const later = new Date(Date.now() + 5000);
  fs.utimesSync(loader, later, later);
  assert.equal(inventory.listInstalled()[0].label, 'incomplete');
});

test('versions without a manifest are unverified; folders without loader.js or odd names are ignored', (t) => {
  const { root, inventory, install } = setup();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  install('4.3.0-pre', { 'loader.js': 'x', 'cores/mgba-wasm.data': 'm', 'cores/ppsspp-thread-wasm.data': 'p' });
  install('4.1.1', { 'emulator.min.js': 'no loader' });
  install('stable', { 'loader.js': 'x' });
  install('.install-4.2.3', { 'loader.js': 'x' });
  const listed = inventory.listInstalled();
  assert.deepEqual(listed.map((entry) => [entry.version, entry.label]), [['4.3.0-pre', 'unverified']]);
  assert.deepEqual(listed[0].cores, ['mgba', 'ppsspp']);
});

test('versions compare numerically with pre-releases before releases', () => {
  const sorted = ['4.2.3', '4.10.0', '4.3.0-pre', '4.2.10', '4.3.0'].sort(compareVersions);
  assert.deepEqual(sorted, ['4.2.3', '4.2.10', '4.3.0-pre', '4.3.0', '4.10.0']);
});

test('sharedComplete separates shared-file problems from partial cores', (t) => {
  const { root, inventory, install } = setup();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const partialCore = { ...FILES };
  delete partialCore['cores/fceumm-legacy-wasm.data'];
  install('4.2.3', partialCore);
  assert.equal(inventory.listInstalled()[0].sharedComplete, true);

  fs.rmSync(path.join(root, 'runtime', 'emulatorjs', '4.2.3', 'emulator.min.js'));
  assert.equal(inventory.listInstalled()[0].sharedComplete, false);
});

test('the shipped manifests list the PSP core\'s assets as part of that core', () => {
  const dir = path.join(__dirname, '..', 'system', 'data', 'emulatorjs');
  const manifests = fs.readdirSync(dir).filter((name) => name.endsWith('.json'));
  assert.equal(manifests.length, 4);
  for (const name of manifests) {
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
    const assets = manifest.files.find((file) => file.path === 'cores/ppsspp-assets.zip');
    assert.equal(assets?.core, 'ppsspp', name);
    assert.ok(assets.size > 1e7 && /^[0-9a-f]{64}$/.test(assets.sha256), name);
    assert.equal(manifest.totalBytes, manifest.files.reduce((sum, file) => sum + file.size, 0), name);
  }
});
