'use strict';

// Phones as controllers (1.3b): the WebSocket of our own
// (system/webSocket.js), who plays which player (system/controllerSession.js)
// and the way there through the real server. Only on 127.0.0.1.

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const TEMP_ROOT = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lobby240p-pads-')));
process.env.LOBBY240P_TEST_ARCHIVE_ROOT = TEMP_ROOT;

const { acceptWebSocket, MAX_BYTES } = require('../system/webSocket');
const session = require('../system/controllerSession');
const { createLanListener } = require('../system/lanListener');
const { makeCertificate } = require('../system/certificate');
const policy = require('../system/accessPolicy');
const { server, handlePlainUpgrade, controllers } = require('../system/server');

const HOME = '127.0.0.1';
test.after(() => { controllers.end(); server.close(); fs.rmSync(TEMP_ROOT, { recursive: true, force: true }); });

// ---------- a browser's side (Node 18 has no WebSocket) ----------

function masked(opcode, data, { first = 0x80 | opcode } = {}) {
  const body = Buffer.from(data);
  const mask = crypto.randomBytes(4);
  const head = body.length < 126 ? [first, 0x80 | body.length] : [first, 0x80 | 126, body.length >> 8, body.length & 0xff];
  return Buffer.concat([Buffer.from(head), mask, body.map((byte, index) => byte ^ mask[index & 3])]);
}

// { status } when refused, else { said, next(), say(), raw(), closed }.
function connect(port, url, { headers = {}, origin = `http://${HOME}:${port}` } = {}) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, HOME);
    let text = Buffer.alloc(0);
    let client = null;
    let wake = () => {};
    socket.on('error', reject);
    const lines = { Host: `${HOME}:${port}`, Upgrade: 'websocket', Connection: 'Upgrade', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==', ...(origin && { Origin: origin }), ...headers };
    socket.write(`GET ${url} HTTP/1.1\r\n${Object.entries(lines).map(([key, value]) => `${key}: ${value}\r\n`).join('')}\r\n`);
    const closed = new Promise((done) => { socket.once('close', done); });
    socket.on('data', (chunk) => {
      text = Buffer.concat([text, chunk]);
      if (!client) {
        const end = text.indexOf('\r\n\r\n');
        if (end < 0) return;
        const head = text.toString('latin1', 0, end);
        text = text.subarray(end + 4);
        const status = Number(head.split(' ')[1]);
        if (status !== 101) { socket.destroy(); resolve({ status }); return; }
        client = {
          status, head, said: [], closeCode: null, closed, socket,
          raw: (bytes) => socket.write(bytes),
          say: (message) => socket.write(masked(1, JSON.stringify(message))),
          // The next message of a type (or the next input).
          async next(type) {
            for (;;) {
              const index = client.said.findIndex((message) => (type ? message.type === type : Array.isArray(message)));
              if (index >= 0) return client.said.splice(index, 1)[0];
              await new Promise((done) => { wake = done; });
            }
          },
        };
        resolve(client);
      }
      while (text.length >= 2) {
        const long = text[1] === 126;
        const start = long ? 4 : 2;
        const length = long ? text.readUInt16BE(2) : text[1];
        if (text.length < start + length) break;
        const data = text.subarray(start, start + length);
        if ((text[0] & 15) === 1) client.said.push(JSON.parse(data.toString()));
        if ((text[0] & 15) === 8) client.closeCode = data.readUInt16BE(0);
        if ((text[0] & 15) === 10) client.said.push({ type: 'pong', text: data.toString() });
        text = text.subarray(start + length);
      }
      wake();
    });
  });
}

// ---------- the WebSocket ----------

async function withEcho(run) {
  const heard = [];
  let gone = 0;
  const echo = http.createServer();
  echo.on('upgrade', (req, socket, head) => {
    const link = acceptWebSocket(req, socket, head, { onMessage: (text) => { heard.push(text); link.send(JSON.stringify({ type: 'echo', text })); }, onClose: () => { gone++; } });
  });
  await new Promise((resolve) => { echo.listen(0, HOME, resolve); });
  try { await run(echo.address().port, heard, () => gone); } finally { await new Promise((resolve) => { echo.close(resolve); }); }
}

