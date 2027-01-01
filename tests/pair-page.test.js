'use strict';

// The page that pairs a device (system/js/pairPage.js) and the QR code that
// opens it (system/js/qrCode.js), read back here bit by bit.

const test = require('node:test');
const assert = require('node:assert/strict');
const { createEntry, messageFor, deviceName, codeInFragment, KEYS, HELP } = require('../system/js/pairPage');
const { encode, toSvg } = require('../system/js/qrCode');

function setup(answers) {
  const sent = [];
  const shown = [];
  let paired = 0;
  const pairing = createEntry({
    send: async (code) => {
      sent.push(code);
      const answer = answers.shift();
      if (answer instanceof Error) throw answer;
      return answer;
    },
    onPaired: () => { paired++; },
    onChange: (entry) => shown.push({ ...entry }),
  });
  return { ...pairing, sent, shown, paired: () => paired };
}
const type = async (pairing, text) => { for (const key of text) await pairing.press(key); };

test('the sixth number sends the code; the right one opens the launcher', async () => {
  const pairing = setup([null]);
  assert.equal(pairing.entry.text, HELP);
  await type(pairing, '48x2');
  assert.equal(pairing.entry.typed, '482');
  await pairing.press('DEL');
  assert.equal(pairing.entry.typed, '48');
  await pairing.press('CLEAR');
  await type(pairing, '48291');
  assert.deepEqual(pairing.sent, []);
  const last = pairing.press('5');
  pairing.press('7'); // while it is sent
  pairing.use('111111');
  await last;
  assert.deepEqual(pairing.sent, ['482915']);
  assert.equal(pairing.paired(), 1);
  assert.equal(pairing.entry.tone, 'ok');
});

test('a refused code is cleared and the page says why', async () => {
  const pairing = setup([{ code: 'wrong-code', triesLeft: 4 }, { code: 'wrong-code', triesLeft: 0 }, { code: 'no-code' }, new Error('offline')]);
  const texts = [];
  for (let index = 0; index < 4; index++) {
    await type(pairing, '111111');
    assert.deepEqual([pairing.entry.typed, pairing.entry.busy, pairing.entry.tone], ['', false, 'warn']);
    texts.push(pairing.entry.text);
  }
  assert.match(texts[0], /4 tries left/);
  assert.match(texts[1], /used up/);
  assert.match(texts[2], /no code now/);
  assert.match(texts[3], /does not answer/);
  assert.equal(pairing.paired(), 0);
  assert.match(messageFor({ code: 'wrong-code', triesLeft: 1 }), /1 try left/);
  assert.match(messageFor({ code: 'full' }), /no new device/);
  assert.match(messageFor({ code: 'too-many' }), /Wait/);
});

test('the QR code brings the code in the fragment; nothing else there counts', async () => {
  assert.equal(codeInFragment('#pair=482915'), '482915');
  for (const hash of ['', '#', '#pair=48291', '#pair=4829155', '#pair=48291a', '#x=482915', undefined]) assert.equal(codeInFragment(hash), null);
  const pairing = setup([null]);
  await pairing.use('12');
  assert.deepEqual(pairing.sent, []);
  await pairing.use('482915');
  assert.deepEqual(pairing.sent, ['482915']);
});

test('only an iPad, which says it is a Mac, names itself', () => {
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/27.0 Safari/605.1.15';
  assert.equal(deviceName({ userAgent: mac, maxTouchPoints: 5 }), 'iPad, Safari');
  assert.equal(deviceName({ userAgent: mac.replace('Version/27.0', 'CriOS/159.0'), maxTouchPoints: 5 }), 'iPad, Chrome');
  assert.equal(deviceName({ userAgent: mac, maxTouchPoints: 0 }), '');
  assert.equal(deviceName({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_0)', maxTouchPoints: 5 }), '');
  assert.equal(KEYS.length, 12);
});

// ---------- the QR code, read back ----------

const BLOCKS = { 21: [16, 10, 1], 25: [28, 16, 1], 29: [44, 26, 1], 33: [32, 18, 2] };
const MASKS = [
  (x, y) => (x + y) % 2, (x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3,
  (x, y) => ((y >> 1) + Math.floor(x / 3)) % 2, (x, y) => (x * y) % 2 + (x * y) % 3,
  (x, y) => ((x * y) % 2 + (x * y) % 3) % 2, (x, y) => ((x + y) % 2 + (x * y) % 3) % 2,
];

function times(a, b) {
  let product = 0;
  for (; b; b >>= 1) {
    if (b & 1) product ^= a;
    a = a << 1 ^ (a & 128 ? 0x11d : 0);
  }
  return product;
}

function read(rows) {
  const size = rows.length;
  const finder = (x, y) => (x < 9 && y < 9) || (x > size - 9 && y < 9) || (x < 9 && y > size - 9);
  const align = size > 21 ? size - 7 : null;
  const fixed = (x, y) => finder(x, y) || x === 6 || y === 6 || (align && Math.abs(x - align) < 3 && Math.abs(y - align) < 3);
  // The format, at the top left: bits 14 to 10 are the level and the mask.
  const at = [[0, 8], [1, 8], [2, 8], [3, 8], [4, 8]].map(([x, y]) => (rows[y][x] ? 1 : 0));
  const format = at.reduce((sum, bit) => sum << 1 | bit, 0) ^ 0b10101;
  assert.equal(format >> 3, 0, 'error correction M');
  const mask = MASKS[format & 7];
  const bits = [];
  for (let right = size - 1, up = true; right > 0; right -= 2, up = !up) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step++) {
      const y = up ? size - 1 - step : step;
      for (const x of [right, right - 1]) if (!fixed(x, y)) bits.push(rows[y][x] !== (mask(x, y) === 0) ? 1 : 0);
    }
  }
  const [data, ec, blocks] = BLOCKS[size];
  const words = Array.from({ length: (data + ec) * blocks }, (_, index) => parseInt(bits.slice(index * 8, index * 8 + 8).join(''), 2));
  const parts = Array.from({ length: blocks }, (_, block) => words.filter((_, index) => index % blocks === block));
  for (const part of parts) {
    // Without an error every root of the generator gives 0.
    for (let index = 0, root = 1; index < ec; index++, root = times(root, 2)) {
      assert.equal(part.reduce((sum, word) => times(sum, root) ^ word, 0), 0, `syndrome ${index}`);
    }
  }
  const stream = parts.flatMap((part) => part.slice(0, data)).map((word) => word.toString(2).padStart(8, '0')).join('');
  assert.equal(stream.slice(0, 4), '0100', 'bytes');
  const length = parseInt(stream.slice(4, 12), 2);
  return Buffer.from(Array.from({ length }, (_, index) => parseInt(stream.slice(12 + index * 8, 20 + index * 8), 2))).toString();
}

test('a QR code holds its text, in every size and with every mask', () => {
  for (const [text, size] of [['http://a', 21], ['http://10.0.0.5/#pair=000000'.slice(0, 26), 25],
    ['http://192.168.1.20:8080/#pair=482915', 29], ['http://192.168.100.100:65535/#pair=482915', 29], ['a'.repeat(62), 33]]) {
    assert.equal(encode(text).length, size, text);
    for (let mask = 0; mask < 8; mask++) assert.equal(read(encode(text, { mask })), text);
    assert.equal(read(encode(text)), text);
  }
  assert.throws(() => encode('a'.repeat(63)), RangeError);
  assert.match(toSvg('http://a'), /^<svg [^>]*viewBox="0 0 29 29"/);
});
