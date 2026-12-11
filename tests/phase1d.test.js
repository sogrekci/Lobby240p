'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const FIXTURE_SOURCE = path.resolve(__dirname, 'fixtures', 'canonical-archive');
const TEMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'lobby240p-phase1d-'));
const FIXTURE_ARCHIVE = path.join(TEMP_ROOT, 'archive');
const OUTSIDE_DIR = path.join(TEMP_ROOT, 'outside');
fs.cpSync(FIXTURE_SOURCE, FIXTURE_ARCHIVE, { recursive: true });
fs.mkdirSync(OUTSIDE_DIR, { recursive: true });
fs.writeFileSync(path.join(OUTSIDE_DIR, 'secret.zip'), 'OUTSIDE TEST CONTENT');
fs.mkdirSync(path.join(OUTSIDE_DIR, 'media', 'images'), { recursive: true });
fs.writeFileSync(path.join(OUTSIDE_DIR, 'media', 'images', 'Game.png'), 'OUTSIDE IMAGE NAME');
process.env.LOBBY240P_TEST_ARCHIVE_ROOT = FIXTURE_ARCHIVE;

const definitionsApi = require('../system/js/systemDefinitions');
const {
  server,
  HOST,
  GAMES_DIR,
  ROMS_DIR,
  discoverRomFiles,
  isPathSymlinkFree,
} = require('../system/server');
const {
  SYSTEM_EXTENSION_GROUP,
  getRomCandidatePolicy,
  classifyRomFiles,
} = require('../system/romPolicy');

let baseUrl;
let symlinksAvailable = true;

function makeSymlink(target, linkPath, type) {
  if (!symlinksAvailable) return;
  try {
    fs.symlinkSync(target, linkPath, type);
  } catch (error) {
    if (['EPERM', 'EACCES', 'ENOSYS'].includes(error.code)) {
      symlinksAvailable = false;
      return;
    }
    throw error;
  }
}

makeSymlink(path.join(OUTSIDE_DIR, 'secret.zip'), path.join(GAMES_DIR, 'outside-link.zip'), 'file');
makeSymlink(path.join(ROMS_DIR, 'nes', 'game.nes'), path.join(GAMES_DIR, 'contained-link.nes'), 'file');
makeSymlink(OUTSIDE_DIR, path.join(ROMS_DIR, 'escape'), process.platform === 'win32' ? 'junction' : 'dir');
makeSymlink(OUTSIDE_DIR, path.join(ROMS_DIR, 'nes', 'nested'), process.platform === 'win32' ? 'junction' : 'dir');
makeSymlink(path.join(OUTSIDE_DIR, 'media'), path.join(ROMS_DIR, 'psx', 'media'), process.platform === 'win32' ? 'junction' : 'dir');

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

async function request(urlPath, options = {}) {
  return fetch(baseUrl + urlPath, { redirect: 'manual', ...options });
}

function sorted(values) {
  return [...values].sort((a, b) => a.localeCompare(b));
}

test('canonical folder aliases resolve to documented, case-sensitive EmulatorJS cores', async () => {
  const expected = {
    atari5200: 'a5200', famicom: 'nes', fds: 'nes', sfc: 'snes',
    megadrive: 'segaMD', genesis: 'segaMD', segamd: 'segaMD',
    sega32x: 'sega32x', '32x': 'sega32x',
    mastersystem: 'segaMS', segams: 'segaMS',
    gamegear: 'segaGG', segagg: 'segaGG', segacd: 'segaCD',
    saturn: 'segaSaturn', segasaturn: 'segaSaturn',
    colecovision: 'coleco', wonderswan: 'ws', wonderswancolor: 'ws',
    ps1: 'psx', virtualboy: 'vb', pcengine: 'pce', neogeopocket: 'ngp',
    mame: 'mame2003', fbneo: 'arcade', gbc: 'gb',
    atarilynx: 'lynx', atarijaguar: 'jaguar',
  };
  for (const [folderId, core] of Object.entries(expected)) {
    assert.equal(definitionsApi.getSystemDefinition(folderId)?.core, core, folderId);
  }

  assert.equal(definitionsApi.getSystemDefinition('segacd32x')?.core, null);
  assert.equal(definitionsApi.getSystemDefinition('unknown-system'), null);

  const manifest = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'system', 'data', 'bios.json'), 'utf8'));
  const context = vm.createContext({
    LobbySystemDefinitions: definitionsApi,
    fetch: async () => ({ ok: true, json: async () => manifest }),
    DOMParser: class {},
  });
  vm.runInContext(
    fs.readFileSync(path.resolve(__dirname, '..', 'system', 'js', 'systemMap.js'), 'utf8'),
    context,
  );
  await context.loadBiosManifest();
  assert.equal(context.getSystemInfo('atari5200').core, 'a5200');
  assert.equal(context.getSystemInfo('segamd').core, 'segaMD');
  assert.equal(context.getSystemInfo('famicom').bios.file, 'nes.zip');
  assert.equal(context.getSystemInfo('unknown-system').core, null);

  const indexHtml = fs.readFileSync(path.resolve(__dirname, '..', 'system', 'index.html'), 'utf8');
  assert.ok(indexHtml.indexOf('js/systemDefinitions.js') < indexHtml.indexOf('js/systemMap.js'));
});

