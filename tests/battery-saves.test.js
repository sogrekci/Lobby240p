'use strict';

// The game's own saves between the browser and the disk (batterySaves.js, 1.1).
const test = require('node:test');
const assert = require('node:assert/strict');
const BatterySaves = require('../system/js/batterySaves');
const SavesClient = require('../system/js/savesClient');
const EmulatorAdapter = require('../system/js/emulatorAdapter');
const SaveStore = require('../system/saveStore');

const NAME = 'Snes9x/Zelda.srm';
const FILE = `/data/saves/${NAME}`;
const bytes = (text) => new Uint8Array(Buffer.from(text));
const text = (data) => Buffer.from(data).toString();
const flush = () => new Promise((resolve) => setImmediate(resolve));

// The server: the real save store, on a disk in memory. `clock` is the
// computer's, for the browsers' files too.
function fakeServer() {
  const server = { clock: 1000, posts: [], fail: false, failPosts: false, hold: null, holdPosts: null };
  const disk = new Map();
  const store = SaveStore.createSaveStore({
    now: () => ++server.clock,
    dataStore: {
      readText: (area, name) => disk.get(name)?.toString() ?? null,
      readFile: (area, name) => disk.get(name) ?? null,
      writeText: (area, name, value) => disk.set(name, Buffer.from(value)),
      writeFile: (area, name, data) => disk.set(name, Buffer.from(data)),
      removeFile: (area, name) => disk.delete(name),
      removeEmptyDirectories: () => true,
    },
  });
  const systems = new Map(); // ROM → its system
  const path = (rom) => `/games/roms/${systems.get(rom) || 'snes'}/${rom}`;
  server.join = (from, to) => store.join({ systemId: 'snes', romPath: path(from) }, { systemId: 'snes', romPath: path(to) });
  server.copies = (rom) => {
    const system = systems.get(rom) || 'snes';
    return store.list(system, path(rom)).battery
      .map((copy) => ({ ...copy, data: copy.files.map((file, number) => store.readBattery(system, path(rom), copy.id, number)) }));
  };
  server.fetch = async (url, init = {}) => {
    const params = new URLSearchParams(url.split('?')[1]);
    const [system, rom, id] = ['system', 'rom', 'id'].map((name) => params.get(name));
    systems.set(rom, system);
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
    const post = init.method === 'POST';
    if (server.hold) await server.hold;
    if (post && server.holdPosts) await server.holdPosts;
    if (init.signal?.aborted) throw new DOMException('aborted', 'AbortError');
    if (server.fail || (post && server.failPosts)) return json({ error: 'disk full' }, 500);
    if (url.startsWith('/api/saves?')) {
      const list = store.list(system, path(rom));
      // The player knows its games by `rom` alone here.
      return json({ ...list, joined: list.joined.map(([id, romPath]) => [id, romPath.split('/').pop()]) });
    }
    if (url.startsWith('/api/saves/battery/use')) return json(await store.useBattery(system, path(rom), id));
    if (!post) return new Response(store.readBattery(system, path(rom), id, Number(params.get('file'))));
    server.posts.push({ rom, id, at: params.get('at') });
    let offset = Number(init.headers['X-List-Bytes']);
    const files = JSON.parse(text(init.body.slice(0, offset))).map(([name, size]) => ({ name, data: Buffer.from(init.body.slice(offset, offset += size)) }));
    return json(await store.saveBattery(system, path(rom), { files, id, at: Number(params.get('at')) || null }));
  };
  return server;
}

