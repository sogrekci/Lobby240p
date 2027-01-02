// Launcher shared state (loaded first of the launcher scripts).
// Owns constants, the single mutable `state` object, DOM element references,
// the status surface, and the generation-ownership checks every async path
// uses. The launcher is split into plain, ordered classic <script> files that
// share one global scope; top-level code in a file may only rely on
// declarations from itself or from files loaded before it (see index.html).

const EXISTS_CHUNK = 300;
const THEME_DATA_BASE = 'themes/default/systems_data';

// Folder ids whose logo the theme has under another name. segacd32x has none.
const SYSTEM_LOGO_NAMES = Object.freeze({
  '32x': 'sega32x', a5200: 'atari5200', coleco: 'colecovision', dos: 'pc', jaguar: 'atarijaguar', lynx: 'atarilynx',
  mame2003: 'mame', neogeopocket: 'ngp', pce: 'pcengine', plus4: 'cplus4', ps1: 'psx', segagg: 'gamegear',
  segamd: 'megadrive', segams: 'mastersystem', segasaturn: 'saturn', vb: 'virtualboy', ws: 'wonderswan',
});

function systemLogoUrl(systemId) {
  return `${THEME_DATA_BASE}/logo/${SYSTEM_LOGO_NAMES[String(systemId).toLowerCase()] || systemId}.svg`;
}

const state = {
  systems: [],       // [{id, hasGamelist}]
  detectedSystems: [], // /api/systems result, including empty and unsupported systems
  reservedFolders: [], // games/roms/ folders named like a collection card (not shown)
  currentIndex: 0,
  cache: {},         // { [systemId]: Promise<{games}> | {games} }
  activeGames: [],   // ALL games of the current system (independent of search)
  filteredGames: [], // games currently listed, filtered by the search box
  activeGame: null,
  systemGeneration: 0, // incremented on every system change; invalidates stale async results
  mediaGeneration: 0,  // incremented on every selection/teardown; invalidates stale media callbacks
  previewSoundBlocked: false, // preview wanted sound but the browser forced it muted
  playerOpen: false, // true while the player (popup or in-page) is open; stops visibilitychange from resuming early
  playerWindow: null,
  playerPollId: null,
  biosSystemId: null,
  biosGeneration: 0,
  biosResults: {}, // systemId -> BIOS check result, for the current card visit
  biosStatus: 'unknown', // unknown/checking/present/absent/not-needed
  biosFileName: null, // the BIOS file's real name in games/bios/ when present
  biosUrl: null, // what EmulatorJS gets: the file, or the pack assembled by the server
  initializationGeneration: 0,
  initializing: false,
  statusGeneration: 0,
  statusScope: null,
  activeLoadSource: null,
  activeEmptyMessage: 'No games found for this system.',
  // True once init() built the carousel with the collection cards, which it
  // then rebuilds as settings, Favorites and history change (collectionCards.js).
  collectionCarousel: false,
  // The list filters of each card for this session (listView.js), and the
  // search SEARCH ALL GAMES carries to the ALL GAMES card.
  listFilters: {},
  pendingQuery: null,
  // 1G1R (listView.js): each shown game's versions, and the version chosen
  // in VERSIONS per group for this session.
  gameVersions: new Map(),
  groupChoice: {},
  // The grid's columns while one is shown (0: the list), and which:
  // 'view' (list.view) or 'search' (a search that fits).
  gridColumns: 0,
  gridMode: null,
  layoutColumns: null, // the columns that fitted when the list was drawn
  // Chosen folders that are not there (libraryFoldersView.js): a card each
  // in the carousel, and the chosen folders as the last init() read them.
  goneCards: [],
  chosenFolders: null,
  chosenFoldersKey: null, // what they were like (null: not known yet)
  // Lobby240p's own version (aboutView.js), read once per page.
  about: { info: null, failed: false, update: null, updateAsked: false, checking: false, checkFailed: false, restarting: null, works: 0 },
  // The demo library (demoView.js): the server's status (null: unknown),
  // whether an install or removal runs, whether the library was empty at
  // the last init(), whether the user entered (past the splash) and whether
  // the empty library was already offered the demo on this page.
  demo: {
    status: null,
    busy: false,
    libraryEmpty: false,
    entered: false,
    offered: false,
  },
  // settings/collections.json (collectionCards.js); readError blocks changes.
  customCollections: {
    loaded: false,
    doc: { version: 1, collections: [] },
    readError: null,
    revision: null, // of settings/collections.json as last read or saved (If-Match)
    saving: Promise.resolve(),
  },
  activationSource: null,
  gamepadNavigation: null,
  // Client copy of settings/lobby240p.conf (see settingsView.js). Entries use
  // the settingsSchema shape: { scope: { level, systemId, gamePath }, key, value }.
  settings: { loaded: false, exists: false, readError: null, issues: [], entries: [], savedEntries: [] },
  settingsScreen: null, // the SETTINGS screen while it is open (settingsScreen.js)
  gameMenu: null, // the GAME MENU while it is open (gameMenu.js)
  saves: { game: null, states: [], battery: [] }, // the selected game's save states and in-game saves (saveViews.js)
  biosAllExpanded: false, // LIBRARY HEALTH "all systems" BIOS list open
  savePicker: null, // the save picker while it is open (saveViews.js)
  searchKeyboard: null, // the on-screen keyboard while it is open (searchKeyboard.js)
  choiceScreen: null, // a question with choices while it is open, e.g. the demo's (demoView.js)
  settingsSaveChain: Promise.resolve(),
  saveFailed: false, // a setting or collection could not be saved (restartWithVersion)
  // Client copy of GET /api/runtime (see runtimeState.js).
  runtime: {
    loaded: false,
    reference: LobbyEmulatorJsRuntime.REFERENCE_VERSION,
    downloadable: [],
    installed: [],
    coreTables: {},
    job: null, // current install job (GET /api/runtime/install)
    // CHECK FOR NEW VERSIONS: stable releases newer than the reference,
    // [{ version, publishedAt }], and when GitHub was last asked.
    releases: { checkedAt: null, versions: [] },
  },
};

