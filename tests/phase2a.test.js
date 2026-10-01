'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const LibraryState = require('../system/js/libraryState');

function memoryStorage(initialValue = null) {
  let value = initialValue;
  return {
    getItem(key) {
      assert.equal(key, LibraryState.STORAGE_KEY);
      return value;
    },
    setItem(key, nextValue) {
      assert.equal(key, LibraryState.STORAGE_KEY);
      value = nextValue;
    },
    read() { return value; },
  };
}

test('library state loads empty storage and a valid current schema', () => {
  const empty = LibraryState.createLibraryState(memoryStorage());
  assert.deepEqual(empty.load(), { version: 4, selection: null, games: {} });
  assert.deepEqual(
    LibraryState.createLibraryState(null).load(),
    { version: 4, selection: null, games: {} },
  );

  const raw = JSON.stringify({
    version: 4,
    selection: { systemId: 'atari5200', romPath: '/games/roms/atari5200/Game 100%.a52' },
    games: {},
  });
  const valid = LibraryState.createLibraryState(memoryStorage(raw));
  assert.deepEqual(valid.getSelection(), {
    systemId: 'atari5200',
    romPath: '/games/roms/atari5200/Game 100%.a52',
  });

  const explicitGamelistPath = LibraryState.createLibraryState(memoryStorage(JSON.stringify({
    version: 4,
    selection: { systemId: 'nes', romPath: '/games/demo/demogame.zip' },
    games: {},
  })));
  assert.deepEqual(explicitGamelistPath.getSelection(), {
    systemId: 'nes',
    romPath: '/games/demo/demogame.zip',
  });

  const rawGamelistPath = LibraryState.createLibraryState(memoryStorage(JSON.stringify({
    version: 4,
    selection: { systemId: 'nes', romPath: '/games/roms/nes/../../demo/demogame.zip' },
    games: {},
  })));
  assert.deepEqual(rawGamelistPath.getSelection(), {
    systemId: 'nes',
    romPath: '/games/roms/nes/../../demo/demogame.zip',
  });
});

test('malformed, unsupported-version, and invalid-shape data fall back safely', () => {
  for (const raw of [
    '{broken',
    JSON.stringify({ version: 99, selection: { systemId: 'nes', romPath: '/games/roms/nes/Game.zip' } }),
    JSON.stringify({ version: 4, selection: { systemId: 123, romPath: [] }, games: {} }),
    JSON.stringify({ version: 4, selection: { systemId: '', romPath: '' }, games: {} }),
    JSON.stringify({ version: 4, selection: [], games: {} }),
  ]) {
    const state = LibraryState.createLibraryState(memoryStorage(raw));
    assert.deepEqual(state.load(), { version: 4, selection: null, games: {} });
  }

  const invalidRom = LibraryState.createLibraryState(memoryStorage(JSON.stringify({
    version: 4,
    selection: { systemId: 'nes', romPath: 123 },
    games: {},
  })));
  assert.deepEqual(invalidRom.getSelection(), { systemId: 'nes', romPath: null });

  const escapedRom = LibraryState.createLibraryState(memoryStorage(JSON.stringify({
    version: 4,
    selection: { systemId: 'nes', romPath: '/games/../system/index.html' },
    games: {},
  })));
  assert.deepEqual(escapedRom.getSelection(), { systemId: 'nes', romPath: null });
});

test('localStorage read and write exceptions never escape', () => {
  const readFailure = LibraryState.createLibraryState({
    getItem() { throw new Error('denied'); },
    setItem() { throw new Error('denied'); },
  });
  assert.deepEqual(readFailure.load(), { version: 4, selection: null, games: {} });
  assert.equal(readFailure.setSelection('nes', '/games/roms/nes/Game.zip'), false);

  const writeFailure = LibraryState.createLibraryState({
    getItem() { return null; },
    setItem() { throw new Error('quota'); },
  });
  assert.equal(writeFailure.setSelection('nes', '/games/roms/nes/Game.zip'), false);
});

test('selection storage keeps folder ID and raw root-relative ROM path without physical roots', () => {
  const storage = memoryStorage();
  const state = LibraryState.createLibraryState(storage);
  assert.equal(state.setSelection('nes', "/games/roms/nes/Odd 100% + 日本 O'Brien [v1] & More.zip"), true);

  const persisted = JSON.parse(storage.read());
  assert.deepEqual(persisted, {
    version: 4,
    selection: {
      systemId: 'nes',
      romPath: "/games/roms/nes/Odd 100% + 日本 O'Brien [v1] & More.zip",
    },
    games: {},
  });
  assert.doesNotMatch(storage.read(), /\/Users\/|[A-Za-z]:\\/);

  state.setSelection('nes', '/Users/person/Lobby240p/games/roms/nes/Game.zip');
  assert.deepEqual(state.getSelection(), { systemId: 'nes', romPath: null });
});

test('unchanged selections do not cause redundant writes', () => {
  let writes = 0;
  const raw = JSON.stringify({
    version: 4,
    selection: { systemId: 'nes', romPath: '/games/roms/nes/Game.zip' },
    games: {},
  });
  const storage = {
    getItem() { return raw; },
    setItem() { writes++; },
  };
  const state = LibraryState.createLibraryState(storage);
  assert.equal(state.setSelection('nes', '/games/roms/nes/Game.zip'), true);
  assert.equal(writes, 0);
});

test('launcher loads the library-state helper before the main application', () => {
  const indexHtml = fs.readFileSync(path.resolve(__dirname, '..', 'system', 'index.html'), 'utf8');
  assert.ok(indexHtml.indexOf('js/libraryState.js') >= 0);
  assert.ok(indexHtml.indexOf('js/libraryState.js') < indexHtml.indexOf('js/appState.js'));
});
