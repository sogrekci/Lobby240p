// Lobby240p portable server
// Zero npm dependencies — only Node's built-in modules.
// This file lives in <project root>/system/. It serves only the application
// and game-content roots (system/ + games/), and exposes a tiny
// JSON API so the frontend can discover which systems exist under
// games/roms without ever needing a database. The root folder can be
// renamed/moved freely — nothing here refers to it by name.
//
// Run with:  node server.js
// Then open: http://127.0.0.1:8080/

const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { classifyRomFiles } = require('./romPolicy');
const {
  isPathContained,
  safeJoin,
  safeJoinRaw,
  isPathSymlinkFree,
  hasHiddenPathSegment,
} = require('./pathSafety');
const { createDataStore } = require('./dataStore');
const settingsConf = require('./js/settingsConf');
const settingsSchema = require('./js/settingsSchema');
const libraryState = require('./js/libraryState');
const customCollections = require('./js/customCollections');
const { createDemoLibrary } = require('./demoLibrary');
const emulatorJsRuntime = require('./js/emulatorjsRuntime');
const { createRuntimeInventory } = require('./runtimeInventory');
const { createRuntimeInstaller } = require('./runtimeInstaller');
const { createReleaseChecker, ReleaseCheckError } = require('./emulatorjsReleases');
const { createSaveStore, SaveStoreError } = require('./saveStore');
const { createBiosChecker, loadBiosManifest } = require('./biosCheck');
const { createLibraryFolders } = require('./libraryFolders');
const { createFolderBrowser, FolderBrowserError } = require('./folderBrowser');
const { createGameRecognition, isNotDownloaded } = require('./gameRecognition');
const { createCheatInstaller, CheatInstallError } = require('./cheatInstaller');
const { createCheatLibrary, SETTING_KEY: CHEATS_FOLDER_KEY } = require('./cheatLibrary');
const { createGameFingerprints } = require('./gameFingerprints');
const { createLostGames } = require('./lostGames');
const { createGameJoiner, JoinError } = require('./joinGame');
const accessPolicy = require('./accessPolicy');
const { createPairing, deviceCookie, nameFromUserAgent, PairingError } = require('./pairing');
const { createLanListener } = require('./lanListener');
const { acceptWebSocket } = require('./webSocket');
const { createControllerSession } = require('./controllerSession');
const { certificateFor } = require('./certificate');
const { createRequestLimits } = require('./requestLimits');
const { createAboutInfo } = require('./aboutInfo');
const { EXIT_PORT_IN_USE, EXIT_RESTART, rootFor } = require('./versions');
const { createAppUpdater, UpdateError } = require('./appUpdater');

const PORT = process.env.PORT || 8080;
const HOST = '127.0.0.1';

// server.js lives in <version's folder>/system/. That folder is the project
// root (containing both system/ and games/) itself, or for an update
// <project root>/runtime/lobby240p/<version>/ (versions.js) — computed
// relative to this file, never hardcoded by name.
const APP_DIR = path.resolve(__dirname, '..');
const ARCHIVE_ROOT = rootFor(APP_DIR);
const SYSTEM_DIR = path.join(APP_DIR, 'system');
// Lobby240p's own version, from CHANGELOG.md.
const aboutInfo = createAboutInfo({ appDir: APP_DIR, rootDir: ARCHIVE_ROOT });
// Tests can point only game content at the deterministic fixture archive. The
// application assets still come from this repository; production never sets
// this test-only override and therefore retains root-rename independence.
const DATA_ARCHIVE_ROOT = process.env.LOBBY240P_TEST_ARCHIVE_ROOT
  ? path.resolve(process.env.LOBBY240P_TEST_ARCHIVE_ROOT)
  : ARCHIVE_ROOT;
const GAMES_DIR = path.join(DATA_ARCHIVE_ROOT, 'games');
const ROMS_DIR = path.join(GAMES_DIR, 'roms');
// Writable data areas (settings/, saves/, runtime/) live beside games/. They
// are never served as static files; access goes only through dataStore.
const dataStore = createDataStore(DATA_ARCHIVE_ROOT);
// Downloaded EmulatorJS runtimes are served read-only at
// /runtime/emulatorjs/…; the rest of runtime/ (other versions of Lobby240p
// among it) and the settings/ and saves/ areas are never served.
const RUNTIME_DIR = dataStore.areaRoot('runtime');
const EMULATORJS_DIR = path.join(RUNTIME_DIR, 'emulatorjs');
// The demo library (Phase 7.4b): its pack ships in system/demo/, an install
// lives in runtime/demo/. Both appear under /games/demo/ (media/ and roms/),
// so the demo games have library paths; games/ is never written.
const DEMO_PACK_DIR = path.join(SYSTEM_DIR, 'demo');
const DEMO_MEDIA_DIR = path.join(DEMO_PACK_DIR, 'media');
const DEMO_ROMS_DIR = path.join(RUNTIME_DIR, 'demo', 'roms');
const DEMO_LIBRARY_ROOTS = Object.freeze([
  [path.join(GAMES_DIR, 'demo', 'media'), DEMO_MEDIA_DIR],
  [path.join(GAMES_DIR, 'demo', 'roms'), DEMO_ROMS_DIR],
]);
const demoLibrary = createDemoLibrary({ dataStore, packDir: DEMO_PACK_DIR });

// Symlink checks start at the archive root, not at a served or scanned root:
// games/, games/roms/, games/bios/ or runtime/ that is itself a link (or a
// Windows junction) is refused like a link further down. A chosen library
// folder is the anchor of its own files (libraryFolders.js).
function trustAnchorFor(root) {
  return isPathContained(DATA_ARCHIVE_ROOT, root) ? DATA_ARCHIVE_ROOT : ARCHIVE_ROOT;
}
// Manifests of the EmulatorJS versions Lobby240p can install and verify.
const EMULATORJS_MANIFEST_DIR = path.join(SYSTEM_DIR, 'data', 'emulatorjs');
const runtimeInventory = createRuntimeInventory({
  runtimeDir: RUNTIME_DIR,
  trustRoot: DATA_ARCHIVE_ROOT,
  manifestDir: EMULATORJS_MANIFEST_DIR,
  dataStore,
});
const runtimeInstaller = createRuntimeInstaller({ inventory: runtimeInventory, dataStore });
// CHECK FOR NEW VERSIONS: GitHub's release list, read on request only.
const releaseChecker = createReleaseChecker({ dataStore, fetchImpl: (...args) => globalThis.fetch(...args) });
// CHECK FOR UPDATES and UPDATE NOW (SETTINGS → ABOUT), on request only.
const appUpdater = createAppUpdater({
  dataStore,
  root: DATA_ARCHIVE_ROOT,
  about: () => aboutInfo.read(),
  canRestart: startedByStarter,
  failedVersion: process.env.LOBBY240P_FAILED_VERSION,
  fetchImpl: (...args) => globalThis.fetch(...args),
});
const MAX_INSTALL_BODY_BYTES = 16 * 1024;

// The frontend currently checks ROMs in chunks of 300. These limits leave
// ample headroom for normal use while bounding memory and synchronous stat
// work for malformed or abusive requests.
const MAX_EXISTS_BODY_BYTES = 1024 * 1024;
const MAX_EXISTS_PATHS = 2000;

const SETTINGS_FILE = 'lobby240p.conf';
const SETTINGS_BACKUP_FILE = 'lobby240p.conf.bak';

// Library folders outside games/ (the setting library.folder), read again
// when the settings file changes.
const libraryFolders = createLibraryFolders({
  gamesDir: GAMES_DIR,
  ownDirs: [ARCHIVE_ROOT, DATA_ARCHIVE_ROOT],
  readEntries: () => loadSettings().entries,
  stamp: () => {
    try {
      const stats = fs.statSync(path.join(DATA_ARCHIVE_ROOT, 'settings', SETTINGS_FILE));
      return `${stats.size}:${stats.mtimeMs}`;
    } catch (error) {
      return 'none';
    }
  },
});
const FOLDER_ERROR_STATUS = Object.freeze({ invalid: 400, 'not-allowed': 403, 'not-found': 404, 'no-answer': 504 });
const folderBrowser = createFolderBrowser({
  isOwnData: libraryFolders.isOwnData,
  containsOwnFolder: libraryFolders.containsOwnFolder,
});
const MAX_SETTINGS_BODY_BYTES = 64 * 1024;
const MAX_SETTINGS_CHANGES = 100;

const saveStore = createSaveStore({ dataStore });
// Which game a file is, its genre and players (1.2).
const gameRecognition = createGameRecognition({ dataDir: path.join(SYSTEM_DIR, 'data', 'games'), dataStore });
// The installed cheats (1.2) in runtime/cheats/, and the user's own cheat
// files, read only.
const cheatInstaller = createCheatInstaller({ dataStore });
const cheatLibrary = createCheatLibrary({
  readSetting: () => settingsSchema.resolveSettings(loadSettings().entries)[CHEATS_FOLDER_KEY].value,
  isOwnData: libraryFolders.isOwnData,
  recognize: async (file) => (await gameRecognition.recognize([file], { waits: false })).games[0]?.name || null,
  installedFiles: cheatInstaller.files,
});
const BIOS_MANIFEST_PATH = path.join(SYSTEM_DIR, 'data', 'bios.json');
const HISCORE_DAT_PATH = path.join(SYSTEM_DIR, 'data', 'hiscore.dat');
// BIOS files: games/bios/, then the library folder's bios/ (libraryFolders
// is made below; extraFolders is called only when a request comes).
const biosChecker = createBiosChecker({
  gamesDir: GAMES_DIR,
  trustRoot: DATA_ARCHIVE_ROOT,
  manifest: loadBiosManifest(BIOS_MANIFEST_PATH),
  extraFolders: () => libraryFolders.biosFolders().filter((folder) => folder.anchor),
});
// A raw PSP state is ~40 MB; it is gzip-compressed before it is written.
const MAX_STATE_BODY_BYTES = 96 * 1024 * 1024;
const MAX_SCREENSHOT_BYTES = 4 * 1024 * 1024;
const MAX_SAV_BODY_BYTES = 16 * 1024 * 1024;
const MAX_BATTERY_BODY_BYTES = 64 * 1024 * 1024; // every save slot of a PSP game

const LIBRARY_STATE_FILE = 'library-state.json';
const COLLECTIONS_FILE = 'collections.json';
// Favorites and play history for many thousands of games fit well below this.
const MAX_LIBRARY_STATE_BODY_BYTES = 4 * 1024 * 1024;
// A device on the home network does not fill the file up to its limit (4 MB,
// dataStore.js): the owner could then add nothing.
const MAX_DEVICE_LIBRARY_STATE_BYTES = 3 * 1024 * 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.wasm': 'application/wasm',
  '.zip': 'application/zip',
  '.7z': 'application/x-7z-compressed',
};

// For systems without a gamelist.xml a "synthetic" game list is built by
// scanning the filesystem. The system ID arrives as a query parameter, so it
// must contain only [a-zA-Z0-9_.-] (extra caution).
const SAFE_SYSTEM_ID = /^[a-zA-Z0-9_.-]+$/;

// Walks a system folder (and its subfolders, e.g. "roms/") up to a bounded
// depth, skipping media/. This first step only finds files; romPolicy then
// classifies system extensions and playlist sidecars. readErrors gets
// { code, folder } for each folder that cannot be read ('' is dir itself).
function findLibraryFiles(dir, maxDepth = 4, readErrors = null) {
  const results = [];
  function walk(currentDir, relPrefix, depth) {
    if (depth > maxDepth) return;
    let entries;
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch (e) {
      if (readErrors) readErrors.push({ code: e.code, folder: relPrefix });
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (entry.name.toLowerCase() === 'media') continue;
        walk(path.join(currentDir, entry.name), relPrefix + entry.name + '/', depth + 1);
      } else if (entry.isFile()) {
        if (entry.name.toLowerCase() === 'gamelist.xml') continue;
        results.push(relPrefix + entry.name);
      }
    }
  }
  walk(dir, '', 0);
  return results;
}

function discoverRomFiles(systemId, systemDir, maxDepth = 4, readErrors = null) {
  const files = findLibraryFiles(systemDir, maxDepth, readErrors);
  return classifyRomFiles(systemId, files, (relativePath) => {
    const playlistPath = safeJoinRaw(systemDir, relativePath);
    // relativePath is normalized (a "\\" in a file name became "/"), so it
    // may name another file than the one found: the link check is repeated.
    if (!playlistPath || !isPathSymlinkFree(systemDir, playlistPath)) throw new Error('invalid playlist path');
    const stats = fs.statSync(playlistPath);
    if (!stats.isFile() || stats.size > 256 * 1024) throw new Error('playlist could not be read');
    return fs.readFileSync(playlistPath, 'utf8');
  });
}

