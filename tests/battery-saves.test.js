'use strict';

// The game's own saves between the browser and the disk (batterySaves.js, 1.1).
const test = require('node:test');
const assert = require('node:assert/strict');
const BatterySaves = require('../system/js/batterySaves');
const SavesClient = require('../system/js/savesClient');
const EmulatorAdapter = require('../system/js/emulatorAdapter');

const NAME = 'Snes9x/Zelda.srm';
const FILE = `/data/saves/${NAME}`;
const bytes = (text) => new Uint8Array(Buffer.from(text));
const text = (data) => Buffer.from(data).toString();
const flush = () => new Promise((resolve) => setImmediate(resolve));

// The server's part, as saveStore.js behaves.
function fakeServer() {
  const server = { games: new Map(), clock: 1000, posts: [], fail: false, hold: null, count: 0 };
  server.copies = (rom) => server.games.get(rom) || [];
  server.fetch = async (url, init = {}) => {
    const params = new URLSearchParams(url.split('?')[1]);
    const rom = params.get('rom');
    const copies = server.games.get(rom) || [];
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
    if (server.hold) await server.hold;
    if (server.fail) return json({ error: 'disk full' }, 500);
    if (url.startsWith('/api/saves?')) return json({ states: [], savs: [], battery: copies.map(({ data, ...entry }) => entry) });
    if (init.method !== 'POST') return new Response(copies.find((item) => item.id === params.get('id')).data[Number(params.get('file'))]);
    const id = params.get('id');
    server.posts.push({ rom, id, at: params.get('at') });
    let offset = 0;
    const list = JSON.parse(params.get('files'));
    const entry = {
      id: id || `copy-${++server.count}`,
      savedAt: Number(params.get('at')) || ++server.clock,
      files: list.map(([name, size]) => ({ name, bytes: size })),
      data: list.map(([, size]) => init.body.slice(offset, offset += size)),
    };
    server.games.set(rom, [entry, ...copies.filter((item) => item.id !== id)].sort((a, b) => b.savedAt - a.savedAt));
    return json({ entry: { id: entry.id } });
  };
  return server;
}

// One browser: its saves folder, its local storage.
function fakeBrowser(server) {
  const files = new Map(); // path → { data, mtime }
  const links = new Map();
  const storage = { getItem: (key) => links.get(key) ?? null, setItem: (key, value) => links.set(key, value) };
  const browser = { files, links };
  browser.play = (rom = 'zelda', { filePath = FILE, systemId = 'snes' } = {}) => {
    const timers = [];
    const session = { memory: null, errors: [], timers };
    const emulator = {
      started: false,
      gameManager: {
        saveSaveFiles() { if (session.memory !== null) files.set(filePath, { data: bytes(session.memory), mtime: ++server.clock }); },
        getSaveFilePath: () => filePath,
        FS: {
          syncfs: (populate, done) => done(null),
          analyzePath: (path) => ({ exists: files.has(path) }),
          mkdir() {},
          writeFile: (path, data) => files.set(path, { data: new Uint8Array(data), mtime: ++server.clock }),
          readFile: (path) => files.get(path).data,
          stat: (path) => ({ mtime: new Date(files.get(path).mtime) }),
        },
      },
    };
    const adapter = EmulatorAdapter.create(() => emulator);
    const sync = BatterySaves.create({
      game: { systemId, romPath: rom, name: rom },
      client: SavesClient.create(server.fetch),
      adapter,
      storage,
      onError: (error) => session.errors.push(error),
      timers: { setTimeout, clearTimeout, setInterval: (callback, ms) => { timers.push({ callback, ms }); return timers.length; } },
    });
    session.sync = sync;
    session.start = async (options) => {
      await sync.beforeStart(options);
      session.loaded = files.has(filePath) ? text(files.get(filePath).data) : null;
      session.memory = session.loaded;
      emulator.started = true;
      sync.gameStarted();
      return session;
    };
    session.save = (value) => { session.memory = value; };
    session.minute = async () => { timers[0].callback(); await flush(); await flush(); await flush(); await flush(); };
    // The window closed at once: EmulatorJS stores the save, nothing is copied.
    session.close = () => emulator.gameManager.saveSaveFiles();
    session.exit = () => sync.leave();
    return session;
  };
  return browser;
}

const contents = (server, rom = 'zelda') => server.copies(rom).map((copy) => text(copy.data[0]));

test('a save is copied on exit and put back in a browser that has none', async (t) => {
  const server = fakeServer();
  const play = await fakeBrowser(server).play().start();
  play.save('level 1');
  assert.equal(await play.exit(), true);
  assert.deepEqual(contents(server), ['level 1']);

  const other = await fakeBrowser(server).play().start();
  assert.equal(other.loaded, 'level 1', 'before the core loads it');
  await other.exit();
  assert.equal(server.posts.length, 1, 'nothing changed: nothing is written');
});

test('while the game runs its save is copied once a minute when it changed, into one copy', async () => {
  const server = fakeServer();
  const play = await fakeBrowser(server).play().start();
  assert.deepEqual(play.timers.map((timer) => timer.ms), [60000]);
  await play.minute();
  assert.deepEqual(contents(server), [], 'no save yet');
  play.save('a');
  await play.minute();
  await play.minute();
  play.save('b');
  await play.minute();
  assert.equal(server.posts.length, 2);
  assert.deepEqual(contents(server), ['b'], 'one copy per time played');
});

test('each time the game is played makes a copy of its own', async () => {
  const server = fakeServer();
  const browser = fakeBrowser(server);
  for (const value of ['one', 'two']) {
    const play = await browser.play().start();
    play.save(value);
    await play.exit();
  }
  assert.deepEqual(contents(server), ['two', 'one']);
});

