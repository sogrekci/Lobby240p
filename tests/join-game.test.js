'use strict';

// A lost game joined with the file it is now: saves, collections, settings,
// history (system/joinGame.js, saveStore.join, POST /api/lost-games/join, 1.2).

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { closeServer } = require('./helpers/closeServer');

const TEMP_ROOT = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lobby240p-join-')));
const ROMS = path.join(TEMP_ROOT, 'games', 'roms');
fs.mkdirSync(ROMS, { recursive: true });
process.env.LOBBY240P_TEST_ARCHIVE_ROOT = TEMP_ROOT;

const { createDataStore } = require('../system/dataStore');
const { createSaveStore, gameFolder } = require('../system/saveStore');
const LibraryState = require('../system/js/libraryState');
const Collections = require('../system/js/customCollections');
const conf = require('../system/js/settingsConf');
const { server, HOST } = require('../system/server');

let baseUrl;
test.before(async () => {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, HOST, resolve);
  });
  baseUrl = `http://${HOST}:${server.address().port}`;
});
test.after(async () => {
  await closeServer(server);
  fs.rmSync(TEMP_ROOT, { recursive: true, force: true });
});
test.beforeEach(() => {
  for (const folder of ['settings', 'saves', 'games/roms']) fs.rmSync(path.join(TEMP_ROOT, folder), { recursive: true, force: true });
  fs.mkdirSync(path.join(ROMS, 'snes'), { recursive: true });
});

const OLD = { systemId: 'snes', romPath: '/games/roms/snes/Game.sfc' };
const NEW = { systemId: 'snes', romPath: '/games/roms/snes/Game (USA).sfc' };
const args = (game) => [game.systemId, game.romPath];
const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const setting = (name, value) => write(path.join(TEMP_ROOT, 'settings', name), typeof value === 'string' ? value : JSON.stringify(value));
const readSetting = (name) => fs.readFileSync(path.join(TEMP_ROOT, 'settings', name), 'utf8');
const folderOf = (game) => path.join(TEMP_ROOT, 'saves', gameFolder(...args(game)));
const SCREEN = { screenshot: Buffer.from('png'), screenshotType: 'png' };

function disk(overrides = {}) {
  let time = 1000;
  const dataStore = { ...createDataStore(TEMP_ROOT), ...overrides };
  return createSaveStore({ dataStore, now: () => ++time });
}
const states = async (store, game) => Promise.all(store.list(...args(game)).states
  .map(async (entry) => `${entry.kind} ${await store.readState(...args(game), entry.id)}`));
const batteries = (store, game) => store.list(...args(game)).battery.map((entry) => String(store.readBattery(...args(game), entry.id)));
const battery = (text, name = 'Snes9x/Game.srm') => ({ files: [{ name, data: Buffer.from(text) }] });

test('every save comes over; the newer autosave stays one, the older becomes a state; the old folder goes', async () => {
  for (const newerIsOld of [true, false]) {
    fs.rmSync(path.join(TEMP_ROOT, 'saves'), { recursive: true, force: true });
    const store = disk();
    const [first, second] = newerIsOld ? [NEW, OLD] : [OLD, NEW];
    for (const [game, name] of [[first, 'first'], [second, 'second']]) {
      await store.saveState(...args(game), { state: Buffer.from(`${name} auto`), kind: 'autosave', ...SCREEN });
      await store.saveState(...args(game), { state: Buffer.from(`${name} state`) });
      await store.saveSav(...args(game), { data: Buffer.from(`${name} sav`), fileName: 'a.srm' });
      await store.saveBattery(...args(game), battery(name));
    }
    assert.deepEqual(await store.join(OLD, NEW), { saves: 4 });
    assert.deepEqual(await states(store, NEW), ['manual second state', 'autosave second auto', 'manual first state', 'manual first auto']);
    assert.deepEqual(batteries(store, NEW), newerIsOld ? ['second', 'first'] : ['first', 'second'], 'the old game\'s own save is in use');
    const list = store.list(...args(NEW));
    assert.equal(list.savs.length, 2);
    assert.deepEqual(list.joined, [args(OLD)]);
    for (const entry of list.states.filter((item) => item.screenshot)) {
      assert.equal(String(store.readScreenshot(...args(NEW), entry.id).data), 'png');
    }
    assert.deepEqual(list.battery.map((entry) => !!entry.moved), [true, false]);
    assert.equal(fs.existsSync(folderOf(OLD)), false);
    assert.deepEqual(store.listGames().games.map(([, romPath]) => romPath), [NEW.romPath]);
  }
});

