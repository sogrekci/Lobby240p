'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { closeServer } = require('./helpers/closeServer');

const FIXTURE_SOURCE = path.resolve(__dirname, 'fixtures', 'archive');
const TEMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'lobby240p-phase1c-'));
const FIXTURE_ARCHIVE = path.join(TEMP_ROOT, 'archive');
fs.cpSync(FIXTURE_SOURCE, FIXTURE_ARCHIVE, { recursive: true });
process.env.LOBBY240P_TEST_ARCHIVE_ROOT = FIXTURE_ARCHIVE;

const {
  server,
  HOST,
  discoverRomFiles,
} = require('../system/server');
const {
  getRomCandidatePolicy,
  classifyRomFiles,
} = require('../system/romPolicy');
const playlistReferences = require('../system/js/playlistReferences');

let baseUrl;
const mediaRelativePath = path.join(
  'games', 'roms', 'gamelist-good', 'media', 'videos', 'Normal Game.mp4',
);
const mediaPath = path.join(FIXTURE_ARCHIVE, mediaRelativePath);
const mediaUrl = '/games/roms/gamelist-good/media/videos/Normal%20Game.mp4';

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

function fixtureSystem(name) {
  return path.join(FIXTURE_ARCHIVE, 'games', 'roms', name);
}

function sorted(values) {
  return [...values].sort((a, b) => a.localeCompare(b));
}

async function request(urlPath, options = {}) {
  return fetch(baseUrl + urlPath, { redirect: 'manual', ...options });
}

test('cartridge policy accepts representative ROMs case-insensitively and rejects obvious junk', () => {
  const result = discoverRomFiles('nes', fixtureSystem('scan-cart'));

  assert.deepEqual(sorted(result.romFiles), sorted([
    'game.nes',
    'GAME.ZIP',
    "Odd 100% + 日本 O'Brien [v1] & More.NES",
  ]));
  for (const junk of [
    'README.txt', 'notes.md', 'checksum.sha1', 'checksum.md5',
    'patch.ips', 'patch.bps', 'metadata.json', 'unknown.xyz',
  ]) {
    assert.equal(result.romFiles.includes(junk), false, junk);
    assert.equal(fs.existsSync(path.join(fixtureSystem('scan-cart'), junk)), true, `${junk} was not altered`);
  }
  assert.equal(result.romFiles.includes('.hidden.nes'), false);
  assert.equal(result.romFiles.some((filePath) => filePath.startsWith('media/')), false);

  assert.equal(getRomCandidatePolicy('genesis').group, getRomCandidatePolicy('megadrive').group);
  assert.deepEqual(classifyRomFiles('nes', ['GAME.ZIP', 'game.zip']).romFiles, ['GAME.ZIP', 'game.zip']);
  assert.deepEqual(classifyRomFiles('unmapped-system', ['game.rom', 'GAME.ZIP']).romFiles, ['GAME.ZIP']);

  for (const [systemId, filename] of [
    ['snes', 'game.sfc'], ['gb', 'game.gbc'], ['gba', 'game.gba'],
    ['n64', 'game.z64'], ['nds', 'game.nds'], ['genesis', 'game.bin'],
    ['mastersystem', 'game.sms'], ['gamegear', 'game.gg'],
    ['atari7800', 'game.a78'], ['lynx', 'game.lnx'],
    ['pcengine', 'game.pce'], ['neogeopocket', 'game.ngp'],
    ['psp', 'game.cso'],
  ]) {
    assert.deepEqual(classifyRomFiles(systemId, [filename]).romFiles, [filename], systemId);
  }
});

test('disc policy keeps launch descriptors and CHD while excluding tracks and sidecars', () => {
  const result = discoverRomFiles('psx', fixtureSystem('scan-disc'));
  assert.deepEqual(sorted(result.romFiles), sorted([
    'Clone.ccd', 'Game.cue', 'Other.cue', 'Standalone.chd',
  ]));
  for (const sidecar of ['Clone.img', 'Clone.sub', 'Game.bin', 'Other.bin']) {
    assert.equal(result.romFiles.includes(sidecar), false, sidecar);
  }
});