test('a window closed at once: the browser\'s later save reaches the same copy at the next start', async () => {
  const server = fakeServer();
  const browser = fakeBrowser(server);
  const play = await browser.play().start();
  play.save('a');
  await play.minute();
  play.save('b');
  play.close();
  const next = await browser.play().start();
  assert.equal(next.loaded, 'b');
  assert.deepEqual(contents(server), ['b']);
});

test('two browsers: the newer save wins and the other is kept as an older copy', async () => {
  const server = fakeServer();
  const [a, b] = [fakeBrowser(server), fakeBrowser(server)];
  let play = await a.play().start();
  play.save('a1');
  await play.exit();

  // B goes on from A's save and is closed before anything was copied: its
  // save is a play of its own, A's copy stays.
  play = await b.play().start();
  play.save('b1');
  play.close();
  play = await b.play().start();
  assert.equal(play.loaded, 'b1');
  assert.deepEqual(contents(server), ['b1', 'a1']);

  // A was closed the same way earlier than B's next save.
  play = await a.play().start();
  assert.equal(play.loaded, 'b1', 'B\'s is newer');
  play.save('a2');
  play.close();
  play = await b.play().start();
  play.save('b2');
  await play.exit();
  play = await a.play().start();
  assert.equal(play.loaded, 'b2');
  assert.deepEqual(contents(server), ['b2', 'a2', 'b1', 'a1'], 'a2 was never lost');
});

test('without the browser\'s own notes the times decide', async () => {
  const server = fakeServer();
  const browser = fakeBrowser(server);
  let play = await browser.play().start();
  play.save('old');
  await play.exit();
  browser.links.clear();
  browser.files.set(FILE, { data: bytes('newer'), mtime: ++server.clock });
  play = await browser.play().start();
  assert.equal(play.loaded, 'newer');
  assert.deepEqual(contents(server), ['newer', 'old']);
});

test('a blank save replaces nothing', async () => {
  const server = fakeServer();
  const browser = fakeBrowser(server);
  let play = await browser.play().start();
  play.save('real');
  await play.exit();
  browser.files.set(FILE, { data: new Uint8Array(8192).fill(255), mtime: ++server.clock });
  play = await browser.play().start();
  assert.equal(play.loaded, 'real');
  play.save('\0\0\0\0');
  await play.exit();
  assert.deepEqual(contents(server), ['real']);
});

test('two games whose ROM has the same name keep their own saves', async () => {
  const server = fakeServer();
  const browser = fakeBrowser(server);
  let play = await browser.play('zelda').start();
  play.save('zelda');
  await play.exit();
  play = await browser.play('hack').start();
  play.save('hack');
  await play.exit();
  play = await browser.play('zelda').start();
  assert.equal(play.loaded, 'zelda', 'the browser had the hack\'s save under that name');
  assert.deepEqual(contents(server, 'zelda'), ['zelda']);
  assert.deepEqual(contents(server, 'hack'), ['hack']);
});

test('a disk that fails or does not answer: the game starts, nothing is overwritten, one message', async (t) => {
  t.mock.method(console, 'error', () => {});
  const server = fakeServer();
  const browser = fakeBrowser(server);
  browser.files.set(FILE, { data: bytes('mine'), mtime: 5 });
  server.fail = true;
  let play = await browser.play().start();
  assert.equal(play.loaded, 'mine');
  server.fail = false;
  play.save('changed');
  await play.exit();
  assert.deepEqual([contents(server).length, play.errors.length, play.timers.length], [0, 1, 0], 'not compared: not copied');

  // It answers after the game has started: too late to touch its files.
  server.games.set('zelda', [{ id: 'copy-x', savedAt: 9e12, files: [{ name: NAME, bytes: 4 }], data: [bytes('disk')] }]);
  browser.files.clear();
  let answer;
  server.hold = new Promise((resolve) => { answer = resolve; });
  play = await browser.play().start({ timeoutMs: 5 });
  assert.equal(play.loaded, null);
  answer();
  for (let i = 0; i < 10; i++) await flush();
  assert.equal(browser.files.has(FILE), false);

  server.hold = null;
  play = await fakeBrowser(server).play().start();
  server.fail = true;
  play.save('x');
  await play.minute();
  play.save('y');
  assert.equal(await play.exit(), false);
  assert.equal(play.errors.length, 1);
});

test('a core without one save file of its own (arcade, PSP) is left alone', async () => {
  const server = fakeServer();
  const play = await fakeBrowser(server).play('mslug', { filePath: '/data/saves/FinalBurn Neo/mslug.srm' }).start();
  assert.equal(await play.exit(), true);
  assert.equal(server.posts.length, 0);

  const old = BatterySaves.create({ game: {}, client: {}, adapter: EmulatorAdapter.create(() => ({})) });
  await old.beforeStart();
  assert.equal(old.leave(), null, 'an EmulatorJS without the functions');
});

test('the adapter holds the start of the game until its saves are ready, also when that fails', async (t) => {
  t.mock.method(console, 'error', () => {});
  for (const fails of [false, true]) {
    const order = [];
    const emulator = { startGame(...args) { assert.equal(this, emulator); order.push(`start ${args}`); } };
    const adapter = EmulatorAdapter.create(() => emulator);
    assert.equal(adapter.beforeStart(async () => {
      await flush();
      order.push('ready');
      if (fails) throw new Error('no');
    }), true);
    assert.equal(adapter.beforeStart(() => {}), false, 'once');
    await emulator.startGame(1);
    assert.deepEqual(order, ['ready', 'start 1']);
  }
  assert.equal(EmulatorAdapter.create(() => null).beforeStart(() => {}), false);
});
