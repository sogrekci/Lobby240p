'use strict';

// Save states and exported save files on disk, under saves/ (Phase 5b).
//
// One folder per game: saves/<system>/<ROM file name>--<8 hex>/, where the
// hex is the start of SHA-256(system + NUL + raw ROM path), so two games with
// the same file name never share a folder. A renamed or moved ROM starts a
// new folder; join() (1.2) brings the old one's saves into it.
//
//   index.json               system, ROM path, name, states[], savs[]
//                            (a state records the EmulatorJS version and
//                            core that made it, when the player knew them)
//                            joined[]: the games whose saves came here
//   states/<id>.state.gz     gzip-compressed EmulatorJS state
//   states/<id>.<png|jpg|webp> screenshot (optional)
//   sav/<id>.sav             exported save file (SRAM)
//   battery/<id>.<n>.sav     the game's own save, copied by itself (1.1): one
//                            copy per time the game was played, n counts its
//                            files; index.json has their EmulatorJS names
//
// Times are the server's clock. Manual states are rotated to `keep`
// (oldest removed); the autosave is a single slot with the id "autosave".
// Files are written before the index and removed after it, so the index
// never lists a missing file. Operations on one game are serialized.

const crypto = require('crypto');
const path = require('path');
const zlib = require('zlib');
const { promisify } = require('util');
const libraryState = require('./js/libraryState');

const gzip = promisify(zlib.gzip);
const gunzip = promisify(zlib.gunzip);

const INDEX_VERSION = 1;
const DEFAULT_KEEP_STATES = 10;
const MAX_KEEP_STATES = 50;
const KEEP_SAVS = 5;
const KEEP_BATTERY = 5;
const MAX_BATTERY_FILES = 512;
const MAX_BATTERY_NAME_LENGTH = 300;
const AUTOSAVE_ID = 'autosave';
const ENTRY_ID = /^(autosave|\d{13}-[0-9a-f]{4})$/;
const SAFE_SYSTEM_ID = /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/;
const MAX_SLUG_LENGTH = 60;
const MAX_NAME_LENGTH = 200;
const SCREENSHOT_TYPES = Object.freeze({ png: 'png', jpeg: 'jpg', webp: 'webp' });
// What made a state: an EmulatorJS 4.x version and a core name.
const EJS_VERSION = /^4\.\d{1,3}\.\d{1,3}(?:-[a-z0-9]{1,16})?$/;
const CORE_NAME = /^[a-z0-9_]{1,40}$/;
const SCREENSHOT_MIME = Object.freeze({ png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' });

class SaveStoreError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'SaveStoreError';
    this.code = code;
  }
}

function gameHash(systemId, romPath) {
  return crypto.createHash('sha256').update(`${systemId}\0${romPath}`).digest('hex').slice(0, 8);
}

