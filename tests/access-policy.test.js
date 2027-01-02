'use strict';

// What a paired device may ask for (1.3, system/accessPolicy.js): the table
// itself, and the real server answering as it would to a device.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { closeServer } = require('./helpers/closeServer');

const TEMP_ROOT = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lobby240p-access-')));
const ARCHIVE = path.join(TEMP_ROOT, 'archive');
const LIBRARY = path.join(TEMP_ROOT, 'private-library');
const CHEATS = path.join(TEMP_ROOT, 'private-cheats');
const write = (file, text = 'x') => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
write(path.join(ARCHIVE, 'games', 'roms', 'nes', 'Game.nes'), 'ROM');
write(path.join(ARCHIVE, 'games', 'bios', 'scph5501.bin'), 'BIOS');
write(path.join(LIBRARY, 'roms', 'snes', 'Other.sfc'), 'ROM');
write(path.join(LIBRARY, 'roms', 'secret-project', 'x.txt'));
write(path.join(CHEATS, 'Nintendo - Nintendo Entertainment System', 'Game.cht'),
  'cheats = 1\ncheat0_desc = "Lives"\ncheat0_code = "SXIOPO"\ncheat0_enable = false\n');
write(path.join(ARCHIVE, 'settings', 'lobby240p.conf'), [
  `global.library.folder=${LIBRARY}`, `global.cheats.folder=${CHEATS}`, `gb.library.folder=${path.join(TEMP_ROOT, 'gone')}`,
  'global.saves.keepStates=3', `nonsense ${LIBRARY}`, '',
].join('\n'));
process.env.LOBBY240P_TEST_ARCHIVE_ROOT = ARCHIVE;

const policy = require('../system/accessPolicy');
const { server, handleRequest, HOST } = require('../system/server');

const ROM = '/games/roms/nes/Game.nes';
const GAME = `system=nes&rom=${encodeURIComponent(ROM)}`;

// The same server as a device will see it.
const deviceServer = http.createServer((req, res) => handleRequest(req, res, policy.DEVICE));
const urls = {};
const listen = (which) => new Promise((resolve, reject) => {
  which.once('error', reject);
  which.listen(0, HOST, () => resolve(`http://${HOST}:${which.address().port}`));
});
test.before(async () => {
  urls.owner = await listen(server);
  urls.device = await listen(deviceServer);
});
test.after(async () => {
  await closeServer(server);
  await closeServer(deviceServer);
  fs.rmSync(TEMP_ROOT, { recursive: true, force: true });
});

async function ask(who, method, url, body, headers = {}) {
  const response = await fetch(urls[who] + url, { method, body, headers, redirect: 'manual' });
  const text = await response.text();
  let json = null;
  try { json = JSON.parse(text); } catch (error) { json = null; }
  return { status: response.status, text, json };
}
const json = { 'Content-Type': 'application/json' };

// ---------- the table ----------

// Every route of server.js is here. A new one fails the test below until it is
// decided whether a device may use it.
const DEVICE_ROUTES = {
  '/api/systems': ['GET'],
  '/api/scan-folder': ['GET'],
  '/api/exists': ['POST'],
  '/api/recognize': ['POST'],
  '/api/demo': ['GET'],
  '/api/collections': ['GET'],
  '/api/library-state': ['GET'],
  '/api/library-state/changes': ['POST'],
  '/api/settings': ['GET'],
  '/api/runtime': ['GET'],
  '/api/hiscore.dat': ['GET'],
  '/api/saves': ['GET'],
  '/api/saves/state': ['GET', 'POST'],
  '/api/saves/screenshot': ['GET'],
  '/api/saves/sav': ['GET', 'POST'],
  '/api/saves/battery': ['GET', 'POST'],
  '/api/saves/battery/use': ['POST'],
  '/api/about': ['GET'],
  '/api/bios/pack/': ['GET', 'HEAD'],
  // Only with the right parameters (below).
  '/api/folders': [],
  '/api/cheats': [],
  '/api/bios': [],
  // Only the owner.
  '/api/lan': [],
  '/api/devices': [],
  '/api/devices/pairing': [],
  '/api/pair': [], // a stranger's (pairing.test.js)
  '/api/cheats/count': [],
  '/api/cheats/install': [],
  '/api/lost-games': [],
  '/api/lost-games/join': [],
  '/api/runtime/install': [],
  '/api/runtime/releases': [],
  '/api/settings/reset': [],
  '/api/update': [],
  '/api/update/check': [],
  '/api/update/install': [],
  '/api/update/restart': [],
};
const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'];

