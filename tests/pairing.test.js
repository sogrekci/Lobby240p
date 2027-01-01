'use strict';

// Pairing a device on the home network (1.3, system/pairing.js): the code on
// the server's screen, the device's token, and the routes as the owner, a
// stranger and a paired device see them.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { closeServer } = require('./helpers/closeServer');

const TEMP_ROOT = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lobby240p-pairing-')));
const ARCHIVE = path.join(TEMP_ROOT, 'archive');
fs.mkdirSync(path.join(ARCHIVE, 'games', 'roms', 'nes'), { recursive: true });
fs.writeFileSync(path.join(ARCHIVE, 'games', 'roms', 'nes', 'Game.nes'), 'ROM');
process.env.LOBBY240P_TEST_ARCHIVE_ROOT = ARCHIVE;

const { createPairing, deviceCookie, nameFromUserAgent, COOKIE_NAME, CODE_MS, MAX_TRIES, MAX_DEVICES } = require('../system/pairing');
const { createDataStore } = require('../system/dataStore');
const policy = require('../system/accessPolicy');
const { server, handleRequest, networkRole, HOST } = require('../system/server');

const DEVICES_PATH = path.join(ARCHIVE, 'settings', 'devices.json');
const clear = () => fs.rmSync(path.join(ARCHIVE, 'settings'), { recursive: true, force: true });
const cookieOf = (token) => `${COOKIE_NAME}=${token}`;
const wrongFor = (code) => (code === '000000' ? '000001' : '000000');

function setup() {
  clear();
  const clock = { time: 1000000 };
  const dataStore = createDataStore(ARCHIVE);
  const create = () => createPairing({ dataStore, now: () => clock.time });
  return { clock, dataStore, create, pairing: create() };
}

// ---------- the module ----------

test('a code pairs one device, once; only the hash of its token is kept', () => {
  const { pairing, create } = setup();
  assert.throws(() => pairing.pair('123456'), { code: 'no-code' });
  const { code, triesLeft } = pairing.start().pairing;
  assert.match(code, /^\d{6}$/);
  assert.equal(triesLeft, MAX_TRIES);

  const { device, token } = pairing.pair(`${code.slice(0, 3)} ${code.slice(3)}`, { name: '  The\u202e iPad\n ' });
  assert.equal(device.name, 'The iPad');
  assert.match(token, /^[\w-]{43}$/);
  assert.throws(() => pairing.pair(code), { code: 'no-code' }, 'the code is used up');

  assert.equal(pairing.deviceOf(`other=1; ${cookieOf(token)}; x=y`).id, device.id);
  for (const header of [undefined, '', COOKIE_NAME, cookieOf(''), cookieOf(`${token}x`), cookieOf(token.slice(1)), `x${cookieOf(token)}`, cookieOf(device.id)]) {
    assert.equal(pairing.deviceOf(header), null, String(header));
  }
  const text = fs.readFileSync(DEVICES_PATH, 'utf8');
  assert.equal(text.includes(token), false);
  const { tokenHash } = JSON.parse(text).devices[0];
  assert.equal(pairing.deviceOf(cookieOf(tokenHash)), null, 'the file lets nobody in');
  assert.equal(JSON.stringify(pairing.status()).includes(tokenHash), false);
  // After a restart the device is still known, and no code is open.
  const restarted = create();
  assert.equal(restarted.deviceOf(cookieOf(token)).name, 'The iPad');
  assert.equal(restarted.status().pairing, null);
});

test('a code ends with its time, after five wrong tries, with a new one and when it is taken away', () => {
  const { pairing, clock } = setup();
  let { code } = pairing.start().pairing;
  clock.time += CODE_MS - 1;
  assert.ok(pairing.status().pairing);
  clock.time += 1;
  assert.equal(pairing.status().pairing, null);
  assert.throws(() => pairing.pair(code), { code: 'no-code' });

  ({ code } = pairing.start().pairing);
  for (let left = MAX_TRIES - 1; left >= 0; left--) {
    assert.throws(() => pairing.pair(wrongFor(code)), (error) => error.code === 'wrong-code' && error.details.triesLeft === left);
  }
  assert.throws(() => pairing.pair(code), { code: 'no-code' }, 'the right one comes too late');

  const first = pairing.start().pairing.code;
  let second = pairing.start().pairing.code;
  while (second === first) second = pairing.start().pairing.code;
  assert.throws(() => pairing.pair(first), { code: 'wrong-code' });
  pairing.stop();
  assert.throws(() => pairing.pair(second), { code: 'no-code' });

  ({ code } = pairing.start().pairing);
  for (const value of [undefined, null, 5, {}, [code], '']) assert.throws(() => pairing.pair(value), /code|screen/);
  assert.equal(fs.existsSync(DEVICES_PATH), false);
});

