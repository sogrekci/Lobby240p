// Library data: system list validation, per-system game loading and caching,
// gamelist ROM existence checks and the filesystem-scan fallback. Returns data
// objects; rendering belongs to systemView.js.

function validateSystemsPayload(payload) {
  if (!Array.isArray(payload) || !payload.every((system) => (
    system && typeof system === 'object' &&
    typeof system.id === 'string' && system.id.length > 0 &&
    typeof system.hasGamelist === 'boolean' &&
    typeof system.hasGames === 'boolean'
  ))) {
    throw createLoadError('shape', 'System list has an unexpected shape');
  }
  return payload;
}

// Every game object knows the system folder it comes from: a collection
// card (Phase 7.1) mixes systems, so the core, BIOS, settings and saves of a
// game follow its own system (activeGameSystemId in appState.js).
function stampGameSystem(entry, systemId) {
  for (const game of entry?.games || []) {
    if (game && typeof game === 'object' && !game.systemId) game.systemId = systemId;
  }
  return entry;
}

function loadSystemGames(systemId) {
  if (state.cache[systemId]) return Promise.resolve(state.cache[systemId]).then((entry) => stampGameSystem(entry, systemId));

  const loadPromise = loadSystemGamesUncached(systemId).then(
    (entry) => {
      stampGameSystem(entry, systemId);
      if (state.cache[systemId] === loadPromise) state.cache[systemId] = entry;
      return entry;
    },
    (error) => {
      if (state.cache[systemId] === loadPromise) delete state.cache[systemId];
      throw error;
    }
  );
  state.cache[systemId] = loadPromise;
  return loadPromise;
}

async function loadSystemGamesUncached(systemId) {
  const sysMeta = librarySystems().find((s) => s.id === systemId);
  if (!sysMeta) {
    return {
      games: [],
      source: 'unknown',
      error: { kind: 'system', message: 'SYSTEM METADATA DISAPPEARED.', canScan: false },
    };
  }

  if (sysMeta.hasGamelist) {
    const systemUrlBase = systemFolderUrl(sysMeta);
    let xmlText;
    try {
      const xmlRes = await fetch(`${systemUrlBase}/gamelist.xml`);
      if (!xmlRes.ok) {
        throw createLoadError('gamelist-http', `Gamelist request failed (HTTP ${xmlRes.status})`);
      }
      xmlText = await xmlRes.text();
    } catch (error) {
      return {
        games: [],
        source: 'gamelist',
        error: {
          kind: error.kind || 'gamelist-fetch',
          message: 'GAMELIST COULD NOT BE LOADED — SCAN THE FOLDER INSTEAD?',
          cause: error,
          canScan: true,
        },
      };
    }

    let parsed;
    try {
      parsed = parseGamelist(xmlText, systemUrlBase);
    } catch (error) {
      return {
        games: [],
        source: 'gamelist',
        error: {
          kind: 'gamelist-parse',
          message: 'THIS GAMELIST IS BUSTED — SCAN THE FOLDER INSTEAD?',
          cause: error,
          canScan: true,
        },
      };
    }

    try {
      return { games: await filterToExistingRoms(parsed), source: 'gamelist', error: null };
    } catch (error) {
      return {
        games: [],
        source: 'gamelist',
        error: {
          kind: 'exists',
          message: 'ROM CHECK FAILED — SCAN THE FOLDER INSTEAD?',
          cause: error,
          canScan: true,
        },
      };
    }
  }

  // No gamelist.xml: the server scans the folder and builds a synthetic game
  // list from file names (name = file name, plus matching image/video).
  try {
    const scan = await requestSystemScan(systemId);
    return { games: scan.games, source: 'scan', error: null, scanDiagnostics: scan.diagnostics };
  } catch (error) {
    return {
      games: [],
      source: 'scan',
      error: {
        kind: 'scan',
        message: 'FOLDER SCAN FAILED — CHECK THE ROM FOLDER AND TRY AGAIN.',
        cause: error,
        canScan: false,
      },
    };
  }
}