test('a WebSocket answers as the protocol says', () => withEcho(async (port, heard, gone) => {
  const client = await connect(port, '/');
  assert.match(client.head, /Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK\+xOo=/, 'the example of RFC 6455');
  client.raw(masked(1, 'merhaba ç'));
  assert.equal((await client.next('echo')).text, 'merhaba ç');
  // Two at once, and one cut in the middle.
  const long = masked(1, 'x'.repeat(300));
  client.raw(Buffer.concat([masked(1, 'a'), long.subarray(0, 50)]));
  assert.equal((await client.next('echo')).text, 'a');
  client.raw(long.subarray(50));
  assert.equal((await client.next('echo')).text.length, 300);
  client.raw(masked(9, 'hey'));
  assert.equal((await client.next('pong')).text, 'hey');
  client.raw(masked(8, Buffer.from([3, 232])));
  await client.closed;
  assert.equal(client.closeCode, 1000);
  for (let tries = 0; !gone() && tries < 100; tries++) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(gone(), 1);
  assert.equal(heard.length, 3);
}));

test('a WebSocket ends at what it does not take', () => withEcho(async (port, heard) => {
  const unmasked = Buffer.concat([Buffer.from([0x81, 1]), Buffer.from('a')]);
  for (const [bytes, code] of [
    [unmasked, 1002], [masked(2, 'a'), 1003], [masked(1, 'a', { first: 0x01 }), 1003], [masked(1, 'a', { first: 0xc1 }), 1003],
    [masked(1, 'x'.repeat(MAX_BYTES + 1)), 1009], [Buffer.from([0x81, 0xff, 0, 0, 0, 0, 255, 255, 255, 255]), 1009], [masked(9, 'x'.repeat(126)), 1002],
  ]) {
    const client = await connect(port, '/');
    client.raw(bytes);
    await client.closed;
    assert.equal(client.closeCode, code);
  }
  assert.deepEqual(heard, []);
  assert.equal((await connect(port, '/', { headers: { 'Sec-WebSocket-Version': '8' } })).status, 400);
  assert.equal((await connect(port, '/', { headers: { 'Sec-WebSocket-Key': 'short' } })).status, 400);
}));

// ---------- the session, with a clock of its own ----------

function setUp({ codes = ['482915', '111111', '222222'] } = {}) {
  const clock = { time: 1000000, allowed: true };
  let next = 0;
  const pads = session.createControllerSession({ now: () => clock.time, tickMs: 0, isAllowed: () => clock.allowed, makeCode: () => codes[next++ % codes.length] });
  const line = (add) => {
    const end = { said: [], open: true };
    const link = { send: (text) => { end.said.push(JSON.parse(text)); }, close: () => { if (end.open) { end.open = false; end.calls?.gone(); } } };
    end.calls = add(link);
    end.say = (message) => end.calls.message(typeof message === 'string' ? message : JSON.stringify(message));
    end.drop = () => link.close();
    end.last = (type) => end.said.filter((message) => message.type === type).pop();
    end.inputs = () => end.said.filter(Array.isArray);
    return end;
  };
  const host = () => line((link) => pads.addHost(link));
  const phone = (message, address = '10.0.0.5', name = 'iPhone, Safari') => {
    const end = line((link) => pads.addPad(link, { address, name }));
    if (message) end.say(message);
    return end;
  };
  const wait = (ms) => { clock.time += ms; pads.tick(); };
  return { clock, pads, host, phone, wait };
}
const JOIN = { type: 'join', code: '482915' };
const GAME = { type: 'game', layout: 'snes' };