// Only the newest launcher tab saves (tabGuard.js); an older one is covered
// by "OPEN IN ANOTHER TAB" (launcher.js).
const tabGuard = LobbyTabGuard.createTabGuard({
  BroadcastChannelImpl: typeof BroadcastChannel === 'function' ? BroadcastChannel : null,
});

const el = {
  arrowLeft: document.getElementById('arrow-left'),
  arrowRight: document.getElementById('arrow-right'),

  sidebarTitle: document.getElementById('es-sidebar-title'),
  searchInput: document.getElementById('es-search-input'),
  sidebarList: document.getElementById('es-sidebar-list'),

  systemLogo: document.getElementById('es-system-logo'),
  systemLogoFallback: document.getElementById('es-system-logo-fallback'),
  biosBadge: document.getElementById('es-bios-badge'),
  runtimeBadge: document.getElementById('es-runtime-badge'),

  gameMediaWrap: document.getElementById('es-game-media-wrap'),
  gameMedia: document.getElementById('es-game-media'),
  gameVideo: document.getElementById('es-game-video'),
  soundHint: document.getElementById('es-sound-hint'),
  gameTitle: document.getElementById('es-game-title'),
  gameTitleLine: document.getElementById('es-game-title-line'),
  gameTitleRow: document.getElementById('es-game-title-row'),
  gameDesc: document.getElementById('es-game-desc'),
  gameMeta: document.getElementById('es-game-meta'),
  playBtn: document.getElementById('es-play-btn'),
  favoriteBtn: document.getElementById('es-favorite-btn'),
  continueBtn: document.getElementById('es-continue-btn'),
  continue: document.getElementById('es-continue'),
  continueMore: document.getElementById('es-continue-more'),
  continueHold: document.getElementById('es-continue-hold'),
  continueBadge: document.getElementById('es-continue-badge'),

  status: document.getElementById('es-status'),
  statusText: document.getElementById('es-status-text'),
  statusAction: document.getElementById('es-status-action'),
  statusDismiss: document.getElementById('es-status-dismiss'),

  appView: document.getElementById('app-view'),
  main: document.querySelector('.es-main'),
  screen: document.getElementById('es-screen'),
  player: document.getElementById('es-player'),
  playerScreen: document.getElementById('es-player-screen'),
  playerHint: document.getElementById('es-player-hint'),
  playerFullscreen: document.getElementById('es-player-fullscreen'),
  playerExit: document.getElementById('es-player-exit'),
  playerDialog: document.getElementById('es-player-dialog'),
  playerDialogTitle: document.getElementById('es-player-dialog-title'),
  playerDialogText: document.getElementById('es-player-dialog-text'),
  playerDialogSave: document.getElementById('es-player-dialog-save'),
  playerDialogExit: document.getElementById('es-player-dialog-exit'),
  playerDialogResume: document.getElementById('es-player-dialog-resume'),
  playerDialogGame: document.getElementById('es-player-dialog-game'),
  playerDialogFullscreen: document.getElementById('es-player-dialog-fullscreen'),
  playerDialogShader: document.getElementById('es-player-dialog-shader'),
  playerShaderName: document.getElementById('es-player-shader-name'),
  playerShaderPrevious: document.getElementById('es-player-shader-previous'),
  playerShaderNext: document.getElementById('es-player-shader-next'),
  playerShaderUndo: document.getElementById('es-player-shader-undo'),
  playerShaderKeep: document.getElementById('es-player-shader-keep'),
  playerDialogCheats: document.getElementById('es-player-dialog-cheats'),
  playerCheats: document.getElementById('es-player-cheats'),
  playerDialogControllers: document.getElementById('es-player-dialog-controllers'),
  playerControllers: document.getElementById('es-player-controllers'),
  playerNotice: document.getElementById('es-player-notice'),
  playerDialogHelp: document.getElementById('es-player-dialog-help'),
};