test('every route of the server is decided, and a device gets only the listed methods', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'system', 'server.js'), 'utf8');
  const routes = new Set([...source.matchAll(/requestPath(?: === |\.startsWith\()'(\/api\/[^']*)'/g)].map((match) => match[1]));
  routes.delete('/api/');
  routes.delete('/api/saves/'); // the prefix of handleSaves
  assert.deepEqual([...routes].sort(), Object.keys(DEVICE_ROUTES).sort());

  for (const [route, allowed] of Object.entries(DEVICE_ROUTES)) {
    for (const method of METHODS) {
      assert.equal(policy.mayRequest(policy.DEVICE, method, route), allowed.includes(method), `${method} ${route}`);
      assert.equal(policy.mayRequest(policy.OWNER, method, route), true);
    }
  }
  const may = (method, url) => policy.mayRequest(policy.DEVICE, method, url);
  assert.equal(may('GET', '/api/folders?chosen'), true);
  assert.equal(may('GET', '/api/folders?chosen&path=/Users'), false);
  assert.equal(may('GET', '/api/folders?path=/Users'), false);
  assert.equal(may('GET', `/api/cheats?rom=${ROM}`), true);
  assert.equal(may('GET', '/api/bios?system=psx'), true);
  assert.equal(may('GET', '/api/bios?system='), false);
  for (const url of ['/api', '/api/', '/api/new-route', '/api/update/', '/api/systems/']) assert.equal(may('GET', url), false, url);
  assert.equal(may('GET', '/system/index.html'), true);
  assert.equal(may('POST', '/system/index.html'), false);
  for (const role of [undefined, null, '', 'admin', 'Owner']) {
    assert.equal(policy.mayRequest(role, 'POST', '/api/settings/reset'), false, `${role} is not the owner`);
    assert.equal(policy.mayRequest(role, 'GET', '/api/systems'), false, `${role} is no device either`);
  }
});

// ---------- the server ----------

test('the server refuses a device what is the owner\'s, and changes nothing', async () => {
  const conf = path.join(ARCHIVE, 'settings', 'lobby240p.conf');
  const before = fs.readFileSync(conf, 'utf8');
  for (const [method, url, body] of [
    ['PUT', '/api/settings', { changes: [{ level: 'global', key: 'player.volume', value: 10 }] }],
    ['POST', '/api/settings/reset', { level: 'global' }],
    ['PUT', '/api/library-state', { version: 4, selection: null, games: {} }],
    ['PUT', '/api/collections', { version: 1, collections: [] }],
    ['POST', '/api/demo', { action: 'install' }],
    ['POST', '/api/update/check', {}],
    ['POST', '/api/runtime/install', { version: '4.2.3', scope: 'all' }],
    ['DELETE', `/api/saves/state?${GAME}&id=autosave`],
    ['GET', '/api/folders'],
    ['GET', `/api/folders?path=${encodeURIComponent(TEMP_ROOT)}`],
    ['GET', '/api/lost-games'],
    ['GET', '/api/update'],
    ['GET', '/api/bios'],
    ['GET', '/api/cheats'],
  ]) {
    const answer = await ask('device', method, url, body && JSON.stringify(body), body ? json : {});
    assert.equal(answer.status, 403, `${method} ${url}`);
    assert.equal(answer.json.code, 'owner-only');
  }
  assert.equal(fs.readFileSync(conf, 'utf8'), before);
  assert.deepEqual(fs.readdirSync(path.join(ARCHIVE, 'settings')), ['lobby240p.conf']);
  assert.equal((await ask('owner', 'GET', '/api/folders')).status, 200);
  assert.equal((await ask('owner', 'GET', '/api/bios')).status, 200);
});

test('no answer to a device names a folder of the computer', async () => {
  const requests = [
    ['GET', '/api/systems'], ['GET', '/api/scan-folder?system=nes'], ['GET', '/api/scan-folder?system=snes'],
    ['GET', '/api/scan-folder?system=gb'],
    ['POST', '/api/exists', { paths: [ROM] }], ['POST', '/api/recognize', { paths: [ROM] }],
    ['GET', '/api/folders?chosen'], ['GET', '/api/demo'], ['GET', '/api/collections'], ['GET', '/api/library-state'],
    ['GET', '/api/settings'], ['GET', '/api/runtime'], ['GET', '/api/bios?system=psx'], ['GET', '/api/about'],
    ['GET', `/api/cheats?rom=${encodeURIComponent(ROM)}`], ['GET', `/api/saves?${GAME}`],
  ];
  for (const [method, url, body] of requests) {
    const answer = await ask('device', method, url, body && JSON.stringify(body), body ? json : {});
    assert.notEqual(answer.status, 403, url);
    assert.ok(answer.json, url);
    for (const secret of [TEMP_ROOT, JSON.stringify(TEMP_ROOT).slice(1, -1), 'private-', 'secret-project']) {
      assert.equal(answer.text.includes(secret), false, `${url} names ${secret}`);
    }
  }
  // The owner still sees them, and the device what it needs.
  assert.ok((await ask('owner', 'GET', '/api/settings')).json.entries.some((entry) => entry.value === LIBRARY));
  assert.equal((await ask('owner', 'GET', '/api/folders?chosen')).json.chosen.library.configured, LIBRARY);
  const settings = (await ask('device', 'GET', '/api/settings')).json;
  assert.equal(settings.global['saves.keepStates'].value, 3);
  assert.equal(settings.entries.some((entry) => entry.key === 'library.folder'), false);
  const { chosen } = (await ask('device', 'GET', '/api/folders?chosen')).json;
  assert.equal(chosen.library.available, true);
  assert.deepEqual(chosen.systems.gb, { configured: '', available: false, error: 'missing' });
  const cheats = (await ask('device', 'GET', `/api/cheats?rom=${encodeURIComponent(ROM)}`)).json;
  assert.equal(cheats.items.length, 1, 'a game\'s cheats are there');
});

