'use strict';

// Which game a file is (1.2): system/gameRecognition.js with game data and
// files made for the tests, then POST /api/recognize.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { closeServer } = require('./helpers/closeServer');
const { createDataStore } = require('../system/dataStore');
const { crc32, createStoredZip } = require('../system/zipWriter');
const { createGameRecognition, isNotDownloaded } = require('../system/gameRecognition');

const TEMP_ROOT = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lobby240p-recognition-')));
const ARCHIVE = path.join(TEMP_ROOT, 'archive');
const DATA = path.join(TEMP_ROOT, 'data');
const ROMS = path.join(ARCHIVE, 'games', 'roms');

const hex = (data) => crc32(data).toString(16).toUpperCase().padStart(8, '0');
const dump = (text, size = 2048) => Buffer.alloc(size, text);

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

const NES_GAME = dump('nes game');
const SNES_GAME = dump('snes game');
write(path.join(DATA, 'nes.json'), JSON.stringify({
  version: 1,
  genres: ['Platform', 'Puzzle'],
  games: [
    ['Known Name (USA)', 0, 2, '00000001'],
    ['Dumped Game (Japan)', 1, 0, hex(NES_GAME)],
    ['No Genre (USA)', -1, 1, '00000002'],
    ['Legend of Foo-Bar II, The (USA)', 1, 1], ['1942 (USA)', 0, 1], ["Rock n' Roll (USA)", 0, 1],
    ['Two Minds (USA)', 0, 1], ['Two Minds (Japan)', 1, 1],
  ],
}));
write(path.join(DATA, 'snes.json'), JSON.stringify({ version: 1, genres: ['Racing'], games: [['Racer (USA)', 0, 4, hex(SNES_GAME)]] }));
write(path.join(DATA, 'gb.json'), '{ damaged');

process.env.LOBBY240P_TEST_ARCHIVE_ROOT = ARCHIVE;
write(path.join(ROMS, 'readme.txt'), 'x');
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

const dataStore = createDataStore(path.join(TEMP_ROOT, 'store'));
fs.mkdirSync(path.join(TEMP_ROOT, 'store'));
const newRecognition = (store = dataStore) => createGameRecognition({ dataDir: DATA, dataStore: store });

function libraryFile(systemId, name, content) {
  const filePath = path.join(TEMP_ROOT, 'files', systemId, name);
  if (content !== undefined) write(filePath, content);
  return { rawPath: `/games/roms/${systemId}/${name}`, systemId, filePath, stats: fs.lstatSync(filePath) };
}

async function one(file, recognition = newRecognition()) {
  return (await recognition.recognize([file])).games[0];
}

// fs.openSync and fs.promises.readFile calls while `action` runs.
async function countOpens(filePath, action) {
  const { openSync } = fs;
  const { readFile } = fs.promises;
  let opens = 0;
  fs.openSync = (target, ...rest) => { if (target === filePath) opens++; return openSync(target, ...rest); };
  fs.promises.readFile = (target, ...rest) => { if (target === filePath) opens++; return readFile(target, ...rest); };
  try {
    await action();
  } finally {
    fs.openSync = openSync;
    fs.promises.readFile = readFile;
  }
  return opens;
}

test('a file with a known name is not opened', async () => {
  const file = libraryFile('nes', 'known name (usa).nes', NES_GAME);
  let game;
  assert.equal(await countOpens(file.filePath, async () => { game = await one(file); }), 0);
  assert.deepEqual(game, { by: 'name', name: 'Known Name (USA)', genre: 'Platform', players: 2 });
});

test('a renamed file is known by its own CRC, or the one its zip stores', async () => {
  const expected = { by: 'crc', name: 'Dumped Game (Japan)', genre: 'Puzzle', players: null };
  assert.deepEqual(await one(libraryFile('nes', 'a.nes', NES_GAME)), expected);
  assert.deepEqual(await one(libraryFile('nes', 'b.zip', createStoredZip([
    { name: 'readme.txt', data: Buffer.from('hello') }, { name: 'b.nes', data: NES_GAME },
  ]))), expected);
});

test("a header before the game is left out, in a file and in a zip", async () => {
  const headered = Buffer.concat([Buffer.from('NES\x1a'), Buffer.alloc(12, 1), NES_GAME]);
  assert.equal((await one(libraryFile('nes', 'c.nes', headered))).name, 'Dumped Game (Japan)');
  assert.equal((await one(libraryFile('nes', 'd.zip', createStoredZip([{ name: 'd.nes', data: headered }])))).name, 'Dumped Game (Japan)');
  const copier = Buffer.concat([Buffer.alloc(512, 7), SNES_GAME]);
  assert.equal((await one(libraryFile('snes', 'e.smc', copier))).name, 'Racer (USA)');
});

