'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ConsoleFrames = require('../system/js/consoleFrames');
const { createDataStore } = require('../system/dataStore');
const { createFrameInstaller, loadFramesManifest } = require('../system/frameInstaller');

const MANIFEST_PATH = path.resolve(__dirname, '..', 'system', 'data', 'frames.json');
const MANIFEST = loadFramesManifest(MANIFEST_PATH);
const sha256 = (content) => crypto.createHash('sha256').update(content).digest('hex');

function inside([x, y, w, h], [bx, by, bw, bh]) {
  return x >= bx && y >= by && x + w <= bx + bw && y + h <= by + bh;
}

// ---------- manifest ----------

test('every console frame names a pinned file and fits its picture', () => {
  const [width, height] = MANIFEST.imageSize;
  const image = [0, 0, width, height];
  assert.match(MANIFEST.pack.commit, /^[0-9a-f]{40}$/);
  assert.match(MANIFEST.pack.license, /NC/);
  for (const [name, file] of Object.entries(MANIFEST.files)) {
    assert.ok(file.size > 0, name);
    assert.match(file.sha256, /^[0-9a-f]{64}$/, name);
  }
  const claimed = new Map();
  for (const [key, frame] of Object.entries(MANIFEST.frames)) {
    assert.ok(MANIFEST.files[frame.file], `${key}: ${frame.file}`);
    assert.ok(inside(frame.tv, image), `${key}: tv`);
    assert.ok(inside(frame.content, image), `${key}: content`);
    assert.ok(inside(frame.screen, frame.tv), `${key}: screen inside the TV`);
    for (const occluder of frame.occluders || []) {
      const entry = Array.isArray(occluder) ? { points: occluder } : occluder;
      assert.ok(entry.points.length >= 3, key);
      if (entry.patch) assert.ok(entry.patch.every((value) => value >= 0), key);
    }
    for (const id of new Set([key, ...(frame.systems || [])])) {
      assert.equal(claimed.has(id), false, `${id} claimed by ${claimed.get(id)} and ${key}`);
      claimed.set(id, key);
    }
  }
});

test('frameFor finds a frame by key or by one of its folder IDs', () => {
  assert.equal(ConsoleFrames.frameFor(MANIFEST, 'nes').key, 'nes');
  assert.equal(ConsoleFrames.frameFor(MANIFEST, 'segamd').key, 'megadrive');
  assert.equal(ConsoleFrames.frameFor(MANIFEST, 'ps1').key, 'psx');
  assert.equal(ConsoleFrames.frameFor(MANIFEST, 'mame'), null);
  assert.equal(ConsoleFrames.frameFor(null, 'nes'), null);
});

// ---------- layout ----------

test('the TV is enlarged about its bottom centre and the screen follows it', () => {
  const frame = { tv: [100, 100, 200, 100], screen: [120, 110, 160, 80], content: [0, 100, 400, 200] };
  const { canvas, screen, layers } = ConsoleFrames.layout(frame);
  const tv = layers.find((layer) => layer.kind === 'tv');
  // Anchor (200, 200); scale 1.7.
  assert.deepEqual(tv.dest, [30, 30, 340, 170]);
  assert.deepEqual(screen, [64, 47, 272, 136]);
  assert.deepEqual(canvas, [0, 30, 400, 270]);
  assert.equal(tv.mask, null);
  const front = layers.at(-1);
  assert.equal(front.kind, 'front');
  assert.deepEqual(front.dest, frame.content);
  assert.match(decodeURIComponent(front.mask), /fill-rule='evenodd' d='M0,0H400V200H0ZM100,0L300,0L300,100L100,100Z'/);
  assert.equal(ConsoleFrames.layout({ ...frame, scale: 1 }).screen.join(), frame.screen.join());
});

