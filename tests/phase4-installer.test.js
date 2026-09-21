'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createDataStore } = require('../system/dataStore');
const { createRuntimeInventory } = require('../system/runtimeInventory');
const { createRuntimeInstaller } = require('../system/runtimeInstaller');

const sha256 = (content) => crypto.createHash('sha256').update(content).digest('hex');
const CDN = 'https://cdn.test/4.2.3/data/';

const FILES = {
  'loader.js': 'loader',
  'emulator.min.js': 'emulator',
  'localization/en-US.json': '{}',
  'cores/reports/fceumm.json': '{"core":"fceumm"}',
  'cores/fceumm-wasm.data': 'fceumm plain',
  'cores/fceumm-legacy-wasm.data': 'fceumm legacy',
  'cores/reports/ppsspp.json': '{"core":"ppsspp"}',
  'cores/ppsspp-thread-wasm.data': 'ppsspp thread',
  'cores/reports/mame2003.json': '{"core":"mame2003"}',
  'cores/mame2003-wasm.data': 'mame',
};
const CORE_OF = (file) => /cores\/(?:reports\/)?([a-z0-9_]+?)(?:-thread)?(?:-legacy)?(?:-wasm\.data|\.json)$/.exec(file)?.[1] || null;

function setup({ served = FILES } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lobby240p-installer-'));
  const manifestDir = path.join(root, 'manifests');
  fs.mkdirSync(manifestDir);
  fs.writeFileSync(path.join(manifestDir, '4.2.3.json'), JSON.stringify({
    format: 1,
    version: '4.2.3',
    systems: { nes: ['fceumm', 'nestopia'], psp: ['ppsspp'], mame: ['mame2003_plus', 'mame2003'] },
    cores: ['fceumm', 'mame2003', 'ppsspp'],
    totalBytes: 0,
    files: Object.entries(FILES).map(([file, content]) => {
      const core = CORE_OF(file);
      const entry = { path: file, size: Buffer.byteLength(content), sha256: sha256(content) };
      return core ? { ...entry, core } : entry;
    }),
  }));
  const dataStore = createDataStore(root);
  const inventory = createRuntimeInventory({ runtimeDir: path.join(root, 'runtime'), manifestDir, dataStore });
  const fetches = [];
  const gate = { hold: null };
  const fetchImpl = async (url, { signal } = {}) => {
    fetches.push(url.slice(CDN.length));
    if (gate.hold) await gate.hold;
    if (signal?.aborted) throw new Error('aborted');
    const content = served[url.slice(CDN.length)];
    if (content === undefined) return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
    return { ok: true, status: 200, arrayBuffer: async () => Buffer.from(content) };
  };
  const moves = [];
  const trackingStore = { ...dataStore, moveFile: (area, from, to) => { moves.push(to); return dataStore.moveFile(area, from, to); } };
  const installer = createRuntimeInstaller({ inventory, dataStore: trackingStore, fetchImpl, cdnDataUrl: () => CDN });
  const versionDir = path.join(root, 'runtime', 'emulatorjs', '4.2.3');
  const downloadsDir = path.join(root, 'runtime', 'emulatorjs-downloads');
  return { root, inventory, installer, fetches, moves, gate, versionDir, downloadsDir };
}

test('"my systems" installs shared files and the default core of each system, loader.js last', async (t) => {
  const ctx = setup();
  t.after(() => fs.rmSync(ctx.root, { recursive: true, force: true }));
  const job = ctx.installer.start({ version: '4.2.3', scope: 'mine', systems: ['nes', 'mame2003', 'unknown'] });
  assert.equal(job.status, 'running');
  assert.deepEqual(job.cores, ['fceumm', 'mame2003']);
  await ctx.installer.whenIdle();

  const done = ctx.installer.status();
  assert.equal(done.status, 'done');
  assert.equal(done.doneFiles, done.totalFiles);
  assert.equal(ctx.fetches.some((file) => file.includes('ppsspp')), false);
  assert.equal(ctx.moves.at(-1), 'emulatorjs/4.2.3/loader.js');
  assert.equal(fs.existsSync(ctx.downloadsDir), false);

  const [entry] = ctx.inventory.listInstalled();
  assert.equal(entry.label, 'reference');
  assert.deepEqual(entry.cores, ['fceumm', 'mame2003']);
});

