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
    // A handheld is its own frame: the device fills the content box.
    if (frame.handheld) assert.deepEqual(frame.content, frame.tv, `${key}: handheld content`);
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

test('a shared TV comes from a picture of the same television with a clear front', () => {
  for (const [choice, source] of Object.entries(MANIFEST.tvAlias || {})) {
    const chosen = ConsoleFrames.frameFor(MANIFEST, choice);
    const used = ConsoleFrames.tvFrameFor(MANIFEST, choice);
    assert.equal(used.key, source, choice);
    // The same television, so the shared TV stands exactly where it does in
    // the frame the setting names.
    assert.deepEqual(used.tv, chosen.tv, choice);
    // What stands in front of a borrowed TV is cut out of it, so the source
    // must be the less covered picture of the two.
    const covered = (frame) => (frame.occluders || []).reduce((sum, entry) => {
      const points = Array.isArray(entry) ? entry : entry.points;
      const xs = points.map(([x]) => x);
      const ys = points.map(([, y]) => y);
      return sum + (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
    }, 0);
    assert.ok(covered(used) < covered(chosen), choice);
  }
  assert.equal(ConsoleFrames.tvFrameFor(MANIFEST, 'mastersystem').key, 'mastersystem');
});

test('a borrowed TV replaces the frame\'s own TV without leaving it uncovered', () => {
  const own = { tv: [100, 100, 200, 100], screen: [120, 110, 160, 80], content: [0, 100, 400, 200], occluders: [[[150, 180], [250, 180], [250, 260]]] };
  const source = { tv: [500, 500, 100, 80], screen: [510, 510, 80, 60], content: [400, 480, 400, 200] };
  const { screen, layers } = ConsoleFrames.layout(own, { tvFrame: source });
  const tv = layers.find((layer) => layer.kind === 'tv');
  assert.equal(tv.image, 'tv', 'the TV layer shows the other picture');
  assert.deepEqual(tv.src, source.tv);
  // Scale 2 covers the own TV (200/100 wide, 100/80 tall); bottom centres meet.
  assert.deepEqual(tv.dest, [100, 40, 200, 160]);
  assert.deepEqual(screen, [120, 60, 160, 120]);
  const front = layers.at(-1);
  assert.equal(front.image, 'frame');
  // The own TV is still cut away (3 px wider), and what stood in front of it
  // is added back.
  assert.match(decodeURIComponent(front.mask), /<polygon fill='#000' points='97,-3 303,-3 303,103 97,103'\/>/);
  assert.match(decodeURIComponent(front.mask), /<polygon fill='#fff' points='150,80 250,80 250,160'\/>/);

  // A borrowed TV that is already large enough keeps its own scale.
  const big = ConsoleFrames.layout(own, { tvFrame: { ...source, tv: [500, 500, 400, 300] } });
  assert.equal(big.layers.find((layer) => layer.kind === 'tv').dest[2], 400 * 1.7);
});

test('the DS frame spans both screens and leaves the hinge gap to the core', () => {
  const frame = MANIFEST.frames.nds;
  const gap = Number(frame.coreOptions.melonds_screen_gap);
  // melonDS draws 256 x (192 + gap + 192) DS pixels; the screen box must
  // have that ratio so the two screens land on the picture's screens.
  const [, , width, height] = frame.screen;
  assert.ok(Math.abs(height / width - (384 + gap) / 256) < 0.005);
  assert.equal(frame.coreOptions.melonds_screen_layout, 'Top/Bottom');
  const [hinge] = frame.overlays;
  assert.equal(hinge[0], frame.screen[0]);
  assert.equal(hinge[2], width);
  // The hinge covers the gap between the screens.
  const scale = width / 256;
  const gapTop = frame.screen[1] + 192 * scale;
  assert.ok(hinge[1] <= gapTop + 4 && hinge[1] + hinge[3] >= gapTop + gap * scale - 4);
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
  assert.match(decodeURIComponent(front.mask), /<mask id='m'[^>]*><rect width='400' height='200' fill='#fff'\/><polygon fill='#000' points='97,-3 303,-3 303,103 97,103'\/><\/mask>/);
  // The picture's own glass lies faintly over the game, where the game is.
  const glass = layers.find((layer) => layer.kind === 'glass');
  assert.deepEqual(glass.src, frame.screen);
  assert.deepEqual(glass.dest, screen);
  assert.equal(ConsoleFrames.layout({ ...frame, scale: 1 }).screen.join(), frame.screen.join());
});

test('an object in front of the TV is cut out of it and the hole is patched', () => {
  const occluder = [[250, 150], [320, 150], [320, 220], [250, 220]];
  const frame = { tv: [100, 100, 200, 100], screen: [120, 110, 160, 80], content: [0, 100, 400, 200], occluders: [occluder] };
  const [patch, tv, glass, front] = ConsoleFrames.layout(frame).layers;
  assert.equal(glass.kind, 'glass');
  assert.equal(patch.kind, 'patch');
  assert.equal(patch.mirror, true);
  // Hole = occluder ∩ TV = [250, 150, 50, 50]; its mirror across the TV is x 100.
  assert.deepEqual(patch.src, [100, 150, 50, 50]);
  assert.match(decodeURIComponent(tv.mask), /<polygon fill='#000' points='150,50 220,50 220,120 150,120'\/>/);
  assert.match(decodeURIComponent(front.mask), /<polygon fill='#fff' points='250,50 320,50 320,120 250,120'\/>/);

  const explicit = ConsoleFrames.layout({ ...frame, occluders: [{ points: occluder, patch: [5, 6] }] }).layers[0];
  assert.deepEqual(explicit.src, [5, 6, 50, 50]);
  assert.equal(explicit.mirror, false);
});

test('objects left out are cut from the front, together with the TV', () => {
  const frame = { tv: [100, 100, 200, 100], screen: [120, 110, 160, 80], content: [0, 100, 400, 200], remove: [[60, 150, 60, 60]] };
  const mask = decodeURIComponent(ConsoleFrames.layout(frame).layers.at(-1).mask);
  // Both holes are black in one mask, so where they overlap stays a hole.
  assert.match(mask, /<polygon fill='#000' points='97,-3 303,-3 303,103 97,103'\/><polygon fill='#000' points='60,50 120,50 120,110 60,110'\/><\/mask>/);
});

test('every manifest frame lays out with the screen inside the canvas', () => {
  for (const [key, frame] of Object.entries(MANIFEST.frames)) {
    const { canvas, screen, layers } = ConsoleFrames.layout(frame);
    assert.ok(inside(screen, canvas), key);
    assert.equal(layers.filter((layer) => layer.kind === 'tv').length, 1, key);
    if (frame.handheld) {
      // The device is the whole frame: only its overlays (the DS hinge) are
      // drawn in front of the game, and it keeps its photographed size.
      assert.deepEqual(layers.filter((layer) => layer.kind === 'front').map((layer) => layer.dest), frame.overlays || [], key);
      assert.deepEqual(canvas, frame.tv, key);
      assert.deepEqual(screen, frame.screen, key);
      continue;
    }
    // With the shared NES TV every console shows the same, covering TV.
    const shared = ConsoleFrames.layout(frame, { tvFrame: ConsoleFrames.tvFrameFor(MANIFEST, 'nes') });
    const tv = shared.layers.find((layer) => layer.kind === 'tv');
    assert.ok(inside(shared.screen, shared.canvas), `${key} (shared TV)`);
    assert.ok(tv.dest[2] >= frame.tv[2] && tv.dest[3] >= frame.tv[3], `${key}: the shared TV covers the own TV`);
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

test('verify finds a damaged picture, install downloads it again, remove deletes the pack', async () => {
  const { root, installer, fetches } = installerSetup();
  installer.install();
  await finished(installer);
  assert.deepEqual(installer.verify(), { verified: ['a.png', 'b.png'], damaged: [], missing: [] });

  // Same size, other content: only a full check sees it.
  fs.writeFileSync(path.join(root, 'runtime', 'frames', 'test', 'b.png'), 'picture X');
  assert.deepEqual(installer.verify(), { verified: ['a.png'], damaged: ['b.png'], missing: [] });
  assert.equal(installer.status().complete, true, 'the quick status only compares sizes');
  const before = fetches.length;
  installer.install();
  await finished(installer);
  assert.deepEqual(fetches.slice(before).map((url) => url.split('/').pop()), ['b.png']);
  assert.deepEqual(installer.verify().damaged, []);

  assert.deepEqual(installer.remove(), { removed: true });
  assert.equal(fs.existsSync(path.join(root, 'runtime', 'frames', 'test')), false);
  assert.deepEqual(installer.verify(), { verified: [], damaged: [], missing: ['a.png', 'b.png'] });
  assert.deepEqual(installer.remove(), { removed: false });
});
