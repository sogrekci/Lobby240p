'use strict';

// Library folders outside games/ (1.1): the setting library.folder names a
// library folder for everything (global) or a folder for one system. Game
// paths keep their form, /games/roms/<system>/…; this module says which
// folder on disk such a path is in. Read only: nothing here writes.
//
// Where a system's games are, first found wins:
//   1. its own folder (`<system>.library.folder`), even when that folder is
//      not there: a chosen folder replaces games/roms/<system>/, and a stick
//      that is not plugged in must not show other games instead;
//   2. <library folder>/roms/<system>/, or <library folder>/<system>/ when
//      the library folder has no roms/ folder: then only a folder named
//      after a system Lobby240p knows counts (the home folder chosen as the
//      library folder must not make Documents a system);
//   3. games/roms/<system>/.
// BIOS folders: games/bios/, then <library folder>/bios/.
//
// A chosen folder is used by its real path (a link on the way to it, such as
// ~/Dropbox, is fine); below it the no-link rule holds as in games/. A folder
// inside Lobby240p's own folder is refused, except inside games/, and no
// system folder may be, be inside or contain Lobby240p's own folder: a
// library on a stick that also holds Lobby240p must not serve its settings
// or saves, also when Lobby240p's folder is the one named roms.

const fs = require('fs');
const path = require('path');
const { isPathContained } = require('./pathSafety');
const { SYSTEM_DEFINITIONS } = require('./js/systemDefinitions');
const { suggestSystem } = require('./folderBrowser');

const SETTING_KEY = 'library.folder';
const SAFE_SYSTEM_ID = /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/;

function realDirectory(folder) {
  try {
    const real = fs.realpathSync.native(folder);
    return fs.statSync(real).isDirectory() ? real : null;
  } catch (error) {
    return null;
  }
}

// Whether a folder's contents may be listed. A folder can be there and stay
// closed: macOS asks before an app reads a drive, and NO is the answer then.
function canList(dir) {
  try {
    const handle = fs.opendirSync(dir);
    try {
      handle.readSync();
    } finally {
      handle.closeSync();
    }
    return true;
  } catch (error) {
    return false;
  }
}

// Not there, or there behind a folder that may not be read.
function missingOrClosed(folder) {
  try {
    fs.statSync(folder);
  } catch (error) {
    if (error.code === 'EACCES' || error.code === 'EPERM') return 'unreadable';
  }
  return 'missing';
}

// A real directory directly inside parent (no link), or null.
function plainSubdirectory(parent, name) {
  const dir = path.join(parent, name);
  try {
    const stats = fs.lstatSync(dir);
    return stats.isDirectory() && !stats.isSymbolicLink() ? dir : null;
  } catch (error) {
    return null;
  }
}

function plainSubdirectories(parent) {
  try {
    return fs.readdirSync(parent, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.isSymbolicLink() && !entry.name.startsWith('.'))
      .map((entry) => entry.name);
  } catch (error) {
    return [];
  }
}