test('a later install downloads only what is missing', async (t) => {
  const ctx = setup();
  t.after(() => fs.rmSync(ctx.root, { recursive: true, force: true }));
  ctx.installer.start({ version: '4.2.3', scope: 'mine', systems: ['nes'] });
  await ctx.installer.whenIdle();
  ctx.fetches.length = 0;

  ctx.installer.start({ version: '4.2.3', scope: 'mine', systems: ['nes', 'psp'] });
  await ctx.installer.whenIdle();
  assert.deepEqual(ctx.fetches.sort(), ['cores/ppsspp-thread-wasm.data', 'cores/reports/ppsspp.json']);
  assert.deepEqual(ctx.inventory.listInstalled()[0].cores, ['fceumm', 'ppsspp']);

  ctx.fetches.length = 0;
  ctx.installer.start({ version: '4.2.3', scope: 'all' });
  await ctx.installer.whenIdle();
  assert.deepEqual(ctx.fetches.sort(), ['cores/mame2003-wasm.data', 'cores/reports/mame2003.json']);
});

test('a corrupt download fails the job, nothing is moved and a new version stays unrecognized', async (t) => {
  const ctx = setup({ served: { ...FILES, 'cores/fceumm-wasm.data': 'FCEUMM PLAIN' } });
  t.after(() => fs.rmSync(ctx.root, { recursive: true, force: true }));
  ctx.installer.start({ version: '4.2.3', scope: 'mine', systems: ['nes'] });
  await ctx.installer.whenIdle();

  const job = ctx.installer.status();
  assert.equal(job.status, 'failed');
  assert.match(job.error, /cores\/fceumm-wasm\.data: SHA-256 mismatch/);
  assert.equal(ctx.fetches.filter((file) => file === 'cores/fceumm-wasm.data').length, 3, 'retried three times');
  assert.deepEqual(ctx.moves, []);
  assert.equal(fs.existsSync(ctx.versionDir), false);
  assert.equal(fs.existsSync(ctx.downloadsDir), false);
  assert.deepEqual(ctx.inventory.listInstalled(), []);
});

test('a missing file on the CDN fails the job cleanly', async (t) => {
  const served = { ...FILES };
  delete served['emulator.min.js'];
  const ctx = setup({ served });
  t.after(() => fs.rmSync(ctx.root, { recursive: true, force: true }));
  ctx.installer.start({ version: '4.2.3', scope: 'all' });
  await ctx.installer.whenIdle();
  assert.equal(ctx.installer.status().status, 'failed');
  assert.match(ctx.installer.status().error, /emulator\.min\.js: HTTP 404/);
  assert.equal(fs.existsSync(ctx.versionDir), false);
});

test('only one job runs at a time, and cancelling leaves nothing behind', async (t) => {
  const ctx = setup();
  t.after(() => fs.rmSync(ctx.root, { recursive: true, force: true }));
  let release;
  ctx.gate.hold = new Promise((resolve) => { release = resolve; });
  ctx.installer.start({ version: '4.2.3', scope: 'all' });
  assert.throws(() => ctx.installer.start({ version: '4.2.3', scope: 'all' }), { code: 'busy' });

  assert.equal(ctx.installer.cancel(), true);
  release();
  await ctx.installer.whenIdle();
  assert.equal(ctx.installer.status().status, 'cancelled');
  assert.deepEqual(ctx.moves, []);
  assert.equal(fs.existsSync(ctx.versionDir), false);
  assert.equal(fs.existsSync(ctx.downloadsDir), false);
  assert.equal(ctx.installer.cancel(), false);

  ctx.gate.hold = null;
  ctx.installer.start({ version: '4.2.3', scope: 'mine', systems: ['psp'] });
  await ctx.installer.whenIdle();
  assert.equal(ctx.installer.status().status, 'done');
});

test('bad requests are refused before anything starts', (t) => {
  const ctx = setup();
  t.after(() => fs.rmSync(ctx.root, { recursive: true, force: true }));
  assert.throws(() => ctx.installer.start({ version: '4.2.9', scope: 'all' }), { code: 'unknown-version' });
  assert.throws(() => ctx.installer.start({ version: 'stable', scope: 'all' }), { code: 'invalid-request' });
  assert.throws(() => ctx.installer.start({ version: '4.2.3', scope: 'some' }), { code: 'invalid-request' });
  assert.throws(() => ctx.installer.start({ version: '4.2.3', scope: 'mine', systems: 'nes' }), { code: 'invalid-request' });
  assert.equal(ctx.installer.status(), null);
});

test('leftover download folders from an interrupted process are removed at startup', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lobby240p-installer-left-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const leftover = path.join(root, 'runtime', 'emulatorjs-downloads', '4.2.3-1', 'cores');
  fs.mkdirSync(leftover, { recursive: true });
  fs.writeFileSync(path.join(leftover, 'x.data'), 'partial');
  const dataStore = createDataStore(root);
  createRuntimeInstaller({ inventory: {}, dataStore });
  assert.equal(fs.existsSync(path.join(root, 'runtime', 'emulatorjs-downloads')), false);
});
