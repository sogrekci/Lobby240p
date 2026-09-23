#!/usr/bin/env node
'use strict';

// Maintainer tool: measures frame pictures for system/data/frames.json (the
// downloadable console frames) and the bundled frames in system/css/es.css.
// Every coordinate it prints is in the picture's own pixels, as frames.json
// expects. Zero dependencies; reads 8-bit non-interlaced PNG (RGB or RGBA)
// and writes RGB PNG. For a JPEG, measure its PNG original.
//
//   node tools/frame-measure.js grid <picture.png> [x y w h] [--max 800] [--out file.png]
//       A crop (default: the whole picture) with a coordinate grid: red lines
//       every 100 px, blue every 50 px, yellow every 500 px. Transparent
//       parts show as a checkerboard. Read edges off the grid, then crop
//       closer for exact values.
//   node tools/frame-measure.js glass <picture.png> [--scale 4]
//       Semi-transparent regions (alpha 30-200): the screen glass of a ckau
//       picture. Prints the largest bounding boxes, approximate to --scale px.
//   node tools/frame-measure.js parts <picture.png> [--scale 4]
//       Opaque regions (alpha > 16): the device of a handheld, a console, a
//       cartridge. Prints the largest bounding boxes, approximate to --scale px.
//   node tools/frame-measure.js profile <picture.png> row|col <at> [--band 20] [--step 10]
//       Mean brightness along a band of rows (or columns) starting at <at>:
//       the glass of an opaque picture (AI TV, arcade cabinet) is found where
//       the dark bezel (near 0) meets the glass (30-70).
//   node tools/frame-measure.js check <frame-key> [--dir runtime/frames/ckau] [--out file.png]
//       Draws a frames.json entry on its picture: tv yellow, screen green,
//       content cyan, occluders red, overlays magenta.
//   node tools/frame-measure.js hash <picture.png> [...]
//       "files" entries (size and SHA-256) for frames.json.
//   node tools/frame-measure.js review [frame-key ...] [--tv nes|mastersystem|own] [--cell 480] [--cols 4] [--dir …] [--out file.png]
//       Every frame (or the ones named) drawn as the player draws it
//       (system/js/consoleFrames.js layers, a test screen for the game, the
//       glass at 30%) in one contact sheet; the cell order is printed.
//
// Typical work for a new frame: parts/glass for rough boxes, grid crops at
// each corner for exact edges, then check to review the entry.

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const ConsoleFrames = require('../system/js/consoleFrames');

const ROOT = path.resolve(__dirname, '..');
const MANIFEST_PATH = path.join(ROOT, 'system', 'data', 'frames.json');

// ---------- PNG ----------

function readPng(file) {
  const data = fs.readFileSync(file);
  if (data.readUInt32BE(0) !== 0x89504e47) throw new Error(`${file} is not a PNG`);
  let offset = 8;
  let header = null;
  const chunks = [];
  while (offset < data.length) {
    const length = data.readUInt32BE(offset);
    const type = data.toString('latin1', offset + 4, offset + 8);
    const body = data.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      header = { width: body.readUInt32BE(0), height: body.readUInt32BE(4), depth: body[8], color: body[9], interlace: body[12] };
    } else if (type === 'IDAT') {
      chunks.push(body);
    }
    offset += 12 + length;
  }
  if (!header || header.depth !== 8 || header.interlace !== 0 || ![2, 6].includes(header.color)) {
    throw new Error(`${file}: only 8-bit non-interlaced RGB or RGBA PNG is supported`);
  }
  const { width, height } = header;
  const channels = header.color === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(chunks));
  const stride = width * channels;
  const rgba = new Uint8Array(width * height * 4);
  let previous = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = Uint8Array.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) {
      const left = i >= channels ? line[i - channels] : 0;
      const up = previous[i];
      const upLeft = i >= channels ? previous[i - channels] : 0;
      if (filter === 1) line[i] = (line[i] + left) & 255;
      else if (filter === 2) line[i] = (line[i] + up) & 255;
      else if (filter === 3) line[i] = (line[i] + ((left + up) >> 1)) & 255;
      else if (filter === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        line[i] = (line[i] + (pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft)) & 255;
      }
    }
    for (let x = 0; x < width; x++) {
      const target = (y * width + x) * 4;
      rgba[target] = line[x * channels];
      rgba[target + 1] = line[x * channels + 1];
      rgba[target + 2] = line[x * channels + 2];
      rgba[target + 3] = channels === 4 ? line[x * channels + 3] : 255;
    }
    previous = line;
  }
  return { width, height, rgba };
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function writePng(file, width, height, rgb) {
  const chunk = (type, body) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(body.length, 0);
    head.write(type, 4, 'latin1');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, 'latin1'), body])), 0);
    return Buffer.concat([head, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    Buffer.from(rgb.buffer, rgb.byteOffset + y * width * 3, width * 3).copy(raw, y * (width * 3 + 1) + 1);
  }
  fs.writeFileSync(file, Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]));
}