test('ROM-policy aliases derive from the canonical definitions and Game Boy accepts DMG case-insensitively', () => {
  for (const [id, definition] of Object.entries(definitionsApi.SYSTEM_DEFINITIONS)) {
    assert.equal(SYSTEM_EXTENSION_GROUP[id], definition.romPolicy, id);
    assert.equal(getRomCandidatePolicy(id).group, definition.romPolicy, id);
    if (definition.core !== null) {
      assert.equal(definitionsApi.EMULATORJS_CORE_IDS.includes(definition.core), true, definition.core);
    }
  }
  assert.deepEqual(
    classifyRomFiles('gb', ['game.dmg', 'GAME.DMG']).romFiles,
    ['game.dmg', 'GAME.DMG'],
  );
});

test('canonical fixture IDs exercise cartridge, Game Boy, disc, playlist, malformed fallback, and empty policies over HTTP', async () => {
  const systemsResponse = await request('/api/systems');
  assert.equal(systemsResponse.status, 200);
  const systems = await systemsResponse.json();
  const byId = Object.fromEntries(systems.map((system) => [system.id, system]));
  assert.deepEqual(Object.keys(byId).sort(), ['gb', 'gba', 'nes', 'psx', 'segacd', 'sfc']);
  assert.equal(byId.sfc.hasGamelist, true);
  assert.equal(byId.gba.hasGames, false);

  const scan = async (id) => {
    const response = await request(`/api/scan-folder?system=${encodeURIComponent(id)}`);
    assert.equal(response.status, 200, id);
    return (await response.json()).games.map((game) => path.basename(game.romPath));
  };

  assert.deepEqual(sorted(await scan('nes')), sorted(['game.nes', 'GAME.ZIP']));
  assert.deepEqual(sorted(await scan('gb')), sorted(['Pocket.gb', 'Color.gbc', 'Mono.dmg', 'UPPER.DMG']));
  assert.deepEqual(sorted(await scan('psx')), sorted(['Game.cue', 'Other.cue', 'Standalone.chd']));
  assert.deepEqual(sorted(await scan('segacd')), sorted(['Collection.m3u', 'Standalone.cue']));
  assert.deepEqual(await scan('sfc'), ['Fallback Game.sfc']);
  assert.deepEqual(await scan('gba'), []);

  const classified = await request('/api/scan-folder?system=nes');
  const classifiedPayload = await classified.json();
  assert.equal(classifiedPayload.diagnostics.ignoredFiles > 0, true);
  assert.equal(classifiedPayload.diagnostics.unsupportedFiles > 0, true);

  const dmg = await request('/games/roms/gb/Mono.dmg');
  assert.equal(dmg.status, 200);
  assert.equal(await dmg.text(), 'NON-PLAYABLE TEST ROM\n');
});

test('static serving rejects outside and contained symlinks while normal files remain available', async (t) => {
  if (!symlinksAvailable) return t.skip('symlink creation is unavailable on this platform');

  const normal = await request('/games/roms/nes/game.nes');
  assert.equal(normal.status, 200);
  assert.match(await normal.text(), /NON-PLAYABLE TEST ROM/);

  for (const linkUrl of ['/games/outside-link.zip', '/games/contained-link.nes']) {
    const response = await request(linkUrl);
    assert.equal(response.status, 404, linkUrl);
    assert.doesNotMatch(await response.text(), /OUTSIDE TEST CONTENT|NON-PLAYABLE TEST ROM/);
  }

  assert.equal(isPathSymlinkFree(GAMES_DIR, path.join(GAMES_DIR, 'roms', 'nes', 'game.nes')), true);
  assert.equal(isPathSymlinkFree(GAMES_DIR, path.join(GAMES_DIR, 'outside-link.zip')), false);
});

