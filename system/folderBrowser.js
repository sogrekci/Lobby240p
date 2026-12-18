'use strict';

// The folder browser of SETTINGS → LIBRARY FOLDERS (1.1): the places to
// start from (the home folder and the drives) and the folders inside a
// folder, with what Lobby240p would find there. Folder names only: no
// files, no hidden folders. Read only, and only when SETTINGS asks.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { SYSTEM_DEFINITIONS } = require('./js/systemDefinitions');

const THEME_LOGOS = path.join(__dirname, 'themes', 'default', 'systems_data', 'logo');
const MAX_FOLDERS = 2000;
const MAX_COUNTED_FILES = 100000;
// Folders Windows keeps for itself on every drive.
const WINDOWS_SYSTEM_FOLDERS = new Set(['system volume information', '$recycle.bin', '$windows.~bt', '$windows.~ws']);

// A system for a folder named another way (No-Intro, Redump and the like:
// "Nintendo - Super Nintendo Entertainment System"). The more particular
// names come first.
const NAME_PATTERNS = [
  [/famicom disk|\bfds\b/i, 'fds'],
  [/super nintendo|super famicom|\bsnes\b|\bsfc\b/i, 'snes'],
  [/game ?boy advance|\bgba\b/i, 'gba'],
  [/game ?boy colou?r|\bgbc\b/i, 'gbc'],
  [/game ?boy|\bgb\b/i, 'gb'],
  [/nintendo 64|\bn64\b/i, 'n64'],
  [/nintendo 3ds|\b3ds\b/i, '3ds'],
  [/nintendo ds|\bnds\b/i, 'nds'],
  [/virtual ?boy/i, 'virtualboy'],
  [/nintendo entertainment system|famicom|\bnes\b/i, 'nes'],
  [/32x/i, 'sega32x'],
  [/mega[- ]?cd|sega ?cd/i, 'segacd'],
  [/mega ?drive|genesis/i, 'megadrive'],
  [/master ?system|mark iii/i, 'mastersystem'],
  [/game ?gear/i, 'gamegear'],
  [/saturn/i, 'saturn'],
  [/playstation portable|\bpsp\b/i, 'psp'],
  [/playstation(?! ?[2-5])|\bps1\b|\bpsx\b|\bps\b/i, 'psx'],
  [/pc engine|turbografx|\bpce\b/i, 'pcengine'],
  [/pc-?fx/i, 'pcfx'],
  [/neo ?geo pocket|\bngp\b/i, 'ngp'],
  [/wonderswan colou?r/i, 'wonderswancolor'],
  [/wonderswan/i, 'wonderswan'],
  [/atari\W*2600|\ba2600\b/i, 'atari2600'],
  [/atari\W*5200|\ba5200\b/i, 'atari5200'],
  [/atari\W*7800|\ba7800\b/i, 'atari7800'],
  [/jaguar/i, 'atarijaguar'],
  [/lynx/i, 'atarilynx'],
  [/coleco/i, 'colecovision'],
  [/commodore\W*64|\bc64\b/i, 'c64'],
  [/amiga/i, 'amiga'],
  [/\b3do\b/i, '3do'],
  [/\bmame\b/i, 'mame'],
  [/arcade|fbneo|final burn/i, 'arcade'],
];

function suggestSystem(name) {
  const lower = String(name).toLowerCase();
  if (Object.hasOwn(SYSTEM_DEFINITIONS, lower) && SYSTEM_DEFINITIONS[lower].core) return lower;
  return NAME_PATTERNS.find(([pattern]) => pattern.test(name))?.[1] || null;
}

// The systems to choose from for a folder: one id per system Lobby240p can
// play, the one the theme has a logo for (psx rather than ps1), and the
// Game Boy Color beside the Game Boy.
function systemChoices() {
  const seen = new Set();
  const ids = [];
  for (const definition of Object.values(SYSTEM_DEFINITIONS)) {
    if (!definition.core || seen.has(definition.aliases)) continue;
    seen.add(definition.aliases);
    const withLogo = definition.aliases.filter((id) => fs.existsSync(path.join(THEME_LOGOS, `${id}.svg`)));
    ids.push(...(definition.aliases.includes('gbc') ? withLogo : [withLogo[0] || definition.aliases[0]]));
  }
  return ids;
}

class FolderBrowserError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function isFullPath(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 1024 &&
    !/[\0-\x1f]/.test(value) && path.isAbsolute(value);
}

function isDirectory(dir) {
  try {
    return fs.statSync(dir).isDirectory();
  } catch (error) {
    return false;
  }
}