// ---------- measuring ----------

// Bounding boxes of 4-connected regions whose alpha passes `test`, sampled
// every `scale` pixels, largest first: [{ pixels, box: [x, y, w, h] }].
function regions(image, test, scale = 4) {
  const width = Math.ceil(image.width / scale);
  const height = Math.ceil(image.height / scale);
  const inside = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      inside[y * width + x] = test(image.rgba[((y * scale) * image.width + x * scale) * 4 + 3]) ? 1 : 0;
    }
  }
  const seen = new Uint8Array(width * height);
  const found = [];
  const queue = new Int32Array(width * height);
  for (let start = 0; start < inside.length; start++) {
    if (!inside[start] || seen[start]) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    seen[start] = 1;
    let x0 = width;
    let y0 = height;
    let x1 = 0;
    let y1 = 0;
    while (head < tail) {
      const index = queue[head++];
      const x = index % width;
      const y = (index - x) / width;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x);
      y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (const next of [x > 0 ? index - 1 : -1, x < width - 1 ? index + 1 : -1, y > 0 ? index - width : -1, y < height - 1 ? index + width : -1]) {
        if (next >= 0 && inside[next] && !seen[next]) {
          seen[next] = 1;
          queue[tail++] = next;
        }
      }
    }
    found.push({ pixels: tail * scale * scale, box: [x0 * scale, y0 * scale, (x1 - x0 + 1) * scale, (y1 - y0 + 1) * scale] });
  }
  return found.sort((a, b) => b.pixels - a.pixels);
}

// Mean brightness (0-255) of a band of `band` rows starting at `at`, per
// column (axis 'row'), or of `band` columns per row (axis 'col').
function profile(image, axis, at, band = 20) {
  const along = axis === 'row' ? image.width : image.height;
  const values = [];
  for (let i = 0; i < along; i++) {
    let sum = 0;
    let count = 0;
    for (let j = at; j < at + band; j++) {
      const x = axis === 'row' ? i : j;
      const y = axis === 'row' ? j : i;
      if (x >= image.width || y >= image.height) continue;
      const o = (y * image.width + x) * 4;
      sum += (image.rgba[o] + image.rgba[o + 1] + image.rgba[o + 2]) / 3;
      count++;
    }
    values.push(count ? sum / count : 0);
  }
  return values;
}

// ---------- drawing ----------

const COLORS = {
  red: [255, 32, 32], blue: [32, 144, 255], yellow: [255, 214, 0],
  green: [40, 230, 90], cyan: [0, 220, 230], magenta: [255, 60, 220],
};

