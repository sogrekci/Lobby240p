'use strict';

// LAN access (1.3): which address is the home network's, the second listener
// (system/lanListener.js), how much a device may ask for
// (system/requestLimits.js), and the real server behind it. Nothing here
// listens anywhere but on 127.0.0.1, which stands in for the home address.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const TEMP_ROOT = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lobby240p-lan-')));
const ARCHIVE = path.join(TEMP_ROOT, 'archive');
fs.mkdirSync(path.join(ARCHIVE, 'games', 'roms', 'nes'), { recursive: true });
fs.writeFileSync(path.join(ARCHIVE, 'games', 'roms', 'nes', 'Game.nes'), 'ROM');
process.env.LOBBY240P_TEST_ARCHIVE_ROOT = ARCHIVE;

const { createLanListener, findHomeAddress, homeAddresses, MAX_CONNECTIONS_EACH } = require('../system/lanListener');
const { createRequestLimits, RATES, MAX_UPLOADS_EACH, MAX_UPLOADS, SMALL_BODY_BYTES } = require('../system/requestLimits');
const { createPairing, COOKIE_NAME } = require('../system/pairing');
const settingsSchema = require('../system/js/settingsSchema');
const { certificateFor, makeCertificate } = require('../system/certificate');
const { handleNetworkRequest, handlePlainRequest, dataStore } = require('../system/server');

const HOME = '127.0.0.1';
test.after(() => fs.rmSync(TEMP_ROOT, { recursive: true, force: true }));

