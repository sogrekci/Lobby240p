// Discovery views: RECENT, FAVORITES, MOST PLAYED, NEVER PLAYED, FORGOTTEN
// and SURPRISE. They temporarily own the sidebar through state.discoveryMode
// and use systemGeneration as their async authority.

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
  const supported = librarySystems()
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
  const restoring = savedSelection?.systemId === currentSystem?.id;
  renderSystem(state.currentIndex, {
    restoreRomPath: restoring ? savedSelection.romPath : null,
    restoreGameSystemId: restoring ? savedSelection.gameSystemId || null : null,
  });
}

async function showDiscoveryGames(mode) {
  if (!DISCOVERY_MODES[mode] || state.systems.length === 0) return;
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
  clearBiosCheck();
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
      favorites: 'NO FAVORITES YET — MARK A GAME WITH ☆ (F).',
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
    showDiscoveryGames(mode).catch((error) => {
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

  const previousSelection = state.activeGame?.romPath
    ? { systemId: activeGameSystemId(), romPath: state.activeGame.romPath }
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
  clearBiosCheck();
  el.sidebarTitle.textContent = 'SURPRISE';
  el.sidebarList.innerHTML = '<p class="es-sidebar-hint">Shuffling the cartridges…</p>';
  clearGamePanel();

  const supportedSystems = state.systems
    .map((system, systemIndex) => ({ system, systemIndex, info: getSystemInfo(system.id) }))
    .filter(({ system, info }) => !isCollectionCard(system) && !!info.core);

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
