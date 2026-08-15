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
    { id: 'gba', label: 'GBA', core: 'gba', status: 'ok', gamesCount: 0, ignoredFiles: 1, unsupportedFiles: 1, media: media() },
    { id: 'broken', label: 'Broken', core: 'snes', status: 'error', gamesCount: 0, error: 'bad XML', media: media() },
  ], []);
  assert.deepEqual(report.systems, {
    detected: 3,
    playable: 1,
    empty: 1,
    errors: 1,
    errorSystems: [{ id: 'broken', label: 'Broken', message: 'bad XML' }],
  });
  assert.deepEqual(report.roms, { playableGames: 3, ignoredFiles: 6, unsupportedFiles: 5 });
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

test('BIOS diagnostics preserve required/optional status and failed checks', () => {
  const report = Diagnostics.deriveReport([], [
    { id: 'psx', label: 'PSX', required: true, status: 'missing' },
    { id: 'nes', label: 'NES', required: false, status: 'present' },
    { id: 'gb', label: 'GB', required: false, status: 'error' },
  ]);
  assert.deepEqual(
    {
      mapped: report.bios.mapped,
      required: report.bios.required,
      optional: report.bios.optional,
      present: report.bios.present,
      missing: report.bios.missing,
      failed: report.bios.failed,
    },
    { mapped: 3, required: 1, optional: 2, present: 1, missing: 1, failed: 1 },
  );
  assert.equal(report.bios.systems.find((entry) => entry.id === 'psx').required, true);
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

test('invalid diagnostic counters and BIOS states degrade to safe zero/error values', () => {
  const report = Diagnostics.deriveReport([
    { id: 'nes', core: 'nes', status: 'ok', gamesCount: -2, ignoredFiles: NaN, missingRoms: '4', media: {} },
  ], [{ id: 'nes', status: 'unknown' }]);
  assert.equal(report.systems.empty, 1);
  assert.equal(report.roms.playableGames, 0);
  assert.equal(report.missingRoms.total, 0);
  assert.equal(report.bios.failed, 1);
});