test('M3U policy prefers a playlist without duplicating its referenced discs', () => {
  const result = discoverRomFiles('psx', fixtureSystem('scan-playlist'));
  assert.deepEqual(sorted(result.romFiles), sorted(['Collection.m3u', 'Standalone.cue']));
  assert.deepEqual(
    sorted(result.ignored.filter((entry) => entry.reason === 'playlist-member').map((entry) => entry.path)),
    sorted(['Disc 1.cue', 'Disc 2.chd']),
  );
});

test('the scan and the player read a playlist the same way (code review part 3)', () => {
  const text = '\uFEFF#EXTM3U\n./Disc 1.chd\r\nDisc 2.chd|Second disc\nCD/../CD/Disc 3.chd\nCD\\Disc 4.chd\n../Outside.chd\nCD/../../Outside.chd\n/Absolute.chd\nhttp://example.com/Remote.chd\n./\n\nDisc 2.chd\n';
  const named = ['Disc 1.chd', 'Disc 2.chd', 'CD/Disc 3.chd', 'CD/Disc 4.chd'];
  assert.deepEqual(playlistReferences.parse(text), named);
  assert.deepEqual(playlistReferences.parse(null), []);

  const files = ['Game/Game.m3u', ...named.map((name) => `Game/${name}`), 'Outside.chd', 'Game/Absolute.chd'];
  assert.deepEqual(
    sorted(classifyRomFiles('psx', files, () => text).romFiles),
    sorted(['Game/Game.m3u', 'Outside.chd', 'Game/Absolute.chd']),
    'only discs the player would hand to the game are hidden',
  );
});

test('fixtures distinguish gamelist, fallback, and empty-system discovery', async () => {
  const response = await request('/api/systems');
  assert.equal(response.status, 200);
  const systems = await response.json();
  const byId = Object.fromEntries(systems.map((system) => [system.id, system]));
  assert.deepEqual(
    { hasGamelist: byId['gamelist-good'].hasGamelist, hasGames: byId['gamelist-good'].hasGames },
    { hasGamelist: true, hasGames: true },
  );
  assert.deepEqual(
    { hasGamelist: byId['gamelist-malformed'].hasGamelist, hasGames: byId['gamelist-malformed'].hasGames },
    { hasGamelist: true, hasGames: true },
  );
  assert.equal(byId['empty-system'].hasGames, false);

  const fallback = discoverRomFiles('nes', fixtureSystem('gamelist-malformed'));
  assert.deepEqual(fallback.romFiles, ['Fallback Game.nes']);
  assert.match(fs.readFileSync(path.join(fixtureSystem('gamelist-malformed'), 'gamelist.xml'), 'utf8'), /<name>Broken XML<\/gameList>/);
});

test('GET and HEAD return matching static metadata while HEAD remains bodyless', async () => {
  const get = await request(mediaUrl);
  assert.equal(get.status, 200);
  const getBody = await get.arrayBuffer();
  assert.equal(getBody.byteLength, fs.statSync(mediaPath).size);
  assert.equal(get.headers.get('content-type'), 'video/mp4');
  assert.equal(get.headers.get('accept-ranges'), 'bytes');
  assert.equal(get.headers.get('cache-control'), 'no-cache');
  assert.equal(Number.isNaN(Date.parse(get.headers.get('last-modified'))), false);
  assert.match(get.headers.get('etag'), /^W\/"[0-9a-f]+-[0-9a-f]+"$/);

  const head = await request(mediaUrl, { method: 'HEAD' });
  assert.equal(head.status, 200);
  for (const header of [
    'content-length', 'content-type', 'accept-ranges', 'cache-control',
    'last-modified', 'etag',
  ]) {
    assert.equal(head.headers.get(header), get.headers.get(header), header);
  }
  assert.equal((await head.arrayBuffer()).byteLength, 0);
});

