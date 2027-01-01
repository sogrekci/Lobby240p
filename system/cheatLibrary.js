'use strict';

// A game's cheats (1.2), from the user's own files or the installed ones
// (cheatInstaller.js), which stay in their ZIPs and are read out one by one.
// A game without cheats in the user's folder has the installed ones.
//
// The user's own: the setting cheats.folder names a folder
// of RetroArch's .cht files (a folder per system, as libretro names them) and
// FBNeo's .ini files (one per arcade game). This module finds them, and the
// file that belongs to a game. Read only: nothing here writes.
//
// The folder may be RetroArch's cheats folder itself, one system's folder in
// it, or a folder that holds either. Below it only folders are entered whose
// name speaks of cheats: a home folder chosen by mistake must not make macOS
// ask about Documents.
//
// Codes differ between regions and revisions, so a file is used by itself
// only when it has the game's name: the file's own, or the one the game is
// recognised by. Other versions of the same title are offered to choose from.

const fs = require('fs');
const path = require('path');
const { parseCht, parseIni, takesCheats } = require('./cheatFiles');
const { listZip, readZipMember } = require('./zipReader');
const { looseTitle, LIST_NUMBER, isNotDownloaded } = require('./gameRecognition');
const { getSystemDefinition } = require('./js/systemDefinitions');
const { parseRomName } = require('./js/romNames');

const SETTING_KEY = 'cheats.folder';
const MAX_FILE_BYTES = 8 * 1024 * 1024; // the largest known file has 3 MB
const MAX_VERSIONS = 60;
const MAX_INCLUDED_FILES = 8;
const MAX_LIST_BYTES = 32 * 1024 * 1024; // a ZIP's list of files: 28,800 take 4 MB
const MAX_DEPTH = 2;
const MAX_ENTERED_FOLDERS = 50; // in one folder
const ENTERED_FOLDERS = /cheat|fbneo|libretro|^cht$/i;

// A system's first id → the folders its cheats are in, by libretro's names.
// Game Boy and Game Boy Color share a core, and many sets mix their games.
const GAME_BOY = 'Nintendo - Game Boy';
const GAME_BOY_COLOR = 'Nintendo - Game Boy Color';
const SYSTEM_FOLDERS = Object.freeze({
  nes: ['Nintendo - Nintendo Entertainment System'],
  fds: ['Nintendo - Family Computer Disk System'],
  snes: ['Nintendo - Super Nintendo Entertainment System'],
  gb: [GAME_BOY, GAME_BOY_COLOR],
  gbc: [GAME_BOY_COLOR, GAME_BOY],
  gba: ['Nintendo - Game Boy Advance'],
  n64: ['Nintendo - Nintendo 64'],
  nds: ['Nintendo - Nintendo DS'],
  megadrive: ['Sega - Mega Drive - Genesis'],
  gamegear: ['Sega - Game Gear'],
  segasaturn: ['Sega - Saturn'],
  ps1: ['Sony - PlayStation'],
  psp: ['Sony - PlayStation Portable'],
});
// The ids the theme has a name and a logo for.
const LABEL_IDS = Object.freeze({ ps1: 'psx', segasaturn: 'saturn' });
const KNOWN_FOLDERS = new Set(Object.values(SYSTEM_FOLDERS).flat());

// What stands after a file's name when a game has several files.
const DEVICE = /\s*\((game genie|action replay[^()]*|pro action replay|gameshark[^()]*|game buster|code ?breaker|xploder|gold finger|rumbles|diff)\)\s*$/i;
const DISC = /\s*\((?:disc|disk|cd) [^()]*\)/gi;

