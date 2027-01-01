'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { closeServer } = require('./helpers/closeServer');

const TEMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'lobby240p-phase3-library-state-'));
const ARCHIVE = path.join(TEMP_ROOT, 'archive');
fs.mkdirSync(path.join(ARCHIVE, 'games', 'roms'), { recursive: true });
process.env.LOBBY240P_TEST_ARCHIVE_ROOT = ARCHIVE;

const LibraryState = require('../system/js/libraryState');
const { server, HOST, MAX_LIBRARY_STATE_BODY_BYTES } = require('../system/server');

const SETTINGS_DIR = path.join(ARCHIVE, 'settings');
const STATE_PATH = path.join(SETTINGS_DIR, 'library-state.json');
const key = (systemId, romPath) => JSON.stringify([systemId, romPath]);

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

function resetFile(text = null) {
  fs.rmSync(SETTINGS_DIR, { recursive: true, force: true });
  if (text !== null) {
    fs.mkdirSync(SETTINGS_DIR, { recursive: true });
    fs.writeFileSync(STATE_PATH, text);
  }
}

async function request(method, body) {
  const response = await fetch(`${baseUrl}/api/library-state`, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

// ---------- merge and normalization ----------

test('normalizeStoredState accepts versions 1-4 and rejects everything else', () => {
  assert.deepEqual(LibraryState.normalizeStoredState({ version: 1, selection: { systemId: 'nes', romPath: null } }), {
    version: 4, selection: { systemId: 'nes', romPath: null }, games: {},
  });
  for (const value of [null, 'text', [], {}, { version: 5 }, { version: '4' }]) {
    assert.equal(LibraryState.normalizeStoredState(value), null, JSON.stringify(value));
  }
});

test('mergeStates keeps the larger history, combines Favorites and keeps the primary selection', () => {
  const romA = '/games/roms/nes/A.nes';
  const romB = '/games/roms/snes/B.sfc';
  const primary = {
    version: 4,
    selection: { systemId: 'nes', romPath: romA },
    games: {
      [key('nes', romA)]: { systemId: 'nes', romPath: romA, lastPlayed: 100, playCount: 5 },
    },
  };
  const secondary = {
    version: 2,
    selection: { systemId: 'snes', romPath: romB },
    games: {
      [key('nes', romA)]: { systemId: 'nes', romPath: romA, lastPlayed: 900, playCount: 2 },
      [key('snes', romB)]: { systemId: 'snes', romPath: romB, lastPlayed: 50, playCount: 1 },
    },
  };
  const merged = LibraryState.mergeStates(primary, secondary);
  assert.deepEqual(merged.selection, { systemId: 'nes', romPath: romA });
  assert.deepEqual(merged.games[key('nes', romA)], { systemId: 'nes', romPath: romA, lastPlayed: 900, playCount: 5 });
  assert.deepEqual(merged.games[key('snes', romB)], { systemId: 'snes', romPath: romB, lastPlayed: 50, playCount: 1 });

  const favoriteOnly = { version: 4, selection: null, games: { [key('nes', romA)]: { systemId: 'nes', romPath: romA, favorite: true } } };
  const both = LibraryState.mergeStates(favoriteOnly, primary);
  assert.deepEqual(both.games[key('nes', romA)], { systemId: 'nes', romPath: romA, lastPlayed: 100, playCount: 5, favorite: true });
  assert.deepEqual(both.selection, { systemId: 'nes', romPath: romA });

  assert.deepEqual(LibraryState.mergeStates(null, undefined), { version: 4, selection: null, games: {} });
});

test('the default instance can switch to another synchronous storage', () => {
  const memory = new Map();
  LibraryState.setStorage({
    getItem: (name) => memory.get(name) ?? null,
    setItem: (name, value) => memory.set(name, value),
  });
  try {
    assert.equal(LibraryState.setSelection('nes', '/games/roms/nes/A.nes'), true);
    assert.deepEqual(JSON.parse(memory.get(LibraryState.STORAGE_KEY)).selection, { systemId: 'nes', romPath: '/games/roms/nes/A.nes' });
    assert.deepEqual(LibraryState.getSelection(), { systemId: 'nes', romPath: '/games/roms/nes/A.nes' });
  } finally {
    LibraryState.setStorage(undefined);
  }
});

// ---------- API ----------

test('GET without a file reports no state and creates nothing', async () => {
  resetFile();
  const result = await request('GET');
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { exists: false, state: null, readError: null, revision: 'none' });
  assert.equal(fs.existsSync(SETTINGS_DIR), false);
});

test('PUT normalizes older versions to the current schema and writes readable JSON', async () => {
  resetFile();
  const romPath = '/games/roms/nes/Game 100% [v1].nes';
  const result = await request('PUT', {
    version: 2,
    selection: { systemId: 'nes', romPath },
    games: { anything: { systemId: 'nes', romPath, lastPlayed: 10, playCount: 3 } },
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.state.version, 4);
  assert.deepEqual(Object.keys(result.body.state.games), [key('nes', romPath)]);

  const text = fs.readFileSync(STATE_PATH, 'utf8');
  assert.match(text, /^\{\n  "version": 4,/);
  assert.deepEqual(JSON.parse(text), result.body.state);
  assert.deepEqual((await request('GET')).body, { exists: true, state: result.body.state, readError: null, revision: result.body.revision });
});

test('PUT rejects anything that is not a library state and keeps the existing file', async () => {
  resetFile('{"version":3,"selection":null,"games":{}}\n');
  for (const body of [{ version: 7 }, [], 'nonsense', '{broken']) {
    const result = await request('PUT', body);
    assert.equal(result.status, 400, JSON.stringify(body));
  }
  assert.equal(fs.readFileSync(STATE_PATH, 'utf8'), '{"version":3,"selection":null,"games":{}}\n');
});

test('a damaged file is reported by GET instead of being treated as empty', async () => {
  resetFile('{not json');
  assert.deepEqual((await request('GET')).body, { exists: true, state: null, readError: 'Library state file is not valid JSON' });
  resetFile('{"version":99}');
  assert.match((await request('GET')).body.readError, /unsupported format/);
});

test('library-state API bounds bodies and methods', async () => {
  // The server answers 413 from the declared length before reading the body.
  const status = await new Promise((resolve, reject) => {
    const req = http.request(`${baseUrl}/api/library-state`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Content-Length': MAX_LIBRARY_STATE_BODY_BYTES + 1 },
    }, (res) => {
      res.resume();
      resolve(res.statusCode);
    });
    req.on('error', reject);
    req.write('{');
  });
  assert.equal(status, 413);
  const response = await fetch(`${baseUrl}/api/library-state`, { method: 'POST' });
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('allow'), 'GET, PUT');
});

test('play time accumulates on played games, survives launches and merges by maximum', () => {
  const memory = new Map();
  const storage = { getItem: (key) => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value) };
  const library = LibraryState.createLibraryState(storage);
  const rom = '/games/roms/nes/Game.nes';

  assert.equal(library.addPlayTime('nes', rom, 60), false, 'a game without play history is not timed');
  library.recordPlay('nes', rom, 1000);
  assert.equal(library.addPlayTime('nes', rom, 60), true);
  assert.equal(library.addPlayTime('nes', rom, 0), false);
  assert.equal(library.addPlayTime('nes', rom, 1.5), false);
  library.addPlayTime('nes', rom, 40);
  library.recordPlay('nes', rom, 2000);
  const key = LibraryState.createGameKey('nes', rom);
  assert.equal(library.load().games[key].playTime, 100);
  assert.equal(library.load().games[key].playCount, 2);

  const other = { version: 4, selection: null, games: { [key]: { systemId: 'nes', romPath: rom, lastPlayed: 500, playCount: 1, playTime: 30 } } };
  assert.equal(LibraryState.mergeStates(library.load(), other).games[key].playTime, 100);
  assert.equal(LibraryState.mergeStates(other, { version: 4, selection: null, games: {} }).games[key].playTime, 30);
  const invalid = { version: 4, selection: null, games: { [key]: { systemId: 'nes', romPath: rom, lastPlayed: 1, playCount: 1, playTime: -5 } } };
  assert.equal('playTime' in LibraryState.normalizeStoredState(invalid).games[key], false);
});