test('Last-Modified and ETag revalidate full responses with correct precedence', async () => {
  const initial = await request(mediaUrl);
  const lastModified = initial.headers.get('last-modified');
  const etag = initial.headers.get('etag');
  await initial.arrayBuffer();

  const byDate = await request(mediaUrl, { headers: { 'If-Modified-Since': lastModified } });
  assert.equal(byDate.status, 304);
  assert.equal((await byDate.arrayBuffer()).byteLength, 0);

  const olderDate = new Date(Date.parse(lastModified) - 1000).toUTCString();
  assert.equal((await request(mediaUrl, { headers: { 'If-Modified-Since': olderDate } })).status, 200);

  const byTag = await request(mediaUrl, { headers: { 'If-None-Match': etag } });
  assert.equal(byTag.status, 304);
  assert.equal((await byTag.arrayBuffer()).byteLength, 0);

  const strongEquivalent = await request(mediaUrl, {
    headers: { 'If-None-Match': etag.replace(/^W\//, '') },
  });
  assert.equal(strongEquivalent.status, 304);

  const precedence = await request(mediaUrl, {
    headers: {
      'If-None-Match': 'W/"not-current"',
      'If-Modified-Since': new Date(Date.now() + 60_000).toUTCString(),
    },
  });
  assert.equal(precedence.status, 200);

  fs.appendFileSync(mediaPath, 'changed');
  const changed = await request(mediaUrl, { headers: { 'If-None-Match': etag } });
  assert.equal(changed.status, 200);
  assert.notEqual(changed.headers.get('etag'), etag);
  await changed.arrayBuffer();
});

test('a file that grows while it is sent keeps the length it was announced with', async (t) => {
  const growing = path.join(path.dirname(mediaPath), 'Growing.mp4');
  const empty = path.join(path.dirname(mediaPath), 'Empty.mp4');
  fs.writeFileSync(growing, 'x'.repeat(100));
  fs.writeFileSync(empty, '');
  const { createReadStream } = fs;
  t.after(() => { fs.createReadStream = createReadStream; });
  fs.createReadStream = (...args) => {
    const stream = createReadStream(...args);
    stream.once('data', () => fs.appendFileSync(growing, 'more'));
    return stream;
  };
  // Read from the socket: fetch() would hide what is over.
  const bodyOf = (name) => new Promise((resolve, reject) => {
    let answer = '';
    const { hostname, port } = new URL(baseUrl);
    const socket = net.connect(Number(port), hostname, () => {
      socket.write(`GET ${mediaUrl.replace('Normal%20Game', name)} HTTP/1.1\r\nHost: ${hostname}:${port}\r\nConnection: close\r\n\r\n`);
    });
    socket.on('data', (data) => { answer += data; });
    socket.on('error', reject);
    socket.on('end', () => resolve(answer.split('\r\n\r\n')));
  });
  const [head, body] = await bodyOf('Growing');
  assert.match(head, /Content-Length: 100\r\n/i);
  assert.equal(body, 'x'.repeat(100));
  assert.ok(fs.statSync(growing).size > 100);
  assert.equal((await bodyOf('Empty'))[1], '');
});

test('Range responses retain strict semantics and bypass full-response 304', async () => {
  const current = await request(mediaUrl, { method: 'HEAD' });
  const etag = current.headers.get('etag');
  const fileSize = fs.statSync(mediaPath).size;

  const partial = await request(mediaUrl, {
    headers: { Range: 'bytes=0-9', 'If-None-Match': etag },
  });
  assert.equal(partial.status, 206);
  assert.equal(partial.headers.get('content-range'), `bytes 0-9/${fileSize}`);
  assert.equal(Number(partial.headers.get('content-length')), 10);
  assert.equal((await partial.arrayBuffer()).byteLength, 10);
  assert.equal(partial.headers.get('etag'), etag);
  assert.equal(partial.headers.get('last-modified'), current.headers.get('last-modified'));

  const invalid = await request(mediaUrl, { headers: { Range: `bytes=${fileSize}-` } });
  assert.equal(invalid.status, 416);
  assert.equal(invalid.headers.get('content-range'), `bytes */${fileSize}`);
  assert.equal(Number(invalid.headers.get('content-length')), 0);
  assert.equal((await invalid.arrayBuffer()).byteLength, 0);
});
