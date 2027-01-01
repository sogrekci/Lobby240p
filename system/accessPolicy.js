'use strict';

// Who may ask the server for what (1.3, LAN access; docs/security.md).
//
// The OWNER is the browser on the server's own computer and may do
// everything. A DEVICE is a paired one on the home network: it browses, plays,
// makes saves and changes Favorites. It gets only what is listed here, so a
// new route is closed to devices until someone decides otherwise. Everyone
// else is a VISITOR, who may only send a pairing code (pairing.js).

const OWNER = 'owner';
const DEVICE = 'device';
const VISITOR = 'visitor';

const always = () => true;

// '<method> <path>' → a check of the query's parameters.
const DEVICE_API = new Map(Object.entries({
  // The library
  'GET /api/systems': always,
  'GET /api/scan-folder': always,
  'POST /api/exists': always,
  'POST /api/recognize': always,
  // Only whether the chosen folders are there; never the folder browser.
  'GET /api/folders': (params) => params.has('chosen') && !params.has('path'),
  'GET /api/demo': always,
  'GET /api/collections': always,
  'GET /api/library-state': always,
  'POST /api/library-state/changes': always,
  // What a game needs to start
  'GET /api/settings': always,
  'GET /api/runtime': always,
  'GET /api/bios': (params) => !!params.get('system'), // not the full report
  'GET /api/hiscore.dat': always,
  'GET /api/cheats': (params) => params.has('rom'), // not the folder's state
  // Saves: nothing is deleted
  'GET /api/saves': always,
  'GET /api/saves/state': always,
  'POST /api/saves/state': always,
  'GET /api/saves/screenshot': always,
  'GET /api/saves/sav': always,
  'POST /api/saves/sav': always,
  'GET /api/saves/battery': always,
  'POST /api/saves/battery': always,
  'POST /api/saves/battery/use': always,
  // The version
  'GET /api/about': always,
}));

const VISITOR_API = new Set(['POST /api/pair']);

// url: the request's, with its query.
function mayRequest(role, method, url) {
  if (role === OWNER) return true;
  const [requestPath, query = ''] = String(url || '').split('?');
  if (role !== DEVICE) return VISITOR_API.has(`${method} ${requestPath}`);
  const reads = method === 'GET' || method === 'HEAD';
  // Files: what is served at all is decided by the server.
  if (requestPath !== '/api' && !requestPath.startsWith('/api/')) return reads;
  if (requestPath.startsWith('/api/bios/pack/')) return reads;
  const check = DEVICE_API.get(`${method} ${requestPath}`);
  return !!check && check(new URLSearchParams(query));
}

// ---------- answers without the computer's folder paths ----------

// GET /api/systems: also without folders that hold no games, which may be
// anything; the launcher shows none of them.
function systemsForDevice(systems) {
  return systems.filter((system) => system.hasGames || system.folder).map(({ path, ...system }) => system);
}

// GET /api/folders?chosen: whether they are there, not where.
function chosenFoldersForDevice({ library, systems }) {
  const plain = (folder) => ({ configured: '', available: folder.available, error: folder.error });
  return {
    library: library && { ...library, ...plain(library), systems: [], unknown: [] },
    systems: Object.fromEntries(Object.entries(systems).map(([id, folder]) => [id, plain(folder)])),
  };
}

// GET /api/settings. isFolder(key) says that a setting holds a path. Ignored
// lines are left out as a whole: they can hold anything.
function settingsForDevice(payload, isFolder) {
  return {
    ...payload,
    readError: payload.readError && 'Settings file could not be read',
    entries: payload.entries.filter((entry) => !isFolder(entry.key)),
    issues: [],
    global: Object.fromEntries(Object.entries(payload.global).map(([key, setting]) => (
      [key, isFolder(key) ? { value: '', source: 'default' } : setting]
    ))),
  };
}

// POST /api/library-state/changes: a device forgets no game's history.
function changesFromDevice(changes) {
  return { ...changes, games: changes.games.filter((game) => game?.removed !== true) };
}

module.exports = {
  OWNER, DEVICE, VISITOR, mayRequest, systemsForDevice, chosenFoldersForDevice, settingsForDevice, changesFromDevice,
};
