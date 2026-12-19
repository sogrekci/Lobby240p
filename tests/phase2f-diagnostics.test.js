'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Diagnostics = require('../system/js/libraryDiagnostics');

const media = (overrides = {}) => ({
  gamesWithoutArtwork: 0,
  gamesWithoutVideo: 0,
  missingReferences: { image: 0, thumbnail: 0, marquee: 0, video: 0 },
  ...overrides,
});

test('diagnostics derives detected, playable, empty, error, and ROM scan totals', () => {
  const report = Diagnostics.deriveReport([
    { id: 'nes', label: 'NES', core: 'nes', status: 'ok', gamesCount: 3, ignoredFiles: 5, unsupportedFiles: 4, media: media() },
    { id: 'gba', label: 'GBA', core: 'gba', status: 'ok', gamesCount: 0, ignoredFiles: 1, unsupportedFiles: 1, unreadableFolders: 2, media: media() },
    { id: 'broken', label: 'Broken', core: 'snes', status: 'error', gamesCount: 0, error: 'bad XML', media: media() },
  ], []);
  assert.deepEqual(report.systems, {
    detected: 3,
    playable: 1,
    empty: 1,
    errors: 1,
    errorSystems: [{ id: 'broken', label: 'Broken', message: 'bad XML' }],
  });
  assert.deepEqual(report.roms, { playableGames: 3, ignoredFiles: 6, unsupportedFiles: 5, unreadableFolders: [{ id: 'gba', label: 'GBA', count: 2 }] });
});

test('missing gamelist ROM references are counted and grouped deterministically', () => {
  const report = Diagnostics.deriveReport([
    { id: 'snes', label: 'SNES', core: 'snes', status: 'ok', gamesCount: 1, missingRoms: 2, media: media() },
    { id: 'nes', label: 'NES', core: 'nes', status: 'ok', gamesCount: 2, missingRoms: 1, media: media() },
  ], []);
  assert.deepEqual(report.missingRoms, {
    total: 3,
    systems: [
      { id: 'nes', label: 'NES', count: 1 },
      { id: 'snes', label: 'SNES', count: 2 },
    ],
  });
});

test('missing artwork, video, and explicit media references aggregate without metadata persistence', () => {
  const report = Diagnostics.deriveReport([
    { id: 'nes', core: 'nes', status: 'ok', gamesCount: 2, media: media({
      gamesWithoutArtwork: 1,
      gamesWithoutVideo: 2,
      missingReferences: { image: 2, thumbnail: 1, marquee: 0, video: 1 },
    }) },
    { id: 'gb', core: 'gb', status: 'ok', gamesCount: 1, media: media({
      gamesWithoutArtwork: 1,
      gamesWithoutVideo: 0,
      missingReferences: { image: 0, thumbnail: 0, marquee: 1, video: 0 },
    }) },
  ], []);
  assert.deepEqual(report.media, {
    gamesWithoutArtwork: 2,
    gamesWithoutVideo: 2,
    missingReferences: { image: 2, thumbnail: 1, marquee: 1, video: 1 },
  });
});

const BIOS_REPORT = {
  verified: '2026-09-22',
  systems: {
    psx: { file: 'psx.zip', required: true, status: 'missing', notes: [] },
    nes: { file: 'nes.zip', required: false, status: 'present', notes: [] },
    fds: { file: 'nes.zip', required: true, status: 'incomplete', notes: ['disksys.rom missing'] },
    gb: { file: 'gb.zip', required: false, status: 'missing', notes: [] },
    lynx: { file: 'lynxboot.img', required: true, status: 'unknown-version', notes: ['unknown version: lynxboot.img'] },
  },
  files: [
    { file: 'psx.zip', kind: 'zip', present: false, systems: { psx: { status: 'missing' } }, members: [{ name: 'scph5501.bin', status: 'missing' }] },
    { file: 'nes.zip', kind: 'zip', present: true, systems: { nes: { status: 'present' }, fds: { status: 'incomplete' } }, members: [{ name: 'disksys.rom', status: 'missing' }] },
    { file: 'gb.zip', kind: 'zip', present: false, systems: { gb: { status: 'missing' }, gba: { status: 'missing' } }, members: [] },
    { file: 'lynxboot.img', kind: 'file', present: true, systems: { lynx: { status: 'unknown-version' } }, members: [{ name: 'lynxboot.img', status: 'unknown-version' }] },
  ],
  hints: [{ file: 'psx.zip', message: 'scph5501.bin is loose in games/bios/ — put it inside psx.zip.' }],
};