// Returns lookup maps for media/images and media/videos keyed by the
// lower-cased file name without extension.
function buildMediaIndex(systemDir) {
  const index = { images: {}, videos: {} };
  for (const [key, folder] of [['images', 'images'], ['videos', 'videos']]) {
    const dirPath = path.join(systemDir, 'media', folder);
    if (!isPathSymlinkFree(systemDir, dirPath)) continue;
    let entries;
    try {
      entries = fs.readdirSync(dirPath, { withFileTypes: true });
    } catch (e) {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const base = path.parse(entry.name).name.toLowerCase();
      index[key][base] = entry.name;
    }
  }
  return index;
}

function scanFolder(req, res, systemId) {
  if (systemId === '.' || systemId === '..' || !SAFE_SYSTEM_ID.test(systemId)) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ error: 'invalid system id' }));
  }

  // games/roms/<system>/, or a library folder (libraryFolders.js).
  const folder = libraryFolders.systemFolder(systemId);
  if (!folder) return sendJson(res, 400, { error: 'invalid system id' });
  if (!folder.dir) return sendJson(res, 404, { error: 'system folder not found', folder: folder.error });
  const systemDir = folder.source === 'games' ? path.resolve(ROMS_DIR, systemId) : folder.dir;
  const anchor = folder.anchor || DATA_ARCHIVE_ROOT;
  const relativeSystemPath = path.relative(ROMS_DIR, systemDir);
  if (folder.source === 'games' && (
    !isPathContained(ROMS_DIR, systemDir) ||
    relativeSystemPath === '' ||
    relativeSystemPath.includes(path.sep)
  )) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ error: 'invalid system id' }));
  }

  let directoryStats;
  try {
    directoryStats = fs.lstatSync(systemDir);
  } catch (error) {
    if (error?.code === 'ENOENT') {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'system folder not found' }));
    }
    res.writeHead(500, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ error: 'system folder could not be read' }));
  }
  if (directoryStats.isSymbolicLink() || !isPathSymlinkFree(anchor, systemDir)) {
    res.writeHead(403, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ error: 'system folder is outside the allowed boundary' }));
  }
  if (!directoryStats.isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ error: 'system folder not found' }));
  }

  const readErrors = [];
  const classification = discoverRomFiles(systemId, systemDir, 4, readErrors);
  const { romFiles, ignored } = classification;
  // A folder in it that cannot be read is only counted: the other games are
  // there (the same games /api/systems has seen).
  if (readErrors.some((error) => error.folder === '')) {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ error: 'system folder could not be read' }));
  }
  const media = buildMediaIndex(systemDir);

  const games = romFiles.map((relPath) => {
    const baseName = path.parse(relPath).name;
    const baseKey = baseName.toLowerCase();
    const image = media.images[baseKey]
      ? `/games/roms/${systemId}/media/images/${media.images[baseKey]}`
      : null;
    const video = media.videos[baseKey]
      ? `/games/roms/${systemId}/media/videos/${media.videos[baseKey]}`
      : null;

    return {
      name: baseName,
      romPath: `/games/roms/${systemId}/${relPath}`,
      image,
      video,
      desc: null,
      rating: null,
      releaseDate: null,
      developer: null,
      publisher: null,
      genre: null,
      players: null,
    };
  });

  games.sort((a, b) => a.name.localeCompare(b.name));

  const ignoredByReason = Object.create(null);
  for (const entry of ignored) {
    ignoredByReason[entry.reason] = (ignoredByReason[entry.reason] || 0) + 1;
  }

  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({
    games,
    diagnostics: {
      filesClassified: romFiles.length + ignored.length,
      ignoredFiles: ignored.length,
      unsupportedFiles: ignoredByReason['unsupported-extension'] || 0,
      ignoredByReason,
      unreadableFolders: readErrors.length,
    },
  }));
}

// The systems of games/roms/ and of the library folders. A system with a
// folder of its own that is not there is listed with folder: 'missing'
// (or 'refused', 'unreadable'), no games, so that it is not forgotten. One
// found by its name that may not be read is 'unreadable' too, with its path.
function listSystems(req, res) {
  if (!isPathSymlinkFree(DATA_ARCHIVE_ROOT, ROMS_DIR)) {
    let missing = false;
    try { fs.lstatSync(ROMS_DIR); } catch (error) { missing = error?.code === 'ENOENT'; }
    if (!missing) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'games/roms is a link; Lobby240p follows no links' }));
    }
  }
  fs.readdir(ROMS_DIR, { withFileTypes: true }, (err, entries) => {
    if (res.destroyed) return;
    const added = libraryFolders.addedSystemIds();
    // Without games/roms/ the library folders may still have systems.
    if (err && !(err.code === 'ENOENT' && added.length > 0)) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'ROM folder could not be read' }));
    }
    try {
      const ids = new Set([...(entries || []).filter((e) => e.isDirectory()).map((e) => e.name), ...added]);
      const systems = [];
      for (const id of ids) {
        const folder = libraryFolders.systemFolder(id);
        if (!folder) continue;
        if (!folder.dir) {
          systems.push({ id, hasGamelist: false, hasGames: false, source: folder.source, folder: folder.error });
          continue;
        }
        const systemDir = folder.dir;
        const anchor = folder.anchor || DATA_ARCHIVE_ROOT;
        const gamelistPath = path.join(systemDir, 'gamelist.xml');
        // A plain file, as static serving requires (a link is not one).
        const hasGamelist = isPathSymlinkFree(anchor, gamelistPath) && fs.lstatSync(gamelistPath).isFile();
        // Without a gamelist.xml, quickly check for at least one ROM file so
        // the system is shown with a file-name-derived list instead of
        // disappearing entirely.
        const readErrors = [];
        const hasGames = hasGamelist || discoverRomFiles(id, systemDir, 4, readErrors).romFiles.length > 0;
        const closed = !hasGames && readErrors.find((error) => error.code === 'EACCES' || error.code === 'EPERM');
        if (closed) {
          systems.push({ id, hasGamelist, hasGames, source: folder.source, folder: 'unreadable', path: path.join(systemDir, closed.folder) });
          continue;
        }
        systems.push(folder.source === 'games' ? { id, hasGamelist, hasGames } : { id, hasGamelist, hasGames, source: folder.source });
      }
      // An installed demo adds its systems; a system with games of its own
      // hides its demo.
      for (const id of demoLibrary.installedSystems().keys()) {
        const own = systems.findIndex((system) => system.id === id);
        if (own >= 0 && (systems[own].hasGames || systems[own].folder)) continue;
        const demo = { id, hasGamelist: true, hasGames: true, demo: true };
        if (own >= 0) systems[own] = demo;
        else systems.push(demo);
      }
      systems.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(isOwner(req) ? systems : accessPolicy.systemsForDevice(systems)));
    } catch (error) {
      console.error('/api/systems error:', error);
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' });
      if (!res.writableEnded) res.end(JSON.stringify({ error: 'system list could not be read' }));
    }
  });
}

function parseByteRange(rangeHeader, fileSize) {
  if (typeof rangeHeader !== 'string' || !Number.isSafeInteger(fileSize) || fileSize < 0) {
    return null;
  }

  const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
  if (!match || (match[1] === '' && match[2] === '') || fileSize === 0) return null;

  const parseDecimal = (value) => {
    if (!/^\d+$/.test(value)) return null;
    const number = Number(value);
    return Number.isSafeInteger(number) ? number : null;
  };

  // Suffix range: bytes=-100 means the final 100 bytes.
  if (match[1] === '') {
    const suffixLength = parseDecimal(match[2]);
    if (suffixLength === null || suffixLength <= 0) return null;
    const start = suffixLength >= fileSize ? 0 : fileSize - suffixLength;
    return { start, end: fileSize - 1 };
  }

  const start = parseDecimal(match[1]);
  if (start === null || start >= fileSize) return null;

  let end = fileSize - 1;
  if (match[2] !== '') {
    end = parseDecimal(match[2]);
    if (end === null || end < start) return null;
    end = Math.min(end, fileSize - 1);
  }

  return { start, end };
}

function createStaticValidators(stats) {
  const modifiedMs = Math.trunc(stats.mtimeMs);
  return {
    etag: `W/"${stats.size.toString(16)}-${modifiedMs.toString(16)}"`,
    lastModified: stats.mtime.toUTCString(),
  };
}

function matchesIfNoneMatch(header, etag) {
  if (typeof header !== 'string') return false;
  const weakValue = (value) => value.replace(/^W\//, '');
  return header.split(',').some((value) => {
    const candidate = value.trim();
    return candidate === '*' || weakValue(candidate) === weakValue(etag);
  });
}

function isNotModified(req, stats, etag) {
  const ifNoneMatch = req.headers['if-none-match'];
  if (ifNoneMatch !== undefined) return matchesIfNoneMatch(ifNoneMatch, etag);

  const ifModifiedSince = req.headers['if-modified-since'];
  if (typeof ifModifiedSince !== 'string') return false;
  const sinceMs = Date.parse(ifModifiedSince);
  if (!Number.isFinite(sinceMs)) return false;
  return Math.floor(stats.mtimeMs / 1000) <= Math.floor(sinceMs / 1000);
}

function pipeFile(req, res, filePath, options = undefined) {
  let stream;
  try {
    stream = fs.createReadStream(filePath, options);
  } catch (error) {
    console.error('File stream could not be started:', error);
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('500 Internal Server Error');
    } else if (!res.destroyed) {
      res.destroy();
    }
    return;
  }

  const stopStream = () => {
    if (!stream.destroyed) stream.destroy();
  };
  req.once('aborted', stopStream);
  res.once('close', () => {
    if (!res.writableEnded) stopStream();
  });
  stream.once('error', (error) => {
    console.error('File stream error:', error);
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('500 Internal Server Error');
    } else if (!res.destroyed) {
      res.destroy();
    }
  });
  stream.pipe(res);
}

// Everything EmulatorJS needs comes from this origin, blob: or data: URLs.
// Its cores use WebAssembly and generated code, hence the eval allowances.
const OFFLINE_PLAYER_CSP = [
  "default-src 'self' blob: data:",
  "frame-ancestors 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob:",
  "style-src 'self' 'unsafe-inline' blob:",
  "img-src 'self' blob: data:",
  "media-src 'self' blob: data:",
  "font-src 'self' blob: data:",
  "connect-src 'self' blob: data:",
  "worker-src 'self' blob:",
].join('; ');

function isOfflinePlayerRequest(url) {
  const query = new URLSearchParams(String(url || '').split('?')[1] || '');
  return query.get('runtime') === 'local' && query.get('fallback') !== '1';
}

