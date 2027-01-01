// System view: startup, system carousel rendering, the sidebar game list and
// search, theme logo, BIOS status badge and PLAY availability.

function isBiosReady(info, systemId) {
  if (!info.bios || isDemoSystem(systemId)) return true;
  return state.biosSystemId === systemId &&
    (state.biosStatus === 'present' || state.biosStatus === 'absent');
}

function updatePlayAvailability() {
  const systemId = activeGameSystemId();
  if (!systemId || !state.activeGame?.romPath) {
    el.playBtn.disabled = true;
    showNeedsComputer(null);
    return;
  }
  const info = getSystemInfo(systemId);
  // A demo game needs no EmulatorJS (Phase 7.4c).
  const runtimeBlocked = info.core && !isDemoRomPath(state.activeGame.romPath)
    ? updateRuntimeBadge(systemId, info.core, state.activeGame.romPath)
    : updateRuntimeBadge(null, null);
  el.playBtn.disabled = !info.core || !isBiosReady(info, systemId) || !!runtimeBlocked;
  showNeedsComputer(runtimeBlocked?.code === 'needs-computer' ? runtimeBlocked : null);
  renderSaveButtons();
}

// No system: the panel of a system shown before (the library became empty,
// e.g. after removing the demo) goes.
function clearSystemPanel() {
  ++state.systemGeneration;
  state.activeGames = [];
  state.filteredGames = [];
  state.activeGame = null;
  el.systemLogo.style.backgroundImage = '';
  el.systemLogo.classList.remove('visible');
  el.systemLogo.removeAttribute('aria-label');
  el.systemLogoFallback.textContent = '';
  el.biosBadge.hidden = true;
  el.runtimeBadge.hidden = true;
  state.gridColumns = 0;
  state.gridMode = null;
  el.sidebarList.classList.remove('is-grid');
  el.sidebarList.style.gridTemplateColumns = '';
}

