'use strict';

// The folder browser of SETTINGS → LIBRARY FOLDERS (1.1): the places to
// start from (the home folder and the drives) and the folders inside a
// folder, with what Lobby240p would find there. Folder names only: no
// files, no hidden folders. Read only, and only when that section is open.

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

function hiddenName(name) {
  return name.startsWith('.') || name.startsWith('$') || WINDOWS_SYSTEM_FOLDERS.has(name.toLowerCase());
}

// A network drive that is gone can take Windows half a minute to say so.
// Such a question holds one of Node's four file threads, so only a few are
// asked at a time (saves and games need the rest), one fewer about links, so
// that folders can still be opened meanwhile; and the server waits for none
// of them. LATE: no answer in time. A question whose turn comes when nobody
// waits for it any more is not asked.
const LATE = Symbol('late');
const MAX_QUESTIONS = 3;
const MAX_CHECKS = 2;
const PLACE_TIMEOUT_MS = 1500;
const FOLDER_TIMEOUT_MS = 5000;

// ask(key, question, ms, { check }) resolves the answer, or LATE when it takes
// longer than ms. `check`: about a link.
function createAsking() {
  let questions = 0;
  let checks = 0;
  const queue = [];
  const asked = new Map(); // key → question; the same is not asked twice at once

  function askNext() {
    while (questions < MAX_QUESTIONS) {
      const index = queue.findIndex((item) => !item.check || checks < MAX_CHECKS);
      if (index < 0) return;
      const [item] = queue.splice(index, 1);
      if (Date.now() >= item.until) {
        asked.delete(item.key);
        item.resolve(LATE);
        continue;
      }
      questions += 1;
      if (item.check) checks += 1;
      Promise.resolve().then(item.question).then(item.resolve, item.reject).finally(() => {
        questions -= 1;
        if (item.check) checks -= 1;
        asked.delete(item.key);
        askNext();
      });
    }
  }

  return function ask(key, question, ms, { check = false } = {}) {
    let item = asked.get(key);
    if (item) {
      item.until = Math.max(item.until, Date.now() + ms);
    } else {
      item = { key, question, check, until: Date.now() + ms };
      item.answer = new Promise((resolve, reject) => Object.assign(item, { resolve, reject }));
      item.answer.catch(() => {}); // for those who still wait
      asked.set(key, item);
      queue.push(item);
      askNext();
    }
    let timer;
    return Promise.race([
      item.answer,
      new Promise((resolve) => { timer = setTimeout(() => resolve(LATE), ms); }),
    ]).finally(() => clearTimeout(timer));
  };
}

// Whether dir is a folder. No answer in time counts as no.
async function isDirectorySoon(dir, { ask, stat = fs.promises.stat, timeoutMs = PLACE_TIMEOUT_MS, left = () => Infinity, check = false }) {
  try {
    const stats = await ask(`stat ${dir}`, () => stat(dir), Math.min(timeoutMs, left()), { check });
    return stats !== LATE && stats.isDirectory();
  } catch (error) {
    return false;
  }
}

const noAnswer = () => new FolderBrowserError('no-answer', 'The folder did not answer in time');

// The folders in dir (links to folders included: ~/Dropbox is one), sorted.
// left(): how many ms the request has left. Rejects with FolderBrowserError
// not-found, not-allowed or no-answer.
async function readFolders(dir, { ask, readdir = fs.promises.readdir, stat, timeoutMs, left }) {
  let entries;
  try {
    entries = await ask(`readdir ${dir}`, () => readdir(dir, { withFileTypes: true }), left());
  } catch (error) {
    if (error.code === 'EACCES' || error.code === 'EPERM') {
      throw new FolderBrowserError('not-allowed', 'This folder may not be read');
    }
    throw new FolderBrowserError('not-found', 'Folder not found');
  }
  if (entries === LATE) throw noAnswer();
  const shown = entries.filter((entry) => !hiddenName(entry.name));
  const isFolder = await Promise.all(shown.map((entry) => entry.isDirectory() ||
    (entry.isSymbolicLink() && isDirectorySoon(path.join(dir, entry.name), { ask, stat, timeoutMs, left, check: true }))));
  const folders = shown.filter((entry, index) => isFolder[index]).map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  const files = Math.min(MAX_COUNTED_FILES, shown.filter((entry) => entry.isFile()).length);
  return { folders: folders.slice(0, MAX_FOLDERS), more: Math.max(0, folders.length - MAX_FOLDERS), files };
}

// macOS's own volumes: never a place to browse from.
const MACOS_SYSTEM_VOLUMES = Object.freeze(['Recovery', 'Preboot', 'VM', 'Update', 'xarts', 'iSCPreboot', 'Hardware']);

