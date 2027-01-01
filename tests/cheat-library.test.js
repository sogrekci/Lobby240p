'use strict';

// The CHEATS FOLDER (system/cheatLibrary.js, /api/cheats): where cheat files
// are found, and which one is a game's. All files are written for the test.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { closeServer } = require('./helpers/closeServer');

const TEMP_ROOT = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lobby240p-cheats-')));
const ARCHIVE = path.join(TEMP_ROOT, 'archive');
const CHEATS = path.join(TEMP_ROOT, 'My cheats');
const SNES = path.join(CHEATS, 'cheats-libretro', 'Nintendo - Super Nintendo Entertainment System');
const CONF = path.join(ARCHIVE, 'settings', 'lobby240p.conf');

function write(file, content = 'x') {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}
const cht = (...names) => names.map((name, i) => `cheat${i}_desc = "${name}"\ncheat${i}_code = "7E00010${i}"\n`).join('');
const rom = (system, name) => write(path.join(ARCHIVE, 'games', 'roms', system, name));

for (const name of ['Star Courier (USA).sfc', 'Tom & Ann (USA).sfc', '012 - Moon Harbor (U) [!].sfc', 'Lonely (USA).sfc', 'Two Codes (USA).sfc',
  'Empty One (USA).sfc', 'Linked (USA).sfc']) rom('snes', name);
rom('gb', 'Pocket Tower (USA).gb');
rom('psx', 'Long Road (USA) (Disc 2).chd');
rom('mastersystem', 'Star Courier (USA).sms');
rom('arcade', 'kettle.zip');
rom('arcade', 'other.zip');
write(path.join(SNES, 'Star Courier (USA).cht'), cht('Infinite Lives', 'Infinite Time'));
write(path.join(SNES, 'Star Courier (Europe).cht'), cht('Infinite Lives'));
write(path.join(SNES, 'Tom _ Ann (USA).cht'), cht('Lives'));
write(path.join(SNES, 'Moon Harbor (USA).cht'), cht('Stars'));
write(path.join(SNES, 'Moon Harbor (Japan).cht'), cht('Stars', 'Lives'));
write(path.join(SNES, 'Two Codes (USA) (Game Genie).cht'), cht('A'));
write(path.join(SNES, 'Two Codes (USA) (Action Replay).cht'), cht('B', 'C'));
write(path.join(SNES, 'Empty One (USA).cht'), 'cheat0_desc = "Fill in"\ncheat0_code = "7E0001??"\n');
write(path.join(TEMP_ROOT, 'outside.cht'), cht('Secret'));
fs.symlinkSync(path.join(TEMP_ROOT, 'outside.cht'), path.join(SNES, 'Linked (USA).cht'));
write(path.join(CHEATS, 'cheats-libretro', 'Nintendo - Game Boy Color', 'Pocket Tower (USA).cht'), 'cheat0_desc = "Lives"\ncheat0_code = "010915DA"\n');
write(path.join(CHEATS, 'cheats-libretro', 'Sony - PlayStation', 'Long Road (USA).cht'), 'cheat0_desc = "Lives"\ncheat0_code = "800B8B94+0009"\n');
write(path.join(CHEATS, 'cheats-libretro', 'Sega - Master System - Mark III', 'Star Courier (USA).cht'), cht('Lives'));
const INI = (name, extra = '') => `${extra}cheat "${name}"\ndefault 0\n0 "Disabled"\n1 "Enabled", 0, 0xFF0001, 0x09\n`;
write(path.join(CHEATS, 'FBNeo-cheats-master', 'cheats', 'kettle.ini'), INI('Infinite Credits', 'include "parent"\ninclude "kettle"\n'));
write(path.join(CHEATS, 'FBNeo-cheats-master', 'cheats', 'Parent.ini'), INI('Infinite Time', 'include "kettle"\n'));
write(path.join(CHEATS, 'Documents', 'desktop.ini'));
process.env.LOBBY240P_TEST_ARCHIVE_ROOT = ARCHIVE;

const { server, HOST } = require('../system/server');
const { createCheatLibrary } = require('../system/cheatLibrary');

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

