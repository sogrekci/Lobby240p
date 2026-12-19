'use strict';

// Lobby240p's icon (tools/icons.js), the web app manifest and how the
// server delivers them.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { closeServer } = require('./helpers/closeServer');

const FIXTURE_ARCHIVE = path.resolve(__dirname, 'fixtures', 'archive');
process.env.LOBBY240P_TEST_ARCHIVE_ROOT = FIXTURE_ARCHIVE;

const Icons = require('../tools/icons');
const { server, HOST } = require('../system/server');

const SYSTEM_DIR = path.join(__dirname, '..', 'system');
const ICON_DIR = path.join(SYSTEM_DIR, 'img', 'icons');

// { width, height, rows }: rows as PNG stores them (filter byte + RGBA);
// tools/icons.js writes filter 0 only, so they compare directly.
function decodePng(bytes) {
  assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  let offset = 8;
  let width = 0;
  let height = 0;
  const data = [];
  while (offset < bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString('ascii', offset + 4, offset + 8);
    const body = bytes.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      assert.equal(body[8], 8);
      assert.equal(body[9], 6, 'RGBA');
    }
    if (type === 'IDAT') data.push(body);
    offset += 12 + length;
  }
  return { width, height, rows: zlib.inflateSync(Buffer.concat(data)) };
}

function decodeIco(bytes) {
  assert.equal(bytes.readUInt16LE(2), 1, 'an icon');
  const count = bytes.readUInt16LE(4);
  return Array.from({ length: count }, (_, i) => {
    const entry = 6 + i * 16;
    const size = bytes.readUInt32LE(entry + 8);
    const start = bytes.readUInt32LE(entry + 12);
    return { declared: bytes[entry] || 256, png: decodePng(bytes.subarray(start, start + size)) };
  });
}

test('the committed icon files are what tools/icons.js draws', () => {
  const icons = Icons.buildIcons();
  assert.deepEqual(Object.keys(icons).sort(), fs.readdirSync(ICON_DIR).sort(), 'no file missing, none left over');
  for (const [name, { images }] of Object.entries(icons)) {
    const bytes = fs.readFileSync(path.join(ICON_DIR, name));
    const decoded = name.endsWith('.ico') ? decodeIco(bytes).map((entry) => entry.png) : [decodePng(bytes)];
    assert.equal(decoded.length, images.length, name);
    decoded.forEach((png, i) => {
      assert.equal(png.width, images[i].width, name);
      assert.ok(png.rows.equals(Icons.pngRows(images[i])), `${name}: run node tools/icons.js`);
    });
  }
});

test('the favicon holds 16, 32 and 48 pixels; the PNG icons have the sizes their names give', () => {
  const ico = decodeIco(fs.readFileSync(path.join(ICON_DIR, 'favicon.ico')));
  assert.deepEqual(ico.map((entry) => [entry.declared, entry.png.width, entry.png.height]), [[16, 16, 16], [32, 32, 32], [48, 48, 48]]);
  for (const [name, size] of [['apple-touch-icon.png', 180], ['icon-192.png', 192], ['icon-512.png', 512], ['icon-maskable-512.png', 512]]) {
    const png = decodePng(fs.readFileSync(path.join(ICON_DIR, name)));
    assert.deepEqual([png.width, png.height], [size, size], name);
  }
});

test('the maskable icon and the Apple icon fill their square; the drawing stays in the maskable safe zone', () => {
  const pixel = (png, x, y) => {
    const at = y * (png.width * 4 + 1) + 1 + x * 4;
    return [...png.rows.subarray(at, at + 4)];
  };
  const background = [...Buffer.from(Icons.BACKGROUND.slice(1), 'hex'), 255];
  for (const name of ['apple-touch-icon.png', 'icon-maskable-512.png']) {
    const png = decodePng(fs.readFileSync(path.join(ICON_DIR, name)));
    for (const [x, y] of [[0, 0], [png.width - 1, 0], [0, png.height - 1], [png.width - 1, png.height - 1]]) {
      assert.deepEqual(pixel(png, x, y), background, `${name}: no transparent corners`);
    }
  }
  // A launcher may cut the maskable icon to a circle of 80 % of its width.
  const maskable = decodePng(fs.readFileSync(path.join(ICON_DIR, 'icon-maskable-512.png')));
  const radius = 0.4 * 512;
  for (let y = 0; y < 512; y += 2) {
    for (let x = 0; x < 512; x += 2) {
      if (Math.hypot(x + 0.5 - 256, y + 0.5 - 256) > radius) {
        assert.deepEqual(pixel(maskable, x, y), background, `outside the safe zone at ${x},${y}`);
      }
    }
  }
  const rounded = decodePng(fs.readFileSync(path.join(ICON_DIR, 'icon-512.png')));
  assert.equal(pixel(rounded, 0, 0)[3], 0, 'the plain icon has rounded corners');
});

test('the manifest names the app and icons that exist at the sizes it says', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(SYSTEM_DIR, 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.name, 'Lobby240p');
  assert.equal(manifest.start_url, '/system/');
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.icons.some((icon) => icon.purpose === 'maskable'));
  assert.ok(manifest.icons.some((icon) => icon.sizes === '192x192'));
  for (const icon of manifest.icons) {
    const png = decodePng(fs.readFileSync(path.join(SYSTEM_DIR, icon.src)));
    assert.equal(icon.sizes, `${png.width}x${png.height}`, icon.src);
    assert.equal(icon.type, 'image/png');
  }
});

test('both pages name the icons; the launcher names the manifest', () => {
  const index = fs.readFileSync(path.join(SYSTEM_DIR, 'index.html'), 'utf8');
  const player = fs.readFileSync(path.join(SYSTEM_DIR, 'player.html'), 'utf8');
  for (const page of [index, player]) {
    assert.match(page, /<link rel="icon" href="img\/icons\/favicon\.ico"/);
    assert.match(page, /<link rel="apple-touch-icon" href="img\/icons\/apple-touch-icon\.png">/);
  }
  assert.match(index, /<link rel="manifest" href="manifest\.webmanifest">/);
});

test('the server delivers the manifest, the icons and /favicon.ico with their types', async () => {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, HOST, resolve);
  });
  try {
    const base = `http://${HOST}:${server.address().port}`;
    const expectations = [
      ['/system/manifest.webmanifest', 'application/manifest+json; charset=utf-8'],
      ['/system/img/icons/favicon.ico', 'image/x-icon'],
      ['/favicon.ico', 'image/x-icon'],
      ['/system/img/icons/icon-512.png', 'image/png'],
    ];
    for (const [url, type] of expectations) {
      const response = await fetch(base + url);
      assert.equal(response.status, 200, url);
      assert.equal(response.headers.get('content-type'), type, url);
      await response.arrayBuffer();
    }
    const favicon = Buffer.from(await (await fetch(`${base}/favicon.ico`)).arrayBuffer());
    assert.ok(favicon.equals(fs.readFileSync(path.join(ICON_DIR, 'favicon.ico'))));
  } finally {
    await closeServer(server);
  }
});