// target: { filePath, anchor, library } from resolveStaticTarget.
function serveStatic(req, res, target) {
  const { filePath } = target;
  if (!isPathSymlinkFree(target.anchor, filePath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('404 Not Found');
  }
  fs.stat(filePath, (err, stats) => {
    try {
      if (res.destroyed) return;
      if (err || !stats.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        return res.end('404 Not Found: ' + req.url);
      }

      const ext = path.extname(filePath).toLowerCase();
      const mime = MIME[ext] || 'application/octet-stream';
      const range = req.headers.range;
      const { etag, lastModified } = createStaticValidators(stats);

      // player.html: SharedArrayBuffer (and therefore EJS_threads, required
      // e.g. by the PSP core) needs the Cross-Origin-Opener-Policy and
      // Cross-Origin-Embedder-Policy headers.
      //
      // index.html must receive the SAME Cross-Origin-Opener-Policy. Without
      // it, when index.html opens player.html via window.open(), the
      // mismatched COOP values make the browser isolate the popup from its
      // opener; playerWindow.closed then reads "true" even while the popup is
      // still open, so the launcher's suspend/resume logic believed the popup
      // had closed and restarted the preview video/CRT too early.
      // index.html loads no cross-origin resources, so adding COEP there is
      // safe and harmless.
      // Judged by the file served, not by how the URL spelled it
      // (%-escapes, capitals on a case-insensitive disk, Windows short
      // names): realpath gives the name on disk.
      let realName;
      try {
        realName = path.basename(fs.realpathSync.native(filePath)).toLowerCase();
      } catch (error) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('404 Not Found');
      }
      const isPlayerPage = realName === 'player.html';
      const isIndexPage = realName === 'index.html' || realName === 'pair.html' || realName === 'warning.html' || realName === 'pad.html';
      // The player is opened by the launcher only; a link on another site
      // may not open it with parameters of its choosing. (A bookmark or a
      // typed address is not "another site".)
      if (isPlayerPage && fromOtherSite(req)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('403 Forbidden: the player opens from Lobby240p only');
      }
      const crossOriginHeaders = (isPlayerPage || isIndexPage)
        ? { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' }
        : {};
      // No other site may show the launcher in a frame (to make the user
      // click in it unknowingly); the player is framed by the launcher only.
      if (isIndexPage) {
        crossOriginHeaders['Content-Security-Policy'] = "frame-ancestors 'none'";
        crossOriginHeaders['X-Frame-Options'] = 'DENY';
      }
      if (isPlayerPage) {
        crossOriginHeaders['Content-Security-Policy'] = "frame-ancestors 'self'";
        crossOriginHeaders['X-Frame-Options'] = 'SAMEORIGIN';
      }
      // Offline mode (runtime=local without fallback): the browser itself then
      // blocks every request that would leave this machine.
      if (isPlayerPage && isOfflinePlayerRequest(req.url)) {
        crossOriginHeaders['Content-Security-Policy'] = OFFLINE_PLAYER_CSP;
      }
      // Library files (games/ and the demo) are never Lobby240p's code: an
      // HTML or SVG file opened from there runs sandboxed, without this
      // origin, so a script in it cannot reach /api/. (Pictures and videos
      // shown by the launcher are not documents; the header does not touch
      // them.)
      if (target.library) {
        // For the attract mode: a GET of this file would download it.
        if (req.method === 'HEAD' && isNotDownloaded(stats)) crossOriginHeaders['X-Not-Downloaded'] = '1';
        crossOriginHeaders['Content-Security-Policy'] = 'sandbox';
        crossOriginHeaders['X-Content-Type-Options'] = 'nosniff';
        // Another site cannot load a library picture either (its loading or
        // failing would tell which games are here).
        crossOriginHeaders['Cross-Origin-Resource-Policy'] = 'same-origin';
      }
      const staticHeaders = {
        'Content-Type': mime,
        'Accept-Ranges': 'bytes',
        'Last-Modified': lastModified,
        ETag: etag,
        'Cache-Control': 'no-cache',
        ...crossOriginHeaders,
      };

      // Conditional revalidation applies to complete representations. Range
      // requests deliberately bypass 304 handling so a valid byte request is
      // always answered as 206. If-Range is intentionally not implemented.
      if (!range && isNotModified(req, stats, etag)) {
        res.writeHead(304, {
          'Last-Modified': lastModified,
          ETag: etag,
          'Cache-Control': 'no-cache',
          ...crossOriginHeaders,
        });
        return res.end();
      }

      // Strict single-range support is used by preview media and EmulatorJS
      // ROM fetching. Invalid, multiple, and unsatisfiable ranges must never
      // produce a malformed 206 response.
      if (range) {
        const parsedRange = parseByteRange(range, stats.size);
        if (!parsedRange) {
          res.writeHead(416, {
            'Content-Range': `bytes */${stats.size}`,
            'Content-Length': 0,
            ...staticHeaders,
          });
          return res.end();
        }

        const { start, end } = parsedRange;
        const chunkSize = end - start + 1;

        res.writeHead(206, {
          'Content-Range': `bytes ${start}-${end}/${stats.size}`,
          'Content-Length': chunkSize,
          ...staticHeaders,
        });
        if (req.method === 'HEAD') return res.end();
        pipeFile(req, res, filePath, { start, end });
        return;
      }

      res.writeHead(200, {
        'Content-Length': stats.size,
        ...staticHeaders,
      });
      if (req.method === 'HEAD' || stats.size === 0) return res.end();
      // No more than Content-Length says, also when the file grows meanwhile:
      // what is over would be read as the connection's next response.
      pipeFile(req, res, filePath, { end: stats.size - 1 });
    } catch (e) {
      console.error('Static file serving error:', e);
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('500 Internal Server Error');
    }
  });
}

// /api/exists answers only for raw library paths under /games/. It applies the
// same boundary as static /games/ serving (lexical containment, no hidden
// segments, no symlink components), so it cannot be used to probe project
// files, dotfiles or targets reached through links.
// Where a /games/ path (already inside GAMES_DIR) lives: games/; a library
// folder for /games/roms/<system>/ (libraryFolders.js); the demo pack and
// install for /games/demo/media/ and /games/demo/roms/. Returns
// { root, filePath, anchor } or null: root is where hidden segments are
// counted from, anchor where the no-link check starts.
function mapGamesTarget(target) {
  for (const [virtualRoot, root] of DEMO_LIBRARY_ROOTS) {
    if (isPathContained(virtualRoot, target) && target !== virtualRoot) {
      return { root, filePath: path.join(root, path.relative(virtualRoot, target)), anchor: trustAnchorFor(root) };
    }
  }
  const segments = path.relative(GAMES_DIR, target).split(path.sep);
  // A BIOS file is in the first BIOS folder that has it.
  if (segments[0] === 'bios' && segments.length === 2) {
    const folder = biosChecker.fileFolder(segments[1]);
    if (folder?.anchor && folder.anchor !== DATA_ARCHIVE_ROOT) {
      return { root: folder.dir, filePath: path.join(folder.dir, segments[1]), anchor: folder.anchor };
    }
  }
  if (segments[0] === 'roms' && segments.length >= 2) {
    const folder = libraryFolders.systemFolder(segments[1]);
    if (folder && folder.source !== 'games') {
      if (!folder.dir) return null;
      return { root: folder.dir, filePath: path.join(folder.dir, ...segments.slice(2)), anchor: folder.anchor };
    }
  }
  return { root: GAMES_DIR, filePath: target, anchor: DATA_ARCHIVE_ROOT };
}

function libraryLocation(rawPath) {
  const target = safeJoinRaw(GAMES_DIR, rawPath.slice('/games'.length));
  return target ? mapGamesTarget(target) : null;
}

// A finder of library files: { filePath, stats } of a raw path, or null when
// it is no library file that is there. The folder of a file is checked once
// per finder (no symlink on the way, its real path inside games/), then a file
// costs one lstat: a regular file, not a symlink, so its real path is inside
// too. /api/exists checks a whole gamelist with one finder: 40,000 ROMs of
// one folder took 2.5 s with the full check per file (Phase 7.3e).
function createLibraryFileFinder() {
  const folders = new Map();
  return (rawPath) => {
    if (typeof rawPath !== 'string' || !rawPath.startsWith('/games/') || rawPath.includes('\0')) {
      return null;
    }
    const location = libraryLocation(rawPath);
    if (!location) return null;
    const { root, filePath, anchor } = location;
    if (hasHiddenPathSegment(root, filePath)) return null;
    const folder = path.dirname(filePath);
    if (!folders.has(folder)) folders.set(folder, isPathSymlinkFree(anchor, folder));
    if (!folders.get(folder)) return null;
    try {
      const stats = fs.lstatSync(filePath);
      return stats.isFile() && !stats.isSymbolicLink() ? { filePath, stats } : null;
    } catch (error) {
      return null;
    }
  };
}

function libraryFileExists(rawPath) {
  return createLibraryFileFinder()(rawPath) !== null;
}

// Whether a path could be a library file's, there or not: read as the file
// check reads it (a gamelist may say Region//Game.sfc), in a system's folder.
function isLibraryFilePath(rawPath) {
  if (!rawPath.startsWith('/games/') || rawPath.includes('\0')) return false;
  const target = safeJoinRaw(GAMES_DIR, rawPath.slice('/games'.length));
  if (!target || /[\\/]$/.test(rawPath) || hasHiddenPathSegment(GAMES_DIR, target)) return false;
  return /^(?:demo\/)?roms\/[^/]+\/./.test(path.relative(GAMES_DIR, target).split(path.sep).join('/'));
}

// Tells whether a device may write for a game: one in the library, under its
// own system, or one that is known already (its drive may be out). `state` is
// the library state. Else a device could fill the disk with made-up games.
function createDeviceGameCheck(state) {
  const findFile = createLibraryFileFinder();
  return (systemId, romPath) => {
    const key = libraryState.createGameKey(systemId, romPath);
    if (!key) return false;
    if (Object.hasOwn(state?.games || {}, key)) return true;
    const target = romPath.startsWith('/games/') ? safeJoinRaw(GAMES_DIR, romPath.slice('/games'.length)) : null;
    const [, folder] = (target && /^(?:demo\/)?roms\/([^/]+)\/./.exec(path.relative(GAMES_DIR, target).split(path.sep).join('/'))) || [];
    return folder === systemId && findFile(romPath) !== null;
  };
}

function sendJson(res, status, payload, extraHeaders = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', ...extraHeaders });
  res.end(JSON.stringify(payload));
}

// Reads a bounded JSON request body and calls onPayload(payload) with the
// parsed value. Oversized, malformed and failed requests are answered here.
// `label` is used only for log lines.
function readJsonBody(req, res, maxBytes, label, onPayload) {
  const declaredLength = Number(req.headers['content-length']);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    sendJson(res, 413, { error: 'request body too large' }, { Connection: 'close' });
    req.resume();
    return;
  }

  let bodyBytes = 0;
  let rejected = false;
  const chunks = [];

  req.on('aborted', () => {
    rejected = true;
    chunks.length = 0;
  });

  req.on('data', (chunk) => {
    if (rejected) return;
    bodyBytes += chunk.length;
    if (bodyBytes > maxBytes) {
      rejected = true;
      chunks.length = 0;
      sendJson(res, 413, { error: 'request body too large' }, { Connection: 'close' });
      return;
    }
    chunks.push(chunk);
  });

  req.on('end', () => {
    if (rejected) return;
    let payload;
    try {
      payload = JSON.parse(Buffer.concat(chunks, bodyBytes).toString('utf8'));
    } catch (e) {
      return sendJson(res, 400, { error: 'invalid JSON body' });
    }
    try {
      onPayload(payload);
    } catch (err) {
      console.error(`${label} error:`, err);
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' });
      if (!res.writableEnded) res.end(JSON.stringify({ error: 'server error' }));
    }
  });

  req.on('error', (err) => {
    if (rejected || res.writableEnded || res.destroyed) return;
    console.error(`${label} request error:`, err);
    sendJson(res, 400, { error: 'request could not be read' });
  });
}

// Reads a bounded binary request body and calls onBody(buffer). Oversized and
// failed requests are answered here.
function readBinaryBody(req, res, maxBytes, label, onBody) {
  const declaredLength = Number(req.headers['content-length']);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    sendJson(res, 413, { error: 'request body too large' }, { Connection: 'close' });
    req.resume();
    return;
  }
  let bodyBytes = 0;
  let rejected = false;
  const chunks = [];
  req.on('aborted', () => { rejected = true; chunks.length = 0; });
  req.on('data', (chunk) => {
    if (rejected) return;
    bodyBytes += chunk.length;
    if (bodyBytes > maxBytes) {
      rejected = true;
      chunks.length = 0;
      sendJson(res, 413, { error: 'request body too large' }, { Connection: 'close' });
      return;
    }
    chunks.push(chunk);
  });
  req.on('end', () => {
    if (rejected) return;
    Promise.resolve()
      .then(() => onBody(Buffer.concat(chunks, bodyBytes)))
      .catch((error) => sendSaveError(res, error, label));
  });
  req.on('error', (err) => {
    if (rejected || res.writableEnded || res.destroyed) return;
    console.error(`${label} request error:`, err);
    sendJson(res, 400, { error: 'request could not be read' });
  });
}

// The paths of a { paths: [raw path, …] } body, or null once answered.
function readPathList(res, payload) {
  const paths = payload && typeof payload === 'object' ? payload.paths : null;
  if (!Array.isArray(paths)) sendJson(res, 400, { error: 'paths must be an array' });
  else if (paths.length > MAX_EXISTS_PATHS) sendJson(res, 413, { error: 'too many paths' });
  else if (!paths.every((item) => typeof item === 'string')) sendJson(res, 400, { error: 'all paths must be strings' });
  else return paths;
  return null;
}

function checkExists(req, res) {
  readJsonBody(req, res, MAX_EXISTS_BODY_BYTES, '/api/exists', (payload) => {
    const paths = readPathList(res, payload);
    if (!paths) return;
    const result = Object.create(null);
    const findFile = createLibraryFileFinder();
    for (const p of paths) {
      result[p] = findFile(p) !== null;
    }
    sendJson(res, 200, result);
  });
}

// The system of a raw path under /games/roms/, or null (the demo's games are
// made up: there is nothing to recognise).
function systemOfRom(rawPath) {
  const target = safeJoinRaw(GAMES_DIR, rawPath.slice('/games'.length));
  const [area, systemId, file] = target ? path.relative(GAMES_DIR, target).split(path.sep) : [];
  return area === 'roms' && file && SAFE_SYSTEM_ID.test(systemId) ? systemId : null;
}

