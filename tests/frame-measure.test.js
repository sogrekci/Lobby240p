'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { readPng, writePng, regions, profile, renderCrop } = require('../tools/frame-measure');

// A 40x30 picture: transparent, with an opaque "device" and a
// semi-transparent "glass" inside it.
function picture() {
  const width = 40;
  const height = 30;
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      if (x >= 4 && x < 36 && y >= 2 && y < 26) rgba.set([20, 20, 20, 255], o);
      if (x >= 8 && x < 28 && y >= 6 && y < 20) rgba.set([60, 60, 60, 100], o);
    }
  }
  return { width, height, rgba };
}

test('the measuring tool finds the device and its glass', () => {
  const image = picture();
  const [device] = regions(image, (a) => a > 16, 1);
  assert.deepEqual(device.box, [4, 2, 32, 24]);
  const [glass] = regions(image, (a) => a >= 30 && a <= 200, 1);
  assert.deepEqual(glass.box, [8, 6, 20, 14]);
  // Sampling every 2 px gives the same boxes to within 2 px.
  assert.deepEqual(regions(image, (a) => a > 16, 2)[0].box, [4, 2, 32, 24]);

  const row = profile(image, 'row', 10, 2);
  assert.equal(Math.round(row[2]), 0);
  assert.equal(Math.round(row[5]), 20);
  assert.equal(Math.round(row[10]), 60);
});

test('the measuring tool writes PNGs it can read back', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lobby240p-measure-'));
  const canvas = renderCrop(picture(), [0, 0, 40, 30], { grid: true });
  assert.deepEqual([canvas.width, canvas.height], [40, 30]);
  const file = path.join(dir, 'crop.png');
  writePng(file, canvas.width, canvas.height, canvas.rgb);
  const back = readPng(file);
  assert.deepEqual([back.width, back.height], [40, 30]);
  // x 0 is on the 500 px grid (yellow); the device shows through elsewhere.
  assert.deepEqual([...back.rgba.subarray(0, 4)], [255, 214, 0, 255]);
  const inside = (15 * 40 + 5) * 4;
  assert.deepEqual([...back.rgba.subarray(inside, inside + 4)], [20, 20, 20, 255]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('review draws a frame like the player: the game behind the faint glass', () => {
  const { renderFrame } = require('../tools/frame-measure');
  // A 40x30 handheld: grey body, its glass a mid grey at 20 x 10 .. 30 x 20.
  const rgba = new Uint8Array(40 * 30 * 4);
  for (let i = 0; i < 40 * 30; i++) rgba.set([100, 100, 100, 255], i * 4);
  const frame = { handheld: true, tv: [0, 0, 40, 30], content: [0, 0, 40, 30], screen: [10, 10, 20, 10] };
  const rgb = renderFrame(frame, { frame: { width: 40, height: 30, rgba }, tv: null }, { tvFrame: null, width: 40, height: 30 });
  const at = (x, y) => [...rgb.subarray((y * 40 + x) * 3, (y * 40 + x) * 3 + 3)];
  assert.deepEqual(at(2, 2), [100, 100, 100], 'the body');
  // Inside the screen, below the colour bars: black under 30% of the glass.
  assert.deepEqual(at(20, 18), [30, 30, 30]);
});
