'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const LibraryDiscovery = require('../system/js/libraryDiscovery');
const CustomCollections = require('../system/js/customCollections');
const RomNames = require('../system/js/romNames');
const Genres = require('../system/js/genres');
const LibraryStatistics = require('../system/js/libraryStatistics');
const LibraryDiagnostics = require('../system/js/libraryDiagnostics');
const SettingsConf = require('../system/js/settingsConf');
const SettingsSchema = require('../system/js/settingsSchema');
const EmulatorJsRuntime = require('../system/js/emulatorjsRuntime');
const EmulatorAdapter = require('../system/js/emulatorAdapter');
const SavesClient = require('../system/js/savesClient');
const GamepadNavigation = require('../system/js/gamepadNavigation');

// The launcher is a set of ordered classic scripts sharing one global scope.
// Each file is evaluated as its own script, exactly like separate <script>
// tags, so a top-level reference to a later file fails here as in a browser.
const LAUNCHER_SCRIPTS = Object.freeze([
  'appState.js', 'deviceView.js', 'uiSounds.js', 'libraryData.js', 'gameFacts.js', 'systemView.js', 'gamePanel.js',
  'collectionCards.js', 'listView.js', 'virtualList.js', 'libraryHealth.js', 'statisticsView.js', 'screenHost.js', 'demoView.js', 'settingsView.js', 'libraryFoldersView.js', 'cheatsView.js', 'lostGamesView.js', 'aboutView.js', 'lanView.js', 'settingsScreen.js', 'runtimeState.js', 'saveViews.js', 'gameMenu.js', 'searchKeyboard.js', 'systemPicker.js', 'playerHost.js', 'playerCheats.js', 'controllers.js', 'controllersView.js', 'attractMode.js', 'helpBar.js', 'launcher.js', 'input.js',
]);
const LAUNCHER_SOURCES = LAUNCHER_SCRIPTS.map((name, index) => {
  const source = fs.readFileSync(path.resolve(__dirname, '..', 'system', 'js', name), 'utf8');
  // The harness drives startup itself, so the final bootstrap call is removed.
  return {
    name,
    source: index === LAUNCHER_SCRIPTS.length - 1 ? source.replace(/\ninit\(\);\s*$/, '\n') : source,
  };
});
const LibraryStateModule = require('../system/js/libraryState');
const TabGuard = require('../system/js/tabGuard.js');
const QrCode = require('../system/js/qrCode.js');
const LIBRARY_STATE_SOURCE = fs.readFileSync(path.resolve(__dirname, '..', 'system', 'js', 'libraryState.js'), 'utf8');
const PARSER_SOURCE = fs.readFileSync(path.resolve(__dirname, '..', 'system', 'js', 'gamelistParser.js'), 'utf8');
const INDEX_SOURCE = fs.readFileSync(path.resolve(__dirname, '..', 'system', 'index.html'), 'utf8');
const QUIET_CONSOLE = { log() {}, warn() {}, error() {} };

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

// A Web Audio stand-in that records every note (options.audio).
class FakeAudioContext {
  constructor() {
    this.state = 'running';
    this.currentTime = 0;
    this.destination = {};
    this.notes = [];
  }

  createOscillator() {
    const note = { stops: 0, frequency: null, peak: null };
    this.notes.push(note);
    return {
      type: '',
      frequency: { setValueAtTime(value) { if (note.frequency === null) note.frequency = value; }, linearRampToValueAtTime() {} },
      connect() {},
      start() {},
      stop() { note.stops++; },
      note,
    };
  }

  createGain() {
    const notes = this.notes;
    return {
      gain: { setValueAtTime(value) { notes.at(-1).peak = value; }, exponentialRampToValueAtTime() {} },
      connect() {},
    };
  }

  resume() { return Promise.resolve(); }
}

async function flushAsync(turns = 6) {
  for (let i = 0; i < turns; i++) await new Promise((resolve) => setImmediate(resolve));
}

class FakeClassList {
  constructor() { this.values = new Set(); }
  add(...names) { names.forEach((name) => this.values.add(name)); }
  remove(...names) { names.forEach((name) => this.values.delete(name)); }
  contains(name) { return this.values.has(name); }
  toggle(name, force) {
    const enabled = force === undefined ? !this.values.has(name) : force;
    if (enabled) this.values.add(name); else this.values.delete(name);
    return enabled;
  }
}

class FakeElement {
  constructor(id = '', tagName = 'DIV') {
    this.id = id;
    this.tagName = tagName;
    this.style = Object.defineProperties({}, {
      setProperty: { value(name, value) { this[name] = String(value); } },
      removeProperty: { value(name) { delete this[name]; } },
    });
    this.dataset = {};
    this.classList = new FakeClassList();
    this.children = [];
    this.listeners = {};
    this.attributes = new Map();
    this.textContent = '';
    this.value = '';
    this.disabled = false;
    this.hidden = false;
    this.onclick = null;
    this._innerHTML = '';
  }
  set innerHTML(value) { this._innerHTML = value; this.children = []; }
  get innerHTML() { return this._innerHTML; }
  appendChild(child) { this.children.push(child); child.parentElement = this; return child; }
  insertBefore(child, reference) {
    child.remove?.();
    const index = reference ? this.children.indexOf(reference) : -1;
    if (index < 0) this.children.push(child);
    else this.children.splice(index, 0, child);
    child.parentElement = this;
    return child;
  }
  remove() {
    if (!this.parentElement) return;
    this.parentElement.children = this.parentElement.children.filter((child) => child !== this);
    this.parentElement = null;
  }
  replaceChildren(...children) {
    this.children = [];
    children.forEach((child) => this.appendChild(child));
  }
  addEventListener(type, listener) { (this.listeners[type] ||= []).push(listener); }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; }
  removeAttribute(name) { this.attributes.delete(name); }
  scrollIntoView() {}
  focus() {}
  blur() {}
  click() {
    if (this.disabled) return;
    if (this.onclick) this.onclick();
    for (const listener of this.listeners.click || []) listener({ target: this });
  }
}

class FakeVideo extends FakeElement {
  constructor(id) {
    super(id);
    this.playQueue = [];
    this.paused = true;
    this.ended = false;
    this.readyState = 4;
    this.videoWidth = 320;
    this.videoHeight = 240;
    this.onended = null;
    this.onerror = null;
  }
  set src(value) { this.setAttribute('src', value); }
  get src() { return this.getAttribute('src') || ''; }
  queuePlay(promise) { this.playQueue.push(promise); }
  play() {
    this.paused = false;
    return this.playQueue.length ? this.playQueue.shift() : Promise.resolve();
  }
  pause() { this.paused = true; }
  load() {}
}

function createHarness(options = {}) {
  const elements = new Map();
  const ids = [
    'arrow-left', 'arrow-right', 'es-sidebar-title', 'es-search-input',
    'es-sidebar-list', 'app-view', 'es-screen', 'es-runtime-badge', 'es-system-logo', 'es-system-logo-fallback',
    'es-bios-badge', 'es-game-media-wrap', 'es-game-media', 'es-game-title', 'es-game-title-line', 'es-game-title-row', 'es-game-desc',
    'es-game-meta', 'es-play-btn', 'es-favorite-btn', 'es-status', 'es-status-text',
    'es-status-action', 'es-status-dismiss',
    'es-player', 'es-player-screen', 'es-player-hint', 'es-player-fullscreen', 'es-player-exit',
    'es-player-dialog', 'es-player-dialog-exit', 'es-player-dialog-resume', 'es-player-dialog-game', 'es-player-dialog-fullscreen',
    'es-player-dialog-help', 'es-sound-hint', 'es-player-dialog-shader', 'es-player-dialog-cheats', 'es-player-cheats', 'es-player-dialog-controllers', 'es-player-controllers', 'es-player-notice',
    'es-player-shader-name', 'es-player-shader-previous', 'es-player-shader-next', 'es-player-shader-undo', 'es-player-shader-keep',
    'es-player-dialog-title', 'es-player-dialog-text', 'es-player-dialog-save',
    'es-continue-btn', 'es-continue', 'es-continue-more', 'es-continue-hold', 'es-continue-badge', 'es-sidebar',
  ];
  ids.forEach((id) => {
    const tagName = id === 'es-search-input' ? 'INPUT' : (
      id.includes('btn') || id.startsWith('arrow-') || id === 'es-status-action' || id === 'es-status-dismiss' ||
        /^es-player-(fullscreen|exit|dialog-)/.test(id)
        ? 'BUTTON'
        : 'DIV'
    );
    elements.set(id, new FakeElement(id, tagName));
  });
  if (options.overlay) elements.set(options.overlay, new FakeElement(options.overlay));
  if (options.helpBar) elements.set('help-bar', new FakeElement('help-bar'));
  elements.get('es-status').hidden = true;
  elements.get('es-status-action').hidden = true;
  const video = new FakeVideo('es-game-video');
  elements.set('es-game-video', video);
  const main = new FakeElement('', 'MAIN');

  const images = [];
  class FakeImage {
    constructor() {
      this.onload = null;
      this.onerror = null;
      this._src = '';
      images.push(this);
    }
    set src(value) { this._src = value; }
    get src() { return this._src; }
    load() { this.onload?.(); }
    fail() { this.onerror?.(); }
  }

  const documentListeners = {};
  const document = {
    activeElement: null,
    hidden: false,
    getElementById(id) { return elements.get(id) || null; },
    querySelector(selector) { return selector === '.es-main' ? main : null; },
    body: new FakeElement('', 'BODY'),
    fullscreenElement: null,
    createElement(tagName = 'div') { return tagName === 'video' ? new FakeVideo('') : new FakeElement('', String(tagName).toUpperCase()); },
    addEventListener(type, listener) { (documentListeners[type] ||= []).push(listener); },
  };
  elements.get('es-search-input').focus = () => { document.activeElement = elements.get('es-search-input'); };
  elements.get('es-search-input').blur = () => {
    if (document.activeElement === elements.get('es-search-input')) document.activeElement = null;
  };
  elements.get('es-sidebar-list').focus = () => { document.activeElement = elements.get('es-sidebar-list'); };

  const windowListeners = {};
  const crt = { attached: [], detachCount: 0, attach(videoElement) { this.attached.push(videoElement.src); }, detach() { this.detachCount++; } };
  const openCalls = [];
  const popup = options.popup || { closed: false };
  const intervals = [];
  const libraryStateCalls = [];
  const playHistoryCalls = [];
  const favoriteCalls = [];
  const favoriteKeys = new Set(options.favoriteKeys || []);
  const favoriteKey = (systemId, romPath) => JSON.stringify([systemId, romPath]);
  const libraryState = options.libraryState || {
    load() {
      const records = new Map();
      for (const record of [...(options.recentGames || []), ...(options.libraryRecords || [])]) {
        records.set(favoriteKey(record.systemId, record.romPath), { ...record });
      }
      for (const key of favoriteKeys) {
        const [systemId, romPath] = JSON.parse(key);
        records.set(key, { ...records.get(key), systemId, romPath, favorite: true });
      }
      return { version: 3, selection: options.savedSelection || null, games: Object.fromEntries(records) };
    },
    getSelection: () => options.savedSelection || null,
    setSelection(systemId, romPath = null, gameSystemId = null) {
      libraryStateCalls.push({ systemId, romPath, ...(gameSystemId ? { gameSystemId } : {}) });
      return true;
    },
    getRecentGames: () => options.recentGames || [],
    isFavorite(systemId, romPath) {
      return favoriteKeys.has(favoriteKey(systemId, romPath));
    },
    createGameKey: (systemId, romPath) => favoriteKey(systemId, romPath),
    getFavoriteKeys: () => new Set(favoriteKeys),
    toggleFavorite(systemId, romPath) {
      const key = favoriteKey(systemId, romPath);
      const favorite = !favoriteKeys.has(key);
      favoriteCalls.push({ systemId, romPath, favorite });
      options.onFavoriteToggle?.({ systemId, romPath, favorite });
      if (options.favoriteWriteFails) return null;
      if (favorite) favoriteKeys.add(key); else favoriteKeys.delete(key);
      return favorite;
    },
    recordPlay(systemId, romPath) {
      playHistoryCalls.push({ systemId, romPath });
      if (options.recordPlayThrows) throw new Error('storage unavailable');
      return true;
    },
  };
  const window = {
    AudioContext: options.audio ? FakeAudioContext : undefined,
    CRTVideoEffect: crt,
    LobbyGameIdentity: { createGameId: () => 12345 },
    open(url, name, features) {
      openCalls.push({ url, name, features });
      return options.popupBlocked ? null : popup;
    },
    addEventListener(type, listener) { (windowListeners[type] ||= []).push(listener); },
    navigator: {},
    // options.hostname: the page's address; a home one makes it a device's.
    location: { hostname: options.hostname, reloads: 0, reload() { this.reloads++; } },
  };
  const gamepadController = options.gamepad ? {
    startCount: 0,
    suspendCount: 0,
    resumeCount: 0,
    destroyCount: 0,
    start() { this.startCount++; },
    suspend() { this.suspendCount++; },
    resume() { this.resumeCount++; },
    destroy() { this.destroyCount++; },
  } : null;
  let gamepadActions = null;
  // The real direction reader (the player's pause menu uses it); create()
  // only when a test drives the launcher's pad.
  window.LobbyGamepadNavigation = { readDirections: GamepadNavigation.readDirections };
  if (gamepadController) {
    window.LobbyGamepadNavigation = {
      readDirections: GamepadNavigation.readDirections,
      create(config) {
        gamepadActions = config.actions;
        options.onGamepadConfig?.(config);
        return gamepadController;
      },
    };
  }

  const infoFor = options.infoFor || ((id) => ({ label: id, core: id, bios: null }));
  // A small in-memory /api/settings built on the real format/schema modules.
  const settingsServer = {
    text: options.settingsText ?? null,
    requests: [],
    resets: [],
    failPut: !!options.settingsPutFails,
    payload() {
      const model = SettingsConf.parseConf(this.text || '');
      const { entries, issues } = SettingsSchema.analyzeConf(model);
      // Most launch tests predate the in-page player and exercise the popup;
      // it stays their default unless a test chooses the player mode.
      const playerMode = options.playerMode || 'popup';
      // playerMode: null adds nothing (the settings file as written).
      const effectiveEntries = options.playerMode === null || entries.some((entry) => entry.key === 'player.mode')
        ? entries
        : [...entries, { scope: { level: 'global', systemId: null, gamePath: null }, key: 'player.mode', value: playerMode }];
      return {
        exists: this.text !== null,
        readError: options.settingsReadError || null,
        entries: effectiveEntries.map((entry) => ({ ...entry.scope, key: entry.key, value: entry.value })),
        issues,
        global: SettingsSchema.resolveSettings(entries),
      };
    },
    handle(request) {
      if ((request.method || 'GET') === 'PUT') {
        const body = JSON.parse(request.body);
        this.requests.push(body);
        if (this.failPut) return { ok: false, status: 500, json: async () => ({ error: 'server error' }) };
        const model = SettingsConf.parseConf(this.text ?? SettingsSchema.createDefaultConfText());
        for (const change of body.changes) {
          const result = SettingsSchema.validateChange(change);
          assert.ok(result.ok, JSON.stringify(change));
          if (result.text === null) SettingsConf.removeEntry(model, result.scope, result.key);
          else SettingsConf.setEntry(model, result.scope, result.key, result.text);
        }
        this.text = SettingsConf.serializeConf(model);
      }
      const payload = this.payload();
      return { ok: true, status: 200, json: async () => payload };
    },
  };
  const baseFetch = options.fetch || (async (url, request = {}) => {
    if (url === '/api/exists') {
      const paths = JSON.parse(request.body).paths;
      return { ok: true, status: 200, json: async () => Object.fromEntries(paths.map((entry) => [entry, true])) };
    }
    return { ok: true, status: 200, text: async () => String(url), json: async () => ({ games: [] }) };
  });
  // In-memory /api/runtime and /api/runtime/install.
  const runtimeServer = {
    info: options.runtimeInfo || { reference: '4.2.3', downloadable: [], installed: [], coreTables: {} },
    job: null,
    posts: [],
    // CHECK FOR NEW VERSIONS: what the next POST /api/runtime/releases
    // answers (GitHub's versions, or { status, error } for a failure).
    releases: { checkedAt: null, versions: [] },
    releaseAnswer: { versions: [] },
    releaseChecks: 0,
  };

  // In-memory /api/library-state for the real libraryState module.
  const libraryStateServer = {
    state: options.serverLibraryState ?? null,
    readError: options.libraryStateReadError || null,
    failPut: !!options.libraryStatePutFails,
    failGet: false,
    puts: [],
    loseAnswer: false, // the next save arrives, its answer does not
    revision: 1,
    applied: new Set(),
    // Another tab or browser saves the file.
    writeElsewhere(state) { this.state = state; this.revision++; },
    // POST /api/library-state/changes, as the server does it.
    handleChanges(request) {
      const { id, revision, changes } = JSON.parse(request.body);
      this.puts.push({ id, changes });
      if (this.failPut) return { ok: false, status: 500, json: async () => ({ error: 'server error' }) };
      const known = !this.applied.has(id) && revision === String(this.revision);
      if (!this.applied.has(id)) {
        this.applied.add(id);
        this.state = LibraryStateModule.applyChanges(this.state, changes);
        this.revision++;
      }
      if (this.loseAnswer) {
        this.loseAnswer = false;
        throw new TypeError('Failed to fetch');
      }
      const payload = { revision: String(this.revision), ...(known ? {} : { state: this.state }) };
      return { ok: true, status: 200, json: async () => payload };
    },
    handle() {
      if (this.failGet) return { ok: false, status: 500, json: async () => ({ error: 'server error' }) };
      const payload = {
        exists: this.state !== null || !!this.readError,
        state: this.readError ? null : this.state,
        readError: this.readError,
        ...(this.readError ? {} : { revision: String(this.revision) }),
      };
      return { ok: true, status: 200, json: async () => payload };
    },
  };
  // In-memory /api/demo: options.demo is the status; installing names the
  // systems of options.demoSystems (default nes and snes).
  const demoServer = {
    status: { installed: false, systems: {}, poolEntries: 115, installedAt: null, ...(options.demo || {}) },
    posts: [],
    failPost: !!options.demoPostFails,
    handle(request) {
      if ((request.method || 'GET') === 'POST') {
        const { action } = JSON.parse(request.body);
        this.posts.push(action);
        if (this.failPost) return { ok: false, status: 500, json: async () => ({ error: 'failed' }) };
        this.status = action === 'install'
          ? { ...this.status, installed: true, installedAt: 1, systems: Object.fromEntries((options.demoSystems || ['nes', 'snes']).map((id) => [id, 20])) }
          : { ...this.status, installed: false, installedAt: null, systems: {} };
        options.onDemoChange?.(action, this.status);
      }
      const payload = this.status;
      return { ok: true, status: 200, json: async () => payload };
    },
  };
  // In-memory /api/about (system/aboutInfo.js).
  const aboutServer = {
    reads: 0,
    fail: false,
    info: {
      version: '1.1.0', date: '2027-01-20', git: false, unreleased: false,
      news: [
        { kind: 'Added', title: 'Games in another folder', text: 'A USB stick can be your library.' },
        { kind: 'Fixed', title: 'PSP games', text: 'They start again.' },
      ],
      node: '22.12.0', platform: 'macOS', startedFrom: 'system/',
      ...(options.about || {}),
    },
  };
  // In-memory /api/update: answers for the next requests are set by a test.
  const updateServer = {
    requests: [],
    status: { version: '1.1.0', git: false, latest: null, ready: null, earlier: null, failed: null, canRestart: false, processId: 'p1', job: null },
    down: false,
    error: null,
    onCheck: null,
    handle(url, request) {
      const method = request.method || 'GET';
      this.requests.push(`${method} ${url}${request.body ? ` ${request.body}` : ''}`);
      if (this.down) throw new TypeError('fetch failed');
      if (method !== 'GET' && this.error) {
        return { ok: false, status: 502, json: async () => ({ ...this.status, error: this.error }) };
      }
      if (url === '/api/update/check') this.status = { ...this.status, latest: this.onCheck };
      if (url === '/api/update/install') {
        this.status = {
          ...this.status,
          job: {
            version: '1.2.0', status: method === 'DELETE' ? 'cancelled' : 'downloading', error: null,
            doneBytes: 0, totalBytes: 24 * 1048576, doneFiles: 0, totalFiles: 0,
          },
        };
      }
      const status = this.status;
      return { ok: true, status: 200, json: async () => status };
    },
  };
  // In-memory /api/collections, validated like the server.
  const collectionsServer = {
    doc: options.collections ?? null,
    readError: options.collectionsReadError || null,
    failPut: !!options.collectionsPutFails,
    puts: [],
    conflicts: 0,
    revision: 1,
    writeElsewhere(doc) { this.doc = doc; this.revision++; },
    handle(request) {
      if ((request.method || 'GET') === 'PUT') {
        const wanted = request.headers?.['If-Match'];
        if (wanted && wanted !== `"${this.revision}"`) {
          this.conflicts++;
          return { ok: false, status: 412, json: async () => ({ error: 'changed', conflict: true }) };
        }
        this.puts.push(JSON.parse(request.body));
        if (this.failPut) return { ok: false, status: 500, json: async () => ({ error: 'server error' }) };
        const doc = CustomCollections.normalizeDocument(JSON.parse(request.body));
        if (!doc) return { ok: false, status: 400, json: async () => ({ error: 'invalid collections' }) };
        this.doc = doc;
        this.revision++;
      }
      const payload = {
        exists: this.doc !== null,
        collections: this.readError ? null : this.doc,
        readError: this.readError,
        ...(this.readError ? {} : { revision: String(this.revision) }),
      };
      return { ok: true, status: 200, json: async () => payload };
    },
  };
  // In-memory /api/lost-games: options.lostGames are its games. A joining
  // answers joinAnswer, or removes the game and calls options.onJoin.
  const lostGamesServer = {
    games: options.lostGames || [],
    extra: { notConnected: 0, notDownloaded: 0, complete: true },
    reads: 0,
    joins: [],
    joinAnswer: null,
    fail: false,
    handle(url, request) {
      if (url === '/api/lost-games/join') {
        const body = JSON.parse(request.body);
        this.joins.push(body);
        if (this.joinAnswer) return { ok: false, status: this.joinAnswer.status, json: async () => this.joinAnswer.body };
        this.games = this.games.filter((entry) => entry.romPath !== body.from.romPath);
        options.onJoin?.(body, { libraryStateServer, collectionsServer });
        return { ok: true, status: 200, json: async () => ({ saves: 0 }) };
      }
      this.reads++;
      if (this.fail) return { ok: false, status: 500, json: async () => ({ error: 'server error' }) };
      const payload = { games: this.games, ...this.extra };
      return { ok: true, status: 200, json: async () => payload };
    },
  };
  // In-memory /api/saves: states per "system|rom" key.
  const savesServer = {
    states: options.saveStates || {},
    battery: options.batteryCopies || {},
    failUse: false,
    requests: [],
    handle(url, request) {
      const params = new URLSearchParams(url.split('?')[1]);
      const key = `${params.get('system')}|${params.get('rom')}`;
      this.requests.push({ url, method: request.method || 'GET' });
      if ((request.method || 'GET') === 'DELETE') {
        this.states[key] = (this.states[key] || []).filter((entry) => entry.id !== params.get('id'));
      }
      if (url.startsWith('/api/saves/battery/use')) {
        if (this.failUse) return { ok: false, status: 500, json: async () => ({ error: 'disk full' }) };
        const used = this.battery[key].find((entry) => entry.id === params.get('id'));
        this.battery[key] = [used, ...this.battery[key].filter((entry) => entry !== used)];
      }
      const payload = { states: this.states[key] || [], savs: [], battery: this.battery[key] || [] };
      return { ok: true, status: 200, json: async () => payload };
    },
  };
  // In-memory /api/folders (SETTINGS → LIBRARY FOLDERS): a small disk of
  // folder names; what is chosen comes from the settings server.
  const foldersServer = {
    disk: options.folders || {
      '/home/you': ['Games', 'Lobby240p', 'Super Nintendo'],
      '/home/you/Games': ['gba', 'snes'],
      '/home/you/Games/gba': [],
      '/home/you/Games/snes': [],
      '/home/you/Lobby240p': [],
      '/home/you/Super Nintendo': [],
    },
    requests: [],
    unreadable: new Set(), // there, but not to be listed
    hold: null, // a promise the answers wait for
    holds: new Map(), // the same for one path
    // GET /api/cheats: every folder on the disk with "cheats" in its name has some.
    found: (at) => (/cheats$/i.test(at) ? { systems: [{ id: 'nes', files: 1913 }, { id: 'snes', files: 2093 }], arcade: 3413 } : { systems: [], arcade: 0 }),
    async cheats() {
      this.requests.push('/api/cheats');
      const configured = settingsServer.payload().entries.find((item) => item.key === 'cheats.folder')?.value;
      const available = Object.hasOwn(this.disk, configured || '');
      const folder = configured ? { configured, available, error: available ? null : 'missing', ...(available ? this.found(configured) : { systems: [], arcade: 0 }) } : null;
      return { ok: true, status: 200, json: async () => ({ folder, ...this.cheatInstall }) };
    },
    cheatInstall: { installed: null, job: null, downloadBytes: 44751481 },
    // What the server does with a POST /api/cheats/install, set by a test.
    onCheatInstall: () => {},
    async cheatsInstall(request) {
      if (request?.method === 'POST') this.onCheatInstall(JSON.parse(request.body).action);
      return { ok: true, status: 200, json: async () => ({ job: this.cheatInstall.job }) };
    },
    async handle(url) {
      this.requests.push(url);
      await this.hold;
      await this.holds.get(new URLSearchParams(url.split('?')[1] || '').get('path'));
      const answer = (status, body) => ({ ok: status === 200, status, json: async () => body });
      const known = ['gba', 'nes', 'snes'];
      const params = new URLSearchParams(url.split('?')[1] || '');
      if (!params.has('path')) {
        const chosen = { library: null, systems: {} };
        for (const entry of settingsServer.payload().entries.filter((item) => item.key === 'library.folder')) {
          const closed = this.unreadable.has(entry.value);
          const available = !closed && Object.hasOwn(this.disk, entry.value);
          const folder = { configured: entry.value, available, error: available ? undefined : closed ? 'unreadable' : 'missing' };
          if (entry.level === 'global') {
            chosen.library = { ...folder, hasRoms: false, hasBios: false, systems: available ? this.disk[entry.value].filter((name) => known.includes(name)) : [] };
          } else chosen.systems[entry.systemId] = folder;
        }
        const places = [{ label: 'HOME', path: '/home/you' }];
        if (Object.hasOwn(this.disk, '/')) places.push({ label: 'START DISK', path: '/' });
        return answer(200, { places, chosen, systems: known });
      }
      const at = params.get('path');
      if (!Object.hasOwn(this.disk, at)) return answer(404, { error: 'Folder not found', code: 'not-found' });
      const names = this.disk[at];
      const name = at.split('/').pop();
      return answer(200, {
        path: at,
        parent: at === '/home/you' || at === '/' ? null : at.slice(0, at.lastIndexOf('/')) || '/',
        place: at === '/home/you' ? 'HOME' : at === '/' ? 'START DISK' : null,
        folders: names,
        more: 0,
        about: {
          roms: false,
          bios: false,
          systems: names.filter((entry) => known.includes(entry)),
          files: names.length ? 0 : 3,
          lobby240p: name === 'Lobby240p' ? 'own' : null,
          suggested: /snes|super nintendo/i.test(name) ? 'snes' : null,
          ...(params.get('for') === 'cheats' ? { cheats: this.found(at) } : {}),
        },
      });
    },
  };
  const fetchImpl = async (url, request = {}) => {
    if (request.method === 'HEAD' && options.head) return options.head(url);
    if (url.startsWith('/api/saves')) return savesServer.handle(url, request);
    if (url.startsWith('/api/lost-games')) return lostGamesServer.handle(url, request);
    if (url.startsWith('/api/folders')) return foldersServer.handle(url);
    if (url === '/api/cheats') return foldersServer.cheats();
    if (url === '/api/cheats/count') {
      const counts = options.countCheats?.(JSON.parse(request.body).paths) ?? { available: false, folderMissing: false, games: 0, withCheats: 0, withVersions: 0 };
      return { ok: true, status: 200, json: async () => counts };
    }
    if (url === '/api/cheats/install') return foldersServer.cheatsInstall(request);
    if (url === '/api/settings/reset') {
      const body = JSON.parse(request.body);
      settingsServer.resets.push(body);
      // Like the server: the old file is kept only when there was one.
      const backup = body.level === 'global' && settingsServer.text !== null ? 'settings/lobby240p.conf.bak' : null;
      if (body.level === 'global') settingsServer.text = SettingsSchema.createDefaultConfText();
      const payload = { ...settingsServer.payload(), backup };
      return { ok: true, status: 200, json: async () => payload };
    }
    if (url === '/api/settings') return settingsServer.handle(request);
    if (url === '/api/library-state/changes') return libraryStateServer.handleChanges(request);
    if (url === '/api/library-state') return libraryStateServer.handle(request);
    if (url === '/api/collections') return collectionsServer.handle(request);
    if (url === '/api/demo') return demoServer.handle(request);
    if (options.lanServer && /^\/api\/(lan|devices)/.test(url)) return options.lanServer(url, request);
    if (url.startsWith('/api/update')) return updateServer.handle(url, request);
    // options.recognize(paths) answers { path: { genre, players } }, or throws.
    if (url === '/api/recognize') {
      const { paths } = JSON.parse(request.body);
      const games = options.recognize ? await options.recognize(paths) : {};
      return { ok: true, status: 200, json: async () => ({ games, notDownloaded: 0, withData: 0, ...options.recognizeCounts?.(paths) }) };
    }
    if (url === '/api/about') {
      aboutServer.reads++;
      if (aboutServer.fail) return { ok: false, status: 500, json: async () => ({ error: 'server error' }) };
      return { ok: true, status: 200, json: async () => aboutServer.info };
    }
    if (url === '/api/runtime') {
      const payload = { ...runtimeServer.info, job: runtimeServer.job, releases: runtimeServer.releases };
      return { ok: true, status: 200, json: async () => payload };
    }
    if (url === '/api/runtime/releases' && request.method === 'POST') {
      runtimeServer.releaseChecks++;
      const answer = runtimeServer.releaseAnswer;
      if (answer.status) {
        return { ok: false, status: answer.status, json: async () => ({ error: answer.error, releases: runtimeServer.releases }) };
      }
      runtimeServer.releases = { checkedAt: '2026-12-06T12:00:00.000Z', versions: answer.versions };
      return { ok: true, status: 200, json: async () => ({ releases: runtimeServer.releases }) };
    }
    if (url === '/api/runtime/install') {
      const method = request.method || 'GET';
      if (method === 'POST') {
        const body = JSON.parse(request.body);
        runtimeServer.posts.push(body);
        runtimeServer.job = {
          id: runtimeServer.posts.length, version: body.version, scope: body.scope, cores: ['fceumm'],
          status: 'running', totalFiles: 10, doneFiles: 0, totalBytes: 1000, doneBytes: 0, error: null,
        };
        return { ok: true, status: 202, json: async () => ({ job: runtimeServer.job }) };
      }
      if (method === 'DELETE') {
        if (runtimeServer.job) runtimeServer.job.status = 'cancelled';
        return { ok: true, status: 200, json: async () => ({ cancelled: true, job: runtimeServer.job }) };
      }
      return { ok: true, status: 200, json: async () => ({ job: runtimeServer.job }) };
    }
    return baseFetch(url, request);
  };
  if (options.localStorage) window.localStorage = options.localStorage;

  const animationFrames = [];
  const context = vm.createContext({
    console: options.console || console,
    document,
    window,
    // The preview's 0.4 s wait (PREVIEW_DELAY_MS) passes at once unless a
    // test times it itself.
    setTimeout: options.setTimeout || ((callback, ms) => (ms === 400 ? (callback(), 0) : setTimeout(callback, ms))),
    clearTimeout,
    navigator: options.navigator || {},
    performance,
    requestAnimationFrame: (callback) => { animationFrames.push(callback); return animationFrames.length; },
    cancelAnimationFrame: () => {},
    LobbyGameIdentity: window.LobbyGameIdentity,
    ...(options.realLibraryState ? {} : { LobbyLibraryState: libraryState }),
    LobbyLibraryDiscovery: LibraryDiscovery,
    LobbyCustomCollections: CustomCollections,
    LobbyRomNames: RomNames,
    LobbyGenres: Genres,
    LobbyLibraryStatistics: LibraryStatistics,
    LobbyLibraryDiagnostics: LibraryDiagnostics,
    LobbySettingsConf: SettingsConf,
    LobbySettingsSchema: SettingsSchema,
    LobbyEmulatorJsRuntime: EmulatorJsRuntime,
    LobbySavesClient: SavesClient,
    LobbyQrCode: QrCode,
    LobbyTabGuard: TabGuard,
    ...(options.BroadcastChannel ? { BroadcastChannel: options.BroadcastChannel } : {}),
    Image: FakeImage,
    URLSearchParams,
    Promise,
    fetch: fetchImpl,
    getSystemInfo: infoFor,
    loadSystemLabels: options.loadSystemLabels || (async () => {}),
    setFallbackSystemLabel: () => {},
    loadBiosManifest: async () => {},
    parseGamelist: options.parseGamelist || ((text, base) => [{ name: text, romPath: `${base}/${text}.zip` }]),
    encodeUrlPath: (rawPath) => rawPath?.split('/').map(encodeURIComponent).join('/'),
    setInterval(callback) {
      const handle = { callback, cleared: false };
      intervals.push(handle);
      return handle;
    },
    clearInterval(handle) { if (handle) handle.cleared = true; },
  });

  if (options.realLibraryState) vm.runInContext(LIBRARY_STATE_SOURCE, context, { filename: 'libraryState.js' });
  for (const { name, source } of LAUNCHER_SOURCES) {
    vm.runInContext(source, context, { filename: name });
  }
  // Tests that launch without loading settings see the same player mode.
  vm.runInContext(`state.settings.entries = [{ scope: { level: 'global', systemId: null, gamePath: null },
    key: 'player.mode', value: ${JSON.stringify(options.playerMode || 'popup')} }];`, context);
  vm.runInContext(`globalThis.__phase1a = {
    state, el, renderSystem, applySearch, moveGameSelection, selectGame,
    artworkCandidates, showGameImage, previewFit, setGameTitle, launchGame, saveSettingChange, loadSystemGames,
    ownsSystemGeneration, ownsMediaGeneration, updatePlayAvailability,
    init, showStatus, hideStatus, scanSystemFallback, displaySystemEntry,
    resolveRecordedGames, loadCollectionGames, stepCarousel, pageGameList,
    uiSounds, playUiSound, searchGridLayout, relayoutList, remeasureListRows, refreshActiveScreen, listedGames, setListFilter, clearListFilters, jumpToLetter, searchAllGames, sortedGames,
    analyzeDiagnosticSystem, collectLibraryHealth, renderLibraryHealth,
    analyzeDiagnosticBios, analyzeDiagnosticMedia, checkExistingPaths,
    systemLogoUrl, updateFavoriteButton, toggleActiveFavorite, pickSurpriseCandidate, surpriseMe,
    stepSystem, activateCurrentAction, handleLauncherKeydown,
    initializeGamepadNavigation, isLauncherInputBlocked, setActiveListRow,
    maybeOfferDemo, lookAgain, installDemo, removeDemo, requestDemoRemoval, demoLibraryRows, isDemoRomPath, systemFolderUrl,
    openSettingsScreen, toggleSettingsScreen, closeScreen, toggleGameMenu, openSearchKeyboard, openScreen, isScreenOpen, screenCommand, screenKeydown,
    currentSettingsSection, openLibraryFolder, startLibraryFolderBrowser, selectSettingsSection, selectSettingsLevel, refreshSettingsScreen, effectiveSetting, loadSettings,
    loadLibraryState, flushLibraryState, libraryStateSync, importLibraryDataText, loadRuntimeInfo,
    pollRuntimeInstall, pollUpdate, loadAbout, versionChoices, activateSettingsRow, isInlinePlayerActive, requestPlayerExit, closeInlinePlayer, closePlayerDialog, movePlayerDialogSelection,
    activeGameSystemId, settingsScreenContext, stampGameSystem, tabGuard, showOtherTabNotice, saveCustomCollections, otherTabNoticeKeydown,
    lan, requestPlayerExit, closePlayerDialog, controllers, openControllers, closeControllers, refreshLanMark, playerSession, attract, attractTick, pickAttractGame, closeAttract, pollCheatInstall, pollPlayerPad, loadCollectionGames, toggleSavePicker, refreshSaveButtons, helpBarContext, renderHelpBar, heldVerticalAction, heldJumpTarget, heldJumpGrouping, heldJumpLabel, heldMove, selectGameAt, helpBarLauncherPages, helpBarOverflow, helpBarGameState, turnHelpBarPage, helpBar, noteInputDevice, systemPicker, openSystemPicker, tileInNextRow, togglePlayerFullscreen, unlockPreviewSound, playerEmulatorAdapter, onPlayerEvent: window.LobbyPlayerHost.onPlayerEvent, LobbyLibraryState: globalThis.LobbyLibraryState
  };`, context);

  return {
    api: context.__phase1a,
    settingsServer,
    foldersServer,
    lostGamesServer,
    savesServer,
    libraryStateServer,
    collectionsServer,
    demoServer,
    aboutServer,
    updateServer,
    runtimeServer,
    elements,
    video,
    images,
    crt,
    openCalls,
    popup,
    intervals,
    libraryStateCalls,
    playHistoryCalls,
    favoriteCalls,
    favoriteKeys,
    document,
    documentListeners,
    windowListeners,
    main,
    animationFrames,
    gamepadController,
    window,
    get gamepadActions() { return gamepadActions; },
  };
}

// BroadcastChannels of several tabs on one bus (delivered at once).
function createChannelBus() {
  const channels = new Set();
  return class FakeBroadcastChannel {
    constructor(name) { this.name = name; this.onmessage = null; channels.add(this); }
    postMessage(data) {
      for (const other of channels) if (other !== this && other.name === this.name) other.onmessage?.({ data });
    }
    close() { channels.delete(this); }
  };
}

function game(name, extras = {}) {
  return { name, romPath: `/games/${name}.zip`, image: null, thumbnail: null, marquee: null, video: null, ...extras };
}

function collectElementText(element) {
  if (!element) return '';
  return [element.textContent, ...element.children.map(collectElementText)].filter(Boolean).join(' ');
}

function installSystemState(harness, games) {
  harness.api.state.systems = [{ id: 'S', hasGamelist: true }];
  harness.api.state.currentIndex = 0;
  harness.api.state.systemGeneration = 1;
  harness.api.state.activeGames = games;
  harness.api.state.filteredGames = games;
  harness.api.state.biosSystemId = 'S';
  harness.api.state.biosStatus = 'not-needed';
}

test('system generations reject A completion after B starts and clear stale arrays immediately', async () => {
  const aLoad = deferred();
  const bLoad = deferred();
  const harness = createHarness({
    fetch: async (url, request = {}) => {
      if (url.endsWith('/A/gamelist.xml')) return aLoad.promise;
      if (url.endsWith('/B/gamelist.xml')) return bLoad.promise;
      const paths = JSON.parse(request.body).paths;
      return { ok: true, status: 200, json: async () => Object.fromEntries(paths.map((entry) => [entry, true])) };
    },
  });
  const { state, renderSystem } = harness.api;
  state.systems = [{ id: 'A', hasGamelist: true }, { id: 'B', hasGamelist: true }];
  state.activeGames = [game('OLD')];
  state.filteredGames = state.activeGames;
  state.activeGame = state.activeGames[0];

  renderSystem(0);
  renderSystem(1);
  assert.equal(state.activeGames.length, 0);
  assert.equal(state.filteredGames.length, 0);
  assert.equal(state.activeGame, null);
  assert.equal(harness.elements.get('es-play-btn').disabled, true);
  assert.equal(harness.elements.get('es-search-input').disabled, true);
  harness.api.moveGameSelection(1);
  harness.api.applySearch('OLD');
  assert.equal(state.activeGame, null);
  assert.equal(harness.elements.get('es-play-btn').disabled, true);

  aLoad.resolve({ ok: true, status: 200, text: async () => 'A' });
  await flushAsync();
  assert.equal(state.activeGames.length, 0);

  bLoad.resolve({ ok: true, status: 200, text: async () => 'B' });
  await flushAsync();
  assert.deepEqual(state.activeGames.map((entry) => entry.name), ['B']);
  assert.equal(state.activeGame.name, 'B');
});

test('system generations keep B active when B resolves before stale A', async () => {
  const aLoad = deferred();
  const bLoad = deferred();
  const harness = createHarness({
    fetch: async (url, request = {}) => {
      if (url.endsWith('/A/gamelist.xml')) return aLoad.promise;
      if (url.endsWith('/B/gamelist.xml')) return bLoad.promise;
      const paths = JSON.parse(request.body).paths;
      return { ok: true, status: 200, json: async () => Object.fromEntries(paths.map((entry) => [entry, true])) };
    },
  });
  const { state, renderSystem } = harness.api;
  state.systems = [{ id: 'A', hasGamelist: true }, { id: 'B', hasGamelist: true }];
  renderSystem(0);
  renderSystem(1);

  bLoad.resolve({ ok: true, status: 200, text: async () => 'B' });
  await flushAsync();
  assert.equal(state.activeGame.name, 'B');
  aLoad.resolve({ ok: true, status: 200, text: async () => 'A' });
  await flushAsync();
  assert.deepEqual(state.activeGames.map((entry) => entry.name), ['B']);
  assert.equal(state.activeGame.name, 'B');
});

test('in-flight system loads are shared and become resolved cache entries', async () => {
  const load = deferred();
  let gamelistFetches = 0;
  const harness = createHarness({
    fetch: async (url, request = {}) => {
      if (url.endsWith('/A/gamelist.xml')) { gamelistFetches++; return load.promise; }
      const paths = JSON.parse(request.body).paths;
      return { ok: true, status: 200, json: async () => Object.fromEntries(paths.map((entry) => [entry, true])) };
    },
  });
  harness.api.state.systems = [{ id: 'A', hasGamelist: true }];
  const first = harness.api.loadSystemGames('A');
  const second = harness.api.loadSystemGames('A');
  assert.equal(gamelistFetches, 1);
  load.resolve({ ok: true, status: 200, text: async () => 'A' });
  const [firstResult, secondResult] = await Promise.all([first, second]);
  assert.deepEqual(firstResult, secondResult);
  assert.equal(harness.api.state.cache.A.games[0].name, 'A');
});

test('stale video success, rejection, ended, and error callbacks cannot alter the new selection', async () => {
  const harness = createHarness();
  const a = game('A', { video: '/video/A.mp4', image: '/image/A.png' });
  const b = game('B', { video: '/video/B.mp4', image: '/image/B.png' });
  installSystemState(harness, [a, b]);
  const aPlay = deferred();
  const bPlay = deferred();
  harness.video.queuePlay(aPlay.promise);
  harness.video.queuePlay(bPlay.promise);

  harness.api.selectGame(a, 1);
  const staleEnded = harness.video.onended;
  const staleError = harness.video.onerror;
  harness.api.selectGame(b, 1);
  // Each selection shows its picture while its video waits (Phase 7.7b).
  const pictures = harness.images.length;
  aPlay.resolve();
  await flushAsync();
  staleEnded();
  staleError();
  assert.equal(harness.video.getAttribute('src'), '/video/B.mp4');
  assert.equal(harness.video.classList.contains('visible'), true);
  assert.equal(harness.crt.attached.length, 0);
  assert.equal(harness.images.length, pictures, 'no fallback to a picture');

  bPlay.resolve();
  await flushAsync();
  assert.deepEqual(harness.crt.attached, ['/video/B.mp4']);

  const rejectionHarness = createHarness();
  installSystemState(rejectionHarness, [a, b]);
  const rejectedA = deferred();
  const pendingB = deferred();
  rejectionHarness.video.queuePlay(rejectedA.promise);
  rejectionHarness.video.queuePlay(pendingB.promise);
  rejectionHarness.api.selectGame(a, 1);
  rejectionHarness.api.selectGame(b, 1);
  const shown = rejectionHarness.images.length;
  rejectedA.reject(new Error('A failed late'));
  await flushAsync();
  assert.equal(rejectionHarness.video.getAttribute('src'), '/video/B.mp4');
  assert.equal(rejectionHarness.video.classList.contains('visible'), true);
  assert.equal(rejectionHarness.images.length, shown, 'no fallback to a picture');
});

test('a selection\'s video starts once it has stayed 0.4 s; moving on before that plays nothing', () => {
  const timers = [];
  const harness = createHarness({ setTimeout: (callback, ms) => { timers.push({ callback, ms }); return timers.length; } });
  const a = game('A', { video: '/video/A.mp4', image: '/image/A.png' });
  const b = game('B', { video: '/video/B.mp4', image: '/image/B.png' });
  installSystemState(harness, [a, b]);
  harness.api.selectGame(a, 1);
  assert.equal(harness.video.getAttribute('src'), null, 'no video yet');
  assert.equal(harness.images.at(-1).src, '/image/A.png', 'the picture meanwhile');
  const waitA = timers.findLast((timer) => timer.ms === 400);
  harness.api.selectGame(b, 1);
  const waitB = timers.findLast((timer) => timer.ms === 400);
  waitA.callback();
  assert.equal(harness.video.getAttribute('src'), null, 'the game moved past plays nothing');
  waitB.callback();
  assert.equal(harness.video.getAttribute('src'), '/video/B.mp4');
});

// ---------- 1.1: the picture sets the panel's width ----------

test('a video fills the picture area when their shapes are near; another keeps its own', () => {
  const { previewFit } = createHarness().api;
  assert.equal(previewFit(800, 600, 640, 480), 'fill', '4:3 in 4:3');
  assert.equal(previewFit(768, 541, 640, 480), 'fill', 'a title of two lines: 6 % off');
  assert.equal(previewFit(800, 600, 720, 480), 'fill', 'Game Boy Advance: 11 % off');
  assert.equal(previewFit(800, 600, 534, 480), 'own', 'Game Boy: 20 % off');
  assert.equal(previewFit(800, 600, 360, 480), 'own', 'an upright arcade game');
  assert.equal(previewFit(942, 307, 640, 480), 'own', 'a narrow window');
  assert.equal(previewFit(800, 600, 0, 0), null, 'no picture yet');
  assert.equal(previewFit(0, 0, 640, 480), null, 'no layout');
});

test('the artwork hides only while a video shows a picture, and comes back when it ends', async () => {
  const harness = createHarness();
  const a = game('A', { video: '/video/A.mp4', image: '/image/A.png' });
  installSystemState(harness, [a]);
  const wrap = harness.elements.get('es-game-media-wrap');
  wrap.clientWidth = 800;
  wrap.clientHeight = 600;
  const loaded = () => harness.video.listeners.loadeddata.forEach((listener) => listener());
  loaded();
  assert.equal(wrap.dataset.video, undefined, 'a late event without a video changes nothing');

  harness.api.selectGame(a, 1);
  await flushAsync();
  assert.equal(wrap.dataset.video, undefined, 'the artwork stays until the first picture');
  loaded();
  assert.equal(wrap.dataset.video, 'fill');
  harness.video.onended();
  assert.equal(wrap.dataset.video, undefined, 'the video ended');

  harness.video.videoWidth = 180;
  harness.api.selectGame(a, 1);
  await flushAsync();
  loaded();
  assert.equal(wrap.dataset.video, 'own', 'upright');
  harness.api.selectGame(a, 1);
  assert.equal(wrap.dataset.video, undefined, 'the next selection starts with its artwork');
});

test('a title too high for its row is written smaller, in two steps', () => {
  const harness = createHarness();
  const title = harness.elements.get('es-game-title');
  const line = harness.elements.get('es-game-title-line');
  harness.elements.get('es-game-title-row').clientHeight = 98;
  // 25 characters a line at first, 40 and 65 when smaller.
  Object.defineProperty(line, 'offsetHeight', { get: () => {
    const [chars, height] = title.classList.contains('is-longest') ? [65, 15] : title.classList.contains('is-long') ? [40, 22] : [25, 35];
    return Math.ceil(title.textContent.length / chars) * height;
  } });
  const classes = (text) => {
    harness.api.setGameTitle(text);
    return ['is-long', 'is-longest'].filter((name) => title.classList.contains(name));
  };
  assert.deepEqual(classes('1942'), []);
  assert.deepEqual(classes('Alex Kidd in Miracle World (USA, Europe)'), [], 'two lines fit');
  assert.deepEqual(classes('Real Bout Fatal Fury 2 - The Newcomers / Real Bout Garou Densetsu 2'), ['is-long']);
  assert.deepEqual(classes('Dragon Quest Monsters 2 '.repeat(8)), ['is-long', 'is-longest']);
  assert.deepEqual(classes('1942'), [], 'the next name starts large again');
});

test('the logo heads the list, the CRT layer keeps the video\'s shape and the star its title', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'system', 'index.html'), 'utf8');
  const sidebar = html.slice(html.indexOf('<aside class="es-sidebar"'), html.indexOf('</aside>'));
  for (const id of ['arrow-left', 'arrow-right', 'es-system-logo', 'es-bios-badge', 'es-runtime-badge']) {
    assert.ok(sidebar.includes(`id="${id}"`), id);
  }
  // The count is in the search box: a click on it goes to the search.
  assert.match(sidebar, /<label class="es-sidebar-search">\s*<input[^>]*id="es-search-input"[^>]*>\s*<span[^>]*id="es-sidebar-title"/);
  const css = fs.readFileSync(path.join(__dirname, '..', 'system', 'css', 'es.css'), 'utf8');
  // The two rows share one height; what is below them starts after one gap.
  assert.match(css, /\.es-system-panel\{[^}]*flex: 0 0 var\(--head-height\);/);
  assert.match(css, /\.es-game-title-row\{[^}]*height: var\(--head-height\);/);
  assert.match(css, /\.es-sidebar-search\{[^}]*margin: var\(--head-gap\) /);
  assert.match(css, /\.es-game-panel\{[^}]*gap: var\(--head-gap\);/);
  assert.match(html, /id="es-game-title"><\/h2><button class="es-favorite-btn"/, 'no space could push the star to the next line');
  assert.match(css, /\.es-game-media-wrap canvas\{[^}]*object-fit: contain;/);
  assert.match(css, /\.es-game-media-wrap\[data-video="fill"\] :is\(video, canvas\)\{ object-fit: fill; \}/);
  assert.match(css, /\.es-main\{\s*flex: 0 0 var\(--panel-width\);/);
  // Only beside the list: under it (1100 px and less) SETTINGS left the window.
  assert.match(css, /@media \(min-width: 1101px\)\{\s*#app-view\.has-screen:not\(\.has-screen-live\) \.es-screen\{ margin-left:/);
  assert.match(css, /\.es-game-title\{[^}]*padding-right: var\(--star-room\);/);
});

test('stale image callbacks cannot replace current artwork', () => {
  const harness = createHarness();
  const a = game('A', { image: '/image/A.png' });
  const b = game('B', { image: '/image/B.png' });
  installSystemState(harness, [a, b]);
  harness.api.selectGame(a, 1);
  const imageA = harness.images[0];
  harness.api.selectGame(b, 1);
  const imageB = harness.images[1];

  imageA.load();
  assert.equal(harness.elements.get('es-game-media').style.backgroundImage, '');
  imageB.load();
  assert.equal(harness.elements.get('es-game-media').style.backgroundImage, 'url("/image/B.png")');
});

test('artwork falls back image to thumbnail to marquee to placeholder', () => {
  const directCases = [
    [game('Primary', { image: '/image/primary.png', thumbnail: '/image/thumb.png', marquee: '/image/marquee.png' }), '/image/primary.png'],
    [game('Thumbnail', { thumbnail: '/image/thumb.png', marquee: '/image/marquee.png' }), '/image/thumb.png'],
    [game('Marquee', { marquee: '/image/marquee.png' }), '/image/marquee.png'],
  ];
  for (const [candidateGame, expected] of directCases) {
    const directHarness = createHarness();
    installSystemState(directHarness, [candidateGame]);
    directHarness.api.selectGame(candidateGame, 1);
    assert.equal(directHarness.images[0].src, expected);
    directHarness.images[0].load();
    assert.equal(directHarness.elements.get('es-game-media').classList.contains('has-image'), true);
  }

  const noArtwork = game('None');
  const noArtworkHarness = createHarness();
  installSystemState(noArtworkHarness, [noArtwork]);
  noArtworkHarness.api.selectGame(noArtwork, 1);
  assert.equal(noArtworkHarness.images.length, 0);
  assert.equal(noArtworkHarness.elements.get('es-game-media').textContent, '🎮');

  const harness = createHarness();
  const fallbackGame = game('Fallback', {
    image: '/image/primary.png',
    thumbnail: '/image/thumb.png',
    marquee: '/image/marquee.png',
  });
  installSystemState(harness, [fallbackGame]);
  harness.api.selectGame(fallbackGame, 1);
  assert.equal(harness.images[0].src, '/image/primary.png');
  harness.images[0].fail();
  assert.equal(harness.images[1].src, '/image/thumb.png');
  harness.images[1].fail();
  assert.equal(harness.images[2].src, '/image/marquee.png');
  harness.images[2].load();
  assert.equal(harness.elements.get('es-game-media').style.backgroundImage, 'url("/image/marquee.png")');

  const allFailHarness = createHarness();
  installSystemState(allFailHarness, [fallbackGame]);
  allFailHarness.api.selectGame(fallbackGame, 1);
  allFailHarness.images[0].fail();
  allFailHarness.images[1].fail();
  allFailHarness.images[2].fail();
  assert.equal(allFailHarness.elements.get('es-game-media').textContent, '🎮');
  assert.equal(allFailHarness.elements.get('es-game-media').classList.contains('has-image'), false);
});

// An /api/bios?system=… answer (biosCheck.js).
function biosAnswer(file, { present = true, status = present ? 'present' : 'missing', required = true, caseVariant = null, unreadable = null, notes = [], hints = [] } = {}) {
  const payload = {
    verified: '2026-09-22',
    system: { file, required, status, notes },
    file: { file, kind: 'zip', present, caseVariant, unreadable, members: [], systems: {} },
    hints: hints.map((message) => ({ file, message })),
  };
  return { ok: true, status: 200, json: async () => payload };
}

test('BIOS checking gates launch, present BIOS is included, and absent BIOS is omitted', async () => {
  for (const available of [true, false]) {
    const biosLoad = deferred();
    const biosInfo = { label: 'A', core: 'psx', bios: { file: 'psx.zip', required: true } };
    const selected = game('Game');
    const harness = createHarness({
      infoFor: () => biosInfo,
      fetch: async () => biosLoad.promise,
    });
    harness.api.state.systems = [{ id: 'A', hasGamelist: true }];
    harness.api.state.cache.A = { games: [selected] };
    harness.api.renderSystem(0);
    await flushAsync();

    assert.equal(harness.api.state.biosStatus, 'checking');
    assert.equal(harness.elements.get('es-play-btn').disabled, true);
    harness.api.launchGame(selected, biosInfo, harness.api.state.systemGeneration);
    assert.equal(harness.openCalls.length, 0);

    biosLoad.resolve(biosAnswer('psx.zip', { present: available }));
    await flushAsync();
    assert.equal(harness.api.state.biosStatus, available ? 'present' : 'absent');
    assert.equal(harness.elements.get('es-play-btn').disabled, false);
    harness.elements.get('es-play-btn').click();
    assert.equal(harness.openCalls.length, 1);
    assert.equal(harness.openCalls[0].url.includes('bios='), available);
  }
});

test('a stale BIOS response cannot mutate the active system BIOS state or badge', async () => {
  const aBios = deferred();
  const bBios = deferred();
  const harness = createHarness({
    infoFor: (id) => ({ label: id, core: id, bios: { file: `${id}.zip`, required: true } }),
    fetch: async (url) => (url.endsWith('system=A') ? aBios.promise : bBios.promise),
  });
  harness.api.state.systems = [{ id: 'A', hasGamelist: true }, { id: 'B', hasGamelist: true }];
  harness.api.state.cache.A = { games: [game('A')] };
  harness.api.state.cache.B = { games: [game('B')] };
  harness.api.renderSystem(0);
  harness.api.renderSystem(1);
  await flushAsync();

  aBios.resolve(biosAnswer('A.zip'));
  await flushAsync();
  assert.equal(harness.api.state.biosSystemId, 'B');
  assert.equal(harness.api.state.biosStatus, 'checking');
  assert.equal(harness.elements.get('es-bios-badge').hidden, false);
  assert.equal(harness.elements.get('es-bios-badge').textContent, 'BIOS CHECK…');

  bBios.resolve(biosAnswer('B.zip', { present: false }));
  await flushAsync();
  assert.equal(harness.api.state.biosStatus, 'absent');
  assert.equal(harness.elements.get('es-bios-badge').hidden, false);
});

test('loaded games carry their system, and a system card resolves every game to itself', async () => {
  const selected = game('Game', { romPath: '/games/roms/A/Game.zip' });
  const harness = createHarness({ infoFor: (id) => ({ label: id, core: id.toLowerCase(), bios: null }) });
  const { api } = harness;
  api.state.systems = [{ id: 'A', hasGamelist: true }, { id: 'B', hasGamelist: true }];
  api.state.cache.A = { games: [selected], source: 'gamelist', error: null };
  assert.equal(api.activeGameSystemId(), 'A', 'without a game: the card');
  api.renderSystem(0);
  await flushAsync();

  assert.equal(selected.systemId, 'A');
  assert.equal(api.state.activeGame, selected);
  assert.equal(api.activeGameSystemId(), 'A');
  assert.equal(api.settingsScreenContext().systemId, 'A');
  assert.equal(api.state.saves.game.systemId, 'A');

  // A stamp is never overwritten: a game keeps the system it came from.
  const entry = { games: [game('Other', { systemId: 'B' }), game('Plain')] };
  api.stampGameSystem(entry, 'A');
  assert.deepEqual(entry.games.map((candidate) => candidate.systemId), ['B', 'A']);
  api.state.cache.B = { games: [game('Late')], source: 'gamelist', error: null };
  const loaded = await api.loadSystemGames('B');
  assert.equal(loaded.games[0].systemId, 'B');
});

test('a game of another system than its card uses its own system for PLAY, BIOS, Favorite, settings and saves', async () => {
  const bBios = deferred();
  const own = game('Own', { romPath: '/games/roms/A/Own.zip' });
  const guest = game('Guest', { romPath: '/games/roms/B/Guest.zip', systemId: 'B' });
  const biosUrls = [];
  const harness = createHarness({
    infoFor: (id) => (id === 'B'
      ? { label: 'B', core: 'bcore', bios: { file: 'b.zip', required: true } }
      : { label: id, core: 'acore', bios: null }),
    fetch: async (url) => {
      if (url.startsWith('/api/bios')) {
        biosUrls.push(url);
        return bBios.promise;
      }
      return { ok: false, status: 404, json: async () => ({}) };
    },
  });
  const { api } = harness;
  api.state.systems = [{ id: 'A', hasGamelist: true }, { id: 'B', hasGamelist: true }];
  api.state.cache.A = { games: [own, guest], source: 'gamelist', error: null };
  api.renderSystem(0);
  await flushAsync();
  assert.equal(api.state.activeGame, own);
  assert.equal(api.state.biosStatus, 'not-needed');
  assert.equal(harness.elements.get('es-bios-badge').hidden, true);

  api.selectGame(guest, api.state.systemGeneration);
  assert.equal(api.activeGameSystemId(), 'B');
  assert.equal(api.state.biosSystemId, 'B');
  assert.equal(api.state.biosStatus, 'checking');
  assert.deepEqual(biosUrls, ['/api/bios?system=B']);
  assert.equal(harness.elements.get('es-bios-badge').textContent, 'BIOS CHECK…');
  assert.equal(harness.elements.get('es-play-btn').disabled, true, 'the game\'s own BIOS gates PLAY');
  assert.deepEqual(harness.libraryStateCalls.at(-1), { systemId: 'A', romPath: guest.romPath }, 'the remembered selection is the card\'s');

  bBios.resolve(biosAnswer('b.zip'));
  await flushAsync();
  assert.equal(api.state.biosStatus, 'present');
  assert.equal(harness.elements.get('es-play-btn').disabled, false);
  const query = launchQuery(harness);
  assert.equal(query.get('system'), 'B');
  assert.equal(query.get('core'), 'bcore');
  assert.equal(query.get('bios'), '/games/bios/b.zip');
  assert.deepEqual(harness.playHistoryCalls.at(-1), { systemId: 'B', romPath: guest.romPath });

  harness.elements.get('es-favorite-btn').click();
  assert.deepEqual(harness.favoriteCalls.at(-1), { systemId: 'B', romPath: guest.romPath, favorite: true });
  assert.equal(api.settingsScreenContext().systemId, 'B');
  assert.equal(api.settingsScreenContext().gamePath, 'Guest.zip');
  assert.equal(api.state.saves.game.systemId, 'B');
  assert.ok(harness.savesServer.requests.some((request) => request.url.includes('system=B')));

  // Back on a game of the card's system, the BIOS state follows it again.
  api.selectGame(own, api.state.systemGeneration);
  assert.equal(api.state.biosSystemId, 'A');
  assert.equal(api.state.biosStatus, 'not-needed');
  assert.equal(harness.elements.get('es-bios-badge').hidden, true);
  assert.equal(harness.elements.get('es-play-btn').disabled, false);

  // B again: its answer is remembered for this card visit, so PLAY does not
  // wait and the badge does not flash BIOS CHECK…; a new visit checks again.
  api.selectGame(guest, api.state.systemGeneration);
  assert.equal(api.state.biosStatus, 'present');
  assert.equal(harness.elements.get('es-play-btn').disabled, false);
  assert.equal(biosUrls.length, 1);
  api.renderSystem(0);
  await flushAsync();
  api.selectGame(guest, api.state.systemGeneration);
  assert.equal(biosUrls.length, 2);
});

test('a BIOS answer for a game no longer selected is dropped', async () => {
  const answers = { B: deferred(), C: deferred() };
  const b = game('B game', { romPath: '/games/roms/B/B.zip', systemId: 'B' });
  const c = game('C game', { romPath: '/games/roms/C/C.zip', systemId: 'C' });
  const harness = createHarness({
    infoFor: (id) => ({ label: id, core: id.toLowerCase(), bios: { file: `${id}.zip`, required: true } }),
    fetch: async (url) => (url.startsWith('/api/bios')
      ? answers[url.slice(-1)].promise
      : { ok: false, status: 404, json: async () => ({}) }),
  });
  const { api } = harness;
  api.state.systems = [{ id: 'A', hasGamelist: true }];
  api.state.cache.A = { games: [b, c], source: 'gamelist', error: null };
  api.renderSystem(0);
  await flushAsync();
  api.selectGame(b, api.state.systemGeneration);
  api.selectGame(c, api.state.systemGeneration);
  answers.B.resolve(biosAnswer('B.zip'));
  await flushAsync();
  assert.equal(api.state.biosSystemId, 'C');
  assert.equal(api.state.biosStatus, 'checking');
  assert.equal(harness.elements.get('es-play-btn').disabled, true);
  answers.C.resolve(biosAnswer('C.zip', { present: false }));
  await flushAsync();
  assert.equal(api.state.biosStatus, 'absent');
  assert.equal(harness.elements.get('es-bios-badge').textContent, '⚠ REQUIRED BIOS MISSING');
});

test('one named popup owns one close poll across repeated launches', () => {
  const harness = createHarness();
  const pageIntervals = harness.intervals.length; // the page's own (attractMode.js)
  const selected = game('Game');
  installSystemState(harness, [selected]);
  harness.api.state.activeGame = selected;
  harness.api.launchGame(selected, { label: 'S', core: 'S', bios: null }, 1);
  harness.api.launchGame(selected, { label: 'S', core: 'S', bios: null }, 1);
  assert.equal(harness.openCalls.length, 2);
  assert.deepEqual(harness.playHistoryCalls, [
    { systemId: 'S', romPath: selected.romPath },
    { systemId: 'S', romPath: selected.romPath },
  ]);
  const polls = harness.intervals.slice(pageIntervals);
  assert.equal(polls.length, 2);
  assert.equal(polls[0].cleared, true);
  assert.equal(polls[1].cleared, false);
  assert.equal(harness.api.state.playerWindow, harness.popup);

  const generationBeforeClose = harness.api.state.mediaGeneration;
  harness.popup.closed = true;
  polls[1].callback();
  polls[1].callback();
  assert.equal(polls[1].cleared, true);
  assert.equal(harness.api.state.playerOpen, false);
  assert.equal(harness.api.state.playerWindow, null);
  assert.ok(harness.api.state.mediaGeneration > generationBeforeClose);
});

test('launch suspension invalidates a pending preview callback', async () => {
  const harness = createHarness();
  const selected = game('Game', { video: '/video/Game.mp4' });
  installSystemState(harness, [selected]);
  const play = deferred();
  harness.video.queuePlay(play.promise);
  harness.api.selectGame(selected, 1);
  harness.api.launchGame(selected, { label: 'S', core: 'S', bios: null }, 1);
  play.resolve();
  await flushAsync();
  assert.equal(harness.crt.attached.length, 0);
  assert.equal(harness.video.getAttribute('src'), null);
});

test('unsupported systems remain browsable but cannot open an invalid EmulatorJS core', () => {
  const unsupportedInfo = { label: 'Unsupported', core: null, bios: null };
  const harness = createHarness({ infoFor: () => unsupportedInfo });
  const selected = game('Archive Only');
  installSystemState(harness, [selected]);
  harness.api.selectGame(selected, 1);

  assert.equal(harness.elements.get('es-play-btn').disabled, true);
  harness.api.launchGame(selected, unsupportedInfo, 1);
  assert.equal(harness.openCalls.length, 0);
  assert.match(harness.elements.get('es-status-text').textContent, /CORE NOT SUPPORTED/);
});

test('system and raw ROM selections are persisted only at meaningful selection changes', async () => {
  const first = game('First', { romPath: '/games/roms/B/First.zip' });
  const second = game('Second', { romPath: '/games/roms/B/Second.zip' });
  const harness = createHarness();
  harness.api.state.systems = [
    { id: 'A', hasGamelist: true },
    { id: 'B', hasGamelist: true },
  ];
  harness.api.state.cache.B = { games: [first, second], source: 'gamelist', error: null };

  harness.api.renderSystem(1);
  await flushAsync();
  harness.api.selectGame(second, harness.api.state.systemGeneration);

  assert.deepEqual(harness.libraryStateCalls[0], { systemId: 'B', romPath: null });
  assert.deepEqual(harness.libraryStateCalls.at(-1), {
    systemId: 'B',
    romPath: '/games/roms/B/Second.zip',
  });
  assert.equal(harness.libraryStateCalls.some((entry) => entry.romPath?.startsWith('/Users/')), false);
});

test('startup restores a saved folder system and raw ROM selection', async () => {
  const first = game('First', { romPath: '/games/roms/B/First.zip' });
  const remembered = game('Remembered', { romPath: '/games/roms/B/Remembered.zip' });
  const harness = createHarness({
    savedSelection: { systemId: 'B', romPath: remembered.romPath },
    fetch: async (url) => {
      if (url === '/api/systems') {
        return {
          ok: true,
          status: 200,
          json: async () => [
            { id: 'A', hasGamelist: false, hasGames: true },
            { id: 'B', hasGamelist: false, hasGames: true },
          ],
        };
      }
      if (url.includes('system=B')) {
        return { ok: true, status: 200, json: async () => ({ games: [first, remembered] }) };
      }
      throw new Error(`Unexpected fetch: ${url}`);
    },
  });

  await harness.api.init();
  await flushAsync(10);
  assert.equal(harness.api.state.systems[harness.api.state.currentIndex].id, 'B');
  assert.equal(harness.api.state.activeGame, remembered);
});

test('missing saved systems and games fall back to current library defaults', async () => {
  for (const savedSelection of [
    { systemId: 'REMOVED', romPath: '/games/roms/REMOVED/Old.zip' },
    { systemId: 'A', romPath: '/games/roms/A/Removed.zip' },
  ]) {
    const available = game('Available', { romPath: '/games/roms/A/Available.zip' });
    const harness = createHarness({
      savedSelection,
      fetch: async (url) => {
        if (url === '/api/systems') {
          return {
            ok: true,
            status: 200,
            json: async () => [{ id: 'A', hasGamelist: false, hasGames: true }],
          };
        }
        if (url.includes('system=A')) {
          return { ok: true, status: 200, json: async () => ({ games: [available] }) };
        }
        throw new Error(`Unexpected fetch: ${url}`);
      },
    });
    await harness.api.init();
    await flushAsync(10);
    assert.equal(harness.api.state.systems[harness.api.state.currentIndex].id, 'A');
    assert.equal(harness.api.state.activeGame, available);
  }
});

test('a saved-system restore cannot override newer system navigation', async () => {
  const aLoad = deferred();
  const bGame = game('B Game', { romPath: '/games/roms/B/B Game.zip' });
  const harness = createHarness({
    savedSelection: { systemId: 'A', romPath: '/games/roms/A/A Saved.zip' },
    fetch: async (url) => {
      if (url === '/api/systems') {
        return {
          ok: true,
          status: 200,
          json: async () => [
            { id: 'A', hasGamelist: false, hasGames: true },
            { id: 'B', hasGamelist: false, hasGames: true },
          ],
        };
      }
      if (url.includes('system=A')) return aLoad.promise;
      if (url.includes('system=B')) {
        return { ok: true, status: 200, json: async () => ({ games: [bGame] }) };
      }
      throw new Error(`Unexpected fetch: ${url}`);
    },
  });

  await harness.api.init();
  harness.api.renderSystem(harness.api.state.systems.findIndex((system) => system.id === 'B'));
  await flushAsync(10);
  aLoad.resolve({
    ok: true,
    status: 200,
    json: async () => ({ games: [game('A Saved', { romPath: '/games/roms/A/A Saved.zip' })] }),
  });
  await flushAsync(10);

  assert.equal(harness.api.state.systems[harness.api.state.currentIndex].id, 'B');
  assert.equal(harness.api.state.activeGame, bGame);
  assert.equal(harness.libraryStateCalls.at(-1).systemId, 'B');
});

test('newer game selection wins if a saved-game restoration loses media ownership', async () => {
  const load = deferred();
  const remembered = game('Remembered', { romPath: '/games/roms/A/Remembered.zip' });
  const chosen = game('Chosen', { romPath: '/games/roms/A/Chosen.zip' });
  const harness = createHarness({ savedSelection: { systemId: 'A', romPath: remembered.romPath } });
  harness.api.state.systems = [{ id: 'A', hasGamelist: false }];
  harness.api.state.cache.A = load.promise;
  harness.api.renderSystem(0, { restoreRomPath: remembered.romPath });

  harness.api.state.activeGames = [remembered, chosen];
  harness.api.state.filteredGames = [remembered, chosen];
  harness.api.selectGame(chosen, harness.api.state.systemGeneration);
  load.resolve({ games: [remembered, chosen], source: 'scan', error: null });
  await flushAsync(10);

  assert.equal(harness.api.state.activeGame, chosen);
  assert.equal(harness.libraryStateCalls.at(-1).romPath, chosen.romPath);
});

test('saved unsupported systems restore for browsing without enabling PLAY', async () => {
  const archived = game('Archive', { romPath: '/games/roms/U/Archive.zip' });
  const harness = createHarness({
    savedSelection: { systemId: 'U', romPath: archived.romPath },
    infoFor: (id) => ({ label: id, core: id === 'U' ? null : id, bios: null }),
    fetch: async (url) => {
      if (url === '/api/systems') {
        return {
          ok: true,
          status: 200,
          json: async () => [
            { id: 'A', hasGamelist: false, hasGames: true },
            { id: 'U', hasGamelist: false, hasGames: true },
          ],
        };
      }
      if (url.includes('system=U')) {
        return { ok: true, status: 200, json: async () => ({ games: [archived] }) };
      }
      throw new Error(`Unexpected fetch: ${url}`);
    },
  });

  await harness.api.init();
  await flushAsync(10);
  assert.equal(harness.api.state.systems[harness.api.state.currentIndex].id, 'U');
  assert.equal(harness.api.state.activeGame, archived);
  assert.equal(harness.elements.get('es-play-btn').disabled, true);
});

test('parser preserves distinct thumbnail and marquee paths for ordered fallback', () => {
  const values = {
    path: './roms/Game.zip',
    name: 'Game',
    image: './media/image.png',
    thumbnail: './media/thumb.png',
    marquee: './media/marquee.png',
  };
  const gameNode = {
    querySelector(tag) { return values[tag] ? { textContent: values[tag] } : null; },
  };
  class FakeDOMParser {
    parseFromString() {
      return {
        documentElement: { tagName: 'gameList' },
        querySelector() { return null; },
        querySelectorAll(selector) { return selector === 'gameList > game' ? [gameNode] : []; },
      };
    }
  }
  const context = vm.createContext({ DOMParser: FakeDOMParser });
  vm.runInContext(`${PARSER_SOURCE}\n;globalThis.__parse = parseGamelist;`, context);
  const parsed = context.__parse('<gameList/>', '/games/roms/test')[0];
  assert.equal(parsed.image, '/games/roms/test/media/image.png');
  assert.equal(parsed.thumbnail, '/games/roms/test/media/thumb.png');
  assert.equal(parsed.marquee, '/games/roms/test/media/marquee.png');
});

test('parser rejects well-formed but unexpected XML instead of treating it as an empty gamelist', () => {
  class WrongRootDOMParser {
    parseFromString() {
      return {
        documentElement: { tagName: 'html' },
        querySelector() { return null; },
        querySelectorAll() { return []; },
      };
    }
  }
  const context = vm.createContext({ DOMParser: WrongRootDOMParser });
  vm.runInContext(`${PARSER_SOURCE}\n;globalThis.__parse = parseGamelist;`, context);
  assert.throws(() => context.__parse('<html/>', '/games/roms/test'), /gameList/);
});

test('initial library failures are visible and retry reuses the normal initialization path', async () => {
  let systemsCalls = 0;
  const selected = game('Recovered');
  const harness = createHarness({
    console: QUIET_CONSOLE,
    fetch: async (url) => {
      if (url === '/api/systems') {
        systemsCalls++;
        if (systemsCalls === 1) return { ok: false, status: 503, json: async () => ({}) };
        return {
          ok: true,
          status: 200,
          json: async () => [{ id: 'A', hasGamelist: false, hasGames: true }],
        };
      }
      if (url.startsWith('/api/scan-folder')) {
        return { ok: true, status: 200, json: async () => ({ games: [selected] }) };
      }
      throw new Error(`Unexpected fetch: ${url}`);
    },
  });

  await harness.api.init();
  assert.equal(harness.elements.get('es-sidebar-title').textContent, 'NO SIGNAL');
  assert.match(harness.elements.get('es-status-text').textContent, /LIBRARY LOAD FAILED/);
  assert.equal(harness.elements.get('es-status-action').hidden, false);

  harness.elements.get('es-status-action').click();
  await flushAsync(10);
  assert.equal(systemsCalls, 2);
  assert.equal(harness.api.state.activeGame.name, 'Recovered');
  assert.equal(harness.elements.get('es-sidebar-title').textContent, '1 GAME');
});

test('malformed and unexpected initial system responses produce the retry state', async () => {
  const responses = [
    { ok: true, status: 200, json: async () => { throw new SyntaxError('bad json'); } },
    { ok: true, status: 200, json: async () => ({ systems: [] }) },
  ];

  for (const response of responses) {
    const harness = createHarness({ console: QUIET_CONSOLE, fetch: async () => response });
    await harness.api.init();
    assert.equal(harness.elements.get('es-sidebar-title').textContent, 'NO SIGNAL');
    assert.match(harness.elements.get('es-status-text').textContent, /LIBRARY LOAD FAILED/);
    assert.equal(harness.elements.get('es-status-action').textContent, 'RETRY');
  }
});

test('malformed gamelist offers an explicit generation-owned folder scan fallback', async () => {
  const scanned = game('Scanned', { romPath: '/games/roms/A/Scanned.zip' });
  const remembered = game('Remembered', { romPath: '/games/roms/A/Remembered.zip' });
  const harness = createHarness({
    console: QUIET_CONSOLE,
    parseGamelist: () => { throw new Error('parsererror'); },
    fetch: async (url) => {
      if (url.endsWith('/A/gamelist.xml')) {
        return { ok: true, status: 200, text: async () => '<broken>' };
      }
      if (url.startsWith('/api/scan-folder')) {
        return { ok: true, status: 200, json: async () => ({ games: [scanned, remembered] }) };
      }
      throw new Error(`Unexpected fetch: ${url}`);
    },
  });
  harness.api.state.systems = [{ id: 'A', hasGamelist: true }];
  harness.api.renderSystem(0, { restoreRomPath: remembered.romPath });
  await flushAsync();

  assert.equal(harness.elements.get('es-sidebar-title').textContent, 'LOAD ERROR');
  assert.match(harness.elements.get('es-status-text').textContent, /GAMELIST IS BUSTED/);
  assert.equal(harness.elements.get('es-status-action').textContent, 'SCAN FOLDER');

  harness.elements.get('es-status-action').click();
  await flushAsync(10);
  assert.equal(harness.api.state.activeLoadSource, 'scan-fallback');
  assert.equal(harness.api.state.activeGame.name, 'Remembered');
  assert.match(harness.elements.get('es-status-text').textContent, /USING FOLDER SCAN/);
});

test('gamelist HTTP failure, failed fallback scan, missing gamelist, and true empty are distinct', async () => {
  const failed = createHarness({
    console: QUIET_CONSOLE,
    fetch: async (url) => {
      if (url.endsWith('/A/gamelist.xml')) return { ok: false, status: 500, text: async () => '' };
      if (url.startsWith('/api/scan-folder')) return { ok: false, status: 500, json: async () => ({}) };
      throw new Error(`Unexpected fetch: ${url}`);
    },
  });
  failed.api.state.systems = [{ id: 'A', hasGamelist: true }];
  failed.api.renderSystem(0);
  await flushAsync();
  assert.match(failed.elements.get('es-status-text').textContent, /GAMELIST COULD NOT BE LOADED/);
  failed.elements.get('es-status-action').click();
  await flushAsync(10);
  assert.match(failed.elements.get('es-status-text').textContent, /FOLDER SCAN FAILED/);
  assert.equal(failed.elements.get('es-sidebar-title').textContent, 'LOAD ERROR');

  const scanOnly = createHarness({
    fetch: async () => ({ ok: true, status: 200, json: async () => ({ games: [game('NoMeta')] }) }),
  });
  scanOnly.api.state.systems = [{ id: 'B', hasGamelist: false }];
  scanOnly.api.renderSystem(0);
  await flushAsync();
  assert.equal(scanOnly.api.state.activeLoadSource, 'scan');
  assert.match(scanOnly.elements.get('es-status-text').textContent, /NO GAMELIST/);

  const empty = createHarness({
    parseGamelist: () => [],
    fetch: async () => ({ ok: true, status: 200, text: async () => '<gameList />' }),
  });
  empty.api.state.systems = [{ id: 'C', hasGamelist: true }];
  empty.api.renderSystem(0);
  await flushAsync();
  assert.equal(empty.api.state.activeLoadSource, 'gamelist');
  assert.match(empty.elements.get('es-sidebar-list').innerHTML, /Gamelist loaded/);
});

test('blocked popup shows actionable feedback and resumes preview ownership', () => {
  const harness = createHarness({ popupBlocked: true });
  const selected = game('Blocked');
  installSystemState(harness, [selected]);
  harness.api.state.activeGame = selected;
  const before = harness.api.state.mediaGeneration;

  harness.api.launchGame(selected, { label: 'S', core: 'S', bios: null }, 1);

  assert.equal(harness.api.state.playerOpen, false);
  assert.ok(harness.api.state.mediaGeneration > before);
  assert.match(harness.elements.get('es-status-text').textContent, /POPUP BLOCKED/);
  assert.equal(harness.elements.get('es-status').hidden, false);
  assert.equal(harness.playHistoryCalls.length, 0);
});

test('history storage failure cannot interrupt a successfully claimed popup launch', () => {
  const harness = createHarness({ recordPlayThrows: true });
  const selected = game('Storage Failure');
  installSystemState(harness, [selected]);
  harness.api.state.activeGame = selected;

  assert.doesNotThrow(() => {
    harness.api.launchGame(selected, { label: 'S', core: 'S', bios: null }, 1);
  });
  assert.equal(harness.openCalls.length, 1);
  assert.equal(harness.playHistoryCalls.length, 1);
  assert.equal(harness.api.state.playerOpen, true);
});

test('Favorite button reflects each selected game and toggles persisted library state', () => {
  const favorite = game('Favorite', { romPath: '/games/roms/S/Favorite.zip' });
  const ordinary = game('Ordinary', { romPath: '/games/roms/S/Ordinary.zip' });
  const harness = createHarness({
    favoriteKeys: [JSON.stringify(['S', favorite.romPath])],
  });
  installSystemState(harness, [favorite, ordinary]);

  harness.api.selectGame(favorite, 1);
  const button = harness.elements.get('es-favorite-btn');
  assert.equal(button.disabled, false);
  assert.equal(button.getAttribute('aria-pressed'), 'true');
  assert.match(button.textContent, /★/);

  harness.api.selectGame(ordinary, 1);
  assert.equal(button.getAttribute('aria-pressed'), 'false');
  assert.match(button.textContent, /☆/);
  button.click();
  assert.equal(button.getAttribute('aria-pressed'), 'true');
  assert.deepEqual(harness.favoriteCalls.at(-1), {
    systemId: 'S', romPath: ordinary.romPath, favorite: true,
  });

  button.click();
  assert.equal(button.getAttribute('aria-pressed'), 'false');
  assert.equal(harness.favoriteCalls.at(-1).favorite, false);
});

test('failed or stale Favorite updates cannot change the wrong game UI', async () => {
  const first = game('First', { romPath: '/games/roms/A/First.zip' });
  const second = game('Second', { romPath: '/games/roms/B/Second.zip' });
  const failed = createHarness({ favoriteWriteFails: true });
  installSystemState(failed, [first]);
  failed.api.selectGame(first, 1);
  failed.elements.get('es-favorite-btn').click();
  assert.equal(failed.elements.get('es-favorite-btn').getAttribute('aria-pressed'), 'false');

  let harness;
  harness = createHarness({
    onFavoriteToggle: () => harness.api.renderSystem(1),
  });
  harness.api.state.systems = [
    { id: 'A', hasGamelist: false },
    { id: 'B', hasGamelist: false },
  ];
  harness.api.state.currentIndex = 0;
  harness.api.state.systemGeneration = 1;
  harness.api.state.activeGames = [first];
  harness.api.state.filteredGames = [first];
  harness.api.state.biosSystemId = 'A';
  harness.api.state.biosStatus = 'not-needed';
  harness.api.state.cache.B = { games: [second], source: 'scan', error: null };
  harness.api.selectGame(first, 1);
  harness.elements.get('es-favorite-btn').click();
  await flushAsync(10);

  assert.equal(harness.api.state.activeGame, second);
  assert.equal(harness.elements.get('es-favorite-btn').getAttribute('aria-pressed'), 'false');
});

test('Surprise candidate selection excludes the current game when alternatives exist', () => {
  const current = { systemId: 'A', game: game('Current', { romPath: '/games/roms/A/Current.zip' }) };
  const other = { systemId: 'B', game: game('Other', { romPath: '/games/roms/B/Other.zip' }) };
  assert.equal(
    createHarness().api.pickSurpriseCandidate([current, other], {
      systemId: 'A', romPath: current.game.romPath,
    }, () => 0),
    other,
  );
  assert.equal(createHarness().api.pickSurpriseCandidate([current], {
    systemId: 'A', romPath: current.game.romPath,
  }, () => 0), current);
});

test('Surprise loads supported systems on demand and navigates cross-system without playing', async () => {
  const current = game('Current', { romPath: '/games/roms/nes/Current.zip' });
  const other = game('Other NES', { romPath: '/games/roms/nes/Other.zip' });
  const gb = game('GB Pick', { romPath: '/games/roms/gb/Pick.gb' });
  const unsupported = game('Unsupported', { romPath: '/games/roms/U/Nope.zip' });
  const harness = createHarness({
    infoFor: (id) => ({ label: id, core: id === 'U' ? null : id, bios: null }),
  });
  harness.api.state.systems = [
    { id: 'nes', hasGamelist: false },
    { id: 'gb', hasGamelist: false },
    { id: 'U', hasGamelist: false },
  ];
  harness.api.state.currentIndex = 0;
  harness.api.state.systemGeneration = 1;
  harness.api.state.activeGames = [current, other];
  harness.api.state.filteredGames = [current, other];
  harness.api.state.activeGame = current;
  harness.api.state.cache.nes = { games: [current, other], source: 'scan', error: null };
  harness.api.state.cache.gb = { games: [gb], source: 'scan', error: null };
  harness.api.state.cache.U = { games: [unsupported], source: 'scan', error: null };

  const target = await harness.api.surpriseMe(() => 0.99);
  await flushAsync(10);
  assert.equal(target.systemId, 'gb');
  assert.equal(harness.api.state.systems[harness.api.state.currentIndex].id, 'gb');
  assert.equal(harness.api.state.activeGame, gb);
  assert.equal(harness.openCalls.length, 0);
  assert.equal(harness.playHistoryCalls.length, 0);

  harness.api.launchGame(gb, { label: 'gb', core: 'gb', bios: null }, harness.api.state.systemGeneration);
  assert.equal(harness.openCalls.length, 1);
  assert.equal(harness.playHistoryCalls.length, 1);
});

test('manual navigation and a newer Surprise supersede stale Surprise work', async () => {
  const aLoad = deferred();
  const a = game('A Pick', { romPath: '/games/roms/A/A.zip' });
  const b = game('B Pick', { romPath: '/games/roms/B/B.zip' });
  const harness = createHarness({
    fetch: async (url) => {
      if (url.includes('system=A')) return aLoad.promise;
      throw new Error(`Unexpected fetch: ${url}`);
    },
  });
  harness.api.state.systems = [
    { id: 'A', hasGamelist: false },
    { id: 'B', hasGamelist: false },
  ];
  harness.api.state.cache.B = { games: [b], source: 'scan', error: null };

  const pending = harness.api.surpriseMe(() => 0);
  harness.elements.get('arrow-right').click();
  await flushAsync(10);
  aLoad.resolve({ ok: true, status: 200, json: async () => ({ games: [a] }) });
  await pending;
  await flushAsync(10);
  assert.equal(harness.api.state.systems[harness.api.state.currentIndex].id, 'B');
  assert.equal(harness.api.state.activeGame, b);

  const secondHarnessLoad = deferred();
  const secondHarness = createHarness({
    fetch: async (url) => {
      if (url.includes('system=A')) return secondHarnessLoad.promise;
      throw new Error(`Unexpected fetch: ${url}`);
    },
  });
  secondHarness.api.state.systems = [
    { id: 'A', hasGamelist: false },
    { id: 'B', hasGamelist: false },
  ];
  secondHarness.api.state.cache.B = { games: [b], source: 'scan', error: null };
  const firstSurprise = secondHarness.api.surpriseMe(() => 0);
  const secondSurprise = secondHarness.api.surpriseMe(() => 0.99);
  secondHarnessLoad.resolve({ ok: true, status: 200, json: async () => ({ games: [a] }) });
  await Promise.all([firstSurprise, secondSurprise]);
  await flushAsync(10);
  assert.equal(secondHarness.api.state.systems[secondHarness.api.state.currentIndex].id, 'B');
  assert.equal(secondHarness.api.state.activeGame, b);
});

test('Surprise reports an empty playable pool without opening a player', async () => {
  const harness = createHarness({
    infoFor: (id) => ({ label: id, core: id === 'U' ? null : id, bios: null }),
  });
  harness.api.state.systems = [
    { id: 'E', hasGamelist: false },
    { id: 'F', hasGamelist: true },
    { id: 'U', hasGamelist: false },
  ];
  harness.api.state.cache.E = { games: [], source: 'scan', error: null };
  harness.api.state.cache.F = {
    games: [], source: 'gamelist',
    error: { kind: 'gamelist', message: 'BROKEN', canScan: true },
  };
  harness.api.state.cache.U = { games: [game('Nope')], source: 'scan', error: null };

  assert.equal(await harness.api.surpriseMe(() => 0), null);
  assert.match(harness.elements.get('es-status-text').textContent, /NOTHING PLAYABLE/);
  assert.equal(harness.openCalls.length, 0);
  assert.equal(harness.playHistoryCalls.length, 0);
});

test('optional and required missing BIOS badges use accurate wording', async () => {
  for (const required of [false, true]) {
    const harness = createHarness({
      infoFor: () => ({ label: 'A', core: 'A', bios: { file: 'A.zip', required } }),
      fetch: async () => biosAnswer('A.zip', { present: false, required }),
    });
    harness.api.state.systems = [{ id: 'A', hasGamelist: true }];
    harness.api.state.cache.A = { games: [game('A')], source: 'gamelist', error: null };
    harness.api.renderSystem(0);
    await flushAsync();
    assert.match(
      harness.elements.get('es-bios-badge').textContent,
      required ? /REQUIRED BIOS MISSING/ : /OPTIONAL BIOS MISSING/
    );
  }
});

test('game list uses one focusable listbox with selected non-Tabbable options', () => {
  assert.match(INDEX_SOURCE, /id="es-sidebar-list"[^>]*role="listbox"[\s\S]*?tabindex="0"/);
  assert.match(INDEX_SOURCE, /id="es-search-input"[^>]*aria-label="Search games"/);
  assert.match(INDEX_SOURCE, /class="es-game-desc-box"[^>]*role="region"[^>]*tabindex="0"/);
  assert.match(INDEX_SOURCE, /id="fullscreen-prompt"[^>]*role="dialog"[^>]*aria-modal="true"/);
  assert.match(INDEX_SOURCE, /id="es-system-logo"[^>]*role="img"/);
  assert.match(INDEX_SOURCE, /id="es-bios-badge"[^>]*role="status"[^>]*aria-live="polite"/);

  const harness = createHarness();
  const games = [game('One'), game('Two')];
  installSystemState(harness, games);
  harness.api.applySearch('');

  const rows = harness.elements.get('es-sidebar-list').children;
  assert.equal(rows.length, 2);
  assert.equal(rows[0].getAttribute('role'), 'option');
  assert.equal(rows[0].getAttribute('tabindex'), '-1');
  assert.equal(rows[0].getAttribute('aria-selected'), 'true');
  assert.equal(rows[0].title, 'One');
  assert.equal(rows[1].getAttribute('aria-selected'), 'false');
  assert.equal(
    harness.elements.get('es-sidebar-list').getAttribute('aria-activedescendant'),
    rows[0].id,
  );

  harness.api.moveGameSelection(1);
  assert.equal(rows[0].getAttribute('aria-selected'), 'false');
  assert.equal(rows[1].getAttribute('aria-selected'), 'true');
  assert.equal(harness.elements.get('es-game-title').getAttribute('title'), 'Two');
  assert.equal(harness.elements.get('es-sidebar-list').getAttribute('aria-activedescendant'), rows[1].id);
});

test('preview and CRT work wait for launcher entry, then resume the current generation', async () => {
  const harness = createHarness({ overlay: 'splash-screen' });
  const selected = game('Preview', {
    video: '/games/roms/S/media/videos/Preview.mp4',
    image: '/games/roms/S/media/images/Preview.png',
  });
  installSystemState(harness, [selected]);
  harness.video.queuePlay(Promise.resolve());

  harness.api.applySearch('');
  await flushAsync();
  assert.equal(harness.api.state.activeGame, selected);
  assert.equal(harness.video.getAttribute('src'), null);
  assert.equal(harness.crt.attached.length, 0);
  assert.equal(harness.images.length, 0);

  harness.elements.delete('splash-screen');
  // The launcher's listener and the demo's (demoView.js).
  assert.equal(harness.windowListeners['lobby:entered'].length, 2);
  for (const listener of harness.windowListeners['lobby:entered']) listener();
  await flushAsync();
  assert.equal(harness.video.getAttribute('src'), '/games/roms/S/media/videos/Preview.mp4');
  assert.deepEqual(harness.crt.attached, ['/games/roms/S/media/videos/Preview.mp4']);
});

test('shared keyboard actions preserve arrows, slash, Enter, search editing, and Escape', () => {
  const harness = createHarness();
  const games = [game('One'), game('Two')];
  installSystemState(harness, games);
  harness.api.applySearch('');
  const key = (keyName) => {
    let prevented = false;
    harness.api.handleLauncherKeydown({ key: keyName, preventDefault() { prevented = true; } });
    return prevented;
  };

  assert.equal(key('ArrowDown'), true);
  assert.equal(harness.api.state.activeGame, games[1]);
  assert.equal(key('ArrowUp'), true);
  assert.equal(harness.api.state.activeGame, games[0]);

  assert.equal(key('/'), true);
  assert.equal(harness.document.activeElement, harness.elements.get('es-search-input'));
  harness.elements.get('es-search-input').value = 'One';
  assert.equal(key('ArrowLeft'), false);
  assert.equal(harness.elements.get('es-search-input').value, 'One');
  assert.equal(key('Escape'), true);
  assert.equal(harness.elements.get('es-search-input').value, '');
  assert.equal(harness.document.activeElement, harness.elements.get('es-search-input'));
  assert.equal(key('Escape'), true);
  assert.equal(harness.document.activeElement, harness.elements.get('es-sidebar-list'));

  assert.equal(key('Enter'), true);
  assert.equal(harness.openCalls.length, 1);
  assert.equal(harness.playHistoryCalls.length, 1);
});

test('launcher keyboard and controller actions cannot operate beneath entry overlays', () => {
  const harness = createHarness({ overlay: 'splash-screen', gamepad: true });
  const games = [game('One'), game('Two')];
  installSystemState(harness, games);
  harness.api.applySearch('');

  let prevented = false;
  harness.api.handleLauncherKeydown({ key: 'ArrowDown', preventDefault() { prevented = true; } });
  assert.equal(prevented, false);
  assert.equal(harness.api.state.activeGame, games[0]);
  assert.equal(harness.api.isLauncherInputBlocked(), true);
  assert.equal(harness.gamepadController.startCount, 1);
});

test('gamepad semantic callbacks reuse normal navigation, Favorite, PLAY, and history paths', async () => {
  const a1 = game('A One', { romPath: '/games/roms/A/One.zip' });
  const a2 = game('A Two', { romPath: '/games/roms/A/Two.zip' });
  const b = game('B One', { romPath: '/games/roms/B/One.zip' });
  const harness = createHarness({ gamepad: true });
  harness.api.state.systems = [
    { id: 'A', hasGamelist: false },
    { id: 'B', hasGamelist: false },
  ];
  harness.api.state.cache.A = { games: [a1, a2], source: 'scan', error: null };
  harness.api.state.cache.B = { games: [b], source: 'scan', error: null };
  harness.api.renderSystem(0);
  await flushAsync(10);

  harness.gamepadActions.onDown();
  assert.equal(harness.api.state.activeGame, a2);
  harness.gamepadActions.onFavorite();
  assert.equal(harness.favoriteCalls.at(-1).romPath, a2.romPath);

  harness.gamepadActions.onNextView(); // R1: the next system
  await flushAsync(10);
  assert.equal(harness.api.state.systems[harness.api.state.currentIndex].id, 'B');
  assert.equal(harness.api.state.activeGame, b);

  harness.gamepadActions.onPrimary();
  assert.equal(harness.openCalls.length, 1);
  assert.equal(harness.playHistoryCalls.length, 1);
  assert.deepEqual(harness.playHistoryCalls[0], { systemId: 'B', romPath: b.romPath });
  assert.equal(harness.gamepadController.suspendCount, 1);
});

test('gamepad popup rejection explains the confirmation requirement and records no play', () => {
  const harness = createHarness({ gamepad: true, popupBlocked: true });
  const selected = game('Pad Blocked');
  installSystemState(harness, [selected]);
  harness.api.applySearch('');

  harness.gamepadActions.onPrimary();
  assert.equal(harness.openCalls.length, 1);
  assert.equal(harness.playHistoryCalls.length, 0);
  assert.match(harness.elements.get('es-status-text').textContent, /KEYBOARD OR MOUSE CONFIRMATION/);
  assert.equal(harness.gamepadController.suspendCount, 1);
  assert.equal(harness.gamepadController.resumeCount, 1);
});

test('gamepad Surprise shortcut reuses selection-only behavior without recording a play', async () => {
  const selected = game('Only Choice', { romPath: '/games/roms/S/Only.zip' });
  const harness = createHarness({ gamepad: true });
  harness.api.state.systems = [{ id: 'S', hasGamelist: false }];
  harness.api.state.cache.S = { games: [selected], source: 'scan', error: null };
  harness.api.renderSystem(0);
  await flushAsync(10);

  harness.gamepadActions.onSurprise();
  await flushAsync(10);
  assert.equal(harness.api.state.activeGame, selected);
  assert.equal(harness.openCalls.length, 0);
  assert.equal(harness.playHistoryCalls.length, 0);
});

test('newer system navigation invalidates a pending collection load', async () => {
  const aLoad = deferred();
  const b = game('B Current', { romPath: '/games/roms/B/B.zip' });
  const aPath = '/games/roms/A/A.zip';
  const harness = createHarness({
    favoriteKeys: [JSON.stringify(['A', aPath])],
    fetch: async (url) => {
      if (url.includes('system=A')) return aLoad.promise;
      throw new Error(`Unexpected fetch: ${url}`);
    },
  });
  harness.api.state.systems = [
    { id: 'auto-favorites', collection: true, hasGames: true },
    { id: 'A', hasGamelist: false },
    { id: 'B', hasGamelist: false },
  ];
  harness.api.state.cache.B = { games: [b], source: 'scan', error: null };

  harness.api.renderSystem(0);
  harness.api.renderSystem(2);
  await flushAsync(10);
  aLoad.resolve({
    ok: true,
    status: 200,
    json: async () => ({ games: [game('A', { romPath: aPath })] }),
  });
  await flushAsync(10);

  assert.equal(harness.api.state.systems[harness.api.state.currentIndex].id, 'B');
  assert.equal(harness.api.state.activeGame, b);
  assert.deepEqual(rowTitles(harness), ['B Current']);
});

test('LIBRARY HEALTH, a section of SETTINGS, derives ROM, media, BIOS and system status without changing anything', async () => {
  const harness = createHarness({
    infoFor(id) {
      if (id === 'nes') return { label: 'NES', core: 'nes', biosKey: 'nes', bios: { file: 'nes.zip', required: false } };
      return { label: 'GBA', core: 'gba', biosKey: null, bios: null };
    },
    parseGamelist() {
      return [
        game('Current', {
          romPath: '/games/roms/nes/Current.nes',
          image: '/games/roms/nes/media/images/broken.png',
          thumbnail: '/games/roms/nes/media/images/good.png',
        }),
        game('Missing', { romPath: '/games/roms/nes/Missing.nes' }),
      ];
    },
    fetch: async (url, request = {}) => {
      if (url === '/games/roms/nes/gamelist.xml') {
        return { ok: true, status: 200, text: async () => '<gameList />' };
      }
      if (url === '/api/bios') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            verified: '2026-09-22',
            systems: { nes: { file: 'nes.zip', required: false, status: 'missing', notes: [] } },
            files: [
              { file: 'nes.zip', kind: 'zip', present: false, systems: { nes: { status: 'missing' } }, members: [{ name: 'disksys.rom', status: 'missing' }] },
              { file: 'psx.zip', kind: 'zip', present: true, systems: { psx: { status: 'partial' } }, members: [{ name: 'scph5501.bin', status: 'ok' }] },
            ],
            hints: [{ file: 'psx.zip', message: 'scph5502.bin is loose in games/bios/ — put it inside psx.zip.' }],
          }),
        };
      }
      if (url === '/api/scan-folder?system=gba') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            games: [game('Advance', { romPath: '/games/roms/gba/Advance.gba' })],
            diagnostics: { ignoredFiles: 3, unsupportedFiles: 2, unreadableFolders: 1 },
          }),
        };
      }
      if (url === '/api/exists') {
        const paths = JSON.parse(request.body).paths;
        const missing = new Set([
          '/games/roms/nes/Missing.nes',
          '/games/roms/nes/media/images/broken.png',
          '/games/bios/nes.zip',
        ]);
        return {
          ok: true,
          status: 200,
          json: async () => Object.fromEntries(paths.map((path) => [path, !missing.has(path)])),
        };
      }
      return { ok: false, status: 404, text: async () => '' };
    },
  });
  harness.api.state.systems = [
    { id: 'nes', hasGamelist: true, hasGames: true },
    { id: 'gba', hasGamelist: false, hasGames: true },
  ];
  harness.api.state.detectedSystems = harness.api.state.systems.slice();

  await openSettings(harness, 'library-health');

  assert.equal(harness.api.isScreenOpen('settings'), true);
  assert.equal(harness.api.currentSettingsSection().id, 'library-health');
  const reportText = screenText(harness);
  assert.match(reportText, /2 DETECTED/);
  assert.match(reportText, /2 PLAYABLE/);
  assert.match(reportText, /2 PLAYABLE GAMES/);
  assert.match(reportText, /3 IGNORED FILES · 2 UNSUPPORTED FILES/);
  assert.match(reportText, /1 FOLDER IN IT MAY NOT BE READ/);
  assert.match(reportText, /1 MISSING GAMELIST ENTRY\b/);
  assert.match(reportText, /1 GAME WITHOUT PREVIEW ART/);
  assert.match(reportText, /2 GAMES WITHOUT VIDEO · 1 BROKEN MEDIA REFERENCE\b/);
  assert.match(reportText, /BIOS · YOUR LIBRARY/);
  assert.match(reportText, /NES · nes\.zip: OPTIONAL BIOS MISSING/);
  assert.match(reportText, /ALL SYSTEMS: 1 OF 2 BIOS FILES PRESENT · SHOW/);
  assert.doesNotMatch(reportText, /scph5501\.bin: OK/, 'collapsed by default');
  assert.match(reportText, /scph5502\.bin is loose/);
  assert.equal(harness.api.helpBarContext(), 'health');

  pressKey(harness, 'Enter');
  const expanded = screenText(harness);
  assert.match(expanded, /ALL SYSTEMS: 1 OF 2 BIOS FILES PRESENT · HIDE/);
  assert.match(expanded, /psx\.zip · GBA: PARTIAL/, 'per-system status of a present file');
  assert.match(expanded, /nes\.zip · NES: MISSING/);
  assert.match(expanded, /scph5501\.bin: OK/);
  pressKey(harness, 'Enter');
  assert.doesNotMatch(screenText(harness), /scph5501\.bin: OK/, 'Enter / A toggles');
  assert.deepEqual(harness.libraryStateCalls, []);
  assert.deepEqual(harness.playHistoryCalls, []);
  assert.deepEqual(harness.favoriteCalls, []);
});

test('closing SETTINGS while LIBRARY HEALTH loads drops the late report and restores the launcher', async () => {
  const xml = deferred();
  const harness = createHarness({
    infoFor: () => ({ label: 'NES', core: 'nes', bios: null }),
    parseGamelist: () => [game('Late', { romPath: '/games/roms/nes/Late.nes' })],
    fetch: async (url, request = {}) => {
      if (url === '/games/roms/nes/gamelist.xml') {
        return { ok: true, status: 200, text: async () => xml.promise };
      }
      if (url === '/api/exists') {
        const paths = JSON.parse(request.body).paths;
        return { ok: true, status: 200, json: async () => Object.fromEntries(paths.map((path) => [path, true])) };
      }
      return { ok: false, status: 404, text: async () => '' };
    },
  });
  const current = game('Current', { romPath: '/games/roms/nes/Current.nes' });
  harness.api.state.systems = [{ id: 'nes', hasGamelist: true, hasGames: true }];
  harness.api.state.detectedSystems = harness.api.state.systems.slice();
  harness.api.state.cache.nes = { games: [current], source: 'gamelist', error: null };
  harness.api.renderSystem(0);
  await flushAsync();

  const pending = harness.api.openSettingsScreen({ section: 'library-health' });
  await flushAsync();
  assert.match(screenText(harness), /Checking the shelves/);
  pressKey(harness, 'Escape');
  assert.equal(harness.api.isScreenOpen(), false);
  xml.resolve('<gameList />');
  await pending;
  await flushAsync(20);

  assert.equal(harness.api.isScreenOpen(), false);
  assert.equal(harness.api.state.settingsScreen, null);
  assert.equal(harness.elements.get('es-screen').hidden, true);
  assert.equal(harness.elements.get('es-screen').children.length, 0, 'the late report is not drawn');
  assert.equal(harness.api.state.activeGame.name, 'Current');
});

test('index.html loads the launcher scripts in dependency order after their helpers', () => {
  const scripts = [...INDEX_SOURCE.matchAll(/<script(?: type="module")? src="js\/([^"]+)"><\/script>/g)]
    .map((match) => match[1]);
  const launcherScripts = scripts.filter((name) => LAUNCHER_SCRIPTS.includes(name));
  assert.deepEqual(launcherScripts, [...LAUNCHER_SCRIPTS]);
  assert.equal(scripts.includes('es.js'), false);

  const firstLauncher = scripts.indexOf(LAUNCHER_SCRIPTS[0]);
  for (const helper of ['systemDefinitions.js', 'systemMap.js', 'gamelistParser.js', 'gameIdentity.js',
    'libraryState.js', 'libraryDiscovery.js', 'libraryDiagnostics.js', 'gamepadNavigation.js',
    'emulatorjsRuntime.js', 'settingsConf.js', 'settingsSchema.js']) {
    assert.ok(scripts.indexOf(helper) >= 0 && scripts.indexOf(helper) < firstLauncher, helper);
  }
  assert.ok(scripts.indexOf(LAUNCHER_SCRIPTS.at(-1)) < scripts.indexOf('splash.js'));
});

// ---------- Phase 3: settings ----------

async function settingsHarness(options = {}) {
  const harness = createHarness(options);
  const video = game('Video Game', { romPath: '/games/roms/nes/Video Game.nes', video: '/games/roms/nes/media/videos/v.mp4' });
  harness.api.state.systems = [{ id: 'nes', hasGamelist: true, hasGames: true }];
  harness.api.state.cache.nes = { games: [video], source: 'gamelist', error: null };
  await harness.api.loadSettings();
  harness.api.renderSystem(0);
  await flushAsync();
  return { harness, video };
}

// Returns whether a listener prevented the key's default (e.g. caret moves).
function pressKey(harness, key, extra = {}) {
  let prevented = false;
  for (const listener of harness.documentListeners.keydown || []) {
    listener({ key, preventDefault() { prevented = true; }, ...extra });
  }
  return prevented;
}

// ---------- the SETTINGS screen (es-screen) ----------

function findNodes(node, predicate, found = []) {
  if (!node) return found;
  if (predicate(node)) found.push(node);
  for (const child of node.children || []) findNodes(child, predicate, found);
  return found;
}

function hasClass(name) {
  return (node) => String(node.className || '').split(' ').includes(name) || node.classList?.contains(name);
}

function screenText(harness) {
  return collectElementText(harness.elements.get('es-screen'));
}

function screenRowTexts(harness) {
  return findNodes(harness.elements.get('es-screen'), hasClass('es-screen-row')).map(collectElementText);
}

function screenSectionIds(harness) {
  return findNodes(harness.elements.get('es-screen'), hasClass('es-screen-section')).map((node) => node.dataset.section);
}

function screenLevelTexts(harness) {
  return findNodes(harness.elements.get('es-screen'), hasClass('es-screen-level'))
    .map((node) => `${collectElementText(node)}${node.classList.contains('active') ? ' *' : ''}`);
}

function screenDetailText(harness) {
  return collectElementText(findNodes(harness.elements.get('es-screen'), hasClass('es-screen-detail'))[0]);
}

// Selects the row whose text matches and returns its index.
function selectScreenRow(harness, pattern) {
  const index = screenRowTexts(harness).findIndex((text) => pattern.test(text));
  assert.ok(index >= 0, `${pattern}: ${screenRowTexts(harness).join(' | ')}`);
  // The SETTINGS screen or the GAME MENU, whichever is open.
  const screen = harness.api.state.settingsScreen || harness.api.state.gameMenu;
  screen.row = index;
  harness.api.refreshActiveScreen();
  return index;
}

async function openSettings(harness, section = null) {
  await harness.api.openSettingsScreen({ section });
  await flushAsync(section === 'library-health' ? 40 : 6);
}

test('SETTINGS opens over the right column, saves a changed value, and Escape returns to the launcher', async () => {
  const { harness } = await settingsHarness();
  await flushAsync();
  assert.equal(harness.crt.attached.length, 1);
  await openSettings(harness);

  assert.equal(harness.api.isScreenOpen('settings'), true);
  assert.equal(harness.elements.get('es-screen').hidden, false);
  assert.ok(harness.elements.get('app-view').classList.contains('has-screen'));
  assert.equal(harness.video.src, '', 'the preview stops behind the screen');
  assert.ok(harness.crt.detachCount > 0);
  const sections = screenSectionIds(harness);
  assert.deepEqual(sections.slice(0, 8), ['previews', 'player', 'shaders', 'saves', 'cheats', 'emulatorjs', 'interface', 'list']);
  assert.ok(sections.includes('library-health') && sections.slice(-2).join(' ') === 'reset about', sections.join(' '));
  assert.deepEqual(screenLevelTexts(harness), ['GLOBAL *', 'THIS SYSTEM', 'THIS GAME · Video Game']);
  const rows = screenRowTexts(harness);
  assert.equal(rows.length, 3);
  assert.equal(rows[0], 'CRT PREVIEW EFFECT ◀ ON ▶');
  assert.match(screenDetailText(harness), /Apply the WebGL CRT filter/);
  assert.match(screenDetailText(harness), /Built-in default\./);

  pressKey(harness, 'ArrowRight');
  await harness.api.state.settingsSaveChain;
  assert.deepEqual(harness.settingsServer.requests, [
    { changes: [{ level: 'global', key: 'preview.crt', value: false }] },
  ]);
  assert.match(harness.settingsServer.text, /\nglobal\.preview\.crt=false\n/);
  assert.equal(harness.api.effectiveSetting('preview.crt', 'nes'), false);
  assert.equal(screenRowTexts(harness)[0], 'CRT PREVIEW EFFECT ◀ OFF ▶');
  assert.match(screenDetailText(harness), /Set here \(GLOBAL\)\./);

  pressKey(harness, 'PageDown');
  assert.equal(harness.api.currentSettingsSection().id, 'player');
  pressKey(harness, 'PageUp');
  pressKey(harness, 'PageUp');
  assert.equal(harness.api.currentSettingsSection().id, 'about', 'sections wrap around');
  pressKey(harness, '.');
  pressKey(harness, '.');
  assert.equal(harness.api.currentSettingsSection().id, 'player', ', and . as in the launcher (1.1)');
  pressKey(harness, ',');
  assert.notEqual(harness.api.currentSettingsSection().id, 'player');

  pressKey(harness, 'Escape');
  assert.equal(harness.api.isScreenOpen(), false);
  assert.equal(harness.elements.get('es-screen').hidden, true);
  assert.equal(harness.elements.get('app-view').classList.contains('has-screen'), false);
  assert.ok(harness.video.src.endsWith('v.mp4'), 'the preview starts again');
});

// The server side of HOME NETWORK, as lanListener.js and pairing.js answer.
function createLanServer() {
  const server = {
    status: { enabled: true, url: 'https://192.168.1.20:8080/', error: null },
    devices: [], readError: null, pairing: null, requests: [],
    handle: async (url, { method = 'GET' } = {}) => {
      if (method !== 'GET') server.requests.push(`${method} ${url}`);
      const answer = (payload) => ({ ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(payload)) });
      if (url === '/api/lan') return answer(server.status);
      if (url === '/api/devices/pairing') server.pairing = method === 'POST' ? { code: '482915', expiresAt: Date.now() + 300000, triesLeft: 5 } : null;
      if (method === 'DELETE' && url.startsWith('/api/devices?id=')) server.devices = server.devices.filter(({ id }) => !url.endsWith(`=${id}`));
      const { devices, readError, pairing } = server;
      return answer({ devices, readError, pairing });
    },
  };
  return server;
}

async function networkHarness({ on = true } = {}) {
  const lanServer = createLanServer();
  const timers = [];
  const { harness } = await settingsHarness({
    settingsText: `global.server.lan=${on}\n`,
    lanServer: lanServer.handle,
    setTimeout: (callback, ms) => { timers.push({ callback, ms }); return timers.length; },
  });
  // The next read of the section, whenever it is due.
  const tick = async () => {
    for (const timer of timers.splice(0)) if (timer.ms === 0 || timer.ms === 1000) timer.callback();
    await flushAsync(10);
  };
  await openSettings(harness, 'network');
  await tick();
  return { harness, lanServer, tick };
}

test('HOME NETWORK shows a code, says which device used it, and removes one after a second ENTER', async () => {
  const { harness, lanServer, tick } = await networkHarness();
  assert.deepEqual(screenRowTexts(harness), ['LAN ACCESS ◀ ON ▶', 'PAIR A DEVICE SHOW CODE']);
  assert.match(screenBannerText(harness), /ON: 192\.168\.1\.20:8080.*No device is paired yet/);
  assert.match(screenDetailText(harness), /http:\/\/192\.168\.1\.20:8080 .*Only for a network you trust.*also after a restart.*warns once/);

  selectScreenRow(harness, /PAIR A DEVICE/);
  pressKey(harness, 'Enter');
  await flushAsync(10);
  assert.match(screenDetailText(harness), /482 915 [45]:\d\d LEFT/);
  const picture = findNodes(harness.elements.get('es-screen'), hasClass('lan-qr'))[0];
  assert.equal(picture.src, `data:image/svg+xml,${encodeURIComponent(QrCode.toSvg('http://192.168.1.20:8080/#pair=482915'))}`);

  // A device uses it: the next read says so.
  lanServer.pairing = null;
  lanServer.devices = [{ id: 'a'.repeat(16), name: 'iPad, Safari', pairedAt: Date.UTC(2027, 0, 2, 12) }];
  await tick();
  assert.match(screenBannerText(harness), /PAIRED iPad, Safari may play now/);
  assert.match(screenRowTexts(harness)[1], /SHOW CODE/);

  selectScreenRow(harness, /iPad, Safari/);
  assert.match(screenDetailText(harness), /Paired 2027-01-02/);
  pressKey(harness, 'Enter');
  assert.equal(lanServer.requests.length, 1, 'only the code so far');
  assert.match(screenRowTexts(harness)[2], /PRESS AGAIN/);
  pressKey(harness, 'Enter');
  await flushAsync(10);
  assert.deepEqual(lanServer.requests, ['POST /api/devices/pairing', `DELETE /api/devices?id=${'a'.repeat(16)}`]);
  assert.match(screenBannerText(harness), /REMOVED/);
  assert.equal(screenRowTexts(harness).length, 2);
});

test('Escape takes the code away before it leaves SETTINGS, and so does leaving the section', async () => {
  const { harness, lanServer, tick } = await networkHarness();
  const show = async () => {
    selectScreenRow(harness, /PAIR A DEVICE/);
    pressKey(harness, 'Enter');
    await flushAsync(10);
    assert.ok(lanServer.pairing);
  };
  await show();
  pressKey(harness, 'Escape');
  await flushAsync(10);
  assert.equal(lanServer.pairing, null);
  assert.equal(harness.api.isScreenOpen('settings'), true);
  assert.doesNotMatch(screenBannerText(harness), /ENDED/, 'taken away, not ended');
  await show();
  // Its time is up.
  lanServer.pairing = null;
  await tick();
  assert.match(screenBannerText(harness), /THE CODE HAS ENDED/);
  await show();
  pressKey(harness, 'PageDown');
  await tick();
  assert.equal(lanServer.pairing, null);
});

test('HOME NETWORK says when nothing can reach the computer, and offers no code then', async () => {
  const { harness, lanServer, tick } = await networkHarness();
  lanServer.status = { enabled: true, url: null, error: 'no-network' };
  await tick();
  assert.match(screenBannerText(harness), /NO HOME NETWORK/);
  assert.deepEqual(screenRowTexts(harness), ['LAN ACCESS ◀ ON ▶']);
  lanServer.status.error = 'port-in-use';
  await tick();
  assert.match(screenBannerText(harness), /Another program uses the port/);
  lanServer.readError = 'The list of devices cannot be read';
  await tick();
  assert.match(screenBannerText(harness), /NO DEVICE GETS IN/);

  const off = await networkHarness({ on: false });
  assert.deepEqual(screenRowTexts(off.harness), ['LAN ACCESS ◀ OFF ▶']);
  assert.match(screenBannerText(off.harness), /PLAY ON OTHER DEVICES/);
  off.harness.api.selectSettingsLevel('system');
  assert.equal(screenSectionIds(off.harness).includes('network'), false);
});

test('LAN ON is there while the setting is on, but not over a game', async () => {
  const { harness } = await networkHarness();
  const mark = { hidden: true };
  harness.elements.set('lan-mark', mark);
  const { api } = harness;
  api.refreshLanMark();
  assert.equal(mark.hidden, false);
  api.playerSession.active = true;
  api.refreshLanMark();
  assert.equal(mark.hidden, true);
  api.playerSession.dialogOpen = true;
  api.refreshLanMark();
  assert.equal(mark.hidden, false, 'the pause menu');
  Object.assign(api.playerSession, { active: false, dialogOpen: false });
  api.state.settings.entries = [];
  api.refreshLanMark();
  assert.equal(mark.hidden, true);
  assert.match(INDEX_SOURCE, /id="lan-mark"[^>]* hidden>LAN ON</);
});

test('THIS SYSTEM and THIS GAME list only their settings and INHERIT removes the override', async () => {
  const { harness } = await settingsHarness({ settingsText: 'global.preview.crt=false\n' });
  await openSettings(harness);

  pressKey(harness, 'Tab');
  assert.deepEqual(screenLevelTexts(harness), ['GLOBAL', 'THIS SYSTEM *', 'THIS GAME · Video Game']);
  const sections = screenSectionIds(harness);
  for (const globalOnly of ['interface', 'library-data', 'library-health']) assert.equal(sections.includes(globalOnly), false, globalOnly);
  assert.equal(sections.at(-1), 'reset');
  const systemPreviews = SettingsSchema.DEFINITIONS.filter((definition) => definition.category === 'previews' && definition.levels.includes('system'));
  assert.equal(screenRowTexts(harness).length, systemPreviews.length);
  assert.equal(screenRowTexts(harness)[0], 'CRT PREVIEW EFFECT ◀ OFF · GLOBAL ▶');
  assert.match(screenDetailText(harness), /Inherited from GLOBAL\./);

  pressKey(harness, 'ArrowRight');
  await harness.api.state.settingsSaveChain;
  assert.deepEqual(harness.settingsServer.requests.at(-1), {
    changes: [{ level: 'system', systemId: 'nes', key: 'preview.crt', value: true }],
  });
  assert.equal(harness.api.effectiveSetting('preview.crt', 'nes'), true);
  assert.equal(harness.api.effectiveSetting('preview.crt', 'snes'), false);
  assert.match(screenDetailText(harness), /Set here \(SYSTEM\)\./);

  pressKey(harness, 'ArrowLeft');
  await harness.api.state.settingsSaveChain;
  assert.equal(harness.settingsServer.requests.at(-1).changes[0].value, null);
  assert.doesNotMatch(harness.settingsServer.text, /^nes\.preview\.crt=/m);
  assert.equal(screenRowTexts(harness)[0], 'CRT PREVIEW EFFECT ◀ OFF · GLOBAL ▶');

  // THIS GAME: only the settings a single game can have.
  pressKey(harness, 'Tab');
  assert.match(screenLevelTexts(harness)[2], / \*$/);
  assert.deepEqual(screenSectionIds(harness), ['player', 'shaders', 'saves', 'emulatorjs', 'reset']);
  assert.deepEqual(screenRowTexts(harness).map((row) => row.split(' ◀')[0]),
    ['FULLSCREEN ON LAUNCH', 'GAME VOLUME'], 'only what a single game can have');
  pressKey(harness, 'PageDown');
  assert.equal(screenRowTexts(harness)[0], 'GAME SHADER ◀ CRT ZFAST · DEFAULT ▶');
  assert.match(screenDetailText(harness), /Built-in default\./);
  pressKey(harness, 'Tab', { shiftKey: true });
  assert.match(screenLevelTexts(harness)[1], / \*$/, 'Shift+Tab goes back');
});

test('preview settings control video autoplay and the CRT effect; changes show when SETTINGS closes', async () => {
  const noCrt = await settingsHarness({ settingsText: 'global.preview.crt=false\n' });
  assert.ok(noCrt.harness.video.src.endsWith('v.mp4'));
  await flushAsync();
  assert.deepEqual(noCrt.harness.crt.attached, []);

  const noAutoplay = await settingsHarness({ settingsText: 'nes.preview.autoplay=false\n' });
  assert.equal(noAutoplay.harness.video.src, '');
  assert.ok(noAutoplay.harness.images.length > 0);

  const live = await settingsHarness();
  await flushAsync();
  assert.equal(live.harness.crt.attached.length, 1);
  await openSettings(live.harness);
  pressKey(live.harness, 'ArrowRight'); // CRT preview effect: OFF
  await live.harness.api.state.settingsSaveChain;
  await flushAsync();
  assert.equal(live.harness.video.src, '', 'nothing plays behind the screen');
  pressKey(live.harness, 'Escape');
  await flushAsync();
  assert.ok(live.harness.video.src.endsWith('v.mp4'));
  assert.equal(live.harness.crt.attached.length, 1, 'CRT is not attached again after being switched off');
});

test('the gamepad and the mouse drive SETTINGS like the keyboard', async () => {
  const { harness } = await settingsHarness({ gamepad: true });
  const pad = harness.gamepadActions;

  pad.onSettings(); // Start opens SETTINGS
  await flushAsync();
  assert.equal(harness.api.isScreenOpen('settings'), true);
  assert.match(screenDetailText(harness), /◀ ▶ CHANGE · L1 \/ R1 SECTION · SELECT LEVEL · B BACK/, 'gamepad names after gamepad input');
  pad.onRight();
  await harness.api.state.settingsSaveChain;
  assert.equal(harness.api.effectiveSetting('preview.crt'), false);
  pad.onNextView(); // R1: next section
  assert.equal(harness.api.currentSettingsSection().id, 'player');
  pad.onGameMenu(); // Select: next level inside SETTINGS
  assert.match(screenLevelTexts(harness)[1], / \*$/);
  pad.onFavorite();
  pad.onSurprise();
  assert.deepEqual(harness.favoriteCalls, [], 'launcher buttons do nothing on the screen');
  pad.onSettings(); // Start closes
  assert.equal(harness.api.isScreenOpen(), false);

  // Mouse: sections, level tabs and the ◀ ▶ targets.
  await openSettings(harness);
  const screen = harness.elements.get('es-screen');
  findNodes(screen, (node) => node.dataset?.section === 'shaders')[0].click();
  assert.equal(harness.api.currentSettingsSection().id, 'shaders');
  assert.match(screenDetailText(harness), /Drawn by EmulatorJS 4\.2\.3/);
  const previewImage = () => findNodes(harness.elements.get('es-screen'), (node) => node.tagName === 'IMG' && String(node.src).startsWith('img/'))[0];
  assert.equal(previewImage().src, 'img/shaders/crt-zfast.webp');
  findNodes(screen, (node) => node.dataset?.delta === '-1')[0].click();
  await harness.api.state.settingsSaveChain;
  assert.equal(harness.api.effectiveSetting('player.shader'), 'crt-yeetron');
  assert.equal(previewImage().src, 'img/shaders/crt-yeetron.webp');
  findNodes(harness.elements.get('es-screen'), (node) => node.dataset?.level === 'game')[0].click();
  assert.match(screenLevelTexts(harness)[2], / \*$/);
  assert.equal(screenRowTexts(harness)[0], 'GAME SHADER ◀ CRT GEOM · SYSTEM ▶', 'NES has its own line');
});

test('a failed save reports a status and falls back to the saved settings', async () => {
  const { harness } = await settingsHarness({ settingsPutFails: true, console: QUIET_CONSOLE });
  await openSettings(harness);
  pressKey(harness, 'ArrowRight');
  assert.equal(harness.api.effectiveSetting('preview.crt'), false, 'the change applies locally first');
  await harness.api.state.settingsSaveChain;

  assert.match(harness.elements.get('es-status-text').textContent, /SETTINGS COULD NOT BE SAVED/);
  assert.equal(harness.api.effectiveSetting('preview.crt'), true);
  assert.equal(screenRowTexts(harness)[0], 'CRT PREVIEW EFFECT ◀ ON ▶');
});

test('ignored settings lines are reported at startup, in the SETTINGS title and in LIBRARY HEALTH', async () => {
  const harness = createHarness({ settingsText: 'global.made.up=1\nglobal.preview.crt=false\n' });
  await harness.api.loadSettings({ report: true });
  assert.match(harness.elements.get('es-status-text').textContent, /1 SETTINGS LINE WAS IGNORED/);
  assert.equal(harness.api.effectiveSetting('preview.crt'), false);

  harness.api.state.systems = [];
  harness.api.state.detectedSystems = [];
  await openSettings(harness, 'library-health');
  const text = screenText(harness);
  assert.match(text, /SETTINGS · ⚠ 1/);
  assert.match(text, /1 IGNORED LINE IN settings\/lobby240p\.conf/);
  assert.match(text, /LINE 1: Unknown setting "made\.up"/);
});

test('an unusable settings file keeps defaults and says so', async () => {
  const harness = createHarness({ settingsText: 'global.preview.crt=false\n', settingsReadError: 'Settings file rejected: symlink' });
  await harness.api.loadSettings({ report: true });
  assert.match(harness.elements.get('es-status-text').textContent, /DEFAULTS ARE ACTIVE/);
});

// ---------- Phase 3: library state in settings/library-state.json ----------

class FakeLocalStorage {
  constructor(entries = {}) { this.map = new Map(Object.entries(entries)); }
  getItem(name) { return this.map.has(name) ? this.map.get(name) : null; }
  setItem(name, value) { this.map.set(name, String(value)); }
  removeItem(name) { this.map.delete(name); }
}

const STATE_KEY = 'lobby240p_library_state';
const gameKey = (systemId, romPath) => JSON.stringify([systemId, romPath]);
const ROM_A = '/games/roms/nes/A.nes';
const ROM_B = '/games/roms/snes/B.sfc';

function stateWith(games, selection = null) {
  return { version: 3, selection, games };
}

test('browser-only library data is merged into the server file once, then cleared from the browser', async () => {
  const localStorage = new FakeLocalStorage({
    [STATE_KEY]: JSON.stringify({
      version: 2,
      selection: { systemId: 'nes', romPath: ROM_A },
      games: { x: { systemId: 'nes', romPath: ROM_A, lastPlayed: 20, playCount: 1 } },
    }),
  });
  const harness = createHarness({
    realLibraryState: true,
    localStorage,
    serverLibraryState: stateWith({
      [gameKey('snes', ROM_B)]: { systemId: 'snes', romPath: ROM_B, favorite: true },
    }),
  });
  await harness.api.loadLibraryState();
  await harness.api.libraryStateSync.saving;

  assert.equal(harness.libraryStateServer.puts.length, 1);
  const saved = harness.libraryStateServer.state;
  assert.deepEqual(Object.keys(saved.games).sort(), [gameKey('nes', ROM_A), gameKey('snes', ROM_B)].sort());
  assert.equal(localStorage.getItem(STATE_KEY), null);
  assert.equal(harness.api.LobbyLibraryState.isFavorite('snes', ROM_B), true);
  // Objects created inside the vm context have a different prototype.
  assert.deepEqual(JSON.parse(JSON.stringify(harness.api.LobbyLibraryState.getSelection())), { systemId: 'nes', romPath: ROM_A });
});

test('an older launcher tab stops saving and is covered once a newer tab opens', async () => {
  const BroadcastChannel = createChannelBus();
  const localStorage = new FakeLocalStorage();
  const harness = createHarness({
    realLibraryState: true,
    localStorage,
    serverLibraryState: stateWith({}),
    BroadcastChannel,
  });
  await harness.api.loadLibraryState();
  const library = harness.api.LobbyLibraryState;
  library.toggleFavorite('snes', ROM_B); // scheduled, not yet sent

  // Another launcher tab loads.
  const newer = TabGuard.createTabGuard({ BroadcastChannelImpl: BroadcastChannel });
  assert.equal(newer.isActive(), true);
  assert.equal(harness.api.tabGuard.isActive(), false);
  await harness.api.libraryStateSync.saving;
  assert.equal(harness.libraryStateServer.puts.length, 1, 'the waiting change is sent before handing over');

  // Nothing this tab does afterwards reaches the server or the browser fallback.
  library.toggleFavorite('nes', ROM_A);
  await harness.api.flushLibraryState();
  await harness.api.saveCustomCollections({ version: 1, collections: [] });
  assert.equal(harness.libraryStateServer.puts.length, 1);
  assert.equal(harness.collectionsServer.puts.length, 0);
  assert.equal(localStorage.getItem(STATE_KEY), null);

  // The notice covers the launcher and owns the keyboard; Enter reloads.
  await new Promise((resolve) => setTimeout(resolve, 0));
  const notice = harness.document.body.children.find((child) => child.id === 'other-tab-notice');
  assert.ok(notice, 'OPEN IN ANOTHER TAB is shown');
  assert.match(collectElementText(notice), /OPEN IN ANOTHER TAB OR BROWSER[\s\S]*USE HERE/);
  assert.equal(harness.api.isLauncherInputBlocked(), true);
  let stopped = false;
  harness.api.otherTabNoticeKeydown({ key: 'ArrowDown', preventDefault() {}, stopImmediatePropagation() { stopped = true; } });
  assert.equal(stopped, true);
  assert.equal(harness.window.location.reloads, 0);
  harness.api.otherTabNoticeKeydown({ key: 'Enter', preventDefault() {}, stopImmediatePropagation() {} });
  assert.equal(harness.window.location.reloads, 1);
  // The mouse: the button reloads too.
  notice.children.find((child) => child.tagName === 'BUTTON').click();
  assert.equal(harness.window.location.reloads, 2);
});

test('two browsers save the library state side by side: nothing of either is lost, and neither page stops', async () => {
  const harness = createHarness({
    realLibraryState: true,
    localStorage: new FakeLocalStorage(),
    serverLibraryState: stateWith({ [gameKey('nes', ROM_A)]: { systemId: 'nes', romPath: ROM_A, lastPlayed: 10, playCount: 3 } }),
  });
  await harness.api.loadLibraryState();
  const library = harness.api.LobbyLibraryState;
  library.setSelection('nes', ROM_A);
  await harness.api.flushLibraryState();

  // The iPad plays the same game, makes another a Favorite and is elsewhere.
  harness.libraryStateServer.writeElsewhere(stateWith({
    [gameKey('nes', ROM_A)]: { systemId: 'nes', romPath: ROM_A, lastPlayed: 900, playCount: 4, playTime: 60 },
    [gameKey('snes', ROM_B)]: { systemId: 'snes', romPath: ROM_B, favorite: true },
  }, { systemId: 'snes', romPath: ROM_B }));
  library.recordPlay('nes', ROM_A, 500);
  assert.equal(await harness.api.flushLibraryState(), true);

  const saved = harness.libraryStateServer.state;
  assert.equal(saved.games[gameKey('nes', ROM_A)].playCount, 5, 'both plays count');
  assert.equal(saved.games[gameKey('nes', ROM_A)].lastPlayed, 900);
  assert.equal(saved.games[gameKey('nes', ROM_A)].playTime, 60);
  assert.equal(saved.games[gameKey('snes', ROM_B)].favorite, true);
  assert.equal(harness.api.tabGuard.isActive(), true);
  // This page knows the iPad's changes now, and stays where it is.
  assert.equal(library.isFavorite('snes', ROM_B), true);
  assert.equal(library.load().games[gameKey('nes', ROM_A)].playCount, 5);
  assert.equal(library.getSelection().systemId, 'nes');
  const count = harness.libraryStateServer.puts.length;
  assert.equal(await harness.api.flushLibraryState(), true);
  assert.equal(harness.libraryStateServer.puts.length, count, 'nothing changed, nothing is sent');
});

test('a play made while a save is under way is kept and sent next', async () => {
  const harness = createHarness({ realLibraryState: true, localStorage: new FakeLocalStorage(), serverLibraryState: stateWith({}) });
  await harness.api.loadLibraryState();
  const library = harness.api.LobbyLibraryState;
  harness.libraryStateServer.writeElsewhere(stateWith({ [gameKey('snes', ROM_B)]: { systemId: 'snes', romPath: ROM_B, favorite: true } }));
  library.recordPlay('nes', ROM_A, 500);
  const saving = harness.api.flushLibraryState();
  await Promise.resolve();
  library.recordPlay('nes', ROM_A, 600);
  await saving;
  assert.equal(library.load().games[gameKey('nes', ROM_A)].playCount, 2);
  assert.equal(library.isFavorite('snes', ROM_B), true);
  await harness.api.flushLibraryState();
  assert.equal(harness.libraryStateServer.state.games[gameKey('nes', ROM_A)].playCount, 2);
});

test('a save whose answer was lost is not counted twice, sent again or loaded again', async () => {
  const localStorage = new FakeLocalStorage();
  const harness = createHarness({ realLibraryState: true, localStorage, serverLibraryState: stateWith({}), console: QUIET_CONSOLE });
  await harness.api.loadLibraryState();
  const library = harness.api.LobbyLibraryState;
  library.recordPlay('nes', ROM_A, 500);
  harness.libraryStateServer.loseAnswer = true;
  assert.equal(await harness.api.flushLibraryState(), false);
  assert.ok(localStorage.getItem(STATE_KEY), 'kept in the browser meanwhile');

  // A reload now merges the browser's copy with the file by their totals.
  const reloaded = createHarness({
    realLibraryState: true, localStorage: new FakeLocalStorage({ [STATE_KEY]: localStorage.getItem(STATE_KEY) }),
    serverLibraryState: harness.libraryStateServer.state,
  });
  await reloaded.api.loadLibraryState();
  await reloaded.api.libraryStateSync.saving;
  assert.equal(reloaded.libraryStateServer.state.games[gameKey('nes', ROM_A)].playCount, 1);

  // Without one, the same save goes again, then what came after it.
  library.recordPlay('nes', ROM_A, 600);
  assert.equal(await harness.api.flushLibraryState(), true);
  const ids = harness.libraryStateServer.puts.map((put) => put.id);
  assert.equal(ids.length, 3);
  assert.equal(ids[0], ids[1]);
  assert.notEqual(ids[1], ids[2]);
  assert.equal(harness.libraryStateServer.state.games[gameKey('nes', ROM_A)].playCount, 2);
  assert.equal(library.load().games[gameKey('nes', ROM_A)].playCount, 2);
  assert.equal(localStorage.getItem(STATE_KEY), null);
});

test('a collections save refused because another browser saved since stops this page (412)', async () => {
  const other = await collectionHarness({
    games: collectionGames(),
    collections: shmups([['A', '/games/roms/A/Zeta.zip']]),
    console: QUIET_CONSOLE,
  });
  other.collectionsServer.writeElsewhere(shmups([['B', '/games/roms/B/Beta.zip']]));
  const doc = other.api.state.customCollections.doc;
  assert.equal(await other.api.saveCustomCollections({ ...doc, collections: [] }), false);
  assert.equal(other.collectionsServer.conflicts, 1);
  assert.equal(other.collectionsServer.doc.collections[0].games[0][0], 'B');
  assert.equal(other.api.tabGuard.isActive(), false);
});

test('a newer tab waits for a game playing in this page before covering it', async () => {
  const BroadcastChannel = createChannelBus();
  const harness = createHarness({ BroadcastChannel, playerMode: 'inline' });
  harness.api.playerSession.active = true;
  TabGuard.createTabGuard({ BroadcastChannelImpl: BroadcastChannel });
  await new Promise((resolve) => setTimeout(resolve, 0));
  const shown = () => harness.document.body.children.some((child) => child.id === 'other-tab-notice');
  assert.equal(shown(), false, 'the game is not covered');
  harness.api.closeInlinePlayer();
  assert.equal(shown(), true);
});

test('loading writes nothing without browser data, and later changes are coalesced into one save', async () => {
  const harness = createHarness({
    realLibraryState: true,
    localStorage: new FakeLocalStorage(),
    serverLibraryState: stateWith({}, { systemId: 'nes', romPath: ROM_A }),
  });
  await harness.api.loadLibraryState();
  assert.equal(harness.libraryStateServer.puts.length, 0);
  assert.equal(harness.api.libraryStateSync.mode, 'server');

  const library = harness.api.LobbyLibraryState;
  library.setSelection('snes', ROM_B);
  library.recordPlay('snes', ROM_B, 1000);
  library.toggleFavorite('snes', ROM_B);
  await harness.api.flushLibraryState();

  assert.equal(harness.libraryStateServer.puts.length, 1);
  assert.deepEqual(harness.libraryStateServer.state.selection, { systemId: 'snes', romPath: ROM_B });
  assert.deepEqual(harness.libraryStateServer.state.games[gameKey('snes', ROM_B)], {
    systemId: 'snes', romPath: ROM_B, lastPlayed: 1000, playCount: 1, favorite: true,
    months: { [new Date(1000).getFullYear() + '-' + String(new Date(1000).getMonth() + 1).padStart(2, '0')]: [1, 0] },
  });
});

test('a failed save keeps changes in this browser and reports it once', async () => {
  const localStorage = new FakeLocalStorage();
  const harness = createHarness({
    realLibraryState: true,
    localStorage,
    libraryStatePutFails: true,
    console: QUIET_CONSOLE,
  });
  await harness.api.loadLibraryState();
  harness.api.LobbyLibraryState.recordPlay('nes', ROM_A, 500);
  await harness.api.flushLibraryState();

  assert.match(harness.elements.get('es-status-text').textContent, /PLAY HISTORY COULD NOT BE SAVED/);
  const kept = JSON.parse(localStorage.getItem(STATE_KEY));
  assert.equal(kept.games[gameKey('nes', ROM_A)].playCount, 1);

  // The next successful load merges the kept data back into the server file.
  const next = createHarness({ realLibraryState: true, localStorage });
  await next.api.loadLibraryState();
  await next.api.libraryStateSync.saving;
  assert.equal(next.libraryStateServer.state.games[gameKey('nes', ROM_A)].playCount, 1);
  assert.equal(localStorage.getItem(STATE_KEY), null);
});

test('a damaged server file is never overwritten; changes stay in the browser', async () => {
  const localStorage = new FakeLocalStorage();
  const harness = createHarness({
    realLibraryState: true,
    localStorage,
    libraryStateReadError: 'Library state file is not valid JSON',
  });
  await harness.api.loadLibraryState();
  assert.equal(harness.api.libraryStateSync.mode, 'local');
  assert.match(harness.elements.get('es-status-text').textContent, /LIBRARY STATE FILE IS DAMAGED/);

  harness.api.LobbyLibraryState.recordPlay('nes', ROM_A, 42);
  await harness.api.flushLibraryState();
  assert.equal(harness.libraryStateServer.puts.length, 0);
  assert.equal(JSON.parse(localStorage.getItem(STATE_KEY)).games[gameKey('nes', ROM_A)].lastPlayed, 42);
});

test('importing exported library data merges it and saves; foreign files are refused', async () => {
  const harness = createHarness({
    realLibraryState: true,
    localStorage: new FakeLocalStorage(),
    serverLibraryState: stateWith({ [gameKey('nes', ROM_A)]: { systemId: 'nes', romPath: ROM_A, lastPlayed: 10, playCount: 3 } }),
  });
  await harness.api.loadLibraryState();

  const exported = stateWith({
    [gameKey('nes', ROM_A)]: { systemId: 'nes', romPath: ROM_A, lastPlayed: 99, playCount: 1, favorite: true },
    [gameKey('snes', ROM_B)]: { systemId: 'snes', romPath: ROM_B, favorite: true },
  });
  assert.equal(await harness.api.importLibraryDataText(JSON.stringify(exported)), true);
  assert.match(harness.elements.get('es-status-text').textContent, /IMPORTED — 2 GAMES/);
  assert.deepEqual(harness.libraryStateServer.state.games[gameKey('nes', ROM_A)], {
    systemId: 'nes', romPath: ROM_A, lastPlayed: 99, playCount: 3, favorite: true,
  });

  const putsBefore = harness.libraryStateServer.puts.length;
  assert.equal(await harness.api.importLibraryDataText('{"hello":"world"}'), false);
  assert.equal(await harness.api.importLibraryDataText('not json'), false);
  assert.match(harness.elements.get('es-status-text').textContent, /NOT LOBBY240P LIBRARY DATA/);
  assert.equal(harness.libraryStateServer.puts.length, putsBefore);
});

test('SETTINGS offers library data export and import at the global level only', async () => {
  const harness = createHarness({ realLibraryState: true, localStorage: new FakeLocalStorage() });
  harness.api.state.systems = [{ id: 'nes', hasGamelist: true, hasGames: true }];
  harness.api.state.cache.nes = { games: [game('A', { romPath: ROM_A })], source: 'gamelist', error: null };
  await harness.api.loadLibraryState();
  harness.api.renderSystem(0);
  await flushAsync();
  await openSettings(harness, 'library-data');

  // The DEMO LIBRARY row needs the server's demo status (init() loads it).
  assert.deepEqual(screenRowTexts(harness), ['EMPTY LIBRARY QUESTION ◀ ON ▶', 'EXPORT LIBRARY DATA ENTER', 'IMPORT LIBRARY DATA ENTER']);
  pressKey(harness, 'ArrowDown');
  assert.match(screenDetailText(harness), /Save Favorites, play history/);
  pressKey(harness, 'Tab'); // THIS SYSTEM
  assert.equal(screenSectionIds(harness).includes('library-data'), false);
  assert.equal(harness.api.currentSettingsSection().id, 'previews', 'a section the level lacks falls back to the first');
});

test('RESET ALL SETTINGS without a settings file names no backup', async () => {
  const { harness } = await settingsHarness({});
  await openSettings(harness, 'reset');
  pressKey(harness, 'Enter');
  pressKey(harness, 'Enter');
  await harness.api.state.settingsSaveChain;
  assert.deepEqual(harness.settingsServer.resets, [{ level: 'global' }]);
  const status = harness.elements.get('es-status-text').textContent;
  assert.match(status, /BACK TO THE DEFAULTS/);
  assert.doesNotMatch(status, /\.bak/);
});

test('RESET ALL SETTINGS asks for a second ENTER, then restores the defaults', async () => {
  const { harness } = await settingsHarness({ settingsText: 'global.player.shader=crt-geom.glslp\n' });
  await openSettings(harness, 'reset');
  assert.deepEqual(screenRowTexts(harness), ['RESET ALL SETTINGS ENTER']);
  pressKey(harness, 'Enter');
  assert.deepEqual(screenRowTexts(harness), ['RESET ALL SETTINGS PRESS AGAIN']);
  assert.deepEqual(harness.settingsServer.resets, [], 'nothing is reset on the first ENTER');

  pressKey(harness, 'Enter');
  await harness.api.state.settingsSaveChain;
  assert.deepEqual(harness.settingsServer.resets, [{ level: 'global' }]);
  assert.equal(harness.api.effectiveSetting('player.shader'), 'crt-zfast');
  assert.equal(harness.api.effectiveSetting('player.shader', 'nes'), 'crt-geom.glslp');
  assert.match(harness.elements.get('es-status-text').textContent, /BACK TO THE DEFAULTS — THE OLD FILE IS settings\/lobby240p\.conf\.bak/);
  assert.deepEqual(screenRowTexts(harness), ['RESET ALL SETTINGS ENTER']);

  // THIS SYSTEM resets only its own scope; the section stays.
  pressKey(harness, 'Tab');
  assert.equal(harness.api.currentSettingsSection().id, 'reset');
  assert.deepEqual(screenRowTexts(harness), ['RESET THIS SYSTEM ENTER']);
  pressKey(harness, 'Enter');
  pressKey(harness, 'Enter');
  await harness.api.state.settingsSaveChain;
  assert.deepEqual(harness.settingsServer.resets.at(-1), { level: 'system', systemId: 'nes' });
});

test('PLAY passes the EmulatorJS version and runtime selection to the player', async () => {
  const selected = game('Game', { romPath: '/games/roms/nes/Game.nes' });
  const harness = createHarness();
  harness.api.state.systems = [{ id: 'nes', hasGamelist: true, hasGames: true }];
  harness.api.state.cache.nes = { games: [selected], source: 'gamelist', error: null };
  harness.api.renderSystem(0);
  await flushAsync();
  harness.elements.get('es-play-btn').click();

  assert.equal(harness.openCalls.length, 1);
  const query = new URLSearchParams(harness.openCalls[0].url.split('?')[1]);
  assert.equal(query.get('ejs'), EmulatorJsRuntime.REFERENCE_VERSION);
  assert.equal(query.get('runtime'), 'cdn');
  // No installed runtime is known, so there is nothing to fall back on.
  assert.equal(query.get('fallback'), null);
});

// ---------- Phase 4: runtime selection ----------

const RUNTIME_TABLE = { nes: ['fceumm', 'nestopia'], psp: ['ppsspp'], mame: ['mame2003_plus', 'mame2003'] };
function runtimeInfo({ installed = [], tables = { '4.2.3': RUNTIME_TABLE, '4.2.1': RUNTIME_TABLE } } = {}) {
  return {
    reference: '4.2.3',
    downloadable: Object.keys(tables).map((version) => ({ version, totalBytes: 1 })),
    installed,
    coreTables: tables,
  };
}
const INSTALLED_423_NES = { version: '4.2.3', label: 'reference', bytes: 1, sharedComplete: true, cores: ['fceumm'], issues: [] };

async function runtimeHarness({ settingsText = null, info = runtimeInfo(), systemId = 'nes', core = 'nes' } = {}) {
  const selected = game('Game', { romPath: `/games/roms/${systemId}/Game.bin` });
  const harness = createHarness({
    settingsText,
    runtimeInfo: info,
    infoFor: (id) => ({ label: id, core, bios: null }),
  });
  await harness.api.loadSettings();
  await harness.api.loadRuntimeInfo();
  harness.api.state.systems = [{ id: systemId, hasGamelist: true, hasGames: true }];
  harness.api.state.cache[systemId] = { games: [selected], source: 'gamelist', error: null };
  harness.api.renderSystem(0);
  await flushAsync();
  return harness;
}

function launchQuery(harness) {
  harness.elements.get('es-play-btn').onclick?.();
  const call = harness.openCalls.at(-1);
  return call ? new URLSearchParams(call.url.split('?')[1]) : null;
}

test('auto uses an installed runtime that has the core (with the CDN to fall back on), else the CDN alone', async () => {
  let harness = await runtimeHarness({ info: runtimeInfo({ installed: [INSTALLED_423_NES] }) });
  let query = launchQuery(harness);
  assert.deepEqual([query.get('ejs'), query.get('runtime'), query.get('fallback')], ['4.2.3', 'local', '1']);

  // Local files without the core, or partial, are never fallen back on.
  harness = await runtimeHarness({ info: runtimeInfo({ installed: [INSTALLED_423_NES] }), systemId: 'psp', core: 'psp' });
  query = launchQuery(harness);
  assert.deepEqual([query.get('runtime'), query.get('fallback')], ['cdn', null]);
  harness = await runtimeHarness({ info: runtimeInfo({ installed: [{ ...INSTALLED_423_NES, label: 'incomplete', sharedComplete: false }] }) });
  query = launchQuery(harness);
  assert.deepEqual([query.get('runtime'), query.get('fallback')], ['cdn', null]);
});

test('offline blocks PLAY while the installed runtime could not be checked (code review 2026-12-11)', async () => {
  const selected = game('Game', { romPath: '/games/roms/nes/Game.bin' });
  const harness = createHarness({
    settingsText: 'global.emulatorjs.source=offline\n',
    runtimeInfo: runtimeInfo({ installed: [INSTALLED_423_NES] }),
    infoFor: (id) => ({ label: id, core: 'nes', bios: null }),
  });
  await harness.api.loadSettings();
  // No loadRuntimeInfo(): /api/runtime did not answer.
  harness.api.state.systems = [{ id: 'nes', hasGamelist: true, hasGames: true }];
  harness.api.state.cache.nes = { games: [selected], source: 'gamelist', error: null };
  harness.api.renderSystem(0);
  await flushAsync();
  assert.equal(harness.elements.get('es-play-btn').disabled, true);
  assert.match(harness.elements.get('es-runtime-badge').textContent, /EMULATORJS NOT CHECKED/);
  assert.equal(launchQuery(harness), null, 'nothing is launched');
});

test('a failed runtime refresh forgets the earlier check: offline blocks, auto uses the CDN alone', async () => {
  for (const [source, expectBlocked] of [['offline', true], ['auto', false]]) {
    const harness = await runtimeHarness({
      settingsText: `global.emulatorjs.source=${source}\n`,
      info: runtimeInfo({ installed: [INSTALLED_423_NES] }),
    });
    harness.runtimeServer.info = null; // the next /api/runtime answer is unusable
    assert.equal(await harness.api.loadRuntimeInfo(), false);
    harness.api.renderSystem(0);
    await flushAsync();
    assert.equal(harness.elements.get('es-play-btn').disabled, expectBlocked, source);
    if (!expectBlocked) {
      const query = launchQuery(harness);
      assert.deepEqual([query.get('runtime'), query.get('fallback')], ['cdn', null]);
    }
  }
});

test('online always uses the CDN without fallback', async () => {
  const harness = await runtimeHarness({
    settingsText: 'global.emulatorjs.source=online\n',
    info: runtimeInfo({ installed: [INSTALLED_423_NES] }),
  });
  const query = launchQuery(harness);
  assert.deepEqual([query.get('runtime'), query.get('fallback')], ['cdn', null]);
});

test('offline launches only an installed core and otherwise blocks PLAY with a badge', async () => {
  let harness = await runtimeHarness({
    settingsText: 'global.emulatorjs.source=offline\n',
    info: runtimeInfo({ installed: [INSTALLED_423_NES] }),
  });
  assert.equal(harness.elements.get('es-runtime-badge').hidden, true);
  const query = launchQuery(harness);
  assert.deepEqual([query.get('runtime'), query.get('fallback')], ['local', null]);

  harness = await runtimeHarness({ settingsText: 'global.emulatorjs.source=offline\n', systemId: 'psp', core: 'psp',
    info: runtimeInfo({ installed: [INSTALLED_423_NES] }) });
  assert.equal(harness.elements.get('es-play-btn').disabled, true);
  assert.equal(harness.elements.get('es-runtime-badge').hidden, false);
  assert.match(harness.elements.get('es-runtime-badge').textContent, /CORE NOT INSTALLED/);
  harness.api.launchGame(harness.api.state.activeGame, { label: 'psp', core: 'psp', bios: null });
  assert.equal(harness.openCalls.length, 0);
  assert.match(harness.elements.get('es-status-text').textContent, /INSTALL EMULATORJS 4\.2\.3/);

  // An incomplete shared runtime is not ready either.
  harness = await runtimeHarness({ settingsText: 'global.emulatorjs.source=offline\n',
    info: runtimeInfo({ installed: [{ ...INSTALLED_423_NES, label: 'incomplete', sharedComplete: false }] }) });
  assert.equal(harness.elements.get('es-play-btn').disabled, true);
});

test('a per-system version is used, and a version without the core blocks PLAY in every mode', async () => {
  let harness = await runtimeHarness({ settingsText: 'nes.emulatorjs.version=4.2.1\n' });
  assert.equal(launchQuery(harness).get('ejs'), '4.2.1');

  const tables = { '4.2.3': { ...RUNTIME_TABLE, dos: ['dosbox_pure'] }, '4.2.0': RUNTIME_TABLE };
  harness = await runtimeHarness({ settingsText: 'dos.emulatorjs.version=4.2.0\n', systemId: 'dos', core: 'dos',
    info: runtimeInfo({ tables }) });
  assert.equal(harness.elements.get('es-play-btn').disabled, true);
  assert.match(harness.elements.get('es-runtime-badge').textContent, /NO CORE IN EMULATORJS 4\.2\.0/);

  // Core names are accepted as well as system keys (mame2003 → mame table).
  harness = await runtimeHarness({ systemId: 'mame', core: 'mame2003' });
  assert.equal(harness.elements.get('es-play-btn').disabled, false);
});

test('game-level settings reach the launch of that game only', async () => {
  const settingsText = [
    'nes["Game.bin"].emulatorjs.version=4.2.1',
    'nes["Game.bin"].player.volume=20',
    'nes["Game.bin"].saves.keepStates=3',
  ].join('\n') + '\n';
  const harness = await runtimeHarness({ settingsText });
  harness.elements.get('es-play-btn').click();
  const query = launchQuery(harness);
  assert.equal(query.get('ejs'), '4.2.1');
  assert.equal(query.get('volume'), '20');
  assert.equal(query.get('keep'), '3');
  assert.equal(harness.api.effectiveSetting('emulatorjs.version', 'nes'), '4.2.3', 'the system keeps the reference version');
});

test('the version row lists reference, downloadable and installed versions with their state', async () => {
  const installed = [INSTALLED_423_NES, { version: '4.3.0-pre', label: 'unverified', bytes: 1, sharedComplete: true, cores: [], issues: [] }];
  const harness = await runtimeHarness({ info: runtimeInfo({ installed }) });
  await openSettings(harness, 'emulatorjs');
  const versionRow = selectScreenRow(harness, /^EMULATORJS VERSION/);
  assert.match(screenRowTexts(harness)[versionRow], /◀ 4\.2\.3 ▶/);
  assert.match(screenDetailText(harness), /4\.2\.3: REFERENCE · tested with Lobby240p · 0\.0 MB on disk, 1 cores/);

  // Choices run newest first: 4.3.0-pre, 4.2.3, 4.2.1.
  pressKey(harness, 'ArrowLeft');
  await harness.api.state.settingsSaveChain;
  assert.match(screenRowTexts(harness)[versionRow], /◀ 4\.3\.0-pre ▶/);
  assert.match(screenDetailText(harness), /4\.3\.0-pre: UNVERIFIED · not tested with Lobby240p/);
  assert.match(harness.settingsServer.text, /^global\.emulatorjs\.version=4\.3\.0-pre$/m);
  pressKey(harness, 'ArrowLeft'); // wraps around to the oldest
  await harness.api.state.settingsSaveChain;
  assert.match(screenRowTexts(harness)[versionRow], /◀ 4\.2\.1 ▶/);
  assert.match(screenDetailText(harness), /4\.2\.1: NOT INSTALLED/);
});

test('SETTINGS offers installs with remaining sizes, starts one and reports completion', async () => {
  const info = runtimeInfo({ installed: [] });
  info.downloadable = [{ version: '4.2.3', totalBytes: 9e6, sharedBytes: 1048576, coreBytes: { fceumm: 2097152, ppsspp: 4194304 } }];
  const harness = await runtimeHarness({ info });
  await openSettings(harness, 'emulatorjs');
  let rows = screenRowTexts(harness);
  assert.ok(rows.includes('INSTALL MY SYSTEMS 3.0 MB'), rows.join(' | '));
  assert.ok(rows.includes('INSTALL ALL CORES 7.0 MB'));

  selectScreenRow(harness, /^INSTALL MY SYSTEMS /);
  pressKey(harness, 'Enter');
  await flushAsync();
  // The cores the library runs (a core name stands for itself in the installer).
  assert.deepEqual(harness.runtimeServer.posts, [{ version: '4.2.3', scope: 'mine', systems: ['fceumm'] }]);
  rows = screenRowTexts(harness);
  assert.ok(rows.includes('INSTALLING 4.2.3 0%'), rows.join(' | '));
  harness.runtimeServer.job = { ...harness.runtimeServer.job, status: 'running', totalBytes: 1000, doneBytes: 500 };
  await harness.api.pollRuntimeInstall();
  assert.ok(screenRowTexts(harness).includes('INSTALLING 4.2.3 50%'));
  const fills = findNodes(harness.elements.get('es-screen'), hasClass('es-screen-progress-fill'));
  assert.equal(fills.length, 1, 'a progress bar on the install row');
  assert.equal(fills[0].style.width, '50%');

  harness.runtimeServer.job = { ...harness.runtimeServer.job, status: 'done', doneFiles: 10, doneBytes: 1000 };
  harness.runtimeServer.info = runtimeInfo({ installed: [INSTALLED_423_NES] });
  harness.runtimeServer.info.downloadable = info.downloadable;
  await harness.api.pollRuntimeInstall();
  assert.match(harness.elements.get('es-status-text').textContent, /EMULATORJS 4\.2\.3 INSTALLED AND VERIFIED — 1 CORE READY/);
  rows = screenRowTexts(harness);
  assert.ok(rows.includes('INSTALL MY SYSTEMS INSTALLED'), rows.join(' | '));
});

test('a version Lobby240p cannot download points to a manual install', async () => {
  const harness = await runtimeHarness({ settingsText: 'global.emulatorjs.version=4.3.0-pre\n' });
  await openSettings(harness, 'emulatorjs');
  selectScreenRow(harness, /^INSTALL 4\.3\.0-pre MANUAL$/);
  pressKey(harness, 'Enter');
  assert.match(harness.elements.get('es-status-text').textContent, /RUNTIME\/EMULATORJS\/4\.3\.0-PRE\//);
  assert.deepEqual(harness.runtimeServer.posts, []);
});

test('CHECK FOR NEW VERSIONS asks only when chosen, and a new version joins VERSION untested', async () => {
  const harness = await runtimeHarness();
  await openSettings(harness, 'emulatorjs');
  assert.ok(screenRowTexts(harness).includes('CHECK FOR NEW VERSIONS NOT CHECKED'), screenRowTexts(harness).join(' | '));
  assert.equal(harness.runtimeServer.releaseChecks, 0, 'nothing is asked before the row is chosen');

  // None newer.
  selectScreenRow(harness, /^CHECK FOR NEW VERSIONS/);
  pressKey(harness, 'Enter');
  await flushAsync();
  assert.equal(harness.runtimeServer.releaseChecks, 1);
  assert.match(harness.elements.get('es-status-text').textContent, /NO EMULATORJS RELEASE IS NEWER THAN 4\.2\.3/);
  assert.ok(screenRowTexts(harness).includes('CHECK FOR NEW VERSIONS NONE NEWER'));
  assert.match(screenDetailText(harness), /Last checked 2026-12-06: none newer\./);

  // GitHub cannot be read: the reason is shown, the last answer stays.
  harness.runtimeServer.releaseAnswer = { status: 502, error: 'could not reach GitHub' };
  selectScreenRow(harness, /^CHECK FOR NEW VERSIONS/);
  pressKey(harness, 'Enter');
  await flushAsync();
  assert.match(harness.elements.get('es-status-text').textContent, /COULD NOT CHECK FOR NEW VERSIONS — COULD NOT REACH GITHUB/);
  assert.ok(screenRowTexts(harness).includes('CHECK FOR NEW VERSIONS NONE NEWER'));

  // A newer release.
  harness.runtimeServer.releaseAnswer = { versions: [{ version: '4.2.4', publishedAt: '2026-11-01T10:00:00Z' }] };
  selectScreenRow(harness, /^CHECK FOR NEW VERSIONS/);
  pressKey(harness, 'Enter');
  await flushAsync();
  assert.match(harness.elements.get('es-status-text').textContent, /NEW EMULATORJS VERSION: 4\.2\.4 — UNTESTED, CHOOSE IN VERSION/);
  assert.ok(screenRowTexts(harness).includes('CHECK FOR NEW VERSIONS 1 NEW'));
  assert.deepEqual([...harness.api.versionChoices()], ['4.2.4', '4.2.3', '4.2.1']);

  const versionRow = selectScreenRow(harness, /^EMULATORJS VERSION/);
  pressKey(harness, 'ArrowLeft'); // newest first: 4.2.4 comes before 4.2.3
  await harness.api.state.settingsSaveChain;
  assert.match(screenRowTexts(harness)[versionRow], /◀ 4\.2\.4 ▶/);
  assert.match(screenDetailText(harness), /4\.2\.4: NOT INSTALLED · UNTESTED new release of 2026-11-01, plays from the CDN · manual install only/);
  assert.match(harness.settingsServer.text, /^global\.emulatorjs\.version=4\.2\.4$/m);
  // It plays from the CDN (no manifest, so no core table) and installs by hand.
  assert.equal(harness.elements.get('es-play-btn').disabled, false);
  assert.ok(screenRowTexts(harness).includes('INSTALL 4.2.4 MANUAL'));

  // Known at the next start: GET /api/runtime carries the kept answer.
  await harness.api.loadRuntimeInfo();
  assert.deepEqual([...harness.api.versionChoices()], ['4.2.4', '4.2.3', '4.2.1']);
});

test('CHECK FOR NEW VERSIONS is a global row only', async () => {
  const harness = await runtimeHarness();
  await openSettings(harness, 'emulatorjs');
  assert.ok(screenRowTexts(harness).some((row) => row.startsWith('CHECK FOR NEW VERSIONS')));
  harness.api.selectSettingsLevel('system');
  await flushAsync();
  assert.ok(screenRowTexts(harness).includes('INSTALL THIS SYSTEM INSTALLED') || screenRowTexts(harness).some((row) => row.startsWith('INSTALL THIS SYSTEM')), screenRowTexts(harness).join(' | '));
  assert.ok(!screenRowTexts(harness).some((row) => row.startsWith('CHECK FOR NEW VERSIONS')));
});

test('OFFLINE AND VERIFIED leads SETTINGS → EMULATORJS and installs what is missing', async () => {
  const info = runtimeInfo({ installed: [] });
  info.downloadable = [{ version: '4.2.3', totalBytes: 9e6, sharedBytes: 1048576, coreBytes: { fceumm: 2097152, ppsspp: 4194304 } }];
  const harness = await runtimeHarness({ info });
  await openSettings(harness, 'emulatorjs');
  let rows = screenRowTexts(harness);
  assert.equal(rows[0], 'OFFLINE AND VERIFIED 0 OF 1 SYSTEM', rows.join(' | '));
  selectScreenRow(harness, /^OFFLINE AND VERIFIED/);
  const detail = screenDetailText(harness);
  assert.match(detail, /0 of 1 system starts from this computer, from EmulatorJS files Lobby240p verified one by one \(SHA-256\)/);
  assert.match(detail, /1 loads EmulatorJS from the internet \(the CDN\), which Lobby240p cannot verify, and needs a connection/);
  assert.match(detail, /ENTER downloads and verifies what is missing \(3\.0 MB\)/);
  const fills = findNodes(harness.elements.get('es-screen'), hasClass('es-screen-progress-fill'));
  assert.equal(fills.length, 1, 'a bar on the row');
  assert.equal(fills[0].style.width, '0%');

  // ENTER runs INSTALL MY SYSTEMS; while it runs, the row gives way to it.
  pressKey(harness, 'Enter');
  await flushAsync();
  assert.deepEqual(harness.runtimeServer.posts, [{ version: '4.2.3', scope: 'mine', systems: ['fceumm'] }]);
  rows = screenRowTexts(harness);
  assert.ok(!rows.some((row) => row.startsWith('OFFLINE AND VERIFIED')), rows.join(' | '));

  harness.runtimeServer.job = { ...harness.runtimeServer.job, status: 'done', doneFiles: 10, doneBytes: 1000 };
  harness.runtimeServer.info = runtimeInfo({ installed: [INSTALLED_423_NES] });
  harness.runtimeServer.info.downloadable = info.downloadable;
  await harness.api.pollRuntimeInstall();
  rows = screenRowTexts(harness);
  assert.equal(rows[0], 'OFFLINE AND VERIFIED 1 OF 1 SYSTEM', rows.join(' | '));
  selectScreenRow(harness, /^OFFLINE AND VERIFIED/);
  assert.match(screenDetailText(harness), /Your library's system starts from this computer.*No internet connection is needed\./);
  pressKey(harness, 'Enter');
  assert.match(harness.elements.get('es-status-text').textContent, /EVERY SYSTEM OF YOUR LIBRARY PLAYS OFFLINE FROM VERIFIED FILES/);
  assert.equal(harness.runtimeServer.posts.length, 1);

  // Only at the global level.
  harness.api.selectSettingsLevel('system');
  await flushAsync();
  assert.ok(!screenRowTexts(harness).some((row) => row.startsWith('OFFLINE AND VERIFIED')));
});

test('OFFLINE AND VERIFIED counts as LIBRARY HEALTH does and names what no install fixes', async () => {
  const cores = { nes: 'nes', psp: 'psp', dos: 'dos' };
  const info = runtimeInfo({ installed: [INSTALLED_423_NES], tables: { '4.2.3': RUNTIME_TABLE } });
  info.downloadable = [{ version: '4.2.3', totalBytes: 9e6, sharedBytes: 1048576, coreBytes: { fceumm: 2097152, ppsspp: 4194304 } }];
  const harness = createHarness({ runtimeInfo: info, infoFor: (id) => ({ label: id.toUpperCase(), core: cores[id], bios: null }) });
  await harness.api.loadRuntimeInfo();
  harness.api.state.systems = Object.keys(cores).map((id) => ({ id, hasGamelist: true, hasGames: true }));
  harness.api.state.detectedSystems = [];
  await openSettings(harness, 'emulatorjs');
  assert.equal(screenRowTexts(harness)[0], 'OFFLINE AND VERIFIED 1 OF 3 SYSTEMS');
  selectScreenRow(harness, /^OFFLINE AND VERIFIED/);
  const detail = screenDetailText(harness);
  assert.match(detail, /1 of 3 systems starts from this computer/);
  assert.match(detail, /1 loads EmulatorJS from the internet/);
  assert.match(detail, /ENTER downloads and verifies what is missing \(4\.0 MB\)/);
  assert.match(detail, /1 system has no core in its EmulatorJS version: see LIBRARY HEALTH\./);

  // With PSP installed too, only DOS is left, and no install fixes it.
  harness.runtimeServer.info = runtimeInfo({ installed: [{ ...INSTALLED_423_NES, cores: ['fceumm', 'ppsspp'] }], tables: { '4.2.3': RUNTIME_TABLE } });
  harness.runtimeServer.info.downloadable = info.downloadable;
  await harness.api.loadRuntimeInfo();
  harness.api.refreshActiveScreen();
  assert.equal(screenRowTexts(harness)[0], 'OFFLINE AND VERIFIED 2 OF 3 SYSTEMS');
  selectScreenRow(harness, /^OFFLINE AND VERIFIED/);
  pressKey(harness, 'Enter');
  assert.match(harness.elements.get('es-status-text').textContent, /1 SYSTEM HAS NO CORE IN ITS EMULATORJS VERSION — SEE LIBRARY HEALTH/);
  assert.deepEqual(harness.runtimeServer.posts, []);
});

test('the system name shows only when there is no logo, never before one', async () => {
  const harness = createHarness({ infoFor: (id) => ({ label: id.toUpperCase(), core: id, bios: null }) });
  harness.api.state.systems = [{ id: 'nes', hasGamelist: true, hasGames: true }, { id: 'snes', hasGamelist: true, hasGames: true }];
  const fallback = harness.elements.get('es-system-logo-fallback');
  const logo = harness.elements.get('es-system-logo');
  const logoImage = (id) => harness.images.filter((image) => image.src.endsWith(`/logo/${id}.svg`)).at(-1);

  harness.api.renderSystem(0);
  assert.equal(fallback.classList.contains('hidden'), true, 'nothing while the logo loads');
  assert.equal(logo.classList.contains('visible'), false);
  logoImage('nes').load();
  assert.equal(logo.classList.contains('visible'), true);
  assert.equal(fallback.classList.contains('hidden'), true);

  harness.api.renderSystem(1);
  assert.equal(fallback.classList.contains('hidden'), true);
  assert.equal(logo.classList.contains('visible'), false);
  logoImage('nes').fail(); // a late answer for the system before changes nothing
  assert.equal(fallback.classList.contains('hidden'), true);
  logoImage('snes').fail();
  assert.equal(fallback.classList.contains('hidden'), false, 'no logo: the name');
  assert.equal(fallback.textContent, 'SNES');
});

test('LIBRARY HEALTH reports runtimes and which systems are ready for offline play', async () => {
  const cores = { nes: 'nes', psp: 'psp', dos: 'dos' };
  const tables = { '4.2.3': RUNTIME_TABLE };
  const harness = createHarness({
    runtimeInfo: runtimeInfo({ installed: [INSTALLED_423_NES], tables }),
    infoFor: (id) => ({ label: id.toUpperCase(), core: cores[id], bios: null }),
  });
  harness.api.state.systems = Object.keys(cores).map((id) => ({ id, hasGamelist: true, hasGames: true }));
  harness.api.state.detectedSystems = [];
  await openSettings(harness, 'library-health');

  const text = screenText(harness);
  assert.match(text, /SOURCE AUTO · VERSION 4\.2\.3 \(REFERENCE\)/);
  assert.match(text, /4\.2\.3 · REFERENCE · 0\.0 MB · 1 CORES/);
  assert.match(text, /OFFLINE READY: 1 OF 3 SYSTEMS/);
  assert.match(text, /PSP: ppsspp NOT INSTALLED \(EMULATORJS 4\.2\.3\)/);
  assert.match(text, /DOS: NO CORE IN EMULATORJS 4\.2\.3/);
});

// ---------- console frames ----------

// ---------- Phase 5a: in-page player ----------

async function inlinePlayerHarness(extra = {}) {
  const selected = game('Game', { romPath: '/games/roms/nes/Game.nes' });
  const harness = createHarness({ playerMode: 'inline', ...extra });
  await harness.api.loadSettings();
  harness.api.state.systems = [{ id: 'nes', hasGamelist: true, hasGames: true }];
  harness.api.state.cache.nes = { games: [selected], source: 'gamelist', error: null };
  harness.api.renderSystem(0);
  await flushAsync();
  return harness;
}

function playerIframe(harness) {
  return harness.elements.get('es-player-screen').children[0] || null;
}

function standardPad(pressedIndexes) {
  const buttons = Array.from({ length: 17 }, (_, index) => ({ pressed: pressedIndexes.includes(index), value: 0 }));
  return { mapping: 'standard', buttons };
}

test('in-page PLAY opens the player iframe with presentation settings instead of a popup', async () => {
  const harness = await inlinePlayerHarness({
    // The frame settings retired in Phase 7.9a: their lines are no issue.
    settingsText: 'global.player.shader=crt-geom.glslp\nglobal.player.volume=70\nnes.player.frame=arcade\nglobal.player.layout=scene\nglobal.player.consoleTv=own\nglobal.player.arcadeScreen=auto\n',
  });
  assert.deepEqual(harness.api.state.settings.issues, []);
  harness.elements.get('es-play-btn').click();

  assert.equal(harness.openCalls.length, 0, 'no popup window');
  const iframe = playerIframe(harness);
  assert.ok(iframe, 'an iframe is mounted in the player screen');
  assert.equal(iframe.getAttribute('allow'), 'fullscreen; gamepad; autoplay; screen-wake-lock');
  const query = new URLSearchParams(iframe.src.split('?')[1]);
  assert.equal(iframe.src.split('?')[0], 'player.html');
  assert.equal(query.get('host'), 'inline');
  assert.equal(query.get('shader'), 'crt-geom.glslp');
  assert.equal(query.get('volume'), '70');
  assert.equal(query.get('fullscreen'), null, 'fullscreen is requested by the host, not the player');
  assert.equal(query.has('coreopt'), false, 'no frame asks the core for anything');

  assert.ok(harness.main.classList.contains('is-playing'), 'the player fills the window');
  assert.equal(harness.api.state.playerOpen, true);
  assert.equal(harness.api.isLauncherInputBlocked(), true, 'the launcher ignores input while a game runs');
  assert.deepEqual(harness.playHistoryCalls, [{ systemId: 'nes', romPath: '/games/roms/nes/Game.nes' }]);
  assert.equal(harness.video.getAttribute('src'), null, 'the preview video is released');
});

test('popup mode keeps the popup launch and passes fullscreen to the player', async () => {
  const harness = await inlinePlayerHarness({
    settingsText: 'global.player.mode=popup\nglobal.player.fullscreenOnLaunch=true\n',
  });
  harness.elements.get('es-play-btn').click();
  assert.equal(harness.openCalls.length, 1);
  assert.equal(playerIframe(harness), null);
  const query = new URLSearchParams(harness.openCalls[0].url.split('?')[1]);
  assert.equal(query.get('host'), 'popup');
  assert.equal(query.get('fullscreen'), '1');
  assert.equal(query.get('shader'), 'crt-zfast', 'the default shader');
  assert.equal(query.has('autosave'), false);
  const autosave = await inlinePlayerHarness({ settingsText: 'global.player.mode=popup\nglobal.player.autosaveOnExit=true\n' });
  autosave.elements.get('es-play-btn').click();
  assert.equal(new URLSearchParams(autosave.openCalls[0].url.split('?')[1]).get('autosave'), '1', 'the popup\'s own menu saves on EXIT');
  assert.equal(query.get('volume'), '50');
});

test('the pause menu resumes the game or closes the player and resumes the launcher', async () => {
  const harness = await inlinePlayerHarness();
  harness.elements.get('es-play-btn').click();
  const dialog = harness.elements.get('es-player-dialog');

  harness.elements.get('es-player-exit').click();
  assert.ok(dialog.classList.contains('open'));
  assert.ok(harness.elements.get('es-player-dialog-resume').classList.contains('selected'), 'RESUME is preselected');
  assert.equal(harness.elements.get('es-player-dialog-title').textContent, 'PAUSED');
  assert.equal(harness.elements.get('es-player-dialog-game').textContent, 'GAME');
  assert.equal(harness.elements.get('es-player-dialog-help').textContent, 'Back to the game.');
  harness.elements.get('es-player-dialog-resume').click();
  assert.equal(dialog.classList.contains('open'), false);
  assert.equal(harness.api.isInlinePlayerActive(), true, 'RESUME keeps the game running');

  harness.api.requestPlayerExit();
  harness.elements.get('es-player-dialog-exit').click();
  assert.equal(harness.api.isInlinePlayerActive(), false);
  assert.equal(playerIframe(harness), null, 'the iframe is removed, which stops EmulatorJS');
  assert.equal(harness.main.classList.contains('is-playing'), false);
  assert.equal(harness.api.state.playerOpen, false);
  assert.equal(harness.api.isLauncherInputBlocked(), false);
});

test('the pause menu\'s FULLSCREEN closes the menu and switches fullscreen; the menu stays inside it', async () => {
  const harness = await inlinePlayerHarness();
  harness.elements.get('es-play-btn').click();
  const player = harness.elements.get('es-player');
  player.requestFullscreen = () => { harness.document.fullscreenElement = player; return Promise.resolve(); };
  harness.document.exitFullscreen = () => { harness.document.fullscreenElement = null; return Promise.resolve(); };
  const item = harness.elements.get('es-player-dialog-fullscreen');

  harness.api.requestPlayerExit();
  assert.equal(item.textContent, 'FULLSCREEN');
  harness.api.movePlayerDialogSelection(-1); // up from RESUME wraps to FULLSCREEN
  assert.match(harness.elements.get('es-player-dialog-help').textContent, /fills the whole screen/);
  item.click();
  assert.equal(harness.elements.get('es-player-dialog').classList.contains('open'), false);
  assert.equal(harness.document.fullscreenElement, player, 'the player, with its menu and buttons, is fullscreen');

  harness.api.requestPlayerExit();
  assert.equal(harness.document.fullscreenElement, player, 'pausing keeps fullscreen: the menu is inside it');
  assert.equal(item.textContent, 'LEAVE FULLSCREEN');
  item.click();
  assert.equal(harness.document.fullscreenElement, null);
  assert.equal(harness.api.isInlinePlayerActive(), true);
});

test('leaving fullscreen while the game plays opens the pause menu, unless Lobby240p left it', async () => {
  const harness = await inlinePlayerHarness();
  const player = harness.elements.get('es-player');
  const dialog = harness.elements.get('es-player-dialog');
  const fullscreenChange = () => { for (const listener of harness.documentListeners.fullscreenchange) listener({}); };
  player.requestFullscreen = () => { harness.document.fullscreenElement = player; fullscreenChange(); return Promise.resolve(); };
  harness.document.exitFullscreen = () => { harness.document.fullscreenElement = null; fullscreenChange(); return Promise.resolve(); };
  const escape = () => {
    const event = { key: 'Escape', repeat: false, prevented: false, preventDefault() { this.prevented = true; }, stopPropagation() {} };
    for (const listener of harness.documentListeners.keydown) listener(event);
    return event;
  };

  harness.document.fullscreenElement = { id: 'html' }; // GO FULLSCREEN on the start screen
  harness.document.fullscreenElement = null;
  fullscreenChange();
  assert.equal(dialog.classList.contains('open'), false, 'no game: nothing');

  harness.elements.get('es-play-btn').click();
  harness.api.togglePlayerFullscreen();
  assert.equal(harness.document.fullscreenElement, player);
  assert.equal(harness.elements.get('es-player-hint').classList.contains('visible'), true, 'the help bar hides in fullscreen: the hint says the keys');

  harness.document.fullscreenElement = null; // the browser took the Escape (Safari: always)
  fullscreenChange();
  assert.equal(dialog.classList.contains('open'), true);
  assert.equal(escape().prevented, true);
  assert.equal(dialog.classList.contains('open'), true, 'the Escape that left fullscreen, passed on to the page, does not close it');
  harness.api.playerSession.escapeGuardUntil = 0; // later
  escape();
  assert.equal(dialog.classList.contains('open'), false, 'a later Escape resumes');

  harness.api.togglePlayerFullscreen();
  harness.api.togglePlayerFullscreen(); // the ⛶ button
  assert.equal(harness.document.fullscreenElement, null);
  assert.equal(dialog.classList.contains('open'), false, 'left by Lobby240p: the game goes on');
  harness.api.togglePlayerFullscreen();
  harness.api.requestPlayerExit();
  harness.elements.get('es-player-dialog-fullscreen').click(); // LEAVE FULLSCREEN
  assert.equal(dialog.classList.contains('open'), false);
  harness.api.closeInlinePlayer();
});

test('pause menu keys navigate and confirm while the game keeps every other key', async () => {
  const harness = await inlinePlayerHarness();
  harness.elements.get('es-play-btn').click();
  const keydown = (key) => {
    // The host listens in the capture phase, so stopping the event keeps a
    // dialog key away from the launcher's own (bubble) handler.
    const event = {
      key, repeat: false, prevented: false, stopped: false,
      preventDefault() { this.prevented = true; },
      stopImmediatePropagation() { this.stopped = true; },
    };
    for (const listener of harness.documentListeners.keydown) {
      listener(event);
      if (event.stopped) break;
    }
    return event;
  };
  const selected = (id) => harness.elements.get(id).classList.contains('selected');

  assert.equal(keydown('ArrowRight').prevented, false, 'game keys pass through while no menu is open');
  harness.api.requestPlayerExit();
  assert.equal(keydown('ArrowRight').prevented, true, 'menu keys stay in the menu');
  assert.ok(selected('es-player-dialog-resume'), 'one column: nothing to the side');
  keydown('Enter');
  assert.equal(harness.api.isInlinePlayerActive(), true, 'Enter on RESUME returns to the game');

  harness.api.requestPlayerExit();
  keydown('ArrowDown'); // EXIT (no SAVE & EXIT without the adapter)
  keydown('ArrowDown');
  assert.ok(selected('es-player-dialog-fullscreen'));
  keydown('ArrowDown');
  assert.ok(selected('es-player-dialog-resume'), 'and wraps to the top');
  keydown('ArrowUp');
  keydown('ArrowUp');
  assert.ok(selected('es-player-dialog-exit'));
  keydown('Enter');
  assert.equal(harness.api.isInlinePlayerActive(), false, 'Enter on EXIT closes the player');
});

test('emulatorjs.threads and player.showPerformance reach the player; AUTO and off send nothing', async () => {
  const query = async (settingsText) => {
    const harness = await inlinePlayerHarness({ settingsText });
    harness.elements.get('es-play-btn').click();
    return new URLSearchParams(playerIframe(harness).src.split('?')[1]);
  };
  const on = await query('nes.emulatorjs.threads=on\nglobal.player.showPerformance=true\n');
  assert.equal(on.get('threads'), '1');
  assert.equal(on.get('perf'), '1');
  assert.equal((await query('nes["Game.nes"].emulatorjs.threads=off\n')).get('threads'), '0', 'per game');
  const auto = await query('');
  assert.equal(auto.has('threads'), false);
  assert.equal(auto.has('perf'), false);
});

test('holding Escape for 0.8 s opens the pause menu', async () => {
  const timers = [];
  const harness = await inlinePlayerHarness({ setTimeout: (callback, ms) => { timers.push({ callback, ms }); return timers.length; } });
  harness.elements.get('es-play-btn').click();
  for (const listener of harness.documentListeners.keydown) listener({ key: 'Escape', repeat: false });
  const hold = timers.find((timer) => timer.ms === 800);
  assert.ok(hold, timers.map((timer) => timer.ms).join(', '));
  hold.callback();
  assert.ok(harness.elements.get('es-player-dialog').classList.contains('open'));
  harness.api.closeInlinePlayer();
});

test('a Select+Start still held when the pause menu closes does not reopen it', async () => {
  let pad = standardPad([]);
  const harness = await inlinePlayerHarness({ navigator: { getGamepads: () => [pad] } });
  harness.elements.get('es-play-btn').click();
  const dialog = harness.elements.get('es-player-dialog');
  pad = standardPad([8, 9]);
  harness.api.pollPlayerPad(100);
  assert.ok(dialog.classList.contains('open'));
  harness.elements.get('es-player-dialog-resume').click();
  harness.api.pollPlayerPad(150);
  assert.equal(dialog.classList.contains('open'), false, 'still held: no reopening');
  pad = standardPad([]);
  harness.api.pollPlayerPad(200);
  pad = standardPad([8, 9]);
  harness.api.pollPlayerPad(250);
  assert.ok(dialog.classList.contains('open'), 'a fresh press opens it');
  harness.api.closeInlinePlayer();
});

test('Select+Start together opens the pause menu and the pad drives it', async () => {
  let pad = standardPad([]);
  const harness = await inlinePlayerHarness({ navigator: { getGamepads: () => [null, pad] } });
  harness.elements.get('es-play-btn').click();
  const dialog = harness.elements.get('es-player-dialog');

  pad = standardPad([8]);
  harness.api.pollPlayerPad(1000);
  assert.equal(dialog.classList.contains('open'), false, 'Select alone does nothing');
  pad = standardPad([8, 9]);
  harness.api.pollPlayerPad(1050);
  assert.ok(dialog.classList.contains('open'), 'the pair opens the pause menu at once');

  pad = standardPad([]);
  harness.api.pollPlayerPad(2700);
  pad = standardPad([13]);
  harness.api.pollPlayerPad(2800);
  assert.ok(harness.elements.get('es-player-dialog-exit').classList.contains('selected'), 'the D-pad walks the menu');
  pad = standardPad([1]);
  harness.api.pollPlayerPad(2900);
  assert.equal(dialog.classList.contains('open'), false, 'B resumes');

  pad = standardPad([8, 9]);
  harness.api.pollPlayerPad(3000);
  assert.ok(dialog.classList.contains('open'), 'the pair opens it again');
  pad = standardPad([13]);
  harness.api.pollPlayerPad(4650);
  pad = standardPad([0]);
  harness.api.pollPlayerPad(4700);
  assert.equal(harness.api.isInlinePlayerActive(), false, 'A on EXIT closes the player');
});

test('the pause menu follows either stick too (an arcade stick on LS or RS)', async () => {
  let pad = standardPad([]);
  const harness = await inlinePlayerHarness({ navigator: { getGamepads: () => [pad] } });
  harness.elements.get('es-play-btn').click();
  harness.api.requestPlayerExit();
  const withAxes = (axes) => ({ ...standardPad([]), axes });
  pad = withAxes([0, 0.9, 0, 0]); // left stick down
  harness.api.pollPlayerPad(100);
  assert.ok(harness.elements.get('es-player-dialog-exit').classList.contains('selected'), 'LS down');
  pad = withAxes([0, 0.9, 0, 0]);
  harness.api.pollPlayerPad(150);
  assert.ok(harness.elements.get('es-player-dialog-exit').classList.contains('selected'), 'a held stick moves once');
  pad = withAxes([0, 0, 0, 0]);
  harness.api.pollPlayerPad(200);
  pad = withAxes([0, 0, 0, -0.9]); // right stick up
  harness.api.pollPlayerPad(250);
  assert.ok(harness.elements.get('es-player-dialog-resume').classList.contains('selected'), 'RS up');
  harness.api.closeInlinePlayer();
});

test('A or Start on the gamepad makes the player\'s PRESS START explain that a click or key is needed', async () => {
  let pad = standardPad([]);
  const harness = await inlinePlayerHarness({ navigator: { getGamepads: () => [pad] } });
  harness.elements.get('es-play-btn').click();
  let explained = 0;
  playerIframe(harness).contentWindow = {
    focus() {},
    LobbyPressStart: { visible: () => true, explainGamepad: () => { explained++; return true; } },
  };
  harness.api.pollPlayerPad(100);
  pad = standardPad([9]);
  harness.api.pollPlayerPad(150);
  assert.equal(explained, 1);
  pad = standardPad([8, 9]);
  harness.api.pollPlayerPad(200);
  assert.ok(harness.elements.get('es-player-dialog').classList.contains('open'), 'Select+Start still opens the pause menu: a pad alone can leave');
  harness.api.closeInlinePlayer();
});

test('during a game the host reads the pad as the player page sees it', async () => {
  const harness = await inlinePlayerHarness({ navigator: { getGamepads: () => [null, null] } });
  harness.elements.get('es-play-btn').click();
  let pad = standardPad([]);
  playerIframe(harness).contentWindow = { focus() {}, navigator: { getGamepads: () => [null, pad] } };
  harness.api.pollPlayerPad(100);
  pad = standardPad([8, 9]);
  harness.api.pollPlayerPad(150);
  assert.ok(harness.elements.get('es-player-dialog').classList.contains('open'), 'Select+Start seen through the player page');
  harness.api.closeInlinePlayer();
});

test('a system without an analog stick, and the PlayStation, ask the player to let the sticks press the D-pad', async () => {
  const nes = await inlinePlayerHarness();
  nes.elements.get('es-play-btn').click();
  assert.equal(new URLSearchParams(playerIframe(nes).src.split('?')[1]).get('stick'), 'dpad');
  nes.api.closeInlinePlayer();
  const psx = await inlinePlayerHarness({ infoFor: (id) => ({ label: id, core: 'psx', bios: null }) });
  psx.elements.get('es-play-btn').click();
  assert.equal(new URLSearchParams(playerIframe(psx).src.split('?')[1]).get('stick'), 'dpad', 'its core starts with the digital pad');
  psx.api.closeInlinePlayer();
  const psp = await inlinePlayerHarness({ infoFor: (id) => ({ label: id, core: 'psp', bios: null }) });
  psp.elements.get('es-play-btn').click();
  assert.equal(new URLSearchParams(playerIframe(psp).src.split('?')[1]).get('stick'), null, 'the PSP keeps its analog stick');
  psp.api.closeInlinePlayer();
});

test('play time is added only after the game started and ran long enough', async () => {
  const added = [];
  const harness = await inlinePlayerHarness();
  harness.api.LobbyLibraryState.addPlayTime = (systemId, romPath, seconds) => added.push({ systemId, romPath, seconds });

  harness.elements.get('es-play-btn').click();
  harness.api.closeInlinePlayer();
  assert.equal(added.length, 0, 'a game that never started is not timed');

  harness.elements.get('es-play-btn').click();
  harness.api.onPlayerEvent('started');
  assert.ok(harness.api.playerSession.startedAt > 0, 'EJS_onGameStart starts the clock');
  harness.api.playerSession.startedAt = Date.now() - 125000;
  harness.api.closeInlinePlayer();
  assert.deepEqual(added, [{ systemId: 'nes', romPath: '/games/roms/nes/Game.nes', seconds: 125 }]);

  harness.elements.get('es-play-btn').click();
  harness.api.playerSession.startedAt = Date.now() - 1000;
  harness.api.closeInlinePlayer();
  assert.equal(added.length, 1, 'sessions under 3 s are ignored');
});

test('the EmulatorJS state adapter is available only when gameManager provides both functions', async () => {
  const harness = await inlinePlayerHarness();
  harness.elements.get('es-play-btn').click();
  const iframe = playerIframe(harness);
  assert.equal(harness.api.playerEmulatorAdapter(), null, 'no emulator yet');

  const calls = [];
  const emulator = { gameManager: { getState: () => new Uint8Array([1, 2]) } };
  iframe.contentWindow = { LobbyPlayerSaves: { adapter: EmulatorAdapter.create(() => emulator) } };
  assert.equal(harness.api.playerEmulatorAdapter(), null, 'loadState missing');

  emulator.gameManager.loadState = (data) => calls.push(data);
  const adapter = harness.api.playerEmulatorAdapter();
  assert.deepEqual([...adapter.getState()], [1, 2]);
  adapter.loadState('state');
  assert.deepEqual(calls, ['state']);

  harness.api.closeInlinePlayer();
  assert.equal(harness.api.playerEmulatorAdapter(), null, 'nothing after exit');
});

// ---------- 1.1: the shader in the pause menu ----------

// The running game as EmulatorJS 4.2.3 keeps it: a shader shown without
// saving is in allSettings only, one from its own menu also in settings.
function attachFakeShaders(harness, { shader = 'crt-zfast', menuShader = null, missing = [] } = {}) {
  const names = Object.keys(SettingsSchema.getDefinition('player.shader').labels).filter((name) => name !== 'none' && !missing.includes(name));
  let frame = 100;
  const emulator = {
    started: true,
    paused: false,
    frames: 0,
    stored: 0,
    settings: menuShader ? { shader: menuShader } : {},
    allSettings: { shader: menuShader || shader },
    config: { shaders: Object.fromEntries(names.map((name) => [name, 'code'])), defaultOptions: { shader } },
    pause() { this.paused = true; },
    play() { this.paused = false; },
    enableShader() {},
    saveSettings() { this.stored++; },
    changeSettingOption(name, value, startOnly) {
      this.allSettings[name] = value;
      if (startOnly !== true) this.settings[name] = value;
    },
    gameManager: {
      getState: () => new Uint8Array([1]),
      loadState() {},
      getFrameNum: () => frame,
      toggleMainLoop(on) { if (on) { frame++; emulator.frames++; } },
    },
  };
  playerIframe(harness).contentWindow = { LobbyPlayerSaves: { adapter: EmulatorAdapter.create(() => emulator) } };
  return emulator;
}

async function shaderHarness(settingsText, emulatorOptions, extra = {}) {
  const harness = await inlinePlayerHarness({ settingsText, ...extra });
  harness.elements.get('es-play-btn').click();
  const emulator = attachFakeShaders(harness, emulatorOptions);
  harness.api.requestPlayerExit();
  const press = (key) => harness.documentListeners.keydown.forEach((listener) => listener({
    key, repeat: false, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {},
  }));
  return {
    harness, emulator, press,
    button: harness.elements.get('es-player-dialog-shader'),
    dialog: harness.elements.get('es-player-dialog'),
    name: harness.elements.get('es-player-shader-name'),
    changes: () => harness.settingsServer.requests.flatMap((request) => request.changes).filter((change) => change.key === 'player.shader'),
  };
}

// ---------- 1.2: CHEATS in the pause menu ----------

const CODES = (...names) => names.map((name, index) => ({ name, codes: [`7E0001${String(index).padStart(2, '0')}`] }));

// answers: what /api/cheats says for a version ('' for none chosen).
async function cheatsHarness(answers, { emulator: more = {}, settingsText = '', open = true } = {}) {
  const requests = [];
  const harness = await inlinePlayerHarness({
    settingsText,
    fetch: async (url) => {
      if (!url.startsWith('/api/cheats?')) return { ok: true, status: 200, text: async () => '', json: async () => ({ games: [] }) };
      requests.push(url);
      const answer = answers[new URLSearchParams(url.split('?')[1]).get('version') || ''];
      return { ok: !!answer, status: answer ? 200 : 500, json: async () => ({ match: 'name', version: 'Game', versions: [], items: [], skipped: null, files: [], notDownloaded: 0, ...answer }) };
    },
  });
  harness.elements.get('es-play-btn').click();
  const sets = [];
  const emulator = {
    started: true, paused: false, cheats: [], settings: {},
    pause() { this.paused = true; },
    play() { this.paused = false; },
    updateCheatUI() { this.gameManager.resetCheat(); },
    gameManager: { getState: () => new Uint8Array([1]), loadState() {}, resetCheat() { sets.length = 0; }, setCheat(index, on, code) { sets.push(code); } },
    ...more,
  };
  playerIframe(harness).contentWindow = { LobbyPlayerSaves: { adapter: EmulatorAdapter.create(() => emulator) } };
  await flushAsync();
  harness.api.requestPlayerExit();
  const press = (key, props = {}) => harness.documentListeners.keydown.forEach((listener) => listener({
    key, repeat: false, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {}, ...props,
  }));
  const panel = harness.elements.get('es-player-cheats');
  const button = harness.elements.get('es-player-dialog-cheats');
  const result = {
    harness, requests, sets, emulator, press, panel, button,
    dialog: harness.elements.get('es-player-dialog'),
    rows: () => findNodes(panel, hasClass('es-player-cheat')).map(collectElementText),
    selected: () => collectElementText(findNodes(panel, hasClass('selected'))[0]),
    count: () => collectElementText(findNodes(panel, hasClass('es-player-cheats-count'))[0]),
  };
  if (open) button.click();
  return result;
}

test('CHEATS lists the game\'s cheats in the menu\'s place; Enter switches one on at once, and ALL OFF every one', async () => {
  const { harness, requests, sets, press, panel, button, dialog, rows, selected, count, emulator } = await cheatsHarness({
    '': { items: [{ heading: 'General' }, ...CODES('Infinite lives', 'Infinite time')] },
  }, { open: false });
  assert.deepEqual(requests, ['/api/cheats?rom=%2Fgames%2Froms%2Fnes%2FGame.nes']);
  assert.equal(button.hidden, false);
  assert.equal(button.textContent, 'CHEATS');
  press('ArrowUp'); // from RESUME to the last item
  assert.ok(button.classList.contains('selected'));
  press('Enter');
  assert.ok(dialog.classList.contains('choosing-cheats'));
  assert.equal(harness.api.helpBarContext(), 'pause-cheats');
  assert.deepEqual(rows(), ['ALL OFF', 'Infinite lives OFF', 'Infinite time OFF']);
  assert.match(selected(), /^Infinite lives/, 'the first cheat, not ALL OFF');
  press('Enter', { repeat: true });
  assert.deepEqual(sets, [], 'the Enter that opened the list, still held');
  press('Enter');
  press('ArrowDown');
  press('ArrowRight');
  assert.deepEqual(sets, ['7E000100', '7E000101']);
  assert.equal(count(), '2 ON · 2');
  assert.equal(emulator.paused, true);

  press('Escape');
  assert.equal(dialog.classList.contains('choosing-cheats'), false);
  assert.equal(button.textContent, 'CHEATS: 2 ON');
  assert.ok(button.classList.contains('selected'), 'back on its row');
  button.click();
  press('ArrowUp');
  assert.match(selected(), /^ALL OFF/);
  press('Enter');
  assert.deepEqual(sets, []);
  assert.equal(count(), '2');

  // Off at the next start.
  press('ArrowDown');
  press('Enter');
  harness.api.closeInlinePlayer();
  assert.equal(panel.children.length, 0);
  assert.equal(dialog.classList.contains('choosing-cheats'), false);
  assert.equal(harness.api.playerSession.cheats, null);
  assert.deepEqual(harness.settingsServer.requests, []);
});

test('no CHEATS without cheats, without an answer, or where EmulatorJS cannot take them', async () => {
  for (const [answers, options] of [
    [{ '': { match: null, version: null } }, {}],
    [{}, {}],
    [{ '': { items: 'nonsense' } }, {}],
    [{ '': { items: CODES('Lives') } }, { emulator: { updateCheatUI: null } }],
  ]) assert.equal((await cheatsHarness(answers, { ...options, open: false })).button.hidden, true);
});

test('a title match asks WHICH VERSION? and keeps the choice as the game\'s setting; OTHER VERSION… changes it', async () => {
  const versions = [{ name: 'Game (Europe)', count: 1 }, { name: 'Game (USA)', count: 2 }];
  const answers = {
    '': { match: null, version: null, versions },
    'Game (USA)': { match: 'chosen', version: 'Game (USA)', versions, items: CODES('Lives', 'Time') },
    'Game (Europe)': { match: 'name', version: 'Game (Europe)', versions, items: CODES('Energy') },
  };
  const { harness, press, rows, selected, sets, dialog } = await cheatsHarness(answers);
  assert.equal(harness.api.helpBarContext(), 'pause-cheats-version');
  assert.deepEqual(rows(), ['Game (Europe) USE', 'Game (USA) USE', 'NONE OF THESE BACK']);
  press('ArrowDown');
  press('Enter');
  await flushAsync(20);
  assert.deepEqual(rows(), ['ALL OFF', 'Lives OFF', 'Time OFF', 'OTHER VERSION…']);
  const changes = () => harness.settingsServer.requests.flatMap((request) => request.changes).map(({ key, value, game, gamePath, level }) => [level, key, value]);
  assert.deepEqual(changes(), [['game', 'cheats.version', 'Game (USA)']]);
  press('Enter');
  assert.equal(sets.length, 1);

  // Another version: its codes are others, so what was on goes off. The file
  // of the game's own name needs no setting.
  press('ArrowDown');
  press('ArrowDown');
  assert.match(selected(), /^OTHER VERSION/);
  press('Enter');
  assert.deepEqual(rows(), ['Game (Europe) USE', 'Game (USA) IN USE', 'BACK']);
  press('Enter');
  await flushAsync(20);
  assert.deepEqual(rows(), ['ALL OFF', 'Energy OFF', 'OTHER VERSION…']);
  assert.deepEqual(sets, []);
  assert.deepEqual(changes().at(-1), ['game', 'cheats.version', null]);
  press('Escape');
  assert.equal(dialog.classList.contains('choosing-cheats'), false);

  // The kept choice is asked for at the next start.
  const again = await cheatsHarness(answers, { settingsText: 'nes["Game.nes"].cheats.version=Game (USA)\n' });
  assert.match(again.requests[0], /&version=Game%20\(USA\)$/);
  assert.match(again.selected(), /^Lives/);
});

test('a long list jumps by heading or by ten, and is searched by typing', async () => {
  const many = Array.from({ length: 40 }, (_, i) => `Star ${i + 1}`);
  const { harness, press, rows, selected, count } = await cheatsHarness({ '': { items: [{ heading: 'Harbor' }, ...CODES(...many), { heading: 'Mill' }, ...CODES('Open door', 'Star door')] } });
  assert.equal(harness.api.helpBarContext(), 'pause-cheats-groups');
  assert.equal(count(), '1 / 42');
  press('PageDown');
  assert.match(selected(), /^Open door/);
  press('PageUp');
  assert.match(selected(), /^Star 1 OFF/);
  press('/');
  assert.equal(harness.api.helpBarContext(), 'pause-cheats-search');
  for (const key of 'star DO') press(key);
  assert.deepEqual(rows(), ['Star door OFF']);
  press('Enter');
  assert.match(rows()[0], /ON$/);
  press('x');
  assert.deepEqual(rows(), []);
  press('Enter');
  press('Backspace');
  assert.equal(rows().length, 1);
  press('Escape');
  assert.equal(rows().length, 43);
  assert.match(count(), /^1 ON/);

  const plain = await cheatsHarness({ '': { items: CODES(...many) } });
  assert.equal(plain.harness.api.helpBarContext(), 'pause-cheats-pages');
  plain.press('PageDown');
  assert.match(plain.selected(), /^Star 11/);
  const short = await cheatsHarness({ '': { items: CODES('A', 'B') } });
  short.press('/');
  assert.equal(short.harness.api.helpBarContext(), 'pause-cheats', 'no search in a short list');
});

test('the Escape that leaves fullscreen is a step back in CHEATS, once', async () => {
  const { harness, press, dialog, rows } = await cheatsHarness({ '': { items: CODES('Lives') } });
  press('ArrowUp');
  const help = () => collectElementText(findNodes(harness.elements.get('es-player-cheats'), hasClass('es-player-cheats-help'))[0]);
  assert.equal(help(), 'No cheat is on.');
  for (const listener of harness.documentListeners.fullscreenchange) listener({});
  assert.equal(dialog.classList.contains('choosing-cheats'), false);
  assert.ok(dialog.classList.contains('open'));
  press('Escape');
  assert.ok(dialog.classList.contains('open'), 'the same Escape, seen as a key as well');
  assert.deepEqual(rows(), []);
});

test('the gamepad walks the list, keeps going while held, and types with the on-screen keyboard', async () => {
  const { harness, panel, rows, selected, dialog } = await cheatsHarness({ '': { items: CODES(...Array.from({ length: 40 }, (_, i) => `${i % 2 ? 'Bee' : 'Ant'} ${i}`)) } });
  let pressed = [];
  harness.window.LobbyHelpBar?.noteInputDevice('gamepad');
  harness.api.noteInputDevice?.('gamepad');
  const navigator = harness.api.playerSession.iframe.contentWindow;
  navigator.navigator = { getGamepads: () => [standardPad(pressed)] };
  let now = 1000;
  const poll = (buttons, ms = 16) => { pressed = buttons; now += ms; harness.api.pollPlayerPad(now); };
  const tap = (button) => { poll([button]); poll([]); };
  poll([]);
  tap(13);
  assert.match(selected(), /^Bee 1/);
  poll([13]);
  poll([13], 100);
  assert.match(selected(), /^Ant 2/, 'not yet');
  poll([13], 400);
  poll([13], 100);
  assert.match(selected(), /^Ant 4/);
  poll([]);
  tap(0);
  assert.match(selected(), /ON$/);
  tap(7); // R2
  assert.equal(harness.api.helpBarContext(), 'pause-cheats-typing');
  const key = () => collectElementText(findNodes(panel, (node) => hasClass('es-search-key')(node) && hasClass('active')(node))[0]);
  assert.equal(key(), 'A');
  tap(15);
  tap(0);
  assert.equal(rows().length, 20, 'B typed: the Bees');
  tap(1);
  assert.equal(harness.api.helpBarContext(), 'pause-cheats-search');
  assert.equal(rows().length, 20, 'the results stay');
  tap(1);
  assert.equal(rows().length, 41);
  tap(1);
  assert.equal(dialog.classList.contains('choosing-cheats'), false);
  assert.ok(dialog.classList.contains('open'), 'the menu is still there');
});

test('arcade cheats are switched as the core\'s options, with their choices', async () => {
  const options = 'fbneo-cheat-0-game-Infinite_Time|0 - Disabled; 0 - Disabled|1 - Enabled\nfbneo-cheat-2-game-Select_Stage|0 - Disabled; 0 - Disabled|1 - Docks|2 - Roof';
  const values = {};
  const choices = (...labels) => labels.map((label, value) => ({ value, label }));
  const { harness, press, rows, button } = await cheatsHarness({
    '': {
      files: [{ name: 'game.ini', text: 'ini' }],
      items: [
        { name: 'Infinite Time', start: 0, choices: choices('Disabled', 'Enabled') }, { heading: 'Gone' }, { name: 'Not taken', start: 0, choices: choices('Disabled', 'Enabled') },
        { name: 'Select Stage', start: 0, choices: choices('Disabled', 'Docks', 'Roof') }],
    },
  }, { emulator: { gameManager: { getState() {}, loadState() {}, getCoreOptions: () => options, setVariable: (key, value) => { values[key] = value; } } } });
  assert.deepEqual(Array.from(await harness.window.LobbyPlayerHost.cheatFiles()), [{ name: 'game.ini', text: 'ini' }]);
  assert.deepEqual(rows(), ['ALL OFF', 'Infinite Time OFF', 'Select Stage ◀ OFF ▶']);
  press('ArrowDown');
  press('ArrowLeft');
  assert.deepEqual(values, { 'fbneo-cheat-2-game-Select_Stage': '2 - Roof' });
  assert.match(rows()[2], /◀ ROOF ▶/);
  press('Escape');
  assert.equal(button.textContent, 'CHEATS: 1 ON');
  button.click();
  press('ArrowUp');
  press('Enter');
  assert.deepEqual(values, { 'fbneo-cheat-2-game-Select_Stage': '0 - Disabled' });
});

test('the pause menu names the shader; its strip shows the next one on the paused game and Enter keeps it for this game', async () => {
  const { harness, emulator, press, button, dialog, name, changes } = await shaderHarness('global.player.shader=crt-zfast\n');
  assert.equal(button.hidden, false);
  assert.equal(button.textContent, 'SHADER: CRT ZFAST');
  press('ArrowUp'); // from RESUME to the last item
  assert.ok(button.classList.contains('selected'));
  assert.match(harness.elements.get('es-player-dialog-help').textContent, /keep one for it/);

  press('Enter');
  assert.ok(dialog.classList.contains('choosing-shader'), 'the strip is in the menu\'s place');
  assert.equal(harness.api.helpBarContext(), 'pause-shader');
  assert.equal(name.textContent, 'CRT ZFAST');
  press('ArrowLeft');
  assert.equal(name.textContent, 'CRT YEETRON');
  assert.equal(emulator.allSettings.shader, 'crt-yeetron', 'at once');
  await flushAsync();
  assert.equal(emulator.frames, 1, 'one frame draws it');
  assert.equal(emulator.paused, true);
  assert.deepEqual(changes(), [], 'trying saves nothing');
  press('ArrowRight');
  press('ArrowRight');
  assert.equal(name.textContent, 'NONE', 'the row wraps around');
  assert.equal(emulator.allSettings.shader, 'disabled');

  press('Enter');
  await flushAsync();
  assert.equal(dialog.classList.contains('choosing-shader'), false);
  assert.ok(dialog.classList.contains('open'), 'back in the menu');
  assert.ok(button.classList.contains('selected'));
  assert.equal(button.textContent, 'SHADER: NONE');
  assert.equal(harness.api.helpBarContext(), 'pause');
  assert.deepEqual(changes(), [{ level: 'game', key: 'player.shader', value: 'none', systemId: 'nes', gamePath: 'Game.nes' }]);
  press('Escape');
  assert.equal(emulator.paused, false, 'and RESUME as always');
});

test('Escape on the shader strip puts the old shader back and saves nothing', async () => {
  const { harness, emulator, press, button, dialog, changes } = await shaderHarness('global.player.shader=crt-zfast\n', { menuShader: 'crt-lottes' });
  assert.equal(button.textContent, 'SHADER: CRT LOTTES', 'the choice of EmulatorJS\'s own menu is the one in use');
  button.click();
  press('ArrowRight');
  assert.equal(emulator.allSettings.shader, 'crt-yeetron');
  press('Escape');
  await flushAsync();
  assert.equal(emulator.allSettings.shader, 'crt-lottes');
  assert.deepEqual(emulator.settings, { shader: 'crt-lottes' }, 'EmulatorJS\'s own choice stays');
  assert.ok(dialog.classList.contains('open'));
  assert.ok(button.classList.contains('selected'), 'also after a click');
  assert.deepEqual(changes(), []);
  assert.equal(harness.api.isInlinePlayerActive(), true);
});

test('the mouse alone undoes on the shader strip, also a shader the strip does not have', async () => {
  const { harness, emulator, button, dialog, changes } = await shaderHarness('global.player.shader=crt-zfast\n', { menuShader: 'sabr' });
  button.click();
  harness.elements.get('es-player-shader-next').click();
  assert.notEqual(emulator.allSettings.shader, 'sabr');
  // The adapter shows only what EmulatorJS has.
  emulator.config.shaders.sabr = 'code';
  harness.elements.get('es-player-shader-undo').click();
  await flushAsync();
  assert.equal(emulator.allSettings.shader, 'sabr');
  assert.equal(dialog.classList.contains('choosing-shader'), false);
  assert.ok(dialog.classList.contains('open'), 'back in the menu');
  assert.deepEqual([changes(), emulator.settings], [[], { shader: 'sabr' }]);
});

test('keeping the shader the game would have anyway removes its own line and EmulatorJS\'s choice', async () => {
  const { harness, emulator, button, changes } = await shaderHarness(
    'global.player.shader=crt-zfast\nnes.player.shader=crt-geom.glslp\nnes["Game.nes"].player.shader=crt-lottes\n', { menuShader: 'crt-easymode.glslp' },
  );
  button.click();
  harness.elements.get('es-player-shader-next').click();
  assert.equal(emulator.allSettings.shader, 'crt-geom.glslp');
  harness.elements.get('es-player-shader-keep').click();
  await flushAsync();
  assert.deepEqual(changes(), [{ level: 'game', key: 'player.shader', value: null, systemId: 'nes', gamePath: 'Game.nes' }]);
  assert.doesNotMatch(harness.settingsServer.text, /Game\.nes/);
  assert.deepEqual(emulator.settings, {}, 'else it would win at the next start');
  assert.ok(emulator.stored > 0);
  assert.equal(button.textContent, 'SHADER: CRT GEOM');
});

test('a shader that could not be saved keeps EmulatorJS\'s own choice, says so, and OK tries again', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { harness, emulator, press, button, changes } = await shaderHarness('global.player.shader=crt-zfast\n', { menuShader: 'crt-lottes' });
  const help = () => harness.elements.get('es-player-dialog-help').textContent;
  harness.settingsServer.failPut = true;
  button.click();
  press('ArrowRight');
  press('Enter');
  await flushAsync();
  assert.deepEqual(emulator.settings, { shader: 'crt-lottes' }, 'still the one of the next start');
  assert.match(help(), /could not be saved/);

  harness.settingsServer.failPut = false;
  press('Enter');
  press('Enter');
  await flushAsync();
  assert.deepEqual(changes().map((change) => change.value), ['crt-yeetron', 'crt-yeetron'], 'the same shader, saved again');
  assert.match(harness.settingsServer.text, /Game\.nes"\]\.player\.shader=crt-yeetron/);
  assert.deepEqual(emulator.settings, {});
  assert.match(help(), /keep one for it/);
});

test('OK and EXIT at once: the choice of EmulatorJS\'s menu is gone although the answer comes later (review, part 7)', async () => {
  const { harness, emulator, press, button } = await shaderHarness('global.player.shader=crt-zfast\n', { menuShader: 'crt-lottes' });
  const { settingsServer } = harness;
  const handle = settingsServer.handle.bind(settingsServer);
  let answer;
  settingsServer.handle = (request) => new Promise((resolve) => { answer = () => resolve(handle(request)); });
  button.click();
  press('ArrowRight');
  press('Enter');
  await flushAsync();
  harness.api.closeInlinePlayer();
  assert.equal(harness.api.playerSession.shaderSave, null, 'nothing holds the closed emulator');
  answer();
  await flushAsync();
  assert.equal(harness.api.playerSession.shaderSave, null);
  assert.match(settingsServer.text, /player\.shader=crt-yeetron/);
  assert.deepEqual(emulator.settings, {}, 'else it would win at the next start');
});

test('after a failed save with the server away, OK sends the same shader again (review, part 7)', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { harness, press, button, changes } = await shaderHarness('global.player.shader=crt-zfast\n');
  const { settingsServer } = harness;
  const { handle } = settingsServer;
  const help = () => harness.elements.get('es-player-dialog-help').textContent;
  settingsServer.handle = () => { throw new TypeError('Failed to fetch'); };
  button.click();
  press('ArrowLeft');
  press('Enter');
  await flushAsync();
  assert.match(help(), /could not be saved/);
  press('Enter');
  press('Enter');
  await flushAsync();
  assert.match(help(), /could not be saved/, 'still away');
  settingsServer.handle = handle;
  press('Enter');
  press('Enter');
  await flushAsync();
  assert.deepEqual(changes().map((change) => change.value), ['crt-yeetron']);
  assert.match(settingsServer.text, /Game\.nes"\]\.player\.shader=crt-yeetron/);
  assert.match(help(), /keep one for it/);
});

test('a shader that could not be saved with the server away is not the launcher\'s either: the next start has the old one (review, part 7)', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { harness, press, button, changes } = await shaderHarness('global.player.shader=crt-zfast\n');
  const { settingsServer } = harness;
  const { handle } = settingsServer;
  settingsServer.handle = () => { throw new TypeError('Failed to fetch'); };
  button.click();
  press('ArrowLeft');
  press('Enter');
  await flushAsync();
  assert.equal(harness.api.effectiveSetting('player.shader', 'nes', '/games/roms/nes/Game.nes'), 'crt-zfast');
  harness.api.closeInlinePlayer();
  settingsServer.handle = handle;
  harness.elements.get('es-play-btn').click();
  assert.match(playerIframe(harness).src, /shader=crt-zfast/);
  attachFakeShaders(harness);
  harness.api.requestPlayerExit();
  button.click();
  press('ArrowLeft');
  press('Enter');
  await flushAsync();
  assert.deepEqual(changes().map((change) => change.value), ['crt-yeetron']);
});

test('A, B and A again kept while the answers are on their way end with A in the file (review, part 7)', async () => {
  const { harness, press, button } = await shaderHarness('global.player.shader=crt-zfast\n');
  const { settingsServer } = harness;
  const handle = settingsServer.handle.bind(settingsServer);
  const waiting = [];
  settingsServer.handle = (request) => (request.method !== 'PUT' ? handle(request) : new Promise((resolve) => {
    waiting.push(() => resolve(handle(request)));
  }));
  const keep = (key) => { press('Enter'); press(key); press('Enter'); };
  button.click();
  press('ArrowLeft');
  press('Enter'); // A: crt-yeetron
  keep('ArrowRight'); // B: crt-zfast, the inherited one
  await flushAsync();
  waiting.shift()(); // A is saved, B on its way
  await flushAsync();
  keep('ArrowLeft'); // A again
  while (waiting.length) {
    waiting.shift()();
    await flushAsync();
  }
  assert.match(settingsServer.text, /Game\.nes"\]\.player\.shader=crt-yeetron/);
});

test('of several shaders kept quickly the last one decides about EmulatorJS\'s own choice (review, part 7)', async (t) => {
  t.mock.method(console, 'error', () => {});
  // answers: whether the first and the second save work.
  const play = async (answers, between = () => {}, beforeSecond = () => {}) => {
    const shown = await shaderHarness('global.player.shader=crt-zfast\n', { menuShader: 'crt-lottes' });
    const { harness, press, button } = shown;
    const { settingsServer } = harness;
    const handle = settingsServer.handle.bind(settingsServer);
    const waiting = [];
    settingsServer.handle = (request) => (request.method !== 'PUT' ? handle(request) : new Promise((resolve) => {
      waiting.push((works) => { settingsServer.failPut = !works; resolve(handle(request)); });
    }));
    button.click();
    press('ArrowRight');
    press('Enter');
    beforeSecond(shown);
    press('Enter');
    press('ArrowRight');
    press('Enter');
    await flushAsync();
    waiting.shift()(answers[0]);
    await flushAsync();
    between(shown);
    waiting.shift()(answers[1]);
    await flushAsync();
    return shown.emulator.settings;
  };
  const leave = ({ harness }) => harness.api.closeInlinePlayer();
  assert.deepEqual(await play([false, true], leave), {}, 'the second one is in the settings');
  assert.deepEqual(await play([false, false]), { shader: 'crt-lottes' }, 'neither is');
  assert.deepEqual(await play([true, false]), {}, 'the first one is');
  const choose = ({ emulator }) => { emulator.settings.shader = 'crt-beam'; };
  assert.deepEqual(await play([true, true], choose), { shader: 'crt-beam' }, 'chosen in its menu since');
  assert.deepEqual(await play([true, false], undefined, choose), { shader: 'crt-beam' }, 'chosen there between the two');
});

test('OK keeps the shader in use when only EmulatorJS\'s menu holds it, and leaves one the settings do not know', async () => {
  const known = await shaderHarness('global.player.shader=crt-zfast\n', { menuShader: 'crt-lottes' });
  known.button.click();
  known.press('Enter');
  await flushAsync();
  assert.deepEqual(known.changes().map((change) => change.value), ['crt-lottes']);
  assert.deepEqual(known.emulator.settings, {});

  const unknown = await shaderHarness('global.player.shader=crt-zfast\n', { menuShader: 'sabr' });
  unknown.button.click();
  unknown.press('Enter');
  await flushAsync();
  assert.deepEqual([unknown.changes(), unknown.emulator.settings], [[], { shader: 'sabr' }]);
});

test('a ROM path the settings file cannot hold keeps EmulatorJS\'s choice and says so', async () => {
  const { harness, emulator, press, button, changes } = await shaderHarness('global.player.shader=crt-zfast\n', { menuShader: 'crt-lottes' });
  harness.api.playerSession.romPath = `/games/roms/nes/${'x'.repeat(1100)}.nes`;
  button.click();
  press('ArrowRight');
  press('Enter');
  await flushAsync();
  assert.deepEqual([changes(), emulator.settings], [[], { shader: 'crt-lottes' }]);
  assert.match(harness.elements.get('es-player-dialog-help').textContent, /could not be saved/);
});

test('a gamepad drives the shader strip: left and right, A keeps, B undoes', async () => {
  let pad = standardPad([]);
  const { harness, emulator, button, dialog, changes } = await shaderHarness(
    'global.player.shader=crt-zfast\n', {}, { navigator: { getGamepads: () => [pad] } },
  );
  let now = 1000;
  const tap = (index) => {
    pad = standardPad([index]);
    harness.api.pollPlayerPad(now += 50);
    pad = standardPad([]);
    harness.api.pollPlayerPad(now += 50);
  };
  tap(12);
  tap(0);
  assert.ok(dialog.classList.contains('choosing-shader'));
  tap(14);
  tap(1);
  assert.equal(emulator.allSettings.shader, 'crt-zfast', 'B');
  assert.ok(dialog.classList.contains('open'));
  tap(0);
  tap(14);
  tap(0);
  await flushAsync();
  assert.equal(button.textContent, 'SHADER: CRT YEETRON');
  assert.deepEqual(changes().map((change) => change.value), ['crt-yeetron']);
});

test('leaving fullscreen on the shader strip undoes, as its Escape does', async () => {
  const { harness, emulator, press, button, dialog } = await shaderHarness('global.player.shader=crt-zfast\n');
  button.click();
  press('ArrowLeft');
  harness.document.fullscreenElement = null;
  for (const listener of harness.documentListeners.fullscreenchange) listener();
  assert.equal(emulator.allSettings.shader, 'crt-zfast');
  assert.ok(dialog.classList.contains('open'));
  press('Escape');
  assert.ok(dialog.classList.contains('open'), 'the same Escape, passed on, does not close the menu');
});

test('the strip skips a shader this EmulatorJS lacks; without its functions the menu has no SHADER', async () => {
  const { harness, press, button, name } = await shaderHarness('global.player.shader=crt-zfast\n', { missing: ['crt-yeetron'] });
  button.click();
  press('ArrowLeft');
  assert.equal(name.textContent, 'CRT LOTTES');
  harness.api.closeInlinePlayer();
  assert.equal(harness.elements.get('es-player-dialog').classList.contains('choosing-shader'), false);

  const other = await inlinePlayerHarness();
  other.elements.get('es-play-btn').click();
  delete attachFakeShaders(other).changeSettingOption;
  other.api.requestPlayerExit();
  assert.equal(other.elements.get('es-player-dialog-shader').hidden, true);
  other.api.movePlayerDialogSelection(-1);
  assert.ok(other.elements.get('es-player-dialog-fullscreen').classList.contains('selected'));
});

// ---------- Phase 5a follow-up: tester feedback ----------

test('informational status messages hide after 5 s unless replaced; actionable ones stay', () => {
  const timers = [];
  const harness = createHarness({ setTimeout: (callback, ms) => { timers.push({ callback, ms }); return timers.length; } });
  const status = harness.elements.get('es-status');

  harness.api.showStatus('NO GAMELIST — USING FILESYSTEM SCAN.', { scope: 'system', transient: true });
  assert.equal(status.hidden, false);
  assert.equal(timers.at(-1).ms, 5000);
  timers.at(-1).callback();
  assert.equal(status.hidden, true);

  harness.api.showStatus('FIRST', { transient: true });
  const first = timers.at(-1);
  harness.api.showStatus('A NEWER PERSISTENT MESSAGE');
  first.callback();
  assert.equal(status.hidden, false, 'a stale timer cannot hide a newer message');

  const count = timers.length;
  harness.api.showStatus('BUSTED — SCAN?', { transient: true, actionLabel: 'SCAN', onAction: () => {} });
  assert.equal(timers.length, count, 'messages with an action never auto-hide');
});

test('a held Escape that opened the pause menu cannot close it through key repeat', async () => {
  const harness = await inlinePlayerHarness();
  harness.elements.get('es-play-btn').click();
  harness.api.requestPlayerExit();
  const dialog = harness.elements.get('es-player-dialog');
  const send = (repeat) => {
    const event = { key: 'Escape', repeat, stopped: false, preventDefault() {}, stopPropagation() { this.stopped = true; } };
    for (const listener of harness.documentListeners.keydown) {
      listener(event);
      if (event.stopped) break;
    }
  };
  send(true);
  send(true);
  assert.ok(dialog.classList.contains('open'), 'repeats are ignored');
  send(false);
  assert.equal(dialog.classList.contains('open'), false, 'a fresh Escape cancels');
});

test('fullscreen takes the whole screen for the player; a page already fullscreen counts', async () => {
  const harness = await inlinePlayerHarness();
  harness.elements.get('es-play-btn').click();
  const player = harness.elements.get('es-player');
  let requests = 0;
  player.requestFullscreen = () => { requests++; harness.document.fullscreenElement = player; return Promise.resolve(); };
  harness.document.exitFullscreen = () => { harness.document.fullscreenElement = null; return Promise.resolve(); };

  harness.api.togglePlayerFullscreen();
  assert.equal(requests, 1);
  assert.equal(harness.document.fullscreenElement, player);
  harness.api.togglePlayerFullscreen();
  assert.equal(harness.document.fullscreenElement, null);

  harness.document.fullscreenElement = { id: 'html' }; // the start screen's GO FULLSCREEN
  harness.api.togglePlayerFullscreen();
  assert.equal(requests, 1, 'already fullscreen: it is left, not requested again');
  assert.equal(harness.document.fullscreenElement, null);

  player.requestFullscreen = () => Promise.reject(new Error('not allowed')); // a gamepad press
  harness.api.togglePlayerFullscreen();
  await flushAsync();
  assert.equal(harness.api.isInlinePlayerActive(), true, 'refused: the player stays, filling the window');
  harness.api.closeInlinePlayer();
});

test('a preview forced muted turns its sound on at the next click or key press', async () => {
  const selected = game('Game', { romPath: '/games/roms/nes/Game.nes', video: '/games/Game.mp4' });
  const harness = createHarness({ settingsText: 'global.preview.audio=true\n' });
  await harness.api.loadSettings();
  harness.api.state.systems = [{ id: 'nes', hasGamelist: true, hasGames: true }];
  harness.api.state.cache.nes = { games: [selected], source: 'gamelist', error: null };
  harness.video.queuePlay(Promise.reject(new Error('NotAllowedError')));
  harness.api.renderSystem(0);
  for (const listener of harness.windowListeners['lobby:entered'] || []) listener();
  await flushAsync();

  const hint = harness.elements.get('es-sound-hint');
  assert.equal(harness.video.muted, true, 'the muted retry is playing');
  assert.ok(hint.classList.contains('visible'));
  harness.api.unlockPreviewSound();
  assert.equal(harness.video.muted, false);
  assert.equal(hint.classList.contains('visible'), false);
});

test('the pause menu always opens; a leftover player.confirmExit line is ignored without an issue', async () => {
  const harness = await inlinePlayerHarness({ settingsText: 'global.player.confirmExit=false\n' });
  assert.deepEqual(harness.api.state.settings.issues, [], 'no issue for a retired setting');
  assert.equal(SettingsSchema.getDefinition('player.confirmExit'), null);
  harness.elements.get('es-play-btn').click();
  harness.api.requestPlayerExit();
  assert.ok(harness.elements.get('es-player-dialog').classList.contains('open'));
  assert.equal(harness.api.isInlinePlayerActive(), true);
});

test('keyboard shortcuts reach paging, SETTINGS, HEALTH, Favorite and Surprise without a mouse', async () => {
  const harness = await inlinePlayerHarness();
  const key = (keyName, extra = {}) => {
    let prevented = false;
    harness.api.handleLauncherKeydown({ key: keyName, preventDefault() { prevented = true; }, ...extra });
    return prevented;
  };

  const selected = harness.api.state.activeGame;
  assert.equal(key('ArrowRight'), false);
  assert.equal(harness.api.state.activeGame, selected, 'one game: paging stays on it');
  assert.equal(key('PageDown'), true, 'PgDn changes the system (one system: it stays)');
  assert.equal(key('.'), true, '. too');

  key('M');
  assert.equal(harness.api.isScreenOpen('settings'), true);
  assert.equal(key('Tab'), true, 'Tab changes the level inside SETTINGS');
  assert.equal(key('f'), false, 'launcher letters do nothing inside SETTINGS');
  assert.deepEqual(harness.favoriteCalls, []);
  key('m');
  assert.equal(harness.api.isScreenOpen(), false, 'M closes SETTINGS again');
  key('h');
  await flushAsync();
  assert.equal(harness.api.currentSettingsSection()?.id, 'library-health');
  key('Escape');
  await flushAsync();
  assert.equal(harness.api.isScreenOpen(), false);

  key('f');
  assert.deepEqual(harness.favoriteCalls.map((call) => call.favorite), [true]);
  assert.equal(key('r', { metaKey: true }), false, 'Cmd+R stays a browser shortcut');
  assert.equal(key('f', { ctrlKey: true }), false);
  assert.equal(harness.favoriteCalls.length, 1);

  harness.document.activeElement = harness.elements.get('es-search-input');
  assert.equal(key('m'), false, 'letters type into search');
  assert.equal(harness.api.isScreenOpen(), false);
});

test('the help bar\'s actions are buttons for the mouse; direction hints are not', async () => {
  const harness = await inlinePlayerHarness({ helpBar: true, saveStates: { [`nes|${SAVED_ROM}`]: [...SAVED_STATES] } });
  await flushAsync();
  const bar = harness.elements.get('help-bar');
  const item = (label) => findNodes(bar, hasClass('help-bar-item')).find((node) => collectElementText(node).endsWith(label));
  harness.api.renderHelpBar();
  assert.equal(item('GAME').tagName, 'SPAN', 'a direction hint');
  assert.equal(item('SETTINGS').tagName, 'BUTTON');
  assert.equal(item('SETTINGS').tabIndex, -1, 'takes no keyboard focus');
  assert.ok(item('CONTINUE'), 'CONTINUE shows for a game with saves');

  item('SETTINGS').click();
  await flushAsync();
  assert.equal(harness.api.isScreenOpen('settings'), true);
  harness.api.renderHelpBar();
  item('SECTION').click();
  assert.equal(harness.api.currentSettingsSection().id, 'player');
  item('BACK').click();
  assert.equal(harness.api.isScreenOpen(), false);

  harness.api.renderHelpBar();
  item('GAME MENU').click();
  await flushAsync();
  assert.equal(harness.api.isScreenOpen('game-menu'), true);
  harness.api.renderHelpBar();
  item('FAVORITE').click();
  assert.deepEqual(harness.favoriteCalls.map((call) => call.favorite), [true]);
  item('CLOSE').click();
  assert.equal(harness.api.isScreenOpen(), false);

  harness.api.renderHelpBar();
  item('SAVES').click();
  await flushAsync();
  assert.equal(harness.api.isScreenOpen('save-picker'), true);
  harness.api.renderHelpBar();
  item('START FROM SAVE').click();
  assert.equal(new URLSearchParams(playerIframe(harness).src.split('?')[1]).get('state'), 'autosave');
});

// ---------- code review part 4: the launcher ----------

test('ui.helpBar=false: the bar comes while the mouse moves, so a mouse alone still reaches everything (code review part 4)', async () => {
  const harness = await inlinePlayerHarness({ helpBar: true, settingsText: 'global.ui.helpBar=false\n' });
  const { api } = harness;
  const bar = harness.elements.get('help-bar');
  // Only what the mouse can see: the items of the page shown.
  const item = (label) => findNodes(bar, hasClass('help-bar-page')).filter((page) => !page.hidden)
    .flatMap((page) => findNodes(page, hasClass('help-bar-item'))).find((node) => collectElementText(node).endsWith(label));
  const at = Date.now();
  const move = (x, y = 5) => harness.documentListeners.mousemove.forEach((listener) => listener({ screenX: x, screenY: y }));
  api.renderHelpBar({ now: at });
  assert.equal(bar.hidden, true);
  move(10);
  move(10); // the page moved under a resting mouse
  api.renderHelpBar({ now: at + 10 });
  assert.equal(bar.hidden, true, 'only a mouse that moves');

  move(11);
  api.renderHelpBar({ now: at + 20 });
  assert.equal(bar.hidden, false);
  assert.equal(harness.document.body.classList.contains('has-help-bar'), false, 'the page keeps its layout');
  findNodes(bar, hasClass('help-bar-pager'))[0].click();
  assert.equal(api.helpBar.page, 1);
  assert.equal(item('GAME MENU'), undefined, 'page 2 only');
  assert.ok(item('LIST') && item('STATISTICS'), 'a click on the page number reaches them');
  api.renderHelpBar({ now: at + 60000 });
  assert.equal(bar.hidden, true, 'gone when the mouse rests');

  move(12);
  api.renderHelpBar({ now: at + 30 });
  item('SETTINGS').click();
  await flushAsync();
  assert.equal(api.isScreenOpen('settings'), true);
  api.renderHelpBar({ now: at + 40 });
  item('BACK').click();
  assert.equal(api.isScreenOpen(), false);
  api.renderHelpBar({ now: at + 41 });
  item('GAME MENU').click();
  await flushAsync();
  assert.equal(api.isScreenOpen('game-menu'), true);
  api.renderHelpBar({ now: at + 42 });
  item('CLOSE').click();
  assert.equal(api.isScreenOpen(), false);

  move(13);
  pressKey(harness, 'ArrowDown');
  api.renderHelpBar({ now: at + 50 });
  assert.equal(bar.hidden, true, 'a key takes it away');
  harness.elements.get('es-play-btn').click();
  move(14);
  api.renderHelpBar({ now: at + 60 });
  assert.equal(bar.hidden, true, 'the game has its own buttons');
});

test('the start screen\'s strip names the program and its version, and only there', async () => {
  const harness = createHarness({ overlay: 'splash-screen', helpBar: true });
  const { api } = harness;
  const bar = harness.elements.get('help-bar');
  const ends = () => ['help-bar-name', 'help-bar-version'].map((name) => findNodes(bar, hasClass(name))[0]?.textContent);
  assert.deepEqual(ends(), ['LOBBY240P', ''], 'no version before the server has said it');
  await flushAsync();
  assert.equal(harness.aboutServer.reads, 1);
  api.renderHelpBar();
  assert.deepEqual(ends(), ['LOBBY240P', harness.aboutServer.info.version]);
  assert.equal(findNodes(bar, hasClass('help-bar-item')).length, 1, 'ENTER BEGIN stays');

  harness.elements.set('fullscreen-prompt', new FakeElement('fullscreen-prompt'));
  api.renderHelpBar();
  assert.equal(api.helpBarContext(), 'prompt');
  assert.deepEqual(ends(), ['LOBBY240P', harness.aboutServer.info.version], 'the same under the question');

  harness.elements.delete('fullscreen-prompt');
  harness.elements.delete('splash-screen');
  api.renderHelpBar();
  assert.deepEqual(ends(), [undefined, undefined]);
});

test('a page of the help bar keeps clear of the page number beside it (code review part 4)', async () => {
  const harness = await inlinePlayerHarness({ helpBar: true });
  const { api } = harness;
  const bar = harness.elements.get('help-bar');
  // A layout: every item 100 px, the number 20 px a character, 10 px from the right.
  const create = harness.document.createElement;
  harness.document.createElement = (tag) => {
    const node = create.call(harness.document, tag);
    node.getBoundingClientRect = () => {
      const width = node.className === 'help-bar-pager' ? (node.textContent ? 20 * node.textContent.length : 0) : 100;
      return { width, left: bar.clientWidth - 10 - width, right: bar.clientWidth - 10 };
    };
    return node;
  };
  bar.getBoundingClientRect = () => ({ width: bar.clientWidth, left: 0, right: bar.clientWidth });
  const pages = () => findNodes(bar, hasClass('help-bar-page')).map((page) => page.children.length);
  await openSettings(harness); // five items: 500 px and four 24 px gaps
  const draw = (width) => { bar.clientWidth = width; api.helpBar.width = width; api.renderHelpBar(); return pages(); };
  assert.deepEqual(Array.from(draw(676)), [5], 'fits alone: no number, no second page');
  assert.equal(findNodes(bar, hasClass('help-bar-pager'))[0].textContent, '');
  const split = Array.from(draw(600));
  assert.equal(split.length, 2);
  const widest = split[0] * 100 + (split[0] - 1) * 24;
  assert.ok(300 + widest / 2 <= 600 - 10 - 60, `the first page (${widest} px) ends before the number`);
});

test('a held Delete or Enter never answers "press again" (code review part 4)', async () => {
  const harness = await inlinePlayerHarness({ saveStates: { [`nes|${SAVED_ROM}`]: [...SAVED_STATES] } });
  await flushAsync();
  harness.api.toggleSavePicker();
  await flushAsync();
  pressKey(harness, 'Delete');
  for (let index = 0; index < 5; index++) assert.equal(pressKey(harness, 'Delete', { repeat: true }), true);
  await flushAsync();
  assert.equal(harness.api.state.saves.states.length, 2, 'both saves are there');
  pressKey(harness, 'Delete');
  await flushAsync();
  assert.equal(harness.api.state.saves.states.length, 1, 'a second press deletes');
  pressKey(harness, 'l', { repeat: true });
  assert.equal(harness.api.isScreenOpen('save-picker'), true);
  pressKey(harness, 'Escape');

  const { harness: settings } = await settingsHarness({ settingsText: 'global.player.shader=crt-geom.glslp\n' });
  await openSettings(settings, 'reset');
  pressKey(settings, 'Enter');
  for (let index = 0; index < 5; index++) pressKey(settings, 'Enter', { repeat: true });
  await settings.api.state.settingsSaveChain;
  assert.deepEqual(settings.settingsServer.resets, []);
  assert.deepEqual(screenRowTexts(settings), ['RESET ALL SETTINGS PRESS AGAIN']);
});

test('a held key still moves in a screen, and repeats letters and Delete on the keyboard for typing (code review part 4)', async () => {
  const { harness } = await settingsHarness();
  await openSettings(harness, 'interface');
  pressKey(harness, 'ArrowDown');
  pressKey(harness, 'ArrowDown', { repeat: true });
  assert.equal(harness.api.state.settingsScreen.row, 2);
  pressKey(harness, 'Escape');
  harness.api.openSearchKeyboard();
  for (const repeat of [false, true, true]) pressKey(harness, 'a', { repeat });
  assert.equal(harness.elements.get('es-search-input').value.toLowerCase(), 'aaa');
  for (const repeat of [false, true]) pressKey(harness, 'Backspace', { repeat });
  assert.equal(harness.elements.get('es-search-input').value.toLowerCase(), 'a');
});

test('FAVORITES ONLY reads the library state once, not once per game (code review part 4)', async () => {
  const games = Array.from({ length: 200 }, (_, index) => game(`Game ${index}`, { romPath: `/games/roms/A/${index}.zip` }));
  const harness = await collectionHarness({ games: { A: games, B: [] }, realLibraryState: true });
  await openCard(harness, 'A');
  const library = harness.api.LobbyLibraryState;
  library.setFavorite('A', '/games/roms/A/7.zip', true);
  harness.api.setListFilter('favorites', true);
  let reads = 0;
  const saved = JSON.stringify(library.load());
  library.setStorage({ getItem: () => { reads++; return saved; }, setItem() {} });
  const listed = harness.api.listedGames();
  library.setStorage(undefined);
  assert.deepEqual(Array.from(listed, (entry) => entry.name), ['Game 7']);
  assert.ok(reads <= 2, `${reads} reads for 200 games`);
});

test('a direction held on the gamepad jumps in a long list as on the keyboard (code review part 4)', () => {
  const harness = createHarness({ gamepad: true });
  installSystemState(harness, Array.from({ length: 300 }, (_, index) => game(`${'ABCDEFGHIJ'[Math.floor(index / 30)]} ${index}`, { romPath: `/g/${index}` })));
  harness.api.state.activeGame = harness.api.state.filteredGames[0];
  harness.gamepadActions.onDown({ repeat: false });
  harness.api.heldMove.since -= 5000; // held for five seconds
  harness.gamepadActions.onDown({ repeat: true });
  assert.ok(harness.api.heldMove.lastJump > 0);
});

test('beside a popup game the launcher shows pictures, no preview video (code review part 4)', async () => {
  const a = game('A', { video: '/video/A.mp4', image: '/image/A.png' });
  const b = game('B', { video: '/video/B.mp4', image: '/image/B.png' });
  const harness = createHarness();
  installSystemState(harness, [a, b]);
  harness.api.selectGame(a, 1);
  assert.equal(harness.video.src, '/video/A.mp4');
  harness.api.launchGame(a, { label: 'S', core: 'S', bios: null }, 1);
  harness.api.selectGame(b, 1);
  assert.equal(harness.video.src, '');
  harness.images.at(-1).load();
  assert.match(harness.api.el.gameMedia.style.backgroundImage, /\/image\/B\.png/);
  assert.ok(harness.api.el.gameMedia.classList.contains('has-image'));
  harness.popup.closed = true;
  harness.intervals.at(-1).callback();
  harness.intervals.at(-1).callback();
  assert.equal(harness.video.src, '/video/B.mp4', 'back when the popup closes');
});

test('OFFLINE AND VERIFIED counts neither source ONLINE nor a version without a manifest (code review part 4)', async () => {
  const online = await runtimeHarness({ settingsText: 'global.emulatorjs.source=online\n', info: runtimeInfo({ installed: [INSTALLED_423_NES] }) });
  await openSettings(online, 'emulatorjs');
  assert.equal(screenRowTexts(online)[0], 'OFFLINE AND VERIFIED 0 OF 1 SYSTEM');
  selectScreenRow(online, /^OFFLINE AND VERIFIED/);
  assert.match(screenDetailText(online), /source is ONLINE: every game loads EmulatorJS from the internet/);

  // As the server lists it: no manifest, so no core table either.
  const unlisted = { version: '4.3.0-pre', label: 'unverified', bytes: 1, sharedComplete: true, cores: ['fceumm'], issues: [] };
  const harness = await runtimeHarness({ settingsText: 'global.emulatorjs.version=4.3.0-pre\n', info: runtimeInfo({ installed: [unlisted] }) });
  assert.equal(harness.elements.get('es-play-btn').disabled, false);
  await openSettings(harness, 'emulatorjs');
  const rows = screenRowTexts(harness);
  assert.equal(rows[0], 'OFFLINE AND VERIFIED 0 OF 1 SYSTEM');
  assert.ok(rows.includes('INSTALL 4.3.0-pre UNVERIFIED'), rows.join(' | '));
  selectScreenRow(harness, /^OFFLINE AND VERIFIED/);
  const detail = screenDetailText(harness);
  assert.match(detail, /1 starts from this computer too, but from an EmulatorJS version Lobby240p has no file list for/);
  assert.doesNotMatch(detail, /from the internet|how to install/);
  pressKey(harness, 'Enter');
  assert.match(harness.elements.get('es-status-text').textContent, /1 SYSTEM STARTS FROM AN EMULATORJS VERSION LOBBY240P HAS NO FILE LIST FOR/);
  await openSettings(harness, 'library-health');
  assert.match(screenText(harness), /OFFLINE READY: 0 OF 1 SYSTEMS/);
  assert.match(screenText(harness), /EMULATORJS 4\.3\.0-pre HAS NO FILE LIST, NOT VERIFIED/);
});

test('with the source OFFLINE and nothing installed, no text promises the CDN (code review part 4)', async () => {
  for (const source of ['offline', 'auto']) {
    const harness = await runtimeHarness({ settingsText: `global.emulatorjs.source=${source}\n` });
    const offline = source === 'offline';
    assert.equal(harness.elements.get('es-play-btn').disabled, offline);
    await openSettings(harness, 'emulatorjs');
    selectScreenRow(harness, /^OFFLINE AND VERIFIED/);
    assert.match(screenDetailText(harness), offline
      ? /1 does not start until its EmulatorJS files are installed: EmulatorJS source is OFFLINE/
      : /1 loads EmulatorJS from the internet/);
    if (offline) assert.doesNotMatch(screenDetailText(harness), /from the internet/);
    await openSettings(harness, 'library-health');
    assert.match(screenText(harness), offline
      ? /NO RUNTIME INSTALLED — WITH SOURCE OFFLINE NO GAME STARTS/
      : /NO RUNTIME INSTALLED — GAMES LOAD FROM THE CDN/);
  }
});

// The harness runs in another realm: plain arrays for deepEqual.
const pageLabels = (page) => Array.from(page, (entry) => (typeof entry === 'string' ? entry : entry[1]));

test('the main screen\'s help bar pages follow the selected game', () => {
  const { api } = createHarness();
  const pages = (...args) => Array.from(api.helpBarLauncherPages(...args), pageLabels);
  assert.deepEqual(pages('launcher', 'keyboard', 'saves', false), [
    ['SYSTEM', 'ALL SYSTEMS', 'SEARCH', 'GAME MENU', '|', 'PLAY', 'CONTINUE', 'SAVES'],
    ['SETTINGS', 'FAVORITE', 'SURPRISE', 'LIST', 'STATISTICS', 'GAME', 'PAGE'],
  ]);
  assert.deepEqual(pages('launcher', 'keyboard', 'plain', false)[0], ['SYSTEM', 'ALL SYSTEMS', 'SEARCH', 'GAME MENU', '|', 'PLAY', 'FAVORITE', 'SETTINGS']);
  assert.deepEqual(pages('launcher', 'keyboard', 'favorite', true), [
    ['SYSTEM', 'ALL SYSTEMS', 'SEARCH', 'GAME MENU', '|', 'PLAY', 'SETTINGS'],
    ['UNFAVORITE', 'SURPRISE', 'LIST', 'STATISTICS', 'GAME', 'PAGE'],
  ]);
  assert.deepEqual(pages('launcher', 'keyboard', 'saves', true)[1].slice(0, 2), ['SETTINGS', 'UNFAVORITE'], 'a favourite with saves');
  assert.deepEqual(pages('launcher', 'keyboard', 'unplayable', false)[0], ['SYSTEM', 'ALL SYSTEMS', 'SEARCH', 'GAME MENU', '|', 'SETTINGS', 'LIBRARY HEALTH']);
  assert.deepEqual(pages('launcher', 'keyboard', 'none', false)[0], ['SYSTEM', 'ALL SYSTEMS', 'SEARCH', 'GAME MENU', '|', 'SETTINGS']);
  // The gamepad has no LIST, STATISTICS or LIBRARY HEALTH key; a grid has one direction hint.
  assert.deepEqual(pages('grid', 'gamepad', 'unplayable', false), [
    ['SYSTEM', 'ALL SYSTEMS', 'SEARCH', 'GAME MENU', '|', 'SETTINGS'],
    ['FAVORITE', 'SURPRISE', 'GAME'],
  ]);
  const keys = Array.from(api.helpBarLauncherPages('grid', 'gamepad', 'saves', false).flat().filter((entry) => typeof entry !== 'string'), ([key]) => key);
  assert.deepEqual(keys, ['L1/R1', 'B', 'R2', 'SELECT', 'A', 'L2', 'HOLD L2', 'START', 'Y', 'X', 'D-PAD']);
  assert.equal(api.helpBarLauncherPages('launcher', 'keyboard', 'plain', false)[0][0][0], 'PGUP/PGDN', ', and . are left to the docs');
});

test('the help bar and SETTINGS name the paging keys a Mac has (1.1)', async () => {
  for (const [platform, keys] of [['MacIntel', 'FN ↑↓'], ['Win32', 'PGUP/PGDN']]) {
    const harness = await inlinePlayerHarness({ helpBar: true, navigator: { platform } });
    const shown = () => findNodes(harness.elements.get('help-bar'), (node) => node.tagName === 'B').map((node) => node.textContent);
    harness.api.renderHelpBar();
    assert.equal(shown()[0], keys, `${platform}: one label`);
    harness.api.openSettingsScreen();
    assert.ok(screenDetailText(harness).includes(`${keys} SECTION`));
  }
});

test('the help bar draws its pages, turns them on time, holds under the pointer and waits for the selection to rest', async () => {
  const harness = await inlinePlayerHarness({ helpBar: true, saveStates: { [`nes|${SAVED_ROM}`]: [...SAVED_STATES] } });
  await flushAsync();
  const { api } = harness;
  const bar = harness.elements.get('help-bar');
  const pages = () => findNodes(bar, hasClass('help-bar-page'));
  const pager = () => findNodes(bar, hasClass('help-bar-pager'))[0];
  const shown = () => pages().findIndex((page) => !page.hidden);
  assert.equal(api.helpBarGameState(), 'saves');
  api.renderHelpBar({ now: 0 });
  assert.equal(pages().length, 2);
  assert.equal(shown(), 0);
  assert.equal(pager().textContent, '1/2');
  assert.equal(findNodes(pages()[0], hasClass('help-bar-divider')).length, 1);
  assert.match(collectElementText(pages()[0]), /CONTINUE/);

  api.turnHelpBarPage(7999);
  assert.equal(shown(), 0, 'page 1 stays 8 s');
  api.turnHelpBarPage(8000);
  assert.ok(pages()[0].classList.contains('fading'));
  api.turnHelpBarPage(8250);
  assert.equal(shown(), 1);
  assert.equal(pager().textContent, '2/2');
  api.helpBar.hovered = true;
  api.turnHelpBarPage(20000);
  assert.equal(shown(), 1, 'the pointer holds the page');
  api.helpBar.hovered = false;
  api.turnHelpBarPage(23999);
  assert.equal(shown(), 1, 'page 2 stays 4 s after the pointer left');
  api.turnHelpBarPage(24000);
  api.turnHelpBarPage(24250);
  assert.equal(shown(), 0);

  // A new game on the same screen: drawn after 0.3 s of rest, on the page shown.
  api.turnHelpBarPage(32250);
  api.turnHelpBarPage(32500);
  assert.equal(shown(), 1);
  harness.elements.get('es-favorite-btn').setAttribute('aria-pressed', 'true');
  api.renderHelpBar({ settle: true, now: 40000 });
  api.renderHelpBar({ settle: true, now: 40200 });
  assert.doesNotMatch(collectElementText(bar), /UNFAVORITE/, 'not yet');
  api.renderHelpBar({ settle: true, now: 40300 });
  assert.match(collectElementText(bar), /UNFAVORITE/);
  assert.equal(shown(), 1, 'a new game keeps the page');

  // A new screen starts on page 1 at once.
  api.noteInputDevice('gamepad');
  api.renderHelpBar({ settle: true, now: 40400 });
  assert.equal(shown(), 0);
  assert.match(collectElementText(pages()[0]), /L1\/R1/);
});

test('a page too wide for the window gives its last items to the next one, but BACK stays', () => {
  const { api } = createHarness();
  assert.deepEqual([...api.helpBarOverflow([100, 100, 100], 300)], []);
  assert.deepEqual([...api.helpBarOverflow([100, 100, 100, 100], 250)], [2, 3]);
  assert.deepEqual([...api.helpBarOverflow([100, 100, 100, 100], 250, (index) => index === 3)], [1, 2], 'the last item is BACK');
  assert.deepEqual([...api.helpBarOverflow([500, 100], 50)], [1], 'the first item always stays');
});

test('the help bar is 16 px, centred, and the launcher leaves 40 px for it', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'system', 'css', 'es.css'), 'utf8');
  assert.match(css, /\.es-body\.has-help-bar\{ --help-bar-height: 40px; \}/);
  assert.match(css, /\.help-bar\{[^}]*height: 40px;[^}]*justify-content: safe center;[^}]*font-size: 16px;/);
  assert.match(css, /\.help-bar-page\[hidden\]\{ display: none; \}/);
});

test('R2 opens the on-screen keyboard: the gamepad, the keyboard and the mouse search with it', async () => {
  const harness = createHarness({ gamepad: true, playerMode: 'inline' });
  harness.api.state.systems = [{ id: 'nes', hasGamelist: true, hasGames: true }];
  harness.api.state.cache.nes = {
    games: [game('Castlevania', { romPath: '/games/roms/nes/C.nes' }), game('Metroid', { romPath: '/games/roms/nes/M.nes' })],
    source: 'gamelist',
    error: null,
  };
  harness.api.renderSystem(0);
  await flushAsync();
  const pad = harness.gamepadActions;
  const search = harness.elements.get('es-search-input');
  const listed = () => harness.api.state.filteredGames.map((entry) => entry.name);

  pad.onSearch(); // R2
  assert.equal(harness.api.isScreenOpen('search-keyboard'), true);
  assert.equal(harness.api.helpBarContext(), 'search-keyboard');
  assert.ok(harness.elements.get('app-view').classList.contains('has-screen-live'), 'the results stay lit');
  pad.onRight();
  pad.onRight(); // C
  pad.onPrimary();
  assert.equal(search.value, 'c');
  assert.deepEqual(listed(), ['Castlevania']);
  assert.match(screenText(harness), /SEARCH C_ 1 game/);
  pad.onSurprise(); // X deletes
  assert.equal(search.value, '');
  assert.deepEqual(listed(), ['Castlevania', 'Metroid']);

  // Down from the 13-key rows lands on the four wide keys, keeping the column.
  pad.onDown();
  pad.onDown();
  pad.onDown();
  assert.equal(findNodes(harness.elements.get('es-screen'), hasClass('active'))[0].dataset.key, 'SPACE');

  pressKey(harness, '.');
  assert.equal(search.value, '.', 'a character here, not the next section');
  pressKey(harness, 'Backspace');
  pressKey(harness, 'm'); // a physical keyboard types too
  pressKey(harness, 'e');
  assert.equal(search.value, 'me');
  assert.deepEqual(listed(), ['Metroid']);
  findNodes(harness.elements.get('es-screen'), (node) => node.dataset?.key === 'DONE')[0].click();
  assert.equal(harness.api.isScreenOpen(), false);
  assert.equal(search.value, 'me', 'the search stays');
  assert.equal(harness.api.state.activeGame.name, 'Metroid');
});

test('the help bar context follows the screen', async () => {
  const harness = await inlinePlayerHarness();
  assert.equal(harness.api.helpBarContext(), 'launcher');
  harness.api.openSettingsScreen();
  assert.equal(harness.api.helpBarContext(), 'settings');
  harness.api.selectSettingsSection('library-health');
  assert.equal(harness.api.helpBarContext(), 'health');
  harness.api.closeScreen();
  await flushAsync();
  assert.equal(harness.api.helpBarContext(), 'launcher');

  harness.elements.get('es-play-btn').click();
  assert.equal(harness.api.helpBarContext(), 'player');
  harness.api.requestPlayerExit();
  assert.equal(harness.api.helpBarContext(), 'pause');
  harness.elements.get('es-player-dialog-resume').click();
  const player = harness.elements.get('es-player');
  player.requestFullscreen = () => { harness.document.fullscreenElement = player; return Promise.resolve(); };
  harness.api.togglePlayerFullscreen();
  assert.equal(harness.api.helpBarContext(), null, 'hidden while the game is fullscreen');
});

// ---------- Phase 5b: save on exit ----------

function attachFakeSaves(harness, { fail = false } = {}) {
  const calls = [];
  const emulator = {
    pause: () => calls.push('pause'),
    play: () => calls.push('play'),
    gameManager: { getState: () => new Uint8Array([1]), loadState: () => {} },
  };
  let release;
  const pending = new Promise((resolve) => { release = resolve; });
  playerIframe(harness).contentWindow = {
    LobbyPlayerSaves: {
      adapter: EmulatorAdapter.create(() => emulator),
      saveState: async (kind, state, onTaken) => {
        calls.push(`save:${kind}`);
        onTaken();
        calls.push('to disk');
        await pending;
        if (fail) throw new Error('disk full');
      },
    },
  };
  return { calls, release };
}

test('SAVE & EXIT saves a manual state, shows SAVING… and then closes the player', async () => {
  const harness = await inlinePlayerHarness();
  harness.elements.get('es-play-btn').click();
  const saves = attachFakeSaves(harness);
  harness.api.requestPlayerExit();
  const save = harness.elements.get('es-player-dialog-save');
  assert.equal(save.hidden, false, 'offered when the adapter can read states');
  assert.ok(harness.elements.get('es-player-dialog-resume').classList.contains('selected'), 'RESUME stays first');
  harness.api.movePlayerDialogSelection(1);
  assert.ok(save.classList.contains('selected'), 'SAVE & EXIT comes next');
  assert.match(harness.elements.get('es-player-dialog-help').textContent, /a save state/);
  assert.ok(saves.calls.includes('pause'), 'the game stands still behind the menu');

  save.click();
  assert.equal(harness.elements.get('es-player-dialog-title').textContent, 'SAVING…');
  assert.equal(harness.elements.get('es-player-dialog-exit').hidden, true);
  harness.api.requestPlayerExit();
  harness.elements.get('es-player-dialog-resume').click();
  assert.equal(harness.api.isInlinePlayerActive(), true, 'nothing interrupts a save');
  assert.deepEqual(saves.calls, ['pause', 'play', 'save:manual', 'pause', 'to disk'], 'the game runs until its state is taken');
  saves.release();
  await flushAsync();
  assert.equal(harness.api.isInlinePlayerActive(), false);
});

test('without the adapter the pause menu has no SAVE & EXIT', async () => {
  const harness = await inlinePlayerHarness();
  harness.elements.get('es-play-btn').click();
  harness.api.requestPlayerExit();
  assert.equal(harness.elements.get('es-player-dialog-save').hidden, true);
  harness.api.movePlayerDialogSelection(1);
  assert.ok(harness.elements.get('es-player-dialog-exit').classList.contains('selected'), 'RESUME, then EXIT');
  harness.elements.get('es-player-dialog-resume').click();
});

test('player.autosaveOnExit saves the autosave slot on EXIT, and the menu has no SAVE & EXIT', async () => {
  let harness = await inlinePlayerHarness({ settingsText: 'global.player.autosaveOnExit=true\n' });
  harness.elements.get('es-play-btn').click();
  let saves = attachFakeSaves(harness);
  harness.api.requestPlayerExit();
  assert.equal(harness.elements.get('es-player-dialog-save').hidden, true, 'EXIT saves already');
  harness.api.movePlayerDialogSelection(1);
  assert.equal(harness.elements.get('es-player-dialog-help').textContent, 'Return to the library. The autosave is updated first.');
  harness.elements.get('es-player-dialog-exit').click();
  saves.release();
  await flushAsync();
  assert.ok(saves.calls.includes('save:autosave'));
  assert.equal(harness.api.isInlinePlayerActive(), false);
});

test('EXIT and SAVE & EXIT store the game\'s own saves before the player goes (1.0.1)', async () => {
  for (const button of ['exit', 'save']) {
    const harness = await inlinePlayerHarness();
    harness.elements.get('es-play-btn').click();
    const calls = [];
    let stored;
    playerIframe(harness).contentWindow = {
      LobbyPlayerSaves: {
        adapter: {
          capabilities: () => ({ state: button === 'save', pause: true }),
          pause() {},
          resume() {},
        },
        leaveGame() {
          calls.push('store');
          return new Promise((resolve) => { stored = resolve; });
        },
        saveState: async (kind) => { calls.push(`save:${kind}`); },
      },
    };
    harness.api.requestPlayerExit();
    harness.elements.get(`es-player-dialog-${button}`).click();
    await flushAsync();
    assert.deepEqual(calls, button === 'save' ? ['save:manual', 'store'] : ['store'], 'also for a core without save states');
    assert.equal(harness.api.isInlinePlayerActive(), true, 'the frame stays until the browser has stored them');
    assert.equal(harness.elements.get('es-player-dialog-title').textContent, 'SAVING…');
    harness.elements.get('es-player-dialog-exit').click();
    assert.equal(calls.filter((call) => call === 'store').length, 1, 'a second press changes nothing');
    assert.equal(harness.api.helpBarContext(), 'pause-saving', 'no key is named that does nothing');
    stored(true);
    await flushAsync();
    assert.equal(harness.api.isInlinePlayerActive(), false);
  }
});

test('a save or score of the game that could not be stored is said in the launcher (review, part 6)', async (t) => {
  t.mock.method(console, 'error', () => {});
  const harness = await inlinePlayerHarness();
  harness.elements.get('es-play-btn').click();
  let stores = 0;
  let closed = false;
  let works = false;
  const calls = [];
  const saves = { LobbyPlayerSaves: {
    adapter: { capabilities: () => ({ state: true, pause: true }), pause() { calls.push('pause'); }, resume() { calls.push('play'); }, isGameClosed: () => closed },
    saveState: async (kind) => { calls.push(kind); },
    leaveGame: async () => { stores += 1; calls.push('store'); return works; },
    unstoredText: () => 'THE SAVE OF ANOTHER GAME (ZELDA)',
  } };
  const shown = (name) => !harness.elements.get(`es-player-dialog-${name}`).hidden;
  const press = async (name) => { harness.elements.get(`es-player-dialog-${name}`).click(); await flushAsync(); };
  playerIframe(harness).contentWindow = saves;

  // The page may hold the only copy of the save: it stays, and asks.
  harness.api.requestPlayerExit();
  await press('save');
  assert.deepEqual([harness.api.isInlinePlayerActive(), stores, calls], [true, 1, ['pause', 'play', 'manual', 'pause', 'store']], 'it runs for the state alone');
  assert.match(harness.elements.get('es-player-dialog-text').textContent, /^THE SAVE OF ANOTHER GAME \(ZELDA\) MAY NOT BE STORED\. EXIT\?$/);
  assert.deepEqual(['exit', 'resume', 'save', 'fullscreen'].map(shown), [true, true, false, false]);
  await press('resume');
  assert.equal(calls.at(-1), 'play');

  // Asked again at the next exit; EXIT there tries again and then leaves.
  harness.api.requestPlayerExit();
  await press('exit');
  assert.deepEqual([harness.api.isInlinePlayerActive(), stores], [true, 2]);
  await press('exit');
  assert.deepEqual([harness.api.isInlinePlayerActive(), stores], [false, 3]);
  assert.equal(calls.filter((call) => call === 'manual').length, 1, 'no second state');
  assert.match(harness.elements.get('es-status-text').textContent, /ZELDA\) MAY NOT HAVE BEEN STORED/);

  // An arcade game closed for its scores: nothing to go back to.
  harness.elements.get('es-play-btn').click();
  playerIframe(harness).contentWindow = saves;
  harness.api.requestPlayerExit();
  closed = true;
  await press('exit');
  assert.deepEqual([shown('resume'), shown('exit'), harness.api.helpBarContext()], [false, true, 'pause-closed']);
  harness.api.closePlayerDialog();
  assert.equal(harness.window.LobbyPlayerHost.isMenuOpen(), true);
  works = true;
  await press('exit');
  assert.equal(harness.api.isInlinePlayerActive(), false);
});

test('a failed save keeps the game and offers EXIT without saving', async () => {
  const harness = await inlinePlayerHarness();
  harness.elements.get('es-play-btn').click();
  const saves = attachFakeSaves(harness, { fail: true });
  harness.api.requestPlayerExit();
  harness.elements.get('es-player-dialog-save').click();
  saves.release();
  await flushAsync();
  assert.equal(harness.api.isInlinePlayerActive(), true);
  assert.equal(harness.elements.get('es-player-dialog-title').textContent, 'SAVE FAILED');
  assert.equal(harness.elements.get('es-player-dialog-save').hidden, true);
  assert.equal(harness.elements.get('es-player-dialog-fullscreen').hidden, true);
  assert.ok(harness.elements.get('es-player-dialog-exit').classList.contains('selected'), 'EXIT first after a failed save');
  harness.elements.get('es-player-dialog-exit').click();
  assert.equal(harness.api.isInlinePlayerActive(), false, 'EXIT now leaves without another save');
  assert.equal(saves.calls.filter((call) => call.startsWith('save:')).length, 1);
});

// ---------- code review part 3: the player ----------

test('a failed save leaves the game paused under SAVE FAILED (code review part 3)', async () => {
  const harness = await inlinePlayerHarness();
  harness.elements.get('es-play-btn').click();
  const saves = attachFakeSaves(harness, { fail: true });
  harness.api.requestPlayerExit();
  harness.elements.get('es-player-dialog-save').click();
  saves.release();
  await flushAsync();
  assert.deepEqual(saves.calls, ['pause', 'play', 'save:manual', 'pause', 'to disk'], 'stopped once');
  harness.elements.get('es-player-dialog-resume').click();
  assert.equal(saves.calls.at(-1), 'play');
});

test('a pause menu opened while the game loads pauses it as it starts (code review part 3)', async () => {
  const harness = await inlinePlayerHarness();
  harness.elements.get('es-play-btn').click();
  harness.api.requestPlayerExit(); // nothing to pause yet
  const saves = attachFakeSaves(harness);
  const host = harness.window.LobbyPlayerHost;
  assert.equal(host.isMenuOpen(), true);
  host.onPlayerEvent('started');
  assert.deepEqual(saves.calls, ['pause']);
  harness.elements.get('es-player-dialog-resume').click();
  assert.deepEqual(saves.calls, ['pause', 'play']);
  assert.equal(host.isMenuOpen(), false);
});

test('the pause menu over the LOAD STATE list leaves the game paused when it closes (code review part 3)', async () => {
  const harness = await inlinePlayerHarness();
  harness.elements.get('es-play-btn').click();
  const saves = attachFakeSaves(harness);
  let listOpen = true;
  playerIframe(harness).contentWindow.LobbyPlayerSaves.isOverlayOpen = () => listOpen;
  harness.api.requestPlayerExit();
  harness.elements.get('es-player-dialog-resume').click();
  assert.deepEqual(saves.calls, ['pause'], 'the list is still open');
  listOpen = false;
  harness.api.requestPlayerExit();
  harness.elements.get('es-player-dialog-resume').click();
  assert.equal(saves.calls.at(-1), 'play');
});

test('PLAY does not take the popup\'s window while it saves (code review part 3)', async () => {
  let saving = false;
  const popup = { closed: false, LobbyPlayerSaves: { isSaving: () => saving } };
  const harness = await inlinePlayerHarness({ popup, settingsText: 'global.player.mode=popup\n' });
  const play = harness.elements.get('es-play-btn');
  play.click();
  assert.equal(harness.openCalls.length, 1);
  saving = true;
  play.click();
  assert.equal(harness.openCalls.length, 1, 'the save goes on');
  assert.match(harness.elements.get('es-status-text').textContent, /IS BEING SAVED/);
  saving = false;
  play.click();
  assert.equal(harness.openCalls.length, 2);
});

// ---------- Phase 5b: CONTINUE and the SAVES list ----------

const SAVED_ROM = '/games/roms/nes/Game.nes';
const SAVED_STATES = [
  { id: 'autosave', kind: 'autosave', savedAt: 3000, screenshot: 'png' },
  { id: '0000000002000-aaaa', kind: 'manual', savedAt: 2000, screenshot: null },
];

test('CONTINUE appears for a game with saves and starts from the newest one', async () => {
  const harness = await inlinePlayerHarness({ saveStates: { [`nes|${SAVED_ROM}`]: [...SAVED_STATES] } });
  await flushAsync();
  const continueBtn = harness.elements.get('es-continue-btn');
  assert.equal(harness.elements.get('es-continue').hidden, false);
  continueBtn.click();
  const query = new URLSearchParams(playerIframe(harness).src.split('?')[1]);
  assert.equal(query.get('state'), 'autosave');
  assert.equal(query.get('system'), 'nes');
  assert.deepEqual(harness.playHistoryCalls.length, 1, 'CONTINUE counts as a play');
});

test('CONTINUE prefers states of the EmulatorJS version and core that run, else offers the newest with a badge', async () => {
  const states = [
    { id: '0000000003000-cccc', kind: 'manual', savedAt: 3000, bytes: 1, screenshot: null, ejsVersion: '4.2.2', core: 'fceumm' },
    { id: '0000000002000-bbbb', kind: 'manual', savedAt: 2000, bytes: 1, screenshot: null, ejsVersion: '4.2.3', core: 'nestopia' },
    { id: '0000000001000-aaaa', kind: 'manual', savedAt: 1000, bytes: 1, screenshot: null },
  ];
  const harness = await inlinePlayerHarness({
    saveStates: { [`nes|${SAVED_ROM}`]: states },
    runtimeInfo: { reference: '4.2.3', downloadable: [], installed: [], coreTables: { '4.2.3': { nes: ['fceumm', 'nestopia'] } } },
  });
  await harness.api.loadRuntimeInfo();
  await harness.api.refreshSaveButtons();
  assert.equal(harness.elements.get('es-continue').hidden, false);
  harness.elements.get('es-continue-btn').click();
  const query = new URLSearchParams(playerIframe(harness).src.split('?')[1]);
  assert.equal(query.get('state'), '0000000001000-aaaa', 'older states count as the reference version, any core');
  assert.equal(harness.elements.get('es-continue-badge').hidden, true);

  harness.api.closeInlinePlayer();
  await flushAsync();
  harness.savesServer.states[`nes|${SAVED_ROM}`] = states.slice(0, 2);
  await harness.api.refreshSaveButtons();
  assert.equal(harness.elements.get('es-continue').hidden, false, 'no state loads with 4.2.3 / fceumm: the newest is offered');
  const badge = harness.elements.get('es-continue-badge');
  assert.equal(badge.hidden, false);
  assert.equal(badge.textContent, '4.2.2');
  assert.match(harness.elements.get('es-continue-btn').title, /made with 4\.2\.2 \/ fceumm/);
  harness.elements.get('es-continue-btn').click();
  const other = new URLSearchParams(playerIframe(harness).src.split('?')[1]);
  assert.equal(other.get('state'), '0000000003000-cccc');
  assert.match(harness.elements.get('es-status-text').textContent, /MADE WITH 4\.2\.2 \/ FCEUMM — IT MAY NOT LOAD/);

  harness.api.closeInlinePlayer();
  await flushAsync();
  harness.savesServer.states[`nes|${SAVED_ROM}`] = states.slice(1, 2);
  await harness.api.refreshSaveButtons();
  assert.equal(badge.textContent, 'NESTOPIA', 'the same version: the core is named');
});

test('the GAME MENU shows the game\'s saves, its settings and its info', async () => {
  const harness = await inlinePlayerHarness({
    saveStates: { [`nes|${SAVED_ROM}`]: [SAVED_STATES[0], { ...SAVED_STATES[1], cheats: true }] },
    settingsText: 'global.player.shader=crt-geom.glslp\n',
  });
  await flushAsync();
  const key = (keyName, extra = {}) => harness.api.handleLauncherKeydown({ key: keyName, preventDefault() {}, ...extra });

  key('g');
  await flushAsync();
  assert.equal(harness.api.isScreenOpen('game-menu'), true);
  assert.equal(harness.api.helpBarContext(), 'game-menu');
  let text = screenText(harness);
  assert.match(text, /Game ☆/);
  assert.match(text, /GAME MENU/);
  assert.deepEqual(screenSectionIds(harness), ['saves', 'ingame', 'settings', 'info', 'collections', 'list']);
  const cards = () => findNodes(harness.elements.get('es-screen'), hasClass('es-save-card'));
  assert.equal(cards().length, 2);
  assert.match(collectElementText(cards()[0]), /AUTOSAVE .* 4\.2\.3/, 'older states count as the reference version');
  assert.deepEqual(cards().map((card) => findNodes(card, hasClass('es-save-cheats')).length), [0, 1], 'the CHEATS mark (1.2)');

  key('f');
  assert.deepEqual(harness.favoriteCalls.map((call) => call.favorite), [true]);
  assert.match(screenText(harness), /Game ★/);

  // Delete the second card: the first press asks, the second deletes.
  key('ArrowRight');
  key('Delete');
  assert.match(collectElementText(cards()[1]), /PRESS AGAIN/);
  key('Delete');
  await flushAsync();
  assert.ok(harness.savesServer.requests.some((request) => request.method === 'DELETE' && request.url.includes('0000000002000-aaaa')));
  assert.equal(cards().length, 1);

  // GAME SETTINGS, after IN-GAME SAVES: every game-level setting, saved for
  // this game.
  key('PageDown');
  key('PageDown');
  const gameKeys = SettingsSchema.DEFINITIONS.filter((definition) => definition.levels.includes('game') && definition.key !== 'cheats.version');
  assert.equal(screenRowTexts(harness).length, gameKeys.length + 1);
  assert.equal(screenRowTexts(harness).at(-1), 'RESET THIS GAME ENTER');
  assert.doesNotMatch(screenDetailText(harness), /TAB LEVEL/, 'the game menu has one level');
  key('ArrowRight');
  await harness.api.state.settingsSaveChain;
  assert.deepEqual(harness.settingsServer.requests.at(-1).changes[0],
    { level: 'game', systemId: 'nes', gamePath: 'Game.nes', key: gameKeys[0].key, value: gameKeys[0].type === 'boolean' ? true : gameKeys[0].values[0] });

  // GAME INFO
  key('PageDown');
  text = screenText(harness);
  assert.match(text, /PLAY TIME/);
  assert.match(text, /\/games\/roms\/nes\/Game\.nes/);
  assert.match(text, /EMULATORJS 4\.2\.3/);
  assert.doesNotMatch(text, /FRAME/, 'no frames since Phase 7.9');

  // Past COLLECTIONS and LIST, back to SAVES, and start from the remaining save.
  key('PageDown');
  key('PageDown');
  key('PageDown');
  key('Enter');
  assert.equal(harness.api.isScreenOpen(), false);
  const query = new URLSearchParams(playerIframe(harness).src.split('?')[1]);
  assert.equal(query.get('state'), 'autosave');
});

test('IN-GAME SAVES goes back to an older copy after a second press, with the keyboard or the mouse (1.1)', async (t) => {
  t.mock.method(console, 'error', () => {});
  const at = (day) => new Date(2026, 11, day, 20, 5).getTime();
  const copy = (id, day) => ({ id, savedAt: at(day), files: [{ name: 'FCEUmm/Game.srm', bytes: 8192 }] });
  const harness = await inlinePlayerHarness({ batteryCopies: { [`nes|${SAVED_ROM}`]: [copy('c', 13), copy('b', 12), copy('a', 11)] } });
  await flushAsync();
  await openGameMenuSection(harness, 'ingame');
  const uses = () => harness.savesServer.requests.filter((request) => request.url.includes('/battery/use'));
  const status = () => harness.elements.get('es-status-text').textContent;
  assert.deepEqual(screenRowTexts(harness), ['2026-12-13 20:05 ✓ IN USE', '2026-12-12 20:05 USE THIS', '2026-12-11 20:05 USE THIS']);

  pressKey(harness, 'Enter');
  pressKey(harness, 'Enter');
  assert.equal(uses().length, 0, 'the one in use: nothing to do');

  pressKey(harness, 'ArrowDown');
  pressKey(harness, 'Enter');
  assert.match(screenRowTexts(harness)[1], /PRESS AGAIN/);
  pressKey(harness, 'ArrowDown');
  pressKey(harness, 'ArrowUp');
  assert.doesNotMatch(screenText(harness), /PRESS AGAIN/, 'moving cancels it');

  harness.api.state.playerOpen = true;
  pressKey(harness, 'Enter');
  pressKey(harness, 'Enter');
  assert.match(status(), /CLOSE THE GAME FIRST/);
  harness.api.state.playerOpen = false;

  pressKey(harness, 'Enter');
  pressKey(harness, 'Enter');
  await flushAsync();
  assert.deepEqual(uses().map((request) => [request.method, new URLSearchParams(request.url.split('?')[1]).get('id')]), [['POST', 'b']]);
  assert.deepEqual(screenRowTexts(harness), ['2026-12-12 20:05 ✓ IN USE', '2026-12-13 20:05 USE THIS', '2026-12-11 20:05 USE THIS']);
  assert.equal(harness.api.state.gameMenu.row, 0);
  assert.match(status(), /NOW STARTS WITH ITS SAVE OF 2026-12-12 20:05/);

  const button = (row) => findNodes(harness.elements.get('es-screen'), hasClass('es-screen-run'))[row];
  harness.savesServer.failUse = true;
  button(2).click();
  button(2).click();
  await flushAsync();
  assert.match(status(), /COULD NOT BE USED/);
  assert.match(screenRowTexts(harness)[0], /2026-12-12 20:05 ✓ IN USE/, 'nothing changed');
});

test('IN-GAME SAVES of a game without copies says so (1.1)', async () => {
  const harness = await inlinePlayerHarness();
  await flushAsync();
  await openGameMenuSection(harness, 'ingame');
  assert.deepEqual(screenRowTexts(harness), ['NO IN-GAME SAVES YET —']);
  pressKey(harness, 'Enter');
  assert.equal(harness.savesServer.requests.some((request) => request.url.includes('/battery')), false);
});

test('G closes the GAME MENU, and without a selected game it opens on LIST only', async () => {
  const harness = await inlinePlayerHarness();
  await flushAsync();
  harness.api.handleLauncherKeydown({ key: 'g', preventDefault() {} });
  await flushAsync();
  assert.equal(harness.api.state.gameMenu.section, 'settings', 'without saves it opens on GAME SETTINGS');
  harness.api.handleLauncherKeydown({ key: 'g', preventDefault() {} });
  assert.equal(harness.api.isScreenOpen(), false);
  harness.api.applySearch('no such game');
  harness.api.handleLauncherKeydown({ key: 'g', preventDefault() {} });
  await flushAsync();
  assert.equal(harness.api.isScreenOpen('game-menu'), true);
  assert.deepEqual(screenSectionIds(harness), ['list']);
  assert.match(screenText(harness), /LIST/);
});

test('a game without saves shows no CONTINUE and PLAY starts fresh', async () => {
  const harness = await inlinePlayerHarness();
  await flushAsync();
  assert.equal(harness.elements.get('es-continue').hidden, true);
  harness.api.handleLauncherKeydown({ key: 'l', preventDefault() {} });
  assert.equal(harness.api.isScreenOpen(), false, 'no picker without saves');
  assert.match(harness.elements.get('es-status-text').textContent, /NO SAVES FOR THIS GAME YET/);
  harness.elements.get('es-play-btn').click();
  assert.equal(new URLSearchParams(playerIframe(harness).src.split('?')[1]).has('state'), false);
});

test('the save picker opens over the game panel, starts from the chosen save and deletes after a second press', async () => {
  const harness = await inlinePlayerHarness({ saveStates: { [`nes|${SAVED_ROM}`]: [...SAVED_STATES] } });
  await flushAsync();
  const key = (keyName) => harness.api.handleLauncherKeydown({ key: keyName, preventDefault() {} });
  const cards = () => findNodes(harness.elements.get('es-screen'), hasClass('es-save-card'));

  key('l');
  await flushAsync();
  assert.equal(harness.api.isScreenOpen('save-picker'), true);
  assert.equal(harness.api.helpBarContext(), 'save-picker');
  assert.ok(harness.elements.get('app-view').classList.contains('has-screen'));
  assert.match(screenText(harness), /CONTINUE GAME FROM… 2 saves/);
  assert.equal(cards().length, 2);
  assert.equal(cards()[0].children[0].tagName, 'IMG', 'screenshot');
  assert.match(collectElementText(cards()[0]), /AUTOSAVE/);

  key('ArrowRight');
  key('Delete');
  assert.match(collectElementText(cards()[1]), /PRESS AGAIN/);
  assert.equal(harness.savesServer.requests.some((request) => request.method === 'DELETE'), false);
  key('ArrowLeft');
  assert.doesNotMatch(collectElementText(cards()[1]), /PRESS AGAIN/, 'moving cancels the delete');
  key('ArrowRight');
  key('Backspace');
  key('Delete');
  await flushAsync();
  const deleted = harness.savesServer.requests.filter((request) => request.method === 'DELETE');
  assert.equal(deleted.length, 1);
  assert.match(deleted[0].url, /id=0000000002000-aaaa/);
  assert.equal(cards().length, 1);
  assert.match(screenText(harness), /1 save\b/);

  key('Enter');
  assert.equal(harness.api.isScreenOpen(), false);
  assert.equal(new URLSearchParams(playerIframe(harness).src.split('?')[1]).get('state'), 'autosave');
});

test('▼ and the gamepad open the save picker; L, Select and deleting the last save close it', async () => {
  const harness = await inlinePlayerHarness({ saveStates: { [`nes|${SAVED_ROM}`]: [SAVED_STATES[0]] }, gamepad: true });
  await flushAsync();
  harness.elements.get('es-continue-more').click();
  await flushAsync();
  assert.equal(harness.api.isScreenOpen('save-picker'), true);
  harness.api.handleLauncherKeydown({ key: 'l', preventDefault() {} });
  assert.equal(harness.api.isScreenOpen(), false);

  harness.gamepadActions.onSavePicker(); // held L2
  await flushAsync();
  assert.equal(harness.api.isScreenOpen('save-picker'), true);
  harness.gamepadActions.onGameMenu(); // Select closes
  assert.equal(harness.api.isScreenOpen(), false);
  harness.gamepadActions.onSavePicker();
  await flushAsync();
  harness.gamepadActions.onSurprise(); // X: delete, twice
  harness.gamepadActions.onSurprise();
  await flushAsync();
  assert.equal(harness.api.isScreenOpen(), false, 'nothing left to pick');
  assert.equal(harness.elements.get('es-continue').hidden, true);
  assert.equal(harness.api.state.activeGame.name, 'Game', 'Surprise did not run');
});

test('Space: a tap continues, a hold opens the save picker; the gamepad maps Select, Start and L2', async () => {
  const timers = [];
  const harness = await inlinePlayerHarness({
    saveStates: { [`nes|${SAVED_ROM}`]: [...SAVED_STATES] },
    gamepad: true,
    setTimeout: (callback, ms) => { timers.push({ callback, ms }); return timers.length; },
  });
  await flushAsync();
  const hold = harness.elements.get('es-continue-hold');
  const keyup = () => { for (const listener of harness.documentListeners.keyup || []) listener({ key: ' ', preventDefault() {} }); };

  harness.api.handleLauncherKeydown({ key: ' ', preventDefault() {} });
  assert.ok(hold.classList.contains('running'), 'the hold line fills');
  harness.api.handleLauncherKeydown({ key: ' ', repeat: true, preventDefault() {} });
  keyup();
  assert.equal(hold.classList.contains('running'), false);
  assert.equal(new URLSearchParams(playerIframe(harness).src.split('?')[1]).get('state'), 'autosave', 'a tap continues');
  harness.api.closeInlinePlayer();
  await flushAsync();

  harness.api.handleLauncherKeydown({ key: ' ', preventDefault() {} });
  timers.find((timer) => timer.ms === 600).callback();
  await flushAsync();
  assert.equal(harness.api.isScreenOpen('save-picker'), true, 'a hold opens the picker');
  keyup();
  assert.equal(harness.api.isScreenOpen('save-picker'), true, 'releasing after the hold does nothing');
  harness.api.closeScreen();

  const pad = harness.gamepadActions;
  pad.onContinueHoldStart();
  assert.ok(hold.classList.contains('running'));
  pad.onContinueHoldEnd();
  pad.onGameMenu();
  await flushAsync();
  assert.equal(harness.api.isScreenOpen('game-menu'), true, 'Select opens the game menu');
  pad.onGameMenu();
  assert.equal(harness.api.isScreenOpen(), false, 'and closes it');
  pad.onSettings();
  await flushAsync();
  assert.equal(harness.api.isScreenOpen('settings'), true, 'Start opens SETTINGS');
});

test('a slower save list for a previous game cannot change the current buttons', async () => {
  const harness = await inlinePlayerHarness({ saveStates: { [`nes|${SAVED_ROM}`]: [...SAVED_STATES] } });
  await flushAsync();
  const pending = harness.api.refreshSaveButtons({ romPath: '/games/roms/nes/Other.nes' });
  harness.api.refreshSaveButtons(harness.api.state.activeGame);
  await pending;
  await flushAsync();
  assert.equal(harness.elements.get('es-continue').hidden, false);
});

// ---------- Phase 6: BIOS badge ----------

test('the BIOS badge explains incomplete, partial, unknown and unreadable BIOS without blocking PLAY', async () => {
  const cases = [
    [{ status: 'incomplete', notes: ['bios9.bin missing'] }, true, '⚠ BIOS INCOMPLETE', true],
    [{ status: 'incomplete' }, false, 'BIOS INCOMPLETE', true],
    [{ status: 'partial', notes: ['2 of 3 region BIOS files'] }, true, 'BIOS PARTIAL', true],
    [{ status: 'unknown-version' }, true, 'UNKNOWN BIOS VERSION', true],
    [{ status: 'unreadable', unreadable: 'No ZIP end of central directory found' }, true, '⚠ BIOS UNREADABLE', false],
  ];
  for (const [answer, required, text, passed] of cases) {
    const harness = createHarness({
      infoFor: () => ({ label: 'A', core: 'A', biosKey: 'a', bios: { file: 'A.zip', required } }),
      fetch: async (url) => {
        assert.equal(url, '/api/bios?system=a', 'asks by BIOS key');
        return biosAnswer('A.zip', { required, ...answer });
      },
    });
    harness.api.state.systems = [{ id: 'A', hasGamelist: true }];
    harness.api.state.cache.A = { games: [game('A')], source: 'gamelist', error: null };
    harness.api.renderSystem(0);
    await flushAsync();
    const badge = harness.elements.get('es-bios-badge');
    assert.equal(badge.textContent, text, answer.status);
    assert.equal(badge.hidden, false);
    assert.equal(badge.title, (answer.notes || []).join('\n'));
    assert.equal(harness.elements.get('es-play-btn').disabled, false, 'never blocks PLAY');
    harness.elements.get('es-play-btn').click();
    assert.equal(harness.openCalls[0].url.includes('bios='), passed, `${answer.status}: passed to EmulatorJS`);
  }
});

test('a BIOS file that differs only in capitals is passed under its real name', async () => {
  const harness = createHarness({
    infoFor: () => ({ label: 'A', core: 'A', biosKey: 'nds', bios: { file: 'nds.zip', required: true } }),
    fetch: async () => biosAnswer('nds.zip', { caseVariant: 'NDS.ZIP', hints: ['Found "NDS.ZIP"; rename it.'] }),
  });
  harness.api.state.systems = [{ id: 'A', hasGamelist: true }];
  harness.api.state.cache.A = { games: [game('A')], source: 'gamelist', error: null };
  harness.api.renderSystem(0);
  await flushAsync();
  harness.elements.get('es-play-btn').click();
  const query = new URLSearchParams(harness.openCalls[0].url.split('?')[1]);
  assert.equal(query.get('bios'), '/games/bios/NDS.ZIP');
  assert.equal(harness.elements.get('es-bios-badge').hidden, true, 'present and complete');
});

// ---------- game-only fullscreen ----------

// ---------- Phase 7.1: collection cards ----------

const DAY_MS = 24 * 60 * 60 * 1000;

function collectionInfo(id) {
  if (/^(auto|custom)-/.test(id)) return { label: id, core: null, bios: null };
  if (id === 'B') return { label: 'B', core: 'bcore', biosKey: 'b', bios: { file: 'b.zip', required: true } };
  return { label: id, core: id.toLowerCase(), bios: null };
}

// /api/systems lists A and B (plus `extraSystems`); their folders scan to
// `games.A` / `games.B`. BIOS answers wait for `bios` (default: present).
// The collection tests were written for the first card defaults (every
// card on, before the systems); Phase 7.5d changed them, so these lines
// keep that layout unless a test asks for the current defaults.
const FIRST_CARD_DEFAULTS = 'global.collections.position=start\nglobal.collections.show.neverplayed=true\nglobal.collections.show.forgotten=true\n';

async function collectionHarness({ games, extraSystems = [], bios = null, currentCardDefaults = false, ...options } = {}) {
  if (!currentCardDefaults) options = { ...options, settingsText: FIRST_CARD_DEFAULTS + (options.settingsText || '') };
  const harness = createHarness({
    infoFor: collectionInfo,
    fetch: async (url) => {
      if (url === '/api/systems') {
        const payload = [
          { id: 'A', hasGamelist: false, hasGames: true },
          { id: 'B', hasGamelist: false, hasGames: true },
          ...extraSystems,
        ];
        return { ok: true, status: 200, json: async () => payload };
      }
      if (url.startsWith('/api/bios')) return bios ? bios.promise : biosAnswer('b.zip');
      const scanned = /^\/api\/scan-folder\?system=(\w+)$/.exec(url);
      if (scanned) {
        const payload = { games: games[scanned[1]] || [], diagnostics: { ignoredFiles: 0, unsupportedFiles: 0 } };
        return { ok: true, status: 200, json: async () => payload };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    },
    ...options,
  });
  await harness.api.init();
  await flushAsync(10);
  return harness;
}

async function openCard(harness, cardId) {
  harness.api.renderSystem(harness.api.state.systems.findIndex((system) => system.id === cardId));
  await flushAsync(12);
}

function rowTitles(harness) {
  return harness.elements.get('es-sidebar-list').children.map((row) => row.title || row.textContent);
}

function collectionGames() {
  return {
    A: [
      game('Zeta', { romPath: '/games/roms/A/Zeta.zip' }),
      game('alpha', { romPath: '/games/roms/A/alpha.zip' }),
    ],
    B: [
      game('Beta', { romPath: '/games/roms/B/Beta.zip' }),
      game('Omega', { romPath: '/games/roms/B/Omega.zip' }),
    ],
  };
}

test('the carousel starts with the collection cards; auto- and custom- folders are left out and reported', async () => {
  const harness = await collectionHarness({
    games: collectionGames(),
    extraSystems: [
      { id: 'auto-mine', hasGamelist: false, hasGames: true },
      { id: 'custom-old', hasGamelist: false, hasGames: false },
    ],
  });
  const { state } = harness.api;
  // Without Favorites or plays, collections.hideEmpty leaves those cards out.
  assert.deepEqual([...state.systems.map((system) => system.id)], ['auto-allgames', 'auto-neverplayed', 'A', 'B']);
  assert.equal(state.systems[state.currentIndex].id, 'A', 'without a remembered card the first real system opens');
  assert.deepEqual([...state.reservedFolders], ['auto-mine', 'custom-old']);
  assert.deepEqual([...state.detectedSystems.map((system) => system.id)], ['A', 'B']);

  const report = {
    ...LibraryDiagnostics.deriveReport([], null, { biosKeyFor: (id) => id, labelFor: (id) => id }),
    reservedFolders: state.reservedFolders,
  };
  const text = collectElementText(harness.api.renderLibraryHealth(report));
  assert.match(text, /games\/roms\/auto-mine: NOT SHOWN — THE NAME IS RESERVED FOR COLLECTIONS/);
  assert.match(text, /games\/roms\/custom-old: NOT SHOWN/);
});

test('LIBRARY HEALTH colours its lines: fine, worth a look, broken, what to do', async () => {
  const harness = createHarness();
  const report = {
    ...LibraryDiagnostics.deriveReport([], null, { biosKeyFor: (id) => id, labelFor: (id) => id }),
    reservedFolders: ['auto-mine'],
    bios: {
      library: [
        { label: 'PS', file: 'scph.bin', status: 'missing', required: true, notes: [] },
        { label: 'NES', file: 'disksys.rom', status: 'missing', required: false, notes: [] },
        { label: 'GBA', file: 'gba_bios.bin', status: 'unknown-version', required: false, notes: [] },
        { label: 'MD', file: 'bios_MD.bin', status: 'present', required: false, notes: [] },
      ],
      needsAttention: 1, files: [], filesPresent: 0, hints: ['PUT THE FILE IN games/bios/'],
    },
  };
  const lines = [];
  const walk = (node) => {
    if (/es-diagnostic-(line|detail)/.test(node.className || '')) lines.push([node.textContent, (/is-(ok|warn|error|hint)/.exec(node.className) || [])[1] || null]);
    for (const child of node.children || []) walk(child);
  };
  walk(harness.api.renderLibraryHealth(report));
  const tone = (pattern) => lines.find(([text]) => pattern.test(text))?.[1];
  assert.equal(tone(/^PS · scph\.bin: REQUIRED BIOS MISSING/), 'error');
  assert.equal(tone(/^NES · disksys\.rom: OPTIONAL BIOS MISSING/), 'hint');
  assert.equal(tone(/^GBA · gba_bios\.bin: UNKNOWN VERSION/), 'warn');
  assert.equal(tone(/^MD · bios_MD\.bin: OK/), 'ok');
  assert.equal(tone(/1 SYSTEM NEEDS BIOS FILES/), 'warn');
  assert.equal(tone(/PUT THE FILE IN/), 'hint');
  assert.equal(tone(/auto-mine: NOT SHOWN/), 'warn');
  assert.equal(tone(/NO BROKEN GAMELIST ROM REFERENCES/), 'ok');
  assert.equal(tone(/DETECTED$/), null, 'a plain count stays neutral');
});

test('each collection card lists games of every system in its own order, with the source system on each row', async () => {
  const now = Date.now();
  const harness = await collectionHarness({
    games: collectionGames(),
    favoriteKeys: [
      JSON.stringify(['B', '/games/roms/B/Beta.zip']),
      JSON.stringify(['A', '/games/roms/A/Zeta.zip']),
    ],
    libraryRecords: [
      { systemId: 'A', romPath: '/games/roms/A/alpha.zip', playCount: 1, lastPlayed: now - 100 * DAY_MS },
      { systemId: 'B', romPath: '/games/roms/B/Beta.zip', playCount: 3, lastPlayed: now - 1000 },
      { systemId: 'A', romPath: '/games/roms/A/Zeta.zip', playCount: 3, lastPlayed: now - 2000 },
      { systemId: 'A', romPath: '/games/roms/A/Removed.zip', playCount: 9, lastPlayed: now },
    ],
  });
  const expected = {
    'auto-allgames': ['alpha · A', 'Beta · B', 'Omega · B', 'Zeta · A'],
    'auto-favorites': ['Beta · B', 'Zeta · A'],
    'auto-lastplayed': ['Beta · B', 'Zeta · A', 'alpha · A'],
    'auto-mostplayed': ['Beta · B', 'Zeta · A', 'alpha · A'],
    'auto-neverplayed': ['Omega · B'],
    'auto-forgotten': ['alpha · A'],
  };
  for (const [cardId, titles] of Object.entries(expected)) {
    await openCard(harness, cardId);
    assert.deepEqual(rowTitles(harness), titles, cardId);
    assert.equal(harness.elements.get('es-sidebar-title').textContent, `${titles.length} ${titles.length === 1 ? 'GAME' : 'GAMES'}`);
    const firstRow = harness.elements.get('es-sidebar-list').children[0];
    assert.ok(hasClass(firstRow, 'es-game-row-tagged'));
    assert.equal(firstRow.children[1].textContent, titles[0].split(' · ')[1]);
  }

  // A system card's rows stay plain.
  await openCard(harness, 'A');
  assert.deepEqual(rowTitles(harness), ['Zeta', 'alpha']);
});

test('Last Played holds the 50 most recent games; an empty card says why', async () => {
  const many = Array.from({ length: 55 }, (_, index) => game(`Game ${index}`, { romPath: `/games/roms/A/${index}.zip` }));
  const harness = await collectionHarness({
    settingsText: 'global.collections.hideEmpty=false\n',
    games: { A: many, B: [] },
    libraryRecords: many.map((entry, index) => ({ systemId: 'A', romPath: entry.romPath, playCount: 1, lastPlayed: 1000 + index })),
  });
  await openCard(harness, 'auto-lastplayed');
  const titles = rowTitles(harness);
  assert.equal(titles.length, 50);
  assert.equal(titles[0], 'Game 54 · A');
  assert.equal(titles[49], 'Game 5 · A');

  await openCard(harness, 'auto-favorites');
  assert.equal(harness.elements.get('es-sidebar-title').textContent, '0 GAMES');
  assert.match(harness.elements.get('es-sidebar-list').innerHTML, /NO FAVORITES YET/);
  assert.equal(harness.api.settingsScreenContext().systemId, null, 'no game, no system to edit');
  assert.equal(harness.elements.get('es-bios-badge').hidden, true);
  assert.equal(harness.elements.get('es-play-btn').disabled, true);
});

test('on a collection card the BIOS badge names the game\'s system, and the selection remembers it', async () => {
  const bios = deferred();
  const harness = await collectionHarness({ games: collectionGames(), bios });
  await openCard(harness, 'auto-allgames');
  const { api } = harness;
  assert.equal(api.state.activeGame.name, 'alpha');
  assert.equal(api.state.biosStatus, 'not-needed');
  assert.equal(harness.elements.get('es-bios-badge').hidden, true);
  assert.deepEqual(harness.libraryStateCalls.at(-1), {
    systemId: 'auto-allgames', romPath: '/games/roms/A/alpha.zip', gameSystemId: 'A',
  });

  const beta = api.state.filteredGames.find((entry) => entry.name === 'Beta');
  api.selectGame(beta, api.state.systemGeneration);
  assert.equal(harness.elements.get('es-bios-badge').textContent, 'B · BIOS CHECK…');
  bios.resolve(biosAnswer('b.zip', { present: false }));
  await flushAsync();
  assert.equal(harness.elements.get('es-bios-badge').textContent, 'B · ⚠ REQUIRED BIOS MISSING');
  assert.equal(api.settingsScreenContext().systemId, 'B');
  assert.equal(launchQuery(harness).get('system'), 'B');
});

test('startup reopens a collection card on the remembered game of the remembered system', async () => {
  const harness = await collectionHarness({
    games: collectionGames(),
    savedSelection: { systemId: 'auto-allgames', romPath: '/games/roms/B/Omega.zip', gameSystemId: 'B' },
  });
  const { state } = harness.api;
  assert.equal(state.systems[state.currentIndex].id, 'auto-allgames');
  assert.equal(state.activeGame.name, 'Omega');
  assert.equal(harness.api.activeGameSystemId(), 'B');
});

test('collections settings switch cards off, move them after the systems, and show empty ones', async () => {
  const harness = await collectionHarness({
    games: collectionGames(),
    settingsText: [
      'global.collections.show.allgames=false',
      'global.collections.position=end',
      'global.collections.hideEmpty=false',
    ].join('\n') + '\n',
  });
  assert.deepEqual([...harness.api.state.systems.map((system) => system.id)], [
    'A', 'B', 'auto-favorites', 'auto-lastplayed', 'auto-mostplayed', 'auto-neverplayed', 'auto-forgotten',
  ]);
  assert.equal(harness.api.state.systems[harness.api.state.currentIndex].id, 'A');
});

test('a collections change in SETTINGS rebuilds the carousel at once', async () => {
  const harness = await collectionHarness({ games: collectionGames() });
  const ids = () => [...harness.api.state.systems.map((system) => system.id)];
  await openSettings(harness, 'collections');
  assert.deepEqual(screenRowTexts(harness).map((text) => text.split(' ◀')[0]), [
    'ALL GAMES CARD', 'FAVORITES CARD', 'LAST PLAYED CARD', 'MOST PLAYED CARD', 'NEVER PLAYED CARD', 'FORGOTTEN CARD',
    'GENRE CARDS', 'CARD POSITION', 'HIDE EMPTY CARDS',
  ]);
  selectScreenRow(harness, /^CARD POSITION/);
  pressKey(harness, 'ArrowRight');
  await harness.api.state.settingsSaveChain;
  assert.deepEqual(ids(), ['A', 'B', 'auto-allgames', 'auto-neverplayed']);
  assert.equal(harness.api.state.systems[harness.api.state.currentIndex].id, 'A', 'the shown system stays');
  assert.match(harness.settingsServer.text, /^global\.collections\.position=end$/m);

  // Switching off the shown card opens the first real system.
  pressKey(harness, 'Escape');
  await openCard(harness, 'auto-allgames');
  await openSettings(harness, 'collections');
  selectScreenRow(harness, /^ALL GAMES CARD/);
  pressKey(harness, 'ArrowRight');
  await harness.api.state.settingsSaveChain;
  await flushAsync(10);
  assert.deepEqual(ids(), ['A', 'B', 'auto-neverplayed']);
  assert.equal(harness.api.state.systems[harness.api.state.currentIndex].id, 'A');
});

test('the system picker shows systems, then collections, with their numbers, and opens the chosen one', async () => {
  const harness = await collectionHarness({ games: collectionGames() });
  const { api } = harness;
  const { systemPicker, state } = api;
  const ids = () => [...systemPicker.entries.map((entry) => entry.id)];
  const chosen = () => systemPicker.entries[systemPicker.index].id;
  const counts = () => [...systemPicker.tiles.map((tile) => tile.children[1].textContent)];
  await openCard(harness, 'B');

  pressKey(harness, 'b');
  assert.ok(api.isScreenOpen('system-picker'));
  assert.equal(api.helpBarContext(), 'system-picker');
  assert.deepEqual(ids(), ['A', 'B', 'auto-allgames', 'auto-neverplayed'], 'the collections below; empty ones stay hidden');
  assert.equal(chosen(), 'B', 'it starts on the current system');
  assert.equal(counts()[1], '2 GAMES', 'a list read before has its number at once');
  await flushAsync(20);
  assert.deepEqual(counts(), ['2 GAMES', '2 GAMES', '4 GAMES', '4 GAMES']);

  pressKey(harness, 'ArrowRight');
  assert.equal(chosen(), 'auto-allgames');
  assert.equal(systemPicker.tiles[2].getAttribute('aria-selected'), 'true');
  assert.equal(systemPicker.tiles[1].getAttribute('aria-selected'), 'false');
  pressKey(harness, 'Enter');
  await flushAsync(12);
  assert.equal(api.isScreenOpen(), false);
  assert.equal(state.systems[state.currentIndex].id, 'auto-allgames');

  // At the first tile ← stays; B and Esc close without a change.
  harness.elements.get('es-system-logo').click();
  for (let step = 0; step < 4; step += 1) pressKey(harness, 'ArrowLeft');
  assert.equal(chosen(), 'A');
  pressKey(harness, 'b');
  assert.equal(api.isScreenOpen(), false);
  assert.equal(state.systems[state.currentIndex].id, 'auto-allgames');

  // The mouse: a click on a tile opens it.
  harness.elements.get('es-system-logo-fallback').click();
  systemPicker.tiles[0].click();
  await flushAsync(12);
  assert.equal(api.isScreenOpen(), false);
  assert.equal(state.systems[state.currentIndex].id, 'A');

  // The current one just comes back: the game stays selected.
  const generation = state.systemGeneration;
  pressKey(harness, 'b');
  pressKey(harness, 'Enter');
  assert.equal(state.systemGeneration, generation);
});

test('the gamepad\'s B clears a search first, then opens and closes the system picker', async () => {
  const harness = await collectionHarness({ games: collectionGames(), gamepad: true });
  const { api } = harness;
  harness.elements.get('es-search-input').value = 'al';
  harness.gamepadActions.onBack();
  assert.equal(harness.elements.get('es-search-input').value, '');
  assert.equal(api.isScreenOpen(), false);
  harness.gamepadActions.onBack();
  assert.ok(api.isScreenOpen('system-picker'));
  harness.gamepadActions.onBack();
  assert.equal(api.isScreenOpen(), false);
});

test('a held key that closed the system picker does not act on the main screen', async () => {
  const harness = await collectionHarness({ games: collectionGames() });
  const { api } = harness;
  let plays = 0;
  harness.elements.get('es-play-btn').addEventListener('click', () => { plays += 1; });
  const open = () => api.isScreenOpen('system-picker');
  pressKey(harness, 'b');
  pressKey(harness, 'ArrowRight');
  pressKey(harness, 'Enter');
  await flushAsync(12);
  assert.ok(api.state.activeGame, 'a game PLAY would start');
  for (let index = 0; index < 5; index += 1) assert.equal(pressKey(harness, 'Enter', { repeat: true }), true);
  assert.equal(plays, 0);
  pressKey(harness, 'Enter');
  assert.equal(plays, 1, 'a press of its own does');
  if (api.isInlinePlayerActive()) api.closeInlinePlayer();

  // A focused button (the star) would be clicked by each repeat.
  const focus = harness.document.activeElement;
  harness.document.activeElement = { tagName: 'BUTTON' };
  assert.equal(pressKey(harness, 'Enter'), false, 'the press itself is the button\'s');
  assert.equal(pressKey(harness, 'Enter', { repeat: true }), true);
  harness.document.activeElement = focus;

  for (const [key, openAfter] of [['b', true], ['b', false], ['b', true], ['Escape', false]]) {
    pressKey(harness, key);
    for (let index = 0; index < 5; index += 1) pressKey(harness, key, { repeat: true });
    assert.equal(open(), openAfter, key);
  }
  const before = api.state.currentIndex;
  pressKey(harness, 'PageDown', { repeat: true });
  assert.notEqual(api.state.currentIndex, before, 'the systems still go on');
});

test('the library read again closes the system picker, whose tiles are the old ones', async () => {
  const harness = await collectionHarness({ games: collectionGames() });
  const { api } = harness;
  pressKey(harness, 'b');
  const reading = api.init();
  assert.equal(api.isScreenOpen(), false);
  pressKey(harness, 'b');
  assert.equal(api.isScreenOpen(), false, 'nor does it open on a half-read library');
  await reading;
  pressKey(harness, 'b');
  assert.ok(api.isScreenOpen('system-picker'));
});

test('a large collection is put together in one walk through each system', async () => {
  const games = Array.from({ length: 20000 }, (_, index) => game(`Game ${index}`, { romPath: `/games/roms/A/${index}.zip` }));
  let reads = 0;
  for (const entry of games) {
    const { romPath } = entry;
    Object.defineProperty(entry, 'romPath', { get() { reads += 1; return romPath; }, enumerable: true });
  }
  const harness = await collectionHarness({
    games: { A: games },
    libraryRecords: Array.from({ length: 5000 }, (_, index) => ({ systemId: 'A', romPath: `/games/roms/A/${index * 2}.zip`, favorite: true })),
  });
  reads = 0;
  const { games: favorites } = await harness.api.loadCollectionGames('auto-favorites');
  assert.equal(favorites.length, 5000);
  assert.ok(reads < 500000, `${reads} looks at a ROM path`);
});

test('the system picker\'s ↑ ↓ go to the nearest tile of the next row', () => {
  const { tileInNextRow } = createHarness().api;
  // Two rows of three tiles, the second with two, then a collection.
  const box = (column, top) => ({ left: column * 200, top, width: 190 });
  const boxes = [box(0, 0), box(1, 0), box(2, 0), box(0, 100), box(1, 100), box(0, 240)];
  assert.equal(tileInNextRow(boxes, 1, 1), 4);
  assert.equal(tileInNextRow(boxes, 2, 1), 4, 'no tile below it: the nearest');
  assert.equal(tileInNextRow(boxes, 4, 1), 5);
  assert.equal(tileInNextRow(boxes, 5, 1), 5, 'the last row');
  assert.equal(tileInNextRow(boxes, 5, -1), 3);
  assert.equal(tileInNextRow(boxes, 1, -1), 1, 'the first row');
});

test('stepping the carousel shows a card that filled and skips one that emptied', async () => {
  const harness = await collectionHarness({ games: collectionGames() });
  const { api } = harness;
  const current = () => api.state.systems[api.state.currentIndex].id;
  api.stepSystem(-1);
  await flushAsync(12);
  assert.equal(current(), 'auto-neverplayed', 'hidden empty cards are stepped over');

  pressKey(harness, 'f'); // alpha becomes a Favorite
  api.stepSystem(-1);
  await flushAsync(12);
  assert.equal(current(), 'auto-favorites');
  assert.deepEqual(rowTitles(harness), ['alpha · A']);

  pressKey(harness, 'f'); // and stops being one: the row stays until the card is left
  assert.deepEqual(rowTitles(harness), ['alpha · A']);
  api.stepSystem(1);
  await flushAsync(12);
  assert.equal(current(), 'auto-neverplayed');
  assert.deepEqual([...api.state.systems.map((system) => system.id)], ['auto-allgames', 'auto-neverplayed', 'A', 'B']);
});

test('← → move one visible page of rows in a list and stop at the ends', async () => {
  const many = Array.from({ length: 25 }, (_, index) => game(`Game ${String(index).padStart(2, '0')}`, { romPath: `/games/roms/A/${index}.zip` }));
  const harness = await collectionHarness({ games: { A: many, B: [] }, gamepad: true });
  const { api } = harness;
  const index = () => api.state.filteredGames.indexOf(api.state.activeGame);
  assert.equal(index(), 0);
  pressKey(harness, 'ArrowRight');
  assert.equal(index(), 10, 'without layout a page is 10 rows');
  pressKey(harness, 'ArrowRight');
  pressKey(harness, 'ArrowRight');
  assert.equal(index(), 24, 'stops at the last row');
  pressKey(harness, 'ArrowLeft');
  assert.equal(index(), 14);
  harness.gamepadActions.onLeft();
  assert.equal(index(), 4, 'the D-pad pages like the arrows');
  harness.gamepadActions.onRight();
  assert.equal(index(), 14);

  // With layout: the list shows 6 rows of 40 px.
  const list = harness.elements.get('es-sidebar-list');
  list.clientHeight = 240;
  list.children.forEach((row, rowIndex) => { row.offsetTop = rowIndex * 40; });
  api.pageGameList(-1);
  assert.equal(index(), 8);
  api.pageGameList(-1);
  api.pageGameList(-1);
  assert.equal(index(), 0, 'stops at the first row');
});

// ---------- Phase 7.2a: the list ----------

function listGames() {
  return {
    A: [
      game('Zeta', { romPath: '/games/roms/A/Zeta.zip', genre: 'Shooter', releaseDate: '19910101T000000', rating: '0.9', players: '2', developer: 'Irem' }),
      game('alpha', { romPath: '/games/roms/A/alpha.zip', genre: 'Platform', releaseDate: '19880101T000000', rating: '0.5', players: '1', developer: 'Capcom' }),
      game('Mu', { romPath: '/games/roms/A/Mu.zip', genre: 'Shooter' }),
    ],
    B: [game('Beta', { romPath: '/games/roms/B/Beta.zip', genre: 'Platform', releaseDate: '1995', rating: '0.7' })],
  };
}

function listNames(harness) {
  return harness.api.state.filteredGames.map((entry) => entry.name);
}

test('list.sort orders every list; LIST ORDER keeps the gamelist\'s and the card\'s own order', async () => {
  const now = Date.now();
  const harness = await collectionHarness({
    games: listGames(),
    libraryRecords: [
      { systemId: 'A', romPath: '/games/roms/A/Mu.zip', playCount: 5, lastPlayed: now - 1000, playTime: 60 },
      { systemId: 'A', romPath: '/games/roms/A/alpha.zip', playCount: 2, lastPlayed: now - 5000, playTime: 900 },
    ],
  });
  assert.deepEqual(listNames(harness), ['Zeta', 'alpha', 'Mu'], 'LIST ORDER: the gamelist\'s order');
  const expected = {
    name: ['alpha', 'Mu', 'Zeta'],
    year: ['alpha', 'Zeta', 'Mu'],
    rating: ['Zeta', 'alpha', 'Mu'],
    lastplayed: ['Mu', 'alpha', 'Zeta'],
    playcount: ['Mu', 'alpha', 'Zeta'],
    playtime: ['alpha', 'Mu', 'Zeta'],
  };
  for (const [sort, names] of Object.entries(expected)) {
    assert.deepEqual([...harness.api.sortedGames(harness.api.state.activeGames, sort).map((entry) => entry.name)], names, sort);
  }

  // O opens LIST; the sort row changes the global setting and the list.
  pressKey(harness, 'o');
  assert.equal(harness.api.isScreenOpen('game-menu'), true);
  assert.equal(harness.api.state.gameMenu.section, 'list');
  assert.match(screenRowTexts(harness)[0], /^SORT ◀ LIST ORDER ▶/);
  pressKey(harness, 'ArrowRight');
  await harness.api.state.settingsSaveChain;
  assert.match(harness.settingsServer.text, /^global\.list\.sort=name$/m);
  assert.deepEqual(listNames(harness), ['alpha', 'Mu', 'Zeta']);
  pressKey(harness, 'o');
  assert.equal(harness.api.isScreenOpen(), false, 'O closes LIST');

  // On a card LIST ORDER is the card's order; NAME applies there too.
  await openCard(harness, 'auto-lastplayed');
  assert.deepEqual([...listNames(harness)], ['alpha', 'Mu'], 'the global NAME sort');
  harness.api.state.settings.entries = harness.api.state.settings.entries.filter((entry) => entry.key !== 'list.sort');
  await openCard(harness, 'auto-lastplayed');
  assert.deepEqual([...listNames(harness)], ['Mu', 'alpha'], 'LIST ORDER: newest first');
});

// Recognised files: what the server says of each path, and what was asked.
function recognizer(known) {
  const asked = [];
  const recognize = async (paths) => {
    asked.push(...paths);
    return Object.fromEntries(paths.map((romPath) => [romPath, known[romPath] || null]));
  };
  return { asked, recognize };
}

test('the GENRE filter has one set of names, from the recognised games and the gamelist', async () => {
  const { asked, recognize } = recognizer({
    '/games/roms/A/Plain.zip': { by: 'name', name: 'Plain', genre: 'Puzzle', players: 4 },
    '/games/roms/A/Sonic.zip': { by: 'crc', name: 'Sonic', genre: 'Action', players: 1 },
    '/games/roms/A/Race.zip': { by: 'title', name: null, genre: 'Racing', players: null },
  });
  const harness = await collectionHarness({
    recognize,
    games: {
      A: [
        game('Plain', { romPath: '/games/roms/A/Plain.zip', genre: null, players: null }),
        game('Sonic', { romPath: '/games/roms/A/Sonic.zip', genre: 'Platform / Run & Jump-Platform', players: '1' }),
        game('Race', { romPath: '/games/roms/A/Race.zip', genre: 'Sports', players: '2' }),
        game('Arcade', { romPath: '/games/roms/A/Arcade.zip', genre: "Beat'em Up-Fighting-Fighting / 2.5D" }),
        game('Odd', { romPath: '/games/roms/A/Odd.zip', genre: 'Xyzzy' }),
      ],
    },
  });
  const named = (name) => harness.api.state.activeGames.find((entry) => entry.name === name);
  assert.equal(asked.length, 5, 'every game of the list, once');
  // The panel is filled where the gamelist says nothing, else left alone.
  const meta = () => harness.elements.get('es-game-meta').innerHTML;
  assert.match(meta(), /Puzzle/);
  assert.match(meta(), /1-4/);
  harness.api.selectGame(named('Race'));
  assert.match(meta(), /Sports/);
  assert.equal(named('Race').genre, 'Sports', "the gamelist's own fields stay");

  pressKey(harness, 'o');
  const row = selectScreenRow(harness, /^GENRE/);
  const values = [];
  for (let step = 0; step < 5; step++) {
    values.push(/◀ (.*) ▶/.exec(screenRowTexts(harness)[row])[1]);
    pressKey(harness, 'ArrowRight');
  }
  assert.deepEqual(values, ['ALL', "BEAT'EM UP", 'PLATFORM', 'PUZZLE', 'RACING']);
  harness.api.setListFilter('genre', 'Platform');
  assert.deepEqual(listNames(harness), ['Sonic']);
  harness.api.setListFilter('genre', null);
  harness.api.setListFilter('players', '1-4');
  assert.deepEqual(listNames(harness), ['Plain']);
});

test('games are recognised once, when a list with them opens, and a set filter follows', async () => {
  const wait = deferred();
  const known = recognizer({ '/games/roms/A/Mu.zip': { by: 'name', name: 'Mu', genre: 'Puzzle', players: 1 } });
  const harness = await collectionHarness({
    games: listGames(),
    recognize: async (paths) => { await wait.promise; return known.recognize(paths); },
  });
  harness.api.setListFilter('genre', 'Shooter');
  assert.deepEqual(listNames(harness), ['Zeta', 'Mu'], "the gamelist's genres work before the answer");
  wait.resolve();
  await flushAsync(10);
  assert.deepEqual(listNames(harness), ['Zeta']);
  assert.ok(known.asked.every((romPath) => romPath.startsWith('/games/roms/A/')), 'not the systems not opened');
  // ALL GAMES lists both systems: only the other one is asked about.
  known.asked.length = 0;
  await openCard(harness, 'auto-allgames');
  await flushAsync(10);
  assert.deepEqual(known.asked, ['/games/roms/B/Beta.zip']);
  known.asked.length = 0;
  await openCard(harness, 'A');
  assert.deepEqual(known.asked, []);
});

test('the preview plays on when the recognised games come', async () => {
  const wait = deferred();
  const harness = await collectionHarness({ games: listGames(), recognize: async () => { await wait.promise; return {}; } });
  const before = harness.api.state.mediaGeneration;
  wait.resolve();
  await flushAsync(10);
  assert.equal(harness.api.state.mediaGeneration, before);
});

test("without an answer the gamelist's genres stay, and the next list asks again", async () => {
  let calls = 0;
  const harness = await collectionHarness({ games: listGames(), recognize: async () => { calls++; throw new Error('down'); } });
  harness.api.setListFilter('genre', 'Platform');
  assert.deepEqual(listNames(harness), ['alpha']);
  assert.equal(calls, 1);
  await openCard(harness, 'B');
  await openCard(harness, 'A');
  assert.equal(calls, 3);
});

// A and B in ALL SYSTEMS' three groups, with the genre cards on.
const GENRE_CARDS_ON = 'global.collections.show.genres=true\nglobal.collections.position=end\n';
const GENRE_CARD_IDS = ['action', 'adventure', 'beatemup', 'fight', 'platform', 'puzzle', 'racedriving', 'roleplayings',
  'shootemup', 'shooter', 'sports', 'strategy', 'at2players'].map((name) => `auto-${name}`);

test('the genre cards are off by default; one setting adds them after the other cards', async () => {
  const ids = (harness) => [...harness.api.state.systems.map((system) => system.id)];
  const off = await collectionHarness({ games: listGames() });
  assert.ok(!ids(off).some((id) => GENRE_CARD_IDS.includes(id)));
  const on = await collectionHarness({
    games: listGames(),
    settingsText: GENRE_CARDS_ON,
    collections: { version: 1, collections: [{ id: 'mine', name: 'Mine', games: [['A', '/games/roms/A/Mu.zip']] }] },
  });
  assert.deepEqual(ids(on), ['A', 'B', 'auto-allgames', 'auto-neverplayed', 'custom-mine', ...GENRE_CARD_IDS]);

  // ALL SYSTEMS: a heading of their own, and the tiles in the entries' order.
  pressKey(on, 'b');
  const { systemPicker } = on.api;
  assert.deepEqual([...systemPicker.entries.map((entry) => entry.id)], ids(on));
  const body = on.elements.get('es-screen').children[1];
  assert.deepEqual([...body.children.filter((child) => child.className === 'es-picker-title').map((child) => child.textContent)], ['COLLECTIONS', 'GENRES']);
  assert.equal(body.children.at(-1).children.length, GENRE_CARD_IDS.length);
  assert.equal(body.children.at(-1).children[0], systemPicker.tiles[5]);
});

test('GENRE CARDS in SETTINGS adds and removes the genre cards at once', async () => {
  const harness = await collectionHarness({ games: listGames(), settingsText: 'global.collections.position=end\n' });
  const genreCards = () => harness.api.state.systems.filter((system) => GENRE_CARD_IDS.includes(system.id)).length;
  await openSettings(harness, 'collections');
  const row = selectScreenRow(harness, /^GENRE CARDS/);
  assert.match(screenRowTexts(harness)[row], /◀ OFF ▶/);
  pressKey(harness, 'ArrowRight');
  await harness.api.state.settingsSaveChain;
  assert.equal(genreCards(), 13);
  assert.match(harness.settingsServer.text, /^global\.collections\.show\.genres=true$/m);
  pressKey(harness, 'ArrowRight');
  await harness.api.state.settingsSaveChain;
  assert.equal(genreCards(), 0);
});

test('every genre of a card is one of the known names, and has its logo', () => {
  const Genres = require('../system/js/genres.js');
  const source = fs.readFileSync(path.join(__dirname, '../system/js/collectionCards.js'), 'utf8');
  const cards = [...source.matchAll(/id: '(auto-\w+)', label: .*?, genre: (?:'([^']*)'|"([^"]*)"|null)/g)];
  assert.deepEqual(cards.map((card) => card[1]), GENRE_CARD_IDS);
  for (const [, id, single, double] of cards) {
    const genre = single || double;
    assert.ok(id === 'auto-at2players' ? !genre : Genres.NAMES.includes(genre), id);
    assert.ok(fs.existsSync(path.join(__dirname, `../system/themes/default/systems_data/logo/${id}.svg`)), id);
  }
});

test("a genre card has every system's games of the genre, by file or by gamelist", async () => {
  const { asked, recognize } = recognizer({
    '/games/roms/A/Zeta.zip': { by: 'name', name: 'Zeta', genre: 'Fighting', players: 2 },
    '/games/roms/B/Beta.zip': { by: 'crc', name: 'Beta', genre: null, players: 1 },
    '/games/roms/B/Solo.zip': { by: 'crc', name: 'Solo', genre: 'Puzzle', players: 1 },
  });
  const harness = await collectionHarness({
    recognize,
    settingsText: GENRE_CARDS_ON,
    games: {
      A: [
        game('Zeta', { romPath: '/games/roms/A/Zeta.zip', genre: null, players: null }),
        game('alpha', { romPath: '/games/roms/A/alpha.zip', genre: 'Platform', players: '1' }),
      ],
      B: [
        game('Solo', { romPath: '/games/roms/B/Solo.zip', genre: null, players: null }),
        game('Beta', { romPath: '/games/roms/B/Beta.zip', genre: 'Fighting / 2D', players: '1-4' }),
      ],
    },
  });
  // A was asked about when it opened; the card waits for that and asks for B.
  await openCard(harness, 'auto-fight');
  assert.deepEqual(rowTitles(harness), ['Beta · B', 'Zeta · A']);
  await openCard(harness, 'auto-at2players');
  assert.deepEqual(rowTitles(harness), ['Beta · B', 'Zeta · A']);
  await openCard(harness, 'auto-puzzle');
  assert.deepEqual(rowTitles(harness), ['Solo · B']);
  await openCard(harness, 'auto-strategy');
  assert.match(harness.elements.get('es-sidebar-list').innerHTML, /NO GAMES OF THIS GENRE/);
  assert.equal(asked.length, 4, 'each file once');
});

test('a genre card waits for games that are being recognised, and works without an answer', async () => {
  const wait = deferred();
  const known = recognizer({ '/games/roms/A/Mu.zip': { by: 'name', name: 'Mu', genre: 'Puzzle', players: 1 } });
  const harness = await collectionHarness({
    games: listGames(), settingsText: GENRE_CARDS_ON, recognize: async (paths) => { await wait.promise; return known.recognize(paths); },
  });
  await openCard(harness, 'auto-puzzle');
  assert.match(harness.elements.get('es-sidebar-list').innerHTML, /Checking the whole library/);
  wait.resolve();
  await flushAsync(20);
  assert.deepEqual(rowTitles(harness), ['Mu · A']);
  assert.equal(new Set(known.asked).size, known.asked.length, 'no file twice');

  const down = await collectionHarness({
    games: listGames(), settingsText: GENRE_CARDS_ON, recognize: async () => { throw new Error('down'); },
  });
  await openCard(down, 'auto-platform');
  assert.ok(rowTitles(down).includes('alpha · A'), "the gamelist's genres");
});

test('LIBRARY HEALTH counts the genres and the recognised games, and names the systems without', async () => {
  const { recognize } = recognizer({
    '/games/roms/A/Zeta.zip': { by: 'crc', name: 'Zeta', genre: 'Fighting', players: 2 },
    '/games/roms/A/alpha.zip': { by: 'title', name: null, genre: 'Puzzle', players: null },
  });
  const bare = (system, name) => game(name, { romPath: `/games/roms/${system}/${name}.zip`, genre: null });
  const games = () => ({ A: [bare('A', 'Zeta'), bare('A', 'alpha'), bare('A', 'Odd')], B: [bare('B', 'Beta'), bare('B', 'Mu')] });
  const text = async (options) => {
    const harness = await collectionHarness({ games: games(), ...options });
    const report = await harness.api.collectLibraryHealth();
    return collectElementText(harness.api.renderLibraryHealth(report));
  };
  const some = await text({
    recognize,
    recognizeCounts: (paths) => (paths[0].includes('/A/') ? { withData: paths.length, notDownloaded: 1 } : {}),
  });
  assert.match(some, /2 OF 5 GAMES HAVE A GENRE/);
  assert.match(some, /1 OF 3 CONSOLE GAMES RECOGNISED BY THEIR FILE/, 'a title alone does not identify a game');
  assert.match(some, /B: 2 OF 2 WITHOUT A GENRE/);
  assert.doesNotMatch(some, /A: 1 OF 3/, 'most games of A have one');
  assert.match(some, /1 FILE NOT DOWNLOADED FROM THE CLOUD/);
  assert.doesNotMatch(some, /COULD NOT BE CHECKED/);

  const down = await text({ recognize: async () => { throw new Error('down'); } });
  assert.match(down, /0 OF 5 GAMES HAVE A GENRE/);
  assert.match(down, /SOME GAMES COULD NOT BE CHECKED/);
  assert.doesNotMatch(down, /CONSOLE GAME/);
  assert.doesNotMatch(await text({ games: { A: [], B: [] } }), /GENRE/);
});

test('LIBRARY HEALTH says how many games have cheats', async () => {
  const bare = (system, name) => game(name, { romPath: `/games/roms/${system}/${name}.zip` });
  const asked = [];
  const text = async (counts) => {
    const harness = await collectionHarness({
      games: { A: [bare('A', 'Zeta'), game('Demo', { romPath: '/games/demo/roms/A/Demo.zip' })], B: [bare('B', 'Beta')] },
      countCheats: (paths) => {
        asked.push([...paths]);
        return { available: true, folderMissing: false, games: 2, withCheats: 1, withVersions: 0, ...counts };
      },
    });
    return collectElementText(harness.api.renderLibraryHealth(await harness.api.collectLibraryHealth()));
  };
  const some = await text({});
  assert.deepEqual(asked.flat().sort(), ['/games/roms/A/Zeta.zip', '/games/roms/B/Beta.zip'], 'not the demo');
  assert.match(some, /1 OF 2 GAMES HAVE CHEATS/);
  assert.doesNotMatch(some, /CHOOSE A VERSION|CHEATS FOLDER/);
  assert.match(await text({ withVersions: 1 }), /1 MORE WHEN YOU CHOOSE A VERSION IN THE PAUSE MENU/);
  assert.match(await text({ folderMissing: true }), /HAVE CHEATS[^]*THE CHEATS FOLDER CANNOT BE READ/);
  assert.match(await text({ available: false }), /NO CHEATS YET[^]*INSTALLS THEM OR USES A FOLDER YOU HAVE/);
  assert.match(await text({ available: false, folderMissing: true }), /NO CHEATS YET[^]*CANNOT BE READ/);
  assert.doesNotMatch(await text({ games: 0 }), /CHEATS/, 'no system takes cheats');
});

test('demo games are not asked about', async () => {
  const { asked, recognize } = recognizer({});
  await collectionHarness({ recognize, games: { A: [game('Demo', { romPath: '/games/demo/roms/A/Demo.zip', genre: 'Puzzle' })] } });
  assert.deepEqual(asked, []);
});

test('LIST filters narrow the card for the session, show in the title and clear', async () => {
  const harness = await collectionHarness({
    games: listGames(),
    favoriteKeys: [JSON.stringify(['A', '/games/roms/A/Mu.zip'])],
  });
  const title = () => harness.elements.get('es-sidebar-title').textContent;
  pressKey(harness, 'o');
  const genreRow = selectScreenRow(harness, /^GENRE/);
  assert.match(screenRowTexts(harness)[genreRow], /◀ ALL ▶/);
  pressKey(harness, 'ArrowRight'); // PLATFORM (values sorted), then SHOOTER
  pressKey(harness, 'ArrowRight');
  assert.match(screenRowTexts(harness)[genreRow], /◀ SHOOTER ▶/);
  assert.deepEqual(listNames(harness), ['Zeta', 'Mu']);
  assert.equal(title(), 'FILTERED · 2 / 3');
  assert.match(screenText(harness), /LIST\s*1/, 'the LIST section counts the filters');

  selectScreenRow(harness, /^YEAR FROM/);
  pressKey(harness, 'ArrowRight');
  assert.deepEqual(listNames(harness), ['Zeta'], 'a year filter leaves out games without a year');
  assert.equal(harness.api.state.activeGame.name, 'Zeta');
  assert.equal(harness.api.state.gameMenu.game.name, 'Zeta', 'the menu follows the selected game');

  selectScreenRow(harness, /^FAVORITES ONLY/);
  pressKey(harness, 'Enter');
  assert.deepEqual(listNames(harness), []);
  assert.equal(title(), 'FILTERED · 0 / 3');
  assert.match(harness.elements.get('es-sidebar-list').innerHTML, /No games match the filters/);
  assert.deepEqual(screenSectionIds(harness), ['list'], 'without a game only LIST remains');

  // Filters belong to the card: another card is not filtered, and they are
  // still here on return.
  pressKey(harness, 'Escape');
  await openCard(harness, 'B');
  assert.deepEqual(listNames(harness), ['Beta']);
  assert.equal(title(), '1 GAME');
  await openCard(harness, 'A');
  assert.equal(title(), 'FILTERED · 0 / 3');

  pressKey(harness, 'g');
  assert.deepEqual(screenSectionIds(harness), ['list']);
  selectScreenRow(harness, /^CLEAR FILTERS/);
  assert.match(screenRowTexts(harness).at(-1), /3 ON/);
  pressKey(harness, 'Enter');
  assert.deepEqual(listNames(harness), ['Zeta', 'alpha', 'Mu']);
  assert.equal(title(), '3 GAMES');
  assert.deepEqual(screenSectionIds(harness), ['saves', 'ingame', 'settings', 'info', 'collections', 'list']);
});

test('Shift+letter and the keyboard\'s JUMP key jump through the games of a letter', async () => {
  const harness = await collectionHarness({
    games: { A: ['Axe', 'Bomb', 'Arrow', '1942', 'Ant'].map((name) => game(name, { romPath: `/games/roms/A/${name}.zip` })), B: [] },
  });
  const selected = () => harness.api.state.activeGame.name;
  assert.equal(selected(), 'Axe');
  pressKey(harness, 'A', { shiftKey: true });
  assert.equal(selected(), 'Arrow', 'the next game with that letter');
  pressKey(harness, 'A', { shiftKey: true });
  assert.equal(selected(), 'Ant');
  pressKey(harness, 'A', { shiftKey: true });
  assert.equal(selected(), 'Axe', 'wraps around');
  pressKey(harness, 'F', { shiftKey: true });
  assert.equal(selected(), 'Axe', 'no game with F: nothing moves');
  assert.deepEqual(harness.favoriteCalls, [], 'Shift+F is not the Favorite shortcut');

  harness.api.openSearchKeyboard();
  const keyboardKey = (label) => findNodes(harness.elements.get('es-screen'), (node) => node.dataset?.key === label)[0];
  keyboardKey('JUMP').click();
  assert.match(screenText(harness), /JUMP TO/);
  keyboardKey('B').click();
  assert.equal(selected(), 'Bomb');
  keyboardKey('1').click();
  assert.equal(selected(), '1942', 'a digit finds a game starting with a digit');
  assert.equal(harness.elements.get('es-search-input').value, '', 'jumping types nothing');
  keyboardKey('JUMP').click();
  keyboardKey('B').click();
  assert.equal(harness.elements.get('es-search-input').value, 'b', 'JUMP off: the keys type again');
});

test('a search that finds nothing on a system card runs on ALL GAMES', async () => {
  const harness = await collectionHarness({ games: listGames() });
  const input = harness.elements.get('es-search-input');
  input.value = 'beta';
  harness.api.applySearch('beta');
  assert.match(harness.elements.get('es-sidebar-list').innerHTML, /No matching games/);
  const action = findNodes(harness.elements.get('es-sidebar-list'), hasClass('es-sidebar-action'))[0];
  assert.equal(action.textContent, 'SEARCH ALL GAMES');

  harness.api.activateCurrentAction('keyboard'); // Enter with nothing selected
  await flushAsync(12);
  const { state } = harness.api;
  assert.equal(state.systems[state.currentIndex].id, 'auto-allgames');
  assert.equal(input.value, 'beta');
  assert.deepEqual(listNames(harness), ['Beta']);
  assert.equal(state.activeGame.name, 'Beta');

  // On ALL GAMES itself there is nowhere further to search.
  input.value = 'nothing';
  harness.api.applySearch('nothing');
  assert.equal(findNodes(harness.elements.get('es-sidebar-list'), hasClass('es-sidebar-action')).length, 0);

  // With the card filtered, the message says the search ran on the filtered games.
  harness.api.setListFilter('genre', 'Shooter');
  assert.match(harness.elements.get('es-sidebar-list').innerHTML, /among the filtered ones/);
});

// ---------- Phase 7.2b: custom collections ----------

function shmups(games = []) {
  return { version: 1, collections: [{ id: 'aaa111', name: 'SHMUPS', games }] };
}

async function openGameMenuSection(harness, id) {
  if (!harness.api.isScreenOpen('game-menu')) pressKey(harness, 'g');
  await flushAsync();
  for (let step = 0; step < 6 && harness.api.state.gameMenu.section !== id; step++) pressKey(harness, 'PageDown');
  assert.equal(harness.api.state.gameMenu.section, id);
}

test('custom collections are cards after the automatic ones, list their games by name and hide when empty', async () => {
  const collections = {
    version: 1,
    collections: [
      { id: 'aaa111', name: 'SHMUPS', games: [['A', '/games/roms/A/Zeta.zip'], ['B', '/games/roms/B/Beta.zip'], ['A', '/games/roms/A/Gone.zip']] },
      { id: 'bbb222', name: 'EMPTY', games: [] },
    ],
  };
  const harness = await collectionHarness({ games: collectionGames(), collections });
  assert.deepEqual([...harness.api.state.systems.map((system) => system.id)],
    ['auto-allgames', 'auto-neverplayed', 'custom-aaa111', 'A', 'B'], 'EMPTY is hidden like any empty card');
  await openCard(harness, 'custom-aaa111');
  assert.deepEqual(rowTitles(harness), ['Beta · B', 'Zeta · A'], 'by name; a removed game is left out');

  const shown = await collectionHarness({ games: collectionGames(), collections, settingsText: 'global.collections.hideEmpty=false\n' });
  await openCard(shown, 'custom-bbb222');
  assert.match(shown.elements.get('es-sidebar-list').innerHTML, /NO GAMES YET — ADD ONE IN ITS GAME MENU/);
});

test('the GAME MENU puts the game in collections and creates, renames and deletes them', async () => {
  const harness = await collectionHarness({ games: collectionGames(), collections: shmups() });
  const doc = () => harness.collectionsServer.doc;
  assert.equal(harness.api.state.activeGame.name, 'Zeta');
  await openGameMenuSection(harness, 'collections');
  assert.match(screenRowTexts(harness)[0], /^SHMUPS ◀ OUT ▶/);
  assert.match(screenRowTexts(harness)[1], /^NEW COLLECTION/);

  pressKey(harness, 'ArrowRight');
  await harness.api.state.customCollections.saving;
  assert.deepEqual(doc().collections[0].games, [['A', '/games/roms/A/Zeta.zip']]);
  assert.match(screenRowTexts(harness)[0], /◀ IN ▶/);

  // NEW COLLECTION: the keyboard takes a name, Enter creates it with the game.
  selectScreenRow(harness, /^NEW COLLECTION/);
  pressKey(harness, 'Enter');
  assert.equal(harness.api.isScreenOpen('search-keyboard'), true);
  for (const letter of 'rpg') pressKey(harness, letter);
  pressKey(harness, 'Enter');
  await harness.api.state.customCollections.saving;
  await flushAsync();
  assert.deepEqual(doc().collections.map((collection) => [collection.name, collection.games]),
    [['SHMUPS', [['A', '/games/roms/A/Zeta.zip']]], ['RPG', [['A', '/games/roms/A/Zeta.zip']]]]);
  assert.equal(harness.api.isScreenOpen('game-menu'), true, 'the menu comes back');
  assert.equal(harness.api.state.gameMenu.section, 'collections');
  assert.match(screenRowTexts(harness)[harness.api.state.gameMenu.row], /^RPG ◀ IN ▶/);
  const rpgCard = `custom-${doc().collections[1].id}`;
  assert.ok(harness.api.state.systems.some((system) => system.id === rpgCard), 'its card joins the carousel');

  // A name that exists keeps the keyboard open; Esc cancels.
  selectScreenRow(harness, /^NEW COLLECTION/);
  pressKey(harness, 'Enter');
  for (const letter of 'rpg') pressKey(harness, letter);
  pressKey(harness, 'Enter');
  assert.equal(harness.api.isScreenOpen('search-keyboard'), true);
  assert.match(harness.elements.get('es-status-text').textContent, /EXISTS ALREADY/);
  pressKey(harness, 'Escape');
  await flushAsync();
  assert.equal(harness.api.isScreenOpen('game-menu'), true);
  assert.equal(doc().collections.length, 2);

  // N renames the selected collection.
  selectScreenRow(harness, /^SHMUPS/);
  pressKey(harness, 'n');
  assert.match(screenText(harness), /RENAME COLLECTION\s*SHMUPS_/, 'the keyboard starts with the name');
  for (let i = 0; i < 6; i++) pressKey(harness, 'Backspace');
  for (const letter of 'stg') pressKey(harness, letter);
  pressKey(harness, 'Enter');
  await harness.api.state.customCollections.saving;
  await flushAsync();
  assert.deepEqual(doc().collections.map((collection) => collection.name), ['STG', 'RPG']);

  // Del twice deletes; its games stay in the library.
  selectScreenRow(harness, /^STG/);
  pressKey(harness, 'Delete');
  assert.match(screenRowTexts(harness)[0], /STG: PRESS AGAIN TO DELETE/);
  pressKey(harness, 'Delete');
  await harness.api.state.customCollections.saving;
  assert.deepEqual(doc().collections.map((collection) => collection.name), ['RPG']);
  assert.equal(harness.api.state.activeGames.length, 2);

  // Deleting the collection whose card is on show opens the first system.
  pressKey(harness, 'Escape');
  await openCard(harness, rpgCard);
  await openGameMenuSection(harness, 'collections');
  selectScreenRow(harness, /^RPG/);
  pressKey(harness, 'Delete');
  pressKey(harness, 'Delete');
  await harness.api.state.customCollections.saving;
  await flushAsync(12);
  assert.equal(harness.api.isScreenOpen(), false);
  assert.equal(harness.api.state.systems[harness.api.state.currentIndex].id, 'A');
  assert.equal(harness.api.state.systems.some((system) => system.id === rpgCard), false);
});

test('a damaged collections file is reported and changes nothing', async () => {
  const harness = await collectionHarness({ games: collectionGames(), collectionsReadError: 'Collections file is damaged or of an unknown version' });
  await openGameMenuSection(harness, 'collections');
  assert.deepEqual(screenRowTexts(harness), ['COLLECTIONS UNAVAILABLE —']);
  pressKey(harness, 'Enter');
  assert.equal(harness.collectionsServer.puts.length, 0);
  assert.match(harness.api.state.customCollections.readError, /damaged/, 'LIBRARY HEALTH reports it (SETTINGS section)');
});

test('exported library data carries the collections and an import merges them', async () => {
  const harness = await collectionHarness({
    games: collectionGames(),
    collections: shmups([['A', '/games/roms/A/Zeta.zip']]),
    realLibraryState: true,
    localStorage: new FakeLocalStorage(),
  });
  const exported = {
    version: 3,
    selection: null,
    games: {},
    collections: {
      version: 1,
      collections: [
        { id: 'zzz999', name: 'shmups', games: [['B', '/games/roms/B/Beta.zip']] },
        { id: 'ccc333', name: 'PUZZLE', games: [['A', '/games/roms/A/alpha.zip']] },
      ],
    },
  };
  assert.equal(await harness.api.importLibraryDataText(JSON.stringify(exported)), true);
  await harness.api.state.customCollections.saving;
  assert.deepEqual(harness.collectionsServer.doc.collections.map((collection) => [collection.name, collection.games.length]),
    [['SHMUPS', 2], ['PUZZLE', 1]]);
  assert.ok(harness.api.state.systems.some((system) => system.id === 'custom-ccc333'));
});

test('an import says IMPORTED only for what reached the settings folder', async () => {
  // The library state file cannot be written.
  const failing = createHarness({
    realLibraryState: true,
    localStorage: new FakeLocalStorage(),
    serverLibraryState: stateWith({}),
    libraryStatePutFails: true,
    console: QUIET_CONSOLE,
  });
  await failing.api.loadLibraryState();
  const exported = stateWith({ [gameKey('nes', ROM_A)]: { systemId: 'nes', romPath: ROM_A, favorite: true } });
  assert.equal(await failing.api.importLibraryDataText(JSON.stringify(exported)), false);
  assert.match(failing.elements.get('es-status-text').textContent, /NOT SAVED TO THE settings\/ FOLDER/);

  // The library state is saved, its collections are not.
  const harness = await collectionHarness({
    games: collectionGames(),
    collections: shmups([['A', '/games/roms/A/Zeta.zip']]),
    collectionsPutFails: true,
    realLibraryState: true,
    localStorage: new FakeLocalStorage(),
    console: QUIET_CONSOLE,
  });
  const withCollections = {
    version: 3, selection: null, games: {},
    collections: { version: 1, collections: [{ id: 'ccc333', name: 'PUZZLE', games: [['A', '/games/roms/A/alpha.zip']] }] },
  };
  assert.equal(await harness.api.importLibraryDataText(JSON.stringify(withCollections)), false);
  assert.match(harness.elements.get('es-status-text').textContent, /COLLECTIONS COULD NOT BE SAVED/);
});

// ---------- Phase 7.2c: 1G1R grouping ----------

function versionGames() {
  return {
    A: [
      game('Hero (Japan)', { romPath: '/games/roms/A/Hero (Japan).zip' }),
      game('Hero (Europe) (Rev 1)', { romPath: '/games/roms/A/Hero (Europe) (Rev 1).zip' }),
      game('Hero (USA)', { romPath: '/games/roms/A/Hero (USA).zip' }),
      game('Hero (Europe)', { romPath: '/games/roms/A/Hero (Europe).zip' }),
      game('Solo', { romPath: '/games/roms/A/Solo.zip' }),
      // A scraped gamelist: clean names, the tags only in the file names.
      game('Racer', { romPath: '/games/roms/A/Racer (Europe).zip' }),
      game('Racer', { romPath: '/games/roms/A/Racer (USA) [!].zip' }),
    ],
    B: [game('Hero (USA)', { romPath: '/games/roms/B/Hero (USA).zip' })],
  };
}

test('1G1R is off by default; on, a group shows one version with its count', async () => {
  const harness = await collectionHarness({ games: versionGames() });
  assert.equal(harness.api.state.filteredGames.length, 7, 'off: every version is a row');

  pressKey(harness, 'o');
  selectScreenRow(harness, /^GROUP VERSIONS/);
  pressKey(harness, 'ArrowRight');
  await harness.api.state.settingsSaveChain;
  assert.match(harness.settingsServer.text, /^global\.library\.group=true$/m);
  assert.deepEqual(rowTitles(harness), ['Hero (USA) · 4 VERSIONS', 'Solo', 'Racer · 2 VERSIONS']);
  assert.equal(harness.api.state.filteredGames[2].romPath, '/games/roms/A/Racer (USA) [!].zip', 'tags from the file name');

  // The preferred region decides; then the highest revision.
  selectScreenRow(harness, /^PREFERRED REGION/);
  pressKey(harness, 'ArrowRight');
  await harness.api.state.settingsSaveChain;
  assert.equal(rowTitles(harness)[0], 'Hero (Europe) (Rev 1) · 4 VERSIONS');

  // On a collection card groups stay within a system.
  pressKey(harness, 'Escape');
  await openCard(harness, 'auto-allgames');
  assert.deepEqual(rowTitles(harness).filter((title) => title.startsWith('Hero')),
    ['Hero (Europe) (Rev 1) · A · 4 VERSIONS', 'Hero (USA) · B']);
});

test('the last played version stands for its group, and VERSIONS picks another', async () => {
  const harness = await collectionHarness({
    games: versionGames(),
    settingsText: 'global.library.group=true\n',
    libraryRecords: [{ systemId: 'A', romPath: '/games/roms/A/Hero (Japan).zip', playCount: 1, lastPlayed: 500 }],
  });
  assert.equal(rowTitles(harness)[0], 'Hero (Japan) · 4 VERSIONS');
  assert.equal(harness.api.state.activeGame.name, 'Hero (Japan)');

  pressKey(harness, 'g');
  await flushAsync();
  assert.deepEqual(screenSectionIds(harness), ['saves', 'ingame', 'versions', 'settings', 'info', 'collections', 'list']);
  await openGameMenuSection(harness, 'versions');
  assert.deepEqual(screenRowTexts(harness), [
    'HERO (JAPAN) SHOWN', 'HERO (EUROPE) (REV 1) CHOOSE', 'HERO (USA) CHOOSE', 'HERO (EUROPE) CHOOSE',
  ]);
  selectScreenRow(harness, /^HERO \(USA\)/);
  pressKey(harness, 'Enter');
  await flushAsync();
  assert.equal(harness.api.state.activeGame.name, 'Hero (USA)');
  assert.equal(harness.api.state.gameMenu.game.name, 'Hero (USA)', 'the menu follows the chosen version');
  assert.equal(rowTitles(harness)[0], 'Hero (USA) · 4 VERSIONS');
  assert.match(screenRowTexts(harness)[2], /HERO \(USA\) SHOWN/);
  assert.equal(launchQuery(harness).get('rom'), '/games/roms/A/Hero (USA).zip', 'PLAY starts the shown version');

  // Grouping off: every version is a row again and VERSIONS goes away.
  await openGameMenuSection(harness, 'list');
  selectScreenRow(harness, /^GROUP VERSIONS/);
  pressKey(harness, 'ArrowRight');
  await harness.api.state.settingsSaveChain;
  assert.equal(harness.api.state.filteredGames.length, 7);
  assert.equal(screenSectionIds(harness).includes('versions'), false);
});

test('the plain version of a region comes before one with extra tags; a tagged file name keeps a scraped name in its group', async () => {
  const harness = await collectionHarness({
    games: {
      A: [
        game('ActRaiser (USA) (Arcade)', { romPath: '/games/roms/A/ActRaiser (USA) (Arcade).zip' }),
        game('ActRaiser (USA)', { romPath: '/games/roms/A/ActRaiser (USA).zip' }),
        game('Actraiser (Japan)', { romPath: '/games/roms/A/Actraiser (Japan).zip' }),
        // A scraped name without tags, the No-Intro name in the file.
        game('Hero Story : Special Title', { romPath: '/games/roms/A/Hero Story (Japan).zip' }),
        game('Hero Story (USA)', { romPath: '/games/roms/A/Hero Story (USA).zip' }),
        // An arcade set: the file name has no title worth grouping by.
        game('Fighter II (World)', { romPath: '/games/roms/A/fighter2.zip' }),
        game('Fighter II (Japan)', { romPath: '/games/roms/A/fighter2j.zip' }),
      ],
    },
    settingsText: 'global.library.group=true\n',
  });
  assert.deepEqual(rowTitles(harness), ['ActRaiser (USA) · 3 VERSIONS', 'Hero Story (USA) · 2 VERSIONS', 'Fighter II (World) · 2 VERSIONS']);

  // A region change keeps the group's row selected.
  harness.api.selectGame(harness.api.state.filteredGames[0], harness.api.state.systemGeneration);
  pressKey(harness, 'o');
  selectScreenRow(harness, /^PREFERRED REGION/);
  pressKey(harness, 'ArrowRight'); // EUROPE
  pressKey(harness, 'ArrowRight'); // JAPAN
  await harness.api.state.settingsSaveChain;
  pressKey(harness, 'Escape');
  assert.equal(rowTitles(harness)[0], 'Actraiser (Japan) · 3 VERSIONS');
  assert.equal(harness.api.state.activeGame.name, 'Actraiser (Japan)', 'the selection follows its group');
});

test('a remembered version that another stands for is shown at start', async () => {
  const harness = await collectionHarness({
    games: versionGames(),
    settingsText: 'global.library.group=true\n',
    savedSelection: { systemId: 'A', romPath: '/games/roms/A/Hero (Europe).zip' },
  });
  assert.equal(harness.api.state.activeGame.romPath, '/games/roms/A/Hero (Europe).zip');
  assert.equal(rowTitles(harness)[0], 'Hero (Europe) · 4 VERSIONS');
});

// ---------- Phase 7.3a: interface sounds ----------

test('interface sounds follow the launcher\'s operations and stay quiet in a game', async () => {
  const harness = await collectionHarness({ games: collectionGames(), audio: true });
  const { api } = harness;
  const played = () => [...api.uiSounds.played];
  pressKey(harness, 'ArrowDown');
  pressKey(harness, 'f');
  pressKey(harness, 'f');
  api.stepSystem(1);
  await flushAsync(12);
  pressKey(harness, 'm');
  api.uiSounds.lastMoveAt = -1000; // as if the last move was long ago
  pressKey(harness, 'ArrowDown');
  pressKey(harness, 'Escape');
  assert.deepEqual(played(), ['move', 'favoriteOn', 'favoriteOff', 'card', 'open', 'move', 'back']);

  // PLAY: the coin; nothing while the game runs.
  harness.elements.get('es-play-btn').click();
  assert.equal(played().at(-1), 'coin');
  const count = played().length;
  assert.equal(api.playUiSound('move', 99999), false);
  assert.equal(played().length, count);

  // One voice: a new sound stops the notes of the one before.
  const context = api.uiSounds.context;
  assert.ok(context.notes.slice(0, -2).every((note) => note.stops >= 1));
});

test('a held direction does not machine-gun the tick; the volume scales and 0 or OFF is silence', async () => {
  const harness = await collectionHarness({ games: collectionGames(), audio: true, settingsText: 'global.ui.soundVolume=100\n' });
  const { api } = harness;
  const peak = () => api.uiSounds.context.notes.at(-1).peak;
  assert.equal(api.playUiSound('move', 10000), true);
  const loud = peak();
  assert.equal(api.playUiSound('move', 10050), false, 'closer than 90 ms: skipped');
  assert.equal(api.playUiSound('move', 10150), true);
  assert.ok(Math.abs(peak() - loud * 0.6) < 1e-9, 'a run of moves is quieter');
  assert.equal(api.playUiSound('confirm'), true);
  assert.ok(Math.abs(peak() - 0.25) < 1e-9, 'full volume: a quarter of the output at most');

  const quiet = await collectionHarness({ games: collectionGames(), audio: true, settingsText: 'global.ui.soundVolume=0\n' });
  assert.equal(quiet.api.playUiSound('confirm'), false);
  const off = await collectionHarness({ games: collectionGames(), audio: true, settingsText: 'global.ui.sounds=false\n' });
  assert.equal(off.api.playUiSound('confirm'), false);
  const none = await collectionHarness({ games: collectionGames() });
  assert.equal(none.api.playUiSound('confirm'), false, 'no Web Audio: nothing, no error');
});

test('a refused PLAY bonks; a leftover ui.language line is ignored without an issue', async () => {
  const harness = await collectionHarness({
    games: collectionGames(),
    audio: true,
    settingsText: 'global.ui.language=en\n',
    bios: deferred(),
  });
  await openCard(harness, 'B'); // its BIOS check never answers: PLAY stays disabled
  assert.equal(harness.elements.get('es-play-btn').disabled, true);
  harness.api.activateCurrentAction('keyboard');
  assert.equal(harness.api.uiSounds.played.at(-1), 'bonk');
  assert.deepEqual([...harness.api.state.settings.issues], []);
  assert.equal(SettingsSchema.getDefinition('ui.language'), null);
});

// ---------- Phase 7.3b: statistics ----------

test('T opens STATISTICS in SETTINGS with totals, months, systems and top games', async () => {
  const now = Date.now();
  const thisMonth = `${new Date(now).getFullYear()}-${String(new Date(now).getMonth() + 1).padStart(2, '0')}`;
  const harness = await collectionHarness({
    games: collectionGames(),
    favoriteKeys: [JSON.stringify(['B', '/games/roms/B/Beta.zip'])],
    libraryRecords: [
      { systemId: 'A', romPath: '/games/roms/A/Zeta.zip', playCount: 3, lastPlayed: now - 1000, playTime: 4000, months: { [thisMonth]: [3, 4000] } },
      { systemId: 'B', romPath: '/games/roms/B/Beta.zip', playCount: 1, lastPlayed: now - 5000, playTime: 60 },
    ],
  });
  pressKey(harness, 't');
  await flushAsync(20);
  assert.equal(harness.api.isScreenOpen('settings'), true);
  assert.equal(harness.api.currentSettingsSection().id, 'statistics');
  assert.equal(harness.api.helpBarContext(), 'statistics');
  const text = screenText(harness);
  assert.match(text, /PLAY TIME 1 H 8 MIN · 4 PLAYS/);
  assert.match(text, /2 OF 4 GAMES PLAYED · 2 NEVER PLAYED/);
  assert.match(text, /1 FAVORITE/);
  assert.match(text, /THIS MONTH \([A-Z]+ \d{4}\): 1 H 7 MIN · 3 PLAYS/);
  assert.match(text, /MONTHLY TOTALS SINCE/);
  assert.match(text, /SYSTEMS A 1 H 7 MIN · 3 PLAYS B 1 MIN · 1 PLAY/);
  assert.match(text, /MOST PLAY TIME 1\. ZETA · A · 1 H 7 MIN 2\. BETA · B · 1 MIN/);
  const fills = findNodes(harness.elements.get('es-screen'), hasClass('es-stat-fill'));
  assert.deepEqual(fills.map((fill) => fill.style.width), ['100%', '2%']);

  pressKey(harness, 't');
  assert.equal(harness.api.isScreenOpen(), false, 'T closes it again');
});

test('without plays STATISTICS says so and that the monthly totals start with the next game', async () => {
  const harness = await collectionHarness({ games: collectionGames() });
  pressKey(harness, 't');
  await flushAsync(20);
  const text = screenText(harness);
  assert.match(text, /NO PLAYS YET — LAUNCH A GAME FIRST/);
  assert.match(text, /MONTHLY TOTALS START WITH YOUR NEXT GAME/);
});

// ---------- Phase 7.3c: the search grid ----------

function gridGames() {
  const games = Array.from({ length: 12 }, (_, index) => game(`Hero ${index + 1}`, {
    romPath: `/games/roms/A/Hero ${index + 1}.zip`,
    image: index === 0 ? '/games/roms/A/media/hero1.png' : null,
    thumbnail: index === 1 ? '/games/roms/A/media/hero2-box.png' : null,
  }));
  return { A: [...games, game('Villain', { romPath: '/games/roms/A/Villain.zip' })], B: [] };
}

function search(harness, query) {
  harness.elements.get('es-search-input').value = query;
  harness.api.applySearch(query);
}

test('a search that fits becomes a grid of artwork tiles; more results, no search or OFF stay a list', async () => {
  const harness = await collectionHarness({ games: gridGames(), helpBar: true });
  const list = harness.elements.get('es-sidebar-list');
  const tiles = () => findNodes(list, hasClass('es-game-tile'));
  search(harness, 'hero');
  assert.equal(hasClass('is-grid')(list), false, '12 results: more than 3 × 3');
  search(harness, 'hero 1');
  assert.deepEqual(harness.api.state.filteredGames.map((entry) => entry.name), ['Hero 1', 'Hero 10', 'Hero 11', 'Hero 12']);
  assert.equal(hasClass('is-grid')(list), true);
  assert.equal(list.style.gridTemplateColumns, 'repeat(3, minmax(0, 1fr))');
  assert.equal(tiles().length, 4);
  assert.equal(findNodes(tiles()[0], hasClass('es-game-tile-art'))[0].src, '/games/roms/A/media/hero1.png');
  assert.match(collectElementText(findNodes(tiles()[1], hasClass('es-game-tile-placeholder'))[0]), /Hero 10/, 'no artwork: the name');
  assert.equal(harness.api.helpBarContext(), 'search-grid');

  search(harness, 'hero 2');
  assert.equal(findNodes(tiles()[0], hasClass('es-game-tile-art'))[0].src, '/games/roms/A/media/hero2-box.png', 'the thumbnail (box) first');

  search(harness, '');
  assert.equal(hasClass('is-grid')(list), false, 'no search: the list');
  assert.equal(harness.api.helpBarContext(), 'launcher');

  const off = await collectionHarness({ games: gridGames(), settingsText: 'global.ui.searchGrid=false\n' });
  search(off, 'hero 1');
  assert.equal(hasClass('is-grid')(off.elements.get('es-sidebar-list')), false);
});

test('in the grid the arrows move between tiles and Esc or B clear the search', async () => {
  const harness = await collectionHarness({ games: gridGames(), gamepad: true });
  const { api } = harness;
  search(harness, 'hero 1');
  const selected = () => api.state.activeGame.name;
  const card = () => api.state.systems[api.state.currentIndex].id;
  assert.equal(selected(), 'Hero 1');
  pressKey(harness, 'ArrowRight');
  assert.equal(selected(), 'Hero 10');
  assert.equal(card(), 'A', '← → do not change the system in the grid');
  pressKey(harness, 'ArrowLeft');
  pressKey(harness, 'ArrowDown');
  assert.equal(selected(), 'Hero 12', '↓ one row (3 columns)');
  pressKey(harness, 'ArrowDown');
  assert.equal(selected(), 'Hero 12', 'below the last row nothing moves');
  pressKey(harness, 'ArrowUp');
  assert.equal(selected(), 'Hero 1');
  harness.gamepadActions.onRight();
  assert.equal(selected(), 'Hero 10', 'the D-pad too');

  // Typing keeps the focus in the search box: the grid still takes ← → ↑ ↓.
  harness.document.activeElement = harness.elements.get('es-search-input');
  assert.equal(pressKey(harness, 'ArrowRight'), true, 'the caret does not move');
  assert.equal(selected(), 'Hero 11');
  pressKey(harness, 'ArrowDown');
  assert.equal(selected(), 'Hero 11', 'no row below');
  pressKey(harness, 'ArrowLeft');
  assert.equal(selected(), 'Hero 10');
  harness.document.activeElement = null;

  pressKey(harness, 'Escape');
  assert.equal(harness.elements.get('es-search-input').value, '');
  assert.equal(api.state.gridColumns, 0);
  pressKey(harness, 'PageDown');
  assert.equal(card(), 'B', 'back in the list PgDn changes the system');

  await openCard(harness, 'A');
  search(harness, 'hero 1');
  harness.gamepadActions.onBack();
  assert.equal(harness.elements.get('es-search-input').value, '', 'B clears the search');
});

test('the grid fits the sidebar: 3 or 2 columns, as many rows as fit, else a list', async () => {
  const harness = await collectionHarness({ games: gridGames() });
  const list = harness.elements.get('es-sidebar-list');
  list.clientWidth = 558;
  list.clientHeight = 704;
  assert.deepEqual({ ...harness.api.searchGridLayout() }, { columns: 3, capacity: 9 });
  // A wide window gives the list more room: more columns, wider tiles.
  harness.window.innerWidth = 1920;
  list.clientWidth = 1026;
  list.clientHeight = 780;
  assert.equal(harness.api.searchGridLayout().columns, 5);
  harness.window.innerWidth = 2560;
  list.clientWidth = 1506;
  assert.equal(harness.api.searchGridLayout().columns, 6);
  harness.window.innerWidth = 1440;
  list.clientWidth = 578;
  assert.equal(harness.api.searchGridLayout().columns, 3);
  list.clientWidth = 300;
  list.clientHeight = 700;
  const narrow = harness.api.searchGridLayout();
  assert.equal(narrow.columns, 2);
  search(harness, 'hero 1');
  assert.equal(list.style.gridTemplateColumns, 'repeat(2, minmax(0, 1fr))');
  list.clientWidth = 200;
  assert.deepEqual({ ...harness.api.searchGridLayout() }, { columns: 0, capacity: 0 });
  search(harness, 'hero 1');
  assert.equal(hasClass('is-grid')(list), false, 'too narrow for tiles');

  // Wider again (a resize, a hidden tab shown): the grid comes back.
  assert.equal(harness.api.relayoutList(), false, 'same size: nothing to do');
  list.clientWidth = 558;
  assert.equal(harness.api.relayoutList(), true);
  assert.equal(list.style.gridTemplateColumns, 'repeat(3, minmax(0, 1fr))');
  assert.equal(harness.api.state.activeGame.name, 'Hero 1', 'the selection stays');
});

test('a grid view drawn while the sidebar had no room appears once it has', async () => {
  const harness = await collectionHarness({ games: { A: artGames('A', 10, 10), B: [] } });
  const list = harness.elements.get('es-sidebar-list');
  list.clientWidth = 24;
  list.clientHeight = 24;
  harness.api.applySearch('');
  assert.equal(harness.api.state.gridColumns, 0, 'a hidden tab: no room for tiles');
  list.clientWidth = 558;
  list.clientHeight = 704;
  assert.equal(harness.api.relayoutList(), true);
  assert.equal(harness.api.state.gridColumns, 3);
});

// ---------- Phase 7.3d: the grid view ----------

function artGames(prefix, count, withArt) {
  return Array.from({ length: count }, (_, index) => game(`${prefix} ${index + 1}`, {
    romPath: `/games/roms/${prefix}/${prefix} ${index + 1}.zip`,
    image: index < withArt ? `/games/roms/${prefix}/media/${index + 1}.png` : null,
  }));
}

// ---------- holding ↑ ↓: jumps (2026-12-05) ----------

test('a held jump lands on the next letter, at least a screen of games on', () => {
  const { api } = createHarness();
  const names = ['Alpha', 'Atlas', 'Axe', 'Bomb', 'Bravo', 'Cobra', '1942', 'Dig'];
  const games = names.map((name) => game(name));
  const initial = api.heldJumpGrouping('name');
  const jump = (index, delta, page = 1) => {
    const found = api.heldJumpTarget(games, index, delta, page, initial);
    return [found.index, found.label];
  };
  assert.deepEqual(jump(0, 1), [3, 'B']);
  assert.deepEqual(jump(3, 1), [5, 'C']);
  assert.deepEqual(jump(5, 1), [6, '#'], 'digits are #');
  assert.deepEqual(jump(7, 1), [7, 'D'], 'the end stays');
  assert.deepEqual(jump(4, -1), [3, 'B'], 'up: the start of this letter');
  assert.deepEqual(jump(3, -1), [0, 'A'], 'then the previous letter');
  assert.deepEqual(jump(0, 1, 5), [5, 'C'], 'a jump moves at least a screen');
  assert.deepEqual(jump(7, -1, 5), [2, 'A']);
  // YEAR: by year; the play-ordered sorts and cards: 1 % of the list.
  const years = ['1985', '1985', '1990', ''].map((year, index) => game(`G${index}`, { releaseDate: year ? `${year}0101T000000` : '' }));
  assert.equal(api.heldJumpTarget(years, 0, 1, 1, api.heldJumpGrouping('year')).label, '1990');
  assert.match(api.heldJumpTarget(years, 2, 1, 1, api.heldJumpGrouping('year')).label, /^[A-Z#]$/, 'without a year: its letter');
  const many = Array.from({ length: 1000 }, (_, index) => game(`G${index}`));
  assert.equal(api.heldJumpGrouping('playtime'), null);
  assert.deepEqual({ ...api.heldJumpTarget(many, 0, 1, 3, null) }, { index: 10, label: '1%' });
  assert.deepEqual({ ...api.heldJumpTarget(many, 0, 1, 30, null) }, { index: 30, label: '3%' });
  assert.equal(api.heldJumpGrouping('default', 'auto-lastplayed'), null, 'Last Played is by play');
  assert.equal(typeof api.heldJumpGrouping('default', 'auto-favorites'), 'function', 'Favorites is by name');
  assert.equal(typeof api.heldJumpGrouping('default', 'A'), 'function');
});

test('holding ↑ ↓ moves a row for 1.2 s, then jumps by letter 4 times a second with a label; Home and End reach the ends', async () => {
  const letters = 'ABCDEFGH';
  const games = [...letters].flatMap((letter) => Array.from({ length: 60 }, (_, index) => game(`${letter} ${String(index + 1).padStart(2, '0')}`, {
    romPath: `/games/roms/A/${letter}${index}.zip`,
    image: `/games/roms/A/media/${letter}${index}.png`,
  })));
  const harness = await collectionHarness({ games: { A: games, B: [] }, settingsText: 'global.list.sort=name\n' });
  const { api } = harness;
  assert.equal(api.state.gridColumns, 3);
  // A jump moves at least a screen: 10 rows of 3 before the list has a layout.
  const selected = () => api.state.activeGame.name;
  api.heldVerticalAction(1, false, 0);
  assert.equal(selected(), 'A 04', 'a row of three');
  api.heldVerticalAction(1, true, 1199);
  assert.equal(selected(), 'A 07');
  api.heldVerticalAction(1, true, 1200);
  assert.equal(selected(), 'B 01', 'the next letter');
  assert.equal(api.heldMove.label, 'B');
  const label = harness.elements.get('es-sidebar').children.find((node) => node.id === 'es-jump-label');
  assert.equal(label.textContent, 'B');
  assert.ok(label.classList.contains('visible'));
  assert.equal(label.classList.contains('is-long'), false, 'one character: the large size');
  api.heldVerticalAction(1, true, 1300);
  assert.equal(selected(), 'B 01', 'not before 0.25 s');
  api.heldVerticalAction(1, true, 1450);
  assert.equal(selected(), 'C 01');
  api.heldVerticalAction(-1, true, 1500);
  assert.equal(selected(), 'B 58', 'a new direction starts with rows');
  api.heldVerticalAction(1, false, 2000);
  assert.equal(selected(), 'C 01', 'a new press starts with rows');

  pressKey(harness, 'End');
  assert.equal(selected(), 'H 60');
  pressKey(harness, 'Home');
  assert.equal(selected(), 'A 01');
  pressKey(harness, 'ArrowDown');
  assert.equal(selected(), 'A 04', 'the keyboard moves a row');
});

test('sorted by rating, holding ↑ ↓ shows the rating of the game found, not a percentage (1.1)', async () => {
  const games = Array.from({ length: 300 }, (_, index) => game(`Game ${String(index).padStart(3, '0')}`, {
    romPath: `/games/roms/A/${index}.zip`,
    rating: index < 100 ? 0.85 : index < 200 ? 0.5 : 0,
  }));
  const harness = await collectionHarness({ games: { A: games, B: [] }, settingsText: 'global.list.sort=rating\n' });
  const { api } = harness;
  const list = api.state.filteredGames;
  const label = (index, sort) => ({ ...api.heldJumpLabel({ index, label: '34%' }, list, sort) });
  assert.deepEqual(label(0), { text: '4.3', star: true });
  assert.deepEqual(label(150), { text: '2.5', star: true });
  assert.deepEqual(label(299), { text: 'G', star: false }, 'without a rating: its letter');
  assert.deepEqual(label(0, 'playtime'), { text: '34%', star: false }, 'the other sorts as before');
  assert.equal(api.heldJumpLabel({ index: 0 }, [{ rating: 4.5 }], 'rating').text, '4.5', 'a gamelist that counts to 5');

  api.heldVerticalAction(1, false, 0);
  api.heldVerticalAction(1, true, 1200);
  const node = harness.elements.get('es-sidebar').children.find((child) => child.id === 'es-jump-label');
  assert.ok(node.classList.contains('is-long'));
  assert.equal(api.heldMove.label, '4.3');
  assert.equal(findNodes(node, (child) => child.className === 'es-jump-star').length, 1);
});

test('holding ↑ ↓ jumps only in a list of more than 250 games (the one on screen, after a search)', async () => {
  const listOf = (count) => Array.from({ length: count }, (_, index) => {
    const letter = 'ABCDEFGHIJ'[Math.floor(index / 30)];
    return game(`${letter} ${String(index).padStart(3, '0')}`, {
      romPath: `/games/roms/A/${index}.zip`,
      image: `/games/roms/A/media/${index}.png`,
    });
  });
  const hold = (api, until) => {
    api.heldVerticalAction(1, false, 0);
    for (let now = 50; now <= until; now += 50) api.heldVerticalAction(1, true, now);
  };

  const small = await collectionHarness({ games: { A: listOf(250), B: [] }, settingsText: 'global.list.sort=name\n' });
  hold(small.api, 2000);
  assert.equal(small.api.state.activeGame.name, 'E 123', 'a row of three each step: 41 steps');
  assert.equal(small.api.heldMove.label, '', 'no label');
  assert.equal(small.elements.get('es-sidebar').children.find((node) => node.id === 'es-jump-label'), undefined);

  const large = await collectionHarness({ games: { A: listOf(251), B: [] }, settingsText: 'global.list.sort=name\n' });
  hold(large.api, 1200);
  assert.ok(large.api.heldMove.label, 'one more game: the jump');

  // A search that leaves 250 or fewer moves by rows again.
  large.api.applySearch('C');
  const first = large.api.state.filteredGames.length;
  assert.ok(first <= 250);
  large.api.selectGame(large.api.state.filteredGames[0], large.api.state.systemGeneration);
  large.api.heldMove.label = '';
  hold(large.api, 1500);
  assert.equal(large.api.heldMove.label, '');
});

test('every scrolling area has the launcher\'s scrollbar colours, not the browser\'s white ones (1.1, Windows)', () => {
  const system = path.join(__dirname, '..', 'system');
  const css = fs.readFileSync(path.join(system, 'css', 'es.css'), 'utf8');
  assert.match(css, /\.es-body\{[^}]*scrollbar-color: var\(--card-red\)/, 'inherited by all of them');
  assert.match(css, /\.es-screen-sections\{[^}]*scrollbar-width: thin; overflow-x: hidden;/);
  assert.match(fs.readFileSync(path.join(system, 'player.html'), 'utf8'), /#states-list \{[^}]*scrollbar-color:/);
});

test('the jump label: a letter at 256 px, a longer label at 112 px, clear over a dimmed list', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'system', 'css', 'es.css'), 'utf8');
  assert.match(css, /\.es-jump-label\{[^}]*background: rgba\(10, 5, 20, 0\.75\);[^}]*font-size: 256px;[^}]*color: #fff;/);
  assert.match(css, /\.es-jump-label\.is-long\{ font-size: 112px; \}/);
  assert.match(css, /\.es-sidebar\{\n  position: relative;/);
});

test('list.view AUTO shows a grid where 70 % of the games have pictures; LIST, GRID and THIS SYSTEM override', async () => {
  const games = { A: artGames('A', 10, 7), B: artGames('B', 10, 6) };
  const harness = await collectionHarness({ games });
  const list = harness.elements.get('es-sidebar-list');
  const isGrid = () => hasClass('is-grid')(list);
  assert.equal(isGrid(), true, 'A: 7 of 10 have pictures');
  assert.equal(findNodes(list, hasClass('es-game-tile')).length, 10);
  assert.equal(harness.api.helpBarContext(), 'grid');
  await openCard(harness, 'B');
  assert.equal(isGrid(), false, 'B: 6 of 10');
  await openCard(harness, 'auto-allgames');
  assert.equal(isGrid(), false, 'ALL GAMES: 13 of 20');

  const forced = await collectionHarness({ games, settingsText: 'global.list.view=grid\nA.list.view=list\n' });
  assert.equal(hasClass('is-grid')(forced.elements.get('es-sidebar-list')), false, 'THIS SYSTEM: A forced to LIST');
  await openCard(forced, 'B');
  assert.equal(hasClass('is-grid')(forced.elements.get('es-sidebar-list')), true, 'global GRID');
  await openCard(forced, 'auto-allgames');
  assert.equal(hasClass('is-grid')(forced.elements.get('es-sidebar-list')), true, 'a card follows the global value');

  // The GAME MENU's LIST changes the global view at once.
  pressKey(harness, 'o');
  selectScreenRow(harness, /^VIEW/);
  pressKey(harness, 'ArrowRight'); // AUTO -> LIST
  await harness.api.state.settingsSaveChain;
  assert.match(harness.settingsServer.text, /^global\.list\.view=list$/m);
  pressKey(harness, 'Escape');
  await openCard(harness, 'A');
  assert.equal(isGrid(), false, 'LIST: a list even with pictures');
  search(harness, 'a 1');
  assert.equal(isGrid(), true, 'LIST still turns a search that fits into the search grid');
  assert.equal(harness.api.helpBarContext(), 'search-grid');
});

test('L1/R1 · PgUp/PgDn · , . change the system in a grid and in a list alike', async () => {
  const harness = await collectionHarness({ games: { A: artGames('A', 10, 10), B: artGames('B', 3, 0) }, gamepad: true });
  const { api } = harness;
  const card = () => api.state.systems[api.state.currentIndex].id;
  const selected = () => api.state.filteredGames.indexOf(api.state.activeGame);
  assert.equal(api.state.gridColumns, 3);
  pressKey(harness, 'ArrowRight');
  pressKey(harness, 'ArrowDown');
  assert.equal(selected(), 4);
  assert.equal(card(), 'A');
  pressKey(harness, 'PageDown');
  await flushAsync(12);
  assert.equal(card(), 'B', 'PgDn: the next system');
  assert.equal(api.state.gridColumns, 0, 'B has no pictures: a list');
  pressKey(harness, 'ArrowLeft');
  assert.equal(card(), 'B', 'in a list ← pages, the system stays');
  pressKey(harness, ',');
  await flushAsync(12);
  assert.equal(card(), 'A', ', is the previous system (a Mac keyboard has no PgUp)');
  harness.gamepadActions.onNextView();
  await flushAsync(12);
  assert.equal(card(), 'B', 'R1 in the grid');
  harness.gamepadActions.onPreviousView();
  await flushAsync(12);
  assert.equal(card(), 'A', 'L1 in the list');
});

// ---------- Phase 7.3e: virtual lists ----------

async function virtualHarness(games, options = {}) {
  const harness = await collectionHarness({ games, ...options });
  const list = harness.elements.get('es-sidebar-list');
  list.clientWidth = 558;
  list.clientHeight = 704;
  list.scrollTop = 0;
  harness.api.applySearch('');
  return { harness, list };
}

function drawnRows(list) {
  return list.children.filter((node) => node.getAttribute?.('role') === 'option');
}

function spacers(list) {
  return list.children.filter(hasClass('es-list-spacer'));
}

test('a long list draws only the rows in view; the spacers keep its height and the highlight follows', async () => {
  const { harness, list } = await virtualHarness({ A: artGames('A', 1000, 0), B: [] });
  const { api } = harness;
  const rowStep = 54; // 52 px rows + 2 px gap without a layout
  let rows = drawnRows(list);
  assert.ok(rows.length > 10 && rows.length < 40, `${rows.length} rows drawn`);
  const [top, bottom] = spacers(list);
  assert.equal(top.hidden, true, 'at the top nothing is skipped');
  assert.equal(bottom.style.height, `${(1000 - rows.length) * rowStep}px`);
  assert.equal(rows[0].getAttribute('aria-selected'), 'true');
  assert.equal(list.getAttribute('aria-activedescendant'), rows[0].id);

  // Far down: the list scrolls there, draws that window and highlights it.
  api.moveGameSelection(600);
  assert.equal(api.state.activeGame.name, 'A 601');
  rows = drawnRows(list);
  const active = rows.find((row) => row.getAttribute('aria-selected') === 'true');
  assert.equal(active.title, 'A 601');
  assert.equal(list.getAttribute('aria-activedescendant'), active.id);
  assert.equal(rows.filter((row) => row.getAttribute('aria-selected') === 'true').length, 1);
  assert.ok(list.scrollTop > 600 * rowStep - 704 && list.scrollTop <= 600 * rowStep + 12);
  const firstIndex = Number(rows[0].id.split('-').at(-1));
  assert.equal(spacers(list)[0].style.height, `${firstIndex * rowStep}px`);

  // Paging moves a page of what fits; the click on a drawn row selects it.
  api.pageGameList(1);
  assert.equal(api.state.activeGame.name, `A ${601 + Math.floor(704 / rowStep)}`);
  drawnRows(list)[0].click();
  assert.equal(api.state.activeGame.name, drawnRows(list)[0].title);

  // A search that leaves a few games draws them all (and as a grid when they fit).
  search(harness, 'a 99');
  assert.deepEqual(drawnRows(list).map((row) => row.title), ['A 99', 'A 990', 'A 991', 'A 992', 'A 993', 'A 994', 'A 995', 'A 996', 'A 997', 'A 998', 'A 999']);
  assert.equal(spacers(list).length, 0);
});

test('scrolling a long list draws the rows that come into view and keeps those that stay', async () => {
  const { harness, list } = await virtualHarness({ A: artGames('A', 1000, 0), B: [] });
  const before = drawnRows(list);
  list.scrollTop = 54 * 10;
  for (const listener of list.listeners.scroll || []) listener({});
  harness.animationFrames.splice(0).forEach((frame) => frame());
  const after = drawnRows(list);
  assert.equal(after.includes(before.at(-1)), true, 'rows still in the window are kept');
  assert.equal(after.includes(before[0]), false, 'rows above the buffer go');
  list.scrollTop = 54 * 500;
  for (const listener of list.listeners.scroll || []) listener({});
  harness.animationFrames.splice(0).forEach((frame) => frame());
  const far = drawnRows(list);
  assert.equal(far.includes(before.at(-1)), false);
  assert.ok(far.some((row) => row.title === 'A 501'));
});

test('a long grid is virtual too: rows of tiles, the window follows the selection', async () => {
  const { harness, list } = await virtualHarness({ A: artGames('A', 1000, 1000), B: [] });
  const { api } = harness;
  assert.equal(api.state.gridColumns, 3);
  const tiles = drawnRows(list);
  assert.equal(tiles.length % 3, 0, 'whole rows of tiles');
  assert.ok(tiles.length < 60);
  const rowStep = ((558 - 24 - 20) / 3) * 0.75 + 44 + 10;
  const rows = Math.ceil(1000 / 3);
  assert.equal(spacers(list)[1].style.height, `${(rows - tiles.length / 3) * rowStep - 10}px`, 'less the gap after it');
  pressKey(harness, 'ArrowDown');
  assert.equal(api.state.activeGame.name, 'A 4');
  api.moveGameSelection(899);
  assert.equal(api.state.activeGame.name, 'A 903');
  assert.ok(drawnRows(list).some((tile) => tile.title === 'A 903' && tile.getAttribute('aria-selected') === 'true'));
});

test('rows measured again keep the same games in view: a scrollbar that appears makes tiles lower (1.1, Windows)', async () => {
  const { harness, list } = await virtualHarness({ A: artGames('A', 1000, 1000), B: [] });
  const { api } = harness;
  const step = (width) => ((width - 24 - 20) / 3) * 0.75 + 44 + 10;
  api.selectGameAt(900, true);
  const top = list.scrollTop;
  assert.equal(top, 300 * step(558));
  api.remeasureListRows();
  assert.equal(list.scrollTop, top, 'the same size: nothing moves');
  list.clientWidth = 543;
  api.remeasureListRows();
  assert.equal(Math.round(list.scrollTop), Math.round(300 * step(543)));
  assert.ok(drawnRows(list).some((tile) => tile.title === 'A 901'));
});

test('the focused list draws no frame of its own; the active row shows the focus', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'system', 'css', 'es.css'), 'utf8');
  assert.match(css, /\.es-sidebar-list:focus-visible\{ outline: none; \}/);
  assert.match(css, /\.es-sidebar-list:focus-visible \.es-game-row\.active\{ outline: 2px solid/);
});

test('a long grid\'s spacers span its columns, so a tile measured beside one keeps its own height', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'system', 'css', 'es.css'), 'utf8');
  assert.match(css, /\.es-sidebar-list\.is-grid \.es-list-spacer\s*\{[^}]*grid-column:\s*1 \/ -1/);
});

test('grid tile texts use the pixel font at 8 px, the size it is drawn sharp at', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'system', 'css', 'es.css'), 'utf8');
  for (const selector of ['es-game-tile-name', 'es-game-tile-tag']) {
    assert.match(css, new RegExp(`\\.${selector}\\{ font-size: 8px;`), selector);
  }
  assert.match(css, /\.es-game-tile-placeholder\{[^}]*font-size: 8px;/);
});

test('the right panel keeps room for PLAY and CONTINUE in a wide and very low window (review, part 7)', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'system', 'css', 'es.css'), 'utf8');
  const column = Number(/grid-template-columns: minmax\((\d+)px, 34%\)/.exec(css)[1]);
  const least = Number(/--panel-width: max\((\d+)px,/.exec(css)[1]);
  assert.ok(least >= column + 42, 'the column of the buttons, the padding and the border');
});

test('PLAY names the pixel font (a button does not inherit the page font)', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'system', 'css', 'es.css'), 'utf8');
  assert.match(css, /\.es-play-btn\{[^}]*font-family: 'Press Start 2P', var\(--body-font\); font-weight: 400;/);
  assert.match(css, /\.es-play-btn\{ padding: 12px 4px; font-size: 16px;/);
});

test('every accent gradient is mostly the darker red, turning to the accent over the last 30 %', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'system', 'css', 'es.css'), 'utf8');
  const player = fs.readFileSync(path.join(__dirname, '..', 'system', 'player.html'), 'utf8');
  assert.match(css, /--accent-gradient: linear-gradient\(90deg, var\(--card-red\) 0%, var\(--card-red\) 70%, var\(--accent-glow\) 100%\);/);
  assert.equal(css.match(/linear-gradient\(90deg/g).length, 1, 'the variable is the only 90deg gradient in es.css');
  assert.equal(css.match(/background: var\(--accent-gradient\)/g).length, 5);
  assert.match(player, /linear-gradient\(90deg, #c0266f 0%, #c0266f 70%, #e879f9 100%\)/);
  assert.doesNotMatch(player, /linear-gradient\(90deg, #c0266f, #e879f9\)/);
});

// ---------- the demo library (Phase 7.4b) ----------

// /api/systems lists `own` and, while the demo is installed, a demo nes; the
// fake parseGamelist turns the gamelist text into one game named after it.
function demoHarness({ own = [], ...options } = {}) {
  const fetches = [];
  let installed = !!options.demo?.installed;
  const harness = createHarness({
    playerMode: null,
    ...options,
    onDemoChange: (action) => { installed = action === 'install'; },
    fetch: async (url, request = {}) => {
      fetches.push(url);
      if (url === '/api/systems') {
        const systems = [...own, ...(installed ? [{ id: 'nes', hasGamelist: true, hasGames: true, demo: true }] : [])];
        return { ok: true, status: 200, json: async () => systems };
      }
      if (url.endsWith('/gamelist.xml')) return { ok: true, status: 200, text: async () => 'Demo One' };
      if (url === '/api/exists') {
        const paths = JSON.parse(request.body).paths;
        return { ok: true, status: 200, json: async () => Object.fromEntries(paths.map((entry) => [entry, true])) };
      }
      return { ok: true, status: 200, json: async () => ({ games: [] }) };
    },
  });
  return { harness, fetches };
}

function enterLauncher(harness) {
  for (const listener of harness.windowListeners['lobby:entered'] || []) listener();
}

function demoChoiceTexts(harness) {
  return findNodes(harness.elements.get('es-screen'), hasClass('es-demo-choice'))
    .map((node) => `${collectElementText(node)}${node.classList.contains('active') ? ' *' : ''}`);
}

test('an empty library offers the demo once the user enters; NEVER ASK turns the question off', async () => {
  const { harness } = demoHarness();
  await harness.api.init();
  await flushAsync();
  assert.equal(harness.api.isScreenOpen(), false, 'not before the splash is gone');
  assert.match(harness.elements.get('es-sidebar-list').innerHTML, /SETTINGS → LIBRARY FOLDERS chooses the folder your games are in; SETTINGS → LIBRARY DATA has a demo library/);

  enterLauncher(harness);
  assert.equal(harness.api.isScreenOpen('demo-prompt'), true);
  assert.equal(harness.api.helpBarContext(), 'choice');
  assert.match(collectElementText(harness.elements.get('es-screen')), /NO GAMES YET.*Choose the folder your games are in.*games\/roms\/readme\.txt.*demo library/);
  assert.deepEqual(demoChoiceTexts(harness), ['CHOOSE MY GAMES FOLDER *', 'TRY THE DEMO', 'NOT NOW', 'NEVER ASK']);
  pressKey(harness, 'ArrowUp');
  assert.deepEqual(demoChoiceTexts(harness), ['CHOOSE MY GAMES FOLDER', 'TRY THE DEMO', 'NOT NOW', 'NEVER ASK *'], 'the choice wraps');
  pressKey(harness, 'Enter');
  await harness.api.state.settingsSaveChain;
  assert.equal(harness.api.isScreenOpen(), false);
  assert.deepEqual(harness.settingsServer.requests.at(-1).changes, [{ level: 'global', key: 'ui.demoPrompt', value: false }]);
  assert.deepEqual(harness.demoServer.posts, []);

  // Asked once per page; and with the setting off, never.
  harness.api.maybeOfferDemo();
  assert.equal(harness.api.isScreenOpen(), false);
  harness.api.state.demo.offered = false;
  harness.api.maybeOfferDemo();
  assert.equal(harness.api.isScreenOpen(), false, 'ui.demoPrompt is off');
});

test('NOT NOW closes the question; the gamepad and the mouse answer it too', async () => {
  const { harness } = demoHarness();
  await harness.api.init();
  await flushAsync();
  enterLauncher(harness);
  harness.api.screenCommand('down');
  harness.api.screenCommand('down');
  harness.api.screenCommand('primary');
  assert.equal(harness.api.isScreenOpen(), false);
  assert.deepEqual(harness.settingsServer.requests, [], 'NOT NOW saves nothing');

  harness.api.state.demo.offered = false;
  harness.api.maybeOfferDemo();
  harness.api.screenCommand('back');
  assert.equal(harness.api.isScreenOpen(), false, 'B / Esc is NOT NOW');

  harness.api.state.demo.offered = false;
  harness.api.maybeOfferDemo();
  const [, , notNow] = findNodes(harness.elements.get('es-screen'), hasClass('es-demo-choice'));
  notNow.listeners.click[0]({});
  assert.equal(harness.api.isScreenOpen(), false);
});

test('a library with games asks nothing; without a demo to install, the question has no TRY THE DEMO', async () => {
  const own = demoHarness({ own: [{ id: 'snes', hasGamelist: true, hasGames: true }] });
  await own.harness.api.init();
  await flushAsync();
  enterLauncher(own.harness);
  assert.equal(own.harness.api.isScreenOpen(), false);

  const empty = demoHarness({ demo: { poolEntries: 0 } });
  await empty.harness.api.init();
  await flushAsync();
  enterLauncher(empty.harness);
  assert.equal(empty.harness.api.isScreenOpen('demo-prompt'), true, 'no pool: still asked for the folder');
  assert.deepEqual(demoChoiceTexts(empty.harness), ['CHOOSE MY GAMES FOLDER *', 'NOT NOW', 'NEVER ASK']);
  assert.doesNotMatch(collectElementText(empty.harness.elements.get('es-screen')), /demo library/);
});

test('CHOOSE MY GAMES FOLDER opens SETTINGS → LIBRARY FOLDERS with the folder browser', async () => {
  const { harness } = demoHarness();
  await harness.api.init();
  await flushAsync();
  enterLauncher(harness);
  pressKey(harness, 'Enter');
  assert.equal(harness.api.isScreenOpen('demo-prompt'), false);
  assert.equal(harness.api.isScreenOpen('settings'), true);
  const screen = harness.api.state.settingsScreen;
  assert.equal(screen.section, 'library-folders');
  assert.equal(screen.folders.mode, 'browse');
  assert.equal(screen.folders.target, 'library');
  assert.deepEqual(harness.demoServer.posts, [], 'nothing installed');
  assert.deepEqual(harness.settingsServer.requests, [], 'nothing saved');
});

test('TRY THE DEMO installs it and the library shows the demo systems from their own folder', async () => {
  const { harness, fetches } = demoHarness();
  await harness.api.init();
  await flushAsync();
  enterLauncher(harness);
  pressKey(harness, 'ArrowDown');
  pressKey(harness, 'Enter');
  await flushAsync(12);
  assert.deepEqual(harness.demoServer.posts, ['install']);
  assert.equal(harness.api.isScreenOpen(), false);
  assert.equal(harness.api.state.systems.find((system) => system.id === 'nes')?.demo, true);
  assert.ok(fetches.includes('/games/demo/roms/nes/gamelist.xml'));
  assert.equal(harness.api.state.activeGame?.romPath, '/games/demo/roms/nes/Demo One.zip');
  assert.match(harness.elements.get('es-status-text').textContent, /DEMO LIBRARY INSTALLED — 2 SYSTEMS/);
  assert.equal(harness.api.systemFolderUrl({ id: 'nes' }), '/games/roms/nes');
  assert.equal(harness.api.isDemoRomPath('/games/demo/roms/nes/Demo One.zip'), true);
  assert.equal(harness.api.isDemoRomPath('/games/roms/nes/Demo One.zip'), false);

  // Removing it empties the library again: the demo system's panel goes.
  assert.equal(harness.elements.get('es-system-logo-fallback').textContent, 'nes');
  await harness.api.removeDemo();
  await flushAsync(12);
  assert.deepEqual(harness.demoServer.posts, ['install', 'remove']);
  assert.equal(harness.api.state.systems.length, 0);
  assert.equal(harness.api.state.activeGame, null);
  assert.equal(harness.elements.get('es-system-logo-fallback').textContent, '');
  assert.equal(harness.api.isScreenOpen(), false, 'the question is not asked again on this page');
});

test('REMOVE in LIBRARY DATA asks first, then forgets the demo games, their collection entries and settings', async () => {
  const DEMO_ROM = '/games/demo/roms/nes/Demo One.zip';
  const OWN_ROM = '/games/roms/snes/B.sfc';
  const key = (systemId, romPath) => JSON.stringify([systemId, romPath]);
  const { harness } = demoHarness({
    realLibraryState: true,
    localStorage: new FakeLocalStorage(),
    own: [{ id: 'snes', hasGamelist: true, hasGames: true }],
    demo: { installed: true, systems: { nes: 20, gb: 20 } },
    serverLibraryState: {
      version: 4,
      selection: { systemId: 'nes', romPath: DEMO_ROM },
      games: {
        [key('nes', DEMO_ROM)]: { systemId: 'nes', romPath: DEMO_ROM, lastPlayed: 5, playCount: 1, favorite: true },
        [key('snes', OWN_ROM)]: { systemId: 'snes', romPath: OWN_ROM, lastPlayed: 6, playCount: 2 },
      },
    },
    collections: { version: 1, collections: [{ id: 'mixed1', name: 'Mixed', games: [['nes', DEMO_ROM], ['snes', OWN_ROM]] }] },
    // One setting of the user's own, a demo game's line and a default line.
    settingsText: `global.preview.crt=false\nnes["${DEMO_ROM}"].player.volume=30\nnes.player.shader=crt-geom.glslp\n`,
  });
  await harness.api.init();
  await flushAsync(12);
  await openSettings(harness, 'library-data');
  const rows = screenRowTexts(harness);
  assert.equal(rows.at(-1), 'DEMO LIBRARY REMOVE');
  for (let index = 0; index < rows.length - 1; index++) pressKey(harness, 'ArrowDown');
  assert.match(screenDetailText(harness), /2 systems of fictional games \(1 hidden by your own games\)/);

  // CANCEL goes back to the row.
  pressKey(harness, 'Enter');
  assert.equal(harness.api.isScreenOpen('demo-remove'), true);
  assert.match(collectElementText(harness.elements.get('es-screen')), /REMOVE THE DEMO LIBRARY\?.*You have 1 setting of your own/);
  assert.deepEqual(demoChoiceTexts(harness), ['REMOVE · KEEP MY SETTINGS *', 'REMOVE · RESET MY SETTINGS', 'CANCEL']);
  pressKey(harness, 'Escape');
  await flushAsync();
  assert.equal(harness.api.isScreenOpen('settings'), true);
  assert.equal(screenRowTexts(harness)[harness.api.state.settingsScreen.row], 'DEMO LIBRARY REMOVE');
  assert.deepEqual(harness.demoServer.posts, []);

  pressKey(harness, 'Enter');
  pressKey(harness, 'Enter'); // REMOVE · KEEP MY SETTINGS
  await flushAsync(16);
  await harness.api.state.settingsSaveChain;
  await flushAsync(8);
  await harness.api.state.customCollections.saving;
  assert.deepEqual(harness.demoServer.posts, ['remove']);
  assert.equal(harness.api.isScreenOpen(), false);
  const saved = harness.libraryStateServer.state;
  assert.deepEqual(Object.keys(saved.games), [key('snes', OWN_ROM)]);
  assert.notEqual(saved.selection?.romPath, DEMO_ROM);
  assert.deepEqual(harness.collectionsServer.doc.collections[0].games, [['snes', OWN_ROM]]);
  assert.deepEqual([...harness.api.state.systems.filter((system) => !system.collection).map((system) => system.id)], ['snes']);
  assert.match(harness.elements.get('es-status-text').textContent, /DEMO LIBRARY REMOVED/);
  // The demo game's line went; the user's setting stays.
  assert.deepEqual(harness.settingsServer.resets, []);
  assert.doesNotMatch(harness.settingsServer.text, /demo/);
  assert.match(harness.settingsServer.text, /^global\.preview\.crt=false$/m);
});

test('REMOVE · RESET MY SETTINGS resets them; without settings of your own there is nothing to ask', async () => {
  const { harness } = demoHarness({
    demo: { installed: true, systems: { nes: 20 } },
    settingsText: 'global.preview.crt=false\n',
  });
  await harness.api.init();
  await flushAsync(12);
  harness.api.requestDemoRemoval();
  harness.api.screenCommand('down');
  harness.api.screenCommand('primary');
  await flushAsync(16);
  await harness.api.state.settingsSaveChain;
  await flushAsync(8);
  assert.deepEqual(harness.demoServer.posts, ['remove']);
  assert.deepEqual(harness.settingsServer.resets, [{ level: 'global' }]);
  assert.equal(harness.api.effectiveSetting('preview.crt'), true);
  assert.match(harness.elements.get('es-status-text').textContent, /DEMO LIBRARY REMOVED\. YOUR SETTINGS ARE BACK TO THE DEFAULTS/);

  const fresh = demoHarness({ demo: { installed: true, systems: { nes: 20 } } });
  await fresh.harness.api.init();
  await flushAsync(12);
  fresh.harness.api.requestDemoRemoval();
  assert.deepEqual(demoChoiceTexts(fresh.harness), ['REMOVE *', 'CANCEL']);
  assert.match(collectElementText(fresh.harness.elements.get('es-screen')), /all at their defaults, so there are none to keep or reset/);
  // The mouse: CANCEL.
  const [, cancel] = findNodes(fresh.harness.elements.get('es-screen'), hasClass('es-demo-choice'));
  cancel.listeners.click[0]({});
  await flushAsync();
  assert.equal(fresh.harness.api.isScreenOpen('settings'), true);
  assert.deepEqual(fresh.harness.demoServer.posts, []);
});

test('LIBRARY HEALTH names an installed demo and the demo systems your own games hide', async () => {
  const { harness } = demoHarness({
    own: [{ id: 'snes', hasGamelist: true, hasGames: true }],
    demo: { installed: true, systems: { nes: 20, snes: 20 } },
  });
  await harness.api.init();
  await flushAsync(12);
  await openSettings(harness, 'library-health');
  const text = collectElementText(harness.elements.get('es-screen'));
  assert.match(text, /DEMO LIBRARY INSTALLED IN runtime\/demo\/ — 1 SYSTEM SHOWN/);
  assert.match(text, /SNES: HIDDEN — YOUR OWN GAMES ARE SHOWN/);
  assert.match(text, /YOU HAVE GAMES OF YOUR OWN NOW: SETTINGS → LIBRARY DATA → DEMO LIBRARY REMOVES THE DEMO/);
});

test('PLAY on a demo game opens the player without EmulatorJS, BIOS or saves; the pause menu pauses its video', async () => {
  const DEMO_ROM = '/games/demo/roms/nes/Moon Quest.zip';
  const VIDEO = '/games/demo/roms/nes/../../media/2.mp4';
  const selected = game('Moon Quest', { romPath: DEMO_ROM, video: VIDEO });
  const harness = createHarness({
    playerMode: 'inline',
    // A system with a required BIOS, and offline mode without a runtime.
    infoFor: (id) => ({ label: id, core: 'nes', bios: { file: 'nes.zip', required: true } }),
    settingsText: 'global.emulatorjs.source=offline\n',
  });
  const { api } = harness;
  await api.loadSettings();
  const nes = { id: 'nes', hasGamelist: true, hasGames: true, demo: true };
  api.state.detectedSystems = [nes];
  api.state.systems = [nes];
  api.state.cache.nes = { games: [selected], source: 'gamelist', error: null };
  api.renderSystem(0);
  await flushAsync();
  assert.equal(api.state.activeGame, selected);
  assert.equal(api.state.biosStatus, 'not-needed', 'a demo system needs no BIOS');
  assert.equal(harness.elements.get('es-bios-badge').hidden, true);
  assert.equal(harness.elements.get('es-runtime-badge').hidden, true);
  assert.equal(harness.elements.get('es-play-btn').disabled, false);
  assert.deepEqual(harness.savesServer.requests, [], 'a demo game has no saves');

  harness.elements.get('es-play-btn').click();
  const query = new URLSearchParams(playerIframe(harness).src.split('?')[1]);
  assert.equal(query.get('demo'), '1');
  assert.equal(query.get('video'), VIDEO);
  assert.equal(query.get('rom'), DEMO_ROM);
  for (const name of ['ejs', 'runtime', 'fallback', 'bios', 'state', 'coreopt']) assert.equal(query.get(name), null, name);
  assert.deepEqual(harness.playHistoryCalls, [{ systemId: 'nes', romPath: DEMO_ROM }], 'a demo launch counts as a play');

  const demo = { paused: false, pause() { this.paused = true; }, resume() { this.paused = false; }, videoAspect: () => 4 / 3 };
  playerIframe(harness).contentWindow = { LobbyDemoPlayer: demo };
  api.requestPlayerExit();
  assert.equal(demo.paused, true, 'the pause menu pauses the video');
  assert.equal(harness.elements.get('es-player-dialog-save').hidden, true, 'no SAVE & EXIT');
  harness.elements.get('es-player-dialog-resume').click();
  assert.equal(demo.paused, false);
});

// ---------- EmulatorJS per system and game (Phase 7.4d) ----------

const NDS_TABLES = {
  '4.2.3': { nds: ['melonds', 'desmume', 'desmume2015'], nes: ['fceumm', 'nestopia'] },
  '4.2.1': { nds: ['melonds'], nes: ['fceumm', 'nestopia'] },
};

test('emulatorjs.core chooses a system\'s core in SETTINGS and PLAY runs it', async () => {
  const harness = await runtimeHarness({ systemId: 'nds', core: 'nds', info: runtimeInfo({ tables: NDS_TABLES }) });
  await openSettings(harness, 'emulatorjs');
  assert.equal(screenRowTexts(harness).some((text) => text.startsWith('EMULATORJS CORE')), false, 'not at the global level');
  pressKey(harness, 'Tab'); // THIS SYSTEM
  selectScreenRow(harness, /^EMULATORJS CORE/);
  assert.match(screenDetailText(harness), /Runs MELONDS\. EmulatorJS 4\.2\.3 offers MELONDS, DESMUME, DESMUME2015/);
  for (let press = 0; press < 3; press++) pressKey(harness, 'ArrowRight'); // DEFAULT, MELONDS, DESMUME
  await harness.api.state.settingsSaveChain;
  assert.match(harness.settingsServer.text, /^nds\.emulatorjs\.core=desmume$/m);
  assert.match(screenDetailText(harness), /Runs DESMUME\./);
  pressKey(harness, 'Escape');

  harness.elements.get('es-play-btn').click();
  const query = new URLSearchParams(harness.openCalls[0].url.split('?')[1]);
  assert.equal(query.get('core'), 'desmume');
});

test('a chosen core the version does not have blocks PLAY with a badge', async () => {
  const harness = await runtimeHarness({
    systemId: 'nds', core: 'nds', info: runtimeInfo({ tables: NDS_TABLES }),
    settingsText: 'nds.emulatorjs.core=desmume\nnds.emulatorjs.version=4.2.1\n',
  });
  assert.equal(harness.elements.get('es-play-btn').disabled, true);
  assert.equal(harness.elements.get('es-runtime-badge').textContent, '⚠ NO DESMUME IN EMULATORJS 4.2.1');
});

test('the offline install counts chosen cores and games with a version of their own', async () => {
  const info = runtimeInfo({ tables: NDS_TABLES });
  const sizes = { sharedBytes: 1048576, coreBytes: { fceumm: 1048576, nestopia: 2097152 } };
  info.downloadable = [{ version: '4.2.3', totalBytes: 1, ...sizes }, { version: '4.2.1', totalBytes: 1, ...sizes }];
  const harness = await runtimeHarness({
    info,
    settingsText: 'nes.emulatorjs.core=nestopia\nnes["Other.bin"].emulatorjs.version=4.2.1\n',
  });
  await openSettings(harness, 'emulatorjs');
  const rows = screenRowTexts(harness);
  assert.ok(rows.includes('INSTALL MY SYSTEMS 3.0 MB'), rows.join(' | '));
  assert.ok(rows.includes('INSTALL 4.2.1 FOR MY GAMES 3.0 MB'), 'a game set to 4.2.1 gets a row');
  pressKey(harness, 'Tab');
  pressKey(harness, 'Tab'); // THIS GAME
  assert.ok(screenRowTexts(harness).includes('INSTALL THIS GAME 3.0 MB'), screenRowTexts(harness).join(' | '));

  pressKey(harness, 'Tab'); // back to GLOBAL
  selectScreenRow(harness, /^INSTALL 4\.2\.1 FOR MY GAMES/);
  pressKey(harness, 'Enter');
  await flushAsync();
  assert.deepEqual(harness.runtimeServer.posts, [{ version: '4.2.1', scope: 'mine', systems: ['nestopia'] }]);
  harness.runtimeServer.job = { ...harness.runtimeServer.job, status: 'done', doneFiles: 10, doneBytes: 1000 };
  await harness.api.pollRuntimeInstall();
});

test('Threads ON is ignored for pcsx_rearmed, whose threaded build stops, and SETTINGS says so', async () => {
  const tables = { '4.2.3': { psx: ['pcsx_rearmed', 'mednafen_psx_hw'] } };
  const launch = async (settingsText) => {
    const harness = await runtimeHarness({ systemId: 'psx', core: 'psx', info: runtimeInfo({ tables }), settingsText });
    harness.elements.get('es-play-btn').click();
    return { harness, query: new URLSearchParams(harness.openCalls[0].url.split('?')[1]) };
  };
  const { harness, query } = await launch('psx.emulatorjs.threads=on\n');
  assert.equal(query.has('threads'), false, 'pcsx_rearmed: no threaded build');
  await openSettings(harness, 'emulatorjs');
  pressKey(harness, 'Tab'); // THIS SYSTEM
  selectScreenRow(harness, /^THREADS/);
  assert.match(screenDetailText(harness), /PCSX_REARMED stops after a few frames/);
  const other = await launch('psx.emulatorjs.threads=on\npsx.emulatorjs.core=mednafen_psx_hw\n');
  assert.equal(other.query.get('threads'), '1', 'another core gets threads');
  assert.equal((await launch('psx.emulatorjs.threads=off\n')).query.get('threads'), '0');
});

// ---------- Phase 7.5b: the list ----------

test('a search shows its count in the title; the A–Z jump puts the found game at the top of the view', async () => {
  const { harness, list } = await virtualHarness({ A: artGames('A', 600, 0), B: [] });
  const { api } = harness;
  const title = () => harness.elements.get('es-sidebar-title').textContent;
  assert.equal(title(), '600 GAMES');
  harness.elements.get('es-search-input').value = 'a 59';
  api.applySearch('a 59');
  assert.equal(title(), '11 / 600 GAMES', 'A 59 and A 590–599');
  harness.elements.get('es-search-input').value = '';
  api.applySearch('');
  assert.equal(title(), '600 GAMES');

  // Games 400 and on start with Z: Shift+Z jumps far down the list.
  const rowStep = 54; // 52 px rows + 2 px gap without a layout
  api.state.filteredGames.forEach((entry, index) => { entry.name = index < 400 ? `A ${index}` : `Z ${index}`; });
  pressKey(harness, 'Z', { shiftKey: true });
  assert.equal(api.state.activeGame.name, 'Z 400');
  assert.equal(list.scrollTop, 400 * rowStep, 'the found game heads the view');
});

// ---------- Phase 7.5c: the player ----------

test('fullscreen on launch: ON asks for fullscreen; old true, tv and game read as ON', async () => {
  for (const [value, wanted] of [['on', true], ['tv', true], ['game', true], ['true', true], ['off', false]]) {
    const harness = await inlinePlayerHarness({ settingsText: `global.player.fullscreenOnLaunch=${value}\n` });
    assert.deepEqual(harness.api.state.settings.issues, [], `${value} is no issue`);
    const player = harness.elements.get('es-player');
    let requests = 0;
    player.requestFullscreen = () => { requests++; return Promise.resolve(); };
    harness.elements.get('es-play-btn').click();
    assert.equal(requests, wanted ? 1 : 0, value);
    harness.api.closeInlinePlayer();
  }
  const popup = await inlinePlayerHarness({ settingsText: 'global.player.mode=popup\nglobal.player.fullscreenOnLaunch=game\n' });
  popup.elements.get('es-play-btn').click();
  assert.equal(new URLSearchParams(popup.openCalls[0].url.split('?')[1]).get('fullscreen'), '1');
});

test('theme metadata is asked for the systems only: the collection cards name themselves', async () => {
  const asked = [];
  const harness = await collectionHarness({
    games: collectionGames(),
    currentCardDefaults: true,
    settingsText: 'global.collections.show.forgotten=true\nglobal.collections.show.neverplayed=true\n',
    loadSystemLabels: async (ids) => { asked.push(...ids); },
  });
  assert.deepEqual(asked, ['A', 'B'], 'no auto-… file: the theme has none for Most Played and Forgotten (404s before)');
  assert.ok(harness.api.state.systems.some((system) => system.id === 'auto-allgames'), 'the cards are still there');
});

test('the collection cards come after the systems by default; Never Played and Forgotten are off', async () => {
  const harness = await collectionHarness({ games: collectionGames(), currentCardDefaults: true });
  const ids = harness.api.state.systems.map((system) => system.id);
  assert.equal(ids[0], 'A', 'a system first');
  assert.equal(ids.includes('auto-neverplayed'), false);
  assert.equal(ids.includes('auto-forgotten'), false);
  assert.ok(ids.indexOf('auto-allgames') > ids.indexOf('B'), 'the cards after the systems');
});

// ---------- SETTINGS → LIBRARY FOLDERS (1.1) ----------

async function libraryFoldersHarness(options = {}) {
  const systemsRequests = [];
  const { harness } = await settingsHarness({
    ...options,
    fetch: async (url) => {
      if (url === '/api/systems') {
        systemsRequests.push(url);
        return { ok: true, status: 200, json: async () => [{ id: 'nes', hasGamelist: true, hasGames: true }] };
      }
      if (url === '/api/exists') return { ok: true, status: 200, json: async () => ({}) };
      return { ok: true, status: 200, text: async () => String(url), json: async () => ({ games: [] }) };
    },
  });
  await openSettings(harness, 'library-folders');
  await flushAsync();
  return { harness, systemsRequests };
}

function screenBannerText(harness) {
  return collectElementText(findNodes(harness.elements.get('es-screen'), hasClass('es-screen-banner'))[0]);
}

test('LIBRARY FOLDERS chooses the library folder with a folder browser, and Escape goes up before it closes', async () => {
  const { harness, systemsRequests } = await libraryFoldersHarness();
  assert.ok(screenSectionIds(harness).includes('library-folders'));
  let rows = screenRowTexts(harness);
  assert.match(rows[0], /^LIBRARY FOLDER\s*NONE$/);
  assert.match(rows[1], /^ADD A FOLDER FOR ONE SYSTEM/);
  assert.equal(rows.length, 2);

  pressKey(harness, 'Enter');
  await flushAsync();
  assert.match(screenBannerText(harness), /CHOOSING THE LIBRARY FOLDER/);
  assert.match(screenRowTexts(harness)[0], /^HOME\s*OPEN$/);
  pressKey(harness, 'Enter');
  await flushAsync();
  rows = screenRowTexts(harness);
  assert.deepEqual(rows.map((row) => row.split(/\s{2,}|(?<=\/)\s*OPEN|\s*(ENTER|BACK|NOT HERE)$/)[0].trim()), ['USE you/', '‹ UP', 'Games/', 'Lobby240p/', 'Super Nintendo/']);
  assert.match(screenBannerText(harness), /NOW IN: \/home\/you/);
  assert.match(screenDetailText(harness), /USE chooses you\/, the folder open now/);
  selectScreenRow(harness, /^Games\//);
  assert.match(screenDetailText(harness), /Opens Games\/; USE Games\/ then chooses it\./);

  // Into Games/, then Escape comes back with Games/ selected.
  selectScreenRow(harness, /^Games\//);
  pressKey(harness, 'Enter');
  await flushAsync();
  assert.match(screenDetailText(harness), /2 system folders \(GBA, SNES\)/);
  pressKey(harness, 'Escape');
  await flushAsync();
  assert.equal(harness.api.isScreenOpen('settings'), true);
  assert.match(screenRowTexts(harness)[harness.api.state.settingsScreen.row], /^Games\//);

  // Lobby240p's own folder cannot be used.
  selectScreenRow(harness, /^Lobby240p\//);
  pressKey(harness, 'Enter');
  await flushAsync();
  assert.match(screenRowTexts(harness)[0], /USE Lobby240p\/\s*NOT HERE/);
  // The settings file would name another folder.
  const { listing } = harness.api.state.settingsScreen.folders;
  const before = { path: listing.path, about: listing.about };
  Object.assign(listing, { path: '/Users/you/Games ', about: { ...listing.about, lobby240p: null } });
  harness.api.refreshActiveScreen();
  assert.match(screenRowTexts(harness)[0], /NOT HERE/);
  assert.match(screenDetailText(harness), /ends with a space/);
  Object.assign(listing, before);
  harness.api.refreshActiveScreen();
  pressKey(harness, 'Enter');
  await flushAsync();
  assert.deepEqual(harness.settingsServer.requests, []);
  pressKey(harness, 'Escape');
  await flushAsync();

  selectScreenRow(harness, /^Games\//);
  pressKey(harness, 'Enter');
  await flushAsync();
  pressKey(harness, 'Enter');
  await harness.api.state.settingsSaveChain;
  await flushAsync(20);
  assert.deepEqual(harness.settingsServer.requests, [
    { changes: [{ level: 'global', key: 'library.folder', value: '/home/you/Games' }] },
  ]);
  assert.match(harness.settingsServer.text, /^global\.library\.folder=\/home\/you\/Games$/m);
  assert.equal(systemsRequests.length, 1, 'the library is read again');
  assert.equal(harness.api.isScreenOpen('settings'), true);
  rows = screenRowTexts(harness);
  assert.match(rows[0], /^LOOK AGAIN\s*ALL HERE$/, 'LOOK AGAIN heads the list once a folder is chosen');
  assert.match(rows[harness.api.state.settingsScreen.row], /^LIBRARY FOLDER\s*Games$/, 'the saved folder stays selected');
  assert.match(screenDetailText(harness), /2 systems \(GBA, SNES\)/);

  // Escape in the list closes SETTINGS.
  pressKey(harness, 'Escape');
  assert.equal(harness.api.isScreenOpen('settings'), false);
});

test('INSTALL CHEATS downloads with its progress, can be cancelled, and then updates or removes both', async (t) => {
  const { harness } = await libraryFoldersHarness({ folders: {} });
  const server = harness.foldersServer;
  const actions = [];
  t.after(() => { server.cheatInstall.job = null; }); // or a failure here polls for ever
  server.onCheatInstall = (action) => {
    actions.push(action);
    if (action === 'install') server.cheatInstall.job = { status: 'running', doneBytes: 0, totalBytes: 44751481, error: null };
    if (action === 'cancel') server.cheatInstall.job = { ...server.cheatInstall.job, status: 'cancelled' };
    if (action === 'remove') server.cheatInstall = { installed: null, job: null, downloadBytes: 44751481 };
  };
  harness.api.selectSettingsSection('cheats');
  await flushAsync();
  selectScreenRow(harness, /^INSTALL CHEATS/);
  assert.match(screenDetailText(harness), /libretro-database \(CC BY-SA 4\.0\) and FBNeo-cheats \(states no licence\)/);
  assert.deepEqual(actions, [], 'nothing by itself');

  pressKey(harness, 'Enter');
  await flushAsync();
  assert.match(screenRowTexts(harness)[1], /^INSTALLING CHEATS\s*0% · CANCEL$/);
  server.cheatInstall.job = { ...server.cheatInstall.job, doneBytes: 22375740 };
  await harness.api.pollCheatInstall();
  assert.match(screenRowTexts(harness)[1], /49% · CANCEL$/);
  assert.match(screenDetailText(harness), /21\.3 MB of 42\.7 MB/);
  pressKey(harness, 'Enter');
  await flushAsync();
  assert.match(screenRowTexts(harness)[1], /^INSTALL CHEATS/);

  pressKey(harness, 'Enter');
  await flushAsync();
  server.cheatInstall = { installed: null, job: { status: 'failed', error: 'the download broke off' }, downloadBytes: 44751481 };
  await harness.api.pollCheatInstall();
  assert.match(harness.elements.get('es-status-text').textContent, /COULD NOT BE INSTALLED — THE DOWNLOAD BROKE OFF/);

  pressKey(harness, 'Enter');
  await flushAsync();
  server.cheatInstall = { installed: { installedAt: new Date(2027, 0, 1, 12).getTime(), systems: [{ id: 'nes', files: 2000 }], arcade: 3418 }, job: { status: 'done' }, downloadBytes: 39434814 };
  await harness.api.pollCheatInstall();
  assert.match(screenRowTexts(harness)[1], /^INSTALLED CHEATS\s*2027-01-01$/);
  assert.match(screenDetailText(harness), /Cheats for 2,000 console games and versions .* and 3,418 arcade games\. ENTER updates or removes them/);
  pressKey(harness, 'Enter');
  assert.deepEqual(screenRowTexts(harness).map((text) => text.replace(/\s*(ENTER|BACK)$/, '')), ['UPDATE UP TO 38 MB', 'REMOVE', 'CANCEL']);
  // An update that finds nothing newer says so.
  pressKey(harness, 'Enter');
  await flushAsync();
  server.cheatInstall.job = { status: 'done', unchanged: true };
  await harness.api.pollCheatInstall();
  assert.match(harness.elements.get('es-status-text').textContent, /UP TO DATE — NOTHING WAS DOWNLOADED/);
  pressKey(harness, 'Enter');
  pressKey(harness, 'Escape');
  assert.match(screenRowTexts(harness)[1], /^INSTALLED CHEATS/);
  pressKey(harness, 'Enter');
  selectScreenRow(harness, /^REMOVE/);
  pressKey(harness, 'Enter');
  await flushAsync();
  assert.match(screenRowTexts(harness)[1], /^INSTALL CHEATS/);
  assert.deepEqual(actions, ['install', 'cancel', 'install', 'install', 'install', 'remove']);
});

test('CHEATS chooses, changes and removes the CHEATS FOLDER with the same browser, apart from LIBRARY FOLDERS', async () => {
  const { harness, systemsRequests } = await libraryFoldersHarness({
    folders: { '/home/you': ['Cheats', 'Games'], '/home/you/Cheats': [], '/home/you/Games': ['snes'] },
  });
  const requests = harness.foldersServer.requests;
  assert.equal(requests.includes('/api/cheats'), false, 'not read before the section is open');
  harness.api.selectSettingsSection('cheats');
  await flushAsync();
  assert.match(screenBannerText(harness), /CHEATS IN THE PAUSE MENU/);
  assert.match(screenRowTexts(harness)[0], /^CHEATS FOLDER\s*NONE$/);
  assert.match(screenRowTexts(harness)[1], /^INSTALL CHEATS\s*ABOUT 43 MB$/);

  pressKey(harness, 'Enter');
  assert.match(screenBannerText(harness), /CHOOSING THE CHEATS FOLDER/);
  // The other section is still at its list.
  harness.api.selectSettingsSection('library-folders');
  assert.match(screenRowTexts(harness)[0], /^LIBRARY FOLDER/);
  harness.api.selectSettingsSection('cheats');
  pressKey(harness, 'Enter');
  await flushAsync();
  assert.equal(requests.at(-1), '/api/folders?path=%2Fhome%2Fyou&for=cheats');
  assert.match(screenDetailText(harness), /No cheat files that Lobby240p knows here/);
  selectScreenRow(harness, /^Cheats\//);
  pressKey(harness, 'Enter');
  await flushAsync();
  assert.match(screenDetailText(harness), /Cheats for 4,006 console games and versions \(2 systems\) and 3,413 arcade games\./);
  pressKey(harness, 'Enter');
  await harness.api.state.settingsSaveChain;
  await flushAsync(20);
  assert.deepEqual(harness.settingsServer.requests, [{ changes: [{ level: 'global', key: 'cheats.folder', value: '/home/you/Cheats' }] }]);
  assert.equal(systemsRequests.length, 0, 'the library is not read again');
  assert.match(screenRowTexts(harness)[0], /^CHEATS FOLDER\s*Cheats$/);

  // Its drive taken out: LOOK AGAIN comes first.
  const disk = harness.foldersServer.disk;
  const kept = disk['/home/you/Cheats'];
  delete disk['/home/you/Cheats'];
  harness.api.closeScreen();
  await openSettings(harness, 'cheats');
  await flushAsync();
  assert.match(screenRowTexts(harness)[0], /NOT CONNECTED$/);
  pressKey(harness, 'Enter');
  assert.deepEqual(screenRowTexts(harness).map((text) => text.replace(/\s*(ENTER|BACK)$/, '')), ['LOOK AGAIN', 'CHOOSE ANOTHER FOLDER', 'REMOVE', 'CANCEL']);
  disk['/home/you/Cheats'] = kept;
  pressKey(harness, 'Enter');
  await flushAsync();
  assert.match(screenRowTexts(harness)[0], /^CHEATS FOLDER\s*Cheats$/);

  // Escape goes back a step before it closes; REMOVE empties the setting.
  pressKey(harness, 'Enter');
  pressKey(harness, 'Escape');
  assert.equal(harness.api.isScreenOpen('settings'), true);
  pressKey(harness, 'Enter');
  selectScreenRow(harness, /^REMOVE/);
  pressKey(harness, 'Enter');
  await harness.api.state.settingsSaveChain;
  await flushAsync(20);
  assert.match(screenRowTexts(harness)[0], /^CHEATS FOLDER\s*NONE$/);
  assert.doesNotMatch(harness.settingsServer.text, /^global\.cheats\.folder=\//m);
  harness.api.selectSettingsLevel('system');
  assert.equal(screenSectionIds(harness).includes('cheats'), false, 'for everything only');
});

test('LIBRARY FOLDERS adds a folder of any name for one system, suggested by its name, and removes it', async () => {
  const { harness } = await libraryFoldersHarness();
  selectScreenRow(harness, /^ADD A FOLDER FOR ONE SYSTEM/);
  pressKey(harness, 'Enter');
  pressKey(harness, 'Enter');
  await flushAsync();
  selectScreenRow(harness, /^Super Nintendo\//);
  pressKey(harness, 'Enter');
  await flushAsync();
  assert.match(screenDetailText(harness), /3 files directly in this folder/);
  pressKey(harness, 'Enter');
  await flushAsync();
  assert.match(screenBannerText(harness), /WHICH SYSTEM IS IT\?\s*Super Nintendo\//);
  const rows = screenRowTexts(harness);
  assert.match(rows[0], /^SNES\s*SUGGESTED$/i);
  // Back to the folder, and forward again.
  pressKey(harness, 'Escape');
  await flushAsync();
  assert.match(screenRowTexts(harness)[0], /USE Super Nintendo\//);
  pressKey(harness, 'Enter');
  await flushAsync();
  pressKey(harness, 'Enter');
  await harness.api.state.settingsSaveChain;
  await flushAsync(20);
  assert.deepEqual(harness.settingsServer.requests.at(-1), {
    changes: [{ level: 'system', systemId: 'snes', key: 'library.folder', value: '/home/you/Super Nintendo' }],
  });
  assert.match(screenRowTexts(harness)[harness.api.state.settingsScreen.row], /^SNES FOLDER\s*Super Nintendo$/);

  // THIS SYSTEM (NES) shows its own row; the SNES folder is changed from GLOBAL.
  harness.api.selectSettingsLevel('system');
  assert.match(screenRowTexts(harness)[0], /^NES FOLDER\s*GAMES\/ROMS$/);
  harness.api.selectSettingsLevel('global');
  harness.api.selectSettingsSection('library-folders');

  selectScreenRow(harness, /^SNES FOLDER/);
  pressKey(harness, 'Enter');
  assert.match(screenBannerText(harness), /SNES FOLDER\s*\/home\/you\/Super Nintendo/);
  pressKey(harness, 'Escape');
  assert.match(screenRowTexts(harness)[harness.api.state.settingsScreen.row], /^SNES FOLDER/, 'back on the row it was');
  pressKey(harness, 'Enter');
  selectScreenRow(harness, /^REMOVE/);
  pressKey(harness, 'Enter');
  await harness.api.state.settingsSaveChain;
  await flushAsync(20);
  assert.deepEqual(harness.settingsServer.requests.at(-1), {
    changes: [{ level: 'system', systemId: 'snes', key: 'library.folder', value: null }],
  });
  assert.doesNotMatch(harness.settingsServer.text, /^snes\.library\.folder=/m);
  assert.equal(screenRowTexts(harness).length, 2);
});

test('LIBRARY FOLDERS names a folder that is not there', async () => {
  const { harness } = await libraryFoldersHarness({ settingsText: 'global.library.folder=/Volumes/STICK\n' });
  assert.match(screenRowTexts(harness)[0], /^LOOK AGAIN\s*1 NOT CONNECTED$/);
  assert.match(screenRowTexts(harness)[1], /^LIBRARY FOLDER\s*NOT CONNECTED$/);
  selectScreenRow(harness, /^LIBRARY FOLDER/);
  assert.match(screenDetailText(harness), /\/Volumes\/STICK is not there: plug the drive in, then LOOK AGAIN/);
});

// ---------- the same section after review part 6 (1.1) ----------

test('THIS SYSTEM chooses, changes and removes the system\'s own folder', async () => {
  const { harness } = await libraryFoldersHarness();
  const { state } = harness.api;
  harness.api.selectSettingsLevel('system');
  assert.match(screenRowTexts(harness)[0], /^NES FOLDER\s*GAMES\/ROMS$/);
  pressKey(harness, 'Enter');
  await flushAsync();
  assert.match(screenBannerText(harness), /CHOOSING THE .* FOLDER\s*HOME OR A DRIVE/);
  assert.match(screenRowTexts(harness)[0], /^HOME/);
  pressKey(harness, 'Enter');
  await flushAsync();
  selectScreenRow(harness, /^Games\//);
  pressKey(harness, 'Enter');
  await flushAsync();
  pressKey(harness, 'Escape');
  await flushAsync();
  assert.match(screenRowTexts(harness)[state.settingsScreen.row], /^Games\//, 'Escape goes up a folder here too');
  pressKey(harness, 'Enter');
  await flushAsync();
  pressKey(harness, 'Enter');
  await state.settingsSaveChain;
  await flushAsync(20);
  assert.deepEqual(harness.settingsServer.requests.at(-1), {
    changes: [{ level: 'system', systemId: 'nes', key: 'library.folder', value: '/home/you/Games' }],
  });
  assert.equal(state.settingsScreen.level, 'system');
  assert.deepEqual(screenRowTexts(harness).map((row) => row.replace(/\s+/g, ' ').trim()), ['NES FOLDER Games']);

  pressKey(harness, 'Enter');
  assert.match(screenBannerText(harness), /NES FOLDER\s*\/home\/you\/Games/);
  // Another level starts at its list; a folder still being opened for the
  // level before opens nothing there.
  harness.api.selectSettingsLevel('global');
  assert.match(screenRowTexts(harness)[0], /^LOOK AGAIN/);
  harness.api.selectSettingsLevel('system');
  pressKey(harness, 'Enter');
  selectScreenRow(harness, /^CHOOSE ANOTHER FOLDER/);
  pressKey(harness, 'Enter');
  pressKey(harness, 'Enter');
  harness.api.selectSettingsLevel('global');
  await flushAsync();
  assert.match(screenRowTexts(harness)[0], /^LOOK AGAIN/);

  harness.api.selectSettingsLevel('system');
  pressKey(harness, 'Enter');
  selectScreenRow(harness, /^REMOVE/);
  pressKey(harness, 'Enter');
  await state.settingsSaveChain;
  await flushAsync(20);
  assert.equal(harness.settingsServer.requests.at(-1).changes[0].value, null);
  assert.match(screenRowTexts(harness)[0], /^NES FOLDER\s*GAMES\/ROMS$/);
});

test('a folder above the home folder is chosen from START DISK', async () => {
  const { harness } = await libraryFoldersHarness({ folders: { '/home/you': [], '/': ['opt'], '/opt': ['snes'] } });
  pressKey(harness, 'Enter');
  await flushAsync();
  selectScreenRow(harness, /^START DISK/);
  pressKey(harness, 'Enter');
  await flushAsync();
  assert.match(screenRowTexts(harness)[0], /^USE START DISK\s*ENTER$/);
  selectScreenRow(harness, /^opt\//);
  pressKey(harness, 'Enter');
  await flushAsync();
  assert.equal(harness.foldersServer.requests.at(-1), '/api/folders?path=%2Fopt');
  pressKey(harness, 'Escape');
  await flushAsync();
  pressKey(harness, 'Escape');
  await flushAsync();
  assert.match(screenRowTexts(harness)[harness.api.state.settingsScreen.row], /^START DISK/);
});

test('SETTINGS looks at the folders only when LIBRARY FOLDERS is open', async () => {
  const { harness } = await settingsHarness({});
  await openSettings(harness, 'previews');
  await flushAsync();
  const asked = () => harness.foldersServer.requests.filter((url) => !url.includes('chosen')).length;
  assert.ok(screenSectionIds(harness).includes('library-folders'));
  harness.api.selectSettingsLevel('system');
  assert.ok(screenSectionIds(harness).includes('library-folders'), 'listed before it is read');
  assert.equal(asked(), 0);
  harness.api.selectSettingsSection('library-folders');
  assert.match(screenRowTexts(harness)[0], /^NES FOLDER\s*…$/);
  await flushAsync();
  assert.equal(asked(), 1);
  assert.match(screenRowTexts(harness)[0], /^NES FOLDER\s*GAMES\/ROMS$/);
});

test('SETTINGS closed while a folder is being saved: the library is read again all the same', async () => {
  const { harness, systemsRequests } = await libraryFoldersHarness();
  pressKey(harness, 'Enter');
  await flushAsync();
  pressKey(harness, 'Enter');
  await flushAsync();
  selectScreenRow(harness, /^Games\//);
  pressKey(harness, 'Enter');
  await flushAsync();
  const errors = [];
  const onError = (error) => errors.push(error);
  process.on('unhandledRejection', onError);
  let answer;
  harness.foldersServer.hold = new Promise((resolve) => { answer = resolve; });
  pressKey(harness, 'Enter'); // USE Games/
  await harness.api.state.settingsSaveChain;
  harness.api.closeScreen();
  harness.foldersServer.hold = null;
  answer();
  await flushAsync(20);
  await new Promise((resolve) => setTimeout(resolve, 5));
  process.off('unhandledRejection', onError);
  assert.deepEqual(errors, []);
  assert.equal(harness.api.state.settingsScreen, null);
  assert.ok(systemsRequests.length >= 1);
});

test('a folder that may not be read is no empty library: its card and SETTINGS say so', async () => {
  const { harness } = goneFolderHarness({ settingsText: 'global.library.folder=/Volumes/RETRO\n', systems: () => [] });
  harness.foldersServer.unreadable.add('/Volumes/RETRO');
  await harness.api.init();
  await flushAsync(10);
  const { state, el } = harness.api;
  assert.equal(currentCard(harness).error, 'unreadable');
  assert.equal(state.demo.libraryEmpty, false, 'no demo offer');
  assert.equal(el.sidebarTitle.textContent, 'NOT READABLE');
  assert.match(el.gameDesc.textContent, /\/Volumes\/RETRO is there, but may not be read\..*Files and Folders/);
  harness.api.openSettingsScreen({ section: 'library-folders' });
  await flushAsync(20);
  assert.match(screenRowTexts(harness)[0], /^LOOK AGAIN\s*1 NOT READABLE$/);
  assert.match(screenRowTexts(harness)[1], /^LIBRARY FOLDER\s*NOT READABLE$/);
});

test('a system folder found by its name that may not be read is no empty library either', async () => {
  const { harness } = goneFolderHarness({
    settingsText: 'global.library.folder=/Volumes/RETRO\n',
    folders: { '/home/you': [], '/Volumes/RETRO': ['snes'] },
    systems: () => [{ id: 'snes', hasGamelist: false, hasGames: false, source: 'library', folder: 'unreadable', path: '/Volumes/RETRO/roms/snes' }],
  });
  await harness.api.init();
  await flushAsync(10);
  const { state, el } = harness.api;
  assert.equal(currentCard(harness).id, 'snes');
  assert.equal(state.demo.libraryEmpty, false, 'no demo offer');
  assert.equal(el.sidebarTitle.textContent, 'NOT READABLE');
  assert.match(el.gameDesc.textContent, /\/Volumes\/RETRO\/roms\/snes is there, but may not be read/);
});

test('the folder browser shows the last folder asked for, whatever answers first', async () => {
  const { harness } = await libraryFoldersHarness();
  pressKey(harness, 'Enter');
  await flushAsync();
  const server = harness.foldersServer;
  const view = () => harness.api.state.settingsScreen.folders;
  const hold = (path) => {
    let answer;
    server.holds.set(path, new Promise((resolve) => { answer = resolve; }));
    return async () => { answer(); await flushAsync(10); };
  };
  const first = hold('/home/you/Games');
  const second = hold('/home/you/Super Nintendo');
  harness.api.openLibraryFolder('/home/you/Games');
  harness.api.openLibraryFolder('/home/you/Super Nintendo');
  await second();
  await first();
  assert.equal(view().at, '/home/you/Super Nintendo');

  // Left for the list and started again: the old answer is not for it.
  const third = hold('/home/you/Games');
  harness.api.openLibraryFolder('/home/you/Games');
  harness.api.selectSettingsLevel('system');
  harness.api.selectSettingsLevel('global');
  harness.api.startLibraryFolderBrowser('library');
  await third();
  assert.equal(view().listing, null);
});

test('LOOK AGAIN that cannot read the library state keeps what is in memory', async () => {
  const harness = await collectionHarness({
    games: collectionGames(),
    realLibraryState: true,
    localStorage: new FakeLocalStorage(),
    serverLibraryState: stateWith({}),
  });
  const library = harness.api.LobbyLibraryState;
  const server = harness.libraryStateServer;
  library.toggleFavorite('nes', ROM_A);
  await harness.api.flushLibraryState();
  server.failGet = true;
  const reading = harness.api.loadLibraryState();
  library.toggleFavorite('nes', ROM_B);
  await reading;
  assert.deepEqual([ROM_A, ROM_B].map((rom) => library.isFavorite('nes', rom)), [true, true]);
  await harness.api.loadLibraryState(); // nothing changed this time
  assert.equal(library.isFavorite('nes', ROM_A), true);
  server.failGet = false;
  assert.equal(server.state.games[gameKey('nes', ROM_B)].favorite, true, 'saved to the file as before');

  // The file was damaged meanwhile: everything goes on in this browser.
  server.readError = 'damaged';
  await harness.api.loadLibraryState();
  assert.equal(library.isFavorite('nes', ROM_A), true);
  server.readError = null;
  server.state = null;
  await harness.api.loadLibraryState();
  assert.deepEqual([ROM_A, ROM_B].map((rom) => library.isFavorite('nes', rom)), [true, true], 'and comes back from there');
});

test('LOOK AGAIN keeps a Favorite that was not saved yet, and one made while it reads', async () => {
  const harness = await collectionHarness({
    games: collectionGames(),
    realLibraryState: true,
    localStorage: new FakeLocalStorage(),
    serverLibraryState: stateWith({}),
  });
  const library = harness.api.LobbyLibraryState;
  await harness.api.flushLibraryState();
  library.toggleFavorite('nes', ROM_A);
  await harness.api.loadLibraryState(); // within the 300 ms
  assert.equal(library.isFavorite('nes', ROM_A), true);
  assert.equal(harness.libraryStateServer.state.games[gameKey('nes', ROM_A)].favorite, true);

  const reading = harness.api.loadLibraryState();
  library.toggleFavorite('nes', ROM_A);
  await reading;
  assert.equal(library.isFavorite('nes', ROM_A), false, 'newer than the file read');
  assert.equal(await harness.api.flushLibraryState(), true);
  assert.notEqual(harness.libraryStateServer.state.games[gameKey('nes', ROM_A)]?.favorite, true);
});

// ---------- a chosen folder that is not there (1.1) ----------

// A library with NES and a SNES folder on a stick; `plugged` says whether
// the stick is there (the server's answer for snes changes with it).
function goneFolderHarness(options = {}) {
  const snesGame = game('Super Game', { romPath: '/games/roms/snes/Super Game.sfc' });
  const nesGame = game('Plain Game', { romPath: '/games/roms/nes/Plain Game.nes' });
  const stick = { plugged: false };
  const fetches = [];
  const ok = (body) => ({ ok: true, status: 200, json: async () => body });
  const harness = createHarness({
    settingsText: 'snes.library.folder=/Volumes/STICK/snes\n',
    folders: { '/home/you': [] },
    ...options,
    fetch: async (url) => {
      fetches.push(url);
      if (url === '/api/systems') {
        if (options.systems) return ok(options.systems(stick));
        return ok([
          { id: 'nes', hasGamelist: false, hasGames: true },
          stick.plugged
            ? { id: 'snes', hasGamelist: false, hasGames: true, source: 'system' }
            : { id: 'snes', hasGamelist: false, hasGames: false, source: 'system', folder: 'missing' },
        ]);
      }
      if (url.includes('system=snes')) return ok({ games: [snesGame] });
      if (url.includes('system=nes')) return ok({ games: [nesGame] });
      if (url === '/api/exists') return ok({});
      return ok({ games: [] });
    },
  });
  const plugIn = () => {
    stick.plugged = true;
    harness.foldersServer.disk['/Volumes/STICK/snes'] = [];
  };
  const unplug = () => {
    stick.plugged = false;
    delete harness.foldersServer.disk['/Volumes/STICK/snes'];
  };
  return { harness, snesGame, nesGame, fetches, plugIn, unplug };
}

function currentCard(harness) {
  return harness.api.state.systems[harness.api.state.currentIndex];
}

test('a system whose own folder is not there keeps its card with LOOK AGAIN, and its games come back with the drive', async () => {
  const { harness, snesGame, fetches, plugIn } = goneFolderHarness({
    savedSelection: { systemId: 'snes', romPath: '/games/roms/snes/Super Game.sfc' },
    favoriteKeys: [JSON.stringify(['snes', '/games/roms/snes/Super Game.sfc'])],
  });
  await harness.api.init();
  await flushAsync(10);
  const { state, el } = harness.api;

  // The remembered card is the SNES card, NOT CONNECTED.
  assert.equal(currentCard(harness).id, 'snes');
  assert.equal(currentCard(harness).gone, 'system');
  assert.equal(el.sidebarTitle.textContent, 'NOT CONNECTED');
  const list = collectElementText(harness.elements.get('es-sidebar-list'));
  assert.match(list, /THE SNES FOLDER IS NOT THERE:\s*\/Volumes\/STICK\/snes/);
  assert.match(list, /LOOK AGAIN/);
  assert.equal(el.playBtn.textContent, '↻ LOOK AGAIN');
  assert.equal(el.playBtn.disabled, false);
  assert.match(el.gameDesc.textContent, /Plug the drive in, then LOOK AGAIN\. Their Favorites, history, settings and saves are kept\./);
  assert.equal(el.biosBadge.hidden, false);
  assert.equal(el.biosBadge.textContent, '⚠ NOT CONNECTED');
  assert.ok(el.systemLogo.classList.contains('is-gone'));
  assert.equal(harness.api.helpBarGameState(), 'gone');
  assert.deepEqual([...harness.api.helpBarLauncherPages('list', 'keyboard', 'gone', false)[0]].map((item) => (typeof item === 'string' ? item : item[1])),
    ['SYSTEM', 'ALL SYSTEMS', '|', 'LOOK AGAIN', 'SETTINGS']);
  assert.equal(state.demo.libraryEmpty, false);
  // Its games are no game of the library meanwhile, and nothing is written.
  assert.equal(fetches.some((url) => url.includes('system=snes')), false, 'the missing folder is not read');
  assert.deepEqual(harness.libraryStateCalls, [], 'the remembered game stays remembered');
  assert.deepEqual(harness.favoriteCalls, []);

  // The system picker shows it too, marked the same way.
  harness.api.openSystemPicker();
  await flushAsync(20);
  const tile = harness.api.systemPicker.tiles[harness.api.systemPicker.index];
  assert.ok(tile.classList.contains('is-gone'));
  assert.equal(collectElementText(tile).trim(), 'NOT CONNECTED');
  assert.equal(fetches.some((url) => url.includes('system=snes')), false, 'nor is it read for its number');
  harness.api.closeScreen();

  // ◀ ▶ step over it like any system.
  harness.api.stepSystem(-1);
  await flushAsync(10);
  assert.equal(currentCard(harness).id, 'nes');
  harness.api.stepSystem(1);
  await flushAsync(10);
  assert.equal(currentCard(harness).id, 'snes');
  assert.equal(el.sidebarTitle.textContent, 'NOT CONNECTED');

  // Enter looks again while the stick is still out: the same card.
  const asked = harness.foldersServer.requests.length;
  pressKey(harness, 'Enter');
  await flushAsync(20);
  assert.ok(harness.foldersServer.requests.length > asked, 'the server is asked to look again');
  assert.equal(currentCard(harness).gone, 'system');

  // With the stick in, LOOK AGAIN shows its games, the remembered one selected.
  plugIn();
  pressKey(harness, 'Enter');
  await flushAsync(20);
  assert.equal(currentCard(harness).id, 'snes');
  assert.equal(currentCard(harness).gone, undefined);
  assert.equal(state.activeGame, snesGame);
  assert.doesNotMatch(el.playBtn.textContent, /LOOK AGAIN/, 'PLAY is PLAY again');
  assert.equal(el.systemLogo.classList.contains('is-gone'), false);
  assert.deepEqual(harness.favoriteCalls, []);
});

test('a library folder that is not there is one card and no empty library: no demo offer', async () => {
  const { harness } = goneFolderHarness({
    settingsText: 'global.library.folder=/Volumes/RETRO\n',
    systems: () => [],
  });
  await harness.api.init();
  await flushAsync(10);
  const { state, el } = harness.api;
  assert.deepEqual([...state.systems.map((system) => system.id)], ['auto-library-folder']);
  assert.equal(currentCard(harness).gone, 'library');
  assert.equal(state.demo.libraryEmpty, false);
  assert.doesNotMatch(harness.elements.get('es-sidebar-list').innerHTML, /ROM shelves are empty/);
  assert.match(collectElementText(harness.elements.get('es-sidebar-list')), /THE LIBRARY FOLDER IS NOT THERE:\s*\/Volumes\/RETRO/);
  assert.match(el.gameDesc.textContent, /reads the library from \/Volumes\/RETRO.*The systems in it are left out until then/);
  enterLauncher(harness);
  assert.equal(harness.api.isScreenOpen(), false, 'no demo offer');
  // A click on LOOK AGAIN looks again.
  const asked = harness.foldersServer.requests.length;
  el.playBtn.click();
  await flushAsync(20);
  assert.ok(harness.foldersServer.requests.length > asked);
  assert.equal(currentCard(harness).gone, 'library');
});

test('the launcher notices a drive plugged in or taken out when it steps to a system or SETTINGS reads the folders', async () => {
  const { harness, plugIn, unplug, fetches } = goneFolderHarness();
  await harness.api.init();
  await flushAsync(10);
  const gone = () => harness.api.state.systems.find((system) => system.id === 'snes')?.gone;
  assert.equal(gone(), 'system');

  // Plugged in: the next step to another system reads the library again.
  plugIn();
  const systemsBefore = harness.foldersServer.requests.length;
  harness.api.stepSystem(1);
  const steppedTo = currentCard(harness).id;
  await flushAsync(20);
  assert.ok(harness.foldersServer.requests.length > systemsBefore);
  assert.equal(gone(), undefined, 'SNES has its games again');
  assert.equal(currentCard(harness).id, steppedTo, 'on the card stepped to');

  // A step with nothing changed reads nothing again.
  const readings = fetches.filter((url) => url === '/api/systems').length;
  const asked = harness.foldersServer.requests.length;
  harness.api.stepSystem(1);
  await flushAsync(20);
  assert.ok(harness.foldersServer.requests.length > asked, 'the folders are asked');
  assert.equal(fetches.filter((url) => url === '/api/systems').length, readings, 'the library is not read again');

  // Taken out: SETTINGS → LIBRARY FOLDERS shows it, and the carousel too.
  unplug();
  harness.api.openSettingsScreen({ section: 'library-folders' });
  await flushAsync(20);
  assert.match(screenRowTexts(harness)[0], /^LOOK AGAIN\s*1 NOT CONNECTED$/);
  assert.equal(gone(), 'system');
});

test('SETTINGS → ABOUT names the version, and WHAT\'S NEW lists the changelog\'s entries', async () => {
  const harness = createHarness();
  await harness.api.openSettingsScreen({ section: 'about' });
  await flushAsync(6);
  assert.match(screenBannerText(harness), /LOBBY240P 1\.1\.0\s*RELEASED 2027-01-20/);
  assert.match(screenRowTexts(harness)[1], /^WHAT'S NEW\s*ENTER$/);

  pressKey(harness, 'ArrowDown');
  pressKey(harness, 'Enter');
  assert.match(screenBannerText(harness), /WHAT'S NEW IN 1\.1\.0/);
  let rows = screenRowTexts(harness);
  assert.equal(rows.length, 2);
  assert.match(rows[0], /^Games in another folder\s*ADDED$/);
  assert.match(screenDetailText(harness), /A USB stick can be your library\./);
  pressKey(harness, 'ArrowDown');
  assert.match(screenDetailText(harness), /They start again\./);
  pressKey(harness, 'Enter');
  assert.match(screenBannerText(harness), /WHAT'S NEW IN/, 'Enter on an entry does nothing');

  // Escape closes the list first, then SETTINGS.
  pressKey(harness, 'Escape');
  assert.equal(harness.api.isScreenOpen('settings'), true);
  rows = screenRowTexts(harness);
  assert.match(rows[1], /^WHAT'S NEW/);
  assert.equal(harness.api.state.settingsScreen.row, 1, 'back on its row');
  pressKey(harness, 'Escape');
  assert.equal(harness.api.isScreenOpen('settings'), false);

  // Read once per page.
  await harness.api.openSettingsScreen({ section: 'about' });
  await flushAsync(6);
  assert.equal(harness.aboutServer.reads, 1);
  // Only at GLOBAL.
  assert.equal(harness.api.state.settingsScreen.level, 'global');
});

test('ABOUT says when the copy is a git clone, and can be read again after a failure', async () => {
  const harness = createHarness({ about: { version: '1.0.1', git: true, unreleased: true } });
  harness.aboutServer.fail = true;
  await harness.api.openSettingsScreen({ section: 'about' });
  await flushAsync(6);
  assert.match(screenRowTexts(harness)[0], /^WHAT'S NEW\s*NOT READ$/);
  assert.equal(harness.aboutServer.reads, 1, 'a failure is not asked again by itself');
  harness.aboutServer.fail = false;
  pressKey(harness, 'Enter');
  await flushAsync(6);
  assert.match(screenBannerText(harness), /LOBBY240P 1\.0\.1 \+ GIT\s*A GIT CLONE, WITH CHANGES AFTER 1\.0\.1/);
  assert.match(screenRowTexts(harness)[0], /^CHECK FOR UPDATES\s*GIT PULL$/);
  pressKey(harness, 'ArrowUp');
  pressKey(harness, 'Enter');
  await flushAsync(6);
  assert.deepEqual(harness.updateServer.requests, ['GET /api/update'], 'a git clone does not ask GitHub');
  assert.match(harness.elements.get('es-status-text').textContent, /GIT PULL/);
  pressKey(harness, 'ArrowDown');
  pressKey(harness, 'Enter');
  assert.match(screenBannerText(harness), /WHAT'S NEW AFTER 1\.0\.1\s*NOT RELEASED YET/);
});

test('ABOUT checks for updates on request, downloads one and says when it is ready', async () => {
  const harness = createHarness();
  const server = harness.updateServer;
  const rows = () => screenRowTexts(harness);
  const statusText = () => harness.elements.get('es-status-text').textContent;
  await harness.api.openSettingsScreen({ section: 'about' });
  await flushAsync(6);
  assert.match(rows()[0], /^CHECK FOR UPDATES\s*NOT CHECKED$/);
  assert.equal(rows().length, 2);
  assert.deepEqual(server.requests, ['GET /api/update'], 'nothing is checked by itself');

  // No internet.
  server.error = 'could not reach GitHub';
  pressKey(harness, 'Enter');
  assert.match(rows()[0], /CHECKING…$/);
  await flushAsync(6);
  assert.match(rows()[0], /NOT REACHED$/);
  assert.match(statusText(), /COULD NOT CHECK FOR UPDATES — COULD NOT REACH GITHUB\./);
  server.error = null;

  // Nothing newer.
  server.onCheck = { version: '1.1.0', date: '2027-01-20', size: 1, oneClick: true, newer: false };
  pressKey(harness, 'Enter');
  await flushAsync(6);
  assert.match(rows()[0], /UP TO DATE$/);
  assert.equal(rows().length, 2);

  // One downloaded before stays to be started beside a newer one, also when
  // that one is not signed.
  server.status = { ...server.status, ready: '1.2.0', canRestart: true };
  server.onCheck = { version: '1.3.0', date: '2027-03-05', size: 24 * 1048576, oneClick: true, newer: true };
  pressKey(harness, 'Enter');
  await flushAsync(6);
  assert.match(rows()[1], /^UPDATE TO 1\.3\.0/);
  assert.match(rows()[2], /^RESTART WITH 1\.2\.0/);
  server.onCheck = { ...server.onCheck, size: null, oneClick: false };
  pressKey(harness, 'Enter');
  await flushAsync(6);
  assert.match(rows()[1], /^1\.3\.0 IS NOT SIGNED/);
  assert.match(rows()[2], /^RESTART WITH 1\.2\.0/);
  server.status = { ...server.status, ready: null, canRestart: false };

  // A release without its signature is not offered, nor sent to elsewhere.
  server.onCheck = { version: '1.2.0', date: '2027-03-05', size: null, oneClick: false, newer: true };
  pressKey(harness, 'Enter');
  await flushAsync(6);
  assert.match(rows()[1], /^1\.2\.0 IS NOT SIGNED\s*NOT OFFERED$/);
  pressKey(harness, 'ArrowDown');
  assert.doesNotMatch(screenDetailText(harness), /github|download/i);
  pressKey(harness, 'ArrowUp');

  server.onCheck = { version: '1.2.0', date: '2027-03-05', size: 24 * 1048576, oneClick: true, newer: true };
  pressKey(harness, 'Enter');
  await flushAsync(6);
  assert.match(rows()[0], /1\.2\.0 IS OUT$/);
  assert.match(screenDetailText(harness), /1\.2\.0 was released on 2027-03-05/);
  assert.match(rows()[1], /^UPDATE TO 1\.2\.0\s*24\.0 MB$/);

  pressKey(harness, 'ArrowDown');
  pressKey(harness, 'Enter');
  await flushAsync(6);
  assert.equal(server.requests.at(-1), 'POST /api/update/install {"version":"1.2.0"}');
  assert.match(rows()[1], /^DOWNLOADING 1\.2\.0\s*0% · CANCEL$/);
  server.status = { ...server.status, job: { ...server.status.job, doneBytes: 6 * 1048576 } };
  await harness.api.pollUpdate();
  assert.match(rows()[1], /25% · CANCEL$/);
  assert.match(screenDetailText(harness), /6\.0 MB of 24\.0 MB/);

  // Enter cancels; the offer is back.
  pressKey(harness, 'Enter');
  await flushAsync(6);
  assert.equal(server.requests.at(-1), 'DELETE /api/update/install');
  assert.match(rows()[1], /^UPDATE TO 1\.2\.0/);

  // Again, up to a failure, and then to the end.
  pressKey(harness, 'Enter');
  await flushAsync(6);
  server.status = { ...server.status, job: { ...server.status.job, status: 'failed', error: 'the signature is not valid, so it was not installed' } };
  await harness.api.pollUpdate();
  assert.match(statusText(), /THE UPDATE TO 1\.2\.0 FAILED — THE SIGNATURE IS NOT VALID.*NOTHING WAS CHANGED\./);
  assert.match(rows()[1], /^UPDATE TO 1\.2\.0/);
  pressKey(harness, 'Enter');
  await flushAsync(6);
  server.status = { ...server.status, job: { ...server.status.job, status: 'verifying' } };
  await harness.api.pollUpdate();
  assert.match(rows()[1], /^CHECKING THE SIGNATURE/);
  server.status = { ...server.status, job: { ...server.status.job, status: 'unpacking', doneFiles: 5, totalFiles: 10 } };
  await harness.api.pollUpdate();
  assert.match(rows()[1], /^UNPACKING 1\.2\.0/);
  server.status = { ...server.status, ready: '1.2.0', job: { ...server.status.job, status: 'done' } };
  await harness.api.pollUpdate();
  assert.match(rows()[1], /^1\.2\.0 IS READY\s*START AGAIN$/);
  assert.match(statusText(), /1\.2\.0 IS DOWNLOADED AND CHECKED/);
  assert.match(rows()[2], /^WHAT'S NEW/);
});

// A harness whose timers the test runs itself, opened on ABOUT.
async function restartHarness(status, options = {}) {
  const timers = [];
  const harness = createHarness({ setTimeout: (callback, ms) => { timers.push({ callback, ms }); return timers.length; }, ...options });
  harness.updateServer.status = { ...harness.updateServer.status, canRestart: true, ...status };
  const notes = new Map();
  harness.window.sessionStorage = {
    getItem: (key) => notes.get(key) ?? null,
    setItem: (key, value) => notes.set(key, value),
    removeItem: (key) => notes.delete(key),
  };
  let reloads = 0;
  harness.window.location.reload = () => { reloads += 1; };
  await harness.api.openSettingsScreen({ section: 'about' });
  await flushAsync(6);
  return {
    harness,
    notes,
    reloads: () => reloads,
    poll: async () => {
      for (const timer of timers.splice(0).filter((entry) => entry.ms === 500)) timer.callback();
      await flushAsync(10);
    },
  };
}

test('RESTART WITH restarts the server and reloads the page when the other version answers', async () => {
  const { harness, notes, reloads, poll } = await restartHarness({ ready: '1.2.0' });
  const server = harness.updateServer;
  assert.match(screenRowTexts(harness)[1], /^RESTART WITH 1\.2\.0\s*ENTER$/);
  pressKey(harness, 'ArrowDown');

  // Not while a game is open in its own window.
  harness.api.state.playerOpen = true;
  pressKey(harness, 'Enter');
  await flushAsync(6);
  assert.match(harness.elements.get('es-status-text').textContent, /CLOSE IT FIRST/);
  assert.equal(server.requests.length, 1);
  harness.api.state.playerOpen = false;

  pressKey(harness, 'Enter');
  await flushAsync(10);
  assert.equal(server.requests.at(-1), 'POST /api/update/restart {"version":"1.2.0"}');
  assert.match(screenBannerText(harness), /STARTING LOBBY240P 1\.2\.0…\s*THIS PAGE COMES BACK BY ITSELF/);
  assert.equal(screenRowTexts(harness).length, 1);
  await poll(); // the old server still answers
  assert.equal(reloads(), 0);
  server.down = true;
  await poll();
  assert.equal(reloads(), 0);
  server.down = false;
  server.status = { ...server.status, processId: 'p2', version: '1.2.0' };
  await poll();
  assert.equal(reloads(), 1);
  assert.deepEqual([...notes.values()], ['1.2.0'], 'the page after it knows');
});

test('RESTART WITH waits for the settings being saved, and stays when one could not be', async () => {
  const { harness } = await restartHarness({ ready: '1.2.0' });
  const { api, updateServer: server } = harness;
  const restarts = () => server.requests.filter((entry) => entry.includes('/restart')).length;
  pressKey(harness, 'ArrowDown');

  let saved;
  api.state.settingsSaveChain = new Promise((resolve) => { saved = resolve; });
  pressKey(harness, 'Enter');
  await flushAsync(10);
  assert.equal(restarts(), 0, 'a setting is still being saved');

  // Nothing new joins it meanwhile.
  const changes = harness.settingsServer.requests.length;
  await api.saveCustomCollections(api.state.customCollections.doc);
  harness.api.saveSettingChange({ level: 'global' }, 'player.volume', 70);
  assert.match(harness.elements.get('es-status-text').textContent, /IS RESTARTING — TRY AGAIN IN A MOMENT/);
  assert.equal(harness.settingsServer.requests.length, changes);
  assert.equal(api.state.settings.entries.some((entry) => entry.key === 'player.volume'), false);
  api.state.saveFailed = true; // as saveSettingChange says it
  saved();
  await flushAsync(10);
  assert.equal(restarts(), 0);
  assert.match(screenRowTexts(harness)[1], /^RESTART WITH 1\.2\.0/, 'the rows are back');

  // Asked again: the failure was said.
  pressKey(harness, 'Enter');
  await flushAsync(10);
  assert.equal(restarts(), 1);
});

test('RESTART WITH stays when a collection could not be saved, and no game starts meanwhile', async () => {
  const { harness } = await restartHarness({ ready: '1.2.0' });
  const { api, updateServer: server } = harness;
  const restarts = () => server.requests.filter((entry) => entry.includes('/restart')).length;
  harness.collectionsServer.handle = () => { throw new TypeError('disk full'); };
  api.saveCustomCollections(api.state.customCollections.doc);
  pressKey(harness, 'ArrowDown');
  pressKey(harness, 'Enter');

  installSystemState(harness, [game('Ruby')]);
  api.state.activeGame = api.state.activeGames[0];
  api.launchGame(api.state.activeGame, { core: 'nes' }, 1);
  assert.equal(harness.openCalls.length, 0);
  assert.equal(api.state.playerOpen, false);
  assert.match(harness.elements.get('es-status-text').textContent, /IS RESTARTING/);

  await flushAsync(12);
  assert.equal(restarts(), 0);
  assert.match(screenRowTexts(harness)[1], /^RESTART WITH 1\.2\.0/);
});

test('RESTART WITH does not cut an import in two, and no import starts during a restart', async () => {
  const { harness } = await restartHarness({ ready: '1.2.0' }, {
    realLibraryState: true, localStorage: new FakeLocalStorage(), console: QUIET_CONSOLE,
  });
  const { api, updateServer: server, collectionsServer } = harness;
  const restarts = () => server.requests.filter((entry) => entry.includes('/restart')).length;
  const statusText = () => harness.elements.get('es-status-text').textContent;
  await api.loadLibraryState();
  const text = JSON.stringify({
    version: 3, selection: null, games: {},
    collections: { version: 1, collections: [{ id: 'ccc333', name: 'PUZZLE', games: [['A', '/games/roms/A/alpha.zip']] }] },
  });

  const importing = api.importLibraryDataText(text); // its first save is under way
  pressKey(harness, 'ArrowDown');
  pressKey(harness, 'Enter');
  assert.match(statusText(), /STILL SAVING — TRY AGAIN/);
  assert.equal(await importing, true);
  assert.equal(collectionsServer.puts.length, 1, 'all of it was saved');
  assert.equal(restarts(), 0);

  pressKey(harness, 'Enter');
  assert.equal(await api.importLibraryDataText(text), false);
  assert.match(statusText(), /IS RESTARTING/);
  await flushAsync(12);
  assert.equal(restarts(), 1);
  assert.equal(collectionsServer.puts.length, 1);
});

test('a report keeps its scroll position while a download goes on', async () => {
  const harness = createHarness();
  await harness.api.openSettingsScreen({ section: 'statistics' });
  await flushAsync(10);
  const screen = harness.elements.get('es-screen');
  const report = () => findNodes(screen, (node) => node.id === 'es-screen-report')[0];
  harness.elements.get = (id) => (id === 'es-screen-report' ? report() : Map.prototype.get.call(harness.elements, id));
  report().scrollTop = 320;
  harness.updateServer.status = { ...harness.updateServer.status, job: { version: '1.2.0', status: 'downloading', doneBytes: 1, totalBytes: 2 } };
  const before = report();
  await harness.api.pollUpdate();
  assert.ok(report() !== before, 'drawn again');
  assert.equal(report().scrollTop, 320);
  await harness.api.openSettingsScreen({ section: 'library-health' });
  await flushAsync(10);
  assert.notEqual(report().scrollTop, 320, 'another report starts at its top');
  harness.updateServer.status = { ...harness.updateServer.status, job: null }; // ends the polling
  await harness.api.pollUpdate();
});

test('GO BACK TO the version before; a server that stays away is said', async () => {
  const { harness, reloads, poll } = await restartHarness({ earlier: '1.0.9' });
  assert.match(screenRowTexts(harness)[1], /^GO BACK TO 1\.0\.9/);
  pressKey(harness, 'ArrowDown');
  harness.updateServer.error = 'EmulatorJS is being installed';
  pressKey(harness, 'Enter');
  await flushAsync(10);
  assert.match(harness.elements.get('es-status-text').textContent, /COULD NOT RESTART — EMULATORJS IS BEING INSTALLED/);
  assert.match(screenRowTexts(harness)[1], /^GO BACK TO/, 'the rows are back');
  harness.updateServer.error = null;

  pressKey(harness, 'Enter');
  await flushAsync(10);
  harness.updateServer.down = true;
  for (let tries = 0; tries < 130; tries += 1) await poll();
  assert.doesNotMatch(harness.elements.get('es-status-text').textContent, /DID NOT COME BACK/, 'start.js may still wait for it');
  for (let tries = 0; tries < 25; tries += 1) await poll();
  assert.equal(reloads(), 0);
  assert.match(harness.elements.get('es-status-text').textContent, /DID NOT COME BACK/);
});

test('ABOUT says when a version did not start', async () => {
  const { harness } = await restartHarness({ failed: '1.2.0' });
  assert.match(screenRowTexts(harness)[1], /^1\.2\.0 DID NOT START\s*REMOVED$/);
});

test('ABOUT shows an update that a page before started', async () => {
  const harness = createHarness();
  harness.updateServer.status = { ...harness.updateServer.status, ready: '1.2.0' };
  await harness.api.loadAbout(); // as LIBRARY HEALTH does
  await harness.api.openSettingsScreen({ section: 'about' });
  await flushAsync(6);
  assert.match(screenRowTexts(harness)[1], /^1\.2\.0 IS READY\s*START AGAIN$/);
});

test('LIBRARY HEALTH starts with the version', () => {
  const harness = createHarness();
  const report = {
    ...LibraryDiagnostics.deriveReport([], null, { biosKeyFor: (id) => id, labelFor: (id) => id }),
    reservedFolders: [],
    about: harness.aboutServer.info,
  };
  assert.match(collectElementText(harness.api.renderLibraryHealth(report)),
    /^\s*LOBBY240P\s*VERSION 1\.1\.0 · RELEASED 2027-01-20\s*NODE\.JS 22\.12\.0 · macOS · STARTED FROM system\/\s*SYSTEMS/);
  assert.match(collectElementText(harness.api.renderLibraryHealth({ ...report, about: null })), /THE VERSION COULD NOT BE READ/);
});

test('LIBRARY HEALTH lists the chosen folders and counts a system that is not connected', async () => {
  const { harness } = goneFolderHarness();
  await harness.api.init();
  await flushAsync(10);
  const report = {
    ...LibraryDiagnostics.deriveReport([], null, { biosKeyFor: (id) => id, labelFor: (id) => id }),
    reservedFolders: [],
    folders: {
      library: { configured: '/home/you/Games', available: true, error: null, hasRoms: true, hasBios: true, systems: ['gba', 'nes'] },
      systems: {
        snes: { configured: '/Volumes/STICK/snes', available: false, error: 'missing' },
        psx: { configured: '/opt/Lobby240p/saves', available: false, error: 'refused' },
        gb: { configured: '/Volumes/CLOSED/gb', available: false, error: 'unreadable' },
      },
    },
    notConnected: 1,
  };
  const text = collectElementText(harness.api.renderLibraryHealth(report));
  assert.match(text, /1 DETECTED/);
  assert.match(text, /· 1 NOT CONNECTED/);
  assert.match(text, /LIBRARY FOLDERS\s*4 CHOSEN FOLDERS · 1 NOT CONNECTED — PLUG IT IN, THEN LOOK AGAIN · 1 NOT READABLE — ALLOW LOBBY240P TO READ IT, THEN LOOK AGAIN · 1 NOT USED/);
  assert.match(text, /GB FOLDER: NOT READABLE .* — \/Volumes\/CLOSED\/gb/);
  assert.match(text, /LIBRARY FOLDER: CONNECTED — \/home\/you\/Games · 2 SYSTEMS · BIOS\//);
  assert.match(text, /PSX FOLDER: NOT USED \(LOBBY240P'S OWN FOLDER\) — \/opt\/Lobby240p\/saves/);
  assert.match(text, /SNES FOLDER: NOT CONNECTED — \/Volumes\/STICK\/snes/);
  assert.match(text, /THEIR FAVORITES, HISTORY, SETTINGS AND SAVES ARE KEPT/);
  assert.match(collectElementText(harness.api.renderLibraryHealth({ ...report, folders: { library: null, systems: {} }, notConnected: 0 })),
    /NO FOLDER CHOSEN — GAMES COME FROM games\/roms\//);
  const unknown = collectElementText(harness.api.renderLibraryHealth({
    ...report,
    folders: { library: { ...report.folders.library, unknown: [{ name: 'gameboy', suggested: 'gb' }, { name: 'misc', suggested: null }] }, systems: {} },
    notConnected: 0,
  }));
  assert.match(unknown, /1 CHOSEN FOLDER · ALL CONNECTED · 2 FOLDER NAMES NOT KNOWN/);
  assert.match(unknown, /roms\/gameboy: NOT A SYSTEM NAME LOBBY240P KNOWS — RENAME IT gb/);
  assert.match(unknown, /roms\/misc: NOT A SYSTEM NAME LOBBY240P KNOWS — SEE SYSTEM FOLDER NAMES IN THE GUIDE/);

  // Collecting skips the missing folder and asks for the folders afresh.
  const collected = await harness.api.collectLibraryHealth();
  assert.equal(collected.notConnected, 1);
  assert.equal(collected.folders.systems.snes.available, false);
});

// ---------- SETTINGS → GAMES NOT FOUND (1.2) ----------

function lostGame(name, match, files = [], has = {}) {
  return {
    systemId: 'nes', romPath: `/games/roms/nes/${name}.nes`, known: true, match,
    has: { favorite: false, playCount: 0, playTime: 0, collections: 0, settings: 0, saves: 0, ...has },
    files: files.map((file) => ({ systemId: 'nes', has: null, ...(typeof file === 'string' ? { romPath: `/games/roms/nes/${file}` } : file) })),
  };
}

const LOST_GAMES = () => [
  lostGame('Nowhere', null, [], { playCount: 1 }),
  lostGame('Moon', 'content', ['Moon (Europe).nes'], { favorite: true, playCount: 7, playTime: 3900, saves: 2 }),
  lostGame('Twin', 'content', ['Twin A.nes', { romPath: '/games/roms/nes/Twin B.nes', has: { favorite: false, playCount: 2, playTime: 0, collections: 0, settings: 0, saves: 0 } }], { saves: 1 }),
  lostGame('Same', 'name', ['sub/Same.nes'], { playCount: 1 }),
  lostGame('Alike', 'title', ['Alike (Japan).nes'], { playCount: 1 }),
];

const lostFetch = async (url) => {
  if (url === '/api/systems') return { ok: true, status: 200, json: async () => [{ id: 'nes', hasGamelist: true, hasGames: true }] };
  if (url === '/api/exists') return { ok: true, status: 200, json: async () => ({}) };
  return { ok: true, status: 200, text: async () => String(url), json: async () => ({ games: [] }) };
};

async function lostGamesHarness(options = {}) {
  const { harness } = await settingsHarness({ lostGames: LOST_GAMES(), fetch: lostFetch, ...options });
  await openSettings(harness);
  await flushAsync(10);
  if (harness.lostGamesServer.games.length) {
    harness.api.selectSettingsSection('games-not-found');
    await flushAsync();
  }
  return harness;
}

test('GAMES NOT FOUND is a section only while a game is lost, at the global level', async () => {
  const none = await lostGamesHarness({ lostGames: [] });
  assert.equal(screenSectionIds(none).includes('games-not-found'), false);

  const harness = await lostGamesHarness();
  const sections = screenSectionIds(harness);
  assert.equal(sections[sections.indexOf('library-health') + 1], 'games-not-found');
  assert.equal(harness.lostGamesServer.reads, 1, 'asked once for an opening of SETTINGS');
  harness.api.selectSettingsLevel('system');
  assert.equal(screenSectionIds(harness).includes('games-not-found'), false);
});

test('GAMES NOT FOUND lists the matched games first and says how sure a match is', async () => {
  const harness = await lostGamesHarness();
  const rows = screenRowTexts(harness);
  assert.deepEqual(rows.map((text) => text.split(' ')[0]), ['Moon', 'Twin', 'Same', 'Alike', 'Nowhere']);
  for (const [index, value] of ['FOUND', '2 FILES', 'SAME NAME', 'SIMILAR NAME', 'NO MATCH'].entries()) assert.ok(rows[index].includes(value), rows[index]);
  assert.match(screenBannerText(harness), /RENAMED OR MOVED\?/);
  assert.match(screenText(harness), /You have ★ Favorite · 7 plays · 1 h 5 min · 2 saves/);
  assert.match(screenText(harness), /nes\/Moon \(Europe\)\.nes/);
  assert.equal(harness.api.helpBarContext(), 'lost-games');
  selectScreenRow(harness, /^Alike/);
  assert.match(screenText(harness), /may be another version/);
  selectScreenRow(harness, /^Nowhere/);
  assert.match(screenText(harness), /No file in your library matches/);
  pressKey(harness, 'Enter');
  assert.equal(harness.api.helpBarContext(), 'lost-games', 'a game without a file does not open');
});

test('a lost game opens its files; nothing is joined before a file is chosen, and Escape goes back to the game', async () => {
  const harness = await lostGamesHarness();
  selectScreenRow(harness, /^Twin/);
  pressKey(harness, 'Enter');
  assert.deepEqual(screenRowTexts(harness).map((text) => text.replace(/\s+/g, ' ')), ['nes/Twin A.nes JOIN', 'nes/Twin B.nes JOIN', 'CANCEL BACK']);
  assert.equal(harness.api.helpBarContext(), 'lost-files');
  const section = findNodes(harness.elements.get('es-screen'), (node) => node.dataset?.section === 'games-not-found')[0];
  assert.match(collectElementText(section), /GAMES NOT FOUND 5/, 'the games are counted, not the files');
  selectScreenRow(harness, /Twin B/);
  assert.match(screenText(harness), /The file has 2 plays: both are kept/);
  assert.match(screenText(harness), /cannot be undone/);
  pressKey(harness, 'Escape');
  assert.equal(harness.api.isScreenOpen('settings'), true);
  assert.equal(harness.api.state.settingsScreen.row, 1);
  pressKey(harness, 'Enter');
  selectScreenRow(harness, /^CANCEL/);
  pressKey(harness, 'Enter');
  assert.equal(harness.api.helpBarContext(), 'lost-games');
  assert.deepEqual(harness.lostGamesServer.joins, []);
});

const moonRecord = (romPath, extras = {}) => ({
  [JSON.stringify(['nes', romPath])]: { systemId: 'nes', romPath, favorite: true, playCount: 7, lastPlayed: 1000, ...extras },
});

test('JOIN saves what waits, sends both games and reads the changed files again', async () => {
  const from = '/games/roms/nes/Moon.nes';
  const to = '/games/roms/nes/Moon (Europe).nes';
  const harness = await lostGamesHarness({
    realLibraryState: true,
    serverLibraryState: { version: 3, selection: null, games: moonRecord(from) },
    collections: { version: 1, collections: [] },
    onJoin(body, { libraryStateServer, collectionsServer }) {
      const games = { ...libraryStateServer.state.games };
      delete games[JSON.stringify(['nes', from])];
      libraryStateServer.writeElsewhere({ ...libraryStateServer.state, games: { ...games, ...moonRecord(to) } });
      collectionsServer.writeElsewhere(collectionsServer.doc);
    },
  });
  await harness.api.loadLibraryState();
  const { LobbyLibraryState } = harness.api;
  LobbyLibraryState.toggleFavorite('nes', '/games/roms/nes/Other.nes'); // its save still waits
  selectScreenRow(harness, /^Moon/);
  pressKey(harness, 'Enter');
  pressKey(harness, 'Enter');
  pressKey(harness, 'Enter'); // a second press while joining
  await flushAsync(60);

  assert.deepEqual(harness.lostGamesServer.joins, [{ from: { systemId: 'nes', romPath: from }, to: { systemId: 'nes', romPath: to } }]);
  const records = Object.values(LobbyLibraryState.load().games).map((record) => record.romPath).sort();
  assert.deepEqual(records, [to, '/games/roms/nes/Other.nes'], 'the waiting change is kept and the old name does not return');
  assert.match(screenBannerText(harness), /JOINED Moon is now nes\/Moon \(Europe\)\.nes: ★ Favorite · 7 plays · 1 h 5 min · 2 saves\./);
  assert.doesNotMatch(screenRowTexts(harness).join('|'), /Moon/);

  LobbyLibraryState.toggleFavorite('nes', '/games/roms/nes/Third.nes');
  assert.equal(await harness.api.flushLibraryState(), true);
  assert.equal(await harness.api.saveCustomCollections({ version: 1, collections: [] }), true);
  assert.equal(harness.collectionsServer.conflicts, 0);
  assert.equal(harness.api.tabGuard.isActive(), true);
});

test('joining the last lost game says so; the section goes when SETTINGS is opened again', async () => {
  const harness = await lostGamesHarness({
    realLibraryState: true, serverLibraryState: { version: 3, selection: null, games: {} }, lostGames: [LOST_GAMES()[1]],
  });
  await harness.api.loadLibraryState();
  pressKey(harness, 'Enter');
  pressKey(harness, 'Enter');
  await flushAsync(60);
  assert.match(screenBannerText(harness), /JOINED/);
  assert.match(screenRowTexts(harness)[0], /NO GAME IS LOST/);
  harness.api.closeScreen();
  await openSettings(harness);
  await flushAsync(10);
  assert.equal(screenSectionIds(harness).includes('games-not-found'), false);
});

test('a refused joining is told and the game stays; without a saved play history nothing is joined', async () => {
  const options = { realLibraryState: true, serverLibraryState: { version: 3, selection: null, games: {} }, console: QUIET_CONSOLE };
  const harness = await lostGamesHarness(options);
  await harness.api.loadLibraryState();
  harness.lostGamesServer.joinAnswer = { status: 409, body: { error: 'no', code: 'not-a-match' } };
  pressKey(harness, 'Enter');
  pressKey(harness, 'Enter');
  await flushAsync(60);
  assert.match(screenBannerText(harness), /NOT JOINED The library has changed since/);
  assert.match(screenRowTexts(harness)[0], /Moon/);

  const unsaved = await lostGamesHarness({ ...options, libraryStatePutFails: true });
  await unsaved.api.loadLibraryState();
  unsaved.api.LobbyLibraryState.toggleFavorite('nes', '/games/roms/nes/Other.nes');
  pressKey(unsaved, 'Enter');
  pressKey(unsaved, 'Enter');
  await flushAsync(60);
  assert.deepEqual(unsaved.lostGamesServer.joins, []);
  assert.match(screenBannerText(unsaved), /NOT JOINED The play history could not be saved first/);
});

test('LIBRARY HEALTH counts the lost games and what could not be checked', async () => {
  const { harness } = await settingsHarness({ lostGames: LOST_GAMES(), console: QUIET_CONSOLE });
  const text = async () => collectElementText(harness.api.renderLibraryHealth(await harness.api.collectLibraryHealth()));
  Object.assign(harness.lostGamesServer.extra, { notConnected: 3, notDownloaded: 1, complete: false });
  const some = await text();
  assert.match(some, /5 GAMES YOU PLAYED OR SAVED ARE NOT WHERE THEY WERE/);
  assert.match(some, /4 MAY BE ANOTHER FILE NOW: SEE GAMES NOT FOUND/);
  assert.match(some, /3 GAMES IN A FOLDER THAT IS NOT CONNECTED/);
  assert.match(some, /1 FILE NOT DOWNLOADED FROM THE CLOUD: COMPARED BY NAME ONLY/);
  assert.match(some, /GAMES MAY BE MISSING HERE/);
  harness.lostGamesServer.games = [];
  assert.match(await text(), /EVERY GAME YOU PLAYED OR SAVED HAS ITS FILE/);
  harness.lostGamesServer.fail = true;
  assert.match(await text(), /YOUR GAMES COULD NOT BE CHECKED/);
});

// ---------- the attract mode (attractMode.js) ----------

async function attractHarness({ settingsText = '', videos = {}, ...options } = {}) {
  const heads = [];
  const bare = (system, name) => game(name, { romPath: `/games/roms/${system}/${name}.zip`, image: `/games/roms/${system}/${name}.png`, video: `/games/roms/${system}/${name}.mp4` });
  const harness = await collectionHarness({
    games: { A: [bare('A', 'Alpha'), bare('A', 'Beta')], B: [bare('B', 'Gamma'), bare('B', 'ZZZ(notgame):#NONGAME [BIOS] Chip'), game('Silent', { romPath: '/games/roms/B/Silent.zip' })] },
    settingsText,
    helpBar: true,
    head: async (url) => {
      heads.push(url);
      const name = decodeURIComponent(url).split('/').pop();
      return { ok: videos[name] !== 'missing', headers: { get: () => (videos[name] === 'cloud' ? '1' : null) } };
    },
    ...options,
  });
  const { api } = harness;
  const start = async (minutes = 5) => {
    api.attractTick(api.attract.lastInput + minutes * 60000);
    await flushAsync(20);
    return api.attract.session;
  };
  return { harness, api, heads, start, shown: () => api.attract.session?.games[api.attract.session.at]?.name ?? null };
}

test('the attract mode starts after the minutes of its setting, over the launcher, and ends with any key', async () => {
  const { api, heads, start, harness } = await attractHarness();
  const before = api.state.activeGame;
  assert.equal(await start(4.9), null);
  assert.deepEqual(heads, [], 'nothing is asked before');
  const session = await start(5);
  assert.ok(session);
  assert.equal(api.helpBarContext(), 'attract');
  assert.equal(harness.elements.get('es-game-video')?.paused ?? true, true, 'the preview stands still');
  assert.ok(session.video.src.endsWith('.mp4'));
  pressKey(harness, 'x');
  assert.equal(api.attract.session, null);
  assert.equal(api.state.activeGame, before, 'back where the user was');
  assert.equal(api.state.playerOpen, false);

  for (const [settingsText, minutes, runs] of [['global.ui.attractMode=off\n', 600, false], ['global.ui.attractMode=2\n', 2, true], ['global.ui.attractMode=10\n', 9, false]]) {
    assert.equal(!!(await (await attractHarness({ settingsText })).start(minutes)), runs, settingsText);
  }
});

test('the attract mode shows games with a video that is on this computer; → ← go through them, Enter goes to one', async () => {
  const { api, start, shown, harness } = await attractHarness({ videos: { 'Alpha.mp4': 'cloud', 'Beta.mp4': 'missing' } });
  await start();
  assert.equal(shown(), 'Gamma', 'the one left');
  pressKey(harness, 'Enter');
  await flushAsync(20);
  assert.equal(api.attract.session, null);
  assert.equal(api.state.systems[api.state.currentIndex].id, 'B');
  assert.equal(api.state.activeGame.name, 'Gamma');
  assert.equal(api.state.playerOpen, false, 'it is not started');

  const two = await attractHarness();
  await two.start();
  const first = two.shown();
  pressKey(two.harness, 'ArrowRight');
  await flushAsync(20);
  const second = two.shown();
  assert.notEqual(second, first);
  pressKey(two.harness, 'ArrowLeft');
  await flushAsync(20);
  assert.equal(two.shown(), first);
  two.api.attract.session.video.onended();
  await flushAsync(20);
  assert.equal(two.shown(), second, 'a video that ends goes on to the next');
});

test('the attract mode and SURPRISE reach a game that a LIST filter leaves out; a filter that has it stays', async () => {
  for (const way of ['attract', 'surprise']) {
    for (const [filters, kept] of [[{ players: '2' }, false], [{ players: '4' }, true]]) {
      const { api, start, shown, harness } = await attractHarness({ videos: { 'Alpha.mp4': 'missing', 'Gamma.mp4': 'missing' } });
      const { games } = await api.loadSystemGames('A');
      games.find(({ name }) => name === 'Alpha').players = '2';
      games.find(({ name }) => name === 'Beta').players = '4';
      api.state.listFilters.A = filters;
      if (way === 'attract') {
        await start();
        assert.equal(shown(), 'Beta');
        pressKey(harness, 'Enter');
      } else {
        api.state.systems = api.state.systems.filter(({ id }) => id !== 'B');
        api.state.activeGame = games.find(({ name }) => name === 'Alpha'); // not picked again
        api.state.activeGame.systemId = 'A';
        await api.surpriseMe(() => 0.99);
      }
      await flushAsync(20);
      assert.equal(api.state.activeGame.name, 'Beta', way);
      assert.deepEqual(api.state.listFilters.A, kept ? filters : undefined, way);
    }
  }
});

test('the minutes of the attract mode begin again when a game or another window is left', async () => {
  for (const leaveFor of ['popup', 'page', 'other window']) {
    const { api, harness } = await attractHarness();
    const now = Date.now();
    const since = now - 30 * 60000;
    api.attract.lastInput = since; // the key that started the game
    if (leaveFor === 'other window') harness.document.hasFocus = () => false;
    else api.state.playerOpen = true;
    if (leaveFor === 'page') Object.assign(api.playerSession, { active: true, dialogOpen: true, dialogMode: 'menu', startedAt: since, systemId: 'A', romPath: '/games/roms/A/Alpha.zip' });
    api.attractTick(now);
    if (leaveFor === 'page') api.closeInlinePlayer();
    api.state.playerOpen = false;
    harness.document.hasFocus = () => true;
    for (const [minutes, runs] of [[0, false], [4.9, false], [5, true]]) {
      api.attractTick(now + minutes * 60000);
      await flushAsync(20);
      assert.equal(!!api.attract.session, runs, `${leaveFor}, ${minutes} minutes later`);
    }
  }
});

test('the attract mode ends by itself after 30 minutes and waits for input; without videos it does not start', async () => {
  const { api, start, harness } = await attractHarness();
  const session = await start();
  api.attractTick(session.startedAt + 30 * 60000);
  assert.equal(api.attract.session, null);
  assert.equal(await start(600), null, 'not again without input');
  pressKey(harness, 'Shift');
  assert.ok(await start(5));

  const none = await attractHarness({ videos: { 'Alpha.mp4': 'cloud', 'Beta.mp4': 'cloud', 'Gamma.mp4': 'cloud' } });
  assert.equal(await none.start(), null);
  const asked = none.heads.length;
  assert.equal(await none.start(600), null);
  assert.equal(none.heads.length, asked, 'nor is it tried every second');
});

test('the attract mode stays away from screens, games, downloads and a hidden page, and input calls it off', async () => {
  const { api, start, harness } = await attractHarness();
  api.openScreen({ id: 'test', commands: {} });
  assert.equal(await start(), null);
  api.closeScreen();
  for (const [set, clear] of [
    [() => { api.state.playerOpen = true; }, () => { api.state.playerOpen = false; }],
    [() => { api.state.demo.busy = true; }, () => { api.state.demo.busy = false; }],
    [() => { api.state.runtime.job = { status: 'running' }; }, () => { api.state.runtime.job = null; }],
    [() => { harness.document.hidden = true; }, () => { harness.document.hidden = false; }],
  ]) {
    set();
    assert.equal(await start(), null);
    clear();
  }
  api.attractTick(api.attract.lastInput + 300000);
  assert.ok(api.attract.preparing);
  pressKey(harness, 'Shift');
  await flushAsync(20);
  assert.equal(api.attract.session, null, 'a key while it was being prepared');
  const session = await start();
  api.state.playerOpen = true;
  api.attractTick(session.startedAt + 1000);
  assert.equal(api.attract.session, null);
});

test('the attract mode picks a system by the root of its size, then a title, however many versions it has', () => {
  const { api } = createHarness();
  const big = Array.from({ length: 100 }, (_, index) => [`big ${index}`]);
  const small = [['a1', 'a2', 'a3'], ['b']];
  const pick = (...values) => api.pickAttractGame([big, small], () => values.shift() ?? 0);
  assert.equal(pick(0.87, 0.5), 'big 50');
  assert.equal(pick(0.89, 0, 0.99), 'a3');
  assert.equal(pick(0.89, 0.6), 'b');
  assert.equal(pick(0.999999, 0.999999), 'b');
  assert.equal(api.pickAttractGame([]), null);
});

test('every system Lobby240p knows has a logo, also under another folder name', () => {
  const { api } = createHarness();
  const { SYSTEM_DEFINITIONS } = require('../system/js/systemDefinitions.js');
  const missing = Object.keys(SYSTEM_DEFINITIONS).filter((id) => !fs.existsSync(path.resolve(__dirname, '..', 'system', api.systemLogoUrl(id))));
  assert.deepEqual(missing, ['segacd32x'], 'the theme has none');
  assert.equal(api.systemLogoUrl('segaSaturn'), 'themes/default/systems_data/logo/saturn.svg');
  assert.equal(api.systemLogoUrl('nes'), 'themes/default/systems_data/logo/nes.svg');
});

// ---------- the launcher on a device (1.3, deviceView.js) ----------

const DEVICE_HOST = '192.168.1.20';

test('a device keeps its settings in its browser, over those of the computer', async () => {
  const localStorage = new FakeLocalStorage();
  const options = { hostname: DEVICE_HOST, localStorage, settingsText: 'global.player.volume=70\nnes.player.shader=crt-easymode.glslp\n' };
  const { harness } = await settingsHarness(options);
  const { api } = harness;
  const scope = (level) => ({ level, systemId: level === 'global' ? null : 'nes', gamePath: null });
  assert.equal(api.effectiveSetting('player.volume'), 70, 'as on the computer at first');

  assert.equal(await api.saveSettingChange(scope('global'), 'player.volume', 20), true);
  await api.saveSettingChange(scope('system'), 'player.shader', null);
  assert.equal(api.effectiveSetting('player.volume'), 20);
  assert.notEqual(api.effectiveSetting('player.shader', 'nes'), 'crt-easymode.glslp', 'the computer\'s line is set aside');
  assert.equal(await api.saveSettingChange(scope('global'), 'library.folder', '/tmp'), false);
  assert.equal(harness.settingsServer.requests.length, 0, 'the computer is asked for nothing');

  // The page is loaded again; the computer's other settings still count.
  const { harness: later } = await settingsHarness({ ...options, settingsText: `${options.settingsText}global.list.sort=rating\n` });
  assert.equal(later.api.effectiveSetting('player.volume'), 20);
  assert.equal(later.api.effectiveSetting('list.sort'), 'rating');
  await later.api.saveSettingChange(scope('global'), 'player.volume', 70);
  assert.deepEqual(JSON.parse(localStorage.getItem('lobby240p_device_settings')).map(({ key }) => key), ['player.shader'],
    'back at the computer\'s value it follows the computer');
});

test('a device whose browser keeps nothing, or holds nonsense, still has settings', async () => {
  const localStorage = new FakeLocalStorage();
  localStorage.setItem('lobby240p_device_settings', JSON.stringify([
    null, { level: 'global', key: 'library.folder', value: '/x' }, { level: 'global', key: 'player.volume', value: 'loud' },
    { level: 'global', key: 'ui.sounds', value: false },
  ]));
  localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  const { harness } = await settingsHarness({ hostname: DEVICE_HOST, localStorage });
  assert.equal(harness.api.effectiveSetting('library.folder'), '');
  assert.equal(harness.api.effectiveSetting('player.volume'), 50);
  assert.equal(harness.api.effectiveSetting('ui.sounds'), false);
  assert.equal(await harness.api.saveSettingChange({ level: 'global', systemId: null, gamePath: null }, 'player.volume', 30), true);
  assert.equal(harness.api.effectiveSetting('player.volume'), 30);
  assert.match(harness.elements.get('es-status-text').textContent, /UNTIL THE PAGE IS CLOSED/);
});

test('SETTINGS on a device has only what is its own, and AS ON THE COMPUTER forgets it', async () => {
  const { harness } = await settingsHarness({ hostname: DEVICE_HOST, localStorage: new FakeLocalStorage() });
  await openSettings(harness, 'player');
  assert.deepEqual(screenSectionIds(harness), ['previews', 'player', 'shaders', 'saves', 'interface', 'list', 'collections', 'statistics', 'reset']);
  assert.equal(harness.lostGamesServer.reads, 0);
  assert.match(screenBannerText(harness), /ONLY ON THIS DEVICE Everything is as on the computer/);
  selectScreenRow(harness, /GAME VOLUME/);
  assert.match(screenDetailText(harness), /As on the computer\./);
  pressKey(harness, 'ArrowRight');
  assert.match(screenDetailText(harness), /Changed on this device\./);
  assert.match(screenBannerText(harness), /1 setting changed here/);

  harness.api.selectSettingsSection('saves');
  assert.equal(screenRowTexts(harness).length, 1, 'not how many saves are kept');
  harness.api.selectSettingsSection('reset');
  assert.match(screenRowTexts(harness)[0], /AS ON THE COMPUTER ENTER/);
  pressKey(harness, 'Enter');
  assert.match(screenRowTexts(harness)[0], /PRESS AGAIN/);
  pressKey(harness, 'Enter');
  assert.match(screenRowTexts(harness)[0], /NO CHANGES/);
  pressKey(harness, 'Enter');
  assert.match(screenRowTexts(harness)[0], /NO CHANGES/, 'nothing to ask about');
  assert.equal(harness.api.effectiveSetting('player.volume'), 50);
  assert.equal(harness.settingsServer.resets.length, 0);

  pressKey(harness, 'Escape');
  pressKey(harness, 'h');
  await flushAsync();
  assert.equal(harness.api.isScreenOpen(), false, 'there is no LIBRARY HEALTH');
});

test('a device remembers its own place and leaves the computer\'s alone', async () => {
  const localStorage = new FakeLocalStorage();
  const serverLibraryState = { ...stateWith({}), selection: { systemId: 'nes', romPath: ROM_A } };
  const options = { hostname: DEVICE_HOST, realLibraryState: true, localStorage, serverLibraryState };
  const harness = createHarness(options);
  await harness.api.loadLibraryState();
  const library = harness.api.LobbyLibraryState;
  assert.equal(library.getSelection().romPath, ROM_A, 'a new device starts where the computer is');
  library.setSelection('snes', ROM_B);
  await harness.api.flushLibraryState();
  assert.equal(harness.libraryStateServer.puts.length, 0);
  library.toggleFavorite('snes', ROM_B);
  await harness.api.flushLibraryState();
  assert.equal('selection' in harness.libraryStateServer.puts[0].changes, false);
  assert.equal(harness.libraryStateServer.state.selection.romPath, ROM_A);

  const again = createHarness(options);
  await again.api.loadLibraryState();
  assert.equal(again.api.LobbyLibraryState.getSelection().romPath, ROM_B);
  const owner = createHarness({ ...options, hostname: '127.0.0.1' });
  await owner.api.loadLibraryState();
  assert.equal(owner.api.LobbyLibraryState.getSelection().romPath, ROM_A);
});

test('a device deletes no saves and changes no collections', async () => {
  const harness = await inlinePlayerHarness({ hostname: DEVICE_HOST, saveStates: { [`nes|${SAVED_ROM}`]: SAVED_STATES } });
  await harness.api.toggleGameMenu('saves');
  await flushAsync();
  assert.doesNotMatch(screenText(harness), /DELETE|COLLECTIONS/);
  pressKey(harness, 'Delete');
  pressKey(harness, 'Delete');
  await flushAsync();
  assert.equal(harness.savesServer.requests.some((request) => request.method === 'DELETE'), false);
  const labels = harness.api.helpBarLauncherPages('launcher', 'keyboard', 'unplayable', false).flat().map((item) => item?.[1]);
  assert.equal(labels.includes('LIBRARY HEALTH'), false);
});

test('a game whose core needs threads says on a device that it plays only on the computer', async () => {
  const play = async (hostname, core) => {
    const { harness } = await settingsHarness({ hostname, infoFor: (id) => ({ label: 'PSP', core, bios: null }) });
    return harness;
  };
  for (const core of ['psp', 'dos']) {
    const device = await play(DEVICE_HOST, core);
    assert.equal(device.elements.get('es-play-btn').disabled, true);
    assert.equal(device.elements.get('es-play-btn').textContent, 'PLAYS ONLY ON THE COMPUTER');
    assert.match(device.elements.get('es-status-text').textContent, /PSP GAMES NEED A SECURE CONNECTION/);
    assert.equal((await play('127.0.0.1', core)).elements.get('es-play-btn').disabled, false);
  }
  const plain = await play(DEVICE_HOST, 'nes');
  assert.equal(plain.elements.get('es-play-btn').disabled, false);
  assert.notEqual(plain.elements.get('es-play-btn').textContent, 'PLAYS ONLY ON THE COMPUTER');
});

test('a device that was removed loads the page again, which then pairs it', async () => {
  const refuse = async () => ({ ok: false, status: 401, json: async () => ({ code: 'not-paired' }) });
  for (const [hostname, reloads] of [[DEVICE_HOST, 1], ['localhost', 0]]) {
    const harness = createHarness({ hostname, fetch: refuse });
    await harness.api.checkExistingPaths(['/games/roms/nes/A.nes']).catch(() => {});
    assert.equal(harness.window.location.reloads, reloads);
    harness.api.state.playerOpen = true;
    await harness.api.checkExistingPaths(['/games/roms/nes/A.nes']).catch(() => {});
    assert.equal(harness.window.location.reloads, reloads, 'not under a running game');
  }
});

test('THREADS ON on the computer does not stop a game on a device, which has none', async () => {
  const threads = async (hostname) => {
    const harness = await inlinePlayerHarness({ hostname, settingsText: 'global.emulatorjs.threads=on\n' });
    harness.elements.get('es-play-btn').onclick();
    return new URLSearchParams(playerIframe(harness).src.split('?')[1]).get('threads');
  };
  assert.equal(await threads('127.0.0.1'), '1');
  assert.equal(await threads(DEVICE_HOST), null);
});

test('a game played by touch keeps the pause button and hides the help bar until it closes', async () => {
  const harness = await inlinePlayerHarness();
  harness.elements.get('es-play-btn').click();
  const player = harness.elements.get('es-player');
  const fullscreen = harness.elements.get('es-player-dialog-fullscreen');
  assert.equal(harness.api.helpBarContext(), 'player');
  harness.api.onPlayerEvent('touch', true);
  assert.ok(player.classList.contains('touch'));
  assert.equal(harness.api.helpBarContext(), null);
  delete player.requestFullscreen;
  harness.elements.get('es-player-exit').click();
  assert.equal(harness.api.helpBarContext(), null, 'nor under the pause menu');
  assert.equal(fullscreen.hidden, true, 'an iPhone has no fullscreen for it');
  harness.api.onPlayerEvent('touch', false);
  assert.equal(harness.api.helpBarContext(), 'pause');
  harness.api.onPlayerEvent('touch', true);
  harness.elements.get('es-player-dialog-exit').click();
  await flushAsync();
  assert.equal(player.classList.contains('touch'), false);
});

// ---------- phones as controllers (1.3b) ----------

class FakeWebSocket {
  constructor(url) { this.url = url; this.readyState = 0; this.sent = []; FakeWebSocket.all.push(this); }
  send(text) { this.sent.push(JSON.parse(text)); }
  close() { if (this.readyState === 3) return; this.readyState = 3; this.onclose?.(); }
  open() { this.readyState = 1; this.onopen(); }
  hear(message) { this.onmessage({ data: JSON.stringify(message) }); }
  take(type) { const found = this.sent.filter((message) => message.type === type); this.sent = this.sent.filter((message) => message.type !== type); return found; }
}

async function controllersHarness() {
  FakeWebSocket.all = [];
  const timers = [];
  const store = new Map();
  const harness = await inlinePlayerHarness({
    setTimeout: (callback, ms) => { if (ms === 400) callback(); else if (ms === 2000) timers.push(callback); else return setTimeout(callback, ms); return 0; },
  });
  harness.window.WebSocket = FakeWebSocket;
  harness.window.location.host = '127.0.0.1:8080';
  harness.window.sessionStorage = { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value), removeItem: (key) => store.delete(key) };
  const inputs = [];
  const emulator = {
    started: true,
    gamepad: { gamepads: [], listeners: {} }, gamepadSelection: ['', '', '', ''],
    gameManager: { getState: () => new Uint8Array(1), loadState() {}, simulateInput: (...input) => inputs.push(input) },
    pause() { this.paused = true; }, play() { this.paused = false; },
  };
  const play = () => {
    harness.elements.get('es-play-btn').click();
    playerIframe(harness).contentWindow = { focus() {}, LobbyPlayerSaves: { adapter: EmulatorAdapter.create(() => emulator) } };
    harness.api.onPlayerEvent('started', 'nes');
  };
  return { ...harness, timers, store, inputs, emulator, play };
}
const SESSION = { type: 'state', open: true, code: '482915', pads: [{ name: 'iPhone, Safari', player: 2, connected: true }] };

test('phones press the buttons of their players; the server hears of the game and the pads', async () => {
  const { api, play, inputs, emulator, intervals, store } = await controllersHarness();
  assert.equal(FakeWebSocket.all.length, 0, 'nothing connects by itself');
  api.openControllers();
  const [socket] = FakeWebSocket.all;
  assert.equal(socket.url, 'ws://127.0.0.1:8080/api/controllers');
  socket.hear({ type: 'state', open: false, code: null, pads: [] });
  assert.equal(api.controllers.wanted, true, 'the state before the answer');
  socket.open();
  assert.deepEqual(socket.sent, [{ type: 'open' }, { type: 'local', players: [] }, { type: 'game', layout: null, paused: false }]);
  socket.hear(SESSION);
  assert.equal(api.controllers.code, '482915');
  assert.equal(store.size, 1, 'a reload goes on with it');

  play();
  assert.deepEqual(emulator.gamepadSelection, ['', 'phone', '', ''], 'before the pads get their players');
  assert.deepEqual(socket.take('game').at(-1), { type: 'game', layout: 'nes', paused: false });
  socket.hear([2, 8, 1]);
  socket.hear([2, 8, 0]);
  assert.deepEqual(inputs, [[1, 8, 1], [1, 8, 0]]);
  emulator.gamepad.gamepads.push({ id: 'Pad', index: 0 });
  emulator.gamepadSelection[0] = 'Pad_0';
  socket.sent = [];
  for (const interval of intervals.filter((entry) => !entry.cleared)) if (/syncControllers/.test(interval.callback.name)) { interval.callback(); interval.callback(); }
  assert.deepEqual(socket.sent, [{ type: 'local', players: [1] }], 'only what changed');

  socket.hear({ type: 'pause', player: 2 });
  assert.equal(api.playerSession.dialogMode, 'menu');
  assert.equal(emulator.paused, true);
  assert.equal(socket.take('game').at(-1).paused, true);
  socket.hear({ type: 'resume', player: 2 });
  assert.equal(api.playerSession.dialogOpen, false);
  assert.equal(socket.take('game').at(-1).paused, false);
  api.closeInlinePlayer();
  assert.deepEqual(socket.take('game'), [{ type: 'game', layout: null, paused: false }]);
  socket.hear([2, 8, 1]);
  assert.equal(inputs.length, 2, 'no game, no input');
  socket.hear({ type: 'pause', player: 2 });
  assert.equal(api.playerSession.dialogOpen, false);
});

test('a lost server lets every button go and is tried again; a session that ended is not', async () => {
  const { api, play, inputs, timers, store, emulator } = await controllersHarness();
  api.openControllers();
  const [socket] = FakeWebSocket.all;
  socket.open();
  socket.hear(SESSION);
  play();
  socket.hear([2, 8, 1]);
  socket.close();
  assert.deepEqual(inputs.at(-1), [1, 8, 0]);
  timers.pop()();
  const again = FakeWebSocket.all[1];
  again.open();
  assert.deepEqual(again.take('open'), [], 'the session is still there');
  assert.deepEqual(again.take('game'), [{ type: 'game', layout: 'nes', paused: false }]);
  again.hear({ type: 'state', open: false, code: null, pads: [] });
  assert.equal(api.controllers.wanted, false);
  assert.equal(again.readyState, 3);
  assert.equal(store.size, 0);
  assert.deepEqual(emulator.gamepadSelection, ['', '', '', ''], 'the places are free again');
  assert.equal(timers.length, 0);

  // LAN access is off, another tab took over, closed here.
  for (const end of [
    (line) => line.hear({ type: 'state', open: false, refused: true, code: null, pads: [] }),
    (line) => { line.hear(SESSION); line.hear({ type: 'replaced' }); },
    (line) => { line.hear(SESSION); api.closeControllers(); assert.deepEqual(line.sent.at(-1), { type: 'close' }); },
  ]) {
    api.openControllers();
    const line = FakeWebSocket.all.at(-1);
    line.open();
    end(line);
    assert.equal(line.readyState, 3);
    assert.equal(api.controllers.wanted, false);
    assert.equal(timers.length, 0);
  }
});

test('CONTROLLERS shows the code and the players over the paused game, by keyboard and by gamepad', async () => {
  const { api, play, elements, emulator, documentListeners } = await controllersHarness();
  const button = elements.get('es-player-dialog-controllers');
  const panel = elements.get('es-player-controllers');
  const text = () => collectElementText(panel);
  const key = (name) => documentListeners.keydown.forEach((listener) => listener({ key: name, repeat: false, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} }));
  play();
  api.requestPlayerExit();
  assert.equal(button.hidden, false);
  button.click();
  assert.equal(api.playerSession.dialogMode, 'controllers');
  assert.match(text(), /LAN ACCESS has to be on/);
  assert.match(text(), /SWITCH ON LAN ACCESS.*BACK/s);
  assert.equal(FakeWebSocket.all.length, 0, 'nothing is switched on by looking');
  key('Escape');
  assert.equal(api.playerSession.dialogMode, 'menu', 'a step back, not to the game');
  assert.equal(button.classList.contains('selected'), true);

  api.state.settings.entries.push({ scope: { level: 'global', systemId: null, gamePath: null }, key: 'server.lan', value: true });
  api.lan.status = { enabled: true, url: 'https://192.168.1.20:8080/', error: null };
  key('Enter');
  api.openControllers();
  const socket = FakeWebSocket.all[0];
  socket.open();
  assert.equal(socket.take('game').at(-1).trying, true, 'the phones keep their buttons');
  socket.hear({ ...SESSION, pads: [{ id: 1, name: 'iPhone, Safari', player: 2, connected: true }, { id: 2, name: 'Android, Chrome', player: 3, connected: false }] });
  assert.match(text(), /482 915/);
  assert.match(text(), /192\.168\.1\.20:8080\/pad/);
  const slots = () => findNodes(panel, hasClass('es-player-slot')).map(collectElementText);
  assert.deepEqual(slots().map((slot) => slot.replace(/\s+/g, ' ').trim()), ['P1 THIS COMPUTER', 'P2 iPhone', 'P3 Android CONNECTION LOST', 'P4 FREE']);
  assert.equal(elements.get('es-player-notice').classList.contains('visible'), false, 'the list says it');
  socket.hear({ type: 'press', player: 2 });
  assert.equal(findNodes(panel, hasClass('lit')).length, 1);
  const selected = () => findNodes(panel, hasClass('selected')).map(collectElementText).join();
  assert.equal(selected(), 'BACK TO THE GAME');
  key('ArrowRight');
  assert.equal(selected(), 'CLOSE FOR PHONES');
  key('ArrowLeft');
  key('Enter');
  assert.equal(api.playerSession.dialogOpen, false);
  assert.equal(emulator.paused, false);

  api.requestPlayerExit();
  button.click();
  key('ArrowRight');
  key('Enter');
  assert.deepEqual(socket.take('close'), [{ type: 'close' }]);
  assert.equal(api.playerSession.dialogOpen, false);
  api.closeInlinePlayer();
});

test('a phone that joins or drops is said over the game', async () => {
  const { api, play, elements } = await controllersHarness();
  const notice = elements.get('es-player-notice');
  api.openControllers();
  const [socket] = FakeWebSocket.all;
  socket.open();
  const pad = (player, connected, id = 1) => ({ id, name: 'iPhone, Safari', player, connected });
  const say = (...pads) => { socket.hear({ ...SESSION, pads }); return [notice.textContent, notice.classList.contains('is-bad')]; };
  say(pad(2, true));
  assert.equal(notice.classList.contains('visible'), false, 'not without a game');
  play();
  assert.deepEqual(say(pad(2, true), pad(3, true, 2)), ['PLAYER 3 JOINED: iPhone', false]);
  assert.equal(notice.classList.contains('visible'), true);
  assert.deepEqual(say(pad(2, false), pad(3, true, 2)), ['PLAYER 2 LOST THE CONNECTION', true]);
  assert.deepEqual(say(pad(2, true), pad(3, true, 2)), ['PLAYER 2 IS BACK', false]);
  assert.deepEqual(say(pad(2, true)), ['PLAYER 3 LEFT', true]);
  notice.textContent = '';
  assert.deepEqual(say(pad(4, true))[0], '', 'another player: the phone shows it');
  api.closeInlinePlayer();
  assert.equal(notice.classList.contains('visible'), false);
});