function hiddenName(name) {
  return name.startsWith('.') || name.startsWith('$') || WINDOWS_SYSTEM_FOLDERS.has(name.toLowerCase());
}

// The folders in dir (links to folders included: ~/Dropbox is one), sorted.
// Throws FolderBrowserError not-found or not-allowed.
function readFolders(dir) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'EACCES' || error.code === 'EPERM') {
      throw new FolderBrowserError('not-allowed', 'This folder may not be read');
    }
    throw new FolderBrowserError('not-found', 'Folder not found');
  }
  const folders = [];
  let files = 0;
  for (const entry of entries) {
    if (hiddenName(entry.name)) continue;
    if (entry.isDirectory() || (entry.isSymbolicLink() && isDirectory(path.join(dir, entry.name)))) {
      folders.push(entry.name);
    } else if (entry.isFile() && files < MAX_COUNTED_FILES) {
      files += 1;
    }
  }
  folders.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  return { folders: folders.slice(0, MAX_FOLDERS), more: Math.max(0, folders.length - MAX_FOLDERS), files };
}

// macOS's own volumes: never a place to browse from.
const MACOS_SYSTEM_VOLUMES = Object.freeze(['Recovery', 'Preboot', 'VM', 'Update', 'xarts', 'iSCPreboot', 'Hardware']);

// isOwnData(realPath), containsOwnFolder(realPath): from libraryFolders.js.
function createFolderBrowser({ isOwnData, containsOwnFolder, platform = process.platform, home = os.homedir() }) {
  // Where browsing starts: the home folder and the drives.
  function places() {
    const list = [{ label: 'HOME', path: home }];
    const add = (label, dir) => {
      if (isDirectory(dir) && !list.some((place) => place.path === dir)) list.push({ label, path: dir });
    };
    const children = (parent) => {
      try {
        return fs.readdirSync(parent, { withFileTypes: true })
          .filter((entry) => entry.isDirectory() && !hiddenName(entry.name))
          .map((entry) => entry.name)
          .sort();
      } catch (error) {
        return [];
      }
    };
    if (platform === 'win32') {
      for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') add(`${letter}:`, `${letter}:\\`);
    } else if (platform === 'darwin') {
      // The start disk is a link in /Volumes; the others are folders, but
      // for macOS's own volumes (Recovery, shown while it is mounted).
      for (const name of children('/Volumes')) {
        if (!MACOS_SYSTEM_VOLUMES.includes(name)) add(name.toUpperCase(), path.join('/Volumes', name));
      }
    } else {
      const user = path.basename(home);
      for (const parent of [path.join('/media', user), path.join('/run/media', user), '/mnt']) {
        for (const name of children(parent)) add(name.toUpperCase(), path.join(parent, name));
      }
    }
    return list;
  }

  // What Lobby240p would find in a folder: roms/ and bios/, the system
  // folders by their ids, the files directly in it, and whether it is
  // Lobby240p's own (own: never usable; contains: not as a system folder).
  function about(dir, listing) {
    const has = (name) => listing.folders.some((folder) => folder.toLowerCase() === name);
    const romsName = listing.folders.find((folder) => folder.toLowerCase() === 'roms');
    let systemFolders = listing.folders;
    if (romsName) {
      try {
        systemFolders = readFolders(path.join(dir, romsName)).folders;
      } catch (error) {
        systemFolders = [];
      }
    }
    let real = dir;
    try {
      real = fs.realpathSync.native(dir);
    } catch (error) {
      // The listing worked, so the folder is there; keep its path.
    }
    return {
      roms: !!romsName,
      bios: has('bios'),
      systems: systemFolders.filter((name) => Object.hasOwn(SYSTEM_DEFINITIONS, name)),
      files: listing.files,
      lobby240p: isOwnData(real) ? 'own' : containsOwnFolder(real) ? 'contains' : null,
      suggested: suggestSystem(path.basename(dir)),
    };
  }

  // { path, parent, place, folders, more, about } for a full path.
  function browse(dir) {
    if (!isFullPath(dir)) throw new FolderBrowserError('invalid', 'Expected a full path');
    const normal = path.resolve(dir);
    const listing = readFolders(normal);
    const place = places().find((entry) => entry.path === normal) || null;
    const parent = path.dirname(normal);
    return {
      path: normal,
      parent: place || parent === normal ? null : parent,
      place: place?.label || null,
      folders: listing.folders,
      more: listing.more,
      about: about(normal, listing),
    };
  }

  return { places, browse, systemChoices };
}

module.exports = { createFolderBrowser, FolderBrowserError, suggestSystem };
