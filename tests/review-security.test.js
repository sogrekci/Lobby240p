'use strict';

// The security findings of the code review before 1.0.0 (2026-12-11,
// docs/code-review.md part 1): links at the roots, other sites and other
// host names, library documents, playlists read through a link, a damaged
// library state, ZIP limits and download limits.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');

const TEMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'lobby240p-review-security-'));
const ARCHIVE = path.join(TEMP_ROOT, 'archive');
const OUTSIDE = path.join(TEMP_ROOT, 'outside');
// games/ itself is a link to a folder outside the archive.
fs.mkdirSync(path.join(OUTSIDE, 'games', 'roms', 'nes'), { recursive: true });
fs.writeFileSync(path.join(OUTSIDE, 'games', 'roms', 'nes', 'Game.nes'), 'OUTSIDE ROM');
fs.mkdirSync(ARCHIVE, { recursive: true });
let symlinksAvailable = true;
try {
  fs.symlinkSync(path.join(OUTSIDE, 'games'), path.join(ARCHIVE, 'games'), process.platform === 'win32' ? 'junction' : 'dir');
} catch (error) {
  if (!['EPERM', 'EACCES', 'ENOSYS'].includes(error.code)) throw error;
  symlinksAvailable = false;
  fs.mkdirSync(path.join(ARCHIVE, 'games', 'roms'), { recursive: true });
}
process.env.LOBBY240P_TEST_ARCHIVE_ROOT = ARCHIVE;

const { server, HOST } = require('../system/server');
const { createBiosChecker, loadBiosManifest } = require('../system/biosCheck');
const { discoverRomFiles } = require('../system/server');
const { listZip, readZipMember, ZipError } = require('../system/zipReader');
const { createStoredZip } = require('../system/zipWriter');
const { readLimited, fetchPinned } = require('../system/runtimeInstaller');
const { createRuntimeInventory } = require('../system/runtimeInventory');
const { createDataStore } = require('../system/dataStore');
const { keepsRootSpelling } = require('../system/pathSafety');

let port;
test.before(async () => {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, HOST, resolve);
  });
  port = server.address().port;
});

test.after(async () => {
  await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  fs.rmSync(TEMP_ROOT, { recursive: true, force: true });
});

// http.request, so the Host header can be anything.
function request(urlPath, { method = 'GET', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: HOST, port, path: urlPath, method, headers: { Host: `${HOST}:${port}`, ...headers } }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

// ---------- links at the roots ----------

test('a games/ folder that is itself a link is neither served nor listed', async (t) => {
  if (!symlinksAvailable) return t.skip('symlinks are not available');
  assert.equal((await request('/games/roms/nes/Game.nes')).status, 404);
  assert.equal((await request('/api/systems')).status, 403);
  const exists = await request('/api/exists', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paths: ['/games/roms/nes/Game.nes'] }),
  });
  assert.deepEqual(JSON.parse(exists.text), { '/games/roms/nes/Game.nes': false });
  assert.equal((await request('/api/scan-folder?system=nes')).status, 403);
});

test('a games/bios/ folder that is a link is not read for BIOS files', (t) => {
  const library = path.join(TEMP_ROOT, 'bios-link');
  const outsideBios = path.join(TEMP_ROOT, 'bios-outside');
  fs.mkdirSync(path.join(library, 'games'), { recursive: true });
  fs.mkdirSync(outsideBios, { recursive: true });
  fs.writeFileSync(path.join(outsideBios, 'scph5501.bin'), 'OUTSIDE BIOS');
  try {
    fs.symlinkSync(outsideBios, path.join(library, 'games', 'bios'), process.platform === 'win32' ? 'junction' : 'dir');
  } catch (error) {
    return t.skip('symlinks are not available');
  }
  const manifest = loadBiosManifest(path.join(__dirname, '..', 'system', 'data', 'bios.json'));
  const report = createBiosChecker({ gamesDir: path.join(library, 'games'), manifest }).check();
  assert.ok(report.files.every((file) => !file.present), 'nothing found through the link');
});

