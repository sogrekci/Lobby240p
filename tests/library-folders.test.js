'use strict';

// A library in any folder (1.1): the setting library.folder maps
// /games/roms/<system>/ to a library folder or to a system's own folder.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { closeServer } = require('./helpers/closeServer');

const TEMP_ROOT = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lobby240p-library-folders-')));
const ARCHIVE = path.join(TEMP_ROOT, 'archive');
const STICK = path.join(TEMP_ROOT, 'stick');
const OWN = path.join(TEMP_ROOT, 'Sega - MEGA DRIVE (Set) - [Scraped]');
const CONF = path.join(ARCHIVE, 'settings', 'lobby240p.conf');

function write(file, content = 'x') {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

write(path.join(ARCHIVE, 'games', 'roms', 'nes', 'Old NES.nes'));
write(path.join(ARCHIVE, 'games', 'roms', 'snes', 'Old SNES.sfc'));
write(path.join(STICK, 'roms', 'snes', 'New SNES.sfc'));
write(path.join(STICK, 'roms', 'snes', 'gamelist.xml'), '<gameList><game><path>./New SNES.sfc</path></game></gameList>');
write(path.join(STICK, 'roms', 'snes', 'media', 'images', 'New SNES.png'), 'png');
write(path.join(STICK, 'roms', 'snes', '.hidden', 'Hidden.sfc'));
write(path.join(STICK, 'roms', 'gba', 'Pocket.gba'));
write(path.join(STICK, 'bios', 'gba_bios.bin'));
write(path.join(OWN, 'Sonic.md'));
write(path.join(OWN, 'roms', 'Deeper.md'));
write(path.join(ARCHIVE, 'saves', 'secret.txt'), 'saves');
process.env.LOBBY240P_TEST_ARCHIVE_ROOT = ARCHIVE;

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

// Settings as a hand-edited file: the server notices the change.
function settings(...lines) {
  write(CONF, `${lines.join('\n')}\n`);
  const later = new Date(Date.now() + Math.floor(Math.random() * 100000));
  fs.utimesSync(CONF, later, later);
}

const encode = (rawPath) => rawPath.split('/').map(encodeURIComponent).join('/');
const get = (rawPath) => fetch(`${baseUrl}${encode(rawPath)}`);
const systems = async () => Object.fromEntries((await (await fetch(`${baseUrl}/api/systems`)).json()).map((entry) => [entry.id, entry]));
const scan = async (system) => {
  const response = await fetch(`${baseUrl}/api/scan-folder?system=${encodeURIComponent(system)}`);
  return { status: response.status, body: await response.json() };
};
async function exists(...paths) {
  const response = await fetch(`${baseUrl}/api/exists`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paths }),
  });
  const body = await response.json();
  return paths.map((rawPath) => body[rawPath]);
}

test('without the setting the library is games/ as before', async () => {
  settings();
  const list = await systems();
  assert.deepEqual(Object.keys(list).sort(), ['nes', 'snes']);
  assert.equal(list.snes.source, undefined);
  assert.deepEqual(await exists('/games/roms/snes/Old SNES.sfc', '/games/roms/snes/New SNES.sfc'), [true, false]);
});

test('a library folder with roms/ adds its systems and replaces the same system in games/roms/', async () => {
  settings(`global.library.folder=${STICK}`);
  const list = await systems();
  assert.deepEqual(Object.keys(list).sort(), ['gba', 'nes', 'snes']);
  assert.equal(list.snes.source, 'library');
  assert.equal(list.snes.hasGamelist, true);
  assert.equal(list.nes.source, undefined);
  assert.deepEqual(
    await exists('/games/roms/snes/New SNES.sfc', '/games/roms/snes/Old SNES.sfc', '/games/roms/nes/Old NES.nes'),
    [true, false, true],
  );

  const rom = await get('/games/roms/snes/New SNES.sfc');
  assert.equal(rom.status, 200);
  assert.equal(await rom.text(), 'x');
  // Library files are content, never this site's code.
  assert.equal(rom.headers.get('content-security-policy'), 'sandbox');
  assert.equal((await get('/games/roms/snes/gamelist.xml')).status, 200);
  assert.equal((await get('/games/roms/snes/media/images/New SNES.png')).status, 200);

  const { status, body } = await scan('gba');
  assert.equal(status, 200);
  assert.deepEqual(body.games.map((game) => game.romPath), ['/games/roms/gba/Pocket.gba']);
});