test('a selection on a collection card keeps the game\'s own system', () => {
  const rom = '/games/roms/nes/A.nes';
  const normalize = (selection) => LibraryState.normalizeStoredState({ version: 4, selection, games: {} }).selection;
  assert.deepEqual(normalize({ systemId: 'auto-favorites', romPath: rom, gameSystemId: 'nes' }),
    { systemId: 'auto-favorites', romPath: rom, gameSystemId: 'nes' });
  assert.deepEqual(normalize({ systemId: 'auto-favorites', romPath: null, gameSystemId: 'nes' }),
    { systemId: 'auto-favorites', romPath: null }, 'no game, no game system');
  assert.deepEqual(normalize({ systemId: 'nes', romPath: rom, gameSystemId: 5 }), { systemId: 'nes', romPath: rom });
});

test('a save naming an older revision is refused (412) and changes nothing; without If-Match it is accepted', async () => {
  resetFile();
  const first = await request('GET');
  assert.equal(first.body.revision, 'none');
  const put = (body, revision) => fetch(`${baseUrl}/api/library-state`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...(revision ? { 'If-Match': `"${revision}"` } : {}) },
    body: JSON.stringify(body),
  }).then(async (response) => ({ status: response.status, body: await response.json() }));
  const chrome = await put({ version: 4, selection: { systemId: 'nes', romPath: null }, games: {} }, first.body.revision);
  assert.equal(chrome.status, 200);
  assert.match(chrome.body.revision, /^[0-9a-f]{16}$/);
  assert.equal((await request('GET')).body.revision, chrome.body.revision);

  // A page that read the file before Chrome saved.
  const before = fs.readFileSync(STATE_PATH, 'utf8');
  const stale = await put({ version: 4, selection: { systemId: 'snes', romPath: null }, games: {} }, first.body.revision);
  assert.equal(stale.status, 412);
  assert.equal(stale.body.conflict, true);
  assert.equal(fs.readFileSync(STATE_PATH, 'utf8'), before);

  // Its own revision chains; a tool without If-Match still writes.
  assert.equal((await put({ version: 4, selection: null, games: {} }, chrome.body.revision)).status, 200);
  assert.equal((await put({ version: 4, selection: null, games: {} })).status, 200);
});