// ---------- other host names and other sites ----------

test('a request for another host name is refused (DNS rebinding)', async () => {
  assert.equal((await request('/api/systems', { headers: { Host: `attacker.example:${port}` } })).status, 421);
  assert.equal((await request('/system/index.html', { headers: { Host: 'attacker.example' } })).status, 421);
  assert.notEqual((await request('/system/index.html', { headers: { Host: `localhost:${port}` } })).status, 421);
});

test('writes and API reads from another site are refused; the app itself and other programs pass', async () => {
  const reset = (headers) => request('/api/settings/reset', {
    method: 'POST', headers: { 'Content-Type': 'text/plain', ...headers }, body: JSON.stringify({ level: 'game' }),
  });
  assert.equal((await reset({ Origin: 'http://attacker.example' })).status, 403, 'a simple cross-site POST');
  assert.equal((await reset({ Origin: `http://localhost:${port + 1}` })).status, 403, 'another local server is another site');
  assert.equal((await reset({ Origin: 'null' })).status, 403, 'a sandboxed document');
  assert.equal((await reset({ 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  assert.notEqual((await reset({ Origin: `http://${HOST}:${port}`, 'Sec-Fetch-Site': 'same-origin' })).status, 403);
  assert.notEqual((await reset({})).status, 403, 'a program without Origin (curl, the tests)');

  assert.equal((await request('/api/demo', { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
  assert.equal((await request('/api/demo', { headers: { 'Sec-Fetch-Site': 'same-site' } })).status, 403, 'localhost:3000 is same-site');
  assert.notEqual((await request('/api/demo', { headers: { 'Sec-Fetch-Site': 'same-origin' } })).status, 403);
  // Static files can still be linked from anywhere (a bookmark, a typed address).
  assert.equal((await request('/system/index.html', { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 200);
});

// ---------- library files are documents without this origin ----------

test('library files are served sandboxed; Lobby240p\'s own pages are not', async () => {
  const demoMedia = fs.readdirSync(path.join(__dirname, '..', 'system', 'demo', 'media'), { recursive: true })
    .find((name) => /\.(png|jpg|webp)$/i.test(name));
  const library = await request(`/games/demo/media/${demoMedia.split(path.sep).map(encodeURIComponent).join('/')}`);
  assert.equal(library.status, 200);
  assert.equal(library.headers['content-security-policy'], 'sandbox');
  assert.equal(library.headers['x-content-type-options'], 'nosniff');
  assert.equal(library.headers['cross-origin-resource-policy'], 'same-origin', 'no other site can load it');
  const page = await request('/system/index.html');
  assert.equal(page.status, 200);
  assert.notEqual(page.headers['content-security-policy'], 'sandbox');
});

// ---------- a playlist name with a backslash ----------

test('a playlist whose name holds "\\" is not read through a link of that name', (t) => {
  if (process.platform === 'win32') return t.skip('"\\" is a separator on Windows');
  const systemDir = path.join(TEMP_ROOT, 'psx-library', 'psx');
  const outsideDir = path.join(TEMP_ROOT, 'psx-outside');
  fs.mkdirSync(systemDir, { recursive: true });
  fs.mkdirSync(outsideDir, { recursive: true });
  fs.writeFileSync(path.join(systemDir, 'Game (Disc 1).cue'), 'FILE "x.bin" BINARY');
  fs.writeFileSync(path.join(systemDir, 'disc\\Game.m3u'), 'inside playlist names nothing\n');
  fs.writeFileSync(path.join(outsideDir, 'Game.m3u'), '../Game (Disc 1).cue\n');
  try {
    fs.symlinkSync(outsideDir, path.join(systemDir, 'disc'), 'dir');
  } catch (error) {
    return t.skip('symlinks are not available');
  }
  const { romFiles } = discoverRomFiles('psx', systemDir);
  assert.ok(romFiles.includes('Game (Disc 1).cue'), 'the outside playlist did not hide the disc');
});

// ---------- a damaged library state ----------

test('a damaged library state file is not overwritten by a PUT', async () => {
  const settings = path.join(ARCHIVE, 'settings');
  fs.mkdirSync(settings, { recursive: true });
  const file = path.join(settings, 'library-state.json');
  fs.writeFileSync(file, '{ "version": 4, "favorites": [ broken');
  const valid = { version: 4, favorites: [], history: {}, selection: null };
  const response = await request('/api/library-state', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(valid),
  });
  assert.equal(response.status, 409);
  assert.equal(fs.readFileSync(file, 'utf8'), '{ "version": 4, "favorites": [ broken');
  fs.rmSync(file);
});

// ---------- ZIP limits ----------

function withZip(buffer, fn) {
  const file = path.join(TEMP_ROOT, `zip-${Math.random().toString(16).slice(2)}.zip`);
  fs.writeFileSync(file, buffer);
  try { return fn(file); } finally { fs.rmSync(file); }
}

test('a member whose CRC does not match is refused on every Node version', () => {
  const zip = createStoredZip([{ name: 'bios.bin', data: Buffer.from('BIOS BYTES') }]);
  const central = zip.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  zip.writeUInt32LE(0x12345678, central + 16);
  withZip(zip, (file) => {
    const [member] = listZip(file);
    assert.throws(() => readZipMember(file, member), (error) => error instanceof ZipError && error.code === 'corrupt');
  });
});

test('a deflated member is never inflated beyond its stated size', () => {
  const data = Buffer.alloc(1024 * 1024, 0x41);
  const deflated = zlib.deflateRawSync(data);
  const zip = createStoredZip([{ name: 'bomb.bin', data: deflated }]);
  const local = 0;
  const central = zip.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  for (const offset of [local + 8, central + 10]) zip.writeUInt16LE(8, offset); // method: deflate
  zip.writeUInt32LE(16, central + 24); // stated size: 16 bytes
  withZip(zip, (file) => {
    const [member] = listZip(file);
    assert.throws(() => readZipMember(file, member), (error) => error instanceof ZipError && error.code === 'corrupt');
  });
});

test('a central directory record that runs past the directory is damaged', () => {
  const zip = createStoredZip([{ name: 'bios.bin', data: Buffer.from('x') }]);
  const central = zip.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  zip.writeUInt16LE(0xffff, central + 28); // name length
  withZip(zip, (file) => {
    assert.throws(() => listZip(file), (error) => error instanceof ZipError && error.code === 'corrupt');
  });
});

// ---------- download limits ----------

test('a download larger than expected stops while it streams', async () => {
  let pulled = 0;
  const endless = new ReadableStream({
    pull(controller) {
      pulled++;
      controller.enqueue(new Uint8Array(64 * 1024));
    },
  });
  await assert.rejects(readLimited(new Response(endless), 100 * 1024), /more than/);
  assert.ok(pulled < 10, 'stopped after the limit, not at the end');
  await assert.rejects(readLimited(new Response('x', { headers: { 'Content-Length': '999999' } }), 10), /at most/);
  assert.equal((await readLimited(new Response('hello'), 5)).toString(), 'hello');
});

// ---------- re-review (2026-12-11) ----------

test('a runtime/emulatorjs folder that is a link lists no installed version', (t) => {
  const root = path.join(TEMP_ROOT, 'runtime-link');
  const outside = path.join(TEMP_ROOT, 'runtime-outside', '4.2.3');
  fs.mkdirSync(path.join(root, 'runtime'), { recursive: true });
  fs.mkdirSync(outside, { recursive: true });
  fs.writeFileSync(path.join(outside, 'loader.js'), '// outside');
  try {
    fs.symlinkSync(path.dirname(outside), path.join(root, 'runtime', 'emulatorjs'), process.platform === 'win32' ? 'junction' : 'dir');
  } catch (error) {
    return t.skip('symlinks are not available');
  }
  const inventory = createRuntimeInventory({
    runtimeDir: path.join(root, 'runtime'),
    manifestDir: path.join(__dirname, '..', 'system', 'data', 'emulatorjs'),
    dataStore: createDataStore(root),
  });
  assert.deepEqual(inventory.listInstalled(), []);
});

test('a joined path must keep the root exactly as written (case-sensitive folders on Windows)', () => {
  const root = path.join(path.sep, 'archive', 'games');
  assert.equal(keepsRootSpelling(root, path.join(root, 'roms', 'x.nes')), true);
  assert.equal(keepsRootSpelling(root, root), true);
  assert.equal(keepsRootSpelling(root, path.join(path.sep, 'archive', 'GAMES', 'x.nes')), false);
  assert.equal(keepsRootSpelling(root, path.join(path.sep, 'archive', 'games2', 'x.nes')), false);
});

test('a download refused by its declared size is closed, not left open', async () => {
  let cancelled = false;
  const body = new ReadableStream({ pull(controller) { controller.enqueue(new Uint8Array(1)); }, cancel() { cancelled = true; } });
  await assert.rejects(readLimited(new Response(body, { headers: { 'Content-Length': '999999' } }), 10), /at most/);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(cancelled, true);
});

test('a ZIP whose local header names another member is damaged', () => {
  const zip = createStoredZip([{ name: 'bios.bin', data: Buffer.from('BIOS BYTES') }]);
  zip.write('x', 30, 'latin1'); // the local header's name: xios.bin
  withZip(zip, (file) => {
    const [member] = listZip(file);
    assert.equal(member.name, 'bios.bin');
    assert.throws(() => readZipMember(file, member), /Local header/);
  });
});

// ---------- second re-review (2026-12-11) ----------

test('another site cannot open the player; the launcher, a bookmark and the launcher\'s own frame can', async () => {
  const player = '/system/player.html?rom=%2Fgames%2Froms%2Fnes%2Fx.nes&runtime=local&ejs=4.2.3';
  assert.equal((await request(player, { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
  assert.equal((await request(player, { headers: { 'Sec-Fetch-Site': 'same-origin' } })).status, 200);
  assert.equal((await request(player, { headers: { 'Sec-Fetch-Site': 'none' } })).status, 200);
  assert.equal((await request('/system/index.html', { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 200,
    'a link to the launcher itself is fine');
});

test('a ZIP whose local header gives other sizes, CRC or encryption is damaged', () => {
  for (const [offset, value] of [[14, 0], [18, 0], [22, 0], [6, 0x1]]) {
    const zip = createStoredZip([{ name: 'bios.bin', data: Buffer.from('BIOS BYTES') }]);
    if (offset === 6) zip.writeUInt16LE(zip.readUInt16LE(6) | value, 6);
    else zip.writeUInt32LE(value, offset);
    withZip(zip, (file) => {
      const [member] = listZip(file);
      assert.throws(() => readZipMember(file, member), /Local header/, `local field at ${offset}`);
    });
  }
});

test('a compressed download is judged by its decoded size, not by Content-Length', async () => {
  const text = 'x'.repeat(10);
  const response = new Response(text, { headers: { 'Content-Encoding': 'gzip', 'Content-Length': '40' } });
  assert.equal((await readLimited(response, 10)).toString(), text);
});

test('a pinned download follows a redirect only to its own origin', async () => {
  const calls = [];
  const fake = (answers) => async (url, options) => {
    calls.push([url, options.redirect]);
    return answers.shift();
  };
  const redirect = (location) => new Response(null, { status: 302, headers: { Location: location } });
  let fetchImpl = fake([redirect('/4.2.3/data/loader.js?v=2'), new Response('ok')]);
  assert.equal(await (await fetchPinned(fetchImpl, 'https://cdn.example/4.2.3/data/loader.js')).text(), 'ok');
  assert.deepEqual(calls.at(-1), ['https://cdn.example/4.2.3/data/loader.js?v=2', 'manual']);
  fetchImpl = fake([redirect('http://192.168.1.1/admin')]);
  await assert.rejects(fetchPinned(fetchImpl, 'https://cdn.example/x'), /another address/);
  fetchImpl = fake([redirect('https://cdn.example/a'), redirect('https://cdn.example/b'), redirect('https://cdn.example/c'), redirect('https://cdn.example/d')]);
  await assert.rejects(fetchPinned(fetchImpl, 'https://cdn.example/x'), /too many/);
});

// ---------- third re-review (2026-12-11) ----------

test('the player is refused to other sites however its URL is spelled', async () => {
  for (const spelling of ['/system/player%2Ehtml', '/system/%70layer.html', '/system/PLAYER.html', '/system/./player.html']) {
    const response = await request(`${spelling}?rom=x&runtime=local`, { headers: { 'Sec-Fetch-Site': 'cross-site' } });
    assert.notEqual(response.status, 200, spelling);
  }
});

// A one-member stored ZIP with a data descriptor, written by hand.
function zipWithDescriptor({ data = Buffer.from('BIOS BYTES'), localFlags = 0x8, centralFlags = 0x8, descriptorCrc = null, signed = true } = {}) {
  const { crc32 } = require('../system/zipWriter');
  const name = Buffer.from('bios.bin');
  const crc = crc32(data);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(localFlags, 6);
  local.writeUInt16LE(name.length, 26);
  const descriptor = Buffer.alloc(signed ? 16 : 12);
  let at = 0;
  if (signed) { descriptor.writeUInt32LE(0x08074b50, 0); at = 4; }
  descriptor.writeUInt32LE(descriptorCrc ?? crc, at);
  descriptor.writeUInt32LE(data.length, at + 4);
  descriptor.writeUInt32LE(data.length, at + 8);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(centralFlags, 8);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(name.length, 28);
  const centralOffset = local.length + name.length + data.length + descriptor.length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + name.length, 12);
  end.writeUInt32LE(centralOffset, 16);
  return Buffer.concat([local, name, data, descriptor, central, name, end]);
}

test('a data descriptor, signed or not, must repeat the central CRC and sizes', () => {
  for (const signed of [true, false]) {
    withZip(zipWithDescriptor({ signed }), (file) => {
      assert.equal(readZipMember(file, listZip(file)[0]).toString(), 'BIOS BYTES', `signed: ${signed}`);
    });
  }
  withZip(zipWithDescriptor({ descriptorCrc: 1 }), (file) => {
    assert.throws(() => readZipMember(file, listZip(file)[0]), /Data descriptor/);
  });
  withZip(zipWithDescriptor({ centralFlags: 0 }), (file) => {
    assert.throws(() => readZipMember(file, listZip(file)[0]), /Local header/, 'only the local header says descriptor');
  });
});

test('a local header with ZIP64 sizes (a ZIP written from a pipe) is read', () => {
  const zip = createStoredZip([{ name: 'bios.bin', data: Buffer.from('BIOS BYTES') }]);
  // Rebuild the local header with 0xFFFFFFFF sizes and a ZIP64 extra field.
  const nameLength = zip.readUInt16LE(26);
  const extra = Buffer.alloc(20);
  extra.writeUInt16LE(0x0001, 0);
  extra.writeUInt16LE(16, 2);
  extra.writeBigUInt64LE(10n, 4);
  extra.writeBigUInt64LE(10n, 12);
  const header = Buffer.from(zip.subarray(0, 30));
  header.writeUInt32LE(0xffffffff, 18);
  header.writeUInt32LE(0xffffffff, 22);
  header.writeUInt16LE(extra.length, 28);
  const rest = zip.subarray(30 + nameLength);
  const rebuilt = Buffer.concat([header, zip.subarray(30, 30 + nameLength), extra, rest]);
  const centralAt = rebuilt.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  const endAt = rebuilt.indexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  rebuilt.writeUInt32LE(centralAt, endAt + 16);
  withZip(rebuilt, (file) => {
    assert.equal(readZipMember(file, listZip(file)[0]).toString(), 'BIOS BYTES');
  });
});
