// Ana sayfa mantığı. index.html/app.js'nin (eski sidebar+grid arayüzü)
// yerine geçen tek ekranlı tasarım: sol lejant (logo + o sistemin oyun
// listesi) ve sağda üstte sistem paneli / altta seçili oyun paneli.
// systemMap.js ve gamelistParser.js dosyalarını olduğu gibi kullanır.

const EXISTS_CHUNK = 300;
const THEME_DATA_BASE = 'themes/default/systems_data';
const RECENT_GAME_LIMIT = 12;
const DISCOVERY_MODES = Object.freeze({
  recent: { label: 'RECENT', ariaLabel: 'Recently played games' },
  favorites: { label: 'FAVORITES', ariaLabel: 'Favorite games' },
  'most-played': { label: 'MOST PLAYED', ariaLabel: 'Most played games' },
  'never-played': { label: 'NEVER PLAYED', ariaLabel: 'Never played games' },
  forgotten: { label: 'FORGOTTEN', ariaLabel: 'Forgotten games' },
  diagnostics: { label: 'LIBRARY HEALTH', ariaLabel: 'Library health report' },
});

const state = {
  systems: [],       // [{id, hasGamelist}]
  detectedSystems: [], // /api/systems sonucu; boş ve desteklenmeyen sistemler dahil
  currentIndex: 0,
  cache: {},         // { [systemId]: Promise<{games}> | {games} }
  activeGames: [],   // o an seçili sistemin TÜM oyunları (aramadan bağımsız)
  filteredGames: [], // arama kutusuna göre süzülmüş, o an listelenen oyunlar
  activeGame: null,
  systemGeneration: 0, // her sistem geçişinde artar; eski async sonuçları geçersiz kılar
  mediaGeneration: 0,  // her seçim/teardown'da artar; eski medya callback'lerini geçersiz kılar
  playerOpen: false, // player.html popup'ı açıkken true — visibilitychange'in erken "resume" yapmasını engeller
  playerWindow: null,
  playerPollId: null,
  biosSystemId: null,
  biosStatus: 'unknown', // unknown/checking/present/absent/not-needed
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
  healthBtn: document.getElementById('es-health-btn'),
  surpriseBtn: document.getElementById('es-surprise-btn'),
  sidebarList: document.getElementById('es-sidebar-list'),

  systemLogo: document.getElementById('es-system-logo'),
  systemLogoFallback: document.getElementById('es-system-logo-fallback'),
  biosBadge: document.getElementById('es-bios-badge'),

  gameMedia: document.getElementById('es-game-media'),
  gameVideo: document.getElementById('es-game-video'),
  gameTitle: document.getElementById('es-game-title'),
  gameDesc: document.getElementById('es-game-desc'),
  gameMeta: document.getElementById('es-game-meta'),
  playBtn: document.getElementById('es-play-btn'),
  favoriteBtn: document.getElementById('es-favorite-btn'),

  status: document.getElementById('es-status'),
  statusText: document.getElementById('es-status-text'),
  statusAction: document.getElementById('es-status-action'),
  statusDismiss: document.getElementById('es-status-dismiss'),
};