test('phones take the players after the computer\'s, and press for theirs', () => {
  const { host, phone } = setUp();
  const computer = host();
  computer.say({ type: 'open' });
  assert.deepEqual(computer.last('state'), { type: 'state', open: true, code: '482915', pads: [] });
  computer.say({ type: 'local', players: [1, 3] });
  computer.say(GAME);
  const first = phone(JOIN);
  const second = phone(JOIN, '10.0.0.6', 'Android, Chrome');
  const third = phone(JOIN);
  assert.deepEqual([first, second, third].map((end) => end.last('you').player), [2, 4, null]);
  assert.deepEqual(first.last('you').taken, [1, 3, 4]);
  assert.deepEqual(first.last('game'), { type: 'game', layout: 'snes', paused: false, trying: false });
  assert.deepEqual(computer.last('state').pads.map((pad) => [pad.player, pad.name, pad.connected]), [[2, 'iPhone, Safari', true], [4, 'Android, Chrome', true], [null, 'iPhone, Safari', true]]);
  assert.equal(JSON.stringify(computer.said).includes(first.last('you').key), false, 'a phone\'s key is its own');
  first.say([8, 1]);
  second.say([16, 20000]);
  third.say([8, 1]);
  first.say([8, 0]);
  first.say([3, 0]); // was not down
  assert.deepEqual(computer.inputs(), [[2, 8, 1], [4, 16, 20000], [2, 8, 0]]);
  // A free place goes to the one that waits.
  second.say({ type: 'leave' });
  assert.equal(second.open, false);
  assert.equal(third.last('you').player, 4);
  assert.deepEqual(computer.inputs().pop(), [4, 16, 0]);
});

test('a phone changes its player; player 1 only when the computer has no pad', () => {
  const { host, phone } = setUp();
  const computer = host();
  computer.say({ type: 'open' });
  computer.say(GAME);
  const first = phone(JOIN);
  const second = phone(JOIN);
  first.say([8, 1]);
  first.say({ type: 'player', player: 3 });
  assert.equal(first.last('you').player, 2, 'taken');
  first.say({ type: 'player', player: 1 });
  assert.equal(first.last('you').player, 1);
  assert.deepEqual(computer.inputs(), [[2, 8, 1], [2, 8, 0]], 'nothing stays down');
  assert.deepEqual(second.last('you').taken, [1]);
  computer.say({ type: 'local', players: [2] });
  second.say({ type: 'player', player: 2 });
  assert.equal(second.last('you').player, 3);
  for (const player of [0, 5, '4', null]) second.say({ type: 'player', player });
  assert.equal(second.last('you').player, 3);
});

test('no button stays down: pause, another game, a dropped or silent phone', () => {
  const { host, phone, wait } = setUp();
  const computer = host();
  computer.say({ type: 'open' });
  computer.say(GAME);
  const end = phone(JOIN);
  const released = (act) => {
    end.say([0, 1]);
    computer.said.length = 0;
    act();
    assert.deepEqual(computer.inputs(), [[2, 0, 0]]);
  };
  released(() => computer.say({ ...GAME, paused: true }));
  end.say([0, 1]);
  assert.equal(computer.inputs().length, 1, 'nothing while it is paused');
  computer.say({ ...GAME, paused: true, trying: true });
  assert.equal(end.last('game').trying, true);
  end.say([0, 1]);
  end.say([0, 0]);
  assert.deepEqual(computer.said.filter((message) => message.type === 'press'), [{ type: 'press', player: 2 }], 'the light in CONTROLLERS');
  assert.equal(computer.inputs().length, 1);
  end.say({ type: 'resume' });
  assert.deepEqual(computer.last('resume'), { type: 'resume', player: 2 });
  computer.say(GAME);
  released(() => computer.say({ type: 'game', layout: null }));
  computer.say({ type: 'game', layout: 'nes' });
  assert.equal(end.last('game').layout, 'nes', 'the next game needs no new code');
  released(() => { wait(session.SILENT_MS); end.say([]); wait(session.SILENT_MS); wait(1); });
  assert.equal(end.open, false);
  assert.deepEqual(computer.last('state').pads.map((pad) => [pad.player, pad.connected]), [[2, false]]);
});

test('a phone that dropped gets its place back for a minute', () => {
  const { host, phone, wait } = setUp();
  const computer = host();
  computer.say({ type: 'open' });
  const end = phone(JOIN);
  const { key } = end.last('you');
  end.drop();
  const other = phone(JOIN);
  assert.equal(other.last('you').player, 3, 'its place is kept');
  const back = phone({ type: 'join', key });
  assert.equal(back.last('you').player, 2);
  // Twice at once: the newer connection counts.
  const again = phone({ type: 'join', key });
  assert.equal(back.open, false);
  assert.ok(back.last('replaced'), 'its older tab does not try again');
  assert.equal(computer.last('state').pads.length, 2);
  again.drop();
  other.say([]);
  for (let waited = 0; waited <= session.SEAT_MS; waited += 2000) { wait(2000); other.say([]); }
  assert.equal(computer.last('state').pads.length, 1);
  const late = phone({ type: 'join', key });
  assert.deepEqual(late.last('refused'), { type: 'refused', code: 'no-seat' });
});