// Which games the files are (gameRecognition.js), under the same boundary as
// /api/exists.
function recognizeGames(req, res) {
  readJsonBody(req, res, MAX_EXISTS_BODY_BYTES, '/api/recognize', (payload) => {
    const paths = readPathList(res, payload);
    if (!paths) return;
    const findFile = createLibraryFileFinder();
    const files = paths.map((rawPath) => {
      const found = findFile(rawPath);
      const systemId = found && systemOfRom(rawPath);
      return systemId ? { rawPath, systemId, ...found } : null;
    });
    gameRecognition.recognize(files, { isStopped: () => res.destroyed }).then(({ games, notDownloaded, withData }) => {
      if (res.destroyed) return;
      const result = Object.create(null);
      paths.forEach((rawPath, index) => { result[rawPath] = games[index]; });
      sendJson(res, 200, { games: result, notDownloaded, withData });
    }).catch((error) => {
      console.error('/api/recognize error:', error);
      if (!res.headersSent && !res.destroyed) sendJson(res, 500, { error: 'server error' });
    });
  });
}

// How many of the games have cheats (cheatLibrary.js count), under the same
// boundary as /api/recognize.
function countCheats(req, res) {
  readJsonBody(req, res, MAX_EXISTS_BODY_BYTES, '/api/cheats/count', (payload) => {
    const paths = readPathList(res, payload);
    if (!paths) return;
    const findFile = createLibraryFileFinder();
    const files = paths.flatMap((rawPath) => {
      const found = findFile(rawPath);
      const systemId = found && systemOfRom(rawPath);
      return systemId ? [{ rawPath, systemId, ...found }] : [];
    });
    gameRecognition.recognize(files, { isStopped: () => res.destroyed })
      .then(({ games }) => cheatLibrary.count(files.map((file, index) => ({ ...file, known: games[index]?.name || null }))))
      .then((counts) => { if (!res.destroyed) sendJson(res, 200, counts); })
      .catch((error) => {
        console.error('/api/cheats/count error:', error);
        if (!res.headersSent && !res.destroyed) sendJson(res, 500, { error: 'server error' });
      });
  });
}

// installed: { installedAt, systems, arcade }, null for none.
async function cheatsStatus() {
  const { installed, job, downloadBytes } = cheatInstaller.status();
  return {
    folder: await cheatLibrary.report(),
    installed: installed && { ...installed, ...(await cheatLibrary.reportInstalled()) },
    job,
    downloadBytes,
  };
}

// Body { action: "install" | "cancel" | "remove" }; answers { job }, whose
// progress GET gives.
function postCheatInstall(req, res) {
  readJsonBody(req, res, 1024, '/api/cheats/install', (payload) => {
    const actions = { install: cheatInstaller.start, cancel: cheatInstaller.cancel, remove: cheatInstaller.remove };
    if (typeof payload?.action !== 'string' || !Object.hasOwn(actions, payload.action)) {
      return sendJson(res, 400, { error: 'action must be install, cancel or remove' });
    }
    try {
      actions[payload.action]();
    } catch (error) {
      if (error instanceof CheatInstallError) return sendJson(res, 409, { error: error.message, code: error.code });
      console.error(`Cheats ${payload.action} error:`, error);
      return sendJson(res, error.code === 'unsafe-path' ? 409 : 500, { error: 'the installed cheats could not be changed' });
    }
    sendJson(res, payload.action === 'install' ? 202 : 200, { job: cheatInstaller.status().job });
  });
}

// Without ?rom= what is in the chosen CHEATS FOLDER and installed, with it the cheats of one
// game (cheatLibrary.js); ?version= names the version the user chose.
async function getCheats(req, res) {
  const params = new URLSearchParams(req.url.split('?')[1] || '');
  try {
    if (!params.has('rom')) return sendJson(res, 200, await cheatsStatus());
    const rawPath = params.get('rom');
    const file = createLibraryFileFinder()(rawPath);
    if (!file) return sendJson(res, 404, { error: 'game not found' });
    const systemId = systemOfRom(rawPath);
    return sendJson(res, 200, await cheatLibrary.cheatsFor({ rawPath, systemId, ...file }, { version: params.get('version') }));
  } catch (error) {
    console.error('GET /api/cheats error:', error);
    if (!res.headersSent) sendJson(res, 500, { error: 'the cheats could not be read' });
  }
}

// ---------- settings (settings/lobby240p.conf) ----------

// Loads the settings file. A missing file is normal (defaults apply until the
// first save). An unreadable or unsafe file is reported, never fatal.
function loadSettings() {
  let text = null;
  let readError = null;
  try {
    text = dataStore.readText('settings', SETTINGS_FILE);
  } catch (error) {
    readError = error.code === 'unsafe-path' || error.code === 'too-large'
      ? `Settings file rejected: ${error.message}`
      : 'Settings file could not be read';
    if (!error.code || !['unsafe-path', 'too-large'].includes(error.code)) {
      console.error('Settings read error:', error);
    }
  }
  // Without a file the defaults apply, including the system lines a new file
  // starts with.
  const model = settingsConf.parseConf(text ?? (readError ? '' : settingsSchema.createDefaultConfText()));
  const { entries, issues } = settingsSchema.analyzeConf(model);
  return { exists: text !== null, readError, model, entries, issues };
}

function settingsPayload(loaded) {
  return {
    exists: loaded.exists,
    readError: loaded.readError,
    entries: loaded.entries.map((entry) => ({
      level: entry.scope.level,
      systemId: entry.scope.systemId,
      gamePath: entry.scope.gamePath,
      key: entry.key,
      value: entry.value,
    })),
    issues: loaded.issues,
    global: settingsSchema.resolveSettings(loaded.entries),
  };
}

const FOLDER_SETTINGS = new Set(settingsSchema.DEFINITIONS.filter((definition) => definition.type === 'folder').map((definition) => definition.key));

function getSettings(req, res) {
  const payload = settingsPayload(loadSettings());
  sendJson(res, 200, isOwner(req) ? payload : accessPolicy.settingsForDevice(payload, (key) => FOLDER_SETTINGS.has(key)));
}

// saves.keepStates as it is set for a game.
function keepStatesFor(systemId, romPath) {
  const gamePath = settingsSchema.gamePathFor(systemId, romPath);
  return settingsSchema.resolveSettings(loadSettings().entries, { systemId, gamePath })['saves.keepStates'].value;
}

// Body: { changes: [{ level, systemId?, gamePath?, key, value }] } where
// value null resets that scope to inherit. All changes are validated before
// anything is written; the file is then rewritten atomically, preserving
// comments, ordering and lines it did not change.
function putSettings(req, res) {
  readJsonBody(req, res, MAX_SETTINGS_BODY_BYTES, '/api/settings', (payload) => {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload) || !Array.isArray(payload.changes)) {
      return sendJson(res, 400, { error: 'changes must be an array' });
    }
    if (payload.changes.length === 0 || payload.changes.length > MAX_SETTINGS_CHANGES) {
      return sendJson(res, 400, { error: `changes must contain 1-${MAX_SETTINGS_CHANGES} items` });
    }

    const validated = [];
    for (let index = 0; index < payload.changes.length; index++) {
      const result = settingsSchema.validateChange(payload.changes[index]);
      if (!result.ok) return sendJson(res, 400, { error: result.error, index });
      validated.push(result);
    }

    const loaded = loadSettings();
    if (loaded.readError) {
      return sendJson(res, 409, { error: loaded.readError });
    }
    const model = loaded.exists
      ? loaded.model
      : settingsConf.parseConf(settingsSchema.createDefaultConfText());
    for (const change of validated) {
      if (change.text === null) settingsConf.removeEntry(model, change.scope, change.key);
      else settingsConf.setEntry(model, change.scope, change.key, change.text);
    }

    try {
      dataStore.writeText('settings', SETTINGS_FILE, settingsConf.serializeConf(model));
      libraryFolders.reload();
      applyLan();
    } catch (error) {
      console.error('Settings write error:', error);
      return sendJson(res, error.code === 'unsafe-path' ? 409 : 500, { error: 'settings could not be saved' });
    }
    sendJson(res, 200, settingsPayload(loadSettings()));
  });
}

// POST /api/settings/reset {level, systemId?, gamePath?}: back to the
// defaults. global rewrites the whole file (the old one is kept as
// lobby240p.conf.bak); system and game replace that scope's lines with the
// ones a new file has (the system defaults) or none.
function resetSettings(req, res) {
  readJsonBody(req, res, MAX_SETTINGS_BODY_BYTES, '/api/settings/reset', (payload) => {
    const level = payload?.level;
    let scope;
    if (level === 'global') scope = settingsConf.globalScope();
    else if (level === 'system' && settingsConf.isValidSystemId(payload.systemId)) scope = settingsConf.systemScope(payload.systemId);
    else if (level === 'game' && settingsConf.isValidSystemId(payload.systemId) && settingsConf.isValidGamePath(payload.gamePath)) {
      scope = settingsConf.gameScope(payload.systemId, payload.gamePath);
    } else {
      return sendJson(res, 400, { error: 'invalid scope' });
    }

    const loaded = loadSettings();
    if (loaded.readError) return sendJson(res, 409, { error: loaded.readError });
    const defaultText = settingsSchema.createDefaultConfText();
    try {
      if (scope.level === 'global') {
        if (loaded.exists) dataStore.writeText('settings', SETTINGS_BACKUP_FILE, settingsConf.serializeConf(loaded.model));
        dataStore.writeText('settings', SETTINGS_FILE, defaultText);
        libraryFolders.reload();
        applyLan();
      } else {
        const same = (entry) => settingsConf.scopeId(entry.scope) === settingsConf.scopeId(scope);
        const model = loaded.model;
        // Every line of the scope goes, ignored ones (e.g. a global-only key) too.
        model.lines = model.lines.filter((line) => !(line.type === 'entry' && same(line)));
        const defaults = settingsSchema.analyzeConf(settingsConf.parseConf(defaultText)).entries.filter(same);
        for (const entry of defaults) {
          settingsConf.setEntry(model, scope, entry.key, settingsSchema.formatValue(settingsSchema.getDefinition(entry.key), entry.value));
        }
        dataStore.writeText('settings', SETTINGS_FILE, settingsConf.serializeConf(model));
        libraryFolders.reload();
      }
    } catch (error) {
      console.error('Settings reset error:', error);
      return sendJson(res, error.code === 'unsafe-path' ? 409 : 500, { error: 'settings could not be reset' });
    }
    sendJson(res, 200, { ...settingsPayload(loadSettings()), backup: scope.level === 'global' && loaded.exists ? `settings/${SETTINGS_BACKUP_FILE}` : null });
  });
}

// ---------- EmulatorJS runtimes (runtime/emulatorjs/<version>/) ----------

// Reference version, downloadable versions, installed versions with their
// labels and cores, and each manifest's EmulatorJS system → cores table (the
// first core is the one EmulatorJS uses by default).
function getRuntime(req, res) {
  let installed;
  try {
    installed = runtimeInventory.listInstalled();
  } catch (error) {
    console.error('Runtime inventory error:', error);
    return sendJson(res, 500, { error: 'runtime inventory failed' });
  }
  const downloadable = runtimeInventory.manifestVersions();
  const coreTables = {};
  for (const version of downloadable) coreTables[version] = runtimeInventory.loadManifest(version).systems;
  sendJson(res, 200, {
    reference: emulatorJsRuntime.REFERENCE_VERSION,
    downloadable: downloadable.map((version) => {
      // Sizes let the UI show what an install will download.
      const manifest = runtimeInventory.loadManifest(version);
      const coreBytes = {};
      let sharedBytes = 0;
      for (const file of manifest.files) {
        if (file.core) coreBytes[file.core] = (coreBytes[file.core] || 0) + file.size;
        else sharedBytes += file.size;
      }
      return { version, totalBytes: manifest.totalBytes, sharedBytes, coreBytes };
    }),
    installed,
    coreTables,
    job: runtimeInstaller.status(),
    releases: releaseChecker.stored(),
  });
}

// CHECK FOR NEW VERSIONS: asks GitHub now. Answers 200 with
// { releases: { checkedAt, versions: [{ version, publishedAt }] } }, or 502
// with the reason when GitHub cannot be read (the last answer is kept).
async function checkRuntimeReleases(req, res) {
  try {
    sendJson(res, 200, { releases: await releaseChecker.check() });
  } catch (error) {
    if (!(error instanceof ReleaseCheckError)) console.error('Release check error:', error);
    sendJson(res, 502, { error: error instanceof ReleaseCheckError ? error.message : 'release check failed', releases: releaseChecker.stored() });
  }
}