// The crop [x, y, w, h] as RGB, scaled to at most `max` px, transparency on a
// checkerboard, with a grid (500 yellow, 100 red, 50 blue) when `grid`.
function renderCrop(image, [x, y, w, h], { max = 800, grid = true } = {}) {
  const scale = Math.max(1, Math.max(w, h) / max);
  const outWidth = Math.round(w / scale);
  const outHeight = Math.round(h / scale);
  const rgb = new Uint8Array(outWidth * outHeight * 3);
  const crosses = (value, step) => Math.floor(value / step) !== Math.floor((value - scale) / step) || value % step === 0;
  for (let oy = 0; oy < outHeight; oy++) {
    for (let ox = 0; ox < outWidth; ox++) {
      const sx = Math.min(image.width - 1, Math.floor(x + ox * scale));
      const sy = Math.min(image.height - 1, Math.floor(y + oy * scale));
      const target = (oy * outWidth + ox) * 3;
      let color = null;
      if (grid) {
        if (crosses(sx, 500) || crosses(sy, 500)) color = COLORS.yellow;
        else if (crosses(sx, 100) || crosses(sy, 100)) color = COLORS.red;
        else if (scale <= 2 && (crosses(sx, 50) || crosses(sy, 50))) color = COLORS.blue;
      }
      if (color) {
        rgb.set(color, target);
        continue;
      }
      const o = (sy * image.width + sx) * 4;
      const alpha = image.rgba[o + 3] / 255;
      const background = ((ox >> 3) + (oy >> 3)) % 2 ? 200 : 170;
      for (let k = 0; k < 3; k++) rgb[target + k] = Math.round(image.rgba[o + k] * alpha + background * (1 - alpha));
    }
  }
  return { width: outWidth, height: outHeight, rgb, scale };
}

function drawLine(canvas, [ax, ay], [bx, by], color, thickness = 3) {
  const steps = Math.max(Math.abs(bx - ax), Math.abs(by - ay), 1);
  for (let i = 0; i <= steps; i++) {
    const cx = Math.round(ax + ((bx - ax) * i) / steps);
    const cy = Math.round(ay + ((by - ay) * i) / steps);
    for (let dy = -thickness; dy <= thickness; dy++) {
      for (let dx = -thickness; dx <= thickness; dx++) {
        const px = cx + dx;
        const py = cy + dy;
        if (px >= 0 && py >= 0 && px < canvas.width && py < canvas.height) canvas.rgb.set(color, (py * canvas.width + px) * 3);
      }
    }
  }
}

function drawPolygon(canvas, points, color) {
  const scaled = points.map(([x, y]) => [x / canvas.scale, y / canvas.scale]);
  scaled.forEach((point, i) => drawLine(canvas, point, scaled[(i + 1) % scaled.length], color, 1));
}

const rectPoints = ([x, y, w, h]) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

// ---------- review ----------

function insidePolygon(points, x, y) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// The test picture standing in for the game: colour bars over black.
const BARS = [[255, 255, 255], [255, 255, 0], [0, 255, 255], [0, 255, 0], [255, 0, 255], [255, 0, 0], [0, 0, 255]];
function testScreen(u, v) {
  if (v > 0.15 && v < 0.45 && u > 0.1 && u < 0.9) return BARS[Math.min(6, Math.floor(((u - 0.1) / 0.8) * 7))];
  return [0, 0, 0];
}

const GLASS_OPACITY = 0.3;