test('a library folder without roms/ holds the system folders itself', async () => {
  settings(`global.library.folder=${path.join(STICK, 'roms')}`);
  const list = await systems();
  assert.deepEqual(Object.keys(list).sort(), ['gba', 'nes', 'snes']);
  assert.deepEqual(await exists('/games/roms/gba/Pocket.gba'), [true]);
});

test('without roms/ only folders named after a known system are systems (the home folder chosen by mistake)', async () => {
  const home = path.join(TEMP_ROOT, 'home');
  write(path.join(home, 'Documents', 'letter.txt'), 'private');
  write(path.join(home, 'Documents', 'game.nes'));
  write(path.join(home, 'nes', 'Home Game.nes'));
  settings(`global.library.folder=${home}`);
  const list = await systems();
  assert.equal(list.Documents, undefined);
  assert.equal(list.nes.source, 'library');
  assert.equal((await get('/games/roms/Documents/letter.txt')).status, 404);
  assert.deepEqual(await exists('/games/roms/Documents/game.nes', '/games/roms/nes/Home Game.nes'), [false, true]);
  assert.deepEqual((await (await fetch(`${baseUrl}/api/folders?chosen`)).json()).chosen.library.systems, ['nes']);
  settings();
});

test('a system folder of any name is that system, and wins over the library folder', async () => {
  settings(`global.library.folder=${STICK}`, `megadrive.library.folder=${OWN}`, `snes.library.folder=${path.join(STICK, 'roms', 'gba')}`);
  const list = await systems();
  assert.equal(list.megadrive.source, 'system');
  assert.equal(list.megadrive.hasGames, true);
  const { body } = await scan('megadrive');
  assert.deepEqual(body.games.map((game) => game.romPath).sort(), ['/games/roms/megadrive/Sonic.md', '/games/roms/megadrive/roms/Deeper.md']);
  assert.equal((await get('/games/roms/megadrive/Sonic.md')).status, 200);
  assert.deepEqual(await exists('/games/roms/snes/Pocket.gba', '/games/roms/snes/New SNES.sfc'), [true, false]);
});

test('a system folder that is not there is listed, and games/roms/ does not stand in for it', async () => {
  settings(`nes.library.folder=${path.join(TEMP_ROOT, 'unplugged')}`);
  const list = await systems();
  assert.deepEqual(list.nes, { id: 'nes', hasGamelist: false, hasGames: false, source: 'system', folder: 'missing' });
  assert.deepEqual(await exists('/games/roms/nes/Old NES.nes'), [false]);
  assert.equal((await get('/games/roms/nes/Old NES.nes')).status, 404);
  const { status, body } = await scan('nes');
  assert.equal(status, 404);
  assert.equal(body.folder, 'missing');
});

test('a library folder that is not there leaves games/roms/ as it is', async () => {
  settings(`global.library.folder=${path.join(TEMP_ROOT, 'unplugged')}`);
  assert.deepEqual(Object.keys(await systems()).sort(), ['nes', 'snes']);
  assert.deepEqual(await exists('/games/roms/snes/Old SNES.sfc'), [true]);
});

test('hidden folders and traversal stay out of a library folder', async () => {
  settings(`global.library.folder=${STICK}`);
  assert.equal((await get('/games/roms/snes/.hidden/Hidden.sfc')).status, 404);
  assert.deepEqual(await exists('/games/roms/snes/.hidden/Hidden.sfc', '/games/roms/snes/../../saves/secret.txt'), [false, false]);
  assert.equal((await fetch(`${baseUrl}/games/roms/snes/%2e%2e/%2e%2e/%2e%2e/saves/secret.txt`)).status, 404);
  assert.equal((await scan('bios')).status, 404, 'the library folder\'s bios/ is no system');
});

