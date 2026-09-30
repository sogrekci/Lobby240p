// Launcher shared state (loaded first of the launcher scripts).
// Owns constants, the single mutable `state` object, DOM element references,
// the status surface, and the generation-ownership checks every async path
// uses. The launcher is split into plain, ordered classic <script> files that
// share one global scope; top-level code in a file may only rely on
// declarations from itself or from files loaded before it (see index.html).

const EXISTS_CHUNK = 300;
const THEME_DATA_BASE = 'themes/default/systems_data';
const RECENT_GAME_LIMIT = 12;
const DISCOVERY_MODES = Object.freeze({
  recent: { label: 'RECENT', ariaLabel: 'Recently played games' },
  favorites: { label: 'FAVORITES', ariaLabel: 'Favorite games' },
  'most-played': { label: 'MOST PLAYED', ariaLabel: 'Most played games' },
  'never-played': { label: 'NEVER PLAYED', ariaLabel: 'Never played games' },
  forgotten: { label: 'FORGOTTEN', ariaLabel: 'Forgotten games' },
});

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
  biosStatus: 'unknown', // unknown/checking/present/absent/not-needed
  biosFileName: null, // the BIOS file's real name in games/bios/ when present
  initializationGeneration: 0,
  initializing: false,
  statusGeneration: 0,
  statusScope: null,
  activeLoadSource: null,
  activeEmptyMessage: 'No games found for this system.',
  discoveryMode: null,
  discoveryEntries: [],
  activeDiscoveryIndex: -1,
  activationSource: null,
  gamepadNavigation: null,
  // Client copy of settings/lobby240p.conf (see settingsView.js). Entries use
  // the settingsSchema shape: { scope: { level, systemId, gamePath }, key, value }.
  settings: { loaded: false, exists: false, readError: null, issues: [], entries: [] },
  settingsScreen: null, // the SETTINGS screen while it is open (settingsScreen.js)
  gameMenu: null, // the GAME MENU while it is open (gameMenu.js)
  saves: { game: null, states: [] }, // save states of the selected game (saveViews.js)
  biosAllExpanded: false, // LIBRARY HEALTH "all systems" BIOS list open
  savePicker: null, // the save picker while it is open (saveViews.js)
  searchKeyboard: null, // the on-screen keyboard while it is open (searchKeyboard.js)
  settingsSaveChain: Promise.resolve(),
  // Client copy of GET /api/runtime (see runtimeState.js).
  runtime: {
    loaded: false,
    reference: LobbyEmulatorJsRuntime.REFERENCE_VERSION,
    downloadable: [],
    installed: [],
    coreTables: {},
    job: null, // current install job (GET /api/runtime/install)
  },
  // Frame manifest + client copy of GET /api/frames (see frameState.js).
  frames: { loaded: false, manifest: null, pack: null, installed: [], complete: false, totalBytes: 0, job: null },
};

// RECENT was the first cross-system library view. Retain its read-only state
// names for the focused regression harness while one discovery owner now backs
// every mode.
Object.defineProperties(state, {
  recentMode: { get() { return this.discoveryMode === 'recent'; } },
  recentEntries: { get() { return this.discoveryEntries; } },
  activeRecentIndex: {
    get() { return this.activeDiscoveryIndex; },
    set(value) { this.activeDiscoveryIndex = value; },
  },
});

const el = {
  arrowLeft: document.getElementById('arrow-left'),
  arrowRight: document.getElementById('arrow-right'),

  sidebarTitle: document.getElementById('es-sidebar-title'),
  searchInput: document.getElementById('es-search-input'),
  recentBtn: document.getElementById('es-recent-btn'),
  favoritesBtn: document.getElementById('es-favorites-btn'),
  mostPlayedBtn: document.getElementById('es-most-played-btn'),
  neverPlayedBtn: document.getElementById('es-never-played-btn'),
  forgottenBtn: document.getElementById('es-forgotten-btn'),
  surpriseBtn: document.getElementById('es-surprise-btn'),
  sidebarList: document.getElementById('es-sidebar-list'),

  systemLogo: document.getElementById('es-system-logo'),
  systemLogoFallback: document.getElementById('es-system-logo-fallback'),
  biosBadge: document.getElementById('es-bios-badge'),
  runtimeBadge: document.getElementById('es-runtime-badge'),

  gameMedia: document.getElementById('es-game-media'),
  gameVideo: document.getElementById('es-game-video'),
  soundHint: document.getElementById('es-sound-hint'),
  gameTitle: document.getElementById('es-game-title'),
  gameDesc: document.getElementById('es-game-desc'),
  gameMeta: document.getElementById('es-game-meta'),
  playBtn: document.getElementById('es-play-btn'),
  favoriteBtn: document.getElementById('es-favorite-btn'),
  continueBtn: document.getElementById('es-continue-btn'),
  continue: document.getElementById('es-continue'),
  continueMore: document.getElementById('es-continue-more'),
  continueHold: document.getElementById('es-continue-hold'),

  status: document.getElementById('es-status'),
  statusText: document.getElementById('es-status-text'),
  statusAction: document.getElementById('es-status-action'),
  statusDismiss: document.getElementById('es-status-dismiss'),

  appView: document.getElementById('app-view'),
  main: document.querySelector('.es-main'),
  screen: document.getElementById('es-screen'),
  player: document.getElementById('es-player'),
  playerFrame: document.getElementById('es-player-frame'),
  playerScreen: document.getElementById('es-player-screen'),
  playerHint: document.getElementById('es-player-hint'),
  playerFullscreen: document.getElementById('es-player-fullscreen'),
  playerExit: document.getElementById('es-player-exit'),
  playerGameFullscreen: document.getElementById('es-player-game-fullscreen'),
  playerDialog: document.getElementById('es-player-dialog'),
  playerDialogTitle: document.getElementById('es-player-dialog-title'),
  playerDialogText: document.getElementById('es-player-dialog-text'),
  playerDialogSave: document.getElementById('es-player-dialog-save'),
  playerDialogExit: document.getElementById('es-player-dialog-exit'),
  playerDialogResume: document.getElementById('es-player-dialog-resume'),
  playerDialogGame: document.getElementById('es-player-dialog-game'),
  playerDialogFullscreen: document.getElementById('es-player-dialog-fullscreen'),
  playerDialogTv: document.getElementById('es-player-dialog-tv'),
  playerDialogGameOnly: document.getElementById('es-player-dialog-game-only'),
  playerDialogHelp: document.getElementById('es-player-dialog-help'),
};

const discoveryButtons = Object.freeze({
  recent: el.recentBtn,
  favorites: el.favoritesBtn,
  'most-played': el.mostPlayedBtn,
  'never-played': el.neverPlayedBtn,
  forgotten: el.forgottenBtn,
});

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

// The real systems of the library, without the collection cards.
function librarySystems() {
  return state.systems.filter((system) => !isCollectionCard(system));
}

// The system folder of a game (default: the selected one). On a system card
// it is the card; on a collection card each game brings its own (stamped when
// its system's games load, see libraryData.js), and without a game there is
// none. The card still owns the async generation; everything about the game
// itself (core, BIOS, runtime, settings, saves, Favorite, frame, preview)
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