test('an object in front of the TV is cut out of it and the hole is patched', () => {
  const occluder = [[250, 150], [320, 150], [320, 220], [250, 220]];
  const frame = { tv: [100, 100, 200, 100], screen: [120, 110, 160, 80], content: [0, 100, 400, 200], occluders: [occluder] };
  const [patch, tv, front] = ConsoleFrames.layout(frame).layers;
  assert.equal(patch.kind, 'patch');
  assert.equal(patch.mirror, true);
  // Hole = occluder ∩ TV = [250, 150, 50, 50]; its mirror across the TV is x 100.
  assert.deepEqual(patch.src, [100, 150, 50, 50]);
  assert.match(decodeURIComponent(tv.mask), /M150,50L220,50L220,120L150,120Z/);
  assert.match(decodeURIComponent(front.mask), /<polygon fill='#fff' points='250,50 320,50 320,120 250,120'\/>/);

  const explicit = ConsoleFrames.layout({ ...frame, occluders: [{ points: occluder, patch: [5, 6] }] }).layers[0];
  assert.deepEqual(explicit.src, [5, 6, 50, 50]);
  assert.equal(explicit.mirror, false);
});

test('every manifest frame lays out with the screen inside the canvas', () => {
  for (const [key, frame] of Object.entries(MANIFEST.frames)) {
    const { canvas, screen, layers } = ConsoleFrames.layout(frame);
    assert.ok(inside(screen, canvas), key);
    assert.equal(layers.filter((layer) => layer.kind === 'tv').length, 1, key);
    assert.equal(layers.at(-1).kind, 'front', key);
  }
});

// ---------- installer ----------

function installerSetup({ served, failures = {} } = {}) {
  const files = { 'a.png': 'picture a', 'b.png': 'picture b' };
  const manifest = {
    version: 1,
    pack: { id: 'test', name: 'Test', repo: 'owner/repo', commit: 'c0ffee', path: 'arts/', license: 'CC BY-NC-SA 4.0', credit: 'Someone.' },
    files: Object.fromEntries(Object.entries(files).map(([name, content]) => [name, { size: content.length, sha256: sha256(content) }])),
    frames: {},
  };
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lobby240p-frames-'));
  const dataStore = createDataStore(root);
  const fetches = [];
  const content = served || files;
  const fetchImpl = async (url, { signal } = {}) => {
    const name = decodeURIComponent(url.split('/').pop());
    fetches.push(url);
    if (failures[name] > 0) {
      failures[name]--;
      return { ok: false, status: 503, arrayBuffer: async () => new ArrayBuffer(0) };
    }
    if (signal?.aborted) throw new Error('aborted');
    return { ok: true, status: 200, arrayBuffer: async () => Buffer.from(content[name]) };
  };
  const installer = createFrameInstaller({ manifest, dataStore, fetchImpl });
  return { root, installer, fetches };
}

async function finished(installer) {
  for (let i = 0; i < 100 && installer.status().job?.status === 'running'; i++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  return installer.status();
}

test('the installer downloads the pinned pictures into runtime/frames/<pack>/', async () => {
  const { root, installer, fetches } = installerSetup({ failures: { 'b.png': 2 } });
  assert.equal(installer.status().complete, false);
  assert.equal(installer.install().started, true);
  const status = await finished(installer);
  assert.equal(status.job.status, 'done');
  assert.equal(status.complete, true);
  assert.deepEqual(status.installed.sort(), ['a.png', 'b.png']);
  assert.equal(fs.readFileSync(path.join(root, 'runtime', 'frames', 'test', 'a.png'), 'utf8'), 'picture a');
  assert.ok(fetches.every((url) => url.startsWith('https://raw.githubusercontent.com/owner/repo/c0ffee/arts/')));
  assert.equal(fetches.length, 4, 'b.png retried twice');

  // Nothing is left to download.
  installer.install();
  assert.equal((await finished(installer)).job.totalFiles, 0);
  assert.equal(fetches.length, 4);
});

test('a picture with the wrong checksum is not written and the job fails', async () => {
  const { root, installer } = installerSetup({ served: { 'a.png': 'picture a', 'b.png': 'picture X' } });
  installer.install();
  const status = await finished(installer);
  assert.equal(status.job.status, 'failed');
  assert.match(status.job.error, /checksum/);
  assert.deepEqual(status.installed, ['a.png']);
  assert.equal(fs.existsSync(path.join(root, 'runtime', 'frames', 'test', 'b.png')), false);
});

test('a cancelled install stops and can be started again', async () => {
  const { installer } = installerSetup();
  installer.install();
  assert.equal(installer.install().started, false, 'one job at a time');
  assert.equal(installer.cancel(), true);
  const status = await finished(installer);
  assert.equal(status.job.status, 'cancelled');
  assert.equal(installer.cancel(), false);
  installer.install();
  assert.equal((await finished(installer)).complete, true);
});