test('/api/exists answers only for contained, visible, symlink-free /games/ paths', async () => {
  fs.writeFileSync(path.join(FIXTURE_ARCHIVE, 'PROJECT-FILE.md'), 'outside games/');
  const paths = [
    '/games/roms/nes/game.nes',
    '/games/roms/nes/../nes/game.nes',
    '/games/bios/readme.txt',
    '/PROJECT-FILE.md',
    '/system/server.js',
    '/games/../PROJECT-FILE.md',
    '/games/roms/nes/.hidden.nes',
    '/games/roms/nes',
    'games/roms/nes/game.nes',
    '/games/roms/nes/game.nes\0',
  ];
  if (symlinksAvailable) paths.push('/games/outside-link.zip', '/games/contained-link.nes');

  const response = await request('/api/exists', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paths }),
  });
  assert.equal(response.status, 200);
  const result = await response.json();

  assert.equal(result['/games/roms/nes/game.nes'], true);
  assert.equal(result['/games/roms/nes/../nes/game.nes'], true);
  assert.equal(result['/games/bios/readme.txt'], true);
  for (const rejected of paths.slice(3)) {
    assert.equal(result[rejected], false, rejected);
  }
});

test('scan-folder rejects a symlinked system root before enumeration', async (t) => {
  if (!symlinksAvailable) return t.skip('symlink creation is unavailable on this platform');
  const response = await request('/api/scan-folder?system=escape');
  assert.equal(response.status, 403);
  assert.doesNotMatch(await response.text(), /secret\.zip|OUTSIDE TEST CONTENT/);
});

test('recursive scanning ignores nested directory symlinks and still returns normal contained games', async (t) => {
  if (!symlinksAvailable) return t.skip('symlink creation is unavailable on this platform');
  const result = discoverRomFiles('nes', path.join(ROMS_DIR, 'nes'));
  assert.deepEqual(sorted(result.romFiles), sorted(['game.nes', 'GAME.ZIP']));
  assert.equal(result.romFiles.some((filePath) => filePath.includes('secret.zip')), false);

  const response = await request('/api/scan-folder?system=psx');
  assert.equal(response.status, 200);
  const games = (await response.json()).games;
  assert.equal(games.find((game) => game.name === 'Game').image, null);
});

test('/api/exists checks each folder once per request without letting a symlinked folder through', async (t) => {
  if (!symlinksAvailable) return t.skip('symlink creation is unavailable on this platform');
  const paths = [
    '/games/roms/nes/game.nes',
    '/games/roms/nes/nested/secret.zip',
    '/games/roms/escape/secret.zip',
    '/games/roms/nes/game.nes',
    '/games/roms/nes/missing.nes',
  ];
  const response = await request('/api/exists', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paths }),
  });
  const result = await response.json();
  assert.equal(result['/games/roms/nes/game.nes'], true);
  assert.equal(result['/games/roms/nes/nested/secret.zip'], false, 'a symlinked folder below a safe one');
  assert.equal(result['/games/roms/escape/secret.zip'], false, 'a symlinked system folder');
  assert.equal(result['/games/roms/nes/missing.nes'], false);
});

test('/api/systems does not count a linked gamelist.xml (code review 2026-12-11)', async (t) => {
  if (!symlinksAvailable) return t.skip('symlink creation is unavailable on this platform');
  fs.writeFileSync(path.join(OUTSIDE_DIR, 'gamelist.xml'), '<gameList></gameList>');
  fs.mkdirSync(path.join(ROMS_DIR, 'linkedlist'));
  t.after(() => fs.rmSync(path.join(ROMS_DIR, 'linkedlist'), { recursive: true, force: true }));
  makeSymlink(path.join(OUTSIDE_DIR, 'gamelist.xml'), path.join(ROMS_DIR, 'linkedlist', 'gamelist.xml'), 'file');
  const systems = await (await request('/api/systems')).json();
  const linked = systems.find((system) => system.id === 'linkedlist');
  assert.equal(linked?.hasGamelist, false, 'the outside gamelist is not reported');
  assert.equal(linked?.hasGames, false);
});