// Not fetch, so that the Host can be anything. The certificate is our own.
function get(url, { headers = {}, method = 'GET' } = {}) {
  return new Promise((resolve, reject) => {
    const secure = String(url).startsWith('https:');
    const req = (secure ? https : http).request(url, { method, headers, agent: false, ...(secure && { rejectUnauthorized: false }) }, (res) => {
      let text = '';
      res.on('data', (chunk) => { text += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
    });
    req.on('error', reject);
    req.end();
  });
}

// ---------- the address ----------

const v4 = (address, internal = false) => ({ family: 'IPv4', address, internal });

test('only a private address of a real interface is the home network\'s', async () => {
  assert.deepEqual(homeAddresses({
    lo0: [v4('127.0.0.1', true)],
    en0: [{ family: 'IPv6', address: 'fe80::1', internal: false }, v4('192.168.1.20')],
    en5: [v4('169.254.10.1'), v4('172.32.0.1'), v4('8.8.8.8')],
    en6: [v4('172.16.0.4')],
    en7: [{ family: 4, address: '10.0.0.5', internal: false }],
    utun3: [v4('10.8.0.2')], docker0: [v4('172.17.0.1')], bridge100: [v4('192.168.64.1')],
    'vEthernet (WSL)': [v4('172.20.0.1')], 'VirtualBox Host-Only Network': [v4('192.168.56.1')],
  }), ['192.168.1.20', '10.0.0.5', '172.16.0.4']);
  assert.deepEqual(homeAddresses({}), []);

  const two = { networkInterfaces: () => ({ a: [v4('192.168.56.1')], b: [v4('10.0.0.5')] }) };
  assert.equal(await findHomeAddress({ ...two, route: async () => '10.0.0.5' }), '10.0.0.5', 'the one the system uses');
  assert.equal(await findHomeAddress({ ...two, route: async () => '10.8.0.2' }), '192.168.56.1', 'a VPN\'s is none');
  assert.equal(await findHomeAddress({ ...two, route: async () => null }), '192.168.56.1');
  assert.equal(await findHomeAddress({ networkInterfaces: () => ({ en0: [v4('8.8.8.8')] }) }), null);
});

// ---------- the listener ----------

const certificate = makeCertificate(HOME);
const quiet = { log() {}, checkMs: 1000000, certificateFor: () => certificate, onPlainRequest: (req, res, isOwnHost) => res.end(`plain ${isOwnHost(req)}`) };

test('it listens while it is on, tells its address, and is gone at once when off', async () => {
  const lan = createLanListener({
    ...quiet, port: 0, findAddress: async () => HOME,
    onRequest: (req, res, isOwnHost) => res.end(String(isOwnHost(req))),
  });
  assert.deepEqual(lan.status(), { enabled: false, url: null, error: null });
  await lan.set(true);
  const { url, error } = lan.status();
  assert.match(url, /^https:\/\/127\.0\.0\.1:\d+\/$/);
  assert.equal(error, null);
  const { port } = new URL(url);

  // Only its exact address is its own.
  assert.equal((await get(url)).text, 'true');
  for (const host of [HOME, `localhost:${port}`, `${HOME}:${Number(port) + 1}`, `attacker.example:${port}`, `${HOME}:${port}.attacker.example`]) {
    assert.equal((await get(url, { headers: { Host: host } })).text, 'false', host);
  }

  // The same port in plain HTTP is another matter.
  const plain = await get(url.replace('https:', 'http:'));
  assert.equal(plain.text, 'plain true');
  assert.equal(plain.headers.connection, 'close');
  assert.equal((await get(url.replace('https:', 'http:'), { headers: { Host: 'attacker.example' } })).text, 'plain false');

  // A connection that is held open does not keep it there.
  const held = net.connect(Number(port), HOME);
  await new Promise((resolve) => held.once('connect', resolve));
  const ended = new Promise((resolve) => held.once('close', resolve));
  held.on('error', () => {});
  await lan.set(false);
  await ended;
  await assert.rejects(get(url), { code: 'ECONNREFUSED' });
  assert.deepEqual(lan.status(), { enabled: false, url: null, error: null });
});

test('a large body and many requests on one connection arrive whole', async () => {
  const lan = createLanListener({
    ...quiet, port: 0, findAddress: async () => HOME,
    onRequest: (req, res) => { let size = 0; req.on('data', (part) => { size += part.length; }); req.on('end', () => res.end(String(size))); },
  });
  await lan.set(true);
  const agent = new https.Agent({ keepAlive: true, maxSockets: 1, rejectUnauthorized: false });
  try {
    for (const size of [0, 5000000, 1, 70000]) {
      const text = await new Promise((resolve, reject) => {
        const req = https.request(lan.status().url, { method: 'POST', agent }, (res) => { let all = ''; res.on('data', (part) => { all += part; }); res.on('end', () => resolve(all)); });
        req.on('error', reject);
        req.end(Buffer.alloc(size, 7));
      });
      assert.equal(text, String(size));
    }
  } finally {
    agent.destroy();
    await lan.set(false);
  }
});

test('a connection that is neither HTTPS nor HTTP does no harm', async () => {
  const lan = createLanListener({ ...quiet, port: 0, findAddress: async () => HOME, onRequest: (req, res) => res.end('ok') });
  await lan.set(true);
  const { url } = lan.status();
  for (const bytes of [Buffer.from([0x16, 1, 2, 3, 4, 5, 6, 7]), Buffer.from([0, 0, 0]), Buffer.from('GET\r\n\r\n')]) {
    const socket = net.connect(Number(new URL(url).port), HOME);
    socket.on('error', () => {});
    socket.end(bytes);
    await new Promise((resolve) => { socket.once('close', resolve); socket.resume(); });
  }
  assert.equal((await get(url)).text, 'ok');
  await lan.set(false);
});

test('one address gets only so many connections, and gets them back', async () => {
  const lan = createLanListener({ ...quiet, port: 0, findAddress: async () => HOME, onRequest: (req, res) => res.end('ok') });
  await lan.set(true);
  const { url } = lan.status();
  const { port } = new URL(url);
  const held = [];
  try {
    for (let index = 0; index < MAX_CONNECTIONS_EACH; index++) {
      const socket = net.connect(Number(port), HOME);
      socket.on('error', () => {});
      held.push(socket);
      await new Promise((resolve) => { socket.once('connect', resolve); });
    }
    await assert.rejects(get(url));
    const ended = held.slice(0, 5).map((socket) => new Promise((resolve) => { socket.once('close', resolve); socket.destroy(); }));
    await Promise.all(ended);
    for (let tries = 0; ; tries++) {
      const answer = await get(url).catch(() => null);
      if (answer) { assert.equal(answer.text, 'ok'); break; }
      assert.ok(tries < 50, 'still refused');
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  } finally {
    held.forEach((socket) => socket.destroy());
    await lan.set(false);
  }
});

test('switched on and off quickly, it ends as it was set last', async () => {
  const lan = createLanListener({ ...quiet, port: 0, findAddress: async () => HOME, onRequest: (req, res) => res.end() });
  await Promise.all([lan.set(true), lan.set(false), lan.set(true), lan.set(false)]);
  assert.equal(lan.status().url, null);
  await Promise.all([lan.set(true), lan.set(false), lan.set(true)]);
  assert.ok(lan.status().url);
  // Closed in the same moment as it is opened.
  await lan.set(false);
  const opening = lan.set(true);
  await new Promise((resolve) => setImmediate(resolve));
  await lan.set(false);
  await opening;
  assert.equal(lan.status().url, null);
  await lan.set(true);
  assert.ok(lan.status().url, 'and it still works after that');
  await lan.set(false);
});

test('it follows the address, waits for a network and for a port in use', async () => {
  let address = null;
  const blocker = http.createServer((req, res) => res.end('blocker'));
  await new Promise((resolve) => blocker.listen(0, HOME, resolve));
  const lan = createLanListener({ ...quiet, port: blocker.address().port, findAddress: async () => address, onRequest: (req, res) => res.end('lobby') });
  const silence = console.error;
  console.error = () => {};
  try {
    await lan.set(true);
    assert.deepEqual(lan.status(), { enabled: true, url: null, error: 'no-network' });
    address = HOME;
    await lan.check();
    assert.deepEqual(lan.status(), { enabled: true, url: null, error: 'port-in-use' });
    await new Promise((resolve) => { blocker.close(resolve); blocker.closeAllConnections?.(); });
    await lan.check();
    const { url } = lan.status();
    assert.equal((await get(url)).text, 'lobby');
    await lan.check();
    assert.equal(lan.status().url, url, 'the same address: nothing is opened again');
    address = null; // the Wi-Fi is gone
    await lan.check();
    assert.deepEqual(lan.status(), { enabled: true, url: null, error: 'no-network' });
    await assert.rejects(get(url), { code: 'ECONNREFUSED' });
  } finally {
    console.error = silence;
    await lan.set(false);
  }
});

test('before a restart a request under way is finished', async () => {
  let answer;
  const arrived = new Promise((resolve) => {
    answer = { resolve };
  });
  const lan = createLanListener({
    ...quiet, port: 0, findAddress: async () => HOME,
    onRequest: (req, res) => { answer.send = () => res.end('saved'); answer.resolve(); },
  });
  await lan.set(true);
  const { url } = lan.status();
  const request = get(url);
  await arrived;
  const finished = lan.finish();
  await assert.rejects(get(url), { code: 'ECONNREFUSED' });
  answer.send();
  assert.equal((await request).text, 'saved');
  await finished;
});

// ---------- limits ----------

test('a device has its own bucket of requests, which fills again', () => {
  const clock = { time: 0 };
  const limits = createRequestLimits({ now: () => clock.time });
  for (let index = 0; index < RATES.visitor.burst; index++) assert.equal(limits.take('a', 'visitor'), true);
  assert.equal(limits.take('a', 'visitor'), false);
  assert.equal(limits.take('b', 'visitor'), true, 'another one is not held up');
  clock.time += 1000;
  for (let index = 0; index < RATES.visitor.perSecond; index++) assert.equal(limits.take('a', 'visitor'), true);
  assert.equal(limits.take('a', 'visitor'), false);
  clock.time -= 5000; // the clock was set back
  assert.equal(limits.take('a', 'visitor'), false);
});

test('only so many large bodies at once, each and in all', () => {
  const limits = createRequestLimits();
  const upload = (headers, method = 'POST') => limits.isUpload({ method, headers });
  assert.equal(upload({ 'content-length': String(SMALL_BODY_BYTES) }), false);
  assert.equal(upload({ 'content-length': String(SMALL_BODY_BYTES + 1) }), true);
  assert.equal(upload({ 'transfer-encoding': 'chunked' }), true, 'one that does not say');
  assert.equal(upload({ 'content-length': 'x' }), true);
  assert.equal(upload({}), false);
  assert.equal(upload({ 'content-length': '999999999' }, 'GET'), false);

  const mine = Array.from({ length: MAX_UPLOADS_EACH }, () => limits.startUpload('a'));
  assert.ok(mine.every(Boolean));
  assert.equal(limits.startUpload('a'), null);
  const others = [];
  for (let over = limits.startUpload('b'); over; over = limits.startUpload(`b${others.length}`)) others.push(over);
  assert.equal(mine.length + others.length, MAX_UPLOADS);
  mine[0]();
  mine[0](); // told twice, counted once
  assert.ok(limits.startUpload('c'));
  assert.equal(limits.startUpload('d'), null);
});

// ---------- the real server behind it ----------

test('from the home network: pair first, then play; never as the owner, never under another name', async () => {
  const lan = createLanListener({ ...quiet, port: 0, findAddress: async () => HOME, onRequest: handleNetworkRequest, onPlainRequest: handlePlainRequest });
  // A device paired before; the server reads the list when it is first asked.
  const pairing = createPairing({ dataStore });
  const { token } = pairing.pair(pairing.start().pairing.code, { name: 'iPad' });
  await lan.set(true);
  try {
    const { url } = lan.status();
    const Cookie = `${COOKIE_NAME}=${token}`;
    const rom = `${url}games/roms/nes/Game.nes`;
    assert.equal((await get(rom)).status, 401);
    assert.equal((await get(rom, { headers: { Cookie } })).text, 'ROM');
    const page = await get(`${url}system/`, { headers: { Cookie } });
    assert.equal(page.status, 200);
    // It comes from 127.0.0.1 here, and still is not the owner.
    assert.equal((await get(`${url}api/settings/reset`, { method: 'POST', headers: { Cookie } })).status, 403);
    assert.equal((await get(`${url}api/lan`, { headers: { Cookie } })).status, 403);
    assert.equal((await get(rom, { headers: { Cookie, Host: 'attacker.example' } })).status, 421);
    assert.equal((await get(rom, { headers: { Cookie, Host: `localhost:${new URL(url).port}` } })).status, 421);
    const Origin = url.slice(0, -1);
    const exists = (origin) => get(`${url}api/exists`, { method: 'POST', headers: { Cookie, Origin: origin } });
    assert.equal((await exists('https://attacker.example')).status, 403);
    assert.equal((await exists(Origin.replace('https:', 'http:'))).status, 403, 'nor does the page in plain HTTP');
    assert.equal((await exists(Origin)).status, 400, 'its own page gets through (to an empty body)');

    // In plain HTTP even a paired device gets only the page before the warning.
    const plain = url.replace('https:', 'http:');
    const before = await get(`${plain}system/`, { headers: { Cookie } });
    assert.equal(before.status, 200);
    assert.match(before.text, /A WARNING COMES NEXT/);
    assert.equal(before.headers['x-frame-options'], 'DENY');
    assert.equal((await get(plain)).headers.location, '/system/');
    for (const path of ['games/roms/nes/Game.nes', 'api/about', 'system/index.html?x', 'system/js/launcher.js', 'system/pair.html']) {
      const answer = await get(plain + path, { headers: { Cookie } });
      if (path.startsWith('system/index')) assert.match(answer.text, /A WARNING COMES NEXT/);
      else assert.equal(answer.status, 403, path);
    }
    assert.equal((await get(`${plain}api/pair`, { method: 'POST', headers: { Origin: plain.slice(0, -1) } })).status, 403);

    // A phone as a controller: its page, which https:// leads to as well.
    const pad = await get(`${plain}pad`);
    assert.equal(pad.status, 200);
    assert.match(pad.text, /padPage\.js/);
    assert.equal(pad.headers['x-frame-options'], 'DENY');
    for (const headers of [{}, { Cookie }]) assert.equal((await get(`${url}pad`, { headers })).headers.location, `${plain}pad`);

    // A stranger who asks too much is held up; the device is not.
    const statuses = [];
    for (let index = 0; index < RATES.visitor.burst + 20; index++) statuses.push((await get(rom)).status);
    assert.ok(statuses.includes(429));
    assert.equal((await get(rom, { headers: { Cookie } })).status, 200);
  } finally {
    await lan.set(false);
  }
});

test('server.lan is off by default and global only', () => {
  assert.equal(settingsSchema.resolveSettings([])['server.lan'].value, false);
  assert.deepEqual(settingsSchema.getDefinition('server.lan').levels, ['global']);
});