test('a removed device is a stranger at once; the others stay', () => {
  const { pairing } = setup();
  const pair = (name) => pairing.pair(pairing.start().pairing.code, { name });
  const ipad = pair('iPad');
  const laptop = pair('Laptop');
  assert.equal(pairing.remove('nobody'), false);
  assert.equal(pairing.remove(ipad.device.id), true);
  assert.equal(pairing.deviceOf(cookieOf(ipad.token)), null);
  assert.equal(pairing.deviceOf(cookieOf(laptop.token)).name, 'Laptop');
  assert.deepEqual(pairing.status().devices.map((device) => device.name), ['Laptop']);
});

test('a damaged list lets nobody in and is never overwritten', () => {
  const { pairing, create } = setup();
  const { token } = pairing.pair(pairing.start().pairing.code);
  for (const text of ['{broken', '{"version":9,"devices":[]}', '[]', 'null']) {
    fs.writeFileSync(DEVICES_PATH, text);
    const again = create();
    assert.equal(again.deviceOf(cookieOf(token)), null);
    assert.ok(again.status().readError);
    assert.throws(() => again.start(), { code: 'damaged' });
    assert.throws(() => again.remove('x'), { code: 'damaged' });
    assert.equal(fs.readFileSync(DEVICES_PATH, 'utf8'), text);
  }
  // One bad entry does not take the others with it.
  const good = { id: 'a'.repeat(16), name: 'Good', pairedAt: 5, tokenHash: 'b'.repeat(64) };
  fs.writeFileSync(DEVICES_PATH, JSON.stringify({ version: 1, devices: [null, { id: 'x' }, { ...good, tokenHash: '' }, good] }));
  assert.deepEqual(create().status().devices, [{ id: good.id, name: 'Good', pairedAt: 5 }]);
});

test('when the list cannot be written, nobody is paired or removed, and the code stays', () => {
  const { dataStore, clock } = setup();
  let full = false;
  const pairing = createPairing({
    now: () => clock.time,
    dataStore: { readText: dataStore.readText, writeText: (...args) => { if (full) throw new Error('disk full'); return dataStore.writeText(...args); } },
  });
  const first = pairing.pair(pairing.start().pairing.code);
  const { code } = pairing.start().pairing;
  full = true;
  assert.throws(() => pairing.pair(code), /disk full/);
  assert.throws(() => pairing.remove(first.device.id), /disk full/);
  assert.equal(pairing.status().devices.length, 1);
  full = false;
  assert.ok(pairing.pair(code).token);
});

test('the number of devices is limited', () => {
  const { pairing } = setup();
  for (let index = 0; index < MAX_DEVICES; index++) pairing.pair(pairing.start().pairing.code);
  assert.throws(() => pairing.start(), { code: 'full' });
});

test('a device without a name is called what its browser says', () => {
  assert.equal(nameFromUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 27_0) AppleWebKit/605.1.15 Version/27.0 Mobile/15E148 Safari/604.1'), 'iPhone, Safari');
  assert.equal(nameFromUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/159.0.0.0 Safari/537.36'), 'Mac or iPad, Chrome');
  assert.equal(nameFromUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64) Chrome/159.0 Safari/537.36 Edg/159.0'), 'Windows, Edge');
  assert.equal(nameFromUserAgent(undefined), 'A device');
});

test('the cookie is not for scripts or other sites', () => {
  const cookie = deviceCookie('T');
  for (const part of ['; HttpOnly', '; Secure', '; SameSite=Strict', '; Path=/', '; Max-Age=34560000']) assert.ok(cookie.includes(part), part);
  assert.equal(/Domain/.test(cookie), false);
});

// ---------- the routes ----------

// As the listener on the home network will call it.
const networkServer = http.createServer((req, res) => handleRequest(req, res, networkRole(req)));
const ports = {};
test.before(async () => {
  for (const [name, which] of [['owner', server], ['network', networkServer]]) {
    await new Promise((resolve, reject) => {
      which.once('error', reject);
      which.listen(0, HOST, resolve);
    });
    ports[name] = which.address().port;
  }
});
test.after(async () => {
  await closeServer(server);
  await closeServer(networkServer);
  fs.rmSync(TEMP_ROOT, { recursive: true, force: true });
});

async function ask(who, method, url, { body, cookie, headers = {} } = {}) {
  const response = await fetch(`http://${HOST}:${ports[who]}${url}`, {
    method,
    redirect: 'manual',
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers },
    body: body && JSON.stringify(body),
  });
  const text = await response.text();
  let json = null;
  try { json = JSON.parse(text); } catch (error) { json = null; }
  return { status: response.status, json, text, cookie: response.headers.get('set-cookie') };
}