test('the BIOS report lists only library systems with games, problems and required ones first', () => {
  const systems = [
    { id: 'ps1', label: 'PlayStation', core: 'psx', status: 'ok', gamesCount: 3, media: media() },
    { id: 'nes', label: 'NES', core: 'nes', status: 'ok', gamesCount: 1, media: media() },
    { id: 'fds', label: 'Disk System', core: 'nes', status: 'ok', gamesCount: 2, media: media() },
    { id: 'gb', label: 'Game Boy', core: 'gb', status: 'ok', gamesCount: 0, media: media() },
    { id: 'lynx', label: 'Lynx', core: 'lynx', status: 'ok', gamesCount: 1, media: media() },
    { id: 'mystery', label: 'Mystery', core: null, status: 'ok', gamesCount: 5, media: media() },
  ];
  const bios = Diagnostics.deriveReport(systems, BIOS_REPORT, {
    biosKeyFor: (id) => (id === 'ps1' ? 'psx' : id),
    labelFor: (id) => id.toUpperCase(),
  }).bios;
  assert.deepEqual(bios.library.map((entry) => [entry.id, entry.status, entry.required]), [
    ['ps1', 'missing', true],
    ['fds', 'incomplete', true],
    ['lynx', 'unknown-version', true],
    ['nes', 'present', false],
  ], 'empty (gb) and unsupported systems are not in the library level');
  assert.equal(bios.needsAttention, 2, 'unknown versions are a warning, not a missing BIOS');
  assert.deepEqual(bios.library[1].notes, ['disksys.rom missing']);
  assert.equal(bios.filesPresent, 2);
  assert.deepEqual(bios.files.map((file) => [file.file, file.status]), [
    ['psx.zip', 'missing'], ['nes.zip', 'present'], ['gb.zip', 'missing'], ['lynxboot.img', 'unknown-version'],
  ]);
  assert.deepEqual(bios.files[2].systems.map((system) => system.label), ['GB', 'GBA'], 'each file once, with every system it serves');
  assert.deepEqual(bios.hints, ['scph5501.bin is loose in games/bios/ — put it inside psx.zip.']);
});

test('systems without a canonical core are reported and excluded from playable game totals', () => {
  const report = Diagnostics.deriveReport([
    { id: 'mystery', label: 'Mystery', core: null, status: 'ok', gamesCount: 9, media: media() },
    { id: 'nes', label: 'NES', core: 'nes', status: 'ok', gamesCount: 2, media: media() },
  ], []);
  assert.equal(report.roms.playableGames, 2);
  assert.deepEqual(report.unsupported, [{
    id: 'mystery', label: 'Mystery', reason: 'No compatible EmulatorJS core mapping',
  }]);
});

test('invalid diagnostic counters and BIOS data degrade to safe values', () => {
  const report = Diagnostics.deriveReport([
    { id: 'nes', core: 'nes', status: 'ok', gamesCount: -2, ignoredFiles: NaN, missingRoms: '4', media: {} },
  ], null);
  assert.equal(report.systems.empty, 1);
  assert.equal(report.roms.playableGames, 0);
  assert.equal(report.missingRoms.total, 0);
  assert.equal(report.bios.error, true, 'no BIOS report');

  const odd = Diagnostics.deriveBiosReport(
    [{ id: 'nes', core: 'nes', status: 'ok', gamesCount: 1 }],
    { systems: { nes: { file: 'nes.zip', status: 'weird', notes: 'x' } }, files: [{ file: 'nes.zip', present: true, members: [{ status: '??' }] }] },
  );
  assert.equal(odd.library[0].status, 'unreadable');
  assert.deepEqual(odd.library[0].notes, []);
  assert.equal(odd.files[0].members[0].status, 'unreadable');
});