test('without the code nobody gets in, and guessing ends soon', () => {
  const { host, phone, wait, clock } = setUp();
  assert.deepEqual(phone(JOIN).last('refused').code, 'closed', 'no session');
  const computer = host();
  computer.say({ type: 'open' });
  for (let index = 0; index < session.TRIES_EACH; index++) assert.equal(phone({ type: 'join', code: '000000' }).last('refused').code, 'wrong-code');
  assert.equal(phone(JOIN).last('refused').code, 'too-many', 'also with the right one');
  assert.equal(phone(JOIN, '10.0.0.9').last('you').player, 2, 'others are not kept out');
  wait(session.TRIES_MS);
  assert.equal(phone(JOIN).last('you').player !== undefined, true);
  // From many addresses: a new code. Who plays goes on.
  for (let index = session.TRIES_EACH; index < session.TRIES_IN_ALL; index++) phone({ type: 'join', code: '000000' }, `10.0.1.${index}`);
  assert.equal(computer.last('state').code, '111111');
  assert.equal(phone(JOIN, '10.0.2.1').last('refused').code, 'wrong-code');
  assert.ok(clock.time);
});

test('what is no message of ours ends a phone\'s connection', () => {
  const { host, phone, wait } = setUp();
  host().say({ type: 'open' });
  for (const text of ['', 'no', 'null', '5', '"x"', '[1]', '[24,1]', '[-1,1]', '[1,40000]', '[1.5,1]', '["1",1]', '[1,1,1]']) {
    const end = phone(JOIN);
    end.say(text);
    assert.equal(end.open, false, text);
    wait(session.SEAT_MS + 1);
  }
  const early = phone([0, 1]);
  assert.equal(early.open, false, 'before it joined');
  const quiet = phone();
  wait(session.JOIN_MS + 1);
  assert.equal(quiet.open, false);
  const flood = phone(JOIN);
  for (let index = 0; index < session.BURST + 5; index++) flood.say([0, index % 2]);
  assert.equal(flood.open, false);
});

test('a phone hears once a second that the computer is there', () => {
  const { host, phone, wait } = setUp();
  host().say({ type: 'open' });
  const end = phone(JOIN);
  for (let index = 0; index < 20; index++) end.say([]);
  assert.equal(end.inputs().length, 1);
  wait(1000);
  end.say([]);
  assert.equal(end.inputs().length, 2);
});

test('there are only so many phones', () => {
  const { host, phone } = setUp();
  const computer = host();
  computer.say({ type: 'open' });
  const all = Array.from({ length: session.MAX_PADS }, (_, index) => phone(JOIN, `10.0.0.${index}`));
  const late = phone(JOIN);
  assert.equal(late.last('refused').code, 'full');
  all.at(-1).say({ type: 'pause' });
  assert.ok(!computer.last('pause'), 'one that waits for a place has no say');
  all[0].say({ type: 'pause' });
  assert.equal(computer.last('pause').player, 2);
  assert.equal(late.open, false, 'a refused one holds no place');
  all[3].drop();
  assert.ok(phone(JOIN).last('you'), 'one that dropped makes room');
  const greedy = Array.from({ length: session.MAX_LINKS_EACH + 1 }, () => phone(null, '10.0.9.9'));
  assert.deepEqual(greedy.map((end) => end.calls !== null), [true, true, true, true, false], 'one address takes only a few');
  const more = Array.from({ length: session.MAX_LINKS }, (_, index) => phone(null, `10.0.8.${index}`));
  assert.equal(more.pop().calls, null);
});