// One frame drawn into a cell of `size` px: the layers of
// ConsoleFrames.layout composited back to front like the player's CSS.
function renderFrame(frame, pictures, { tvFrame, width, height }) {
  const { canvas, screen, layers } = ConsoleFrames.layout(frame, { tvFrame });
  const [kx, ky, kw, kh] = canvas;
  const scale = Math.max(kw / width, kh / height);
  const offsetX = (width - kw / scale) / 2;
  const offsetY = (height - kh / scale) / 2;
  const rgb = new Uint8Array(width * height * 3).fill(18);
  const behind = layers.filter((layer) => layer.kind === 'patch' || layer.kind === 'tv');
  const over = layers.filter((layer) => layer.kind === 'glass' || layer.kind === 'front');
  const blend = (target, color, alpha) => {
    for (let k = 0; k < 3; k++) rgb[target + k] = Math.round(rgb[target + k] * (1 - alpha) + color[k] * alpha);
  };
  const paint = (layer, cx, cy, target) => {
    const [dx, dy, dw, dh] = layer.dest;
    if (cx < dx || cy < dy || cx >= dx + dw || cy >= dy + dh) return;
    const [sx, sy, sw, sh] = layer.src;
    let u = (cx - dx) / dw;
    if (layer.mirror) u = 1 - u;
    const px = sx + u * sw;
    const py = sy + ((cy - dy) / dh) * sh;
    if (layer.cut) {
      const hidden = layer.cut.holes.some((points) => insidePolygon(points, px, py)) &&
        !layer.cut.shapes.some((points) => insidePolygon(points, px, py));
      if (hidden) return;
    }
    const image = pictures[layer.image];
    const ix = Math.min(image.width - 1, Math.max(0, Math.floor(px)));
    const iy = Math.min(image.height - 1, Math.max(0, Math.floor(py)));
    const o = (iy * image.width + ix) * 4;
    const alpha = (image.rgba[o + 3] / 255) * (layer.kind === 'glass' ? GLASS_OPACITY : 1);
    if (alpha > 0) blend(target, image.rgba.subarray(o, o + 3), alpha);
  };
  for (let oy = 0; oy < height; oy++) {
    for (let ox = 0; ox < width; ox++) {
      const cx = kx + (ox - offsetX) * scale;
      const cy = ky + (oy - offsetY) * scale;
      if (cx < kx || cy < ky || cx >= kx + kw || cy >= ky + kh) continue;
      const target = (oy * width + ox) * 3;
      for (const layer of behind) paint(layer, cx, cy, target);
      const [gx, gy, gw, gh] = screen;
      if (cx >= gx && cy >= gy && cx < gx + gw && cy < gy + gh) blend(target, testScreen((cx - gx) / gw, (cy - gy) / gh), 1);
      for (const layer of over) paint(layer, cx, cy, target);
    }
  }
  return rgb;
}

// ---------- commands ----------

function outputPath(option, name) {
  return option || path.join(os.tmpdir(), `frame-measure-${name}.png`);
}

function parseArgs(argv) {
  const positional = [];
  const options = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) options[argv[i].slice(2)] = argv[++i];
    else positional.push(argv[i]);
  }
  return { positional, options };
}