const discoveryButtons = Object.freeze({
  recent: el.recentBtn,
  favorites: el.favoritesBtn,
  'most-played': el.mostPlayedBtn,
  'never-played': el.neverPlayedBtn,
  forgotten: el.forgottenBtn,
  diagnostics: el.healthBtn,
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

function showStatus(message, options = {}) {
  const generation = ++state.statusGeneration;
  const { actionLabel = '', onAction = null, scope = 'global' } = options;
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

function ownsSystemGeneration(generation, systemId) {
  const currentSystem = state.systems[state.currentIndex];
  return generation === state.systemGeneration && currentSystem?.id === systemId;
}

function ownsMediaGeneration(generation, game) {
  return generation === state.mediaGeneration && state.activeGame === game;
}

function isBiosReady(info, systemId) {
  if (!info.bios) return true;
  return state.biosSystemId === systemId &&
    (state.biosStatus === 'present' || state.biosStatus === 'absent');
}

function updatePlayAvailability() {
  const currentSystem = state.systems[state.currentIndex];
  if (!currentSystem || !state.activeGame?.romPath) {
    el.playBtn.disabled = true;
    return;
  }
  const info = getSystemInfo(currentSystem.id);
  el.playBtn.disabled = !info.core || !isBiosReady(info, currentSystem.id);
}

async function init() {
  if (state.initializing) return;
  state.initializing = true;
  const initializationGeneration = ++state.initializationGeneration;

  hideStatus();
  el.arrowLeft.disabled = true;
  el.arrowRight.disabled = true;
  el.searchInput.disabled = true;
  el.sidebarTitle.textContent = 'LOADING';
  el.sidebarList.innerHTML = '<p class="es-sidebar-hint">Reading the library…</p>';
  clearGamePanel();

  try {
    const response = await fetch('/api/systems');
    const all = validateSystemsPayload(await readJsonResponse(response, 'Library request'));
    if (initializationGeneration !== state.initializationGeneration) return;

    state.detectedSystems = all;
    state.systems = all.filter((system) => system.hasGames);
    if (state.systems.length === 0) {
      el.sidebarTitle.textContent = '0 GAMES';
      el.sidebarList.innerHTML = '<p class="es-sidebar-hint">The ROM shelves are empty.</p>';
      return;
    }

    // Tema metadata'sı isteğe bağlıdır; loadSystemLabels kendi içinde
    // sessizce varsayılan etikete düşer.
    await loadSystemLabels(state.systems.map((system) => system.id));
    if (initializationGeneration !== state.initializationGeneration) return;

    el.arrowLeft.disabled = false;
    el.arrowRight.disabled = false;

    const savedSelection = LobbyLibraryState.getSelection();
    const savedSystemIndex = savedSelection
      ? state.systems.findIndex((system) => system.id === savedSelection.systemId)
      : -1;
    const initialIndex = savedSystemIndex >= 0 ? savedSystemIndex : 0;
    renderSystem(initialIndex, {
      restoreRomPath: savedSystemIndex >= 0 ? savedSelection.romPath : null,
    });
  } catch (error) {
    if (initializationGeneration !== state.initializationGeneration) return;
    state.systems = [];
    state.detectedSystems = [];
    state.activeGames = [];
    state.filteredGames = [];
    ++state.systemGeneration;
    el.sidebarTitle.textContent = 'NO SIGNAL';
    el.sidebarList.innerHTML = '<p class="es-sidebar-hint">Lobby240p could not read the library.</p>';
    showStatus('LIBRARY LOAD FAILED — CHECK THE SERVER, THEN TRY AGAIN.', {
      actionLabel: 'RETRY',
      onAction: init,
      scope: 'application',
    });
    console.error('Library initialization failed:', error);
  } finally {
    if (initializationGeneration === state.initializationGeneration) state.initializing = false;
  }
}

function stepSystem(delta) {
  const len = state.systems.length;
  if (len === 0) return;
  renderSystem((state.currentIndex + delta + len) % len);
}

function isLauncherInputBlocked() {
  return !!(document.getElementById('splash-screen') || document.getElementById('fullscreen-prompt'));
}

function setActiveListRow(index) {
  let activeId = null;
  Array.from(el.sidebarList.children).forEach((row, rowIndex) => {
    if (row.getAttribute('role') !== 'option') return;
    const active = rowIndex === index;
    row.classList.toggle('active', active);
    row.setAttribute('aria-selected', active ? 'true' : 'false');
    if (active) activeId = row.id;
  });
  if (activeId) el.sidebarList.setAttribute('aria-activedescendant', activeId);
  else el.sidebarList.removeAttribute('aria-activedescendant');
}

function createGameRow(text, index, mode, onActivate) {
  const row = document.createElement('div');
  row.className = mode === 'game' ? 'es-game-row' : 'es-game-row es-discovery-row';
  row.id = `es-${mode}-option-${state.systemGeneration}-${index}`;
  row.setAttribute('role', 'option');
  row.setAttribute('aria-selected', 'false');
  row.setAttribute('tabindex', '-1');
  row.textContent = text;
  // Long titles remain available to pointer users when the deliberately
  // single-line retro list truncates them with an ellipsis.
  row.title = text;
  row.addEventListener('click', onActivate);
  return row;
}

function focusLauncherList() {
  if (document.activeElement === el.searchInput) el.searchInput.blur?.();
  el.sidebarList.focus?.({ preventScroll: true });
}

function activateCurrentAction(source = 'keyboard') {
  if (isLauncherInputBlocked()) return;
  if (state.discoveryMode) {
    const entry = state.discoveryEntries[state.activeDiscoveryIndex];
    if (entry) navigateToDiscoveryGame(entry.record);
    return;
  }
  if (el.playBtn.disabled || !state.activeGame) return;
  state.activationSource = source;
  try {
    el.playBtn.click();
  } finally {
    state.activationSource = null;
  }
}

function backNavigation() {
  if (!state.discoveryMode) return false;
  exitDiscoveryMode();
  return true;
}

el.arrowLeft.addEventListener('click', () => stepSystem(-1));
el.arrowRight.addEventListener('click', () => stepSystem(1));
function handleLauncherKeydown(e) {
  // Splash / tam ekran teşviki hâlâ ekrandaysa (DOM'dan henüz kaldırılmadıysa)
  // ana uygulamanın klavye kısayolları devre dışı kalsın — sıra onlarda.
  if (isLauncherInputBlocked()) return;

  const inSearch = document.activeElement === el.searchInput;

  if (e.key === 'Escape') {
    if (state.discoveryMode) {
      e.preventDefault();
      backNavigation();
      return;
    }
    if (inSearch) {
      e.preventDefault();
      if (el.searchInput.value) {
        el.searchInput.value = '';
        applySearch('');
      } else {
        focusLauncherList();
      }
      return;
    }
    return;
  }

  if (e.key === '/' && !inSearch) {
    e.preventDefault();
    el.searchInput.focus();
    return;
  }

  // Sol/sağ ok: arama kutusuna yazarken imleç hareketini bozmasın diye
  // sadece odak arama kutusunda DEĞİLKEN sistem değiştirir.
  if (e.key === 'ArrowLeft' && !inSearch) { stepSystem(-1); return; }
  if (e.key === 'ArrowRight' && !inSearch) { stepSystem(1); return; }

  if (e.key === 'ArrowUp') { e.preventDefault(); moveGameSelection(-1); return; }
  if (e.key === 'ArrowDown') { e.preventDefault(); moveGameSelection(1); return; }

  if (e.key === 'Enter' && document.activeElement?.tagName !== 'BUTTON') {
    e.preventDefault();
    activateCurrentAction('keyboard');
  }
}
document.addEventListener('keydown', handleLauncherKeydown);

function moveGameSelection(delta) {
  if (state.discoveryMode) {
    if (state.discoveryEntries.length === 0) return;
    const currentIdx = state.activeDiscoveryIndex < 0 ? 0 : state.activeDiscoveryIndex;
    const nextIdx = Math.max(0, Math.min(state.discoveryEntries.length - 1, currentIdx + delta));
    state.activeDiscoveryIndex = nextIdx;
    setActiveListRow(nextIdx);
    el.sidebarList.children[nextIdx]?.scrollIntoView({ block: 'nearest' });
    updateDiscoveryFavoriteButton();
    return;
  }
  if (state.filteredGames.length === 0) return;
  const currentIdx = state.filteredGames.indexOf(state.activeGame);
  const nextIdx = Math.max(0, Math.min(state.filteredGames.length - 1, currentIdx + delta));
  if (nextIdx === currentIdx) return;
  selectGame(state.filteredGames[nextIdx], state.systemGeneration);
  const row = el.sidebarList.children[nextIdx];
  if (row) row.scrollIntoView({ block: 'nearest' });
}

function renderSystem(index, options = {}) {
  setDiscoveryModeActive(null);
  state.currentIndex = index;
  const sys = state.systems[index];
  const info = getSystemInfo(sys.id);
  const generation = ++state.systemGeneration;

  hideStatus('system');
  hideStatus('bios');
  hideStatus('discovery');

  // Yeni sistem yüklenmeye başlar başlamaz eski sistemin oyunları artık
  // etkileşime açık değildir. Böylece arama/klavye yeni core ile eski ROM'u
  // eşleştiremez.
  state.activeGames = [];
  state.filteredGames = [];
  state.activeLoadSource = null;
  state.activeEmptyMessage = 'No games found for this system.';

  // Yer tutuculara sıfırla; logo yüklenirse üzerine yazılır.
  el.systemLogo.style.backgroundImage = '';
  el.systemLogo.classList.remove('visible');
  el.systemLogo.setAttribute('aria-label', info.label);
  el.systemLogoFallback.textContent = info.label;
  el.systemLogoFallback.classList.remove('hidden');

  el.sidebarTitle.textContent = 'LOADING';
  el.sidebarList.setAttribute('role', 'listbox');
  el.sidebarList.setAttribute('aria-label', 'Games');
  el.sidebarList.innerHTML = '<p class="es-sidebar-hint">Loading games…</p>';
  el.sidebarList.removeAttribute('aria-activedescendant');
  el.searchInput.value = '';
  el.searchInput.disabled = true;
  clearGamePanel();
  const restore = options.restoreRomPath ? {
    romPath: options.restoreRomPath,
    mediaGeneration: state.mediaGeneration,
  } : null;

  // Store the folder/system ID, never the EmulatorJS core. During startup
  // restoration retain the saved raw ROM identity until this generation's
  // game list can reconcile it; ordinary system changes clear the old ROM.
  LobbyLibraryState.setSelection(sys.id, restore?.romPath || null);

  state.biosSystemId = sys.id;
  state.biosStatus = info.bios ? 'checking' : 'not-needed';
  el.biosBadge.hidden = true;
  if (info.bios) {
    el.biosBadge.textContent = 'BIOS CHECK…';
    el.biosBadge.hidden = false;
  }
  if (info.bios) checkBiosAvailability(sys.id, info, generation);

  applyThemeAssets(sys.id, info, generation);

  loadSystemGames(sys.id).then((entry) => {
    if (!ownsSystemGeneration(generation, sys.id)) return;
    displaySystemEntry(sys, entry, generation, restore);
  }).catch((error) => {
    if (!ownsSystemGeneration(generation, sys.id)) return;
    displaySystemLoadFailure(sys, {
      kind: 'unexpected',
      message: 'SYSTEM LOAD CRASHED — TRY THE FOLDER SCAN.',
      cause: error,
      canScan: true,
    }, generation, restore);
  });
}

function displaySystemEntry(sys, entry, generation, restore = null) {
  if (!ownsSystemGeneration(generation, sys.id)) return;
  if (entry.error) {
    displaySystemLoadFailure(sys, entry.error, generation, restore);
    return;
  }

  const games = entry.games;
  state.activeGames = games;
  state.activeLoadSource = entry.source;
  el.searchInput.disabled = false;
  el.sidebarTitle.textContent = `${games.length} GAMES`;

  const info = getSystemInfo(sys.id);
  if (!info.core) {
    state.activeEmptyMessage = 'This system has no supported EmulatorJS core.';
    showStatus('CORE NOT SUPPORTED — BROWSING WORKS, BUT PLAY IS DISABLED.', { scope: 'system' });
  } else if (entry.source === 'gamelist') {
    state.activeEmptyMessage = 'Gamelist loaded — no games found.';
  } else if (entry.source === 'scan-fallback') {
    state.activeEmptyMessage = 'Folder scan complete — no games found.';
    showStatus('USING FOLDER SCAN — GAMELIST METADATA WAS SKIPPED.', { scope: 'system' });
  } else {
    state.activeEmptyMessage = 'No gamelist — folder scan found no games.';
    showStatus('NO GAMELIST — USING FILESYSTEM SCAN.', { scope: 'system' });
  }

  const restoreRomPath = restore && restore.mediaGeneration === state.mediaGeneration
    ? restore.romPath
    : null;
  applySearch('', restoreRomPath);
}

function displaySystemLoadFailure(sys, error, generation, restore = null) {
  if (!ownsSystemGeneration(generation, sys.id)) return;
  state.activeGames = [];
  state.filteredGames = [];
  state.activeLoadSource = 'error';
  el.searchInput.disabled = true;
  el.sidebarTitle.textContent = 'LOAD ERROR';
  el.sidebarList.innerHTML = `<p class="es-sidebar-hint">${escapeHtml(error.message)}</p>`;
  clearGamePanel();

  const options = { scope: 'system' };
  if (error.canScan) {
    options.actionLabel = 'SCAN FOLDER';
    options.onAction = () => scanSystemFallback(sys.id, generation, restore?.romPath || null);
  }
  showStatus(error.message, options);
  if (error.cause) console.error(`System load failed (${error.kind}):`, error.cause);
}

async function scanSystemFallback(systemId, generation, restoreRomPath = null) {
  if (!ownsSystemGeneration(generation, systemId)) return;
  showStatus('SCANNING THE FOLDER — METADATA WILL BE SKIPPED.', { scope: 'system' });
  el.sidebarTitle.textContent = 'SCANNING';
  el.sidebarList.innerHTML = '<p class="es-sidebar-hint">Checking the filesystem…</p>';

  try {
    const scan = await requestSystemScan(systemId);
    const games = scan.games;
    if (!ownsSystemGeneration(generation, systemId)) return;
    const entry = { games, source: 'scan-fallback', error: null, scanDiagnostics: scan.diagnostics };
    state.cache[systemId] = entry;
    const restore = restoreRomPath
      ? { romPath: restoreRomPath, mediaGeneration: state.mediaGeneration }
      : null;
    displaySystemEntry({ id: systemId }, entry, generation, restore);
  } catch (error) {
    if (!ownsSystemGeneration(generation, systemId)) return;
    displaySystemLoadFailure({ id: systemId }, {
      kind: 'scan',
      message: 'FOLDER SCAN FAILED — CHECK THE ROM FOLDER AND TRY AGAIN.',
      cause: error,
      canScan: false,
    }, generation);
  }
}

function applySearch(query, preferredRomPath = null) {
  if (state.discoveryMode) return;
  const generation = state.systemGeneration;
  const q = query.trim().toLowerCase();
  state.filteredGames = q
    ? state.activeGames.filter((g) => g.name.toLowerCase().includes(q))
    : state.activeGames;

  el.sidebarList.innerHTML = '';
  if (state.activeGames.length === 0) {
    el.sidebarList.innerHTML = `<p class="es-sidebar-hint">${escapeHtml(state.activeEmptyMessage)}</p>`;
    clearGamePanel();
    return;
  }
  if (state.filteredGames.length === 0) {
    el.sidebarList.innerHTML = '<p class="es-sidebar-hint">No matching games.</p>';
    clearGamePanel();
    return;
  }

  state.filteredGames.forEach((game, index) => {
    el.sidebarList.appendChild(createGameRow(game.name, index, 'game', () => selectGame(game, generation)));
  });

  // Arama sırasında hâlâ listede olan bir oyun seçiliyse seçimi koru,
  // değilse (veya ilk yüklemeyse) ilk sonucu seç.
  const stillVisible = state.activeGame && state.filteredGames.includes(state.activeGame);
  const preferredGame = preferredRomPath
    ? state.filteredGames.find((game) => game.romPath === preferredRomPath)
    : null;
  selectGame(stillVisible ? state.activeGame : (preferredGame || state.filteredGames[0]), generation);
}

el.searchInput.addEventListener('input', (e) => applySearch(e.target.value));

function setDiscoveryModeActive(mode) {
  state.discoveryMode = DISCOVERY_MODES[mode] ? mode : null;
  state.discoveryEntries = [];
  state.activeDiscoveryIndex = -1;
  el.sidebarList.removeAttribute('aria-activedescendant');
  for (const [buttonMode, button] of Object.entries(discoveryButtons)) {
    const active = state.discoveryMode === buttonMode;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
    button.textContent = active ? 'BACK' : DISCOVERY_MODES[buttonMode].label;
  }
}

function showDiscoveryEmpty(mode, message) {
  if (state.discoveryMode !== mode) return;
  state.discoveryEntries = [];
  state.activeDiscoveryIndex = -1;
  el.sidebarTitle.textContent = DISCOVERY_MODES[mode].label;
  el.sidebarList.innerHTML = `<p class="es-sidebar-hint">${escapeHtml(message)}</p>`;
  el.sidebarList.removeAttribute('aria-activedescendant');
  setFavoriteButtonState(false, true);
}

function updateDiscoveryFavoriteButton() {
  if (state.discoveryMode !== 'favorites') {
    setFavoriteButtonState(false, true);
    return;
  }
  const entry = state.discoveryEntries[state.activeDiscoveryIndex];
  setFavoriteButtonState(!!entry, !entry);
}

function renderDiscoveryEntries(mode, entries, generation) {
  if (state.discoveryMode !== mode || generation !== state.systemGeneration) return;
  if (entries.length === 0) {
    showDiscoveryEmpty(mode, 'NO CURRENT GAMES MATCH THIS VIEW.');
    return;
  }

  el.sidebarTitle.textContent = `${DISCOVERY_MODES[mode].label} · ${entries.length}`;
  el.sidebarList.setAttribute('role', 'listbox');
  el.sidebarList.setAttribute('aria-label', DISCOVERY_MODES[mode].ariaLabel);
  el.sidebarList.innerHTML = '';
  state.discoveryEntries = entries;
  state.activeDiscoveryIndex = 0;
  entries.forEach(({ record, game, info }, index) => {
    el.sidebarList.appendChild(createGameRow(
      `${game.name} · ${info.label}`,
      index,
      'discovery',
      () => {
        state.activeDiscoveryIndex = index;
        setActiveListRow(index);
        updateDiscoveryFavoriteButton();
        navigateToDiscoveryGame(record);
      },
    ));
  });
  setActiveListRow(0);
  updateDiscoveryFavoriteButton();
}

function libraryRecords() {
  try {
    return Object.values(LobbyLibraryState.load()?.games || {});
  } catch (error) {
    return [];
  }
}

async function resolveRecordedDiscovery(records) {
  return (await Promise.all(records.map(async (record) => {
    const systemIndex = state.systems.findIndex((system) => system.id === record.systemId);
    if (systemIndex < 0) return null;
    const info = getSystemInfo(record.systemId);
    if (!info.core) return null;
    try {
      const entry = await loadSystemGames(record.systemId);
      if (entry.error) return null;
      const game = entry.games.find((candidate) => candidate.romPath === record.romPath);
      return game ? { record, game, info } : null;
    } catch (error) {
      return null;
    }
  }))).filter(Boolean);
}

async function resolveNeverPlayedDiscovery(records) {
  const supported = state.systems
    .map((system) => ({ system, info: getSystemInfo(system.id) }))
    .filter(({ info }) => !!info.core);
  const loaded = await Promise.all(supported.map(async ({ system, info }) => {
    try {
      const entry = await loadSystemGames(system.id);
      if (entry.error) return [];
      return entry.games
        .filter((game) => game && typeof game.romPath === 'string' && game.romPath.length > 0)
        .map((game) => ({ systemId: system.id, romPath: game.romPath, game, info }));
    } catch (error) {
      return [];
    }
  }));
  return LobbyLibraryDiscovery.deriveNeverPlayed(loaded.flat(), records)
    .map((candidate) => ({
      record: { systemId: candidate.systemId, romPath: candidate.romPath },
      game: candidate.game,
      info: candidate.info,
    }));
}

function emptyDiagnosticMedia() {
  return {
    gamesWithoutArtwork: 0,
    gamesWithoutVideo: 0,
    missingReferences: { image: 0, thumbnail: 0, marquee: 0, video: 0 },
  };
}

async function analyzeDiagnosticMedia(games, pathsAreKnownPresent = false) {
  const media = emptyDiagnosticMedia();
  const fields = LobbyLibraryDiagnostics.MEDIA_FIELDS;
  const paths = games.flatMap((game) => fields.map((field) => game[field]).filter(Boolean));
  const exists = pathsAreKnownPresent ? null : await checkExistingPaths(paths);
  const isPresent = (path) => !!path && (pathsAreKnownPresent || exists[path] === true);

  for (const game of games) {
    const artworkPresent = ['image', 'thumbnail', 'marquee'].some((field) => isPresent(game[field]));
    if (!artworkPresent) media.gamesWithoutArtwork++;
    if (!isPresent(game.video)) media.gamesWithoutVideo++;
    if (!pathsAreKnownPresent) {
      for (const field of fields) {
        if (game[field] && exists[game[field]] !== true) media.missingReferences[field]++;
      }
    }
  }
  return media;
}

async function analyzeGamelistSystem(system, info) {
  const systemUrlBase = `/games/roms/${system.id}`;
  const response = await fetch(`${systemUrlBase}/gamelist.xml`);
  if (!response.ok) throw createLoadError('gamelist-http', `HTTP ${response.status}`);
  const parsed = parseGamelist(await response.text(), systemUrlBase);
  const romExists = await checkExistingPaths(parsed.map((game) => game.romPath));
  const currentGames = parsed.filter((game) => game.romPath && romExists[game.romPath] === true);
  return {
    id: system.id,
    label: info.label,
    core: info.core,
    status: 'ok',
    gamesCount: currentGames.length,
    ignoredFiles: 0,
    unsupportedFiles: 0,
    missingRoms: parsed.length - currentGames.length,
    media: await analyzeDiagnosticMedia(currentGames),
  };
}

async function analyzeScannedSystem(system, info) {
  const cached = state.cache[system.id];
  let entry = cached ? await Promise.resolve(cached) : null;
  if (!entry || entry.error || !entry.scanDiagnostics) {
    const scan = await requestSystemScan(system.id);
    entry = { games: scan.games, source: 'scan', error: null, scanDiagnostics: scan.diagnostics };
    if (state.systems.some((candidate) => candidate.id === system.id)) state.cache[system.id] = entry;
  }
  return {
    id: system.id,
    label: info.label,
    core: info.core,
    status: 'ok',
    gamesCount: entry.games.length,
    ignoredFiles: entry.scanDiagnostics.ignoredFiles,
    unsupportedFiles: entry.scanDiagnostics.unsupportedFiles,
    missingRoms: 0,
    media: await analyzeDiagnosticMedia(entry.games, true),
  };
}

async function analyzeDiagnosticSystem(system) {
  const info = getSystemInfo(system.id);
  try {
    return system.hasGamelist
      ? await analyzeGamelistSystem(system, info)
      : await analyzeScannedSystem(system, info);
  } catch (error) {
    return {
      id: system.id,
      label: info.label,
      core: info.core,
      status: 'error',
      gamesCount: 0,
      error: system.hasGamelist
        ? 'GAMELIST UNAVAILABLE OR MALFORMED'
        : 'FOLDER SCAN UNAVAILABLE',
      media: emptyDiagnosticMedia(),
    };
  }
}

async function analyzeDiagnosticBios(systems) {
  const mapped = systems.map((system) => ({ system, info: getSystemInfo(system.id) }))
    .filter(({ info }) => !!info.bios);
  const paths = mapped.map(({ info }) => `/games/bios/${info.bios.file}`);
  let exists;
  try {
    exists = await checkExistingPaths(paths);
  } catch (error) {
    return mapped.map(({ system, info }) => ({
      id: system.id, label: info.label, required: info.bios.required, status: 'error',
    }));
  }
  return mapped.map(({ system, info }) => {
    const biosPath = `/games/bios/${info.bios.file}`;
    return {
      id: system.id,
      label: info.label,
      required: info.bios.required,
      status: exists[biosPath] === true ? 'present' : 'missing',
    };
  });
}

function appendDiagnosticSection(root, heading, lines, details = []) {
  const section = document.createElement('section');
  section.className = 'es-diagnostic-section';
  const title = document.createElement('h3');
  title.className = 'es-diagnostic-heading';
  title.textContent = heading;
  section.appendChild(title);
  for (const line of lines) {
    const paragraph = document.createElement('p');
    paragraph.className = 'es-diagnostic-line';
    paragraph.textContent = line;
    section.appendChild(paragraph);
  }
  for (const detailText of details) {
    const detail = document.createElement('p');
    detail.className = 'es-diagnostic-detail';
    detail.textContent = detailText;
    section.appendChild(detail);
  }
  root.appendChild(section);
}

function renderDiagnosticsReport(report, generation) {
  if (state.discoveryMode !== 'diagnostics' || generation !== state.systemGeneration) return;
  const root = document.createElement('div');
  root.className = 'es-diagnostics';
  appendDiagnosticSection(root, 'SYSTEMS', [
    `${report.systems.detected} DETECTED`,
    `${report.systems.playable} PLAYABLE · ${report.systems.empty} EMPTY · ${report.systems.errors} UNAVAILABLE`,
  ], report.systems.errorSystems.map((system) => `${system.label}: ${system.message}`));
  appendDiagnosticSection(root, 'ROM CHECK', [
    `${report.roms.playableGames} PLAYABLE GAMES`,
    `${report.roms.ignoredFiles} IGNORED FILES · ${report.roms.unsupportedFiles} UNSUPPORTED FILES`,
  ]);
  appendDiagnosticSection(root, 'MISSING ROMS', [
    report.missingRoms.total === 0 ? 'NO BROKEN GAMELIST ROM REFERENCES' : `${report.missingRoms.total} MISSING GAMELIST ENTRIES`,
  ], report.missingRoms.systems.map((system) => `${system.label}: ${system.count} MISSING`));
  const brokenMediaRefs = Object.values(report.media.missingReferences).reduce((sum, value) => sum + value, 0);
  appendDiagnosticSection(root, 'MEDIA', [
    `${report.media.gamesWithoutArtwork} GAMES WITHOUT PREVIEW ART`,
    `${report.media.gamesWithoutVideo} GAMES WITHOUT VIDEO · ${brokenMediaRefs} BROKEN MEDIA REFERENCES`,
  ], brokenMediaRefs === 0 ? [] : [
    `IMAGE ${report.media.missingReferences.image} · THUMBNAIL ${report.media.missingReferences.thumbnail}`,
    `MARQUEE ${report.media.missingReferences.marquee} · VIDEO ${report.media.missingReferences.video}`,
  ]);
  appendDiagnosticSection(root, 'BIOS', [
    `${report.bios.mapped} MAPPED · ${report.bios.present} PRESENT`,
    `${report.bios.required} REQUIRED · ${report.bios.optional} OPTIONAL`,
    `${report.bios.missing} MISSING · ${report.bios.failed} CHECK FAILED`,
  ], report.bios.systems.filter((bios) => bios.status !== 'present')
    .map((bios) => `${bios.label}: ${bios.status === 'error' ? 'CHECK FAILED' : `${bios.required ? 'REQUIRED' : 'OPTIONAL'} BIOS MISSING`}`));
  appendDiagnosticSection(root, 'UNSUPPORTED', [
    report.unsupported.length === 0 ? 'ALL DETECTED SYSTEMS HAVE A CORE MAPPING' : `${report.unsupported.length} SYSTEMS CANNOT LAUNCH`,
  ], report.unsupported.map((system) => `${system.label}: ${system.reason}`));
  el.sidebarTitle.textContent = 'LIBRARY HEALTH';
  el.sidebarList.innerHTML = '';
  el.sidebarList.appendChild(root);
}

async function showLibraryDiagnostics() {
  if (state.discoveryMode === 'diagnostics') {
    exitDiscoveryMode();
    return;
  }
  const systems = (state.detectedSystems.length ? state.detectedSystems : state.systems).slice();
  const generation = ++state.systemGeneration;
  setDiscoveryModeActive('diagnostics');
  hideStatus('system');
  hideStatus('bios');
  hideStatus('discovery');
  state.activeGames = [];
  state.filteredGames = [];
  el.searchInput.value = '';
  el.searchInput.disabled = true;
  el.biosBadge.hidden = true;
  clearGamePanel();
  el.sidebarTitle.textContent = 'LIBRARY HEALTH';
  el.sidebarList.setAttribute('role', 'region');
  el.sidebarList.setAttribute('aria-label', DISCOVERY_MODES.diagnostics.ariaLabel);
  el.sidebarList.innerHTML = '<p class="es-sidebar-hint">Checking the shelves… 0/' + systems.length + '</p>';

  let completed = 0;
  const systemResults = await Promise.all(systems.map(async (system) => {
    const result = await analyzeDiagnosticSystem(system);
    completed++;
    if (state.discoveryMode === 'diagnostics' && generation === state.systemGeneration) {
      el.sidebarList.innerHTML = `<p class="es-sidebar-hint">Checking the shelves… ${completed}/${systems.length}</p>`;
    }
    return result;
  }));
  const biosResults = await analyzeDiagnosticBios(systems);
  if (state.discoveryMode !== 'diagnostics' || generation !== state.systemGeneration) return;
  renderDiagnosticsReport(LobbyLibraryDiagnostics.deriveReport(systemResults, biosResults), generation);
}

function exitDiscoveryMode() {
  if (!state.discoveryMode) return;
  if (state.systems.length === 0) {
    ++state.systemGeneration;
    setDiscoveryModeActive(null);
    el.sidebarList.setAttribute('role', 'listbox');
    el.sidebarList.setAttribute('aria-label', 'Games');
    el.sidebarTitle.textContent = '0 GAMES';
    el.sidebarList.innerHTML = '<p class="es-sidebar-hint">The ROM shelves are empty.</p>';
    return;
  }
  const currentSystem = state.systems[state.currentIndex];
  const savedSelection = LobbyLibraryState.getSelection();
  renderSystem(state.currentIndex, {
    restoreRomPath: savedSelection?.systemId === currentSystem?.id ? savedSelection.romPath : null,
  });
}

async function showDiscoveryGames(mode) {
  if (!DISCOVERY_MODES[mode] || mode === 'diagnostics' || state.systems.length === 0) return;
  if (state.discoveryMode === mode) {
    exitDiscoveryMode();
    return;
  }

  // A discovery view temporarily owns the sidebar through the existing system
  // generation. System arrows, Surprise, or a newer view invalidate its work.
  const generation = ++state.systemGeneration;
  setDiscoveryModeActive(mode);
  el.sidebarList.setAttribute('role', 'listbox');
  el.sidebarList.setAttribute('aria-label', DISCOVERY_MODES[mode].ariaLabel);
  hideStatus('system');
  hideStatus('bios');
  hideStatus('discovery');
  state.activeGames = [];
  state.filteredGames = [];
  el.searchInput.value = '';
  el.searchInput.disabled = true;
  el.biosBadge.hidden = true;
  clearGamePanel();

  const records = libraryRecords();
  let selectedRecords = [];
  if (mode === 'recent') {
    selectedRecords = LobbyLibraryDiscovery.deriveRecordedGames('recent', records)
      .slice(0, RECENT_GAME_LIMIT);
  } else if (mode !== 'never-played') {
    selectedRecords = LobbyLibraryDiscovery.deriveRecordedGames(mode, records);
  }

  if (mode !== 'never-played' && selectedRecords.length === 0) {
    const emptyMessages = {
      recent: 'NO PLAYS YET — LAUNCH A GAME FIRST.',
      favorites: 'NO FAVORITES YET — MARK A GAME WITH ☆ FAV.',
      'most-played': 'NO PLAY HISTORY YET — LAUNCH A GAME FIRST.',
      forgotten: `NO FORGOTTEN GAMES — NOTHING IS OLDER THAN ${LobbyLibraryDiscovery.FORGOTTEN_DAYS} DAYS.`,
    };
    showDiscoveryEmpty(mode, emptyMessages[mode]);
    return;
  }

  el.sidebarTitle.textContent = DISCOVERY_MODES[mode].label;
  el.sidebarList.innerHTML = `<p class="es-sidebar-hint">${mode === 'never-played'
    ? 'Checking the whole library…'
    : 'Checking current games…'}</p>`;

  const entries = mode === 'never-played'
    ? await resolveNeverPlayedDiscovery(records)
    : await resolveRecordedDiscovery(selectedRecords);
  if (state.discoveryMode !== mode || generation !== state.systemGeneration) return;
  if (entries.length === 0) {
    const message = mode === 'never-played'
      ? 'NO NEVER-PLAYED GAMES WERE FOUND.'
      : 'NO CURRENT GAMES MATCH THIS VIEW.';
    showDiscoveryEmpty(mode, message);
    return;
  }
  renderDiscoveryEntries(mode, entries, generation);
}

function navigateToDiscoveryGame(record) {
  if (!record || typeof record.systemId !== 'string' || typeof record.romPath !== 'string') return;
  const systemIndex = state.systems.findIndex((system) => system.id === record.systemId);
  if (systemIndex < 0 || !getSystemInfo(record.systemId).core) return;
  renderSystem(systemIndex, { restoreRomPath: record.romPath });
}

function showRecentGames() { return showDiscoveryGames('recent'); }
function navigateToRecentGame(record) { return navigateToDiscoveryGame(record); }
function renderRecentEntries(entries, generation) {
  return renderDiscoveryEntries('recent', entries, generation);
}

for (const [mode, button] of Object.entries(discoveryButtons)) {
  button.addEventListener('click', () => {
    const action = mode === 'diagnostics' ? showLibraryDiagnostics() : showDiscoveryGames(mode);
    action.catch((error) => {
      console.error(`Discovery view failed (${mode}):`, error);
      if (state.discoveryMode === mode) {
        showStatus('LIBRARY DISCOVERY JAMMED — TRY AGAIN.', { scope: 'discovery' });
      }
    });
  });
}

function pickSurpriseCandidate(candidates, currentIdentity = null, random = Math.random) {
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  let pool = candidates;
  if (candidates.length > 1 && currentIdentity) {
    const withoutCurrent = candidates.filter((candidate) => !(
      candidate.systemId === currentIdentity.systemId &&
      candidate.game?.romPath === currentIdentity.romPath
    ));
    if (withoutCurrent.length > 0) pool = withoutCurrent;
  }

  let value = 0;
  try {
    const candidateValue = Number(random());
    if (Number.isFinite(candidateValue)) value = candidateValue;
  } catch (error) {
    value = 0;
  }
  const index = Math.min(pool.length - 1, Math.max(0, Math.floor(value * pool.length)));
  return pool[index];
}

async function surpriseMe(random = Math.random) {
  if (state.systems.length === 0) {
    showStatus('NOTHING TO SURPRISE YOU WITH — THE ROM SHELVES ARE EMPTY.', { scope: 'surprise' });
    return null;
  }

  const previousSystem = state.systems[state.currentIndex];
  const previousSelection = state.activeGame?.romPath
    ? { systemId: previousSystem?.id, romPath: state.activeGame.romPath }
    : LobbyLibraryState.getSelection();

  // Surprise is a normal library navigation owner. A system arrow, another
  // Surprise, or discovery navigation increments the same generation and wins.
  const generation = ++state.systemGeneration;
  setDiscoveryModeActive(null);
  hideStatus('system');
  hideStatus('bios');
  hideStatus('surprise');
  state.activeGames = [];
  state.filteredGames = [];
  state.activeLoadSource = null;
  el.searchInput.value = '';
  el.searchInput.disabled = true;
  el.biosBadge.hidden = true;
  el.sidebarTitle.textContent = 'SURPRISE';
  el.sidebarList.innerHTML = '<p class="es-sidebar-hint">Shuffling the cartridges…</p>';
  clearGamePanel();

  const supportedSystems = state.systems
    .map((system, systemIndex) => ({ system, systemIndex, info: getSystemInfo(system.id) }))
    .filter(({ info }) => !!info.core);

  const loaded = await Promise.all(supportedSystems.map(async ({ system, systemIndex }) => {
    try {
      const entry = await loadSystemGames(system.id);
      if (entry.error) return [];
      return entry.games
        .filter((game) => game && typeof game.romPath === 'string' && game.romPath.length > 0)
        .map((game) => ({ systemId: system.id, systemIndex, game }));
    } catch (error) {
      return [];
    }
  }));

  if (generation !== state.systemGeneration) return null;
  const candidates = loaded.flat();
  const target = pickSurpriseCandidate(candidates, previousSelection, random);
  if (!target) {
    el.sidebarTitle.textContent = 'NO SURPRISE';
    el.sidebarList.innerHTML = '<p class="es-sidebar-hint">No playable games were found.</p>';
    showStatus('NOTHING PLAYABLE TURNED UP — CHECK THE LIBRARY AND TRY AGAIN.', {
      scope: 'surprise',
    });
    return null;
  }

  hideStatus('surprise');
  renderSystem(target.systemIndex, { restoreRomPath: target.game.romPath });
  return target;
}

el.surpriseBtn.addEventListener('click', () => {
  surpriseMe().catch((error) => {
    console.error('Surprise Me failed:', error);
    showStatus('THE SURPRISE MACHINE JAMMED — TRY AGAIN.', { scope: 'surprise' });
  });
});

// themes/default/systems_data/logo/<systemId>.svg dosyasını varsa kullanır;
// yoksa (404) sistem adı düz metin olarak kalır.
function applyThemeAssets(systemId, info, generation) {
  const stillCurrent = () => ownsSystemGeneration(generation, systemId);

  // Logo <img> yerine background-image kullanılıyor çünkü bazı SVG'lerin
  // iç width/height'ı yüzdelik olup viewBox fallback'i olmadığından <img>
  // olarak 0 boyutunda render olabiliyor.
  const logo = new Image();
  logo.onload = () => {
    if (!stillCurrent()) return;
    el.systemLogoFallback.classList.add('hidden');
    el.systemLogo.style.backgroundImage = `url("${logo.src}")`;
    el.systemLogo.classList.add('visible');
  };
  logo.src = `${THEME_DATA_BASE}/logo/${systemId}.svg`;
}

// Sistemin bios'a ihtiyacı var mı, varsa dosya games/bios/ altında gerçekten
// duruyor mu diye kontrol eder (mevcut /api/exists uç noktasını kullanır,
// sunucuda yeni bir şey gerekmiyor). Sonuca göre küçük uyarı rozetini
// gösterir/gizler ve launchGame()'in bios parametresi gönderip
// göndermeyeceğine karar vermesini sağlar.
async function checkBiosAvailability(systemId, info, generation) {
  const biosPath = `/games/bios/${info.bios.file}`;
  let available = false;
  let checkFailed = false;
  try {
    const res = await fetch('/api/exists', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paths: [biosPath] }),
    });
    const result = await readJsonResponse(res, 'BIOS check');
    if (!result || typeof result !== 'object' || Array.isArray(result) || typeof result[biosPath] !== 'boolean') {
      throw createLoadError('shape', 'BIOS check returned an unexpected response');
    }
    available = result[biosPath] === true;
  } catch (e) {
    checkFailed = true;
    available = false; // kontrol başarısız olursa temkinli davran, gönderme
    if (ownsSystemGeneration(generation, systemId)) {
      if (state.statusScope !== 'system' && state.statusScope !== 'application') {
        showStatus('BIOS CHECK FAILED — BIOS WILL BE OMITTED FOR SAFETY.', { scope: 'bios' });
      }
      console.error('BIOS availability check failed:', e);
    }
  }

  if (!ownsSystemGeneration(generation, systemId)) return available;

  state.biosStatus = available ? 'present' : 'absent';
  if (checkFailed) {
    el.biosBadge.textContent = '⚠ BIOS CHECK FAILED';
  } else if (!available) {
    el.biosBadge.textContent = info.bios.required
      ? '⚠ REQUIRED BIOS MISSING'
      : '⚠ OPTIONAL BIOS MISSING';
  }
  el.biosBadge.hidden = available;
  updatePlayAvailability();
  return available;
}