function normalizeScanDiagnostics(value) {
  const safe = (number) => Number.isSafeInteger(number) && number >= 0 ? number : 0;
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ignoredFiles: 0, unsupportedFiles: 0, unreadableFolders: 0 };
  }
  return {
    ignoredFiles: safe(value.ignoredFiles),
    unsupportedFiles: safe(value.unsupportedFiles),
    unreadableFolders: safe(value.unreadableFolders),
  };
}

async function requestSystemScan(systemId) {
  const response = await fetch(`/api/scan-folder?system=${encodeURIComponent(systemId)}`);
  const payload = await readJsonResponse(response, 'Folder scan');
  if (!payload || typeof payload !== 'object' || !Array.isArray(payload.games) ||
      !payload.games.every((game) => (
        game && typeof game === 'object' &&
        typeof game.name === 'string' &&
        typeof game.romPath === 'string'
      ))) {
    throw createLoadError('shape', 'Folder scan returned an unexpected response');
  }
  return { games: payload.games, diagnostics: normalizeScanDiagnostics(payload.diagnostics) };
}

async function scanSystemFolder(systemId) {
  return (await requestSystemScan(systemId)).games;
}

async function checkExistingPaths(paths) {
  const uniquePaths = [...new Set(paths.filter((path) => typeof path === 'string' && path.length > 0))];
  if (uniquePaths.length === 0) return {};
  const existsMap = {};

  for (let i = 0; i < uniquePaths.length; i += EXISTS_CHUNK) {
    const chunk = uniquePaths.slice(i, i + EXISTS_CHUNK);
    try {
      const res = await fetch('/api/exists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paths: chunk }),
      });
      const result = await readJsonResponse(res, 'ROM existence check');
      if (!result || typeof result !== 'object' || Array.isArray(result) ||
          !chunk.every((path) => typeof result[path] === 'boolean')) {
        throw createLoadError('shape', 'ROM existence check returned an unexpected response');
      }
      Object.assign(existsMap, result);
    } catch (e) {
      throw createLoadError('exists', 'ROM existence check failed', e);
    }
  }

  return existsMap;
}

async function filterToExistingRoms(games) {
  const withPath = games.filter((g) => !!g.romPath);
  if (withPath.length === 0) return [];
  const existsMap = await checkExistingPaths(withPath.map((g) => g.romPath));

  return withPath.filter((g) => existsMap[g.romPath] === true);
}

// ---------- library state persistence (settings/library-state.json) ----------
//
// LobbyLibraryState stays synchronous: it reads and writes a JSON string
// through a storage object. The launcher installs libraryStateStorage, which
// keeps that string in memory and sends what changed in it to the server
// shortly after each change (saves are coalesced and serialized). The server
// puts the changes into its file, so launchers in several browsers can be used
// side by side (1.3). localStorage is used only to
// import state from older versions and as a temporary fallback when the
// server cannot save; both are merged back into the server file, never lost.

const LIBRARY_STATE_SAVE_DELAY_MS = 300;
const libraryStateSync = {
  memory: null,        // JSON text of the current state
  base: null,          // the state this page and the server have in common
  unanswered: null,    // { id, changes, state }: sent, but no answer came
  mode: 'loading',     // loading | server | local (server unusable: browser only)
  saveTimer: null,
  saving: Promise.resolve(),
  pendingBeforeLoad: false,
  failureReported: false,
  readError: null,     // set when settings/library-state.json exists but is unusable
  revision: null,      // of the file that base was read from or saved to
};

// The server refused to save the collections (412): another tab or browser
// saved them since this page read them. This page's copy is stale; it stops
// saving and shows OPEN IN ANOTHER TAB OR BROWSER (tabGuard.release, which
// first sends changes of the library state that still wait).
function stopOnSaveConflict(label) {
  console.warn(`${label}: the file changed in another tab or browser; this page stops saving.`);
  tabGuard.release();
}

function revisionHeaders(revision) {
  return typeof revision === 'string' && revision ? { 'If-Match': `"${revision}"` } : {};
}

function browserLocalStorage() {
  try {
    return window.localStorage || null;
  } catch (error) {
    return null;
  }
}

function writeLibraryStateFallback(text) {
  try {
    browserLocalStorage()?.setItem(LobbyLibraryState.STORAGE_KEY, text);
  } catch (error) {
    // Nothing else can be done; the in-memory state still works this session.
  }
}