test('the session ends on the computer, with LAN access, or without a host', () => {
  const closes = (act) => {
    const all = setUp();
    const computer = all.host();
    computer.say({ type: 'open' });
    const end = all.phone(JOIN);
    act(all, computer, end);
    assert.ok(end.last('closed'));
    assert.equal(end.open, false);
    const said = computer.said.length;
    end.say([0, 1]);
    assert.equal(computer.said.length, said, 'nothing it still says counts');
    return { ...all, computer };
  };
  const { phone, computer } = closes((all, owner) => owner.say({ type: 'close' }));
  assert.deepEqual(computer.last('state'), { type: 'state', open: false, code: null, pads: [] });
  assert.equal(phone(JOIN).last('refused').code, 'closed');
  computer.say({ type: 'open' });
  assert.equal(computer.last('state').code, '111111', 'a code of its own each time');
  closes(({ clock, wait }) => { clock.allowed = false; wait(1); });
  closes(({ wait }, owner, end) => {
    owner.drop();
    assert.equal(end.last('game').layout, null);
    for (let waited = 0; waited <= session.NO_HOST_MS; waited += 2000) { end.say([]); wait(2000); }
  });
  const off = setUp();
  off.clock.allowed = false;
  const alone = off.host();
  alone.say({ type: 'open' });
  assert.deepEqual([alone.last('state').open, alone.last('state').refused], [false, true], 'not without LAN access');
});

test('a page loaded again is the host of the same session', () => {
  const { host, phone } = setUp();
  const before = host();
  before.say({ type: 'open' });
  before.say(GAME);
  const end = phone(JOIN);
  const after = host();
  assert.equal(before.open, false);
  assert.ok(before.last('replaced'), 'it does not try again');
  assert.equal(after.last('state').code, '482915');
  assert.equal(after.last('state').pads.length, 1);
  after.say(GAME);
  end.say([8, 1]);
  assert.deepEqual(after.inputs(), [[2, 8, 1]]);
  for (const bad of ['no', 'null', '[]', '{"type":"game","layout":"<b>"}', '{"type":"game"}', '{"type":"local","players":[9]}', '{"type":"local"}']) after.calls.message(bad);
  assert.equal(after.open, true);
  assert.equal(end.last('game').layout, 'snes');
});

// ---------- the way there ----------

test('each side has an address of its own, and no other page gets there', () => {
  const { OWNER, DEVICE, VISITOR, PLAIN, HOST_SOCKET, PAD_SOCKET, mayConnect } = policy;
  const open = [OWNER, DEVICE, VISITOR, PLAIN].flatMap((role) => [HOST_SOCKET, PAD_SOCKET, '/', '/api/lan'].filter((url) => mayConnect(role, url)).map((url) => [role, url]));
  assert.deepEqual(open, [[OWNER, HOST_SOCKET], [PLAIN, PAD_SOCKET]]);
});

test('the real server lets the computer\'s page and a phone connect', async () => {
  await new Promise((resolve) => { server.listen(0, HOME, resolve); });
  const own = server.address().port;
  const lan = createLanListener({
    port: 0, findAddress: async () => HOME, log() {}, certificateFor: (address) => makeCertificate(address),
    onRequest: (req, res) => res.end(), onPlainRequest: (req, res) => res.end('page'), onPlainUpgrade: handlePlainUpgrade,
  });
  await lan.set(true);
  const port = Number(new URL(lan.status().url).port);
  try {
    assert.equal((await connect(own, policy.HOST_SOCKET, { origin: 'http://attacker.example' })).status, 403);
    assert.equal((await connect(own, policy.HOST_SOCKET, { origin: null })).status, 403);
    assert.equal((await connect(own, policy.HOST_SOCKET, { headers: { Host: 'attacker.example' } })).status, 421);
    assert.equal((await connect(own, policy.PAD_SOCKET)).status, 404);
    assert.equal((await connect(port, policy.HOST_SOCKET)).status, 404, 'not from the home network');
    assert.equal((await connect(port, policy.PAD_SOCKET, { origin: 'http://attacker.example' })).status, 403);
    assert.equal((await connect(port, policy.PAD_SOCKET, { headers: { Host: `localhost:${port}` } })).status, 421);

    const host = await connect(own, policy.HOST_SOCKET);
    assert.deepEqual(await host.next('state'), { type: 'state', open: false, code: null, pads: [] });
    host.say({ type: 'open' });
    assert.equal((await host.next('state')).open, false, 'server.lan is off here');
    const phone = await connect(port, policy.PAD_SOCKET);
    phone.say(JOIN);
    assert.equal((await phone.next('refused')).code, 'closed');
    await lan.set(false);
    await phone.closed;
    host.socket.destroy();
  } finally {
    await lan.set(false);
  }
});
