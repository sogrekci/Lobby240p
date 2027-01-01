'use strict';

// The user's own games whose file is gone, and the library files each may be
// now (1.2): renamed, or moved to another folder of the same system. Nothing
// is changed here; the user decides about each game. A game's matches are, the
// first kind that has any:
//
//   content  files with the fingerprint kept for it (gameFingerprints.js);
//   name     files of the same name, in another folder or with another
//            extension;
//   title    files of the same title, written another way or another version.
//
// An arcade game is known to its core by the name of its zip, so only a file
// of the same name is a match.

const path = require('path');
const { fingerprint } = require('./gameFingerprints');
const { looseTitle, NAME_ONLY, MAX_FILE_BYTES, LIST_NUMBER } = require('./gameRecognition');
const { createGameKey } = require('./js/libraryState');
const { parseRomName } = require('./js/romNames');
const { getSystemDefinition } = require('./js/systemDefinitions');

const MAX_KEPT_PRINTS = 50000; // in memory; fuller, they start again
const ARCADE_CORES = new Set(['arcade', 'mame2003']);

const nextTurn = () => new Promise((resolve) => { setImmediate(resolve); });
const fileName = (romPath) => path.posix.parse(romPath).name;
const nameKey = (romPath) => fileName(romPath).normalize('NFC').toLowerCase();

function titleKey(romPath) {
  const { title, key } = parseRomName(fileName(romPath).replace(/_/g, ' '));
  // A title of another script has no loose form.
  return looseTitle(title.replace(LIST_NUMBER, '')) || looseTitle(title) || key.normalize('NFC');
}

// key → the files that have it. An empty title is none.
function groupBy(files, keyOf) {
  const groups = new Map();
  for (const file of files) {
    const key = keyOf(file.romPath);
    if (!key) continue;
    if (groups.has(key)) groups.get(key).push(file);
    else groups.set(key, [file]);
  }
  return groups;
}

// The ids of one system's folders, as one string; an unknown system is its own.
function systemGroup(systemId) {
  return getSystemDefinition(systemId)?.aliases.join() || systemId;
}

// Whether a file of this size can have the fingerprint, so that others are
// not opened.
function canHavePrint(print, romPath, size) {
  const [kind, , bytes] = print.split(':');
  const extension = path.extname(romPath).toLowerCase();
  if (kind === 'set') return extension === '.zip';
  if (kind === 'ends') return size === Number(bytes);
  return extension === '.zip' || (size === Number(bytes) && size <= MAX_FILE_BYTES && !NAME_ONLY.has(extension));
}

// listGames()          { games: [[systemId, romPath, has], …], complete }: the
//                      games with something to lose; has is what (addHas).
// readPrints()         Map from the library key to { print }.
// createFileFinder()   romPath → { filePath, stats } or null.
// createLibraryView()  { systemIds, isAvailable(romPath), files(systemId) }:
//                      isAvailable is false for a file whose folder cannot be
//                      looked at now; files gives the ROM paths of a system.
function createLostGames({ listGames, readPrints, createFileFinder, createLibraryView }) {
  const keptPrints = new Map(); // ROM path → { size, time, print }
  let queue = Promise.resolve();

  async function printOf(romPath, found) {
    const { size } = found.stats;
    const time = Math.round(found.stats.mtimeMs);
    const kept = keptPrints.get(romPath);
    if (kept && kept.size === size && kept.time === time) return kept.print;
    const print = await fingerprint(found.filePath, found.stats);
    if (print) {
      if (keptPrints.size >= MAX_KEPT_PRINTS) keptPrints.clear();
      keptPrints.set(romPath, { size, time, print });
    }
    // Other requests are answered between two files.
    await nextTurn();
    return print;
  }

  function addHas(total, has = {}) {
    for (const [what, value] of Object.entries(has)) {
      total[what] = typeof value === 'number' ? (total[what] || 0) + value : total[what] || value;
    }
  }

  async function findNow(isStopped) {
    const { games, complete } = listGames();
    const findFile = createFileFinder();
    const library = createLibraryView();
    const own = new Map(); // key → { systemId, romPath, has }
    for (const [systemId, romPath, has] of games) {
      const key = createGameKey(systemId, romPath);
      if (!key) continue;
      if (!own.has(key)) own.set(key, { systemId, romPath, has: {} });
      addHas(own.get(key).has, has);
    }

    const prints = readPrints();
    const groups = new Map(); // system group → its lost games
    let notConnected = 0;
    for (const [key, game] of own) {
      if (findFile(game.romPath)) continue;
      if (!library.isAvailable(game.romPath)) {
        notConnected++;
        continue;
      }
      const group = systemGroup(game.systemId);
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push({ ...game, print: prints.get(key)?.print || null });
    }

    let notDownloaded = 0;
    const lost = [];
    for (const [group, members] of groups) {
      const files = library.systemIds.filter((id) => systemGroup(id) === group)
        .flatMap((systemId) => library.files(systemId).map((romPath) => ({ systemId, romPath })));
      const isArcade = ARCADE_CORES.has(getSystemDefinition(members[0].systemId)?.core);
      const candidates = isArcade
        ? files.filter((file) => members.some((game) => nameKey(game.romPath) === nameKey(file.romPath)))
        : files;

      const wanted = [...new Set(members.map((game) => game.print).filter(Boolean))];
      const byPrint = new Map();
      for (const file of wanted.length ? candidates : []) {
        if (isStopped()) return null;
        const found = findFile(file.romPath);
        if (!found || !wanted.some((print) => canHavePrint(print, file.romPath, found.stats.size))) continue;
        try {
          const print = await printOf(file.romPath, found);
          if (!print) notDownloaded++;
          else if (byPrint.has(print)) byPrint.get(print).push(file);
          else byPrint.set(print, [file]);
        } catch (error) {
          // Not readable now: its name may still match.
        }
      }

      const byName = groupBy(candidates, nameKey);
      const byTitle = isArcade ? new Map() : groupBy(candidates, titleKey);
      for (const { print, ...game } of members) {
        const name = nameKey(game.romPath);
        const sameContent = (byPrint.get(print) || []).filter((file) => !isArcade || nameKey(file.romPath) === name);
        const [match, files] = [
          ['content', sameContent],
          ['name', byName.get(name) || []],
          ['title', byTitle.get(titleKey(game.romPath)) || []],
        ].find(([, found]) => found.length) || [null, []];
        lost.push({
          ...game,
          known: !!print,
          match,
          // has: what the file's own game has already, to be joined with.
          files: files.map((file) => ({ ...file, has: own.get(createGameKey(file.systemId, file.romPath))?.has || null })),
        });
      }
    }
    lost.sort((a, b) => (a.systemId < b.systemId ? -1 : a.systemId > b.systemId ? 1 : a.romPath < b.romPath ? -1 : 1));
    return { games: lost, notConnected, notDownloaded, complete };
  }

  // { games, notConnected, notDownloaded, complete }, or null when isStopped
  // ended it. games: [{ systemId, romPath, has, known, match, files:
  // [{ systemId, romPath, has }] }]; known says whether a fingerprint was kept;
  // match is content, name, title or null; notConnected counts the games whose
  // folder cannot be looked at now; notDownloaded the files left closed
  // because a cloud folder has not downloaded them; complete is false when a
  // file that names own games could not be read. One call at a time.
  function find({ isStopped = () => false } = {}) {
    const result = queue.then(() => (isStopped() ? null : findNow(isStopped)));
    queue = result.catch(() => {});
    return result;
  }

  return Object.freeze({ find });
}

module.exports = { createLostGames };