// gamesDir: games/; ownDirs: Lobby240p's own folders (code and data roots);
// readEntries(): the settings' analyzed entries; stamp(): changes when the
// settings file changes (its size and time), so a hand edit is picked up.
function createLibraryFolders({ gamesDir, ownDirs, readEntries, stamp = () => null }) {
  const realOf = (dir) => realDirectory(dir) || path.resolve(dir);
  const realGamesDir = realOf(gamesDir);
  const realOwnDirs = ownDirs.map(realOf);
  let cached = null;
  let cachedStamp;

  // Inside Lobby240p's own folders but not in games/: never library.
  function isOwnData(target) {
    if (isPathContained(realGamesDir, target)) return false;
    return realOwnDirs.some((own) => isPathContained(own, target));
  }
  function containsOwnFolder(dir) {
    return realOwnDirs.some((own) => isPathContained(dir, own));
  }

  // Lobby240p's own folder or data, or a folder that holds it: no system's
  // folder and no bios/. By its real path, so roms/ is also found in ROMS/.
  function isLobby240p(dir) {
    const real = realDirectory(dir) || dir;
    return isOwnData(real) || (containsOwnFolder(real) && !isPathContained(realGamesDir, real));
  }

  // { configured, dir, error }: error is missing (not there or not a
  // folder), refused (Lobby240p's own data) or unreadable (there, but it may
  // not be listed: never an empty library). A library folder may hold
  // Lobby240p beside its roms/ (a stick with both: its system folders are
  // checked one by one); a system folder may not.
  function resolveFolder(configured, kind) {
    const dir = realDirectory(configured);
    if (!dir) return { configured, dir: null, error: missingOrClosed(configured) };
    if (isOwnData(dir)) return { configured, dir, error: 'refused' };
    if (kind === 'system' && containsOwnFolder(dir) && !isPathContained(realGamesDir, dir)) {
      return { configured, dir, error: 'refused' };
    }
    if (!canList(dir)) return { configured, dir, error: 'unreadable' };
    return { configured, dir, error: null };
  }

  function load() {
    let entries = [];
    try {
      entries = readEntries() || [];
    } catch (error) {
      entries = [];
    }
    let library = null;
    const systems = new Map();
    for (const entry of entries) {
      if (entry.key !== SETTING_KEY) continue;
      const { scope, value } = entry;
      if (scope.level === 'global') library = value || null;
      else if (scope.level === 'system' && SAFE_SYSTEM_ID.test(scope.systemId)) {
        if (value) systems.set(scope.systemId, value);
        else systems.delete(scope.systemId);
      }
    }
    const result = { library: null, systems: new Map() };
    if (library) {
      const folder = resolveFolder(library, 'library');
      if (!folder.error) {
        // A folder named roms/ or bios/ that is Lobby240p's own is neither.
        // roms/ may hold Lobby240p beside the systems (roms/Lobby240p/): they
        // are checked one by one, as in the library folder itself.
        const roms = plainSubdirectory(folder.dir, 'roms');
        const bios = plainSubdirectory(folder.dir, 'bios');
        folder.romsDir = roms && !isOwnData(realDirectory(roms) || roms) ? roms : folder.dir;
        folder.biosDir = bios && !isLobby240p(bios) ? bios : null;
        if (!canList(folder.romsDir)) folder.error = 'unreadable';
        folder.own = new Map(); // systemId → whether its folder is Lobby240p's
      }
      result.library = folder;
    }
    for (const [systemId, configured] of systems) result.systems.set(systemId, resolveFolder(configured, 'system'));
    return result;
  }

  function current() {
    const now = stamp();
    if (!cached || now !== cachedStamp) {
      cached = load();
      cachedStamp = now;
    }
    return cached;
  }

  // The system folder in the library folder, or null.
  function libraryFolderFor(systemId) {
    const { library } = current();
    if (!library || library.error) return null;
    const dir = plainSubdirectory(library.romsDir, systemId);
    if (!dir) return null;
    // Asked for every file of a library: its real path is looked up once.
    if (!library.own.has(systemId)) library.own.set(systemId, isLobby240p(dir));
    if (library.own.get(systemId)) return null;
    // Without roms/ the library folder's own folders are systems only by a
    // known id (its bios/ is none).
    if (library.romsDir === library.dir && !Object.hasOwn(SYSTEM_DEFINITIONS, systemId)) return null;
    return dir;
  }

  // Where a system's games are: { dir, anchor, source, error }. dir is null
  // when the system's own folder is not there; anchor is where the no-link
  // check starts (the chosen folder, or null for games/).
  function systemFolder(systemId) {
    if (!SAFE_SYSTEM_ID.test(systemId)) return null;
    const own = current().systems.get(systemId);
    if (own) {
      return own.error
        ? { dir: null, anchor: null, source: 'system', error: own.error, configured: own.configured }
        : { dir: own.dir, anchor: own.dir, source: 'system', error: null, configured: own.configured };
    }
    const inLibrary = libraryFolderFor(systemId);
    if (inLibrary) return { dir: inLibrary, anchor: current().library.dir, source: 'library', error: null };
    return { dir: path.join(gamesDir, 'roms', systemId), anchor: null, source: 'games', error: null };
  }

  // Every system id a folder setting or the library folder adds, beside
  // those in games/roms/ (the caller lists those).
  function addedSystemIds() {
    const ids = new Set(current().systems.keys());
    const { library } = current();
    if (library && !library.error) {
      for (const name of plainSubdirectories(library.romsDir)) {
        if (SAFE_SYSTEM_ID.test(name) && libraryFolderFor(name)) ids.add(name);
      }
    }
    return [...ids];
  }

  // BIOS folders in order: { dir, anchor, label }.
  function biosFolders() {
    const folders = [{ dir: path.join(gamesDir, 'bios'), anchor: null, label: 'games/bios/' }];
    const { library } = current();
    if (library && !library.error && library.biosDir) {
      folders.push({ dir: library.biosDir, anchor: library.dir, label: '<library folder>/bios/' });
    }
    return folders;
  }

  // The state of every chosen folder, for SETTINGS and LIBRARY HEALTH.
  function report() {
    const { library, systems } = current();
    const describe = (folder) => ({ configured: folder.configured, available: !folder.error, error: folder.error });
    return {
      library: library ? {
        ...describe(library),
        hasRoms: !library.error && library.romsDir !== library.dir,
        hasBios: !!library.biosDir,
        systems: library.error ? [] : plainSubdirectories(library.romsDir).filter((name) => SAFE_SYSTEM_ID.test(name) && libraryFolderFor(name)).sort(),
        // Folders in roms/ named after no system Lobby240p knows (roms/gameboy
        // rather than roms/gb), with the system their name suggests.
        unknown: library.error || library.romsDir === library.dir ? [] : plainSubdirectories(library.romsDir)
          .filter((name) => !Object.hasOwn(SYSTEM_DEFINITIONS, name) && name.toLowerCase() !== 'bios' && !isLobby240p(path.join(library.romsDir, name)))
          .sort()
          .map((name) => ({ name, suggested: suggestSystem(name) })),
      } : null,
      systems: Object.fromEntries([...systems].map(([systemId, folder]) => [systemId, describe(folder)])),
    };
  }

  return {
    systemFolder,
    addedSystemIds,
    biosFolders,
    isOwnData,
    containsOwnFolder,
    report,
    reload: () => { cached = null; },
  };
}

module.exports = { createLibraryFolders, SETTING_KEY };