test('a game started under its new name goes on from the old save after the joining, and keeps the other', async () => {
  const store = disk();
  for (const text of ['real 1', 'real 2', 'real 3']) await store.saveBattery(...args(OLD), battery(text));
  await store.useBattery(...args(OLD), store.list(...args(OLD)).battery[1].id); // gone back to
  await store.saveBattery(...args(NEW), battery('empty', 'Snes9x/Game (USA).srm'));
  await store.join(OLD, NEW);
  assert.deepEqual(batteries(store, NEW), ['real 2', 'empty', 'real 3', 'real 1']);
  // The browser still has the new name's save: it does not come back.
  const { entry, existing } = await store.saveBattery(...args(NEW), { ...battery('empty', 'Snes9x/Game (USA).srm'), at: 1 });
  assert.equal(existing, true);
  assert.equal(batteries(store, NEW)[0], 'real 2');
  await store.useBattery(...args(NEW), entry.id);
  assert.deepEqual(batteries(store, NEW).slice(0, 2), ['empty', 'real 2'], 'the user may choose it');

  const THIRD = { ...OLD, romPath: '/games/roms/snes/Game (Europe).sfc' };
  await store.saveBattery(...args(THIRD), battery('third'));
  await store.saveBattery(...args(NEW), battery('played on'));
  await store.join(THIRD, NEW);
  assert.equal(batteries(store, NEW)[0], 'third', 'also in a game that was joined before');
});

test('more saves than are kept all stay; a new one then replaces only the oldest', async () => {
  const store = disk();
  for (const game of [OLD, NEW]) {
    for (let number = 0; number < 5; number++) {
      await store.saveBattery(...args(game), battery(`${game.romPath.length} ${number}`));
      await store.saveSav(...args(game), { data: Buffer.from(`${number}`) });
    }
    for (let number = 0; number < 3; number++) await store.saveState(...args(game), { state: Buffer.from(`${number}`), keep: 3 });
  }
  await store.join(OLD, NEW);
  const counts = () => { const list = store.list(...args(NEW)); return [list.battery.length, list.savs.length, list.states.length]; };
  assert.deepEqual(counts(), [10, 10, 6]);
  await store.saveBattery(...args(NEW), battery('next'));
  await store.saveSav(...args(NEW), { data: Buffer.from('next') });
  await store.saveState(...args(NEW), { state: Buffer.from('next'), keep: 3 });
  assert.deepEqual(counts(), [10, 10, 6]);
  assert.equal(batteries(store, NEW)[0], 'next');
});

test('a disk that fails at any write or removal loses nothing, and the same call finishes', async () => {
  for (const method of ['writeFile', 'writeText', 'removeFile']) {
    for (let failAt = 1; failAt <= 12; failAt++) {
      fs.rmSync(path.join(TEMP_ROOT, 'saves'), { recursive: true, force: true });
      const store = disk();
      for (const [game, name] of [[NEW, 'new'], [OLD, 'old']]) {
        await store.saveState(...args(game), { state: Buffer.from(`${name} auto`), kind: 'autosave', ...SCREEN });
        await store.saveState(...args(game), { state: Buffer.from(`${name} state`) });
        await store.saveBattery(...args(game), battery(name));
      }
      let calls = 0;
      const real = createDataStore(TEMP_ROOT);
      const failing = disk({ [method]: (...values) => {
        if (++calls === failAt) throw new Error('disk full');
        return real[method](...values);
      } });
      const failed = await failing.join(OLD, NEW).then(() => false, () => true);
      if (failed) await store.join(OLD, NEW);
      const label = `${method} ${failAt}`;
      assert.deepEqual((await states(store, NEW)).sort(), ['autosave old auto', 'manual new auto', 'manual new state', 'manual old state'], label);
      assert.deepEqual(batteries(store, NEW), ['old', 'new'], label);
      assert.equal(store.list(...args(OLD)).states.length, 0, label);
      if (!failed) break;
    }
  }
});

test('a file that is not Lobby240p\'s stays; a damaged index stops before anything', async () => {
  const store = disk();
  await store.saveSav(...args(OLD), { data: Buffer.from('sav') });
  write(path.join(folderOf(OLD), 'sav', 'mine.txt'), 'mine');
  await store.join(OLD, NEW);
  assert.deepEqual(fs.readdirSync(folderOf(OLD)), ['sav']);
  assert.deepEqual(fs.readdirSync(path.join(folderOf(OLD), 'sav')), ['mine.txt']);

  await store.saveSav(...args(OLD), { data: Buffer.from('sav 2') });
  write(path.join(folderOf(NEW), 'index.json'), '{');
  await assert.rejects(store.join(OLD, NEW), { code: 'damaged-index' });
  assert.equal(store.list(...args(OLD)).savs.length, 1);
  assert.deepEqual(await store.join({ systemId: 'nes', romPath: '/games/roms/nes/None.nes' }, OLD), { saves: 0 });
});

