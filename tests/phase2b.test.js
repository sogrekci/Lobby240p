'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const LibraryState = require('../system/js/libraryState');

function memoryStorage(initialValue = null, options = {}) {
  let value = initialValue;
  let writes = 0;
  return {
    getItem() {
      if (options.readThrows) throw new Error('read denied');
      return value;
    },
    setItem(_key, nextValue) {
      writes++;
      if (options.writeThrows) throw new Error('write denied');
      value = nextValue;
    },
    read() { return value; },
    writes() { return writes; },
  };
}

test('v1 selection migrates to the current schema and write-back failure does not block use', () => {
  const v1 = JSON.stringify({
    version: 1,
    selection: { systemId: 'nes', romPath: '/games/roms/nes/Game.zip' },
  });
  const storage = memoryStorage(v1);
  const state = LibraryState.createLibraryState(storage);
  assert.deepEqual(state.load(), {
    version: 4,
    selection: { systemId: 'nes', romPath: '/games/roms/nes/Game.zip' },
    games: {},
  });
  assert.equal(JSON.parse(storage.read()).version, 4);
  assert.equal(storage.writes(), 1);

  const unavailable = LibraryState.createLibraryState(memoryStorage(v1, { writeThrows: true }));
  assert.deepEqual(unavailable.getSelection(), {
    systemId: 'nes',
    romPath: '/games/roms/nes/Game.zip',
  });
});

test('malformed v1, normal current state, and unknown future versions are handled safely', () => {
  const malformedV1 = LibraryState.createLibraryState(memoryStorage(JSON.stringify({
    version: 1,
    selection: { systemId: 123, romPath: [] },
  })));
  assert.deepEqual(malformedV1.load(), { version: 4, selection: null, games: {} });

  const key = LibraryState.createGameKey('nes', '/games/roms/nes/Game.zip');
  const current = LibraryState.createLibraryState(memoryStorage(JSON.stringify({
    version: 4,
    selection: { systemId: 'nes', romPath: '/games/roms/nes/Game.zip' },
    games: {
      [key]: {
        systemId: 'nes', romPath: '/games/roms/nes/Game.zip',
        lastPlayed: 1000, playCount: 2,
      },
      broken: { systemId: 'nes', romPath: '/games/../system/index.html', lastPlayed: -1, playCount: 1 },
    },
  })));
  assert.equal(current.getRecentGames(10).length, 1);

  const future = LibraryState.createLibraryState(memoryStorage(JSON.stringify({ version: 99 })));
  assert.deepEqual(future.load(), { version: 4, selection: null, games: {} });
});

test('recordPlay increments aggregates while preserving selection and separate identities', () => {
  const storage = memoryStorage(JSON.stringify({
    version: 4,
    selection: { systemId: 'gb', romPath: '/games/roms/gb/Selected.gb' },
    games: {},
  }));
  const state = LibraryState.createLibraryState(storage);
  const sharedPath = '/games/demo/demogame.zip';

  assert.equal(state.recordPlay('nes', sharedPath, 1000), true);
  assert.equal(state.recordPlay('nes', sharedPath, 2000), true);
  assert.equal(state.recordPlay('snes', sharedPath, 1500), true);
  assert.equal(state.recordPlay('nes', '/games/roms/nes/Other.zip', 1750), true);

  const persisted = state.load();
  assert.deepEqual(persisted.selection, {
    systemId: 'gb',
    romPath: '/games/roms/gb/Selected.gb',
  });
  assert.deepEqual(persisted.games[LibraryState.createGameKey('nes', sharedPath)], {
    systemId: 'nes', romPath: sharedPath, lastPlayed: 2000, playCount: 2,
    months: { [LibraryState.monthKey(2000)]: [2, 0] },
  });
  assert.deepEqual(persisted.games[LibraryState.createGameKey('snes', sharedPath)], {
    systemId: 'snes', romPath: sharedPath, lastPlayed: 1500, playCount: 1,
    months: { [LibraryState.monthKey(1500)]: [1, 0] },
  });
  assert.equal(Object.keys(persisted.games).length, 3);
});

test('per-game keys are deterministic, collision-safe composites without physical roots', () => {
  const path = "/games/roms/nes/Odd 100% + 日本 O'Brien [v1] & More.zip";
  const first = LibraryState.createGameKey('nes', path);
  assert.equal(first, LibraryState.createGameKey('nes', path));
  assert.notEqual(first, LibraryState.createGameKey('snes', path));
  assert.notEqual(first, LibraryState.createGameKey('nes', `${path}.bak`));
  assert.doesNotMatch(first, /\/Users\/|[A-Za-z]:\\/);
  assert.equal(LibraryState.createGameKey('nes', '/Users/person/Game.zip'), null);
});

test('recent games are newest-first, deterministic on ties, and limited by the caller', () => {
  const storage = memoryStorage();
  const state = LibraryState.createLibraryState(storage);
  state.recordPlay('nes', '/games/roms/nes/A.zip', 100);
  state.recordPlay('nes', '/games/roms/nes/C.zip', 300);
  state.recordPlay('nes', '/games/roms/nes/B.zip', 200);
  state.recordPlay('gb', '/games/roms/gb/Tie.zip', 200);

  const recent = state.getRecentGames(3);
  assert.equal(recent.length, 3);
  assert.equal(recent[0].romPath, '/games/roms/nes/C.zip');
  assert.deepEqual(recent.slice(1).map((record) => [record.lastPlayed, record.systemId, record.romPath]), [
    [200, 'gb', '/games/roms/gb/Tie.zip'],
    [200, 'nes', '/games/roms/nes/B.zip'],
  ]);
  assert.deepEqual(state.getRecentGames(0), []);
});

test('invalid play identity, timestamp, and storage failures are non-fatal', () => {
  const storage = memoryStorage();
  const state = LibraryState.createLibraryState(storage);
  assert.equal(state.recordPlay('', '/games/roms/nes/Game.zip', 100), false);
  assert.equal(state.recordPlay('nes', '/games/../system/index.html', 100), false);
  assert.equal(state.recordPlay('nes', '/games/roms/nes/Game.zip', -1), false);
  assert.equal(storage.read(), null);

  const unavailable = LibraryState.createLibraryState(memoryStorage(null, { writeThrows: true }));
  assert.equal(unavailable.recordPlay('nes', '/games/roms/nes/Game.zip', 100), false);
});
