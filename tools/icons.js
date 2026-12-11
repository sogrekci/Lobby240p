#!/usr/bin/env node
'use strict';

// Maintainer tool: draws Lobby240p's icon (a CRT television showing a
// synthwave sunset, chosen by the maintainer on 2026-12-11) and writes every
// size the browser needs. The icon is a pixel map drawn here, on a 32x32
// grid, with a simpler 16x16 drawing for the smallest favicon; the PNG and
// ICO files are written with Node's own zlib, so no image tool is needed.
//
//   node tools/icons.js            writes the files to system/img/icons/
//   node tools/icons.js --check    exits 1 if a committed file differs
//
// Files: favicon.ico (16 and 48 from the small drawing, 32 from the large
// one), apple-touch-icon.png (180, on the icon's own background: iOS rounds
// it itself), icon-192.png and icon-512.png (rounded corners), and
// icon-maskable-512.png (full background, the drawing inside the safe zone
// for launchers that cut a circle or a rounded square).

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const OUT_DIR = path.join(__dirname, '..', 'system', 'img', 'icons');
const BACKGROUND = '#140a22';

const COLORS = Object.freeze({
  background: BACKGROUND,
  antenna: '#cdb8e0',
  tip: '#ffd166',
  body: '#3a1d63',
  bodyLight: '#5b3592',
  bodyDark: '#24103f',
  bezel: '#0a0414',
  sky1: '#2b0d52',
  sky2: '#4a1468',
  sky3: '#7a1b7c',
  sky4: '#b0236f',
  sunTop: '#ffd166',
  sunMiddle: '#ff9a3d',
  sunBottom: '#ff4f8b',
  horizon: '#e879f9',
  ground: '#1c0733',
  grid: '#8a1f7f',
  knob1: '#ffd166',
  knob2: '#e879f9',
});

// ---------- drawing ----------

function createGrid(size) {
  const cells = Array.from({ length: size }, () => Array(size).fill(COLORS.background));
  const set = (x, y, color) => {
    if (x >= 0 && y >= 0 && x < size && y < size) cells[y][x] = color;
  };
  const rect = (x0, y0, x1, y1, color) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) set(x, y, color);
  };
  // Bresenham, drawing only where clip(x, y) allows.
  const line = (x0, y0, x1, y1, color, clip) => {
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      if (clip(x0, y0)) set(x0, y0, color);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  };
  return { size, cells, set, rect, line };
}

// Transparent stepped corners (rows from the edge: how many pixels go).
function roundCorners(grid, cuts) {
  const last = grid.size - 1;
  cuts.forEach((cut, row) => {
    for (let x = 0; x < cut; x++) {
      grid.cells[row][x] = null;
      grid.cells[row][last - x] = null;
      grid.cells[last - row][x] = null;
      grid.cells[last - row][last - x] = null;
    }
  });
  return grid;
}

function drawLarge({ rounded = true } = {}) {
  const g = createGrid(32);
  const c = COLORS;
  for (let i = 0; i < 5; i++) {
    g.set(14 - i, 5 - i, c.antenna);
    g.set(17 + i, 5 - i, c.antenna);
  }
  g.set(9, 0, c.tip);
  g.set(22, 0, c.tip);
  g.rect(3, 6, 28, 26, c.body);
  g.rect(4, 6, 27, 6, c.bodyLight);
  g.rect(4, 26, 27, 26, c.bodyDark);
  for (const [x, y] of [[3, 6], [28, 6], [3, 26], [28, 26]]) g.set(x, y, c.background);
  // The screen: x 6..20, y 9..23 inside a bezel.
  g.rect(5, 8, 21, 24, c.bezel);
  const sky = [c.sky1, c.sky1, c.sky2, c.sky2, c.sky3, c.sky3, c.sky4, c.sky4];
  sky.forEach((color, i) => g.rect(6, 9 + i, 20, 9 + i, color));
  const cx = 13;
  const horizon = 17;
  for (let y = 9; y < horizon; y++) {
    for (let x = 6; x <= 20; x++) {
      if (y === 13 || y === 15) continue; // the sun's stripes
      if (Math.hypot(x - cx, (y - horizon) * 1.05) <= 6.2) {
        g.set(x, y, y <= 12 ? c.sunTop : y <= 14 ? c.sunMiddle : c.sunBottom);
      }
    }
  }
  g.rect(6, horizon, 20, horizon, c.horizon);
  g.rect(6, horizon + 1, 20, 23, c.ground);
  const inside = (x, y) => x >= 6 && x <= 20 && y > horizon && y <= 23;
  for (let k = -8; k <= 8; k++) g.line(cx + k * 2, horizon + 1, cx + k * 4, 23, c.grid, inside);
  for (const y of [19, 22]) g.rect(6, y, 20, y, c.grid);
  for (const [x, y] of [[6, 9], [20, 9], [6, 23], [20, 23]]) g.set(x, y, c.bezel);
  // The side panel: two knobs and a speaker.
  g.rect(24, 10, 25, 11, c.knob1);
  g.rect(24, 14, 25, 15, c.knob2);
  for (const y of [18, 20, 22]) g.rect(23, y, 26, y, c.bodyDark);
  g.rect(6, 27, 8, 27, c.bodyDark);
  g.rect(23, 27, 25, 27, c.bodyDark);
  return rounded ? roundCorners(g, [3, 2, 1]) : g;
}

