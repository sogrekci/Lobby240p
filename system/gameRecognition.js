'use strict';

// Which game a library file is (1.2): its No-Intro name, genre and number of
// players, from system/data/games/<system>.json. In this order:
//   name    the file's name is a known game's (the file is not opened);
//   crc     a CRC stored in its zip, or of the file itself, is a known dump's;
//   title   only the title is known, as written or but for its punctuation,
//           spaces and a list number: a genre its versions agree on, no name.
// Files are only read. The CRCs found are kept in
// runtime/recognition/<system>.json, so a file is opened once as long as its
// size and time stay the same; the results are not kept, so new game data
// needs no new reading.

const fs = require('fs');
const path = require('path');
const { crc32 } = require('./zipWriter');
const { listZip, readZipMember } = require('./zipReader');
const { parseRomName } = require('./js/romNames');
const { getSystemDefinition } = require('./js/systemDefinitions');

const CACHE_VERSION = 1;
const MAX_CACHED_FILES = 50000; // per system; a fuller cache starts again
const MAX_FILE_BYTES = 64 * 1024 * 1024; // the largest N64 cartridge
const MAX_ZIP_MEMBERS = 16;
// Files below this can have no blocks of their own on some file systems.
const MIN_BYTES_WITH_BLOCKS = 4096;
// Known by name only: 7-Zip cannot be read with Node's own modules, and the
// data has no CRCs of compressed discs (one of an .iso would read it all).
const NAME_ONLY = new Set(['.7z', '.iso', '.cso', '.pbp', '.chd', '.cue', '.ccd', '.m3u']);

const NES_HEADER = Buffer.from('NES\x1a', 'latin1');
const FDS_HEADER = Buffer.from('FDS\x1a', 'latin1');
// A header that copiers and emulators put before the game, not part of the
// dump: [extension, its length, whether the file has one].
const HEADERS = Object.freeze([
  ['.nes', 16, (data) => data.subarray(0, 4).equals(NES_HEADER)],
  ['.fds', 16, (data) => data.subarray(0, 4).equals(FDS_HEADER)],
  ['.sfc', 512, (data) => data.length % 1024 === 512],
  ['.smc', 512, (data) => data.length % 1024 === 512],
]);

const crcText = (value) => (value >>> 0).toString(16).toUpperCase().padStart(8, '0');
const nameKey = (name) => name.normalize('NFC').toLowerCase();

// A title without what sources write differently: case, accents, punctuation,
// spaces and the articles ("Legend of Foo, The" is "the_legend_of_foo"). Null
// when too little is left to tell games apart.
const SKIPPED_WORDS = new Set(['the', 'a', 'an', 'and']);
function looseTitle(title) {
  const words = title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/['’`´]/g, '').split(/[^a-z0-9]+/);
  const key = words.filter((word) => !SKIPPED_WORDS.has(word)).join('');
  return key.length >= 3 ? key : null;
}

// The number of a numbered set before a title: "0001 - Game", "12. Game",
// "001 Game". A number that may be the title's ("1942 Joint Strike") stays.
const LIST_NUMBER = /^(?:\d{1,5}\s*[-.)]\s*|0\d{1,4}\s+)(?=.*[a-z])/i;

const nextTurn = () => new Promise((resolve) => { setImmediate(resolve); });

// A cloud folder's file that is not on this computer: it has a size but takes
// no place. Opening it would download it.
function isNotDownloaded(stats) {
  return stats.blocks === 0 && stats.size > MIN_BYTES_WITH_BLOCKS;
}

function mayHaveHeader(name, size) {
  const extension = path.extname(name).toLowerCase();
  return HEADERS.some(([known, length]) => known === extension && size > length
    && (length !== 512 || size % 1024 === 512));
}

function headerlessCrc(name, data) {
  const extension = path.extname(name).toLowerCase();
  const header = HEADERS.find(([known, length, has]) => known === extension && data.length > length && has(data));
  return header ? crcText(crc32(data.subarray(header[1]))) : null;
}

// The CRCs a file can be known by. Throws when it cannot be read.
async function readCrcs(filePath, stats) {
  const extension = path.extname(filePath).toLowerCase();
  if (NAME_ONLY.has(extension)) return [];
  if (extension === '.zip') {
    const members = listZip(filePath).filter((member) => !member.directory).slice(0, MAX_ZIP_MEMBERS);
    const crcs = members.map((member) => crcText(member.crc32));
    for (const member of members) {
      if (!mayHaveHeader(member.baseName, member.size)) continue;
      try {
        const crc = headerlessCrc(member.baseName, readZipMember(filePath, member, { maxBytes: MAX_FILE_BYTES }));
        if (crc) crcs.push(crc);
      } catch (error) {
        // Encrypted, damaged or too large: the stored CRC is all there is.
      }
    }
    return crcs;
  }
  if (stats.size > MAX_FILE_BYTES) return [];
  const data = await fs.promises.readFile(filePath);
  return [crcText(crc32(data)), headerlessCrc(filePath, data)].filter(Boolean);
}

