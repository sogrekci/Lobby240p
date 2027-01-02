'use strict';

// Who may ask the server for what (1.3, LAN access; docs/security.md).
//
// The OWNER is the browser on the server's own computer and may do
// everything. A DEVICE is a paired one on the home network: it browses, plays,
// makes saves and changes Favorites. It gets only what is listed here, so a
// new route is closed to devices until someone decides otherwise. Everyone
// else is a VISITOR, who gets the page that pairs a device and may send its code
// (pairing.js). All of these come over HTTPS (or from this computer); a
// request in PLAIN HTTP gets only the page that says which warning its browser
// shows on the way there, and the page of a phone that is a controller.

const OWNER = 'owner';
const DEVICE = 'device';
const VISITOR = 'visitor';
const PLAIN = 'plain';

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

// At the launcher's own addresses a visitor gets PAIRING_PAGE instead
// (server.js), and the files that page needs; exactly these.
const PAIRING_PAGE = '/system/pair.html';
const LAUNCHER_PAGES = new Set(['/system/', '/system/index.html']);
const VISITOR_FILES = new Set([
  '/', ...LAUNCHER_PAGES, PAIRING_PAGE, '/favicon.ico',
  '/system/css/pair.css', '/system/js/pairPage.js', '/system/js/gamepadNavigation.js',
  '/system/fonts/PressStart2P-Regular.ttf', '/system/img/icons/favicon.ico', '/system/img/icons/apple-touch-icon.png',
]);

const WARNING_PAGE = '/system/warning.html';
const PLAIN_FILES = new Set([
  '/', ...LAUNCHER_PAGES, WARNING_PAGE, '/favicon.ico',
  '/system/css/pair.css', '/system/js/warningPage.js', '/system/js/gamepadNavigation.js',
  '/system/fonts/PressStart2P-Regular.ttf', '/system/img/icons/favicon.ico', '/system/img/icons/apple-touch-icon.png',
]);

// A phone as a controller (1.3b): its page, in plain HTTP only.
const PAD_ADDRESS = '/pad';
const PAD_PAGE = '/system/pad.html';
for (const url of [PAD_ADDRESS, PAD_PAGE, '/system/css/pad.css', '/system/js/padPage.js', '/system/js/touchPad.js']) PLAIN_FILES.add(url);

// The live connections (1.3b): the page that runs the game on the computer, and
// a phone that is a controller. That one comes over plain HTTP, so that a guest
// gets no browser's warning; it needs the session's code (controllerSession.js).
const HOST_SOCKET = '/api/controllers';
const PAD_SOCKET = '/pad/socket';
function mayConnect(role, url) {
  return (role === OWNER && url === HOST_SOCKET) || (role === PLAIN && url === PAD_SOCKET);
}

// What is served for a page's address: the launcher, or the page before it.
function pageFor(role, requestPath) {
  if (role === PLAIN && requestPath === PAD_ADDRESS) return PAD_PAGE;
  if (role === OWNER || role === DEVICE || !LAUNCHER_PAGES.has(requestPath)) return requestPath;
  return role === PLAIN ? WARNING_PAGE : PAIRING_PAGE;
}

// url: the request's, with its query.
function mayRequest(role, method, url) {
  if (role === OWNER) return true;
  const [requestPath, query = ''] = String(url || '').split('?');
  const reads = method === 'GET' || method === 'HEAD';
  if (role === PLAIN) return reads && PLAIN_FILES.has(requestPath);
  if (role !== DEVICE) return VISITOR_API.has(`${method} ${requestPath}`) || (reads && VISITOR_FILES.has(requestPath));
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

// POST /api/library-state/changes: a device forgets no game's history, adds
// no game that is not there (isKnown(systemId, romPath)), and where it is in
// the library is not where the computer is.
function changesFromDevice({ selection, ...changes }, isKnown) {
  return { ...changes, games: changes.games.filter((game) => game && game.removed !== true && isKnown(game.systemId, game.romPath)) };
}

module.exports = {
  OWNER, DEVICE, VISITOR, PLAIN, VISITOR_FILES, PLAIN_FILES, PAD_ADDRESS, HOST_SOCKET, PAD_SOCKET, mayConnect, mayRequest, pageFor, systemsForDevice, chosenFoldersForDevice, settingsForDevice, changesFromDevice,
};
