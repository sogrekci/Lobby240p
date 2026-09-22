// Save states in the launcher (Phase 5b): ▶ CONTINUE starts the selected
// game from its newest save (manual or autosave), SAVES opens the game's
// save list in the sidebar (L / R2). In the list Enter/A starts from the
// chosen save, Delete/X twice deletes it, Escape/B goes back. Starting from a
// save passes its id to the player, which hands it to EmulatorJS through the
// documented EJS_loadStateURL, so this also works in popup mode.

const savesClient = LobbySavesClient.create((...args) => fetch(...args));
const SAVE_DELETE_KEYS = Object.freeze(['Delete', 'Backspace', 'x', 'X']);

function currentSaveGame(game = state.activeGame) {
  const system = state.systems[state.currentIndex];
  return system && game?.romPath ? { systemId: system.id, romPath: game.romPath } : null;
}

function sameSaveGame(a, b) {
  return !!a && !!b && a.systemId === b.systemId && a.romPath === b.romPath;
}

// Shows or hides CONTINUE / SAVES for the selected game. A newer selection
// wins over a slower answer.
async function refreshSaveButtons(game = state.activeGame) {
  const saveGame = currentSaveGame(game);
  state.saves = { game: saveGame, states: [] };
  renderSaveButtons();
  if (!saveGame) return;
  let states = [];
  try {
    states = (await savesClient.list(saveGame))?.states || [];
  } catch (error) {
    // A damaged index is reported when the list is opened; the buttons stay hidden.
    states = [];
  }
  if (!sameSaveGame(state.saves.game, saveGame)) return;
  state.saves.states = states;
  renderSaveButtons();
  if (state.discoveryMode === 'states') renderSaveStates();
}

function renderSaveButtons() {
  const hasSaves = state.saves.states.length > 0;
  el.continueBtn.hidden = !hasSaves;
  // Two rows (PLAY · CONTINUE / SAVES · FAV) when CONTINUE is shown.
  el.continueBtn.parentElement?.classList.toggle('has-saves', hasSaves);
  el.savesBtn.hidden = !state.saves.game;
  el.continueBtn.disabled = el.playBtn.disabled;
  el.savesBtn.disabled = !state.saves.game;
}

function launchFromSave(stateId) {
  const game = state.activeGame;
  const system = state.systems[state.currentIndex];
  if (!game || !system || !stateId || el.playBtn.disabled) return;
  launchGame(game, getSystemInfo(system.id), state.systemGeneration, { stateId });
}

function continueActiveGame() {
  launchFromSave(state.saves.states[0]?.id);
}

// ---------- SAVES sidebar view ----------

function saveStateLabel(entry) {
  return `${entry.kind === 'autosave' ? 'AUTOSAVE' : 'SAVE'} · ${LobbySavesClient.formatSaveTime(entry.savedAt)}`;
}

function createSaveStateRow(entry, index) {
  const row = document.createElement('div');
  row.className = 'es-game-row es-discovery-row es-state-row';
  row.id = `es-states-option-${state.systemGeneration}-${index}`;
  row.setAttribute('role', 'option');
  row.setAttribute('aria-selected', 'false');
  row.setAttribute('tabindex', '-1');
  const picture = document.createElement(entry.screenshot ? 'img' : 'span');
  picture.className = 'es-state-shot';
  if (entry.screenshot) {
    picture.src = savesClient.screenshotUrl(state.saves.game, entry.id);
    picture.alt = '';
  }
  const label = document.createElement('span');
  label.className = 'es-state-label';
  label.textContent = index === state.activeDiscoveryIndex && state.savesView?.confirmDelete
    ? 'DEL / X AGAIN TO DELETE'
    : saveStateLabel(entry);
  row.appendChild(picture);
  row.appendChild(label);
  row.addEventListener('click', () => {
    state.activeDiscoveryIndex = index;
    activateSaveStateRow();
  });
  return row;
}

function renderSaveStates(activeIndex = state.activeDiscoveryIndex) {
  if (state.discoveryMode !== 'states') return;
  const entries = state.saves.states;
  el.sidebarTitle.textContent = `SAVES · ${entries.length}`;
  el.sidebarList.setAttribute('role', 'listbox');
  el.sidebarList.setAttribute('aria-label', DISCOVERY_MODES.states.ariaLabel);
  el.sidebarList.innerHTML = '';
  state.discoveryEntries = entries;
  if (entries.length === 0) {
    state.activeDiscoveryIndex = -1;
    el.sidebarList.innerHTML = '<p class="es-sidebar-hint">NO SAVED STATES FOR THIS GAME YET. SAVE IN GAME WITH SAVE STATE, SAVE &amp; EXIT OR AUTOSAVE ON EXIT.</p>';
    return;
  }
  state.activeDiscoveryIndex = Math.max(0, Math.min(entries.length - 1, activeIndex < 0 ? 0 : activeIndex));
  entries.forEach((entry, index) => el.sidebarList.appendChild(createSaveStateRow(entry, index)));
  setActiveListRow(state.activeDiscoveryIndex);
}

async function showSaveStates() {
  if (state.discoveryMode === 'states') {
    exitDiscoveryMode();
    return;
  }
  if (!state.saves.game || !state.activeGame) return;
  const generation = ++state.systemGeneration;
  setDiscoveryModeActive('states');
  hideStatus('discovery');
  el.searchInput.disabled = true;
  state.savesView = { confirmDelete: false };
  renderSaveStates(0);
  try {
    const states = (await savesClient.list(state.saves.game))?.states || [];
    if (state.discoveryMode !== 'states' || generation !== state.systemGeneration) return;
    state.saves.states = states;
    renderSaveButtons();
    renderSaveStates(0);
  } catch (error) {
    console.error('Save list failed:', error);
    if (state.discoveryMode === 'states') {
      showStatus(error.code === 'damaged-index'
        ? "THIS GAME'S SAVE INDEX IS DAMAGED — CHECK ITS FOLDER UNDER saves/."
        : 'THE SAVE LIST COULD NOT BE READ.', { scope: 'discovery' });
    }
  }
}

function activateSaveStateRow() {
  const entry = state.discoveryEntries[state.activeDiscoveryIndex];
  if (entry) launchFromSave(entry.id);
}

function onSaveStatesSelectionMoved() {
  if (state.savesView?.confirmDelete) {
    state.savesView.confirmDelete = false;
    renderSaveStates();
  }
}

async function deleteSaveStateRow() {
  if (state.discoveryMode !== 'states' || !state.savesView) return;
  const entry = state.discoveryEntries[state.activeDiscoveryIndex];
  if (!entry) return;
  if (!state.savesView.confirmDelete) {
    state.savesView.confirmDelete = true;
    renderSaveStates();
    return;
  }
  state.savesView.confirmDelete = false;
  const saveGame = state.saves.game;
  try {
    const { states } = await savesClient.deleteState(saveGame, entry.id);
    if (!sameSaveGame(state.saves.game, saveGame)) return;
    state.saves.states = states;
    renderSaveButtons();
    renderSaveStates();
    showStatus('SAVE DELETED.', { scope: 'discovery', transient: true });
  } catch (error) {
    console.error('Delete state failed:', error);
    showStatus('THE SAVE COULD NOT BE DELETED.', { scope: 'discovery' });
    renderSaveStates();
  }
}

el.continueBtn.addEventListener('click', continueActiveGame);
el.savesBtn.addEventListener('click', () => { showSaveStates(); });