test('a folder that may not be read is named to the owner only', () => {
  assert.deepEqual(policy.systemsForDevice([{ id: 'taxes', hasGames: false }, { id: 'nes', hasGames: false, folder: 'unreadable', path: '/Users/me/x' }]),
    [{ id: 'nes', hasGames: false, folder: 'unreadable' }]);
});

test('a device plays and saves; how many states stay is the server\'s setting', async () => {
  const save = (who, keep) => ask(who, 'POST', `/api/saves/state?${GAME}&kind=manual&keep=${keep}`, Buffer.from(`state ${Math.random()}`));
  for (let index = 0; index < 3; index++) assert.equal((await save('device', 1)).status, 200);
  assert.equal((await ask('device', 'GET', `/api/saves?${GAME}`)).json.states.length, 3, 'keep=1 from a device removes nothing');
  await save('device', 50);
  assert.equal((await ask('device', 'GET', `/api/saves?${GAME}`)).json.states.length, 3);
  await save('owner', 1);
  assert.equal((await ask('owner', 'GET', `/api/saves?${GAME}`)).json.states.length, 1, 'the owner\'s page says it as before');
  assert.equal((await ask('device', 'GET', ROM)).text, 'ROM');
});

test('a device adds to the library state and forgets no history', async () => {
  const change = (who, id, game) => ask(who, 'POST', '/api/library-state/changes',
    JSON.stringify({ id, revision: 'none', changes: { games: [{ systemId: 'nes', romPath: ROM, ...game }] } }), json);
  const games = async () => Object.values((await ask('owner', 'GET', '/api/library-state')).json.state.games);
  assert.equal((await change('device', 'device-play-1', { lastPlayed: 5, plays: 1, favorite: true })).status, 200);
  assert.deepEqual(await games(), [{ systemId: 'nes', romPath: ROM, lastPlayed: 5, playCount: 1, favorite: true }]);
  assert.equal((await change('device', 'device-gone-1', { removed: true })).status, 200);
  assert.equal((await games()).length, 1);
  await change('device', 'device-star-1', { favorite: false });
  assert.equal((await games())[0].favorite, undefined);
  await change('owner', 'owner-gone-1', { removed: true });
  assert.deepEqual(await games(), []);
});

test('a device writes only for games that are there or known', async () => {
  const change = (who, id, games) => ask(who, 'POST', '/api/library-state/changes', JSON.stringify({ id, revision: 'none', changes: { games } }), json);
  const paths = async () => Object.values((await ask('owner', 'GET', '/api/library-state')).json.state.games).map((game) => `${game.systemId} ${game.romPath}`);
  const gone = '/games/roms/nes/Gone.nes';
  const star = (systemId, romPath) => ({ systemId, romPath, favorite: true });
  const battery = (who, systemId, romPath) => {
    const list = Buffer.from(JSON.stringify([['a.srm', 4]]));
    return ask(who, 'POST', `/api/saves/battery?system=${systemId}&rom=${encodeURIComponent(romPath)}`, Buffer.concat([list, Buffer.from('SAVE')]), { 'X-List-Bytes': String(list.length) });
  };
  // Made up, or a real file under another system's name.
  await change('device', 'device-fake-1', [star('nes', gone), star('nes2', ROM), star('nes', '/games/roms/nes/../nes/x'), null, {}, star('nes', ROM), star('snes', '/games/roms/snes/Other.sfc')]);
  assert.deepEqual((await paths()).sort(), [`nes ${ROM}`, 'snes /games/roms/snes/Other.sfc'], 'also one in a folder elsewhere');
  for (const [systemId, romPath] of [['nes', gone], ['nes2', ROM]]) {
    assert.equal((await battery('device', systemId, romPath)).status, 404, `${systemId} ${romPath}`);
  }
  assert.equal((await ask('device', 'POST', `/api/saves/state?system=nes2&rom=${encodeURIComponent(ROM)}`, Buffer.from('state'))).status, 404);
  assert.equal(fs.existsSync(path.join(ARCHIVE, 'saves', 'nes2')), false, 'nothing is left behind');
  assert.equal((await battery('device', 'nes', ROM)).status, 200);

  // Its drive is out, but the owner has played it: the save is kept.
  await change('owner', 'owner-known-1', [star('nes', gone)]);
  assert.equal((await battery('device', 'nes', gone)).status, 200);
  // And once it has saves, those are enough.
  await change('owner', 'owner-known-2', [{ systemId: 'nes', romPath: gone, removed: true }]);
  assert.equal((await battery('device', 'nes', gone)).status, 200);
  for (const [systemId, romPath] of [['nes', ROM], ['snes', '/games/roms/snes/Other.sfc']]) await change('owner', `owner-clean-${systemId}`, [{ systemId, romPath, removed: true }]);
});