const choose = (folder) => write(CONF, folder ? `global.cheats.folder=${folder}\n` : '\n');
async function get(url, status = 200) {
  const response = await fetch(`${baseUrl}${url}`);
  assert.equal(response.status, status, url);
  return response.json();
}
const cheats = (rawPath, version) => get(`/api/cheats?rom=${encodeURIComponent(`/games/roms/${rawPath}`)}${version ? `&version=${encodeURIComponent(version)}` : ''}`);
const names = (answer) => answer.items.map((item) => (item.heading ? `# ${item.heading}` : item.name));

test('without a folder there are no cheats; with one SETTINGS hears what is in it', async () => {
  choose(null);
  assert.deepEqual(await get('/api/cheats'), { folder: null, installed: null, job: null, downloadBytes: 44751481 });
  assert.equal((await cheats('snes/Star Courier (USA).sfc')).match, null);
  choose(CHEATS);
  assert.deepEqual(await get('/api/cheats'), {
    installed: null, job: null, downloadBytes: 44751481,
    folder: { configured: CHEATS, available: true, error: null, arcade: 2, systems: [{ id: 'snes', files: 7 }, { id: 'gbc', files: 1 }, { id: 'psx', files: 1 }] },
  });
});

test('a file of the same name is used, the other versions are offered', async () => {
  const answer = await cheats('snes/Star Courier (USA).sfc');
  assert.deepEqual([answer.match, answer.version, names(answer)], ['name', 'Star Courier (USA)', ['Infinite Lives', 'Infinite Time']]);
  assert.deepEqual(answer.versions, [{ name: 'Star Courier (Europe)', count: 1 }, { name: 'Star Courier (USA)', count: 2 }]);
  assert.equal((await cheats('snes/Tom & Ann (USA).sfc')).match, 'name', '& is _ in the files\' names');
  assert.equal((await cheats('psx/Long Road (USA) (Disc 2).chd')).match, 'name', 'one file for every disc');
  assert.equal((await cheats('gb/Pocket Tower (USA).gb')).match, 'name', 'Game Boy also looks in the Color folder');
});

test('a title alone chooses nothing; the version the user chose is used', async () => {
  const file = 'snes/012 - Moon Harbor (U) [!].sfc';
  const open = await cheats(file);
  assert.deepEqual([open.match, open.version, open.items], [null, null, []]);
  assert.deepEqual(open.versions.map(({ name }) => name), ['Moon Harbor (Japan)', 'Moon Harbor (USA)']);
  const chosen = await cheats(file, 'Moon Harbor (Japan)');
  assert.deepEqual([chosen.match, chosen.version, names(chosen)], ['chosen', 'Moon Harbor (Japan)', ['Stars', 'Lives']]);
  for (const version of ['../../outside', 'No Such Version', '/etc/passwd']) assert.equal((await cheats(file, version)).match, null, version);
});

test('several files of one game are one list under their devices; unusable, missing and linked ones are none', async () => {
  const answer = await cheats('snes/Two Codes (USA).sfc');
  assert.deepEqual(names(answer), ['# Action Replay', 'B', 'C', '# Game Genie', 'A']);
  for (const name of ['Empty One', 'Lonely', 'Linked']) {
    const none = await cheats(`snes/${name} (USA).sfc`);
    assert.deepEqual([none.match, none.versions, none.items], [null, [], []], name);
  }
  assert.equal((await cheats('mastersystem/Star Courier (USA).sms')).match, null, 'a core that takes none');
});

test('an arcade game has its .ini by the ROM name, with the files it takes in once', async () => {
  const answer = await cheats('arcade/kettle.zip');
  assert.deepEqual(names(answer), ['Infinite Credits', 'Infinite Time']);
  assert.deepEqual(answer.files.map(({ name }) => name), ['kettle.ini', 'parent.ini']);
  assert.match(answer.files[0].text, /^include "parent"/);
  assert.equal((await cheats('arcade/other.zip')).match, null);
});

test('files added later are found; only library files are asked for', async () => {
  const added = path.join(SNES, 'Lonely (USA).cht');
  write(added, cht('New'));
  fs.utimesSync(SNES, new Date(), new Date(Date.now() + 5000));
  assert.equal((await cheats('snes/Lonely (USA).sfc')).match, 'name');
  for (const rawPath of ['/games/roms/snes/None.sfc', '/games/../settings/lobby240p.conf', '/settings/lobby240p.conf', '']) {
    await get(`/api/cheats?rom=${encodeURIComponent(rawPath)}`, 404);
  }
  assert.equal((await fetch(`${baseUrl}/api/cheats`, { method: 'POST' })).status, 405);
});