// cardId: the card to show if it is still in the carousel (LOOK AGAIN on
// the card of a folder that is not there).
async function init({ cardId = null } = {}) {
  if (state.initializing) return;
  state.initializing = true;
  const initializationGeneration = ++state.initializationGeneration;

  // Its tiles are those of the library before.
  if (isScreenOpen('system-picker')) closeScreen();
  hideStatus();
  el.arrowLeft.disabled = true;
  el.arrowRight.disabled = true;
  el.searchInput.disabled = true;
  el.sidebarTitle.textContent = 'LOADING';
  showListMessage('<p class="es-sidebar-hint">Reading the library…</p>');
  clearGamePanel();
  // Settings and library state (Favorites, history, last selection) load
  // alongside the library; failures fall back to defaults / this browser.
  const settingsReady = loadSettings({ report: true });
  const libraryStateReady = loadLibraryState();
  const runtimeReady = loadRuntimeInfo();
  const collectionsReady = loadCustomCollections();
  const demoReady = loadDemoStatus();

  try {
    // The chosen folders are looked at again first (the server forgets what
    // it found), so a drive plugged in since shows its games.
    const chosenFolders = await readChosenFolders();
    const response = await fetch('/api/systems');
    const all = validateSystemsPayload(await readJsonResponse(response, 'Library request'));
    if (initializationGeneration !== state.initializationGeneration) return;

    // A folder named like a collection card (auto-…, custom-…) is not a
    // system; LIBRARY HEALTH names it.
    state.reservedFolders = all.filter((system) => isReservedCardId(system.id)).map((system) => system.id);
    state.detectedSystems = all.filter((system) => !isReservedCardId(system.id));
    const systems = state.detectedSystems.filter((system) => system.hasGames);
    state.chosenFolders = chosenFolders;
    state.chosenFoldersKey = chosenFolders ? chosenFoldersKey(chosenFolders) : null;
    state.goneCards = goneFolderCards(state.detectedSystems, chosenFolders);
    state.systems = systems;
    // A folder that is not there is no empty library: no demo offer.
    state.demo.libraryEmpty = systems.length === 0 && state.goneCards.length === 0;
    if (state.systems.length === 0 && state.goneCards.length === 0) {
      clearSystemPanel();
      el.sidebarTitle.textContent = '0 GAMES';
      showListMessage('<p class="es-sidebar-hint">The ROM shelves are empty. SETTINGS → LIBRARY FOLDERS chooses the folder your games are in; SETTINGS → LIBRARY DATA has a demo library to look around with.</p>');
      await settingsReady;
      await demoReady;
      if (initializationGeneration === state.initializationGeneration) maybeOfferDemo();
      return;
    }

    // Theme metadata is optional; loadSystemLabels silently falls back to the
    // default label on its own. The collection cards name themselves: the
    // theme has no file for some (Most Played, Forgotten), and asking for
    // them only logged 404s.
    registerCollectionCardLabels();
    await Promise.all([
      loadSystemLabels([...systems, ...state.goneCards.filter((card) => card.gone === 'system')].map((system) => system.id)),
      loadBiosManifest(),
    ]);
    await settingsReady;
    await libraryStateReady;
    await runtimeReady;
    await collectionsReady;
    if (initializationGeneration !== state.initializationGeneration) return;

    // The collection cards join the systems as the settings and the library
    // state say (collectionCards.js).
    state.systems = buildCarousel(systems);
    state.collectionCarousel = true;

    el.arrowLeft.disabled = false;
    el.arrowRight.disabled = false;

    // Without a remembered card the first real system opens (the cards that
    // read the whole library would load every system at start).
    const savedSelection = LobbyLibraryState.getSelection();
    const savedSystemIndex = savedSelection
      ? state.systems.findIndex((system) => system.id === savedSelection.systemId)
      : -1;
    const askedIndex = cardId ? state.systems.findIndex((system) => system.id === cardId) : -1;
    const realIndex = state.systems.findIndex((system) => !isCollectionCard(system) && !isGoneCard(system));
    const firstSystemIndex = Math.max(0, realIndex >= 0 ? realIndex : state.systems.findIndex((system) => !isCollectionCard(system)));
    const chosenIndex = askedIndex >= 0 ? askedIndex : savedSystemIndex;
    const restore = chosenIndex >= 0 && chosenIndex === savedSystemIndex;
    renderSystem(chosenIndex >= 0 ? chosenIndex : firstSystemIndex, {
      restoreRomPath: restore ? savedSelection.romPath : null,
      restoreGameSystemId: restore ? savedSelection.gameSystemId || null : null,
    });
  } catch (error) {
    if (initializationGeneration !== state.initializationGeneration) return;
    state.systems = [];
    state.detectedSystems = [];
    state.goneCards = [];
    state.activeGames = [];
    state.filteredGames = [];
    ++state.systemGeneration;
    el.sidebarTitle.textContent = 'NO SIGNAL';
    showListMessage('<p class="es-sidebar-hint">Lobby240p could not read the library.</p>');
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

// ◀ ▶: the carousel is rebuilt first, so a card that became empty (or
// filled) since the last step is left out (or shown).
function stepSystem(delta) {
  const len = state.systems.length;
  if (len === 0) return;
  renderSystem(state.collectionCarousel ? stepCarousel(delta) : (state.currentIndex + delta + len) % len);
  playUiSound('card');
  // A drive plugged in or taken out since is noticed here (libraryFoldersView.js).
  checkChosenFolders();
}

// tag: the game's source system on a collection card.
function createGameRow(text, index, onActivate, tag = null) {
  const row = document.createElement('div');
  row.className = 'es-game-row';
  row.id = `es-game-option-${state.systemGeneration}-${index}`;
  row.setAttribute('role', 'option');
  row.setAttribute('aria-selected', 'false');
  row.setAttribute('tabindex', '-1');
  if (tag) {
    row.classList.add('es-game-row-tagged');
    const name = document.createElement('span');
    name.className = 'es-game-row-name';
    name.textContent = text;
    const system = document.createElement('span');
    system.className = 'es-game-row-system';
    system.textContent = tag;
    row.appendChild(name);
    row.appendChild(system);
  } else {
    row.textContent = text;
  }
  // Long titles remain available to pointer users when the deliberately
  // single-line retro list truncates them with an ellipsis.
  row.title = tag ? `${text} · ${tag}` : text;
  row.addEventListener('click', () => {
    onActivate();
    playUiSound('move');
  });
  return row;
}

function moveGameSelection(delta) {
  if (state.filteredGames.length === 0) return;
  const currentIdx = state.filteredGames.indexOf(state.activeGame);
  const nextIdx = Math.max(0, Math.min(state.filteredGames.length - 1, currentIdx + delta));
  if (nextIdx === currentIdx) return;
  selectGame(state.filteredGames[nextIdx], state.systemGeneration);
  playUiSound('move');
  scrollListToIndex(nextIdx);
}

// L1/R1 · PgUp/PgDn: one visible page of rows, stopping at the first and
// the last row. The page is what the list shows (10 rows before layout).
function gameListPageSize() {
  const virtualPage = virtualListPageSize();
  if (virtualPage) return virtualPage;
  const [first, second] = el.sidebarList.children;
  const rowStep = second && first ? second.offsetTop - first.offsetTop : 0;
  const height = el.sidebarList.clientHeight;
  return rowStep > 0 && height > 0 ? Math.max(1, Math.floor(height / rowStep)) : 10;
}

function pageGameList(delta) {
  moveGameSelection(delta * gameListPageSize());
}

function renderSystem(index, options = {}) {
  const sys = state.systems[index];
  resetGoneCard();
  if (isGoneCard(sys)) {
    renderGoneCard(index, sys);
    return;
  }
  state.currentIndex = index;
  state.biosResults = {};
  const collection = isCollectionCard(sys) ? collectionCardFor(sys.id) : null;
  const info = getSystemInfo(sys.id);
  const generation = ++state.systemGeneration;
  state.pendingQuery = options.query ? { generation, query: options.query } : null;

  hideStatus('system');
  hideStatus('bios');

  // As soon as a new system starts loading, the previous system's games are
  // no longer interactive, so search/keyboard can never pair the new core
  // with an old ROM.
  state.activeGames = [];
  state.filteredGames = [];
  state.activeLoadSource = null;
  state.activeEmptyMessage = 'No games found for this system.';

  // The panel stays empty until the logo loads; the name shows only when
  // there is no logo, so it never flashes before one (2026-12-06).
  el.systemLogo.style.backgroundImage = '';
  el.systemLogo.classList.remove('visible');
  el.systemLogo.setAttribute('aria-label', info.label);
  el.systemLogoFallback.textContent = info.label;
  el.systemLogoFallback.classList.add('hidden');

  el.sidebarTitle.textContent = 'LOADING';
  el.sidebarList.setAttribute('role', 'listbox');
  el.sidebarList.setAttribute('aria-label', 'Games');
  resetListView();
  el.sidebarList.innerHTML = `<p class="es-sidebar-hint">${collection?.wholeLibrary
    ? 'Checking the whole library…'
    : 'Loading games…'}</p>`;
  el.sidebarList.removeAttribute('aria-activedescendant');
  el.searchInput.value = '';
  el.searchInput.disabled = true;
  clearGamePanel();
  const restore = options.restoreRomPath ? {
    romPath: options.restoreRomPath,
    systemId: options.restoreGameSystemId || null,
    reveal: options.reveal === true, // also when a LIST filter leaves it out
    mediaGeneration: state.mediaGeneration,
  } : null;

  // Store the folder/system ID, never the EmulatorJS core. During startup
  // restoration retain the saved raw ROM identity until this generation's
  // game list can reconcile it; ordinary system changes clear the old ROM.
  LobbyLibraryState.setSelection(sys.id, restore?.romPath || null, restore?.systemId || null);

  // A collection card has no BIOS of its own: the selected game's system
  // brings it (followGameBios).
  if (collection) clearBiosCheck();
  else startBiosCheck(sys.id);

  applyThemeAssets(sys.id, info, generation);

  (collection ? loadCollectionGames(sys.id) : loadSystemGames(sys.id)).then((entry) => {
    if (!ownsSystemGeneration(generation, sys.id)) return;
    displaySystemEntry(sys, entry, generation, restore);
  }).catch((error) => {
    if (!ownsSystemGeneration(generation, sys.id)) return;
    displaySystemLoadFailure(sys, {
      kind: 'unexpected',
      message: collection ? 'COLLECTION LOAD CRASHED — TRY AGAIN.' : 'SYSTEM LOAD CRASHED — TRY THE FOLDER SCAN.',
      cause: error,
      canScan: !collection,
    }, generation, restore);
  });
}

function displaySystemEntry(sys, entry, generation, restore = null) {
  if (!ownsSystemGeneration(generation, sys.id)) return;
  const collection = isCollectionCard(state.systems[state.currentIndex]) ? collectionCardFor(sys.id) : null;
  if (!collection) stampGameSystem(entry, sys.id);
  if (entry.error) {
    displaySystemLoadFailure(sys, entry.error, generation, restore);
    return;
  }

  const games = entry.games;
  state.activeGames = games;
  state.activeLoadSource = entry.source;
  el.searchInput.disabled = false;
  el.sidebarTitle.textContent = `${games.length} ${games.length === 1 ? 'GAME' : 'GAMES'}`;

  const info = getSystemInfo(sys.id);
  if (collection) {
    state.activeEmptyMessage = collection.empty;
  } else if (!info.core) {
    state.activeEmptyMessage = 'This system has no supported EmulatorJS core.';
    showStatus('CORE NOT SUPPORTED — BROWSING WORKS, BUT PLAY IS DISABLED.', { scope: 'system' });
  } else if (entry.source === 'gamelist') {
    state.activeEmptyMessage = 'Gamelist loaded — no games found.';
  } else if (entry.source === 'scan-fallback') {
    state.activeEmptyMessage = 'Folder scan complete — no games found.';
    showStatus('USING FOLDER SCAN — GAMELIST METADATA WAS SKIPPED.', { scope: 'system', transient: true });
  } else {
    state.activeEmptyMessage = 'No gamelist — folder scan found no games.';
    showStatus('NO GAMELIST — USING FILESYSTEM SCAN.', { scope: 'system', transient: true });
  }

  const restored = restore && restore.mediaGeneration === state.mediaGeneration ? restore : null;
  // SEARCH ALL GAMES brings its query along.
  const query = state.pendingQuery?.generation === generation ? state.pendingQuery.query : '';
  state.pendingQuery = null;
  el.searchInput.value = query;
  if (restored?.reveal) clearFiltersHiding(restored.romPath);
  applySearch(query, restored?.romPath || null, restored?.systemId || null);
  recognizeListedGames();
}

function displaySystemLoadFailure(sys, error, generation, restore = null) {
  if (!ownsSystemGeneration(generation, sys.id)) return;
  state.activeGames = [];
  state.filteredGames = [];
  state.activeLoadSource = 'error';
  el.searchInput.disabled = true;
  el.sidebarTitle.textContent = 'LOAD ERROR';
  showListMessage(`<p class="es-sidebar-hint">${escapeHtml(error.message)}</p>`);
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
  showListMessage('<p class="es-sidebar-hint">Checking the filesystem…</p>');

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

// preferredSystemId: on a collection card, the preferred game's system.
// Lists the card's games as sorted and filtered (listView.js), narrowed by
// the search query.
function applySearch(query, preferredRomPath = null, preferredSystemId = null) {
  const generation = state.systemGeneration;
  const q = query.trim().toLowerCase();
  let listed = listedGames();
  // A preferred version hidden behind another of its group comes forward.
  const preferred = (game) => game.romPath === preferredRomPath && (!preferredSystemId || game.systemId === preferredSystemId);
  if (preferredRomPath && !listed.some(preferred) && preferVersion(preferredRomPath, preferredSystemId)) listed = listedGames();
  state.filteredGames = q ? listed.filter((g) => g.name.toLowerCase().includes(q)) : listed;

  showListMessage();
  // The grid view or the search grid (listView.js), else the list.
  const { columns, mode } = listLayout(q, state.filteredGames.length);
  state.gridColumns = columns;
  state.gridMode = mode;
  el.sidebarList.classList.toggle('is-grid', columns > 0);
  el.sidebarList.style.gridTemplateColumns = columns ? `repeat(${columns}, minmax(0, 1fr))` : '';
  if (state.activeGames.length === 0) {
    showListMessage(`<p class="es-sidebar-hint">${escapeHtml(state.activeEmptyMessage)}</p>`);
    clearGamePanel();
    return;
  }
  el.sidebarTitle.textContent = listTitle(listed.length, q ? state.filteredGames.length : null);
  if (state.filteredGames.length === 0) {
    el.sidebarList.innerHTML = `<p class="es-sidebar-hint">${listed.length === 0
      ? 'No games match the filters. Change them in LIST (O, or the GAME MENU).'
      : activeFilterCount() ? 'No matching games among the filtered ones (LIST: O).' : 'No matching games.'}</p>`;
    if (q && searchAllGamesAvailable(query)) {
      const action = document.createElement('button');
      action.type = 'button';
      action.className = 'es-sidebar-action';
      action.textContent = 'SEARCH ALL GAMES';
      action.addEventListener('click', () => searchAllGames(query));
      el.sidebarList.appendChild(action);
    }
    clearGamePanel();
    return;
  }

  // A row names the game's system on a collection card and how many
  // versions it groups.
  const tagged = isCollectionCard(state.systems[state.currentIndex]);
  // Only the rows in view exist in a long list (virtualList.js).
  const games = state.filteredGames;
  drawGameList(games.length, columns, (index) => {
    const game = games[index];
    const versions = versionsOf(game).length;
    const tag = [tagged ? systemTag(game.systemId) : null, versions > 1 ? `${versions} VERSIONS` : null]
      .filter(Boolean).join(' · ') || null;
    const activate = () => selectGame(game, generation);
    return columns
      ? createGameTile(game, index, activate, tag)
      : createGameRow(game.name, index, activate, tag);
  });

  // Keep the selection if the selected game is still listed after searching;
  // a selected version another version now stands for (the region changed)
  // keeps its group's row; otherwise (or on first load) the first result.
  const stillVisible = state.activeGame && state.filteredGames.includes(state.activeGame);
  const preferredGame = preferredRomPath
    ? state.filteredGames.find((game) => game.romPath === preferredRomPath &&
      (!preferredSystemId || game.systemId === preferredSystemId))
    : null;
  const sameGroup = !stillVisible && !preferredGame && state.activeGame
    ? state.filteredGames.find((game) => versionsOf(game).includes(state.activeGame))
    : null;
  selectGame(stillVisible ? state.activeGame : (preferredGame || sameGroup || state.filteredGames[0]), generation);
  // A restored selection far down a long list comes into view.
  scrollListToIndex(state.filteredGames.indexOf(state.activeGame));
}

el.searchInput.addEventListener('input', (e) => applySearch(e.target.value));

// Uses the theme's logo of the system (systemLogoUrl) when present;
// otherwise (404) the system name shows as plain text.
function applyThemeAssets(systemId, info, generation) {
  const stillCurrent = () => ownsSystemGeneration(generation, systemId);

  // The logo uses background-image instead of <img> because some SVGs have
  // percentage width/height without a viewBox fallback and would render at
  // zero size as an <img>.
  const logo = new Image();
  logo.onload = () => {
    if (!stillCurrent()) return;
    el.systemLogoFallback.classList.add('hidden');
    el.systemLogo.style.backgroundImage = `url("${logo.src}")`;
    el.systemLogo.classList.add('visible');
  };
  logo.onerror = () => {
    if (stillCurrent()) el.systemLogoFallback.classList.remove('hidden');
  };
  logo.src = systemLogoUrl(systemId);
}

const BIOS_BADGE_TEXT = Object.freeze({
  incomplete: 'BIOS INCOMPLETE',
  partial: 'BIOS PARTIAL',
  'unknown-version': 'UNKNOWN BIOS VERSION',
  unreadable: 'BIOS UNREADABLE',
});

// The BIOS state belongs to one system: the card's on a system card, the
// selected game's when a game of another system is selected (a collection
// card, Phase 7.1). Each check has its own generation, so a slower answer for
// a system that is no longer shown is dropped.
// A system checked during this card visit answers from state.biosResults
// (renderSystem empties it), so moving between the games of a collection
// card does not check each system again.
function startBiosCheck(systemId) {
  const info = getSystemInfo(systemId);
  const generation = ++state.biosGeneration;
  state.biosSystemId = systemId;
  // A demo system runs no emulator, so it needs no BIOS.
  const needsBios = !!info.bios && !isDemoSystem(systemId);
  state.biosStatus = needsBios ? 'checking' : 'not-needed';
  state.biosFileName = null;
  state.biosUrl = null;
  hideStatus('bios');
  el.biosBadge.hidden = true;
  el.biosBadge.title = '';
  if (!needsBios) return;
  if (state.biosResults[systemId]) {
    applyBiosResult(systemId, info, state.biosResults[systemId]);
    return;
  }
  el.biosBadge.textContent = `${badgeSystemPrefix(systemId)}BIOS CHECK…`;
  el.biosBadge.hidden = false;
  checkBiosAvailability(systemId, info, generation);
}

// A collection card (until a game is selected) and SURPRISE (until it reaches
// a system) have no BIOS of their own.
function clearBiosCheck() {
  ++state.biosGeneration;
  state.biosSystemId = null;
  state.biosStatus = 'unknown';
  state.biosFileName = null;
  state.biosUrl = null;
  el.biosBadge.hidden = true;
}

// A selected game of another system than the BIOS state's starts its check.
function followGameBios(systemId) {
  if (systemId && state.biosSystemId !== systemId) startBiosCheck(systemId);
}

// On a collection card a badge names the game's system ("PSX · …").
function badgeSystemPrefix(systemId) {
  return isCollectionCard(state.systems[state.currentIndex]) && systemId ? `${systemTag(systemId)} · ` : '';
}

function ownsBiosGeneration(generation, systemId) {
  return generation === state.biosGeneration && state.biosSystemId === systemId;
}

// Asks the server's BIOS check (/api/bios?system=…) about the system's BIOS
// file. A readable file is passed to EmulatorJS (under the name it really
// has, in case only its capitals differ); the badge explains anything that
// is not fine. PLAY is never blocked by a BIOS problem.
async function checkBiosAvailability(systemId, info, generation) {
  let available = false;
  let checkFailed = false;
  let result = null;
  try {
    const biosKey = info.biosKey || systemId;
    const res = await fetch(`/api/bios?system=${encodeURIComponent(biosKey)}`);
    result = await readJsonResponse(res, 'BIOS check');
    if (!result || typeof result !== 'object' || !result.system || !result.file) {
      throw createLoadError('shape', 'BIOS check returned an unexpected response');
    }
    available = result.file.present === true && !result.file.unreadable;
  } catch (e) {
    checkFailed = true;
    available = false; // if the check fails, be cautious and do not send it
    if (ownsBiosGeneration(generation, systemId)) {
      if (state.statusScope !== 'system' && state.statusScope !== 'application') {
        showStatus('BIOS CHECK FAILED — BIOS WILL BE OMITTED FOR SAFETY.', { scope: 'bios' });
      }
      console.error('BIOS availability check failed:', e);
    }
  }

  if (!ownsBiosGeneration(generation, systemId)) return available;
  state.biosResults[systemId] = { available, checkFailed, result };
  applyBiosResult(systemId, info, state.biosResults[systemId]);
  return available;
}

// The BIOS state, badge and PLAY for a system's check result.
function applyBiosResult(systemId, info, { available, checkFailed, result }) {
  state.biosStatus = available ? 'present' : 'absent';
  state.biosFileName = available ? (result.file.caseVariant || result.file.file) : null;
  // An assembled BIOS (loose files, a folder, other names) comes from the
  // server's pack; any other from games/bios/ as it is.
  state.biosUrl = !available ? null
    : result.file.packUrl || `/games/bios/${state.biosFileName}`;
  const status = checkFailed ? 'failed' : result.system.status;
  const notes = checkFailed ? [] : [...(result.system.notes || []), ...(result.hints || []).map((hint) => hint.message)];
  let text = null;
  if (checkFailed) {
    text = '⚠ BIOS CHECK FAILED';
  } else if (status === 'missing' || (!available && status !== 'unreadable')) {
    text = info.bios.required ? '⚠ REQUIRED BIOS MISSING' : '⚠ OPTIONAL BIOS MISSING';
  } else if (BIOS_BADGE_TEXT[status]) {
    const blocking = info.bios.required && (status === 'incomplete' || status === 'unreadable');
    text = `${blocking ? '⚠ ' : ''}${BIOS_BADGE_TEXT[status]}`;
  }
  if (text) el.biosBadge.textContent = `${badgeSystemPrefix(systemId)}${text}`;
  // Details (missing files, hints) as a tooltip; LIBRARY HEALTH lists them too.
  el.biosBadge.title = notes.join('\n');
  el.biosBadge.hidden = !checkFailed && status === 'present';
  updatePlayAvailability();
}

function clearGamePanel() {
  state.activeGame = null;
  state.saves = { game: null, states: [] };
  renderSaveButtons();
  setActiveListRow(-1);
  resetGameMedia();
  setGameTitle('Select a game from the list');
  el.gameTitle.removeAttribute('title');
  el.gameDesc.textContent = '';
  el.gameMeta.innerHTML = '';
  el.playBtn.disabled = true;
  showNeedsComputer(null);
  el.playBtn.onclick = null;
  setFavoriteButtonState(false, true);
}
