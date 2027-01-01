'use strict';

// The user's own games whose file is gone, and what matches them
// (system/lostGames.js, GET /api/lost-games, 1.2).

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { closeServer } = require('./helpers/closeServer');

const TEMP_ROOT = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lobby240p-lost-')));
const ARCHIVE = path.join(TEMP_ROOT, 'archive');
const ROMS = path.join(ARCHIVE, 'games', 'roms');
const STICK = path.join(TEMP_ROOT, 'stick');
fs.mkdirSync(ROMS, { recursive: true });
process.env.LOBBY240P_TEST_ARCHIVE_ROOT = ARCHIVE;

const { createStoredZip } = require('../system/zipWriter');
const { server, HOST, gameFingerprints, saveStore } = require('../system/server');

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
  for (const folder of [ROMS, STICK, path.join(ARCHIVE, 'settings'), path.join(ARCHIVE, 'saves')]) {
    fs.rmSync(folder, { recursive: true, force: true });
  }
  fs.mkdirSync(ROMS, { recursive: true });
});

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}
const rom = (name, content = name) => write(path.join(ROMS, name), content);
const rename = (from, to) => {
  fs.mkdirSync(path.dirname(path.join(ROMS, to)), { recursive: true });
  fs.renameSync(path.join(ROMS, from), path.join(ROMS, to));
};
const setting = (file, doc) => write(path.join(ARCHIVE, 'settings', file), typeof doc === 'string' ? doc : JSON.stringify(doc));

// A history of these files ('snes/Game.sfc').
function played(...files) {
  const games = {};
  for (const file of files) {
    const systemId = file.split('/')[0];
    const romPath = `/games/roms/${file}`;
    games[JSON.stringify([systemId, romPath])] = { systemId, romPath, lastPlayed: 1000, playCount: 2, playTime: 60 };
  }
  setting('library-state.json', { version: 4, selection: null, games });
}

async function find() {
  const response = await fetch(`${baseUrl}/api/lost-games`);
  assert.equal(response.status, 200);
  return response.json();
}
// "old: match new, new" of each lost game.
const lines = ({ games }) => games.map((game) => (
  `${game.romPath.slice(12)}: ${game.match}${game.files.map((file) => ` ${file.romPath.slice(12)}`).join()}`));

test('a renamed file is found by its content, also zipped and in another folder of the system', async () => {
  rom('snes/Old.sfc', 'first game');
  rom('snes/Two.sfc', 'second game');
  rom('snes/Old.zip', createStoredZip([{ name: 'x.sfc', data: Buffer.from('another game') }]));
  rom('snes/There.sfc');
  played('snes/Old.sfc', 'snes/Two.sfc', 'snes/There.sfc');
  await gameFingerprints.update({ all: true });
  rename('snes/Old.sfc', 'sfc/Sub/New Name.sfc');
  fs.rmSync(path.join(ROMS, 'snes/Two.sfc'));
  rom('snes/Packed.zip', createStoredZip([{ name: 'x.sfc', data: Buffer.from('second game') }]));
  const result = await find();
  // Old.zip has the old name, but the content decides.
  assert.deepEqual(lines(result), [
    'snes/Old.sfc: content sfc/Sub/New Name.sfc',
    'snes/Two.sfc: content snes/Packed.zip',
  ]);
  assert.deepEqual(result.games[0].has, { playCount: 2, playTime: 60 });
  assert.equal(result.games[0].known, true);
  assert.equal(result.games[0].files[0].has, null);
  assert.equal(result.complete, true);
});

test('all copies are shown, with what each has already', async () => {
  rom('nes/Old.nes', 'same');
  rom('nes/Copy (1).nes', 'same');
  played('nes/Old.nes', 'nes/Copy (1).nes');
  await gameFingerprints.update({ all: true });
  rename('nes/Old.nes', 'nes/Copy (2).nes');
  const [game] = (await find()).games;
  assert.deepEqual(game.files.map((file) => [file.romPath.slice(16), file.has]).sort(), [
    ['Copy (1).nes', { playCount: 2, playTime: 60 }], ['Copy (2).nes', null],
  ]);
});

test('a disc image is found by its ends, a set of files by all of them', async () => {
  rom('psx/Disc.chd', Buffer.alloc(200000, 7));
  const set = [{ name: 'a', data: Buffer.from('1') }, { name: 'b', data: Buffer.from('2') }];
  rom('snes/Set.zip', createStoredZip([...set, { name: 'g.sfc', data: Buffer.from('3') }]));
  played('psx/Disc.chd', 'snes/Set.zip');
  await gameFingerprints.update({ all: true });
  rename('psx/Disc.chd', 'psx/Other.chd');
  rename('snes/Set.zip', 'snes/Else.zip');
  assert.deepEqual(lines(await find()), ['psx/Disc.chd: content psx/Other.chd', 'snes/Set.zip: content snes/Else.zip']);
});