// ---------- changes (1.3) ----------

const ROM = '/games/roms/nes/A.nes';
const GAME = { systemId: 'nes', romPath: ROM };
const stateOf = (games, selection = null) => ({
  version: 4, selection, games: Object.fromEntries(games.map((game) => [key(game.systemId, game.romPath), game])),
});

test('diffStates and applyChanges: a state plus the changes is the new state', () => {
  const months = Object.fromEntries(Array.from({ length: 24 }, (_, index) => [`${2024 + Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`, [1, 10]]));
  const other = { systemId: 'snes', romPath: '/games/roms/snes/B.sfc' };
  const cases = [
    [stateOf([]), stateOf([{ ...GAME, favorite: true }])],
    [stateOf([{ ...GAME, favorite: true }]), stateOf([])],
    [stateOf([]), stateOf([{ ...GAME, lastPlayed: 5, playCount: 1, months: { '2027-01': [1, 0] } }], { systemId: 'nes', romPath: ROM })],
    [stateOf([{ ...GAME, lastPlayed: 5, playCount: 1 }]), stateOf([{ ...GAME, lastPlayed: 5, playCount: 1, playTime: 60, months: { '2027-01': [0, 60] } }])],
    [stateOf([{ ...GAME, lastPlayed: 5, playCount: 1, favorite: true }, { ...other, favorite: true }], { systemId: 'nes', romPath: ROM }), stateOf([{ ...other, favorite: true }])],
    [stateOf([{ ...GAME, lastPlayed: 5, playCount: 24, months }]), stateOf([{ ...GAME, lastPlayed: 9, playCount: 25, months: Object.fromEntries([...Object.entries(months).slice(1), ['2027-01', [1, 0]]]) }])],
  ];
  for (const [before, after] of cases) {
    const changes = JSON.parse(JSON.stringify(LibraryState.diffStates(before, after)));
    assert.deepEqual(LibraryState.applyChanges(before, changes), LibraryState.normalizeStoredState(after));
  }
  assert.equal(LibraryState.diffStates(cases[3][1], cases[3][1]), null);
});

