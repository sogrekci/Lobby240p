'use strict';

// Pairing (1.3, LAN access; docs/security.md): how a device on the home
// network becomes one that may play here. The owner asks for a code, which is
// shown on the server's own screen; the device sends it once and gets a
// random token in a cookie. settings/devices.json keeps only the token's hash,
// so the file lets nobody in.

const crypto = require('node:crypto');

const DEVICES_FILE = 'devices.json';
const DEVICES_VERSION = 1;
const COOKIE_NAME = 'lobby240p_device';
// Browsers keep a cookie for at most 400 days.
const COOKIE_SECONDS = 400 * 24 * 60 * 60;
const CODE_DIGITS = 6;
const CODE_MS = 5 * 60 * 1000;
// Wrong codes, from all devices together, before the code is given up: a
// guess has a chance of 5 in 1,000,000 for every code the owner asks for.
const MAX_TRIES = 5;
const MAX_DEVICES = 20;
const MAX_NAME_LENGTH = 40;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/; // 32 bytes as base64url
const ID_PATTERN = /^[0-9a-f]{16}$/;
const HASH_PATTERN = /^[0-9a-f]{64}$/;

class PairingError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'PairingError';
    this.code = code;
    this.details = details;
  }
}

const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');

// Without control characters and the marks that turn text around.
function cleanName(value) {
  if (typeof value !== 'string') return '';
  const plain = value.normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim();
  return [...plain].slice(0, MAX_NAME_LENGTH).join('').trim();
}

// What a device is called when it gives no name. An iPad says it is a Mac.
function nameFromUserAgent(userAgent) {
  const text = String(userAgent || '');
  const find = (pairs) => pairs.find(([pattern]) => pattern.test(text))?.[1];
  const kind = find([[/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Android/, 'Android'], [/Macintosh/, 'Mac or iPad'], [/Windows/, 'Windows'], [/Linux|CrOS/, 'Linux']]);
  const browser = find([[/Edg/, 'Edge'], [/Firefox|FxiOS/, 'Firefox'], [/Chrome|CriOS/, 'Chrome'], [/Safari/, 'Safari']]);
  return [kind, browser].filter(Boolean).join(', ') || 'A device';
}

function normalizeDevices(doc) {
  if (!doc || typeof doc !== 'object' || doc.version !== DEVICES_VERSION || !Array.isArray(doc.devices)) return null;
  const devices = [];
  for (const device of doc.devices) {
    if (!device || !ID_PATTERN.test(device.id) || !HASH_PATTERN.test(device.tokenHash)) continue;
    devices.push({
      id: device.id,
      name: cleanName(device.name) || 'A device',
      pairedAt: Number.isSafeInteger(device.pairedAt) ? device.pairedAt : 0,
      tokenHash: device.tokenHash,
    });
  }
  return devices;
}

function createPairing({ dataStore, now = Date.now }) {
  let devices = null; // null: not read yet
  let readError = null;
  let current = null; // { code, expiresAt, triesLeft }

  // A file that cannot be used lets no device in and is not overwritten.
  function read() {
    devices = [];
    readError = null;
    try {
      const text = dataStore.readText('settings', DEVICES_FILE);
      if (text === null) return;
      const found = normalizeDevices(JSON.parse(text));
      if (!found) throw new Error('unsupported format');
      devices = found;
    } catch (error) {
      readError = 'The list of devices cannot be read';
    }
  }

  function known() {
    if (devices === null) read();
    return devices;
  }

  // The list counts only once it is on disk.
  function write(next) {
    dataStore.writeText('settings', DEVICES_FILE, `${JSON.stringify({ version: DEVICES_VERSION, devices: next }, null, 2)}\n`);
    devices = next;
  }

  function refuseDamaged() {
    if (readError) throw new PairingError('damaged', 'settings/devices.json cannot be read; fix or remove it first');
  }

  function shownCode() {
    if (current && now() >= current.expiresAt) current = null;
    return current;
  }

  // For the owner: a new code; the one before it is no longer good.
  function start() {
    read();
    refuseDamaged();
    if (known().length >= MAX_DEVICES) throw new PairingError('full', `There are ${MAX_DEVICES} devices already; remove one first`);
    current = {
      code: String(crypto.randomInt(10 ** CODE_DIGITS)).padStart(CODE_DIGITS, '0'),
      expiresAt: now() + CODE_MS,
      triesLeft: MAX_TRIES,
    };
    return status();
  }

  function stop() {
    current = null;
  }

  // For the owner: never with a token or its hash. Reads the file again, so a
  // change made by hand counts from here on.
  function status() {
    read();
    const code = shownCode();
    return {
      devices: devices.map(({ id, name, pairedAt }) => ({ id, name, pairedAt })),
      readError,
      pairing: code && { ...code },
    };
  }

  // A device sends the code. Returns { device, token }; the token is told only
  // here. Nothing waits in between, so a code works for one device.
  function pair(code, { name = '', userAgent = '' } = {}) {
    const shown = shownCode();
    if (!shown) throw new PairingError('no-code', 'No code is shown on the computer now');
    const sent = typeof code === 'string' ? code.replace(/[\s-]/g, '') : '';
    if (!crypto.timingSafeEqual(Buffer.from(sha256(sent)), Buffer.from(sha256(shown.code)))) {
      shown.triesLeft--;
      if (shown.triesLeft <= 0) current = null;
      throw new PairingError('wrong-code', 'This is not the code on the screen', { triesLeft: Math.max(0, shown.triesLeft) });
    }
    known();
    refuseDamaged();
    const token = crypto.randomBytes(32).toString('base64url');
    const device = {
      id: crypto.randomBytes(8).toString('hex'),
      name: cleanName(name) || cleanName(nameFromUserAgent(userAgent)),
      pairedAt: now(),
      tokenHash: sha256(token),
    };
    write([...devices, device]);
    current = null;
    return { device: { id: device.id, name: device.name, pairedAt: device.pairedAt }, token };
  }

  // The device whose cookie a request carries, or null.
  function deviceOf(cookieHeader) {
    for (const part of String(cookieHeader || '').split(';')) {
      const at = part.indexOf('=');
      if (at < 0 || part.slice(0, at).trim() !== COOKIE_NAME) continue;
      const token = part.slice(at + 1).trim();
      if (!TOKEN_PATTERN.test(token)) continue;
      const hash = sha256(token);
      const device = known().find((candidate) => candidate.tokenHash === hash);
      if (device) return { id: device.id, name: device.name, pairedAt: device.pairedAt };
    }
    return null;
  }

  // Its next request is a stranger's. False when there is no such device.
  function remove(id) {
    read();
    refuseDamaged();
    if (!devices.some((device) => device.id === id)) return false;
    write(devices.filter((device) => device.id !== id));
    return true;
  }

  return Object.freeze({ start, stop, status, pair, deviceOf, remove });
}

// Not Secure: LAN access is plain HTTP (docs/roadmap.md, 1.3a).
function deviceCookie(token) {
  return `${COOKIE_NAME}=${token}; Path=/; Max-Age=${COOKIE_SECONDS}; HttpOnly; SameSite=Strict`;
}

module.exports = {
  createPairing, deviceCookie, nameFromUserAgent, PairingError, COOKIE_NAME, DEVICES_FILE, CODE_MS, MAX_TRIES, MAX_DEVICES,
};
