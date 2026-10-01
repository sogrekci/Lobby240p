'use strict';

// Monthly totals in the library state (schema 4) and the statistics they
// feed (Phase 7.3b).

const test = require('node:test');
const assert = require('node:assert/strict');
const LibraryState = require('../system/js/libraryState');
const Statistics = require('../system/js/libraryStatistics');

const ROM = '/games/roms/nes/Game.nes';
const at = (year, month, day = 15) => new Date(year, month - 1, day, 12).getTime();

function memoryStorage() {
  let text = null;
  return { getItem: () => text, setItem: (key, value) => { text = value; } };
}

test('plays and play time count toward the month they happen in', () => {
  const state = LibraryState.createLibraryState(memoryStorage());
  state.recordPlay('nes', ROM, at(2026, 9));
  state.addPlayTime('nes', ROM, 600, at(2026, 9));
  state.recordPlay('nes', ROM, at(2026, 10));
  state.addPlayTime('nes', ROM, 120, at(2026, 10));
  const record = state.load().games[LibraryState.createGameKey('nes', ROM)];
  assert.deepEqual(record.months, { '2026-09': [1, 600], '2026-10': [1, 120] });
  assert.equal(record.playTime, 720);
  assert.equal(record.playCount, 2);
});

test('only the newest 24 months are kept and invalid months are dropped', () => {
  const months = {};
  for (let month = 1; month <= 30; month++) {
    const date = new Date(2024, month - 1, 1);
    months[LibraryState.monthKey(date.getTime())] = [1, 10];
  }
  months['2026-13'] = [1, 1];
  months['2026-07'] = [-1, 5];
  months.nonsense = [1, 1];
  const state = LibraryState.normalizeStoredState({
    version: 4,
    selection: null,
    games: { x: { systemId: 'nes', romPath: ROM, lastPlayed: 1, playCount: 30, months } },
  });
  const kept = Object.keys(state.games[LibraryState.createGameKey('nes', ROM)].months);
  assert.equal(kept.length, 24);
  assert.equal(kept[0], '2024-07');
  assert.equal(kept.at(-1), '2026-06');
});

test('version 3 migrates without months, and a merge keeps the larger month totals', () => {
  const v3 = { version: 3, selection: null, games: { x: { systemId: 'nes', romPath: ROM, lastPlayed: 5, playCount: 2 } } };
  const migrated = LibraryState.normalizeStoredState(v3);
  assert.equal(migrated.version, 4);
  assert.equal(migrated.games[LibraryState.createGameKey('nes', ROM)].months, undefined);

  const key = LibraryState.createGameKey('nes', ROM);
  const a = { version: 4, selection: null, games: { [key]: { systemId: 'nes', romPath: ROM, lastPlayed: 5, playCount: 3, months: { '2026-09': [2, 100], '2026-10': [1, 0] } } } };
  const b = { version: 4, selection: null, games: { [key]: { systemId: 'nes', romPath: ROM, lastPlayed: 9, playCount: 2, months: { '2026-09': [1, 300] } } } };
  assert.deepEqual(LibraryState.mergeStates(a, b).games[key].months, { '2026-09': [2, 300], '2026-10': [1, 0] });
});

test('statistics: totals, this and last month, systems and the top games', () => {
  const now = at(2026, 10, 20);
  const records = [
    { systemId: 'nes', romPath: '/games/roms/nes/A.nes', lastPlayed: 3, playCount: 5, playTime: 3600, months: { '2026-10': [2, 1200], '2026-09': [3, 2400] } },
    { systemId: 'snes', romPath: '/games/roms/snes/B.sfc', lastPlayed: 9, playCount: 7, playTime: 600, favorite: true, months: { '2026-10': [7, 600] } },
    { systemId: 'snes', romPath: '/games/roms/snes/Gone.sfc', lastPlayed: 1, playCount: 1 },
    { systemId: 'nes', romPath: '/games/roms/nes/Fav.nes', favorite: true },
  ];
  const games = [
    { systemId: 'nes', romPath: '/games/roms/nes/A.nes', name: 'Alpha' },
    { systemId: 'snes', romPath: '/games/roms/snes/B.sfc', name: 'Beta' },
    { systemId: 'nes', romPath: '/games/roms/nes/Fav.nes', name: 'Fav' },
    { systemId: 'nes', romPath: '/games/roms/nes/New.nes', name: 'New' },
  ];
  const report = Statistics.deriveStatistics(records, games, now);
  assert.deepEqual(report.totals, { seconds: 4200, plays: 13, gamesPlayed: 3, favorites: 2 });
  assert.deepEqual(report.library, { games: 4, played: 2, neverPlayed: 2 });
  assert.deepEqual(report.months, {
    since: '2026-09',
    thisMonth: { key: '2026-10', plays: 9, seconds: 1800 },
    lastMonth: { key: '2026-09', plays: 3, seconds: 2400 },
  });
  assert.deepEqual(report.systems.map((system) => [system.systemId, system.seconds, system.plays]), [['nes', 3600, 5], ['snes', 600, 8]]);
  assert.deepEqual(report.topByTime.map((entry) => entry.name), ['Alpha', 'Beta']);
  assert.deepEqual(report.topByPlays.map((entry) => entry.name), ['Beta', 'Alpha', 'Gone'], 'a removed game keeps its file name');
  assert.equal(Statistics.previousMonthKey(at(2026, 1, 10)), '2025-12');

  // Entries that share a ROM (a demo library) count as the lists show them.
  const shared = Statistics.deriveStatistics(records, [...games, { systemId: 'nes', romPath: '/games/roms/nes/A.nes', name: 'Alpha Again' }], now);
  assert.deepEqual(shared.library, { games: 5, played: 3, neverPlayed: 2 });
});