// The same television for 16 pixels: no antenna tips, no grid, one knob row.
function drawSmall() {
  const g = createGrid(16);
  const c = COLORS;
  g.set(6, 2, c.antenna); g.set(5, 1, c.antenna);
  g.set(9, 2, c.antenna); g.set(10, 1, c.antenna);
  g.rect(1, 3, 14, 13, c.body);
  g.rect(2, 3, 13, 3, c.bodyLight);
  g.set(1, 3, c.background); g.set(14, 3, c.background);
  g.set(1, 13, c.background); g.set(14, 13, c.background);
  g.rect(2, 4, 10, 12, c.bezel);
  g.rect(3, 5, 9, 5, c.sky2);
  g.rect(3, 6, 9, 6, c.sky3);
  g.rect(3, 7, 9, 7, c.sky4);
  g.rect(5, 6, 7, 6, c.sunTop);
  g.rect(4, 7, 8, 7, c.sunMiddle);
  g.rect(3, 8, 9, 8, c.horizon);
  g.rect(3, 9, 9, 11, c.ground);
  g.rect(3, 10, 9, 10, c.grid);
  g.set(6, 11, c.grid);
  g.set(12, 5, c.knob1);
  g.set(12, 7, c.knob2);
  g.rect(11, 9, 13, 9, c.bodyDark);
  g.rect(11, 11, 13, 11, c.bodyDark);
  g.set(3, 14, c.bodyDark); g.set(12, 14, c.bodyDark);
  return roundCorners(g, [1]);
}

// ---------- images ----------

const hex = (color) => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));

// RGBA pixels: the grid enlarged `scale` times (sharp pixels), placed at
// `offset` on a square canvas of `canvas` pixels filled with `fill` (null:
// transparent).
function render(grid, { scale, canvas = grid.size * scale, offset = (canvas - grid.size * scale) / 2, fill = null }) {
  const rgba = Buffer.alloc(canvas * canvas * 4);
  if (fill) {
    const [r, g, b] = hex(fill);
    for (let i = 0; i < canvas * canvas; i++) rgba.set([r, g, b, 255], i * 4);
  }
  for (let y = 0; y < grid.size; y++) {
    for (let x = 0; x < grid.size; x++) {
      const color = grid.cells[y][x];
      if (!color) continue;
      const [r, g, b] = hex(color);
      for (let py = 0; py < scale; py++) {
        const row = (offset + y * scale + py) * canvas;
        for (let px = 0; px < scale; px++) rgba.set([r, g, b, 255], (row + offset + x * scale + px) * 4);
      }
    }
  }
  return { width: canvas, height: canvas, rgba };
}

const CRC_TABLE = Int32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

function crc32(buffer) {
  let c = -1;
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function pngChunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

// The rows as PNG stores them: a filter byte (0, none) before each row.
function pngRows({ width, height, rgba }) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  return raw;
}

function encodePng(image) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(image.width, 0);
  header.writeUInt32BE(image.height, 4);
  header[8] = 8; // bits per channel
  header[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', zlib.deflateSync(pngRows(image), { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// An ICO holding PNG images (every current browser reads them).
function encodeIco(images) {
  const header = Buffer.alloc(6 + images.length * 16);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  const pngs = images.map((image) => encodePng(image));
  images.forEach((image, i) => {
    const entry = 6 + i * 16;
    header[entry] = image.width >= 256 ? 0 : image.width;
    header[entry + 1] = image.height >= 256 ? 0 : image.height;
    header.writeUInt16LE(1, entry + 4); // planes
    header.writeUInt16LE(32, entry + 6); // bits per pixel
    header.writeUInt32LE(pngs[i].length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += pngs[i].length;
  });
  return Buffer.concat([header, ...pngs]);
}

// Every icon file: name -> { images (the RGBA pictures it holds), bytes }.
function buildIcons() {
  const large = drawLarge();
  const square = drawLarge({ rounded: false });
  const small = drawSmall();
  const png = (image) => ({ images: [image], bytes: encodePng(image) });
  const icoImages = [render(small, { scale: 1 }), render(large, { scale: 1 }), render(small, { scale: 3 })];
  return {
    'favicon.ico': { images: icoImages, bytes: encodeIco(icoImages) },
    'apple-touch-icon.png': png(render(square, { scale: 5, canvas: 180, fill: BACKGROUND })),
    'icon-192.png': png(render(large, { scale: 6 })),
    'icon-512.png': png(render(large, { scale: 16 })),
    'icon-maskable-512.png': png(render(square, { scale: 11, canvas: 512, fill: BACKGROUND })),
  };
}

function main(args) {
  const icons = buildIcons();
  if (args.includes('--check')) {
    const stale = Object.entries(icons)
      .filter(([name, { bytes }]) => {
        const file = path.join(OUT_DIR, name);
        return !fs.existsSync(file) || !fs.readFileSync(file).equals(bytes);
      })
      .map(([name]) => name);
    if (stale.length) {
      console.error(`Out of date: ${stale.join(', ')} (run node tools/icons.js)`);
      process.exitCode = 1;
    } else {
      console.log('The icons are up to date.');
    }
    return;
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });
  for (const [name, { bytes }] of Object.entries(icons)) {
    fs.writeFileSync(path.join(OUT_DIR, name), bytes);
    console.log(`${path.join('system', 'img', 'icons', name)}  ${bytes.length} bytes`);
  }
}

if (require.main === module) main(process.argv.slice(2));

module.exports = { buildIcons, drawLarge, drawSmall, encodePng, encodeIco, pngRows, render, BACKGROUND };