test('a title whose versions agree gives a genre and no name', async () => {
  assert.deepEqual(await one(libraryFile('nes', 'Known Name (Europe) (Beta).7z', 'x')), { by: 'title', name: null, genre: 'Platform', players: null });
  assert.equal(await one(libraryFile('nes', 'Two Minds (Europe).nes', 'x')), null);
  assert.deepEqual(await one(libraryFile('nes', 'No Genre (USA).nes', 'x')), { by: 'name', name: 'No Genre (USA)', genre: null, players: 1 });
});

test('a title written another way gives its genre, and never a name', async () => {
  const genreOf = async (name) => {
    const game = await one(libraryFile('nes', `${name}.7z`, 'x'));
    assert.equal(game?.name ?? null, null, name);
    return game?.genre ?? null;
  };
  for (const name of ['The Legend of Foo Bar II', 'legend_of_foo_bar_ii_(usa)', 'LegendOfFooBarII', 'Légend of Foo Bar II (U) [!]',
    '0012 - Legend of Foo-Bar II, The (USA)', '12. Legend of Foo-Bar II', '0012_legend_of_foo_bar_ii']) {
    assert.equal(await genreOf(name), 'Puzzle', name);
  }
  assert.equal(await genreOf('Rock N Roll'), 'Platform');
  assert.equal(await genreOf('1942'), 'Platform', 'a title that is a number');
  assert.equal(await genreOf('001 - 1942'), null, 'only a number would be left to tell it by');
  // Another game, or one whose versions differ, is not guessed.
  for (const name of ['Legend of Foo-Bar', 'Legend of Foo-Bar III', 'Two_Minds', '1942 Joint Strike', 'ゲーム', 'The']) {
    assert.equal(await genreOf(name), null, name);
  }
});

test('a file that is no game, is damaged or has no data is null, in its place', async () => {
  const { games } = await newRecognition().recognize([
    libraryFile('nes', 'broken.zip', 'not a zip at all, but long enough to be read'),
    null,
    libraryFile('arcade', 'sf2.zip', 'x'),
    libraryFile('gb', 'Known Name (USA).gb', 'x'),
    libraryFile('unknown', 'Known Name (USA).bin', 'x'),
    libraryFile('nes', 'Known Name (USA).zip', 'x'),
  ]);
  assert.deepEqual(games.slice(0, 5), [null, null, null, null, null]);
  assert.equal(games[5].name, 'Known Name (USA)');
});

test('a disc image is not read', async () => {
  const file = libraryFile('nes', 'disc.iso', NES_GAME);
  assert.equal(await countOpens(file.filePath, () => one(file)), 0);
});

test("a file a cloud folder has not downloaded is not opened, and is counted", async () => {
  const file = libraryFile('nes', 'cloud.nes', dump('x', 8192));
  assert.equal(isNotDownloaded(file.stats), false);
  file.stats.blocks = 0;
  let result;
  assert.equal(await countOpens(file.filePath, async () => { result = await newRecognition().recognize([file]); }), 0);
  assert.deepEqual(result, { games: [null], notDownloaded: 1, withData: 1 });
});

test('a file is opened once until it changes, also after a restart', async () => {
  const file = libraryFile('nes', 'kept.nes', NES_GAME);
  assert.equal(await countOpens(file.filePath, () => one(file)), 1);
  let game;
  assert.equal(await countOpens(file.filePath, async () => { game = await one(file); }), 0);
  assert.equal(game.name, 'Dumped Game (Japan)');
  const changed = libraryFile('nes', 'kept.nes', dump('something else', 4096));
  assert.equal(await countOpens(file.filePath, async () => { game = await one(changed); }), 1);
  assert.equal(game, null);
});

test('a damaged cache is read as empty, and one that cannot be written stops nothing', async (t) => {
  dataStore.writeText('runtime', 'recognition/nes.json', '{ damaged');
  assert.equal((await one(libraryFile('nes', 'f.nes', NES_GAME))).by, 'crc');
  const log = t.mock.method(console, 'error', () => {});
  const readOnly = { readText: () => null, writeText: () => { throw new Error('read-only'); } };
  const recognition = newRecognition(readOnly);
  assert.equal((await one(libraryFile('nes', 'g.nes', NES_GAME), recognition)).by, 'crc');
  assert.equal((await one(libraryFile('nes', 'h.nes', NES_GAME), recognition)).by, 'crc');
  assert.equal(log.mock.callCount(), 1, 'said once');
});