const libraryStateStorage = {
  getItem(key) {
    return key === LobbyLibraryState.STORAGE_KEY ? libraryStateSync.memory : null;
  },
  setItem(key, value) {
    if (key !== LobbyLibraryState.STORAGE_KEY) return;
    libraryStateSync.memory = String(value);
    if (isDevicePage()) keepDeviceSelection(libraryStateSync.memory);
    scheduleLibraryStateSave();
  },
  removeItem(key) {
    if (key === LobbyLibraryState.STORAGE_KEY) libraryStateSync.memory = null;
  },
};

if (typeof LobbyLibraryState.setStorage === 'function') {
  LobbyLibraryState.setStorage(libraryStateStorage);
}

function scheduleLibraryStateSave() {
  if (!tabGuard.isActive()) return;
  if (libraryStateSync.mode === 'loading') {
    libraryStateSync.pendingBeforeLoad = true;
    return;
  }
  clearTimeout(libraryStateSync.saveTimer);
  libraryStateSync.saveTimer = setTimeout(() => flushLibraryState(), LIBRARY_STATE_SAVE_DELAY_MS);
}

// Sends one save and takes over its answer: the file may hold what other
// pages changed, and this page may have changed more meanwhile.
async function sendLibraryStateChanges(save, keepalive) {
  const response = await fetch('/api/library-state/changes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: save.id, revision: libraryStateSync.revision, changes: save.changes }),
    keepalive,
  });
  const saved = await readJsonResponse(response, 'Library state save');
  const fileState = saved?.state ? LobbyLibraryState.normalizeStoredState(saved.state) : save.state;
  const later = LobbyLibraryState.diffStates(save.state, parseLibraryStateText(libraryStateSync.memory));
  // Where this page is stays its own, wherever another one went.
  libraryStateSync.base = { ...fileState, selection: save.state.selection };
  libraryStateSync.revision = typeof saved?.revision === 'string' ? saved.revision : null;
  libraryStateSync.unanswered = null;
  if (saved?.state) libraryStateSync.memory = JSON.stringify(LobbyLibraryState.applyChanges(libraryStateSync.base, later));
}

// What is to be saved now, or null. (No crypto.randomUUID: a page at a LAN
// address over HTTP has none.)
function nextLibraryStateSave() {
  const now = parseLibraryStateText(libraryStateSync.memory);
  const changes = LobbyLibraryState.diffStates(libraryStateSync.base, now);
  if (!changes) return null;
  // A device's own place is not the computer's (deviceView.js).
  if (isDevicePage()) delete changes.selection;
  if (!changes.games.length && !('selection' in changes)) return null;
  const random = () => Math.random().toString(36).slice(2, 12).padEnd(10, '0');
  return { id: `${Date.now().toString(36)}-${random()}${random()}`, changes, state: now };
}

// Saves the changes now. Returns the serialized save chain; it resolves to
// true only when everything so far reached settings/library-state.json.
function flushLibraryState({ keepalive = false } = {}) {
  clearTimeout(libraryStateSync.saveTimer);
  libraryStateSync.saveTimer = null;
  // A newer tab owns the file now; this tab's copy is out of date (not even
  // the browser fallback is written: the newer tab would merge it back).
  if (!tabGuard.isActive()) return libraryStateSync.saving.then(() => false);
  if (libraryStateSync.memory === null || libraryStateSync.mode === 'loading') return libraryStateSync.saving.then(() => false);
  if (libraryStateSync.mode === 'local') {
    writeLibraryStateFallback(libraryStateSync.memory);
    return libraryStateSync.saving.then(() => false);
  }

  libraryStateSync.saving = libraryStateSync.saving.then(async () => {
    try {
      // One without an answer goes again as it was: the server knows its id
      // if it did arrive.
      if (libraryStateSync.unanswered) await sendLibraryStateChanges(libraryStateSync.unanswered, keepalive);
      const save = nextLibraryStateSave();
      if (save) {
        libraryStateSync.unanswered = save;
        await sendLibraryStateChanges(save, keepalive);
      }
      // Anything kept in the browser is now part of the server file.
      try { browserLocalStorage()?.removeItem(LobbyLibraryState.STORAGE_KEY); } catch (error) { /* cache only */ }
      if (libraryStateSync.failureReported) {
        libraryStateSync.failureReported = false;
        hideStatus('library-state');
      }
      return true;
    } catch (error) {
      writeLibraryStateFallback(libraryStateSync.memory);
      if (!libraryStateSync.failureReported) {
        libraryStateSync.failureReported = true;
        console.error('Library state could not be saved:', error);
        showStatus('PLAY HISTORY COULD NOT BE SAVED — IT IS KEPT IN THIS BROWSER FOR NOW.', { scope: 'library-state' });
      }
      return false;
    }
  });
  return libraryStateSync.saving;
}