test('Lobby240p\'s own folder is never a library folder', async () => {
  settings(`snes.library.folder=${path.join(ARCHIVE, 'saves')}`, `nes.library.folder=${TEMP_ROOT}`);
  const list = await systems();
  assert.equal(list.snes.folder, 'refused');
  assert.equal(list.nes.folder, 'refused');
  assert.equal((await get('/games/roms/snes/secret.txt')).status, 404);

  // A library folder may hold Lobby240p beside the games (a stick with
  // both); Lobby240p's folder is then no system.
  settings(`global.library.folder=${TEMP_ROOT}`);
  const both = await systems();
  assert.equal(both.archive, undefined);
  assert.equal(both.stick, undefined, 'without roms/ only a known system id is a system');
  assert.equal((await get('/games/roms/archive/saves/secret.txt')).status, 404);
  assert.deepEqual(await exists('/games/roms/archive/saves/secret.txt'), [false]);
});

test('Lobby240p\'s folder named roms, or a system, is not read as the library\'s', async () => {
  const { createLibraryFolders } = require('../system/libraryFolders');
  const own = (name) => path.join(TEMP_ROOT, name, 'roms');
  write(path.join(own('beside'), 'settings', 'lobby240p.conf'), 'secret');
  write(path.join(own('beside'), 'saves', 'nes', 'x.sav'));
  write(path.join(own('beside'), 'games', 'roms', 'nes', 'Game.nes'));
  write(path.join(TEMP_ROOT, 'beside', 'snes', 'Game.sfc'));
  const make = (library, dir) => createLibraryFolders({
    gamesDir: path.join(dir, 'games'),
    ownDirs: [dir],
    readEntries: () => [{ key: 'library.folder', scope: { level: 'global' }, value: library }],
  });
  const beside = make(path.join(TEMP_ROOT, 'beside'), own('beside'));
  assert.deepEqual(beside.addedSystemIds(), ['snes']);
  for (const id of ['settings', 'saves', 'games']) assert.equal(beside.systemFolder(id).source, 'games', id);
  assert.deepEqual(beside.report().library.unknown, []);
  assert.equal(beside.report().library.hasRoms, false);

  // Lobby240p in roms/ beside the systems: they are the library's, it is not.
  write(path.join(TEMP_ROOT, 'within', 'roms', 'gba', 'Game.gba'));
  write(path.join(TEMP_ROOT, 'within', 'roms', 'Lobby240p', 'settings', 'lobby240p.conf'), 'secret');
  fs.mkdirSync(path.join(TEMP_ROOT, 'within', 'roms', 'Lobby240p', 'games'));
  const within = make(path.join(TEMP_ROOT, 'within'), path.join(TEMP_ROOT, 'within', 'roms', 'Lobby240p'));
  assert.equal(within.report().library.hasRoms, true);
  assert.deepEqual(within.addedSystemIds(), ['gba']);
  assert.equal(within.systemFolder('Lobby240p').source, 'games');
  assert.deepEqual(within.report().library.unknown, []);

  // In the library's own roms/, under a system's name or any other; as bios/.
  const set = path.join(TEMP_ROOT, 'set');
  write(path.join(set, 'roms', 'gba', 'Game.gba'));
  for (const name of ['roms/snes', 'roms/lobby', 'bios']) {
    const dir = path.join(set, name);
    write(path.join(dir, 'games', 'roms', 'nes', 'Game.nes'));
    const folders = make(set, dir);
    assert.deepEqual(folders.addedSystemIds().filter((id) => id === path.basename(name)), [], name);
    assert.equal(folders.biosFolders().length, 1, name);
    assert.ok(!folders.report().library.unknown.some((entry) => entry.name === path.basename(name)), name);
    fs.rmSync(dir, { recursive: true });
  }
});

