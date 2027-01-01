'use strict';

// What the files of the user's own games hold (1.2), in
// settings/fingerprints.json, so that a game whose file was renamed or moved
// can be found again by its content:
//
//   { "version": 1, "games": { "[\"snes\",\"/games/roms/snes/Game.zip\"]":
//       { "print": "crc:3577AB04:524288", "size": 301222, "time": 1790000000000 } } }
//
// Only games with something to lose are in it: a save, a Favorite, a play
// history, a place in a collection or settings of their own. A game whose
// file is gone keeps its fingerprint; one with nothing left loses it. Library
// files are only read, and little of them:
//
//   crc:<CRC>:<bytes>   one file: the CRC its zip stores, or that of a file up
//                       to 64 MB. Zipping or unzipping a game keeps it.
//   set:<hash>          a zip of several files: their CRCs and sizes, whatever
//                       their names.
//   ends:<hash>:<bytes> a larger file, a disc image or a .7z: its first and
//                       last 64 KB.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { crc32 } = require('./zipWriter');
const { listZip } = require('./zipReader');
const { isNotDownloaded, NAME_ONLY, MAX_FILE_BYTES } = require('./gameRecognition');
const { createGameKey } = require('./js/libraryState');

const FILE = 'fingerprints.json';
const VERSION = 1;
const MAX_GAMES = 20000; // about 3 MB
const END_BYTES = 64 * 1024;
const PRINT = /^(?:crc:[0-9A-F]{8}:\d{1,16}|set:[0-9a-f]{32}|ends:[0-9a-f]{32}:\d{1,16})$/;
const WAIT_MS = 5000;

const nextTurn = () => new Promise((resolve) => { setImmediate(resolve); });
const shortHash = (...parts) => {
  const hash = crypto.createHash('sha256');
  for (const part of parts) hash.update(part);
  return hash.digest('hex').slice(0, 32);
};
const crcPrint = (crc, size) => `crc:${(crc >>> 0).toString(16).toUpperCase().padStart(8, '0')}:${size}`;

async function endsPrint(filePath, size) {
  const handle = await fs.promises.open(filePath, 'r');
  try {
    const read = async (position, length) => {
      const { buffer, bytesRead } = await handle.read(Buffer.alloc(length), 0, length, position);
      if (bytesRead !== length) throw new Error('The file changed while it was read');
      return buffer;
    };
    const length = Math.min(END_BYTES, size);
    return `ends:${shortHash(await read(0, length), await read(size - length, length))}:${size}`;
  } finally {
    await handle.close();
  }
}

// The fingerprint of a library file. Null for an empty file and for one a
// cloud folder has not downloaded; throws when the file cannot be read.
async function fingerprint(filePath, stats) {
  if (stats.size === 0 || isNotDownloaded(stats)) return null;
  const extension = path.extname(filePath).toLowerCase();
  if (extension === '.zip') {
    let members = [];
    try {
      members = listZip(filePath).filter((member) => !member.directory && member.size > 0);
    } catch (error) {
      // Not a zip inside, or damaged: known by its bytes.
    }
    if (members.length === 1) return crcPrint(members[0].crc32, members[0].size);
    if (members.length > 1) return `set:${shortHash(members.map((member) => crcPrint(member.crc32, member.size)).sort().join('\n'))}`;
  }
  if (extension === '.zip' || NAME_ONLY.has(extension) || stats.size > MAX_FILE_BYTES) return endsPrint(filePath, stats.size);
  const data = await fs.promises.readFile(filePath);
  return crcPrint(crc32(data), data.length);
}

// The stored document's games as a Map, or null when it is not one.
function parseDocument(text) {
  if (text === null) return new Map();
  let doc;
  try {
    doc = JSON.parse(text);
  } catch (error) {
    return null;
  }
  if (doc?.version !== VERSION || !doc.games || typeof doc.games !== 'object' || Array.isArray(doc.games)) return null;
  return new Map(Object.entries(doc.games).filter(([, entry]) => (
    typeof entry?.print === 'string' && PRINT.test(entry.print) && Number.isSafeInteger(entry.size) && Number.isSafeInteger(entry.time))));
}

// listGames() gives { games: [[systemId, romPath], …], complete }: the games
// with something to lose; complete is false when a file that names some could
// not be read, and then no fingerprint is dropped. findFile(romPath) gives
// { filePath, stats }, or null for a file that is not there.
function createGameFingerprints({ dataStore, listGames, createFileFinder, waitMs = WAIT_MS }) {
  let running = Promise.resolve();
  let timer = null;
  let wantsAll = false;
  let reported = '';

  function report(message) {
    if (message && message !== reported) console.error(message);
    reported = message;
  }

  // The fingerprints kept: a Map from the library key. Empty when the file
  // cannot be used (it is then left alone).
  function read() {
    try {
      return parseDocument(dataStore.readText('settings', FILE)) || new Map();
    } catch (error) {
      return new Map();
    }
  }

  async function updateNow(all) {
    const text = dataStore.readText('settings', FILE);
    const kept = parseDocument(text);
    if (!kept) {
      report(`settings/${FILE} is damaged or of an unknown version; it is not changed.`);
      return;
    }
    const { games, complete } = listGames();
    const findFile = createFileFinder();
    const result = new Map();
    for (const [systemId, romPath] of games) {
      const key = createGameKey(systemId, romPath);
      if (!key || result.has(key) || result.size >= MAX_GAMES) continue;
      const entry = kept.get(key);
      if (entry) result.set(key, entry);
      if (entry && !all) continue;
      const found = findFile(romPath);
      if (!found) continue;
      const { size } = found.stats;
      const time = Math.round(found.stats.mtimeMs);
      if (entry && entry.size === size && entry.time === time) continue;
      try {
        const print = await fingerprint(found.filePath, found.stats);
        if (print) result.set(key, { print, size, time });
      } catch (error) {
        // Not readable now: the next start looks again.
      }
      await nextTurn();
    }
    if (!complete) for (const [key, entry] of kept) if (!result.has(key)) result.set(key, entry);
    const next = `${JSON.stringify({ version: VERSION, games: Object.fromEntries([...result].sort(([a], [b]) => (a < b ? -1 : 1))) }, null, 1)}\n`;
    if (next !== text && (text !== null || result.size > 0)) dataStore.writeText('settings', FILE, next);
    report('');
  }

  // Looks at the games not known yet; with `all` also whether the file of a
  // known one is another one now. Never rejects.
  function update({ all = false } = {}) {
    running = running.then(() => updateNow(all)).catch((error) => {
      report(`The fingerprints of your games could not be kept: ${error.message}`);
    });
    return running;
  }

  // After a change, once for all that come shortly after one another.
  function schedule({ all = false } = {}) {
    wantsAll ||= all;
    if (timer) return;
    timer = setTimeout(() => {
      const everything = wantsAll;
      timer = null;
      wantsAll = false;
      update({ all: everything });
    }, waitMs);
    timer.unref();
  }

  return Object.freeze({ read, update, schedule });
}

module.exports = { FINGERPRINTS_FILE: FILE, createGameFingerprints, fingerprint };