test('applyChanges keeps what another page did meanwhile', () => {
  const played = { ...GAME, lastPlayed: 50, playCount: 4 };
  const apply = (state, change) => LibraryState.applyChanges(state, { games: [{ ...GAME, ...change }] }).games[key('nes', ROM)];
  // A Favorite taken back here; the game was played elsewhere since.
  const taken = LibraryState.diffStates(stateOf([{ ...GAME, favorite: true }]), stateOf([]));
  assert.deepEqual(LibraryState.applyChanges(stateOf([{ ...played, favorite: true }]), taken).games[key('nes', ROM)], played);
  assert.deepEqual(apply(stateOf([played]), { lastPlayed: 10, plays: 1 }), { ...GAME, lastPlayed: 50, playCount: 5 });
  assert.equal(apply(stateOf([]), { playTime: 60 }), undefined, 'time alone is no history');
  // Invalid parts are left out.
  assert.deepEqual(apply(stateOf([played]), { plays: -1, playTime: 'x', lastPlayed: 1.5, months: { nonsense: [1, 1] }, favorite: 'yes' }), played);
  assert.deepEqual(LibraryState.applyChanges(stateOf([played]), { games: [null, 7, { systemId: 'nes', romPath: '/etc/passwd', favorite: true }] }), stateOf([played]));
});

const postChanges = (body) => fetch(`${baseUrl}/api/library-state/changes`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
}).then(async (response) => ({ status: response.status, body: await response.json().catch(() => null) }));

test('POST changes: two pages from the same revision both count; the second gets the whole state', async () => {
  resetFile();
  const play = (at) => ({ games: [{ ...GAME, lastPlayed: at, plays: 1 }] });
  const first = await postChanges({ id: 'page-one-1', revision: 'none', changes: play(10) });
  assert.equal(first.status, 200);
  assert.equal('state' in first.body, false, 'the page knows the file');
  assert.equal(first.body.revision, (await request('GET')).body.revision);
  const second = await postChanges({ id: 'page-two-1', revision: 'none', changes: play(20) });
  assert.equal(second.body.state.games[key('nes', ROM)].playCount, 2);

  // The first one again: its answer was lost.
  const again = await postChanges({ id: 'page-one-1', revision: 'none', changes: play(10) });
  assert.equal(again.status, 200);
  assert.equal(again.body.revision, second.body.revision);
  assert.equal(again.body.state.games[key('nes', ROM)].playCount, 2);
  assert.equal(JSON.parse(fs.readFileSync(STATE_PATH, 'utf8')).games[key('nes', ROM)].playCount, 2);
});

test('POST changes refuses what is no change, and never touches a damaged file', async () => {
  resetFile();
  for (const body of [null, [], {}, { id: 'page-one-2' }, { id: 'x', changes: { games: [] } }, { id: 'page-one-2', changes: { games: {} } }]) {
    assert.equal((await postChanges(body)).status, 400, JSON.stringify(body));
  }
  assert.equal(fs.existsSync(STATE_PATH), false);
  for (const text of ['{not json', '{"version":99}', 'null']) {
    resetFile(text);
    assert.equal((await postChanges({ id: 'page-one-3', revision: 'none', changes: { games: [{ ...GAME, favorite: true }] } })).status, 409);
    assert.equal(fs.readFileSync(STATE_PATH, 'utf8'), text);
  }
  const response = await fetch(`${baseUrl}/api/library-state/changes`);
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('allow'), 'POST');
});