test('a folder that is there but may not be read is neither empty nor missing', async (t) => {
  if (process.platform === 'win32' || process.getuid?.() === 0) {
    t.skip('needs a folder this user may not read');
    return;
  }
  const closed = path.join(TEMP_ROOT, 'closed');
  write(path.join(closed, 'roms', 'snes', 'Game.sfc'));
  const state = async (chosen, shut) => {
    fs.chmodSync(shut, 0o000);
    try {
      settings(`global.library.folder=${chosen}`, `psx.library.folder=${chosen}`);
      return { list: await systems(), chosen: (await folders()).body.chosen, scan: await scan('psx') };
    } finally {
      fs.chmodSync(shut, 0o755);
    }
  };
  const whole = await state(closed, closed);
  assert.equal(whole.chosen.library.error, 'unreadable');
  assert.deepEqual(whole.chosen.library.systems, []);
  assert.equal(whole.list.psx.folder, 'unreadable');
  assert.equal(whole.scan.body.folder, 'unreadable');
  assert.equal((await state(closed, path.join(closed, 'roms'))).chosen.library.error, 'unreadable', 'its roms/ alone');
  assert.equal((await state(path.join(closed, 'roms'), closed)).chosen.library.error, 'unreadable', 'behind a closed folder');
  settings(`global.library.folder=${closed}`);
  assert.equal((await folders()).body.chosen.library.error, null, 'allowed again');

  // One system in it alone, found by its name; the same in games/roms/.
  const alone = await state(closed, path.join(closed, 'roms', 'snes'));
  assert.equal(alone.chosen.library.error, null);
  assert.deepEqual(alone.list.snes, { id: 'snes', hasGamelist: false, hasGames: false, source: 'library', folder: 'unreadable', path: path.join(closed, 'roms', 'snes') });

  // A folder inside it: the games beside that one are listed.
  const inner = path.join(closed, 'roms', 'snes', 'Hacks');
  write(path.join(inner, 'Hack.sfc'));
  fs.chmodSync(inner, 0o000);
  try {
    assert.deepEqual((await systems()).snes, { id: 'snes', hasGamelist: false, hasGames: true, source: 'library' });
    const { status, body } = await scan('snes');
    assert.deepEqual([status, body.games.map((game) => game.name), body.diagnostics.unreadableFolders], [200, ['Game'], 1]);
    fs.rmSync(path.join(closed, 'roms', 'snes', 'Game.sfc'));
    const { folder, path: shut } = (await systems()).snes;
    assert.deepEqual([folder, path.resolve(shut)], ['unreadable', inner], 'no other game: the card names that folder');
  } finally {
    fs.chmodSync(inner, 0o755);
  }
  const own = path.join(ARCHIVE, 'games', 'roms', 'nes');
  assert.equal((await state(STICK, own)).list.nes.folder, 'unreadable');
  settings();
});

test('no link is followed inside a chosen folder; a link on the way to it is fine', async (t) => {
  const linked = path.join(TEMP_ROOT, 'linked-stick');
  const inner = path.join(STICK, 'roms', 'snes', 'Linked.sfc');
  try {
    fs.symlinkSync(STICK, linked, 'dir');
    fs.symlinkSync(path.join(ARCHIVE, 'saves', 'secret.txt'), inner, 'file');
  } catch (error) {
    t.skip(`links cannot be made here: ${error.code}`);
    return;
  }
  try {
    settings(`global.library.folder=${linked}`);
    assert.equal((await get('/games/roms/snes/New SNES.sfc')).status, 200);
    assert.equal((await get('/games/roms/snes/Linked.sfc')).status, 404);
    assert.deepEqual(await exists('/games/roms/snes/Linked.sfc'), [false]);
    const { body } = await scan('snes');
    assert.ok(!body.games.some((game) => game.name === 'Linked'));
  } finally {
    fs.rmSync(linked, { force: true });
    fs.rmSync(inner, { force: true });
  }
});

