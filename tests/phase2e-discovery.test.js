'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Discovery = require('../system/js/libraryDiscovery');

const rom = (systemId, name, extras = {}) => ({
  systemId,
  romPath: `/games/roms/${systemId}/${name}.zip`,
  ...extras,
});

test('the sidebar keeps title, search and list: the views became collection cards (Phase 7.1)', () => {
  const html = fs.readFileSync(path.resolve(__dirname, '..', 'system', 'index.html'), 'utf8');
  for (const id of [
    'es-recent-btn', 'es-favorites-btn', 'es-most-played-btn',
    'es-never-played-btn', 'es-forgotten-btn', 'es-surprise-btn',
  ]) {
    assert.doesNotMatch(html, new RegExp(`id="${id}"`));
  }
  assert.doesNotMatch(html, /discoveryViews\.js/);
  // LIBRARY HEALTH and SETTINGS moved to the settings screen (Phase 7.0).
  for (const id of ['es-health-btn', 'es-settings-btn']) assert.doesNotMatch(html, new RegExp(`id="${id}"`));
  assert.match(html, /<section class="es-screen" id="es-screen" hidden><\/section>/);
  assert.ok(html.indexOf('js/libraryDiscovery.js') < html.indexOf('js/appState.js'));
});

test('Favorites are derived from aggregate records with deterministic identities', () => {
  const records = [
    rom('snes', 'B', { favorite: true }),
    rom('nes', 'Played', { playCount: 3, lastPlayed: 300 }),
    rom('nes', 'A', { favorite: true }),
  ];
  assert.deepEqual(
    Discovery.deriveRecordedGames('favorites', records).map((record) => record.romPath),
    ['/games/roms/nes/A.zip', '/games/roms/snes/B.zip'],
  );
});

test('Most Played sorts by count, then recency, then stable library identity', () => {
  const records = [
    rom('snes', 'Tie-B', { playCount: 2, lastPlayed: 100 }),
    rom('nes', 'Low', { playCount: 1, lastPlayed: 900 }),
    rom('nes', 'Tie-A', { playCount: 2, lastPlayed: 100 }),
    rom('gb', 'Newest-Tie', { playCount: 2, lastPlayed: 200 }),
    rom('gb', 'Favorite-Only', { favorite: true }),
  ];
  assert.deepEqual(
    Discovery.deriveRecordedGames('most-played', records).map((record) => record.romPath),
    [
      '/games/roms/gb/Newest-Tie.zip',
      '/games/roms/nes/Tie-A.zip',
      '/games/roms/snes/Tie-B.zip',
      '/games/roms/nes/Low.zip',
    ],
  );
});

test('Never Played excludes only games with successful launch history', () => {
  const candidates = [rom('nes', 'Played'), rom('nes', 'Favorite-Only'), rom('gb', 'Untouched')];
  const records = [
    rom('nes', 'Played', { playCount: 1, lastPlayed: 100 }),
    rom('nes', 'Favorite-Only', { favorite: true }),
  ];
  assert.deepEqual(
    Discovery.deriveNeverPlayed(candidates, records).map((record) => record.romPath),
    ['/games/roms/nes/Favorite-Only.zip', '/games/roms/gb/Untouched.zip'],
  );
});

test('Forgotten uses the documented 90-day threshold and oldest-first ordering', () => {
  const day = 24 * 60 * 60 * 1000;
  const now = 200 * day;
  const records = [
    rom('nes', 'Fresh', { playCount: 1, lastPlayed: now - 10 * day }),
    rom('snes', 'Oldest', { playCount: 5, lastPlayed: now - 120 * day }),
    rom('gb', 'Old', { playCount: 1, lastPlayed: now - 91 * day }),
    rom('gb', 'Boundary', { playCount: 1, lastPlayed: now - 90 * day }),
  ];
  assert.equal(Discovery.FORGOTTEN_DAYS, 90);
  assert.deepEqual(
    Discovery.deriveRecordedGames('forgotten', records, now).map((record) => record.romPath),
    ['/games/roms/snes/Oldest.zip', '/games/roms/gb/Old.zip'],
  );
});

test('Malformed records and unknown discovery modes are ignored safely', () => {
  assert.deepEqual(Discovery.deriveRecordedGames('most-played', [null, {}, { playCount: 8 }]), []);
  assert.deepEqual(Discovery.deriveRecordedGames('unknown', [rom('nes', 'A', { favorite: true })]), []);
  assert.deepEqual(Discovery.deriveNeverPlayed([null, {}], []), []);
});