test('a request nobody waits for stops, and keeps what it read', async () => {
  const files = ['i.nes', 'j.nes', 'k.nes'].map((name) => libraryFile('nes', name, NES_GAME));
  let asked = 0;
  const { games } = await newRecognition().recognize(files, { isStopped: () => ++asked > 1 });
  assert.equal(games.length, 1);
  const kept = JSON.parse(dataStore.readText('runtime', 'recognition/nes.json')).files;
  assert.ok(kept['/games/roms/nes/i.nes']);
  assert.equal(kept['/games/roms/nes/j.nes'], undefined);
});

test('the game being started does not wait for a list of files', async () => {
  const recognition = newRecognition();
  const files = Array.from({ length: 20 }, (_, index) => libraryFile('nes', `list ${index}.nes`, NES_GAME));
  const one = libraryFile('nes', 'started.nes', NES_GAME);
  const order = [];
  const list = recognition.recognize(files).then(({ games }) => { order.push('list'); return games; });
  const next = recognition.recognize([one]).then(() => order.push('next list'));
  const { games } = await recognition.recognize([one], { waits: false });
  order.push('started');
  assert.equal(games[0].name, 'Dumped Game (Japan)');
  assert.ok((await list).every((game) => game.name === 'Dumped Game (Japan)'));
  await next;
  assert.deepEqual(order, ['started', 'list', 'next list']);
});

// ---------- POST /api/recognize, with the real game data ----------

async function recognize(body, options = {}) {
  const response = await fetch(`${baseUrl}/api/recognize`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...options.headers }, body: JSON.stringify(body),
  });
  return { status: response.status, body: response.headers.get('content-type') === 'application/json' ? await response.json() : null };
}

test('the API recognises library files of several systems', async () => {
  const data = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'system', 'data', 'games', 'gb.json'), 'utf8'));
  const [name, genre, players] = data.games.find((game) => game[1] >= 0 && game[2] > 1);
  write(path.join(ROMS, 'gbc', 'Sub', `${name}.gbc`), 'x');
  write(path.join(ROMS, 'arcade', 'sf2.zip'), 'x');
  const known = `/games/roms/gbc/Sub/${name}.gbc`;
  const { status, body } = await recognize({ paths: [known, '/games/roms/arcade/sf2.zip', '/games/roms/gbc/Gone.gbc'] });
  assert.equal(status, 200);
  assert.deepEqual(body, {
    games: {
      [known]: { by: 'name', name, genre: data.genres[genre], players },
      '/games/roms/arcade/sf2.zip': null,
      '/games/roms/gbc/Gone.gbc': null,
    },
    notDownloaded: 0,
    withData: 1, // arcade has no game data
  });
});

test('the API looks at library files only', async () => {
  const data = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'system', 'data', 'games', 'nes.json'), 'utf8'));
  const name = data.games[0][0];
  write(path.join(ARCHIVE, 'saves', `${name}.nes`), 'x');
  write(path.join(ROMS, 'nes', '.hidden', `${name}.nes`), 'x');
  write(path.join(ROMS, `${name}.nes`), 'x');
  const paths = [`/games/../saves/${name}.nes`, `/games/roms/nes/.hidden/${name}.nes`, `/games/roms/${name}.nes`, `/saves/${name}.nes`, '', '/games/roms/nes'];
  if (process.platform !== 'win32') {
    fs.symlinkSync(path.join(ARCHIVE, 'saves'), path.join(ROMS, 'nes', 'link'));
    paths.push(`/games/roms/nes/link/${name}.nes`);
  }
  const { body } = await recognize({ paths });
  assert.deepEqual(Object.values(body.games), paths.map(() => null));
});

test('the API refuses bad requests', async () => {
  assert.equal((await recognize({})).status, 400);
  assert.equal((await recognize({ paths: [1] })).status, 400);
  assert.equal((await recognize({ paths: Array(2001).fill('/games/roms/nes/a.nes') })).status, 413);
  assert.equal((await recognize({ paths: [] }, { headers: { Origin: 'http://example.com' } })).status, 403);
  assert.equal((await fetch(`${baseUrl}/api/recognize`)).status, 405);
});