// Body: { version, scope: "mine" | "all", systems: [EmulatorJS system ids] }.
// Answers 202 with the job; progress is read with GET /api/runtime/install.
function startRuntimeInstall(req, res) {
  readJsonBody(req, res, MAX_INSTALL_BODY_BYTES, '/api/runtime/install', (payload) => {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return sendJson(res, 400, { error: 'invalid request' });
    }
    try {
      const job = runtimeInstaller.start({ version: payload.version, scope: payload.scope, systems: payload.systems });
      sendJson(res, 202, { job });
    } catch (error) {
      if (!error.code) throw error;
      const status = error.code === 'busy' ? 409 : error.code === 'unknown-version' ? 404 : 400;
      sendJson(res, status, { error: error.message, code: error.code });
    }
  });
}

// ---------- updates of Lobby240p itself (appUpdater.js) ----------

// Every answer holds the status (appUpdater.js); a refusal or failure adds
// { error, code }.
function sendUpdateError(res, error) {
  if (!(error instanceof UpdateError)) {
    console.error('Update error:', error);
    return sendJson(res, 500, { error: 'server error' });
  }
  const status = error.code === 'check-failed' ? 502 : 409;
  return sendJson(res, status, { ...appUpdater.status(), error: error.message, code: error.code });
}

async function checkForUpdate(req, res) {
  try {
    sendJson(res, 200, await appUpdater.check());
  } catch (error) {
    sendUpdateError(res, error);
  }
}

// Body: { version }, the one the last check found. Answers 202; progress is
// read with GET /api/update.
function startUpdate(req, res) {
  readJsonBody(req, res, MAX_INSTALL_BODY_BYTES, '/api/update/install', (payload) => {
    if (typeof payload?.version !== 'string') return sendJson(res, 400, { error: 'invalid request' });
    try {
      sendJson(res, 202, appUpdater.install(payload.version));
    } catch (error) {
      sendUpdateError(res, error);
    }
  });
}

// Body: { version }: the status's ready or earlier one. Answers 202, then
// the server ends, and start.js starts that version.
function restartWith(req, res) {
  readJsonBody(req, res, MAX_INSTALL_BODY_BYTES, '/api/update/restart', (payload) => {
    if (typeof payload?.version !== 'string') return sendJson(res, 400, { error: 'invalid request' });
    if (['running', 'finishing'].includes(runtimeInstaller.status()?.status)) {
      return sendJson(res, 409, { ...appUpdater.status(), error: 'EmulatorJS is being installed', code: 'busy' });
    }
    if (cheatInstaller.isBusy()) {
      return sendJson(res, 409, { ...appUpdater.status(), error: 'the cheats are being installed', code: 'busy' });
    }
    try {
      const status = appUpdater.restart(payload.version);
      res.once('close', endForRestart);
      sendJson(res, 202, status, { Connection: 'close' });
    } catch (error) {
      sendUpdateError(res, error);
    }
  });
}

// Requests under way are finished first (a save being written), for a
// moment: a page may hold a video's connection open.
const RESTART_WAIT_MS = 1500;
function endForRestart() {
  const end = () => process.exit(EXIT_RESTART);
  controllers.end();
  Promise.all([lan.finish(), new Promise((resolve) => server.close(resolve))]).then(end, end);
  server.closeIdleConnections?.();
  setTimeout(end, RESTART_WAIT_MS);
}

// ---------- whole documents saved by the launcher ----------

// The collections are saved whole, so a launcher page that read an older file
// (another tab or browser saved since) would write its stale copy over the
// newer one. The same holds for a PUT of the library state; the launcher
// sends that one's changes instead (POST /api/library-state/changes).
// GET answers the file's revision (a hash of its text, "none" when it does
// not exist); a PUT that names one in If-Match is refused (412) when the file
// changed since. A PUT without If-Match is accepted (tools, older pages).
function documentRevision(text) {
  return text === null ? 'none' : crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);
}

function revisionConflict(req, currentText) {
  const wanted = req.headers['if-match'];
  if (typeof wanted !== 'string' || wanted === '') return false;
  return wanted.replace(/^"|"$/g, '') !== documentRevision(currentText);
}

function sendRevisionConflict(res, what) {
  sendJson(res, 412, { error: `${what} changed in another tab or browser`, conflict: true });
}

// ---------- library state (settings/library-state.json) ----------

// Selection, play history and Favorites. The browser keeps a synchronous
// in-memory copy (libraryState.js) and sends what changed in it.
function getLibraryState(req, res) {
  let text;
  try {
    text = dataStore.readText('settings', LIBRARY_STATE_FILE);
  } catch (error) {
    if (!['unsafe-path', 'too-large'].includes(error.code)) console.error('Library state read error:', error);
    return sendJson(res, 200, { exists: false, state: null, readError: 'Library state file could not be read' });
  }
  if (text === null) return sendJson(res, 200, { exists: false, state: null, readError: null, revision: documentRevision(null) });

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return sendJson(res, 200, { exists: true, state: null, readError: 'Library state file is not valid JSON' });
  }
  const state = libraryState.normalizeStoredState(parsed);
  if (!state) {
    return sendJson(res, 200, { exists: true, state: null, readError: 'Library state file has an unsupported format' });
  }
  sendJson(res, 200, { exists: true, state, readError: null, revision: documentRevision(text) });
}

// Body: a complete library state of any supported version. It is normalized
// to the current schema before being written atomically.
function putLibraryState(req, res) {
  readJsonBody(req, res, MAX_LIBRARY_STATE_BODY_BYTES, '/api/library-state', (payload) => {
    const state = libraryState.normalizeStoredState(payload);
    if (!state) return sendJson(res, 400, { error: 'invalid library state' });
    let text;
    try {
      // A damaged file is reported (GET's readError), never overwritten, as
      // with collections: it may still hold Favorites and history to recover.
      const current = dataStore.readText('settings', LIBRARY_STATE_FILE);
      if (current !== null) {
        let usable = null;
        try { usable = libraryState.normalizeStoredState(JSON.parse(current)); } catch (error) { usable = null; }
        if (!usable) return sendJson(res, 409, { error: 'the library state file is damaged; fix or remove it first' });
      }
      if (revisionConflict(req, current)) return sendRevisionConflict(res, 'the library state');
      text = `${JSON.stringify(state, null, 2)}\n`;
      dataStore.writeText('settings', LIBRARY_STATE_FILE, text);
    } catch (error) {
      console.error('Library state write error:', error);
      return sendJson(res, error.code === 'unsafe-path' ? 409 : 500, { error: 'library state could not be saved' });
    }
    sendJson(res, 200, { exists: true, state, readError: null, revision: documentRevision(text) });
  });
}

// Body { id, revision, changes }: what one launcher page changed
// (libraryState.js diffStates), put into the file as it is now, so several
// pages save side by side (1.3). `id` is new for every save: one that is sent
// again because its answer was lost is not counted twice. `revision` is the
// file the page knows; when it was another one, the answer has the whole state.
const MAX_REMEMBERED_CHANGES = 1000;
const appliedChanges = new Set();
function postLibraryStateChanges(req, res) {
  readJsonBody(req, res, MAX_LIBRARY_STATE_BODY_BYTES, '/api/library-state/changes', (payload) => {
    const { id, revision, changes } = payload || {};
    if (typeof id !== 'string' || !/^[\w-]{8,64}$/.test(id) || !changes || typeof changes !== 'object' || !Array.isArray(changes.games)) {
      return sendJson(res, 400, { error: 'invalid library state changes' });
    }
    try {
      // (Read, changed and written in one go: no other request comes between.)
      const current = dataStore.readText('settings', LIBRARY_STATE_FILE);
      let state = null;
      try { state = libraryState.normalizeStoredState(current === null ? { version: libraryState.SCHEMA_VERSION } : JSON.parse(current)); } catch (error) { state = null; }
      if (!state) return sendJson(res, 409, { error: 'the library state file is damaged; fix or remove it first' });
      let text = current;
      const again = appliedChanges.has(id);
      if (!again) {
        state = libraryState.applyChanges(state, isOwner(req) ? changes : accessPolicy.changesFromDevice(changes, createDeviceGameCheck(state)));
        text = `${JSON.stringify(state, null, 2)}\n`;
        if (!isOwner(req) && Buffer.byteLength(text) > Math.max(MAX_DEVICE_LIBRARY_STATE_BYTES, Buffer.byteLength(current || ''))) {
          return sendJson(res, 413, { error: 'the library state is too large for more from a device' });
        }
        dataStore.writeText('settings', LIBRARY_STATE_FILE, text);
        appliedChanges.add(id);
        if (appliedChanges.size > MAX_REMEMBERED_CHANGES) appliedChanges.delete(appliedChanges.values().next().value);
      }
      const known = !again && revision === documentRevision(current);
      sendJson(res, 200, { revision: documentRevision(text), ...(known ? {} : { state }) });
    } catch (error) {
      console.error('Library state write error:', error);
      sendJson(res, error.code === 'unsafe-path' ? 409 : 500, { error: 'library state could not be saved' });
    }
  });
}

// ---------- devices on the home network (pairing.js) ----------

const pairing = createPairing({ dataStore });
const MAX_PAIR_BODY_BYTES = 1024;
const PAIRING_ERROR_STATUS = Object.freeze({ 'wrong-code': 403, 'no-code': 409, damaged: 409, full: 409 });

// Whose a request from the network is: a paired device's or a stranger's.
// Never the owner's, whatever it says about itself.
function networkRole(req) {
  return pairing.deviceOf(req.headers.cookie) ? accessPolicy.DEVICE : accessPolicy.VISITOR;
}

// Every request from the home network. isOwnHost: lanListener.js.
const requestLimits = createRequestLimits();
function handleNetworkRequest(req, res, isOwnHost) {
  const device = pairing.deviceOf(req.headers.cookie);
  const key = device ? device.id : `address ${req.socket.remoteAddress}`;
  const tooMany = () => {
    req.resume();
    sendJson(res, 429, { error: 'too many requests at once', code: 'too-many' }, { 'Retry-After': '1', Connection: 'close' });
  };
  if (!requestLimits.take(key, device ? 'device' : 'visitor')) return tooMany();
  if (device && requestLimits.isUpload(req)) {
    const over = requestLimits.startUpload(key);
    if (!over) return tooMany();
    res.once('close', over);
  }
  return handleRequest(req, res, networkRole(req), isOwnHost);
}

// One in plain HTTP, paired or not: the page before the browser's warning.
function handlePlainRequest(req, res, isOwnHost) {
  if (!requestLimits.take(`address ${req.socket.remoteAddress}`, 'visitor')) {
    req.resume();
    return sendJson(res, 429, { error: 'too many requests at once', code: 'too-many' }, { 'Retry-After': '1' });
  }
  return handleRequest(req, res, accessPolicy.PLAIN, isOwnHost);
}

// The setting server.lan, at the start and after every change of the
// settings. Only for a server that was started (not one in a test).
const lan = createLanListener({
  port: PORT,
  onRequest: handleNetworkRequest,
  onPlainRequest: handlePlainRequest,
  onPlainUpgrade: handlePlainUpgrade,
  certificateFor: (address) => certificateFor(address, { dataStore }),
});

// Phones as controllers (1.3b).
const controllers = createControllerSession({ isAllowed: () => lan.status().enabled });

// A WebSocket: the host's page or a phone. True when it is taken. Browsers
// always say which page asks for one, and no other page may.
function handleUpgrade(req, socket, head, role, isOwnHost = hostAllowed) {
  socket.on('error', () => socket.destroy());
  const refuse = (status) => {
    socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    return false;
  };
  if (!isOwnHost(req)) return refuse('421 Misdirected Request');
  if (req.headers.origin === undefined || fromOtherSite(req)) return refuse('403 Forbidden');
  if (!accessPolicy.mayConnect(role, req.url)) return refuse('404 Not Found');
  let calls = null;
  const link = acceptWebSocket(req, socket, head, {
    onMessage: (text) => calls?.message(text),
    onClose: () => calls?.gone(),
  });
  if (!link) return false;
  const connection = { send: link.send, close: link.close };
  calls = role === accessPolicy.OWNER ? controllers.addHost(connection)
    : controllers.addPad(connection, { address: req.socket.remoteAddress, name: nameFromUserAgent(req.headers['user-agent']) });
  if (!calls) link.close();
  return true;
}