function loadSystemGames(systemId) {
  if (state.cache[systemId]) return Promise.resolve(state.cache[systemId]);

  const loadPromise = loadSystemGamesUncached(systemId).then(
    (entry) => {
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
  const sysMeta = state.systems.find((s) => s.id === systemId);
  if (!sysMeta) {
    return {
      games: [],
      source: 'unknown',
      error: { kind: 'system', message: 'SYSTEM METADATA DISAPPEARED.', canScan: false },
    };
  }

  if (sysMeta.hasGamelist) {
    const systemUrlBase = `/games/roms/${systemId}`;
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

  // gamelist.xml yok — sunucu, klasörü tarayıp dosya adlarından sentetik
  // bir oyun listesi üretir (isim = dosya adı, varsa eşleşen görsel/video).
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
    return { ignoredFiles: 0, unsupportedFiles: 0 };
  }
  return {
    ignoredFiles: safe(value.ignoredFiles),
    unsupportedFiles: safe(value.unsupportedFiles),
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

function clearGamePanel() {
  state.activeGame = null;
  if (!state.discoveryMode) setActiveListRow(-1);
  resetGameMedia();
  el.gameTitle.textContent = 'Select a game from the list';
  el.gameTitle.removeAttribute('title');
  el.gameDesc.textContent = '';
  el.gameMeta.innerHTML = '';
  el.playBtn.disabled = true;
  el.playBtn.onclick = null;
  setFavoriteButtonState(false, true);
}

function setFavoriteButtonState(favorite, disabled = false) {
  el.favoriteBtn.disabled = disabled;
  el.favoriteBtn.setAttribute('aria-pressed', favorite ? 'true' : 'false');
  el.favoriteBtn.setAttribute('aria-label', favorite
    ? 'Remove selected game from favorites'
    : 'Add selected game to favorites');
  el.favoriteBtn.textContent = favorite ? '★ FAV' : '☆ FAV';
}

function updateFavoriteButton(game, systemGeneration = state.systemGeneration) {
  const currentSystem = state.systems[state.currentIndex];
  if (!game || state.activeGame !== game || !currentSystem ||
      !ownsSystemGeneration(systemGeneration, currentSystem.id)) return;
  let favorite = false;
  try {
    favorite = LobbyLibraryState.isFavorite(currentSystem.id, game.romPath);
  } catch (error) {
    favorite = false;
  }
  setFavoriteButtonState(favorite, false);
}

function toggleActiveFavorite() {
  if (state.discoveryMode === 'favorites') {
    const generation = state.systemGeneration;
    const entry = state.discoveryEntries[state.activeDiscoveryIndex];
    if (!entry?.record) return;
    let favorite = null;
    try {
      favorite = LobbyLibraryState.toggleFavorite(entry.record.systemId, entry.record.romPath);
    } catch (error) {
      favorite = null;
    }
    if (favorite !== false || state.discoveryMode !== 'favorites' ||
        generation !== state.systemGeneration) return;
    const entries = state.discoveryEntries.filter((candidate) => candidate !== entry);
    if (entries.length === 0) {
      showDiscoveryEmpty('favorites', 'NO FAVORITES YET — MARK A GAME WITH ☆ FAV.');
      return;
    }
    renderDiscoveryEntries('favorites', entries, generation);
    return;
  }

  const game = state.activeGame;
  const currentSystem = state.systems[state.currentIndex];
  const generation = state.systemGeneration;
  if (!game?.romPath || !currentSystem || !ownsSystemGeneration(generation, currentSystem.id)) return;

  let favorite = null;
  try {
    favorite = LobbyLibraryState.toggleFavorite(currentSystem.id, game.romPath);
  } catch (error) {
    favorite = null;
  }
  if (favorite === null || state.activeGame !== game ||
      !ownsSystemGeneration(generation, currentSystem.id)) return;
  setFavoriteButtonState(favorite, false);
}

el.favoriteBtn.addEventListener('click', toggleActiveFavorite);

// Video/görsel alanını tamamen sıfırlar: önceki oyunun video event
// handler'larını temizler, video'yu durdurup gizler, görseli de siler.
function resetGameMedia() {
  const generation = ++state.mediaGeneration;
  el.gameVideo.onended = null;
  el.gameVideo.onerror = null;
  el.gameVideo.pause();
  el.gameVideo.removeAttribute('src');
  el.gameVideo.load();
  el.gameVideo.classList.remove('visible');
  el.gameMedia.style.backgroundImage = '';
  el.gameMedia.classList.remove('has-image');
  el.gameMedia.textContent = '🎮';
  window.CRTVideoEffect?.detach();
  return generation;
}

function artworkCandidates(game) {
  return [...new Set([game.image, game.thumbnail, game.marquee].filter(Boolean))];
}

function showGamePlaceholder(game, mediaGeneration) {
  if (!ownsMediaGeneration(mediaGeneration, game)) return;
  el.gameMedia.style.backgroundImage = '';
  el.gameMedia.textContent = '🎮';
  el.gameMedia.classList.remove('has-image');
}

function showGameImage(game, mediaGeneration, candidates = artworkCandidates(game), index = 0) {
  if (!ownsMediaGeneration(mediaGeneration, game)) return;
  if (index >= candidates.length) {
    showGamePlaceholder(game, mediaGeneration);
    return;
  }

  const imageUrl = encodeUrlPath(candidates[index]);
  const preload = new Image();
  preload.onload = () => {
    if (!ownsMediaGeneration(mediaGeneration, game)) return;
    el.gameMedia.style.backgroundImage = `url("${imageUrl}")`;
    el.gameMedia.textContent = '';
    el.gameMedia.classList.add('has-image');
  };
  preload.onerror = () => {
    if (!ownsMediaGeneration(mediaGeneration, game)) return;
    showGameImage(game, mediaGeneration, candidates, index + 1);
  };
  preload.src = imageUrl;
}

function fallbackFromVideo(game, mediaGeneration, videoUrl) {
  if (!ownsMediaGeneration(mediaGeneration, game) || el.gameVideo.getAttribute('src') !== videoUrl) return;
  window.CRTVideoEffect?.detach();
  el.gameVideo.classList.remove('visible');
  showGameImage(game, mediaGeneration);
}

function selectGame(game, systemGeneration = state.systemGeneration) {
  if (!game) { clearGamePanel(); return; }
  const currentSystem = state.systems[state.currentIndex];
  if (!currentSystem || !ownsSystemGeneration(systemGeneration, currentSystem.id)) return;
  if (!state.filteredGames.includes(game)) return;

  state.activeGame = game;
  const mediaGeneration = resetGameMedia();
  LobbyLibraryState.setSelection(currentSystem.id, game.romPath);
  updateFavoriteButton(game, systemGeneration);

  const activeIdx = state.filteredGames.indexOf(game);
  setActiveListRow(activeIdx);

  // The library may finish loading beneath the entry artwork, but media decode,
  // autoplay, and CRT work wait until the user actually enters the launcher.
  // The lobby:entered handler below resumes this same generation-owned path.
  if (!isLauncherInputBlocked()) {
    // Video varsa en baştan (görsel değil) doğrudan video gösterilir, bir kez
    // sonuna kadar oynar (loop yok); bittiğinde ya da yüklenemezse görsele
    // düşülür ve orada kalınır.
    if (game.video) {
      const videoUrl = encodeUrlPath(game.video);
      el.gameVideo.loop = false;
      el.gameVideo.onended = () => fallbackFromVideo(game, mediaGeneration, videoUrl);
      el.gameVideo.onerror = () => fallbackFromVideo(game, mediaGeneration, videoUrl);
      el.gameVideo.src = videoUrl;
      el.gameVideo.classList.add('visible');
      try {
        Promise.resolve(el.gameVideo.play()).then(() => {
          if (!ownsMediaGeneration(mediaGeneration, game) || el.gameVideo.getAttribute('src') !== videoUrl) return;
          window.CRTVideoEffect?.attach(el.gameVideo);
        }).catch(() => fallbackFromVideo(game, mediaGeneration, videoUrl));
      } catch (e) {
        fallbackFromVideo(game, mediaGeneration, videoUrl);
      }
    } else {
      showGameImage(game, mediaGeneration);
    }
  }

  el.gameTitle.textContent = game.name;
  el.gameTitle.setAttribute('title', game.name);
  el.gameDesc.textContent = game.desc || 'No description available.';

  const info = getSystemInfo(state.systems[state.currentIndex].id);
  const items = [
    ['Rating', `<span class="stars">${ratingToStars(game.rating)}</span>`],
    ['Released', escapeHtml(formatYear(game.releaseDate))],
    ['Players', escapeHtml(game.players || '—')],
    ['Genre', escapeHtml(game.genre || '—')],
  ];
  el.gameMeta.innerHTML = items.map(([label, value]) => metaChip(label, value)).join('');

  el.playBtn.onclick = () => launchGame(game, info, systemGeneration);
  updatePlayAvailability();
}

function metaChip(label, valueHtml) {
  return `
    <div class="meta-chip">
      <div class="meta-chip-label">${label}</div>
      <div class="meta-chip-value">${valueHtml}</div>
    </div>
  `;
}

function formatYear(rawDate) {
  if (!rawDate) return '—';
  const match = String(rawDate).match(/^(\d{4})/);
  return match ? match[1] : rawDate;
}

function ratingToStars(rating) {
  const r = Number(rating) || 0;
  const fiveScale = r <= 1 ? r * 5 : r;
  const filled = Math.max(0, Math.min(5, Math.round(fiveScale)));
  return '★'.repeat(filled) + `<span class="dim">${'★'.repeat(5 - filled)}</span>`;
}

function clearPlayerPoll() {
  if (state.playerPollId !== null) clearInterval(state.playerPollId);
  state.playerPollId = null;
}

function launchGame(game, info, systemGeneration = state.systemGeneration) {
  const currentSystem = state.systems[state.currentIndex];
  if (!game.romPath || state.activeGame !== game || !currentSystem) return;
  if (!ownsSystemGeneration(systemGeneration, currentSystem.id)) return;
  if (!info.core) {
    showStatus('CORE NOT SUPPORTED — THIS SYSTEM CANNOT BE LAUNCHED.', { scope: 'system' });
    return;
  }
  // Mapped BIOS için "checking" ile "absent" aynı şey değildir. Kullanıcı
  // aktivasyonunu (popup iznini) await ile kaybetmemek için PLAY UI'da gate
  // edilir; bu guard da programatik/eski handler çağrılarını engeller.
  if (!isBiosReady(info, currentSystem.id)) return;

  suspendLauncher();

  const gameId = LobbyGameIdentity.createGameId(info.core, game.romPath);
  const params = new URLSearchParams({
    core: info.core,
    rom: game.romPath,
    name: game.name,
    gameId: String(gameId),
  });
  // bios dosyası gerçekten yoksa (biosStatus === 'absent') parametreyi
  // hiç göndermiyoruz — EmulatorJS, biosUrl boş/undefined olduğunda bunu
  // sessizce atlayıp devam ediyor; ama geçersiz/404 bir URL verirsek
  // "Network Error" verip sonsuza kadar takılı kalıyor (emulator.js'te
  // doğrulandı).
  if (info.bios && state.biosStatus === 'present') params.set('bios', `/games/bios/${info.bios.file}`);
  const features = 'width=1100,height=720,toolbar=no,location=no,menubar=no,status=no,scrollbars=no,resizable=yes';
  const playerWindow = window.open(`player.html?${params.toString()}`, 'lobby240p_player', features);

  if (!playerWindow) {
    // Popup engellenmiş olabilir — launcher'ı hemen canlandır ve kullanıcıya
    // PLAY'in neden hiçbir şey yapmamış gibi göründüğünü açıkça söyle.
    if (!state.playerOpen) resumeLauncher();
    const message = state.activationSource === 'gamepad'
      ? 'GAMEPAD PLAY NEEDS KEYBOARD OR MOUSE CONFIRMATION — PRESS PLAY.'
      : 'POPUP BLOCKED — ALLOW POPUPS FOR THIS LOCAL SITE AND TRY AGAIN.';
    showStatus(message, {
      scope: 'popup',
    });
    return;
  }

  // Lobby240p's practical play boundary is a successfully created/claimed
  // player window. Selection, previews, and popup-blocked attempts do not count.
  // Persistence is secondary: even an unexpected storage failure cannot stop
  // the already-successful launch lifecycle.
  try {
    LobbyLibraryState.recordPlay(currentSystem.id, game.romPath);
  } catch (error) {
    // libraryState normally contains storage errors; keep launch independent.
  }

  hideStatus('popup');
  clearPlayerPoll();
  state.playerWindow = playerWindow;
  state.playerOpen = true;

  // Popup ne zaman kapanır bilemeyiz (aynı origin olsa da güvenilir bir
  // 'close' olayı yok) — .closed özelliğini yoklayarak (polling) tespit
  // ediyoruz, bu popup pencereleri için standart ve güvenilir yöntem.
  // (İki kez art arda doğrulama, sunucunun index.html/player.html'e
  // eşleşen COOP header'ları göndermesi sayesinde artık gerekmiyor ama
  // zararsız bir ek güvence olarak kalsın.)
  let closedConfirmCount = 0;
  state.playerPollId = setInterval(() => {
    if (playerWindow.closed) {
      closedConfirmCount++;
      if (closedConfirmCount >= 2) {
        if (state.playerWindow !== playerWindow) return;
        clearPlayerPoll();
        state.playerWindow = null;
        state.playerOpen = false;
        resumeLauncher();
      }
    } else {
      closedConfirmCount = 0; // tek seferlik yanlış pozitifti, sıfırla
    }
  }, 500);
}

// CD tabanlı ağır oyunlarda EmulatorJS'in mümkün olan en fazla CPU/GPU'ya
// sahip olması için: preview videosunu durdurur, CRT shader'ı ve onun
// requestAnimationFrame döngüsünü tamamen kapatır, video elemanını
// bellekten ayırır (src="" + load()).
function suspendLauncher() {
  state.gamepadNavigation?.suspend();
  ++state.mediaGeneration;
  el.gameVideo.onended = null;
  el.gameVideo.onerror = null;
  el.gameVideo.pause();
  window.CRTVideoEffect?.detach();
  el.gameVideo.removeAttribute('src');
  el.gameVideo.load();
  el.gameVideo.classList.remove('visible');
}

// Launcher'a geri dönüldüğünde (popup kapandığında veya sekme tekrar
// görünür olduğunda): hâlâ seçili olan oyun varsa video + CRT shader'ı
// sıfırdan yeniden oluşturur.
function resumeLauncher() {
  state.gamepadNavigation?.resume();
  if (state.activeGame) selectGame(state.activeGame, state.systemGeneration);
}

// splash.js owns the entry transition and emits this only after its fade has
// completed. Re-selecting the current game is safe because selectGame validates
// the active system generation before starting preview/CRT work.
window.addEventListener('lobby:entered', () => {
  if (!state.playerOpen && state.activeGame) {
    selectGame(state.activeGame, state.systemGeneration);
  }
});

function initializeGamepadNavigation() {
  if (state.gamepadNavigation || !window.LobbyGamepadNavigation?.create) return;
  state.gamepadNavigation = window.LobbyGamepadNavigation.create({
    window,
    navigator: window.navigator,
    isBlocked: isLauncherInputBlocked,
    actions: {
      onUp: () => { focusLauncherList(); moveGameSelection(-1); },
      onDown: () => { focusLauncherList(); moveGameSelection(1); },
      onLeft: () => { focusLauncherList(); stepSystem(-1); },
      onRight: () => { focusLauncherList(); stepSystem(1); },
      onPrimary: () => { focusLauncherList(); activateCurrentAction('gamepad'); },
      onBack: () => { if (backNavigation()) focusLauncherList(); },
      onFavorite: () => {
        focusLauncherList();
        if ((!state.discoveryMode || state.discoveryMode === 'favorites') &&
            !el.favoriteBtn.disabled) el.favoriteBtn.click();
      },
      onSurprise: () => {
        focusLauncherList();
        if (!el.surpriseBtn.disabled) el.surpriseBtn.click();
      },
    },
  });
  state.gamepadNavigation.start();
}

// Ek güvenlik ağı: kullanıcı popup'a değil de bambaşka bir sekmeye/uygulamaya
// geçse bile, launcher görünür değilken ağır işleri durdurur; geri
// dönüldüğünde tazeler.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    suspendLauncher();
  } else if (!state.playerOpen) {
    resumeLauncher();
  }
});

// Launcher sekmesi/penceresi tamamen kapatılırsa/yenilenirse de kaynaklar
// (WebGL context, video) temiz bir şekilde bırakılsın.
function cleanupLauncher() {
  clearPlayerPoll();
  suspendLauncher();
  state.gamepadNavigation?.destroy();
  state.gamepadNavigation = null;
}
window.addEventListener('pagehide', suspendLauncher);
window.addEventListener('beforeunload', cleanupLauncher);

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

initializeGamepadNavigation();
init();