function parseLibraryStateText(text) {
  if (!text) return null;
  try {
    return LobbyLibraryState.normalizeStoredState(JSON.parse(text));
  } catch (error) {
    return null;
  }
}

// Loads settings/library-state.json and merges any state left in this
// browser (from older versions or a failed save). Never throws. Read again
// with LOOK AGAIN: a change still waiting for its save is saved first, and
// one made while the file is read is newer than the file, so it stays. When
// the file cannot be read again, what is in memory stays.
async function loadLibraryState() {
  if (typeof LobbyLibraryState.setStorage !== 'function') return;
  const again = libraryStateSync.mode !== 'loading';
  const textBefore = libraryStateSync.memory;
  if (again) {
    if (libraryStateSync.saveTimer !== null) flushLibraryState();
    await libraryStateSync.saving;
  }
  let serverState = null;
  let serverUsable = false;
  try {
    const payload = await readJsonResponse(await fetch('/api/library-state'), 'Library state request');
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw createLoadError('shape', 'Library state response has an unexpected shape');
    }
    // (Its revision stays the old one, so the next save's answer has the state.)
    if (again && libraryStateSync.memory !== textBefore) return;
    if (typeof payload.readError === 'string' && payload.readError) {
      libraryStateSync.readError = payload.readError;
      // Damaged since: the changes go to this browser from now on, beside
      // all that was read before.
      if (again) {
        libraryStateSync.mode = 'local';
        if (libraryStateSync.memory !== null) writeLibraryStateFallback(libraryStateSync.memory);
      }
      showStatus(`LIBRARY STATE FILE IS DAMAGED — CHANGES ARE KEPT IN THIS BROWSER. ${whereToFix('SEE LIBRARY HEALTH.')}`, {
        scope: 'library-state',
      });
      if (again) return;
    } else {
      libraryStateSync.readError = null;
      libraryStateSync.revision = typeof payload.revision === 'string' ? payload.revision : null;
      serverState = payload.state ? LobbyLibraryState.normalizeStoredState(payload.state) : null;
      if (isDevicePage()) serverState = withDeviceSelection(serverState);
      serverUsable = true;
    }
  } catch (error) {
    console.warn('Library state unavailable; using this browser only.', error);
    if (again) return;
  }

  let localText = null;
  try {
    localText = browserLocalStorage()?.getItem(LobbyLibraryState.STORAGE_KEY) ?? null;
  } catch (error) {
    localText = null;
  }
  const localState = parseLibraryStateText(localText);
  const earlyState = libraryStateSync.pendingBeforeLoad ? parseLibraryStateText(libraryStateSync.memory) : null;

  let merged = LobbyLibraryState.mergeStates(serverState, localState);
  if (earlyState) merged = LobbyLibraryState.mergeStates(earlyState, merged);
  libraryStateSync.memory = JSON.stringify(merged);
  // (A save without an answer is in localState too, by its totals.)
  libraryStateSync.base = serverState;
  libraryStateSync.unanswered = null;
  libraryStateSync.mode = serverUsable ? 'server' : 'local';
  libraryStateSync.pendingBeforeLoad = false;

  // Import browser-only data into the file; otherwise nothing is written.
  if (localState || earlyState) flushLibraryState();
}

// Unsaved changes are sent when the page goes away.
// A change still waiting for its save is sent before a newer tab takes over.
tabGuard.onInactive(() => {
  if (libraryStateSync.saveTimer !== null) flushLibraryState();
});

window.addEventListener('pagehide', () => {
  if (libraryStateSync.saveTimer !== null) flushLibraryState({ keepalive: true });
});