function handlePlainUpgrade(req, socket, head, isOwnHost) {
  if (!requestLimits.take(`address ${req.socket.remoteAddress}`, 'visitor')) return false;
  return handleUpgrade(req, socket, head, accessPolicy.PLAIN, isOwnHost);
}

let lanAllowed = false;
function applyLan() {
  if (!lanAllowed) return;
  const { readError, entries } = loadSettings();
  const wanted = !readError && settingsSchema.resolveSettings(entries)['server.lan'].value === true;
  lan.set(wanted).catch((error) => console.error('LAN access error:', error));
}

function runPairing(res, action) {
  try {
    return action();
  } catch (error) {
    if (error instanceof PairingError) {
      return sendJson(res, PAIRING_ERROR_STATUS[error.code] || 400, { error: error.message, code: error.code, ...error.details });
    }
    console.error('Pairing error:', error);
    return sendJson(res, 500, { error: 'the list of devices could not be saved' });
  }
}

// Body { code, name? }, from the device. The token goes only into its cookie.
function postPair(req, res) {
  readJsonBody(req, res, MAX_PAIR_BODY_BYTES, '/api/pair', (payload) => runPairing(res, () => {
    if (isOwner(req)) return sendJson(res, 400, { error: 'this computer needs no pairing' });
    const { device, token } = pairing.pair(payload?.code, { name: payload?.name, userAgent: req.headers['user-agent'] });
    sendJson(res, 200, { device }, { 'Set-Cookie': deviceCookie(token) });
  }));
}

function removeDevice(req, res) {
  const id = new URLSearchParams(req.url.split('?')[1] || '').get('id');
  runPairing(res, () => (pairing.remove(id)
    ? sendJson(res, 200, pairing.status())
    : sendJson(res, 404, { error: 'there is no such device' })));
}

// ---------- the demo library (system/demo/ → runtime/demo/) ----------

// Body { action: "install" | "remove" }; answers the new status.
function postDemo(req, res) {
  readJsonBody(req, res, 1024, '/api/demo', (payload) => {
    const action = payload?.action;
    if (action !== 'install' && action !== 'remove') return sendJson(res, 400, { error: 'action must be install or remove' });
    try {
      if (action === 'install') demoLibrary.install();
      else demoLibrary.remove();
    } catch (error) {
      console.error(`Demo ${action} error:`, error);
      return sendJson(res, error.code === 'unsafe-path' ? 409 : 500, { error: `the demo could not be ${action === 'install' ? 'installed' : 'removed'}` });
    }
    sendJson(res, 200, demoLibrary.status());
  });
}

// ---------- custom collections (settings/collections.json) ----------

// The launcher changes collections rarely and saves the whole document; the
// shared module (customCollections.js) validates it both ways. A damaged
// file is reported, never overwritten.
function getCollections(req, res) {
  let text;
  try {
    text = dataStore.readText('settings', COLLECTIONS_FILE);
  } catch (error) {
    if (!['unsafe-path', 'too-large'].includes(error.code)) console.error('Collections read error:', error);
    return sendJson(res, 200, { exists: false, collections: null, readError: 'Collections file could not be read' });
  }
  if (text === null) return sendJson(res, 200, { exists: false, collections: null, readError: null, revision: documentRevision(null) });
  let doc = null;
  try {
    doc = customCollections.normalizeDocument(JSON.parse(text));
  } catch (error) {
    doc = null;
  }
  if (!doc) return sendJson(res, 200, { exists: true, collections: null, readError: 'Collections file is damaged or of an unknown version' });
  sendJson(res, 200, { exists: true, collections: doc, readError: null, revision: documentRevision(text) });
}

function putCollections(req, res) {
  readJsonBody(req, res, MAX_LIBRARY_STATE_BODY_BYTES, '/api/collections', (payload) => {
    const doc = customCollections.normalizeDocument(payload);
    if (!doc) return sendJson(res, 400, { error: 'invalid collections' });
    let text;
    try {
      const current = dataStore.readText('settings', COLLECTIONS_FILE);
      if (current !== null) {
        let usable = null;
        try { usable = customCollections.normalizeDocument(JSON.parse(current)); } catch (error) { usable = null; }
        if (!usable) return sendJson(res, 409, { error: 'the collections file is damaged; fix or remove it first' });
      }
      if (revisionConflict(req, current)) return sendRevisionConflict(res, 'the collections');
      text = `${JSON.stringify(doc, null, 2)}\n`;
      dataStore.writeText('settings', COLLECTIONS_FILE, text);
    } catch (error) {
      console.error('Collections write error:', error);
      return sendJson(res, error.code === 'unsafe-path' ? 409 : 500, { error: 'collections could not be saved' });
    }
    sendJson(res, 200, { exists: true, collections: doc, readError: null, revision: documentRevision(text) });
  });
}

// ---------- the user's own games (gameFingerprints.js) ----------

// The games with something to lose when their file is renamed: a Favorite or
// play history, a place in a collection, settings of their own, saves. Each is
// [systemId, romPath, has] with what this place knows of it; a game can be in
// several. The demo's games come and go with it.
function listOwnGames() {
  const games = [];
  let complete = true;
  const add = (list) => { for (const game of list) games.push(game); };
  const readDocument = (file, normalize, list) => {
    try {
      const text = dataStore.readText('settings', file);
      if (text === null) return;
      const doc = normalize(JSON.parse(text));
      if (doc) add(list(doc));
      else complete = false;
    } catch (error) {
      complete = false;
    }
  };
  readDocument(LIBRARY_STATE_FILE, libraryState.normalizeStoredState, (state) => (
    Object.values(state.games).map(({ systemId, romPath, favorite, playCount, playTime }) => [systemId, romPath, {
      ...(favorite ? { favorite } : {}), ...(playCount ? { playCount } : {}), ...(playTime ? { playTime } : {}),
    }])));
  readDocument(COLLECTIONS_FILE, customCollections.normalizeDocument, (doc) => (
    doc.collections.flatMap((collection) => collection.games.map(([systemId, romPath]) => [systemId, romPath, { collections: 1 }]))));
  const settings = loadSettings();
  if (settings.readError) complete = false;
  add(settings.entries.filter((entry) => entry.scope.level === 'game')
    .map(({ scope }) => [scope.systemId, settingsSchema.romPathFor(scope.systemId, scope.gamePath), { settings: 1 }]));
  const saved = saveStore.listGames();
  add(saved.games);
  return { games: games.filter(([, romPath]) => !romPath.startsWith('/games/demo/')), complete: complete && saved.complete };
}

const gameFingerprints = createGameFingerprints({ dataStore, listGames: listOwnGames, createFileFinder: createLibraryFileFinder });