function hideStatus(scope = null) {
  if (scope && state.statusScope !== scope) return;
  ++state.statusGeneration;
  state.statusScope = null;
  el.status.hidden = true;
  el.statusText.textContent = '';
  el.statusAction.hidden = true;
  el.statusAction.textContent = '';
  el.statusAction.onclick = null;
}

// Informational messages without an action pass `transient: true` and hide
// themselves after STATUS_TRANSIENT_MS unless a newer message replaced them.
const STATUS_TRANSIENT_MS = 5000;

function showStatus(message, options = {}) {
  const generation = ++state.statusGeneration;
  const { actionLabel = '', onAction = null, scope = 'global', transient = false } = options;
  if (transient && !actionLabel) {
    setTimeout(() => {
      if (generation === state.statusGeneration) hideStatus();
    }, STATUS_TRANSIENT_MS);
  }
  state.statusScope = scope;
  el.statusText.textContent = message;
  el.status.hidden = false;
  el.statusAction.hidden = !actionLabel || typeof onAction !== 'function';
  el.statusAction.textContent = actionLabel;
  el.statusAction.onclick = typeof onAction === 'function' ? () => {
    if (generation !== state.statusGeneration) return;
    el.statusAction.hidden = true;
    Promise.resolve(onAction()).catch((error) => {
      console.error('Status action failed:', error);
    });
  } : null;
}

el.statusDismiss.addEventListener('click', () => hideStatus());

function createLoadError(kind, message, cause = null) {
  const error = new Error(message);
  error.kind = kind;
  if (cause) error.cause = cause;
  return error;
}

async function readJsonResponse(response, label) {
  noteDeviceAnswer(response);
  if (!response || response.ok !== true) {
    const status = response && Number.isFinite(response.status) ? ` (HTTP ${response.status})` : '';
    throw createLoadError('http', `${label} failed${status}`);
  }
  try {
    return await response.json();
  } catch (error) {
    throw createLoadError('json', `${label} returned malformed JSON`, error);
  }
}

function ownsSystemGeneration(generation, systemId) {
  const currentSystem = state.systems[state.currentIndex];
  return generation === state.systemGeneration && currentSystem?.id === systemId;
}

// The carousel (state.systems) holds the collection cards (Phase 7.1,
// collectionCards.js) and the real systems; a card is marked collection.
function isCollectionCard(card) {
  return card?.collection === true;
}

// The card of a chosen folder that is not there (libraryFoldersView.js).
function isGoneCard(card) {
  return !!card?.gone;
}

// The real systems of the library, without the collection cards and the
// cards of folders that are not there.
function librarySystems() {
  return state.systems.filter((system) => !isCollectionCard(system) && !isGoneCard(system));
}

// A system's folder URL: games/roms/<id>, or for a demo system (Phase 7.4b)
// the demo install, served as /games/demo/roms/<id>.
function systemFolderUrl(system) {
  return system?.demo === true ? `/games/demo/roms/${system.id}` : `/games/roms/${system.id}`;
}

// The system folder of a game (default: the selected one). On a system card
// it is the card; on a collection card each game brings its own (stamped when
// its system's games load, see libraryData.js), and without a game there is
// none. The card still owns the async generation; everything about the game
// itself (core, BIOS, runtime, settings, saves, Favorite, preview)
// follows this.
function activeGameSystemId(game = state.activeGame) {
  if (game?.systemId) return game.systemId;
  const card = state.systems[state.currentIndex];
  return card && !isCollectionCard(card) ? card.id : null;
}

function ownsMediaGeneration(generation, game) {
  return generation === state.mediaGeneration && state.activeGame === game;
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}