function createGameRecognition({ dataDir, dataStore }) {
  const loaded = new Map(); // data file name → its lookups
  let queue = Promise.resolve();
  let writeFailed = false;

  // The games of a system, or null when there is no data for it.
  function gameData(systemId) {
    const file = getSystemDefinition(systemId)?.aliases[0];
    if (!file) return null;
    if (loaded.has(file)) return loaded.get(file);
    let data = null;
    try {
      data = indexGames(JSON.parse(fs.readFileSync(path.join(dataDir, `${file}.json`), 'utf8')));
    } catch (error) {
      if (error.code !== 'ENOENT') console.error(`Game data of ${file} could not be read:`, error.message);
    }
    loaded.set(file, data);
    return data;
  }

  function indexGames(doc) {
    const byName = new Map();
    const byCrc = new Map();
    const byTitle = new Map(); // title → genre, or null when versions differ
    const byLooseTitle = new Map();
    const addTitle = (titles, title, genre) => titles.set(title, titles.has(title) && titles.get(title) !== genre ? null : genre);
    for (const [name, genreIndex, players, ...crcs] of doc.games) {
      const game = { name, genre: doc.genres[genreIndex] || null, players: players || null };
      if (!byName.has(nameKey(name))) byName.set(nameKey(name), game);
      for (const crc of crcs) if (!byCrc.has(crc)) byCrc.set(crc, game);
      if (!game.genre) continue;
      const { title, key } = parseRomName(name);
      addTitle(byTitle, key, game.genre);
      const loose = looseTitle(title);
      if (loose) addTitle(byLooseTitle, loose, game.genre);
    }
    return { byName, byCrc, byTitle, byLooseTitle };
  }

  // The genre of a file's title: as written, then loosely, then without a
  // list number. The first that is known decides, also when its versions
  // differ (null).
  function genreByTitle(data, name) {
    const { title, key } = parseRomName(name.replace(/_/g, ' '));
    if (data.byTitle.has(key)) return data.byTitle.get(key);
    for (const text of [title, title.replace(LIST_NUMBER, '')]) {
      const loose = looseTitle(text);
      if (data.byLooseTitle.has(loose)) return data.byLooseTitle.get(loose);
    }
    return null;
  }

  const cacheFile = (systemId) => `recognition/${systemId}.json`;

  // raw path → [size, time, CRC …]
  function readCache(systemId) {
    try {
      const doc = JSON.parse(dataStore.readText('runtime', cacheFile(systemId)) || 'null');
      if (doc?.version === CACHE_VERSION && doc.files && typeof doc.files === 'object') {
        return new Map(Object.entries(doc.files).filter(([, entry]) => Array.isArray(entry)));
      }
    } catch (error) {
      // Damaged or not readable: the files are read again.
    }
    return new Map();
  }

  function writeCache(systemId, files) {
    try {
      dataStore.writeText('runtime', cacheFile(systemId), JSON.stringify({ version: CACHE_VERSION, files: Object.fromEntries(files) }));
      writeFailed = false;
    } catch (error) {
      // Only the next start is slower.
      if (!writeFailed) console.error('The recognised games could not be kept:', error.message);
      writeFailed = true;
    }
  }

  async function recognizeNow(files, isStopped) {
    const games = [];
    const caches = new Map(); // system → { files, changed }
    let notDownloaded = 0;
    let withData = 0;
    for (const file of files) {
      if (isStopped()) break;
      const data = file && gameData(file.systemId);
      if (!data) {
        games.push(null);
        continue;
      }
      withData++;
      const name = path.parse(file.filePath).name;
      let game = data.byName.get(nameKey(name));
      let by = 'name';
      if (!game) {
        by = 'crc';
        if (!caches.has(file.systemId)) caches.set(file.systemId, { files: readCache(file.systemId), changed: false });
        const cache = caches.get(file.systemId);
        const time = Math.round(file.stats.mtimeMs);
        const kept = cache.files.get(file.rawPath);
        let crcs = [];
        if (kept && kept[0] === file.stats.size && kept[1] === time) {
          crcs = kept.slice(2);
        } else if (isNotDownloaded(file.stats)) {
          notDownloaded++;
        } else if (!NAME_ONLY.has(path.extname(file.filePath).toLowerCase())) {
          try {
            crcs = await readCrcs(file.filePath, file.stats);
            if (cache.files.size >= MAX_CACHED_FILES) cache.files.clear();
            cache.files.set(file.rawPath, [file.stats.size, time, ...crcs]);
            cache.changed = true;
          } catch (error) {
            // Not a zip, damaged or not readable: known by its title at most.
          }
          // Other requests are answered between two files.
          await nextTurn();
        }
        game = crcs.map((crc) => data.byCrc.get(crc)).find(Boolean);
      }
      const genre = game?.genre || genreByTitle(data, name);
      if (game) games.push({ by, name: game.name, genre, players: game.players });
      else games.push(genre ? { by: 'title', name: null, genre, players: null } : null);
    }
    for (const [systemId, cache] of caches) if (cache.changed) writeCache(systemId, cache.files);
    return { games, notDownloaded, withData };
  }

  // files: [{ rawPath, systemId, filePath, stats } or null]. Resolves to
  // { games, notDownloaded, withData }: games has { by, name, genre, players }
  // or null for each file, in order; withData counts the files of systems
  // that have game data. One call at a time, so that a disk is not read
  // from two places; isStopped ends one nobody waits for (what it read is
  // kept). waits: false is for the one game that is being started: a list of
  // large files before it takes many seconds. (The list may then write the
  // kept CRCs without this game's: it is read once more.)
  function recognize(files, { isStopped = () => false, waits = true } = {}) {
    if (!waits) return recognizeNow(files, isStopped);
    const result = queue.then(() => recognizeNow(files, isStopped));
    queue = result.catch(() => {});
    return result;
  }

  return Object.freeze({ recognize });
}

module.exports = { createGameRecognition, isNotDownloaded, looseTitle, LIST_NUMBER, NAME_ONLY, MAX_FILE_BYTES };