test('without a fingerprint the name is compared, then the title', async () => {
  rom('snes/Sub/Same Name (USA).zip', 'x');
  rom('snes/Same Name (Europe).sfc');
  rom('snes/007 - Other_Title, The (Europe).sfc');
  rom('snes/The Other Title (Japan).sfc');
  rom('snes/Other Title II (USA).sfc');
  rom('gb/Nothing.gb');
  played('snes/same name (usa).sfc', 'snes/Other Title, The (USA).sfc', 'snes/Nothing.sfc');
  const result = await find();
  assert.deepEqual(lines(result), [
    'snes/Nothing.sfc: null',
    'snes/Other Title, The (USA).sfc: title snes/007 - Other_Title, The (Europe).sfc, snes/The Other Title (Japan).sfc',
    'snes/same name (usa).sfc: name snes/Sub/Same Name (USA).zip',
  ]);
  assert.ok(result.games.every((game) => game.known === false));
});

test('a title of another script is compared as it is written', async () => {
  rom('snes/ドラゴン (Japan).sfc');
  rom('snes/マリオ (Japan).sfc');
  played('snes/マリオ.sfc');
  assert.deepEqual(lines(await find()), ['snes/マリオ.sfc: title snes/マリオ (Japan).sfc']);
});

test('an arcade game matches only a file of its own name', async () => {
  const zip = createStoredZip([{ name: 'rom.1', data: Buffer.from('arcade') }]);
  rom('arcade/game.zip', zip);
  rom('arcade/moved.zip', createStoredZip([{ name: 'rom.2', data: Buffer.from('other') }]));
  played('arcade/game.zip', 'arcade/moved.zip');
  await gameFingerprints.update({ all: true });
  rename('arcade/game.zip', 'arcade/renamed.zip');
  rename('arcade/moved.zip', 'fbneo/moved.zip');
  assert.deepEqual(lines(await find()), ['arcade/game.zip: null', 'arcade/moved.zip: content fbneo/moved.zip']);
});

test('what a lost game has is added up from every place', async () => {
  const romPath = '/games/roms/snes/Gone.sfc';
  rom('snes/Gone.sfc');
  await saveStore.saveSav('snes', romPath, { data: Buffer.from('save') });
  setting('library-state.json', { version: 4, selection: null, games: { a: { systemId: 'snes', romPath, favorite: true } } });
  setting('collections.json', { version: 1, collections: [
    { id: 'a', name: 'A', games: [['snes', romPath]] }, { id: 'b', name: 'B', games: [['snes', romPath]] }] });
  setting('lobby240p.conf', 'snes["Gone.sfc"].player.shader=none\n');
  fs.rmSync(path.join(ROMS, 'snes/Gone.sfc'));
  const { games } = await find();
  assert.deepEqual(games.map((game) => game.has), [{ favorite: true, collections: 2, settings: 1, saves: 1 }]);
});

test('a game on a drive that is not there is not lost', async () => {
  write(path.join(STICK, 'roms', 'snes', 'On Stick.sfc'), 'x');
  write(path.join(STICK, 'own', 'Own.nes'), 'x');
  played('snes/On Stick.sfc', 'nes/Own.nes', 'gb/Here.gb');
  rom('gb/Here.gb');
  setting('lobby240p.conf', `global.library.folder=${STICK}\nnes.library.folder=${path.join(STICK, 'own')}\n`);
  let result = await find();
  assert.deepEqual([result.games.length, result.notConnected], [0, 0]);
  fs.renameSync(STICK, `${STICK}-out`);
  setting('lobby240p.conf', `global.library.folder=${STICK}\nnes.library.folder=${path.join(STICK, 'own')}\n# out\n`);
  result = await find();
  assert.deepEqual([result.games.length, result.notConnected], [0, 2]);
  fs.renameSync(`${STICK}-out`, STICK);
  fs.renameSync(path.join(STICK, 'roms', 'snes', 'On Stick.sfc'), path.join(STICK, 'roms', 'snes', 'On Stick (USA).sfc'));
  setting('lobby240p.conf', `global.library.folder=${STICK}\nnes.library.folder=${path.join(STICK, 'own')}\n# back again\n`);
  result = await find();
  assert.deepEqual(lines(result), ['snes/On Stick.sfc: title snes/On Stick (USA).sfc']);
});

test('a game in a folder that may not be read is not lost', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, async () => {
  rom('snes/Closed/In.sfc');
  played('snes/Closed/In.sfc', 'snes/Out.sfc');
  const closed = path.join(ROMS, 'snes', 'Closed');
  fs.chmodSync(closed, 0);
  try {
    const result = await find();
    assert.deepEqual([lines(result), result.notConnected], [['snes/Out.sfc: null'], 1]);
  } finally {
    fs.chmodSync(closed, 0o755);
  }
});

test('a damaged document is said, and nothing is written by a search', async () => {
  setting('collections.json', '{');
  const before = fs.readdirSync(path.join(ARCHIVE, 'settings'));
  const result = await find();
  assert.deepEqual(result, { games: [], notConnected: 0, notDownloaded: 0, complete: false });
  assert.deepEqual(fs.readdirSync(path.join(ARCHIVE, 'settings')), before);
  assert.equal((await fetch(`${baseUrl}/api/lost-games`, { method: 'POST' })).status, 405);
});
