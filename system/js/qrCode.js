// A small QR code encoder (ISO/IEC 18004) for HOME NETWORK's pairing code:
// bytes only, error correction M, versions 1 to 4 (up to 62 characters; an
// address with a code has about 40). No dependency, used by the launcher and
// the tests.
(function initQrCodeModule(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LobbyQrCode = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createQrCodeApi() {
  'use strict';

  // Data and error correction bytes of a block, the number of blocks, and the
  // centre of the alignment pattern (version 1 has none).
  const VERSIONS = [
    { data: 16, ec: 10, blocks: 1, align: null },
    { data: 28, ec: 16, blocks: 1, align: 18 },
    { data: 44, ec: 26, blocks: 1, align: 22 },
    { data: 32, ec: 18, blocks: 2, align: 26 },
  ];
  const LEVEL_M = 0;

  // GF(256) with the polynomial x^8 + x^4 + x^3 + x^2 + 1.
  const EXP = [];
  const LOG = [];
  for (let index = 0, value = 1; index < 255; index++) {
    EXP[index] = value;
    LOG[value] = index;
    value = value * 2 ^ (value >= 128 ? 0x11d : 0);
  }
  const multiply = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);

  // The remainder of the data divided by the generator of `count` roots.
  function errorCorrection(data, count) {
    let generator = [1];
    for (let root = 0; root < count; root++) {
      const next = new Array(generator.length + 1).fill(0);
      generator.forEach((factor, index) => {
        next[index] ^= factor;
        next[index + 1] ^= multiply(factor, EXP[root]);
      });
      generator = next;
    }
    const rest = [...data, ...new Array(count).fill(0)];
    for (let index = 0; index < data.length; index++) {
      const factor = rest[index];
      generator.forEach((value, at) => { rest[index + at] ^= multiply(value, factor); });
    }
    return rest.slice(data.length);
  }

  // Mode, length, text, end and padding, then the blocks one byte each in turn.
  function codewords(bytes, { data, ec, blocks }) {
    const capacity = data * blocks;
    let bits = '0100' + bytes.length.toString(2).padStart(8, '0');
    for (const byte of bytes) bits += byte.toString(2).padStart(8, '0');
    bits += '0'.repeat(Math.min(4, capacity * 8 - bits.length));
    bits += '0'.repeat((8 - bits.length % 8) % 8);
    const words = bits.match(/.{8}/g).map((word) => parseInt(word, 2));
    for (let pad = 0xec; words.length < capacity; pad ^= 0xec ^ 0x11) words.push(pad);
    const parts = Array.from({ length: blocks }, (_, index) => words.slice(index * data, (index + 1) * data));
    const checks = parts.map((part) => errorCorrection(part, ec));
    const interleave = (lists) => lists[0].flatMap((_, index) => lists.map((list) => list[index]));
    return [...interleave(parts), ...interleave(checks)];
  }

  const MASKS = [
    (x, y) => (x + y) % 2 === 0,
    (x, y) => y % 2 === 0,
    (x) => x % 3 === 0,
    (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0,
    (x, y) => (x * y) % 2 + (x * y) % 3 === 0,
    (x, y) => ((x * y) % 2 + (x * y) % 3) % 2 === 0,
    (x, y) => ((x + y) % 2 + (x * y) % 3) % 2 === 0,
  ];

  function formatBits(mask) {
    const data = LEVEL_M << 3 | mask;
    let rest = data << 10;
    for (let bit = 14; bit >= 10; bit--) if (rest >> bit & 1) rest ^= 0x537 << (bit - 10);
    return (data << 10 | rest) ^ 0x5412;
  }

  // The patterns every code has. fixed: what data and mask leave alone.
  function emptyCode(version) {
    const size = 17 + 4 * version;
    const dark = Array.from({ length: size }, () => new Array(size).fill(false));
    const fixed = Array.from({ length: size }, () => new Array(size).fill(false));
    const set = (x, y, value) => {
      if (x < 0 || y < 0 || x >= size || y >= size) return;
      dark[y][x] = value;
      fixed[y][x] = true;
    };
    for (let index = 0; index < size; index++) {
      set(index, 6, index % 2 === 0);
      set(6, index, index % 2 === 0);
    }
    for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
      for (let dy = -4; dy <= 4; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          const ring = Math.max(Math.abs(dx), Math.abs(dy));
          set(cx + dx, cy + dy, ring !== 2 && ring !== 4);
        }
      }
    }
    const { align } = VERSIONS[version - 1];
    if (align) {
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) set(align + dx, align + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }
    return { size, dark, fixed, set };
  }

  function drawFormat({ size, set }, mask) {
    const bits = formatBits(mask);
    const bit = (index) => (bits >> index & 1) === 1;
    for (let index = 0; index <= 5; index++) set(8, index, bit(index));
    set(8, 7, bit(6));
    set(8, 8, bit(7));
    set(7, 8, bit(8));
    for (let index = 9; index < 15; index++) set(14 - index, 8, bit(index));
    for (let index = 0; index < 8; index++) set(size - 1 - index, 8, bit(index));
    for (let index = 8; index < 15; index++) set(8, size - 15 + index, bit(index));
    set(8, size - 8, true);
  }

  // Two columns at a time from the right, up and down, past the timing column.
  function drawData({ size, dark, fixed }, words) {
    let index = 0;
    let up = true;
    for (let right = size - 1; right > 0; right -= 2) {
      if (right === 6) right = 5;
      for (let step = 0; step < size; step++) {
        const y = up ? size - 1 - step : step;
        for (const x of [right, right - 1]) {
          if (fixed[y][x]) continue;
          dark[y][x] = ((words[index >> 3] ?? 0) >> (7 - index % 8) & 1) === 1;
          index++;
        }
      }
      up = !up;
    }
  }

  // How hard a code is to read: the mask with the lowest sum is used.
  function penalty(dark) {
    const size = dark.length;
    let sum = 0;
    const lines = [...dark, ...dark.map((_, x) => dark.map((row) => row[x]))];
    for (const line of lines) {
      const text = line.map((value) => (value ? '1' : '0')).join('');
      for (const run of text.match(/0{5,}|1{5,}/g) || []) sum += run.length - 2;
      for (let at = 0; at + 11 <= size; at++) {
        const part = text.slice(at, at + 11);
        if (part === '10111010000' || part === '00001011101') sum += 40;
      }
    }
    let count = 0;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (dark[y][x]) count++;
        if (x && y && dark[y][x] === dark[y][x - 1] && dark[y][x] === dark[y - 1][x] && dark[y][x] === dark[y - 1][x - 1]) sum += 3;
      }
    }
    return sum + Math.floor(Math.abs(count * 20 - size * size * 10) / (size * size)) * 10;
  }

  // The code of a text as rows of true (dark) and false. mask: for the tests.
  function encode(text, { mask: wanted = null } = {}) {
    const bytes = [...new TextEncoder().encode(String(text))];
    const version = 1 + VERSIONS.findIndex(({ data, blocks }) => bytes.length <= data * blocks - 2);
    if (version === 0) throw new RangeError('The text is too long for a QR code');
    const words = codewords(bytes, VERSIONS[version - 1]);
    let best = null;
    for (let mask = 0; mask < MASKS.length; mask++) {
      if (wanted !== null && wanted !== mask) continue;
      const code = emptyCode(version);
      drawFormat(code, mask);
      drawData(code, words);
      for (let y = 0; y < code.size; y++) {
        for (let x = 0; x < code.size; x++) if (!code.fixed[y][x] && MASKS[mask](x, y)) code.dark[y][x] = !code.dark[y][x];
      }
      const score = penalty(code.dark);
      if (!best || score < best.score) best = { score, dark: code.dark };
    }
    return best.dark;
  }

  // An SVG picture, with the light edge of 4 that readers need.
  function toSvg(text) {
    const rows = encode(text);
    const size = rows.length + 8;
    const path = rows.map((row, y) => row.map((dark, x) => (dark ? `M${x + 4} ${y + 4}h1v1h-1z` : '')).join('')).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${size}v${size}H0z"/><path fill="#140a22" d="${path}"/></svg>`;
  }

  return Object.freeze({ encode, toSvg });
});
