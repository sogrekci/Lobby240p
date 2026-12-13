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

const inUseFirst = (a, b) => (b.usedAt || b.savedAt) - (a.usedAt || a.savedAt);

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
    if (url.startsWith('/api/saves/battery/use')) {
      const used = copies.find((item) => item.id === params.get('id'));
      used.usedAt = ++server.clock;
      copies.sort(inUseFirst);
      return json({ battery: copies.map(({ data, ...entry }) => entry) });
    }
    if (init.method !== 'POST') return new Response(copies.find((item) => item.id === params.get('id')).data[Number(params.get('file'))]);
    const id = params.get('id');
    server.posts.push({ rom, id, at: params.get('at') });
    let offset = Number(init.headers['X-List-Bytes']);
    const list = JSON.parse(text(init.body.slice(0, offset)));
    const entry = {
      id: id || `copy-${++server.count}`,
      savedAt: Number(params.get('at')) || ++server.clock,
      files: list.map(([name, size]) => ({ name, bytes: size })),
      data: list.map(([, size]) => init.body.slice(offset, offset += size)),
    };
    server.games.set(rom, [entry, ...copies.filter((item) => item.id !== id)].sort(inUseFirst));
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

test('a copy gone back to starts the game, whatever the browser has; nothing is lost and play goes on from it', async () => {
  const server = fakeServer();
  const client = SavesClient.create(server.fetch);
  const game = { systemId: 'snes', romPath: 'zelda' };
  const browser = fakeBrowser(server);
  const use = (value) => client.useBattery(game, server.copies('zelda').find((copy) => text(copy.data[0]) === value).id);
  let play;
  for (const value of ['one', 'two']) {
    play = await browser.play().start();
    play.save(value);
    await play.exit();
  }
  assert.deepEqual((await use('one')).battery.length, 2);
  play = await browser.play().start();
  assert.equal(play.loaded, 'one');
  assert.deepEqual(contents(server), ['one', 'two'], 'no third copy');

  // Going on from it is a play of its own; closed at once, then gone back
  // to the same copy again: the choice still wins.
  play.save('one and a half');
  play.close();
  await use('two');
  await use('one');
  play = await browser.play().start();
  assert.equal(play.loaded, 'one');
  assert.deepEqual(contents(server), ['one', 'two', 'one and a half'], 'what was not copied yet is kept');
  play.save('three');
  await play.exit();
  assert.deepEqual(contents(server), ['three', 'one', 'two', 'one and a half']);

  // Another browser gets the choice too.
  await use('two');
  assert.equal((await fakeBrowser(server).play().start()).loaded, 'two');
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

test('a core that never writes the file it names is left alone', async () => {
  const server = fakeServer();
  const play = await fakeBrowser(server).play('game', { filePath: '/data/saves/PPSSPP/game.srm' }).start();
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

// ---------- arcade ----------

// The fbneo core: it writes its files when its game is unloaded.
function arcadeEmulator({ files = new Map(), writes = {} } = {}) {
  const calls = [];
  const emulator = {
    started: true,
    getCore: () => 'fbneo',
    Module: {
      callMain(args) {
        calls.push(['main', args]);
        emulator.loaded = false;
        for (const [name, value] of Object.entries(writes)) files.set(`/data/saves/FinalBurn Neo/fbneo/${name}`, bytes(value));
      },
    },
    loaded: true,
    gameManager: {
      saveSaveFiles: () => calls.push(['save']),
      getSaveFilePath: () => (emulator.loaded ? '/data/saves/FinalBurn Neo/dkong.srm' : ''),
      FS: {
        syncfs: (populate, done) => done(null),
        analyzePath: (path) => ({ exists: files.has(path) || [...files.keys()].some((name) => name.startsWith(`${path}/`)) }),
        mkdir: (path) => calls.push(['mkdir', path]),
        writeFile: (path, data) => files.set(path, new Uint8Array(data)),
        readFile: (path) => files.get(path),
        readdir: (path) => ['.', '..', ...[...files.keys()].filter((name) => name.startsWith(`${path}/`)).map((name) => name.slice(path.length + 1))],
        stat: () => ({ mtime: new Date(1) }),
      },
    },
  };
  return { emulator, calls, files };
}

test('leaving an arcade game closes it once, so the core writes its scores; only its own files are taken', async () => {
  const { emulator, calls, files } = arcadeEmulator({ writes: { 'dkong.nv': 'n', 'dkong.hi': 'h' } });
  files.set('/data/saves/FinalBurn Neo/fbneo/dkongjr.hi', bytes('other'));
  const adapter = EmulatorAdapter.create(() => emulator);
  assert.deepEqual(adapter.gameSaveFiles(), [], 'nothing before');
  assert.equal(await adapter.storeSaveFiles(), true);
  assert.deepEqual(calls, [['main', []], ['save']], 'closed, then stored');
  assert.deepEqual(adapter.gameSaveFiles().map((file) => [file.name, text(file.bytes)]),
    [['FinalBurn Neo/fbneo/dkong.hi', 'h'], ['FinalBurn Neo/fbneo/dkong.nv', 'n']], 'its name is gone by then: kept from before');
  await adapter.storeSaveFiles();
  assert.equal(calls.filter(([name]) => name === 'main').length, 1);
});

test('an arcade window closed at once writes its scores too; other cores are never closed', () => {
  const { emulator, calls } = arcadeEmulator();
  let exit;
  emulator.on = (event, listener) => { exit = listener; };
  EmulatorAdapter.create(() => emulator).keepSavesMounted();
  exit();
  assert.deepEqual(calls, [['main', []]]);

  const snes = arcadeEmulator();
  snes.emulator.getCore = () => 'snes9x';
  EmulatorAdapter.create(() => snes.emulator).storeSaveFiles();
  assert.deepEqual(snes.calls, [['save']]);
});

test('an arcade game that cannot be closed still leaves', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { emulator } = arcadeEmulator();
  emulator.Module.callMain = () => { throw new Error('aborted'); };
  assert.equal(await EmulatorAdapter.create(() => emulator).storeSaveFiles(), true);
  delete emulator.Module;
  assert.equal(await EmulatorAdapter.create(() => emulator).storeSaveFiles(), true);
});

test('hiscore.dat goes where the arcade core reads it', () => {
  const { emulator, calls, files } = arcadeEmulator();
  const adapter = EmulatorAdapter.create(() => emulator);
  assert.equal(adapter.isArcade(), true);
  adapter.writeHiscoreDat(bytes('dkong:'));
  assert.deepEqual(calls, [['mkdir', '/fbneo']]);
  assert.equal(text(files.get('/fbneo/hiscore.dat')), 'dkong:');
});

test('several files are one save: a blank one among them is no difference', async () => {
  const server = fakeServer();
  const files = new Map();
  const links = new Map();
  const storage = { getItem: (key) => links.get(key) ?? null, setItem: (key, value) => links.set(key, value) };
  const play = async (writes, browser = files) => {
    const { emulator } = arcadeEmulator({ files: browser, writes });
    const sync = BatterySaves.create({
      game: { systemId: 'arcade', romPath: 'dkong', name: 'dkong' },
      client: SavesClient.create(server.fetch),
      adapter: EmulatorAdapter.create(() => emulator),
      storage,
      timers: { setTimeout, clearTimeout, setInterval: () => 1 },
    });
    await sync.beforeStart();
    sync.gameStarted();
    assert.equal(await sync.leave(), true);
  };
  await play({ 'dkong.hi': '100', 'dkong.nv': '\0\0' });
  await play({ 'dkong.hi': '100', 'dkong.nv': '\0\0' });
  assert.equal(server.posts.length, 1, 'the same scores: nothing to copy');
  await play({ 'dkong.hi': '200', 'dkong.nv': '\0\0' });
  assert.deepEqual(contents(server, 'dkong'), ['200', '100']);
  const empty = new Map();
  await play({}, empty);
  assert.equal(text(empty.get('/data/saves/FinalBurn Neo/fbneo/dkong.hi')), '200', 'both put back');
  assert.equal(empty.size, 2);
});

// ---------- PSP ----------

// The ppsspp core's folder, a browser of its own per `files` map.
const PSP = 'PPSSPP/PSP/SAVEDATA';
function pspPlay(server, files, { rom = 'quest', code = 'ULUS-10225', links = new Map() } = {}) {
  const root = '/data/saves/';
  let clock = Date.now();
  const disc = new Uint8Array(0x8800);
  if (code) disc.set(bytes(`${code}|1DB37C16197AF54F|`), 0x8373);
  const children = (path) => [...new Set([...files.keys()].filter((name) => name.startsWith(`${path}/`)).map((name) => name.slice(path.length + 1).split('/')[0]))];
  const removed = [];
  const emulator = {
    started: false,
    fileName: 'game.iso',
    getCore: () => 'ppsspp',
    gameManager: {
      saveSaveFiles() {},
      getSaveFilePath: () => '/data/saves/PPSSPP/game.srm',
      FS: {
        syncfs: (populate, done) => done(null),
        analyzePath: (path) => ({ exists: path === '/game.iso' || files.has(path) || children(path).length > 0 }),
        mkdir() {},
        readdir: (path) => ['.', '..', ...children(path)],
        rmdir: (path) => removed.push(path.slice(root.length + PSP.length + 1)),
        unlink: (path) => files.delete(path),
        writeFile: (path, data) => files.set(path, { data: new Uint8Array(data), mtime: ++clock }),
        readFile: (path) => files.get(path).data,
        stat: (path) => ({ mtime: new Date(files.get(path).mtime) }),
        open: (path) => ({ path }),
        read(stream, target, offset, length, position) { target.set(disc.subarray(position, position + length), offset); },
        close() {},
      },
    },
  };
  const sync = BatterySaves.create({
    game: { systemId: 'psp', romPath: rom, name: rom },
    client: SavesClient.create(server.fetch),
    adapter: EmulatorAdapter.create(() => emulator),
    storage: { getItem: (key) => links.get(key) ?? null, setItem: (key, value) => links.set(key, value) },
    timers: { setTimeout, clearTimeout, setInterval: () => 1 },
  });
  return {
    removed,
    async start() {
      await sync.beforeStart();
      emulator.started = true;
      sync.gameStarted();
      return this;
    },
    save: (slot, value) => ['MAIN.DAT', 'PARAM.SFO'].forEach((name) => files.set(`${root}${PSP}/${slot}/${name}`, { data: bytes(`${value} ${name}`), mtime: ++clock })),
    exit: () => sync.leave(),
  };
}

const slots = (files) => [...new Set([...files.keys()].map((name) => name.split('/').at(-2)))].sort();

test('PSP: every slot of the running game is one save, the other games\' slots are left out', async () => {
  const server = fakeServer();
  const files = new Map();
  const links = new Map();
  // Another game's, and one this game saved before Lobby240p copied any.
  const before = pspPlay(server, files);
  before.save('ULUS10045Data', 'other');
  before.save('ULUS10225Settings', 'loud');

  let play = await pspPlay(server, files, { links }).start();
  play.save('ULUS10225Hero', 'level 1');
  await play.exit();
  const copy = server.copies('quest')[0];
  assert.deepEqual(copy.files.map((file) => file.name), ['Hero/MAIN.DAT', 'Hero/PARAM.SFO', 'Settings/MAIN.DAT', 'Settings/PARAM.SFO'].map((name) => `${PSP}/ULUS10225${name}`));

  // A browser with nothing gets them all; nothing changed, nothing is copied.
  const empty = new Map();
  play = await pspPlay(server, empty).start();
  assert.deepEqual(slots(empty), ['ULUS10225Hero', 'ULUS10225Settings']);
  await play.exit();
  assert.equal(server.posts.length, 1);
});

test('PSP: going back to a copy without a slot takes it out of the browser; the newer copy keeps it', async () => {
  const server = fakeServer();
  const files = new Map();
  const links = new Map();
  for (const hero of ['One', 'Two']) {
    const play = await pspPlay(server, files, { links }).start();
    play.save(`ULUS10225${hero}`, hero);
    await play.exit();
  }
  pspPlay(server, files).save('ULUS10045Data', 'other');
  assert.equal(server.copies('quest').length, 2);
  server.clock = Date.now() + 1000; // the choice is later than every save
  await SavesClient.create(server.fetch).useBattery({ systemId: 'psp', romPath: 'quest' }, server.copies('quest')[1].id);

  const play = await pspPlay(server, files, { links }).start();
  assert.deepEqual(slots(files), ['ULUS10045Data', 'ULUS10225One'], 'the other game\'s stays');
  assert.deepEqual(play.removed, ['ULUS10225Two']);
  await play.exit();
  assert.equal(server.copies('quest').length, 2);
  assert.equal(server.copies('quest')[1].files.length, 4, 'both heroes are in the other copy');
});

test('PSP: without a readable disc code the slots written since the start are the game\'s', async () => {
  const { emulator, files } = arcadeEmulator();
  const path = (slot) => `/data/saves/${PSP}/${slot}/MAIN.DAT`;
  const times = new Map([[path('ULUS10045Data'), 1]]);
  files.set(path('ULUS10045Data'), bytes('other'));
  emulator.getCore = () => 'ppsspp';
  emulator.fileName = 'game.cso';
  emulator.gameManager.FS.stat = (name) => ({ mtime: new Date(times.get(name)) });
  emulator.gameManager.FS.readdir = (folder) => ['.', '..', ...new Set([...files.keys()].filter((name) => name.startsWith(`${folder}/`)).map((name) => name.slice(folder.length + 1).split('/')[0]))];
  emulator.startGame = () => {};
  const adapter = EmulatorAdapter.create(() => emulator);
  adapter.beforeStart(() => { assert.deepEqual(adapter.browserSaveFiles([]), []); });
  await emulator.startGame();
  assert.deepEqual(adapter.gameSaveFiles(), []);
  files.set(path('NPJH50045A'), bytes('mine'));
  times.set(path('NPJH50045A'), Date.now() + 1);
  assert.deepEqual(adapter.gameSaveFiles().map((file) => file.name), [`${PSP}/NPJH50045A/MAIN.DAT`]);
});