test('a device does not fill the library state for the owner', async () => {
  const file = path.join(ARCHIVE, 'settings', 'library-state.json');
  const before = fs.readFileSync(file, 'utf8');
  const games = {};
  for (let index = 0; index < 11000; index++) {
    const romPath = `/games/roms/nes/${'x'.repeat(100)}${index}.nes`;
    games[JSON.stringify(['nes', romPath])] = { systemId: 'nes', romPath, favorite: true };
  }
  const text = JSON.stringify({ version: 4, selection: null, games }, null, 2);
  assert.ok(text.length > 3 * 1024 * 1024 && text.length < 4 * 1024 * 1024, String(text.length));
  fs.writeFileSync(file, text);
  const change = (who, favorite) => ask(who, 'POST', '/api/library-state/changes',
    JSON.stringify({ id: `full-${who}-${favorite}`, revision: 'none', changes: { games: [{ systemId: 'nes', romPath: ROM, favorite }] } }), json);
  assert.equal((await change('device', true)).status, 413);
  assert.equal((await change('owner', true)).status, 200);
  assert.equal((await change('device', false)).status, 200, 'it may still take one away');
  fs.writeFileSync(file, before);
});

test('where a device is in the library is not where the computer is', async () => {
  const change = (who, romPath) => ask(who, 'POST', '/api/library-state/changes',
    JSON.stringify({ id: `select-${who}-1`, revision: 'none', changes: { selection: { systemId: 'nes', romPath }, games: [] } }), json);
  const selection = async () => (await ask('owner', 'GET', '/api/library-state')).json.state.selection;
  await change('owner', ROM);
  assert.equal((await change('device', '/games/roms/nes/Other.nes')).status, 200);
  assert.equal((await selection()).romPath, ROM);
});

test('the checks of the host name and of other sites come first for a device too', async () => {
  assert.equal((await ask('device', 'GET', '/api/systems', undefined, { Origin: 'http://attacker.example' })).status, 403);
  const status = await new Promise((resolve, reject) => {
    http.get({ host: HOST, port: deviceServer.address().port, path: '/api/systems', headers: { Host: 'attacker.example' } }, (res) => {
      res.resume();
      resolve(res.statusCode);
    }).on('error', reject);
  });
  assert.equal(status, 421);
});

test('in plain HTTP there is only the page before the browser\'s warning, for a paired device too', () => {
  const { PLAIN, PLAIN_FILES } = policy;
  for (const page of ['/system/', '/system/index.html']) assert.equal(policy.pageFor(PLAIN, page), '/system/warning.html');
  for (const url of PLAIN_FILES) assert.equal(policy.mayRequest(PLAIN, 'GET', url), true, url);
  assert.equal(policy.mayRequest(PLAIN, 'POST', '/api/pair'), false, 'no code goes over it');
  for (const url of ['/api/about', '/api/systems', '/system/js/launcher.js', '/system/js/pairPage.js', '/games/roms/nes/Game.nes', '/system/player.html']) {
    assert.equal(policy.mayRequest(PLAIN, 'GET', url), false, url);
  }
  // The page gets every file it names, and they are there.
  // So does a controller's, at an address of its own.
  assert.equal(policy.pageFor(PLAIN, '/pad'), '/system/pad.html');
  for (const role of ['owner', 'device', 'visitor']) assert.equal(policy.pageFor(role, '/pad'), '/pad');
  assert.equal(policy.mayRequest('visitor', 'GET', '/system/js/padPage.js'), false);
  const named = ['warning.html', 'pad.html'].flatMap((name) => (
    [...fs.readFileSync(path.join(__dirname, '../system', name), 'utf8').matchAll(/(?:href|src)="([^"]+)"/g)].map((match) => match[1])
  ));
  assert.ok(named.length >= 10);
  for (const url of named) {
    assert.ok(PLAIN_FILES.has(url), url);
    assert.ok(fs.existsSync(path.join(__dirname, '..', url)), url);
  }
});
