'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const LibraryState = require('../system/js/libraryState');

function memoryStorage(initialValue = null, options = {}) {
  let value = initialValue;
  let writes = 0;
  return {
    getItem() { return value; },
    setItem(_key, nextValue) {
      writes++;
      if (options.writeThrows) throw new Error('write denied');
      value = nextValue;
    },
    read() { return value; },
    writes() { return writes; },
  };
}

test('v2 migrates to the current schema without losing selection or aggregate play history', () => {
  const romPath = '/games/roms/nes/Played.zip';
  const key = LibraryState.createGameKey('nes', romPath);
  const storage = memoryStorage(JSON.stringify({
    version: 2,
    selection: { systemId: 'nes', romPath },
    games: {
      [key]: { systemId: 'nes', romPath, lastPlayed: 2000, playCount: 3 },
    },
  }));
  const state = LibraryState.createLibraryState(storage);

  assert.deepEqual(state.load(), {
    version: 4,
    selection: { systemId: 'nes', romPath },
    games: {
      [key]: { systemId: 'nes', romPath, lastPlayed: 2000, playCount: 3 },
    },
  });
  assert.equal(state.isFavorite('nes', romPath), false);
  assert.equal(JSON.parse(storage.read()).version, 4);
  assert.ok(storage.writes() >= 1);
});

test('v2 migration write failure remains usable and malformed v2 falls back safely', () => {
  const romPath = '/games/roms/gb/Game.gb';
  const valid = JSON.stringify({
    version: 2,
    selection: { systemId: 'gb', romPath },
    games: {},
  });
  const unavailable = LibraryState.createLibraryState(memoryStorage(valid, { writeThrows: true }));
  assert.deepEqual(unavailable.getSelection(), { systemId: 'gb', romPath });

  const malformed = LibraryState.createLibraryState(memoryStorage(JSON.stringify({
    version: 2,
    selection: { systemId: 123, romPath: [] },
    games: {
      bad: { systemId: 'gb', romPath: '/games/../system/index.html', favorite: true },
    },
  })));
  assert.deepEqual(malformed.load(), { version: 4, selection: null, games: {} });
});

test('an unplayed favorite persists and library identities remain separate', () => {
  const storage = memoryStorage();
  const state = LibraryState.createLibraryState(storage);
  const sharedPath = '/games/demo/demogame.zip';

  assert.equal(state.setFavorite('nes', sharedPath, true), true);
  assert.equal(state.setFavorite('snes', sharedPath, true), true);
  assert.equal(state.isFavorite('nes', sharedPath), true);
  assert.equal(state.isFavorite('snes', sharedPath), true);

  const reloaded = LibraryState.createLibraryState(storage);
  assert.equal(reloaded.isFavorite('nes', sharedPath), true);
  assert.equal(reloaded.getFavoriteGames().length, 2);
  assert.deepEqual(reloaded.load().games[LibraryState.createGameKey('nes', sharedPath)], {
    systemId: 'nes', romPath: sharedPath, favorite: true,
  });
});

test('favorite and play aggregates coexist without corrupting one another', () => {
  const storage = memoryStorage();
  const state = LibraryState.createLibraryState(storage);
  const romPath = '/games/roms/nes/History.zip';

  state.recordPlay('nes', romPath, 1000);
  state.setFavorite('nes', romPath, true);
  state.recordPlay('nes', romPath, 2000);
  assert.deepEqual(state.load().games[LibraryState.createGameKey('nes', romPath)], {
    systemId: 'nes', romPath, lastPlayed: 2000, playCount: 2, favorite: true,
    months: { [LibraryState.monthKey(2000)]: [2, 0] },
  });

  state.setFavorite('nes', romPath, false);
  assert.deepEqual(state.load().games[LibraryState.createGameKey('nes', romPath)], {
    systemId: 'nes', romPath, lastPlayed: 2000, playCount: 2,
    months: { [LibraryState.monthKey(2000)]: [2, 0] },
  });
});

test('unfavoriting an unplayed game removes only its empty aggregate record', () => {
  const storage = memoryStorage();
  const state = LibraryState.createLibraryState(storage);
  const romPath = '/games/roms/nes/Unplayed.zip';
  state.setFavorite('nes', romPath, true);
  assert.equal(state.toggleFavorite('nes', romPath), false);
  assert.deepEqual(state.load().games, {});
});

test('invalid favorite identities and storage failures are non-fatal', () => {
  const storage = memoryStorage();
  const state = LibraryState.createLibraryState(storage);
  assert.equal(state.setFavorite('', '/games/roms/nes/Game.zip', true), false);
  assert.equal(state.setFavorite('nes', '/games/../system/index.html', true), false);
  assert.equal(state.setFavorite('nes', '/games/roms/nes/Game.zip', 'yes'), false);
  assert.equal(state.toggleFavorite('nes', '/Users/person/Game.zip'), null);
  assert.equal(storage.read(), null);

  const unavailable = LibraryState.createLibraryState(memoryStorage(null, { writeThrows: true }));
  assert.equal(unavailable.setFavorite('nes', '/games/roms/nes/Game.zip', true), false);
  assert.equal(unavailable.toggleFavorite('nes', '/games/roms/nes/Game.zip'), null);
  assert.equal(unavailable.isFavorite('nes', '/games/roms/nes/Game.zip'), false);
});