// libretro writes _ for the characters some file systems refuse.
const nameKey = (name) => name.normalize('NFC').toLowerCase().replace(/[&*/:`<>?\\|"]/g, '_').replace(/\s+/g, ' ').trim();

function systemKey(systemId) {
  if (systemId === 'gbc') return 'gbc';
  return getSystemDefinition(systemId)?.aliases[0] || null;
}

const isArcade = (systemId) => getSystemDefinition(systemId)?.core === 'arcade';

const INI_NAME = /^[a-z0-9_]{1,40}\.ini$/i;

// What the downloaded ZIPs hold, as findSources() says it of a folder; a file
// is { zip, member } instead of a path. libretro's has the system folders at
// its top, FBNeo's a folder cheats/ in one of its own. Throws ZipError.
function zipSources({ console: consoleZip = null, arcade: arcadeZip = null }) {
  const systems = new Map();
  let arcade = null;
  for (const member of consoleZip ? listZip(consoleZip, { maxDirectoryBytes: MAX_LIST_BYTES }) : []) {
    const [folder, name, ...deeper] = member.name.split('/');
    if (deeper.length || !name || !KNOWN_FOLDERS.has(folder)) continue;
    if (!systems.has(folder)) systems.set(folder, { files: new Map(), groups: null });
    systems.get(folder).files.set(name, { zip: consoleZip, member });
  }
  for (const member of arcadeZip ? listZip(arcadeZip, { maxDirectoryBytes: MAX_LIST_BYTES }) : []) {
    if (!INI_NAME.test(member.baseName) || !/^[^/]+\/cheats\/[^/]+$/.test(member.name)) continue;
    arcade ||= { files: new Map() };
    arcade.files.set(member.baseName.slice(0, -4).toLowerCase(), { zip: arcadeZip, member });
  }
  return { systems, arcade };
}

// A file of a ZIP; null when it is too large or damaged.
function readZipText({ zip, member }) {
  try {
    return readZipMember(zip, member, { maxBytes: MAX_FILE_BYTES }).toString('utf8');
  } catch (error) {
    return null;
  }
}

class CheatFolderError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

// readSetting(): the chosen folder or ''. isOwnData(realPath): from
// libraryFolders.js. recognize(file): the game's known name, or null.
// installedFiles(): the paths of the installed ZIPs, { console, arcade }.
function createCheatLibrary({ readSetting, isOwnData, recognize = async () => null, installedFiles = () => ({}) }) {
  let installed = null; // { key, sources }: of the ZIPs looked at last
  let found = null; // { configured, sources }: of the folder looked at last
  const indexes = new Map(); // folder → { time, groups }

  // The real path of a folder that may be used. Throws CheatFolderError:
  // missing, refused or unreadable, as libraryFolders.js names them.
  async function openFolder(configured) {
    let real;
    try {
      real = await fs.promises.realpath(configured);
      if (!(await fs.promises.stat(real)).isDirectory()) throw new CheatFolderError('missing');
    } catch (error) {
      if (error instanceof CheatFolderError) throw error;
      throw new CheatFolderError(error.code === 'EACCES' || error.code === 'EPERM' ? 'unreadable' : 'missing');
    }
    if (isOwnData(real)) throw new CheatFolderError('refused');
    return real;
  }

  // Where the cheat files are: { systems: Map libretro's folder name → path,
  // arcade: { files: Map name → path } or null }.
  async function findSources(root) {
    const systems = new Map();
    let arcade = null;
    async function look(dir, depth) {
      const name = path.basename(dir);
      if (KNOWN_FOLDERS.has(name)) {
        if (!systems.has(name)) systems.set(name, dir);
        return;
      }
      let entries;
      try {
        entries = await fs.promises.readdir(dir, { withFileTypes: true });
      } catch (error) {
        if (depth === 0) throw new CheatFolderError(error.code === 'ENOENT' ? 'missing' : 'unreadable');
        return;
      }
      // Dirent says "link" for a link, so none is followed.
      const ini = entries.filter((entry) => entry.isFile() && INI_NAME.test(entry.name));
      if (ini.length > (arcade?.files.size || 0)) {
        arcade = { files: new Map(ini.map((entry) => [entry.name.slice(0, -4).toLowerCase(), path.join(dir, entry.name)])) };
      }
      const folders = entries.filter((entry) => entry.isDirectory());
      for (const { name: known } of folders.filter((entry) => KNOWN_FOLDERS.has(entry.name))) {
        if (!systems.has(known)) systems.set(known, path.join(dir, known));
      }
      if (depth >= MAX_DEPTH) return;
      const entered = folders.filter((entry) => !entry.name.startsWith('.') && !KNOWN_FOLDERS.has(entry.name) && ENTERED_FOLDERS.test(entry.name));
      for (const entry of entered.slice(0, MAX_ENTERED_FOLDERS)) await look(path.join(dir, entry.name), depth + 1);
    }
    await look(root, 0);
    return { systems, arcade };
  }

  async function currentSources() {
    const configured = readSetting();
    if (!configured) return null;
    if (found?.configured !== configured) {
      indexes.clear();
      found = null;
      const sources = await findSources(await openFolder(configured));
      found = { configured, sources };
    }
    return found.sources;
  }

  // The installed ZIPs, listed again when one was replaced; null for none.
  function installedSources() {
    const files = installedFiles();
    const key = JSON.stringify(Object.entries(files).filter(([, file]) => file).map(([name, file]) => {
      const { size, mtimeMs } = fs.statSync(file);
      return [name, size, mtimeMs];
    }));
    if (key === '[]') return null;
    if (installed?.key !== key) installed = { key, sources: zipSources(files) };
    return installed.sources;
  }

  // The .cht files of a folder by game: Map name key → { name, files:
  // [{ file, device }] }. Read again when the folder changed. dir: its path,
  // or one of zipSources().
  async function indexFolder(dir) {
    if (typeof dir !== 'string') {
      dir.groups ||= groupFiles([...dir.files.keys()].filter((name) => /^[^.].*\.cht$/i.test(name)).sort(), (name) => dir.files.get(name));
      return dir.groups;
    }
    const time = (await fs.promises.stat(dir)).mtimeMs;
    const kept = indexes.get(dir);
    if (kept?.time === time) return kept.groups;
    const names = (await fs.promises.readdir(dir, { withFileTypes: true }))
      .filter((entry) => entry.isFile() && !entry.name.startsWith('.') && /\.cht$/i.test(entry.name))
      .map((entry) => entry.name).sort();
    const groups = groupFiles(names, (name) => path.join(dir, name));
    indexes.set(dir, { time, groups });
    return groups;
  }

  function groupFiles(names, fileOf) {
    const groups = new Map();
    for (const file of names) {
      const full = file.slice(0, -4);
      const device = DEVICE.exec(full);
      const name = (device ? full.slice(0, device.index) : full).trim();
      const key = nameKey(name);
      if (!groups.has(key)) {
        const { title, key: titleKey } = parseRomName(name);
        groups.set(key, { name, title: titleKey, loose: looseTitle(title), files: [] });
      }
      groups.get(key).files.push({ file: fileOf(file), device: device ? device[1] : null });
    }
    return groups;
  }

  async function groupsOf(sources, systemId) {
    const all = new Map();
    for (const name of SYSTEM_FOLDERS[systemKey(systemId)] || []) {
      const dir = sources.systems.get(name);
      if (!dir) continue;
      for (const [key, group] of await indexFolder(dir)) if (!all.has(key)) all.set(key, group);
    }
    return all;
  }

  // A file's text; null when it is too large, a link or cannot be read, or
  // when opening it would download it from a cloud folder (`away` counts it).
  async function readText(file, away) {
    if (typeof file !== 'string') return readZipText(file);
    try {
      const stats = await fs.promises.lstat(file);
      if (!stats.isFile() || stats.size > MAX_FILE_BYTES) return null;
      if (isNotDownloaded(stats)) {
        away.count++;
        return null;
      }
      return await fs.promises.readFile(file, 'utf8');
    } catch (error) {
      return null;
    }
  }

  // The cheats of one version, its files one after the other.
  async function readGroup(group, systemId, away) {
    const lists = [];
    const skipped = { placeholder: 0, memory: 0, unknown: 0 };
    for (const { file, device } of group.files) {
      const text = await readText(file, away);
      if (text === null) continue;
      const parsed = parseCht(text, systemId);
      for (const key of Object.keys(skipped)) skipped[key] += parsed.skipped[key];
      if (parsed.items.length) lists.push({ device, items: parsed.items });
    }
    const items = lists.flatMap(({ device, items: own }) => (
      lists.length > 1 && device && !own[0].heading ? [{ heading: device }, ...own] : own));
    return { name: group.name, items, skipped, count: items.filter((item) => !item.heading).length };
  }

  // The groups of the same title: as written, else loosely, else without a
  // list number. The first that finds any decides.
  function sameTitle(groups, name) {
    const { title, key } = parseRomName(name.replace(/_/g, ' '));
    const all = [...groups.values()];
    const exact = key ? all.filter((group) => group.title === key) : [];
    const loose = looseTitle(title);
    const near = loose ? all.filter((group) => group.loose === loose) : [];
    if (exact.length || near.length) return [...new Set([...exact, ...near])];
    const unnumbered = looseTitle(title.replace(LIST_NUMBER, ''));
    return unnumbered && unnumbered !== loose ? all.filter((group) => group.loose === unnumbered) : [];
  }

  const nothing = (extra = {}) => ({ match: null, version: null, versions: [], items: [], skipped: null, files: [], notDownloaded: 0, ...extra });

  async function consoleCheats(sources, file, version) {
    const groups = await groupsOf(sources, file.systemId);
    if (!groups.size) return nothing();
    const name = path.parse(file.filePath).name;
    const byName = (text) => groups.get(nameKey(text)) || groups.get(nameKey(text.replace(DISC, '')));
    let own = byName(name);
    let match = own ? 'name' : null;
    let known = null;
    if (!own) {
      known = await recognize(file);
      own = known ? byName(known) : null;
      if (own) match = 'recognized';
    }
    const away = { count: 0 };
    const candidates = new Set(own ? [own] : []);
    for (const text of known ? [name, known] : [name]) for (const group of sameTitle(groups, text)) candidates.add(group);
    const chosen = version ? groups.get(nameKey(version)) : null;
    if (chosen) candidates.add(chosen);
    const read = new Map();
    for (const group of [...candidates].slice(0, MAX_VERSIONS)) {
      const result = await readGroup(group, file.systemId, away);
      if (result.count) read.set(group, result);
    }
    const used = (chosen && read.get(chosen)) || read.get(own) || null;
    if (used && used === read.get(chosen) && chosen !== own) match = 'chosen';
    return nothing({
      match: used ? match : null,
      version: used?.name || null,
      versions: [...read.values()].map(({ name: text, count }) => ({ name: text, count })).sort((a, b) => a.name.localeCompare(b.name)),
      items: used?.items || [],
      skipped: used?.skipped || null,
      notDownloaded: away.count,
    });
  }

  // The core reads an arcade game's file itself, with the files it takes in:
  // `files` are their texts, the game's own first.
  async function arcadeCheats(sources, file) {
    const known = sources.arcade;
    const rom = path.parse(file.filePath).name.toLowerCase();
    if (!known?.files.has(rom)) return nothing();
    const away = { count: 0 };
    const files = [];
    const items = [];
    const wanted = [rom];
    for (let i = 0; i < wanted.length && i < MAX_INCLUDED_FILES; i++) {
      if (!known.files.has(wanted[i])) continue;
      const text = await readText(known.files.get(wanted[i]), away);
      if (text === null) continue;
      const parsed = parseIni(text);
      files.push({ name: `${wanted[i]}.ini`, text });
      items.push(...parsed.items);
      for (const name of parsed.includes) if (!wanted.includes(name)) wanted.push(name);
    }
    if (!items.some((item) => !item.heading)) return nothing({ notDownloaded: away.count });
    return nothing({ match: 'name', version: rom, items, files, notDownloaded: away.count });
  }

  // One game's cheats. file: { rawPath, systemId, filePath, stats }; version:
  // the name of a version the user chose. Resolves to { match, version,
  // versions, items, skipped, files, notDownloaded }: match is name,
  // recognized, chosen or null (none by itself; versions may offer some).
  async function cheatsFor(file, { version = null } = {}) {
    if (!takesCheats(file.systemId)) return nothing();
    const from = async (sources) => {
      if (!sources) return nothing();
      return isArcade(file.systemId) ? arcadeCheats(sources, file) : consoleCheats(sources, file, version);
    };
    const own = await ownCheats(from);
    if (own.items.length || own.versions.length) return own;
    try {
      return { ...await from(installedSources()), notDownloaded: own.notDownloaded };
    } catch (error) {
      console.error('The installed cheats could not be read:', error);
      return own;
    }
  }

  async function ownCheats(from) {
    try {
      return await from(await currentSources());
    } catch (error) {
      found = null; // a drive taken out: looked for again at the next game
      if (error instanceof CheatFolderError || error.code === 'ENOENT' || error.code === 'EACCES' || error.code === 'EPERM') return nothing();
      throw error;
    }
  }

  // How many of the games have cheats, for LIBRARY HEALTH: by the names of the
  // cheat files alone, so one without a usable code counts too (reading them
  // all takes many seconds). files: as for cheatsFor, with `known`, the name
  // the game is recognised by, or null. Resolves to { available, folderMissing,
  // games, withCheats, withVersions }: games are those of systems that take
  // cheats, withVersions those where the user has to choose a version.
  async function count(files) {
    const result = { available: false, folderMissing: false, games: 0, withCheats: 0, withVersions: 0 };
    const all = [];
    try {
      all.push(await currentSources());
    } catch (error) {
      found = null;
      result.folderMissing = true;
    }
    try {
      all.push(installedSources());
    } catch (error) {
      console.error('The installed cheats could not be read:', error);
    }
    const lookups = all.filter(Boolean).map((sources) => ({ sources, bySystem: new Map() }));
    result.available = lookups.length > 0;
    for (const file of files) {
      if (!takesCheats(file.systemId)) continue;
      result.games++;
      for (const lookup of lookups) {
        const kind = await cheatsByName(lookup, file);
        if (!kind) continue;
        result[kind]++;
        break; // the user's folder goes first, as in cheatsFor()
      }
    }
    return result;
  }

  // withCheats, withVersions or null: what consoleCheats() and arcadeCheats()
  // would find, without opening a file.
  async function cheatsByName({ sources, bySystem }, file) {
    const name = path.parse(file.filePath).name;
    if (isArcade(file.systemId)) return sources.arcade?.files.has(name.toLowerCase()) ? 'withCheats' : null;
    if (!bySystem.has(file.systemId)) {
      let groups = new Map();
      try {
        groups = await groupsOf(sources, file.systemId);
      } catch (error) {
        // This system's folder may not be read; the others are counted.
      }
      const list = [...groups.values()];
      bySystem.set(file.systemId, {
        groups,
        titles: new Set(list.map((group) => group.title).filter(Boolean)),
        loose: new Set(list.map((group) => group.loose).filter(Boolean)),
      });
    }
    const { groups, titles, loose } = bySystem.get(file.systemId);
    if (!groups.size) return null;
    const texts = file.known ? [name, file.known] : [name];
    if (texts.some((text) => groups.has(nameKey(text)) || groups.has(nameKey(text.replace(DISC, ''))))) return 'withCheats';
    return texts.some((text) => {
      const { title, key } = parseRomName(text.replace(/_/g, ' '));
      return titles.has(key) || loose.has(looseTitle(title)) || loose.has(looseTitle(title.replace(LIST_NUMBER, '')));
    }) ? 'withVersions' : null;
  }

  // What a folder holds: { systems: [{ id, files }], arcade }; files and
  // arcade count games, a game with several files once.
  async function describe(sources) {
    const systems = [];
    for (const [id, [name]] of Object.entries(SYSTEM_FOLDERS)) {
      const dir = sources.systems.get(name);
      if (!dir) continue;
      try {
        const files = (await indexFolder(dir)).size;
        if (files) systems.push({ id: LABEL_IDS[id] || id, files });
      } catch (error) {
        // This one may not be read; the others are named.
      }
    }
    return { systems, arcade: sources.arcade?.files.size || 0 };
  }

  // For the folder browser: what Lobby240p would find in a folder.
  async function look(dir) {
    try {
      return await describe(await findSources(await openFolder(dir)));
    } catch (error) {
      return { systems: [], arcade: 0 };
    }
  }

  // The chosen folder's state for SETTINGS, looked at again: null, or
  // { configured, available, error, systems, arcade }.
  async function report() {
    found = null;
    const configured = readSetting();
    if (!configured) return null;
    try {
      return { configured, available: true, error: null, ...(await describe(await currentSources())) };
    } catch (error) {
      return { configured, available: false, error: error instanceof CheatFolderError ? error.code : 'unreadable', systems: [], arcade: 0 };
    }
  }

  // What is in the installed ZIPs: { systems, arcade }, or null.
  async function reportInstalled() {
    try {
      const sources = installedSources();
      return sources && await describe(sources);
    } catch (error) {
      console.error('The installed cheats could not be read:', error);
      return { systems: [], arcade: 0 };
    }
  }

  return Object.freeze({ cheatsFor, count, look, report, reportInstalled });
}

module.exports = { createCheatLibrary, zipSources, SETTING_KEY };
