'use strict';

// Fingerprints of the user's own games (system/gameFingerprints.js, 1.2).

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const TEMP_ROOT = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lobby240p-fingerprints-')));
const ROMS = path.join(TEMP_ROOT, 'games', 'roms');
process.env.LOBBY240P_TEST_ARCHIVE_ROOT = TEMP_ROOT;

const { createDataStore } = require('../system/dataStore');
const { createStoredZip } = require('../system/zipWriter');
const { createGameFingerprints, fingerprint } = require('../system/gameFingerprints');
const { createGameKey } = require('../system/js/libraryState');
const schema = require('../system/js/settingsSchema');
const { server, HOST, saveStore, gameFingerprints } = require('../system/server');
const { closeServer } = require('./helpers/closeServer');

const dataStore = createDataStore(TEMP_ROOT);
const STORED = path.join(TEMP_ROOT, 'settings', 'fingerprints.json');

function rom(name, content) {
  const file = path.join(ROMS, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return file;
}
const printOf = (file) => fingerprint(file, fs.lstatSync(file));
const stored = () => JSON.parse(fs.readFileSync(STORED, 'utf8')).games;
const forget = () => fs.rmSync(STORED, { force: true });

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

// createFileFinder as the server's, over this test's folder.
function prints(games, { complete = true, opened = [] } = {}) {
  return createGameFingerprints({
    dataStore,
    listGames: () => ({ games, complete }),
    createFileFinder: () => (romPath) => {
      const filePath = path.join(TEMP_ROOT, romPath);
      if (!fs.existsSync(filePath)) return null;
      opened.push(romPath);
      return { filePath, stats: fs.lstatSync(filePath) };
    },
  });
}

test('a game keeps its fingerprint whatever its name, zipped or not', async () => {
  const data = Buffer.alloc(5000, 'game');
  const plain = await printOf(rom('nes/Game (USA).nes', data));
  assert.match(plain, /^crc:[0-9A-F]{8}:5000$/);
  assert.equal(await printOf(rom('nes/Other.nes', data)), plain);
  assert.equal(await printOf(rom('nes/Zipped.zip', createStoredZip([{ name: 'inside.nes', data }]))), plain);
  assert.notEqual(await printOf(rom('nes/Changed.nes', Buffer.alloc(5000, 'hack'))), plain);
});

test('a zip of several files is known by all of them, in any order', async () => {
  const a = { name: 'a.bin', data: Buffer.from('first') };
  const b = { name: 'b.bin', data: Buffer.from('second') };
  const print = await printOf(rom('arcade/set.zip', createStoredZip([a, b])));
  assert.match(print, /^set:/);
  assert.equal(await printOf(rom('arcade/renamed.zip', createStoredZip([{ ...b, name: 'x' }, { ...a, name: 'y' }]))), print);
  assert.notEqual(await printOf(rom('arcade/less.zip', createStoredZip([a, { ...b, data: Buffer.from('third') }]))), print);
});

test('of a disc image only the two ends are read; a damaged zip is known by them too', async () => {
  const disc = Buffer.alloc(300 * 1024, 1);
  const print = await printOf(rom('psx/Disc.chd', disc));
  assert.match(print, new RegExp(`^ends:[0-9a-f]{32}:${disc.length}$`));
  disc[150 * 1024] = 2;
  assert.equal(await printOf(rom('psx/Middle.chd', disc)), print, 'the middle is not read');
  disc[disc.length - 1] = 2;
  assert.notEqual(await printOf(rom('psx/End.chd', disc)), print);
  assert.match(await printOf(rom('nes/Broken.zip', 'no zip')), /^ends:/);
  assert.match(await printOf(rom('psx/Small.7z', 'x')), /^ends:/);
});

test('an empty file and one a cloud folder has not downloaded have none', async () => {
  assert.equal(await printOf(rom('nes/Empty.nes', '')), null);
  const file = rom('nes/Cloud.nes', Buffer.alloc(9000, 1));
  const stats = fs.lstatSync(file);
  stats.blocks = 0;
  assert.equal(await fingerprint(path.join(TEMP_ROOT, 'not-opened'), stats), null);
});

test('a game whose file is gone keeps its fingerprint; one with nothing left loses it', async () => {
  forget();
  const keep = ['nes', '/games/roms/nes/Keep.nes'];
  const drop = ['nes', '/games/roms/nes/Drop.nes'];
  const file = rom('nes/Keep.nes', 'keep me');
  rom('nes/Drop.nes', 'drop me');
  await prints([keep, drop]).update();
  assert.deepEqual(Object.keys(stored()).sort(), [createGameKey(...drop), createGameKey(...keep)].sort());
  const before = stored()[createGameKey(...keep)];
  fs.rmSync(file);
  // A file that could not be read may have named the other one.
  await prints([keep], { complete: false }).update({ all: true });
  assert.equal(Object.keys(stored()).length, 2);
  await prints([keep]).update({ all: true });
  assert.deepEqual(stored(), { [createGameKey(...keep)]: before });
});

test('a known file is looked at again only when everything is, and read only when it changed', async () => {
  forget();
  const game = ['nes', '/games/roms/nes/Again.nes'];
  const file = rom('nes/Again.nes', 'version 1');
  const opened = [];
  const own = prints([game], { opened });
  await own.update();
  const first = stored()[createGameKey(...game)];
  await own.update();
  assert.equal(opened.length, 1);
  const written = fs.statSync(STORED).mtimeMs;
  await own.update({ all: true });
  assert.equal(opened.length, 2);
  assert.equal(fs.statSync(STORED).mtimeMs, written, 'nothing new, nothing written');
  fs.writeFileSync(file, 'version two');
  await own.update({ all: true });
  assert.notEqual(stored()[createGameKey(...game)].print, first.print);
  assert.equal(own.read().size, 1);
});

test('a damaged file is left alone', async (t) => {
  t.mock.method(console, 'error', () => {});
  for (const text of ['{ damaged', '{"version":9,"games":{}}']) {
    fs.writeFileSync(STORED, text);
    const own = prints([['nes', '/games/roms/nes/Again.nes']]);
    await own.update({ all: true });
    assert.equal(fs.readFileSync(STORED, 'utf8'), text);
    assert.equal(own.read().size, 0);
  }
  forget();
});

test('without games of the user nothing is written', async () => {
  await prints([]).update({ all: true });
  assert.equal(fs.existsSync(STORED), false);
});

test('the server collects the games with a history, a collection, a setting or a save', async () => {
  forget();
  const names = ['Played', 'Listed', 'Set', 'Saved', 'Nothing'];
  for (const name of names) rom(`snes/${name}.sfc`, `content of ${name}`);
  const put = async (url, body, method = 'PUT') => {
    const response = await fetch(baseUrl + url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal(response.status, 200, url);
  };
  const romPath = (name) => `/games/roms/snes/${name}.sfc`;
  const played = (systemId, file) => ({ systemId, romPath: file, lastPlayed: 1, playCount: 1 });
  await put('/api/library-state', { version: 4, selection: null, games: { a: played('snes', romPath('Played')), b: played('snes', '/games/demo/roms/snes/Demo.sfc') } });
  await put('/api/collections', { version: 1, collections: [{ id: 'a', name: 'A', games: [['snes', romPath('Listed')]] }] });
  await put('/api/settings', { changes: [{ level: 'game', systemId: 'snes', gamePath: 'Set.sfc', key: 'player.shader', value: 'none' }] });
  await saveStore.saveSav('snes', romPath('Saved'), { data: Buffer.from('save') });
  await gameFingerprints.update();
  assert.deepEqual(Object.keys(stored()).sort(), ['Played', 'Listed', 'Set', 'Saved'].map((name) => createGameKey('snes', romPath(name))).sort());

  // Renamed: the new file has the fingerprint kept under the old name.
  const old = stored()[createGameKey('snes', romPath('Saved'))].print;
  fs.renameSync(path.join(ROMS, 'snes', 'Saved.sfc'), path.join(ROMS, 'snes', 'New Name.sfc'));
  await gameFingerprints.update({ all: true });
  assert.equal(stored()[createGameKey('snes', romPath('Saved'))].print, old);
  assert.equal(await printOf(path.join(ROMS, 'snes', 'New Name.sfc')), old);
  assert.equal((await fetch(`${baseUrl}/settings/fingerprints.json`)).status, 404);
});

test('a save folder that cannot be read is said to be missing', async () => {
  fs.mkdirSync(path.join(TEMP_ROOT, 'saves', 'snes', 'Odd--00000000'), { recursive: true });
  assert.equal(saveStore.listGames().complete, true, 'an empty folder is no game');
  fs.writeFileSync(path.join(TEMP_ROOT, 'saves', 'snes', 'Odd--00000000', 'index.json'), '{');
  const { games, complete } = saveStore.listGames();
  assert.equal(complete, false);
  assert.deepEqual(games, [['snes', '/games/roms/snes/Saved.sfc', { saves: 1 }]]);
});

test('the folders of a data area are listed without hidden ones and links', () => {
  const root = path.join(TEMP_ROOT, 'saves');
  fs.mkdirSync(path.join(root, '.hidden'), { recursive: true });
  if (process.platform !== 'win32') fs.symlinkSync(ROMS, path.join(root, 'link'));
  assert.deepEqual(dataStore.listDirectories('saves'), ['snes']);
  assert.deepEqual(dataStore.listDirectories('saves', 'gone'), []);
  assert.throws(() => dataStore.listDirectories('saves', '../games'));
  if (process.platform !== 'win32') assert.throws(() => dataStore.listDirectories('saves', 'link'));
});

test('a game-level setting names its ROM path', () => {
  for (const romPath of ['/games/roms/snes/Sub/Game.sfc', '/games/demo/roms/snes/Game.sfc']) {
    assert.equal(schema.romPathFor('snes', schema.gamePathFor('snes', romPath)), romPath);
  }
});