// A readable, portable folder name from the ROM file name: only safe
// characters, no leading/trailing dots or spaces (Windows), bounded length.
function gameSlug(romPath) {
  const base = path.posix.parse(romPath.split('/').pop() || '').name;
  const slug = base
    .replace(/[^A-Za-z0-9 ._()[\]&',!+-]/g, '_')
    .replace(/\s+/g, ' ')
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/^[\s.]+|[\s.]+$/g, '');
  return slug || 'game';
}

function validateGame(systemId, romPath) {
  if (typeof systemId !== 'string' || !SAFE_SYSTEM_ID.test(systemId) ||
      !libraryState.createGameKey(systemId, romPath)) {
    throw new SaveStoreError('invalid-game', 'Invalid system or ROM path');
  }
}

function gameFolder(systemId, romPath) {
  validateGame(systemId, romPath);
  return `${systemId}/${gameSlug(romPath)}--${gameHash(systemId, romPath)}`;
}

function validateId(id) {
  if (typeof id !== 'string' || !ENTRY_ID.test(id)) throw new SaveStoreError('invalid-id', 'Invalid save id');
}

function clampKeep(value) {
  if (value === null || value === undefined || value === '') return DEFAULT_KEEP_STATES;
  const number = Number(value);
  if (!Number.isInteger(number)) return DEFAULT_KEEP_STATES;
  return Math.min(MAX_KEEP_STATES, Math.max(1, number));
}

function cleanName(value) {
  return typeof value === 'string' ? value.replace(/[\0-\x1f]/g, '').slice(0, MAX_NAME_LENGTH) : '';
}

function normalizeStateEntry(entry) {
  if (!entry || typeof entry !== 'object' || typeof entry.id !== 'string' || !ENTRY_ID.test(entry.id)) return null;
  const kind = entry.id === AUTOSAVE_ID ? 'autosave' : 'manual';
  if (!Number.isSafeInteger(entry.savedAt) || entry.savedAt < 0) return null;
  return {
    id: entry.id,
    kind,
    savedAt: entry.savedAt,
    bytes: Number.isSafeInteger(entry.bytes) ? entry.bytes : 0,
    screenshot: Object.hasOwn(SCREENSHOT_TYPES, entry.screenshot) ? entry.screenshot : null,
    ...(EJS_VERSION.test(entry.ejsVersion) ? { ejsVersion: entry.ejsVersion } : {}),
    ...(CORE_NAME.test(entry.core) ? { core: entry.core } : {}),
    // Made in a play that had a cheat on (1.2).
    ...(entry.cheats === true ? { cheats: true } : {}),
  };
}

function normalizeSavEntry(entry) {
  if (!entry || typeof entry !== 'object' || typeof entry.id !== 'string' || !ENTRY_ID.test(entry.id) ||
      entry.id === AUTOSAVE_ID || !Number.isSafeInteger(entry.savedAt)) return null;
  return {
    id: entry.id,
    savedAt: entry.savedAt,
    bytes: Number.isSafeInteger(entry.bytes) ? entry.bytes : 0,
    fileName: cleanName(entry.fileName),
  };
}

// A save file's path under EmulatorJS's /data/saves/ (Snes9x/Zelda.srm). The
// player writes to it in the emulator's file system, never in this one.
function isBatteryFileName(name) {
  return typeof name === 'string' && name.length <= MAX_BATTERY_NAME_LENGTH && !/[\0-\x1f\\]/.test(name) &&
    name.split('/').every((part) => part !== '' && part !== '.' && part !== '..');
}

function normalizeBatteryEntry(entry) {
  const base = normalizeSavEntry(entry);
  if (!base || !Array.isArray(entry.files) || entry.files.length === 0 || entry.files.length > MAX_BATTERY_FILES ||
      !entry.files.every((file) => isBatteryFileName(file?.name) && Number.isSafeInteger(file.bytes))) return null;
  return {
    id: base.id,
    savedAt: base.savedAt,
    // When the user, or the game, went back to this copy.
    ...(Number.isSafeInteger(entry.usedAt) && entry.usedAt > 0 ? { usedAt: entry.usedAt } : {}),
    // Made under the name the ROM had before (join): the player renames it.
    ...(entry.moved === true ? { moved: true } : {}),
    files: entry.files.map(({ name, bytes }) => ({ name, bytes })),
  };
}

// The games whose saves were joined with this one's: [[systemId, romPath], …].
function normalizeJoined(value) {
  return (Array.isArray(value) ? value : [])
    .filter((game) => Array.isArray(game) && libraryState.createGameKey(game[0], game[1]))
    .map(([systemId, romPath]) => [systemId, romPath]);
}

// How many of a game's saves are kept. A joined game has those of two: then a
// new one replaces one, and the others stay.
const roomFor = (index, limit, count) => (index.joined.length ? Math.max(limit, count) : limit);

const newestFirst = (a, b) => b.savedAt - a.savedAt || (a.id < b.id ? 1 : -1);
// The copy in use first: the newest one, or the one gone back to since.
const inUseFirst = (a, b) => (b.usedAt || b.savedAt) - (a.usedAt || a.savedAt) || newestFirst(a, b);

function createSaveStore({ dataStore, now = () => Date.now() }) {
  const queues = new Map();
  let lastTime = 0;

  // Strictly increasing save times, so "newest" is never a tie.
  function nextTime() {
    lastTime = Math.max(now(), lastTime + 1);
    return lastTime;
  }

  // Runs fn after every earlier operation on the same game folder.
  function serialized(folder, fn) {
    const previous = queues.get(folder) || Promise.resolve();
    const run = previous.catch(() => {}).then(fn);
    const tail = run.catch(() => {});
    queues.set(folder, tail);
    tail.then(() => { if (queues.get(folder) === tail) queues.delete(folder); });
    return run;
  }

  function readIndex(folder) {
    const text = dataStore.readText('saves', `${folder}/index.json`);
    if (text === null) return null;
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      throw new SaveStoreError('damaged-index', 'The save index is not valid JSON');
    }
    if (!parsed || typeof parsed !== 'object' || parsed.version !== INDEX_VERSION ||
        !Array.isArray(parsed.states) || !Array.isArray(parsed.savs)) {
      throw new SaveStoreError('damaged-index', 'The save index has an unsupported format');
    }
    return {
      version: INDEX_VERSION,
      systemId: parsed.systemId,
      romPath: parsed.romPath,
      name: cleanName(parsed.name),
      states: parsed.states.map(normalizeStateEntry).filter(Boolean).sort(newestFirst),
      savs: parsed.savs.map(normalizeSavEntry).filter(Boolean).sort(newestFirst),
      // Not in an index written before 1.1.
      battery: (Array.isArray(parsed.battery) ? parsed.battery : []).map(normalizeBatteryEntry).filter(Boolean).sort(inUseFirst),
      joined: normalizeJoined(parsed.joined),
    };
  }

  function writeIndex(folder, index) {
    const { joined, ...rest } = index;
    const stored = joined.length ? { ...rest, joined } : rest;
    dataStore.writeText('saves', `${folder}/index.json`, `${JSON.stringify(stored, null, 2)}\n`);
  }

  function emptyIndex(systemId, romPath, name) {
    return { version: INDEX_VERSION, systemId, romPath, name: cleanName(name), states: [], savs: [], battery: [], joined: [] };
  }

  function statePaths(folder, entry) {
    return {
      state: `${folder}/states/${entry.id}.state.gz`,
      screenshot: entry.screenshot ? `${folder}/states/${entry.id}.${SCREENSHOT_TYPES[entry.screenshot]}` : null,
    };
  }

  function removeStateFiles(folder, entry) {
    const paths = statePaths(folder, entry);
    dataStore.removeFile('saves', paths.state);
    if (paths.screenshot) dataStore.removeFile('saves', paths.screenshot);
  }

  function entryId(savedAt) {
    return `${String(savedAt).padStart(13, '0')}-${crypto.randomBytes(2).toString('hex')}`;
  }

  function list(systemId, romPath) {
    const folder = gameFolder(systemId, romPath);
    const index = readIndex(folder);
    return { folder, states: index?.states || [], savs: index?.savs || [], battery: index?.battery || [], joined: index?.joined || [] };
  }

  function saveState(systemId, romPath, {
    kind = 'manual', name = '', state, screenshot = null, screenshotType = null, keep, ejsVersion = null, core = null, cheats = false,
  } = {}) {
    const folder = gameFolder(systemId, romPath);
    if (!Buffer.isBuffer(state) || state.length === 0) throw new SaveStoreError('invalid-content', 'Empty state');
    if (kind !== 'manual' && kind !== 'autosave') throw new SaveStoreError('invalid-kind', 'Invalid save kind');
    if ((ejsVersion && !EJS_VERSION.test(ejsVersion)) || (core && !CORE_NAME.test(core))) {
      throw new SaveStoreError('invalid-content', 'Invalid EmulatorJS version or core');
    }
    if (screenshot && !Object.hasOwn(SCREENSHOT_TYPES, screenshotType)) {
      throw new SaveStoreError('invalid-content', 'Unsupported screenshot type');
    }
    return serialized(folder, async () => {
      const compressed = await gzip(state, { level: 6 });
      const index = readIndex(folder) || emptyIndex(systemId, romPath, name);
      if (name) index.name = cleanName(name);
      const savedAt = nextTime();
      const entry = {
        id: kind === 'autosave' ? AUTOSAVE_ID : entryId(savedAt),
        kind,
        savedAt,
        bytes: state.length,
        screenshot: screenshot && screenshot.length > 0 ? screenshotType : null,
        ...(ejsVersion ? { ejsVersion } : {}),
        ...(core ? { core } : {}),
        ...(cheats ? { cheats: true } : {}),
      };
      const previousAutosave = index.states.find((item) => item.id === entry.id);
      const paths = statePaths(folder, entry);
      dataStore.writeFile('saves', paths.state, compressed);
      if (paths.screenshot) dataStore.writeFile('saves', paths.screenshot, screenshot);

      const states = [entry, ...index.states.filter((item) => item.id !== entry.id)].sort(newestFirst);
      const manual = states.filter((item) => item.kind === 'manual');
      const held = index.states.filter((item) => item.kind === 'manual').length;
      const dropped = manual.slice(roomFor(index, clampKeep(keep), held));
      index.states = states.filter((item) => !dropped.includes(item));
      writeIndex(folder, index);

      for (const item of dropped) removeStateFiles(folder, item);
      // An overwritten autosave may have had a screenshot of another type.
      if (previousAutosave?.screenshot && previousAutosave.screenshot !== entry.screenshot) {
        dataStore.removeFile('saves', statePaths(folder, previousAutosave).screenshot);
      }
      return { entry, states: index.states };
    });
  }

  function findState(folder, id) {
    validateId(id);
    const entry = readIndex(folder)?.states.find((item) => item.id === id);
    if (!entry) throw new SaveStoreError('not-found', 'Save state not found');
    return entry;
  }

  async function readState(systemId, romPath, id) {
    const folder = gameFolder(systemId, romPath);
    const entry = findState(folder, id);
    const compressed = dataStore.readFile('saves', statePaths(folder, entry).state);
    if (!compressed) throw new SaveStoreError('not-found', 'Save state file is missing');
    return gunzip(compressed);
  }

  function readScreenshot(systemId, romPath, id) {
    const folder = gameFolder(systemId, romPath);
    const entry = findState(folder, id);
    const file = statePaths(folder, entry).screenshot;
    const data = file ? dataStore.readFile('saves', file) : null;
    if (!data) throw new SaveStoreError('not-found', 'Screenshot not found');
    return { data, mime: SCREENSHOT_MIME[entry.screenshot] };
  }

  function deleteState(systemId, romPath, id) {
    const folder = gameFolder(systemId, romPath);
    validateId(id);
    return serialized(folder, async () => {
      const index = readIndex(folder);
      const entry = index?.states.find((item) => item.id === id);
      if (!entry) throw new SaveStoreError('not-found', 'Save state not found');
      index.states = index.states.filter((item) => item !== entry);
      writeIndex(folder, index);
      removeStateFiles(folder, entry);
      return { states: index.states };
    });
  }

  function saveSav(systemId, romPath, { data, fileName = '', name = '' } = {}) {
    const folder = gameFolder(systemId, romPath);
    if (!Buffer.isBuffer(data) || data.length === 0) throw new SaveStoreError('invalid-content', 'Empty save file');
    return serialized(folder, async () => {
      const index = readIndex(folder) || emptyIndex(systemId, romPath, name);
      if (name) index.name = cleanName(name);
      const savedAt = nextTime();
      const entry = { id: entryId(savedAt), savedAt, bytes: data.length, fileName: cleanName(fileName) };
      dataStore.writeFile('saves', `${folder}/sav/${entry.id}.sav`, data);
      const savs = [entry, ...index.savs].sort(newestFirst);
      const room = roomFor(index, KEEP_SAVS, index.savs.length);
      const dropped = savs.slice(room);
      index.savs = savs.slice(0, room);
      writeIndex(folder, index);
      for (const item of dropped) dataStore.removeFile('saves', `${folder}/sav/${item.id}.sav`);
      return { entry, savs: index.savs };
    });
  }

  // The newest exported save file, or the one with `id`.
  function readSav(systemId, romPath, id = null) {
    const folder = gameFolder(systemId, romPath);
    if (id !== null) validateId(id);
    const savs = readIndex(folder)?.savs || [];
    const entry = id === null ? savs[0] : savs.find((item) => item.id === id);
    if (!entry) throw new SaveStoreError('not-found', 'Save file not found');
    const data = dataStore.readFile('saves', `${folder}/sav/${entry.id}.sav`);
    if (!data) throw new SaveStoreError('not-found', 'Save file is missing');
    return { entry, data };
  }

  const batteryPath = (folder, id, index) => `${folder}/battery/${id}.${index}.sav`;

  // Whether a copy holds exactly these files. One that cannot be read does not.
  function holdsFiles(folder, entry, files) {
    if (entry.files.length !== files.length) return false;
    const pairs = files.map((file) => [file.data, entry.files.findIndex((other) => other.name === file.name && other.bytes === file.data.length)]);
    if (pairs.some(([, number]) => number < 0)) return false;
    try {
      return pairs.every(([data, number]) => dataStore.readFile('saves', batteryPath(folder, entry.id, number))?.equals(data) === true);
    } catch (error) {
      return false;
    }
  }

  // Later than every copy, also when the computer's clock was set back.
  function nextBatteryTime(index) {
    return Math.max(nextTime(), ...index.battery.map((item) => (item.usedAt || item.savedAt) + 1));
  }

  // files: [{ name, data }]. With `id` that copy is replaced (the same play
  // going on), otherwise a new one is added and the oldest beyond
  // KEEP_BATTERY goes. `at` (ms) dates a copy that is older than the newest.
  // Files that a copy holds already make no second one (which would push the
  // oldest out, or replace the copy `id` with it): that copy is the answer,
  // with `existing`, and becomes the one in use unless `at` says that they are
  // old.
  // A replacement is written beside the old files under an id of its own; the
  // index then names it and only after that the old ones go, so a full disk
  // or a crash half-way leaves the copy before whole. cancelled() resolves
  // whether the player has given up waiting; it is asked again once the files
  // are written (a slow disk), and then the index stays as it was.
  function saveBattery(systemId, romPath, { files, id = null, at = null, name = '', cancelled = async () => false } = {}) {
    const folder = gameFolder(systemId, romPath);
    if (id !== null) validateId(id);
    if (!Array.isArray(files) || files.length === 0 || files.length > MAX_BATTERY_FILES ||
        !files.every((file) => isBatteryFileName(file?.name) && Buffer.isBuffer(file.data)) ||
        new Set(files.map((file) => file.name)).size !== files.length) {
      throw new SaveStoreError('invalid-content', 'Invalid save files');
    }
    const checkWanted = async () => {
      if (await cancelled()) throw new SaveStoreError('cancelled', 'The player did not wait for this copy');
    };
    return serialized(folder, async () => {
      await checkWanted();
      const index = readIndex(folder) || emptyIndex(systemId, romPath, name);
      if (name) index.name = cleanName(name);
      const replaced = id === null ? null : index.battery.find((item) => item.id === id) || null;
      const time = nextBatteryTime(index);
      const old = Number.isSafeInteger(at) && at > 0 && at < time;
      const savedAt = old ? at : time;
      const same = index.battery.find((item) => holdsFiles(folder, item, files));
      if (same) {
        if (!old && same !== index.battery[0]) {
          await checkWanted();
          same.usedAt = time;
          index.battery.sort(inUseFirst);
          writeIndex(folder, index);
        }
        return { entry: same, existing: true, battery: index.battery };
      }
      const entry = {
        id: entryId(savedAt),
        savedAt,
        files: files.map((file) => ({ name: file.name, bytes: file.data.length })),
      };
      const removeFiles = (item) => item.files.forEach((file, number) => {
        dataStore.removeFile('saves', batteryPath(folder, item.id, number));
      });
      const others = index.battery.filter((item) => item !== replaced);
      const room = roomFor(index, KEEP_BATTERY, index.battery.length);
      const dropped = others.slice(room - 1);
      if (replaced) dropped.push(replaced);
      index.battery = [entry, ...others.slice(0, room - 1)].sort(inUseFirst);
      try {
        files.forEach((file, number) => dataStore.writeFile('saves', batteryPath(folder, entry.id, number), file.data));
        await checkWanted();
        writeIndex(folder, index);
      } catch (error) {
        try {
          removeFiles(entry);
        } catch (cleanupError) {
          // The index does not name them: only their space is lost.
        }
        throw error;
      }
      dropped.forEach(removeFiles);
      return { entry, battery: index.battery };
    });
  }

  function readBattery(systemId, romPath, id, number = 0) {
    const folder = gameFolder(systemId, romPath);
    validateId(id);
    const entry = readIndex(folder)?.battery.find((item) => item.id === id);
    if (!entry || !Number.isInteger(number) || !entry.files[number]) throw new SaveStoreError('not-found', 'Save file not found');
    const data = dataStore.readFile('saves', batteryPath(folder, id, number));
    if (!data) throw new SaveStoreError('not-found', 'Save file is missing');
    return data;
  }

  // Goes back to an older copy: the game starts with it the next time. The
  // others stay.
  function useBattery(systemId, romPath, id) {
    const folder = gameFolder(systemId, romPath);
    validateId(id);
    return serialized(folder, async () => {
      const index = readIndex(folder);
      const entry = index?.battery.find((item) => item.id === id);
      if (!entry) throw new SaveStoreError('not-found', 'Save file not found');
      if (entry !== index.battery[0]) {
        entry.usedAt = nextBatteryTime(index);
        index.battery.sort(inUseFirst);
        writeIndex(folder, index);
      }
      return { battery: index.battery };
    });
  }

  // The files of each entry, as [path in the game's folder, …].
  const filesOf = {
    states: (entry) => Object.values(statePaths('.', entry)).filter(Boolean).map((file) => file.slice(2)),
    savs: (entry) => [`sav/${entry.id}.sav`],
    battery: (entry) => entry.files.map((file, number) => batteryPath('.', entry.id, number).slice(2)),
  };

  // Brings every save of a game into the folder of another, which is the same
  // one under its new name (1.2). Nothing is rotated out. The older of two
  // autosaves becomes a state like those made by hand; of two games' own saves
  // the old game's is the one in use. Files are written and
  // read back before the index names them, and only then the old ones go, so
  // after a failure both folders are whole and the same call goes on: what
  // came over already is known by its id. A file that is not Lobby240p's stays
  // in the old folder. Returns { saves }, how many came over. One at a time:
  // it holds two folders.
  let joining = Promise.resolve();
  function join(from, to) {
    const source = gameFolder(from.systemId, from.romPath);
    const target = gameFolder(to.systemId, to.romPath);
    if (source === target) throw new SaveStoreError('invalid-game', 'The same game');
    const run = joining.then(() => serialized(source, () => serialized(target, async () => joinNow(source, target, from, to))));
    joining = run.catch(() => {});
    return run;
  }

  function joinNow(source, target, from, to) {
    const old = readIndex(source);
    if (!old) return { saves: 0 };
    const index = readIndex(target) || emptyIndex(to.systemId, to.romPath, old.name);

    const read = (folder, kind, entry) => {
      const contents = filesOf[kind](entry).map((file) => dataStore.readFile('saves', `${folder}/${file}`));
      // A screenshot may be missing; the state counts.
      return kind === 'states' && !contents[1] ? contents.slice(0, 1) : contents;
    };
    const over = []; // the old files that are in the new folder now
    const same = (a, b) => a.length === b.length && a.every((data, number) => (data && b[number] ? data.equals(b[number]) : data === b[number]));
    const bring = (kind, entry, place = entry) => {
      const contents = read(source, kind, entry);
      // Without its files an entry is none; what is left of them stays.
      if (contents.some((data) => !data)) return null;
      over.push(...filesOf[kind](entry));
      const there = index[kind].find((item) => item.id === place.id);
      if (there && same(read(target, kind, there), contents)) return there;
      const moved = { ...place, ...(there ? { id: entryId(place.savedAt) } : {}) };
      if (kind === 'states' && !contents[1]) moved.screenshot = null;
      filesOf[kind](moved).forEach((file, number) => {
        dataStore.writeFile('saves', `${target}/${file}`, contents[number]);
        if (!dataStore.readFile('saves', `${target}/${file}`)?.equals(contents[number])) {
          throw new SaveStoreError('not-copied', 'A save could not be read back');
        }
      });
      index[kind].push(moved);
      return moved;
    };

    // The same id each time, so that a second call finds it.
    const asManual = (entry) => ({
      ...entry, kind: 'manual', id: `${String(entry.savedAt).padStart(13, '0')}-${gameHash('autosave', String(entry.savedAt)).slice(0, 4)}`,
    });
    let replaced = null; // the screenshot of an autosave that stepped aside
    for (const entry of old.states) {
      const autosave = entry.id === AUTOSAVE_ID && index.states.find((item) => item.id === AUTOSAVE_ID);
      if (autosave && autosave.savedAt > entry.savedAt) {
        bring('states', entry, asManual(entry));
      } else if (autosave && autosave.savedAt < entry.savedAt) {
        // The target's own steps aside first, files and all.
        const aside = asManual(autosave);
        const contents = read(target, 'states', autosave);
        if (contents[0]) {
          filesOf.states(aside).forEach((file, number) => {
            if (contents[number]) dataStore.writeFile('saves', `${target}/${file}`, contents[number]);
          });
          index.states.push(contents[1] ? aside : { ...aside, screenshot: null });
          writeIndex(target, { ...index, states: index.states.filter((item) => item !== autosave).sort(newestFirst) });
        }
        index.states = index.states.filter((item) => item !== autosave);
        bring('states', entry);
        if (autosave.screenshot && autosave.screenshot !== entry.screenshot) replaced = statePaths(target, autosave).screenshot;
      } else {
        bring('states', entry);
      }
    }
    for (const entry of old.savs) bring('savs', entry);
    const batteries = old.battery.map((entry) => bring('battery', entry, { ...entry, moved: true })).filter(Boolean);

    index.states.sort(newestFirst);
    index.savs.sort(newestFirst);
    index.battery.sort(inUseFirst);
    // The old game's copy in use stays the one in use: a game started once
    // under its new name has often written an empty save there.
    if (batteries.length && index.battery[0] !== batteries[0]) {
      batteries[0].usedAt = nextBatteryTime(index);
      index.battery.sort(inUseFirst);
    }
    const known = new Set();
    index.joined = [...index.joined, ...old.joined, [from.systemId, from.romPath]].filter((game) => {
      const key = JSON.stringify(game);
      return !known.has(key) && known.add(key) && key !== JSON.stringify([to.systemId, to.romPath]);
    });
    writeIndex(target, index);

    dataStore.removeFile('saves', `${source}/index.json`);
    for (const file of over) dataStore.removeFile('saves', `${source}/${file}`);
    if (replaced) dataStore.removeFile('saves', replaced);
    dataStore.removeEmptyDirectories('saves', source);
    return { saves: old.states.length + old.savs.length + old.battery.length };
  }

  // Every game with saves, also one no longer in the library: { games:
  // [[systemId, romPath, { saves }], …], complete }. complete is false when an index
  // could not be read or names a game its folder is not for.
  function listGames() {
    const games = [];
    let complete = true;
    for (const system of dataStore.listDirectories('saves')) {
      for (const name of dataStore.listDirectories('saves', system)) {
        const folder = `${system}/${name}`;
        try {
          const index = readIndex(folder);
          if (!index) continue;
          if (gameFolder(index.systemId, index.romPath) !== folder) throw new SaveStoreError('damaged-index', 'Another game');
          const saves = index.states.length + index.savs.length + index.battery.length;
          if (saves) games.push([index.systemId, index.romPath, { saves }]);
        } catch (error) {
          complete = false;
        }
      }
    }
    return { games, complete };
  }

  return Object.freeze({ listGames, join, list, saveState, readState, readScreenshot, deleteState, saveSav, readSav, saveBattery, readBattery, useBattery });
}

module.exports = {
  AUTOSAVE_ID,
  DEFAULT_KEEP_STATES,
  MAX_KEEP_STATES,
  KEEP_SAVS,
  KEEP_BATTERY,
  SCREENSHOT_TYPES,
  SaveStoreError,
  createSaveStore,
  gameFolder,
  gameHash,
  gameSlug,
};