// isOwnData(realPath), containsOwnFolder(realPath): from libraryFolders.js.
function createFolderBrowser({ isOwnData, containsOwnFolder, platform = process.platform, home = os.homedir(), readdir, stat, lstat = fs.promises.lstat, realpath = fs.promises.realpath, timeoutMs, folderTimeoutMs = FOLDER_TIMEOUT_MS }) {
  const ask = createAsking();

  // Where browsing starts: the home folder, the start disk and the drives.
  // These folders hold the drives' own ones (on Windows they are letters).
  const driveParents = platform === 'darwin' ? ['/Volumes'] : platform === 'win32' ? [] :
    [path.join('/media', path.basename(home)), path.join('/run/media', path.basename(home)), '/mnt'];
  const isDriveName = (name) => !hiddenName(name) && !(platform === 'darwin' && MACOS_SYSTEM_VOLUMES.includes(name));

  // The label of a place to start from, null for any other folder, by its
  // path alone: no other folder is asked (a share mounted there may be gone).
  function placeLabel(dir) {
    if (dir === home) return 'HOME';
    if (platform === 'win32') return /^[A-Z]:\\$/i.test(dir) ? dir.slice(0, 2).toUpperCase() : null;
    if (dir === '/') return 'START DISK';
    const name = path.basename(dir);
    return driveParents.includes(path.dirname(dir)) && isDriveName(name) ? name.toUpperCase() : null;
  }

  // The folders of a drive parent; none when it gives no answer in time (a
  // share mounted on /mnt itself).
  async function drivesIn(parent) {
    try {
      const entries = await ask(`readdir ${parent}`, () => (readdir || fs.promises.readdir)(parent, { withFileTypes: true }), timeoutMs ?? PLACE_TIMEOUT_MS);
      if (entries === LATE) return [];
      // macOS's start disk is a link in /Volumes: it is START DISK already.
      return entries.filter((entry) => entry.isDirectory() && isDriveName(entry.name))
        .map((entry) => path.join(parent, entry.name)).sort();
    } catch (error) {
      return [];
    }
  }

  async function places() {
    const drives = platform === 'win32' ? [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((letter) => `${letter}:\\`)
      : ['/', ...(await Promise.all(driveParents.map(drivesIn))).flat()];
    const list = [home, ...drives.filter((dir) => dir !== home)];
    const there = await Promise.all(list.map((dir) => dir === home || isDirectorySoon(dir, { ask, stat, timeoutMs })));
    return list.filter((dir, index) => there[index]).map((dir) => ({ label: placeLabel(dir), path: dir }));
  }

  // What Lobby240p would find in a folder: roms/ and bios/, the system
  // folders by their ids, the files directly in it, and whether it is
  // Lobby240p's own (own: never usable; contains: not as a system folder).
  async function about(dir, listing, asking) {
    const has = (name) => listing.folders.some((folder) => folder.toLowerCase() === name);
    const romsName = listing.folders.find((folder) => folder.toLowerCase() === 'roms');
    let systemFolders = listing.folders;
    if (romsName) {
      try {
        systemFolders = (await readFolders(path.join(dir, romsName), asking)).folders;
      } catch (error) {
        if (error.code === 'no-answer') throw error;
        systemFolders = [];
      }
    }
    let real = dir;
    try {
      real = await ask(`realpath ${dir}`, () => realpath(dir), asking.left());
    } catch (error) {
      // The listing worked, so the folder is there; keep its path.
    }
    if (real === LATE) throw noAnswer();
    return {
      roms: !!romsName,
      bios: has('bios'),
      systems: systemFolders.filter((name) => Object.hasOwn(SYSTEM_DEFINITIONS, name)),
      files: listing.files,
      lobby240p: isOwnData(real) ? 'own' : containsOwnFolder(real) ? 'contains' : null,
      suggested: suggestSystem(path.basename(dir)),
    };
  }

  // { path, parent, place, folders, more, about } for a full path. All its
  // questions together have folderTimeoutMs.
  async function browse(dir) {
    if (!isFullPath(dir)) throw new FolderBrowserError('invalid', 'Expected a full path');
    const normal = path.resolve(dir);
    const end = Date.now() + folderTimeoutMs;
    const asking = { ask, readdir, stat, timeoutMs, left: () => Math.max(0, end - Date.now()) };
    const listing = await readFolders(normal, asking);
    let place = placeLabel(normal);
    // macOS's start disk is a link in /Volumes and no place of its own.
    if (place && driveParents.includes(path.dirname(normal)) && normal !== home) {
      const stats = await ask(`lstat ${normal}`, () => lstat(normal), asking.left()).catch(() => null);
      if (stats === LATE) throw noAnswer();
      if (stats?.isSymbolicLink()) place = null;
    }
    const parent = path.dirname(normal);
    return {
      path: normal,
      parent: place || parent === normal ? null : parent,
      place,
      folders: listing.folders,
      more: listing.more,
      about: await about(normal, listing, asking),
    };
  }

  return { places, browse, systemChoices };
}

module.exports = { createFolderBrowser, FolderBrowserError, suggestSystem };
