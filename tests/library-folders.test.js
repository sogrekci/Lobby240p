'use strict';

// A library in any folder (1.1): the setting library.folder maps
// /games/roms/<system>/ to a library folder or to a system's own folder.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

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
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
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