test('histories are added up, Favorite is kept and the selection follows', () => {
  const key = (game) => LibraryState.createGameKey(...args(game));
  const state = (games, selection = null) => ({ version: 4, selection, games: Object.fromEntries(games.map((game) => [key(game), game])) });
  const joined = LibraryState.joinGames(state([
    { ...OLD, lastPlayed: 50, playCount: 3, playTime: 100, months: { '2026-11': [2, 60], '2026-12': [1, 40] }, favorite: true },
    { ...NEW, lastPlayed: 90, playCount: 1, playTime: 10, months: { '2026-12': [1, 10] } },
  ], { systemId: 'auto-favorites', romPath: OLD.romPath, gameSystemId: 'snes' }), OLD, NEW);
  assert.deepEqual(joined.games, { [key(NEW)]: {
    ...NEW, lastPlayed: 90, playCount: 4, playTime: 110, months: { '2026-11': [2, 60], '2026-12': [2, 50] }, favorite: true,
  } });
  assert.deepEqual(joined.selection, { systemId: 'auto-favorites', romPath: NEW.romPath, gameSystemId: 'snes' });
  assert.deepEqual(LibraryState.joinGames(joined, OLD, NEW), joined, 'nothing is counted twice');

  const other = { systemId: 'sfc', romPath: '/games/roms/sfc/Game.sfc' };
  const moved = LibraryState.joinGames(state([{ ...OLD, favorite: true }], OLD), OLD, other);
  assert.deepEqual(moved.games, { [key(other)]: { ...other, favorite: true } });
  assert.deepEqual(moved.selection, other);
});

test('a collection has the game once, in its old place', () => {
  const other = ['nes', '/games/roms/nes/Other.nes'];
  const doc = { version: 1, collections: [
    { id: 'a', name: 'A', games: [args(OLD), other] }, { id: 'b', name: 'B', games: [args(OLD), other, args(NEW)] }, { id: 'c', name: 'C', games: [other] }] };
  const result = Collections.replaceGame(doc, args(OLD), args(NEW));
  assert.deepEqual(result.collections.map((collection) => collection.games), [[args(NEW), other], [other, args(NEW)], [other]]);
});

test('settings keep their place and comments; the new name\'s own win', () => {
  const model = conf.parseConf('# mine\nsnes["Game.sfc"].player.shader=crt\nsnes["Game.sfc"].saves.keepStates=5\nsnes["Else.sfc"].player.shader=a\nsnes["New.sfc"].player.shader=b\n');
  conf.moveScope(model, (scope) => scope.gamePath === 'Game.sfc', conf.gameScope('snes', 'New.sfc'));
  assert.equal(conf.serializeConf(model), '# mine\nsnes["New.sfc"].saves.keepStates=5\nsnes["Else.sfc"].player.shader=a\nsnes["New.sfc"].player.shader=b\n');
});

async function join(from, to) {
  const response = await fetch(`${baseUrl}/api/lost-games/join`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from, to }),
  });
  return [response.status, await response.json()];
}

async function lostGame() {
  await disk().saveSav(...args(OLD), { data: Buffer.from('sav') });
  write(path.join(ROMS, 'snes', 'Game (USA).sfc'), 'game');
  setting('library-state.json', { version: 4, selection: null, games: { a: { ...OLD, lastPlayed: 5, playCount: 2 } } });
  setting('collections.json', { version: 1, collections: [{ id: 'a', name: 'A', games: [args(OLD)] }] });
  setting('lobby240p.conf', '# mine\nsnes["Game.sfc"].player.shader=none\n');
}

test('the server joins a lost game with a file that matches it, and it is lost no more', async () => {
  await lostGame();
  assert.deepEqual(await join(OLD, NEW), [200, { saves: 1 }]);
  assert.deepEqual(Object.values(JSON.parse(readSetting('library-state.json')).games), [{ ...NEW, lastPlayed: 5, playCount: 2 }]);
  assert.deepEqual(JSON.parse(readSetting('collections.json')).collections[0].games, [args(NEW)]);
  assert.equal(readSetting('lobby240p.conf'), '# mine\nsnes["Game (USA).sfc"].player.shader=none\n');
  assert.equal(disk().list(...args(NEW)).savs.length, 1);
  assert.deepEqual((await (await fetch(`${baseUrl}/api/lost-games`)).json()).games, []);
  assert.equal((await join(OLD, NEW))[0], 409, 'not lost any more');
});

test('the server refuses what is not a lost game and a file that matches it', async () => {
  await lostGame();
  write(path.join(ROMS, 'snes', 'Another.sfc'), 'other');
  for (const to of [{ ...NEW, romPath: '/games/roms/snes/Another.sfc' }, { ...NEW, romPath: '/games/roms/snes/Gone (USA).sfc' }, { ...NEW, systemId: 'nes' }, OLD]) {
    assert.equal((await join(OLD, to))[0], 409, to.romPath);
  }
  for (const to of [null, { systemId: 'snes' }, { systemId: 'snes', romPath: '/games/../../etc' }]) assert.equal((await join(OLD, to))[0], 400);
  write(path.join(ROMS, 'snes', 'Game.sfc'), 'there again');
  assert.equal((await join(OLD, NEW))[0], 409);
  assert.equal((await fetch(`${baseUrl}/api/lost-games/join`)).status, 405);
  assert.equal(disk().list(...args(OLD)).savs.length, 1);
});

test('a document that cannot be used stops the joining before anything moves', async () => {
  await lostGame();
  setting('collections.json', '{');
  const [status, body] = await join(OLD, NEW);
  assert.deepEqual([status, body.code], [409, 'damaged']);
  assert.equal(disk().list(...args(OLD)).savs.length, 1);
  assert.match(readSetting('library-state.json'), /Game\.sfc/);
});