test('the setting is a full path, and a change through SETTINGS applies at once', async () => {
  settings();
  const put = (value) => fetch(`${baseUrl}/api/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ changes: [{ level: 'global', key: 'library.folder', value }] }),
  });
  assert.equal((await put('roms')).status, 400);
  assert.equal((await put(STICK)).status, 200);
  assert.equal((await systems()).gba.source, 'library');
  assert.equal((await put(null)).status, 200);
  assert.equal((await systems()).gba, undefined);
});

// Step 1b: BIOS files from the library folder's bios/, after games/bios/.
test('BIOS files come from games/bios/ first, then from the library folder\'s bios/', async () => {
  const stickBios = path.join(STICK, 'bios');
  const gamesBios = path.join(ARCHIVE, 'games', 'bios');
  write(path.join(stickBios, 'lynxboot.img'), 'lynx on the stick');
  write(path.join(stickBios, 'bios_MD.bin'), 'md on the stick');
  write(path.join(gamesBios, 'bios_MD.bin'), 'md in games');
  write(path.join(stickBios, 'psx', 'scph5501.bin'), 'psx on the stick');
  write(path.join(stickBios, 'hiscore.dat'), 'scores on the stick');
  write(path.join(stickBios, '.hidden.bin'), 'hidden');
  const bios = async (system) => (await fetch(`${baseUrl}/api/bios?system=${system}`)).json();
  try {
    settings();
    assert.equal((await get('/games/bios/lynxboot.img')).status, 404);
    assert.equal((await bios('lynx')).system.status, 'missing');

    settings(`global.library.folder=${STICK}`);
    assert.equal(await (await get('/games/bios/lynxboot.img')).text(), 'lynx on the stick');
    assert.equal((await get('/games/bios/lynxboot.img')).headers.get('content-security-policy'), 'sandbox');
    assert.equal(await (await get('/games/bios/bios_MD.bin')).text(), 'md in games');
    assert.equal((await get('/games/bios/.hidden.bin')).status, 404);
    assert.equal((await bios('lynx')).system.status, 'unknown-version');
    // A file in a folder of the library's bios/ is used for psx.zip.
    const psx = await bios('psx');
    assert.equal(psx.file.packUrl, '/api/bios/pack/psx.zip');
    assert.ok(psx.hints.some((hint) => hint.message.includes('<library folder>/bios/psx/')), JSON.stringify(psx.hints));
    const pack = await fetch(`${baseUrl}/api/bios/pack/psx.zip`);
    assert.equal(pack.status, 200);
    assert.ok(Buffer.from(await pack.arrayBuffer()).includes(Buffer.from('psx on the stick')));
    assert.equal(await (await fetch(`${baseUrl}/api/hiscore.dat`)).text(), 'scores on the stick');

    // A system's own folder brings no BIOS folder.
    settings(`snes.library.folder=${path.join(STICK, 'roms', 'snes')}`);
    assert.equal((await get('/games/bios/lynxboot.img')).status, 404);
  } finally {
    fs.rmSync(gamesBios, { recursive: true, force: true });
    for (const name of ['lynxboot.img', 'bios_MD.bin', 'psx', 'hiscore.dat', '.hidden.bin']) {
      fs.rmSync(path.join(stickBios, name), { recursive: true, force: true });
    }
  }
});

test('a link in the library folder\'s bios/ is not followed', async (t) => {
  const link = path.join(STICK, 'bios', 'lynxboot.img');
  try {
    fs.symlinkSync(path.join(ARCHIVE, 'saves', 'secret.txt'), link, 'file');
  } catch (error) {
    t.skip(`links cannot be made here: ${error.code}`);
    return;
  }
  try {
    settings(`global.library.folder=${STICK}`);
    assert.equal((await get('/games/bios/lynxboot.img')).status, 404);
    assert.equal((await (await fetch(`${baseUrl}/api/bios?system=lynx`)).json()).system.status, 'missing');
  } finally {
    fs.rmSync(link, { force: true });
  }
});

// ---------- the folder browser of SETTINGS → LIBRARY FOLDERS ----------

const folders = async (dir) => {
  const response = await fetch(`${baseUrl}/api/folders${dir === undefined ? '' : `?path=${encodeURIComponent(dir)}`}`);
  return { status: response.status, body: await response.json() };
};

test('the folder browser starts at the home folder and lists what is chosen', async () => {
  settings(`global.library.folder=${STICK}`, `megadrive.library.folder=${OWN}`);
  const { status, body } = await folders();
  assert.equal(status, 200);
  assert.deepEqual(body.places[0], { label: 'HOME', path: os.homedir() });
  if (process.platform !== 'win32') assert.deepEqual(body.places[1], { label: 'START DISK', path: '/' });
  // macOS's own volumes are no place to browse from.
  assert.ok(!body.places.some((place) => /^\/Volumes\/(Recovery|Preboot|VM|Update)$/.test(place.path)));
  assert.equal(body.chosen.library.configured, STICK);
  assert.equal(body.chosen.library.available, true);
  assert.deepEqual(body.chosen.library.systems, ['gba', 'snes']);
  assert.equal(body.chosen.library.hasBios, true);
  assert.deepEqual(body.chosen.systems.megadrive, { configured: OWN, available: true, error: null });
  // One id per system, the one with a theme logo.
  assert.ok(body.systems.includes('psx') && !body.systems.includes('ps1'));
  assert.ok(body.systems.includes('gb') && body.systems.includes('gbc'));
  assert.deepEqual(body.chosen.library.unknown, []);
  // A folder in roms/ that no system is named: reported, with the system
  // its name suggests.
  fs.mkdirSync(path.join(STICK, 'roms', 'gameboy'));
  fs.mkdirSync(path.join(STICK, 'roms', 'misc'));
  try {
    const named = (await folders()).body.chosen.library;
    assert.deepEqual(named.unknown, [{ name: 'gameboy', suggested: 'gb' }, { name: 'misc', suggested: null }]);
  } finally {
    fs.rmdirSync(path.join(STICK, 'roms', 'gameboy'));
    fs.rmdirSync(path.join(STICK, 'roms', 'misc'));
  }
  // ?chosen: only the state, for the launcher's start and LOOK AGAIN.
  const light = await (await fetch(`${baseUrl}/api/folders?chosen`)).json();
  assert.deepEqual(Object.keys(light), ['chosen']);
  assert.deepEqual(light.chosen, body.chosen);
  settings();
});

test('a folder lists its folders only (no files, no hidden folders) and what Lobby240p would find', async () => {
  const { status, body } = await folders(STICK);
  assert.equal(status, 200);
  assert.equal(body.path, STICK);
  assert.equal(body.parent, path.dirname(STICK));
  assert.deepEqual(body.folders, ['bios', 'roms']);
  assert.deepEqual(body.about, { roms: true, bios: true, systems: ['gba', 'snes'], files: 0, lobby240p: null, suggested: null });

  const snes = (await folders(path.join(STICK, 'roms', 'snes'))).body;
  assert.deepEqual(snes.folders, ['media']);
  assert.equal(snes.about.files, 2);
  assert.equal(snes.about.suggested, 'snes');

  const own = (await folders(OWN)).body;
  assert.equal(own.about.suggested, 'megadrive');
  assert.deepEqual(own.folders, ['roms']);
  assert.deepEqual(own.about.systems, []);
});

test('the folder browser names Lobby240p\'s own folders', async () => {
  assert.equal((await folders(ARCHIVE)).body.about.lobby240p, 'own');
  assert.equal((await folders(path.join(ARCHIVE, 'saves'))).body.about.lobby240p, 'own');
  assert.equal((await folders(path.join(ARCHIVE, 'games'))).body.about.lobby240p, null);
  assert.equal((await folders(TEMP_ROOT)).body.about.lobby240p, 'contains');
});

test('the folder browser takes full paths of folders that are there', async () => {
  assert.equal((await folders('relative/path')).status, 400);
  assert.equal((await folders('')).status, 400);
  assert.equal((await folders(path.join(TEMP_ROOT, 'nowhere'))).status, 404);
  assert.equal((await folders(path.join(STICK, 'bios', 'gba_bios.bin'))).status, 404);
  const response = await fetch(`${baseUrl}/api/folders`, { method: 'POST' });
  assert.equal(response.status, 405);
});

test('folders above the home folder are reached from START DISK, and UP ends there', async () => {
  if (process.platform === 'win32') return;
  const root = (await folders('/')).body;
  assert.equal(root.place, 'START DISK');
  assert.equal(root.parent, null);
  assert.ok(root.folders.length > 0);
  assert.equal((await folders(`/${root.folders.find((name) => /^(usr|Users)$/.test(name))}`)).body.parent, '/');
});

test('a drive that does not answer holds nothing up and is left out', async () => {
  const { createFolderBrowser } = require('../system/folderBrowser');
  const asked = [];
  const browser = createFolderBrowser({
    isOwnData: () => false,
    containsOwnFolder: () => false,
    platform: 'win32',
    home: 'C:\\Users\\you',
    timeoutMs: 20,
    stat(dir) {
      asked.push(dir);
      if (dir === 'Z:\\') return new Promise(() => {});
      return ['C:\\', 'E:\\'].includes(dir) ? Promise.resolve({ isDirectory: () => true }) : Promise.reject(new Error('ENOENT'));
    },
  });
  assert.deepEqual((await browser.places()).map((place) => place.label), ['HOME', 'C:', 'E:']);
  assert.deepEqual((await browser.places()).map((place) => place.label), ['HOME', 'C:', 'E:']);
  assert.equal(asked.filter((dir) => dir === 'Z:\\').length, 1, 'not asked again while it thinks');
});

test('a folder, or a link in it, that does not answer holds nothing up either', async () => {
  const { createFolderBrowser } = require('../system/folderBrowser');
  const entry = (name, link = false) => ({ name, isDirectory: () => !link, isSymbolicLink: () => link, isFile: () => false });
  const home = path.resolve('/home/you');
  let gone = 0;
  const browser = createFolderBrowser({
    isOwnData: () => false,
    containsOwnFolder: () => false,
    home,
    timeoutMs: 20,
    folderTimeoutMs: 200,
    async readdir(dir) {
      if (path.basename(dir) === 'Gone') { gone += 1; return new Promise(() => {}); }
      return [entry('Games'), entry('Share', true), entry('Cloud', true)];
    },
    stat: (dir) => (path.basename(dir) === 'Share' ? new Promise(() => {}) : Promise.resolve({ isDirectory: () => true })),
  });
  assert.deepEqual((await browser.browse(home)).folders, ['Cloud', 'Games']);
  for (let i = 0; i < 2; i++) await assert.rejects(browser.browse(path.join(home, 'Gone')), { code: 'no-answer' });
  assert.equal(gone, 1, 'not asked again while it thinks');
});

test('links that do not answer leave the other folders to be opened', async () => {
  const { createFolderBrowser } = require('../system/folderBrowser');
  const links = ['A', 'B', 'C', 'D'];
  const asked = [];
  const browser = createFolderBrowser({
    isOwnData: () => false,
    containsOwnFolder: () => false,
    home: path.resolve('/home/you'),
    timeoutMs: 20,
    folderTimeoutMs: 200,
    readdir: async (dir) => (path.basename(dir) === 'shares' ? links : ['Games'])
      .map((name) => ({ name, isDirectory: () => name === 'Games', isSymbolicLink: () => name !== 'Games', isFile: () => false })),
    stat: (dir) => { asked.push(path.basename(dir)); return new Promise(() => {}); },
    realpath: async (dir) => dir,
  });
  assert.deepEqual((await browser.browse(path.resolve('/shares'))).folders, []);
  assert.deepEqual((await browser.browse(path.resolve('/local'))).folders, ['Games']);
  assert.deepEqual(asked, ['A', 'B'], 'the others are not asked once nobody waits');
});

// Windows' path rules make D:\mnt of /mnt; these two run on macOS and Linux.
const POSIX_PATHS = { skip: process.platform === 'win32' && 'needs the paths of macOS and Linux' };

test('a share mounted on /mnt that does not answer holds up neither the places nor a local folder', POSIX_PATHS, async () => {
  const { createFolderBrowser } = require('../system/folderBrowser');
  const entry = (name) => ({ name, isDirectory: () => true, isSymbolicLink: () => false, isFile: () => false });
  const asked = [];
  const browser = createFolderBrowser({
    isOwnData: () => false,
    containsOwnFolder: () => false,
    platform: 'linux',
    home: '/home/you',
    timeoutMs: 20,
    readdir(dir) {
      asked.push(dir);
      if (dir === '/mnt') return new Promise(() => {});
      return Promise.resolve([entry(dir === '/media/you' ? 'STICK' : 'Games'), entry('.hidden')]);
    },
    stat: async () => ({ isDirectory: () => true }),
    realpath: async (dir) => dir,
  });
  const home = await browser.browse('/home/you');
  assert.deepEqual([home.place, home.parent, asked], ['HOME', null, ['/home/you']], 'only the folder itself is asked');
  assert.deepEqual((await browser.places()).map((place) => place.label), ['HOME', 'START DISK', 'STICK', 'GAMES']);
  const stick = await browser.browse('/media/you/STICK');
  assert.deepEqual([stick.place, stick.parent], ['STICK', null]);
  assert.equal((await browser.browse('/media/you/STICK/roms')).parent, '/media/you/STICK');
});

test('macOS: the start disk\'s link in /Volumes is no place; UP goes back to /Volumes', POSIX_PATHS, async () => {
  const { createFolderBrowser } = require('../system/folderBrowser');
  const entry = (name, link = false) => ({ name, isDirectory: () => !link, isSymbolicLink: () => link, isFile: () => false });
  const isLink = (dir) => path.basename(dir) === 'Macintosh HD';
  const browser = createFolderBrowser({
    isOwnData: () => false,
    containsOwnFolder: () => false,
    platform: 'darwin',
    home: '/Users/you',
    readdir: async (dir) => (dir === '/Volumes' ? [entry('Macintosh HD', true), entry('STICK'), entry('Recovery')] : [entry('Games')]),
    stat: async () => ({ isDirectory: () => true }),
    lstat: async (dir) => entry(path.basename(dir), isLink(dir)),
    realpath: async (dir) => (isLink(dir) ? '/' : dir),
  });
  assert.deepEqual((await browser.places()).map((place) => place.label), ['HOME', 'START DISK', 'STICK']);
  const up = async (dir) => { const { place, parent } = await browser.browse(dir); return [place, parent]; };
  assert.deepEqual(await up('/Volumes/Macintosh HD'), [null, '/Volumes']);
  assert.deepEqual(await up('/Volumes/STICK'), ['STICK', null]);
});

test('opening a folder has one time limit for all it asks', async () => {
  const { createFolderBrowser } = require('../system/folderBrowser');
  const entry = (name) => ({ name, isDirectory: () => true, isSymbolicLink: () => false, isFile: () => false });
  const base = { isOwnData: () => false, containsOwnFolder: () => false, home: path.resolve('/home/you'), folderTimeoutMs: 40 };
  const never = () => new Promise(() => {});
  const dir = path.resolve('/share/one');
  const real = createFolderBrowser({ ...base, readdir: async () => [entry('Games')], realpath: never });
  await assert.rejects(real.browse(dir), { code: 'no-answer' }, 'gone right after the folder was listed');
  const roms = createFolderBrowser({ ...base, readdir: async (name) => (path.basename(name) === 'roms' ? never() : [entry('roms')]), realpath: async (name) => name });
  await assert.rejects(roms.browse(path.resolve('/share/two')), { code: 'no-answer' }, 'or before its roms/ was');
  const slow = (value) => new Promise((resolve) => { setTimeout(() => resolve(value), 30); });
  const sum = createFolderBrowser({ ...base, readdir: () => slow([entry('Games')]), realpath: (name) => slow(name) });
  await assert.rejects(sum.browse(path.resolve('/share/three')), { code: 'no-answer' }, 'each in time, together not');
  const quick = createFolderBrowser({ ...base, readdir: async () => [entry('Games')], realpath: async (name) => name });
  assert.deepEqual((await quick.browse(path.resolve('/share/four'))).folders, ['Games']);
});

test('a folder\'s name suggests its system', () => {
  const { suggestSystem } = require('../system/folderBrowser');
  const cases = {
    'Nintendo - Super Nintendo Entertainment System': 'snes',
    'Nintendo - SNES (Set) - [Scraped]': 'snes',
    'Nintendo - Game Boy Color': 'gbc',
    'Nintendo - Game Boy': 'gb',
    'Nintendo - Nintendo Entertainment System': 'nes',
    'Nintendo - Famicom Disk System': 'fds',
    'Sega - Mega-CD - Sega CD': 'segacd',
    'Sega - MEGA DRIVE (Set)': 'megadrive',
    'Sony - PlayStation Portable': 'psp',
    'Sony - PS (Collection)': 'psx',
    'Sony - PlayStation 2': null,
    'Atari - 2600': 'atari2600',
    genesis: 'genesis',
    roms: null,
  };
  for (const [name, id] of Object.entries(cases)) assert.equal(suggestSystem(name), id, name);
});