// The library as lostGames.js looks at it, for one search.
function createLibraryView() {
  // games/ itself may be a link or on a drive that is not there.
  const romsThere = isPathSymlinkFree(DATA_ARCHIVE_ROOT, ROMS_DIR);
  const { library } = libraryFolders.report();
  const folders = new Map();

  // { files, unread } of a system: unread are the folders in it that could
  // not be read ('' is the system's own). null when there is no telling,
  // as without a chosen folder that may hold the system.
  const look = (systemId) => {
    if (folders.has(systemId)) return folders.get(systemId);
    const folder = libraryFolders.systemFolder(systemId);
    let result = null;
    if (folder?.dir && (folder.source !== 'games' || (romsThere && library?.available !== false))) {
      const readErrors = [];
      let files = [];
      // A link is not followed; its games count as gone.
      if (isPathSymlinkFree(folder.anchor || DATA_ARCHIVE_ROOT, folder.dir)) {
        files = discoverRomFiles(systemId, folder.dir, 4, readErrors).romFiles.map((file) => `/games/roms/${systemId}/${file}`);
      }
      result = { files, unread: readErrors.filter((error) => error.code !== 'ENOENT').map((error) => error.folder) };
    }
    folders.set(systemId, result);
    return result;
  };

  let inGames = [];
  try {
    if (romsThere) inGames = fs.readdirSync(ROMS_DIR, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  } catch (error) {
    // Without games/roms/ the library folders may still have systems.
  }
  return {
    systemIds: [...new Set([...inGames, ...libraryFolders.addedSystemIds()])].filter((id) => SAFE_SYSTEM_ID.test(id)),
    files: (systemId) => look(systemId)?.files || [],
    isAvailable(romPath) {
      const systemId = systemOfRom(romPath);
      if (!systemId) return true;
      const seen = look(systemId);
      const inSystem = romPath.slice(`/games/roms/${systemId}/`.length);
      return !!seen && !seen.unread.some((folder) => inSystem.startsWith(folder));
    },
  };
}

const lostGames = createLostGames({
  listGames: listOwnGames,
  readPrints: () => gameFingerprints.read(),
  createFileFinder: createLibraryFileFinder,
  createLibraryView,
});

function getLostGames(req, res) {
  lostGames.find({ isStopped: () => res.destroyed }).then((result) => {
    if (result && !res.destroyed) sendJson(res, 200, result);
  }).catch((error) => {
    console.error('/api/lost-games error:', error);
    if (!res.headersSent && !res.destroyed) sendJson(res, 500, { error: 'server error' });
  });
}

const gameJoiner = createGameJoiner({
  dataStore, saveStore, files: { state: LIBRARY_STATE_FILE, collections: COLLECTIONS_FILE, settings: SETTINGS_FILE },
});
const JOIN_ERROR_STATUS = Object.freeze({
  'invalid-game': 400, 'not-a-match': 409, damaged: 409, 'damaged-index': 409, 'invalid-name': 409, 'unsafe-path': 409,
});

// Body { from: { systemId, romPath }, to: { systemId, romPath } }: a lost game
// and one of the files that GET /api/lost-games names for it. It is looked at
// anew, so a game that is there again, or a file that is gone, is refused.
let joiningGames = Promise.resolve();
function joinLostGame(req, res) {
  readJsonBody(req, res, MAX_SETTINGS_BODY_BYTES, '/api/lost-games/join', (payload) => {
    const gameOf = (value) => (libraryState.createGameKey(value?.systemId, value?.romPath) ? { systemId: value.systemId, romPath: value.romPath } : null);
    const [from, to] = [gameOf(payload?.from), gameOf(payload?.to)];
    if (!from || !to) return sendJson(res, 400, { error: 'from and to must be games', code: 'invalid-game' });
    const isGame = (wanted) => (game) => game.systemId === wanted.systemId && game.romPath === wanted.romPath;
    joiningGames = joiningGames.then(async () => {
      const { games } = await lostGames.find();
      if (!games.find(isGame(from))?.files.some(isGame(to))) {
        throw new JoinError('not-a-match', 'The game is not lost any more, or this file does not match it');
      }
      const result = await gameJoiner.join(from, to);
      gameFingerprints.schedule();
      sendJson(res, 200, result);
    }).catch((error) => {
      const status = JOIN_ERROR_STATUS[error?.code];
      if (!status) console.error('/api/lost-games/join error:', error);
      if (!res.headersSent && !res.destroyed) {
        sendJson(res, status || 500, { error: status ? error.message : 'the game could not be joined', code: error?.code || 'server-error' });
      }
    });
  });
}

// What can give a game something to lose, or take it away.
const OWN_GAMES_API = /^\/api\/(?:library-state|collections|settings|saves)(?:\/|$)/;

// ---------- BIOS verification (biosCheck.js, read-only) ----------

// An assembled BIOS (Phase 7.4a): built in memory from the files in
// games/bios/ (biosCheck.js pack); 404 when the file needs no assembly (it
// is served as it is from /games/bios/) or is not a BIOS of the manifest.
// EmulatorJS asks with HEAD first (for the size), then GET.
function getBiosPack(req, res, fileName) {
  let data;
  try {
    data = biosChecker.pack(fileName);
  } catch (error) {
    console.error('BIOS pack error:', error);
    return sendJson(res, 500, { error: 'BIOS could not be assembled' });
  }
  if (!data) return sendJson(res, 404, { error: 'no assembled BIOS of that name' });
  res.writeHead(200, {
    'Content-Type': fileName.toLowerCase().endsWith('.zip') ? 'application/zip' : 'application/octet-stream',
    'Content-Length': data.length,
    'Cache-Control': 'no-store',
  });
  res.end(req.method === 'HEAD' ? undefined : data);
}

// Full report, or with ?system=<id> only that system, its BIOS file and the
// hints about that file.
function getBios(req, res) {
  const params = new URLSearchParams(req.url.split('?')[1] || '');
  let report;
  try {
    report = biosChecker.check();
  } catch (error) {
    console.error('BIOS check error:', error);
    return sendJson(res, 500, { error: 'BIOS check failed' });
  }
  const systemId = params.get('system');
  if (!systemId) return sendJson(res, 200, report);
  const system = report.systems[systemId] || null;
  sendJson(res, 200, {
    verified: report.verified,
    system,
    file: system ? report.files.find((file) => file.file === system.file) : null,
    hints: system ? report.hints.filter((hint) => hint.file === system.file) : [],
  });
}

// Where the arcade core finds each game's scores in memory: the user's own
// file from games/bios/, else the one that comes with Lobby240p (MAME's).
function getHiscoreDat(res) {
  let data;
  try {
    data = biosChecker.hiscoreDat() || fs.readFileSync(HISCORE_DAT_PATH);
  } catch (error) {
    console.error('hiscore.dat error:', error);
    return sendJson(res, 500, { error: 'hiscore.dat could not be read' });
  }
  sendBinary(res, data, 'application/octet-stream');
}

// ---------- save states and save files (saves/, saveStore.js) ----------

const SAVE_ERROR_STATUS = Object.freeze({
  'invalid-game': 400, 'invalid-id': 400, 'invalid-kind': 400, 'invalid-content': 400,
  'not-found': 404, 'cancelled': 408, 'damaged-index': 409, 'unsafe-path': 409, 'too-large': 413,
});

function sendSaveError(res, error, label) {
  const status = SAVE_ERROR_STATUS[error?.code];
  if (!status || status === 409) console.error(`${label} error:`, error);
  if (res.headersSent || res.writableEnded) return;
  sendJson(res, status || 500, {
    error: error instanceof SaveStoreError || status ? error.message : 'save data could not be processed',
    code: error?.code || 'server-error',
  });
}

function sendBinary(res, data, contentType) {
  res.writeHead(200, { 'Content-Type': contentType, 'Content-Length': data.length, 'Cache-Control': 'no-store' });
  res.end(data);
}

function splitBatteryBody(body, listBytes) {
  let list = null;
  try {
    list = JSON.parse(body.toString('utf8', 0, listBytes));
  } catch (error) {
    // Refused below.
  }
  if (!Array.isArray(list) || !list.every((item) => Array.isArray(item) && Number.isSafeInteger(item[1]) && item[1] >= 0) ||
      list.reduce((sum, item) => sum + item[1], listBytes) !== body.length) {
    throw new SaveStoreError('invalid-content', 'The file list does not match the body');
  }
  let offset = listBytes;
  return list.map(([name, bytes]) => {
    offset += bytes;
    return { name, data: body.subarray(offset - bytes, offset) };
  });
}

// Query: system, rom (raw /games/… path), plus id / kind / keep / name.
function handleSaves(req, res, requestPath) {
  const params = new URLSearchParams(req.url.split('?')[1] || '');
  const systemId = params.get('system') || '';
  const romPath = params.get('rom') || '';
  const id = params.get('id');
  const label = `${req.method} ${requestPath}`;
  const run = (fn) => Promise.resolve().then(fn).catch((error) => sendSaveError(res, error, label));
  // From a device only for a game it can have from here (createDeviceGameCheck).
  const requireKnownGame = () => {
    let state = null;
    try { state = libraryState.normalizeStoredState(JSON.parse(dataStore.readText('settings', LIBRARY_STATE_FILE))); } catch (error) { /* none, or damaged */ }
    if (createDeviceGameCheck(state)(systemId, romPath)) return;
    const { states, savs, battery } = saveStore.list(systemId, romPath);
    if (states.length + savs.length + battery.length === 0) throw new SaveStoreError('not-found', 'Game not found in the library');
  };
  // States and exported files are taken only for a game that is in the library.
  const requireGame = () => {
    if (!isOwner(req)) requireKnownGame();
    if (!libraryFileExists(romPath)) throw new SaveStoreError('not-found', 'Game not found in the library');
  };

  if (requestPath === '/api/saves') {
    if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
    return run(() => sendJson(res, 200, saveStore.list(systemId, romPath)));
  }

  if (requestPath === '/api/saves/state') {
    if (req.method === 'GET') return run(async () => sendBinary(res, await saveStore.readState(systemId, romPath, id), 'application/octet-stream'));
    if (req.method === 'DELETE') return run(async () => sendJson(res, 200, await saveStore.deleteState(systemId, romPath, id)));
    if (req.method !== 'POST') return methodNotAllowed(res, ['GET', 'POST', 'DELETE']);
    // Body: the screenshot bytes (X-Screenshot-Bytes, X-Screenshot-Type)
    // followed by the state bytes.
    const screenshotBytes = Number(req.headers['x-screenshot-bytes'] || 0);
    if (!Number.isSafeInteger(screenshotBytes) || screenshotBytes < 0 || screenshotBytes > MAX_SCREENSHOT_BYTES) {
      req.resume();
      return sendJson(res, 400, { error: 'invalid screenshot size', code: 'invalid-content' });
    }
    return readBinaryBody(req, res, MAX_STATE_BODY_BYTES + screenshotBytes, label, async (body) => {
      requireGame();
      if (body.length <= screenshotBytes) throw new SaveStoreError('invalid-content', 'Empty state');
      const result = await saveStore.saveState(systemId, romPath, {
        kind: params.get('kind') || 'manual',
        name: params.get('name') || '',
        // (How many older states stay is not for a device to say.)
        keep: isOwner(req) ? params.get('keep') : keepStatesFor(systemId, romPath),
        ejsVersion: params.get('ejs') || null,
        core: params.get('core') || null,
        cheats: params.get('cheats') === '1',
        screenshot: screenshotBytes > 0 ? body.subarray(0, screenshotBytes) : null,
        screenshotType: screenshotBytes > 0 ? String(req.headers['x-screenshot-type'] || '') : null,
        state: body.subarray(screenshotBytes),
      });
      sendJson(res, 200, result);
    });
  }

  if (requestPath === '/api/saves/screenshot') {
    if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
    return run(() => {
      const { data, mime } = saveStore.readScreenshot(systemId, romPath, id);
      sendBinary(res, data, mime);
    });
  }

  if (requestPath === '/api/saves/sav') {
    if (req.method === 'GET') return run(() => sendBinary(res, saveStore.readSav(systemId, romPath, id).data, 'application/octet-stream'));
    if (req.method !== 'POST') return methodNotAllowed(res, ['GET', 'POST']);
    return readBinaryBody(req, res, MAX_SAV_BODY_BYTES, label, async (body) => {
      requireGame();
      sendJson(res, 200, await saveStore.saveSav(systemId, romPath, {
        data: body, fileName: params.get('file') || '', name: params.get('name') || '',
      }));
    });
  }

  // The game's own saves. POST body: [[name, bytes], …] as JSON
  // (X-List-Bytes long), then those files one after another.
  if (requestPath === '/api/saves/battery') {
    if (req.method === 'GET') {
      return run(() => sendBinary(res, saveStore.readBattery(systemId, romPath, id, Number(params.get('file') || 0)), 'application/octet-stream'));
    }
    if (req.method !== 'POST') return methodNotAllowed(res, ['GET', 'POST']);
    // Also for a game that is not there now: its drive was taken out, while
    // the browser holds the only copy of its last save.
    return readBinaryBody(req, res, MAX_BATTERY_BODY_BYTES, label, async (body) => {
      if (!isOwner(req)) requireKnownGame();
      if (!isLibraryFilePath(romPath)) requireGame();
      sendJson(res, 200, await saveStore.saveBattery(systemId, romPath, {
        // A start waits only so long. That a request was given up meanwhile
        // (the server was busy) is seen when its connection is read once more.
        cancelled: async () => {
          for (let turn = 0; turn < 2; turn++) await new Promise((resolve) => setImmediate(resolve));
          return req.socket.destroyed;
        },
        files: splitBatteryBody(body, Number(req.headers['x-list-bytes']) || 0),
        id,
        at: Number(params.get('at')) || null,
        name: params.get('name') || '',
      }));
    });
  }

  if (requestPath === '/api/saves/battery/use') {
    if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
    req.resume();
    return run(async () => sendJson(res, 200, await saveStore.useBattery(systemId, romPath, id)));
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  return res.end('404 Not Found');
}

// URL prefix → directory for static serving. Everything else is not served.
function staticRootFor(requestPath) {
  for (const [prefix, root] of [
    ['/system', SYSTEM_DIR],
    ['/games/demo/media', DEMO_MEDIA_DIR],
    ['/games/demo/roms', DEMO_ROMS_DIR],
    ['/games', GAMES_DIR],
    ['/runtime/emulatorjs', EMULATORJS_DIR],
  ]) {
    if (requestPath === prefix || requestPath.startsWith(`${prefix}/`)) return { prefix, root };
  }
  return null;
}

// { filePath, anchor, library } for a static URL path, or null. /games/ paths
// go through mapGamesTarget (library folders, the demo).
function resolveStaticTarget(requestPath) {
  const match = staticRootFor(requestPath);
  if (!match) return null;
  if (match.prefix.startsWith('/games')) {
    const target = safeJoin(GAMES_DIR, requestPath.slice('/games'.length));
    const location = target && mapGamesTarget(target);
    if (!location || hasHiddenPathSegment(location.root, location.filePath)) return null;
    return { filePath: location.filePath, anchor: location.anchor, library: true };
  }
  const target = safeJoin(match.root, requestPath.slice(match.prefix.length));
  if (!target || hasHiddenPathSegment(match.root, target)) return null;
  return { filePath: target, anchor: trustAnchorFor(match.root), library: false };
}

function resolveStaticPath(requestPath) {
  return resolveStaticTarget(requestPath)?.filePath || null;
}

function methodNotAllowed(res, allowedMethods) {
  res.writeHead(405, {
    Allow: allowedMethods.join(', '),
    'Content-Type': 'text/plain; charset=utf-8',
  });
  res.end('405 Method Not Allowed');
}

// The server answers only to its own name and its own pages (security.md):
// - Host must be 127.0.0.1 or localhost, so a web page whose own domain is
//   made to point at 127.0.0.1 (DNS rebinding) is refused;
// - an /api/ request, and any request that is not GET or HEAD, must come from
//   a page of this server: a browser marks one from another site with
//   Sec-Fetch-Site or an Origin of that site (other programs send neither).
const LOCAL_HOSTNAMES = new Set(['127.0.0.1', 'localhost']);

function hostAllowed(req) {
  const match = /^([^:]+)(?::\d+)?$/.exec(String(req.headers.host || ''));
  return !!match && LOCAL_HOSTNAMES.has(match[1].toLowerCase());
}

function fromOtherSite(req) {
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin' && site !== 'none') return true;
  const origin = req.headers.origin;
  const scheme = req.socket.encrypted ? 'https' : 'http';
  return origin !== undefined && origin.toLowerCase() !== `${scheme}://${String(req.headers.host).toLowerCase()}`;
}

// Whose request it is (accessPolicy.js). One without a role is not the owner's.
const requestRoles = new WeakMap();
function isOwner(req) {
  return requestRoles.get(req) === accessPolicy.OWNER;
}

// Everything that reaches the listener on 127.0.0.1 is the owner's.
const server = http.createServer((req, res) => handleRequest(req, res, accessPolicy.OWNER));
server.on('upgrade', (req, socket, head) => handleUpgrade(req, socket, head, accessPolicy.OWNER));

// isOwnHost(req): that the request names this server's own address.
function handleRequest(req, res, role, isOwnHost = hostAllowed) {
  requestRoles.set(req, role);
  try {
    const requestPath = (req.url || '').split('?')[0];

    if (!isOwnHost(req)) {
      res.writeHead(421, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('421 Misdirected Request: this is not the address of Lobby240p');
    }
    const writes = req.method !== 'GET' && req.method !== 'HEAD';
    // (player.html is checked the same way in serveStatic, by the file it
    // resolves to.)
    if ((writes || requestPath.startsWith('/api/')) && fromOtherSite(req)) {
      req.resume();
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('403 Forbidden: requests from other sites are refused');
    }
    // A browser that tries https:// first finds the controller's page there too.
    if (requestPath === accessPolicy.PAD_ADDRESS && !writes && (role === accessPolicy.VISITOR || role === accessPolicy.DEVICE)) {
      res.writeHead(302, { Location: `http://${req.headers.host}${accessPolicy.PAD_ADDRESS}`, 'Cache-Control': 'no-store' });
      return res.end();
    }
    if (!accessPolicy.mayRequest(role, req.method, req.url)) {
      req.resume();
      if (role === accessPolicy.PLAIN) return sendJson(res, 403, { error: 'Lobby240p answers here over https:// only', code: 'needs-https' });
      return role === accessPolicy.DEVICE
        ? sendJson(res, 403, { error: 'only the computer that runs Lobby240p may do this', code: 'owner-only' })
        : sendJson(res, 401, { error: 'this device is not paired', code: 'not-paired' });
    }

    if (requestPath === '/' || requestPath === '') {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        return methodNotAllowed(res, ['GET', 'HEAD']);
      }
      res.writeHead(302, { Location: '/system/' });
      return res.end();
    }

    if (requestPath === '/api/systems') {
      if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
      return listSystems(req, res);
    }

    // Batch check whether each gamelist.xml entry's ROM file actually exists
    // on disk. The client silently drops entries that are not found, so a
    // gamelist may describe a larger collection than the files present.
    if (requestPath === '/api/exists') {
      if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
      return checkExists(req, res);
    }

    // Which game each file is: its name, genre and number of players.
    if (requestPath === '/api/lost-games') {
      if (req.method === 'GET') return getLostGames(req, res);
      return methodNotAllowed(res, ['GET']);
    }

    if (requestPath === '/api/lost-games/join') {
      if (req.method === 'POST') return joinLostGame(req, res);
      return methodNotAllowed(res, ['POST']);
    }

    if (requestPath === '/api/recognize') {
      if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
      return recognizeGames(req, res);
    }

    if (requestPath === '/api/cheats') {
      if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
      return getCheats(req, res);
    }

    if (requestPath === '/api/cheats/count') {
      if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
      return countCheats(req, res);
    }

    if (requestPath === '/api/cheats/install') {
      if (req.method === 'GET') return sendJson(res, 200, { job: cheatInstaller.status().job });
      if (req.method === 'POST') return postCheatInstall(req, res);
      return methodNotAllowed(res, ['GET', 'POST']);
    }

    if (requestPath === '/api/runtime/install') {
      if (req.method === 'GET') return sendJson(res, 200, { job: runtimeInstaller.status() });
      if (req.method === 'POST') return startRuntimeInstall(req, res);
      if (req.method === 'DELETE') return sendJson(res, 200, { cancelled: runtimeInstaller.cancel(), job: runtimeInstaller.status() });
      return methodNotAllowed(res, ['GET', 'POST', 'DELETE']);
    }

    if (requestPath === '/api/runtime/releases') {
      if (req.method === 'GET') return sendJson(res, 200, { releases: releaseChecker.stored() });
      if (req.method === 'POST') return checkRuntimeReleases(req, res);
      return methodNotAllowed(res, ['GET', 'POST']);
    }

    if (requestPath === '/api/runtime') {
      if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
      return getRuntime(req, res);
    }

    if (requestPath === '/api/about') {
      if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
      return sendJson(res, 200, aboutInfo.read());
    }

    if (requestPath === '/api/update') {
      if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
      return sendJson(res, 200, appUpdater.status());
    }

    if (requestPath === '/api/update/check') {
      if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
      return checkForUpdate(req, res);
    }

    if (requestPath === '/api/update/install') {
      if (req.method === 'POST') return startUpdate(req, res);
      if (req.method === 'DELETE') return sendJson(res, 200, appUpdater.cancel());
      return methodNotAllowed(res, ['POST', 'DELETE']);
    }

    if (requestPath === '/api/update/restart') {
      if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
      return restartWith(req, res);
    }

    if (requestPath === '/api/pair') {
      if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
      return postPair(req, res);
    }

    if (requestPath === '/api/lan') {
      if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
      return sendJson(res, 200, lan.status());
    }

    if (requestPath === '/api/devices') {
      if (req.method === 'GET') return sendJson(res, 200, pairing.status());
      if (req.method === 'DELETE') return removeDevice(req, res);
      return methodNotAllowed(res, ['GET', 'DELETE']);
    }

    // The code on the server's screen: a new one, or none any more.
    if (requestPath === '/api/devices/pairing') {
      if (req.method === 'POST') {
        req.resume();
        return runPairing(res, () => sendJson(res, 200, pairing.start()));
      }
      if (req.method === 'DELETE') {
        pairing.stop();
        return sendJson(res, 200, pairing.status());
      }
      return methodNotAllowed(res, ['POST', 'DELETE']);
    }

    if (requestPath === '/api/demo') {
      if (req.method === 'GET') return sendJson(res, 200, demoLibrary.status());
      if (req.method === 'POST') return postDemo(req, res);
      return methodNotAllowed(res, ['GET', 'POST']);
    }

    if (!['GET', 'HEAD'].includes(req.method) && OWN_GAMES_API.test(requestPath)) {
      res.once('finish', () => { if (res.statusCode < 300) gameFingerprints.schedule(); });
    }

    if (requestPath === '/api/collections') {
      if (req.method === 'GET') return getCollections(req, res);
      if (req.method === 'PUT') return putCollections(req, res);
      return methodNotAllowed(res, ['GET', 'PUT']);
    }

    if (requestPath === '/api/library-state/changes') {
      if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
      return postLibraryStateChanges(req, res);
    }

    if (requestPath === '/api/library-state') {
      if (req.method === 'GET') return getLibraryState(req, res);
      if (req.method === 'PUT') return putLibraryState(req, res);
      return methodNotAllowed(res, ['GET', 'PUT']);
    }

    if (requestPath === '/api/settings') {
      if (req.method === 'GET') return getSettings(req, res);
      if (req.method === 'PUT') return putSettings(req, res);
      return methodNotAllowed(res, ['GET', 'PUT']);
    }
    if (requestPath === '/api/settings/reset') {
      if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
      return resetSettings(req, res);
    }

    if (requestPath === '/api/bios') {
      if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
      return getBios(req, res);
    }

    if (requestPath === '/api/hiscore.dat') {
      if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
      return getHiscoreDat(res);
    }

    if (requestPath.startsWith('/api/bios/pack/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return methodNotAllowed(res, ['GET', 'HEAD']);
      let fileName;
      try {
        fileName = decodeURIComponent(requestPath.slice('/api/bios/pack/'.length));
      } catch (error) {
        return sendJson(res, 400, { error: 'bad file name' });
      }
      return getBiosPack(req, res, fileName);
    }

    if (requestPath === '/api/saves' || requestPath.startsWith('/api/saves/')) {
      return handleSaves(req, res, requestPath);
    }

    // SETTINGS → LIBRARY FOLDERS: without ?path= the places to start from
    // and the chosen folders' state, with it the folders inside a folder;
    // ?chosen only the state (the launcher's start and LOOK AGAIN: looking
    // at the drives can be slow, a lost network drive on Windows). With
    // ?for=cheats a folder also says which cheat files are in it.
    if (requestPath === '/api/folders') {
      if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
      const params = new URLSearchParams(req.url.split('?')[1] || '');
      if (!params.has('path')) {
        // Asking looks again: a stick may have been plugged in.
        libraryFolders.reload();
        if (params.has('chosen')) {
          const chosen = libraryFolders.report();
          return sendJson(res, 200, { chosen: isOwner(req) ? chosen : accessPolicy.chosenFoldersForDevice(chosen) });
        }
        return folderBrowser.places().then((places) => {
          sendJson(res, 200, { places, chosen: libraryFolders.report(), systems: folderBrowser.systemChoices() });
        }).catch((error) => {
          console.error('GET /api/folders error:', error);
          if (!res.headersSent) sendJson(res, 500, { error: 'the folders could not be read' });
        });
      }
      return folderBrowser.browse(params.get('path')).then(async (listing) => {
        if (params.get('for') === 'cheats') listing.about.cheats = await cheatLibrary.look(listing.path);
        sendJson(res, 200, listing);
      }).catch((error) => {
        if (error instanceof FolderBrowserError) return sendJson(res, FOLDER_ERROR_STATUS[error.code] || 404, { error: error.message, code: error.code });
        console.error('GET /api/folders?path error:', error);
        if (!res.headersSent) sendJson(res, 500, { error: 'the folder could not be read' });
      });
    }

    // For systems without a gamelist.xml: scan the folder and build a
    // synthetic game list from file names.
    if (requestPath === '/api/scan-folder') {
      if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
      const params = new URLSearchParams(req.url.split('?')[1] || '');
      return scanFolder(req, res, params.get('system') || '');
    }

    if (requestPath.startsWith('/api/')) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('404 Not Found');
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return methodNotAllowed(res, ['GET', 'HEAD']);
    }

    let staticRequestPath = accessPolicy.pageFor(role, requestPath);
    if (staticRequestPath.endsWith('/')) staticRequestPath += 'index.html';
    // Browsers ask for /favicon.ico on pages that name no icon.
    if (staticRequestPath === '/favicon.ico') staticRequestPath = '/system/img/icons/favicon.ico';

    const target = resolveStaticTarget(staticRequestPath);
    if (!target) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('404 Not Found');
    }

    serveStatic(req, res, target);
  } catch (err) {
    console.error('Request handling error (server keeps running):', err);
    if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain' });
    res.end('500 Internal Server Error');
  }
}

function openBrowser(url) {
  let command;
  let args;
  if (process.platform === 'win32') {
    command = 'cmd.exe';
    args = ['/c', 'start', '', url];
  } else if (process.platform === 'darwin') {
    command = 'open';
    args = [url];
  } else {
    command = 'xdg-open';
    args = [url];
  }

  try {
    const child = spawn(command, args, { detached: true, stdio: 'ignore' });
    child.once('error', (error) => {
      console.warn(`Server is running, but the browser could not be opened: ${error.message}`);
    });
    child.unref();
  } catch (error) {
    console.warn(`Server is running, but the browser could not be opened: ${error.message}`);
  }
}

// Started by system/start.js, which can start it again and stops with it.
function startedByStarter() {
  return process.env.LOBBY240P_STARTER === '1' && typeof process.send === 'function' && process.connected;
}

function startServer() {
  const url = `http://${HOST}:${PORT}/`;
  const handleStartupError = (error) => {
    process.exitCode = 1;
    if (error?.code === 'EADDRINUSE') {
      console.error(`Lobby240p could not start: port ${HOST}:${PORT} is already in use.`);
      process.exitCode = EXIT_PORT_IN_USE;
    } else {
      console.error(`Lobby240p listen error: ${error?.message || error}`);
    }
  };

  server.once('error', handleStartupError);
  try {
    server.listen(PORT, HOST, () => {
      server.removeListener('error', handleStartupError);
      console.log(`Lobby240p server running: ${url}`);
      console.log(`Archive root: ${ARCHIVE_ROOT}`);
      if (startedByStarter()) process.send({ type: 'listening' });
      lanAllowed = true;
      applyLan();
      appUpdater.started();
      gameFingerprints.schedule({ all: true });
      if (process.env.LOBBY240P_OPEN_BROWSER === '1') openBrowser(url);
    });
  } catch (error) {
    server.removeListener('error', handleStartupError);
    handleStartupError(error);
  }
}

// Last-resort safety net: expected request/stream/startup errors are handled
// by their owners. This handler is only a historical defense-in-depth layer.
if (require.main === module) {
  process.on('uncaughtException', (err) => {
    console.error('Unexpected error (last-resort safety net):', err);
  });

  if (startedByStarter()) {
    // start.js is gone (killed, its window closed): no server stays behind.
    process.on('disconnect', () => process.exit());
    process.channel?.unref?.();
  }

  startServer();
}

module.exports = {
  server,
  handleRequest,
  handleNetworkRequest,
  handlePlainRequest,
  handlePlainUpgrade,
  controllers,
  networkRole,
  HOST,
  ARCHIVE_ROOT,
  DATA_ARCHIVE_ROOT,
  GAMES_DIR,
  ROMS_DIR,
  dataStore,
  RUNTIME_DIR,
  EMULATORJS_MANIFEST_DIR,
  runtimeInventory,
  runtimeInstaller,
  saveStore,
  gameFingerprints,
  MAX_STATE_BODY_BYTES,
  MAX_SCREENSHOT_BYTES,
  MAX_SAV_BODY_BYTES,
  OFFLINE_PLAYER_CSP,
  MAX_EXISTS_BODY_BYTES,
  MAX_EXISTS_PATHS,
  SETTINGS_FILE,
  MAX_SETTINGS_BODY_BYTES,
  MAX_SETTINGS_CHANGES,
  LIBRARY_STATE_FILE,
  COLLECTIONS_FILE,
  MAX_LIBRARY_STATE_BODY_BYTES,
  isPathContained,
  safeJoin,
  safeJoinRaw,
  isPathSymlinkFree,
  parseByteRange,
  createStaticValidators,
  matchesIfNoneMatch,
  isNotModified,
  findLibraryFiles,
  discoverRomFiles,
  resolveStaticPath,
  libraryFileExists,
  pipeFile,
  startServer,
};