// One browser: its saves folder, its local storage.
function fakeBrowser(server) {
  const files = new Map(); // path → { data, mtime }
  const links = new Map();
  const storage = { getItem: (key) => links.get(key) ?? null, setItem: (key, value) => links.set(key, value) };
  const browser = { files, links };
  browser.play = (rom = 'zelda', { filePath = FILE, fileName, systemId = 'snes', copyTimeoutMs } = {}) => {
    const timers = [];
    const session = { memory: null, errors: [], timers };
    const emulator = {
      started: false,
      fileName,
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
      copyTimeoutMs,
      onError: (error, other) => { session.errors.push(error); session.failed = other; },
      // A copy's long limit does not keep the test running.
      timers: { setTimeout: (callback, ms) => { const id = setTimeout(callback, ms); if (ms > 5000) id.unref(); return id; }, clearTimeout, setInterval: (callback, ms) => { timers.push({ callback, ms }); return timers.length; } },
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

// ---------- what a play finds in the browser is never lost (review, part 6) ----------

test('a save from before the first copy is on disk before the game or CONTINUE can change it', async () => {
  const server = fakeServer();
  const browser = fakeBrowser(server);
  browser.files.set(FILE, { data: bytes('weeks of play'), mtime: 500 });
  const play = await browser.play().start();
  assert.equal(play.loaded, 'weeks of play');
  play.save('an old state\'s'); // CONTINUE from a state made long ago
  await play.minute();
  assert.deepEqual(contents(server), ['an old state\'s', 'weeks of play']);
  assert.equal(server.copies('zelda')[1].savedAt, 500, 'dated as the browser has it');
  play.save('later');
  await play.exit();
  assert.deepEqual(contents(server), ['later', 'weeks of play'], 'the play\'s own copy is replaced, not the first');
});

test('what a play leaves uncopied never replaces the copy of the play before', async () => {
  const server = fakeServer();
  const browser = fakeBrowser(server);
  let play = await browser.play().start();
  play.save('first play');
  await play.exit();
  // The second starts with the same save, loads an old state and is closed
  // within the first minute.
  play = await browser.play().start();
  play.save('an old state\'s');
  play.close();
  play = await browser.play().start();
  assert.equal(play.loaded, 'an old state\'s');
  assert.deepEqual(contents(server), ['an old state\'s', 'first play']);

  // The same when the second could not be compared, so copied nothing.
  play.save('third play');
  await play.exit();
  server.fail = true;
  const error = console.error;
  console.error = () => {};
  play = await browser.play().start();
  console.error = error;
  server.fail = false;
  play.save('fourth play');
  play.close();
  await browser.play().start();
  assert.deepEqual(contents(server).slice(0, 2), ['fourth play', 'third play']);
});

test('another game with the same ROM name: its uncopied save goes to its own copies first', async (t) => {
  t.mock.method(console, 'error', () => {});
  const server = fakeServer();
  const browser = fakeBrowser(server);
  let play = await browser.play('hack').start();
  play.save('hack');
  await play.exit();
  play = await browser.play('zelda').start();
  play.save('zelda 1');
  await play.exit();
  play = await browser.play('zelda').start();
  play.save('zelda 2');
  play.close();
  play = await browser.play('hack').start();
  assert.equal(play.loaded, 'hack');
  assert.deepEqual(contents(server, 'zelda'), ['zelda 2', 'zelda 1']);
  assert.deepEqual(contents(server, 'hack'), ['hack']);

  // A game without any copy starts with the other's save, as ever, but that
  // save is no copy of its own.
  play.save('hack 2');
  play.close();
  play = await browser.play('third').start();
  assert.equal(play.loaded, 'hack 2');
  await play.minute();
  assert.deepEqual(contents(server, 'hack'), ['hack 2', 'hack']);
  assert.deepEqual(contents(server, 'third'), []);
  play.save('third');
  await play.exit();
  assert.deepEqual(contents(server, 'third'), ['third']);

  // Its copies cannot be written: its save stays in the browser.
  play = await browser.play('third').start();
  play.save('third 2');
  play.close();
  const list = server.fetch;
  server.fetch = async (url, init) => (init?.method === 'POST' ? new Response('{}', { status: 500 }) : list(url, init));
  play = await browser.play('hack').start();
  assert.equal(text(browser.files.get(FILE).data), 'third 2');
  server.fetch = list;
  play = await browser.play('hack').start();
  assert.equal(play.loaded, 'hack 2');
  assert.deepEqual(contents(server, 'third'), ['third 2', 'third']);
});

test('a save that some copy has already adds none, so no other copy is dropped for it', async () => {
  const server = fakeServer();
  const browser = fakeBrowser(server);
  for (const value of ['1', '2', '3', '4', '5']) {
    const play = await browser.play().start();
    play.save(value);
    await play.exit();
  }
  browser.links.clear();
  browser.files.set(FILE, { data: bytes('4'), mtime: server.copies('zelda')[1].savedAt });
  const play = await browser.play().start();
  assert.equal(play.loaded, '5');
  assert.deepEqual(contents(server), ['5', '4', '3', '2', '1']);
});

test('a comparison the game did not wait for writes nothing any more', async (t) => {
  t.mock.method(console, 'error', () => {});
  const server = fakeServer();
  const browser = fakeBrowser(server);
  let play = await browser.play().start();
  play.save('a');
  await play.minute();
  play.save('b');
  play.close();
  let answer;
  server.hold = new Promise((resolve) => { answer = resolve; });
  play = await browser.play().start({ timeoutMs: 5 });
  const posts = server.posts.length;
  server.hold = null;
  answer();
  for (let i = 0; i < 10; i++) await flush();
  assert.equal(server.posts.length, posts + 1, 'only what the browser held, which the running game copies');
  assert.deepEqual(contents(server), ['b']);
});

// ---------- the same, second round ----------

test('a game opened for the first time and closed at once leaves the copies of the one whose file it took', async () => {
  for (const emptied of [false, true]) {
    const server = fakeServer();
    const browser = fakeBrowser(server);
    let play = await browser.play('a').start();
    play.save('a 1');
    await play.exit();
    if (emptied) browser.files.clear(); // the save is gone, the note is not
    play = await browser.play('b').start();
    play.save('b 1');
    play.close();
    play = await browser.play('a').start();
    assert.equal(play.loaded, 'a 1');
    assert.deepEqual([contents(server, 'a'), contents(server, 'b')], [['a 1'], ['b 1']]);
  }
});

test('a game that changes nothing leaves the other\'s uncopied save the other\'s', async (t) => {
  t.mock.method(console, 'error', () => {});
  const server = fakeServer();
  const browser = fakeBrowser(server);
  let play = await browser.play('a').start();
  play.save('a 1');
  await play.minute();
  play.save('a 2');
  play.close();
  server.fail = true; // B's start cannot copy it
  play = await browser.play('b').start();
  play.close();
  server.fail = false;
  play = await browser.play('a').start();
  assert.equal(play.loaded, 'a 2');
  assert.deepEqual([contents(server, 'a'), contents(server, 'b')], [['a 2'], []]);
});

test('a browser that lost its last minutes does not replace the copy that has them', async (t) => {
  t.mock.method(console, 'error', () => {});
  const server = fakeServer();
  const browser = fakeBrowser(server);
  let play = await browser.play().start();
  play.save('chapter 2');
  await play.minute();
  const stored = browser.files.get(FILE);
  play.save('chapter 10');
  await play.minute();
  browser.files.set(FILE, stored); // the crash came before the browser wrote it
  // Another game with the same ROM name in between changes nothing.
  const other = await browser.play('b').start();
  other.close();
  play = await browser.play().start();
  assert.equal(play.loaded, 'chapter 10');
  assert.deepEqual(contents(server), ['chapter 10', 'chapter 2']);

  // Starts that could not be compared, which write the old save once more
  // (so its file is new), do not make it the newer one.
  play.save('chapter 11');
  await play.minute();
  browser.files.set(FILE, stored);
  for (let i = 0; i < 2; i++) {
    server.fail = true;
    play = await browser.play().start();
    play.close();
    server.fail = false;
  }
  play = await browser.play().start();
  assert.equal(play.loaded, 'chapter 11');
  assert.deepEqual(contents(server), ['chapter 11', 'chapter 10', 'chapter 2']);
});

test('the save from before the first copy is held until the disk takes it, and no state is loaded before', async (t) => {
  t.mock.method(console, 'error', () => {});
  const server = fakeServer();
  const browser = fakeBrowser(server);
  browser.files.set(FILE, { data: bytes('weeks of play'), mtime: 500 });
  server.failPosts = true;
  const play = await browser.play().start();
  await flush();
  assert.equal(await play.sync.beforeStateLoad(), false);
  play.save('further');
  await play.minute();
  assert.deepEqual(contents(server), []);
  server.failPosts = false;
  assert.equal(await play.sync.beforeStateLoad(), true);
  assert.deepEqual(contents(server), ['weeks of play']);
  play.save('an old state\'s');
  await play.exit();
  assert.deepEqual(contents(server), ['an old state\'s', 'weeks of play']);
  assert.equal(await play.sync.beforeStateLoad(), true, 'nothing is held any more');

  // Also without a state: it goes first, then the play's own.
  const second = fakeServer();
  const again = fakeBrowser(second);
  again.files.set(FILE, { data: bytes('weeks of play'), mtime: 500 });
  second.failPosts = true;
  const next = await again.play().start();
  await flush();
  second.failPosts = false;
  next.save('further');
  await next.exit();
  assert.deepEqual(contents(second), ['further', 'weeks of play']);
});

test('a start that was not compared: loading a state copies what the browser had first', async (t) => {
  t.mock.method(console, 'error', () => {});
  const server = fakeServer();
  const browser = fakeBrowser(server);
  let play = await browser.play().start();
  play.save('a');
  await play.minute();
  play.save('b');
  play.close();
  server.fail = true;
  play = await browser.play().start();
  assert.equal(await play.sync.beforeStateLoad(), false);
  server.fail = false;
  assert.equal(await play.sync.beforeStateLoad(), true);
  assert.deepEqual(contents(server), ['b']);
  play.save('an old state\'s');
  play.close();
  await browser.play().start();
  assert.deepEqual(contents(server), ['an old state\'s', 'b']);

  // A disk that does not answer holds the state up for a while only.
  const slow = fakeBrowser(server);
  slow.files.set(FILE, { data: bytes('other'), mtime: 5 });
  server.fail = true;
  play = await slow.play().start();
  server.fail = false;
  server.hold = new Promise(() => {});
  assert.equal(await play.sync.beforeStateLoad({ timeoutMs: 5 }), false);
});

test('a play that ends on what an older copy holds goes on from that copy; none is pushed out', async () => {
  const server = fakeServer();
  const browser = fakeBrowser(server);
  let play;
  for (const value of ['1', '2', '3', '4', '5']) {
    play = await browser.play().start();
    play.save(value);
    await play.exit();
  }
  // Closed at once, then the same with the minute's copy.
  play = await browser.play().start();
  play.save('4');
  play.close();
  play = await browser.play().start();
  assert.equal(play.loaded, '4');
  assert.deepEqual(contents(server), ['4', '5', '3', '2', '1']);
  play.save('3');
  await play.minute();
  assert.deepEqual(contents(server), ['3', '4', '5', '2', '1']);
  play.save('6');
  await play.exit();
  assert.deepEqual(contents(server), ['6', '3', '4', '5', '2'], 'the copy gone back to is not replaced');

  // After a copy of its own: that one stays, and takes what comes next.
  play = await browser.play().start();
  play.save('7');
  await play.minute();
  play.save('3');
  await play.minute();
  assert.deepEqual(contents(server), ['3', '7', '6', '4', '5']);
  play.save('8');
  await play.minute();
  assert.deepEqual(contents(server), ['8', '3', '6', '4', '5'], 'one copy per play');
  play.save('3');
  play.close();
  await browser.play().start();
  assert.deepEqual(contents(server), ['3', '8', '6', '4', '5']);
  play = await browser.play().start();
  play.save('2');
  await play.exit();

  // Without the note: the newer file starts the game, whoever has it.
  browser.links.clear();
  browser.files.set(FILE, { data: bytes('2'), mtime: ++server.clock });
  play = await browser.play().start();
  assert.equal(play.loaded, '2');
  assert.deepEqual(contents(server), ['2', '3', '8', '6', '4']);
});

test('nothing a start asked for changes the disk or the notes after the time limit', async (t) => {
  t.mock.method(console, 'error', () => {});
  const late = async (server, play, hold) => {
    let answer;
    server[hold] = new Promise((resolve) => { answer = resolve; });
    const posts = server.posts.length;
    await play.start({ timeoutMs: 5 });
    server[hold] = null;
    answer();
    for (let i = 0; i < 20; i++) await flush();
    assert.equal(server.posts.length, posts + 1, 'the running game\'s own copy of what the browser held');
    assert.equal(text(play.browser.files.get(FILE).data), 'later', 'the running game\'s file is left alone');
  };
  for (const hold of ['hold', 'holdPosts']) {
    const server = fakeServer();
    const browser = fakeBrowser(server);
    let play = await browser.play('a').start();
    play.save('first');
    await play.exit();
    browser.files.set(FILE, { data: bytes('later'), mtime: ++server.clock });
    await late(server, Object.assign(browser.play('a'), { browser }), hold);
    assert.deepEqual(contents(server, 'a'), ['later'], hold);

    // The other game's list comes late.
    play = await fakeBrowser(server).play('b').start();
    play.save('b');
    await play.exit();
    browser.files.set(FILE, { data: bytes('later'), mtime: ++server.clock });
    browser.links.delete(`lobby240p.battery.${NAME}`);
    await late(server, Object.assign(browser.play('b'), { browser }), hold);
    assert.deepEqual([contents(server, 'a'), contents(server, 'b')], [['later'], ['later', 'b']], hold);
  }
});

// ---------- the same, third round ----------

test('after a start that failed, EXIT stores what the browser held and the new save, and replaces no copy', async (t) => {
  t.mock.method(console, 'error', () => {});
  const server = fakeServer();
  const browser = fakeBrowser(server);
  browser.files.set(FILE, { data: bytes('weeks of play'), mtime: 500 });
  server.fail = true;
  let play = await browser.play().start();
  play.save('a new game in the same slot');
  assert.equal(await play.exit(), false, 'still not on disk: it says so');
  server.fail = false;
  assert.equal(await play.exit(), true);
  assert.deepEqual(contents(server), ['a new game in the same slot', 'weeks of play']);

  // Another browser's copy, which this start has not seen, stays.
  const other = fakeBrowser(server);
  other.files.set(FILE, { data: bytes('an old save'), mtime: 5 });
  server.fail = true;
  play = await other.play().start();
  server.fail = false;
  assert.equal(await play.exit(), true);
  assert.deepEqual(contents(server), ['a new game in the same slot', 'weeks of play', 'an old save']);
  play.save('played on');
  assert.equal(await play.exit(), true);
  assert.deepEqual(contents(server), ['played on', 'a new game in the same slot', 'weeks of play', 'an old save']);
});

test('another game\'s save that cannot be stored does not hold up this game\'s own copies', async (t) => {
  t.mock.method(console, 'error', () => {});
  const server = fakeServer();
  const browser = fakeBrowser(server);
  let play = await browser.play('a').start();
  play.save('a');
  play.close();
  const real = server.fetch;
  let damaged = true;
  server.fetch = (url, init) => (damaged && new URLSearchParams(url.split('?')[1]).get('rom') === 'a' ? new Response('{}', { status: 409 }) : real(url, init));
  play = await browser.play('b').start();
  play.save('b');
  assert.equal(await play.exit(), false, 'the other\'s is not stored: it says so');
  assert.deepEqual([play.sync.unstored(), play.sync.heldOther(), play.failed], [{ own: false, other: 'a' }, 'a', 'a'], 'by its name');
  assert.deepEqual(contents(server, 'b'), ['b']);
  damaged = false;
  assert.equal(await play.exit(), true);
  assert.deepEqual([contents(server, 'a'), contents(server, 'b')], [['a'], ['b']]);
});

test('a request without an answer: another game\'s holds up nothing, this game\'s own is given up and tried again', async (t) => {
  t.mock.method(console, 'error', () => {});
  const server = fakeServer();
  const browser = fakeBrowser(server);
  let play = await browser.play('a').start();
  play.save('a');
  play.close();
  const real = server.fetch;
  let silent = 'a';
  const asked = [];
  server.fetch = (url, init) => {
    if (new URLSearchParams(url.split('?')[1]).get('rom') !== silent) return real(url, init);
    asked.push(silent);
    return new Promise((resolve, reject) => { init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))); });
  };
  const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
  play = await browser.play('b', { copyTimeoutMs: 40 }).start();
  play.save('b');
  assert.equal(await play.exit(), false);
  assert.deepEqual([play.sync.unstored(), contents(server, 'b'), asked], [{ own: false, other: 'a' }, ['b'], ['a']]);
  assert.equal(await play.exit(), false);
  assert.equal(asked.length, 2, 'asked anew');
  silent = null;
  assert.equal(await play.exit(), true);
  assert.deepEqual([contents(server, 'a'), play.sync.heldOther()], [['a'], null]);

  silent = 'b';
  play.save('b 2');
  assert.equal(await play.exit(), false);
  assert.deepEqual(play.sync.unstored(), { own: true, other: null });
  silent = null;
  assert.equal(await play.exit(), true);
  assert.deepEqual(contents(server, 'b'), ['b 2']);
  await wait(50);
  assert.equal(play.errors.length, 2, 'said once for each game');
});