const commands = {
  grid([file, ...box], options) {
    const image = readPng(file);
    const crop = box.length === 4 ? box.map(Number) : [0, 0, image.width, image.height];
    const canvas = renderCrop(image, crop, { max: Number(options.max) || 800 });
    const out = outputPath(options.out, `grid-${path.basename(file, '.png')}-${crop[0]}-${crop[1]}`);
    writePng(out, canvas.width, canvas.height, canvas.rgb);
    console.log(`${out} (${canvas.width}x${canvas.height}, 1 px = ${canvas.scale.toFixed(2)} picture px, crop origin ${crop[0]},${crop[1]})`);
  },
  glass([file], options) {
    const image = readPng(file);
    for (const { pixels, box } of regions(image, (a) => a >= 30 && a <= 200, Number(options.scale) || 4).slice(0, 5)) {
      console.log(`[${box.join(', ')}]  ${pixels} px  ratio ${(box[2] / box[3]).toFixed(3)}`);
    }
  },
  parts([file], options) {
    const image = readPng(file);
    for (const { pixels, box } of regions(image, (a) => a > 16, Number(options.scale) || 4).slice(0, 5)) {
      console.log(`[${box.join(', ')}]  ${pixels} px`);
    }
  },
  profile([file, axis, at], options) {
    if (!['row', 'col'].includes(axis) || !Number.isFinite(Number(at))) throw new Error('profile needs row|col and a start pixel');
    const image = readPng(file);
    const step = Number(options.step) || 10;
    const values = profile(image, axis, Number(at), Number(options.band) || 20);
    const line = [];
    for (let i = 0; i < values.length; i += step) line.push(`${i}:${Math.round(values[i])}`);
    console.log(line.join(' '));
  },
  check([key], options) {
    const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
    const frame = manifest.frames?.[key];
    if (!frame) throw new Error(`frames.json has no frame "${key}"`);
    const dir = options.dir || path.join(ROOT, 'runtime', 'frames', manifest.pack.id);
    const image = readPng(path.join(dir, frame.file));
    const canvas = renderCrop(image, [0, 0, image.width, image.height], { max: 1080, grid: false });
    drawPolygon(canvas, rectPoints(frame.content), COLORS.cyan);
    drawPolygon(canvas, rectPoints(frame.tv), COLORS.yellow);
    drawPolygon(canvas, rectPoints(frame.screen), COLORS.green);
    for (const entry of frame.occluders || []) drawPolygon(canvas, Array.isArray(entry) ? entry : entry.points, COLORS.red);
    for (const box of frame.overlays || []) drawPolygon(canvas, rectPoints(box), COLORS.magenta);
    const out = outputPath(options.out, `check-${key}`);
    writePng(out, canvas.width, canvas.height, canvas.rgb);
    console.log(out);
  },
  review(keys, options) {
    const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
    const dir = options.dir || path.join(ROOT, 'runtime', 'frames', manifest.pack.id);
    const tvChoice = options.tv || 'nes';
    const tvFrame = tvChoice === 'own' ? null : ConsoleFrames.tvFrameFor(manifest, tvChoice);
    const names = keys.length ? keys : Object.keys(manifest.frames);
    const cell = Number(options.cell) || 480;
    const cellHeight = Math.round(cell * 0.75);
    const cols = Math.min(Number(options.cols) || 4, names.length);
    const rows = Math.ceil(names.length / cols);
    const gap = 8;
    const sheetWidth = cols * cell + (cols + 1) * gap;
    const sheetHeight = rows * cellHeight + (rows + 1) * gap;
    const sheet = new Uint8Array(sheetWidth * sheetHeight * 3).fill(40);
    const cache = new Map();
    const picture = (file) => {
      if (!cache.has(file)) cache.set(file, readPng(path.join(dir, file)));
      return cache.get(file);
    };
    names.forEach((key, index) => {
      const frame = manifest.frames[key];
      if (!frame) throw new Error(`frames.json has no frame "${key}"`);
      // Handhelds are their own frame, as in the player (frameState.js).
      const borrowed = !frame.handheld && tvFrame && tvFrame.file !== frame.file ? tvFrame : null;
      const pictures = { frame: picture(frame.file), tv: borrowed ? picture(borrowed.file) : null };
      const rgb = renderFrame(frame, pictures, { tvFrame: borrowed, width: cell, height: cellHeight });
      const left = gap + (index % cols) * (cell + gap);
      const top = gap + Math.floor(index / cols) * (cellHeight + gap);
      for (let y = 0; y < cellHeight; y++) {
        sheet.set(rgb.subarray(y * cell * 3, (y + 1) * cell * 3), ((top + y) * sheetWidth + left) * 3);
      }
      console.log(`row ${Math.floor(index / cols) + 1}, column ${(index % cols) + 1}: ${key}`);
    });
    const out = outputPath(options.out, `review-${tvChoice}`);
    writePng(out, sheetWidth, sheetHeight, sheet);
    console.log(out);
  },
  hash(files) {
    for (const file of files) {
      const data = fs.readFileSync(file);
      const sha256 = crypto.createHash('sha256').update(data).digest('hex');
      console.log(`"${path.basename(file)}": {"size": ${data.length}, "sha256": "${sha256}"},`);
    }
  },
};

function main(argv) {
  const [command, ...rest] = argv;
  const { positional, options } = parseArgs(rest);
  if (!commands[command] || (!['check', 'review'].includes(command) && !positional[0])) {
    console.error('Usage: node tools/frame-measure.js grid|glass|parts|profile|check|review|hash … (see the header of this file)');
    process.exitCode = 2;
    return;
  }
  commands[command](positional, options);
}

if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { readPng, writePng, regions, profile, renderCrop, renderFrame };