test('a folder that is not there or is Lobby240p\'s own is said so; the browser tells what a folder holds', async () => {
  for (const [folder, error] of [[path.join(TEMP_ROOT, 'gone'), 'missing'], [path.join(ARCHIVE, 'settings'), 'refused'], [CONF, 'missing']]) {
    choose(folder);
    const { folder: report } = await get('/api/cheats');
    assert.deepEqual([report.available, report.error], [false, error]);
    assert.equal((await cheats('snes/Star Courier (USA).sfc')).match, null);
  }
  const browse = async (dir, more = '&for=cheats') => (await get(`/api/folders?path=${encodeURIComponent(dir)}${more}`)).about.cheats;
  assert.deepEqual(await browse(SNES), { systems: [{ id: 'snes', files: 8 }], arcade: 0 }, 'one system\'s folder');
  assert.equal((await browse(CHEATS)).arcade, 2);
  assert.equal((await browse(path.join(CHEATS, 'FBNeo-cheats-master'))).arcade, 2);
  assert.deepEqual(await browse(path.join(CHEATS, 'Documents')), { systems: [], arcade: 1 });
  assert.equal(await browse(CHEATS, ''), undefined);
});

test('a recognised name finds the file; folders with other names are not entered', async () => {
  const entered = [];
  const readdir = fs.promises.readdir;
  fs.promises.readdir = (dir, ...rest) => {
    entered.push(path.basename(dir));
    return readdir(dir, ...rest);
  };
  try {
    const library = createCheatLibrary({ readSetting: () => CHEATS, isOwnData: () => false, recognize: async () => 'Star Courier (Europe)' });
    const answer = await library.cheatsFor({ rawPath: 'x', systemId: 'snes', filePath: '/x/sc-e.sfc' });
    assert.deepEqual([answer.match, answer.version], ['recognized', 'Star Courier (Europe)']);
    assert.equal(entered.includes('Documents'), false);
  } finally {
    fs.promises.readdir = readdir;
  }
});

test('/api/cheats/install takes its three actions only, and by POST', async () => {
  const url = `${baseUrl}/api/cheats/install`;
  const post = (body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  assert.deepEqual(await (await fetch(url)).json(), { job: null });
  for (const body of [{ action: 'toString' }, { action: 1 }, {}]) assert.equal((await post(body)).status, 400);
  assert.equal((await post({ action: 'cancel' })).status, 200, 'nothing to cancel');
  assert.equal((await post({ action: 'remove' })).status, 200, 'nothing to remove');
  assert.equal((await fetch(url, { method: 'DELETE' })).status, 405);
});

test('/api/cheats/count says how many games have cheats, by the names of the files', async () => {
  const count = async (...paths) => {
    const response = await fetch(`${baseUrl}/api/cheats/count`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paths: paths.map((name) => `/games/roms/${name}`) }),
    });
    assert.equal(response.status, 200);
    return response.json();
  };
  const all = ['snes/Star Courier (USA).sfc', 'snes/Tom & Ann (USA).sfc', 'snes/Lonely (USA).sfc', 'snes/012 - Moon Harbor (U) [!].sfc',
    'gb/Pocket Tower (USA).gb', 'psx/Long Road (USA) (Disc 2).chd', 'arcade/kettle.zip', 'arcade/other.zip', 'mastersystem/Star Courier (USA).sms', 'snes/Not there.sfc'];
  choose(CHEATS);
  const counts = await count(...all);
  assert.deepEqual(counts, { available: true, folderMissing: false, games: 8, withCheats: 6, withVersions: 1 }); // Lonely's came above
  // The same as each game's own answer.
  for (const name of all.slice(0, 8)) {
    const [answer, one] = [await cheats(name), await count(name)];
    assert.deepEqual([one.withCheats, one.withVersions], [answer.match ? 1 : 0, !answer.match && answer.versions.length ? 1 : 0], name);
  }
  choose(path.join(TEMP_ROOT, 'gone'));
  assert.deepEqual(await count(...all), { available: false, folderMissing: true, games: 8, withCheats: 0, withVersions: 0 });
  choose(null);
  assert.deepEqual(await count(...all), { available: false, folderMissing: false, games: 8, withCheats: 0, withVersions: 0 });
});