test('a stranger gets nothing but the pairing page; the code from the owner\'s screen makes it a device', async () => {
  clear();
  for (const [method, url] of [['GET', '/system/js/launcher.js'], ['GET', '/system/css/es.css'], ['GET', '/system/player.html'], ['GET', '/system/PAIR.html'],
    ['GET', '/system/js/../js/launcher.js'], ['GET', '/system/js/%70airPage.js'], ['POST', '/system/'], ['GET', '/games/roms/nes/Game.nes'],
    ['HEAD', '/games/roms/nes/Game.nes'], ['GET', '/api/systems'], ['GET', '/api/devices'], ['POST', '/api/devices/pairing'],
    ['GET', '/api/bios/pack/x'], ['GET', '/runtime/emulatorjs/4.2.3/loader.js'], ['GET', '/api/pair'], ['GET', '/nothing']]) {
    const answer = await ask('network', method, url);
    assert.equal(answer.status, 401, `${method} ${url}`);
    if (method !== 'HEAD') assert.equal(answer.json.code, 'not-paired');
  }
  for (const url of ['/system/', '/system/index.html', '/system/pair.html']) {
    assert.match((await ask('network', 'GET', url)).text, /PAIR THIS DEVICE/, url);
  }
  assert.equal((await ask('network', 'GET', '/')).status, 302);
  // Every file the page names is one a stranger gets.
  const page = (await ask('network', 'GET', '/system/')).text;
  const files = [...page.matchAll(/(?:src|href)="([^"]+)"/g)].map((match) => match[1]);
  files.push(.../url\('([^']+)'\)/.exec((await ask('network', 'GET', '/system/css/pair.css')).text).slice(1));
  assert.equal(files.length, 6);
  for (const url of files) assert.equal((await ask('network', 'GET', url)).status, 200, url);
  assert.equal((await ask('network', 'POST', '/api/pair', { body: { code: '123456' } })).json.code, 'no-code');

  const started = await ask('owner', 'POST', '/api/devices/pairing');
  const { code } = started.json.pairing;
  const wrong = await ask('network', 'POST', '/api/pair', { body: { code: wrongFor(code) } });
  assert.equal(wrong.status, 403);
  assert.deepEqual([wrong.json.code, wrong.json.triesLeft, wrong.cookie], ['wrong-code', MAX_TRIES - 1, null]);

  // Another site's page may not guess codes through the device's browser.
  const other = await ask('network', 'POST', '/api/pair', { body: { code }, headers: { Origin: 'http://attacker.example' } });
  assert.equal(other.status, 403);
  assert.equal((await ask('owner', 'GET', '/api/devices')).json.pairing.triesLeft, MAX_TRIES - 1);

  const paired = await ask('network', 'POST', '/api/pair', { body: { code, name: 'iPad' } });
  assert.equal(paired.status, 200);
  const cookie = paired.cookie.split(';')[0];
  assert.match((await ask('network', 'GET', '/system/', { cookie })).text, /id="app-view"/, 'the launcher, at the same address');
  assert.equal(paired.text.includes(cookie.split('=')[1]), false, 'the token is only in the cookie');

  assert.equal((await ask('network', 'GET', '/games/roms/nes/Game.nes', { cookie })).text, 'ROM');
  assert.equal((await ask('network', 'GET', '/api/systems', { cookie })).status, 200);
  for (const [method, url] of [['GET', '/api/devices'], ['DELETE', `/api/devices?id=${paired.json.device.id}`], ['POST', '/api/devices/pairing'], ['POST', '/api/settings/reset']]) {
    assert.equal((await ask('network', method, url, { cookie })).json.code, 'owner-only', `${method} ${url}`);
  }

  const list = (await ask('owner', 'GET', '/api/devices')).json;
  assert.deepEqual(list.devices, [paired.json.device]);
  assert.equal(list.pairing, null);
  assert.equal((await ask('owner', 'DELETE', '/api/devices?id=nobody')).status, 404);
  assert.equal((await ask('owner', 'DELETE', `/api/devices?id=${paired.json.device.id}`)).status, 200);
  assert.equal((await ask('network', 'GET', '/api/systems', { cookie })).status, 401);
});

test('the owner takes a code away; methods and sizes are bounded', async () => {
  clear();
  const { code } = (await ask('owner', 'POST', '/api/devices/pairing')).json.pairing;
  assert.equal((await ask('owner', 'POST', '/api/pair', { body: { code } })).status, 400, 'the computer itself needs none');
  assert.equal((await ask('owner', 'DELETE', '/api/devices/pairing')).json.pairing, null);
  assert.equal((await ask('network', 'POST', '/api/pair', { body: { code } })).status, 409);
  assert.equal((await ask('network', 'POST', '/api/pair', { body: { code: 'x'.repeat(2000) } })).status, 413);
  assert.equal((await ask('owner', 'GET', '/api/pair')).status, 405);
  assert.equal((await ask('owner', 'PUT', '/api/devices')).status, 405);
  assert.equal((await ask('owner', 'GET', '/api/devices/pairing')).status, 405);
});

test('a request from the network is never the owner\'s', () => {
  for (const headers of [{}, { cookie: 'role=owner' }, { host: '127.0.0.1', 'x-forwarded-for': '127.0.0.1' }]) {
    assert.equal(networkRole({ headers }), policy.VISITOR);
  }
});