test('a start that waits in vain for another game\'s copies names that game', async (t) => {
  t.mock.method(console, 'error', () => {});
  const server = fakeServer();
  const browser = fakeBrowser(server);
  let play = await browser.play('b').start();
  play.save('b');
  await play.exit();
  play = await browser.play('a').start();
  play.save('a');
  play.close();
  const real = server.fetch;
  let silent = 'a';
  server.fetch = (url, init) => (new URLSearchParams(url.split('?')[1]).get('rom') === silent ? new Promise(() => {}) : real(url, init));
  play = await browser.play('b', { copyTimeoutMs: 20 }).start({ timeoutMs: 5 });
  assert.deepEqual([play.errors.length, play.failed], [1, 'a']);
  silent = 'b';
  play = await browser.play('b', { copyTimeoutMs: 20 }).start({ timeoutMs: 5 });
  assert.deepEqual([play.errors.length, play.failed], [1, null], 'its own copies: no name');
});

test('after the clock was set back, play from a copy gone back to still goes on', async () => {
  const server = fakeServer();
  const client = SavesClient.create(server.fetch);
  const browser = fakeBrowser(server);
  let play;
  server.clock = 1e9;
  for (const value of ['one', 'two']) {
    play = await browser.play().start();
    play.save(value);
    await play.exit();
  }
  server.clock = 5000;
  await client.useBattery({ systemId: 'snes', romPath: 'zelda' }, server.copies('zelda')[1].id);
  play = await browser.play().start();
  assert.equal(play.loaded, 'one');
  play.save('one and a half');
  play.close();
  play = await browser.play().start();
  assert.equal(play.loaded, 'one and a half');
  assert.deepEqual(contents(server), ['one and a half', 'one', 'two']);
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

test('a renamed game starts with the save made under its old name, in any browser', async () => {
  const server = fakeServer();
  const first = fakeBrowser(server);
  let play = await first.play('old').start();
  play.save('hero');
  await play.exit();
  await server.join('old', 'new');
  const renamed = { filePath: '/data/saves/Snes9x/Zelda (USA).srm', fileName: 'Zelda (USA).sfc' };
  for (const browser of [first, fakeBrowser(server)]) {
    play = await browser.play('new', renamed).start();
    assert.equal(play.loaded, 'hero');
    assert.equal(await play.exit(), true);
    assert.deepEqual(contents(server, 'new'), ['hero'], 'the same save makes no second copy');
  }
  play = await first.play('new', renamed).start();
  play.save('hero 2');
  await play.exit();
  play = await fakeBrowser(server).play('new', renamed).start();
  assert.equal(play.loaded, 'hero 2');
  assert.deepEqual(contents(server, 'new'), ['hero 2', 'hero']);
});

test('a joined game whose ROM kept its name inside the ZIP goes on from the browser\'s save', async () => {
  const server = fakeServer();
  const browser = fakeBrowser(server);
  const rom = { fileName: 'Zelda.sfc' };
  let play = await browser.play('old', rom).start();
  play.save('hero');
  await play.minute();
  play.save('last minute');
  play.close();
  await server.join('old', 'new');
  play = await browser.play('new', rom).start();
  assert.equal(play.loaded, 'last minute');
  await play.exit();
  assert.deepEqual(contents(server, 'new'), ['last minute']);
  assert.deepEqual(contents(server, 'old'), [], 'the old name gets no saves again');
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
  assert.equal(await play.exit(), true);
  assert.deepEqual([contents(server), play.errors.length, play.timers.length], [['changed', 'mine'], 1, 1], 'not compared: copied, nothing replaced');

  // It answers after the game has started: too late to touch its files.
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

test('once an arcade cheat was on, the scores of this play are not written: the ones before stay (1.2)', async () => {
  const key = 'fbneo-cheat-0-dkong-Infinite_Lives';
  const play = () => {
    const made = arcadeEmulator({ writes: { 'dkong.hi': 'cheated' } });
    made.files.set('/data/saves/FinalBurn Neo/fbneo/dkong.hi', bytes('honest'));
    Object.assign(made.emulator.gameManager, { getCoreOptions: () => `${key}|0 - Disabled; 0 - Disabled|1 - Enabled`, setVariable() {} });
    const adapter = EmulatorAdapter.create(() => made.emulator);
    adapter.noteCheats();
    return { ...made, adapter, score: () => text(made.files.get('/data/saves/FinalBurn Neo/fbneo/dkong.hi')) };
  };
  const honest = play();
  honest.emulator.gameManager.setVariable(key, '0 - Disabled');
  assert.equal(await honest.adapter.storeSaveFiles(), true);
  assert.equal(honest.score(), 'cheated', 'no cheat was on: written as ever');

  for (const cheat of [
    ({ adapter }) => { adapter.setArcadeCheat(key, '1 - Enabled'); adapter.setArcadeCheat(key, '0 - Disabled'); },
    ({ emulator }) => emulator.gameManager.setVariable(key, '1 - Enabled'), // EmulatorJS's own menu
    ({ adapter }) => adapter.markCheated(), // a marked state
  ]) {
    const made = play();
    cheat(made);
    let exit;
    made.emulator.on = (event, listener) => { exit = listener; };
    made.adapter.keepSavesMounted();
    assert.equal(await made.adapter.storeSaveFiles(), true, 'nothing to report');
    exit();
    assert.equal(made.score(), 'honest');
    assert.equal(made.adapter.isGameClosed(), false);
  }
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

test('an arcade game that cannot be closed still leaves, and says that its scores are not stored', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { emulator } = arcadeEmulator();
  emulator.Module.callMain = () => { throw new Error('aborted'); };
  assert.equal(await EmulatorAdapter.create(() => emulator).storeSaveFiles(), false);
  assert.equal(await EmulatorAdapter.create(() => emulator).storeSaveFiles(), false, 'also when asked again');
  const other = arcadeEmulator().emulator;
  delete other.Module;
  const adapter = EmulatorAdapter.create(() => other);
  assert.deepEqual([await adapter.storeSaveFiles(), adapter.isGameClosed()], [false, false], 'an EmulatorJS without the command: the game goes on');
});

test('the page\'s two adapters close an arcade game once', async () => {
  const { emulator, calls } = arcadeEmulator();
  let exit;
  emulator.on = (event, listener) => { exit = listener; };
  EmulatorAdapter.create(() => emulator).keepSavesMounted();
  await EmulatorAdapter.create(() => emulator).storeSaveFiles();
  exit();
  assert.equal(calls.filter(([name]) => name === 'main').length, 1);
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

test('going back to an arcade copy without a score file takes the later score out; it is kept in another copy', async () => {
  const server = fakeServer();
  const files = new Map();
  const links = new Map();
  const storage = { getItem: (key) => links.get(key) ?? null, setItem: (key, value) => links.set(key, value) };
  const game = { systemId: 'arcade', romPath: 'dkong', name: 'dkong' };
  const play = async (writes) => {
    const { emulator } = arcadeEmulator({ files, writes });
    emulator.gameManager.FS.unlink = (path) => files.delete(path);
    const sync = BatterySaves.create({ game, client: SavesClient.create(server.fetch), adapter: EmulatorAdapter.create(() => emulator), storage, timers: { setTimeout, clearTimeout, setInterval: () => 1 } });
    await sync.beforeStart();
    const found = [...files.keys()].map((name) => name.split('/').pop()).sort();
    sync.gameStarted();
    await sync.leave();
    return found;
  };
  files.set('/data/saves/FinalBurn Neo/fbneo/dkongjr.hi', bytes('other'));
  await play({ 'dkong.nv': 'board' });
  links.clear(); // the score reaches the browser alone
  files.set('/data/saves/FinalBurn Neo/fbneo/dkong.hi', bytes('900'));
  await SavesClient.create(server.fetch).useBattery(game, server.copies('dkong')[0].id);
  assert.deepEqual(await play({}), ['dkong.nv', 'dkongjr.hi']);
  assert.deepEqual(server.copies('dkong').map((copy) => copy.files.map((file) => file.name.split('/').pop())), [['dkong.nv'], ['dkong.hi', 'dkong.nv']]);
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
  assert.equal(server.posts.length, 2, 'what the browser had, and this play');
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
  times.set(path('NPJH50045A'), 2); // the clock was set back: older than the other's
  times.set(path('ULUS10045Data'), 1);
  assert.deepEqual(adapter.gameSaveFiles().map((file) => file.name), [`${PSP}/NPJH50045A/MAIN.DAT`]);
});
